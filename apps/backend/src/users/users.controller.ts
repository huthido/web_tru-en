import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Body,
  UseGuards,
  Param,
  Query,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UsersService } from './users.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AdminUpdateUserDto } from './dto/admin-update-user.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { ReadingHistoryService } from '../reading-history/reading-history.service';
import { UserRole } from '@prisma/client';
import { memoryStorage } from 'multer';
import { ImageNormalizePipe } from '../common/pipes/image-normalize.pipe';
import { imageMulterFilter } from '../common/image/multer-filter';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    private usersService: UsersService,
    private cloudinaryService: CloudinaryService,
    private readingHistoryService: ReadingHistoryService
  ) { }

  @Get('me')
  async getMe(@CurrentUser() user: any) {
    return this.usersService.getProfile(user.id);
  }

  @Patch('me')
  async updateMe(@CurrentUser() user: any, @Body() updateProfileDto: UpdateProfileDto) {
    return this.usersService.updateProfile(user.id, updateProfileDto);
  }

  /**
   * Bật / tắt quyền xem nội dung người lớn (Google Play Families Policy).
   * Quyền do phụ huynh/người giám hộ cấp, hoặc tự xác nhận 18+.
   * POST/PATCH với body `{ allow: true|false }`.
   */
  @Get('me/adult-content')
  async getAdultContent(@CurrentUser() user: any) {
    return { allowAdultContent: user.allowAdultContent === true };
  }

  @Patch('me/adult-content')
  async setAdultContent(@CurrentUser() user: any, @Body() body: { allow?: boolean }) {
    return this.usersService.setAllowAdultContent(user.id, body?.allow === true);
  }

  /** Thể loại yêu thích + đã qua bước chọn thể loại chưa (onboarding). */
  @Get('me/preferences')
  async getPreferences(@CurrentUser() user: any) {
    return this.usersService.getPreferences(user.id);
  }

  /**
   * Lưu thể loại yêu thích (tối đa 10 id Category) — mảng rỗng = bỏ qua bước
   * chọn. Dùng cho gợi ý "Dành cho bạn" khi chưa có lịch sử đọc.
   */
  @Patch('me/favorite-categories')
  async setFavoriteCategories(@CurrentUser() user: any, @Body() body: { categoryIds?: unknown }) {
    const ids = Array.isArray(body?.categoryIds)
      ? body.categoryIds.filter((v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 64)
      : [];
    return this.usersService.setFavoriteCategories(user.id, ids.slice(0, 10));
  }

  /**
   * Self-delete tài khoản (Apple §5.1.1(v) — bắt buộc cho App Store). Soft
   * delete + anonymise PII; xem `UsersService.deleteMyAccount`.
   */
  @Delete('me')
  async deleteMe(
    @CurrentUser() user: any,
    @Body() body: DeleteAccountDto,
  ) {
    await this.usersService.deleteMyAccount(user.id, body.password);
    return { success: true, message: 'Tài khoản đã được xoá.' };
  }

  @Post('me/avatar/upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 10 * 1024 * 1024, // 10MB — HEIC iPhone có thể ~4-7MB, để pipe chuẩn hoá lại.
      },
      fileFilter: imageMulterFilter,
    })
  )
  async uploadAvatar(
    @CurrentUser() user: any,
    @UploadedFile(
      new ImageNormalizePipe({
        maxSizeBytes: 10 * 1024 * 1024,
        maxWidth: 512,
        quality: 85,
        policy: 'force-webp',
      }),
    )
    file: Express.Multer.File
  ) {
    const imageUrl = await this.cloudinaryService.uploadImage(file, 'avatars');
    await this.usersService.updateProfile(user.id, { avatar: imageUrl });

    return {
      success: true,
      data: { avatar: imageUrl },
      message: 'Avatar uploaded successfully',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('me/stats')
  async getMyStats(@CurrentUser() user: any) {
    return this.usersService.getUserStats(user.id);
  }

  @Get('me/history')
  async getMyHistory(
    @CurrentUser() user: any,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    return this.readingHistoryService.getHistory(
      user.id,
      page ? parseInt(page) : undefined,
      limit ? parseInt(limit) : undefined
    );
  }

  @Get('me/continue-reading')
  async getMyContinueReading(
    @CurrentUser() user: any,
    @Query('limit') limit?: string
  ) {
    const limitNum = limit ? parseInt(limit) : 10;
    return this.readingHistoryService.getContinueReading(user.id, limitNum);
  }

  @Delete('me/history')
  async clearMyHistory(@CurrentUser() user: any) {
    return this.readingHistoryService.clearHistory(user.id);
  }

  /* ── Apple §1.2 — block user ─────────────────────────────────────────── */

  @Get('me/blocks')
  async listMyBlocks(@CurrentUser() user: any) {
    return this.usersService.listMyBlocks(user.id);
  }

  @Post(':userId/block')
  async blockUser(
    @CurrentUser() user: any,
    @Param('userId') userId: string,
  ) {
    return this.usersService.blockUser(user.id, userId);
  }

  @Delete(':userId/block')
  async unblockUser(
    @CurrentUser() user: any,
    @Param('userId') userId: string,
  ) {
    return this.usersService.unblockUser(user.id, userId);
  }

  /* ── Theo dõi tác giả (author follow) ────────────────────────────────── */

  @Post(':userId/follow-author')
  async followAuthor(
    @CurrentUser() user: any,
    @Param('userId') authorId: string,
  ) {
    return this.usersService.toggleAuthorFollow(user.id, authorId);
  }

  @Get(':userId/author-followers/count')
  @Public()
  async authorFollowerCount(@Param('userId') authorId: string) {
    return this.usersService.countAuthorFollowers(authorId);
  }

  @Get(':userId/author-followers/me')
  async isFollowingAuthor(
    @CurrentUser() user: any,
    @Param('userId') authorId: string,
  ) {
    return this.usersService.isFollowingAuthor(user.id, authorId);
  }

  // Danh sách người theo dõi của tác giả — chỉ chính chủ (kiểm tra trong service).
  @Get(':userId/author-followers')
  async listAuthorFollowers(
    @CurrentUser() user: any,
    @Param('userId') authorId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.usersService.listAuthorFollowers(
      authorId,
      user.id,
      page ? parseInt(page, 10) : undefined,
      limit ? parseInt(limit, 10) : undefined,
    );
  }

  // Public routes - must be after all 'me' routes to avoid route conflicts
  @Public()
  @Get('by-username/:username')
  async getPublicProfileByUsername(
    @Param('username') username: string,
    @CurrentUser() caller: any,
  ) {
    return this.usersService.getPublicProfileByUsername(username, caller?.id);
  }

  @Public()
  @Get(':id/stories')
  async getUserStories(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() caller?: any,
  ) {
    // Truyện 18+ chỉ hiện cho ADMIN, tài khoản đã bật xem 18+, hoặc chính tác giả.
    const allowAdult =
      caller?.role === 'ADMIN' ||
      caller?.allowAdultContent === true ||
      caller?.id === id;
    return this.usersService.listPublishedStoriesByAuthor(
      id,
      page ? parseInt(page, 10) : undefined,
      limit ? parseInt(limit, 10) : undefined,
      allowAdult,
    );
  }

  @Public()
  @Get(':id/public')
  async getPublicProfile(
    @Param('id') id: string,
    @CurrentUser() caller: any,
  ) {
    return this.usersService.getPublicProfile(id, caller?.id);
  }

  @Public()
  @Get(':id')
  async getUserById(@Param('id') id: string) {
    return this.usersService.getUserById(id);
  }

  // Admin endpoints
  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async getAllUsers(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('role') role?: UserRole,
    @Query('isActive') isActive?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: string,
  ) {
    return this.usersService.findAll({
      page: page ? parseInt(page) : undefined,
      limit: limit ? parseInt(limit) : undefined,
      search,
      role,
      isActive: isActive === 'true' ? true : isActive === 'false' ? false : undefined,
      sortBy,
      sortOrder: sortOrder === 'asc' ? 'asc' : 'desc',
    });
  }

  /** Admin: thông tin đầy đủ 1 người dùng (hồ sơ + ví + thống kê). */
  @Get('admin/detail/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async getAdminUserDetail(@Param('id') id: string) {
    return this.usersService.getAdminUserDetail(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  async updateUser(@Param('id') id: string, @Body() updateDto: AdminUpdateUserDto) {
    return this.usersService.updateUser(id, updateDto);
  }
}

