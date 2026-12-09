import React, { useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { RootNavigation } from '@/navigation/types';
import {
    useClearHistory,
    useMyFollows,
    useMyLiked,
    useReadingHistory,
} from '@/lib/hooks/library';
import { describeError } from '@/lib/error';
import { EmptyView, ErrorView, Loading } from '@/components/ui';
import { StoryCover } from '@/components/StoryCover';
import { useWindowDimensions } from 'react-native';

type Tab = 'follows' | 'liked' | 'history';

function SegButton({
    label,
    active,
    onPress,
}: {
    label: string;
    active: boolean;
    onPress: () => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    return (
        <Pressable style={[styles.seg, active && styles.segActive]} onPress={onPress}>
            <Text style={[styles.segText, active && styles.segTextActive]}>{label}</Text>
        </Pressable>
    );
}

export const LibraryScreen: React.FC = () => {
    const nav = useNavigation<RootNavigation>();
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const [tab, setTab] = useState<Tab>('follows');

    const follows = useMyFollows();
    const liked = useMyLiked();
    const history = useReadingHistory();
    const { width: screenW } = useWindowDimensions();
    const gap = spacing.md;
    const cellW = Math.floor((screenW - spacing.lg * 2 - gap) / 2);
    const clearHistory = useClearHistory();

    const followItems = useMemo(
        () => follows.data?.pages.flatMap((p) => p.data) ?? [],
        [follows.data],
    );
    const likedItems = useMemo(
        () => liked.data?.pages.flatMap((p) => p.data) ?? [],
        [liked.data],
    );
    const historyItems = useMemo(
        () => history.data?.pages.flatMap((p) => p.data) ?? [],
        [history.data],
    );

    const confirmClear = () => {
        Alert.alert('Xoá lịch sử đọc', 'Toàn bộ lịch sử đọc sẽ bị xoá. Tiếp tục?', [
            { text: 'Huỷ', style: 'cancel' },
            { text: 'Xoá', style: 'destructive', onPress: () => clearHistory.mutate() },
        ]);
    };

    return (
        <View style={styles.screen}>
            <View style={styles.pageHead}>
                <Text style={styles.pageTitle}>Thư viện của tôi</Text>
                <Text style={styles.pageSub}>
                    Quản lý truyện đang theo dõi, đã thích và lịch sử đọc
                </Text>
            </View>
            <View style={styles.tabsBox}>
                <SegButton
                    label={`Đang theo dõi (${follows.data?.pages[0]?.meta.total ?? 0})`}
                    active={tab === 'follows'}
                    onPress={() => setTab('follows')}
                />
                <SegButton
                    label={`Đã thích (${liked.data?.pages[0]?.meta.total ?? 0})`}
                    active={tab === 'liked'}
                    onPress={() => setTab('liked')}
                />
                <SegButton
                    label={`Lịch sử đọc (${history.data?.pages[0]?.meta.total ?? 0})`}
                    active={tab === 'history'}
                    onPress={() => setTab('history')}
                />
            </View>

            {tab === 'follows' || tab === 'liked' ? (
                (() => {
                    const q = tab === 'follows' ? follows : liked;
                    const items = tab === 'follows' ? followItems : likedItems;
                    return (
                        <FlatList
                            key={tab}
                            data={items as any[]}
                            numColumns={2}
                            columnWrapperStyle={{ gap, paddingHorizontal: spacing.lg }}
                            keyExtractor={(item: any) => item.id}
                            renderItem={({ item }: { item: any }) =>
                                item.story ? (
                                    <Pressable
                                        style={{ width: cellW, marginBottom: spacing.lg }}
                                        onPress={() =>
                                            item.story?.slug &&
                                            nav.navigate('StoryDetail', { slug: item.story.slug })
                                        }
                                    >
                                        <StoryCover uri={item.story.coverImage} width={cellW} rounded={radius.md} />
                                        <Text style={styles.gridTitle} numberOfLines={2}>
                                            {item.story.title}
                                        </Text>
                                    </Pressable>
                                ) : null
                            }
                            onEndReachedThreshold={0.5}
                            onEndReached={() => {
                                if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage();
                            }}
                            ListEmptyComponent={
                                q.isLoading ? (
                                    <Loading />
                                ) : q.isError ? (
                                    <ErrorView message={describeError(q.error)} onRetry={() => q.refetch()} />
                                ) : tab === 'follows' ? (
                                    <EmptyView icon="bookmark-outline" message="Bạn chưa theo dõi truyện nào" />
                                ) : (
                                    <EmptyView icon="heart-outline" message="Bạn chưa thích truyện nào" />
                                )
                            }
                            ListFooterComponent={
                                q.isFetchingNextPage ? (
                                    <ActivityIndicator color={colors.primary} style={styles.footer} />
                                ) : null
                            }
                            contentContainerStyle={items.length === 0 ? styles.emptyContent : styles.listContent}
                        />
                    );
                })()
            ) : (
                <FlatList
                    data={historyItems}
                    keyExtractor={(item) => item.id}
                    ListHeaderComponent={
                        historyItems.length > 0 ? (
                            <Pressable style={styles.clearBtn} onPress={confirmClear}>
                                <Ionicons
                                    name="trash-outline"
                                    size={15}
                                    color={colors.danger}
                                />
                                <Text style={styles.clearText}>Xoá lịch sử</Text>
                            </Pressable>
                        ) : null
                    }
                    renderItem={({ item }) => {
                        const storySlug = item.story?.slug;
                        const chapterSlug = item.chapter?.slug;
                        if (!item.story || !item.chapter) return null;
                        const pct = Math.max(0, Math.min(100, Math.round(item.progress ?? 0)));
                        return (
                            <Pressable
                                style={styles.histCard}
                                onPress={() =>
                                    storySlug &&
                                    chapterSlug &&
                                    nav.navigate('Reader', { storySlug, chapterSlug })
                                }
                            >
                                {item.story.coverImage ? (
                                    <StoryCover
                                        uri={item.story.coverImage}
                                        width={84}
                                        rounded={radius.md}
                                    />
                                ) : null}
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={styles.histTitle} numberOfLines={2}>
                                        {item.story.title}
                                    </Text>
                                    <Text style={styles.histChapter}>{item.chapter.title}</Text>
                                    <View style={styles.histProgRow}>
                                        <Text style={styles.histMeta}>Tiến độ</Text>
                                        <Text style={styles.histMeta}>{pct}%</Text>
                                    </View>
                                    <View style={styles.histBarBg}>
                                        <View style={[styles.histBarFill, { width: `${pct}%` }]} />
                                    </View>
                                    <Text style={[styles.histMeta, { marginTop: spacing.sm }]}>
                                        {new Date(item.lastRead).toLocaleDateString('vi-VN')}
                                    </Text>
                                </View>
                            </Pressable>
                        );
                    }}
                    onEndReachedThreshold={0.5}
                    onEndReached={() => {
                        if (history.hasNextPage && !history.isFetchingNextPage) {
                            history.fetchNextPage();
                        }
                    }}
                    ListEmptyComponent={
                        history.isLoading ? (
                            <Loading />
                        ) : history.isError ? (
                            <ErrorView
                                message={describeError(history.error)}
                                onRetry={() => history.refetch()}
                            />
                        ) : (
                            <EmptyView icon="time-outline" message="Bạn chưa đọc truyện nào" />
                        )
                    }
                    ListFooterComponent={
                        history.isFetchingNextPage ? (
                            <ActivityIndicator color={colors.primary} style={styles.footer} />
                        ) : null
                    }
                    contentContainerStyle={
                        historyItems.length === 0 ? styles.emptyContent : styles.listContent
                    }
                />
            )}
        </View>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    pageHead: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, marginBottom: spacing.lg },
    pageTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 24, color: colors.onSurface, marginBottom: 6 },
    pageSub: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    tabsBox: {
        flexDirection: 'row',
        gap: spacing.xs,
        padding: 4,
        marginHorizontal: spacing.lg,
        marginBottom: spacing.lg,
        borderRadius: radius.md,
        backgroundColor: colors.surfaceContainer,
    },
    gridTitle: { marginTop: spacing.sm, fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurface },
    seg: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: spacing.sm,
        paddingHorizontal: 2,
        borderRadius: radius.md,
    },
    segActive: { backgroundColor: colors.primary },
    segText: { fontSize: 12, textAlign: 'center', fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
    segTextActive: { color: colors.onPrimary, fontFamily: 'Inter_700Bold' },
    // PaddingBottom 100 chừa MainTabBar floating.
    listContent: { paddingVertical: spacing.sm, paddingBottom: 100 },
    emptyContent: { flexGrow: 1 },
    footer: { marginVertical: spacing.lg },
    histCard: {
        flexDirection: 'row',
        gap: spacing.md,
        padding: spacing.md,
        marginHorizontal: spacing.lg,
        marginBottom: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.surfaceContainer,
    },
    histTitle: { fontFamily: 'BeVietnamPro_600SemiBold', fontSize: 16, color: colors.onSurface, marginBottom: 4 },
    histChapter: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant, marginBottom: spacing.sm },
    histProgRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
    histMeta: { fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.onSurfaceVariant },
    histBarBg: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceVariant, overflow: 'hidden' },
    histBarFill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
    clearBtn: {
        flexDirection: 'row',
        alignSelf: 'flex-end',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
    },
    clearText: { color: colors.error, fontSize: fontSize.sm, fontFamily: 'Inter_700Bold' },
});
