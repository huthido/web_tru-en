import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { StoryMaturity, StoryPromotionSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WalletService } from '../wallet/wallet.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PUBLIC_STORY_WHERE } from '../stories/stories.service';
import { storyCardSelect } from '../prisma/prisma.helpers';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Một lần mua tối đa bấy nhiêu ngày. */
export const PROMOTION_MAX_DAYS_PER_BUY = 30;
/** Một truyện không được xếp trước quá bấy nhiêu ngày quảng bá (tính từ bây giờ). */
const PROMOTION_MAX_AHEAD_DAYS = 60;
const FEATURED_TTL_MS = 60 * 1000;

/** Chỉ truyện công khai, phù hợp mọi lứa tuổi mới được quảng bá (Families Policy). */
const PROMOTABLE_STORY_WHERE = {
  ...PUBLIC_STORY_WHERE,
  maturity: StoryMaturity.ALL,
} as const;

/**
 * Quảng bá truyện: trả yêu để truyện hiện ở mục "Được quảng bá" (trang chủ +
 * bảng tin Nghệ thuật) trong N ngày. Tác giả tự đẩy truyện mình hoặc độc giả
 * đẩy giúp truyện mình thích đều được.
 *
 * Luật chính:
 *  - Bật/tắt + giá/ngày + số truyện chạy cùng lúc tối đa nằm ở Settings.
 *  - Chỉ nhận yêu nạp/yêu doanh thu (WalletService.chargeStoryPromotion) — không
 *    nhận yêu thưởng.
 *  - Truyện đang có đợt chạy/đã xếp lịch thì đợt mới NỐI TIẾP sau đợt cuối.
 *  - Hết chỗ (đủ storyPromotionMaxActive truyện đang chạy) thì chỉ truyện đang
 *    chạy mới gia hạn được; truyện mới phải chờ.
 *  - Không hoàn yêu khi truyện bị gỡ/ẩn giữa chừng (truyện ẩn tự rớt khỏi mục).
 */
@Injectable()
export class StoryPromotionsService {
  private readonly logger = new Logger(StoryPromotionsService.name);
  private featuredCache: { at: number; items: any[] } | null = null;

  constructor(
    private prisma: PrismaService,
    private wallet: WalletService,
    private notifications: NotificationsService,
  ) {}

  private async getConfig() {
    const s = await this.prisma.settings.findFirst({
      select: {
        storyPromotionEnabled: true,
        storyPromotionPricePerDay: true,
        storyPromotionMaxActive: true,
        storyPromotionFreeDays: true,
      },
    });
    return {
      enabled: s?.storyPromotionEnabled === true,
      pricePerDay: Math.max(1, s?.storyPromotionPricePerDay ?? 20),
      maxActive: Math.max(1, s?.storyPromotionMaxActive ?? 10),
      freeDays: Math.max(0, Math.min(s?.storyPromotionFreeDays ?? 0, PROMOTION_MAX_DAYS_PER_BUY)),
    };
  }

  /** Số TRUYỆN đang được quảng bá tại thời điểm `now`. */
  private async countActiveStories(now: Date, db: Pick<PrismaService, 'storyPromotion'> = this.prisma) {
    const rows = await db.storyPromotion.findMany({
      where: { startsAt: { lte: now }, endsAt: { gt: now } },
      distinct: ['storyId'],
      select: { storyId: true },
    });
    return rows.length;
  }

  /** Thông tin cho hộp thoại "Quảng bá" ở trang truyện. */
  async getStoryInfo(storyId: string) {
    const cfg = await this.getConfig();
    const now = new Date();
    const [story, last, activeStories] = await Promise.all([
      this.prisma.story.findFirst({
        where: { id: storyId, ...PROMOTABLE_STORY_WHERE },
        select: { id: true },
      }),
      this.prisma.storyPromotion.findFirst({
        where: { storyId, endsAt: { gt: now } },
        orderBy: { endsAt: 'desc' },
        select: { endsAt: true },
      }),
      this.countActiveStories(now),
    ]);
    const promotedUntil = last?.endsAt ?? null;
    const aheadDays = promotedUntil ? Math.ceil((promotedUntil.getTime() - now.getTime()) / DAY_MS) : 0;
    return {
      enabled: cfg.enabled,
      eligible: !!story,
      pricePerDay: cfg.pricePerDay,
      maxDays: Math.max(0, Math.min(PROMOTION_MAX_DAYS_PER_BUY, PROMOTION_MAX_AHEAD_DAYS - aheadDays)),
      promotedUntil,
      /** Còn chỗ cho truyện CHƯA chạy quảng bá; truyện đang chạy luôn gia hạn được. */
      slotsLeft: Math.max(0, cfg.maxActive - activeStories),
    };
  }

