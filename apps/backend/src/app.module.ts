import { Module, NestModule, MiddlewareConsumer } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { InternalAwareThrottlerGuard } from './common/guards/internal-aware-throttler.guard';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { StoriesModule } from './stories/stories.module';
import { ChaptersModule } from './chapters/chapters.module';
import { TtsModule } from './tts/tts.module';
import { CommentsModule } from './comments/comments.module';
import { FollowsModule } from './follows/follows.module';
import { ReadingHistoryModule } from './reading-history/reading-history.module';
import { CategoriesModule } from './categories/categories.module';
import { ApprovalsModule } from './approvals/approvals.module';
import { AdminModule } from './admin/admin.module';
import { StatisticsModule } from './statistics/statistics.module';
import { StoryItemsModule } from './story-items/story-items.module';
import { FacebookPromoModule } from './facebook-promo/facebook-promo.module';
import { StoryPromotionsModule } from './story-promotions/story-promotions.module';
import { EngagementEmailModule } from './engagement-email/engagement-email.module';
import { CloudinaryModule } from './cloudinary/cloudinary.module';
import { AdsModule } from './ads/ads.module';
import { RatingsModule } from './ratings/ratings.module';
import { SearchModule } from './search/search.module';
import { PagesModule } from './pages/pages.module';
import { SettingsModule } from './settings/settings.module';
import { NotificationsModule } from './notifications/notifications.module';
import { WalletModule } from './wallet/wallet.module';
import { RewardsModule } from './rewards/rewards.module';
import { PaymentsModule } from './payments/payments.module';
import { UgcReportsModule } from './ugc-reports/ugc-reports.module';
import { MonetizationModule } from './monetization/monetization.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { MiddlewareModule } from './common/middleware/middleware.module';
import { MaintenanceMiddleware } from './common/middleware/maintenance.middleware';
import { LoggerModule } from './common/logger/logger.module';
import { HealthController } from './health/health.controller';
import { QueueModule } from './queue/queue.module';
import { EmailModule } from './email/email.module';
import { MetricsModule } from './metrics/metrics.module';
import { RedisModule } from './redis/redis.module';
import { ArtModule } from './art/art.module';
import { PaintingsModule } from './paintings/paintings.module';
import { BugReportsModule } from './bug-reports/bug-reports.module';
import { HomepageSectionsModule } from './homepage-sections/homepage-sections.module';

@Module({
  imports: [
    // Configuration
    ConfigModule.forRoot({
      isGlobal: true,
      // Native dev (cwd = apps/backend): nạp apps/backend/.env (override host
      // localhost) TRƯỚC, rồi fallback root .env (nguồn chung secrets/keys).
      // Trong Docker: 2 file này không tồn tại trong container -> @nestjs/config
      // bỏ qua, dùng env do compose tiêm vào process.env.
      envFilePath: ['.env', '../../.env'],
    }),

    // Rate limiting
    ThrottlerModule.forRoot([
      {
        ttl: 60000, // 1 minute
        limit: 100, // 100 requests per minute
      },
    ]),

    // Cron scheduler (notification retention, push token cleanup).
    ScheduleModule.forRoot(),

    // Database
    PrismaModule,

    // Logger
    LoggerModule,

    // Redis (pub/sub + cache). Global, must precede modules that depend on it.
    RedisModule,

    // Queue infrastructure (BullMQ + Redis). Must be before modules that produce jobs.
    QueueModule,

    // Email (registers email queue + processor)
    EmailModule,

    // Cloudinary
    CloudinaryModule,

    // Feature modules
    AuthModule,
    UsersModule,
    StoriesModule,
    ChaptersModule,
    // Giọng đọc AI (VieNeu-TTS) — cần TTS_WORKER_URL, không thì tự tắt.
    TtsModule,
    CommentsModule,
    FollowsModule,
    ReadingHistoryModule,
    CategoriesModule,
    ApprovalsModule,
    AdminModule,
    StatisticsModule,
    AdsModule,
    RatingsModule,
    SearchModule,
    PagesModule,
    SettingsModule,
    NotificationsModule,
    WalletModule,
    RewardsModule,
    PaymentsModule,
    UgcReportsModule,
    MonetizationModule,
    MetricsModule,
    ArtModule,
    PaintingsModule,
    BugReportsModule,
    HomepageSectionsModule,
    StoryItemsModule,
    FacebookPromoModule,
    StoryPromotionsModule,
    EngagementEmailModule,
    MiddlewareModule, // Must be imported to provide MaintenanceMiddleware
  ],
  controllers: [HealthController],
  providers: [
    // Thứ tự quan trọng: JwtAuthGuard chạy trước để throttler đếm theo user
    // khi đã đăng nhập (không phụ thuộc IP có thể bị giả).
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard, // Global JWT guard (can be overridden with @Public())
    },
    {
      provide: APP_GUARD,
      // Bỏ qua request SSR nội bộ của frontend (xem guard) — tránh mọi khách
      // dùng chung một hạn mức theo IP container frontend.
      useClass: InternalAwareThrottlerGuard,
    },
    MaintenanceMiddleware, // Add to providers for type resolution
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(MaintenanceMiddleware)
      .forRoutes('*'); // Apply to all routes
  }
}

