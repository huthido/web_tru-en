import React, { useMemo, useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, TextInput, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { RewardsApi, type MissionKey } from '@/lib/api/rewards.service';
import { describeError } from '@/lib/error';
import { ErrorView, Loading } from '@/components/ui';

export const RewardsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const qc = useQueryClient();
    const [giftCode, setGiftCode] = useState('');
    const [refCode, setRefCode] = useState('');

    const status = useQuery({ queryKey: ['rewards', 'status'], queryFn: () => RewardsApi.getStatus() });
    const refresh = () => {
        qc.invalidateQueries({ queryKey: ['rewards'] });
        qc.invalidateQueries({ queryKey: ['wallet'] });
    };
    const onErr = (e: unknown) => Alert.alert('Không thực hiện được', describeError(e));

    const checkIn = useMutation({
        mutationFn: () => RewardsApi.checkIn(),
        onSuccess: (r) => { Alert.alert('Điểm danh thành công', `+${r.reward} xu thưởng (chuỗi ${r.streak} ngày)`); refresh(); },
        onError: onErr,
    });
    const claim = useMutation({
        mutationFn: (k: MissionKey) => RewardsApi.claimMission(k),
        onSuccess: (r) => { Alert.alert('Đã nhận', `+${r.reward} xu thưởng`); refresh(); },
        onError: onErr,
    });
    const redeem = useMutation({
        mutationFn: () => RewardsApi.redeemGiftCode(giftCode.trim()),
        onSuccess: (r) => { setGiftCode(''); Alert.alert('Đổi mã thành công', `+${r.reward} xu thưởng`); refresh(); },
        onError: onErr,
    });
    const attach = useMutation({
        mutationFn: () => RewardsApi.attachReferrer(refCode.trim()),
        onSuccess: () => { setRefCode(''); Alert.alert('Đã nhập mã mời', 'Cảm ơn bạn!'); refresh(); },
        onError: onErr,
    });
    const shareInvite = useMutation({
        mutationFn: async () => {
            const code = status.data?.referral.code ?? (await RewardsApi.getReferralCode()).code;
            await Share.share({ message: `Tham gia YÊU — đọc & nghe truyện miễn phí! Nhập mã mời ${code} để nhận xu thưởng. https://yeuyeu.net` });
            refresh();
        },
        onError: onErr,
    });

    if (status.isLoading) return <Loading />;
    if (status.isError || !status.data) {
        return <ErrorView message={describeError(status.error)} onRetry={() => status.refetch()} />;
    }
    const s = status.data;
    if (!s.enabled) {
        return <ErrorView message="Tính năng xu thưởng đang tắt." />;
    }

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <View style={styles.card}>
                <Text style={styles.label}>Xu thưởng của bạn</Text>
                <Text style={styles.big}>{s.bonusBalance.toLocaleString('vi-VN')} xu</Text>
                <Text style={styles.note}>Chỉ dùng để mở khoá chương/truyện VIP; không rút được.</Text>
            </View>

            <View style={styles.card}>
                <Text style={styles.title}>Điểm danh · chuỗi {s.checkIn.streak} ngày</Text>
                <Pressable
                    style={[styles.btn, s.checkIn.checkedInToday && styles.btnOff]}
                    disabled={s.checkIn.checkedInToday || checkIn.isPending}
                    onPress={() => checkIn.mutate()}
                >
                    <Text style={styles.btnText}>
                        {s.checkIn.checkedInToday
                            ? `Đã điểm danh hôm nay (+${s.checkIn.todayReward ?? 0})`
                            : `Điểm danh nhận +${s.checkIn.nextReward} xu`}
                    </Text>
                </Pressable>
            </View>

            <View style={styles.card}>
                <Text style={styles.title}>Nhiệm vụ hôm nay</Text>
                {s.missions.map((m) => {
                    const done = m.progress >= m.target;
                    return (
                        <View key={m.key} style={styles.row}>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.rowTitle}>{m.label}</Text>
                                <Text style={styles.note}>{Math.min(m.progress, m.target)}/{m.target} · +{m.reward} xu</Text>
                            </View>
                            {m.claimed ? (
                                <Ionicons name="checkmark-circle" size={24} color={colors.primary} />
                            ) : (
                                <Pressable
                                    style={[styles.smallBtn, !done && styles.btnOff]}
                                    disabled={!done || claim.isPending}
                                    onPress={() => claim.mutate(m.key)}
                                >
                                    <Text style={styles.smallBtnText}>Nhận</Text>
                                </Pressable>
                            )}
                        </View>
                    );
                })}
            </View>

            {s.referral.enabled ? (
                <View style={styles.card}>
                    <Text style={styles.title}>Mời bạn bè</Text>
                    <Text style={styles.note}>
                        Bạn nhận +{s.referral.rewardReferrer} xu, người được mời nhận +{s.referral.rewardReferee} xu.
                        Đã mời {s.referral.invitedCount} · đã thưởng {s.referral.rewardedCount}.
                    </Text>
                    {s.referral.code ? <Text style={styles.code}>{s.referral.code}</Text> : null}
                    <Pressable style={styles.btn} onPress={() => shareInvite.mutate()}>
                        <Text style={styles.btnText}>Chia sẻ mã mời</Text>
                    </Pressable>
                    <View style={styles.inputRow}>
                        <TextInput style={styles.input} placeholder="Nhập mã mời của bạn bè" placeholderTextColor={colors.onSurfaceVariant}
                            value={refCode} onChangeText={setRefCode} autoCapitalize="characters" />
                        <Pressable style={[styles.smallBtn, !refCode.trim() && styles.btnOff]} disabled={!refCode.trim() || attach.isPending}
                            onPress={() => attach.mutate()}>
                            <Text style={styles.smallBtnText}>Gửi</Text>
                        </Pressable>
                    </View>
                </View>
            ) : null}

            <View style={styles.card}>
                <Text style={styles.title}>Nhập giftcode</Text>
                <View style={styles.inputRow}>
                    <TextInput style={styles.input} placeholder="Mã quà tặng" placeholderTextColor={colors.onSurfaceVariant}
                        value={giftCode} onChangeText={setGiftCode} autoCapitalize="characters" />
                    <Pressable style={[styles.smallBtn, !giftCode.trim() && styles.btnOff]} disabled={!giftCode.trim() || redeem.isPending}
                        onPress={() => redeem.mutate()}>
                        <Text style={styles.smallBtnText}>Đổi</Text>
                    </Pressable>
                </View>
            </View>
        </ScrollView>
    );
};

