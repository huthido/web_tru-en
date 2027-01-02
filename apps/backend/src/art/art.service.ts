import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { getBlockedUserIds } from '../common/blocked-users';
import { assertAdultVisible, maturityFilter, resolveMaturity } from '../common/adult-content';
import { PrismaService } from '../prisma/prisma.service';
import { CreateArtPostDto } from './dto/create-art-post.dto';
import { CreateArtCommentDto } from './dto/create-art-comment.dto';

const POST_SELECT = {
  id: true,
  imageUrl: true,
  caption: true,
  width: true,
  height: true,
  likeCount: true,
  commentCount: true,
  viewCount: true,
  maturity: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      username: true,
      displayName: true,
      avatar: true,
    },
  },
};

@Injectable()
export class ArtService {
  constructor(private prisma: PrismaService) {}

  // ── Posts ─────────────────────────────────────────────────────────────────

  /**
   * Feed ảnh nghệ thuật. `userId` (tuỳ chọn) giới hạn về bài của đúng một
   * người — dùng cho tab "Ảnh nghệ thuật" ở trang cá nhân /u/[username].
   * Khác `currentUserId` (người đang xem, chỉ dùng để tính likedByMe).
   */
  async getFeed(cursor?: string, limit = 20, currentUserId?: string, userId?: string, allowAdult = false) {
    const take = Math.min(limit, 50);
    // Ẩn bài của người đã chặn (trừ khi đang xem đúng trang của người đó — vào thẳng thì họ tự cân nhắc).
    const blockedIds = userId ? [] : await getBlockedUserIds(this.prisma, currentUserId);
    const posts = await this.prisma.artPost.findMany({
      take: take + 1,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      where: {
        ...(userId ? { userId } : blockedIds.length > 0 ? { userId: { notIn: blockedIds } } : {}),
        ...maturityFilter(allowAdult, 'userId', currentUserId),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        ...POST_SELECT,
        likes: currentUserId
          ? { where: { userId: currentUserId }, select: { userId: true } }
          : false,
      },
    });

    const hasMore = posts.length > take;
    const items = hasMore ? posts.slice(0, take) : posts;
    const nextCursor = hasMore ? items[items.length - 1].id : undefined;

    return {
      items: items.map((p) => ({
        ...p,
        likedByMe: currentUserId
          ? ((p as any).likes?.length > 0)
          : false,
        likes: undefined,
      })),
      nextCursor,
      hasMore,
    };
  }

  async createPost(userId: string, dto: CreateArtPostDto) {
    const imageUrl = dto.imageUrl || null;
    const caption = dto.caption?.trim() || null;
    if (!imageUrl && !caption) throw new BadRequestException('Hãy viết gì đó hoặc chọn một ảnh');
    return this.prisma.artPost.create({
      data: { userId, ...dto, imageUrl, caption, maturity: dto.maturity === 'MATURE' ? 'MATURE' : 'ALL' },
      select: POST_SELECT,
    });
  }

  /** Gắn/gỡ nhãn 18+: chủ bài chỉ gắn thêm được; gỡ nhãn chỉ admin. */
  async setPostMaturity(id: string, userId: string, isAdmin: boolean, maturity: 'ALL' | 'MATURE') {
    const post = await this.prisma.artPost.findUnique({ where: { id }, select: { userId: true, maturity: true } });
    if (!post) throw new NotFoundException('Bài đăng không tồn tại');
    if (post.userId !== userId && !isAdmin) throw new ForbiddenException('Không có quyền');
    return this.prisma.artPost.update({
      where: { id },
      data: { maturity: resolveMaturity(maturity, post.maturity, isAdmin) },
      select: POST_SELECT,
    });
  }

  private async assertPostVisible(postId: string, viewerId: string | undefined, allowAdult: boolean) {
    const post = await this.prisma.artPost.findUnique({ where: { id: postId }, select: { userId: true, maturity: true } });
    if (post) assertAdultVisible({ maturity: post.maturity, ownerId: post.userId }, allowAdult, viewerId);
  }

  async deletePost(id: string, userId: string, isAdmin = false) {
    const post = await this.prisma.artPost.findUnique({ where: { id } });
    if (!post) throw new NotFoundException('Bài đăng không tồn tại');
    if (post.userId !== userId && !isAdmin) throw new ForbiddenException('Không có quyền xóa');
    await this.prisma.artPost.delete({ where: { id } });
    return { success: true };
  }

  /** Tăng lượt xem (client tự chống đếm lặp trong phiên). */
  async incrementView(id: string) {
    const r = await this.prisma.artPost.updateMany({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });
    if (r.count === 0) throw new NotFoundException('Bài đăng không tồn tại');
    return { success: true };
  }

  // ── Likes ─────────────────────────────────────────────────────────────────

