import {
  Controller,
  Get,
  Post,
  Delete,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseIntPipe,
  DefaultValuePipe,
  Optional,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { ArtService } from './art.service';
import { CreateArtPostDto } from './dto/create-art-post.dto';
import { CreateArtCommentDto } from './dto/create-art-comment.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { imageMulterFilter } from '../common/image/multer-filter';
import { canViewAdult, parseMaturity } from '../common/adult-content';

@Controller('art')
export class ArtController {
  constructor(
    private readonly artService: ArtService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  // ── Posts ─────────────────────────────────────────────────────────────────

  @Public()
  @Get('posts')
  async getFeed(
    @Query('cursor') cursor?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit?: number,
    @Query('userId') userId?: string,
    @CurrentUser() user?: any,
  ) {
    return this.artService.getFeed(cursor, limit, user?.id, userId, canViewAdult(user));
  }

  @Post('posts')
  @UseGuards(JwtAuthGuard)
  async createPost(@CurrentUser() user: any, @Body() dto: CreateArtPostDto) {
    return this.artService.createPost(user.id, dto);
  }

  @Patch('posts/:id/maturity')
  @UseGuards(JwtAuthGuard)
  async setPostMaturity(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body('maturity') maturity: string,
  ) {
    return this.artService.setPostMaturity(id, user.id, user.role === 'ADMIN', parseMaturity(maturity, true));
  }

  @Delete('posts/:id')
  @UseGuards(JwtAuthGuard)
  async deletePost(@Param('id') id: string, @CurrentUser() user: any) {
    return this.artService.deletePost(id, user.id, user.role === 'ADMIN');
  }

  @Public()
  @Post('posts/:id/view')
  async viewPost(@Param('id') id: string) {
    return this.artService.incrementView(id);
  }

  // ── Upload ────────────────────────────────────────────────────────────────

  @Post('upload')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      fileFilter: imageMulterFilter,
      limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
    }),
  )
  async uploadImage(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: any,
  ) {
    const url = await this.cloudinaryService.uploadImage(file, 'art-posts', user.id);
    return { url };
  }

  // ── Likes ─────────────────────────────────────────────────────────────────

  @Post('posts/:id/like')
  @UseGuards(JwtAuthGuard)
  async toggleLike(@Param('id') id: string, @CurrentUser() user: any) {
    return this.artService.toggleLike(id, user.id, canViewAdult(user));
  }

  // ── Comments ──────────────────────────────────────────────────────────────

  @Public()
  @Get('posts/:id/comments')
  async getComments(
    @Param('id') id: string,
    @Query('cursor') cursor?: string,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit?: number,
    @CurrentUser() user?: any,
  ) {
    return this.artService.getComments(id, cursor, limit, user?.id, canViewAdult(user));
  }

  @Post('posts/:id/comments')
  @UseGuards(JwtAuthGuard)
  async addComment(
    @Param('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: CreateArtCommentDto,
  ) {
    return this.artService.addComment(id, user.id, dto, canViewAdult(user));
  }

  @Delete('comments/:id')
  @UseGuards(JwtAuthGuard)
  async deleteComment(@Param('id') id: string, @CurrentUser() user: any) {
    return this.artService.deleteComment(id, user.id);
  }

  // ── Stories 24h ───────────────────────────────────────────────────────────

  @Public()
  @Get('stories')
  async getStories(@CurrentUser() user?: any) {
    return this.artService.getActiveStories(user?.id, canViewAdult(user));
  }

  @Post('stories')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      fileFilter: imageMulterFilter,
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async createStory(
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: any,
    @Body('maturity') maturity?: string,
  ) {
    const parsed = parseMaturity(maturity);
    const url = await this.cloudinaryService.uploadImage(file, 'art-stories', user.id);
    return this.artService.createStory(user.id, url, parsed);
  }

  @Post('stories/:id/view')
  @UseGuards(JwtAuthGuard)
  async viewStory(@Param('id') id: string, @CurrentUser() user: any) {
    return this.artService.viewStory(id, user.id);
  }
}
