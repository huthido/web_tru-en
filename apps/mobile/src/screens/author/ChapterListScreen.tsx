import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Modal,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import { ChaptersApi } from '@/lib/api/chapters.service';
import { StoriesApi } from '@/lib/api/stories.service';
import { ApprovalsApi } from '@/lib/api/approvals.service';
import { TtsApi } from '@/lib/api/tts.service';
import { ErrorView, Loading } from '@/components/ui';
import { describeError } from '@/lib/error';
import type { RootNavigation, RootStackParamList } from '@/navigation/types';
import type { Chapter } from '@/lib/api/types';

type R = RouteProp<RootStackParamList, 'ChapterList'>;

const PAGE_SIZE = 10;

type SortKey = 'order-asc' | 'order-desc' | 'title-asc' | 'title-desc' | 'created-desc' | 'created-asc';
const SORTS: Array<{ value: SortKey; label: string }> = [
    { value: 'order-asc', label: 'Thứ tự: Tăng dần' },
    { value: 'order-desc', label: 'Thứ tự: Giảm dần' },
    { value: 'title-asc', label: 'Tên: A-Z' },
    { value: 'title-desc', label: 'Tên: Z-A' },
    { value: 'created-desc', label: 'Mới nhất' },
    { value: 'created-asc', label: 'Cũ nhất' },
];
type StatusKey = 'all' | 'published' | 'draft';
const STATUSES: Array<{ value: StatusKey; label: string }> = [
    { value: 'all', label: 'Tất cả' },
    { value: 'published', label: 'Đã xuất bản' },
    { value: 'draft', label: 'Bản nháp' },
];

const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtCoins = (n: number) => n.toLocaleString('vi-VN');

