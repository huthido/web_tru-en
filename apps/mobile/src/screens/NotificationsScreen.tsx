import React, { useMemo, useState } from 'react';
import {
    FlatList,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { RootNavigation } from '@/navigation/types';
import { fontSize, radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { describeError } from '@/lib/error';
import {
    useMarkAllAsRead,
    useMarkAsRead,
    useNotifications,
} from '@/lib/hooks/notifications';
import type { Notification, NotificationType } from '@/lib/api/notifications.service';
import { EmptyView, ErrorView, Loading } from '@/components/ui';

type IoniconName = keyof typeof Ionicons.glyphMap;

const makeTypeMeta = (
    colors: ThemeColors,
): Record<NotificationType, { icon: IoniconName; tint: string }> => ({
    STORY_NEW_CHAPTER: { icon: 'book', tint: colors.primary },
    STORY_APPROVED: { icon: 'checkmark-circle', tint: colors.success },
    STORY_REJECTED: { icon: 'close-circle', tint: colors.error },
    DONATION_RECEIVED: { icon: 'heart', tint: '#D81B60' },
    CHAPTER_PURCHASED: { icon: 'cart', tint: colors.coin },
    STORY_PURCHASED: { icon: 'library', tint: colors.coin },
    WITHDRAWAL_PROCESSED: { icon: 'cash', tint: colors.success },
    COIN_TRANSFER_RECEIVED: { icon: 'swap-horizontal', tint: colors.coin },
    COIN_DEPOSITED: { icon: 'arrow-down-circle', tint: colors.success },
    COMMENT_REPLY: { icon: 'chatbubble', tint: colors.tertiary },
    FEEDBACK_REPLY: { icon: 'mail-open', tint: colors.primary },
    SYSTEM: { icon: 'megaphone', tint: colors.onSurfaceVariant },
});

const TYPE_LABEL: Record<string, string> = {
    STORY_APPROVED: 'Truyện được duyệt',
    STORY_REJECTED: 'Truyện bị từ chối',
    STORY_NEW_CHAPTER: 'Chương mới',
    DONATION_RECEIVED: 'Nhận ủng hộ',
    CHAPTER_PURCHASED: 'Bán chương',
    STORY_PURCHASED: 'Bán truyện',
    WITHDRAWAL_PROCESSED: 'Rút yêu',
    COIN_TRANSFER_RECEIVED: 'Nhận yêu',
    COIN_DEPOSITED: 'Nạp yêu',
    COMMENT_REPLY: 'Trả lời bình luận',
    FEEDBACK_REPLY: 'Trả lời góp ý',
    SYSTEM: 'Thông báo',
};
const PRIORITY_LABEL: Record<string, string> = {
    LOW: 'Thấp',
    NORMAL: 'Bình thường',
    HIGH: 'Cao',
    URGENT: 'Khẩn cấp',
};

function NotificationRow({
    item,
    onPress,
    onMarkRead,
}: {
    item: Notification;
    onPress: (item: Notification) => void;
    onMarkRead: (item: Notification) => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const TYPE_META = useMemo(() => makeTypeMeta(colors), [colors]);
    const meta = TYPE_META[item.type] ?? TYPE_META.SYSTEM;
    const priority: string = (item as any).priority ?? 'NORMAL';
    const pTint =
        priority === 'URGENT' ? colors.error : priority === 'HIGH' ? '#EA580C' : priority === 'LOW' ? colors.onSurfaceVariant : colors.primary;
    return (
        <Pressable
            onPress={() => onPress(item)}
            style={[styles.row, !item.isRead && styles.rowUnread]}
        >
            <View style={[styles.iconWrap, { backgroundColor: meta.tint + '1A' }]}>
                <Ionicons name={meta.icon} size={20} color={meta.tint} />
            </View>
            <View style={styles.body}>
                <Text style={styles.title}>{item.title}</Text>
                <View style={styles.badges}>
                    <View style={[styles.badge, { backgroundColor: pTint + '1A' }]}>
                        <Text style={[styles.badgeText, { color: pTint }]}>
                            {PRIORITY_LABEL[priority] ?? priority}
                        </Text>
                    </View>
                    <View style={[styles.badge, { backgroundColor: colors.surfaceContainerHigh }]}>
                        <Text style={[styles.badgeText, { color: colors.onSurfaceVariant }]}>
                            {TYPE_LABEL[item.type] ?? item.type}
                        </Text>
                    </View>
                    {!item.isRead ? <View style={styles.unreadDot} /> : null}
                </View>
                {item.body ? <Text style={styles.subtitle}>{item.body}</Text> : null}
                <View style={styles.footRow}>
                    <Text style={styles.time}>
                        {new Date(item.createdAt).toLocaleDateString('vi-VN', {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                        })}
                    </Text>
                    {!item.isRead ? (
                        <Pressable onPress={() => onMarkRead(item)} hitSlop={8}>
                            <Text style={styles.markOne}>Đánh dấu đã đọc</Text>
                        </Pressable>
                    ) : null}
                </View>
            </View>
        </Pressable>
    );
}

export const NotificationsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
    const query = useNotifications(filter);
    const markAsRead = useMarkAsRead();
    const markAllAsRead = useMarkAllAsRead();

    const items = query.data?.pages.flatMap((p) => p.items ?? []).filter((it): it is Notification => it != null) ?? [];

    const handlePress = (item: Notification) => {
        if (!item.isRead) markAsRead.mutate(item.recipientId);
        // Admin trả lời góp ý → mở màn Góp ý, bung sẵn cuộc trao đổi.
        const fb = item.actionUrl?.match(/^\/bao-loi(?:\?id=([^&#]+))?/);
        if (fb) {
            nav.navigate('Feedback', fb[1] ? { openId: decodeURIComponent(fb[1]) } : undefined);
            return;
        }
        const m = item.actionUrl?.match(/\/truyen\/([^/?#]+)(?:\/chuong\/([^/?#]+))?/);
        if (m) {
            if (m[2]) nav.navigate('Reader', { storySlug: m[1], chapterSlug: m[2] });
            else nav.navigate('StoryDetail', { slug: m[1] });
        }
    };

    const hasUnread = items.some((n) => !n.isRead);

    return (
        <View style={styles.screen}>
            <View style={styles.pageHead}>
                <Text style={styles.pageTitle}>Thông báo</Text>
                <Text style={styles.pageSub}>Tất cả thông báo từ hệ thống</Text>
            </View>
            <View style={styles.tabBar}>
                <Pressable
                    onPress={() => setFilter('all')}
                    style={[styles.tab, filter === 'all' && styles.tabActive]}
                >
                    <Text
                        style={[styles.tabText, filter === 'all' && styles.tabTextActive]}
                    >
                        Tất cả
                    </Text>
                </Pressable>
                <Pressable
                    onPress={() => setFilter('unread')}
                    style={[styles.tab, filter === 'unread' && styles.tabActive]}
                >
                    <Text
                        style={[styles.tabText, filter === 'unread' && styles.tabTextActive]}
                    >
                        Chưa đọc
                    </Text>
                </Pressable>
                <Pressable
                    onPress={() => setFilter('read')}
                    style={[styles.tab, filter === 'read' && styles.tabActive]}
                >
                    <Text
                        style={[styles.tabText, filter === 'read' && styles.tabTextActive]}
                    >
                        Đã đọc
                    </Text>
                </Pressable>
                <View style={{ flex: 1 }} />
                {hasUnread ? (
                    <Pressable
                        onPress={() => markAllAsRead.mutate()}
                        disabled={markAllAsRead.isPending}
                        style={styles.markAllBtn}
                        hitSlop={8}
                    >
                        <Text style={styles.markAllText}>
                            {markAllAsRead.isPending ? 'Đang xử lý...' : 'Đánh dấu tất cả đã đọc'}
                        </Text>
                    </Pressable>
                ) : null}
            </View>

            {query.isLoading ? (
                <Loading />
            ) : query.isError ? (
                <ErrorView
                    message={describeError(query.error) || 'Không tải được thông báo'}
                    onRetry={() => query.refetch()}
                />
            ) : items.length === 0 ? (
                <EmptyView icon="notifications-off-outline" message={filter === 'unread' ? 'Không có thông báo chưa đọc' : filter === 'read' ? 'Không có thông báo đã đọc' : 'Chưa có thông báo nào'} />
            ) : (
                <FlatList
                    data={items}
                    keyExtractor={(it) => it.recipientId}
                    renderItem={({ item }) => (
                        <NotificationRow
                            item={item}
                            onPress={handlePress}
                            onMarkRead={(n) => markAsRead.mutate(n.recipientId)}
                        />
                    )}
                    contentContainerStyle={styles.list}
                    refreshControl={
                        <RefreshControl
                            refreshing={query.isRefetching && !query.isFetchingNextPage}
                            onRefresh={() => query.refetch()}
                            tintColor={colors.primary}
                            colors={[colors.primary]}
                        />
                    }
                    onEndReached={() => {
                        if (query.hasNextPage && !query.isFetchingNextPage) {
                            query.fetchNextPage();
                        }
                    }}
                    onEndReachedThreshold={0.3}
                    ListFooterComponent={
                        query.isFetchingNextPage ? (
                            <View style={styles.footerLoader}>
                                <Loading />
                            </View>
                        ) : null
                    }
                />
            )}
        </View>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    tabBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        paddingHorizontal: spacing.lg,
        paddingBottom: spacing.sm,
        backgroundColor: colors.surfaceContainerLowest,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.outlineVariant,
    },
    tab: {
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainerLow,
    },
    tabActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    tabText: { ...typography.labelMd, color: colors.onSurfaceVariant },
    tabTextActive: { color: colors.onPrimary, fontFamily: 'Inter_700Bold' },
    markAllBtn: { paddingHorizontal: spacing.sm },
    markAllText: { color: colors.primary, fontSize: fontSize.xs, fontFamily: 'Inter_700Bold' },
    list: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xxl },
    row: {
        flexDirection: 'row',
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.lg,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        alignItems: 'flex-start',
    },
    rowUnread: { backgroundColor: colors.primaryContainer, borderColor: colors.primaryContainer },
    iconWrap: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    body: { flex: 1, gap: 2 },
    title: { fontFamily: 'BeVietnamPro_600SemiBold', fontSize: 16, color: colors.onSurface },
    badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginVertical: 4 },
    badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 },
    badgeText: { fontFamily: 'Inter_500Medium', fontSize: 11 },
    footRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
    markOne: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.primary },
    pageHead: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm, backgroundColor: colors.surfaceContainerLowest },
    pageTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 24, color: colors.onSurface, marginBottom: 4 },
    pageSub: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    subtitle: { ...typography.bodySm, color: colors.onSurfaceVariant },
    time: { ...typography.bodySm, fontSize: fontSize.xs, color: colors.onSurfaceVariant, marginTop: 2 },
    unreadDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: colors.primary,
    },
    footerLoader: { paddingVertical: spacing.md },
});
