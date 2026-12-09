import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Image,
    Linking,
    Modal,
    Pressable,
    RefreshControl,
    ScrollView,
    Share,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigation, useRoute } from '@react-navigation/native';
import { radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { PaintingsApi, type Painting } from '@/lib/api/paintings.service';
import { useAuth } from '@/contexts/auth-context';
import type { RootNavigation } from '@/navigation/types';
import { ReportsApi, REPORT_REASONS, type ReportReason } from '@/lib/api/reports.service';
import { describeError } from '@/lib/error';
import { EmptyView, ErrorView, Loading } from '@/components/ui';
import { useTabBarSpace } from '@/components/MainTabBar';
import { PaintingFormModal } from '@/components/paintings/PaintingFormModal';

const GAP = spacing.md;

const priceText = (p: Painting) =>
    p.price != null ? `${p.price.toLocaleString('vi-VN')} đ` : 'Thương lượng';

const httpUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : null);

/** Tranh đã đếm lượt xem trong phiên này (khớp web). */
const viewed = new Set<string>();

/** Màn "Tranh" — gian hàng tranh, tương ứng /tranh trên web. */
export const PaintingsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const tabBarSpace = useTabBarSpace();
    const { user } = useAuth();
    const [selected, setSelected] = useState<Painting | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [posting, setPosting] = useState(false);
    const route = useRoute<any>();
    const deepId: string | undefined = route.params?.tranh ?? route.params?.id;

    // Deep link /tranh?tranh=<id> → mở thẳng chi tiết tranh.
    useEffect(() => {
        if (!deepId) return;
        let cancelled = false;
        PaintingsApi.getOne(deepId)
            .then((p) => {
                if (!cancelled && p) setSelected(p);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [deepId]);

    const query = useInfiniteQuery({
        queryKey: ['paintings', 'list'],
        initialPageParam: 1,
        queryFn: ({ pageParam }) => PaintingsApi.list(pageParam),
        getNextPageParam: (last) =>
            last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined,
    });

    const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await query.refetch();
        setRefreshing(false);
    }, [query]);

    if (query.isLoading) return <Loading />;
    if (query.isError && items.length === 0) {
        return <ErrorView message={describeError(query.error)} onRetry={() => query.refetch()} />;
    }

    return (
        <View style={styles.screen}>
            <FlatList
                data={items}
                keyExtractor={(p) => p.id}
                numColumns={2}
                columnWrapperStyle={{ gap: GAP }}
                contentContainerStyle={[styles.list, { paddingBottom: tabBarSpace }]}
                ListHeaderComponent={
                    <View>
                    <View style={styles.head}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.title}>Gian hàng tranh</Text>
                            <Text style={styles.subtitle}>Mua bán tranh nghệ thuật từ cộng đồng</Text>
                        </View>
                        <Pressable
                            style={styles.postBtn}
                            onPress={() => {
                                if (!user) Alert.alert('Đăng nhập', 'Đăng nhập để đăng tranh nhé');
                                else setPosting(true);
                            }}
                        >
                            <Ionicons name="add" size={16} color={colors.onPrimary} />
                            <Text style={styles.postBtnText}>Đăng tranh</Text>
                        </Pressable>
                    </View>
                    <Text style={styles.physicalNote}>
                        Chỉ bán tranh thật (tác phẩm vật lý). Giao dịch do người mua và người bán tự thoả thuận bên ngoài ứng dụng, YÊU không thu tiền hay xử lý thanh toán.
                    </Text>
                    </View>
                }
                ListEmptyComponent={<EmptyView icon="image-outline" message="Chưa có tranh nào" />}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        tintColor={colors.primary}
                        colors={[colors.primary]}
                    />
                }
                onEndReachedThreshold={0.6}
                onEndReached={() => {
                    if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
                }}
                ListFooterComponent={
                    query.isFetchingNextPage ? (
                        <ActivityIndicator style={{ marginVertical: spacing.lg }} color={colors.primary} />
                    ) : null
                }
                renderItem={({ item }) => (
                    <PaintingCard painting={item} onPress={() => setSelected(item)} />
                )}
            />
            {posting ? <PaintingFormModal onClose={() => setPosting(false)} /> : null}
            {selected ? (
                <PaintingDetail
                    painting={selected}
                    currentUserId={user?.id}
                    onClose={() => setSelected(null)}
                />
            ) : null}
        </View>
    );
};

