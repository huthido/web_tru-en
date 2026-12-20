import { EngagementEmailService } from './engagement-email.service';

const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

/** Prisma giả tối thiểu — mỗi test nạp dữ liệu mình cần. */
function makePrisma(over: Record<string, any> = {}) {
  const prisma: any = {
    settings: { findFirst: jest.fn().mockResolvedValue({ emailDigestEnabled: true, authorWeeklyReportEnabled: true }) },
    chapter: { findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([]) },
    notificationRecipient: { findMany: jest.fn().mockResolvedValue([]) },
    readingHistory: { findMany: jest.fn().mockResolvedValue([]) },
    user: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn(),
      findUnique: jest.fn().mockResolvedValue({ promoEmailOptIn: false, emailUpdatesEnabled: true }),
    },
    story: { findMany: jest.fn().mockResolvedValue([]) },
    viewLog: { groupBy: jest.fn().mockResolvedValue([]) },
    follow: { groupBy: jest.fn().mockResolvedValue([]) },
    rating: { groupBy: jest.fn().mockResolvedValue([]) },
    comment: { findMany: jest.fn().mockResolvedValue([]) },
    authorFollow: { groupBy: jest.fn().mockResolvedValue([]) },
    consentLog: { create: jest.fn().mockResolvedValue({}), findFirst: jest.fn().mockResolvedValue(null) },
  };
  prisma.$transaction = jest.fn(async (ops: any[]) => Promise.all(ops));
  for (const [model, methods] of Object.entries(over)) Object.assign(prisma[model], methods);
  return prisma;
}

function makeService(prisma: any) {
  const email = { sendRaw: jest.fn().mockResolvedValue(undefined) };
  const config = {
    get: (key: string) =>
      ({ FRONTEND_URL: 'https://yeuyeu.net', JWT_SECRET: 'test-secret' } as Record<string, string>)[key],
  };
  const redis = { get: jest.fn().mockResolvedValue(null), set: jest.fn() };
  const service = new EngagementEmailService(prisma, email as any, config as any, redis as any);
  return { service, email };
}

const story = { slug: 'truyen-a', title: 'Truyện A <b>', coverImage: 'https://cdn.yeuyeu.net/c/a', authorId: 'author-1' };
const chapter = (order: number, publishedDaysAgo: number, scheduled = false) => ({
  slug: `chuong-${order}`,
  title: `Chương ${order}`,
  order,
  // Chương hẹn giờ: tạo từ lâu, scheduledPublishAt mới là lúc ra chương.
  createdAt: scheduled ? ago(30) : ago(publishedDaysAgo),
  scheduledPublishAt: scheduled ? ago(publishedDaysAgo) : null,
  storyId: 'story-a',
  story,
});
const reader = (over: Record<string, any> = {}) => ({
  id: 'u1',
  email: 'u1@example.com',
  username: 'docgia',
  displayName: null,
  createdAt: ago(40),
  lastDigestEmailAt: null,
  ...over,
});

