import { apiClient } from './client';

export interface DashboardStats {
  totalUsers: number;
  totalStories: number;
  totalChapters: number;
  totalViews: number;
  pendingApprovals: number;
  activeAds: number;
  userGrowth: number[];
  userGrowthLabels: string[];
  storyViews: number[];
  storyViewsLabels: string[];
  categoryDistribution?: {
    labels: string[];
    data: number[];
  };
  userRoleDistribution?: {
    labels: string[];
    data: number[];
  };
  topStories?: Array<{
    id: string;
    title: string;
    viewCount: number;
    authorName: string;
    createdAt: string;
  }>;
}

export interface StoryViewsByMonth {
  story: {
    id: string;
    title: string;
    viewCount: number;
  };
  labels: string[];
  data: number[];
}

export interface AudioTopStory {
  storyId: string;
  listens: number;
  title: string;
  slug: string | null;
  authorName: string | null;
}

export interface AudioTopUser {
  userId: string | null;
  listens: number;
  username: string | null;
  displayName: string | null;
  avatar: string | null;
}

export interface AudioTopUsersResult {
  users: AudioTopUser[];
  anonymousListens: number;
}

export interface VisitorDayStat {
  /** YYYY-MM-DD theo giờ Việt Nam */
  day: string;
  views: number;
  visitors: number;
  users: number;
  /** Số khách có đọc ít nhất 1 chương trong ngày */
  readers: number;
}

export const statisticsService = {
  async getStats(): Promise<DashboardStats> {
    const response = await apiClient.get<{ success: boolean; data: DashboardStats }>('/admin/statistics');
    // Response structure: { success: true, data: { ... } }
    if (response.data && typeof response.data === 'object' && 'success' in response.data) {
      return (response.data as any).data as DashboardStats;
    }
    return response.data as DashboardStats;
  },

  async getDashboardStats() {
    const response = await apiClient.get<{ success: boolean; data: any }>('/admin/statistics/dashboard');
    if (response.data && typeof response.data === 'object' && 'success' in response.data) {
      return (response.data as any).data;
    }
    return response.data;
  },

  async getUserGrowth() {
    const response = await apiClient.get<{ success: boolean; data: { data: number[]; labels: string[] } }>('/admin/statistics/user-growth');
    if (response.data && typeof response.data === 'object' && 'success' in response.data) {
      return (response.data as any).data;
    }
    return response.data;
  },

  async getStoryViews() {
    const response = await apiClient.get<{ success: boolean; data: { data: number[]; labels: string[] } }>('/admin/statistics/story-views');
    if (response.data && typeof response.data === 'object' && 'success' in response.data) {
      return (response.data as any).data;
    }
    return response.data;
  },

  async getStoryViewsByMonth(storyId: string, months: number = 12): Promise<StoryViewsByMonth> {
    const response = await apiClient.get(`/admin/statistics/stories/${storyId}/views-by-month?months=${months}`);
    // Payload có field `data` (mảng số) nên KHÔNG dùng `response.data.data || response.data`
    // như các method khác — sẽ trả nhầm mảng thay vì cả object.
    if (response.data && typeof response.data === 'object' && 'success' in response.data) {
      return (response.data as any).data as StoryViewsByMonth;
    }
    return response.data as StoryViewsByMonth;
  },

  // Public statistics
  async getStoryStats(storyId: string) {
    const response = await apiClient.get(`/statistics/stories/${storyId}`);
    return response.data.data || response.data;
  },

  async getPlatformStats() {
    const response = await apiClient.get('/statistics/platform');
    return response.data.data || response.data;
  },

  async getUserActivity(userId: string) {
    const response = await apiClient.get(`/statistics/users/${userId}/activity`);
    return response.data.data || response.data;
  },

  async getPopularStories(timeframe?: 'day' | 'week' | 'month' | 'all', limit?: number) {
    const params = new URLSearchParams();
    if (timeframe) params.append('timeframe', timeframe);
    if (limit) params.append('limit', limit.toString());
    const response = await apiClient.get(`/statistics/popular?${params.toString()}`);
    return response.data.data || response.data;
  },

  async getTrendingStories(limit?: number) {
    const params = new URLSearchParams();
    if (limit) params.append('limit', limit.toString());
    const response = await apiClient.get(`/statistics/trending?${params.toString()}`);
    return response.data.data || response.data;
  },

  /** Ghi 1 lượt nghe cho chương (fire-and-forget — không chặn luồng nghe). */
  async recordChapterListen(chapterId: string, source?: string): Promise<void> {
    try {
      await apiClient.post(`/statistics/chapters/${chapterId}/listen`, { source });
    } catch {
      // Bỏ qua lỗi tracking.
    }
  },

  /**
   * Ghi 1 lượt XEM thật (trang truyện hoặc trang đọc chương) — fire-and-forget.
   * Backend khử trùng 30 phút/khách nên gọi lại khi quay lại trang không sao.
   */
  async recordView(target: { storyId?: string; chapterId?: string }): Promise<void> {
    try {
      await apiClient.post('/statistics/views', target);
    } catch {
      // Bỏ qua lỗi tracking.
    }
  },

  /** Admin: người đọc thật theo ngày (giờ VN). */
  async getVisitorStats(days = 14): Promise<VisitorDayStat[]> {
    const response = await apiClient.get(`/admin/statistics/visitors?days=${days}`);
    return (response.data as any).data ?? response.data;
  },

  /** Admin: xếp hạng truyện theo lượt nghe. */
  async getAudioTopStories(limit = 20): Promise<AudioTopStory[]> {
    const response = await apiClient.get(`/admin/statistics/audio/stories?limit=${limit}`);
    return (response.data as any).data ?? response.data;
  },

  /** Admin: xếp hạng người dùng theo lượt nghe. */
  async getAudioTopUsers(limit = 20): Promise<AudioTopUsersResult> {
    const response = await apiClient.get(`/admin/statistics/audio/users?limit=${limit}`);
    return (response.data as any).data ?? response.data;
  },
};

