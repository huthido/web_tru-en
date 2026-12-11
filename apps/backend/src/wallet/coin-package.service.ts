import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCoinPackageDto } from './dto/create-coin-package.dto';
import { UpdateCoinPackageDto } from './dto/update-coin-package.dto';

@Injectable()
export class CoinPackageService {
    constructor(private prisma: PrismaService) { }

    async findAll(includeInactive: boolean = false) {
        return this.prisma.coinPackage.findMany({
            where: includeInactive ? {} : { isActive: true },
            orderBy: { priceVND: 'asc' },
        });
    }

    async findOne(id: string) {
        const pkg = await this.prisma.coinPackage.findUnique({
            where: { id },
        });
        if (!pkg) {
            throw new NotFoundException('Gói yêu không tồn tại');
        }
        return pkg;
    }

    async create(createDto: CreateCoinPackageDto) {
        return this.prisma.coinPackage
            .create({ data: this.normalize(createDto) })
            .catch(this.rethrowDuplicate);
    }

    async update(id: string, updateDto: UpdateCoinPackageDto) {
        await this.findOne(id); // Ensure exists
        return this.prisma.coinPackage
            .update({ where: { id }, data: this.normalize(updateDto) })
            .catch(this.rethrowDuplicate);
    }

    // Cột unique: chuỗi rỗng phải thành null, không thì gói thứ hai bị trùng.
    private normalize<T extends { appleProductId?: string | null }>(dto: T): T {
        if (dto.appleProductId === undefined) return dto;
        return { ...dto, appleProductId: dto.appleProductId?.trim() || null };
    }

    private rethrowDuplicate(error: unknown): never {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException('Apple Product ID đã được dùng cho gói yêu khác');
        }
        throw error;
    }

    async remove(id: string) {
        await this.findOne(id); // Ensure exists
        return this.prisma.coinPackage.delete({
            where: { id },
        });
    }
}
