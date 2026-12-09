import React, { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { StoriesApi, fetchSimilarStories } from '@/lib/api/stories.service';
import { StoryCover } from '@/components/StoryCover';
import { formatCount } from '@/lib/format';
import type { Story } from '@/lib/api/types';

/** Hàng "Truyện tương tự" (thẻ 150px, cuộn ngang) — khớp trang web. */
export function SimilarStories({
    storyId,
    categoryIds,
    onOpen,
}: {
    storyId: string;
    categoryIds: string[];
    onOpen: (slug: string) => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const similar = useQuery({
        queryKey: ['stories', 'similar', storyId, 10],
        queryFn: () => fetchSimilarStories(storyId, 10),
        staleTime: 5 * 60_000,
    });
    // Dự phòng giống web: cùng thể loại khi API gợi ý trả rỗng.
    const needFallback = similar.isSuccess && (similar.data?.length ?? 0) === 0 && categoryIds.length > 0;
    const sameCat = useQuery({
        queryKey: ['stories', 'same-category', storyId, categoryIds.join(',')],
        queryFn: () => StoriesApi.list({ page: 1, limit: 10, categories: categoryIds }),
        enabled: needFallback,
        staleTime: 5 * 60_000,
    });

    const list: Story[] = useMemo(() => {
        if (similar.data && similar.data.length > 0) return similar.data;
        return (sameCat.data?.data ?? []).filter((s) => s.id !== storyId).slice(0, 10);
    }, [similar.data, sameCat.data, storyId]);

    if (list.length === 0) return null;

    return (
        <View style={styles.wrap}>
            <Text style={styles.heading}>Truyện tương tự</Text>
            <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={list}
                keyExtractor={(s) => s.id}
                ItemSeparatorComponent={() => <View style={{ width: spacing.lg }} />}
                renderItem={({ item }) => (
                    <Pressable style={styles.card} onPress={() => onOpen(item.slug)}>
                        <StoryCover uri={item.coverImage} width={150} rounded={radius.md} style={{ height: 200 }} />
                        <Text numberOfLines={2} style={styles.title}>{item.title}</Text>
                        <View style={styles.viewRow}>
                            <Ionicons name="eye-outline" size={14} color={colors.onSurfaceVariant} />
                            <Text style={styles.viewText}>{formatCount(item.viewCount)} lượt xem</Text>
                        </View>
                    </Pressable>
                )}
            />
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        wrap: { marginTop: spacing.xl },
        heading: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.lg, color: colors.onSurface, marginBottom: spacing.lg },
        card: { width: 150, gap: 8 },
        title: { fontFamily: 'Inter_700Bold', fontSize: fontSize.sm, color: colors.onSurface, lineHeight: 17 },
        viewRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
        viewText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    });