  /** Mua `days` ngày quảng bá cho truyện. Trả về đợt vừa tạo + số dư mới. */
  async buy(userId: string, storyId: string, days: number) {
    if (!Number.isInteger(days) || days < 1 || days > PROMOTION_MAX_DAYS_PER_BUY) {
      throw new BadRequestException(`Số ngày quảng bá phải từ 1 đến ${PROMOTION_MAX_DAYS_PER_BUY}`);
    }
    const cfg = await this.getConfig();
    if (!cfg.enabled) throw new ForbiddenException('Tính năng quảng bá truyện đang tắt');

    const story = await this.prisma.story.findFirst({
      where: { id: storyId, ...PROMOTABLE_STORY_WHERE },
      select: { id: true, title: true, slug: true, authorId: true },
    });
    if (!story) {
      throw new NotFoundException('Truyện không tồn tại hoặc chưa đủ điều kiện quảng bá');
    }

    const cost = cfg.pricePerDay * days;
    const result = await this.prisma.$transaction(async (tx) => {
      // Khoá chung cho mọi lượt mua (lượt mua thưa nên không nghẽn): hai lần mua
      // song song cho cùng truyện phải nối đuôi nhau chứ không chồng lên nhau,
      // và hai truyện khác nhau không cùng lọt qua bước đếm chỗ trống.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('story-promotions'))`;
      const now = new Date();
      const last = await tx.storyPromotion.findFirst({
        where: { storyId: story.id, endsAt: { gt: now } },
        orderBy: { endsAt: 'desc' },
        select: { endsAt: true },
      });
      if (!last) {
        const active = await this.countActiveStories(now, tx as any);
        if (active >= cfg.maxActive) {
          throw new BadRequestException(
            'Mục quảng bá đã đủ chỗ. Bạn thử lại sau khi có truyện hết đợt nhé.',
          );
        }
      }
      const startsAt = last?.endsAt ?? now;
      const endsAt = new Date(startsAt.getTime() + days * DAY_MS);
      if (endsAt.getTime() - now.getTime() > PROMOTION_MAX_AHEAD_DAYS * DAY_MS) {
        throw new BadRequestException(
          `Truyện này đã được xếp quảng bá gần đủ ${PROMOTION_MAX_AHEAD_DAYS} ngày tới — chọn ít ngày hơn.`,
        );
      }
      const promotion = await tx.storyPromotion.create({
        data: {
          storyId: story.id,
          buyerId: userId,
          days,
          coinsPaid: cost,
          source: StoryPromotionSource.PAID,
          startsAt,
          endsAt,
        },
      });
      const wallet = await this.wallet.chargeStoryPromotion(
        tx,
        userId,
        cost,
        `Quảng bá truyện "${story.title}" ${days} ngày`,
        promotion.id,
      );
      return { promotion, newBalance: wallet.balance };
    });

    this.featuredCache = null;
    // Độc giả đẩy giúp → báo tác giả biết (một lý do để tác giả quay lại).
    if (story.authorId !== userId) {
      this.notifications
        .notifyUser(story.authorId, {
          title: 'Truyện của bạn được quảng bá',
          content: `Một độc giả vừa trả yêu để quảng bá "${story.title}" trong ${days} ngày.`,
          actionUrl: `/truyen/${story.slug}`,
        })
        .catch((e) => this.logger.warn(`notify author promoted failed: ${e?.message}`));
    }
    return result;
  }

  /**
   * Truyện đang được quảng bá (xáo ngẫu nhiên, cache 60 giây). Truyện đã ẩn /
   * chuyển 18+ sau khi mua tự rớt khỏi danh sách.
   */
  async listFeatured(limit = 10) {
    const now = Date.now();
    if (!this.featuredCache || now - this.featuredCache.at > FEATURED_TTL_MS) {
      const cfg = await this.getConfig();
      let items: any[] = [];
      if (cfg.enabled) {
        const at = new Date();
        const active = await this.prisma.storyPromotion.findMany({
          where: { startsAt: { lte: at }, endsAt: { gt: at } },
          distinct: ['storyId'],
          select: { storyId: true },
          take: 200,
        });
        if (active.length > 0) {
          items = await this.prisma.story.findMany({
            where: { id: { in: active.map((a) => a.storyId) }, ...PROMOTABLE_STORY_WHERE },
            select: { ...storyCardSelect, description: true },
          });
        }
      }
      this.featuredCache = { at: now, items };
    }
    const shuffled = [...this.featuredCache.items];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled.slice(0, Math.max(1, Math.min(limit, 20)));
  }

