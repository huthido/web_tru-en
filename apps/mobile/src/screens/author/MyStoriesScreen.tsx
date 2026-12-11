import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import type { RootNavigation } from '@/navigation/types';
import { StoriesApi } from '@/lib/api/stories.service';
import { ApprovalsApi } from '@/lib/api/approvals.service';
import { MonetizationService } from '@/lib/api/monetization.service';
import { ErrorView, Loading } from '@/components/ui';
import { describeError } from '@/lib/error';
import { resolveImageUrl } from '@/lib/url';
import type { Story } from '@/lib/api/types';

const PAGE_SIZE = 10;

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
    { value: '', label: 'Tất cả' },
    { value: 'DRAFT', label: 'Bản nháp' },
    { value: 'ONGOING', label: 'Đang ra' },
    { value: 'COMPLETED', label: 'Đã hoàn thành' },
    { value: 'PUBLISHED', label: 'Đã xuất bản' },
    { value: 'ARCHIVED', label: 'Đã lưu trữ' },
];

type Tone = 'orange' | 'yellow' | 'blue' | 'green' | 'gray';
const TONES: Record<Tone, { bg: string; fg: string }> = {
    orange: { bg: 'rgba(249,115,22,0.18)', fg: '#c2410c' },
    yellow: { bg: 'rgba(234,179,8,0.20)', fg: '#a16207' },
    blue: { bg: 'rgba(59,130,246,0.18)', fg: '#1d4ed8' },
    green: { bg: 'rgba(34,197,94,0.20)', fg: '#15803d' },
    gray: { bg: 'rgba(120,120,120,0.18)', fg: '#6b7280' },
};

/** Cùng quy tắc nhãn trạng thái với web (bảng điều khiển tác giả). */
function statusOf(story: Story, pending: boolean): { text: string; tone: Tone } {
    if (pending) return { text: 'Đang chờ phê duyệt', tone: 'orange' };
    if (!story.isPublished) return { text: 'Nháp', tone: 'yellow' };
    if (story.status === 'ONGOING') return { text: 'Đang ra', tone: 'blue' };
    if (story.status === 'COMPLETED') return { text: 'Hoàn thành', tone: 'green' };
    if (story.status === 'ARCHIVED') return { text: 'Lưu trữ', tone: 'gray' };
    return { text: 'Xuất bản', tone: 'green' };
}

