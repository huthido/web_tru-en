import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { StoryMaturity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { PUBLIC_STORY_WHERE } from '../stories/stories.service';

/**
 * Tự lên lịch bài giới thiệu truyện MỚI ĐƯỢC DUYỆT lên Trang Facebook qua
 * Meta Page Manager (D:\code\python\meta-page-manager, tool MCP `push_content`
 * với `auto_schedule: true`).
 *
 * - Cron 10 phút: lấy truyện công khai (PUBLIC_STORY_WHERE — có ≥1 chương đăng),
 *   maturity ALL (truyện 18+ không quảng bá lên Facebook), publishedAt trong
 *   FB_PROMO_LOOKBACK_DAYS ngày và sau mốc bắt đầu (lần chạy đầu = lúc bật,
 *   không đẩy cả kho cũ; muốn đẩy lùi thì đặt FB_PROMO_SINCE).
 * - Page Manager tự xếp giờ: tối đa FB_PROMO_MAX_PER_DAY bài/ngày, cách nhau
 *   ≥ FB_PROMO_MIN_GAP_HOURS giờ, và giãn lại cả hàng đợi khi nhiều truyện
 *   được duyệt cùng lúc. external_id = `story-<id>` nên đẩy lại không tạo trùng.
 * - Truyện đã đẩy xong được nhớ trong Redis (`fbpromo:done:<id>`, 45 ngày).
 *
 * Tắt khi thiếu FB_PROMO_MCP_URL hoặc FB_PROMO_API_KEY.
 */
@Injectable()
export class FacebookPromoService {
    private readonly logger = new Logger(FacebookPromoService.name);
    private running = false;
    private memDone = new Set<string>(); // khi không có Redis (dev)
    private memStart: string | null = null;

    private readonly url = (process.env.FB_PROMO_MCP_URL || '').trim();
    private readonly key = (process.env.FB_PROMO_API_KEY || '').trim();
    private readonly page = (process.env.FB_PROMO_PAGE || '').trim();
    private readonly source = (process.env.FB_PROMO_SOURCE || 'yeuyeu.net').trim();
    private readonly siteUrl = (process.env.FB_PROMO_SITE_URL || 'https://yeuyeu.net').replace(/\/+$/, '');
    private readonly maxPerDay = Number(process.env.FB_PROMO_MAX_PER_DAY || 3);
    private readonly minGapHours = Number(process.env.FB_PROMO_MIN_GAP_HOURS || 3);
    private readonly lookbackDays = Number(process.env.FB_PROMO_LOOKBACK_DAYS || 7);

    constructor(
        private readonly prisma: PrismaService,
        private readonly redis: RedisService,
    ) {}

    isEnabled(): boolean {
        return !!(this.url && this.key);
    }

    @Cron('*/10 * * * *')
    async tick() {
        if (!this.isEnabled() || this.running) return;
        this.running = true;
        try {
            await this.syncNewStories();
        } catch (e: any) {
            this.logger.warn(`Đẩy truyện mới sang Page Manager lỗi: ${e?.message ?? e}`);
        } finally {
            this.running = false;
        }
    }

    /** Đẩy tối đa 20 truyện mới chưa đẩy. Trả số truyện đã gửi. */
    async syncNewStories(): Promise<number> {
        const start = await this.startMark();
        const lookback = new Date(Date.now() - this.lookbackDays * 86400_000);
        const since = start > lookback ? start : lookback;
        const stories = await this.prisma.story.findMany({
            where: {
                ...PUBLIC_STORY_WHERE,
                maturity: StoryMaturity.ALL,
                publishedAt: { gte: since },
            },
            orderBy: { publishedAt: 'asc' },
            take: 100,
            select: {
                id: true, title: true, slug: true, description: true, coverImage: true,
                authorName: true, accessType: true,
                author: { select: { displayName: true, username: true } },
                storyCategories: { select: { category: { select: { name: true } } } },
            },
        });
        const todo: typeof stories = [];
        for (const s of stories) {
            if (!(await this.isDone(s.id))) todo.push(s);
            if (todo.length >= 20) break;
        }
        if (!todo.length) return 0;

        const out = await this.callTool('push_content', {
            source: this.source,
            ...(this.page ? { page: this.page } : {}),
            auto_schedule: true,
            max_per_day: this.maxPerDay,
            min_gap_hours: this.minGapHours,
            items: todo.map((s) => this.toItem(s)),
        });

        for (const r of out.items ?? []) {
            const id = String(r.external_id || '').replace(/^story-/, '');
            const retry = r.result === 'error' || (r.result === 'skipped' && /đẩy lại sau/.test(r.reason || ''));
            if (retry) {
                this.logger.warn(`FB promo: truyện ${id} lỗi: ${r.error || r.reason}`);
                continue;
            }
            await this.markDone(id);
            for (const w of r.warnings ?? []) this.logger.warn(`FB promo: truyện ${id}: ${w}`);
        }
        const sch = out.schedule ?? {};
        for (const e of sch.errors ?? []) this.logger.warn(`FB promo: hẹn giờ ${e.external_id} lỗi: ${e.error}`);
        for (const w of sch.waiting ?? []) this.logger.warn(`FB promo: ${w.external_id} còn là nháp: ${w.reason}`);
        this.logger.log(
            `FB promo: gửi ${todo.length} truyện — tạo ${out.created}, sửa ${out.updated}, bỏ qua ${out.skipped}, ` +
            `lỗi ${out.errors}; hẹn mới ${sch.scheduled?.length ?? 0}, hẹn lại ${sch.rescheduled?.length ?? 0}`,
        );
        return todo.length;
    }

    private toItem(s: any) {
        const link = `${this.siteUrl}/truyen/${s.slug}`;
        const author = s.authorName || s.author?.displayName || s.author?.username || '';
        const cats = (s.storyCategories ?? []).map((c: any) => c.category?.name).filter(Boolean).slice(0, 4);
        const desc = excerpt(stripHtml(s.description || ''), 450);
        const lines = [
            `📖 Truyện mới trên YÊU: ${s.title}`,
            author ? `✍️ Tác giả: ${author}` : '',
            cats.length ? `🏷️ Thể loại: ${cats.join(', ')}` : '',
            desc ? `\n${desc}` : '',
            `\n👉 Đọc ngay: ${link}`,
        ].filter(Boolean);
        const item: Record<string, unknown> = {
            external_id: `story-${s.id}`,
            title: noBrackets(s.title).slice(0, 120),
            // Page Manager chặn duyệt bài có [NGOẶC VUÔNG] (chỗ cần điền) — tên/mô tả truyện hay có "[Hoàn]".
            message: noBrackets(lines.join('\n')),
            link,
        };
        if (s.coverImage && /^https?:\/\//.test(s.coverImage)) item.image_urls = [s.coverImage];
        return item;
    }

    private async callTool(name: string, args: Record<string, unknown>): Promise<any> {
        const res = await fetch(this.url, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${this.key}`,
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
            // Hẹn giờ phải tải ảnh lên Facebook cho từng bài — có thể mất vài phút.
            signal: AbortSignal.timeout(5 * 60_000),
        });
        const text = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
        const data = JSON.parse(text);
        if (data.error) throw new Error(`JSON-RPC: ${JSON.stringify(data.error).slice(0, 300)}`);
        const content = data.result?.content?.[0]?.text ?? '';
        if (data.result?.isError) throw new Error(content.slice(0, 500));
        return JSON.parse(content);
    }

    private async startMark(): Promise<Date> {
        const env = process.env.FB_PROMO_SINCE;
        if (env && !isNaN(Date.parse(env))) return new Date(env);
        if (this.redis.isEnabled()) {
            const v = await this.redis.get('fbpromo:start');
            if (v) return new Date(v);
            const now = new Date().toISOString();
            await this.redis.set('fbpromo:start', now);
            return new Date(now);
        }
        this.memStart ??= new Date().toISOString();
        return new Date(this.memStart);
    }

    private async isDone(id: string): Promise<boolean> {
        if (this.redis.isEnabled()) return (await this.redis.get(`fbpromo:done:${id}`)) !== null;
        return this.memDone.has(id);
    }

    private async markDone(id: string): Promise<void> {
        if (this.redis.isEnabled()) await this.redis.set(`fbpromo:done:${id}`, '1', 45 * 86400);
        else this.memDone.add(id);
    }
}

function stripHtml(s: string): string {
    return s
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function excerpt(s: string, max: number): string {
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('\n'));
    return (end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '')) + '…';
}

function noBrackets(s: string): string {
    return s.replace(/\[/g, '(').replace(/\]/g, ')');
}
