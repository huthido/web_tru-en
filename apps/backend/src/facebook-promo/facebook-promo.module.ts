import { Module } from '@nestjs/common';
import { FacebookPromoService } from './facebook-promo.service';

/** Tự lên lịch bài Facebook giới thiệu truyện mới được duyệt (qua Meta Page Manager). */
@Module({
    providers: [FacebookPromoService],
    exports: [FacebookPromoService],
})
export class FacebookPromoModule {}
