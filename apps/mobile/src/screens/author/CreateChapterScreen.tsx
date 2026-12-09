import React from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChaptersApi } from '@/lib/api/chapters.service';
import { StoriesApi } from '@/lib/api/stories.service';
import { Loading } from '@/components/ui';
import type { RootNavigation, RootStackParamList } from '@/navigation/types';
import { ChapterForm } from './ChapterForm';

type R = RouteProp<RootStackParamList, 'CreateChapter'>;

export const CreateChapterScreen: React.FC = () => {
    const route = useRoute<R>();
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();
    const { storyId, storySlug } = route.params;
    // Cờ `moi` do màn tạo truyện truyền sang (web: ?moi=1).
    const justCreated = !!(route.params as { moi?: boolean }).moi;

    const storyQ = useQuery({
        queryKey: ['author', 'story-meta', storySlug],
        queryFn: () => StoriesApi.getBySlug(storySlug),
    });

    if (storyQ.isLoading) return <Loading label="Đang tải thông tin truyện..." />;

    return (
        <ChapterForm
            mode="create"
            storyId={storyQ.data?.id ?? storyId}
            storyTitle={storyQ.data?.title}
            storyAccessType={storyQ.data?.accessType}
            justCreated={justCreated}
            onSubmit={async (data) => {
                await ChaptersApi.create(storySlug, data);
                qc.invalidateQueries({ queryKey: ['author', 'chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['story', storySlug] });
                qc.invalidateQueries({ queryKey: ['author', 'my-stories'] });
                nav.goBack();
            }}
        />
    );
};
