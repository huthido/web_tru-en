import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { StoryPromotionsService } from './story-promotions.service';

const DAY = 24 * 60 * 60 * 1000;

function setup(opts: {
  settings?: Record<string, any>;
  story?: any;
  /** Đợt cuối còn hiệu lực của truyện (để nối tiếp) */
  last?: { endsAt: Date } | null;
  /** Số truyện đang chạy quảng bá */
  activeStories?: number;
} = {}) {
  const created: any[] = [];
  const promoModel = {
    findFirst: jest.fn().mockResolvedValue(opts.last ?? null),
    findMany: jest
      .fn()
      .mockResolvedValue(Array.from({ length: opts.activeStories ?? 0 }, (_, i) => ({ storyId: `other-${i}` }))),
    create: jest.fn().mockImplementation(async ({ data }: any) => {
      const row = { id: 'promo-1', ...data };
      created.push(row);
      return row;
    }),
  };
  const prisma: any = {
    settings: {
      findFirst: jest.fn().mockResolvedValue({
        storyPromotionEnabled: true,
        storyPromotionPricePerDay: 20,
        storyPromotionMaxActive: 2,
        storyPromotionFreeDays: 0,
        ...opts.settings,
      }),
    },
    story: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          opts.story === undefined ? { id: 'story-1', title: 'Truyện', slug: 'truyen', authorId: 'author-1' } : opts.story,
        ),
    },
    storyPromotion: promoModel,
    $transaction: jest.fn().mockImplementation(async (fn: any) => fn({ storyPromotion: promoModel, $executeRaw: jest.fn() })),
  };
  const wallet = { chargeStoryPromotion: jest.fn().mockResolvedValue({ balance: 940 }) };
  const notifications = { notifyUser: jest.fn().mockResolvedValue(undefined) };
  const service = new StoryPromotionsService(prisma, wallet as any, notifications as any);
  return { service, prisma, wallet, notifications, created };
}

describe('StoryPromotionsService.buy', () => {
  it('trừ đúng giá × số ngày, tạo đợt bắt đầu ngay và báo tác giả khi độc giả đẩy giúp', async () => {
    const { service, wallet, notifications, created } = setup();
    const before = Date.now();

    const res = await service.buy('reader-1', 'story-1', 3);

    expect(wallet.chargeStoryPromotion).toHaveBeenCalledWith(
      expect.anything(),
      'reader-1',
      60,
      expect.stringContaining('3 ngày'),
      'promo-1',
    );
    expect(res.newBalance).toBe(940);
    const row = created[0];
    expect(row).toMatchObject({ storyId: 'story-1', buyerId: 'reader-1', days: 3, coinsPaid: 60, source: 'PAID' });
    expect(row.startsAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(row.endsAt.getTime() - row.startsAt.getTime()).toBe(3 * DAY);
    expect(notifications.notifyUser).toHaveBeenCalledWith('author-1', expect.anything());
  });

  it('tác giả tự quảng bá truyện mình thì không tự báo cho mình', async () => {
    const { service, notifications } = setup();
    await service.buy('author-1', 'story-1', 1);
    expect(notifications.notifyUser).not.toHaveBeenCalled();
  });

  it('truyện đang có đợt thì đợt mới nối tiếp sau đợt cuối — kể cả khi mục đã đủ chỗ', async () => {
    const lastEnds = new Date(Date.now() + 2 * DAY);
    const { service, created } = setup({ last: { endsAt: lastEnds }, activeStories: 2 });

    await service.buy('reader-1', 'story-1', 7);

    expect(created[0].startsAt).toEqual(lastEnds);
    expect(created[0].endsAt.getTime()).toBe(lastEnds.getTime() + 7 * DAY);
  });

  it('hết chỗ thì truyện chưa chạy không mua được và không bị trừ yêu', async () => {
    const { service, wallet } = setup({ activeStories: 2 });
    await expect(service.buy('reader-1', 'story-1', 3)).rejects.toThrow(BadRequestException);
    expect(wallet.chargeStoryPromotion).not.toHaveBeenCalled();
  });

  it('không cho xếp trước quá 60 ngày', async () => {
    const { service, wallet } = setup({ last: { endsAt: new Date(Date.now() + 45 * DAY) } });
    await expect(service.buy('reader-1', 'story-1', 30)).rejects.toThrow(BadRequestException);
    expect(wallet.chargeStoryPromotion).not.toHaveBeenCalled();
  });

  it('ví không đủ yêu → lỗi của ví lan ra ngoài (transaction huỷ luôn đợt vừa tạo)', async () => {
    const { service, wallet } = setup();
    wallet.chargeStoryPromotion.mockRejectedValue(new BadRequestException('Số dư không đủ'));
    await expect(service.buy('reader-1', 'story-1', 3)).rejects.toThrow('Số dư không đủ');
  });

  it('tính năng tắt, truyện không đủ điều kiện (ẩn/18+), số ngày sai đều bị từ chối trước khi đụng ví', async () => {
    const off = setup({ settings: { storyPromotionEnabled: false } });
    await expect(off.service.buy('u', 'story-1', 3)).rejects.toThrow(ForbiddenException);

    const hidden = setup({ story: null });
    await expect(hidden.service.buy('u', 'story-1', 3)).rejects.toThrow(NotFoundException);
    // Điều kiện lọc truyện: công khai + không 18+.
    expect(hidden.prisma.story.findFirst.mock.calls[0][0].where).toMatchObject({ isPublished: true, maturity: 'ALL' });

    const bad = setup();
    for (const days of [0, 31, 1.5, NaN]) {
      await expect(bad.service.buy('u', 'story-1', days)).rejects.toThrow(BadRequestException);
    }
    expect(off.wallet.chargeStoryPromotion).not.toHaveBeenCalled();
    expect(hidden.wallet.chargeStoryPromotion).not.toHaveBeenCalled();
    expect(bad.wallet.chargeStoryPromotion).not.toHaveBeenCalled();
  });
});
