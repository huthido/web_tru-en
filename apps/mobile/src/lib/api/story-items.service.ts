import { apiClient, unwrap } from './client';
import type { RNFileLike } from './stories.service';

/** Vật phẩm ở góc nhìn tác giả (GET /stories/:id/items/manage) — khớp web. */
export interface StoryItemManage {
    id: string;
    storyId: string;
    name: string;
    description?: string | null;
    imageUrl: string;
    fileUrl?: string | null;
    price: number;
    stock: number | null;
    soldCount: number;
    isActive: boolean;
    remaining: number | null;
    soldQuantity: number;
    revenue: number;
    createdAt: string;
}

export interface UpsertStoryItem {
    name: string;
    description?: string;
    imageUrl: string;
    fileUrl?: string;
    price: number;
    stock?: number | null;
    isActive?: boolean;
}

export const StoryItemsApi = {
    async manage(storyId: string): Promise<StoryItemManage[]> {
        const res = await apiClient.get(`/stories/${storyId}/items/manage`);
        const list = unwrap<StoryItemManage[]>(res);
        return Array.isArray(list) ? list : [];
    },

    async create(storyId: string, dto: UpsertStoryItem): Promise<unknown> {
        const res = await apiClient.post(`/stories/${storyId}/items`, dto);
        return unwrap(res);
    },

    async update(id: string, dto: Partial<UpsertStoryItem>): Promise<unknown> {
        const res = await apiClient.patch(`/items/${id}`, dto);
        return unwrap(res);
    },

    async remove(id: string): Promise<{ hardDeleted: boolean; message?: string }> {
        const res = await apiClient.delete(`/items/${id}`);
        return unwrap<{ hardDeleted: boolean; message?: string }>(res);
    },

    async uploadImage(file: RNFileLike): Promise<string> {
        const fd = new FormData();
        fd.append('file', {
            uri: file.uri,
            type: file.type ?? 'image/jpeg',
            name: file.name ?? 'item.jpg',
        } as any);
        const res = await apiClient.post('/items/upload-image', fd, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return unwrap<{ url: string }>(res).url;
    },
};