  /** Các đợt quảng bá người dùng đã mua. */
  async listMine(userId: string) {
    return this.prisma.storyPromotion.findMany({
      where: { buyerId: userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { story: { select: { id: true, title: true, slug: true, coverImage: true } } },
    });
  }

  // ─── Admin ────────────────────────────────────────────────────────────

  async adminList(limit = 100) {
    return this.prisma.storyPromotion.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.max(1, Math.min(limit, 300)),
      include: {
        story: { select: { id: true, title: true, slug: true, authorName: true } },
        buyer: { select: { id: true, username: true, displayName: true } },
      },
    });
  }

  /** Admin cấp quảng bá miễn phí (không trừ yêu, không tính giới hạn chỗ). */
  async adminGrant(storyIdOrSlug: string, days: number) {
    if (!Number.isInteger(days) || days < 1 || days > PROMOTION_MAX_DAYS_PER_BUY) {
      throw new BadRequestException(`Số ngày quảng bá phải từ 1 đến ${PROMOTION_MAX_DAYS_PER_BUY}`);
    }
    const story = await this.prisma.story.findFirst({
      where: { OR: [{ id: storyIdOrSlug }, { slug: storyIdOrSlug }], ...PROMOTABLE_STORY_WHERE },
      select: { id: true },
    });
    if (!story) throw new NotFoundException('Truyện không tồn tại, chưa công khai hoặc là truyện 18+');
    const promotion = await this.createFree(story.id, days);
    this.featuredCache = null;
    return promotion;
  }

  /**
   * Admin gỡ một đợt: kết thúc ngay (KHÔNG hoàn yêu — hoàn tay qua điều chỉnh
   * ví nếu cần). Giữ lại hàng để còn lịch sử, và để truyện mới đã bị gỡ đợt
   * tặng không được cron tặng lại.
   */
  async adminCancel(id: string) {
    const existing = await this.prisma.storyPromotion.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Không tìm thấy đợt quảng bá');
    const now = new Date();
    if (existing.endsAt > now) {
      await this.prisma.storyPromotion.update({
        where: { id },
        data: { endsAt: now, ...(existing.startsAt > now ? { startsAt: now } : {}) },
      });
    }
    this.featuredCache = null;
    return { deleted: true, coinsPaid: existing.coinsPaid, buyerId: existing.buyerId };
  }

  private async createFree(storyId: string, days: number) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('story-promotions'))`;
      const now = new Date();
      const last = await tx.storyPromotion.findFirst({
        where: { storyId, endsAt: { gt: now } },
        orderBy: { endsAt: 'desc' },
        select: { endsAt: true },
      });
      const startsAt = last?.endsAt ?? now;
      return tx.storyPromotion.create({
        data: {
          storyId,
          days,
          coinsPaid: 0,
          source: StoryPromotionSource.FREE,
          startsAt,
          endsAt: new Date(startsAt.getTime() + days * DAY_MS),
        },
      });
    });
  }

  /**
   * Tặng quảng bá miễn phí cho truyện vừa được duyệt lần đầu (Settings
   * .storyPromotionFreeDays > 0). Chạy theo cron thay vì móc vào luồng duyệt:
   * có nhiều đường xuất bản (admin duyệt tay, tự duyệt, admin tự đăng) và việc
   * tặng không được làm hỏng bất kỳ đường nào. Idempotent — chỉ tặng truyện
   * CHƯA TỪNG có đợt quảng bá nào, xuất bản trong 48 giờ qua.
   */
  @Cron('*/15 * * * *')
  async grantFreeForNewStories() {
    try {
      const cfg = await this.getConfig();
      if (!cfg.enabled || cfg.freeDays <= 0) return;
      const since = new Date(Date.now() - 2 * DAY_MS);
      const stories = await this.prisma.story.findMany({
        where: {
          ...PROMOTABLE_STORY_WHERE,
          publishedAt: { gte: since },
          promotions: { none: {} },
        },
        select: { id: true, title: true, slug: true, authorId: true },
        take: 50,
      });
      for (const story of stories) {
        await this.createFree(story.id, cfg.freeDays);
        this.notifications
          .notifyUser(story.authorId, {
            title: 'Truyện mới của bạn đang được quảng bá',
            content: `"${story.title}" được tặng ${cfg.freeDays} ngày ở mục "Được quảng bá" trên trang chủ.`,
            actionUrl: `/truyen/${story.slug}`,
          })
          .catch((e) => this.logger.warn(`notify free promotion failed: ${e?.message}`));
      }
      if (stories.length > 0) {
        this.featuredCache = null;
        this.logger.log(`Tặng quảng bá miễn phí ${cfg.freeDays} ngày cho ${stories.length} truyện mới`);
      }
    } catch (e: any) {
      this.logger.error(`grantFreeForNewStories failed: ${e?.message ?? e}`);
    }
  }
}