describe('EngagementEmailService — email chương mới', () => {
  it('nhắc chương mới của truyện đang đọc dở, kể cả chương hẹn giờ tạo từ trước', async () => {
    const prisma = makePrisma({
      chapter: { findMany: jest.fn().mockResolvedValue([chapter(5, 20), chapter(6, 2, true), chapter(7, 1, true)]) },
      readingHistory: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', storyId: 'story-a', lastRead: ago(5), chapter: { order: 5 } },
        ]),
      },
      user: { findMany: jest.fn().mockImplementation(async (args: any) => (args.where?.id?.in ? [reader()] : [])) },
    });
    const { service, email } = makeService(prisma);

    const res = await service.runReaderDigest(false);

    expect(res.digest).toBe(1);
    expect(email.sendRaw).toHaveBeenCalledTimes(1);
    const sent = email.sendRaw.mock.calls[0][0];
    expect(sent.to).toBe('u1@example.com');
    expect(sent.subject).toContain('2 chương mới');
    // Mở từ chương mới có thứ tự nhỏ nhất; chương 5 (đăng trước lần đọc cuối) không tính.
    expect(sent.html).toContain('/truyen/truyen-a/chuong/chuong-6');
    expect(sent.html).not.toContain('chuong-5');
    // Tên truyện được escape, có link + header huỷ nhận.
    expect(sent.html).toContain('Truyện A &lt;b&gt;');
    expect(sent.html).toContain('/huy-nhan-email?u=u1&amp;t=');
    expect(sent.headers['List-Unsubscribe']).toContain('/huy-nhan-email?u=u1&t=');
    // Đã ghi mốc gửi để giãn cách lần sau.
    expect(prisma.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u1', lastDigestEmailAt: null } }),
    );
  });

  it('không nhắc lại thứ đã có trong email trước', async () => {
    const prisma = makePrisma({
      chapter: { findMany: jest.fn().mockResolvedValue([chapter(6, 6)]) },
      readingHistory: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', storyId: 'story-a', lastRead: ago(10), chapter: { order: 5 } },
        ]),
      },
      // Email trước gửi 4 ngày trước, chương 6 ra 6 ngày trước → đã nhắc rồi.
      user: {
        findMany: jest
          .fn()
          .mockImplementation(async (args: any) => (args.where?.id?.in ? [reader({ lastDigestEmailAt: ago(4) })] : [])),
      },
    });
    const { service, email } = makeService(prisma);

    const res = await service.runReaderDigest(false);

    expect(res.digest).toBe(0);
    expect(email.sendRaw).not.toHaveBeenCalled();
  });

  it('thông báo "chương mới" chưa đọc của truyện đang theo dõi được gom theo truyện', async () => {
    const prisma = makePrisma({
      chapter: { findMany: jest.fn().mockResolvedValue([chapter(8, 2), chapter(9, 1)]) },
      notificationRecipient: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', createdAt: ago(2), notification: { actionUrl: '/truyen/truyen-a/chuong/chuong-8' } },
          { userId: 'u1', createdAt: ago(1), notification: { actionUrl: '/truyen/truyen-a/chuong/chuong-9' } },
          // Truyện đã ẩn/18+ (không nằm trong danh sách chương hợp lệ) → bỏ.
          { userId: 'u1', createdAt: ago(1), notification: { actionUrl: '/truyen/truyen-18/chuong/chuong-1' } },
        ]),
      },
      user: { findMany: jest.fn().mockImplementation(async (args: any) => (args.where?.id?.in ? [reader()] : [])) },
    });
    const { service, email } = makeService(prisma);

    await service.runReaderDigest(false);

    const sent = email.sendRaw.mock.calls[0][0];
    expect(sent.subject).toBe('"Truyện A <b>" có 2 chương mới');
    expect(sent.html).toContain('/truyen/truyen-a/chuong/chuong-8');
    expect(sent.html).not.toContain('truyen-18');
  });

  it('tắt trong cài đặt thì không gửi; xem trước (dry run) chỉ đếm, không gửi, không ghi mốc', async () => {
    const data = {
      chapter: { findMany: jest.fn().mockResolvedValue([chapter(6, 1)]) },
      readingHistory: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', storyId: 'story-a', lastRead: ago(5), chapter: { order: 5 } },
        ]),
      },
      user: { findMany: jest.fn().mockImplementation(async (args: any) => (args.where?.id?.in ? [reader()] : [])) },
      settings: { findFirst: jest.fn().mockResolvedValue({ emailDigestEnabled: false, authorWeeklyReportEnabled: false }) },
    };
    const prisma = makePrisma(data);
    const { service, email } = makeService(prisma);

    const off = await service.runReaderDigest(false);
    expect(off).toMatchObject({ enabled: false, digest: 0 });

    const preview = await service.runReaderDigest(true);
    expect(preview).toMatchObject({ enabled: false, dryRun: true, digest: 1 });
    expect(email.sendRaw).not.toHaveBeenCalled();
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('người khác đã giành lượt gửi (chạy song song) thì bỏ qua, không gửi đôi', async () => {
    const prisma = makePrisma({
      chapter: { findMany: jest.fn().mockResolvedValue([chapter(6, 1)]) },
      readingHistory: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'u1', storyId: 'story-a', lastRead: ago(5), chapter: { order: 5 } },
        ]),
      },
      user: {
        findMany: jest.fn().mockImplementation(async (args: any) => (args.where?.id?.in ? [reader()] : [])),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    });
    const { service, email } = makeService(prisma);

    await service.runReaderDigest(false);

    expect(email.sendRaw).not.toHaveBeenCalled();
  });
});