  async toggleLike(postId: string, userId: string, allowAdult = false) {
    await this.assertPostVisible(postId, userId, allowAdult);
    const existing = await this.prisma.artLike.findUnique({
      where: { userId_postId: { userId, postId } },
    });

    if (existing) {
      await this.prisma.$transaction([
        this.prisma.artLike.delete({
          where: { userId_postId: { userId, postId } },
        }),
        this.prisma.artPost.update({
          where: { id: postId },
          data: { likeCount: { decrement: 1 } },
        }),
      ]);
      return { liked: false };
    } else {
      await this.prisma.$transaction([
        this.prisma.artLike.create({ data: { userId, postId } }),
        this.prisma.artPost.update({
          where: { id: postId },
          data: { likeCount: { increment: 1 } },
        }),
      ]);
      return { liked: true };
    }
  }

  // ── Comments ──────────────────────────────────────────────────────────────

  async getComments(postId: string, cursor?: string, limit = 20, viewerId?: string, allowAdult = false) {
    await this.assertPostVisible(postId, viewerId, allowAdult);
    const take = Math.min(limit, 50);
    const blockedIds = await getBlockedUserIds(this.prisma, viewerId);
    const comments = await this.prisma.artComment.findMany({
      where: { postId, ...(blockedIds.length > 0 ? { userId: { notIn: blockedIds } } : {}) },
      take: take + 1,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        content: true,
        createdAt: true,
        user: {
          select: { id: true, username: true, displayName: true, avatar: true },
        },
      },
    });

    const hasMore = comments.length > take;
    const items = hasMore ? comments.slice(0, take) : comments;
    return { items, nextCursor: hasMore ? items[items.length - 1].id : undefined, hasMore };
  }

  async addComment(postId: string, userId: string, dto: CreateArtCommentDto, allowAdult = false) {
    const post = await this.prisma.artPost.findUnique({ where: { id: postId } });
    if (!post) throw new NotFoundException('Bài đăng không tồn tại');
    assertAdultVisible({ maturity: post.maturity, ownerId: post.userId }, allowAdult, userId);

    const [comment] = await this.prisma.$transaction([
      this.prisma.artComment.create({
        data: { postId, userId, content: dto.content },
        select: {
          id: true,
          content: true,
          createdAt: true,
          user: {
            select: { id: true, username: true, displayName: true, avatar: true },
          },
        },
      }),
      this.prisma.artPost.update({
        where: { id: postId },
        data: { commentCount: { increment: 1 } },
      }),
    ]);
    return comment;
  }

  async deleteComment(id: string, userId: string) {
    const comment = await this.prisma.artComment.findUnique({ where: { id } });
    if (!comment) throw new NotFoundException('Bình luận không tồn tại');
    if (comment.userId !== userId) throw new ForbiddenException('Không có quyền xóa');

    await this.prisma.$transaction([
      this.prisma.artComment.delete({ where: { id } }),
      this.prisma.artPost.update({
        where: { id: comment.postId },
        data: { commentCount: { decrement: 1 } },
      }),
    ]);
    return { success: true };
  }

  // ── Stories 24h ───────────────────────────────────────────────────────────

  async getActiveStories(currentUserId?: string, allowAdult = false) {
    const now = new Date();
    const blockedIds = await getBlockedUserIds(this.prisma, currentUserId);
    const stories = await this.prisma.artStory.findMany({
      where: {
        expiresAt: { gt: now },
        ...(blockedIds.length > 0 ? { userId: { notIn: blockedIds } } : {}),
        ...maturityFilter(allowAdult, 'userId', currentUserId),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        imageUrl: true,
        expiresAt: true,
        viewCount: true,
        createdAt: true,
        user: {
          select: { id: true, username: true, displayName: true, avatar: true },
        },
        views: currentUserId
          ? { where: { userId: currentUserId }, select: { userId: true } }
          : false,
      },
    });

    return stories.map((s) => ({
      ...s,
      seenByMe: currentUserId ? ((s as any).views?.length > 0) : false,
      views: undefined,
    }));
  }

  async createStory(userId: string, imageUrl: string, maturity?: 'ALL' | 'MATURE') {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return this.prisma.artStory.create({
      data: { userId, imageUrl, expiresAt, maturity: maturity === 'MATURE' ? 'MATURE' : 'ALL' },
      select: {
        id: true,
        imageUrl: true,
        expiresAt: true,
        createdAt: true,
        user: {
          select: { id: true, username: true, displayName: true, avatar: true },
        },
      },
    });
  }

  async viewStory(storyId: string, userId: string) {
    await this.prisma.$transaction([
      this.prisma.artStoryView.upsert({
        where: { userId_storyId: { userId, storyId } },
        create: { userId, storyId },
        update: {},
      }),
      this.prisma.artStory.update({
        where: { id: storyId },
        data: { viewCount: { increment: 1 } },
      }),
    ]);
    return { success: true };
  }

  // ── Upload helper ─────────────────────────────────────────────────────────

  async getUploadSignature(userId: string) {
    // Trả về folder path để frontend upload thẳng lên Cloudinary/Garage.
    // Backend xử lý upload thực tế qua /upload/image endpoint của CloudinaryModule.
    return { folder: `art-posts/${userId}` };
  }
}
