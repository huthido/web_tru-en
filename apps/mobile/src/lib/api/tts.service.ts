import { apiClient, unwrap } from './client';

export type TtsAudioStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | null;

export interface ChapterTtsInfo {
    status: TtsAudioStatus;
    url?: string | null;
    voiceName?: string | null;
    [key: string]: unknown;
}

export interface TtsSubscriptionInfo {
    plans: { months: number; coins: number }[];
    daysPerMonth: number;
    required: boolean;
    active: boolean;
    expiresAt: string | null;
}

export const TtsApi = {
    /** Trạng thái audio AI của chương (public, poll khi đang xử lý). */
    async getStatus(chapterId: string): Promise<ChapterTtsInfo> {
        return unwrap<ChapterTtsInfo>(await apiClient.get(`/chapters/${chapterId}/tts`));
    },
    /** Yêu cầu sinh audio AI (cần đăng nhập; có thể 403 nếu chưa có gói tháng). */
    async request(chapterId: string): Promise<ChapterTtsInfo> {
        return unwrap<ChapterTtsInfo>(await apiClient.post(`/chapters/${chapterId}/tts`));
    },
    async getSubscription(): Promise<TtsSubscriptionInfo> {
        return unwrap<TtsSubscriptionInfo>(await apiClient.get('/tts/subscription'));
    },
    async subscribe(months: number): Promise<TtsSubscriptionInfo & { charged: number }> {
        return unwrap(await apiClient.post('/tts/subscription', { months }));
    },
    /** Xếp hàng tạo audio AI cho cả truyện (POST /stories/:slug/tts). */
    async requestStory(storyIdOrSlug: string): Promise<{ queued: number; [key: string]: unknown }> {
        return unwrap(await apiClient.post(`/stories/${storyIdOrSlug}/tts`));
    },
};