export const ChapterListScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const route = useRoute<R>();
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();
    const { user } = useAuth();
    const { storyId, storySlug, storyTitle } = route.params;
    const isAdmin = user?.role === 'ADMIN';

    const [search, setSearch] = useState('');
    const [sortBy, setSortBy] = useState<SortKey>('order-asc');
    const [statusFilter, setStatusFilter] = useState<StatusKey>('all');
    const [page, setPage] = useState(1);
    const [ttsOverrides, setTtsOverrides] = useState<Record<string, string>>({});
    const [ttsRequesting, setTtsRequesting] = useState<Record<string, boolean>>({});
    const [bulkTtsRequesting, setBulkTtsRequesting] = useState(false);
    const [subscribeModal, setSubscribeModal] = useState<{ next?: () => void } | null>(null);
    const [subscribing, setSubscribing] = useState<number | null>(null);

    const storyQ = useQuery({
        queryKey: ['author', 'story-meta', storySlug],
        queryFn: () => StoriesApi.getBySlug(storySlug),
    });
    const story = storyQ.data;
    const isStoryOwner = !!user && (user.id === story?.authorId || isAdmin);

    const q = useQuery({
        queryKey: ['author', 'chapters', storySlug],
        queryFn: () => ChaptersApi.list(storySlug),
    });

    const approvalsQ = useQuery({
        queryKey: ['author', 'my-approvals'],
        queryFn: () => ApprovalsApi.myRequests(1, 100),
        staleTime: 30_000,
    });
    const storyApproval = useMemo(
        () =>
            (approvalsQ.data?.data ?? []).find(
                (a) => a.storyId === story?.id && a.type === 'STORY_PUBLISH',
            ),
        [approvalsQ.data, story?.id],
    );

    const subQ = useQuery({
        queryKey: ['tts', 'subscription'],
        queryFn: () => TtsApi.getSubscription(),
        enabled: isStoryOwner,
        staleTime: 60_000,
    });
    const sub = subQ.data;
    const needsSubscription = !!sub?.required && !sub.active;

    const allChapters: Chapter[] = q.data ?? [];

    const anyTtsInProgress = allChapters.some((ch) => {
        const s = ttsOverrides[ch.id] ?? ch.ttsAudioStatus ?? null;
        return s === 'PENDING' || s === 'PROCESSING';
    });
    // Đang có chương sinh audio → làm mới danh sách mỗi 20s (giống web).
    useEffect(() => {
        if (!anyTtsInProgress) return;
        const t = setInterval(() => {
            setTtsOverrides({});
            qc.invalidateQueries({ queryKey: ['author', 'chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['story', storySlug] });
        }, 20_000);
        return () => clearInterval(t);
    }, [anyTtsInProgress, storySlug, qc]);

    const ttsStatusOf = (ch: Chapter): string | null => ttsOverrides[ch.id] ?? ch.ttsAudioStatus ?? null;
    const canTts = (ch: Chapter) => isStoryOwner && ch.isPublished && !ch.audioUrl;

    const invalidate = () => qc.invalidateQueries({ queryKey: ['author', 'chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['chapters', storySlug] });
                qc.invalidateQueries({ queryKey: ['story', storySlug] });

    const publishMut = useMutation({
        mutationFn: (id: string) => ChaptersApi.publish(storySlug, id),
        onSuccess: () => {
            invalidate();
            Alert.alert('Thành công', 'Xuất bản chương thành công');
        },
        onError: (err) => Alert.alert('Lỗi', describeError(err) || 'Có lỗi xảy ra khi xuất bản chương'),
    });
    const unpublishMut = useMutation({
        mutationFn: (id: string) => ChaptersApi.unpublish(storySlug, id),
        onSuccess: () => {
            invalidate();
            Alert.alert('Thành công', 'Thu hồi chương thành công');
        },
        onError: (err) => Alert.alert('Lỗi', describeError(err) || 'Có lỗi xảy ra khi thu hồi chương'),
    });
    const deleteMut = useMutation({
        mutationFn: (id: string) => ChaptersApi.remove(storySlug, id),
        onSuccess: invalidate,
        onError: (err) => Alert.alert('Lỗi', describeError(err)),
    });
    const publishAllMut = useMutation({
        mutationFn: () => ChaptersApi.publishAll(storySlug),
        onSuccess: (data) => {
            invalidate();
            Alert.alert('Thành công', data?.message || `Đã xuất bản ${data?.published ?? draftCount} chương`);
        },
        onError: (err) => Alert.alert('Lỗi', describeError(err) || 'Có lỗi xảy ra khi xuất bản hàng loạt'),
    });

    const draftCount = allChapters.filter((c) => !c.isPublished).length;
    const canPublishAll = draftCount > 0 && (!!story?.isPublished || isAdmin);

    const onPublishAll = () => {
        if (!canPublishAll) {
            Alert.alert('Chưa thể xuất bản', 'Truyện chưa được duyệt — chương sẽ tự đăng khi truyện được duyệt');
            return;
        }
        Alert.alert(
            'Xuất bản tất cả',
            `Xuất bản ngay ${draftCount} chương chưa xuất bản?\nLịch hẹn giờ (nếu có) của các chương này sẽ bị bỏ; follower nhận 1 thông báo cho chương mới nhất.`,
            [
                { text: 'Hủy', style: 'cancel' },
                { text: 'Xuất bản', onPress: () => publishAllMut.mutate() },
            ],
        );
    };

    const onDelete = (ch: Chapter) => {
        Alert.alert(
            'Xác nhận xóa chương',
            `Bạn có chắc chắn muốn xóa chương "${ch.title}"? Hành động này không thể hoàn tác.`,
            [
                { text: 'Hủy', style: 'cancel' },
                { text: 'Xóa', style: 'destructive', onPress: () => deleteMut.mutate(ch.id) },
            ],
        );
    };

    // --- Giọng đọc AI ---
    const runTts = async (ch: Chapter) => {
        setTtsRequesting((m) => ({ ...m, [ch.id]: true }));
        try {
            const res = await TtsApi.request(ch.id);
            setTtsOverrides((m) => ({ ...m, [ch.id]: res.status || 'PENDING' }));
            Alert.alert(
                'Thành công',
                ttsStatusOf(ch) === 'READY'
                    ? 'Đã xếp hàng tạo lại audio bằng giọng hiện tại'
                    : 'Đã xếp hàng tạo giọng đọc AI — vài phút nữa audio sẽ sẵn sàng',
            );
        } catch (err: any) {
            if (err?.response?.status === 403) subQ.refetch();
            Alert.alert('Lỗi', describeError(err) || 'Không tạo được giọng đọc AI, thử lại sau');
        } finally {
            setTtsRequesting((m) => ({ ...m, [ch.id]: false }));
        }
    };
    const handleTts = (ch: Chapter) => {
        if (needsSubscription) {
            setSubscribeModal({ next: () => void runTts(ch) });
            return;
        }
        void runTts(ch);
    };

    const confirmBulkTts = async () => {
        setBulkTtsRequesting(true);
        try {
            const res = await TtsApi.requestStory(storySlug);
            setTtsOverrides({});
            invalidate();
            Alert.alert(
                'Thành công',
                res.queued === 0
                    ? 'Không có chương nào cần tạo (đã có audio hoặc đang tạo)'
                    : `Đã xếp hàng ${res.queued} chương — hệ thống tạo lần lượt, mỗi chương vài phút`,
            );
        } catch (err: any) {
            if (err?.response?.status === 403) subQ.refetch();
            Alert.alert('Lỗi', describeError(err) || 'Không xếp hàng được, thử lại sau');
        } finally {
            setBulkTtsRequesting(false);
        }
    };
    const askBulkTts = () => {
        const open = () =>
            Alert.alert(
                'Tạo giọng đọc AI cho cả truyện',
                'Hệ thống sẽ xếp hàng tạo audio AI cho MỌI chương miễn phí đã xuất bản chưa có audio (chương đã có audio AI hoặc audio tác giả sẽ được giữ nguyên). Audio tạo lần lượt từng chương, mỗi chương mất vài phút — truyện dài có thể chạy nền nhiều giờ, bạn không cần giữ trang này mở.',
                [
                    { text: 'Hủy', style: 'cancel' },
                    { text: 'Bắt đầu tạo', onPress: () => void confirmBulkTts() },
                ],
            );
        if (needsSubscription) {
            setSubscribeModal({ next: open });
            return;
        }
        open();
    };

    const doSubscribe = async (months: number) => {
        setSubscribing(months);
        try {
            const info = await TtsApi.subscribe(months);
            await subQ.refetch();
            Alert.alert(
                'Thành công',
                info.expiresAt
                    ? `Đã đăng ký gói giọng đọc AI — còn hạn đến ${fmtDate(info.expiresAt)}`
                    : 'Đã đăng ký gói giọng đọc AI',
            );
            const next = subscribeModal?.next;
            setSubscribeModal(null);
            next?.();
        } catch (err) {
            Alert.alert('Lỗi', describeError(err) || 'Không mua được gói, thử lại sau');
        } finally {
            setSubscribing(null);
        }
    };

    // --- Lọc / sắp xếp / phân trang ---
    const filtered = useMemo(() => {
        let list = [...allChapters];
        const s = search.trim().toLowerCase();
        if (s) list = list.filter((c) => c.title.toLowerCase().includes(s));
        if (statusFilter === 'published') list = list.filter((c) => c.isPublished);
        else if (statusFilter === 'draft') list = list.filter((c) => !c.isPublished);
        list.sort((a, b) => {
            switch (sortBy) {
                case 'order-asc':
                    return (a.order || 0) - (b.order || 0);
                case 'order-desc':
                    return (b.order || 0) - (a.order || 0);
                case 'title-asc':
                    return a.title.localeCompare(b.title);
                case 'title-desc':
                    return b.title.localeCompare(a.title);
                case 'created-asc':
                    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
                case 'created-desc':
                    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                default:
                    return 0;
            }
        });
        return list;
    }, [allChapters, search, sortBy, statusFilter]);

    const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
    useEffect(() => {
        if (totalPages > 0 && page > totalPages) setPage(totalPages);
    }, [totalPages, page]);
    const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    const renderItem = ({ item }: { item: Chapter }) => {
        const s = ttsStatusOf(item);
        const busy = s === 'PENDING' || s === 'PROCESSING';
        const requesting = !!ttsRequesting[item.id];
        return (
            <View style={styles.item}>
                <View style={styles.titleLine}>
                    <View style={styles.orderBadge}>
                        <Text style={styles.orderText}>{item.order || 0}</Text>
                    </View>
                    <Text numberOfLines={1} style={styles.chTitle}>
                        {item.title}
                    </Text>
                </View>
                <View style={styles.badgeLine}>
                    <View
                        style={[
                            styles.badge,
                            { backgroundColor: item.isPublished ? 'rgba(34,197,94,0.20)' : 'rgba(234,179,8,0.20)' },
                        ]}
                    >
                        <Text style={[styles.badgeText, { color: item.isPublished ? '#15803d' : '#a16207' }]}>
                            {item.isPublished ? 'Đã xuất bản' : 'Bản nháp'}
                        </Text>
                    </View>
                    {s === 'READY' ? (
                        <View style={[styles.badge, { backgroundColor: 'rgba(168,85,247,0.20)' }]}>
                            <Text style={[styles.badgeText, { color: '#7e22ce' }]}>🔊 AI</Text>
                        </View>
                    ) : null}
                    {item.audioUrl ? (
                        <View style={[styles.badge, { backgroundColor: 'rgba(168,85,247,0.20)' }]}>
                            <Text style={[styles.badgeText, { color: '#7e22ce' }]}>🎵 Audio</Text>
                        </View>
                    ) : null}
                    <View style={{ flex: 1 }} />
                    <Pressable
                        style={styles.smallBtn}
                        onPress={() => nav.navigate('Reader', { storySlug, chapterSlug: item.slug })}
                    >
                        <Text style={styles.smallBtnText}>Xem</Text>
                    </Pressable>
                    <Pressable
                        style={styles.smallBtn}
                        onPress={() => nav.navigate('EditChapter', { storyId, storySlug, chapterId: item.id })}
                    >
                        <Text style={styles.smallBtnText}>Chỉnh sửa</Text>
                    </Pressable>
                </View>
                <Text numberOfLines={1} style={styles.metaLine}>
                    Lượt xem: {(item.viewCount ?? 0).toLocaleString('vi-VN')} • {(item.wordCount ?? 0).toLocaleString('vi-VN')} từ • Đọc:{' '}
                    {item.readingTime ?? 0} phút
                </Text>
                <View style={styles.actionLine}>
                    {canTts(item) ? (
                        <Pressable
                            style={[styles.outlineBtn, (busy || requesting) && { opacity: 0.6 }]}
                            onPress={() => handleTts(item)}
                            disabled={busy || requesting}
                        >
                            {busy || requesting ? (
                                <>
                                    <ActivityIndicator size="small" color={colors.primary} />
                                    <Text style={styles.outlineText}>Đang tạo…</Text>
                                </>
                            ) : (
                                <>
                                    <Ionicons name="sparkles" size={14} color={colors.primary} />
                                    <Text style={styles.outlineText}>
                                        {s === 'READY' ? 'Tạo lại giọng AI' : s === 'FAILED' ? 'Thử lại giọng AI' : 'Tạo giọng AI'}
                                    </Text>
                                </>
                            )}
                        </Pressable>
                    ) : null}
                    {item.isPublished ? (
                        <Pressable
                            style={[styles.solidBtn, { backgroundColor: '#f97316' }, unpublishMut.isPending && { opacity: 0.5 }]}
                            onPress={() => unpublishMut.mutate(item.id)}
                            disabled={unpublishMut.isPending}
                        >
                            <Ionicons name="arrow-undo" size={14} color="#fff" />
                            <Text style={styles.solidText}>{unpublishMut.isPending ? 'Thu hồi…' : 'Thu hồi'}</Text>
                        </Pressable>
                    ) : story && !story.isPublished && !isAdmin ? (
                        <View style={styles.infoPill}>
                            <Ionicons name="time-outline" size={14} color="#1d4ed8" />
                            <Text style={styles.infoPillText}>Sẽ đăng cùng truyện</Text>
                        </View>
                    ) : (
                        <Pressable
                            style={[styles.solidBtn, { backgroundColor: '#22c55e' }, publishMut.isPending && { opacity: 0.5 }]}
                            onPress={() => publishMut.mutate(item.id)}
                            disabled={publishMut.isPending}
                        >
                            <Ionicons name="checkmark" size={14} color="#fff" />
                            <Text style={styles.solidText}>{publishMut.isPending ? 'Xuất bản…' : 'Xuất bản'}</Text>
                        </Pressable>
                    )}
                    <Pressable
                        style={[styles.solidBtn, { backgroundColor: '#ef4444' }, deleteMut.isPending && { opacity: 0.5 }]}
                        onPress={() => onDelete(item)}
                        disabled={deleteMut.isPending}
                    >
                        <Text style={styles.solidText}>{deleteMut.isPending ? 'Xóa…' : 'Xóa'}</Text>
                    </Pressable>
                </View>
            </View>
        );
    };

    if (q.isLoading || storyQ.isLoading) return <Loading />;
    if (q.isError) return <ErrorView message={describeError(q.error)} onRetry={() => q.refetch()} />;

    // --- Thẻ gói tháng giọng đọc AI (compact) ---
    const subCard = (() => {
        if (!isStoryOwner || !sub || !sub.required) return null;
        const active = sub.active && !!sub.expiresAt;
        const left = active ? Math.max(0, Math.ceil((new Date(sub.expiresAt!).getTime() - Date.now()) / 86_400_000)) : 0;
        const statusText = active
            ? `Gói giọng đọc AI còn hạn đến ${fmtDate(sub.expiresAt!)} (${left} ngày)`
            : sub.expiresAt
              ? `Gói giọng đọc AI đã hết hạn ngày ${fmtDate(sub.expiresAt)}`
              : 'Bạn chưa đăng ký gói giọng đọc AI theo tháng';
        const priceList = sub.plans.map((p) => `${p.months} tháng ${fmtCoins(p.coins)} yêu`).join(' · ');
        const cheapest = sub.plans[0];
        return (
            <View style={[styles.subCard, !active && { borderColor: colors.primary }]}>
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <Ionicons name={active ? 'calendar-outline' : 'sparkles'} size={20} color={colors.primary} />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.subTitle}>{statusText}</Text>
                        {!active ? (
                            <Text style={styles.subDesc}>
                                Bảng giá: {priceList}. Mua gói để tự tạo giọng đọc AI cho chương của bạn.
                            </Text>
                        ) : null}
                    </View>
                </View>
                <Pressable
                    style={active ? styles.outlineBtnWide : styles.primaryBtnWide}
                    onPress={() => setSubscribeModal({})}
                >
                    <Text style={active ? styles.outlineText : styles.primaryBtnText}>
                        {active ? 'Gia hạn gói' : cheapest ? `Mua gói từ ${fmtCoins(cheapest.coins)} yêu` : 'Mua gói'}
                    </Text>
                </Pressable>
            </View>
        );
    })();

    const header = (
        <View style={{ gap: spacing.lg }}>
            <View style={styles.headerCard}>
                <Text style={styles.h1}>Quản lý chương</Text>
                {story || storyTitle ? (
                    <Text style={styles.sub}>
                        Truyện: <Text style={styles.subStrong}>{story?.title ?? storyTitle}</Text>
                    </Text>
                ) : null}
                <View style={styles.headerBtns}>
                    <Pressable style={styles.grayBtn} onPress={() => nav.goBack()}>
                        <Text style={styles.grayBtnText}>Quay lại</Text>
                    </Pressable>
                    {isStoryOwner && draftCount > 0 ? (
                        <Pressable
                            style={[styles.greenBtn, (!canPublishAll || publishAllMut.isPending) && { opacity: 0.5 }]}
                            onPress={onPublishAll}
                            disabled={publishAllMut.isPending}
                        >
                            {publishAllMut.isPending ? (
                                <ActivityIndicator size="small" color="#fff" />
                            ) : (
                                <Ionicons name="checkmark-done" size={18} color="#fff" />
                            )}
                            <Text style={styles.greenBtnText}>Xuất bản tất cả ({draftCount})</Text>
                        </Pressable>
                    ) : null}
                    {isStoryOwner ? (
                        <Pressable
                            style={[styles.outlineBtnWide, bulkTtsRequesting && { opacity: 0.6 }]}
                            onPress={askBulkTts}
                            disabled={bulkTtsRequesting}
                        >
                            <Ionicons name="sparkles" size={18} color={colors.primary} />
                            <Text style={styles.outlineText}>
                                {bulkTtsRequesting ? 'Đang xếp hàng…' : 'Tạo giọng AI cả truyện'}
                            </Text>
                        </Pressable>
                    ) : null}
                    {isStoryOwner ? (
                        <Pressable
                            style={styles.outlineBtnWide}
                            onPress={() => nav.navigate('StoryItems', { storyId, storyTitle: story?.title ?? storyTitle })}
                        >
                            <Ionicons name="cube-outline" size={18} color={colors.primary} />
                            <Text style={styles.outlineText}>Vật phẩm</Text>
                        </Pressable>
                    ) : null}
                    <Pressable
                        style={styles.primaryBtnWide}
                        onPress={() => nav.navigate('CreateChapter', { storyId, storySlug })}
                    >
                        <Ionicons name="add" size={20} color={colors.onPrimary} />
                        <Text style={styles.primaryBtnText}>Tạo chương mới</Text>
                    </Pressable>
                </View>
            </View>

            {subCard}

            {story && !story.isPublished && !isAdmin ? (
                <View style={styles.warn}>
                    <Ionicons name="warning-outline" size={24} color="#ca8a04" />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.warnTitle}>Truyện chưa được xuất bản</Text>
                        <Text style={styles.warnText}>
                            {storyApproval?.status === 'PENDING'
                                ? 'Truyện của bạn đang chờ phê duyệt. Khi admin duyệt truyện, toàn bộ chương nháp sẽ tự động được đăng — bạn không cần thao tác gì thêm.'
                                : storyApproval?.status === 'REJECTED'
                                  ? 'Yêu cầu xuất bản truyện đã bị từ chối. Vui lòng chỉnh sửa và gửi lại yêu cầu phê duyệt từ trang Dashboard.'
                                  : 'Chương không cần duyệt riêng: khi truyện được admin duyệt, toàn bộ chương nháp sẽ tự động được đăng cùng. Hãy quay lại Dashboard và gửi yêu cầu phê duyệt truyện.'}
                        </Text>
                        {!storyApproval ? (
                            <Pressable
                                style={styles.warnBtn}
                                onPress={() => nav.navigate('MyStories')}
                            >
                                <Ionicons name="arrow-back" size={16} color="#fff" />
                                <Text style={styles.warnBtnText}>Quay lại Dashboard để gửi phê duyệt</Text>
                            </Pressable>
                        ) : null}
                    </View>
                </View>
            ) : null}

            <View style={styles.filterCard}>
                <Text style={styles.fieldLabel}>Tìm kiếm</Text>
                <TextInput
                    value={search}
                    onChangeText={(v) => {
                        setSearch(v);
                        setPage(1);
                    }}
                    placeholder="Tìm theo tên..."
                    placeholderTextColor={colors.onSurfaceVariant}
                    style={styles.input}
                />
                <Text style={styles.fieldLabel}>Sắp xếp</Text>
                <View style={styles.chipRow}>
                    {SORTS.map((o) => (
                        <Pressable
                            key={o.value}
                            style={[styles.chip, sortBy === o.value && styles.chipActive]}
                            onPress={() => {
                                setSortBy(o.value);
                                setPage(1);
                            }}
                        >
                            <Text style={[styles.chipText, sortBy === o.value && styles.chipTextActive]}>{o.label}</Text>
                        </Pressable>
                    ))}
                </View>
                <Text style={styles.fieldLabel}>Trạng thái</Text>
                <View style={styles.chipRow}>
                    {STATUSES.map((o) => (
                        <Pressable
                            key={o.value}
                            style={[styles.chip, statusFilter === o.value && styles.chipActive]}
                            onPress={() => {
                                setStatusFilter(o.value);
                                setPage(1);
                            }}
                        >
                            <Text style={[styles.chipText, statusFilter === o.value && styles.chipTextActive]}>
                                {o.label}
                            </Text>
                        </Pressable>
                    ))}
                </View>
                {filtered.length > 0 ? (
                    <Text style={styles.count}>
                        Hiển thị {paginated.length} / {filtered.length} chương
                        {filtered.length !== allChapters.length ? ` (lọc từ ${allChapters.length} chương)` : ''}
                    </Text>
                ) : null}
            </View>
        </View>
    );

    const empty = (
        <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
                {allChapters.length === 0 ? 'Chưa có chương nào' : 'Không tìm thấy chương nào phù hợp với bộ lọc'}
            </Text>
            {allChapters.length === 0 ? (
                <Pressable
                    style={styles.primaryBtnWide}
                    onPress={() => nav.navigate('CreateChapter', { storyId, storySlug })}
                >
                    <Text style={styles.primaryBtnText}>Tạo chương đầu tiên</Text>
                </Pressable>
            ) : null}
        </View>
    );

    const footer =
        totalPages > 1 ? (
            <View style={{ gap: spacing.md, marginTop: spacing.lg }}>
                <Text style={styles.pagerInfo}>
                    Trang {page} / {totalPages} ({filtered.length} chương)
                </Text>
                <View style={styles.pager}>
                    <Pressable
                        style={[styles.pagerBtn, page === 1 && { opacity: 0.5 }]}
                        disabled={page === 1}
                        onPress={() => setPage(page - 1)}
                    >
                        <Text style={styles.pagerText}>Trước</Text>
                    </Pressable>
                    <Pressable
                        style={[styles.pagerBtn, page >= totalPages && { opacity: 0.5 }]}
                        disabled={page >= totalPages}
                        onPress={() => setPage(page + 1)}
                    >
                        <Text style={styles.pagerText}>Sau</Text>
                    </Pressable>
                </View>
            </View>
        ) : null;

    return (
        <View style={styles.screen}>
            <FlatList
                data={paginated}
                renderItem={renderItem}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.list}
                keyboardShouldPersistTaps="handled"
                refreshControl={
                    <RefreshControl
                        refreshing={q.isRefetching}
                        onRefresh={() => {
                            q.refetch();
                            storyQ.refetch();
                        }}
                        tintColor={colors.primary}
                    />
                }
                ListHeaderComponent={header}
                ListEmptyComponent={empty}
                ListFooterComponent={footer}
                ItemSeparatorComponent={() => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.outlineVariant }} />}
            />

            {/* Mua gói tháng giọng đọc AI */}
            <Modal
                visible={!!subscribeModal}
                transparent
                animationType="slide"
                onRequestClose={() => setSubscribeModal(null)}
            >
                <View style={styles.modalBackdrop}>
                    <View style={styles.modalCard}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>
                                {sub?.active ? 'Gia hạn gói giọng đọc AI' : 'Đăng ký gói giọng đọc AI'}
                            </Text>
                            <Pressable onPress={() => setSubscribeModal(null)} disabled={subscribing != null}>
                                <Ionicons name="close" size={24} color={colors.onSurfaceVariant} />
                            </Pressable>
                        </View>
                        <Text style={styles.subDesc}>
                            {sub?.active && sub.expiresAt
                                ? `Thời hạn mới cộng dồn vào hạn hiện tại (${fmtDate(sub.expiresAt)}). `
                                : 'Trong thời hạn gói bạn tạo (và tạo lại) audio AI cho mọi chương miễn phí của mình không giới hạn. '}
                        </Text>
                        {(sub?.plans ?? []).map((p) => (
                            <Pressable
                                key={p.months}
                                style={[styles.planRow, subscribing != null && { opacity: 0.6 }]}
                                disabled={subscribing != null}
                                onPress={() => void doSubscribe(p.months)}
                            >
                                <Text style={styles.planMonths}>{p.months} tháng</Text>
                                <Text style={styles.planCoins}>{p.coins === 0 ? 'Miễn phí' : `${fmtCoins(p.coins)} yêu`}</Text>
                                {subscribing === p.months ? <ActivityIndicator color={colors.primary} /> : null}
                            </Pressable>
                        ))}
                    </View>
                </View>
            </Modal>
        </View>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        list: { padding: spacing.lg, flexGrow: 1 },
        headerCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: spacing.sm,
        },
        h1: { fontSize: fontSize.xxl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        sub: { fontSize: fontSize.md, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        subStrong: { fontFamily: 'Inter_500Medium', color: colors.onSurface },
        headerBtns: { gap: spacing.sm, marginTop: spacing.sm },
        grayBtn: {
            alignItems: 'center',
            backgroundColor: colors.surfaceContainerHigh,
            borderRadius: radius.md,
            paddingVertical: spacing.sm + 2,
            paddingHorizontal: spacing.lg,
        },
        grayBtnText: { color: colors.onSurfaceVariant, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        greenBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: '#22c55e',
            borderRadius: radius.md,
            paddingVertical: spacing.sm + 2,
            paddingHorizontal: spacing.lg,
        },
        greenBtnText: { color: '#fff', fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        outlineBtnWide: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            paddingVertical: spacing.sm + 2,
            paddingHorizontal: spacing.lg,
        },
        outlineBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            paddingVertical: 6,
            paddingHorizontal: spacing.md,
        },
        outlineText: { color: colors.primary, fontSize: fontSize.sm, fontFamily: 'Inter_500Medium' },
        primaryBtnWide: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingVertical: spacing.sm + 2,
            paddingHorizontal: spacing.xl,
        },
        primaryBtnText: { color: colors.onPrimary, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        subCard: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.lg,
            gap: spacing.md,
        },
        subTitle: { fontSize: fontSize.sm, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        subDesc: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 2 },
        warn: {
            flexDirection: 'row',
            gap: spacing.md,
            padding: spacing.lg,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: 'rgba(234,179,8,0.5)',
            backgroundColor: 'rgba(234,179,8,0.12)',
        },
        warnTitle: { fontSize: fontSize.sm, fontFamily: 'Inter_700Bold', color: '#a16207' },
        warnText: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 4 },
        warnBtn: {
            marginTop: spacing.md,
            alignSelf: 'flex-start',
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            backgroundColor: '#ca8a04',
            borderRadius: radius.md,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
        },
        warnBtnText: { color: '#fff', fontSize: fontSize.sm, fontFamily: 'Inter_500Medium' },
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
        count: {
            fontSize: fontSize.sm,
            fontFamily: 'Inter_400Regular',
            color: colors.onSurfaceVariant,
            marginTop: spacing.sm,
            paddingTop: spacing.md,
            borderTopWidth: 1,
            borderTopColor: colors.outlineVariant,
        },
        item: {
            backgroundColor: colors.surfaceContainer,
            padding: spacing.lg,
            gap: spacing.sm,
        },
        titleLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        orderBadge: {
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: colors.primaryContainer,
            alignItems: 'center',
            justifyContent: 'center',
        },
        orderText: { color: colors.primary, fontSize: fontSize.sm, fontFamily: 'Inter_700Bold' },
        chTitle: { flex: 1, fontSize: fontSize.lg, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        badgeLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
        badge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: 4 },
        badgeText: { fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
        smallBtn: {
            backgroundColor: colors.surfaceContainerHigh,
            borderRadius: radius.md,
            paddingHorizontal: spacing.md,
            paddingVertical: 6,
        },
        smallBtnText: { color: colors.onSurfaceVariant, fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
        metaLine: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        actionLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
        solidBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            borderRadius: radius.md,
            paddingHorizontal: spacing.md,
            paddingVertical: 6,
        },
        solidText: { color: '#fff', fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
        infoPill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: 'rgba(59,130,246,0.18)',
            borderRadius: radius.md,
            paddingHorizontal: spacing.md,
            paddingVertical: 6,
        },
        infoPillText: { color: '#1d4ed8', fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
        emptyBox: {
            alignItems: 'center',
            gap: spacing.md,
            paddingVertical: spacing.xxl,
            marginTop: spacing.lg,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
        },
        emptyText: { color: colors.onSurfaceVariant, fontSize: fontSize.md, fontFamily: 'Inter_400Regular' },
        pagerInfo: { color: colors.onSurfaceVariant, fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', textAlign: 'center' },
        pager: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
        pagerBtn: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.sm,
        },
        pagerText: { color: colors.onSurfaceVariant, fontSize: fontSize.md, fontFamily: 'Inter_400Regular' },
        modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
        modalCard: {
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            padding: spacing.lg,
            gap: spacing.sm,
        },
        modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
        modalTitle: { fontSize: fontSize.lg, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        planRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            padding: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
        },
        planMonths: { flex: 1, fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        planCoins: { fontSize: fontSize.md, fontFamily: 'Inter_500Medium', color: colors.primary },
    });
