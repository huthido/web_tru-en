import React, { useCallback, useMemo, useState } from 'react';
import {
    FlatList,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PromotionsApi } from '@/lib/api/promotions.service';
import { StoriesApi, type HomepageSection } from '@/lib/api/stories.service';
import { useAuth } from '@/contexts/auth-context';
import { fontSize, radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { RootNavigation } from '@/navigation/types';
import type { Story } from '@/lib/api/types';
import { useContinueReading } from '@/lib/hooks/library';
import { ProgressBar, SectionHeader } from '@/components/ui';
import { StoryCover } from '@/components/StoryCover';
import { StoryRow } from '@/components/StoryRow';
import { StoryCard } from '@/components/StoryCard';
import { AdBanner } from '@/components/AdBanner';
import { useTabBarSpace } from '@/components/MainTabBar';

// Chip trang chủ lấy từ /homepage-sections (admin cấu hình, giống web). Nếu API
// lỗi/rỗng thì dùng 5 mục mặc định bên dưới.
const FALLBACK_SECTIONS: HomepageSection[] = [
    { key: 'newest', label: 'Mới nhất' },
    { key: 'bestOfMonth', label: 'Hay nhất tháng' },
    { key: 'topRated', label: 'Đánh giá cao' },
    { key: 'recommended', label: 'Đề xuất' },
    { key: 'mostLiked', label: 'Yêu thích' },
].map((x, i) => ({ id: '', mode: 'auto' as const, limit: 12, order: i, isActive: true, ...x }));

function RowHeader({
    title,
    badge,
    linkLabel,
    onLink,
}: {
    title: string;
    badge?: string;
    linkLabel?: string;
    onLink?: () => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    return (
        <View style={styles.rowHeader}>
            <View style={styles.rowHeaderLeft}>
                <Text style={styles.rowTitle}>{title}</Text>
                {badge ? (
                    <View style={styles.badge}>
                        <Text style={styles.badgeText}>{badge}</Text>
                    </View>
                ) : null}
            </View>
            {onLink ? (
                <Pressable hitSlop={8} onPress={onLink}>
                    <Text style={styles.rowLink}>{linkLabel ?? 'Xem tất cả →'}</Text>
                </Pressable>
            ) : null}
        </View>
    );
}

/** Hàng cuộn ngang thẻ truyện 118px — giống "Dành cho bạn"/"Được quảng bá" trên web. */
function HorizontalRow({
    title,
    badge,
    stories,
    onPressStory,
}: {
    title: string;
    badge?: string;
    stories: Story[];
    onPressStory: (story: Story) => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    return (
        <View style={styles.section}>
            <RowHeader title={title} badge={badge} />
            <FlatList
                horizontal
                data={stories}
                keyExtractor={(s) => s.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.crList}
                renderItem={({ item }) => (
                    <StoryCard data={item} width={118} onPress={() => onPressStory(item)} />
                )}
            />
        </View>
    );
}

export const HomeScreen: React.FC = () => {
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const tabBarSpace = useTabBarSpace();
    const [refreshing, setRefreshing] = useState(false);
    const [activeTab, setActiveTab] = useState<string | null>(null);
    // Số "trang" đã hiện của lưới (web: mỗi lượt = min(limit,12)*2 truyện, bấm "Xem thêm" hiện thêm một lượt).
    const [pages, setPages] = useState(1);

    const sectionsQuery = useQuery({
        queryKey: ['homepage-sections'],
        queryFn: () => StoriesApi.homepageSections(),
        staleTime: 5 * 60_000,
    });
    const sections = useMemo(() => {
        const raw = sectionsQuery.data && sectionsQuery.data.length > 0 ? sectionsQuery.data : FALLBACK_SECTIONS;
        return raw.filter((x) => x.isActive).sort((x, y) => x.order - y.order);
    }, [sectionsQuery.data]);
    const activeSection = sections.find((x) => x.key === activeTab) ?? sections[0];
    const usingFallback = !(sectionsQuery.data && sectionsQuery.data.length > 0);
    const batch = Math.min(Math.max(1, Math.floor(Number(activeSection?.limit)) || 15), 12) * 2;
    const wantLimit = Math.min(batch * pages, 150);

    const activeStories = useQuery({
        queryKey: ['home-section', activeSection?.id || activeSection?.key, wantLimit],
        enabled: !sectionsQuery.isLoading && !!activeSection && (activeSection.mode === 'manual' || !!activeSection.id || usingFallback),
        staleTime: 5 * 60_000,
        queryFn: async (): Promise<Story[]> => {
            if (!activeSection) return [];
            if (activeSection.mode === 'manual') {
                return [...(activeSection.stories ?? [])]
                    .sort((x, y) => x.order - y.order)
                    .map((x) => x.story);
            }
            if (usingFallback) {
                return StoriesApi[activeSection.key as 'newest'](wantLimit);
            }
            return StoriesApi.homepageSection(activeSection.id, wantLimit);
        },
    });
    const continueReading = useContinueReading(10);
    const { isAuthenticated } = useAuth();
    const forYou = useQuery({
        queryKey: ['stories', 'for-you'],
        queryFn: () => StoriesApi.forYou(15),
        enabled: isAuthenticated,
        staleTime: 5 * 60_000,
    });
    const promoted = useQuery({ queryKey: ['promoted'], queryFn: () => PromotionsApi.getFeatured(10), staleTime: 5 * 60_000 });

    const openStory = useCallback(
        (story: Story) => nav.navigate('StoryDetail', { slug: story.slug }),
        [nav],
    );

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await Promise.all([
            qc.invalidateQueries({ queryKey: ['stories', 'home'] }),
            qc.invalidateQueries({ queryKey: ['home-section'] }),
            qc.invalidateQueries({ queryKey: ['homepage-sections'] }),
            qc.invalidateQueries({ queryKey: ['continue-reading'] }),
            qc.invalidateQueries({ queryKey: ['promoted'] }),
        ]);
        setRefreshing(false);
    }, [qc]);

    return (
        <ScrollView
            style={styles.screen}
            contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
            refreshControl={
                <RefreshControl
                    refreshing={refreshing}
                    onRefresh={onRefresh}
                    tintColor={colors.primary}
                    colors={[colors.primary]}
                />
            }
        >
            {continueReading.data && continueReading.data.length > 0 ? (
                <View style={styles.section}>
                    <RowHeader
                        title="Đọc tiếp"
                        linkLabel="Lịch sử →"
                        onLink={() => nav.navigate('Library')}
                    />
                    <FlatList
                        horizontal
                        data={continueReading.data}
                        keyExtractor={(item) => item.id}
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.crList}
                        renderItem={({ item }) => {
                            const storySlug = item.story?.slug;
                            const chapterSlug = item.chapter?.slug;
                            const progress = Math.round(
                                Math.min(100, Math.max(0, item.storyProgress ?? item.progress ?? 0)),
                            );
                            return (
                                <Pressable
                                    style={styles.crCard}
                                    disabled={!storySlug || !chapterSlug}
                                    onPress={() =>
                                        storySlug &&
                                        chapterSlug &&
                                        nav.navigate('Reader', { storySlug, chapterSlug })
                                    }
                                >
                                    <StoryCover uri={item.story?.coverImage} width={56} rounded={radius.sm} />
                                    <View style={styles.crInfo}>
                                        <View>
                                            <Text numberOfLines={1} style={styles.crTitle}>
                                                {item.story?.title ?? 'Truyện'}
                                            </Text>
                                            <Text numberOfLines={1} style={styles.crChapter}>
                                                {item.chapter?.title ?? ''}
                                            </Text>
                                        </View>
                                        <View>
                                            <View style={styles.crMeta}>
                                                <Text style={styles.crContinue}>Đọc tiếp →</Text>
                                                <Text style={styles.crPercent}>{progress}%</Text>
                                            </View>
                                            <ProgressBar value={progress} />
                                        </View>
                                    </View>
                                </Pressable>
                            );
                        }}
                    />
                </View>
            ) : null}

            {/* Thanh chip — cùng vị trí với web: ngay dưới "Đọc tiếp" */}
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.chipScroll}
                contentContainerStyle={styles.chipRow}
            >
                {sections.map((tab) => {
                    const isActive = tab.key === activeSection?.key;
                    return (
                        <Pressable
                            key={tab.key}
                            onPress={() => {
                                setActiveTab(tab.key);
                                setPages(1);
                            }}
                            style={[styles.chip, isActive && styles.chipActive]}
                        >
                            <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                                {tab.label}
                            </Text>
                        </Pressable>
                    );
                })}
            </ScrollView>

            <AdBanner position="TOP" />

            {promoted.data && promoted.data.length > 0 ? (
                <HorizontalRow title="Được quảng bá" badge="Quảng bá" stories={promoted.data} onPressStory={openStory} />
            ) : null}

            {/* Lưới truyện của chip đang chọn */}
            <StoryRow
                title=""
                stories={activeStories.data}
                loading={activeStories.isLoading}
                onPressStory={openStory}
                limit={batch * pages}
            />

            {activeSection?.mode === 'manual' && !activeStories.isLoading && (activeStories.data?.length ?? 0) === 0 ? (
                <Text style={styles.emptyManual}>
                    Section này chưa có truyện nào. Vui lòng thêm truyện trong trang quản trị.
                </Text>
            ) : null}

            {activeStories.data && activeStories.data.length >= batch * pages && wantLimit < 150 ? (
                <Pressable
                    style={[styles.moreBtn, activeStories.isFetching && { opacity: 0.6 }]}
                    disabled={activeStories.isFetching}
                    onPress={() => setPages((p) => p + 1)}
                >
                    <Text style={styles.moreBtnText}>{activeStories.isFetching ? 'Đang tải…' : 'Xem thêm'}</Text>
                </Pressable>
            ) : null}

            <Pressable
                style={styles.seeAll}
                hitSlop={8}
                onPress={() => {
                    const k = activeSection?.key ?? '';
                    const sortBy =
                        k === 'mostViewed' ? 'viewCount'
                        : k === 'topRated' ? 'rating'
                        : k === 'mostLiked' || k === 'mostFollowed' || k === 'bestOfMonth' || k === 'bestOfWeek' ? 'popular'
                        : 'newest';
                    (nav as any).navigate('Stories', { sortBy, nonce: Date.now() });
                }}
            >
                <Text style={styles.seeAllText}>Xem tất cả →</Text>
            </Pressable>

            {forYou.data && forYou.data.length > 0 ? (
                <HorizontalRow title="Dành cho bạn" stories={forYou.data} onPressStory={openStory} />
            ) : null}

            <AdBanner position="INLINE" />
        </ScrollView>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    // Bottom padding lớn để không bị MainTabBar (~70px absolute) che — tab bar
    // floating phía dưới, content cuối ScrollView cần buffer.
    // paddingBottom được ghi đè bằng useTabBarSpace() ở chỗ dùng.
    content: { paddingTop: spacing.lg },
    section: { marginBottom: spacing.lg },
    crList: { paddingHorizontal: spacing.lg, gap: spacing.md },
    crCard: {
        width: 260,
        flexDirection: 'row',
        gap: spacing.md,
        padding: 10,
        borderRadius: radius.md,
        backgroundColor: colors.surfaceContainer,
        borderWidth: 1,
        borderColor: colors.outlineVariant + '99',
    },
    crInfo: { flex: 1, minWidth: 0, justifyContent: 'space-between', paddingVertical: 2 },
    crTitle: { ...typography.bodySm, fontFamily: 'Inter_700Bold', color: colors.onSurface },
    crChapter: { marginTop: 2, ...typography.bodySm, fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    crMeta: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
    crContinue: { fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary },
    crPercent: { fontSize: 11, color: colors.onSurfaceVariant },
    rowHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.lg,
        marginBottom: spacing.md,
    },
    rowHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 16, color: colors.onSurface },
    rowLink: { ...typography.labelMd, fontSize: 12, color: colors.primary },
    badge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        backgroundColor: colors.surfaceContainerHigh,
    },
    badgeText: { fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.onSurfaceVariant, textTransform: 'uppercase' },
    seeAll: { alignSelf: 'flex-end', paddingHorizontal: spacing.lg, marginTop: -spacing.sm, marginBottom: spacing.lg },
    emptyManual: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.xl,
        textAlign: 'center',
        ...typography.bodySm,
        color: colors.onSurfaceVariant,
    },
    moreBtn: {
        alignSelf: 'center',
        marginBottom: spacing.lg,
        paddingHorizontal: spacing.xl,
        paddingVertical: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.surfaceContainerHigh,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    moreBtnText: { ...typography.labelMd, fontFamily: 'Inter_700Bold', color: colors.onSurface },
    seeAllText: { ...typography.labelMd, fontSize: 12, color: colors.primary },
    /* chip danh mục */
    chipScroll: { marginBottom: spacing.lg },
    chipRow: { paddingHorizontal: spacing.lg, gap: spacing.sm },
    chip: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.pill,
        backgroundColor: colors.surfaceContainerLow,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    chipActive: {
        backgroundColor: colors.onSurface,
        borderColor: colors.onSurface,
    },
    chipText: {
        ...typography.labelMd,
        color: colors.onSurfaceVariant,
    },
    chipTextActive: {
        color: colors.background,
        fontFamily: 'Inter_700Bold',
    },
});
