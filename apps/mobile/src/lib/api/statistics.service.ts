import { apiClient } from './client';

/** Ghi lượt xem thật (backend khử trùng + lọc bot). Lỗi bị nuốt — không ảnh hưởng đọc. */
export const StatisticsApi = {
    async recordView(target: { storyId?: string; chapterId?: string }): Promise<void> {
        try {
            await apiClient.post('/statistics/views', target);
        } catch {
            /* ignore */
        }
    },
    async recordListen(chapterId: string, source: 'author' | 'ai'): Promise<void> {
        try {
            await apiClient.post(`/statistics/chapters/${chapterId}/listen`, { source });
        } catch {
            /* ignore */
        }
    },
};
