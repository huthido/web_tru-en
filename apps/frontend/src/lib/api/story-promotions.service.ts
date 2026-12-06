import { apiClient } from './client';
import type { Story } from './stories.service';

export interface StoryPromotionInfo {
    enabled: boolean;
    /** Truyện đủ điều kiện (công khai, không 18+). */
    eligible: boolean;
    pricePerDay: number;
    /** Số ngày tối đa mua được lần này (0 = truyện đã xếp đủ lịch). */
    maxDays: number;
    /** Truyện đang/đã xếp quảng bá tới thời điểm này; null = chưa có. */
    promotedUntil: string | null;
    /** Chỗ trống cho truyện chưa chạy quảng bá. */
    slotsLeft: number;
}

export interface StoryPromotion {
    id: string;
    storyId: string;
    buyerId: string | null;
    days: number;
    coinsPaid: number;
    source: 'PAID' | 'FREE';
    startsAt: string;
    endsAt: string;
    createdAt: string;
    story?: { id: string; title: string; slug: string; authorName?: string | null; coverImage?: string | null };
    buyer?: { id: string; username: string; displayName: string | null } | null;
}

export const storyPromotionsService = {
    async getInfo(storyId: string): Promise<StoryPromotionInfo> {
        const res = await apiClient.get(`/story-promotions/story/${storyId}`);
        return res.data as any;
    },

    async buy(storyId: string, days: number): Promise<{ promotion: StoryPromotion; newBalance: number }> {
        const res = await apiClient.post(`/story-promotions/story/${storyId}`, { days });
        return res.data as any;
    },

    /** Truyện đang được quảng bá (đã xáo ngẫu nhiên phía server). */
    async getFeatured(limit = 10): Promise<Story[]> {
        const res = await apiClient.get(`/story-promotions/featured?limit=${limit}`);
        return Array.isArray(res.data) ? (res.data as any) : [];
    },

    async adminList(): Promise<StoryPromotion[]> {
        const res = await apiClient.get('/story-promotions/admin');
        return Array.isArray(res.data) ? (res.data as any) : [];
    },

    async adminGrant(story: string, days: number): Promise<StoryPromotion> {
        const res = await apiClient.post('/story-promotions/admin/grant', { story, days });
        return res.data as any;
    },

    async adminCancel(id: string): Promise<{ deleted: boolean; coinsPaid: number; buyerId: string | null }> {
        const res = await apiClient.delete(`/story-promotions/admin/${id}`);
        return res.data as any;
    },
};
