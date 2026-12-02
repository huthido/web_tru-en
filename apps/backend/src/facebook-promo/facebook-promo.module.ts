import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { FacebookPromoService } from './facebook-promo.service';

/** Tự lên lịch bài Facebook giới thiệu truyện mới được duyệt (qua Meta Page Manager). */
@Module({
    imports: [NotificationsModule],
    providers: [FacebookPromoService],
    exports: [FacebookPromoService],
})
export class FacebookPromoModule {}
