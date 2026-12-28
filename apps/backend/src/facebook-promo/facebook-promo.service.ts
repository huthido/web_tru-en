import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationPriority, NotificationType, StoryMaturity, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PUBLIC_STORY_WHERE } from '../stories/stories.service';
import { containsLink } from './strip-urls';

/**
 * Nghỉ giữa hai lần đẩy lại bài chưa tải được ảnh. Dưới 1 giờ một chút để đúng lượt cron thứ 6 thì thử lại; không
 * thử mỗi 10 phút để truyện có ảnh hỏng hẳn không chiếm chỗ (20 truyện/lượt) của truyện mới.
 */
const NO_IMAGE_RETRY_SEC = 55 * 60;

/**
 * Tự lên lịch bài giới thiệu truyện MỚI ĐƯỢC DUYỆT lên Trang Facebook qua
 * Meta Page Manager (D:\code\python\meta-page-manager, tool MCP `push_content`
 * với `auto_schedule: true`).
 *
 * - Lúc admin duyệt truyện LẦN ĐẦU, ApprovalsService gọi snapshotApproved(): chụp
 *   tên/mô tả/ảnh bìa đúng bản admin đã duyệt vào Redis (`fbpromo:snap:<id>`).
 *   Bài Facebook chỉ dùng bản chụp này — tác giả sửa truyện sau khi duyệt
 *   (PATCH /stories không cần duyệt lại) KHÔNG lọt lên Trang chính thức.
 *   Truyện duyệt trước khi bật tính năng không có bản chụp → không bị đẩy.
 * - Cron 10 phút: truyện có bản chụp, đã công khai (PUBLIC_STORY_WHERE — có ≥1
 *   chương đăng), maturity ALL (18+ không lên Facebook), publishedAt trong
 *   FB_PROMO_LOOKBACK_DAYS ngày.
 * - Mô tả bị bỏ mọi URL; ảnh bìa chỉ gửi khi thuộc FB_PROMO_IMAGE_HOSTS
 *   (mặc định cdn.yeuyeu.net) — tránh tác giả đưa ảnh/host tuỳ ý lên Trang.
 * - Page Manager tự xếp giờ: tối đa FB_PROMO_MAX_PER_DAY bài/ngày, cách nhau
 *   ≥ FB_PROMO_MIN_GAP_HOURS giờ, và giãn lại cả hàng đợi khi nhiều truyện
 *   được duyệt cùng lúc. external_id = `story-<id>` nên đẩy lại không tạo trùng.
 * - Truyện đã đẩy xong được nhớ trong Redis (`fbpromo:done:<id>`, 45 ngày).
 * - Page Manager chưa tải được ảnh bìa thì giữ bài ở bản nháp, không hẹn giờ (`schedule.waiting`): truyện
 *   KHÔNG được coi là đẩy xong, khoảng 1 giờ sau đẩy lại (`fbpromo:noimg:<id>`) cho tới khi có ảnh, nhân viên
 *   sửa bài trên Page Manager, hoặc quá FB_PROMO_LOOKBACK_DAYS ngày (khi đó bài nằm chờ ở Lịch đăng).
 *
 * Tắt khi thiếu FB_PROMO_MCP_URL hoặc FB_PROMO_API_KEY.
 */
@Injectable()
export class FacebookPromoService {
    private readonly logger = new Logger(FacebookPromoService.name);
    private running = false;
    private memDone = new Set<string>(); // khi không có Redis (dev)
    private memSnap = new Map<string, string>();

