import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { apiClient, unwrap } from '@/lib/api/client';
import { StoriesApi } from '@/lib/api/stories.service';
import { ErrorView, Loading } from '@/components/ui';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { describeError } from '@/lib/error';
import type { RootNavigation, RootStackParamList } from '@/navigation/types';

interface StoryStats {
    story: {
        id: string;
        title: string;
        viewCount: number;
        likeCount: number;
        followCount: number;
        rating: number;
        ratingCount: number;
    };
    counts: {
        chapters: number;
        comments: number;
        favorites: number;
        follows: number;
        ratings: number;
        recentComments: number;
    };
    listens?: { total: number; byChapter: Record<string, number> };
    views: {
        story: number;
        chapters: number;
        total: number;
    };
}

type R = RouteProp<RootStackParamList, 'StoryAnalytics'>;

const fmt = (n: number) => n.toLocaleString('vi-VN');

export const StoryAnalyticsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const route = useRoute<R>();
    const nav = useNavigation<RootNavigation>();
    const { storyId, storyTitle } = route.params;

    const q = useQuery({
        queryKey: ['author', 'analytics', storyId],
        queryFn: async () => {
            const res = await apiClient.get(`/statistics/stories/${storyId}`);
            return unwrap<StoryStats>(res);
        },
    });
    const storyQ = useQuery({
        queryKey: ['author', 'story', storyId],
        queryFn: () => StoriesApi.getBySlug(storyId),
    });

    const chapters = useMemo(
        () => [...(storyQ.data?.chapters ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
        [storyQ.data],
    );
    const topChapters = useMemo(
        () => [...chapters].sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0)).slice(0, 10),
        [chapters],
    );
    const sample = chapters.slice(0, 30);
    const maxView = Math.max(1, ...sample.map((c) => c.viewCount ?? 0));

    if (q.isLoading || storyQ.isLoading) return <Loading />;
    if (q.isError && !q.data)
        return <ErrorView message={describeError(q.error)} onRetry={() => q.refetch()} />;

    const s = q.data;
    const title = storyQ.data?.title || storyTitle || 'Truyện';

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            {/* Header */}
            <View>
                <Pressable onPress={() => nav.goBack()}>
                    <Text style={styles.back}>← Quay lại bảng điều khiển</Text>
                </Pressable>
                <Text style={styles.h1}>Thống kê: {title}</Text>
                <Text style={styles.sub}>Tổng quan lượt đọc và phân tích theo chương</Text>
            </View>

            {!s ? (
                <View style={styles.emptyBox}>
                    <Text style={styles.sub}>Không có dữ liệu thống kê cho truyện này.</Text>
                </View>
            ) : (
                <>
                    <View style={styles.grid}>
                        <StatCard styles={styles} label="Lượt đọc truyện" value={fmt(s.story?.viewCount ?? 0)} />
                        <StatCard styles={styles} label="Tổng lượt đọc chương" value={fmt(s.views?.chapters ?? 0)} />
                        <StatCard styles={styles} label="Lượt nghe" value={fmt(s.listens?.total ?? 0)} />
                        <StatCard
                            styles={styles}
                            label="Theo dõi"
                            value={fmt(s.story?.followCount ?? s.counts?.follows ?? 0)}
                        />
                        <StatCard styles={styles} label="Yêu thích" value={fmt(s.counts?.favorites ?? 0)} />
                    </View>
                    <View style={styles.grid}>
                        <StatCard styles={styles} label="Số chương" value={fmt(s.counts?.chapters ?? 0)} />
                        <StatCard
                            styles={styles}
                            label="Đánh giá TB"
                            value={`${(s.story?.rating ?? 0).toFixed(1)} (${s.counts?.ratings ?? 0})`}
                        />
                        <StatCard styles={styles} label="Bình luận" value={fmt(s.counts?.comments ?? 0)} />
                        <StatCard
                            styles={styles}
                            label="Bình luận 30 ngày"
                            value={fmt(s.counts?.recentComments ?? 0)}
                        />
                    </View>

                    {/* Biểu đồ lượt đọc theo chương */}
                    {chapters.length > 0 && (
                        <View style={styles.card}>
                            <Text style={styles.cardTitle}>
                                Lượt đọc theo chương{chapters.length > 30 ? ' (30 chương đầu)' : ''}
                            </Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                <View style={styles.chart}>
                                    {sample.map((c) => (
                                        <View key={c.id} style={styles.barCol}>
                                            <Text style={styles.barVal}>{fmt(c.viewCount ?? 0)}</Text>
                                            <View
                                                style={[
                                                    styles.bar,
                                                    { height: Math.max(2, ((c.viewCount ?? 0) / maxView) * 120) },
                                                ]}
                                            />
                                            <Text style={styles.barLabel}>C.{c.order}</Text>
                                        </View>
                                    ))}
                                </View>
                            </ScrollView>
                        </View>
                    )}

                    {/* Top chương */}
                    {topChapters.length > 0 && (
                        <View style={styles.card}>
                            <Text style={styles.cardTitle}>Top chương được đọc nhiều nhất</Text>
                            <View style={styles.tHead}>
                                <Text style={[styles.th, { width: 28 }]}>#</Text>
                                <Text style={[styles.th, { flex: 1 }]}>Chương</Text>
                                <Text style={[styles.th, styles.right, { width: 64 }]}>Lượt đọc</Text>
                                <Text style={[styles.th, styles.right, { width: 64 }]}>Lượt nghe</Text>
                            </View>
                            {topChapters.map((c, idx) => (
                                <View key={c.id} style={styles.tRow}>
                                    <Text style={[styles.td, { width: 28, color: colors.onSurfaceVariant }]}>{idx + 1}</Text>
                                    <Text numberOfLines={1} style={[styles.td, { flex: 1 }]}>
                                        C.{c.order} — {c.title}
                                    </Text>
                                    <Text style={[styles.td, styles.right, { width: 64 }]}>{fmt(c.viewCount ?? 0)}</Text>
                                    <Text style={[styles.td, styles.right, { width: 64 }]}>
                                        {fmt(s.listens?.byChapter?.[c.id] ?? 0)}
                                    </Text>
                                </View>
                            ))}
                        </View>
                    )}
                </>
            )}
        </ScrollView>
    );
};

