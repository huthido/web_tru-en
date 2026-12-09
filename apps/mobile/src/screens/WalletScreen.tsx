import React, { useCallback, useMemo, useState } from 'react';
import {
    Alert,
    FlatList,
    Platform,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { RootNavigation } from '@/navigation/types';
import { formatNumber, timeAgo } from '@/lib/format';
import { describeError } from '@/lib/error';
import type { CoinPackage } from '@/lib/api/types';
import { TransactionRow } from './TransactionsScreen';
import {
    useCoinPackages,
    useWalletBalance,
    useWalletHistory,
    walletKeys,
} from '@/lib/hooks/wallet';
import { EmptyView, ErrorView, Loading, SectionHeader } from '@/components/ui';
import { useTabBarSpace } from '@/components/MainTabBar';
import { PaymentsApi } from '@/lib/api/payments.service';
import {
    finish as finishIap,
    purchase as runIapPurchase,
    restorePurchases as runIapRestore,
} from '@/lib/iap';

/* ── coin package card ──────────────────────────────────────────────── */

function pickSku(pkg: CoinPackage): string | null {
    if (Platform.OS === 'ios') return pkg.appleProductId ?? null;
    if (Platform.OS === 'android') return pkg.googleProductId ?? null;
    return null;
}

function PackageCard({
    pkg,
    onBuy,
    busySku,
}: {
    pkg: CoinPackage;
    onBuy: (pkg: CoinPackage, sku: string) => void;
    busySku: string | null;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const sku = pickSku(pkg);
    const onMobile = !!sku;
    const busy = !!sku && busySku === sku;

    return (
        <View style={styles.pkgCard}>
            <View style={styles.pkgCoinRow}>
                <Ionicons name="logo-bitcoin" size={22} color={colors.coin} />
                <Text style={styles.pkgCoinAmount}>{formatNumber(pkg.coinAmount)}</Text>
            </View>
            <Text style={styles.pkgName}>{pkg.name}</Text>
            <Text style={styles.pkgPrice}>{formatNumber(pkg.priceVND)} đ</Text>
            {onMobile ? (
                <Pressable
                    disabled={busy || !!busySku}
                    onPress={() => sku && onBuy(pkg, sku)}
                    style={({ pressed }) => [
                        styles.pkgBtn,
                        (busy || !!busySku) && styles.pkgBtnBusy,
                        pressed && styles.pkgBtnPressed,
                    ]}
                >
                    <Text style={styles.pkgBtnText}>{busy ? 'Đang xử lý…' : 'Mua xu'}</Text>
                </Pressable>
            ) : (
                <View style={styles.pkgBtnDisabled}>
                    <Text style={styles.pkgBtnDisabledText}>Chỉ bán trên web</Text>
                </View>
            )}
        </View>
    );
}

/* ── screen ─────────────────────────────────────────────────────────── */

export const WalletScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const tabBarSpace = useTabBarSpace();
    const qc = useQueryClient();
    const nav = useNavigation<RootNavigation>();
    const balance = useWalletBalance();
    const history = useWalletHistory();
    const packages = useCoinPackages();
    const [refreshing, setRefreshing] = useState(false);
    const [buyingSku, setBuyingSku] = useState<string | null>(null);
    const [restoring, setRestoring] = useState(false);

    const onRestore = useCallback(async () => {
        if (restoring) return;
        setRestoring(true);
        let credited = 0;
        let failed = 0;
        const reasons = new Set<string>();
        let otherAccount = 0;
        try {
            const list = await runIapRestore();
            for (const p of list) {
                let res: any;
                try {
                    if (p.kind === 'apple') {
                        res = await PaymentsApi.redeemAppleIap({
                            productId: p.productId,
                            transactionId: p.transactionId,
                            receipt: p.receipt,
                        });
                    } else {
                        res = await PaymentsApi.redeemGooglePlay({
                            productId: p.productId,
                            purchaseToken: p.purchaseToken,
                        });
                    }
                } catch (e: any) {
                    // Không chặn cả batch; giữ lý do để báo ở cuối.
                    failed += 1;
                    reasons.add(describeError(e) || e?.message || String(e));
                    continue;
                }
                // Server đã cộng xu; đóng giao dịch lỗi thì lần khôi phục sau đóng lại.
                // payment === null: đã cộng cho tài khoản khác, chỉ đóng giao dịch.
                if ((res?.data ?? res)?.payment === null) otherAccount += 1;
                else credited += 1;
                try {
                    await finishIap(p);
                } catch (e) {
                    console.warn('finishIap lỗi sau khi đã cộng xu', e);
                }
            }
            await Promise.all([
                qc.invalidateQueries({ queryKey: walletKeys.balance }),
                qc.invalidateQueries({ queryKey: walletKeys.history }),
            ]);
            if (failed > 0) {
                Alert.alert(
                    'Chưa cộng được xu',
                    `Đã cộng ${credited}, còn ${failed} giao dịch lỗi: ${[...reasons].join('; ')}
Nếu cần, vui lòng liên hệ hỗ trợ.`,
                );
            } else if (credited === 0 && otherAccount > 0) {
                Alert.alert('Đã cộng cho tài khoản khác', 'Giao dịch này đã được cộng xu cho một tài khoản khác.');
            } else if (credited > 0) {
                Alert.alert(
                    'Đã khôi phục',
                    `${credited} giao dịch đã được cộng xu lại vào ví.`,
                );
            } else {
                Alert.alert(
                    'Không có giao dịch nào',
                    'Không tìm thấy giao dịch chưa được cộng xu. Nếu bạn vừa mua mà chưa thấy xu, vui lòng liên hệ hỗ trợ.',
                );
            }
        } catch (e: any) {
            Alert.alert('Khôi phục thất bại', describeError(e) || e?.message || String(e));
        } finally {
            setRestoring(false);
        }
    }, [restoring, qc]);

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await Promise.all([
            qc.invalidateQueries({ queryKey: walletKeys.balance }),
            qc.invalidateQueries({ queryKey: walletKeys.history }),
            qc.invalidateQueries({ queryKey: walletKeys.packages }),
        ]);
        setRefreshing(false);
    }, [qc]);

    const onBuy = useCallback(
        async (_pkg: CoinPackage, sku: string) => {
            if (buyingSku) return;
            setBuyingSku(sku);
            try {
                const token = Platform.OS === 'ios' ? await PaymentsApi.getAppleAccountToken() : undefined;
                const p = await runIapPurchase(sku, token);
                let res: any;
                if (p.kind === 'apple') {
                    res = await PaymentsApi.redeemAppleIap({
                        productId: p.productId,
                        transactionId: p.transactionId,
                        receipt: p.receipt,
                    });
                } else {
                    res = await PaymentsApi.redeemGooglePlay({
                        productId: p.productId,
                        purchaseToken: p.purchaseToken,
                    });
                }
                try {
                    await finishIap(p);
                } catch (e) {
                    console.warn('finishIap lỗi sau khi đã cộng xu', e);
                }
                await Promise.all([
                    qc.invalidateQueries({ queryKey: walletKeys.balance }),
                    qc.invalidateQueries({ queryKey: walletKeys.history }),
                ]);
                if ((res?.data ?? res)?.payment === null) {
                    Alert.alert('Ví chưa thay đổi', 'Giao dịch cũ này đã được cộng cho tài khoản khác. Hãy bấm mua lại hoặc liên hệ hỗ trợ.');
                } else {
                    Alert.alert('Thành công', 'Xu đã được cộng vào ví.');
                }
            } catch (e: any) {
                Alert.alert('Mua xu thất bại', describeError(e) || e?.message || String(e));
            } finally {
                setBuyingSku(null);
            }
        },
        [buyingSku, qc],
    );

    if (balance.isLoading) return <Loading />;
    if (balance.isError || !balance.data) {
        return (
            <ErrorView
                message={describeError(balance.error) || 'Không tải được ví'}
                onRetry={() => balance.refetch()}
            />
        );
    }

    const w = balance.data;
    const total = w.purchasedBalance + w.earnedBalance;
    const transactions = (history.data?.items ?? []).slice(0, 10);
    const pkgList = (packages.data ?? []).filter((p) => p.isActive && pickSku(p));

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
            {/* Tiêu đề trang — giống web (khối có viền) */}
            <View style={styles.pageHeadCard}>
                <View style={styles.pageHeadRow}>
                    <Ionicons name="wallet-outline" size={28} color={colors.primary} />
                    <Text style={styles.pageTitle}>Ví xu</Text>
                </View>
                <Text style={styles.pageSub}>Quản lý xu, theo dõi nạp/rút và lịch sử giao dịch.</Text>
            </View>

            {/* Balance card */}
            <View style={styles.balanceCard}>
                <View style={styles.balanceTop}>
                    <View style={styles.coinCircle}>
                        <Ionicons name="logo-bitcoin" size={26} color={colors.onPrimaryContainer} />
                    </View>
                    <View>
                        <Text style={styles.balanceLabel}>Tổng số dư</Text>
                        <Text style={styles.balanceTotal}>
                            {formatNumber(total)} <Text style={styles.balanceUnit}>xu</Text>
                        </Text>
                    </View>
                </View>
                <View style={styles.bucketRow}>
                    <View style={styles.bucket}>
                        <Text style={styles.bucketLabel}>Xu đã nạp</Text>
                        <Text style={styles.bucketValue}>{formatNumber(w.purchasedBalance)}</Text>
                        <Text style={styles.bucketHint}>Dùng mua nội dung, không rút được</Text>
                    </View>
                    <View style={styles.bucket}>
                        <Text style={styles.bucketLabel}>Xu kiếm được</Text>
                        <Text style={styles.bucketValue}>{formatNumber(w.earnedBalance)}</Text>
                        <Text style={styles.bucketHint}>Rút về tiền VND được</Text>
                    </View>
                </View>
                <Pressable style={styles.bonusRow} onPress={() => nav.navigate('Rewards')}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.bonusLabel}>Xu thưởng</Text>
                        <Text style={styles.bonusValue}>{formatNumber(w.bonusBalance ?? 0)}</Text>
                        <Text style={styles.bonusHint}>
                            Chỉ dùng mở khoá chương / truyện VIP — không chuyển, không rút
                        </Text>
                    </View>
                    <Text style={styles.bonusMore}>Kiếm thêm →</Text>
                </Pressable>
                {w.isLocked ? (
                    <Text style={styles.lockText}>
                        ⚠️ Ví đang bị khoá — không thể chi tiêu, rút hoặc chuyển xu.
                    </Text>
                ) : null}
            </View>

            {/* Lối tắt — giống web: Nạp xu · Rút xu · Lịch sử */}
            <View style={styles.quickRow}>
                <View style={styles.quickItem}>
                    <Ionicons name="cart-outline" size={20} color={colors.primary} />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.quickTitle}>Nạp xu</Text>
                        <Text style={styles.quickSub}>Mua gói xu bên dưới</Text>
                    </View>
                </View>
                <Pressable style={styles.quickItem} onPress={() => nav.navigate('Withdrawals')}>
                    <Ionicons name="arrow-up-circle-outline" size={20} color="#ea580c" />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.quickTitle}>Rút xu</Text>
                        <Text style={styles.quickSub}>Chuyển sang tiền VND</Text>
                    </View>
                </Pressable>
                <Pressable style={styles.quickItem} onPress={() => nav.navigate('Transactions')}>
                    <Ionicons name="time-outline" size={20} color="#0284c7" />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.quickTitle}>Lịch sử</Text>
                        <Text style={styles.quickSub}>Xem tất cả giao dịch</Text>
                    </View>
                </Pressable>
            </View>

            {/* Coin packages */}
            <View style={styles.section}>
                <SectionHeader title="Mua xu" />
                {Platform.OS !== 'web' ? (
                    <Pressable
                        onPress={onRestore}
                        disabled={restoring}
                        style={[styles.restoreBtn, restoring && styles.restoreBtnBusy]}
                    >
                        <Ionicons name="refresh-outline" size={14} color={colors.primary} />
                        <Text style={styles.restoreBtnText}>
                            {restoring ? 'Đang khôi phục…' : 'Khôi phục giao dịch'}
                        </Text>
                    </Pressable>
                ) : null}
                {packages.isLoading ? (
                    <View style={styles.smallLoader}>
                        <Loading />
                    </View>
                ) : pkgList.length === 0 ? (
                    <View style={styles.emptyInline}>
                        <EmptyView
                            icon="pricetags-outline"
                            message="Chưa có gói xu nào đang bán"
                        />
                    </View>
                ) : (
                    <FlatList
                        horizontal
                        data={pkgList}
                        keyExtractor={(p) => p.id}
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.pkgList}
                        renderItem={({ item }) => (
                            <PackageCard pkg={item} onBuy={onBuy} busySku={buyingSku} />
                        )}
                    />
                )}
            </View>

            {/* Transactions */}
            <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                    <SectionHeader title="Giao dịch gần đây" />
                    <Pressable onPress={() => nav.navigate('Transactions')} hitSlop={8}>
                        <Text style={styles.viewAllText}>Xem tất cả →</Text>
                    </Pressable>
                </View>
                {history.isLoading ? (
                    <View style={styles.smallLoader}>
                        <Loading />
                    </View>
                ) : history.isError ? (
                    <View style={styles.emptyInline}>
                        <ErrorView
                            message={describeError(history.error)}
                            onRetry={() => history.refetch()}
                        />
                    </View>
                ) : transactions.length === 0 ? (
                    <View style={styles.emptyInline}>
                        <EmptyView icon="time-outline" message="Chưa có giao dịch nào." />
                    </View>
                ) : (
                    <View style={styles.txList}>
                        {transactions.map((tx, i) => (
                            <TransactionRow key={tx.id} tx={tx} last={i === transactions.length - 1} />
                        ))}
                    </View>
                )}
            </View>
        </ScrollView>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    // PaddingBottom 100 chừa MainTabBar floating.
    // paddingBottom được ghi đè bằng useTabBarSpace() ở chỗ dùng.
    content: {},
    /* balance */
    pageHeadCard: {
        marginHorizontal: spacing.lg,
        marginTop: spacing.lg,
        padding: spacing.lg,
        borderRadius: radius.lg,
        backgroundColor: colors.surfaceContainer,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    pageHeadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    pageTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 24, color: colors.onSurface },
    pageSub: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant, marginTop: 4 },
    bonusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.primaryContainer,
    },
    bonusLabel: { fontSize: fontSize.xs, color: colors.onPrimaryContainer, opacity: 0.8, fontFamily: 'Inter_500Medium' },
    bonusValue: { fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onPrimaryContainer },
    bonusHint: { fontSize: 11, color: colors.onPrimaryContainer, opacity: 0.7, fontFamily: 'Inter_400Regular', marginTop: 2 },
    bonusMore: { fontSize: fontSize.xs, color: colors.primary, fontFamily: 'Inter_700Bold' },
    quickRow: { paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.lg },
    quickItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
    },
    quickTitle: { fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.onSurface },
    quickSub: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    balanceCard: {
        backgroundColor: colors.surfaceContainer,
        marginHorizontal: spacing.lg,
        marginVertical: spacing.lg,
        padding: spacing.lg,
        borderRadius: radius.lg,
        gap: spacing.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    balanceTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    coinCircle: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primaryContainer, alignItems: 'center', justifyContent: 'center' },
    balanceUnit: { fontSize: fontSize.md, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
    balanceLabel: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
    balanceTotalRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    balanceTotal: { fontSize: 30, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
    lockBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs,
        padding: spacing.sm,
        borderRadius: radius.md,
        backgroundColor: colors.errorContainer,
    },
    lockText: { color: colors.danger, fontSize: fontSize.sm, fontFamily: 'Inter_500Medium' },
    bucketRow: {
        flexDirection: 'row',
        gap: spacing.md,
    },
    bucket: { flex: 1, gap: 2, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceContainerHigh },
    bucketLabel: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
    bucketValue: { fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onSurface },
    bucketHint: { fontSize: 11, color: colors.onSurfaceVariant, opacity: 0.7, fontFamily: 'Inter_400Regular' },
    /* sections */
    section: { marginBottom: spacing.lg },
    sectionHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingRight: spacing.lg,
    },
    viewAllText: { color: colors.primary, fontSize: fontSize.xs, fontFamily: 'Inter_700Bold' },
    smallLoader: { height: 160 },
    emptyInline: { height: 140 },
    /* packages */
    pkgList: { paddingHorizontal: spacing.lg, gap: spacing.md },
    pkgCard: {
        width: 160,
        backgroundColor: colors.surfaceContainerLowest,
        borderRadius: radius.lg,
        padding: spacing.md,
        gap: spacing.xs,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    pkgCoinRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    pkgCoinAmount: { fontSize: fontSize.xl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
    pkgName: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurface },
    pkgPrice: { fontSize: fontSize.sm, color: colors.primary, fontFamily: 'Inter_700Bold' },
    pkgBtn: {
        marginTop: spacing.sm,
        paddingVertical: spacing.sm,
        borderRadius: radius.pill,
        backgroundColor: colors.primary,
        alignItems: 'center',
    },
    pkgBtnPressed: { opacity: 0.85 },
    pkgBtnBusy: { backgroundColor: colors.onSurfaceVariant },
    pkgBtnText: { fontSize: fontSize.xs, color: colors.onPrimary, fontFamily: 'Inter_700Bold' },
    pkgBtnDisabled: {
        marginTop: spacing.sm,
        paddingVertical: spacing.sm,
        borderRadius: radius.pill,
        backgroundColor: colors.surfaceContainerLow,
        alignItems: 'center',
    },
    pkgBtnDisabledText: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
    restoreBtn: {
        flexDirection: 'row',
        alignSelf: 'flex-start',
        marginHorizontal: spacing.lg,
        marginBottom: spacing.sm,
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: spacing.sm,
        paddingVertical: 4,
    },
    restoreBtnBusy: { opacity: 0.6 },
    restoreBtnText: {
        color: colors.primary,
        fontSize: fontSize.xs,
        fontWeight: '600',
        textDecorationLine: 'underline',
    },
    /* transactions */
    txList: {
        marginHorizontal: spacing.lg,
        paddingHorizontal: spacing.md,
        backgroundColor: colors.surfaceContainer,
        borderRadius: radius.lg,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
});
