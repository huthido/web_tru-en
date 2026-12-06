import { apiClient, unwrap } from './client';

export interface Comment {
    id: string;
    content: string;
    createdAt: string;
    isDeleted: boolean;
    parentId?: string | null;
    likeCount?: number;
    likedByMe?: boolean;
    user: { id: string; username: string; displayName?: string | null; avatar?: string | null };
    replies?: Comment[];
}

export interface CommentsPage {
    comments: Comment[];
    total: number;
    page: number;
    limit?: number;
    totalPages?: number;
}

export const CommentsApi = {
    async listChapter(chapterId: string, page = 1, limit = 20): Promise<CommentsPage> {
        const res = await apiClient.get(`/comments/chapters/${chapterId}`, { params: { page, limit } });
        return unwrap<CommentsPage>(res);
    },
    async createChapter(chapterId: string, content: string): Promise<Comment> {
        return unwrap<Comment>(await apiClient.post(`/comments/chapters/${chapterId}`, { content }));
    },
    async reply(commentId: string, content: string): Promise<Comment> {
        return unwrap<Comment>(await apiClient.post(`/comments/${commentId}/reply`, { content }));
    },
    async like(commentId: string): Promise<{ liked: boolean; likeCount: number }> {
        return unwrap(await apiClient.post(`/comments/${commentId}/like`));
    },
};