const makeStyles = (c: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: c.background },
        content: { padding: spacing.lg, gap: spacing.md },
        card: { backgroundColor: c.surfaceContainerLowest, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, borderWidth: 1, borderColor: c.outlineVariant },
        label: { fontSize: fontSize.sm, color: c.onSurfaceVariant, fontFamily: 'DMSans_500Medium' },
        big: { fontSize: 28, color: c.onSurface, fontFamily: 'PlusJakartaSans_700Bold' },
        title: { fontSize: fontSize.md, color: c.onSurface, fontFamily: 'PlusJakartaSans_700Bold' },
        note: { fontSize: fontSize.sm, color: c.onSurfaceVariant, fontFamily: 'DMSans_400Regular' },
        btn: { backgroundColor: c.primary, paddingVertical: spacing.md, borderRadius: radius.pill, alignItems: 'center' },
        btnOff: { opacity: 0.45 },
        btnText: { color: c.onPrimary, fontFamily: 'DMSans_700Bold', fontSize: fontSize.md },
        row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
        rowTitle: { fontSize: fontSize.md, color: c.onSurface, fontFamily: 'DMSans_500Medium' },
        smallBtn: { backgroundColor: c.primary, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill },
        smallBtnText: { color: c.onPrimary, fontFamily: 'DMSans_700Bold', fontSize: fontSize.sm },
        code: { fontSize: 22, letterSpacing: 2, textAlign: 'center', color: c.onSurface, fontFamily: 'PlusJakartaSans_700Bold' },
        inputRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
        input: { flex: 1, backgroundColor: c.surfaceContainerLow, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: c.onSurface },
    });