describe('EngagementEmailService — SMTP lỗi', () => {
  const readers = (n: number) => Array.from({ length: n }, (_, i) => reader({ id: `u${i + 1}`, email: `u${i + 1}@example.com` }));
  const prismaFor = (n: number) =>
    makePrisma({
      chapter: { findMany: jest.fn().mockResolvedValue([chapter(6, 1)]) },
      readingHistory: {
        findMany: jest.fn().mockResolvedValue(
          readers(n).map((u) => ({ userId: u.id, storyId: 'story-a', lastRead: ago(5), chapter: { order: 5 } })),
        ),
      },
      user: { findMany: jest.fn().mockImplementation(async (args: any) => (args.where?.id?.in ? readers(n) : [])) },
    });

  it('thư không gửi được thì không tính là đã gửi và trả lại mốc để lượt sau nhắc lại', async () => {
    const prisma = prismaFor(2);
    const { service, email } = makeService(prisma);
    email.sendRaw.mockRejectedValueOnce(new Error('550 quota exceeded')).mockResolvedValueOnce(undefined);

    const res = await service.runReaderDigest(false);

    expect(res).toMatchObject({ digest: 1, failed: 1, aborted: false });
    // u1 lỗi: giành mốc rồi trả lại đúng giá trị cũ (null); u2 chỉ có lượt giành.
    const calls = prisma.user.updateMany.mock.calls.map((c: any[]) => c[0]);
    const released = calls.filter((c: any) => c.data.lastDigestEmailAt === null);
    expect(released).toHaveLength(1);
    expect(released[0].where.id).toBe('u1');
    expect(released[0].where.lastDigestEmailAt).toBeInstanceOf(Date);
  });

  it('lỗi 3 lần liên tiếp thì dừng lượt, không thử tiếp người sau và không gửi "truyện nổi bật"', async () => {
    const prisma = prismaFor(5);
    const { service, email } = makeService(prisma);
    email.sendRaw.mockRejectedValue(new Error('ECONNREFUSED'));

    const res = await service.runReaderDigest(false);

    expect(email.sendRaw).toHaveBeenCalledTimes(3);
    expect(res).toMatchObject({ digest: 0, winback: 0, failed: 3, aborted: true });
  });

  it('báo cáo tuần chỉ đếm thư thật sự gửi được', async () => {
    const prisma = makePrisma({
      story: { findMany: jest.fn().mockResolvedValue([{ id: 's1', title: 'T', slug: 't', authorId: 'a1' }]) },
      viewLog: {
        groupBy: jest.fn().mockResolvedValueOnce([{ storyId: 's1', _count: { _all: 5 } }]).mockResolvedValueOnce([]),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([{ id: 'a1', email: 'a1@example.com', username: 'a1', displayName: null }]),
      },
    });
    const { service, email } = makeService(prisma);
    email.sendRaw.mockRejectedValue(new Error('SMTP down'));

    const res = await service.runAuthorReport(false);

    expect(res).toMatchObject({ authorReport: 0, failed: 1 });
  });
});

describe('EngagementEmailService — huỷ nhận', () => {
  it('token đúng thì tắt được, token sai / của người khác thì từ chối', async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);
    const token = (service as any).unsubscribeToken('u1');

    await expect(service.setByToken('u1', token, false)).resolves.toEqual({
      emailUpdatesEnabled: false,
      previousEmailUpdates: true,
    });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { emailUpdatesEnabled: false, promoEmailOptIn: false },
    });

    expect(prisma.consentLog.create).toHaveBeenCalledWith({
      data: { userId: 'u1', type: 'EMAIL_UPDATES', granted: false, source: 'email_link', version: null },
    });

    await expect(service.setByToken('u2', token, false)).rejects.toThrow('Liên kết không hợp lệ');
    await expect(service.setByToken('u1', 'x'.repeat(40), false)).rejects.toThrow('Liên kết không hợp lệ');
    await expect(service.setByToken('u1', '', false)).rejects.toThrow('Liên kết không hợp lệ');
  });
});

