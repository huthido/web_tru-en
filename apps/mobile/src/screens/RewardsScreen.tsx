import React, { useMemo, useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, TextInput, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { RewardsApi, type MissionKey } from '@/lib/api/rewards.service';
import { describeError } from '@/lib/error';
import { ErrorView, Loading } from '@/components/ui';

const MISSION_ICON: Record<MissionKey, keyof typeof Ionicons.glyphMap> = {
    read: 'book-outline',
    listen: 'headset-outline',
    comment: 'chatbubble-outline',
    follow: 'person-add-outline',
    rate: 'star-outline',
    favorite: 'heart-outline',
    art: 'image-outline',
};
const MISSION_CTA: Record<MissionKey, string> = {
    read: 'Đi đọc',
    listen: 'Đi nghe',
    comment: 'Đi bình luận',
    follow: 'Đi theo dõi',
    rate: 'Đi đánh giá',
    favorite: 'Đi thả tim',
    art: 'Đi đăng ảnh',
};

export const RewardsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const qc = useQueryClient();
    const nav = useNavigation();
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
        onSuccess: (r) => { Alert.alert('Điểm danh thành công', `+${r.reward} yêu thưởng (chuỗi ${r.streak} ngày)`); refresh(); },
        onError: onErr,
    });
    const claim = useMutation({
        mutationFn: (k: MissionKey) => RewardsApi.claimMission(k),
        onSuccess: (r) => { Alert.alert('Đã nhận', `+${r.reward} yêu thưởng`); refresh(); },
        onError: onErr,
    });
    const redeem = useMutation({
        mutationFn: () => RewardsApi.redeemGiftCode(giftCode.trim()),
        onSuccess: (r) => { setGiftCode(''); Alert.alert('Đổi mã thành công', `+${r.reward} yêu thưởng`); refresh(); },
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
            await Share.share({ message: `Vào YÊU đọc truyện cùng mình nhé! Mã mời ${code}: https://yeuyeu.net/?ref=${code}` });
            refresh();
        },
        onError: onErr,
    });

    if (status.isLoading) return <Loading />;
    if (status.isError || !status.data) {
        return <ErrorView message={describeError(status.error)} onRetry={() => status.refetch()} />;
    }
    const s = status.data;
    const { checkedInToday, streak, schedule, nextReward } = s.checkIn;
    const L = Math.max(1, schedule.length);
    const doneInCycle = checkedInToday ? ((streak - 1) % L) + 1 : streak % L;
    const goBrowse = (key: MissionKey) =>
        (nav as any).navigate('MainTabs', { screen: key === 'art' ? 'Art' : 'Stories' });

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            {/* Banner — giống web */}
            <View style={styles.banner}>
                <View style={styles.bannerTitleRow}>
                    <Ionicons name="gift-outline" size={24} color={colors.onPrimaryContainer} />
                    <Text style={styles.bannerTitle}>Nhiệm vụ &amp; quà</Text>
                </View>
                <View style={styles.bannerBalRow}>
                    <Ionicons name="sparkles-outline" size={16} color={colors.onPrimaryContainer} />
                    <Text style={styles.bannerBal}>
                        Yêu thưởng hiện có: <Text style={styles.bannerBalNum}>{s.bonusBalance.toLocaleString('vi-VN')}</Text>
                    </Text>
                </View>
                <Text style={styles.bannerNote}>
                    Yêu thưởng dùng để mở khoá chương / truyện VIP (tự trừ trước yêu nạp). Không chuyển, ủng hộ hay rút được.
                </Text>
            </View>

            {!s.enabled ? (
                <View style={styles.card}>
                    <Text style={styles.note}>Chương trình thưởng đang tạm dừng.</Text>
                </View>
            ) : null}

            {/* Điểm danh */}
            <View style={styles.card}>
                <View style={styles.titleRow}>
                    <Ionicons name="calendar-outline" size={20} color={colors.primary} />
                    <Text style={styles.title}>Điểm danh hằng ngày</Text>
                </View>
                <Text style={styles.note}>
                    {streak > 0
                        ? `Chuỗi hiện tại: ${streak} ngày liên tiếp`
                        : 'Điểm danh mỗi ngày để nhận yêu thưởng tăng dần'}
                </Text>
                {schedule.length > 0 ? (
                    <View style={styles.scheduleGrid}>
                        {schedule.map((reward, i) => {
                            const done = i < doneInCycle;
                            const isNext = i === doneInCycle && !checkedInToday;
                            return (
                                <View
                                    key={i}
                                    style={[
                                        styles.dayCell,
                                        done && styles.dayCellDone,
                                        isNext && styles.dayCellNext,
                                    ]}
                                >
                                    <Text style={[styles.dayLabel, done && { color: colors.onPrimary }]}>N{i + 1}</Text>
                                    {done ? (
                                        <Ionicons name="checkmark" size={16} color={colors.onPrimary} />
                                    ) : (
                                        <Text style={[styles.dayReward, isNext && { color: colors.onPrimaryContainer }]}>
                                            +{reward}
                                        </Text>
                                    )}
                                </View>
                            );
                        })}
                    </View>
                ) : null}
                <Pressable
                    style={[styles.btn, (checkedInToday || !s.enabled) && styles.btnOff]}
                    disabled={checkedInToday || checkIn.isPending || !s.enabled}
                    onPress={() => checkIn.mutate()}
                >
                    <Text style={styles.btnText}>
                        {checkedInToday
                            ? `Đã điểm danh hôm nay${s.checkIn.todayReward ? ` (+${s.checkIn.todayReward} yêu)` : ''} — mai nhận +${nextReward}`
                            : `Điểm danh nhận +${nextReward} yêu thưởng`}
                    </Text>
                </Pressable>
            </View>

            {/* Nhiệm vụ */}
            {s.missions.length > 0 ? (
                <View style={styles.card}>
                    <Text style={styles.title}>Nhiệm vụ hôm nay</Text>
                    <Text style={styles.note}>Làm mới lúc 0 giờ mỗi ngày.</Text>
                    {s.missions.map((m) => {
                        const done = m.progress >= m.target;
                        const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
                        const pending = claim.isPending && claim.variables === m.key;
                        return (
                            <View key={m.key} style={styles.row}>
                                <View style={styles.missionIcon}>
                                    <Ionicons name={MISSION_ICON[m.key]} size={18} color={colors.onPrimaryContainer} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <View style={styles.missionTop}>
                                        <Text style={styles.rowTitle} numberOfLines={1}>{m.label}</Text>
                                        <Text style={styles.progressText}>{m.progress}/{m.target}</Text>
                                    </View>
                                    <View style={styles.barTrack}>
                                        <View style={[styles.barFill, { width: `${pct}%` }]} />
                                    </View>
                                </View>
                                {m.claimed ? (
                                    <Text style={styles.claimedText}>Đã nhận</Text>
                                ) : done ? (
                                    <Pressable
                                        style={[styles.smallBtn, !s.enabled && styles.btnOff]}
                                        disabled={pending || !s.enabled}
                                        onPress={() => claim.mutate(m.key)}
                                    >
                                        <Text style={styles.smallBtnText}>{pending ? '…' : `Nhận +${m.reward}`}</Text>
                                    </Pressable>
                                ) : (
                                    <Pressable style={styles.ctaBtn} onPress={() => goBrowse(m.key)}>
                                        <Text style={styles.ctaText}>{MISSION_CTA[m.key]} · +{m.reward}</Text>
                                    </Pressable>
                                )}
                            </View>
                        );
                    })}
                </View>
            ) : null}

            {/* Mời bạn bè */}
            {s.referral.enabled ? (
                <View style={styles.card}>
                    <View style={styles.titleRow}>
                        <Ionicons name="person-add-outline" size={20} color={colors.primary} />
                        <Text style={styles.title}>Mời bạn bè</Text>
                    </View>
                    <Text style={styles.note}>
                        Bạn nhận <Text style={styles.bold}>+{s.referral.rewardReferrer}</Text>, bạn bè nhận{' '}
                        <Text style={styles.bold}>+{s.referral.rewardReferee}</Text> yêu thưởng khi bạn ấy đăng ký qua link của bạn và điểm danh lần đầu.
                    </Text>
                    {s.referral.code ? (
                        <>
                            <View style={styles.linkRow}>
                                <Text style={styles.linkBox} numberOfLines={1}>
                                    https://yeuyeu.net/?ref={s.referral.code}
                                </Text>
                                <Pressable
                                    style={styles.shareBtn}
                                    accessibilityLabel="Chia sẻ link mời"
                                    onPress={() => shareInvite.mutate()}
                                >
                                    <Ionicons name="share-social-outline" size={18} color={colors.onPrimary} />
                                </Pressable>
                            </View>
                            <Text style={styles.noteSmall}>
                                Mã mời: <Text style={styles.bold}>{s.referral.code}</Text> · Đã mời {s.referral.invitedCount} người · {s.referral.rewardedCount} lượt đã nhận thưởng
                            </Text>
                        </>
                    ) : (
                        <Pressable
                            style={[styles.btn, shareInvite.isPending && styles.btnOff]}
                            disabled={shareInvite.isPending}
                            onPress={() => shareInvite.mutate()}
                        >
                            <Text style={styles.btnText}>
                                {shareInvite.isPending ? 'Đang tạo…' : 'Lấy link mời của tôi'}
                            </Text>
                        </Pressable>
                    )}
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

            {/* Giftcode */}
            <View style={styles.card}>
                <View style={styles.titleRow}>
                    <Ionicons name="ticket-outline" size={20} color={colors.primary} />
                    <Text style={styles.title}>Nhập giftcode</Text>
                </View>
                <View style={styles.inputRow}>
                    <TextInput style={styles.input} placeholder="VD: YEU2026" placeholderTextColor={colors.onSurfaceVariant}
                        value={giftCode} onChangeText={(t) => setGiftCode(t.toUpperCase())} autoCapitalize="characters" maxLength={64} />
                    <Pressable style={[styles.smallBtn, (!giftCode.trim() || !s.enabled) && styles.btnOff]} disabled={!giftCode.trim() || redeem.isPending || !s.enabled}
                        onPress={() => redeem.mutate()}>
                        <Text style={styles.smallBtnText}>{redeem.isPending ? '…' : 'Nhận'}</Text>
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
        card: { backgroundColor: c.surfaceContainer, borderRadius: radius.xl, padding: spacing.lg, gap: spacing.sm, borderWidth: 1, borderColor: c.outlineVariant },
        label: { fontSize: fontSize.sm, color: c.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
        big: { fontSize: 28, color: c.onSurface, fontFamily: 'BeVietnamPro_700Bold' },
        title: { fontSize: fontSize.md, color: c.onSurface, fontFamily: 'BeVietnamPro_700Bold' },
        note: { fontSize: fontSize.sm, color: c.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
        btn: { backgroundColor: c.primary, paddingVertical: spacing.md, borderRadius: radius.pill, alignItems: 'center' },
        btnOff: { opacity: 0.45 },
        btnText: { color: c.onPrimary, fontFamily: 'Inter_700Bold', fontSize: fontSize.md },
        row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
        rowTitle: { fontSize: fontSize.md, color: c.onSurface, fontFamily: 'Inter_500Medium' },
        smallBtn: { backgroundColor: c.primary, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill },
        smallBtnText: { color: c.onPrimary, fontFamily: 'Inter_700Bold', fontSize: fontSize.sm },
        code: { fontSize: 22, letterSpacing: 2, textAlign: 'center', color: c.onSurface, fontFamily: 'BeVietnamPro_700Bold' },
        inputRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
        input: { flex: 1, backgroundColor: c.surfaceContainerLow, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: c.onSurface },
        banner: { backgroundColor: c.primaryContainer, borderRadius: radius.xl, padding: spacing.lg, gap: 6 },
        bannerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        bannerTitle: { fontSize: 24, color: c.onPrimaryContainer, fontFamily: 'BeVietnamPro_700Bold' },
        bannerBalRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
        bannerBal: { fontSize: fontSize.sm, color: c.onPrimaryContainer, fontFamily: 'Inter_400Regular' },
        bannerBalNum: { fontSize: fontSize.lg, fontFamily: 'Inter_700Bold' },
        bannerNote: { fontSize: fontSize.xs, color: c.onPrimaryContainer, opacity: 0.8, fontFamily: 'Inter_400Regular' },
        titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        noteSmall: { fontSize: fontSize.xs, color: c.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
        bold: { fontFamily: 'Inter_700Bold', color: c.onSurface },
        scheduleGrid: { flexDirection: 'row', gap: 6 },
        dayCell: { flex: 1, borderRadius: radius.md, paddingVertical: 8, alignItems: 'center', borderWidth: 1, borderColor: c.outlineVariant, backgroundColor: c.surfaceContainerHigh, minHeight: 52, justifyContent: 'center' },
        dayCellDone: { backgroundColor: c.primary, borderColor: 'transparent' },
        dayCellNext: { backgroundColor: c.primaryContainer, borderColor: c.primary },
        dayLabel: { fontSize: 10, fontFamily: 'Inter_500Medium', color: c.onSurfaceVariant },
        dayReward: { fontSize: fontSize.sm, fontFamily: 'Inter_700Bold', color: c.onSurfaceVariant },
        missionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.primaryContainer, alignItems: 'center', justifyContent: 'center' },
        missionTop: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
        progressText: { fontSize: fontSize.xs, color: c.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
        barTrack: { height: 6, borderRadius: 3, backgroundColor: c.surfaceVariant, marginTop: 6, overflow: 'hidden' },
        barFill: { height: '100%', backgroundColor: c.primary, borderRadius: 3 },
        claimedText: { width: 96, textAlign: 'right', fontSize: fontSize.xs, color: c.onSurfaceVariant, fontFamily: 'Inter_700Bold' },
        ctaBtn: { width: 96, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: c.surfaceContainerHigh, alignItems: 'center' },
        ctaText: { fontSize: 11, color: c.onSurface, fontFamily: 'Inter_700Bold', textAlign: 'center' },
        linkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        linkBox: { flex: 1, paddingHorizontal: spacing.md, paddingVertical: 10, borderRadius: radius.md, backgroundColor: c.surfaceContainerHigh, color: c.onSurface, fontFamily: 'Inter_400Regular', fontSize: fontSize.sm },
        shareBtn: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
    });
