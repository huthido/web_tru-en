import React from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loading, ErrorView, EmptyView } from '@/components/ui';
import { ChaptersApi } from '@/lib/api/chapters.service';
import { StoriesApi } from '@/lib/api/stories.service';
import type { RootNavigation, RootStackParamList } from '@/navigation/types';
import { describeError } from '@/lib/error';
import { ChapterForm, type ChapterFormValues } from './ChapterForm';

type R = RouteProp<RootStackParamList, 'EditChapter'>;

export const EditChapterScreen: React.FC = () => {
    const route = useRoute<R>();
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();
    const { storyId, storySlug, chapterId } = route.params;

    const q = useQuery({
        queryKey: ['author', 'chapter', chapterId],
        queryFn: () => ChaptersApi.getById(storySlug, chapterId),
    });
    const storyQ = useQuery({
        queryKey: ['author', 'story-meta', storySlug],
        queryFn: () => StoriesApi.getBySlug(storySlug),
    });

    if (q.isLoading || storyQ.isLoading) return <Loading label="Đang tải thông tin..." />;
    if (q.isError) return <ErrorView message={describeError(q.error)} onRetry={() => q.refetch()} />;
    if (!q.data) return <EmptyView message="Không tìm thấy chương" />;

    const initial: Partial<ChapterFormValues> = {
        title: q.data.title,
        content: q.data.content,
        price: String(q.data.price ?? 0),
    };

    return (
        <ChapterForm
            mode="edit"
            initialValues={initial}
            storyId={storyQ.data?.id ?? storyId}
            storyTitle={storyQ.data?.title}
            storyAccessType={storyQ.data?.accessType}
            onSubmit={async (data) => {
                await ChaptersApi.update(storySlug, chapterId, data);
                qc.invalidateQueries({ queryKey: ['author', 'chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['story', storySlug] });
                qc.invalidateQueries({ queryKey: ['author', 'chapter', chapterId] });
                nav.goBack();
            }}
        />
    );
};