export const MyStoriesScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();
    const { user } = useAuth();
    const isAdmin = user?.role === 'ADMIN';

    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    useEffect(() => {
        const t = setTimeout(() => setDebouncedSearch(search), 400);
        return () => clearTimeout(t);
    }, [search]);
    const [status, setStatus] = useState('');
    const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

    const query = useQuery({
        queryKey: ['author', 'my-stories', { page, search: debouncedSearch, status }],
        queryFn: () =>
            StoriesApi.myList({
                page,
                limit: PAGE_SIZE,
                search: debouncedSearch || undefined,
                status: status || undefined,
            }),
        staleTime: 30_000,
        placeholderData: keepPreviousData,
    });

    const approvalsQ = useQuery({
        queryKey: ['author', 'my-approvals'],
        queryFn: () => ApprovalsApi.myRequests(1, 100),
        staleTime: 30_000,
    });
    const pendingStoryIds = useMemo(() => {
        const set = new Set<string>();
        for (const a of approvalsQ.data?.data ?? []) {
            if (a.type === 'STORY_PUBLISH' && a.status === 'PENDING' && a.storyId) set.add(a.storyId);
        }
        return set;
    }, [approvalsQ.data]);

    const eligibilityQ = useQuery({
        queryKey: ['monetization', 'eligibility', 'me'],
        queryFn: () => MonetizationService.getMyEligibility(),
        staleTime: 5 * 60 * 1000,
    });

    const invalidate = () => {
        qc.invalidateQueries({ queryKey: ['author', 'my-stories'] });
        qc.invalidateQueries({ queryKey: ['author', 'my-approvals'] });
    };

    const publish = useMutation({
        mutationFn: async (story: Story) => {
            if (isAdmin) {
                await StoriesApi.publish(story.id);
                return 'ADMIN' as const;
            }
            const req = await ApprovalsApi.createStoryRequest(
                story.id,
                'STORY_PUBLISH',
                `Yêu cầu xuất bản truyện: ${story.title}`,
            );
            return req?.status === 'APPROVED' ? ('AUTO' as const) : ('PENDING' as const);
        },
        onSuccess: (kind) => {
            invalidate();
            if (kind === 'ADMIN') Alert.alert('Thành công', 'Đã xuất bản truyện thành công');
            else if (kind === 'AUTO') Alert.alert('Thành công', 'Truyện đã được tự động duyệt và xuất bản 🎉');
            else Alert.alert('Thành công', 'Đã gửi yêu cầu xuất bản. Vui lòng đợi admin duyệt.');
        },
        onError: (err) => Alert.alert('Lỗi', describeError(err)),
    });

    const deleteStory = useMutation({
        mutationFn: (id: string) => StoriesApi.remove(id),
        onSuccess: () => {
            invalidate();
            Alert.alert('Thành công', 'Đã xóa truyện thành công');
        },
        onError: (err) => Alert.alert('Lỗi', 'Có lỗi xảy ra khi xóa truyện. ' + describeError(err)),
    });

    const onDelete = useCallback(
        (story: Story) => {
            Alert.alert(
                'Xác nhận xóa truyện',
                `Bạn có chắc chắn muốn xóa truyện "${story.title}"? Hành động này không thể hoàn tác.`,
                [
                    { text: 'Hủy', style: 'cancel' },
                    { text: 'Xóa', style: 'destructive', onPress: () => deleteStory.mutate(story.id) },
                ],
            );
        },
        [deleteStory],
    );

    const onPublish = useCallback(
        (story: Story) => {
            const hasChapters = (story._count?.chapters ?? 0) > 0;
            if (!isAdmin && !hasChapters) {
                Alert.alert('Lỗi', 'Truyện phải có ít nhất 1 chương trước khi gửi yêu cầu xuất bản');
                return;
            }
            publish.mutate(story);
        },
        [isAdmin, publish],
    );

    const goChapters = (s: Story) =>
        nav.navigate('ChapterList', { storyId: s.id, storySlug: s.slug, storyTitle: s.title });
    const goEdit = (s: Story) => nav.navigate('EditStory', { storyId: s.id });
    const goItems = (s: Story) => nav.navigate('StoryItems', { storyId: s.id, storyTitle: s.title });
    const goStats = (s: Story) => nav.navigate('StoryAnalytics', { storyId: s.id, storyTitle: s.title });
    const goCreateChapter = (s: Story) =>
        nav.navigate('CreateChapter', { storyId: s.id, storySlug: s.slug });

    const renderActions = (item: Story, compact: boolean) => {
        const chapterCount = item._count?.chapters ?? 0;
        const publishing = publish.isPending;
        return (
            <View style={styles.actionsCol}>
                <View style={styles.actionsRow}>
                    <Pressable style={styles.actionBtn} onPress={() => goChapters(item)}>
                        <Ionicons name="book-outline" size={16} color={colors.onSurfaceVariant} />
                        <Text style={styles.actionText}>{compact ? 'Quản lý chương' : 'Chương'}</Text>
                    </Pressable>
                    <Pressable style={styles.actionBtn} onPress={() => goEdit(item)}>
                        <Ionicons name="create-outline" size={16} color={colors.onSurfaceVariant} />
                        <Text style={styles.actionText}>{compact ? 'Chỉnh sửa' : 'Sửa'}</Text>
                    </Pressable>
                    <Pressable style={styles.actionBtn} onPress={() => goStats(item)}>
                        <Ionicons name="bar-chart-outline" size={16} color={colors.onSurfaceVariant} />
                        <Text style={styles.actionText}>{compact ? 'Thống kê' : 'Stats'}</Text>
                    </Pressable>
                    <Pressable style={styles.actionBtn} onPress={() => goItems(item)}>
                        <Ionicons name="cube-outline" size={16} color={colors.onSurfaceVariant} />
                        <Text style={styles.actionText}>Vật phẩm</Text>
                    </Pressable>
                </View>
                {!item.isPublished && chapterCount === 0 ? (
                    <Pressable style={styles.primaryBtn} onPress={() => goCreateChapter(item)}>
                        <Ionicons name="document-text-outline" size={16} color={colors.onPrimary} />
                        <Text style={styles.primaryText}>Thêm chương đầu tiên</Text>
                    </Pressable>
                ) : null}
                {!item.isPublished && chapterCount > 0 ? (
                    <Pressable
                        style={[styles.primaryBtn, publishing && { opacity: 0.5 }]}
                        onPress={() => onPublish(item)}
                        disabled={publishing}
                    >
                        <Ionicons name="send" size={14} color={colors.onPrimary} />
                        <Text style={styles.primaryText}>
                            {publishing ? 'Đang xử lý...' : isAdmin ? 'Xuất bản' : 'Gửi duyệt'}
                        </Text>
                    </Pressable>
                ) : null}
                <Pressable
                    style={[styles.dangerBtn, deleteStory.isPending && { opacity: 0.5 }]}
                    onPress={() => onDelete(item)}
                    disabled={deleteStory.isPending}
                >
                    <Ionicons name="trash-outline" size={14} color={colors.error} />
                    <Text style={styles.dangerText}>{deleteStory.isPending ? 'Đang xóa...' : 'Xóa'}</Text>
                </Pressable>
            </View>
        );
    };

    const renderItem = useCallback(
        ({ item }: { item: Story }) => {
            const st = statusOf(item, pendingStoryIds.has(item.id));
            const tone = TONES[st.tone];
            const cover = resolveImageUrl(item.coverImage);
            const badge = (
                <View style={[styles.badge, { backgroundColor: tone.bg }]}>
                    <Text style={[styles.badgeText, { color: tone.fg }]}>{st.text}</Text>
                </View>
            );
            const chapterCount = item._count?.chapters ?? 0;

            if (viewMode === 'list') {
                return (
                    <View style={styles.card}>
                        <View style={styles.listRow}>
                            <View style={styles.listCover}>
                                {cover ? (
                                    <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" />
                                ) : (
                                    <Ionicons name="book-outline" size={32} color={colors.onSurfaceVariant} />
                                )}
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <View style={styles.titleRow}>
                                    <Text numberOfLines={2} style={[styles.title, { flex: 1 }]}>
                                        {item.title}
                                    </Text>
                                    {badge}
                                </View>
                                <Text numberOfLines={2} style={styles.desc}>
                                    {item.description || 'Chưa có mô tả'}
                                </Text>
                                <View style={styles.statsRow}>
                                    <Ionicons name="eye-outline" size={14} color={colors.onSurfaceVariant} />
                                    <Text style={styles.stat}>{item.viewCount.toLocaleString('vi-VN')}</Text>
                                    <Text style={styles.stat}>•</Text>
                                    <Ionicons name="star-outline" size={14} color={colors.onSurfaceVariant} />
                                    <Text style={styles.stat}>
                                        {(item.rating ?? 0).toFixed(1)} ({item.ratingCount ?? 0})
                                    </Text>
                                    <Text style={styles.stat}>•</Text>
                                    <Ionicons name="book-outline" size={14} color={colors.onSurfaceVariant} />
                                    <Text style={styles.stat}>{chapterCount} chương</Text>
                                </View>
                            </View>
                        </View>
                        {renderActions(item, true)}
                    </View>
                );
            }

            return (
                <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
                    <View style={styles.gridCover}>
                        {cover ? (
                            <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" />
                        ) : (
                            <Ionicons name="book-outline" size={48} color={colors.onSurfaceVariant} />
                        )}
                        <View style={styles.gridBadge}>{badge}</View>
                    </View>
                    <View style={{ padding: spacing.md, gap: spacing.xs }}>
                        <Text numberOfLines={1} style={styles.title}>
                            {item.title}
                        </Text>
                        <Text numberOfLines={1} style={styles.desc}>
                            {item.description || 'Chưa có mô tả'}
                        </Text>
                        <View style={styles.statsRow}>
                            <Ionicons name="eye-outline" size={14} color={colors.onSurfaceVariant} />
                            <Text style={styles.stat}>{item.viewCount.toLocaleString('vi-VN')}</Text>
                            <Ionicons name="star-outline" size={14} color={colors.onSurfaceVariant} />
                            <Text style={styles.stat}>{(item.rating ?? 0).toFixed(1)}</Text>
                            <Ionicons name="book-outline" size={14} color={colors.onSurfaceVariant} />
                            <Text style={styles.stat}>{chapterCount}</Text>
                        </View>
                        {renderActions(item, false)}
                    </View>
                </View>
            );
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [styles, colors, viewMode, pendingStoryIds, isAdmin, publish.isPending, deleteStory.isPending, onDelete, onPublish],
    );

    if (query.isLoading && !query.data) return <Loading />;
    if (query.isError && !query.data)
        return <ErrorView onRetry={() => query.refetch()} message="Có lỗi xảy ra khi tải danh sách truyện" />;

    const stories = query.data?.data ?? [];
    const meta = query.data?.meta;
    const total = meta?.total ?? 0;
    const totalPages = meta?.totalPages ?? 1;
    const filtering = !!search || !!status;

    const ev = eligibilityQ.data;
    const banner = (() => {
        if (!ev || ev.eligible) return null;
        const hints: string[] = [];
        const rv = Math.max(0, ev.progress.totalViews.required - ev.progress.totalViews.current);
        const rf = Math.max(0, ev.progress.followers.required - ev.progress.followers.current);
        if (rv > 0) hints.push(`thêm ${rv.toLocaleString('vi-VN')} lượt xem`);
        if (rf > 0) hints.push(`thêm ${rf} followers`);
        if (!ev.criteria.accountOk) hints.push('xử lý báo cáo vi phạm tài khoản');
        if (!ev.criteria.contentOk) hints.push('xử lý báo cáo vi phạm nội dung');
        return (
            <View style={styles.banner}>
                <View style={styles.bannerIcon}>
                    <Ionicons name="lock-closed" size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                    <Text style={styles.bannerTitle}>Mở khoá kiếm tiền từ quảng cáo</Text>
                    <Text style={styles.bannerDesc}>
                        Cần {hints.length > 0 ? hints.join(', ') : 'đủ 4 điều kiện'} để nhận yêu từ quảng cáo trong truyện
                        và gắn tick xanh ✓.
                    </Text>
                    <Pressable style={styles.bannerBtn} onPress={() => nav.navigate('Eligibility')}>
                        <Text style={styles.bannerBtnText}>Xem tiến độ</Text>
                        <Ionicons name="arrow-forward" size={16} color={colors.onPrimary} />
                    </Pressable>
                </View>
            </View>
        );
    })();

    const header = (
        <View style={{ gap: spacing.lg }}>
            {/* Header */}
            <View style={styles.headerCard}>
                <Text style={styles.h1}>Quản lý truyện của tôi</Text>
                <Text style={styles.sub}>Tổng số: {total} truyện</Text>
                <Pressable style={styles.createBtn} onPress={() => nav.navigate('CreateStory')}>
                    <Ionicons name="add" size={20} color={colors.onPrimary} />
                    <Text style={styles.createText}>Tạo truyện mới</Text>
                </Pressable>
                <Pressable style={styles.earnBtn} onPress={() => nav.navigate('Earnings')}>
                    <Text style={styles.createText}>Kiếm tiền</Text>
                </Pressable>
            </View>

            {/* Stats */}
            <View style={styles.statGrid}>
                <StatBox styles={styles} colors={colors} icon="book-outline" label="Tổng truyện" value={String(total)} />
                <StatBox
                    styles={styles}
                    colors={colors}
                    icon="send-outline"
                    label="Đã xuất bản"
                    value={String(stories.filter((s) => s.isPublished).length)}
                />
                <StatBox
                    styles={styles}
                    colors={colors}
                    icon="eye-outline"
                    label="Lượt xem"
                    value={stories.reduce((sum, s) => sum + (s.viewCount ?? 0), 0).toLocaleString('vi-VN')}
                />
                <StatBox
                    styles={styles}
                    colors={colors}
                    icon="star-outline"
                    label="Đánh giá TB"
                    value={
                        stories.length > 0
                            ? (stories.reduce((sum, s) => sum + (s.rating ?? 0), 0) / stories.length).toFixed(1)
                            : '0.0'
                    }
                />
            </View>

            {/* Filters */}
            <View style={styles.filterCard}>
                <Text style={styles.fieldLabel}>Tìm kiếm</Text>
                <TextInput
                    value={search}
                    onChangeText={(v) => {
                        setSearch(v);
                        setPage(1);
                    }}
                    placeholder="Tìm theo tiêu đề, mô tả..."
                    placeholderTextColor={colors.onSurfaceVariant}
                    style={styles.input}
                />
                <Text style={styles.fieldLabel}>Trạng thái</Text>
                <View style={styles.chipRow}>
                    {STATUS_FILTERS.map((f) => {
                        const active = status === f.value;
                        return (
                            <Pressable
                                key={f.value || 'all'}
                                style={[styles.chip, active && styles.chipActive]}
                                onPress={() => {
                                    setStatus(f.value);
                                    setPage(1);
                                }}
                            >
                                <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
                            </Pressable>
                        );
                    })}
                </View>
                <Text style={styles.fieldLabel}>Hiển thị</Text>
                <View style={styles.toggleWrap}>
                    <Pressable
                        style={[styles.toggleBtn, viewMode === 'grid' && styles.toggleBtnActive]}
                        onPress={() => setViewMode('grid')}
                    >
                        <Ionicons
                            name="grid-outline"
                            size={20}
                            color={viewMode === 'grid' ? colors.onPrimary : colors.onSurfaceVariant}
                        />
                    </Pressable>
                    <Pressable
                        style={[styles.toggleBtn, viewMode === 'list' && styles.toggleBtnActive]}
                        onPress={() => setViewMode('list')}
                    >
                        <Ionicons
                            name="list"
                            size={20}
                            color={viewMode === 'list' ? colors.onPrimary : colors.onSurfaceVariant}
                        />
                    </Pressable>
                </View>
            </View>
        </View>
    );

    const empty = filtering ? (
        <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>Không có truyện nào khớp bộ lọc</Text>
            <Pressable
                style={styles.clearBtn}
                onPress={() => {
                    setSearch('');
                    setStatus('');
                    setPage(1);
                }}
            >
                <Text style={styles.clearText}>Xoá bộ lọc</Text>
            </Pressable>
        </View>
    ) : (
        <View style={styles.onboard}>
            <Text style={styles.onboardTitle}>Đăng truyện đầu tiên chỉ mất 3 bước</Text>
            <Text style={styles.onboardSub}>
                Bạn chưa có truyện nào. Làm theo thứ tự dưới đây, mỗi bước chỉ vài phút.
            </Text>
            {[
                { icon: 'book-outline', title: 'Tạo truyện', desc: 'Đặt tên, chọn thể loại, thêm ảnh bìa và mô tả ngắn.' },
                {
                    icon: 'document-text-outline',
                    title: 'Viết chương đầu tiên',
                    desc: 'Mỗi chương tối thiểu 100 ký tự. Có thể lưu nháp và viết tiếp sau.',
                },
                {
                    icon: 'send-outline',
                    title: 'Gửi duyệt',
                    desc: 'Bấm "Gửi duyệt" ở Kênh tác giả. Admin duyệt xong truyện hiển thị công khai.',
                },
            ].map((s, i) => (
                <View key={s.title} style={styles.step}>
                    <View style={styles.stepIcon}>
                        <Ionicons name={s.icon as any} size={20} color={colors.primary} />
                        <View style={styles.stepNum}>
                            <Text style={styles.stepNumText}>{i + 1}</Text>
                        </View>
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.stepTitle}>{s.title}</Text>
                        <Text style={styles.stepDesc}>{s.desc}</Text>
                    </View>
                </View>
            ))}
            <Pressable style={styles.createBtn} onPress={() => nav.navigate('CreateStory')}>
                <Text style={styles.createText}>Bắt đầu: Tạo truyện</Text>
                <Ionicons name="arrow-forward" size={18} color={colors.onPrimary} />
            </Pressable>
        </View>
    );

    const footer = (
        <View style={{ gap: spacing.lg }}>
            {totalPages > 1 ? (
                <View style={styles.pager}>
                    <Pressable
                        style={[styles.pagerBtn, page === 1 && { opacity: 0.5 }]}
                        disabled={page === 1}
                        onPress={() => setPage(page - 1)}
                    >
                        <Text style={styles.pagerText}>Trước</Text>
                    </Pressable>
                    <Text style={styles.pagerInfo}>
                        Trang {page} / {totalPages}
                    </Text>
                    <Pressable
                        style={[styles.pagerBtn, page >= totalPages && { opacity: 0.5 }]}
                        disabled={page >= totalPages}
                        onPress={() => setPage(page + 1)}
                    >
                        <Text style={styles.pagerText}>Sau</Text>
                    </Pressable>
                </View>
            ) : null}
            {query.isFetching && query.data ? <ActivityIndicator color={colors.primary} /> : null}
            {/* Trên mobile web banner kiếm tiền nằm cuối trang. */}
            {banner}
        </View>
    );

    return (
        <View style={styles.screen}>
            <FlatList
                data={stories}
                renderItem={renderItem}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.list}
                keyboardShouldPersistTaps="handled"
                refreshControl={
                    <RefreshControl
                        refreshing={query.isRefetching}
                        onRefresh={() => {
                            query.refetch();
                            approvalsQ.refetch();
                        }}
                        tintColor={colors.primary}
                    />
                }
                ListHeaderComponent={header}
                ListEmptyComponent={empty}
                ListFooterComponent={footer}
            />
        </View>
    );
};

