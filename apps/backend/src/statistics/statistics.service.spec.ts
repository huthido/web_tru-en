import { StatisticsService } from './statistics.service';

function setup() {
  const store = new Map<string, string>();
  const redis = {
    get: jest.fn(async (k: string) => store.get(k) ?? null),
    set: jest.fn(async (k: string, v: string) => void store.set(k, v)),
    del: jest.fn(async (k: string) => void store.delete(k)),
  };
  const prisma: any = {
    story: { findUnique: jest.fn().mockResolvedValue({ id: 's1', isPublished: true }) },
    chapter: { findUnique: jest.fn().mockResolvedValue({ id: 'c1', storyId: 's1', isPublished: true }) },
    viewLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const service = new StatisticsService(prisma, redis as any);
  return { service, prisma, redis, store };
}

describe('StatisticsService.recordView', () => {
  it('ghi một lượt, lần gửi lại trong 30 phút của cùng khách bị bỏ', async () => {
    const { service, prisma } = setup();
    await expect(service.recordView({ storyId: 's1', visitorId: 'visitor-0001' })).resolves.toEqual({ recorded: true });
    await expect(service.recordView({ storyId: 's1', visitorId: 'visitor-0001' })).resolves.toEqual({ recorded: false });
    expect(prisma.viewLog.create).toHaveBeenCalledTimes(1);
    // Chỉ lưu bản băm của mã khách.
    expect(prisma.viewLog.create.mock.calls[0][0].data.visitorId).not.toContain('visitor-0001');
  });

  it('đã đăng nhập thì khử trùng theo tài khoản — đổi mã khách không tạo thêm lượt', async () => {
    const { service, prisma } = setup();
    await service.recordView({ chapterId: 'c1', visitorId: 'visitor-0001', userId: 'u1' });
    const again = await service.recordView({ chapterId: 'c1', visitorId: 'visitor-0002', userId: 'u1' });
    expect(again).toEqual({ recorded: false });
    expect(prisma.viewLog.create).toHaveBeenCalledTimes(1);
  });

  it('một IP đổi mã khách liên tục chỉ được tính tối đa 30 lượt/giờ cho một truyện (gộp cả chương)', async () => {
    const { service, prisma } = setup();
    let recorded = 0;
    for (let i = 0; i < 40; i++) {
      const res = await service.recordView({
        ...(i % 2 ? { storyId: 's1' } : { chapterId: 'c1' }),
        visitorId: `visitor-${1000 + i}`,
        ip: '203.0.113.7',
      });
      if (res.recorded) recorded++;
    }
    expect(recorded).toBe(30);
    expect(prisma.viewLog.create).toHaveBeenCalledTimes(30);
    // IP khác không bị ảnh hưởng.
    await expect(
      service.recordView({ storyId: 's1', visitorId: 'visitor-9999', ip: '203.0.113.8' }),
    ).resolves.toEqual({ recorded: true });
  });

  it('bỏ bot, mã khách sai định dạng, truyện chưa xuất bản', async () => {
    const { service, prisma } = setup();
    await expect(
      service.recordView({ storyId: 's1', visitorId: 'visitor-0001', ua: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }),
    ).resolves.toEqual({ recorded: false });
    await expect(service.recordView({ storyId: 's1', visitorId: 'x' })).resolves.toEqual({ recorded: false });
    prisma.story.findUnique.mockResolvedValue({ id: 's1', isPublished: false });
    await expect(service.recordView({ storyId: 's1', visitorId: 'visitor-0001' })).resolves.toEqual({ recorded: false });
    expect(prisma.viewLog.create).not.toHaveBeenCalled();
  });

  it('ghi DB lỗi: không ném ra ngoài, gỡ khoá khử trùng để lần sau ghi lại được, có log cảnh báo', async () => {
    const { service, prisma, store } = setup();
    const warn = jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
    prisma.viewLog.create.mockRejectedValueOnce(new Error('column "visitorId" does not exist'));

    await expect(service.recordView({ storyId: 's1', visitorId: 'visitor-0001' })).resolves.toEqual({ recorded: false });
    expect(store.size).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);

    await expect(service.recordView({ storyId: 's1', visitorId: 'visitor-0001' })).resolves.toEqual({ recorded: true });
  });
});
