import React, { useMemo } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { fontSize, radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { MonetizationService, type MonetizationEligibility } from '@/lib/api/monetization.service';
import { formatNumber } from '@/lib/format';
import type { RootNavigation } from '@/navigation/types';

/** Tiến độ mở khoá Trung tâm Kiếm tiền — theo docs/Điều Kiện Bật Kiếm Tiền.docx. */
export const EligibilityScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const { data, isLoading } = useQuery<MonetizationEligibility>({
        queryKey: ['monetization', 'eligibility', 'me'],
        queryFn: () => MonetizationService.getMyEligibility(),
        staleTime: 5 * 60 * 1000,
    });

    if (isLoading || !data) {
        return (
            <View style={styles.center}>
                <ActivityIndicator color={colors.primary} />
            </View>
        );
    }

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <View>
                <Text style={styles.title}>Mở khoá kiếm tiền từ quảng cáo</Text>
                <Text style={styles.subtitle}>
                    Đăng truyện VIP, đặt giá chương, donate và rút yêu đã mở tự do cho mọi tác giả. Đạt đủ 4 điều kiện bên dưới để mở thêm quyền nhận yêu từ quảng cáo trong truyện.
                </Text>
            </View>

            {/* Quyền lợi sẽ được mở */}
            <View style={styles.benefitCard}>
                <Text style={styles.benefitTitle}>Quyền lợi khi đủ điều kiện</Text>
                <View style={styles.benefitRow}>
                    <Ionicons name="megaphone-outline" size={16} color={colors.primary} />
                    <Text style={styles.benefitText}>Nhận yêu từ quảng cáo trong truyện</Text>
                </View>
                <View style={styles.benefitRow}>
                    <Ionicons name="checkmark-circle-outline" size={16} color={colors.primary} />
                    <Text style={styles.benefitText}>Tick xanh ✓ + ưu tiên hiển thị</Text>
                </View>
                <Text style={styles.footnote}>
                    Đăng truyện VIP, đặt giá yêu cho chương (FREEMIUM) và nhận donate không cần điều kiện — mọi tác giả dùng được ngay.
                </Text>
            </View>

            {data.eligible && (
                <View style={styles.successCard}>
                    <View style={{ gap: 4 }}>
                        <Text style={styles.successTitle}>Chúc mừng!</Text>
                        <Text style={styles.successSubtitle}>
                            Bạn đã đủ điều kiện — có thể bật nhận yêu từ quảng cáo trong truyện.
                        </Text>
                    </View>
                    <Pressable onPress={() => nav.replace('Earnings')} style={styles.cta}>
                        <Text style={styles.ctaText}>Vào Trung tâm Kiếm tiền</Text>
                        <Ionicons name="arrow-forward" size={16} color={colors.onPrimary} />
                    </Pressable>
                </View>
            )}

            <ProgressCard
                icon="eye"
                title="Tổng lượt xem"
                current={data.progress.totalViews.current}
                required={data.progress.totalViews.required}
                ok={data.criteria.totalViews}
            />
            <ProgressCard
                icon="people"
                title="Người theo dõi tác giả"
                current={data.progress.followers.current}
                required={data.progress.followers.required}
                ok={data.criteria.followers}
            />
            <BinaryCard
                icon="shield-checkmark"
                title="Tài khoản không vi phạm"
                ok={data.criteria.accountOk}
                okMessage="Tài khoản đang hoạt động bình thường"
                failMessage={data.reasons?.accountOk ?? 'Có báo cáo vi phạm gần đây'}
            />
            <BinaryCard
                icon="document-text"
                title="Nội dung không vi phạm"
                ok={data.criteria.contentOk}
                okMessage="Không có nội dung bị xử lý vi phạm"
                failMessage={data.reasons?.contentOk ?? 'Có nội dung bị xử lý vi phạm gần đây'}
            />

            <Text style={styles.footnote}>
                Tiêu chí tài khoản / nội dung tính trong cửa sổ 90 ngày gần nhất. Nếu bạn nhận được báo cáo vi phạm đã được xử lý, sau 90 ngày trạng thái sẽ tự khôi phục.
            </Text>
        </ScrollView>
    );
};

