import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Linking,
    FlatList,
    Modal,
    Platform,
    Pressable,
    Share,
    useWindowDimensions,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { RootStackParamList } from '@/navigation/types';
import type { Chapter } from '@/lib/api/types';
import { formatCount, storyStatusLabel } from '@/lib/format';
import { htmlToPlainText } from '@/lib/html';
import { useStory } from '@/lib/hooks/stories';
import { useChapters } from '@/lib/hooks/chapters';
import { useStoryLiked, useToggleLike } from '@/lib/hooks/stories';
import { useFollowStatus, useToggleFollow } from '@/lib/hooks/library';
import { describeError } from '@/lib/error';
import { REPORT_REASONS, ReportsApi, type ReportReason } from '@/lib/api/reports.service';
import { UserBlocksApi } from '@/lib/api/user-blocks.service';
import { EmptyView, ErrorView, Loading, Stars } from '@/components/ui';
import { StoryCover } from '@/components/StoryCover';
import { AdBanner } from '@/components/AdBanner';
import { QuickFollowAuthorButton } from '@/components/QuickFollowAuthorButton';
import { PromoteStoryModal } from '@/components/PromoteStoryModal';
import { StoryVipBanner } from '@/components/story-detail/StoryVipBanner';
import { StoryItemsSection } from '@/components/story-detail/StoryItemsSection';
import { StoryOwnerBar } from '@/components/story-detail/StoryOwnerBar';
import { SimilarStories } from '@/components/story-detail/SimilarStories';
import { StoryComments } from '@/components/story-detail/StoryComments';
import { DonateModal } from '@/components/DonateModal';
import { ReadingHistoryApi } from '@/lib/api/reading-history.service';
import { useAuth } from '@/contexts/auth-context';
import { StatisticsApi } from '@/lib/api/statistics.service';
import { PromotionsApi } from '@/lib/api/promotions.service';
import { useQuery } from '@tanstack/react-query';

type Props = NativeStackScreenProps<RootStackParamList, 'StoryDetail'>;

const PER_PAGE_OPTIONS = [10, 20, 50, 100];

const ACCESS_LABEL: Record<string, string> = {
    FREE: 'Miễn phí',
    FREEMIUM: 'Mua chương',
    VIP: 'VIP',
};

/** Số trang hiển thị: đầu, cuối, trang hiện tại ±1, chỗ hở là null (dấu ...). */
function pageNumbers(current: number, total: number): (number | null)[] {
    const out: (number | null)[] = [];
    let prev = 0;
    for (let p = 1; p <= total; p++) {
        if (p === 1 || p === total || Math.abs(p - current) <= 1) {
            if (prev && p - prev > 1) out.push(null);
            out.push(p);
            prev = p;
        }
    }
    return out;
}

