import React, { useMemo, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { WalletApi } from '@/lib/api/wallet.service';
import { formatNumber } from '@/lib/format';
import { describeError } from '@/lib/error';
import { useTabBarSpace } from '@/components/MainTabBar';

const STATUS_META: Record<string, { label: string; bg: string; fg: string; icon: keyof typeof Ionicons.glyphMap }> = {
    PENDING: { label: 'Chờ duyệt', bg: 'rgba(245,158,11,0.18)', fg: '#b45309', icon: 'time-outline' },
    APPROVED: { label: 'Đã chuyển', bg: 'rgba(34,197,94,0.18)', fg: '#15803d', icon: 'checkmark-circle-outline' },
    REJECTED: { label: 'Từ chối (đã hoàn yêu)', bg: 'rgba(239,68,68,0.18)', fg: '#b91c1c', icon: 'close-circle-outline' },
};

export const WithdrawalsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const tabBarSpace = useTabBarSpace();
    const qc = useQueryClient();

    const balanceQ = useQuery({
        queryKey: ['wallet', 'balance'],
        queryFn: () => WalletApi.getBalance(),
    });
    const listQ = useQuery({
        queryKey: ['author', 'withdrawals'],
        queryFn: () => WalletApi.myWithdrawals(),
    });

    const [amount, setAmount] = useState('');
    const [bankName, setBankName] = useState('');
    const [bankAccountNumber, setBankAccountNumber] = useState('');
    const [bankAccountName, setBankAccountName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [ok, setOk] = useState(false);

    // Chỉ earnedBalance rút được (yêu nạp không rút — Apple §3.1.1).
    const withdrawable = balanceQ.data?.earnedBalance ?? 0;
    const purchased = balanceQ.data?.purchasedBalance ?? 0;

    const request = useMutation({
        mutationFn: () =>
            WalletApi.requestWithdrawal({
                amount: Math.floor(Number(amount)),
                bankName: bankName.trim(),
                bankAccountNumber: bankAccountNumber.trim(),
                bankAccountName: bankAccountName.trim(),
            }),
        onSuccess: () => {
            setOk(true);
            setAmount('');
            setBankName('');
            setBankAccountNumber('');
            setBankAccountName('');
            qc.invalidateQueries({ queryKey: ['author', 'withdrawals'] });
            qc.invalidateQueries({ queryKey: ['wallet', 'balance'] });
        },
        onError: (err) => setError(describeError(err) || 'Không thể tạo yêu cầu rút.'),
    });

    const submit = () => {
        setError(null);
        setOk(false);
        const a = Math.floor(Number(amount)) || 0;
        if (a <= 0 || !bankName.trim() || !bankAccountNumber.trim() || !bankAccountName.trim()) {
            setError('Vui lòng nhập số yêu và đầy đủ thông tin ngân hàng.');
            return;
        }
        request.mutate();
    };

    const withdrawals = listQ.data ?? [];

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView
                style={styles.screen}
                contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
                keyboardShouldPersistTaps="handled"
                refreshControl={
                    <RefreshControl
                        refreshing={listQ.isRefetching || balanceQ.isRefetching}
                        onRefresh={() => {
                            listQ.refetch();
                            balanceQ.refetch();
                        }}
                        tintColor={colors.primary}
                    />
                }
            >
                <View style={styles.headerCard}>
                    <View style={styles.h1Row}>
                        <Ionicons name="cash-outline" size={28} color="#059669" />
                        <Text style={styles.h1}>Rút yêu</Text>
                    </View>
                    <Text style={styles.sub}>
                        Số dư có thể rút:{' '}
                        <Text style={styles.subGreen}>{formatNumber(withdrawable)} yêu</Text>
                    </Text>
                    <Text style={styles.tiny}>
                        Chỉ yêu từ doanh thu / ủng hộ mới rút được.
                        {purchased > 0 ? ` Yêu nạp (${formatNumber(purchased)}) chỉ dùng để mua nội dung.` : ''}
                    </Text>
                </View>

                <View style={styles.formCard}>
                    <View style={styles.field}>
                        <Text style={styles.label}>Số yêu muốn rút</Text>
                        <TextInput
                            value={amount}
                            onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))}
                            placeholder="VD: 1000"
                            placeholderTextColor={colors.onSurfaceVariant}
                            keyboardType="numeric"
                            style={[styles.input, { width: 240 }]}
                        />
                        <Text style={styles.tiny}>
                            Yêu sẽ bị tạm giữ ngay khi gửi yêu cầu; nếu admin từ chối sẽ được hoàn lại.
                        </Text>
                    </View>
                    <View style={styles.field}>
                        <Text style={styles.label}>Ngân hàng</Text>
                        <TextInput
                            value={bankName}
                            onChangeText={setBankName}
                            placeholder="VD: Vietcombank"
                            placeholderTextColor={colors.onSurfaceVariant}
                            style={styles.input}
                        />
                    </View>
                    <View style={styles.field}>
                        <Text style={styles.label}>Số tài khoản</Text>
                        <TextInput
                            value={bankAccountNumber}
                            onChangeText={setBankAccountNumber}
                            placeholder="Số TK"
                            placeholderTextColor={colors.onSurfaceVariant}
                            keyboardType="numeric"
                            style={styles.input}
                        />
                    </View>
                    <View style={styles.field}>
                        <Text style={styles.label}>Chủ tài khoản</Text>
                        <TextInput
                            value={bankAccountName}
                            onChangeText={setBankAccountName}
                            placeholder="NGUYEN VAN A"
                            placeholderTextColor={colors.onSurfaceVariant}
                            autoCapitalize="characters"
                            style={styles.input}
                        />
                    </View>

                    {error ? (
                        <View style={styles.errBox}>
                            <Ionicons name="alert-circle-outline" size={18} color={colors.error} />
                            <Text style={styles.errText}>{error}</Text>
                        </View>
                    ) : null}
                    {ok ? (
                        <View style={styles.okBox}>
                            <Ionicons name="checkmark-circle-outline" size={18} color="#16a34a" />
                            <Text style={styles.okText}>Đã gửi yêu cầu rút. Vui lòng chờ admin duyệt.</Text>
                        </View>
                    ) : null}

                    <Pressable
                        style={[styles.submitBtn, request.isPending && { opacity: 0.5 }]}
                        onPress={submit}
                        disabled={request.isPending}
                    >
                        {request.isPending ? (
                            <>
                                <ActivityIndicator color="#fff" />
                                <Text style={styles.submitText}>Đang gửi...</Text>
                            </>
                        ) : (
                            <Text style={styles.submitText}>Gửi yêu cầu rút</Text>
                        )}
                    </Pressable>
                </View>

                <View style={styles.historyCard}>
                    <Text style={styles.historyTitle}>Lịch sử yêu cầu rút</Text>
                    {listQ.isLoading ? (
                        <Text style={styles.sub}>Đang tải...</Text>
                    ) : withdrawals.length === 0 ? (
                        <Text style={styles.sub}>Chưa có yêu cầu rút nào.</Text>
                    ) : (
                        <View style={{ gap: spacing.md }}>
                            {withdrawals.map((w) => {
                                const meta = STATUS_META[w.status] ?? STATUS_META.PENDING;
                                const num = w.bankAccountNumber ?? w.bankAccount;
                                return (
                                    <View key={w.id} style={styles.row}>
                                        <View style={{ flex: 1, minWidth: 0 }}>
                                            <Text style={styles.rowAmount}>{formatNumber(w.amount)} yêu</Text>
                                            <Text numberOfLines={1} style={styles.rowMeta}>
                                                {[w.bankName, num, w.bankAccountName].filter(Boolean).join(' · ')}
                                            </Text>
                                            <Text style={styles.rowMeta}>
                                                {new Date(w.createdAt).toLocaleString('vi-VN')}
                                            </Text>
                                            {w.note ? <Text style={styles.rowNote}>Ghi chú: {w.note}</Text> : null}
                                        </View>
                                        <View style={[styles.pill, { backgroundColor: meta.bg }]}>
                                            <Ionicons name={meta.icon} size={13} color={meta.fg} />
                                            <Text style={[styles.pillText, { color: meta.fg }]}>{meta.label}</Text>
                                        </View>
                                    </View>
                                );
                            })}
                        </View>
                    )}
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        content: { padding: spacing.lg, gap: spacing.lg },
        headerCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: 4,
        },
        h1Row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        h1: { fontSize: fontSize.xxl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        sub: { fontSize: fontSize.md, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        subGreen: { fontFamily: 'Inter_700Bold', color: '#059669' },
        tiny: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        formCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: spacing.lg,
        },
        field: { gap: spacing.sm },
        label: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
        input: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
            color: colors.onSurface,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm + 2,
            fontSize: fontSize.md,
            fontFamily: 'Inter_400Regular',
        },
        errBox: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            padding: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.error,
            backgroundColor: colors.errorContainer,
        },
        errText: { flex: 1, fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onErrorContainer },
        okBox: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            padding: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: 'rgba(34,197,94,0.5)',
            backgroundColor: 'rgba(34,197,94,0.12)',
        },
        okText: { flex: 1, fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: '#15803d' },
        submitBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: '#059669',
            borderRadius: radius.md,
            paddingVertical: spacing.md,
        },
        submitText: { color: '#fff', fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        historyCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.lg,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: spacing.md,
        },
        historyTitle: { fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        row: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: spacing.sm,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            padding: spacing.md,
        },
        rowAmount: { fontSize: fontSize.md, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        rowMeta: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        rowNote: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.error, marginTop: 4 },
        pill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            borderRadius: radius.pill,
            paddingHorizontal: 10,
            paddingVertical: 4,
        },
        pillText: { fontSize: fontSize.xs, fontFamily: 'Inter_500Medium' },
    });
