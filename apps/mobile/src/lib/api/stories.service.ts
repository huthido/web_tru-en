import { apiClient, unwrap } from './client';
import { normalizePage } from './types';
import { safetyStorage } from '@/lib/safety';
import type {
    BuyResponse,
    Paged,
    Story,
    StoryAccessInfo,
    StoryAccessType,
    StoryQueryParams,
} from './types';

export interface CreateStoryInput {
    title: string;
    description?: string;
    coverImage?: string;
    categoryIds?: string[];
    tags?: string[];
    country?: string;
    accessType?: StoryAccessType;
    price?: number;
}

export interface UpdateStoryInput extends Partial<CreateStoryInput> {
    status?: string;
}

/** Local file shape compatible với React Native FormData (uri-based, không File). */
export interface RNFileLike {
    uri: string;
    name?: string;
    type?: string;
}

/** Build a fetcher for one of the curated homepage lists. */
function homepageList(kind: string) {
    return async (limit = 15): Promise<Story[]> => {
        const adult = (await safetyStorage.isAllowAdultContent()) ? '1' : undefined;
        const res = await apiClient.get(`/stories/homepage/${kind}`, {
            params: { limit, adult },
        });
        return unwrap<Story[]>(res) ?? [];
    };
}

/** Section trang chủ do admin cấu hình (khớp GET /homepage-sections của web). */
export interface HomepageSection {
    id: string;
    key: string;
    label: string;
    limit: number;
    mode: 'auto' | 'manual';
    order: number;
    isActive: boolean;
    stories?: Array<{ order: number; story: Story }>;
}