function ProgressCard({
    icon,
    title,
    current,
    required,
    ok,
}: {
    icon: any;
    title: string;
    current: number;
    required: number;
    ok: boolean;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const pct = Math.min(100, Math.round((current / required) * 100));
    return (
        <View style={[styles.card, ok && styles.cardOk]}>
            <View style={styles.cardHead}>
                <View style={[styles.iconBox, ok && styles.iconBoxOk]}>
                    <Ionicons name={ok ? 'checkmark' : icon} size={18} color={ok ? colors.onPrimary : colors.onSurfaceVariant} />
                </View>
                <Text style={styles.cardTitle}>{title}</Text>
            </View>
            <Text style={styles.cardValue}>
                {formatNumber(current)}
                <Text style={styles.cardValueMuted}> / {formatNumber(required)}</Text>
            </Text>
            <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${pct}%` }]} />
            </View>
        </View>
    );
}

function BinaryCard({
    icon,
    title,
    ok,
    okMessage,
    failMessage,
}: {
    icon: any;
    title: string;
    ok: boolean;
    okMessage: string;
    failMessage: string;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    return (
        <View style={[styles.card, ok ? styles.cardOk : styles.cardErr]}>
            <View style={styles.cardHead}>
                <View style={[styles.iconBox, ok ? styles.iconBoxOk : styles.iconBoxErr]}>
                    <Ionicons name={ok ? 'checkmark' : 'close'} size={18} color={colors.onPrimary} />
                </View>
                <Text style={styles.cardTitle}>{title}</Text>
            </View>
            <Text style={styles.cardMessage}>{ok ? okMessage : failMessage}</Text>
        </View>
    );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.surface },
    content: { padding: spacing.lg, gap: spacing.md },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    title: { ...typography.headlineLg, color: colors.onSurface, fontSize: 24 },
    subtitle: { ...typography.bodyMd, color: colors.onSurfaceVariant },
    benefitCard: {
        backgroundColor: colors.surfaceContainer,
        borderRadius: radius.xl,
        padding: spacing.lg,
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    benefitTitle: { ...typography.headlineSm, fontSize: 16, color: colors.onSurface },
    benefitRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    benefitText: { ...typography.bodySm, color: colors.onSurfaceVariant },
    successCard: {
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.lg,
        backgroundColor: colors.primaryContainer,
        borderWidth: 1,
        borderColor: colors.primary,
    },
    successTitle: { ...typography.headlineSm, color: colors.onSurface, fontSize: 16 },
    successSubtitle: { ...typography.bodySm, color: colors.onSurfaceVariant },
    cta: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        backgroundColor: colors.primary,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm + 2,
        borderRadius: radius.md,
    },
    ctaText: { ...typography.labelMd, color: colors.onPrimary, fontFamily: 'Inter_700Bold' },
    card: {
        backgroundColor: colors.surfaceContainerLowest,
        borderRadius: radius.lg,
        padding: spacing.lg,
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    cardOk: { borderColor: colors.primary, backgroundColor: colors.primaryContainer },
    cardErr: { borderColor: colors.error, backgroundColor: colors.errorContainer },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    iconBox: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: colors.surfaceContainer,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconBoxOk: { backgroundColor: colors.primary },
    iconBoxErr: { backgroundColor: colors.error },
    cardTitle: { ...typography.headlineSm, fontSize: 15, color: colors.onSurface, flex: 1 },
    cardValue: { ...typography.headlineLg, fontSize: 22, color: colors.onSurface },
    cardValueMuted: { ...typography.bodyMd, color: colors.onSurfaceVariant, fontSize: fontSize.md },
    cardMessage: { ...typography.bodyMd, color: colors.onSurfaceVariant },
    progressBar: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceContainer, overflow: 'hidden' },
    progressFill: { height: '100%', backgroundColor: colors.primary },
    footnote: { ...typography.bodySm, color: colors.onSurfaceVariant, marginTop: spacing.sm },
});
