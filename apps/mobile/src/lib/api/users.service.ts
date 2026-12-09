import { apiClient, unwrap } from './client';
import type { AuthUser } from './auth.service';
import type { RNFileLike } from './stories.service';

/**
 * Cập nhật hồ sơ người dùng hiện tại. Backend: PATCH /users/me (displayName,
 * bio, avatar) và POST /users/me/avatar/upload (multipart) — dùng chung với web.
 */
export const UsersApi = {
    async updateProfile(data: {
        displayName?: string;
        bio?: string;
        avatar?: string;
        profileSlug?: string;
    }): Promise<AuthUser> {
        const res = await apiClient.patch('/users/me', data);
        return unwrap<AuthUser>(res);
    },

    /** Upload ảnh đại diện từ expo-image-picker ({ uri, type, name }). */
    async uploadAvatar(file: RNFileLike): Promise<{ avatar: string }> {
        const formData = new FormData();
        // RN's FormData chấp nhận object {uri,type,name} — TS tưởng chỉ nhận File.
        formData.append('file', {
            uri: file.uri,
            type: file.type ?? 'image/jpeg',
            name: file.name ?? 'avatar.jpg',
        } as any);
        const res = await apiClient.post('/users/me/avatar/upload', formData, {
            headers: { 'Content-Type': 'multipart/form-data' },
        });
        return unwrap<{ avatar: string }>(res);
    },

    /**
     * Bật / tắt quyền xem nội dung người lớn (Google Play Families Policy) —
     * đồng bộ lên tài khoản để API xác thực (findAll/findOne/recommended) biết.
     * Backend: PATCH /users/me/adult-content.
     */
    async setAllowAdultContent(allow: boolean): Promise<{ allowAdultContent: boolean }> {
        const res = await apiClient.patch('/users/me/adult-content', { allow });
        return unwrap<{ allowAdultContent: boolean }>(res);
    },

    /** Thống kê của tôi — GET /users/me/stats (giống UserStats trên web). */
    async getStats(): Promise<UserStats> {
        const res = await apiClient.get('/users/me/stats');
        return unwrap<UserStats>(res);
    },

    /** Công tắc "Nhận email cập nhật" — GET /email-preferences/me. */
    async getEmailUpdates(): Promise<{ emailUpdatesEnabled: boolean }> {
        const res = await apiClient.get('/email-preferences/me');
        return unwrap<{ emailUpdatesEnabled: boolean }>(res);
    },

    /** PATCH /email-preferences/me { enabled }. */
    async setEmailUpdates(enabled: boolean): Promise<{ emailUpdatesEnabled: boolean }> {
        const res = await apiClient.patch('/email-preferences/me', { enabled });
        return unwrap<{ emailUpdatesEnabled: boolean }>(res);
    },
};

export interface UserStats {
    storiesCount: number;
    followsCount: number;
    favoritesCount: number;
    readingHistoryCount: number;
    commentsCount: number;
    ratingsCount: number;
    totalViews: number;
}