export const StoriesApi = {
    async homepageSections(): Promise<HomepageSection[]> {
        const res = await apiClient.get('/homepage-sections');
        const list = unwrap<HomepageSection[]>(res);
        return Array.isArray(list) ? list : [];
    },

    async homepageSection(sectionId: string, limit: number): Promise<Story[]> {
        const res = await apiClient.get(`/stories/homepage/section/${sectionId}`, { params: { limit } });
        const list = unwrap<Story[]>(res);
        return Array.isArray(list) ? list : [];
    },

    /** Paginated story list with search / category / sort filters. */
    async list(params: StoryQueryParams = {}): Promise<Paged<Story>> {
        const { categories, ...rest } = params;
        const adult = (await safetyStorage.isAllowAdultContent()) ? '1' : undefined;
        const res = await apiClient.get('/stories', {
            params: {
                ...rest,
                adult,
                categories: categories && categories.length ? categories.join(',') : undefined,
            },
        });
        return normalizePage<Story>(unwrap(res));
    },

    /** Story detail by slug or id — includes the published `chapters` array. */
    async getBySlug(slugOrId: string): Promise<Story> {
        const adult = (await safetyStorage.isAllowAdultContent()) ? '1' : undefined;
        const res = await apiClient.get(`/stories/${slugOrId}`, { params: { adult } });
        return unwrap<Story>(res);
    },

    newest: homepageList('newest'),
    bestOfMonth: homepageList('best-of-month'),
    recommended: homepageList('recommended'),
    topRated: homepageList('top-rated'),
    mostLiked: homepageList('most-liked'),

    /** "Dành cho bạn": gợi ý theo lịch sử đọc (cần đăng nhập). */
    async forYou(limit = 15): Promise<Story[]> {
        const res = await apiClient.get(`/stories/recommended?limit=${limit}`);
        const data = unwrap<Story[]>(res);
        return Array.isArray(data) ? data : [];
    },

    async getAccess(slug: string): Promise<StoryAccessInfo> {
        const res = await apiClient.get(`/stories/${slug}/access`);
        return unwrap<StoryAccessInfo>(res);
    },

    async buy(slug: string): Promise<BuyResponse> {
        const res = await apiClient.post(`/stories/${slug}/buy`);
        return unwrap<BuyResponse>(res);
    },

    async checkLiked(storyId: string): Promise<boolean> {
        const res = await apiClient.get(`/stories/${storyId}/like`);
        return unwrap<{ isLiked: boolean }>(res)?.isLiked ?? false;
    },

    async like(storyId: string): Promise<void> {
        await apiClient.post(`/stories/${storyId}/like`);
    },

    async unlike(storyId: string): Promise<void> {
        await apiClient.delete(`/stories/${storyId}/like`);
    },

    // ─── Author endpoints ───────────────────────────────────────────────

    /** Paginated list of stories owned by the current user. */
    async myList(params: StoryQueryParams = {}): Promise<Paged<Story>> {
        const { categories, ...rest } = params;
        const res = await apiClient.get('/stories/me/list', {
            params: {
                ...rest,
                categories: categories && categories.length ? categories.join(',') : undefined,
            },
        });
        return normalizePage<Story>(unwrap(res));
    },

    async create(data: CreateStoryInput): Promise<Story> {
        const res = await apiClient.post('/stories', data);
        return unwrap<Story>(res);
    },

    async update(id: string, data: UpdateStoryInput): Promise<Story> {
        const res = await apiClient.patch(`/stories/${id}`, data);
        return unwrap<Story>(res);
    },

    async remove(id: string): Promise<void> {
        await apiClient.delete(`/stories/${id}`);
    },

    /** Bật / tắt nhận yêu quảng cáo (Phase B2.1). */
    async setAdRevenue(id: string, enabled: boolean): Promise<{ id: string; adRevenueEnabled: boolean }> {
        const res = await apiClient.patch(`/stories/${id}/ad-revenue`, { enabled });
        return unwrap(res);
    },

    async publish(id: string): Promise<Story> {
        const res = await apiClient.post(`/stories/${id}/publish`);
        return unwrap<Story>(res);
    },

    /**
     * Upload a cover image. Pass the file shape from expo-image-picker:
     *   { uri, type: 'image/jpeg', name: 'cover.jpg' }
     * Backend trả về { coverImage: string } (URL Cloudinary).
     */
    async uploadCover(file: RNFileLike): Promise<{ coverImage: string }> {
        const formData = new FormData();
        // RN's FormData accepts {uri,type,name} objects — TS thinks it's File only.
        formData.append('file', {
            uri: file.uri,
            type: file.type ?? 'image/jpeg',
            name: file.name ?? 'cover.jpg',
        } as any);
        const res = await apiClient.post('/stories/upload-cover', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return unwrap<{ coverImage: string }>(res);
    },
};

// ─── Truyện tương tự + vật phẩm truyện (khớp trang chi tiết web) ───────────

/** Truyện tương tự: GET /stories/:id/similar (cùng endpoint web). */
export async function fetchSimilarStories(storyId: string, limit = 10): Promise<Story[]> {
    const res = await apiClient.get(`/stories/${storyId}/similar`, { params: { limit } });
    const list = unwrap<Story[]>(res);
    return Array.isArray(list) ? list : [];
}

export interface StoryItemPublic {
    id: string;
    name: string;
    description?: string | null;
    imageUrl: string;
    price: number;
    stock: number | null;
    soldCount: number;
    /** null = không giới hạn. */
    remaining: number | null;
    hasFile: boolean;
    ownedQuantity: number;
}

export const StoryItemsApi = {
    async list(storyId: string): Promise<StoryItemPublic[]> {
        const res = await apiClient.get(`/stories/${storyId}/items`);
        const list = unwrap<StoryItemPublic[]>(res);
        return Array.isArray(list) ? list : [];
    },
    async buy(id: string, quantity: number): Promise<{ newBalance: number; pricePaid: number; quantity: number }> {
        const res = await apiClient.post(`/items/${id}/buy`, { quantity });
        return unwrap(res);
    },
    async getDownload(id: string): Promise<{ url: string; name: string }> {
        const res = await apiClient.get(`/items/${id}/download`);
        return unwrap(res);
    },
};
