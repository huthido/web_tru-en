import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { createHmac, timingSafeEqual } from 'crypto';
import { NotificationType, StoryMaturity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { RedisService } from '../redis/redis.service';
import { PUBLIC_STORY_WHERE } from '../stories/stories.service';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Chỉ nhắc chương mới trong bấy nhiêu ngày gần nhất. */
const DIGEST_LOOKBACK_DAYS = 7;
/** Truyện đọc dở quá lâu thì không nhắc nữa. */
const READING_ACTIVE_DAYS = 60;
/** Email "truyện nổi bật" cho người chưa có gì để nhắc: giãn cách + chỉ gửi cho
 *  tài khoản còn hoạt động gần đây (không quấy rầy tài khoản đã bỏ lâu). */
const WINBACK_GAP_DAYS = 14;
const WINBACK_ACTIVE_DAYS = 90;
const WINBACK_MIN_ACCOUNT_AGE_DAYS = 3;
const MAX_STORIES_PER_EMAIL = 5;

/** Truyện được đưa vào email: công khai và phù hợp mọi lứa tuổi. */
const EMAIL_STORY_WHERE = { ...PUBLIC_STORY_WHERE, maturity: StoryMaturity.ALL } as const;

interface DigestItem {
  storyTitle: string;
  storySlug: string;
  coverImage: string | null;
  /** Chương nên mở đầu tiên (chương mới có thứ tự nhỏ nhất). */
  chapterTitle: string;
  chapterSlug: string;
  chapterOrder: number;
  newCount: number;
}

interface Recipient {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  createdAt: Date;
  lastDigestEmailAt: Date | null;
}

export interface EmailRunResult {
  enabled: boolean;
  dryRun: boolean;
  /** Số email (sẽ) gửi theo từng loại */
  digest?: number;
  winback?: number;
  authorReport?: number;
  /** Bị cắt vì chạm giới hạn mỗi lần chạy */
  capped: boolean;
  /** Số thư gửi KHÔNG được (SMTP từ chối…) — không tính vào các số ở trên */
  failed?: number;
  /** Lượt bị dừng sớm vì SMTP lỗi liên tiếp */
  aborted?: boolean;
}

/** Trạng thái lỗi gửi của một lượt chạy. */
interface SendState {
  failed: number;
  /** Số lần lỗi LIÊN TIẾP — đủ MAX_CONSECUTIVE_SEND_FAILURES thì dừng lượt */
  streak: number;
  aborted: boolean;
}

/** SMTP lỗi liên tiếp chừng này lần thì dừng cả lượt (hết hạn mức / máy chủ thư sập). */
const MAX_CONSECUTIVE_SEND_FAILURES = 3;

function esc(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const fmt = (n: number) => n.toLocaleString('vi-VN');

/**
 * Email giữ chân — hai loại, đều MẶC ĐỊNH TẮT (admin bật trong Cài đặt):
 *
 *  1. "Chương mới" cho người đọc (Settings.emailDigestEnabled), chạy 19:00 giờ
 *     VN mỗi ngày. Nguồn: thông báo "chương mới"/"truyện mới" CHƯA ĐỌC của
 *     người đó + chương mới của truyện họ đang đọc dở. Mỗi người tối đa 1 email
 *     / `EMAIL_DIGEST_MIN_GAP_DAYS` (3) ngày. Người không có gì để nhắc nhưng
 *     còn hoạt động gần đây nhận email "truyện nổi bật tuần" tối đa 14 ngày/lần.
 *  2. Báo cáo tuần cho tác giả (Settings.authorWeeklyReportEnabled), 09:00 thứ
 *     Hai giờ VN: lượt đọc, người theo dõi, bình luận, đánh giá trong 7 ngày.
 *
 * Chỉ gửi tới email đã xác minh, tài khoản còn hoạt động và chưa huỷ nhận
 * (User.emailUpdatesEnabled). Mỗi email có link huỷ nhận một chạm (token HMAC,
 * không cần đăng nhập). Truyện 18+ không bao giờ xuất hiện trong email.
 */
@Injectable()
export class EngagementEmailService {
  private readonly logger = new Logger(EngagementEmailService.name);

  constructor(
    private prisma: PrismaService,
    private email: EmailService,
    private config: ConfigService,
    private redis: RedisService,
  ) {}

  // ─── Cấu hình ─────────────────────────────────────────────────────────

  private get frontendUrl(): string {
    return (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000').replace(/\/+$/, '');
  }

  private intEnv(name: string, fallback: number, min: number, max: number): number {
    const raw = parseInt(this.config.get<string>(name) ?? '', 10);
    if (Number.isNaN(raw)) return fallback;
    return Math.min(Math.max(raw, min), max);
  }

  private get minGapDays() {
    return this.intEnv('EMAIL_DIGEST_MIN_GAP_DAYS', 3, 1, 30);
  }

  /** Trần số email mỗi lần chạy — giữ dưới hạn mức gửi/ngày của SMTP. */
  private get maxPerRun() {
    return this.intEnv('EMAIL_ENGAGEMENT_MAX_PER_RUN', 150, 1, 2000);
  }

  private async getSettings() {
    const s = await this.prisma.settings.findFirst({
      select: { emailDigestEnabled: true, authorWeeklyReportEnabled: true },
    });
    return {
      digest: s?.emailDigestEnabled === true,
      authorReport: s?.authorWeeklyReportEnabled === true,
    };
  }

  // ─── Huỷ nhận ─────────────────────────────────────────────────────────

  private unsubscribeToken(userId: string): string {
    const secret = this.config.get<string>('JWT_SECRET') || '';
    return createHmac('sha256', secret).update(`email-updates:${userId}`).digest('hex').slice(0, 40);
  }

  private unsubscribeUrl(userId: string): string {
    return `${this.frontendUrl}/huy-nhan-email?u=${encodeURIComponent(userId)}&t=${this.unsubscribeToken(userId)}`;
  }

  private verifyToken(userId: string, token: string) {
    const expected = Buffer.from(this.unsubscribeToken(userId));
    const given = Buffer.from(String(token || ''));
    if (
      !this.config.get<string>('JWT_SECRET') ||
      expected.length !== given.length ||
      !timingSafeEqual(expected, given)
    ) {
      throw new BadRequestException('Liên kết không hợp lệ hoặc đã hết hạn');
    }
  }

  /**
   * Bật/tắt nhận email qua link trong thư (không cần đăng nhập). Huỷ nhận = rút luôn
   * đồng ý email quảng bá và trả về giá trị "email cập nhật" trước đó. "Hoàn tác" đặt lại
   * đúng giá trị đó (`restoreEmailUpdates`, mặc định true) và KHÔNG tự bật quảng bá
   * (quảng bá phải do người dùng đồng ý chủ động).
   */
  async setByToken(userId: string, token: string, enabled: boolean, restoreEmailUpdates = true) {
    this.verifyToken(userId, token);
    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { promoEmailOptIn: true, emailUpdatesEnabled: true },
    });
    // Tài khoản không còn (đã xoá hẳn) → không ghi gì, kể cả nhật ký.
    if (!before) throw new BadRequestException('Liên kết không hợp lệ hoặc đã hết hạn');
    // Giá trị TRƯỚC lần huỷ đầu tiên. null = không xác định được (lỗi đọc nhật ký). Nếu đang tắt mà lần đổi gần nhất chính là link huỷ
    // (huỷ lặp, hoặc thử lại sau khi mất phản hồi) thì trước đó là bật.
    let previous: boolean | null = before.emailUpdatesEnabled;
    if (!enabled && before.emailUpdatesEnabled === false) {
      // Chỉ phục vụ nút "Hoàn tác": lỗi đọc nhật ký không được chặn việc rút đồng ý.
      // Không biết chắc thì trả null: trang ẩn nút Hoàn tác, không tự bật lại email.
      try {
        const last = await this.prisma.consentLog.findFirst({
          where: { userId, type: 'EMAIL_UPDATES' },
          orderBy: { createdAt: 'desc' },
          select: { granted: true, source: true },
        });
        if (last?.source === 'email_link' && last.granted === false) previous = true;
      } catch (e: any) {
        previous = null;
        this.logger.error(`Không đọc được nhật ký đồng ý để xác định giá trị hoàn tác (user ${userId}): ${e?.message ?? e}`);
      }
    }
    const finalValue = enabled ? restoreEmailUpdates : false;
    const log = (type: string, granted: boolean) =>
      this.prisma.consentLog.create({ data: { userId, type, granted, source: 'email_link', version: null } });
    // Chỉ ghi nhật ký khi trạng thái thực sự đổi (huỷ lặp / thử lại không tạo dòng thừa).
    const writes: any[] = [
      this.prisma.user.updateMany({
        where: { id: userId },
        data: enabled
          ? { emailUpdatesEnabled: restoreEmailUpdates }
          : { emailUpdatesEnabled: false, promoEmailOptIn: false },
      }),
    ];
    if (before.emailUpdatesEnabled !== finalValue) writes.push(log('EMAIL_UPDATES', finalValue));
    if (!enabled && before.promoEmailOptIn) writes.push(log('PROMO_EMAIL', false));
    // Cùng một giao dịch: không có chuyện đã đổi cờ mà thiếu nhật ký (hoặc ngược lại);
    // lỗi thì cả hai không áp dụng và trang cho người dùng thử lại.
    const [res] = await this.prisma.$transaction(writes);
    if (res.count !== 1) throw new BadRequestException('Liên kết không hợp lệ hoặc đã hết hạn');
    return { emailUpdatesEnabled: finalValue, previousEmailUpdates: previous };
  }

  /** Ghi nhật ký đồng ý/từ chối. Lỗi ghi log không làm hỏng thao tác của người dùng. */
  async logConsent(userId: string, type: string, granted: boolean, source: string, version?: string) {
    try {
      await this.prisma.consentLog.create({ data: { userId, type, granted, source, version: version ?? null } });
    } catch (e: any) {
      this.logger.error(`Không ghi được nhật ký đồng ý (${type}, user ${userId}): ${e?.message ?? e}`);
    }
  }

  async getPreference(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { emailUpdatesEnabled: true, promoEmailOptIn: true },
    });
    return {
      emailUpdatesEnabled: user?.emailUpdatesEnabled ?? true,
      promoEmailOptIn: user?.promoEmailOptIn ?? false,
    };
  }

  async setPreference(userId: string, enabled: boolean) {
    await this.prisma.user.update({ where: { id: userId }, data: { emailUpdatesEnabled: enabled } });
    await this.logConsent(userId, 'EMAIL_UPDATES', enabled, 'account');
    return { emailUpdatesEnabled: enabled };
  }

  /** Đồng ý / từ chối email quảng bá (chủ động, mặc định từ chối). */
  async setPromoPreference(userId: string, enabled: boolean) {
    await this.prisma.user.update({ where: { id: userId }, data: { promoEmailOptIn: enabled } });
    await this.logConsent(userId, 'PROMO_EMAIL', enabled, 'account');
    return { promoEmailOptIn: enabled };
  }

  // ─── Khung HTML dùng chung ────────────────────────────────────────────

  private layout(opts: { userId: string; heading: string; intro: string; body: string; cta?: { label: string; url: string } }) {
    const unsub = this.unsubscribeUrl(opts.userId);
    const cta = opts.cta
      ? `<tr><td style="padding:8px 32px 28px;text-align:center;">
           <a href="${esc(opts.cta.url)}" style="display:inline-block;background:#db2777;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 28px;border-radius:8px;">${esc(opts.cta.label)}</a>
         </td></tr>`
      : '';
    return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${esc(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;">
    <tr><td style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
        <tr><td style="background:#111111;padding:18px 32px;">
          <a href="${esc(this.frontendUrl)}" style="color:#ffffff;text-decoration:none;font-size:20px;font-weight:700;letter-spacing:1px;">YÊU</a>
        </td></tr>
        <tr><td style="padding:28px 32px 8px;">
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.35;color:#111111;">${esc(opts.heading)}</h1>
          <p style="margin:0;font-size:15px;line-height:1.6;color:#555555;">${opts.intro}</p>
        </td></tr>
        <tr><td style="padding:12px 32px 16px;">${opts.body}</td></tr>
        ${cta}
        <tr><td style="padding:18px 32px 24px;border-top:1px solid #eeeeee;">
          <p style="margin:0;font-size:12px;line-height:1.6;color:#999999;">
            Bạn nhận email này vì có tài khoản tại <a href="${esc(this.frontendUrl)}" style="color:#999999;">yeuyeu.net</a>.
            Không muốn nhận nữa? <a href="${esc(unsub)}" style="color:#999999;text-decoration:underline;">Huỷ nhận email cập nhật và quảng bá</a>.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  }

  /**
   * Gửi một thư; trả `false` khi SMTP không nhận (đã ghi vào `state`). Bên gọi
   * phải tự hoàn lại mốc "đã gửi" và KHÔNG đếm thư này.
   */
  private async send(
    state: SendState,
    user: { id: string; email: string },
    subject: string,
    html: string,
    text: string,
  ): Promise<boolean> {
    const unsub = this.unsubscribeUrl(user.id);
    try {
      await this.email.sendRaw({
        to: user.email,
        subject,
        html,
        text: `${text}\n\nHuỷ nhận email cập nhật và quảng bá: ${unsub}`,
        headers: { 'List-Unsubscribe': `<${unsub}>` },
      });
      state.streak = 0;
      return true;
    } catch (e: any) {
      state.failed++;
      state.streak++;
      this.logger.warn(`Không gửi được email cập nhật cho người dùng ${user.id}: ${e?.message ?? e}`);
      if (state.streak >= MAX_CONSECUTIVE_SEND_FAILURES) state.aborted = true;
      return false;
    }
  }

  private newSendState(): SendState {
    return { failed: 0, streak: 0, aborted: false };
  }

  /** Ghi một dòng tổng kết lỗi cuối lượt (nếu có). */
  private logSendFailures(label: string, state: SendState) {
    if (state.failed === 0) return;
    this.logger.error(
      `${label}: ${state.failed} thư KHÔNG gửi được` +
        (state.aborted ? ` — dừng lượt sớm vì lỗi ${MAX_CONSECUTIVE_SEND_FAILURES} lần liên tiếp (kiểm tra SMTP / hạn mức gửi)` : ''),
    );
  }

  private storyRow(opts: { title: string; url: string; cover: string | null; line: string }) {
    const cover = opts.cover && /^https:\/\//i.test(opts.cover)
      ? `<td width="56" valign="top" style="padding:0 12px 0 0;"><a href="${esc(opts.url)}"><img src="${esc(opts.cover)}" width="56" height="80" alt="" style="display:block;border-radius:6px;object-fit:cover;"></a></td>`
      : '';
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr>
      ${cover}
      <td valign="top">
        <a href="${esc(opts.url)}" style="color:#111111;text-decoration:none;font-size:15px;font-weight:600;line-height:1.4;">${esc(opts.title)}</a>
        <div style="margin-top:4px;font-size:13px;line-height:1.5;color:#666666;">${opts.line}</div>
      </td>
    </tr></table>`;
  }

  // ─── 1. Email "chương mới" + "truyện nổi bật" ─────────────────────────

  @Cron('0 12 * * *') // 19:00 giờ Việt Nam
  async readerDigestCron() {
    try {
      // Nhiều instance / restart đúng giờ cron: chỉ MỘT nơi gửi (tránh email trùng).
      // Chỉ bỏ lượt khi nơi khác ĐÃ giữ khoá (false). Redis lỗi (null) vẫn gửi — không để mất email cả ngày.
      if ((await this.redis.tryLock(`email:reader-digest:${new Date().toISOString().slice(0, 10)}`, 6 * 60 * 60)) === false) return;
      const res = await this.runReaderDigest(false);
      if (res.enabled) {
        this.logger.log(
          `Email chương mới: ${res.digest} · truyện nổi bật: ${res.winback}${res.capped ? ' (chạm trần mỗi lần chạy)' : ''}` +
            (res.failed ? ` · LỖI gửi: ${res.failed}` : ''),
        );
      }
    } catch (e: any) {
      this.logger.error(`readerDigestCron failed: ${e?.message ?? e}`);
    }
  }

  /** Người nhận hợp lệ cho email không bắt buộc. */
  private recipientWhere() {
    return {
      isActive: true,
      deletedAt: null,
      emailVerified: true,
      emailUpdatesEnabled: true,
    } as const;
  }

  /**
   * Chạy một lượt email cho người đọc. `dryRun` = chỉ đếm (cho admin xem trước
   * khi bật) — không gửi, không ghi mốc, và đếm cả khi cài đặt đang tắt.
   */
  async runReaderDigest(dryRun: boolean): Promise<EmailRunResult> {
    const settings = await this.getSettings();
    if (!settings.digest && !dryRun) {
      return { enabled: false, dryRun, digest: 0, winback: 0, capped: false };
    }

    const now = new Date();
    const lookback = new Date(now.getTime() - DIGEST_LOOKBACK_DAYS * DAY_MS);
    const gapCutoff = new Date(now.getTime() - this.minGapDays * DAY_MS);
    const cap = this.maxPerRun;

    const perUser = await this.collectDigestItems(now, lookback);

    // Người đủ điều kiện nhận lượt này (đã qua giãn cách tối thiểu).
    const userIds = [...perUser.keys()];
    const users: Recipient[] = userIds.length
      ? await this.prisma.user.findMany({
          where: {
            id: { in: userIds },
            ...this.recipientWhere(),
            OR: [{ lastDigestEmailAt: null }, { lastDigestEmailAt: { lt: gapCutoff } }],
          },
          select: { id: true, email: true, username: true, displayName: true, createdAt: true, lastDigestEmailAt: true },
        })
      : [];

    let digest = 0;
    let capped = false;
    const state = this.newSendState();
    const digestSent = new Set<string>();
    for (const user of users) {
      if (state.aborted) break;
      // Chỉ nhắc những gì mới xuất hiện SAU email trước của chính người này.
      const since = user.lastDigestEmailAt && user.lastDigestEmailAt > lookback ? user.lastDigestEmailAt : lookback;
      const items = [...(perUser.get(user.id)?.values() ?? [])]
        .filter((i) => i.newestAt > since)
        .sort((a, b) => b.newestAt.getTime() - a.newestAt.getTime())
        .slice(0, MAX_STORIES_PER_EMAIL);
      if (items.length === 0) continue;
      if (digest >= cap) {
        capped = true;
        break;
      }
      // Đã thử gửi lượt này (kể cả lỗi) thì không gửi thêm "truyện nổi bật".
      digestSent.add(user.id);
      if (!dryRun) {
        if (!(await this.claimDigest(user, now))) continue;
        if (!(await this.sendDigest(state, user, items))) {
          // Thư không đi → trả lại mốc cũ để lượt sau nhắc lại, không tính là đã gửi.
          await this.releaseDigest(user, now);
          continue;
        }
      }
      digest++;
    }

    // Người không có gì để nhắc → "truyện nổi bật tuần" (thưa hơn nhiều).
    let winback = 0;
    if (!capped && !state.aborted) {
      const res = await this.runWinback(now, cap - digest, digestSent, dryRun, state);
      winback = res.sent;
      capped = res.capped;
    }

    this.logSendFailures('Email chương mới / truyện nổi bật', state);
    return {
      enabled: settings.digest,
      dryRun,
      digest,
      winback,
      capped,
      ...(state.failed ? { failed: state.failed, aborted: state.aborted } : {}),
    };
  }

  /** Giành quyền gửi cho người này (chống gửi đôi khi 2 tiến trình cùng chạy). */
  private async claimDigest(user: Recipient, now: Date): Promise<boolean> {
    const res = await this.prisma.user.updateMany({
      where: { id: user.id, lastDigestEmailAt: user.lastDigestEmailAt },
      data: { lastDigestEmailAt: now },
    });
    return res.count === 1;
  }

  /** Hoàn lại mốc "đã gửi" khi thư không đi được (chỉ khi mốc vẫn là của lượt này). */
  private async releaseDigest(user: Recipient, now: Date): Promise<void> {
    try {
      await this.prisma.user.updateMany({
        where: { id: user.id, lastDigestEmailAt: now },
        data: { lastDigestEmailAt: user.lastDigestEmailAt },
      });
    } catch (e: any) {
      this.logger.error(`Không hoàn được mốc email của người dùng ${user.id}: ${e?.message ?? e}`);
    }
  }

  /**
   * Gom "có gì mới" theo người dùng → theo truyện, từ hai nguồn:
   *  (a) thông báo STORY_NEW_CHAPTER chưa đọc (truyện đang THEO DÕI — chính xác
   *      theo thời điểm chương được xuất bản);
   *  (b) chương mới (thứ tự lớn hơn chương đang đọc) của truyện đang ĐỌC DỞ.
   */
  private async collectDigestItems(now: Date, lookback: Date) {
    type Item = DigestItem & { newestAt: Date };
    const perUser = new Map<string, Map<string, Item>>();
    const put = (userId: string, item: Item) => {
      let stories = perUser.get(userId);
      if (!stories) perUser.set(userId, (stories = new Map()));
      const prev = stories.get(item.storySlug);
      if (!prev) {
        stories.set(item.storySlug, item);
        return;
      }
      prev.newCount = Math.max(prev.newCount, item.newCount);
      if (item.newestAt > prev.newestAt) prev.newestAt = item.newestAt;
      if (item.chapterOrder < prev.chapterOrder) {
        prev.chapterOrder = item.chapterOrder;
        prev.chapterSlug = item.chapterSlug;
        prev.chapterTitle = item.chapterTitle;
      }
    };

    // Chương mới xuất bản gần đây của các truyện đủ điều kiện, gom theo truyện.
    // Chapter không có cột "ngày xuất bản": chương hẹn giờ được tạo từ trước
    // rồi cron mới bật isPublished (scheduledPublishAt giữ nguyên sau khi đăng),
    // nên thời điểm ra chương = scheduledPublishAt nếu có, không thì createdAt.
    const rawChapters = await this.prisma.chapter.findMany({
      where: {
        isPublished: true,
        OR: [{ createdAt: { gte: lookback } }, { scheduledPublishAt: { gte: lookback } }],
        story: EMAIL_STORY_WHERE,
      },
      select: {
        slug: true,
        title: true,
        order: true,
        createdAt: true,
        scheduledPublishAt: true,
        storyId: true,
        story: { select: { slug: true, title: true, coverImage: true, authorId: true } },
      },
      orderBy: { order: 'asc' },
      take: 5000,
    });
    const chapters = rawChapters
      .map((c) => ({
        ...c,
        publishedAt: c.scheduledPublishAt && c.scheduledPublishAt > c.createdAt ? c.scheduledPublishAt : c.createdAt,
      }))
      .filter((c) => c.publishedAt >= lookback && c.publishedAt <= now);
    const byStoryId = new Map<string, typeof chapters>();
    const bySlugPair = new Map<string, (typeof chapters)[number]>();
    for (const c of chapters) {
      const list = byStoryId.get(c.storyId);
      if (list) list.push(c);
      else byStoryId.set(c.storyId, [c]);
      bySlugPair.set(`${c.story.slug}/${c.slug}`, c);
    }
    if (chapters.length === 0) return perUser;

    // (a) Thông báo "chương mới" chưa đọc.
    const recipients = await this.prisma.notificationRecipient.findMany({
      where: {
        isRead: false,
        createdAt: { gte: lookback },
        notification: { type: NotificationType.STORY_NEW_CHAPTER, isActive: true },
      },
      select: { userId: true, createdAt: true, notification: { select: { actionUrl: true } } },
      take: 20000,
    });
    for (const r of recipients) {
      const m = /^\/truyen\/([^/]+)\/chuong\/([^/?#]+)/.exec(r.notification.actionUrl || '');
      if (!m) continue;
      const chapter = bySlugPair.get(`${m[1]}/${m[2]}`);
      if (!chapter) continue; // truyện đã ẩn / 18+ / chương đã gỡ
      put(r.userId, {
        storyTitle: chapter.story.title,
        storySlug: chapter.story.slug,
        coverImage: chapter.story.coverImage,
        chapterTitle: chapter.title,
        chapterSlug: chapter.slug,
        chapterOrder: chapter.order,
        newCount: 1,
        newestAt: r.createdAt,
      });
    }
    // Nhiều thông báo cùng truyện → đếm lại số chương mới cho đúng.
    const notifCount = new Map<string, number>();
    for (const r of recipients) {
      const m = /^\/truyen\/([^/]+)\/chuong\/([^/?#]+)/.exec(r.notification.actionUrl || '');
      if (!m || !bySlugPair.has(`${m[1]}/${m[2]}`)) continue;
      const key = `${r.userId}|${m[1]}`;
      notifCount.set(key, (notifCount.get(key) ?? 0) + 1);
    }
    for (const [key, count] of notifCount) {
      const [userId, slug] = key.split('|');
      const item = perUser.get(userId)?.get(slug);
      if (item) item.newCount = Math.max(item.newCount, count);
    }

    // (b) Truyện đang đọc dở có chương mới hơn chương đang đọc.
    const histories = await this.prisma.readingHistory.findMany({
      where: {
        storyId: { in: [...byStoryId.keys()] },
        lastRead: { gte: new Date(now.getTime() - READING_ACTIVE_DAYS * DAY_MS) },
      },
      select: { userId: true, storyId: true, lastRead: true, chapter: { select: { order: true } } },
      take: 50000,
    });
    for (const h of histories) {
      const list = byStoryId.get(h.storyId);
      if (!list || list.length === 0) continue;
      if (list[0].story.authorId === h.userId) continue; // không nhắc tác giả về truyện của chính họ
      // Chương mới = thứ tự lớn hơn chương đang đọc VÀ đăng sau lần đọc gần nhất.
      const fresh = list.filter((c) => c.order > (h.chapter?.order ?? 0) && c.publishedAt > h.lastRead);
      if (fresh.length === 0) continue;
      const first = fresh[0];
      put(h.userId, {
        storyTitle: first.story.title,
        storySlug: first.story.slug,
        coverImage: first.story.coverImage,
        chapterTitle: first.title,
        chapterSlug: first.slug,
        chapterOrder: first.order,
        newCount: fresh.length,
        newestAt: fresh.reduce((max, c) => (c.publishedAt > max ? c.publishedAt : max), fresh[0].publishedAt),
      });
    }
    return perUser;
  }

  private async sendDigest(state: SendState, user: Recipient, items: DigestItem[]): Promise<boolean> {
    const name = user.displayName || user.username;
    const total = items.reduce((sum, i) => sum + i.newCount, 0);
    const subject =
      items.length === 1
        ? `"${items[0].storyTitle}" có ${items[0].newCount > 1 ? `${items[0].newCount} chương mới` : 'chương mới'}`
        : `${total} chương mới từ ${items.length} truyện bạn đang đọc`;
    const rows = items
      .map((i) =>
        this.storyRow({
          title: i.storyTitle,
          url: `${this.frontendUrl}/truyen/${i.storySlug}/chuong/${i.chapterSlug}`,
          cover: i.coverImage,
          line:
            i.newCount > 1
              ? `${i.newCount} chương mới, bắt đầu từ <strong>${esc(i.chapterTitle)}</strong>`
              : `Chương mới: <strong>${esc(i.chapterTitle)}</strong>`,
        }),
      )
      .join('');
    const html = this.layout({
      userId: user.id,
      heading: 'Truyện bạn đang đọc có chương mới',
      intro: `Chào ${esc(name)}, đây là những chương mới ra kể từ lần gần nhất bạn ghé YÊU.`,
      body: rows,
      cta: { label: 'Đọc tiếp', url: `${this.frontendUrl}/truyen/${items[0].storySlug}/chuong/${items[0].chapterSlug}` },
    });
    const text =
      `Chào ${name},\n\nTruyện bạn đang đọc có chương mới:\n` +
      items
        .map((i) => `- ${i.storyTitle}: ${i.chapterTitle} — ${this.frontendUrl}/truyen/${i.storySlug}/chuong/${i.chapterSlug}`)
        .join('\n');
    return this.send(state, user, subject, html, text);
  }

  /** Top truyện tuần (theo lượt xem thật trong 7 ngày; thiếu thì bù theo tổng lượt xem). */
  private async topStoriesOfWeek(now: Date, limit: number) {
    const since = new Date(now.getTime() - 7 * DAY_MS);
    const rows: any[] = await (this.prisma.viewLog.groupBy as any)({
      by: ['storyId'],
      where: { createdAt: { gte: since }, storyId: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { storyId: 'desc' } },
      take: limit * 4,
    });
    const ids = rows.map((r) => r.storyId as string);
    const found = await this.prisma.story.findMany({
      where: { id: { in: ids }, ...EMAIL_STORY_WHERE },
      select: { id: true, title: true, slug: true, coverImage: true, authorName: true, description: true },
    });
    const byId = new Map(found.map((s) => [s.id, s]));
    const ordered = ids.map((id) => byId.get(id)).filter((s): s is (typeof found)[number] => !!s);
    if (ordered.length < limit) {
      const extra = await this.prisma.story.findMany({
        where: { ...EMAIL_STORY_WHERE, id: { notIn: ordered.map((s) => s.id) } },
        select: { id: true, title: true, slug: true, coverImage: true, authorName: true, description: true },
        orderBy: { viewCount: 'desc' },
        take: limit - ordered.length,
      });
      ordered.push(...extra);
    }
    return ordered.slice(0, limit);
  }

  private async runWinback(now: Date, budget: number, exclude: Set<string>, dryRun: boolean, state: SendState) {
    if (budget <= 0) return { sent: 0, capped: true };
    const gapCutoff = new Date(now.getTime() - WINBACK_GAP_DAYS * DAY_MS);
    const activeCutoff = new Date(now.getTime() - WINBACK_ACTIVE_DAYS * DAY_MS);
    const candidates: Recipient[] = await this.prisma.user.findMany({
      where: {
        ...this.recipientWhere(),
        // Email quảng bá: chỉ người đã đồng ý chủ động (ND 330/2026 Điều 37), độc lập với
        // công tắc "email cập nhật" (link huỷ trong thư [QC] tắt cả hai).
        emailUpdatesEnabled: undefined,
        promoEmailOptIn: true,
        id: { notIn: [...exclude] },
        createdAt: { lt: new Date(now.getTime() - WINBACK_MIN_ACCOUNT_AGE_DAYS * DAY_MS) },
        AND: [
          { OR: [{ lastDigestEmailAt: null }, { lastDigestEmailAt: { lt: gapCutoff } }] },
          // Còn dấu hiệu hoạt động gần đây: mới đăng ký hoặc có đọc trong 90 ngày.
          { OR: [{ createdAt: { gte: activeCutoff } }, { readingHistory: { some: { lastRead: { gte: activeCutoff } } } }] },
          // Đang đọc đều trong 7 ngày qua thì không cần kéo lại.
          { readingHistory: { none: { lastRead: { gte: new Date(now.getTime() - 7 * DAY_MS) } } } },
        ],
      },
      select: { id: true, email: true, username: true, displayName: true, createdAt: true, lastDigestEmailAt: true },
      orderBy: { createdAt: 'desc' },
      take: budget + 1,
    });
    if (candidates.length === 0) return { sent: 0, capped: false };
    const capped = candidates.length > budget;
    const batch = candidates.slice(0, budget);
    if (dryRun) return { sent: batch.length, capped };

    const stories = await this.topStoriesOfWeek(now, MAX_STORIES_PER_EMAIL);
    if (stories.length === 0) return { sent: 0, capped: false };
    let sent = 0;
    for (const user of batch) {
      if (state.aborted) break;
      if (!(await this.claimDigest(user, now))) continue;
      const name = user.displayName || user.username;
      const rows = stories
        .map((s) =>
          this.storyRow({
            title: s.title,
            url: `${this.frontendUrl}/truyen/${s.slug}`,
            cover: s.coverImage,
            line: esc(s.authorName ? `Tác giả: ${s.authorName}` : (s.description || '').slice(0, 90)),
          }),
        )
        .join('');
      const html = this.layout({
        userId: user.id,
        heading: 'Truyện đang được đọc nhiều tuần này',
        intro: `[QC] Chào ${esc(name)}, đây là những truyện được đọc nhiều nhất trên YÊU trong 7 ngày qua. Bạn nhận thư quảng bá này vì đã đồng ý nhận; tắt bất cứ lúc nào ở link bên dưới.`,
        body: rows,
        cta: { label: 'Xem bảng xếp hạng', url: `${this.frontendUrl}/bang-xep-hang` },
      });
      const text =
        `[QC] Chào ${name},\n\nTruyện được đọc nhiều tuần này trên YÊU:\n` +
        stories.map((s) => `- ${s.title} — ${this.frontendUrl}/truyen/${s.slug}`).join('\n');
      if (!(await this.send(state, user, '[QC] Truyện đang được đọc nhiều tuần này trên YÊU', html, text))) {
        await this.releaseDigest(user, now);
        continue;
      }
      sent++;
    }
    return { sent, capped };
  }

  // ─── 2. Báo cáo tuần cho tác giả ──────────────────────────────────────

  @Cron('0 2 * * 1') // 09:00 thứ Hai giờ Việt Nam
  async authorReportCron() {
    try {
      // Chặn chạy đôi (nhiều instance / restart đúng giờ cron).
      const key = `email:author-report:${new Date().toISOString().slice(0, 10)}`;
      // Báo cáo tác giả KHÔNG có mốc chống trùng theo người → Redis lỗi (null) thì bỏ lượt (báo error), tránh gửi đôi.
      const lock = await this.redis.tryLock(key, 6 * 60 * 60);
      if (lock === false) {
        this.logger.log('Báo cáo tuần tác giả: nơi khác đã giữ khoá, bỏ qua lượt này.');
        return;
      }
      if (lock === null) {
        this.logger.error('Báo cáo tuần tác giả: Redis lỗi nên CHƯA gửi báo cáo tuần này (hiện chưa có công cụ gửi bù; lượt kế tiếp là 09:00 thứ Hai tuần sau).');
        return;
      }
      const res = await this.runAuthorReport(false);
      if (res.enabled) {
        this.logger.log(
          `Báo cáo tuần tác giả: ${res.authorReport}${res.capped ? ' (chạm trần mỗi lần chạy)' : ''}` +
            (res.failed ? ` · LỖI gửi: ${res.failed}` : ''),
        );
      }
    } catch (e: any) {
      this.logger.error(`authorReportCron failed: ${e?.message ?? e}`);
    }
  }

  async runAuthorReport(dryRun: boolean): Promise<EmailRunResult> {
    const settings = await this.getSettings();
    if (!settings.authorReport && !dryRun) {
      return { enabled: false, dryRun, authorReport: 0, capped: false };
    }
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const twoWeeksAgo = new Date(now.getTime() - 14 * DAY_MS);

    const stories = await this.prisma.story.findMany({
      where: PUBLIC_STORY_WHERE,
      select: { id: true, title: true, slug: true, authorId: true },
    });
    if (stories.length === 0) return { enabled: settings.authorReport, dryRun, authorReport: 0, capped: false };
    const storyAuthor = new Map(stories.map((s) => [s.id, s.authorId]));

    const countBy = async (model: 'viewLog' | 'follow' | 'rating', where: any) => {
      const rows: any[] = await (this.prisma[model] as any).groupBy({
        by: ['storyId'],
        where,
        _count: { _all: true },
      });
      return new Map<string, number>(rows.map((r) => [r.storyId as string, r._count._all as number]));
    };

    const [views, prevViews, follows, weekComments, ratings, authorFollows, lastChapters] = await Promise.all([
      countBy('viewLog', { createdAt: { gte: weekAgo }, storyId: { not: null } }),
      countBy('viewLog', { createdAt: { gte: twoWeeksAgo, lt: weekAgo }, storyId: { not: null } }),
      countBy('follow', { createdAt: { gte: weekAgo } }),
      // Bình luận gắn vào truyện HOẶC vào chương (bình luận chương có storyId = null).
      this.prisma.comment.findMany({
        where: { createdAt: { gte: weekAgo }, isDeleted: false },
        select: { userId: true, storyId: true, chapter: { select: { storyId: true } } },
        take: 20000,
      }),
      countBy('rating', { createdAt: { gte: weekAgo } }),
      this.prisma.authorFollow.groupBy({
        by: ['authorId'],
        where: { createdAt: { gte: weekAgo } },
        _count: { _all: true },
      }),
      this.prisma.chapter.groupBy({
        by: ['storyId'],
        where: { isPublished: true },
        _max: { createdAt: true, scheduledPublishAt: true },
      }),
    ]);
    // Không tính bình luận của chính tác giả trên truyện của họ.
    const comments = new Map<string, number>();
    for (const c of weekComments) {
      const storyId = c.storyId ?? c.chapter?.storyId;
      if (!storyId || storyAuthor.get(storyId) === c.userId) continue;
      comments.set(storyId, (comments.get(storyId) ?? 0) + 1);
    }
    const newAuthorFollowers = new Map(authorFollows.map((r) => [r.authorId, r._count._all]));
    // Chương hẹn giờ: thời điểm ra chương là scheduledPublishAt (xem collectDigestItems).
    const lastChapterAt = new Map(
      lastChapters.map((r) => {
        const created = r._max.createdAt;
        const scheduled = r._max.scheduledPublishAt;
        return [r.storyId, scheduled && (!created || scheduled > created) ? scheduled : created] as const;
      }),
    );

    interface AuthorAgg {
      views: number;
      prevViews: number;
      follows: number;
      comments: number;
      ratings: number;
      lastChapterAt: Date | null;
      stories: { title: string; slug: string; views: number }[];
    }
    const perAuthor = new Map<string, AuthorAgg>();
    for (const s of stories) {
      let agg = perAuthor.get(s.authorId);
      if (!agg) {
        agg = { views: 0, prevViews: 0, follows: 0, comments: 0, ratings: 0, lastChapterAt: null, stories: [] };
        perAuthor.set(s.authorId, agg);
      }
      const v = views.get(s.id) ?? 0;
      agg.views += v;
      agg.prevViews += prevViews.get(s.id) ?? 0;
      agg.follows += follows.get(s.id) ?? 0;
      agg.comments += comments.get(s.id) ?? 0;
      agg.ratings += ratings.get(s.id) ?? 0;
      const last = lastChapterAt.get(s.id) ?? null;
      if (last && (!agg.lastChapterAt || last > agg.lastChapterAt)) agg.lastChapterAt = last;
      agg.stories.push({ title: s.title, slug: s.slug, views: v });
    }

    // Tuần không có gì (0 lượt đọc, 0 tương tác) thì không gửi — email toàn số 0 chỉ làm nản.
    const activeAuthorIds = [...perAuthor.entries()]
      .filter(([id, a]) => a.views + a.follows + a.comments + a.ratings + (newAuthorFollowers.get(id) ?? 0) > 0)
      .map(([id]) => id);
    if (activeAuthorIds.length === 0) return { enabled: settings.authorReport, dryRun, authorReport: 0, capped: false };

    const cap = this.maxPerRun;
    const authors = await this.prisma.user.findMany({
      where: { id: { in: activeAuthorIds }, ...this.recipientWhere() },
      select: { id: true, email: true, username: true, displayName: true },
      take: cap + 1,
    });
    const capped = authors.length > cap;
    const batch = authors.slice(0, cap);
    if (dryRun) return { enabled: settings.authorReport, dryRun, authorReport: batch.length, capped };

    const state = this.newSendState();
    let sentReports = 0;
    for (const author of batch) {
      if (state.aborted) break;
      const agg = perAuthor.get(author.id)!;
      const followers = newAuthorFollowers.get(author.id) ?? 0;
      const name = author.displayName || author.username;
      const trend =
        agg.prevViews > 0
          ? agg.views >= agg.prevViews
            ? `tăng ${fmt(Math.round(((agg.views - agg.prevViews) / agg.prevViews) * 100))}% so với tuần trước`
            : `giảm ${fmt(Math.round(((agg.prevViews - agg.views) / agg.prevViews) * 100))}% so với tuần trước`
          : '';
      const stat = (label: string, value: number) =>
        `<td width="50%" style="padding:10px 12px;background:#fafafa;border:4px solid #ffffff;border-radius:10px;">
           <div style="font-size:22px;font-weight:700;color:#111111;">${fmt(value)}</div>
           <div style="font-size:12px;color:#777777;margin-top:2px;">${label}</div>
         </td>`;
      const top = [...agg.stories].sort((a, b) => b.views - a.views).filter((s) => s.views > 0).slice(0, 3);
      const topHtml = top.length
        ? `<p style="margin:18px 0 8px;font-size:14px;font-weight:600;color:#111111;">Truyện được đọc nhiều nhất</p>` +
          top
            .map(
              (s) =>
                `<div style="font-size:14px;line-height:1.7;color:#444444;"><a href="${esc(`${this.frontendUrl}/truyen/${s.slug}`)}" style="color:#111111;text-decoration:none;">${esc(s.title)}</a> — ${fmt(s.views)} lượt đọc</div>`,
            )
            .join('')
        : '';
      const idleDays = agg.lastChapterAt ? Math.floor((now.getTime() - agg.lastChapterAt.getTime()) / DAY_MS) : null;
      const nudge =
        idleDays !== null && idleDays >= 7
          ? `<p style="margin:18px 0 0;font-size:14px;line-height:1.6;color:#555555;">Chương gần nhất của bạn đăng cách đây ${idleDays} ngày. Độc giả đang theo dõi sẽ nhận thông báo ngay khi bạn đăng chương mới.</p>`
          : '';
      const body = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr>${stat('Lượt đọc', agg.views)}${stat('Người theo dõi mới', agg.follows + followers)}</tr>
          <tr>${stat('Bình luận mới', agg.comments)}${stat('Đánh giá mới', agg.ratings)}</tr>
        </table>${topHtml}${nudge}`;
      const html = this.layout({
        userId: author.id,
        heading: 'Truyện của bạn tuần qua',
        intro: `Chào ${esc(name)}, đây là kết quả 7 ngày qua của các truyện bạn đăng trên YÊU${trend ? ` — lượt đọc ${trend}` : ''}.`,
        body,
        cta: { label: 'Mở bảng điều khiển tác giả', url: `${this.frontendUrl}/tac-gia` },
      });
      const text =
        `Chào ${name},\n\nTruyện của bạn 7 ngày qua trên YÊU:\n` +
        `- Lượt đọc: ${fmt(agg.views)}${trend ? ` (${trend})` : ''}\n` +
        `- Người theo dõi mới: ${fmt(agg.follows + followers)}\n` +
        `- Bình luận mới: ${fmt(agg.comments)}\n` +
        `- Đánh giá mới: ${fmt(agg.ratings)}\n\n${this.frontendUrl}/tac-gia`;
      if (await this.send(state, author, `Truyện của bạn tuần qua: ${fmt(agg.views)} lượt đọc`, html, text)) sentReports++;
    }
    this.logSendFailures('Báo cáo tuần tác giả', state);
    return {
      enabled: settings.authorReport,
      dryRun,
      authorReport: sentReports,
      capped,
      ...(state.failed ? { failed: state.failed, aborted: state.aborted } : {}),
    };
  }

  /** Admin xem trước: nếu bật thì lượt chạy kế tiếp gửi bao nhiêu email. */
  async preview() {
    const [reader, author] = await Promise.all([this.runReaderDigest(true), this.runAuthorReport(true)]);
    return {
      digestEnabled: reader.enabled,
      authorReportEnabled: author.enabled,
      digest: reader.digest ?? 0,
      winback: reader.winback ?? 0,
      authorReport: author.authorReport ?? 0,
      maxPerRun: this.maxPerRun,
      minGapDays: this.minGapDays,
    };
  }
}
