import { apiClient, unwrap } from './client';
import type { Story } from './types';

export interface StoryPromotionInfo {
    enabled: boolean;
    eligible: boolean;
    pricePerDay: number;
    maxDays: number;
    promotedUntil: string | null;
    slotsLeft: number;
}

export const PromotionsApi = {
    async getInfo(storyId: string): Promise<StoryPromotionInfo> {
        return unwrap<StoryPromotionInfo>(await apiClient.get(`/story-promotions/story/${storyId}`));
    },
    async buy(storyId: string, days: number): Promise<{ newBalance: number }> {
        return unwrap(await apiClient.post(`/story-promotions/story/${storyId}`, { days }));
    },
    async getFeatured(limit = 10): Promise<Story[]> {
        const data = unwrap<Story[]>(await apiClient.get(`/story-promotions/featured?limit=${limit}`));
        return Array.isArray(data) ? data : [];
    },
};
