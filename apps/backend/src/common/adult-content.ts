import { BadRequestException, ForbiddenException } from '@nestjs/common';

/** Người xem được phép thấy nội dung 18+: admin hoặc tài khoản đã bật (và đăng nhập hợp lệ). */
export const canViewAdult = (user?: { role?: string; allowAdultContent?: boolean } | null): boolean =>
  user?.role === 'ADMIN' || user?.allowAdultContent === true;

/** Điều kiện lọc Prisma cho cột `maturity`. Chủ nội dung luôn thấy bài của mình. */
export const maturityFilter = (allowAdult: boolean, ownerField: string, viewerId?: string): any => {
  if (allowAdult) return {};
  return viewerId
    ? { OR: [{ maturity: 'ALL' }, { [ownerField]: viewerId }] }
    : { maturity: 'ALL' };
};

export const assertAdultVisible = (
  item: { maturity: string; ownerId: string },
  allowAdult: boolean,
  viewerId?: string,
) => {
  if (item.maturity === 'MATURE' && !allowAdult && item.ownerId !== viewerId) {
    throw new ForbiddenException('Nội dung dành cho người từ 18 tuổi. Bật "Xem nội dung người lớn" trong cài đặt an toàn để xem.');
  }
};

/** Nhãn mới do người đăng đặt: chỉ được TĂNG mức (ALL→MATURE); hạ MATURE→ALL chỉ admin. */
export const resolveMaturity = (
  requested: 'ALL' | 'MATURE' | undefined,
  current: 'ALL' | 'MATURE',
  isAdmin: boolean,
): 'ALL' | 'MATURE' => {
  if (!requested) return current;
  if (requested === 'ALL' && current === 'MATURE' && !isAdmin) {
    throw new ForbiddenException('Chỉ quản trị viên được gỡ nhãn 18+. Hãy liên hệ admin nếu gắn nhầm.');
  }
  return requested;
};

/** Đọc `maturity` từ body/form: sai giá trị → 400 (không im lặng coi là ALL). */
export function parseMaturity(value: unknown, required: true): 'ALL' | 'MATURE';
export function parseMaturity(value: unknown, required?: false): 'ALL' | 'MATURE' | undefined;
export function parseMaturity(value: unknown, required = false): 'ALL' | 'MATURE' | undefined {
  if (value === undefined || value === null || value === '') {
    if (required) throw new BadRequestException('Thiếu maturity (ALL hoặc MATURE)');
    return undefined;
  }
  if (value === 'ALL' || value === 'MATURE') return value;
  throw new BadRequestException('maturity chỉ nhận ALL hoặc MATURE');
}
