import { apiClient, unwrap } from './client';

export interface PaintingAuthor {
    id: string;
    username: string;
    displayName?: string | null;
    avatar?: string | null;
}

export interface PaintingContact {
    phone?: string;
    zalo?: string;
    facebook?: string;
}

export interface Painting {
    id: string;
    title: string;
    description?: string | null;
    imageUrl: string;
    price?: number | null;
    contactInfo?: PaintingContact | null;
    status: 'AVAILABLE' | 'SOLD';
    viewCount: number;
    likeCount: number;
    likedByMe?: boolean;
    maturity?: 'ALL' | 'MATURE';
    createdAt: string;
    author: PaintingAuthor;
}

export interface PaintingInput {
    title: string;
    description?: string;
    imageUrl: string;
    price?: number | null;
    contactInfo?: PaintingContact;
    maturity?: 'ALL' | 'MATURE';
}

export interface PaintingsPage {
    items: Painting[];
    meta: { total: number; page: number; limit: number; totalPages: number };
}

export const PaintingsApi = {
    async list(page = 1, limit = 20): Promise<PaintingsPage> {
        const res = await apiClient.get<PaintingsPage>('/paintings', { params: { page, limit } });
        return (
            unwrap<PaintingsPage>(res) ?? {
                items: [],
                meta: { total: 0, page, limit, totalPages: 0 },
            }
        );
    },

    async getOne(id: string): Promise<Painting> {
        const res = await apiClient.get<Painting>(`/paintings/${id}`);
        return unwrap<Painting>(res);
    },

    async uploadImage(file: { uri: string; name?: string; type?: string }): Promise<{ url: string }> {
        const form = new FormData();
        form.append('file', { uri: file.uri, name: file.name ?? 'painting.jpg', type: file.type ?? 'image/jpeg' } as any);
        const res = await apiClient.post<{ url: string }>('/paintings/upload-image', form, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return unwrap<{ url: string }>(res);
    },

    async create(input: PaintingInput): Promise<Painting> {
        const res = await apiClient.post<Painting>('/paintings', input);
        return unwrap<Painting>(res);
    },

    async update(id: string, input: Partial<PaintingInput>): Promise<Painting> {
        const res = await apiClient.patch<Painting>(`/paintings/${id}`, input);
        return unwrap<Painting>(res);
    },

    async remove(id: string): Promise<void> {
        await apiClient.delete(`/paintings/${id}`);
    },

    async markSold(id: string): Promise<Painting> {
        const res = await apiClient.patch<Painting>(`/paintings/${id}/sold`);
        return unwrap<Painting>(res);
    },

    async view(id: string): Promise<void> {
        await apiClient.post(`/paintings/${id}/view`);
    },

    async toggleLike(id: string): Promise<{ liked: boolean }> {
        const res = await apiClient.post<{ liked: boolean }>(`/paintings/${id}/like`);
        return unwrap<{ liked: boolean }>(res);
    },
};

/** Tranh của một tác giả (tab "Tranh" ở trang cá nhân) — GET /paintings?authorId=. */
export async function listPaintingsByAuthor(authorId: string, page = 1, limit = 18): Promise<PaintingsPage> {
    const res = await apiClient.get<PaintingsPage>('/paintings', { params: { page, limit, authorId } });
    return (
        unwrap<PaintingsPage>(res) ?? {
            items: [],
            meta: { total: 0, page, limit, totalPages: 0 },
        }
    );
}