function PaintingCard({ painting, onPress }: { painting: Painting; onPress: () => void }) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const sold = painting.status === 'SOLD';
    return (
        <Pressable style={styles.card} onPress={onPress}>
            <View style={styles.imageWrap}>
                <Image source={{ uri: painting.imageUrl }} style={styles.image} resizeMode="cover" />
                {sold ? (
                    <View style={styles.soldOverlay}>
                        <Text style={styles.soldText}>Đã bán</Text>
                    </View>
                ) : null}
            </View>
            <View style={styles.cardBody}>
                <Text numberOfLines={1} style={styles.cardTitle}>
                    {painting.title}
                </Text>
                <Text numberOfLines={1} style={styles.cardAuthor}>
                    {painting.author.displayName || painting.author.username}
                </Text>
                <Text style={[styles.cardPrice, sold && styles.cardPriceSold]}>{priceText(painting)}</Text>
                <View style={styles.statRow}>
                    <Ionicons name="heart-outline" size={14} color={colors.onSurfaceVariant} />
                    <Text style={styles.stat}>{painting.likeCount}</Text>
                    <Ionicons name="eye-outline" size={14} color={colors.onSurfaceVariant} />
                    <Text style={styles.stat}>{painting.viewCount}</Text>
                </View>
            </View>
        </Pressable>
    );
}