describe('EngagementEmailService — email quảng bá (ND 330 Điều 37)', () => {
  it('đồng ý quảng bá được ghi nhật ký; lỗi ghi log không làm hỏng thao tác', async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);
    await expect(service.setPromoPreference('u1', true)).resolves.toEqual({ promoEmailOptIn: true });
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { promoEmailOptIn: true } });
    expect(prisma.consentLog.create).toHaveBeenCalledWith({
      data: { userId: 'u1', type: 'PROMO_EMAIL', granted: true, source: 'account', version: null },
    });

    prisma.consentLog.create.mockRejectedValueOnce(new Error('db down'));
    await expect(service.setPromoPreference('u1', false)).resolves.toEqual({ promoEmailOptIn: false });
  });

  it('"truyện nổi bật" chỉ tìm người đã đồng ý chủ động', async () => {
    const prisma = makePrisma();
    const { service } = makeService(prisma);
    await service.runReaderDigest(true);
    const calls = prisma.user.findMany.mock.calls.map((c: any[]) => c[0].where);
    const winback = calls.filter((w: any) => w.createdAt && w.AND);
    expect(winback.length).toBeGreaterThan(0);
    for (const w of winback) {
      expect(w.promoEmailOptIn).toBe(true);
      expect(w.emailUpdatesEnabled).toBeUndefined();
    }
  });

  it('huỷ nhận qua link rút luôn đồng ý quảng bá và ghi nhật ký; hoàn tác không tự bật lại quảng bá', async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ promoEmailOptIn: true, emailUpdatesEnabled: false }) },
    });
    const { service } = makeService(prisma);
    const token = (service as any).unsubscribeToken('u1');

    await service.setByToken('u1', token, false);
    expect(prisma.consentLog.create).toHaveBeenCalledWith({
      data: { userId: 'u1', type: 'PROMO_EMAIL', granted: false, source: 'email_link', version: null },
    });

    // Người dùng đã tự tắt email cập nhật trước khi huỷ → hoàn tác trả đúng về false.
    await expect(service.setByToken('u1', token, false)).resolves.toMatchObject({ previousEmailUpdates: false });
    await service.setByToken('u1', token, true, false);
    expect(prisma.user.updateMany).toHaveBeenLastCalledWith({ where: { id: 'u1' }, data: { emailUpdatesEnabled: false } });
  });
});

describe('EngagementEmailService — huỷ lặp / mất phản hồi', () => {
  it('huỷ lần hai (lần đổi gần nhất là link huỷ) vẫn trả previous=true và không ghi log thừa', async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ promoEmailOptIn: false, emailUpdatesEnabled: false }) },
      consentLog: { findFirst: jest.fn().mockResolvedValue({ granted: false, source: 'email_link' }) },
    });
    const { service } = makeService(prisma);
    const token = (service as any).unsubscribeToken('u1');

    await expect(service.setByToken('u1', token, false)).resolves.toEqual({
      emailUpdatesEnabled: false,
      previousEmailUpdates: true,
    });
    expect(prisma.consentLog.create).not.toHaveBeenCalled();
  });

  it('người tự tắt ở trang tài khoản rồi bấm link: previous=false (hoàn tác không bật lại)', async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ promoEmailOptIn: false, emailUpdatesEnabled: false }) },
      consentLog: { findFirst: jest.fn().mockResolvedValue({ granted: false, source: 'account' }) },
    });
    const { service } = makeService(prisma);
    const token = (service as any).unsubscribeToken('u1');
    await expect(service.setByToken('u1', token, false)).resolves.toMatchObject({ previousEmailUpdates: false });
  });
});

