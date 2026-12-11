import { createHash } from 'node:crypto';

/**
 * appAccountToken (UUID) riêng cho mỗi tài khoản. App gắn vào lúc mua, Apple ký
 * kèm trong giao dịch, nên người khác không nhận được giao dịch này. Không phải
 * bí mật; phải ổn định, đổi công thức là giao dịch chưa cộng yêu bị từ chối.
 */
export function appleAccountToken(userId: string): string {
    const h = createHash('sha256').update(`apple-iap:${userId}`).digest('hex');
    // Đặt bit version 8 + variant để thành UUID hợp lệ.
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
