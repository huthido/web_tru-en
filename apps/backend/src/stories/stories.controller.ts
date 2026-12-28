import {
    Controller,
    Get,
    Post,
    Patch,
    Delete,
    Body,
    Param,
    Query,
    UseGuards,
    UseInterceptors,
    UploadedFile,
    UnauthorizedException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { StoriesService } from './stories.service';
import { CreateStoryDto } from './dto/create-story.dto';
import { UpdateStoryDto } from './dto/update-story.dto';
import { StoryQueryDto } from './dto/story-query.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { ImageNormalizePipe } from '../common/pipes/image-normalize.pipe';
import { imageMulterFilter } from '../common/image/multer-filter';
import { PrismaService } from '../prisma/prisma.service';

@Controller('stories')
export class StoriesController {
    constructor(
        private readonly storiesService: StoriesService,
        private readonly cloudinaryService: CloudinaryService,
        private readonly prisma: PrismaService,
    ) { }

    @Public()
    @Get()
    findAll(@Query() query: StoryQueryDto, @CurrentUser() user?: any) {
        const adult = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.findAll(query, user?.id, adult);
    }

    @Public()
    @Get('homepage/newest')
    async getNewest(@Query('limit') limit?: number, @CurrentUser() user?: any) {
        const limitNum = limit ? parseInt(limit.toString(), 10) : 15;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getNewest(Math.min(limitNum, 20), adultOk);
    }

    @Public()
    @Get('homepage/best-of-month')
    async getBestOfMonth(@Query('limit') limit?: number, @CurrentUser() user?: any) {
        const limitNum = limit ? parseInt(limit.toString(), 10) : 15;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getBestOfMonth(Math.min(limitNum, 20), adultOk);
    }

    @Public()
    @Get('homepage/recommended')
    async getRecommended(@Query('limit') limit?: number, @CurrentUser() user?: any) {
        const limitNum = limit ? parseInt(limit.toString(), 10) : 15;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getRecommended(Math.min(limitNum, 20), adultOk);
    }

    @Public()
    @Get('homepage/top-rated')
    async getTopRated(@Query('limit') limit?: number, @CurrentUser() user?: any) {
        const limitNum = limit ? parseInt(limit.toString(), 10) : 15;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getTopRated(Math.min(limitNum, 20), adultOk);
    }

    @Public()
    @Get('homepage/most-liked')
    async getMostLiked(@Query('limit') limit?: number, @CurrentUser() user?: any) {
        const limitNum = limit ? parseInt(limit.toString(), 10) : 15;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getMostLiked(Math.min(limitNum, 20), adultOk);
    }

    /**
     * Dynamic endpoint: frontend gọi /stories/homepage/section/:sectionId
     * → backend đọc section config từ DB, dispatch đúng algorithm.
     */
    @Public()
    @Get('homepage/section/:sectionId')
    async getBySectionId(@Param('sectionId') sectionId: string, @Query('limit') limit?: number, @CurrentUser() user?: any) {
        const section = await this.prisma.homepageSection.findUnique({ where: { id: sectionId } });
        if (!section || section.mode !== 'auto') {
            return [];
        }
        const limitNum = limit ? parseInt(limit.toString(), 10) : section.limit;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        // Trần 150: trang chủ hiện 30 truyện/lượt và nút "Xem thêm" xin thêm 30 mỗi lần
        // (khớp HOME_SECTION_MAX ở apps/frontend/src/lib/home-section-batch.ts).
        const safeLimit = Number.isFinite(limitNum) && limitNum > 0 ? Math.min(limitNum, 150) : section.limit;
        return this.storiesService.getByAlgorithm(section.algorithm, safeLimit, adultOk);
    }

    /**
     * Bảng xếp hạng: GET /stories/rankings?period=day|week|month|all
     *   &metric=views|follows|rating&limit=1..50
     * Trả { period, metric, since, items: [story card + rank, rankValue, rankCount?] }.
     * Đặt TRƯỚC @Get(':slug') để không bị route đó nuốt mất.
     */
    @Public()
    @Get('rankings')
    async getRankings(
        @Query('period') period?: string,
        @Query('metric') metric?: string,
        @Query('limit') limit?: string,
        @CurrentUser() user?: any,
    ) {
        const p = (['day', 'week', 'month', 'all'] as const).find((v) => v === period) ?? 'week';
        const m = (['views', 'follows', 'rating'] as const).find((v) => v === metric) ?? 'views';
        const parsed = limit ? parseInt(limit, 10) : 50;
        const limitNum = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 50) : 50;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getRankings(p, m, limitNum, adultOk);
    }

    /**
     * Toàn bộ slug truyện + slug chương công khai, trong MỘT lần gọi.
     *
     * Trước đây sitemap tự ghép: gọi /stories phân trang rồi gọi
     * /stories/:slug/chapters cho từng truyện — 129 request mỗi lần dựng. Hai
     * hậu quả thật đã xảy ra trên production:
     *   - Throttler (100 req/phút) đá lại 429, sitemap mất truyện một cách âm
     *     thầm: có lúc chỉ còn 1.443 URL thay vì 1.622.
     *   - Mỗi lời gọi /chapters trả về ĐẦY ĐỦ nội dung chương, nên chỉ để lấy
     *     slug mà phải tải vài MB văn bản của cả site.
     *
     * Endpoint này chỉ trả slug và mốc thời gian, không kèm nội dung.
     * Đặt TRƯỚC @Get(':slug') để không bị route đó nuốt mất.
     */
    @Public()
    @Get('sitemap-data')
    async getSitemapData() {
        return this.storiesService.getSitemapData();
    }

    @Get('users/me/liked')
    @UseGuards(JwtAuthGuard)
    async getMyLikedStories(
        @CurrentUser() user: any,
        @Query('page') page?: string,
        @Query('limit') limit?: string
    ) {
        return this.storiesService.getLikedStories(
            user.id,
            page ? parseInt(page) : undefined,
            limit ? parseInt(limit) : undefined
        );
    }

    @Get('me/list')
    @UseGuards(JwtAuthGuard)
    findMyStories(@CurrentUser() user: any, @Query() query: StoryQueryDto) {
        return this.storiesService.findMyStories(user.id, query);
    }

    @Post()
    @UseGuards(JwtAuthGuard)
    create(@CurrentUser() user: any, @Body() createStoryDto: CreateStoryDto) {
        return this.storiesService.create(user.id, user.role, createStoryDto);
    }

    @Post('upload-cover')
    @UseGuards(JwtAuthGuard)
    @UseInterceptors(
        FileInterceptor('file', {
            storage: memoryStorage(),
            limits: {
                fileSize: 10 * 1024 * 1024, // 10MB
            },
            fileFilter: imageMulterFilter,
        })
    )
    async uploadCover(
        @UploadedFile(
            new ImageNormalizePipe({
                maxSizeBytes: 10 * 1024 * 1024,
                maxWidth: 1080,
                quality: 82,
                policy: 'force-webp',
            }),
        )
        file: Express.Multer.File,
    ) {
        const imageUrl = await this.cloudinaryService.uploadImage(file, 'story-covers');

        return {
            success: true,
            data: { coverImage: imageUrl },
            message: 'Cover image uploaded successfully',
            timestamp: new Date().toISOString(),
        };
    }

    @Post(':storyId/like')
    @UseGuards(JwtAuthGuard)
    async likeStory(@Param('storyId') storyId: string, @CurrentUser() user: any) {
        return this.storiesService.likeStory(user.id, storyId);
    }

    @Delete(':storyId/like')
    @UseGuards(JwtAuthGuard)
    async unlikeStory(@Param('storyId') storyId: string, @CurrentUser() user: any) {
        return this.storiesService.unlikeStory(user.id, storyId);
    }

    @Get(':storyId/like')
    @UseGuards(JwtAuthGuard)
    async checkLiked(@Param('storyId') storyId: string, @CurrentUser() user: any) {
        const isLiked = await this.storiesService.isLiked(user.id, storyId);
        return { isLiked };
    }

    @Post(':slug/buy')
    @UseGuards(JwtAuthGuard)
    buyStory(@Param('slug') slug: string, @CurrentUser() user: any) {
        return this.storiesService.buyStory(user.id, slug);
    }

    @Public()
    @Get(':slug/access')
    getAccessInfo(@Param('slug') slug: string, @CurrentUser() user?: any) {
        return this.storiesService.getAccessInfo(slug, user?.id);
    }

    @Post(':id/publish')
    @UseGuards(JwtAuthGuard)
    publish(@Param('id') id: string, @CurrentUser() user: any) {
        return this.storiesService.publish(id, user.id, user.role);
    }

    @Patch(':id')
    @UseGuards(JwtAuthGuard)
    update(
        @Param('id') id: string,
        @CurrentUser() user: any,
        @Body() updateStoryDto: UpdateStoryDto
    ) {
        return this.storiesService.update(id, user.id, user.role, updateStoryDto);
    }

    /** Bật / tắt nhận yêu quảng cáo (Phase B2.1 — chỉ tác giả đủ eligibility). */
    @Patch(':id/ad-revenue')
    @UseGuards(JwtAuthGuard)
    setAdRevenue(
        @Param('id') id: string,
        @CurrentUser() user: any,
        @Body() body: { enabled: boolean },
    ) {
        return this.storiesService.setAdRevenueEnabled(id, user.id, !!body.enabled);
    }

    @Delete(':id')
    @UseGuards(JwtAuthGuard)
    remove(@Param('id') id: string, @CurrentUser() user: any) {
        return this.storiesService.remove(id, user.id, user.role);
    }

    @Public()
    @Get(':storyId/similar')
    async getSimilarStories(
        @Param('storyId') storyId: string,
        @Query('limit') limit?: number,
        @CurrentUser() user?: any,
    ) {
        const limitNum = limit ? parseInt(limit.toString(), 10) : 10;
        const adultOk = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getSimilarStories(storyId, Math.min(limitNum, 20), adultOk);
    }

    @Get('recommended')
    async getRecommendedStories(
        @CurrentUser() user: any,
        @Query('limit') limit?: number,
    ) {
        if (!user) {
            throw new UnauthorizedException('Vui lòng đăng nhập để xem gợi ý');
        }
        const limitNum = limit ? parseInt(limit.toString(), 10) : 10;
        const adult = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        return this.storiesService.getRecommendedStories(user.id, Math.min(limitNum, 20), adult);
    }

    @Public()
    @Get(':slug')
    async findOne(@Param('slug') slug: string, @CurrentUser() user?: any) {
        const adult = user?.role === 'ADMIN' || user?.allowAdultContent === true;
        const story = await this.storiesService.findOne(slug, user?.id, adult);
        // Increment view count (async, don't wait) — theo đường dẫn đang dùng, vì URL có thể là đường dẫn cũ
        this.storiesService.incrementViewCount(story.slug).catch(() => { });
        return story;
    }
}

