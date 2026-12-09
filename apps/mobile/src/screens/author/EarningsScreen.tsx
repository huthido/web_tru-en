import React, { useMemo } from 'react';
import {
    ActivityIndicator,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQueries, useQuery } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { ErrorView } from '@/components/ui';
import { WalletApi, type EarningsBreakdown, type TodayEarnings } from '@/lib/api/wallet.service';
import { MonetizationService } from '@/lib/api/monetization.service';
import { formatNumber } from '@/lib/format';
import { describeError } from '@/lib/error';
import type { RootNavigation } from '@/navigation/types';
import { useTabBarSpace } from '@/components/MainTabBar';

type Tone = { bg: string; border: string };
const TONES: Record<'green' | 'amber' | 'sky' | 'purple', Tone> = {
    green: { bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.35)' },
    amber: { bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.35)' },
    sky: { bg: 'rgba(14,165,233,0.12)', border: 'rgba(14,165,233,0.35)' },
    purple: { bg: 'rgba(168,85,247,0.12)', border: 'rgba(168,85,247,0.35)' },
};

export const EarningsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const tabBarSpace = useTabBarSpace();
    const nav = useNavigation<RootNavigation>();

    // Mọi tác giả đều xem được Trung tâm Kiếm tiền. Eligibility chỉ dùng để
    // hiện banner mời mở khoá tính năng nâng cao (giống web).
    const eligibilityQ = useQuery({
        queryKey: ['monetization', 'eligibility', 'me'],
        queryFn: () => MonetizationService.getMyEligibility(),
        staleTime: 5 * 60 * 1000,
    });
    const showUpgradeBanner = !!eligibilityQ.data && !eligibilityQ.data.eligible;

    const balanceQ = useQuery({
        queryKey: ['wallet', 'balance'],
        queryFn: () => WalletApi.getBalance(),
    });
    const todayQ = useQuery<TodayEarnings>({
        queryKey: ['author', 'earnings', 'today'],
        queryFn: () => WalletApi.myTodayEarnings(),
    });
    const breakdownQs = useQueries({
        queries: [
            { queryKey: ['author', 'earnings', 'donations'], queryFn: () => WalletApi.myDonations() },
            { queryKey: ['author', 'earnings', 'chapter-sales'], queryFn: () => WalletApi.myChapterSales() },
            { queryKey: ['author', 'earnings', 'story-sales'], queryFn: () => WalletApi.myStorySales() },
        ],
    });
    const [donationsQ, chapterSalesQ, storySalesQ] = breakdownQs;

    const refetchAll = () => {
        balanceQ.refetch();
        todayQ.refetch();
        eligibilityQ.refetch();
        breakdownQs.forEach((q) => q.refetch());
    };
    const refreshing =
        balanceQ.isRefetching || todayQ.isRefetching || breakdownQs.some((q) => q.isRefetching);

    const isAnyError = [balanceQ, todayQ, ...breakdownQs].some((q) => q.isError);
    if (isAnyError && !balanceQ.data && !todayQ.data) {
        return (
            <ErrorView
                message={describeError(
                    balanceQ.error ?? todayQ.error ?? donationsQ.error ?? chapterSalesQ.error ?? storySalesQ.error,
                )}
                onRetry={refetchAll}
            />
        );
    }

    const earned = balanceQ.data?.earnedBalance ?? 0;
    const purchased = balanceQ.data?.purchasedBalance ?? 0;
    const total = earned + purchased;

    return (
        <ScrollView
            style={styles.screen}
            contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
            refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={refetchAll} tintColor={colors.primary} />
            }
        >
            {/* Tiêu đề trang */}
            <View>
                <Text style={styles.h1}>Trung tâm Kiếm tiền</Text>
                <Text style={styles.sub}>Quản lý thu nhập và rút xu từ sáng tác của bạn.</Text>
            </View>

            {/* Banner mời mở khoá tính năng nâng cao */}
            {showUpgradeBanner && (
                <View style={styles.upgradeBanner}>
                    <View style={{ flexDirection: 'row', gap: spacing.md }}>
                        <View style={styles.upgradeIcon}>
                            <Ionicons name="sparkles" size={20} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.upgradeTitle}>Mở khoá thêm tính năng nâng cao</Text>
                            <Text style={styles.upgradeSubtitle}>
                                Nhận xu từ quảng cáo, bán chương trả phí, truyện VIP, và gắn tick xanh ✓.
                            </Text>
                        </View>
                    </View>
                    <Pressable style={styles.upgradeBtn} onPress={() => nav.navigate('Eligibility')}>
                        <Text style={styles.upgradeBtnText}>Xem điều kiện</Text>
                        <Ionicons name="arrow-forward" size={16} color={colors.onPrimary} />
                    </Pressable>
                </View>
            )}

            {/* Ví số dư + nút rút xu */}
            <View style={styles.walletCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Ionicons name="wallet-outline" size={20} color={colors.onSurfaceVariant} />
                    <Text style={styles.walletLabel}>Xu đã kiếm — có thể rút</Text>
                </View>
                {balanceQ.isLoading ? (
                    <ActivityIndicator color={colors.primary} style={{ alignSelf: 'flex-start' }} />
                ) : (
                    <Text style={styles.walletValue}>
                        {formatNumber(earned)} <Text style={styles.walletUnit}>coin</Text>
                    </Text>
                )}
                <Text style={styles.walletNote}>
                    Tổng số dư ví: {formatNumber(total)} coin · {formatNumber(purchased)} coin đã nạp
                </Text>
                <Pressable style={styles.withdrawBtn} onPress={() => nav.navigate('Withdrawals')}>
                    <Text style={styles.withdrawText}>Rút xu</Text>
                    <Ionicons name="arrow-up-outline" size={18} color={colors.onPrimary} style={{ transform: [{ rotate: '45deg' }] }} />
                </Pressable>
            </View>

            {/* Doanh thu hôm nay */}
            {todayQ.isLoading ? (
                <View style={styles.card}>
                    <ActivityIndicator color={colors.primary} />
                </View>
            ) : todayQ.data ? (
                <View style={[styles.tinted, { backgroundColor: TONES.green.bg, borderColor: TONES.green.border }]}>
                    <View style={styles.cardHead}>
                        <Ionicons name="trending-up" size={20} color="#059669" />
                        <Text style={styles.cardTitle}>Doanh thu hôm nay</Text>
                    </View>
                    <Text style={styles.bigGreen}>
                        {formatNumber(todayQ.data.total)} <Text style={styles.bigUnit}>coin</Text>
                    </Text>
                    <View style={styles.todayRow}>
                        <Text style={styles.todayItem}>
                            Ủng hộ: <Text style={styles.strong}>{formatNumber(todayQ.data.donationNet)}</Text> (
                            {todayQ.data.counts?.donations ?? 0})
                        </Text>
                        <Text style={styles.todayItem}>
                            Bán chương: <Text style={styles.strong}>{formatNumber(todayQ.data.chapterNet)}</Text> (
                            {todayQ.data.counts?.chapterSales ?? 0})
                        </Text>
                        <Text style={styles.todayItem}>
                            Bán truyện VIP: <Text style={styles.strong}>{formatNumber(todayQ.data.storyNet)}</Text> (
                            {todayQ.data.counts?.storySales ?? 0})
                        </Text>
                    </View>
                    <Text style={styles.tiny}>Tính từ 0h hôm nay · số coin thực nhận (đã trừ phí nền tảng).</Text>
                </View>
            ) : null}

            {/* Thu nhập từ ủng hộ */}
            {donationsQ.isLoading ? (
                <View style={styles.card}>
                    <ActivityIndicator color={colors.primary} />
                </View>
            ) : donationsQ.data ? (
                <SalesCard
                    styles={styles}
                    tone={TONES.amber}
                    iconColor="#d97706"
                    icon="cash-outline"
                    title="Thu nhập từ ủng hộ"
                    subtitle={`${formatNumber(donationsQ.data.donationCount ?? 0)} lượt ủng hộ · phí nền tảng hiện tại ${donationsQ.data.platformFeePercent}%`}
                    grossLabel="Tổng donor đã trả (gross)"
                    data={donationsQ.data}
                    note="Người ủng hộ thấy đầy đủ số coin họ đã donate; phí được trừ tự động trước khi cộng vào ví của bạn. Các donation cũ giữ nguyên mức phí ở thời điểm phát sinh, không bị tính lại khi admin thay đổi tỷ lệ."
                />
            ) : null}

            {/* Thu nhập từ bán chương (ẩn nếu chưa có lượt mua) */}
            {chapterSalesQ.data && (chapterSalesQ.data.salesCount ?? 0) > 0 ? (
                <SalesCard
                    styles={styles}
                    tone={TONES.sky}
                    iconColor="#0284c7"
                    icon="lock-closed-outline"
                    title="Thu nhập từ bán chương"
                    subtitle={`${formatNumber(chapterSalesQ.data.salesCount)} lượt mua · phí nền tảng hiện tại ${chapterSalesQ.data.platformFeePercent}%`}
                    grossLabel="Tổng người mua đã trả (gross)"
                    data={chapterSalesQ.data}
                    note="Người đọc trả số coin bạn đặt cho chương; phí nền tảng được trừ tự động trước khi cộng vào ví của bạn. Các lượt mua cũ giữ nguyên mức phí ở thời điểm phát sinh, không bị tính lại khi admin thay đổi tỷ lệ."
                />
            ) : null}

            {/* Thu nhập từ bán truyện VIP (ẩn nếu chưa có lượt mua) */}
            {storySalesQ.data && (storySalesQ.data.salesCount ?? 0) > 0 ? (
                <SalesCard
                    styles={styles}
                    tone={TONES.purple}
                    iconColor="#9333ea"
                    icon="ribbon-outline"
                    title="Thu nhập từ bán truyện VIP"
                    subtitle={`${formatNumber(storySalesQ.data.salesCount)} lượt mua · phí nền tảng hiện tại ${storySalesQ.data.platformFeePercent}%`}
                    grossLabel="Tổng người mua đã trả (gross)"
                    data={storySalesQ.data}
                    note="Người đọc trả giá bạn đặt cho truyện VIP; phí nền tảng được trừ tự động trước khi cộng vào ví của bạn."
                />
            ) : null}

            {/* Liên kết về quản lý truyện */}
            <Pressable style={styles.link} onPress={() => nav.navigate('MyStories')}>
                <Ionicons name="grid-outline" size={16} color={colors.primary} />
                <Text style={styles.linkText}>Sang Kênh tác giả — quản lý truyện</Text>
            </Pressable>
        </ScrollView>
    );
};

