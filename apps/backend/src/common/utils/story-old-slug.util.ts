import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Tìm truyện theo ĐƯỜNG DẪN CŨ (truyện đã đổi tên). Chỉ gọi khi không có truyện nào đang dùng đường dẫn đó.
 * `story.slug` trả về là đường dẫn hiện tại — web dựa vào đó để chuyển hướng.
 */
export async function findStoryByOldSlug<S extends Prisma.StorySelect>(
  prisma: Pick<PrismaClient, 'storyOldSlug'>,
  slug: string,
  select: S,
): Promise<Prisma.StoryGetPayload<{ select: S }> | null> {
  const old = await prisma.storyOldSlug.findUnique({ where: { slug }, select: { story: { select } } });
  return ((old as any)?.story ?? null) as Prisma.StoryGetPayload<{ select: S }> | null;
}
