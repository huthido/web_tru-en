import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { EngagementEmailService } from './engagement-email.service';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

class TokenDto {
  @IsString()
  @MaxLength(64)
  u!: string;

  @IsString()
  @MaxLength(64)
  t!: string;
}

class ResubscribeDto extends TokenDto {
  /** Giá trị "email cập nhật" trước khi huỷ (từ phản hồi của unsubscribe). */
  @IsOptional()
  @IsBoolean()
  emailUpdates?: boolean;
}

class PreferenceDto {
  @IsBoolean()
  enabled!: boolean;
}

@Controller('email-preferences')
export class EngagementEmailController {
  constructor(private readonly service: EngagementEmailService) {}

  /** Huỷ nhận email cập nhật qua link trong thư (không cần đăng nhập). */
  @Public()
  @Post('unsubscribe')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  unsubscribe(@Body() dto: TokenDto) {
    return this.service.setByToken(dto.u, dto.t, false);
  }

  /** Nhận lại (nút "Hoàn tác" ở trang huỷ nhận). */
  @Public()
  @Post('resubscribe')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  resubscribe(@Body() dto: ResubscribeDto) {
    return this.service.setByToken(dto.u, dto.t, true, dto.emailUpdates ?? true);
  }

  @Get('me')
  me(@CurrentUser() user: { id: string }) {
    return this.service.getPreference(user.id);
  }

  @Patch('me')
  setMe(@CurrentUser() user: { id: string }, @Body() dto: PreferenceDto) {
    return this.service.setPreference(user.id, dto.enabled);
  }

  @Patch('me/promo')
  setPromo(@CurrentUser() user: { id: string }, @Body() dto: PreferenceDto) {
    return this.service.setPromoPreference(user.id, dto.enabled);
  }

  /** Admin: nếu bật thì lượt chạy kế tiếp gửi bao nhiêu email (không gửi gì). */
  @Get('admin/preview')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  preview() {
    return this.service.preview();
  }
}
