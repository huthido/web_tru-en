import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsString, Max, MaxLength, Min } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { StoryPromotionsService, PROMOTION_MAX_DAYS_PER_BUY } from './story-promotions.service';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';

class BuyPromotionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PROMOTION_MAX_DAYS_PER_BUY)
  days!: number;
}

class GrantPromotionDto {
  /** id hoặc slug của truyện */
  @IsString()
  @MaxLength(200)
  story!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PROMOTION_MAX_DAYS_PER_BUY)
  days!: number;
}

@Controller('story-promotions')
export class StoryPromotionsController {
  constructor(private readonly service: StoryPromotionsService) {}

  /** Truyện đang được quảng bá — trang chủ + bảng tin. */
  @Public()
  @Get('featured')
  featured(@Query('limit') limit?: string) {
    const parsed = parseInt(limit ?? '', 10);
    return this.service.listFeatured(Number.isNaN(parsed) ? 10 : parsed);
  }

  /** Các đợt quảng bá tôi đã mua. */
  @Get('me')
  mine(@CurrentUser() user: { id: string }) {
    return this.service.listMine(user.id);
  }

  // ─── Admin ───
  @Get('admin')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  adminList(@Query('limit') limit?: string) {
    const parsed = parseInt(limit ?? '', 10);
    return this.service.adminList(Number.isNaN(parsed) ? 100 : parsed);
  }

  @Post('admin/grant')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  adminGrant(@Body() dto: GrantPromotionDto) {
    return this.service.adminGrant(dto.story.trim(), dto.days);
  }

  @Delete('admin/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  adminCancel(@Param('id') id: string) {
    return this.service.adminCancel(id);
  }

  /** Giá, số chỗ còn lại, truyện đang chạy tới khi nào — cho hộp thoại mua. */
  @Public()
  @Get('story/:storyId')
  info(@Param('storyId') storyId: string) {
    return this.service.getStoryInfo(storyId);
  }

  /** Mua N ngày quảng bá cho truyện (ai đăng nhập cũng mua được). */
  @Post('story/:storyId')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  buy(
    @Param('storyId') storyId: string,
    @CurrentUser() user: { id: string },
    @Body() dto: BuyPromotionDto,
  ) {
    return this.service.buy(user.id, storyId, dto.days);
  }
}
