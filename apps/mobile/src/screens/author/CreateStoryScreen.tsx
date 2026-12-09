import React from 'react';
import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import type { RootNavigation } from '@/navigation/types';
import { StoriesApi } from '@/lib/api/stories.service';
import { StoryForm } from './StoryForm';

export const CreateStoryScreen: React.FC = () => {
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();

    return (
        <StoryForm
            submitLabel="Tạo truyện"
            onSubmit={async (data) => {
                const created = await StoriesApi.create(data);
                qc.invalidateQueries({ queryKey: ['author', 'my-stories'] });
                // Giống web: dẫn thẳng tới bước viết chương đầu tiên (kèm cờ `moi`).
                nav.replace('CreateChapter', {
                    storyId: created.id,
                    storySlug: created.slug,
                    moi: true,
                } as never);
            }}
        />
    );
};
