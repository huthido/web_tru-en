import type { PrismaService } from '../prisma/prisma.service';

/**
 * Id những người mà `viewerId` đã chặn. Dùng để ẩn nội dung do họ đăng (bình luận, bài ảnh) khỏi
 * người chặn — Apple 1.2 yêu cầu chặn phải thật sự ẩn nội dung. Chưa đăng nhập → danh sách rỗng.
 */
export async function getBlockedUserIds(prisma: PrismaService, viewerId?: string | null): Promise<string[]> {
  if (!viewerId) return [];
  const rows = await prisma.userBlock.findMany({
    where: { blockerId: viewerId },
    select: { blockedId: true },
    take: 1000,
  });
  return rows.map((r) => r.blockedId);
}
