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
import { useAuth } from '@/contexts/auth-context';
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
    const { isAuthenticated } = useAuth();
    const route = useRoute<RouteProp<RootStackParamList, 'Feedback'>>();

    const [category, setCategory] = useState<FeedbackCategory>(
        route.params?.category ?? 'SUGGESTION',
    );
    const [message, setMessage] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [mine, setMine] = useState<BugReport[]>([]);
    // Phản hồi đang mở cuộc trao đổi — mở sẵn khi vào từ thông báo "YÊU đã trả lời".
    const [openId, setOpenId] = useState<string | null>(route.params?.openId ?? null);
    const [replyText, setReplyText] = useState('');
    const [replying, setReplying] = useState(false);

    useEffect(() => {
        if (route.params?.openId) setOpenId(route.params.openId);
    }, [route.params?.openId]);

    const sendReply = async (id: string) => {
        const content = replyText.trim();
        if (!content || replying) return;
        setReplying(true);
        try {
            const msg = await FeedbackApi.reply(id, content);
            setMine((list) =>
                list.map((r) =>
                    r.id === id
                        ? { ...r, status: 'OPEN', messages: [...(r.messages ?? []), msg] }
                        : r,
                ),
            );
            setReplyText('');
        } catch (e: any) {
            Alert.alert(
                'Không gửi được',
                e?.response?.status === 429
                    ? 'Bạn nhắn nhanh quá — vui lòng chờ khoảng 1 phút rồi gửi lại.'
                    : describeError(e),
            );
        } finally {
            setReplying(false);
        }
    };

    const option = FEEDBACK_CATEGORIES.find((c) => c.value === category) ?? FEEDBACK_CATEGORIES[0];

    const [loadError, setLoadError] = useState(false);
    // Lỗi tải thì GIỮ danh sách cũ + báo lỗi kèm nút thử lại (nơi duy nhất đọc trả lời).
    const loadMine = useCallback(() => {
        if (!isAuthenticated) {
            // Khách / bị buộc đăng xuất: xoá sạch hộp thư của tài khoản trước (người dùng chung máy).
            setMine([]);
            setLoadError(false);
            setOpenId(null);
            setReplyText('');
            return;
        }
        FeedbackApi.listMine()
            .then((list) => {
                setMine(list);
                setLoadError(false);
            })
            .catch((e) => {
                console.warn('Không tải được phản hồi đã gửi', e);
                setLoadError(true);
            });
    }, [isAuthenticated]);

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
        let created: Awaited<ReturnType<typeof FeedbackApi.create>>;
        try {
            created = await FeedbackApi.create(category, message, !isAuthenticated);
        } catch (e) {
            setSubmitting(false);
            Alert.alert(
                'Không gửi được',
                (e as any)?.response?.status === 429
                    ? 'Bạn gửi quá nhiều lần trong thời gian ngắn. Vui lòng thử lại sau khoảng 10 phút (nội dung đã nhập vẫn được giữ).'
                    : describeError(e),
            );
            return;
        }
        setSubmitting(false);
        setMessage('');
        loadMine();
        Alert.alert(
            'Đã gửi',
            (category === 'CHILD_SAFETY'
                ? 'Cảm ơn bạn. Báo cáo về an toàn trẻ em được ưu tiên xử lý.'
                : 'Cảm ơn bạn! Đội ngũ YÊU sẽ xem xét sớm nhất.') +
                ((created?.reporterId === undefined ? isAuthenticated : !!created.reporterId) ? '' : '\n\nBạn đang gửi ẩn danh nên sẽ không nhận được trả lời. Đăng nhập nếu muốn theo dõi phản hồi.'),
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
                    hồi đều được đọc{isAuthenticated ? ' và bạn theo dõi được trạng thái xử lý ở cuối trang' : ' (đăng nhập nếu muốn nhận trả lời)'}.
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

                {loadError ? (
                    <Pressable style={styles.loadError} onPress={loadMine}>
                        <Ionicons name="alert-circle" size={18} color={colors.error} />
                        <Text style={styles.loadErrorText}>
                            Không tải được phản hồi đã gửi. Chạm để thử lại.
                        </Text>
                    </Pressable>
                ) : null}

                {mine.length > 0 ? (
                    <>
                        <Text style={styles.sectionTitle}>PHẢN HỒI ĐÃ GỬI</Text>
                        {mine.map((r) => {
                            const open = openId === r.id;
                            const msgs = r.messages ?? [];
                            const adminReplies = msgs.filter((m) => m.fromAdmin).length;
                            return (
                                <View key={r.id} style={styles.reportCard}>
                                    <Pressable
                                        style={styles.reportRow}
                                        onPress={() => {
                                            setOpenId(open ? null : r.id);
                                            setReplyText('');
                                        }}
                                    >
                                        <View style={styles.flex}>
                                            <Text style={styles.reportTitle} numberOfLines={2}>
                                                {r.title}
                                            </Text>
                                            <Text style={styles.reportDate}>
                                                {new Date(r.createdAt).toLocaleDateString('vi-VN')}
                                                {adminReplies > 0 ? `  ·  ${adminReplies} trả lời` : ''}
                                            </Text>
                                        </View>
                                        <View style={styles.statusBadge}>
                                            <Text style={styles.statusText}>
                                                {STATUS_LABELS[r.status] ?? r.status}
                                            </Text>
                                        </View>
                                        <Ionicons
                                            name={open ? 'chevron-up' : 'chevron-down'}
                                            size={16}
                                            color={colors.onSurfaceVariant}
                                        />
                                    </Pressable>
                                    {open ? (
                                        <View style={styles.thread}>
                                            {r.description ? (
                                                <View style={[styles.bubble, styles.bubbleMine]}>
                                                    <Text style={styles.bubbleMetaMine}>Bạn</Text>
                                                    <Text style={styles.bubbleTextMine}>{r.description}</Text>
                                                </View>
                                            ) : null}
                                            {msgs.map((m) => {
                                                const mineMsg = !m.fromAdmin;
                                                return (
                                                    <View
                                                        key={m.id}
                                                        style={[
                                                            styles.bubble,
                                                            mineMsg ? styles.bubbleMine : styles.bubbleOther,
                                                        ]}
                                                    >
                                                        <Text style={mineMsg ? styles.bubbleMetaMine : styles.bubbleMeta}>
                                                            {mineMsg ? 'Bạn' : 'Đội ngũ YÊU'} ·{' '}
                                                            {new Date(m.createdAt).toLocaleString('vi-VN')}
                                                        </Text>
                                                        <Text style={mineMsg ? styles.bubbleTextMine : styles.bubbleText}>
                                                            {m.content}
                                                        </Text>
                                                    </View>
                                                );
                                            })}
                                            <View style={styles.replyRow}>
                                                <TextInput
                                                    style={styles.replyInput}
                                                    value={replyText}
                                                    onChangeText={setReplyText}
                                                    maxLength={5000}
                                                    multiline
                                                    placeholder="Nhắn thêm cho đội ngũ YÊU…"
                                                    placeholderTextColor={colors.textMuted}
                                                    editable={!replying}
                                                />
                                                <Pressable
                                                    style={[
                                                        styles.replyBtn,
                                                        (replying || !replyText.trim()) && styles.submitBtnDisabled,
                                                    ]}
                                                    onPress={() => sendReply(r.id)}
                                                    disabled={replying || !replyText.trim()}
                                                    accessibilityLabel="Gửi"
                                                >
                                                    {replying ? (
                                                        <ActivityIndicator color={colors.onPrimary} size="small" />
                                                    ) : (
                                                        <Ionicons name="send" size={16} color={colors.onPrimary} />
                                                    )}
                                                </Pressable>
                                            </View>
                                        </View>
                                    ) : null}
                                </View>
                            );
                        })}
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
        loadError: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            marginTop: spacing.lg,
            padding: spacing.md,
            borderRadius: radius.md,
            backgroundColor: colors.errorContainer,
        },
        loadErrorText: { ...typography.bodySm, color: colors.onErrorContainer, flex: 1 },
        reportCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            marginBottom: spacing.sm,
        },
        reportRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            padding: spacing.md,
        },
        thread: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.sm },
        bubble: { maxWidth: '88%', borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
        bubbleMine: { alignSelf: 'flex-end', backgroundColor: colors.primary },
        bubbleOther: { alignSelf: 'flex-start', backgroundColor: colors.surfaceVariant },
        bubbleMeta: { fontSize: 11, color: colors.onSurfaceVariant, marginBottom: 2 },
        bubbleMetaMine: { fontSize: 11, color: colors.onPrimary, opacity: 0.75, marginBottom: 2 },
        bubbleText: { fontSize: 14, color: colors.onSurface, lineHeight: 20 },
        bubbleTextMine: { fontSize: 14, color: colors.onPrimary, lineHeight: 20 },
        replyRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
        replyInput: {
            flex: 1,
            minHeight: 44,
            maxHeight: 140,
            backgroundColor: colors.background,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
            color: colors.onSurface,
            fontSize: 14,
        },
        replyBtn: {
            width: 44,
            height: 44,
            borderRadius: radius.md,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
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
