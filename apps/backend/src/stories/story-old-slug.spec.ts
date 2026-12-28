import { NotFoundException } from '@nestjs/common';
import { ChaptersController } from '../chapters/chapters.controller';
import { ChaptersService } from '../chapters/chapters.service';
import { StoriesController } from './stories.controller';
import { StoriesService } from './stories.service';

type Row = { id: string; slug: string; title: string; authorId: string; isPublished: boolean; publishedAt: Date | null };

/** CSDL giả trong bộ nhớ: đủ các lệnh mà đổi tên / tìm truyện dùng tới. */
function setup(...rows: Array<Partial<Row> & { id: string; slug: string; accessType?: string; price?: number }>) {
  const stories: Row[] = rows.map((r) => ({
    title: r.slug, authorId: 'tg', isPublished: true, publishedAt: new Date(), ...r,
  }));
  const old = new Map<string, string>(); // slug cũ → id truyện
  const view = (s?: Row) => (s ? { maturity: 'ALL', accessType: 'FREE', price: 0, storyCategories: [], chapters: [], ...s } : null);
  const match = (s: Row, w: any): boolean =>
    w.OR ? w.OR.some((o: any) => match(s, o)) :
    (w.slug === undefined || s.slug === w.slug) && (w.id === undefined || (w.id.not ? s.id !== w.id.not : s.id === w.id));
  const prisma: any = {
    story: {
      findUnique: async ({ where }: any) => view(stories.find((s) => match(s, where))),
      findFirst: async ({ where }: any) => view(stories.find((s) => match(s, where))),
      update: async ({ where, data }: any) => view(Object.assign(stories.find((s) => s.id === where.id)!, data)),
    },
    storyOldSlug: {
      findUnique: async ({ where }: any) =>
        old.has(where.slug) ? { story: view(stories.find((s) => s.id === old.get(where.slug))) } : null,
      findFirst: async ({ where }: any) =>
        old.has(where.slug) && old.get(where.slug) !== where.storyId?.not ? { slug: where.slug } : null,
      deleteMany: async ({ where }: any) => old.delete(where.slug),
      upsert: async ({ create }: any) => old.set(create.slug, create.storyId),
    },
    user: { findUnique: async () => null },
    chapter: {
      findMany: async () => [],
      findFirst: async ({ where }: any) =>
        where.storyId === 'a' && where.slug === 'chuong-1' ? { id: 'c1', slug: 'chuong-1', isPublished: true, content: 'x' } : null,
      update: jest.fn(async () => ({})),
    },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  };
  const service = new StoriesService(prisma, { syncStory: jest.fn() } as any, {} as any, {} as any);
  const rename = (id: string, title: string) => service.update(id, 'tg', 'USER' as any, { title } as any);
  return { prisma, service, rename, old };
}