function SalesCard({
    styles,
    tone,
    iconColor,
    icon,
    title,
    subtitle,
    grossLabel,
    data,
    note,
}: {
    styles: ReturnType<typeof makeStyles>;
    tone: Tone;
    iconColor: string;
    icon: keyof typeof Ionicons.glyphMap;
    title: string;
    subtitle: string;
    grossLabel: string;
    data: EarningsBreakdown;
    note: string;
}) {
    return (
        <View style={[styles.tinted, { backgroundColor: tone.bg, borderColor: tone.border }]}>
            <View>
                <View style={styles.cardHead}>
                    <Ionicons name={icon} size={20} color={iconColor} />
                    <Text style={styles.cardTitle}>{title}</Text>
                </View>
                <Text style={styles.tiny}>{subtitle}</Text>
            </View>
            <View style={styles.trio}>
                <View style={styles.trioBox}>
                    <Text style={styles.trioLabel}>Bạn nhận (net)</Text>
                    <Text style={[styles.trioValue, { color: '#059669' }]}>
                        {formatNumber(data.totalNet)} <Text style={styles.trioUnit}>coin</Text>
                    </Text>
                </View>
                <View style={styles.trioBox}>
                    <Text style={styles.trioLabel}>{grossLabel}</Text>
                    <Text style={styles.trioValue}>
                        {formatNumber(data.totalGross)} <Text style={styles.trioUnit}>coin</Text>
                    </Text>
                </View>
                <View style={styles.trioBox}>
                    <Text style={styles.trioLabel}>Phí nền tảng</Text>
                    <Text style={[styles.trioValue, { color: '#b45309' }]}>
                        {formatNumber(data.totalPlatformFee)} <Text style={styles.trioUnit}>coin</Text>
                    </Text>
                </View>
            </View>
            <Text style={styles.note}>{note}</Text>
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        content: { padding: spacing.lg, gap: spacing.lg },
        h1: { fontSize: fontSize.xxl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        sub: { fontSize: fontSize.md, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 4 },
        upgradeBanner: {
            gap: spacing.md,
            padding: spacing.lg,
            borderRadius: radius.lg,
            backgroundColor: colors.primaryContainer,
            borderWidth: 1,
            borderColor: colors.primary,
        },
        upgradeIcon: {
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: colors.surfaceContainerHigh,
            alignItems: 'center',
            justifyContent: 'center',
        },
        upgradeTitle: { fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        upgradeSubtitle: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 4 },
        upgradeBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingVertical: spacing.sm + 2,
        },
        upgradeBtnText: { color: colors.onPrimary, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        walletCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.xl,
            padding: spacing.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: spacing.sm,
        },
        walletLabel: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
        walletValue: { fontSize: 36, fontFamily: 'BeVietnamPro_700Bold', color: colors.primary },
        walletUnit: { fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.onSurfaceVariant },
        walletNote: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        withdrawBtn: {
            marginTop: spacing.sm,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingVertical: spacing.md,
        },
        withdrawText: { color: colors.onPrimary, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        card: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        tinted: {
            borderRadius: radius.md,
            borderWidth: 1,
            padding: spacing.lg,
            gap: spacing.md,
        },
        cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        cardTitle: { fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        bigGreen: { fontSize: 30, fontFamily: 'BeVietnamPro_700Bold', color: '#059669' },
        bigUnit: { fontSize: fontSize.md, fontFamily: 'Inter_400Regular' },
        todayRow: { gap: 4 },
        todayItem: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        strong: { fontFamily: 'Inter_700Bold', color: colors.onSurface },
        tiny: { fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 2 },
        trio: { gap: spacing.sm },
        trioBox: { backgroundColor: colors.surfaceContainer, borderRadius: radius.sm, padding: spacing.md },
        trioLabel: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginBottom: 4 },
        trioValue: { fontSize: fontSize.xl, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        trioUnit: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular' },
        note: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        link: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs },
        linkText: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.primary },
    });
