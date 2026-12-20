import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  BugPlatform,
  BugReportStatus,
  BugSeverity,
  NotificationType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateBugReportDto } from './dto/create-bug-report.dto';
import { UpdateBugReportDto } from './dto/update-bug-report.dto';

const REPORTER_SELECT = {
  select: { id: true, username: true, displayName: true },
} as const;

/** Số tin tối đa trả về mỗi góp ý (lấy các tin MỚI NHẤT). */
const MESSAGES_LIMIT = 50;
/** Người gửi nhắn liên tiếp tối đa bấy nhiêu tin khi admin chưa trả lời. */
const MAX_CONSECUTIVE_REPORTER_MESSAGES = 5;

/** Lấy N tin mới nhất (desc) — gọi `withChronologicalMessages` để đảo lại cũ → mới. */
const MESSAGES_INCLUDE = {
  orderBy: { createdAt: 'desc' },
  take: MESSAGES_LIMIT,
  select: { id: true, fromAdmin: true, content: true, createdAt: true },
} as const;

function withChronologicalMessages<T extends { messages: unknown[] }>(r: T): T {
  return { ...r, messages: [...r.messages].reverse() };
}

@Injectable()
export class BugReportsService {
  private readonly logger = new Logger(BugReportsService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  async create(reporterId: string | null, dto: CreateBugReportDto) {
    return this.prisma.bugReport.create({
      data: {
        reporterId,
        title: dto.title.trim(),
        description: dto.description.trim(),
        platform: dto.platform ?? BugPlatform.WEB,
        severity: dto.severity ?? BugSeverity.MEDIUM,
        pageUrl: dto.pageUrl?.trim() || null,
        deviceInfo: dto.deviceInfo?.trim() || null,
        appVersion: dto.appVersion?.trim() || null,
      },
      select: {
        id: true,
        title: true,
        platform: true,
        severity: true,
        status: true,
        createdAt: true,
        reporterId: true, // app dựa vào đây để báo "đã gắn tài khoản" hay "ẩn danh"
      },
    });
  }

  async listMine(reporterId: string) {
    const rows = await this.prisma.bugReport.findMany({
      where: { reporterId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        title: true,
        platform: true,
        severity: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
        description: true,
        messages: MESSAGES_INCLUDE,
      },
    });
    return rows.map(withChronologicalMessages);
  }

  /**
   * Admin trả lời góp ý → lưu vào cuộc trao đổi + gửi thông báo (chuông, push)
   * cho người gửi. Góp ý đang "Mới" chuyển sang "Đang xử lý".
   */
  async adminReply(id: string, adminId: string | null, content: string) {
    const text = content.trim();
    if (!text) throw new BadRequestException('Nội dung trả lời không được trống');
    const report = await this.prisma.bugReport.findUnique({
      where: { id },
      select: { id: true, title: true, status: true, reporterId: true },
    });
    if (!report) throw new NotFoundException('Bug report không tồn tại');

    const [created] = await this.prisma.$transaction([
      this.prisma.bugReportMessage.create({
        data: { bugReportId: id, fromAdmin: true, authorId: adminId, content: text },
        select: { id: true },
      }),
      ...(report.status === BugReportStatus.OPEN
        ? [
            this.prisma.bugReport.update({
              where: { id },
              data: { status: BugReportStatus.IN_PROGRESS },
            }),
          ]
        : []),
    ]);

    // notifyError: NO_REPORTER = tài khoản người gửi đã xoá; SEND_FAILED = lỗi khi tạo thông báo.
    let notified = false;
    let notifyError: 'NO_REPORTER' | 'SEND_FAILED' | null = report.reporterId ? null : 'NO_REPORTER';
    if (report.reporterId) {
      const snippet = text.length > 140 ? `${text.slice(0, 140)}…` : text;
      try {
        await this.notifications.notifyUser(report.reporterId, {
          title: `YÊU đã trả lời: ${report.title.slice(0, 80)}`,
          content: snippet,
          type: NotificationType.FEEDBACK_REPLY,
          // &m= khác nhau mỗi tin → bấm thông báo mới của cùng góp ý vẫn tải lại trang.
          actionUrl: `/bao-loi?id=${id}&m=${created.id}`,
        });
        notified = true;
      } catch (e: any) {
        // Tin trả lời đã lưu — người gửi vẫn thấy ở mục "đã gửi"; báo admin + log.
        notifyError = 'SEND_FAILED';
        this.logger.error(
          `Không gửi được thông báo trả lời góp ý ${id}: ${e?.message ?? e}`,
          e?.stack,
        );
      }
    }
    return { report: await this.getOne(id), notified, notifyError };
  }

  /**
   * Người gửi nhắn thêm vào góp ý của mình. Mở lại thành "Mới" để admin thấy
   * ngay trong hộp thư (mặc định lọc "Mới").
   */
  async reporterReply(id: string, reporterId: string, content: string) {
    const text = content.trim();
    if (!text) throw new BadRequestException('Nội dung không được trống');
    const report = await this.prisma.bugReport.findUnique({
      where: { id },
      select: { id: true, reporterId: true },
    });
    // Không lộ góp ý của người khác: coi như không tồn tại.
    if (!report || report.reporterId !== reporterId) {
      throw new NotFoundException('Không tìm thấy phản hồi');
    }
    // Chặn spam: admin chưa trả lời thì chỉ nhắn liên tiếp được vài tin.
    const recent = await this.prisma.bugReportMessage.findMany({
      where: { bugReportId: id },
      orderBy: { createdAt: 'desc' },
      take: MAX_CONSECUTIVE_REPORTER_MESSAGES,
      select: { fromAdmin: true },
    });
    if (
      recent.length >= MAX_CONSECUTIVE_REPORTER_MESSAGES &&
      recent.every((m) => !m.fromAdmin)
    ) {
      throw new BadRequestException(
        'Bạn đã nhắn nhiều tin liên tiếp — vui lòng chờ đội ngũ YÊU trả lời nhé.',
      );
    }
    const [message] = await this.prisma.$transaction([
      this.prisma.bugReportMessage.create({
        data: { bugReportId: id, fromAdmin: false, authorId: reporterId, content: text },
        select: { id: true, fromAdmin: true, content: true, createdAt: true },
      }),
      this.prisma.bugReport.update({
        where: { id },
        data: { status: BugReportStatus.OPEN, resolvedAt: null },
      }),
    ]);
    return message;
  }

  async listAll(opts: {
    page?: number;
    limit?: number;
    status?: BugReportStatus;
    platform?: BugPlatform;
    severity?: BugSeverity;
  }) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    const where: Prisma.BugReportWhereInput = {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.platform ? { platform: opts.platform } : {}),
      ...(opts.severity ? { severity: opts.severity } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.bugReport.count({ where }),
      this.prisma.bugReport.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { reporter: REPORTER_SELECT, messages: MESSAGES_INCLUDE },
      }),
    ]);
    return {
      data: data.map(withChronologicalMessages),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async getOne(id: string) {
    const report = await this.prisma.bugReport.findUnique({
      where: { id },
      include: { reporter: REPORTER_SELECT, messages: MESSAGES_INCLUDE },
    });
    if (!report) throw new NotFoundException('Bug report không tồn tại');
    return withChronologicalMessages(report);
  }

  async update(id: string, dto: UpdateBugReportDto) {
    const report = await this.prisma.bugReport.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('Bug report không tồn tại');

    const closing =
      dto.status === BugReportStatus.RESOLVED || dto.status === BugReportStatus.CLOSED;
    return this.prisma.bugReport.update({
      where: { id },
      data: {
        ...(dto.status ? { status: dto.status } : {}),
        ...(dto.severity ? { severity: dto.severity } : {}),
        ...(dto.adminNote !== undefined ? { adminNote: dto.adminNote.trim() || null } : {}),
        // Đánh dấu thời điểm đóng; mở lại (OPEN/IN_PROGRESS) thì xoá mốc.
        ...(dto.status ? { resolvedAt: closing ? new Date() : null } : {}),
      },
      include: { reporter: REPORTER_SELECT },
    });
  }
}
