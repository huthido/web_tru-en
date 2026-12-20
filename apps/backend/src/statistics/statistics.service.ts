import { Injectable, Logger, Optional } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { ApprovalStatus } from '@prisma/client';

/** Cùng một khách mở lại cùng trang trong khoảng này chỉ tính 1 lượt. */
const VIEW_DEDUPE_SEC = 30 * 60;
/** Trần lượt xem được tính cho một truyện từ một IP trong một giờ. */
const VIEW_IP_STORY_MAX = 30;
const VIEW_IP_WINDOW_SEC = 60 * 60;
const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|headless|lighthouse|preview|python-|curl\/|wget\//i;

@Injectable()
export class StatisticsService {
  private readonly logger = new Logger(StatisticsService.name);
  private lastViewWriteWarnAt = 0;

  constructor(
    private prisma: PrismaService,
    @Optional() private redis?: RedisService,
  ) { }

  /**
   * Ghi 1 lượt XEM thật từ trình duyệt (trang chi tiết truyện hoặc trang đọc
   * chương) vào `view_logs`. Đây là NGUỒN DUY NHẤT của view_logs: trang truyện
   * và trang chương được Next.js cache (ISR) nên số lần backend nhận GET không
   * phản ánh số người mở trang — chỉ tín hiệu do JS phía client gửi mới đúng.
   *
   * `visitorId` là mã ngẫu nhiên trình duyệt tự sinh (localStorage), chỉ lưu
   * dạng băm — đủ để đếm người đọc khác nhau mỗi ngày mà không cần IP (IP thật
   * bị mất sau proxy). Không có mã = không ghi (bot không chạy JS, script lạ).
   * Bộ đếm Story.viewCount / Chapter.viewCount KHÔNG đổi ở đây.
   *
   * Chống thổi số (mã khách do client tự đặt nên KHÔNG đủ tin để khử trùng):
   *  - route có @Throttle riêng — theo tài khoản nếu đăng nhập, theo IP nếu là
   *    khách (IP thật lấy từ X-Forwarded-For do Traefik đặt, `trust proxy` = 1);
   *  - đã đăng nhập thì khử trùng theo TÀI KHOẢN, đổi mã khách không thêm lượt;
   *  - mỗi IP chỉ được tính tối đa VIEW_IP_STORY_MAX lượt/giờ cho MỘT truyện
   *    (gộp cả các chương của truyện đó — thứ quyết định xếp hạng theo kỳ).
   * GIỚI HẠN ĐÃ BIẾT: người có nhiều IP vẫn bơm được trong các trần trên; và
   * nhiều độc giả thật chung một IP (mạng di động) đọc dồn cùng một truyện có
   * thể bị đếm thiếu. Lượt xem ẩn danh không bao giờ chống giả tuyệt đối.
   */
  async recordView(opts: {
    storyId?: string;
    chapterId?: string;
    visitorId?: string;
    userId?: string;
    ua?: string;
    ip?: string;
  }) {
    const rawVisitor = (opts.visitorId || '').trim();
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(rawVisitor)) return { recorded: false };
    if (opts.ua && BOT_UA.test(opts.ua)) return { recorded: false };

    let storyId: string | null = null;
    let chapterId: string | null = null;
    if (opts.chapterId) {
      const chapter = await this.prisma.chapter.findUnique({
        where: { id: opts.chapterId },
        select: { id: true, storyId: true, isPublished: true },
      });
      if (!chapter || !chapter.isPublished) return { recorded: false };
      chapterId = chapter.id;
      storyId = chapter.storyId;
    } else if (opts.storyId) {
      const story = await this.prisma.story.findUnique({
        where: { id: opts.storyId },
        select: { id: true, isPublished: true },
      });
      if (!story || !story.isPublished) return { recorded: false };
      storyId = story.id;
    } else {
      return { recorded: false };
    }

    const visitorId = createHash('sha256').update(rawVisitor).digest('hex').slice(0, 24);
    const who = opts.userId ? `u:${opts.userId}` : visitorId;
    const key = `view:${who}:${chapterId ?? storyId}`;
    if (this.redis) {
      if (await this.redis.get(key)) return { recorded: false };
      const ip = (opts.ip || '').trim();
      if (ip) {
        const ipHash = createHash('sha256').update(ip).digest('hex').slice(0, 16);
        const bucket = Math.floor(Date.now() / (VIEW_IP_WINDOW_SEC * 1000));
        const ipKey = `view:ip:${ipHash}:${storyId}:${bucket}`;
        const used = parseInt((await this.redis.get(ipKey)) || '0', 10) || 0;
        if (used >= VIEW_IP_STORY_MAX) return { recorded: false };
        await this.redis.set(ipKey, String(used + 1), VIEW_IP_WINDOW_SEC);
      }
      await this.redis.set(key, '1', VIEW_DEDUPE_SEC);
    }

