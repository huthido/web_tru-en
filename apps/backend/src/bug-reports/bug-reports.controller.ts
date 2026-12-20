import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { BugPlatform, BugReportStatus, BugSeverity, UserRole } from '@prisma/client';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { BugReportsService } from './bug-reports.service';
import { CreateBugReportDto } from './dto/create-bug-report.dto';
import { UpdateBugReportDto } from './dto/update-bug-report.dto';
import { ReplyBugReportDto } from './dto/reply-bug-report.dto';

/** Người dùng báo bug từ web/mobile. */
@Controller('bug-reports')
@UseGuards(JwtAuthGuard)
export class BugReportsController {
  constructor(private readonly service: BugReportsService) {}

  @Post()
  create(@CurrentUser() user: any, @Body() dto: CreateBugReportDto) {
    return this.service.create(user.id, dto);
  }

  /**
   * Gửi báo cáo/góp ý KHÔNG cần tài khoản — kênh phản hồi trong ứng dụng bắt buộc (Google Play Child Safety)
   * phải dùng được cả khi chưa đăng nhập. Không gắn người gửi; chặn spam bằng giới hạn theo IP.
   */
  @Public()
  @Post('guest')
  @Throttle({ default: { limit: 3, ttl: 10 * 60 * 1000 } })
  createGuest(@CurrentUser() user: any, @Body() dto: CreateBugReportDto) {
    // Route @Public vẫn đọc token: người đã đăng nhập nhưng app chưa tải xong hồ sơ vẫn được gắn tài khoản (nhận được trả lời).
    return this.service.create(user?.id ?? null, dto);
  }

  @Get('mine')
  listMine(@CurrentUser() user: any) {
    return this.service.listMine(user.id);
  }

  /** Người gửi nhắn thêm / trả lời lại admin trong góp ý của chính mình. */
  @Post(':id/messages')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  reply(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: ReplyBugReportDto) {
    return this.service.reporterReply(id, user.id, dto.content);
  }
}

/** Admin xem + xử lý bug. */
@Controller('admin/bug-reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminBugReportsController {
  constructor(private readonly service: BugReportsService) {}

  @Get()
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: BugReportStatus,
    @Query('platform') platform?: BugPlatform,
    @Query('severity') severity?: BugSeverity,
  ) {
    return this.service.listAll({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      status,
      platform,
      severity,
    });
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.service.getOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateBugReportDto) {
    return this.service.update(id, dto);
  }

  /** Admin trả lời người gửi — người gửi nhận thông báo. */
  @Post(':id/reply')
  reply(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: ReplyBugReportDto) {
    return this.service.adminReply(id, user.id, dto.content);
  }
}

/**
 * AI agent đọc/cập nhật bug qua API key (header `x-api-key` = AGENT_API_KEY).
 * @Public() để JWT global guard bỏ qua; ApiKeyGuard mới là lớp xác thực.
 * Dùng bởi MCP server tools/mcp-bug-reports.
 */
@Controller('agent/bug-reports')
@Public()
@UseGuards(ApiKeyGuard)
export class AgentBugReportsController {
  constructor(private readonly service: BugReportsService) {}

  @Get()
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: BugReportStatus,
    @Query('platform') platform?: BugPlatform,
    @Query('severity') severity?: BugSeverity,
  ) {
    return this.service.listAll({
      page: page ? parseInt(page, 10) : undefined,
      limit: limit ? parseInt(limit, 10) : undefined,
      status,
      platform,
      severity,
    });
  }

  @Get(':id')
  getOne(@Param('id') id: string) {
    return this.service.getOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateBugReportDto) {
    return this.service.update(id, dto);
  }
}