describe('Đường dẫn cũ của truyện đã đổi tên', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('link cũ vẫn ra đúng truyện, kèm đường dẫn đang dùng — cả sau nhiều lần đổi tên', async () => {
    const { service, rename } = setup({ id: 'a', slug: 'the-gioi' });
    await rename('a', 'Thế Giới Mới');
    await rename('a', 'Thế Giới Khác');
    for (const slug of ['the-gioi', 'the-gioi-moi', 'the-gioi-khac']) {
      expect(await service.findOne(slug)).toMatchObject({ id: 'a', slug: 'the-gioi-khac' });
    }
    await expect(service.findOne('khong-co')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('đổi về tên cũ: đường dẫn đó lại là đường dẫn chính, không trỏ vòng', async () => {
    const { service, rename, old } = setup({ id: 'a', slug: 'the-gioi' });
    await rename('a', 'Thế Giới Mới');
    await rename('a', 'Thế Giới');
    expect([...old]).toEqual([['the-gioi-moi', 'a']]);
    expect(await service.findOne('the-gioi-moi')).toMatchObject({ slug: 'the-gioi' });
  });

  it('truyện khác không lấy được đường dẫn cũ, nên link cũ không dẫn nhầm truyện', async () => {
    const { service, rename } = setup({ id: 'a', slug: 'the-gioi' }, { id: 'b', slug: 'truyen-b' });
    await rename('a', 'Thế Giới Mới');
    expect(await rename('b', 'Thế Giới')).toMatchObject({ slug: 'the-gioi-1' });
    expect(await service.findOne('the-gioi')).toMatchObject({ id: 'a' });
  });

  it('không nhớ gì khi đường dẫn giữ nguyên, hoặc truyện là bản nháp chưa từng lên web', async () => {
    const { rename, old } = setup(
      { id: 'a', slug: 'the-gioi' },
      { id: 'n', slug: 'ban-nhap', isPublished: false, publishedAt: null },
      { id: 'g', slug: 'da-go', isPublished: false },
    );
    await rename('a', 'Thế giới!');
    await rename('n', 'Tên khác');
    expect(old.size).toBe(0);
    await rename('g', 'Tên mới của truyện đã gỡ'); // từng lên web: link cũ đã có người giữ
    expect([...old.keys()]).toEqual(['da-go']);
  });

  it('truyện đang ẩn vẫn bị chặn khi mở bằng đường dẫn cũ', async () => {
    const { service, rename } = setup({ id: 'a', slug: 'the-gioi', isPublished: false });
    await rename('a', 'Thế Giới Mới');
    await expect(service.findOne('the-gioi')).rejects.toThrow('không có quyền');
  });

  it('danh sách chương mở được bằng đường dẫn cũ', async () => {
    const { prisma, rename } = setup({ id: 'a', slug: 'the-gioi' });
    await rename('a', 'Thế Giới Mới');
    const findAll = jest.fn().mockResolvedValue([]);
    const controller = new ChaptersController({ findAll, findByStory: findAll, findAllByStory: findAll } as any, prisma);
    await controller.findAll('the-gioi');
    expect(findAll.mock.calls[0][0]).toBe('a');
    await expect(controller.findAll('khong-co')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('đọc chương bằng đường dẫn cũ: ra đúng chương và vẫn tính lượt xem', async () => {
    const { prisma, rename } = setup({ id: 'a', slug: 'the-gioi' });
    await rename('a', 'Thế Giới Mới');
    const chapters = new ChaptersService(prisma, {} as any, {} as any, {} as any);
    expect(await chapters.findOne('the-gioi', 'chuong-1')).toMatchObject({ id: 'c1' });
    await chapters.incrementViewCount('the-gioi', 'chuong-1');
    expect(prisma.chapter.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { viewCount: { increment: 1 } } });
  });

  it('mở trang truyện bằng đường dẫn cũ: lượt xem cộng theo đường dẫn đang dùng', async () => {
    const { service, rename } = setup({ id: 'a', slug: 'the-gioi' });
    await rename('a', 'Thế Giới Mới');
    const view = jest.spyOn(service, 'incrementViewCount').mockResolvedValue(undefined);
    const controller: StoriesController = Object.assign(Object.create(StoriesController.prototype), { storiesService: service });
    await controller.findOne('the-gioi');
    expect(view).toHaveBeenCalledWith('the-gioi-moi');
  });

  it('truyện VIP: xem quyền đọc và mua được bằng đường dẫn cũ', async () => {
    const { service, rename } = setup({ id: 'a', slug: 'the-gioi', accessType: 'VIP', price: 50 });
    await rename('a', 'Thế Giới Mới');
    expect(await service.getAccessInfo('the-gioi')).toMatchObject({ price: 50, canRead: false });
    const payForStory = jest.fn().mockResolvedValue({ alreadyOwned: false, newBalance: 0 });
    (service as any).walletService = { payForStory };
    await service.buyStory('doc-gia', 'the-gioi');
    expect(payForStory).toHaveBeenCalledWith('doc-gia', 'tg', expect.objectContaining({ id: 'a', price: 50 }));
    await expect(service.buyStory('doc-gia', 'khong-co')).rejects.toBeInstanceOf(NotFoundException);
  });
});