export function PaintingDetail({
    painting,
    currentUserId,
    onClose,
}: {
    painting: Painting;
    currentUserId?: string;
    onClose: () => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();
    const [editing, setEditing] = useState(false);
    const [isSold, setIsSold] = useState(painting.status === 'SOLD');
    const [liked, setLiked] = useState(!!painting.likedByMe);
    const [likeCount, setLikeCount] = useState(painting.likeCount);
    const [viewCount, setViewCount] = useState(painting.viewCount);
    const [showReport, setShowReport] = useState(false);
    const busy = useRef(false);
    const counted = useRef(false);

    // Đếm 1 lượt xem cho mỗi tranh mỗi phiên (web: +1 hiển thị ngay).
    useEffect(() => {
        if (counted.current) return;
        counted.current = true;
        if (!viewed.has(painting.id)) {
            viewed.add(painting.id);
            setViewCount((v) => v + 1);
            PaintingsApi.view(painting.id).catch(() => undefined);
        }
    }, [painting.id]);

    const toggleLike = async () => {
        if (!currentUserId) {
            Alert.alert('Đăng nhập', 'Đăng nhập để thả tim nhé');
            return;
        }
        if (busy.current) return;
        busy.current = true;
        const next = !liked;
        setLiked(next);
        setLikeCount((c) => Math.max(0, c + (next ? 1 : -1)));
        try {
            const res = await PaintingsApi.toggleLike(painting.id);
            if (res.liked !== next) {
                setLiked(res.liked);
                setLikeCount((c) => Math.max(0, c + (res.liked ? 1 : -1)));
            }
        } catch {
            setLiked(!next);
            setLikeCount((c) => Math.max(0, c + (next ? -1 : 1)));
        } finally {
            busy.current = false;
            qc.invalidateQueries({ queryKey: ['paintings'] });
            qc.invalidateQueries({ queryKey: ['author', 'paintings'] });
        }
    };

    const open = (url: string | null) => {
        if (url) Linking.openURL(url).catch(() => undefined);
    };

    const share = () =>
        Share.share({ message: `${painting.title}\nhttps://yeuyeu.net/tranh?tranh=${painting.id}` }).catch(
            () => undefined,
        );

    const c = painting.contactInfo;
    const phone = c?.phone ? c.phone.replace(/[^\d+]/g, '') : '';
    const zaloUrl = c?.zalo ? httpUrl(c.zalo) ?? `https://zalo.me/${encodeURIComponent(c.zalo)}` : null;
    const fbUrl = c?.facebook ? httpUrl(c.facebook) : null;
    const sold = isSold;
    const isOwner = currentUserId === painting.author.id;
    const authorName = painting.author.displayName || painting.author.username;

    const refreshLists = () => {
        qc.invalidateQueries({ queryKey: ['paintings'] });
        qc.invalidateQueries({ queryKey: ['author', 'paintings'] });
    };

    const markSold = () =>
        Alert.alert('Đánh dấu đã bán', 'Tranh sẽ hiển thị "Đã bán". Tiếp tục?', [
            { text: 'Huỷ', style: 'cancel' },
            {
                text: 'Đồng ý',
                onPress: async () => {
                    try {
                        await PaintingsApi.markSold(painting.id);
                        setIsSold(true);
                        refreshLists();
                    } catch (e) {
                        Alert.alert('Không thực hiện được', describeError(e));
                    }
                },
            },
        ]);

    const remove = () =>
        Alert.alert('Xoá tranh', 'Xoá tranh này vĩnh viễn?', [
            { text: 'Huỷ', style: 'cancel' },
            {
                text: 'Xoá',
                style: 'destructive',
                onPress: async () => {
                    try {
                        await PaintingsApi.remove(painting.id);
                        refreshLists();
                        onClose();
                    } catch (e) {
                        Alert.alert('Không xoá được', describeError(e));
                    }
                },
            },
        ]);

    const messageAuthor = () => {
        onClose();
        const st = nav.getState?.();
        const top = st?.routes?.[st.index ?? 0] as any;
        if (top?.name === 'UserProfile' && top?.params?.username === painting.author.username) return;
        nav.navigate('UserProfile', { username: painting.author.username });
    };

    return (
        <Modal visible animationType="slide" onRequestClose={onClose}>
            <View style={styles.modal}>
                <View style={styles.modalBar}>
                    <Text numberOfLines={1} style={styles.modalTitle}>
                        {painting.title}
                    </Text>
                    <Pressable hitSlop={12} onPress={onClose}>
                        <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
                    </Pressable>
                </View>
                <ScrollView contentContainerStyle={styles.modalBody}>
                    <Image source={{ uri: painting.imageUrl }} style={styles.detailImage} resizeMode="contain" />

                    {/* Tác giả */}
                    <View style={styles.authorRow}>
                        {painting.author.avatar ? (
                            <Image source={{ uri: painting.author.avatar }} style={styles.authorAvatar} />
                        ) : (
                            <View style={[styles.authorAvatar, styles.authorAvatarFallback]}>
                                <Text style={styles.authorAvatarLetter}>{authorName.charAt(0).toUpperCase()}</Text>
                            </View>
                        )}
                        <View>
                            <Text style={styles.detailAuthor}>{authorName}</Text>
                            <Text style={styles.authorRole}>Tác giả</Text>
                        </View>
                    </View>

                    {/* Tương tác */}
                    <View style={styles.actionRow}>
                        <Pressable style={styles.likeBtn} onPress={toggleLike}>
                            <Ionicons
                                name={liked ? 'heart' : 'heart-outline'}
                                size={20}
                                color={liked ? '#f43f5e' : colors.onSurfaceVariant}
                            />
                            <Text style={[styles.likeCount, liked && { color: '#f43f5e' }]}>{likeCount}</Text>
                        </Pressable>
                        <View style={styles.likeBtn}>
                            <Ionicons name="eye-outline" size={20} color={colors.onSurfaceVariant} />
                            <Text style={styles.likeCount}>{viewCount}</Text>
                        </View>
                        <Pressable style={styles.likeBtn} onPress={share}>
                            <Ionicons name="share-social-outline" size={20} color={colors.onSurfaceVariant} />
                            <Text style={styles.likeCount}>Chia sẻ</Text>
                        </Pressable>
                    </View>

                    {/* Giá */}
                    {sold ? (
                        <View style={styles.soldBadge}>
                            <Ionicons name="checkmark-done" size={16} color={colors.onSurfaceVariant} />
                            <Text style={styles.soldBadgeText}>Đã bán</Text>
                        </View>
                    ) : (
                        <Text style={styles.detailPrice}>{priceText(painting)}</Text>
                    )}

                    <Text style={styles.physicalNote}>
                        Đây là tranh thật (tác phẩm vật lý). Người mua và người bán tự thoả thuận giao dịch bên ngoài ứng dụng; YÊU không thu tiền hay xử lý thanh toán.
                    </Text>

                    {painting.description ? (
                        <Text style={styles.detailDesc}>{painting.description}</Text>
                    ) : null}

                    {phone || zaloUrl || fbUrl ? (
                        <View style={styles.contactBox}>
                            <Text style={styles.contactHead}>Liên hệ</Text>
                            {phone ? (
                                <Pressable style={styles.contactRow} onPress={() => open(`tel:${phone}`)}>
                                    <Ionicons name="call-outline" size={16} color={colors.primary} />
                                    <Text style={styles.contactText}>{c?.phone}</Text>
                                </Pressable>
                            ) : null}
                            {zaloUrl ? (
                                <Pressable style={styles.contactRow} onPress={() => open(zaloUrl)}>
                                    <Ionicons name="chatbubble-ellipses-outline" size={16} color="#0068FF" />
                                    <Text style={styles.contactText}>Zalo: {c?.zalo}</Text>
                                </Pressable>
                            ) : null}
                            {fbUrl ? (
                                <Pressable style={styles.contactRow} onPress={() => open(fbUrl)}>
                                    <Ionicons name="logo-facebook" size={16} color="#1877F2" />
                                    <Text style={styles.contactText}>Facebook</Text>
                                </Pressable>
                            ) : null}
                        </View>
                    ) : null}

                    {/* Nhắn tin */}
                    {isOwner ? (
                        <View style={styles.ownerRow}>
                            <Pressable style={styles.ownerBtn} onPress={() => setEditing(true)}>
                                <Ionicons name="create-outline" size={16} color={colors.onSurface} />
                                <Text style={styles.ownerBtnText}>Sửa</Text>
                            </Pressable>
                            {!sold ? (
                                <Pressable style={styles.ownerBtn} onPress={markSold}>
                                    <Ionicons name="checkmark-done" size={16} color={colors.onSurface} />
                                    <Text style={styles.ownerBtnText}>Đã bán</Text>
                                </Pressable>
                            ) : null}
                            <Pressable style={styles.ownerBtn} onPress={remove}>
                                <Ionicons name="trash-outline" size={16} color={colors.error} />
                                <Text style={[styles.ownerBtnText, { color: colors.error }]}>Xoá</Text>
                            </Pressable>
                        </View>
                    ) : null}

                    {!sold && !isOwner ? (
                        <Pressable style={styles.messageBtn} onPress={messageAuthor}>
                            <Ionicons name="chatbox-ellipses-outline" size={16} color={colors.surface} />
                            <Text style={styles.messageBtnText}>Xem trang tác giả</Text>
                        </Pressable>
                    ) : null}

                    {/* Báo cáo vi phạm (Apple §1.2) — không tự báo cáo tranh của mình */}
                    {currentUserId && !isOwner ? (
                        <Pressable style={styles.reportBtn} onPress={() => setShowReport(true)}>
                            <Ionicons name="flag-outline" size={14} color={colors.onSurfaceVariant} />
                            <Text style={styles.reportText}>Báo cáo tranh này</Text>
                        </Pressable>
                    ) : null}
                </ScrollView>
                {editing ? (
                    <PaintingFormModal
                        painting={painting}
                        onClose={() => setEditing(false)}
                        onSaved={onClose}
                    />
                ) : null}
                {showReport ? (
                    <ReportSheet
                        paintingId={painting.id}
                        title={painting.title}
                        onClose={() => setShowReport(false)}
                    />
                ) : null}
            </View>
        </Modal>
    );
}

/** Chọn lý do rồi gửi báo cáo tranh (POST /reports, targetType PAINTING). */
function ReportSheet({
    paintingId,
    title,
    onClose,
}: {
    paintingId: string;
    title: string;
    onClose: () => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const [sending, setSending] = useState(false);

    const send = async (reason: ReportReason) => {
        if (sending) return;
        setSending(true);
        try {
            await ReportsApi.create({ targetType: 'PAINTING', targetId: paintingId, reason });
            Alert.alert('Đã gửi báo cáo', 'Cảm ơn bạn, chúng tôi sẽ xem xét sớm.');
            onClose();
        } catch (e) {
            Alert.alert('Không gửi được', describeError(e));
            setSending(false);
        }
    };

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <Pressable style={styles.sheetBackdrop} onPress={onClose} />
            <View style={styles.sheet}>
                <Text style={styles.sheetTitle}>Báo cáo tranh</Text>
                <Text style={styles.sheetSub} numberOfLines={1}>{title}</Text>
                {REPORT_REASONS.map((r) => (
                    <Pressable key={r.value} style={styles.sheetRow} onPress={() => send(r.value)} disabled={sending}>
                        <Text style={styles.sheetRowText}>{r.label}</Text>
                    </Pressable>
                ))}
            </View>
        </Modal>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        list: { paddingHorizontal: spacing.lg, gap: GAP },
        head: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            paddingTop: spacing.md,
            paddingBottom: spacing.lg,
        },
        postBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: radius.pill,
            backgroundColor: colors.primary,
        },
        postBtnText: { fontFamily: 'Inter_700Bold', fontSize: 13, color: colors.onPrimary },
        ownerRow: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg },
        ownerBtn: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 10,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
        },
        ownerBtnText: { fontFamily: 'Inter_700Bold', fontSize: 13, color: colors.onSurface },
        title: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 20, color: colors.onSurface },
        physicalNote: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, color: colors.onSurfaceVariant, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
        subtitle: { fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.onSurfaceVariant, marginTop: 2 },
        card: {
            flex: 1,
            borderRadius: radius.lg,
            overflow: 'hidden',
            backgroundColor: colors.surfaceContainer,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.outlineVariant,
        },
        imageWrap: { aspectRatio: 4 / 5, backgroundColor: colors.surfaceVariant },
        image: { width: '100%', height: '100%' },
        soldOverlay: {
            ...StyleSheet.absoluteFillObject,
            backgroundColor: 'rgba(0,0,0,0.4)',
            alignItems: 'center',
            justifyContent: 'center',
        },
        soldText: {
            fontFamily: 'Inter_700Bold',
            fontSize: 14,
            color: '#fff',
            backgroundColor: 'rgba(0,0,0,0.7)',
            paddingHorizontal: 12,
            paddingVertical: 4,
            borderRadius: radius.pill,
            overflow: 'hidden',
        },
        cardBody: { padding: spacing.md },
        cardTitle: { fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.onSurface },
        cardAuthor: { fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.onSurfaceVariant, marginTop: 2 },
        cardPrice: { fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.primary, marginTop: 6 },
        cardPriceSold: { color: colors.onSurfaceVariant, textDecorationLine: 'line-through' },
        statRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
        stat: { fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.onSurfaceVariant, marginRight: 8 },

        modal: { flex: 1, backgroundColor: colors.surface },
        modalBar: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: spacing.lg,
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.xxl,
            paddingBottom: spacing.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.outlineVariant,
        },
        modalTitle: { flex: 1, fontFamily: 'Inter_700Bold', fontSize: 16, color: colors.onSurface },
        likeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
        likeCount: { fontFamily: 'Inter_500Medium', fontSize: 14, color: colors.onSurfaceVariant },
        actionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
        modalBody: { paddingBottom: spacing.xxl * 2, gap: spacing.lg },
        detailImage: { width: '100%', height: 360, backgroundColor: colors.surfaceVariant },
        authorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg },
        authorAvatar: { width: 40, height: 40, borderRadius: 20 },
        authorAvatarFallback: {
            backgroundColor: colors.primaryContainer,
            alignItems: 'center',
            justifyContent: 'center',
        },
        authorAvatarLetter: { fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.onPrimaryContainer },
        detailAuthor: { fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.onSurface },
        authorRole: { fontFamily: 'Inter_400Regular', fontSize: 12, color: colors.onSurfaceVariant },
        detailPrice: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 24, color: colors.primary, paddingHorizontal: spacing.lg },
        soldBadge: {
            alignSelf: 'flex-start',
            marginHorizontal: spacing.lg,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 12,
            paddingVertical: 4,
            borderRadius: radius.pill,
            backgroundColor: colors.surfaceVariant,
        },
        soldBadgeText: { fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.onSurfaceVariant },
        detailDesc: {
            fontFamily: 'Inter_400Regular',
            fontSize: 14,
            lineHeight: 22,
            color: colors.onSurfaceVariant,
            paddingHorizontal: spacing.lg,
        },
        contactBox: { gap: spacing.sm, paddingHorizontal: spacing.lg },
        contactHead: {
            fontFamily: 'Inter_700Bold',
            fontSize: 12,
            letterSpacing: 0.6,
            textTransform: 'uppercase',
            color: colors.onSurfaceVariant,
        },
        contactRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
        },
        contactText: { fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.onSurface },
        messageBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            marginHorizontal: spacing.lg,
            paddingVertical: 10,
            borderRadius: radius.md,
            backgroundColor: colors.onSurface,
        },
        messageBtnText: { fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.surface },
        reportBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingVertical: 8,
        },
        reportText: { fontFamily: 'Inter_500Medium', fontSize: 12, color: colors.onSurfaceVariant },
        sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
        sheet: {
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            padding: spacing.lg,
            paddingBottom: spacing.xxl,
        },
        sheetTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, color: colors.onSurface },
        sheetSub: { fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.onSurfaceVariant, marginBottom: spacing.sm },
        sheetRow: {
            paddingVertical: spacing.md,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.outlineVariant,
        },
        sheetRowText: { fontFamily: 'Inter_400Regular', fontSize: 15, color: colors.onSurface },
    });