    private readonly url = (process.env.FB_PROMO_MCP_URL || '').trim();
    private readonly key = (process.env.FB_PROMO_API_KEY || '').trim();
    private readonly page = (process.env.FB_PROMO_PAGE || '').trim();
    private readonly source = (process.env.FB_PROMO_SOURCE || 'yeuyeu.net').trim();
    private readonly siteUrl = (process.env.FB_PROMO_SITE_URL || 'https://yeuyeu.net').replace(/\/+$/, '');
    private readonly maxPerDay = Number(process.env.FB_PROMO_MAX_PER_DAY || 3);
    private readonly minGapHours = Number(process.env.FB_PROMO_MIN_GAP_HOURS || 3);
    private readonly lookbackDays = Number(process.env.FB_PROMO_LOOKBACK_DAYS || 7);
    private readonly imageHosts = (process.env.FB_PROMO_IMAGE_HOSTS || 'cdn.yeuyeu.net')
        .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);

    constructor(
        private readonly prisma: PrismaService,
        private readonly redis: RedisService,
        @Optional() private readonly notifications?: NotificationsService,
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

    /**
     * Gọi khi admin duyệt tay / tự xuất bản truyện lần đầu: lưu bản nội dung admin đã xem.
     * Không bao giờ ném lỗi (không làm hỏng việc duyệt) — trả kết quả để script báo đúng.
     */
    async snapshotApproved(storyId: string, opts: { forceNames?: boolean } = {}): Promise<SnapshotResult> {
        if (!this.isEnabled()) return 'disabled';
        const fail = (why: string): SnapshotResult => {
            this.logger.error(
                `FB promo: KHÔNG lưu được bản duyệt của truyện ${storyId} (${why}) — truyện sẽ không lên Facebook. ` +
                `Chụp lại: node dist/scripts/fb-promo-snapshot.js ${storyId}`,
            );
            return 'failed';
        };
        try {
            const s = await this.prisma.story.findUnique({
                where: { id: storyId },
                select: {
                    title: true, description: true, coverImage: true, authorName: true, maturity: true,
                    author: { select: { displayName: true, username: true } },
                    storyCategories: { select: { category: { select: { name: true } } } },
                },
            });
            if (!s) return 'not-found';
            if (s.maturity !== StoryMaturity.ALL) {
                this.logger.log(`FB promo: truyện ${storyId} là 18+ — không đăng Facebook.`);
                return 'skipped-mature';
            }
            const snap: Snapshot = {
                title: s.title,
                description: s.description || '',
                coverImage: s.coverImage || '',
                author: s.authorName || s.author?.displayName || s.author?.username || '',
                categories: s.storyCategories.map((c) => c.category?.name).filter(Boolean).slice(0, 4) as string[],
                ...(opts.forceNames ? { forceNames: true } : {}),
            };
            const blocked = nameLinkProblem(snap);
            if (blocked) {
                // Bỏ cả bản chụp cũ (nếu có) cho khớp thông báo "không tự đăng" gửi admin.
                await this.block(storyId, snap, blocked);
                await this.dropSnapshot(storyId);
                // RedisService.set/del nuốt lỗi → xác minh bằng existsStrict (ném khi Redis hỏng → fail).
                if (this.redis.isEnabled()) {
                    if (!(await this.redis.existsStrict(`fbpromo:blocked:${storyId}`))) {
                        return fail('không ghi được cờ chặn fbpromo:blocked');
                    }
                    if (await this.redis.existsStrict(`fbpromo:snap:${storyId}`)) {
                        return fail('bị chặn nhưng CHƯA xoá được bản chụp cũ — chỉ cờ chặn giữ nó lại');
                    }
                }
                return 'blocked-link';
            }
            const raw = JSON.stringify(snap);
            if (!this.redis.isEnabled()) {
                this.memSnap.set(storyId, raw); // dev: chỉ sống trong process này
                return 'saved-memory';
            }
            const key = `fbpromo:snap:${storyId}`;
            await this.redis.set(key, raw, (this.lookbackDays + 7) * 86400);
            // RedisService.set nuốt lỗi → đọc lại để chắc bản chụp đã lưu.
            if ((await this.redis.get(key)) !== raw) return fail('Redis không lưu được');
            // chụp lại (vd đổi ảnh bìa hỏng): lượt cron tới đẩy luôn, không đợi hết giờ nghỉ của lần tải ảnh lỗi trước
            await this.redis.del(`fbpromo:blocked:${storyId}`, `fbpromo:noimg:${storyId}`);
            if (await this.redis.existsStrict(`fbpromo:blocked:${storyId}`)) {
                return fail('không xoá được cờ chặn cũ fbpromo:blocked');
            }
            this.logger.log(`FB promo: đã lưu bản duyệt của truyện ${storyId}, chờ có chương công khai để lên lịch.`);
            return 'saved';
        } catch (e: any) {
            return fail(e?.message ?? String(e));
        }
    }

    /** Truyện có đủ điều kiện để cron đẩy không (dùng cho script kiểm tra). */
    async pendingReason(storyId: string): Promise<string | null> {
        if (await this.isDone(storyId)) return 'đã đẩy sang Page Manager trước đó (fbpromo:done)';
        const blocked = this.redis.isEnabled() ? await this.redis.get(`fbpromo:blocked:${storyId}`) : null;
        if (blocked) return `bị chặn: ${blocked}`;
        const since = new Date(Date.now() - this.lookbackDays * 86400_000);
        const s = await this.prisma.story.findFirst({
            where: { id: storyId, ...PUBLIC_STORY_WHERE },
            select: { publishedAt: true },
        });
        if (!s) return 'chưa công khai (chưa xuất bản hoặc chưa có chương đăng) — cron sẽ đẩy khi đủ điều kiện';
        if (!s.publishedAt || s.publishedAt < since) {
            return `publishedAt ngoài ${this.lookbackDays} ngày — cron sẽ KHÔNG đẩy (tăng FB_PROMO_LOOKBACK_DAYS)`;
        }
        return null;
    }

    /** Đẩy tối đa 20 truyện có bản duyệt, chưa đẩy. Trả số truyện đã gửi. */
    async syncNewStories(): Promise<number> {
        const since = new Date(Date.now() - this.lookbackDays * 86400_000);
        const todo: StoryRef[] = [];
        // Phân trang tới khi gom đủ 20 — truyện đã đẩy không chiếm chỗ của truyện mới.
        let cursor: { id: string } | undefined;
        for (let pageNo = 0; pageNo < 50 && todo.length < 20; pageNo++) {
            const batch = await this.prisma.story.findMany({
                where: { ...PUBLIC_STORY_WHERE, maturity: StoryMaturity.ALL, publishedAt: { gte: since } },
                orderBy: [{ publishedAt: 'asc' }, { id: 'asc' }],
                take: 100,
                ...(cursor ? { cursor, skip: 1 } : {}),
                select: { id: true, slug: true },
            });
            for (const s of batch) {
                if (todo.length >= 20) break;
                if (await this.isDone(s.id)) continue;
                if (await this.isBlocked(s.id)) {
                    this.logger.debug(`FB promo: bỏ qua truyện ${s.id} — có cờ chặn (xem pendingReason/script).`);
                    continue;
                }
                if (await this.isResting(s.id)) continue;
                const snap = await this.getSnapshot(s.id);
                if (snap) todo.push({ id: s.id, slug: s.slug, snap });
            }
            if (batch.length < 100) break;
            cursor = { id: batch[batch.length - 1].id };
        }
        // Tên truyện / tác giả có dấu hiệu link: KHÔNG tự đăng (không xoá chữ — xoá thì hoặc lọt link,
        // hoặc ra bài khuyết tên). Bỏ bản chụp để truyện rời hàng chờ; admin sửa tên rồi chụp lại.
        // (bản chụp cũ trước khi có kiểm tra ở snapshotApproved, hoặc bộ dò được siết thêm)
        for (let i = todo.length - 1; i >= 0; i--) {
            const t = todo[i];
            const bad = nameLinkProblem(t.snap);
            if (!bad) continue;
            await this.block(t.id, t.snap, bad);
            await this.dropSnapshot(t.id);
            todo.splice(i, 1);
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

        const sch = out.schedule ?? {};
        // Bài có gửi ảnh mà Page Manager chưa tải được: trả created/updated nhưng còn là nháp, chỉ được hẹn giờ khi
        // đẩy lại mà tải được ảnh. Các lý do chờ khác không tự hết nhờ đẩy lại nên vẫn tính là xong.
        const noImage = new Set<string>(
            (sch.waiting ?? []).filter((w: any) => /chưa tải được ảnh nào/.test(w.reason || ''))
                .map((w: any) => String(w.external_id)),
        );
        for (const r of out.items ?? []) {
            const id = String(r.external_id || '').replace(/^story-/, '');
            const retry = r.result === 'error' || (r.result === 'skipped' && /đẩy lại sau/.test(r.reason || ''));
            if (retry) {
                this.logger.warn(`FB promo: truyện ${id} lỗi: ${r.error || r.reason}`);
                continue;
            }
            for (const w of r.warnings ?? []) this.logger.warn(`FB promo: truyện ${id}: ${w}`);
            if (noImage.has(String(r.external_id))) {
                await this.rest(id);
                this.logger.warn(
                    `FB promo: truyện ${id} chưa tải được ảnh bìa, bài chưa được hẹn giờ — sẽ đẩy lại sau khoảng 1 giờ. ` +
                    `Ảnh hỏng hẳn: đổi ảnh bìa rồi chạy node dist/scripts/fb-promo-snapshot.js ${id}, ` +
                    `hoặc thêm ảnh cho bài ở Lịch đăng của Page Manager`,
                );
                continue;
            }
            await this.markDone(id);
        }
        for (const e of sch.errors ?? []) this.logger.warn(`FB promo: hẹn giờ ${e.external_id} lỗi: ${e.error}`);
        for (const w of sch.waiting ?? []) this.logger.warn(`FB promo: ${w.external_id} còn là nháp: ${w.reason}`);
        this.logger.log(
            `FB promo: gửi ${todo.length} truyện — tạo ${out.created}, sửa ${out.updated}, bỏ qua ${out.skipped}, ` +
            `lỗi ${out.errors}; hẹn mới ${sch.scheduled?.length ?? 0}, hẹn lại ${sch.rescheduled?.length ?? 0}`,
        );
        return todo.length;
    }

    private toItem(s: StoryRef) {
        const { snap } = s;
        const link = `${this.siteUrl}/truyen/${s.slug}`;
        let desc = excerpt(stripHtml(snap.description), 450);
        if (containsLink(desc)) {
            // Không cắt chữ: bỏ cả mô tả, bài vẫn có tên + thể loại + link truyện.
            this.logger.warn(`FB promo: mô tả truyện ${s.id} có dấu hiệu link — đăng bài không kèm mô tả.`);
            desc = '';
        }
        const lines = [
            `📖 Truyện mới trên YÊU: ${snap.title}`,
            snap.author ? `✍️ Tác giả: ${snap.author}` : '',
            snap.categories.length ? `🏷️ Thể loại: ${snap.categories.join(', ')}` : '',
            desc ? `\n${desc}` : '',
            `\n👉 Đọc ngay: ${link}`,
        ].filter(Boolean);
        const item: Record<string, unknown> = {
            external_id: `story-${s.id}`,
            title: noBrackets(snap.title).slice(0, 120),
            // Page Manager chặn duyệt bài có [NGOẶC VUÔNG] (chỗ cần điền) — tên/mô tả truyện hay có "[Hoàn]".
            message: noBrackets(lines.join('\n')),
            link,
        };
        if (this.trustedImage(snap.coverImage)) item.image_urls = [snap.coverImage];
        return item;
    }

    private trustedImage(url: string): boolean {
        try {
            const u = new URL(url);
            return u.protocol === 'https:' && !u.username && !u.password && !u.port
                && this.imageHosts.includes(u.hostname.toLowerCase());
        } catch {
            return false;
        }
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
        const ct = res.headers.get('content-type') || '';
        let data: any;
        try {
            data = JSON.parse(text);
        } catch {
            throw new Error(`Page Manager (${this.url}) trả phản hồi không phải JSON (ct=${ct}): ${text.slice(0, 300)}`);
        }
        if (data.error) throw new Error(`JSON-RPC: ${JSON.stringify(data.error).slice(0, 300)}`);
        const content = data.result?.content?.[0]?.text ?? '';
        if (data.result?.isError) throw new Error(content.slice(0, 500));
        try {
            return JSON.parse(content);
        } catch {
            throw new Error(`Kết quả tool ${name} không phải JSON: ${String(content).slice(0, 300)}`);
        }
    }

    /** Ghi lý do chặn bền (Redis) + log error + thông báo trong app cho mọi admin. */
    private async block(id: string, snap: Snapshot, why: string): Promise<void> {
        const msg = `${why}. Sửa rồi chạy: node dist/scripts/fb-promo-snapshot.js ${id} ` +
            `(nhận nhầm thì thêm --force)`;
        this.logger.error(`FB promo: truyện ${id} "${snap.title.slice(0, 80)}" KHÔNG tự đăng Facebook — ${msg}`);
        if (this.redis.isEnabled()) {
            await this.redis.set(`fbpromo:blocked:${id}`, why, (this.lookbackDays + 30) * 86400);
        }
        if (!this.notifications) return;
        try {
            const admins = await this.prisma.user.findMany({ where: { role: UserRole.ADMIN }, select: { id: true } });
            await Promise.all(admins.map((a) => this.notifications!.notifyUser(a.id, {
                title: 'Truyện không tự đăng Facebook',
                content: `"${snap.title.slice(0, 80)}": ${msg}`,
                type: NotificationType.WARNING,
                priority: NotificationPriority.HIGH,
            })));
        } catch (e: any) {
            this.logger.warn(`FB promo: không gửi được thông báo admin cho truyện ${id}: ${e?.message ?? e}`);
        }
    }

    private async isBlocked(id: string): Promise<boolean> {
        return this.redis.isEnabled() && (await this.redis.get(`fbpromo:blocked:${id}`)) !== null;
    }

    private async dropSnapshot(id: string): Promise<void> {
        if (this.redis.isEnabled()) await this.redis.del(`fbpromo:snap:${id}`);
        else this.memSnap.delete(id);
    }

    private async getSnapshot(id: string): Promise<Snapshot | null> {
        const raw = this.redis.isEnabled() ? await this.redis.get(`fbpromo:snap:${id}`) : this.memSnap.get(id) ?? null;
        if (!raw) return null;
        try {
            return JSON.parse(raw) as Snapshot;
        } catch (e: any) {
            this.logger.warn(`FB promo: bản duyệt của truyện ${id} hỏng (${e?.message ?? e}) — bỏ qua.`);
            return null;
        }
    }

    private async isDone(id: string): Promise<boolean> {
        if (this.redis.isEnabled()) return (await this.redis.get(`fbpromo:done:${id}`)) !== null;
        return this.memDone.has(id);
    }

    /** Đang nghỉ sau lần Page Manager không tải được ảnh bìa. Không có Redis (dev) hoặc Redis lỗi: thử lại ngay lượt sau. */
    private async isResting(id: string): Promise<boolean> {
        return this.redis.isEnabled() && (await this.redis.get(`fbpromo:noimg:${id}`)) !== null;
    }

    private async rest(id: string): Promise<void> {
        if (this.redis.isEnabled()) await this.redis.set(`fbpromo:noimg:${id}`, '1', NO_IMAGE_RETRY_SEC);
    }

    private async markDone(id: string): Promise<void> {
        if (this.redis.isEnabled()) {
            await this.redis.set(`fbpromo:done:${id}`, '1', 45 * 86400);
            await this.redis.del(`fbpromo:blocked:${id}`);
        } else {
            this.memDone.add(id);
        }
    }
}

interface Snapshot {
    title: string;
    description: string;
    coverImage: string;
    author: string;
    categories: string[];
    /** Admin xác nhận tên truyện/tác giả bị bộ dò link nhận nhầm (script --force). */
    forceNames?: boolean;
}

export type SnapshotResult =
    'saved' | 'saved-memory' | 'skipped-mature' | 'blocked-link' | 'not-found' | 'failed' | 'disabled';

/** Tên truyện / tác giả có dấu hiệu link → lý do chặn (null = ổn). forceNames = admin xác nhận nhận nhầm. */
function nameLinkProblem(snap: Snapshot): string | null {
    if (snap.forceNames) return null;
    if (containsLink(snap.title)) return 'tên truyện có dấu hiệu link';
    if (containsLink(snap.author)) return 'tên tác giả có dấu hiệu link';
    return null;
}

interface StoryRef {
    id: string;
    slug: string;
    snap: Snapshot;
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

export function excerpt(s: string, max: number): string {
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('\n'));
    // Cắt ở cuối câu/đoạn: giữ nguyên, không thêm "…" (trước đây cắt ở "\n" ra một dòng "…" lẻ).
    if (end > max * 0.5) return cut.slice(0, end + 1).trimEnd();
    return cut.replace(/\s+\S*$/, '').trimEnd() + '…';
}

function noBrackets(s: string): string {
    return s.replace(/\[/g, '(').replace(/\]/g, ')');
}
