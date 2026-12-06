import { Module } from '@nestjs/common';
import { StoryPromotionsController } from './story-promotions.controller';
import { StoryPromotionsService } from './story-promotions.service';
import { PrismaModule } from '../prisma/prisma.module';
import { WalletModule } from '../wallet/wallet.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [PrismaModule, WalletModule, NotificationsModule],
  controllers: [StoryPromotionsController],
  providers: [StoryPromotionsService],
})
export class StoryPromotionsModule {}
