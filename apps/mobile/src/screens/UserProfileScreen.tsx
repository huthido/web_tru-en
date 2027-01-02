import React, { useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Modal,
    Pressable,
    ScrollView,
    Share,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { Image } from 'expo-image';
import { fontSize, radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { AuthorsService } from '@/lib/api/authors.service';
import { StoryCover } from '@/components/StoryCover';
import { VerifiedBadge } from '@/components/VerifiedBadge';
import { DonateModal } from '@/components/DonateModal';
import { ReportModal } from '@/components/ReportModal';
import { listPaintingsByAuthor, type Painting } from '@/lib/api/paintings.service';
import { PaintingDetail } from '@/screens/PaintingsScreen';
import { getUserArtFeed } from '@/lib/api/art.service';
import { formatNumber } from '@/lib/format';
import { useAuth } from '@/contexts/auth-context';
import type { RootNavigation, RootStackParamList } from '@/navigation/types';

/** Bề rộng card mong muốn — suy ra số cột theo bề ngang cửa sổ thực tế. */
const TARGET_ITEM_W = 190;

/**
 * Trang cá nhân /u/[username] phiên bản mobile. Header card kiểu MXH +
 * 2 CTA (Theo dõi · Donate yêu) + tab Tác phẩm.
 */
export const UserProfileScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { width } = useWindowDimensions();
    // Grid tối thiểu 2 cột (điện thoại dọc), tự nới ra khi xoay ngang / tablet.
    const itemWidth = useMemo(() => {
        const available = width - spacing.lg * 2;
        const cols = Math.max(2, Math.floor((available + spacing.md) / (TARGET_ITEM_W + spacing.md)));
        return Math.floor((available - spacing.md * (cols - 1)) / cols);
    }, [width]);
    const artCell = Math.floor((width - spacing.lg * 2 - 6 * 2) / 3);
    const route = useRoute<RouteProp<RootStackParamList, 'UserProfile'>>();
    const nav = useNavigation<RootNavigation>();
    const qc = useQueryClient();
    const { user: me } = useAuth();
    const username = route.params.username;

    const profileQ = useQuery({
        queryKey: ['author', 'profile', username],
        queryFn: () => AuthorsService.getProfileByUsername(username),
    });

    const [tab, setTab] = useState<'truyen' | 'tranh' | 'nghe-thuat'>('truyen');
    const [page, setPage] = useState(1);
    const [donateOpen, setDonateOpen] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    const [openPainting, setOpenPainting] = useState<Painting | null>(null);
    const [lightbox, setLightbox] = useState<string | null>(null);

    const storiesQ = useQuery({
        queryKey: ['author', 'stories', profileQ.data?.id, page],
        queryFn: () => AuthorsService.listStories(profileQ.data!.id, page, 20),
        enabled: !!profileQ.data?.id && tab === 'truyen',
    });
    const paintingsQ = useQuery({
        queryKey: ['author', 'paintings', profileQ.data?.id],
        queryFn: () => listPaintingsByAuthor(profileQ.data!.id, 1, 30),
        enabled: !!profileQ.data?.id && tab === 'tranh',
    });
    const artQ = useQuery({
        queryKey: ['author', 'art', profileQ.data?.id],
        queryFn: () => getUserArtFeed(profileQ.data!.id, undefined, 30),
        enabled: !!profileQ.data?.id && tab === 'nghe-thuat',
    });

    const [optimisticFollow, setOptimisticFollow] = useState<boolean | null>(null);
    const followMut = useMutation({
        mutationFn: (id: string) => AuthorsService.toggleFollow(id),
        onSuccess: (r) => {
            setOptimisticFollow(r.following);
            qc.invalidateQueries({ queryKey: ['author', 'profile', username] });
        },
        onError: () => setOptimisticFollow(null),
    });

    if (profileQ.isLoading || !profileQ.data) {
        return (
            <View style={styles.center}>
                <ActivityIndicator color={colors.primary} />
            </View>
        );
    }

    const profile = profileQ.data;
    const isMe = !!me && me.id === profile.id;
    const following = optimisticFollow ?? profile.isFollowing;

    const onDonate = () => setDonateOpen(true);

    // Chia sẻ trang cá nhân qua khay chia sẻ hệ điều hành (đã gồm FB/Zalo/
    // Telegram/copy...). URL trỏ về bản web canonical.
    const onShare = async () => {
        const url = `https://yeuyeu.net/u/${encodeURIComponent(profile.profileSlug || username)}`;
        try {
            await Share.share({
                message: `Trang cá nhân của ${profile.displayName || profile.username} trên YÊU: ${url}`,
                url,
            });
        } catch {
            /* user huỷ — bỏ qua */
        }
    };

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <View style={styles.headerCard}>
                <View style={styles.headerTop}>
                    <View style={styles.avatarWrap}>
                        {profile.avatar ? (
                            <Image source={{ uri: profile.avatar }} style={styles.avatarImage} contentFit="cover" />
                        ) : (
                            <View style={styles.avatarFallback}>
                                <Ionicons name="person" size={48} color={colors.onSurfaceVariant} />
                            </View>
                        )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            <Text style={styles.name} numberOfLines={1}>
                                {profile.displayName || profile.username}
                            </Text>
                            <VerifiedBadge show={profile.isVerified} size={18} />
                        </View>
                        <Text style={styles.handle}>@{profile.username}</Text>
                        {profile.bio ? (
                            <Text style={styles.bio} numberOfLines={3}>
                                {profile.bio}
                            </Text>
                        ) : null}
                    </View>
                </View>

                <View style={styles.statsRow}>
                    <Stat icon="book" label="truyện" value={profile.publishedStoriesCount} />
                    <Stat icon="eye" label="lượt xem" value={profile.totalViews} />
                    <Stat
                        icon="people"
                        label="người theo dõi"
                        value={profile.authorFollowerCount}
                        onPress={isMe ? () => nav.navigate('Followers') : undefined}
                    />
                </View>

                {isMe ? (
                    <View style={styles.ctaRow}>
                        <Pressable
                            onPress={() => nav.navigate('EditProfile')}
                            style={[styles.ctaBtn, styles.ctaBtnPrimary]}
                        >
                            <Ionicons name="create-outline" size={16} color={colors.onPrimary} />
                            <Text style={[styles.ctaText, styles.ctaTextPrimary]}>Chỉnh sửa hồ sơ</Text>
                        </Pressable>
                        <Pressable onPress={onShare} style={[styles.ctaBtn, styles.ctaBtnGhost]}>
                            <Ionicons name="share-social-outline" size={16} color={colors.onSurface} />
                            <Text style={[styles.ctaText, styles.ctaTextGhost]}>Chia sẻ</Text>
                        </Pressable>
                    </View>
                ) : (
                    <View style={styles.ctaRow}>
                        <Pressable
                            onPress={() => followMut.mutate(profile.id)}
                            disabled={followMut.isPending}
                            style={[styles.ctaBtn, following ? styles.ctaBtnGhost : styles.ctaBtnPrimary]}
                        >
                            <Ionicons
                                name={following ? 'person' : 'person-add'}
                                size={16}
                                color={following ? colors.onSurface : colors.onPrimary}
                            />
                            <Text style={[styles.ctaText, following ? styles.ctaTextGhost : styles.ctaTextPrimary]}>
                                {following ? 'Đang theo dõi' : 'Theo dõi'}
                            </Text>
                        </Pressable>

                        <Pressable
                            onPress={onDonate}
                            style={[styles.ctaBtn, styles.ctaBtnGhost]}
                        >
                            <Ionicons name="heart" size={16} color={colors.onSurface} />
                            <Text style={[styles.ctaText, styles.ctaTextGhost]}>Ủng hộ</Text>
                        </Pressable>

                        <Pressable onPress={onShare} style={[styles.ctaBtn, styles.ctaBtnGhost]}>
                            <Ionicons name="share-social-outline" size={16} color={colors.onSurface} />
                            <Text style={[styles.ctaText, styles.ctaTextGhost]}>Chia sẻ</Text>
                        </Pressable>
                    </View>
                )}

                {!isMe && me ? (
                    <Pressable
                        onPress={() => setReportOpen(true)}
                        hitSlop={8}
                        style={styles.reportLink}
                        accessibilityLabel="Báo cáo người dùng"
                    >
                        <Ionicons name="flag-outline" size={14} color={colors.onSurfaceVariant} />
                        <Text style={styles.reportLinkText}>Báo cáo người dùng này</Text>
                    </Pressable>
                ) : null}
            </View>

            {isMe ? (
                <View style={styles.shortcutBox}>
                    <Text style={styles.shortcutTitle}>Quản lý sáng tác của bạn</Text>
                    <View style={styles.shortcutGrid}>
                        <Pressable style={[styles.shortcutBtn, styles.shortcutPrimary]} onPress={() => nav.navigate('CreateStory')}>
                            <Ionicons name="cloud-upload-outline" size={16} color={colors.onPrimary} />
                            <Text style={[styles.shortcutText, { color: colors.onPrimary }]}>Đăng truyện mới</Text>
                        </Pressable>
                        <Pressable style={styles.shortcutBtn} onPress={() => nav.navigate('MyStories')}>
                            <Ionicons name="grid-outline" size={16} color={colors.onSurface} />
                            <Text style={styles.shortcutText}>Kênh tác giả</Text>
                        </Pressable>
                        <Pressable style={styles.shortcutBtn} onPress={() => nav.navigate('Earnings')}>
                            <Ionicons name="wallet-outline" size={16} color={colors.onSurface} />
                            <Text style={styles.shortcutText}>Kiếm tiền</Text>
                        </Pressable>
                        <Pressable style={styles.shortcutBtn} onPress={() => nav.navigate('Settings')}>
                            <Ionicons name="settings-outline" size={16} color={colors.onSurface} />
                            <Text style={styles.shortcutText}>Cài đặt</Text>
                        </Pressable>
                    </View>
                    <Text style={styles.shortcutHint}>
                        Muốn sửa một truyện: mở truyện đó, thanh “Bạn là tác giả” sẽ có nút Sửa truyện / Thêm chương.
                    </Text>
                </View>
            ) : null}

            <Text style={styles.sectionTitle}>Tác phẩm đã đăng</Text>

            <View style={styles.tabRow}>
                {([
                    { key: 'truyen', label: 'Truyện', icon: 'book-outline' },
                    { key: 'tranh', label: 'Tranh', icon: 'color-palette-outline' },
                    { key: 'nghe-thuat', label: 'Nghệ thuật', icon: 'image-outline' },
                ] as const).map((t) => {
                    const active = tab === t.key;
                    return (
                        <Pressable
                            key={t.key}
                            onPress={() => setTab(t.key)}
                            style={[styles.tabChip, active && styles.tabChipActive]}
                        >
                            <Ionicons name={t.icon} size={16} color={active ? colors.onPrimary : colors.onSurfaceVariant} />
                            <Text style={[styles.tabChipText, active && { color: colors.onPrimary }]}>{t.label}</Text>
                        </Pressable>
                    );
                })}
            </View>

            {tab === 'truyen' ? (
                storiesQ.isLoading ? (
                    <ActivityIndicator color={colors.primary} />
                ) : !storiesQ.data?.data.length ? (
                    <Text style={styles.empty}>{isMe ? 'Bạn chưa đăng truyện nào.' : 'Tác giả chưa đăng truyện nào.'}</Text>
                ) : (
                    <>
                        <View style={styles.grid}>
                            {storiesQ.data.data.map((s) => (
                                <Pressable
                                    key={s.id}
                                    style={[styles.gridItem, { width: itemWidth }]}
                                    onPress={() => nav.navigate('StoryDetail', { slug: s.slug })}
                                >
                                    <StoryCover uri={s.coverImage ?? undefined} width={itemWidth} />
                                    <Text style={styles.itemTitle} numberOfLines={2}>{s.title}</Text>
                                    <View style={styles.itemMeta}>
                                        <Ionicons name="eye-outline" size={12} color={colors.onSurfaceVariant} />
                                        <Text style={styles.itemMetaText}>{formatNumber(s.viewCount)}</Text>
                                        {s.ratingCount > 0 ? (
                                            <>
                                                <Ionicons name="star" size={12} color={colors.primary} style={{ marginLeft: 6 }} />
                                                <Text style={styles.itemMetaText}>{s.rating.toFixed(1)}</Text>
                                            </>
                                        ) : null}
                                    </View>
                                </Pressable>
                            ))}
                        </View>
                        {(storiesQ.data.meta?.totalPages ?? 1) > 1 ? (
                            <View style={styles.pager}>
                                <Pressable
                                    style={[styles.pagerBtn, page === 1 && { opacity: 0.5 }]}
                                    disabled={page === 1}
                                    onPress={() => setPage((p) => Math.max(1, p - 1))}
                                >
                                    <Ionicons name="chevron-back" size={18} color={colors.onSurfaceVariant} />
                                </Pressable>
                                <Text style={styles.pagerText}>
                                    Trang <Text style={styles.pagerBold}>{page}</Text> / {storiesQ.data.meta.totalPages}
                                </Text>
                                <Pressable
                                    style={[styles.pagerBtn, page >= storiesQ.data.meta.totalPages && { opacity: 0.5 }]}
                                    disabled={page >= storiesQ.data.meta.totalPages}
                                    onPress={() => setPage((p) => p + 1)}
                                >
                                    <Ionicons name="chevron-forward" size={18} color={colors.onSurfaceVariant} />
                                </Pressable>
                            </View>
                        ) : null}
                    </>
                )
            ) : tab === 'tranh' ? (
                paintingsQ.isLoading ? (
                    <ActivityIndicator color={colors.primary} />
                ) : !paintingsQ.data?.items.length ? (
                    <Text style={styles.empty}>{isMe ? 'Bạn chưa đăng tranh nào.' : 'Tác giả chưa đăng tranh nào.'}</Text>
                ) : (
                    <View style={styles.grid}>
                        {paintingsQ.data.items.map((p) => (
                            <Pressable key={p.id} style={[styles.gridItem, { width: itemWidth }]} onPress={() => setOpenPainting(p)}>
                                <Image source={{ uri: p.imageUrl }} style={{ width: itemWidth, height: itemWidth, borderRadius: radius.md }} contentFit="cover" />
                                <Text style={styles.itemTitle} numberOfLines={2}>{p.title}</Text>
                                <View style={styles.itemMeta}>
                                    <Ionicons name="heart-outline" size={12} color={colors.onSurfaceVariant} />
                                    <Text style={styles.itemMetaText}>{formatNumber(p.likeCount)}</Text>
                                </View>
                            </Pressable>
                        ))}
                    </View>
                )
            ) : artQ.isLoading ? (
                <ActivityIndicator color={colors.primary} />
            ) : !artQ.data?.items.length ? (
                <Text style={styles.empty}>{isMe ? 'Bạn chưa đăng ảnh nghệ thuật nào.' : 'Tác giả chưa đăng ảnh nghệ thuật nào.'}</Text>
            ) : (
                <View style={styles.artGrid}>
                    {artQ.data.items.map((p) => (
                        <Pressable
                            key={p.id}
                            onPress={() => (p.imageUrl ? setLightbox(p.imageUrl) : Alert.alert('Bài đăng', p.caption ?? ''))}
                        >
                            {p.imageUrl ? (
                                <Image
                                    source={{ uri: p.imageUrl }}
                                    style={[styles.artCell, { width: artCell, height: artCell }]}
                                    contentFit="cover"
                                />
                            ) : (
                                <View style={[styles.artCell, styles.artTextCell, { width: artCell, height: artCell }]}>
                                    <Text style={styles.artText} numberOfLines={5}>{p.caption}</Text>
                                </View>
                            )}
                        </Pressable>
                    ))}
                </View>
            )}

            {openPainting ? (
                <PaintingDetail
                    painting={openPainting}
                    currentUserId={me?.id}
                    onClose={() => setOpenPainting(null)}
                />
            ) : null}
            <Modal visible={!!lightbox} transparent animationType="fade" onRequestClose={() => setLightbox(null)}>
                <Pressable style={styles.lightbox} onPress={() => setLightbox(null)}>
                    {lightbox ? (
                        <Image source={{ uri: lightbox }} style={styles.lightboxImg} contentFit="contain" />
                    ) : null}
                </Pressable>
            </Modal>

            <DonateModal
                visible={donateOpen}
                onClose={() => setDonateOpen(false)}
                authorId={profile.id}
                authorName={profile.displayName || profile.username}
            />

            <ReportModal
                visible={reportOpen}
                targetType="USER"
                targetId={profile.id}
                title="Báo cáo người dùng"
                subtitle={`@${profile.username}`}
                onClose={() => setReportOpen(false)}
            />
        </ScrollView>
    );
};

function Stat({ icon, label, value, onPress }: { icon: any; label: string; value: number; onPress?: () => void }) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const content = (
        <>
            <Ionicons name={icon} size={14} color={onPress ? colors.primary : colors.onSurfaceVariant} />
            <Text style={styles.statValue}>{formatNumber(value)}</Text>
            <Text style={[styles.statLabel, onPress && { color: colors.primary }]}>{label}</Text>
            {onPress ? <Ionicons name="chevron-forward" size={12} color={colors.primary} /> : null}
        </>
    );
    return onPress ? (
        <Pressable style={styles.stat} onPress={onPress}>{content}</Pressable>
    ) : (
        <View style={styles.stat}>{content}</View>
    );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.surface },
    content: { padding: spacing.lg, gap: spacing.md },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    headerCard: {
        backgroundColor: colors.surfaceContainerLowest,
        borderRadius: radius.lg,
        padding: spacing.lg,
        gap: spacing.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    headerTop: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
    avatarWrap: { width: 96, height: 96, borderRadius: 48, overflow: 'hidden', backgroundColor: colors.surfaceContainer },
    avatarImage: { width: 96, height: 96 },
    avatarFallback: {
        width: 96,
        height: 96,
        backgroundColor: colors.surfaceContainer,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 48,
    },
    name: { ...typography.headlineLg, color: colors.onSurface, fontSize: 22 },
    handle: { ...typography.bodySm, color: colors.onSurfaceVariant },
    bio: { ...typography.bodyMd, color: colors.onSurface, marginTop: spacing.xs },
    statsRow: { flexDirection: 'row', gap: spacing.md },
    stat: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    statValue: { ...typography.bodyMd, color: colors.onSurface, fontFamily: 'Inter_700Bold' },
    statLabel: { ...typography.bodySm, color: colors.onSurfaceVariant },
    ctaRow: { flexDirection: 'row', gap: spacing.sm },
    reportLink: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end' },
    reportLinkText: { ...typography.bodySm, color: colors.onSurfaceVariant },
    ctaBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        flex: 1,
        paddingVertical: 10,
        borderRadius: radius.md,
        borderWidth: 1,
    },
    ctaBtnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
    ctaBtnGhost: { backgroundColor: colors.surfaceContainer, borderColor: colors.outlineVariant },
    ctaBtnDisabled: { backgroundColor: colors.surfaceContainer, borderColor: colors.outlineVariant, opacity: 0.5 },
    ctaText: { ...typography.labelMd, fontFamily: 'Inter_500Medium' },
    ctaTextPrimary: { color: colors.onPrimary },
    ctaTextGhost: { color: colors.onSurface },
    shortcutBox: {
        borderRadius: radius.lg, borderWidth: 1, borderColor: colors.primary,
        backgroundColor: colors.primaryContainer, padding: spacing.md, gap: spacing.sm,
    },
    shortcutTitle: { ...typography.labelMd, color: colors.onSurface, fontFamily: 'Inter_700Bold' },
    shortcutGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    shortcutBtn: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
        width: '48%', flexGrow: 1, paddingVertical: 10, borderRadius: radius.md,
        backgroundColor: colors.surfaceContainer, borderWidth: 1, borderColor: colors.outlineVariant,
    },
    shortcutPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
    shortcutText: { ...typography.labelMd, color: colors.onSurface, fontFamily: 'Inter_500Medium' },
    shortcutHint: { ...typography.bodySm, fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.outlineVariant },
    tabChip: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill,
        backgroundColor: colors.surfaceContainerHigh,
    },
    tabChipActive: { backgroundColor: colors.primary },
    tabChipText: { ...typography.labelMd, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
    pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, marginTop: spacing.md },
    pagerBtn: { padding: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.outlineVariant, backgroundColor: colors.surfaceContainer },
    pagerText: { ...typography.bodySm, color: colors.onSurfaceVariant },
    pagerBold: { color: colors.onSurface, fontFamily: 'Inter_700Bold' },
    lightbox: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' },
    lightboxImg: { width: '100%', height: '85%' },
    artGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    artCell: { borderRadius: radius.md, backgroundColor: colors.surfaceContainer },
        artTextCell: { alignItems: 'center', justifyContent: 'center', padding: spacing.xs },
        artText: { ...typography.bodySm, color: colors.onSurface, textAlign: 'center' },
    sectionTitle: { ...typography.headlineSm, color: colors.onSurface, fontSize: 16, marginTop: spacing.sm },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    gridItem: {},
    itemTitle: { ...typography.bodySm, color: colors.onSurface, marginTop: spacing.xs, fontFamily: 'Inter_500Medium' },
    itemMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
    itemMetaText: { ...typography.bodySm, fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    empty: { ...typography.bodyMd, color: colors.onSurfaceVariant, textAlign: 'center', paddingVertical: spacing.lg },
});