function ChapterRow({
    chapter,
    onPress,
    isRead,
    isCurrent,
    showPrice,
    first,
    last,
}: {
    first?: boolean;
    last?: boolean;
    chapter: Chapter;
    onPress: () => void;
    isRead: boolean;
    isCurrent: boolean;
    showPrice: boolean;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    return (
        <Pressable
            style={[
                styles.chapterRow,
                first && { borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
                last && { borderBottomLeftRadius: radius.md, borderBottomRightRadius: radius.md },
                isCurrent && { backgroundColor: colors.primaryContainer + '4D' },
            ]}
            onPress={onPress}
        >
            <View
                style={[
                    styles.orderCircle,
                    { backgroundColor: isRead ? colors.surfaceVariant : colors.primaryContainer },
                ]}
            >
                <Text
                    style={[
                        styles.orderText,
                        { color: isRead ? colors.onSurfaceVariant : colors.onPrimaryContainer },
                    ]}
                >
                    {chapter.order || 0}
                </Text>
            </View>
            <View style={styles.chapterMain}>
                <View style={styles.chapterTitleRow}>
                    <Text
                        numberOfLines={1}
                        style={[styles.chapterTitle, isRead && { color: colors.onSurfaceVariant }]}
                    >
                        {chapter.title}
                    </Text>
                    {isCurrent ? (
                        <View style={styles.readingPill}>
                            <Text style={styles.readingPillText}>Đang đọc</Text>
                        </View>
                    ) : null}
                    {showPrice && chapter.price > 0 ? (
                        <View style={styles.coinBadge}>
                            <Ionicons name="lock-closed" size={11} color={colors.coin} />
                            <Text style={styles.coinText}>{chapter.price}</Text>
                        </View>
                    ) : null}
                </View>
                <Text style={styles.chapterMeta}>
                    {new Date(chapter.createdAt).toLocaleDateString('vi-VN', {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                    })}
                </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.onSurfaceVariant} />
        </Pressable>
    );
}

export const StoryDetailScreen: React.FC<Props> = ({ route, navigation }) => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { slug } = route.params;
    const story = useStory(slug);
    const chapters = useChapters(slug);
    const storyId = story.data?.id;

    const followStatus = useFollowStatus(storyId);
    const liked = useStoryLiked(storyId);
    const toggleFollow = useToggleFollow(storyId ?? '');
    const toggleLike = useToggleLike(storyId ?? '', slug);

    const { user: authUser, isAuthenticated } = useAuth();
    const [promoteOpen, setPromoteOpen] = useState(false);
    const promoInfo = useQuery({
        queryKey: ['promotion-info', storyId],
        queryFn: () => PromotionsApi.getInfo(storyId!),
        enabled: !!storyId,
        staleTime: 5 * 60_000,
    });
    const canPromote = !!promoInfo.data?.enabled && !!promoInfo.data?.eligible && isAuthenticated;

    // Ghi lượt xem thật sau 3 giây (bỏ chính tác giả/admin).
    const viewAuthorId = story.data?.author?.id ?? story.data?.authorId;
    useEffect(() => {
        if (!storyId) return;
        if (authUser && (authUser.role === 'ADMIN' || authUser.id === viewAuthorId)) return;
        const t = setTimeout(() => StatisticsApi.recordView({ storyId }), 3000);
        return () => clearTimeout(t);
    }, [storyId, authUser, viewAuthorId]);

    const { width: screenW } = useWindowDimensions();
    const [donateOpen, setDonateOpen] = useState(false);
    const [newestFirst, setNewestFirst] = useState(false);
    const [chaptersPage, setChaptersPage] = useState(1);
    const [perPage, setPerPage] = useState(20);
    const progressQ = useQuery({
        queryKey: ['reading-history', 'story', storyId],
        queryFn: () => ReadingHistoryApi.storyProgress(storyId!),
        enabled: !!storyId && isAuthenticated,
        staleTime: 30_000,
    });
    const [descExpanded, setDescExpanded] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    const [selectedReason, setSelectedReason] = useState<ReportReason | null>(null);
    const [reportNote, setReportNote] = useState('');

    const reportMutation = useMutation({
        mutationFn: async () => {
            if (!storyId || !selectedReason) throw new Error('Thiếu thông tin báo cáo');
            await ReportsApi.create({
                targetType: 'STORY',
                targetId: storyId,
                reason: selectedReason,
                note: reportNote.trim() || undefined,
            });
        },
        onSuccess: () => {
            setReportOpen(false);
            setSelectedReason(null);
            setReportNote('');
            Alert.alert(
                'Đã gửi báo cáo',
                'Cảm ơn bạn — quản trị viên sẽ xem xét nội dung này.',
            );
        },
        onError: (err) => Alert.alert('Không gửi được', describeError(err)),
    });

    const queryClient = useQueryClient();
    const blockMutation = useMutation({
        mutationFn: async () => {
            const authorId = story.data?.author?.id ?? story.data?.authorId;
            if (!authorId) throw new Error('Không tìm thấy tác giả');
            await UserBlocksApi.block(authorId);
        },
        onSuccess: () => {
            // Server đã lọc theo người xem: làm mới để nội dung của người bị chặn biến mất ngay.
            queryClient.invalidateQueries({ queryKey: ['story-comments'] });
            queryClient.invalidateQueries({ queryKey: ['chapter-comments'] });
            queryClient.invalidateQueries({ queryKey: ['art'] });
            Alert.alert(
                'Đã chặn tác giả',
                'Bạn sẽ không thấy bình luận hoặc thông báo từ tác giả này nữa. Có thể bỏ chặn trong Cài đặt sau.',
            );
        },
        onError: (err) => Alert.alert('Không chặn được', describeError(err)),
    });

    useEffect(() => {
        navigation.setOptions({
            ...(story.data?.title ? { title: story.data.title } : {}),
            headerRight: () => (
                <Pressable hitSlop={8} onPress={() => setMenuOpen(true)}>
                    <Ionicons
                        name="ellipsis-vertical"
                        size={22}
                        color={colors.white}
                    />
                </Pressable>
            ),
        });
    }, [story.data?.title, navigation]);

    const chapterList = useMemo(
        () => [...(chapters.data ?? [])].sort((a, b) => a.order - b.order),
        [chapters.data],
    );
    const orderedChapters = useMemo(
        () => (newestFirst ? [...chapterList].reverse() : chapterList),
        [chapterList, newestFirst],
    );
    const totalChapters = orderedChapters.length;
    const totalPages = Math.max(1, Math.ceil(totalChapters / perPage));
    const startIndex = (chaptersPage - 1) * perPage;
    const endIndex = startIndex + perPage;
    const shownChapters = useMemo(
        () => orderedChapters.slice(startIndex, endIndex),
        [orderedChapters, startIndex, endIndex],
    );
    // Về trang 1 khi đổi số chương/trang hoặc thứ tự (như web).
    useEffect(() => {
        setChaptersPage(1);
    }, [perPage, newestFirst]);

    if (story.isLoading) return <Loading label="Đang tải thông tin sách..." />;
    if (story.isError || !story.data) {
        const status = (story.error as { response?: { status?: number } } | null)?.response?.status;
        if (status === 403 || status === 404) {
            const unpublished = status === 403;
            return (
                <View style={styles.notFound}>
                    <Ionicons
                        name={unpublished ? 'lock-closed-outline' : 'book-outline'}
                        size={40}
                        color={colors.onSurfaceVariant}
                    />
                    <Text style={styles.notFoundTitle}>
                        {unpublished ? 'Truyện chưa được xuất bản' : 'Không tìm thấy sách'}
                    </Text>
                    <Text style={styles.notFoundText}>
                        {unpublished
                            ? 'Truyện này đang ở chế độ nháp hoặc đang chờ quản trị viên duyệt, nên chưa hiển thị công khai. Nếu bạn là tác giả, hãy đăng nhập để xem truyện của mình.'
                            : 'Truyện không tồn tại hoặc đã bị gỡ khỏi hệ thống.'}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: spacing.md }}>
                        {unpublished && !isAuthenticated ? (
                            <Pressable style={[styles.btn, styles.btnFilled]} onPress={() => navigation.navigate('Login')}>
                                <Text style={styles.btnFilledText}>Đăng nhập</Text>
                            </Pressable>
                        ) : null}
                        <Pressable
                            style={[styles.btn, unpublished && !isAuthenticated ? styles.btnTonal : styles.btnFilled]}
                            onPress={() => navigation.navigate('MainTabs')}
                        >
                            <Text style={unpublished && !isAuthenticated ? styles.btnTonalText : styles.btnFilledText}>
                                Về trang chủ
                            </Text>
                        </Pressable>
                    </View>
                </View>
            );
        }
        return (
            <ErrorView
                message={describeError(story.error) || 'Không tải được truyện'}
                onRetry={() => story.refetch()}
            />
        );
    }

    const s = story.data;
    const author =
        s.authorName || s.author?.displayName || s.author?.username || 'Đang cập nhật';
    const authorUsername = s.author?.username;
    const authorId = s.author?.id ?? (s as any)?.authorId;
    const description = htmlToPlainText(s.description, 4000) || 'Chưa có giới thiệu.';
    const categories = s.storyCategories?.map((sc) => sc.category) ?? [];
    const isFollowing = followStatus.data ?? false;
    const isLiked = liked.data ?? false;
    const firstChapter = chapterList[0];
    const isOwner = !!authUser && !!s.authorId && authUser.id === s.authorId;
    const categoryIds = categories.map((c) => c.id).filter(Boolean) as string[];
    const goLogin = () => navigation.navigate('Login');
    const goTopup = () => navigation.navigate('Wallet');

    const openChapter = (chapterSlug: string) =>
        navigation.navigate('Reader', { storySlug: slug, chapterSlug });

    const progressChapter = progressQ.data?.chapter ?? null;
    const currentOrder: number | null = progressChapter?.order ?? null;
    const latestChapter = chapterList.length > 1 ? chapterList[chapterList.length - 1] : null;
    const statusText = !s.isPublished
        ? 'Bản nháp'
        : s.status === 'ONGOING'
          ? 'Đang ra'
          : s.status === 'COMPLETED'
            ? 'Hoàn thành'
            : s.status === 'ARCHIVED'
              ? 'Lưu trữ'
              : 'Đã xuất bản';
    const statusColor = !s.isPublished
        ? '#ca8a04'
        : s.status === 'ONGOING'
          ? colors.primary
          : s.status === 'COMPLETED'
            ? '#16a34a'
            : colors.onSurface;
    const coverW = Math.min(300, screenW - spacing.lg * 2);

    const onShare = () => {
        Share.share({ message: `${s.title} — https://yeuyeu.net/truyen/${s.slug}` }).catch(() => {});
    };

    const header = (
        <View style={styles.headerWrap}>
            <AdBanner position="TOP" />
            {isOwner ? (
                <StoryOwnerBar
                    isPublished={s.isPublished}
                    chapterCount={chapters.isLoading ? undefined : chapterList.length}
                    onAddChapter={() => navigation.navigate('CreateChapter', { storyId: s.id, storySlug: s.slug })}
                    onManageChapters={() =>
                        navigation.navigate('ChapterList', { storyId: s.id, storySlug: s.slug, storyTitle: s.title })
                    }
                    onEdit={() => navigation.navigate('EditStory', { storyId: s.id })}
                    onStats={() => navigation.navigate('StoryAnalytics', { storyId: s.id, storyTitle: s.title })}
                    onAuthorHub={() => navigation.navigate('MyStories')}
                />
            ) : null}
            <View style={{ alignItems: 'center' }}>
                <StoryCover uri={s.coverImage} width={coverW} rounded={radius.md} />
            </View>

            <Text style={styles.title} numberOfLines={2}>
                {s.title}
            </Text>

            <View style={styles.ratingRow}>
                <View style={styles.ratingScore}>
                    <Text style={styles.ratingNumber}>{(s.rating ?? 0).toFixed(1)}</Text>
                    <Stars rating={s.rating} size={22} />
                </View>
                <Text style={styles.ratingMeta}>{formatCount(s.ratingCount)} đánh giá</Text>
                <Text style={styles.ratingMeta}>{formatCount(s.viewCount)} lượt xem</Text>
            </View>

            <View style={styles.metaGrid}>
                <View style={styles.metaCell}>
                    <Text style={styles.metaLabel}>Tác giả</Text>
                    <View style={styles.authorRow}>
                        {authorUsername ? (
                            <Pressable
                                onPress={() => navigation.navigate('UserProfile', { username: authorUsername })}
                                hitSlop={6}
                                style={{ flexShrink: 1 }}
                            >
                                <Text style={styles.metaValue} numberOfLines={2}>
                                    {author}
                                </Text>
                            </Pressable>
                        ) : (
                            <Text style={styles.metaValue}>{author}</Text>
                        )}
                        {authorId ? <QuickFollowAuthorButton authorId={authorId} compact /> : null}
                    </View>
                </View>
                <View style={styles.metaCell}>
                    <Text style={styles.metaLabel}>Thể loại</Text>
                    {categories.length > 0 ? (
                        <Text style={styles.metaValue}>
                            {categories.map((c, i) => (
                                <Text
                                    key={c.id ?? c.slug ?? i}
                                    onPress={
                                        c.slug
                                            ? () =>
                                                  navigation.navigate('MainTabs', {
                                                      screen: 'Stories',
                                                      params: { category: c.slug },
                                                  } as never)
                                            : undefined
                                    }
                                    style={c.slug ? { color: colors.primary } : undefined}
                                >
                                    {c.name}
                                    {i < categories.length - 1 ? <Text style={{ color: colors.onSurface }}>, </Text> : null}
                                </Text>
                            ))}
                        </Text>
                    ) : (
                        <Text style={styles.metaValue}>N/A</Text>
                    )}
                </View>
                <View style={styles.metaCell}>
                    <Text style={styles.metaLabel}>Quốc gia</Text>
                    <Text style={styles.metaValue}>{s.country || 'N/A'}</Text>
                </View>
                <View style={styles.metaCell}>
                    <Text style={styles.metaLabel}>Trạng thái</Text>
                    <Text style={[styles.metaValue, { color: statusColor }]}>{statusText}</Text>
                </View>
            </View>

            <View style={styles.btnRow}>
                {chapterList.length > 0 && progressChapter ? (
                    <>
                        <Pressable
                            style={[styles.btn, styles.btnFilled]}
                            onPress={() => openChapter(progressChapter.slug)}
                        >
                            <Ionicons name="book-outline" size={20} color={colors.onPrimary} />
                            <Text style={styles.btnFilledText}>Đọc tiếp · Chương {progressChapter.order}</Text>
                        </Pressable>
                        <Pressable
                            style={[styles.btn, styles.btnTonal]}
                            onPress={() => openChapter(firstChapter.slug)}
                        >
                            <Ionicons name="refresh-outline" size={20} color={colors.onSurface} />
                            <Text style={styles.btnTonalText}>Từ đầu</Text>
                        </Pressable>
                    </>
                ) : firstChapter ? (
                    <Pressable
                        style={[styles.btn, styles.btnFilled]}
                        onPress={() => openChapter(firstChapter.slug)}
                    >
                        <Ionicons name="book-outline" size={20} color={colors.onPrimary} />
                        <Text style={styles.btnFilledText}>Đọc truyện</Text>
                    </Pressable>
                ) : (
                    <View style={[styles.btn, styles.btnTonal, { opacity: 0.5 }]}>
                        <Ionicons name="book-outline" size={20} color={colors.onSurface} />
                        <Text style={styles.btnTonalText}>Chưa có chương</Text>
                    </View>
                )}

                <Pressable style={[styles.btn, styles.btnTonal]} onPress={() => {
                    if (!isAuthenticated) { Alert.alert('Đăng nhập', 'Vui lòng đăng nhập để ủng hộ tác giả.'); return; }
                    if (authUser?.id === authorId) { Alert.alert('Ủng hộ', 'Bạn không thể tự ủng hộ truyện của mình.'); return; }
                    setDonateOpen(true);
                }}>
                    <Ionicons name="heart-circle-outline" size={20} color={colors.onSurface} />
                    <Text style={styles.btnTonalText}>Ủng hộ</Text>
                </Pressable>

                {/* Ẩn trên iOS: tránh bị coi là dẫn ra ngoài app (Apple 3.1.1/3.1.3). */}
                {Platform.OS !== 'ios' ? (
                    <Pressable
                        style={[styles.btn, styles.btnTonal]}
                        onPress={() => Linking.openURL('https://yeuyeu.net/lien-he-quang-cao')}
                    >
                        <Ionicons name="business-outline" size={20} color={colors.onSurface} />
                        <Text style={styles.btnTonalText}>Tài trợ</Text>
                    </Pressable>
                ) : null}

                {canPromote ? (
                    <Pressable style={[styles.btn, styles.btnTonal]} onPress={() => setPromoteOpen(true)}>
                        <Ionicons name="megaphone-outline" size={20} color={colors.onSurface} />
                        <Text style={styles.btnTonalText}>Quảng bá</Text>
                    </Pressable>
                ) : null}
            </View>

            <View style={styles.iconRow}>
                <Pressable
                    style={[styles.iconBtn, isFollowing && { backgroundColor: colors.primary }]}
                    disabled={!storyId || toggleFollow.isPending}
                    onPress={() => toggleFollow.mutate(isFollowing)}
                    accessibilityLabel={isFollowing ? 'Bỏ lưu' : 'Lưu truyện'}
                >
                    <Ionicons
                        name={isFollowing ? 'bookmark' : 'bookmark-outline'}
                        size={22}
                        color={isFollowing ? colors.onPrimary : colors.onSurface}
                    />
                </Pressable>
                <Pressable
                    style={[styles.iconBtn, isLiked && { backgroundColor: colors.primary }]}
                    disabled={!storyId || toggleLike.isPending}
                    onPress={() => toggleLike.mutate(isLiked)}
                    accessibilityLabel="Thích"
                >
                    <Ionicons
                        name={isLiked ? 'heart' : 'heart-outline'}
                        size={22}
                        color={isLiked ? colors.onPrimary : colors.onSurface}
                    />
                </Pressable>
                <Pressable style={styles.iconBtn} onPress={onShare} accessibilityLabel="Chia sẻ">
                    <Ionicons name="share-social-outline" size={22} color={colors.onSurface} />
                </Pressable>
            </View>

            <PromoteStoryModal visible={promoteOpen} storyId={storyId} onClose={() => setPromoteOpen(false)} />
            <DonateModal
                visible={donateOpen}
                onClose={() => setDonateOpen(false)}
                authorId={authorId}
                authorName={author}
                storyId={storyId}
                storyTitle={s.title}
            />

            <StoryVipBanner slug={slug} onLogin={goLogin} onTopup={goTopup} />

            <View style={{ marginBottom: spacing.xl }}>
                <Text
                    style={styles.description}
                    numberOfLines={descExpanded ? undefined : 3}
                >
                    {description}
                </Text>
                {description.length > 150 ? (
                    <Pressable onPress={() => setDescExpanded((v) => !v)}>
                        <Text style={styles.moreText}>{descExpanded ? 'Thu gọn' : 'Xem thêm'}</Text>
                    </Pressable>
                ) : null}
            </View>

            {storyId ? <StoryItemsSection storyId={storyId} onLogin={goLogin} onTopup={goTopup} /> : null}

            <AdBanner position="INLINE" />

            {chapterList.length > 0 ? (
                <>
                    <View style={styles.chapterHead}>
                        <Text style={styles.chapterHeading}>Danh sách chương ({totalChapters})</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                            <Pressable style={styles.sortBtn} onPress={() => setNewestFirst((v) => !v)}>
                                <Ionicons name="swap-vertical" size={14} color={colors.onSurface} />
                                <Text style={styles.sortText}>{newestFirst ? 'Mới nhất' : 'Cũ nhất'}</Text>
                            </Pressable>
                            <Pressable
                                style={styles.sortBtn}
                                accessibilityLabel="Số chương mỗi trang"
                                onPress={() => setPerPage((v) => PER_PAGE_OPTIONS[(PER_PAGE_OPTIONS.indexOf(v) + 1) % PER_PAGE_OPTIONS.length])}
                            >
                                <Text style={styles.sortText}>{perPage} / trang</Text>
                                <Ionicons name="chevron-down" size={14} color={colors.onSurface} />
                            </Pressable>
                        </View>
                    </View>
                    {latestChapter ? (
                        <Pressable style={styles.latestBar} onPress={() => openChapter(latestChapter.slug)}>
                            <Text style={styles.latestText} numberOfLines={1}>
                                <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold' }}>Mới nhất: </Text>
                                {latestChapter.title}
                            </Text>
                            <Text style={styles.latestDate}>
                                {new Date(latestChapter.createdAt).toLocaleDateString('vi-VN')}
                            </Text>
                        </Pressable>
                    ) : null}
                </>
            ) : (
                <Text style={styles.chapterHeading}>Danh sách chương</Text>
            )}
        </View>
    );

    const onBlockTap = () => {
        setMenuOpen(false);
        const authorId = story.data?.author?.id ?? story.data?.authorId;
        const authorName =
            story.data?.author?.displayName ||
            story.data?.author?.username ||
            'tác giả';
        if (!authorId) {
            Alert.alert('Không tìm thấy tác giả', 'Không thể chặn — thiếu id tác giả.');
            return;
        }
        Alert.alert(
            'Chặn tác giả?',
            `Bạn sẽ không thấy bình luận hoặc nhận thông báo từ ${authorName}. Có thể bỏ chặn sau.`,
            [
                { text: 'Huỷ', style: 'cancel' },
                {
                    text: 'Chặn',
                    style: 'destructive',
                    onPress: () => blockMutation.mutate(),
                },
            ],
        );
    };

    return (
        <>
            <FlatList
                style={styles.screen}
                data={shownChapters}
                keyExtractor={(c) => c.id}
                ListHeaderComponent={header}
                renderItem={({ item, index }) => (
                    <ChapterRow
                        first={index === 0}
                        last={index === shownChapters.length - 1}
                        chapter={item}
                        onPress={() => openChapter(item.slug)}
                        isRead={currentOrder !== null && item.order < currentOrder}
                        isCurrent={currentOrder !== null && item.order === currentOrder}
                        showPrice={s.accessType !== 'FREEMIUM'}
                    />
                )}
                ItemSeparatorComponent={() => <View style={styles.separator} />}
                ListEmptyComponent={
                    chapters.isLoading ? (
                        <View style={{ alignItems: 'center', paddingVertical: spacing.xl, gap: spacing.sm }}>
                            <ActivityIndicator color={colors.primary} />
                            <Text style={styles.ratingMeta}>Đang tải danh sách chương...</Text>
                        </View>
                    ) : (
                        <View style={styles.emptyCard}>
                            <Text style={styles.ratingMeta}>Chưa có chương nào được xuất bản</Text>
                        </View>
                    )
                }
                ListFooterComponent={
                    <View style={{ paddingHorizontal: spacing.lg }}>
                        {totalPages > 1 ? (
                            <View style={styles.pagerWrap}>
                                <Text style={styles.pagerInfo}>
                                    Hiển thị {startIndex + 1} - {Math.min(endIndex, totalChapters)} trong tổng số {totalChapters} chương
                                </Text>
                                <View style={styles.pagerRow}>
                                    <Pressable
                                        style={[styles.pageBtn, chaptersPage === 1 && { opacity: 0.5 }]}
                                        disabled={chaptersPage === 1}
                                        onPress={() => setChaptersPage((p) => Math.max(1, p - 1))}
                                    >
                                        <Text style={styles.pageBtnText}>Trước</Text>
                                    </Pressable>
                                    {pageNumbers(chaptersPage, totalPages).map((pg, i) =>
                                        pg === null ? (
                                            <Text key={`e${i}`} style={styles.pagerInfo}>...</Text>
                                        ) : (
                                            <Pressable
                                                key={pg}
                                                style={[
                                                    styles.pageBtn,
                                                    chaptersPage === pg && { backgroundColor: colors.primary, borderColor: colors.primary },
                                                ]}
                                                onPress={() => setChaptersPage(pg)}
                                            >
                                                <Text
                                                    style={[
                                                        styles.pageBtnText,
                                                        chaptersPage === pg && { color: colors.onPrimary },
                                                    ]}
                                                >
                                                    {pg}
                                                </Text>
                                            </Pressable>
                                        ),
                                    )}
                                    <Pressable
                                        style={[styles.pageBtn, chaptersPage === totalPages && { opacity: 0.5 }]}
                                        disabled={chaptersPage === totalPages}
                                        onPress={() => setChaptersPage((p) => Math.min(totalPages, p + 1))}
                                    >
                                        <Text style={styles.pageBtnText}>Sau</Text>
                                    </Pressable>
                                </View>
                            </View>
                        ) : null}
                        {storyId ? (
                            <>
                                <SimilarStories
                                    storyId={storyId}
                                    categoryIds={categoryIds}
                                    onOpen={(sl) => navigation.push('StoryDetail', { slug: sl })}
                                />
                                <StoryComments
                                    storyId={storyId}
                                    onLogin={goLogin}
                                    onOpenUser={(username) => navigation.navigate('UserProfile', { username })}
                                    onRated={() => story.refetch()}
                                />
                            </>
                        ) : null}
                        <AdBanner position="BOTTOM" />
                    </View>
                }
                contentContainerStyle={styles.content}
            />

            {/* Menu sheet — Báo cáo / Chặn tác giả */}
            <Modal
                visible={menuOpen}
                transparent
                animationType="slide"
                onRequestClose={() => setMenuOpen(false)}
            >
                <Pressable style={styles.sheetBackdrop} onPress={() => setMenuOpen(false)}>
                    <Pressable style={styles.sheetCard}>
                        <View style={styles.sheetHandle} />
                        <Pressable
                            style={styles.sheetItem}
                            onPress={() => {
                                setMenuOpen(false);
                                setReportOpen(true);
                            }}
                        >
                            <Ionicons name="flag-outline" size={20} color={colors.danger} />
                            <Text style={styles.sheetItemText}>Báo cáo truyện</Text>
                        </Pressable>
                        {story.data?.author?.id || story.data?.authorId ? (
                            <Pressable
                                style={styles.sheetItem}
                                onPress={onBlockTap}
                            >
                                <Ionicons name="ban-outline" size={20} color={colors.danger} />
                                <Text style={styles.sheetItemText}>Chặn tác giả</Text>
                            </Pressable>
                        ) : null}
                        <Pressable
                            style={[styles.sheetItem, styles.sheetCancel]}
                            onPress={() => setMenuOpen(false)}
                        >
                            <Text style={styles.sheetCancelText}>Huỷ</Text>
                        </Pressable>
                    </Pressable>
                </Pressable>
            </Modal>

            {/* Report modal */}
            <Modal
                visible={reportOpen}
                transparent
                animationType="fade"
                onRequestClose={() =>
                    !reportMutation.isPending && setReportOpen(false)
                }
            >
                <View style={styles.modalBackdrop}>
                    <View style={styles.reportCard}>
                        <Text style={styles.reportTitle}>Báo cáo truyện</Text>
                        <Text style={styles.reportSubtitle}>Chọn lý do</Text>
                        <View style={styles.reasonList}>
                            {REPORT_REASONS.map((r) => {
                                const active = selectedReason === r.value;
                                return (
                                    <Pressable
                                        key={r.value}
                                        style={styles.reasonRow}
                                        onPress={() => setSelectedReason(r.value)}
                                    >
                                        <Ionicons
                                            name={
                                                active ? 'radio-button-on' : 'radio-button-off'
                                            }
                                            size={20}
                                            color={active ? colors.primary : colors.textMuted}
                                        />
                                        <Text style={styles.reasonLabel}>{r.label}</Text>
                                    </Pressable>
                                );
                            })}
                        </View>
                        <TextInput
                            placeholder="Mô tả thêm (tuỳ chọn)"
                            placeholderTextColor={colors.textMuted}
                            value={reportNote}
                            onChangeText={setReportNote}
                            multiline
                            style={styles.reportInput}
                            maxLength={2000}
                            editable={!reportMutation.isPending}
                        />
                        <View style={styles.reportActions}>
                            <Pressable
                                style={[styles.reportBtn, styles.reportCancelBtn]}
                                onPress={() => {
                                    setReportOpen(false);
                                    setSelectedReason(null);
                                    setReportNote('');
                                }}
                                disabled={reportMutation.isPending}
                            >
                                <Text style={styles.reportCancelText}>Huỷ</Text>
                            </Pressable>
                            <Pressable
                                style={[
                                    styles.reportBtn,
                                    styles.reportSubmitBtn,
                                    (!selectedReason || reportMutation.isPending) && {
                                        opacity: 0.5,
                                    },
                                ]}
                                disabled={!selectedReason || reportMutation.isPending}
                                onPress={() => reportMutation.mutate()}
                            >
                                {reportMutation.isPending ? (
                                    <ActivityIndicator color={colors.white} />
                                ) : (
                                    <Text style={styles.reportSubmitText}>Gửi báo cáo</Text>
                                )}
                            </Pressable>
                        </View>
                    </View>
                </View>
            </Modal>
        </>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingBottom: spacing.xl },
    headerWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
    title: {
        marginTop: spacing.lg,
        fontFamily: 'BeVietnamPro_700Bold',
        fontSize: 24,
        lineHeight: 30,
        color: colors.onSurface,
    },
    ratingRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: spacing.md,
        marginTop: spacing.sm,
        marginBottom: spacing.lg,
    },
    ratingScore: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    ratingNumber: { fontFamily: 'Inter_500Medium', fontSize: fontSize.lg, color: colors.onSurface },
    ratingMeta: { fontFamily: 'Inter_400Regular', fontSize: fontSize.md, color: colors.onSurfaceVariant },
    metaGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        rowGap: spacing.md,
        paddingBottom: spacing.lg,
        marginBottom: spacing.lg,
        borderBottomWidth: 1,
        borderBottomColor: colors.outlineVariant,
    },
    metaCell: { width: '50%', paddingRight: spacing.md },
    metaLabel: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant, marginBottom: 4 },
    metaValue: { fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.onSurface },
    authorRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.md },
    btn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.lg,
        height: 44,
        borderRadius: radius.pill,
    },
    btnFilled: { backgroundColor: colors.primary },
    btnFilledText: { fontFamily: 'Inter_700Bold', fontSize: fontSize.md, color: colors.onPrimary },
    btnTonal: { backgroundColor: colors.surfaceContainerHigh },
    btnTonalText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.onSurface },
    iconRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.xl },
    iconBtn: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surfaceContainerHigh,
    },
    description: {
        fontFamily: 'Inter_400Regular',
        fontSize: fontSize.md,
        color: colors.onSurfaceVariant,
        lineHeight: 24,
        marginBottom: spacing.xs,
    },
    moreText: { color: colors.primary, fontFamily: 'Inter_500Medium', fontSize: fontSize.md },
    chapterHead: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.sm,
        marginBottom: spacing.md,
    },
    chapterHeading: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.lg, color: colors.onSurface },
    sortBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
    },
    sortText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurface },
    latestBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        marginBottom: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.primaryContainer + '66',
    },
    latestText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurface },
    latestDate: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    chapterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.lg,
        backgroundColor: colors.surfaceContainer,
    },
    orderCircle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    orderText: { fontFamily: 'Inter_700Bold', fontSize: fontSize.sm },
    chapterMain: { flex: 1, gap: 4 },
    chapterTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    chapterTitle: { flexShrink: 1, fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.onSurface },
    chapterMeta: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    readingPill: { backgroundColor: colors.primary + '1A', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
    readingPillText: { fontFamily: 'Inter_700Bold', fontSize: 11, color: colors.primary },
    coinBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        backgroundColor: '#FFF6E0',
        paddingHorizontal: spacing.sm,
        paddingVertical: 2,
        borderRadius: radius.pill,
    },
    coinText: { fontSize: fontSize.xs, color: colors.coin, fontFamily: 'Inter_700Bold' },
    separator: { height: 1, backgroundColor: colors.outlineVariant },
    notFound: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.lg,
        padding: spacing.xl,
        backgroundColor: colors.background,
    },
    notFoundTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.xxl, color: colors.onSurface, textAlign: 'center' },
    notFoundText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.md, color: colors.onSurfaceVariant, textAlign: 'center' },
    emptyCard: {
        marginHorizontal: spacing.lg,
        padding: spacing.xl,
        alignItems: 'center',
        borderRadius: radius.md,
        backgroundColor: colors.surfaceContainer,
    },
    pagerWrap: { marginTop: spacing.lg, gap: spacing.md },
    pagerInfo: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    pagerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    pageBtn: {
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
    },
    pageBtnText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    /* menu sheet (báo cáo / chặn) */
    sheetBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    sheetCard: {
        backgroundColor: colors.surface,
        borderTopLeftRadius: radius.lg,
        borderTopRightRadius: radius.lg,
        paddingBottom: spacing.xl,
    },
    sheetHandle: {
        width: 36,
        height: 4,
        backgroundColor: colors.border,
        borderRadius: 2,
        alignSelf: 'center',
        marginTop: spacing.sm,
        marginBottom: spacing.sm,
    },
    sheetItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
    },
    sheetItemText: { fontSize: fontSize.md, color: colors.text, fontWeight: '500' },
    sheetCancel: { justifyContent: 'center', borderTopWidth: 1, borderTopColor: colors.border, marginTop: spacing.xs },
    sheetCancelText: { color: colors.textMuted, fontSize: fontSize.md, textAlign: 'center', flex: 1 },
    /* report modal */
    modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
    reportCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        padding: spacing.lg,
        gap: spacing.sm,
    },
    reportTitle: { fontSize: fontSize.lg, fontWeight: '700', color: colors.text },
    reportSubtitle: { fontSize: fontSize.sm, color: colors.textMuted, marginTop: spacing.xs },
    reasonList: { gap: 2 },
    reasonRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingVertical: spacing.sm,
    },
    reasonLabel: { fontSize: fontSize.sm, color: colors.text, flex: 1 },
    reportInput: {
        minHeight: 70,
        backgroundColor: colors.bg,
        borderRadius: radius.md,
        padding: spacing.sm,
        fontSize: fontSize.sm,
        color: colors.text,
        textAlignVertical: 'top',
        borderWidth: 1,
        borderColor: colors.border,
        marginTop: spacing.sm,
    },
    reportActions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
    reportBtn: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.md, alignItems: 'center' },
    reportCancelBtn: { backgroundColor: colors.bg },
    reportCancelText: { color: colors.text, fontWeight: '600' },
    reportSubmitBtn: { backgroundColor: colors.primary },
    reportSubmitText: { color: colors.white, fontWeight: '700' },
});