    try {
      await this.prisma.viewLog.create({
        data: {
          storyId,
          chapterId,
          visitorId,
          userId: opts.userId ?? null,
          userAgent: opts.ua ? opts.ua.slice(0, 200) : null,
        },
      });
    } catch (e: any) {
      // Tracking không được làm hỏng trang đọc — nhưng lượt này CHƯA được ghi:
      // gỡ khoá khử trùng để lần gửi sau của khách không bị chặn oan, và để lại
      // dấu vết (tối đa 1 dòng/phút) — không thì DB lỗi kéo dài chỉ hiện ra là
      // "người đọc thật = 0" mà không ai biết vì sao.
      if (this.redis) await this.redis.del(key);
      const nowMs = Date.now();
      if (nowMs - this.lastViewWriteWarnAt > 60 * 1000) {
        this.lastViewWriteWarnAt = nowMs;
        this.logger.warn(`recordView: không ghi được view_logs: ${e?.message ?? e}`);
      }
      return { recorded: false };
    }
    return { recorded: true };
  }

  /**
   * Admin: người đọc thật theo ngày (giờ VN) trong `days` ngày gần nhất —
   * lượt xem, số khách khác nhau, số tài khoản đăng nhập khác nhau, và số
   * khách có đọc ít nhất 1 chương. Chỉ tính hàng có visitorId (ghi từ trình
   * duyệt); dữ liệu trước khi bật tín hiệu này không có visitorId nên bằng 0.
   */
  async getVisitorStats(days = 14) {
    const rows = await this.prisma.$queryRaw<
      { day: string; views: number; visitors: number; users: number; readers: number }[]
    >`
      SELECT to_char(("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS day,
             count(*)::int AS views,
             count(DISTINCT "visitorId")::int AS visitors,
             count(DISTINCT "userId")::int AS users,
             count(DISTINCT "visitorId") FILTER (WHERE "chapterId" IS NOT NULL)::int AS readers
      FROM "view_logs"
      WHERE "visitorId" IS NOT NULL
        AND "createdAt" >= now() - make_interval(days => ${days}::int)
      GROUP BY 1
      ORDER BY 1 DESC
    `;
    return rows;
  }

  async getDashboardStats() {
    // Get basic counts
    const [
      totalUsers,
      totalStories,
      totalChapters,
      pendingApprovals,
      activeAds,
      totalViews,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.story.count(),
      this.prisma.chapter.count(),
      this.prisma.approvalRequest.count({
        where: { status: ApprovalStatus.PENDING },
      }),
      this.prisma.ad.count({
        where: {
          isActive: true,
          OR: [
            { startDate: null, endDate: null },
            {
              AND: [
                {
                  OR: [
                    { startDate: null },
                    { startDate: { lte: new Date() } },
                  ],
                },
                {
                  OR: [
                    { endDate: null },
                    { endDate: { gte: new Date() } },
                  ],
                },
              ],
            },
          ],
        },
      }),
      this.prisma.story.aggregate({
        _sum: { viewCount: true },
      }),
    ]);

    return {
      totalUsers,
      totalStories,
      totalChapters,
      totalViews: totalViews._sum.viewCount || 0,
      pendingApprovals,
      activeAds,
    };
  }

  async getUserGrowthData(months: number = 7) {
    const data: number[] = [];
    const labels: string[] = [];
    const now = new Date();

    for (let i = months - 1; i >= 0; i--) {
      const startDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const endDate = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);

      const count = await this.prisma.user.count({
        where: {
          createdAt: {
            gte: startDate,
            lte: endDate,
          },
        },
      });

      data.push(count);
      labels.push(
        `Tháng ${startDate.getMonth() + 1}/${startDate.getFullYear()}`
      );
    }

    return { data, labels };
  }

  async getStoryViewsData(months: number = 7) {
    const data: number[] = [];
    const labels: string[] = [];
    const now = new Date();

    // Get all stories with their view counts and creation dates
    const stories = await this.prisma.story.findMany({
      select: {
        viewCount: true,
        createdAt: true,
      },
      orderBy: {
        createdAt: 'asc',
      },
    });

    // Calculate cumulative views up to each month
    for (let i = months - 1; i >= 0; i--) {
      const startDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const endDate = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);

      // Sum views of all stories created up to this month
      // This represents cumulative views at the end of each month
      const cumulativeViews = stories
        .filter((story) => {
          const storyDate = new Date(story.createdAt);
          return storyDate <= endDate;
        })
        .reduce((sum, story) => sum + story.viewCount, 0);

      data.push(cumulativeViews);
      labels.push(
        `Tháng ${startDate.getMonth() + 1}/${startDate.getFullYear()}`
      );
    }

    return { data, labels };
  }

  async getCategoryDistribution() {
    const categories = await this.prisma.category.findMany({
      include: {
        _count: {
          select: {
            storyCategories: true,
          },
        },
      },
    });

    return {
      labels: categories.map((cat) => cat.name),
      data: categories.map((cat) => cat._count.storyCategories),
    };
  }

  async getUserRoleDistribution() {
    const users = await this.prisma.user.groupBy({
      by: ['role'],
      _count: {
        role: true,
      },
    });

    return {
      labels: users.map((u) => u.role),
      data: users.map((u) => u._count.role),
    };
  }

  async getTopStories(limit: number = 5) {
    const stories = await this.prisma.story.findMany({
      take: limit,
      orderBy: {
        viewCount: 'desc',
      },
      select: {
        id: true,
        title: true,
        viewCount: true,
        authorName: true,
        createdAt: true,
      },
    });

    return stories;
  }

  /**
   * Lượt xem theo tháng của một truyện, đếm từ view_logs.
   * Lưu ý: view_logs chỉ có dữ liệu kể từ khi bật ghi log lượt xem —
   * các tháng trước thời điểm đó sẽ là 0 dù viewCount tổng vẫn lớn.
   */
  async getStoryViewsByMonth(storyId: string, months: number = 12) {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
      select: { id: true, title: true, viewCount: true },
    });

    if (!story) {
      throw new Error('Story không tồn tại');
    }

    const now = new Date();
    const ranges: { start: Date; end: Date }[] = [];
    for (let i = months - 1; i >= 0; i--) {
      ranges.push({
        start: new Date(now.getFullYear(), now.getMonth() - i, 1),
        end: new Date(now.getFullYear(), now.getMonth() - i + 1, 1),
      });
    }

    const counts = await Promise.all(
      ranges.map((range) =>
        this.prisma.viewLog.count({
          where: {
            storyId,
            createdAt: { gte: range.start, lt: range.end },
          },
        }),
      ),
    );

    return {
      story,
      labels: ranges.map(
        (range) => `Tháng ${range.start.getMonth() + 1}/${range.start.getFullYear()}`,
      ),
      data: counts,
    };
  }

  async getAllStats() {
    const [dashboardStats, userGrowth, storyViews, categoryDist, roleDist, topStories] = await Promise.all([
      this.getDashboardStats(),
      this.getUserGrowthData(7),
      this.getStoryViewsData(7),
      this.getCategoryDistribution(),
      this.getUserRoleDistribution(),
      this.getTopStories(5),
    ]);

    return {
      ...dashboardStats,
      userGrowth: userGrowth.data,
      userGrowthLabels: userGrowth.labels,
      storyViews: storyViews.data,
      storyViewsLabels: storyViews.labels,
      categoryDistribution: categoryDist,
      userRoleDistribution: roleDist,
      topStories,
    };
  }

  /**
   * Get statistics for a specific story
   */
  async getStoryStats(storyId: string) {
    const story = await this.prisma.story.findUnique({
      where: { id: storyId },
      select: {
        id: true,
        title: true,
        viewCount: true,
        likeCount: true,
        followCount: true,
        rating: true,
        ratingCount: true,
        _count: {
          select: {
            chapters: true,
            comments: true,
            favorites: true,
            follows: true,
            ratings: true,
          },
        },
      },
    });

    if (!story) {
      throw new Error('Story không tồn tại');
    }

    // Get chapter views
    const chapters = await this.prisma.chapter.findMany({
      where: { storyId },
      select: { viewCount: true },
    });
    const totalChapterViews = chapters.reduce((sum, ch) => sum + ch.viewCount, 0);

    // Get recent comments count (last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const recentComments = await this.prisma.comment.count({
      where: {
        storyId,
        createdAt: { gte: thirtyDaysAgo },
        isDeleted: false,
      },
    });

    // Lượt nghe (audio) — tổng của truyện + tách theo chương. Đếm duy nhất mỗi
    // (chương × người nghe) nên mỗi hàng audio_listens = 1 lượt.
    const listenRows = await this.prisma.audioListen.groupBy({
      by: ['chapterId'],
      where: { storyId },
      _count: { _all: true },
    });
    const listensByChapter: Record<string, number> = {};
    let listensTotal = 0;
    for (const row of listenRows) {
      listensByChapter[row.chapterId] = row._count._all;
      listensTotal += row._count._all;
    }

    return {
      story: {
        id: story.id,
        title: story.title,
        viewCount: story.viewCount,
        likeCount: story.likeCount,
        followCount: story.followCount,
        rating: story.rating,
        ratingCount: story.ratingCount,
      },
      counts: {
        chapters: story._count.chapters,
        comments: story._count.comments,
        favorites: story._count.favorites,
        follows: story._count.follows,
        ratings: story._count.ratings,
        recentComments,
      },
      views: {
        story: story.viewCount,
        chapters: totalChapterViews,
        total: story.viewCount + totalChapterViews,
      },
      listens: {
        total: listensTotal,
        byChapter: listensByChapter,
      },
    };
  }

  /**
   * Ghi 1 lượt NGHE: đếm MỖI LẦN bấm nút nghe (client-side) — 1 hàng = 1 lần
   * bấm. Không dedupe theo IP (hạ tầng qua coolify-proxy làm mất IP thật của
   * khách), nên đếm theo nút bấm cho ổn định.
   */
  async recordListen(
    chapterId: string,
    opts: { userId?: string; ua?: string; source?: string },
  ) {
    const chapter = await this.prisma.chapter.findUnique({
      where: { id: chapterId },
      select: { id: true, storyId: true },
    });
    if (!chapter) return { recorded: false };

    try {
      await this.prisma.audioListen.create({
        data: {
          chapterId,
          storyId: chapter.storyId,
          userId: opts.userId ?? null,
          source: opts.source ?? null,
          userAgent: opts.ua ?? null,
        },
      });
    } catch {
      // Bỏ qua lỗi ghi — tracking không được chặn luồng nghe.
    }
    return { recorded: true };
  }

  /** Admin: xếp hạng TRUYỆN theo tổng lượt nghe. */
  async getAudioTopStories(limit = 20) {
    const rows = await this.prisma.audioListen.groupBy({
      by: ['storyId'],
      _count: { _all: true },
      orderBy: { _count: { storyId: 'desc' } },
      take: limit,
    });
    const stories = await this.prisma.story.findMany({
      where: { id: { in: rows.map((r) => r.storyId) } },
      select: { id: true, title: true, slug: true, authorName: true },
    });
    const byId = new Map(stories.map((s) => [s.id, s]));
    return rows.map((r) => ({
      storyId: r.storyId,
      listens: r._count._all,
      title: byId.get(r.storyId)?.title ?? '(đã xoá)',
      slug: byId.get(r.storyId)?.slug ?? null,
      authorName: byId.get(r.storyId)?.authorName ?? null,
    }));
  }

  /** Admin: xếp hạng NGƯỜI DÙNG theo tổng lượt nghe (kèm tổng lượt của khách). */
  async getAudioTopUsers(limit = 20) {
    const rows = await this.prisma.audioListen.groupBy({
      by: ['userId'],
      where: { userId: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { userId: 'desc' } },
      take: limit,
    });
    const ids = rows.map((r) => r.userId).filter((id): id is string => !!id);
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, username: true, displayName: true, avatar: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    const anonymousListens = await this.prisma.audioListen.count({
      where: { userId: null },
    });
    return {
      users: rows.map((r) => ({
        userId: r.userId,
        listens: r._count._all,
        username: r.userId ? byId.get(r.userId)?.username ?? null : null,
        displayName: r.userId ? byId.get(r.userId)?.displayName ?? null : null,
        avatar: r.userId ? byId.get(r.userId)?.avatar ?? null : null,
      })),
      anonymousListens,
    };
  }

  /**
   * Get platform-wide statistics (public)
   */
  async getPlatformStats() {
    const [
      totalStories,
      totalChapters,
      totalUsers,
      totalComments,
      totalViews,
      averageRating,
    ] = await Promise.all([
      this.prisma.story.count({ where: { isPublished: true } }),
      this.prisma.chapter.count({ where: { isPublished: true } }),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.comment.count({ where: { isDeleted: false } }),
      this.prisma.story.aggregate({
        _sum: { viewCount: true },
        where: { isPublished: true },
      }),
      this.prisma.story.aggregate({
        _avg: { rating: true },
        where: { isPublished: true, ratingCount: { gt: 0 } },
      }),
    ]);

    return {
      totalStories,
      totalChapters,
      totalUsers,
      totalComments,
      totalViews: totalViews._sum.viewCount || 0,
      averageRating: averageRating._avg.rating || 0,
    };
  }

  /**
   * Get user activity statistics
   */
  async getUserActivity(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        displayName: true,
        _count: {
          select: {
            authoredStories: true,
            comments: true,
            favorites: true,
            follows: true,
            readingHistory: true,
          },
        },
      },
    });

    if (!user) {
      throw new Error('User không tồn tại');
    }

    // Get recent activity (last 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [recentComments, recentStories, recentFavorites] = await Promise.all([
      this.prisma.comment.count({
        where: {
          userId,
          createdAt: { gte: thirtyDaysAgo },
          isDeleted: false,
        },
      }),
      this.prisma.story.count({
        where: {
          authorId: userId,
          createdAt: { gte: thirtyDaysAgo },
        },
      }),
      this.prisma.favorite.count({
        where: {
          userId,
          createdAt: { gte: thirtyDaysAgo },
        },
      }),
    ]);

    return {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
      },
      totals: {
        stories: user._count.authoredStories,
        comments: user._count.comments,
        favorites: user._count.favorites,
        follows: user._count.follows,
        readingHistory: user._count.readingHistory,
      },
      recent: {
        comments: recentComments,
        stories: recentStories,
        favorites: recentFavorites,
      },
    };
  }

  /**
   * Get popular stories based on timeframe
   */
  async getPopularStories(timeframe: 'day' | 'week' | 'month' | 'all' = 'all', limit: number = 20, allowAdult = false) {
    const now = new Date();
    let startDate: Date | undefined;

    switch (timeframe) {
      case 'day':
        startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case 'week':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        startDate = undefined;
    }

    // Get stories with high engagement (views + likes + follows + ratings)
    const stories = await this.prisma.story.findMany({
      where: {
        isPublished: true,
        ...(allowAdult ? {} : { maturity: 'ALL' as const }),
        ...(startDate ? { createdAt: { gte: startDate } } : {}),
      },
      take: limit,
      orderBy: [
        { viewCount: 'desc' },
        { likeCount: 'desc' },
        { followCount: 'desc' },
        { rating: 'desc' },
      ],
      include: {
        author: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatar: true,
          },
        },
        storyCategories: {
          include: {
            category: true,
          },
        },
        _count: {
          select: {
            chapters: true,
            comments: true,
          },
        },
      },
    });

    return stories.map((story) => ({
      id: story.id,
      title: story.title,
      slug: story.slug,
      description: story.description,
      coverImage: story.coverImage,
      viewCount: story.viewCount,
      likeCount: story.likeCount,
      followCount: story.followCount,
      rating: story.rating,
      ratingCount: story.ratingCount,
      author: story.author,
      categories: story.storyCategories.map((sc) => sc.category),
      chapterCount: story._count.chapters,
      commentCount: story._count.comments,
      createdAt: story.createdAt,
    }));
  }

  /**
   * Get trending stories (based on recent activity)
   */
  async getTrendingStories(limit: number = 20, allowAdult = false) {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    // Get stories with recent activity (comments, views, likes in last 7 days)
    const stories = await this.prisma.story.findMany({
      where: {
        isPublished: true,
        ...(allowAdult ? {} : { maturity: 'ALL' as const }),
        OR: [
          { lastChapterAt: { gte: sevenDaysAgo } },
          { updatedAt: { gte: sevenDaysAgo } },
        ],
      },
      take: limit,
      orderBy: [
        { lastChapterAt: 'desc' },
        { viewCount: 'desc' },
        { likeCount: 'desc' },
      ],
      include: {
        author: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatar: true,
          },
        },
        storyCategories: {
          include: {
            category: true,
          },
        },
        _count: {
          select: {
            chapters: true,
            comments: true,
          },
        },
      },
    });

    return stories.map((story) => ({
      id: story.id,
      title: story.title,
      slug: story.slug,
      description: story.description,
      coverImage: story.coverImage,
      viewCount: story.viewCount,
      likeCount: story.likeCount,
      followCount: story.followCount,
      rating: story.rating,
      ratingCount: story.ratingCount,
      author: story.author,
      categories: story.storyCategories.map((sc) => sc.category),
      chapterCount: story._count.chapters,
      commentCount: story._count.comments,
      lastChapterAt: story.lastChapterAt,
      createdAt: story.createdAt,
    }));
  }
}

