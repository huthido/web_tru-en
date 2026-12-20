import { useAuth } from '@/contexts/auth-context';
import {
    useInfiniteQuery,
    useMutation,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import { FollowsApi } from '../api/follows.service';
import { ReadingHistoryApi } from '../api/reading-history.service';

const PAGE_SIZE = 20;

/* ── Reading history ─────────────────────────────────────────────────── */

export function useContinueReading(limit = 10) {
    const { isAuthenticated } = useAuth();
    return useQuery({
        queryKey: ['continue-reading', limit],
        queryFn: () => ReadingHistoryApi.continueReading(limit),
        enabled: isAuthenticated,
        staleTime: 30_000,
    });
}

export function useReadingHistory() {
    return useInfiniteQuery({
        queryKey: ['reading-history'],
        initialPageParam: 1,
        queryFn: ({ pageParam }) => ReadingHistoryApi.history(pageParam, PAGE_SIZE),
        getNextPageParam: (last) =>
            last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined,
        staleTime: 30_000,
    });
}

export function useClearHistory() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: () => ReadingHistoryApi.clear(),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ['reading-history'] });
            qc.invalidateQueries({ queryKey: ['continue-reading'] });
        },
    });
}

export function useChapterProgress(chapterId: string | undefined) {
    const { isAuthenticated } = useAuth();
    return useQuery({
        queryKey: ['chapter-progress', chapterId],
        queryFn: () => ReadingHistoryApi.getChapterProgress(chapterId as string),
        enabled: !!chapterId && isAuthenticated,
        staleTime: 30_000,
    });
}

/** Persist reading progress. Debounced by the caller — no refetch on success. */
export function useSaveProgress() {
    const { isAuthenticated } = useAuth();
    return useMutation({
        // Khách không lưu tiến độ lên server (tránh 401 + hộp thoại nhắc đăng nhập mỗi lần cuộn).
        mutationFn: async ({ chapterId, progress }: { chapterId: string; progress: number }) => {
            if (!isAuthenticated) return;
            return ReadingHistoryApi.saveProgress(chapterId, progress);
        },
    });
}

/* ── Follows ─────────────────────────────────────────────────────────── */

export function useMyFollows() {
    return useInfiniteQuery({
        queryKey: ['my-follows'],
        initialPageParam: 1,
        queryFn: ({ pageParam }) => FollowsApi.myFollows(pageParam, PAGE_SIZE),
        getNextPageParam: (last) =>
            last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined,
        staleTime: 30_000,
    });
}

export function useMyLiked() {
    return useInfiniteQuery({
        queryKey: ['my-liked'],
        initialPageParam: 1,
        queryFn: ({ pageParam }) => FollowsApi.myLiked(pageParam, PAGE_SIZE),
        getNextPageParam: (last) =>
            last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined,
        staleTime: 30_000,
    });
}

export function useFollowStatus(storyId: string | undefined) {
    const { isAuthenticated } = useAuth();
    return useQuery({
        queryKey: ['follow-status', storyId],
        queryFn: () => FollowsApi.checkFollowing(storyId as string),
        enabled: !!storyId && isAuthenticated,
        staleTime: 60_000,
    });
}

export function useToggleFollow(storyId: string) {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (following: boolean) =>
            following ? FollowsApi.unfollow(storyId) : FollowsApi.follow(storyId),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ['follow-status', storyId] });
            qc.invalidateQueries({ queryKey: ['my-follows'] });
        },
    });
}
