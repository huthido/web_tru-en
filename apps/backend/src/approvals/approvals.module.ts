import { Module } from '@nestjs/common';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';
import { PrismaModule } from '../prisma/prisma.module';
import { EmailModule } from '../email/email.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { TtsModule } from '../tts/tts.module';
import { FacebookPromoModule } from '../facebook-promo/facebook-promo.module';

@Module({
  // TtsModule: tự sinh audio AI cho chương được auto-publish khi duyệt truyện.
  // FacebookPromoModule: chụp bản truyện vừa duyệt để tự đăng Trang Facebook.
  imports: [PrismaModule, EmailModule, NotificationsModule, TtsModule, FacebookPromoModule],
  controllers: [ApprovalsController],
  providers: [ApprovalsService],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}

