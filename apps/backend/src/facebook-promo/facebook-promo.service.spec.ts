import { Logger } from '@nestjs/common';
import { FacebookPromoService } from './facebook-promo.service';

const COVER = 'https://cdn.yeuyeu.net/bia.jpg';
const NO_IMAGE = 'chưa tải được ảnh nào';

/** Redis giả: đủ get/set/del/existsStrict, nhớ TTL để kiểm và cho hết hạn bằng tay. */
function fakeRedis() {
    const data = new Map<string, string>();
    const ttl = new Map<string, number | undefined>();
    return {
        data,
        ttl,
        isEnabled: () => true,
        get: async (k: string) => data.get(k) ?? null,
        set: async (k: string, v: string, sec?: number) => {
            data.set(k, v);
            ttl.set(k, sec);
        },
        del: async (...keys: string[]) => keys.forEach((k) => data.delete(k)),
        existsStrict: async (k: string) => data.has(k),
    };
}

/** `reply(ids)`: Page Manager trả gì cho lượt đẩy gồm các truyện `ids`. */
function setup(ids: string[], reply: (ids: string[]) => any) {
    const redis = fakeRedis();
    const snap = (title: string) => ({ title, description: '', coverImage: COVER, author: 'A', categories: [] });
    ids.forEach((id) => redis.data.set(`fbpromo:snap:${id}`, JSON.stringify(snap(`Truyện ${id}`))));
    const prisma: any = {
        story: {
            findMany: jest.fn().mockResolvedValue(ids.map((id) => ({ id, slug: `slug-${id}` }))),
            findUnique: jest.fn().mockResolvedValue({
                title: 'Truyện', description: '', coverImage: COVER, authorName: 'A', maturity: 'ALL', author: null,
                storyCategories: [],
            }),
        },
    };
    const pushes: string[][] = [];
    const items: any[] = [];
    global.fetch = jest.fn().mockImplementation(async (_url: string, init: any) => {
        const args = JSON.parse(init.body).params.arguments;
        const sent = args.items.map((i: any) => i.external_id.replace(/^story-/, ''));
        pushes.push(sent);
        items.push(...args.items);
        const text = JSON.stringify(reply(sent));
        return new Response(JSON.stringify({ result: { content: [{ text }] } }), {
            headers: { 'content-type': 'application/json' },
        });
    }) as any;
    return { service: new FacebookPromoService(prisma, redis as any), redis, pushes, items };
}

const created = (ids: string[], waiting: { external_id: string; reason: string }[] = []) => ({
    created: ids.length, updated: 0, skipped: 0, errors: 0,
    items: ids.map((id) => ({ external_id: `story-${id}`, result: 'created', warnings: [] })),
    schedule: { scheduled: [], rescheduled: [], unchanged: [], waiting, errors: [] },
});

describe('FacebookPromoService: bài Page Manager chưa tải được ảnh', () => {
    const env = { ...process.env };
    const realFetch = global.fetch;

    beforeEach(() => {
        process.env.FB_PROMO_MCP_URL = 'http://page-manager.test/mcp';
        process.env.FB_PROMO_API_KEY = 'khoa-thu';
        delete process.env.FB_PROMO_IMAGE_HOSTS;
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
        process.env = { ...env };
        global.fetch = realFetch;
        jest.restoreAllMocks();
    });

    it('không coi là đẩy xong: nghỉ khoảng 1 giờ rồi đẩy lại, có ảnh mới thôi', async () => {
        let dead = true;
        const { service, redis, pushes, items } = setup(['a', 'b'], (ids) =>
            created(ids, dead && ids.includes('a') ? [{ external_id: 'story-a', reason: NO_IMAGE }] : []));

        await service.syncNewStories();
        expect(pushes).toEqual([['a', 'b']]);
        expect(redis.data.has('fbpromo:done:a')).toBe(false);
        expect(redis.data.has('fbpromo:done:b')).toBe(true); // truyện khác cùng lượt vẫn xong như cũ
        // hết hạn trước lượt cron thứ 6 (60 phút) nhưng sau lượt thứ 5
        expect(redis.ttl.get('fbpromo:noimg:a')).toBeGreaterThan(50 * 60);
        expect(redis.ttl.get('fbpromo:noimg:a')).toBeLessThan(60 * 60);

        await service.syncNewStories(); // còn trong giờ nghỉ: không gọi Page Manager
        expect(pushes).toHaveLength(1);

        redis.data.delete('fbpromo:noimg:a'); // hết giờ nghỉ, ảnh vẫn lỗi: lại nghỉ
        await service.syncNewStories();
        expect(pushes).toEqual([['a', 'b'], ['a']]);
        expect(redis.data.has('fbpromo:done:a')).toBe(false);
        expect(redis.data.has('fbpromo:noimg:a')).toBe(true);

        redis.data.delete('fbpromo:noimg:a'); // ảnh sống lại: Page Manager hẹn giờ được, truyện xong hẳn
        dead = false;
        await service.syncNewStories();
        expect(items[items.length - 1]).toMatchObject({ external_id: 'story-a', image_urls: [COVER] });
        expect(redis.data.has('fbpromo:done:a')).toBe(true);
        await service.syncNewStories();
        expect(pushes).toHaveLength(3);
    });

    it('lý do chờ khác, hoặc nhân viên đã sửa bài trên Page Manager, vẫn là đẩy xong', async () => {
        const { service, redis } = setup(['a', 'b'], (ids) => ({
            ...created(ids, [{ external_id: 'story-a', reason: 'còn chỗ cần điền: [TÊN]' }]),
            items: [
                { external_id: 'story-a', result: 'created' },
                { external_id: 'story-b', result: 'skipped', reason: 'nhân viên đã sửa tay bài này, không ghi đè' },
            ],
        }));
        await service.syncNewStories();
        expect(redis.data.has('fbpromo:done:a') && redis.data.has('fbpromo:done:b')).toBe(true);
    });

    it('truyện có ảnh hỏng hẳn không chiếm chỗ của truyện mới', async () => {
        const dead = Array.from({ length: 20 }, (_, i) => `hong${i}`);
        const { service, pushes } = setup([...dead, 'moi'], (ids) =>
            created(ids, ids.filter((id) => id !== 'moi').map((id) => ({ external_id: `story-${id}`, reason: NO_IMAGE }))));
        await service.syncNewStories();
        await service.syncNewStories();
        expect(pushes).toEqual([dead, ['moi']]);
    });

    it('chụp lại bản duyệt (vd đổi ảnh bìa) thì lượt sau đẩy luôn, không đợi hết giờ nghỉ', async () => {
        const { service, redis, pushes } = setup(['a'], (ids) => created(ids));
        redis.data.set('fbpromo:noimg:a', '1');
        await service.syncNewStories();
        expect(pushes).toHaveLength(0);
        expect(await service.snapshotApproved('a')).toBe('saved');
        await service.syncNewStories();
        expect(pushes).toEqual([['a']]);
    });
});