function StatBox({
    styles,
    colors,
    icon,
    label,
    value,
}: {
    styles: ReturnType<typeof makeStyles>;
    colors: ThemeColors;
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    value: string;
}) {
    return (
        <View style={styles.statBox}>
            <View style={styles.statIcon}>
                <Ionicons name={icon} size={20} color={colors.onSurfaceVariant} />
            </View>
            <View style={{ flex: 1 }}>
                <Text style={styles.statLabel}>{label}</Text>
                <Text style={styles.statValue}>{value}</Text>
            </View>
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        list: { padding: spacing.lg, gap: spacing.lg, flexGrow: 1 },
        headerCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.lg,
            padding: spacing.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: spacing.sm,
        },
        h1: { fontSize: fontSize.xxl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        sub: { fontSize: fontSize.md, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        createBtn: {
            marginTop: spacing.sm,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingVertical: spacing.md,
            paddingHorizontal: spacing.xl,
        },
        earnBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.tertiary,
            borderRadius: radius.md,
            paddingVertical: spacing.md,
            paddingHorizontal: spacing.xl,
        },
        createText: { color: colors.onPrimary, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
        statBox: {
            flexBasis: '47%',
            flexGrow: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        statIcon: {
            width: 40,
            height: 40,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainerHigh,
            alignItems: 'center',
            justifyContent: 'center',
        },
        statLabel: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        statValue: { fontSize: fontSize.xl, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        filterCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.lg,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: spacing.sm,
        },
        fieldLabel: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
        input: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
            color: colors.onSurface,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            fontSize: fontSize.md,
            fontFamily: 'Inter_400Regular',
        },
        chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
        chip: {
            borderRadius: radius.pill,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            paddingHorizontal: spacing.md,
            paddingVertical: 6,
            backgroundColor: colors.surfaceContainer,
        },
        chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
        chipText: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
        chipTextActive: { color: colors.onPrimary },
        toggleWrap: {
            flexDirection: 'row',
            alignSelf: 'flex-start',
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            overflow: 'hidden',
        },
        toggleBtn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: colors.surfaceContainer },
        toggleBtnActive: { backgroundColor: colors.primary },
        card: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.md,
            gap: spacing.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        gridCover: {
            height: 224,
            backgroundColor: colors.surfaceContainerHigh,
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
        },
        gridBadge: { position: 'absolute', top: spacing.sm, right: spacing.sm },
        listRow: { flexDirection: 'row', gap: spacing.md },
        listCover: {
            width: 96,
            height: 128,
            borderRadius: radius.md,
            overflow: 'hidden',
            backgroundColor: colors.surfaceContainerHigh,
            alignItems: 'center',
            justifyContent: 'center',
        },
        titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
        title: { fontSize: fontSize.md, fontFamily: 'BeVietnamPro_600SemiBold', color: colors.onSurface },
        desc: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 2 },
        statsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: spacing.xs },
        stat: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginRight: spacing.xs },
        badge: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.sm / 2 },
        badgeText: { fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
        actionsCol: { gap: spacing.sm, marginTop: spacing.xs },
        actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        actionBtn: {
            flexGrow: 1,
            flexBasis: 0,
            minWidth: 90,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            paddingVertical: spacing.sm,
            paddingHorizontal: spacing.sm,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainerHigh,
        },
        actionText: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
        primaryBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            paddingVertical: spacing.sm,
            borderRadius: radius.md,
            backgroundColor: colors.primary,
        },
        primaryText: { color: colors.onPrimary, fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
        dangerBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            paddingVertical: spacing.sm,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
            borderWidth: 1,
            borderColor: colors.error,
        },
        dangerText: { color: colors.error, fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
        pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
        pagerBtn: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
        },
        pagerText: { color: colors.onSurfaceVariant, fontSize: fontSize.md, fontFamily: 'Inter_400Regular' },
        pagerInfo: { color: colors.onSurfaceVariant, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        emptyBox: {
            alignItems: 'center',
            gap: spacing.md,
            paddingVertical: spacing.xxl,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
        },
        emptyText: { color: colors.onSurfaceVariant, fontSize: fontSize.md, fontFamily: 'Inter_400Regular' },
        clearBtn: {
            backgroundColor: colors.surfaceContainerHigh,
            borderRadius: radius.md,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.md,
        },
        clearText: { color: colors.onSurface, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        onboard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            padding: spacing.xl,
            gap: spacing.md,
        },
        onboardTitle: { fontSize: fontSize.xl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        onboardSub: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        step: {
            flexDirection: 'row',
            gap: spacing.md,
            padding: spacing.md,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainerHigh,
        },
        stepIcon: {
            width: 40,
            height: 40,
            borderRadius: radius.md,
            backgroundColor: colors.primaryContainer,
            alignItems: 'center',
            justifyContent: 'center',
        },
        stepNum: {
            position: 'absolute',
            top: -6,
            left: -6,
            width: 20,
            height: 20,
            borderRadius: 10,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
        },
        stepNumText: { color: colors.onPrimary, fontSize: 11, fontFamily: 'Inter_700Bold' },
        stepTitle: { fontSize: fontSize.sm, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        stepDesc: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 2 },
        banner: {
            flexDirection: 'row',
            gap: spacing.md,
            padding: spacing.lg,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors.primary,
            backgroundColor: colors.primaryContainer,
        },
        bannerIcon: {
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: colors.surfaceContainerHigh,
            alignItems: 'center',
            justifyContent: 'center',
        },
        bannerTitle: { fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        bannerDesc: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 4 },
        bannerBtn: {
            marginTop: spacing.md,
            alignSelf: 'flex-start',
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.sm + 2,
        },
        bannerBtnText: { color: colors.onPrimary, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
    });
