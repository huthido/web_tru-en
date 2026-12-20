import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma, PaintingStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertAdultVisible, maturityFilter, resolveMaturity } from '../common/adult-content';
import { CreatePaintingDto } from './dto/create-painting.dto';
import { UpdatePaintingDto } from './dto/update-painting.dto';

const PAINTING_SELECT = {
  id: true,
  title: true,
  description: true,
  imageUrl: true,
  price: true,
  contactInfo: true,
  status: true,
  viewCount: true,
  likeCount: true,
  maturity: true,
  createdAt: true,
  author: {
    select: {
      id: true,
      username: true,
      displayName: true,
      avatar: true,
    },
  },
};

@Injectable()
export class PaintingsService {
  constructor(private prisma: PrismaService) {}

  async getList(params: {
    page?: number;
    limit?: number;
    status?: string;
    authorId?: string;
  }, currentUserId?: string, allowAdult = false) {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(params.limit ?? 20, 50);
    const skip = (page - 1) * limit;

    const where: Prisma.PaintingWhereInput = {};
    if (params.status) {
      // Không nhét thẳng query string vào Prisma: giá trị lạ làm Prisma ném
      // lỗi validation và biến thành 500 thay vì 400.
      if (!(params.status in PaintingStatus)) {
        throw new BadRequestException(
          `Trạng thái không hợp lệ (chỉ nhận ${Object.keys(PaintingStatus).join(', ')})`,
        );
      }
      where.status = params.status as PaintingStatus;
    }
    if (params.authorId) where.authorId = params.authorId;
    Object.assign(where, maturityFilter(allowAdult, 'authorId', currentUserId));

    const [items, total] = await Promise.all([
      this.prisma.painting.findMany({
        where,
        select: this.selectFor(currentUserId),
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.painting.count({ where }),
    ]);

    return {
      items: items.map((p) => this.withLiked(p)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getOne(id: string, currentUserId?: string, allowAdult = false) {
    const painting = await this.prisma.painting.findUnique({
      where: { id },
      select: this.selectFor(currentUserId),
    });
    if (!painting) throw new NotFoundException('Không tìm thấy tranh');
    assertAdultVisible({ maturity: painting.maturity, ownerId: painting.author.id }, allowAdult, currentUserId);
    return this.withLiked(painting);
  }

  /** Tăng lượt xem (client tự chống đếm lặp trong phiên). */
  async incrementView(id: string) {
    const r = await this.prisma.painting.updateMany({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });
    if (r.count === 0) throw new NotFoundException('Không tìm thấy tranh');
    return { success: true };
  }

  async toggleLike(id: string, userId: string, allowAdult = false) {
    const exists = await this.prisma.painting.findUnique({ where: { id }, select: { id: true, authorId: true, maturity: true } });
    if (!exists) throw new NotFoundException('Không tìm thấy tranh');
    assertAdultVisible({ maturity: exists.maturity, ownerId: exists.authorId }, allowAdult, userId);
    const key = { userId_paintingId: { userId, paintingId: id } };
    const existing = await this.prisma.paintingLike.findUnique({ where: key });
    if (existing) {
      await this.prisma.$transaction([
        this.prisma.paintingLike.delete({ where: key }),
        this.prisma.painting.update({ where: { id }, data: { likeCount: { decrement: 1 } } }),
      ]);
      return { liked: false };
    }
    await this.prisma.$transaction([
      this.prisma.paintingLike.create({ data: { userId, paintingId: id } }),
      this.prisma.painting.update({ where: { id }, data: { likeCount: { increment: 1 } } }),
    ]);
    return { liked: true };
  }

  private selectFor(currentUserId?: string) {
    return {
      ...PAINTING_SELECT,
      likes: currentUserId
        ? { where: { userId: currentUserId }, select: { userId: true } }
        : false,
    } as const;
  }

  private withLiked<T extends { likes?: unknown }>(p: T) {
    const { likes, ...rest } = p as any;
    return { ...rest, likedByMe: Array.isArray(likes) && likes.length > 0 };
  }

  async create(authorId: string, dto: CreatePaintingDto) {
    const { contactInfo, maturity, ...rest } = dto;
    return this.prisma.painting.create({
      data: {
        authorId,
        ...rest,
        maturity: maturity === 'MATURE' ? 'MATURE' : 'ALL',
        ...(contactInfo !== undefined && { contactInfo: contactInfo as Prisma.InputJsonValue }),
      },
      select: PAINTING_SELECT,
    });
  }

  async update(id: string, authorId: string, dto: UpdatePaintingDto, isAdmin = false) {
    const current = await this.assertOwner(id, authorId, isAdmin);
    const { contactInfo, maturity, ...rest } = dto;
    return this.prisma.painting.update({
      where: { id },
      data: {
        ...rest,
        ...(maturity !== undefined && { maturity: resolveMaturity(maturity, current.maturity, isAdmin) }),
        ...(contactInfo !== undefined && { contactInfo: contactInfo as Prisma.InputJsonValue }),
      },
      select: PAINTING_SELECT,
    });
  }

  async delete(id: string, authorId: string, isAdmin = false) {
    if (!isAdmin) await this.assertOwner(id, authorId);
    else if (!(await this.prisma.painting.findUnique({ where: { id }, select: { id: true } }))) {
      throw new NotFoundException('Không tìm thấy tranh');
    }
    await this.prisma.painting.delete({ where: { id } });
    return { success: true };
  }

  async markSold(id: string, authorId: string) {
    await this.assertOwner(id, authorId);
    return this.prisma.painting.update({
      where: { id },
      data: { status: 'SOLD' },
      select: PAINTING_SELECT,
    });
  }

  private async assertOwner(id: string, authorId: string, isAdmin = false) {
    const painting = await this.prisma.painting.findUnique({ where: { id }, select: { authorId: true, maturity: true } });
    if (!painting) throw new NotFoundException('Không tìm thấy tranh');
    if (painting.authorId !== authorId && !isAdmin) throw new ForbiddenException('Không có quyền thực hiện');
    return painting;
  }
}
