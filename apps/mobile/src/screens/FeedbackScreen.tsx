import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { describeError } from '@/lib/error';
import { STATUS_LABELS, type BugReport } from '@/lib/api/bug-reports.service';
import {
    FEEDBACK_CATEGORIES,
    FEEDBACK_MIN_LENGTH,
    FeedbackApi,
    type FeedbackCategory,
} from '@/lib/api/feedback.service';
import type { RootNavigation, RootStackParamList } from '@/navigation/types';

/**
 * Góp ý & Báo cáo — kênh gửi phản hồi, thắc mắc, báo cáo vi phạm (kể cả vấn đề
 * an toàn trẻ em) tới đội ngũ YÊU ngay trong ứng dụng, không phải mở trình
 * duyệt hay email. Thay cho màn "Báo lỗi" cũ (lỗi ứng dụng nay là một loại).
 */
export const FeedbackScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const route = useRoute<RouteProp<RootStackParamList, 'Feedback'>>();

    const [category, setCategory] = useState<FeedbackCategory>(
        route.params?.category ?? 'SUGGESTION',
    );
    const [message, setMessage] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [mine, setMine] = useState<BugReport[]>([]);

    const option = FEEDBACK_CATEGORIES.find((c) => c.value === category) ?? FEEDBACK_CATEGORIES[0];

    const loadMine = useCallback(() => {
        FeedbackApi.listMine()
            .then(setMine)
            .catch(() => setMine([]));
    }, []);

    useEffect(loadMine, [loadMine]);

    const submit = async () => {
        if (message.trim().length < FEEDBACK_MIN_LENGTH) {
            Alert.alert(
                'Thiếu thông tin',
                `Nội dung cần ít nhất ${FEEDBACK_MIN_LENGTH} ký tự để đội ngũ hiểu và xử lý được.`,
            );
            return;
        }
        setSubmitting(true);
        try {
            await FeedbackApi.create(category, message);
        } catch (e) {
            setSubmitting(false);
            Alert.alert('Không gửi được', describeError(e));
            return;
        }
        setSubmitting(false);
        setMessage('');
        loadMine();
        Alert.alert(
            'Đã gửi',
            category === 'CHILD_SAFETY'
                ? 'Cảm ơn bạn. Báo cáo về an toàn trẻ em được ưu tiên xử lý.'
                : 'Cảm ơn bạn! Đội ngũ YÊU sẽ xem xét sớm nhất.',
        );
    };

    return (
        <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
        >
            <ScrollView
                style={styles.flex}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
            >
                <Text style={styles.intro}>
                    Gửi góp ý, thắc mắc hoặc báo cáo vi phạm tới đội ngũ YÊU ngay tại đây. Mọi phản
                    hồi đều được đọc và bạn theo dõi được trạng thái xử lý ở cuối trang.
                </Text>

                <Text style={styles.label}>Bạn muốn gửi về việc gì?</Text>
                <View style={styles.chipRow}>
                    {FEEDBACK_CATEGORIES.map((c) => {
                        const active = category === c.value;
                        return (
                            <Pressable
                                key={c.value}
                                style={[styles.chip, active && styles.chipActive]}
                                onPress={() => setCategory(c.value)}
                            >
                                <Ionicons
                                    name={c.icon}
                                    size={15}
                                    color={active ? colors.onPrimary : colors.onSurfaceVariant}
                                />
                                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                                    {c.label}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>

                {category === 'CHILD_SAFETY' ? (
                    <View style={styles.notice}>
                        <Ionicons name="shield-checkmark" size={20} color={colors.onErrorContainer} />
                        <Text style={styles.noticeText}>
                            YÊU nghiêm cấm mọi nội dung, hành vi bóc lột hoặc xâm hại trẻ em. Hãy mô
                            tả điều bạn thấy và nơi nó xuất hiện — đừng tải lên hay chia sẻ lại hình
                            ảnh vi phạm. Nếu một trẻ đang gặp nguy hiểm, hãy gọi Tổng đài Quốc gia
                            Bảo vệ Trẻ em 111 (miễn phí, 24/7).
                        </Text>
                    </View>
                ) : null}

                <Text style={styles.label}>Nội dung</Text>
                <TextInput
                    style={styles.input}
                    value={message}
                    onChangeText={setMessage}
                    maxLength={5000}
                    multiline
                    textAlignVertical="top"
                    placeholder={option.placeholder}
                    placeholderTextColor={colors.textMuted}
                    editable={!submitting}
                />

                <Pressable
                    style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
                    onPress={submit}
                    disabled={submitting}
                >
                    {submitting ? (
                        <ActivityIndicator color={colors.onPrimary} size="small" />
                    ) : (
                        <Ionicons name="send" size={16} color={colors.onPrimary} />
                    )}
                    <Text style={styles.submitText}>{submitting ? 'Đang gửi...' : 'Gửi'}</Text>
                </Pressable>

                <Pressable style={styles.linkRow} onPress={() => nav.navigate('ChildSafety')}>
                    <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                    <Text style={styles.linkText}>Xem Tiêu chuẩn an toàn cho trẻ em của YÊU</Text>
                </Pressable>

                {mine.length > 0 ? (
                    <>
                        <Text style={styles.sectionTitle}>PHẢN HỒI ĐÃ GỬI</Text>
                        {mine.map((r) => (
                            <View key={r.id} style={styles.reportRow}>
                                <View style={styles.flex}>
                                    <Text style={styles.reportTitle} numberOfLines={2}>
                                        {r.title}
                                    </Text>
                                    <Text style={styles.reportDate}>
                                        {new Date(r.createdAt).toLocaleDateString('vi-VN')}
                                    </Text>
                                </View>
                                <View style={styles.statusBadge}>
                                    <Text style={styles.statusText}>
                                        {STATUS_LABELS[r.status] ?? r.status}
                                    </Text>
                                </View>
                            </View>
                        ))}
                    </>
                ) : null}
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        flex: { flex: 1 },
        content: {
            padding: spacing.lg,
            paddingBottom: spacing.xl * 2,
            backgroundColor: colors.background,
            flexGrow: 1,
        },
        intro: { ...typography.bodySm, color: colors.onSurfaceVariant, lineHeight: 20 },
        label: {
            ...typography.labelMd,
            color: colors.onSurfaceVariant,
            marginBottom: spacing.xs,
            marginTop: spacing.lg,
        },
        chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        chip: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: spacing.md,
            paddingVertical: 7,
            borderRadius: radius.pill,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
        },
        chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
        chipText: { fontSize: 13, color: colors.onSurfaceVariant },
        chipTextActive: { color: colors.onPrimary, fontWeight: '600' },
        notice: {
            flexDirection: 'row',
            gap: spacing.sm,
            marginTop: spacing.md,
            padding: spacing.md,
            borderRadius: radius.md,
            backgroundColor: colors.errorContainer,
        },
        noticeText: { ...typography.bodySm, color: colors.onErrorContainer, flex: 1, lineHeight: 20 },
        input: {
            minHeight: 150,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
            color: colors.onSurface,
            fontSize: 14,
        },
        submitBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingVertical: spacing.md,
            marginTop: spacing.lg,
        },
        submitBtnDisabled: { opacity: 0.6 },
        submitText: { color: colors.onPrimary, fontWeight: '700', fontSize: 15 },
        linkRow: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: spacing.md,
            marginTop: spacing.sm,
        },
        linkText: { ...typography.bodySm, color: colors.primary },
        sectionTitle: {
            ...typography.labelMd,
            color: colors.onSurfaceVariant,
            marginTop: spacing.lg,
            marginBottom: spacing.sm,
            letterSpacing: 1,
        },
        reportRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            padding: spacing.md,
            marginBottom: spacing.sm,
        },
        reportTitle: { color: colors.onSurface, fontSize: 14, fontWeight: '600' },
        reportDate: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
        statusBadge: {
            paddingHorizontal: spacing.sm,
            paddingVertical: 4,
            borderRadius: radius.pill,
            backgroundColor: colors.surfaceVariant,
        },
        statusText: { fontSize: 12, color: colors.onSurfaceVariant, fontWeight: '600' },
    });