describe('EngagementEmailService — huỷ nhận: lỗi nhật ký', () => {
  it('lỗi đọc nhật ký không chặn việc rút đồng ý quảng bá; previous = null (không xác định)', async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ promoEmailOptIn: true, emailUpdatesEnabled: false }) },
      consentLog: { findFirst: jest.fn().mockRejectedValue(new Error('timeout')) },
    });
    const { service } = makeService(prisma);
    const token = (service as any).unsubscribeToken('u1');
    await expect(service.setByToken('u1', token, false)).resolves.toEqual({
      emailUpdatesEnabled: false,
      previousEmailUpdates: null,
    });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { emailUpdatesEnabled: false, promoEmailOptIn: false },
    });
  });

  it('tài khoản không còn: báo link không hợp lệ và không ghi nhật ký', async () => {
    const prisma = makePrisma({ user: { findUnique: jest.fn().mockResolvedValue(null) } });
    const { service } = makeService(prisma);
    const token = (service as any).unsubscribeToken('u1');
    await expect(service.setByToken('u1', token, false)).rejects.toThrow('Liên kết không hợp lệ');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.consentLog.create).not.toHaveBeenCalled();
  });

  it('ghi cờ + nhật ký trong cùng một giao dịch', async () => {
    const prisma = makePrisma({
      user: { findUnique: jest.fn().mockResolvedValue({ promoEmailOptIn: true, emailUpdatesEnabled: true }) },
    });
    const { service } = makeService(prisma);
    const token = (service as any).unsubscribeToken('u1');
    await service.setByToken('u1', token, false);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction.mock.calls[0][0]).toHaveLength(3); // updateMany + EMAIL_UPDATES + PROMO_EMAIL
  });
});

describe('EngagementEmailService — báo cáo tuần tác giả', () => {
  it('gộp số liệu theo tác giả, tính cả bình luận ở chương, bỏ bình luận của chính tác giả và tác giả toàn số 0', async () => {
    const prisma = makePrisma({
      story: {
        findMany: jest.fn().mockResolvedValue([
          { id: 's1', title: 'Truyện 1', slug: 'truyen-1', authorId: 'a1' },
          { id: 's2', title: 'Truyện 2', slug: 'truyen-2', authorId: 'a1' },
          { id: 's3', title: 'Truyện 3', slug: 'truyen-3', authorId: 'a2' }, // tuần này không có gì
        ]),
      },
      viewLog: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([
            { storyId: 's1', _count: { _all: 30 } },
            { storyId: 's2', _count: { _all: 10 } },
          ])
          .mockResolvedValueOnce([{ storyId: 's1', _count: { _all: 20 } }]),
      },
      follow: { groupBy: jest.fn().mockResolvedValue([{ storyId: 's1', _count: { _all: 2 } }]) },
      comment: {
        findMany: jest.fn().mockResolvedValue([
          { userId: 'r1', storyId: 's1', chapter: null },
          { userId: 'r2', storyId: null, chapter: { storyId: 's2' } }, // bình luận ở chương
          { userId: 'a1', storyId: 's1', chapter: null }, // tác giả tự bình luận → không tính
        ]),
      },
      user: {
        findMany: jest.fn().mockImplementation(async (args: any) =>
          (args.where.id.in as string[])
            .filter((id) => id === 'a1')
            .map((id) => ({ id, email: `${id}@example.com`, username: id, displayName: 'Tác giả' })),
        ),
      },
    });
    const { service, email } = makeService(prisma);

    const res = await service.runAuthorReport(false);

    expect(res.authorReport).toBe(1);
    // Chỉ a1 có hoạt động; a2 toàn số 0 nên không nằm trong danh sách hỏi người nhận.
    expect(prisma.user.findMany.mock.calls[0][0].where.id.in).toEqual(['a1']);
    const sent = email.sendRaw.mock.calls[0][0];
    expect(sent.subject).toBe('Truyện của bạn tuần qua: 40 lượt đọc');
    expect(sent.text).toContain('Lượt đọc: 40 (tăng 100% so với tuần trước)');
    expect(sent.text).toContain('Người theo dõi mới: 2');
    expect(sent.text).toContain('Bình luận mới: 2');
  });
});
