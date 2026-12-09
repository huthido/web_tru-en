import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    useWindowDimensions,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { StoriesApi } from '@/lib/api/stories.service';
import { fontSize, radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { RootNavigation } from '@/navigation/types';
import type { Story, StorySortBy } from '@/lib/api/types';
import { useCategories } from '@/lib/hooks/categories';
import { describeError } from '@/lib/error';
import { ErrorView } from '@/components/ui';
import { StoryCard } from '@/components/StoryCard';
import { AdBanner } from '@/components/AdBanner';
import { useTabBarSpace } from '@/components/MainTabBar';

// Khớp trang /truyen của web ("Danh sách truyện"): bộ lọc nâng cao + lưới + phân trang.
const PAGE_LIMIT = 20;

const STATUS_OPTIONS = [
    { value: '', label: 'Tất cả trạng thái' },
    { value: 'PUBLISHED', label: 'Đã xuất bản' },
    { value: 'ONGOING', label: 'Đang ra' },
    { value: 'COMPLETED', label: 'Hoàn thành' },
    { value: 'ARCHIVED', label: 'Lưu trữ' },
];

const SORT_OPTIONS: { value: StorySortBy; label: string }[] = [
    { value: 'newest', label: 'Mới nhất' },
    { value: 'popular', label: 'Phổ biến' },
    { value: 'viewCount', label: 'Lượt xem' },
    { value: 'rating', label: 'Đánh giá cao' },
];

const H_PAD = spacing.lg;
const GAP = spacing.md;

export const SearchScreen: React.FC = () => {
    const nav = useNavigation<RootNavigation>();
    const route = useRoute<any>();
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const tabBarSpace = useTabBarSpace();
    const { width } = useWindowDimensions();

    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState('');
    const [status, setStatus] = useState('');
    const [sortBy, setSortBy] = useState<StorySortBy>('newest');
    const [page, setPage] = useState(1);
    const routeSort = route.params?.sortBy as StorySortBy | undefined;
    const routeNonce = route.params?.nonce as number | undefined;
    const routeCategory = route.params?.category as string | undefined;
    useEffect(() => {
        if (routeCategory) setCategory(routeCategory);
    }, [routeCategory, routeNonce]);
    useEffect(() => {
        if (routeSort) setSortBy(routeSort);
    }, [routeSort, routeNonce]);
    const [showFilters, setShowFilters] = useState(false);

    // Web lọc ngay khi gõ; app debounce để đỡ gọi API liên tục.
    useEffect(() => {
        const t = setTimeout(() => setSearch(searchInput.trim()), 350);
        return () => clearTimeout(t);
    }, [searchInput]);

    // Đổi bộ lọc → về trang 1 (giống web).
    const filterKey = `${search}|${category}|${status}|${sortBy}`;
    const prevFilter = useRef(filterKey);
    if (prevFilter.current !== filterKey) {
        prevFilter.current = filterKey;
        if (page !== 1) setPage(1);
    }

    const categories = useCategories();

    const listQuery = useQuery({
        queryKey: ['stories-list', page, search, category, status, sortBy],
        queryFn: () =>
            StoriesApi.list({
                page,
                limit: PAGE_LIMIT,
                sortBy,
                search: search || undefined,
                categories: category ? [category] : undefined,
                status: status || undefined,
            }),
        staleTime: 30_000,
        placeholderData: (prev) => prev,
    });

    const stories: Story[] = listQuery.data?.data ?? [];
    const meta = listQuery.data?.meta;
    const total = meta?.total ?? 0;
    const totalPages = meta?.totalPages || 1;
    const hasActiveFilters = !!(search || category || status || sortBy !== 'newest');

    const resetFilters = () => {
        setSearchInput('');
        setSearch('');
        setCategory('');
        setStatus('');
        setSortBy('newest');
        setPage(1);
    };

    const cardWidth = (width - H_PAD * 2 - GAP) / 2;
    const isLoading = listQuery.isLoading;

    const pageNumbers: (number | 'gap')[] = [];
    for (let n = 1; n <= totalPages; n++) {
        if (totalPages <= 7 || n === 1 || n === totalPages || (n >= page - 2 && n <= page + 2)) {
            pageNumbers.push(n);
        } else if ((n === page - 3 && page > 4) || (n === page + 3 && page < totalPages - 3)) {
            pageNumbers.push('gap');
        }
    }

    const renderChips = <T extends string>(
        options: { value: T; label: string }[],
        current: T,
        onPick: (v: T) => void,
    ) => (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsContent}>
            {options.map((o) => {
                const selected = current === o.value;
                return (
                    <Pressable
                        key={o.value || 'all'}
                        style={[styles.chip, selected && styles.chipActive]}
                        onPress={() => onPick(o.value)}
                    >
                        <Text style={[styles.chipText, selected && styles.chipTextActive]}>{o.label}</Text>
                    </Pressable>
                );
            })}
        </ScrollView>
    );

    return (
        <ScrollView
            style={styles.screen}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
        >
            <AdBanner position="TOP" />

            {/* Page header */}
            <View style={styles.header}>
                <Text style={styles.h1}>Danh sách truyện</Text>
                <Text style={styles.subtitle}>
                    Khám phá hàng ngàn truyện đa dạng từ các tác giả trong nước và quốc tế
                </Text>
            </View>

            {/* Nút bật/tắt bộ lọc (mobile) */}
            <Pressable style={styles.toggleBtn} onPress={() => setShowFilters((v) => !v)}>
                <Text style={styles.toggleText}>{showFilters ? 'Ẩn bộ lọc' : 'Hiển thị bộ lọc'}</Text>
                <Ionicons
                    name={showFilters ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={colors.onSurfaceVariant}
                />
            </Pressable>

            {showFilters ? (
                <View style={styles.filterCard}>
                    <View style={styles.filterHead}>
                        <Text style={styles.filterTitle}>Bộ lọc nâng cao</Text>
                        {hasActiveFilters ? (
                            <Pressable hitSlop={8} onPress={resetFilters}>
                                <Text style={styles.resetText}>Xóa bộ lọc</Text>
                            </Pressable>
                        ) : null}
                    </View>

                    <Text style={styles.label}>Tìm kiếm</Text>
                    <TextInput
                        style={styles.input}
                        placeholder="Tên truyện, tác giả, tag..."
                        placeholderTextColor={colors.onSurfaceVariant}
                        value={searchInput}
                        onChangeText={setSearchInput}
                        returnKeyType="search"
                        autoCorrect={false}
                    />

                    <Text style={styles.label}>Thể loại</Text>
                    {renderChips(
                        [{ value: '', label: 'Tất cả' }, ...(categories.data ?? []).map((c) => ({ value: c.slug, label: c.name }))],
                        category,
                        setCategory,
                    )}

                    <Text style={styles.label}>Trạng thái</Text>
                    {renderChips(STATUS_OPTIONS, status, setStatus)}

                    <Text style={styles.label}>Sắp xếp theo</Text>
                    {renderChips(SORT_OPTIONS, sortBy, setSortBy)}
                </View>
            ) : null}

            {/* Results info */}
            {!isLoading && !listQuery.isError ? (
                <Text style={styles.resultInfo}>
                    Hiển thị <Text style={styles.resultStrong}>{total === 0 ? 0 : (page - 1) * PAGE_LIMIT + 1}</Text>
                    {' - '}
                    <Text style={styles.resultStrong}>{Math.min(page * PAGE_LIMIT, total)}</Text>
                    {' của '}
                    <Text style={styles.resultStrong}>{total}</Text> truyện
                </Text>
            ) : null}

            {/* Grid */}
            {isLoading ? (
                <ActivityIndicator color={colors.primary} style={styles.loading} />
            ) : listQuery.isError && stories.length === 0 ? (
                <ErrorView message={describeError(listQuery.error)} onRetry={() => listQuery.refetch()} />
            ) : stories.length === 0 ? (
                <View style={styles.empty}>
                    <Ionicons name="book-outline" size={48} color={colors.onSurfaceVariant} />
                    <Text style={styles.emptyTitle}>Không tìm thấy truyện</Text>
                    <Text style={styles.emptyText}>Thử thay đổi bộ lọc để tìm thêm truyện</Text>
                </View>
            ) : (
                <>
                    <View style={styles.grid}>
                        {stories.map((item) => (
                            <StoryCard
                                key={item.id}
                                data={item}
                                width={cardWidth}
                                onPress={() => nav.navigate('StoryDetail', { slug: item.slug })}
                            />
                        ))}
                    </View>

                    {totalPages > 1 ? (
                        <View style={styles.pager}>
                            <Text style={styles.pageInfo}>
                                Trang {page} / {totalPages}
                            </Text>
                            <View style={styles.pagerRow}>
                                <PageBtn label="Đầu" disabled={page === 1} onPress={() => setPage(1)} styles={styles} />
                                <PageBtn
                                    label="Trước"
                                    disabled={page === 1}
                                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                                    styles={styles}
                                />
                                {pageNumbers.map((n, i) =>
                                    n === 'gap' ? (
                                        <Text key={`gap-${i}`} style={styles.pageGap}>
                                            ...
                                        </Text>
                                    ) : (
                                        <PageBtn
                                            key={n}
                                            label={String(n)}
                                            active={n === page}
                                            onPress={() => setPage(n)}
                                            styles={styles}
                                        />
                                    ),
                                )}
                                <PageBtn
                                    label="Sau"
                                    disabled={page === totalPages}
                                    onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    styles={styles}
                                />
                                <PageBtn
                                    label="Cuối"
                                    disabled={page === totalPages}
                                    onPress={() => setPage(totalPages)}
                                    styles={styles}
                                />
                            </View>
                        </View>
                    ) : null}
                </>
            )}

            <AdBanner position="INLINE" />
        </ScrollView>
    );
};

function PageBtn({
    label,
    onPress,
    disabled,
    active,
    styles,
}: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    active?: boolean;
    styles: ReturnType<typeof makeStyles>;
}) {
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            style={[styles.pageBtn, active && styles.pageBtnActive, disabled && { opacity: 0.5 }]}
        >
            <Text style={[styles.pageBtnText, active && styles.pageBtnTextActive]}>{label}</Text>
        </Pressable>
    );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingTop: spacing.lg },
    header: { paddingHorizontal: H_PAD, marginBottom: spacing.lg },
    h1: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 28, lineHeight: 34, color: colors.onSurface, marginBottom: spacing.sm },
    subtitle: { ...typography.bodySm, fontSize: fontSize.md, color: colors.onSurfaceVariant },
    toggleBtn: {
        marginHorizontal: H_PAD,
        marginBottom: spacing.lg,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    toggleText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.onSurfaceVariant },
    filterCard: {
        marginHorizontal: H_PAD,
        marginBottom: spacing.lg,
        padding: spacing.lg,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
    },
    filterHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
    filterTitle: { fontFamily: 'BeVietnamPro_600SemiBold', fontSize: 18, color: colors.onSurface },
    resetText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.primary },
    label: {
        fontFamily: 'Inter_500Medium',
        fontSize: fontSize.sm,
        color: colors.onSurfaceVariant,
        marginTop: spacing.md,
        marginBottom: spacing.sm,
    },
    input: {
        height: 44,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
        color: colors.onSurface,
        fontSize: fontSize.md,
        fontFamily: 'Inter_400Regular',
    },
    chipsContent: { gap: spacing.sm },
    chip: {
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.pill,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: fontSize.sm, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
    chipTextActive: { color: colors.onPrimary, fontFamily: 'Inter_700Bold' },
    resultInfo: {
        paddingHorizontal: H_PAD,
        marginBottom: spacing.md,
        fontFamily: 'Inter_400Regular',
        fontSize: fontSize.sm,
        color: colors.onSurfaceVariant,
    },
    resultStrong: { fontFamily: 'Inter_500Medium', color: colors.onSurface },
    loading: { marginVertical: spacing.xxl },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: H_PAD, marginBottom: spacing.xl },
    empty: { alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: H_PAD, gap: spacing.sm },
    emptyTitle: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurface, marginTop: spacing.sm },
    emptyText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    pager: { alignItems: 'center', gap: spacing.md, paddingHorizontal: H_PAD, marginBottom: spacing.xl },
    pageInfo: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    pagerRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: spacing.sm },
    pageBtn: {
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
    },
    pageBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    pageBtnText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    pageBtnTextActive: { color: colors.onPrimary },
    pageGap: { fontSize: fontSize.sm, color: colors.onSurfaceVariant, paddingHorizontal: spacing.sm },
});
