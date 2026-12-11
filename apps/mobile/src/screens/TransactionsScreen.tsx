import React, { useMemo, useState } from 'react';
import {
    FlatList,
    Pressable,
    RefreshControl,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { formatNumber } from '@/lib/format';
import { describeError } from '@/lib/error';
import type { CoinTransaction, TransactionType } from '@/lib/api/types';
import { useWalletHistoryFiltered } from '@/lib/hooks/wallet';
import { EmptyView, ErrorView, Loading } from '@/components/ui';

type TxMetaEntry = { icon: keyof typeof Ionicons.glyphMap; tint: string; label: string };

/** Thứ tự + nhãn giống TYPE_META ở web (components/wallet/transaction-row.tsx). */
export const makeTypeMeta = (colors: ThemeColors): Record<string, TxMetaEntry> => ({
    DEPOSIT: { icon: 'arrow-down-circle', tint: '#059669', label: 'Nạp yêu' },
    WITHDRAWAL: { icon: 'arrow-up-circle', tint: '#ea580c', label: 'Rút yêu' },
    PURCHASE_CHAPTER: { icon: 'book', tint: '#2563eb', label: 'Mua chương' },
    PURCHASE_STORY: { icon: 'library', tint: '#7c3aed', label: 'Mua truyện' },
    DONATE_AUTHOR: { icon: 'heart', tint: '#e11d48', label: 'Ủng hộ tác giả' },
    TRANSFER: { icon: 'paper-plane', tint: '#0284c7', label: 'Chuyển yêu' },
    BONUS: { icon: 'gift', tint: '#d97706', label: 'Quà tặng' },
    REFUND: { icon: 'arrow-undo', tint: '#0d9488', label: 'Hoàn yêu' },
    ADMIN_ADJUST: { icon: 'settings', tint: colors.onSurfaceVariant, label: 'Điều chỉnh' },
    TTS_GENERATION: { icon: 'sparkles', tint: '#c026d3', label: 'Tạo giọng đọc AI' },
    TTS_SUBSCRIPTION: { icon: 'sparkles', tint: '#c026d3', label: 'Gói giọng đọc AI' },
    PURCHASE_ITEM: { icon: 'gift', tint: '#d97706', label: 'Mua vật phẩm' },
    STORY_PROMOTION: { icon: 'megaphone', tint: '#db2777', label: 'Quảng bá truyện' },
    CHECKIN_REWARD: { icon: 'calendar', tint: colors.primary, label: 'Điểm danh' },
    MISSION_REWARD: { icon: 'flag', tint: colors.primary, label: 'Nhiệm vụ' },
    REFERRAL_REWARD: { icon: 'person-add', tint: colors.primary, label: 'Mời bạn' },
    GIFTCODE_REWARD: { icon: 'ticket', tint: colors.primary, label: 'Giftcode' },
});

const TYPE_LIST: string[] = [
    'DEPOSIT',
    'WITHDRAWAL',
    'PURCHASE_CHAPTER',
    'PURCHASE_STORY',
    'DONATE_AUTHOR',
    'TRANSFER',
    'BONUS',
    'REFUND',
    'ADMIN_ADJUST',
    'TTS_GENERATION',
    'TTS_SUBSCRIPTION',
    'PURCHASE_ITEM',
    'STORY_PROMOTION',
    'CHECKIN_REWARD',
    'MISSION_REWARD',
    'REFERRAL_REWARD',
    'GIFTCODE_REWARD',
];

const pad = (n: number) => String(n).padStart(2, '0');

/** dd/mm/yyyy hh:mm — giống toLocaleString('vi-VN') của web. */
function formatTime(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Hàng giao dịch — bố cục như TransactionRow ở web: nhãn, mô tả, giờ, số yêu. */
export function TransactionRow({ tx, last }: { tx: CoinTransaction; last?: boolean }) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const typeMeta = useMemo(() => makeTypeMeta(colors), [colors]);
    const meta: TxMetaEntry = typeMeta[tx.type as string] ?? {
        icon: 'settings',
        tint: colors.onSurfaceVariant,
        label: String(tx.type),
    };
    const positive = tx.amount > 0;
    return (
        <View style={[styles.txRow, last && styles.txRowLast]}>
            <View style={styles.txIcon}>
                <Ionicons name={meta.icon} size={20} color={meta.tint} />
            </View>
            <View style={styles.txBody}>
                <Text style={styles.txTitle}>{meta.label}</Text>
                {tx.description ? (
                    <Text numberOfLines={1} style={styles.txDesc}>
                        {tx.description}
                    </Text>
                ) : null}
                <Text style={styles.txDate}>{formatTime(tx.createdAt)}</Text>
            </View>
            <Text style={[styles.txAmount, { color: positive ? '#059669' : '#e11d48' }]}>
                {positive ? '+' : ''}
                {formatNumber(tx.amount)} yêu
            </Text>
        </View>
    );
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function toIso(value: string, end: boolean): string | undefined {
    if (!DATE_RE.test(value.trim())) return undefined;
    const d = new Date(`${value.trim()}T${end ? '23:59:59' : '00:00:00'}`);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export const TransactionsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const typeMeta = useMemo(() => makeTypeMeta(colors), [colors]);
    const [types, setTypes] = useState<string[]>([]);
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const query = useWalletHistoryFiltered(
        types as TransactionType[],
        toIso(startDate, false),
        toIso(endDate, true),
    );

    const toggleType = (t: string) => {
        setTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
    };
    const clearFilters = () => {
        setTypes([]);
        setStartDate('');
        setEndDate('');
    };
    const hasFilters = types.length > 0 || !!startDate || !!endDate;

    const items = query.data?.pages.flatMap((p) => p.items) ?? [];
    const total = query.data?.pages[0]?.total ?? 0;

    const header = (
        <View>
            <View style={styles.pageHead}>
                <View style={styles.pageHeadRow}>
                    <Ionicons name="time-outline" size={26} color={colors.primary} />
                    <Text style={styles.pageTitle}>Lịch sử giao dịch</Text>
                </View>
                <Text style={styles.pageSub}>Toàn bộ giao dịch yêu trên tài khoản của bạn.</Text>
            </View>

            <View style={styles.filterCard}>
                <View style={styles.filterTitleRow}>
                    <Ionicons name="funnel-outline" size={16} color={colors.onSurface} />
                    <Text style={styles.filterTitle}>Bộ lọc</Text>
                    {hasFilters ? (
                        <Pressable onPress={clearFilters} hitSlop={8} style={styles.clearBtn}>
                            <Ionicons name="close" size={12} color={colors.onSurfaceVariant} />
                            <Text style={styles.clearText}>Xoá bộ lọc</Text>
                        </Pressable>
                    ) : null}
                </View>

                <Text style={styles.fieldLabel}>Loại giao dịch</Text>
                <View style={styles.chipsWrap}>
                    {TYPE_LIST.map((t) => {
                        const active = types.includes(t);
                        return (
                            <Pressable
                                key={t}
                                onPress={() => toggleType(t)}
                                style={[styles.chip, active && styles.chipActive]}
                            >
                                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                                    {typeMeta[t]?.label ?? t}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>

                <View style={styles.dateRow}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.fieldLabel}>Từ ngày</Text>
                        <TextInput
                            style={styles.dateInput}
                            value={startDate}
                            onChangeText={setStartDate}
                            placeholder="YYYY-MM-DD"
                            placeholderTextColor={colors.onSurfaceVariant}
                            keyboardType="numbers-and-punctuation"
                            maxLength={10}
                        />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.fieldLabel}>Đến ngày</Text>
                        <TextInput
                            style={styles.dateInput}
                            value={endDate}
                            onChangeText={setEndDate}
                            placeholder="YYYY-MM-DD"
                            placeholderTextColor={colors.onSurfaceVariant}
                            keyboardType="numbers-and-punctuation"
                            maxLength={10}
                        />
                    </View>
                </View>
            </View>
        </View>
    );

    return (
        <View style={styles.screen}>
            {query.isLoading ? (
                <>
                    {header}
                    <Loading />
                </>
            ) : query.isError ? (
                <>
                    {header}
                    <ErrorView
                        message={describeError(query.error) || 'Không tải được lịch sử'}
                        onRetry={() => query.refetch()}
                    />
                </>
            ) : (
                <FlatList
                    data={items}
                    keyExtractor={(item) => item.id}
                    renderItem={({ item, index }) => (
                        <View style={styles.listItemWrap}>
                            <TransactionRow tx={item} last={index === items.length - 1} />
                        </View>
                    )}
                    contentContainerStyle={styles.listContent}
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
                    ListHeaderComponent={header}
                    ListEmptyComponent={
                        <View style={styles.emptyWrap}>
                            <EmptyView icon="time-outline" message="Không có giao dịch nào khớp bộ lọc." />
                        </View>
                    }
                    ListFooterComponent={
                        query.isFetchingNextPage ? (
                            <View style={styles.footerLoader}>
                                <Loading />
                            </View>
                        ) : items.length > 0 ? (
                            <Text style={styles.endOfList}>
                                Hiển thị 1–{items.length} trong {formatNumber(total)} giao dịch
                            </Text>
                        ) : null
                    }
                />
            )}
        </View>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    pageHead: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md },
    pageHeadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    pageTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 24, color: colors.onSurface },
    pageSub: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant, marginTop: 4 },
    filterCard: {
        marginHorizontal: spacing.lg,
        marginBottom: spacing.md,
        padding: spacing.md,
        borderRadius: radius.lg,
        backgroundColor: colors.surfaceContainer,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        gap: spacing.sm,
    },
    filterTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    filterTitle: { fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.onSurface },
    clearBtn: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 2 },
    clearText: { color: colors.onSurfaceVariant, fontSize: fontSize.xs, fontFamily: 'Inter_400Regular' },
    fieldLabel: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular', marginBottom: 4 },
    chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: {
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainerHigh,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
    chipTextActive: { color: colors.onPrimary },
    dateRow: { flexDirection: 'row', gap: spacing.sm },
    dateInput: {
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainerHigh,
        borderRadius: radius.md,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        color: colors.onSurface,
        fontFamily: 'Inter_400Regular',
        fontSize: fontSize.sm,
    },
    listContent: { paddingBottom: 100 },
    listItemWrap: {
        marginHorizontal: spacing.lg,
        paddingHorizontal: spacing.md,
        backgroundColor: colors.surfaceContainer,
        borderLeftWidth: 1,
        borderRightWidth: 1,
        borderColor: colors.outlineVariant,
    },
    emptyWrap: { height: 200 },
    txRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: spacing.md,
        paddingVertical: spacing.md,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.outlineVariant,
    },
    txRowLast: { borderBottomWidth: 0 },
    txIcon: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: colors.surfaceContainerHigh,
        alignItems: 'center',
        justifyContent: 'center',
    },
    txBody: { flex: 1, gap: 2 },
    txTitle: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurface },
    txDesc: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
    txDate: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, opacity: 0.7, fontFamily: 'Inter_400Regular', marginTop: 2 },
    txAmount: { fontSize: fontSize.sm, fontFamily: 'Inter_700Bold' },
    footerLoader: { paddingVertical: spacing.md },
    endOfList: {
        textAlign: 'center',
        color: colors.onSurfaceVariant,
        fontSize: fontSize.xs,
        fontFamily: 'Inter_400Regular',
        paddingVertical: spacing.md,
    },
});
