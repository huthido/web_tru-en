import {
  BadRequestException,
  Logger,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NotificationType, Prisma, UgcReportStatus, UgcReportTargetType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateReportDto } from './dto/create-report.dto';

const ALLOWED_REASONS = new Set([
  // Bóc lột / xâm hại trẻ em (CSAE) — Google Play Child Safety Standards yêu
  // cầu người dùng báo được loại này ngay trong ứng dụng.
  'CHILD_SAFETY',
  'SPAM',
  'ABUSE',
  'ILLEGAL',
  'SEXUAL',
  'HATE',
  'COPYRIGHT',
  'OTHER',
]);

@Injectable()
export class UgcReportsService {
  private readonly logger = new Logger(UgcReportsService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  private static readonly TYPE_VI: Record<string, string> = {
    STORY: 'truyện',
    CHAPTER: 'chương',
    COMMENT: 'bình luận',
    USER: 'trang cá nhân',
    PAINTING: 'tranh',
    ART_POST: 'bài đăng',
    ART_COMMENT: 'bình luận ảnh',
  };

  private static readonly REASON_VI: Record<string, string> = {
    CHILD_SAFETY: 'gây nguy hại / xâm hại trẻ em',
    SPAM: 'spam / lừa đảo',
    ABUSE: 'lăng mạ / quấy rối',
    SEXUAL: 'nội dung khiêu dâm',
    HATE: 'thù ghét / phân biệt',
    COPYRIGHT: 'vi phạm bản quyền',
    ILLEGAL: 'vi phạm pháp luật',
    OTHER: 'vi phạm quy định cộng đồng',
  };

  /** Id người đăng nội dung (null nếu không xác định được hoặc là trang cá nhân). */
  private async ownerOf(type: UgcReportTargetType, id: string): Promise<string | null> {
    switch (type) {
      case UgcReportTargetType.STORY:
        return (await this.prisma.story.findUnique({ where: { id }, select: { authorId: true } }))?.authorId ?? null;
      case UgcReportTargetType.CHAPTER:
        return (
          (await this.prisma.chapter.findUnique({ where: { id }, select: { story: { select: { authorId: true } } } }))
            ?.story?.authorId ?? null
        );
      case UgcReportTargetType.COMMENT:
        return (await this.prisma.comment.findUnique({ where: { id }, select: { userId: true } }))?.userId ?? null;
      case UgcReportTargetType.PAINTING:
        return (await this.prisma.painting.findUnique({ where: { id }, select: { authorId: true } }))?.authorId ?? null;
      case UgcReportTargetType.ART_POST:
        return (await this.prisma.artPost.findUnique({ where: { id }, select: { userId: true } }))?.userId ?? null;
      case UgcReportTargetType.ART_COMMENT:
        return (await this.prisma.artComment.findUnique({ where: { id }, select: { userId: true } }))?.userId ?? null;
      default:
        return null;
    }
  }

  /** Báo cho người đăng rằng nội dung của họ đã bị gỡ. Best-effort. */
  private async notifyOwner(ownerId: string, type: UgcReportTargetType, label: string, reason: string) {
    const kind = UgcReportsService.TYPE_VI[type] ?? 'nội dung';
    const name = label ? ` "${label.slice(0, 60)}"` : '';
    try {
      await this.notifications.notifyUser(ownerId, {
        title: 'Nội dung của bạn đã bị gỡ',
        content: `${kind[0].toUpperCase()}${kind.slice(1)}${name} của bạn đã bị gỡ do ${
          UgcReportsService.REASON_VI[reason] ?? 'vi phạm quy định cộng đồng'
        }. Nếu cho rằng đây là nhầm lẫn, hãy gửi phản hồi qua mục Hỗ trợ & Phản ánh.`,
        type: NotificationType.WARNING,
      });
    } catch (e: any) {
      this.logger.warn(`Không gửi được thông báo cho người đăng: ${e?.message ?? e}`);
    }
  }

  /** Báo kết quả xử lý cho người báo cáo. Best-effort: lỗi thông báo không làm hỏng việc xử lý. */
  private async notifyReporter(
    reporterId: string,
    targetType: UgcReportTargetType,
    label: string,
    outcome: 'DISMISSED' | 'RESOLVED' | 'REMOVED',
  ) {
    const kind = UgcReportsService.TYPE_VI[targetType] ?? 'nội dung';
    const name = label ? ` "${label.slice(0, 60)}"` : '';
    const content =
      outcome === 'DISMISSED'
        ? `Chúng tôi đã xem xét báo cáo của bạn về ${kind}${name}. Nội dung này không vi phạm quy định cộng đồng nên được giữ nguyên. Cảm ơn bạn đã góp phần giữ cộng đồng an toàn.`
        : outcome === 'REMOVED'
          ? `Cảm ơn bạn đã báo cáo. ${kind[0].toUpperCase()}${kind.slice(1)}${name} vi phạm quy định cộng đồng và đã bị gỡ.`
          : `Báo cáo của bạn về ${kind}${name} đã được xử lý. Cảm ơn bạn đã góp phần giữ cộng đồng an toàn.`;
    try {
      await this.notifications.notifyUser(reporterId, {
        title: outcome === 'DISMISSED' ? 'Kết quả báo cáo: không vi phạm' : 'Kết quả báo cáo: đã xử lý',
        content,
      });
    } catch (e: any) {
      this.logger.warn(`Không gửi được thông báo kết quả báo cáo: ${e?.message ?? e}`);
    }
  }

  async create(reporterId: string, dto: CreateReportDto) {
    const reason = dto.reason.trim().toUpperCase();
    if (!ALLOWED_REASONS.has(reason)) {
      throw new BadRequestException('Lý do báo cáo không hợp lệ');
    }
    if (dto.targetType === UgcReportTargetType.USER && dto.targetId === reporterId) {
      throw new BadRequestException('Không thể tự báo cáo chính mình');
    }
    return this.prisma.ugcReport.create({
      data: {
        reporterId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        reason,
        note: dto.note?.trim() || null,
      },
      select: {
        id: true,
        targetType: true,
        targetId: true,
        reason: true,
        status: true,
        createdAt: true,
      },
    });
  }

  async listAll(opts: {
    page?: number;
    limit?: number;
    status?: UgcReportStatus;
    targetType?: UgcReportTargetType;
  }) {
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
    // Query string chưa qua ValidationPipe (controller nhận string thô), nên
    // kiểm tra tay: giá trị lạ phải là 400 chứ không để Prisma ném thành 500.
    if (opts.status && !(opts.status in UgcReportStatus)) {
      throw new BadRequestException(
        `Trạng thái không hợp lệ (chỉ nhận ${Object.keys(UgcReportStatus).join(', ')})`,
      );
    }
    if (opts.targetType && !(opts.targetType in UgcReportTargetType)) {
      throw new BadRequestException(
        `Loại nội dung không hợp lệ (chỉ nhận ${Object.keys(UgcReportTargetType).join(', ')})`,
      );
    }
    const where: Prisma.UgcReportWhereInput = {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.targetType ? { targetType: opts.targetType } : {}),
    };
    const [total, data] = await Promise.all([
      this.prisma.ugcReport.count({ where }),
      this.prisma.ugcReport.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          reporter: { select: { id: true, username: true, displayName: true } },
          resolvedBy: { select: { id: true, username: true } },
        },
      }),
    ]);
    const targets = await this.resolveTargets(data);

    return {
      data: data.map((r) => ({
        ...r,
        // Bảng ugc_reports chỉ lưu targetType + targetId; admin cần thấy nội
        // dung thật mới xử lý được nên đính kèm bản mô tả + link công khai.
        target: targets.get(`${r.targetType}:${r.targetId}`) ?? {
          label: 'Nội dung đã bị xoá',
          url: null,
          deleted: true,
        },
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Nạp thông tin nội dung bị báo cáo theo lô (mỗi loại một query) rồi trả về
   * map khoá `targetType:targetId`.
   */
  private async resolveTargets(
    reports: { targetType: UgcReportTargetType; targetId: string }[],
  ) {
    const idsOf = (type: UgcReportTargetType) => [
      ...new Set(reports.filter((r) => r.targetType === type).map((r) => r.targetId)),
    ];
    const storyIds = idsOf(UgcReportTargetType.STORY);
    const chapterIds = idsOf(UgcReportTargetType.CHAPTER);
    const commentIds = idsOf(UgcReportTargetType.COMMENT);
    const userIds = idsOf(UgcReportTargetType.USER);
    const paintingIds = idsOf(UgcReportTargetType.PAINTING);
    const artPostIds = idsOf(UgcReportTargetType.ART_POST);
    const artCommentIds = idsOf(UgcReportTargetType.ART_COMMENT);

    const [stories, chapters, comments, users, paintings, artPosts, artComments] = await Promise.all([
      storyIds.length
        ? this.prisma.story.findMany({
            where: { id: { in: storyIds } },
            select: { id: true, title: true, slug: true },
          })
        : [],
      chapterIds.length
        ? this.prisma.chapter.findMany({
            where: { id: { in: chapterIds } },
            select: {
              id: true,
              title: true,
              slug: true,
              story: { select: { title: true, slug: true } },
            },
          })
        : [],
      commentIds.length
        ? this.prisma.comment.findMany({
            where: { id: { in: commentIds } },
            select: {
              id: true,
              content: true,
              isDeleted: true,
              story: { select: { slug: true } },
              chapter: { select: { slug: true, story: { select: { slug: true } } } },
            },
          })
        : [],
      userIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, username: true, displayName: true, profileSlug: true },
          })
        : [],
      paintingIds.length
        ? this.prisma.painting.findMany({
            where: { id: { in: paintingIds } },
            select: {
              id: true,
              title: true,
              imageUrl: true,
              author: { select: { username: true, displayName: true } },
            },
          })
        : [],
      artPostIds.length
        ? this.prisma.artPost.findMany({
            where: { id: { in: artPostIds } },
            select: {
              id: true,
              caption: true,
              imageUrl: true,
              user: { select: { username: true, displayName: true } },
            },
          })
        : [],
      artCommentIds.length
        ? this.prisma.artComment.findMany({
            where: { id: { in: artCommentIds } },
            select: {
              id: true,
              content: true,
              postId: true,
              user: { select: { username: true, displayName: true } },
            },
          })
        : [],
    ]);

    const map = new Map<
      string,
      {
        label: string;
        url: string | null;
        imageUrl?: string | null;
        authorName?: string | null;
        deleted?: boolean;
      }
    >();

    for (const s of stories) {
      map.set(`STORY:${s.id}`, { label: s.title, url: `/truyen/${s.slug}` });
    }
    for (const c of chapters) {
      map.set(`CHAPTER:${c.id}`, {
        label: `${c.story?.title ?? 'Truyện đã xoá'} — ${c.title}`,
        url: c.story ? `/truyen/${c.story.slug}/chuong/${c.slug}` : null,
      });
    }
    for (const c of comments) {
      const storySlug = c.chapter?.story?.slug ?? c.story?.slug ?? null;
      map.set(`COMMENT:${c.id}`, {
        label: c.isDeleted
          ? '[Bình luận đã bị xoá]'
          : c.content.slice(0, 200) + (c.content.length > 200 ? '…' : ''),
        url: storySlug
          ? c.chapter
            ? `/truyen/${storySlug}/chuong/${c.chapter.slug}`
            : `/truyen/${storySlug}`
          : null,
      });
    }
    for (const u of users) {
      map.set(`USER:${u.id}`, {
        label: u.displayName || u.username,
        url: `/u/${u.profileSlug || u.username}`,
      });
    }
    for (const p of paintings) {
      map.set(`PAINTING:${p.id}`, {
        label: p.title,
        // Tranh không có trang riêng — trỏ về gian hàng tranh của tác giả.
        url: `/u/${p.author.username}/tranh`,
        imageUrl: p.imageUrl,
        authorName: p.author.displayName || p.author.username,
      });
    }

    for (const a of artPosts) {
      const caption = a.caption?.trim();
      map.set(`ART_POST:${a.id}`, {
        label: caption
          ? caption.slice(0, 200) + (caption.length > 200 ? '…' : '')
          : 'Bài ảnh nghệ thuật',
        url: `/nghe-thuat#bai-${a.id}`,
        imageUrl: a.imageUrl,
        authorName: a.user.displayName || a.user.username,
      });
    }
    for (const c of artComments) {
      map.set(`ART_COMMENT:${c.id}`, {
        label: c.content.slice(0, 200) + (c.content.length > 200 ? '…' : ''),
        url: `/nghe-thuat#bai-${c.postId}`,
        authorName: c.user.displayName || c.user.username,
      });
    }

    return map;
  }

  async resolve(id: string, resolverId: string, status: UgcReportStatus) {
    const report = await this.prisma.ugcReport.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('Báo cáo không tồn tại');
    if (report.status !== UgcReportStatus.PENDING) {
      throw new ForbiddenException('Báo cáo đã được xử lý');
    }
    const updated = await this.prisma.ugcReport.update({
      where: { id },
      data: {
        status,
        resolvedAt: new Date(),
        resolvedById: resolverId,
      },
    });
    // Báo người báo cáo là best-effort: lấy nhãn lỗi thì vẫn báo (không nhãn), không làm hỏng thao tác đã ghi.
    let label = '';
    try {
      label = (await this.resolveTargets([report])).get(`${report.targetType}:${report.targetId}`)?.label ?? '';
    } catch (e: any) {
      this.logger.warn(`Không lấy được nhãn nội dung bị báo cáo: ${e?.message ?? e}`);
    }
    await this.notifyReporter(
      report.reporterId,
      report.targetType,
      label,
      status === UgcReportStatus.DISMISSED ? 'DISMISSED' : 'RESOLVED',
    );
    return updated;
  }

  /**
   * Gỡ nội dung bị báo cáo rồi đóng MỌI báo cáo đang chờ của cùng đối tượng.
   * Truyện/chương → gỡ khỏi công khai (khôi phục được); bình luận → xoá mềm;
   * tranh/bài ảnh/bình luận ảnh → xoá hẳn. Người dùng: không xử lý ở đây.
   */
  async removeContent(id: string, adminId: string) {
    const report = await this.prisma.ugcReport.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('Báo cáo không tồn tại');
    const { targetType: t, targetId } = report;
    const where = { id: targetId };
    // Lấy nhãn + người báo cáo TRƯỚC khi xoá (sau đó nội dung không còn để tra).
    const label = (await this.resolveTargets([report])).get(`${t}:${targetId}`)?.label ?? '';
    const ownerId = await this.ownerOf(t, targetId);
    const pending = await this.prisma.ugcReport.findMany({
      where: { targetType: t, targetId, status: UgcReportStatus.PENDING },
      select: { reporterId: true },
    });
    // Gỡ nội dung + đóng báo cáo trong MỘT giao dịch: lỗi ở bước nào cũng hoàn tác cả hai,
    // tránh nội dung đã xoá hẳn mà báo cáo vẫn PENDING.
    const { removed, closed } = await this.prisma.$transaction(async (tx) => {
      let count: number;
      switch (t) {
        case UgcReportTargetType.STORY:
          count = (await tx.story.updateMany({ where, data: { isPublished: false } })).count;
          break;
        case UgcReportTargetType.CHAPTER:
          count = (await tx.chapter.updateMany({ where, data: { isPublished: false } })).count;
          break;
        case UgcReportTargetType.COMMENT:
          count = (await tx.comment.updateMany({ where, data: { isDeleted: true } })).count;
          break;
        case UgcReportTargetType.PAINTING:
          count = (await tx.painting.deleteMany({ where })).count;
          break;
        case UgcReportTargetType.ART_POST:
          count = (await tx.artPost.deleteMany({ where })).count;
          break;
        case UgcReportTargetType.ART_COMMENT:
          count = (await tx.artComment.deleteMany({ where })).count;
          break;
        default:
          throw new BadRequestException('Loại này không gỡ tự động — xử lý ở trang Người dùng');
      }
      const closed = await tx.ugcReport.updateMany({
        where: { targetType: t, targetId, status: UgcReportStatus.PENDING },
        data: { status: UgcReportStatus.RESOLVED, resolvedAt: new Date(), resolvedById: adminId },
      });
      return { removed: count, closed };
    });
    const reporterIds = [...new Set(pending.map((p) => p.reporterId))];
    await Promise.all(reporterIds.map((rid) => this.notifyReporter(rid, t, label, 'REMOVED')));
    // Chỉ báo người đăng khi nội dung thật sự vừa bị gỡ (không báo lặp nếu đã bị xoá trước đó).
    if (ownerId && removed > 0) await this.notifyOwner(ownerId, t, label, report.reason);
    this.logger.log(
      `Admin ${adminId} gỡ nội dung bị báo cáo ${t}:${targetId} (removed=${removed}, đóng ${closed.count} báo cáo)`,
    );
    return { removed: removed > 0, closedReports: closed.count };
  }
}
