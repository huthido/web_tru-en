import { Module } from '@nestjs/common';
import { EngagementEmailController } from './engagement-email.controller';
import { EngagementEmailService } from './engagement-email.service';
import { PrismaModule } from '../prisma/prisma.module';
import { EmailModule } from '../email/email.module';

@Module({
  imports: [PrismaModule, EmailModule],
  controllers: [EngagementEmailController],
  providers: [EngagementEmailService],
})
export class EngagementEmailModule {}