function StatCard({
    styles,
    label,
    value,
}: {
    styles: ReturnType<typeof makeStyles>;
    label: string;
    value: string;
}) {
    return (
        <View style={styles.stat}>
            <Text style={styles.statLabel}>{label}</Text>
            <Text style={styles.statValue}>{value}</Text>
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
        back: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.primary },
        h1: { fontSize: fontSize.xxl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface, marginTop: spacing.sm },
        sub: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 4 },
        emptyBox: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.xl,
            alignItems: 'center',
        },
        grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
        stat: {
            flexBasis: '47%',
            flexGrow: 1,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.lg,
        },
        statLabel: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        statValue: { fontSize: fontSize.xxl, fontFamily: 'Inter_700Bold', color: colors.onSurface, marginTop: 4 },
        card: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.lg,
            gap: spacing.md,
        },
        cardTitle: { fontSize: fontSize.lg, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        chart: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingTop: spacing.md, minHeight: 170 },
        barCol: { alignItems: 'center', justifyContent: 'flex-end', width: 40, gap: 4 },
        bar: { width: 24, borderRadius: 4, backgroundColor: '#3b82f6' },
        barVal: { fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        barLabel: { fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        tHead: {
            flexDirection: 'row',
            borderBottomWidth: 1,
            borderBottomColor: colors.outlineVariant,
            paddingBottom: spacing.sm,
        },
        th: { fontSize: fontSize.xs, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant, textTransform: 'uppercase' },
        tRow: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: spacing.sm,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.outlineVariant,
        },
        td: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurface },
        right: { textAlign: 'right' },
    });
