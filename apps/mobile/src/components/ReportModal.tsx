import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { describeError } from '@/lib/error';
import {
    REPORT_REASONS,
    ReportsApi,
    type ReportReason,
    type ReportTargetType,
} from '@/lib/api/reports.service';

interface Props {
    visible: boolean;
    targetType: ReportTargetType;
    targetId?: string;
    /** Tiêu đề hộp thoại, vd "Báo cáo bình luận". */
    title: string;
    /** Trích nội dung bị báo cáo để người dùng khỏi nhầm. */
    subtitle?: string;
    onClose: () => void;
}

/**
 * Hộp thoại báo cáo nội dung/người dùng vi phạm — dùng chung cho bình luận,
 * trang cá nhân, bài ảnh… Gửi thẳng về đội kiểm duyệt (POST /reports) mà không
 * rời ứng dụng (Google Play Child Safety Standards + Apple §1.2).
 */
export function ReportModal({ visible, targetType, targetId, title, subtitle, onClose }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const [reason, setReason] = useState<ReportReason | null>(null);
    const [note, setNote] = useState('');
    const [sending, setSending] = useState(false);

    // Mỗi lần mở cho một nội dung khác thì bắt đầu lại từ đầu.
    useEffect(() => {
        if (visible) {
            setReason(null);
            setNote('');
            setSending(false);
        }
    }, [visible, targetId]);

    const close = () => {
        if (!sending) onClose();
    };

    const submit = async () => {
        if (!reason || !targetId || sending) return;
        setSending(true);
        try {
            await ReportsApi.create({
                targetType,
                targetId,
                reason,
                note: note.trim() || undefined,
            });
        } catch (e) {
            setSending(false);
            Alert.alert('Không gửi được báo cáo', describeError(e));
            return;
        }
        setSending(false);
        onClose();
        Alert.alert('Đã gửi báo cáo', 'Cảm ơn bạn. Đội kiểm duyệt sẽ xem xét sớm nhất.');
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
            <KeyboardAvoidingView
                style={styles.backdrop}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <Pressable style={StyleSheet.absoluteFill} onPress={close} />
                <View style={styles.card}>
                    <View style={styles.header}>
                        <Ionicons name="flag" size={18} color={colors.error} />
                        <Text style={styles.title}>{title}</Text>
                    </View>
                    {subtitle ? (
                        <Text style={styles.subtitle} numberOfLines={2}>
                            {subtitle}
                        </Text>
                    ) : null}

                    <ScrollView style={styles.reasons} keyboardShouldPersistTaps="handled">
                        {REPORT_REASONS.map((r) => {
                            const active = reason === r.value;
                            return (
                                <Pressable
                                    key={r.value}
                                    style={[styles.reasonRow, active && styles.reasonRowActive]}
                                    onPress={() => setReason(r.value)}
                                    disabled={sending}
                                >
                                    <Ionicons
                                        name={active ? 'radio-button-on' : 'radio-button-off'}
                                        size={18}
                                        color={active ? colors.primary : colors.onSurfaceVariant}
                                    />
                                    <Text style={styles.reasonText}>{r.label}</Text>
                                </Pressable>
                            );
                        })}
                    </ScrollView>

                    <TextInput
                        style={styles.input}
                        value={note}
                        onChangeText={setNote}
                        placeholder="Mô tả thêm (không bắt buộc)"
                        placeholderTextColor={colors.onSurfaceVariant}
                        multiline
                        maxLength={2000}
                        editable={!sending}
                    />

                    <View style={styles.actions}>
                        <Pressable style={[styles.btn, styles.cancelBtn]} onPress={close} disabled={sending}>
                            <Text style={styles.cancelText}>Huỷ</Text>
                        </Pressable>
                        <Pressable
                            style={[styles.btn, styles.submitBtn, (!reason || sending) && { opacity: 0.5 }]}
                            onPress={submit}
                            disabled={!reason || sending}
                        >
                            {sending ? (
                                <ActivityIndicator size="small" color={colors.onPrimary} />
                            ) : (
                                <Text style={styles.submitText}>Gửi báo cáo</Text>
                            )}
                        </Pressable>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        backdrop: {
            flex: 1,
            backgroundColor: colors.overlay,
            justifyContent: 'center',
            padding: spacing.lg,
        },
        card: {
            backgroundColor: colors.surface,
            borderRadius: radius.lg,
            padding: spacing.lg,
            maxHeight: '90%',
        },
        header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        title: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.lg, color: colors.onSurface, flex: 1 },
        subtitle: {
            marginTop: spacing.xs,
            fontFamily: 'Inter_400Regular',
            fontSize: fontSize.sm,
            color: colors.onSurfaceVariant,
        },
        reasons: { marginTop: spacing.md, flexGrow: 0 },
        reasonRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            paddingVertical: 10,
            paddingHorizontal: spacing.md,
            borderRadius: radius.md,
        },
        reasonRowActive: { backgroundColor: colors.surfaceContainer },
        reasonText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.md, color: colors.onSurface, flex: 1 },
        input: {
            marginTop: spacing.md,
            minHeight: 64,
            maxHeight: 120,
            padding: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
            color: colors.onSurface,
            fontFamily: 'Inter_400Regular',
            fontSize: fontSize.sm,
            textAlignVertical: 'top',
        },
        actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
        btn: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.md, alignItems: 'center' },
        cancelBtn: { backgroundColor: colors.surfaceContainer },
        cancelText: { fontFamily: 'Inter_500Medium', color: colors.onSurface },
        submitBtn: { backgroundColor: colors.primary },
        submitText: { fontFamily: 'Inter_700Bold', color: colors.onPrimary },
    });
