import React, { useMemo, useState } from 'react';
import {
    Image,
    ActivityIndicator,
    FlatList,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { artKeys, useArtComments, useAddArtComment } from '@/lib/hooks/art';
import { useSafety } from '@/contexts/safety-context';
import { SafetyReminderModal } from '@/components/safety/SafetyReminderModal';
import { ArtApi, type ArtComment, type ArtPost } from '@/lib/api/art.service';
import { ReportModal } from '@/components/ReportModal';

interface Props {
    post: ArtPost | null;
    onClose: () => void;
    isLoggedIn: boolean;
    currentUserId?: string;
}

function formatTime(iso: string) {
    const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
    if (m < 1) return 'vừa xong';
    if (m < 60) return `${m} phút`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} giờ`;
    return `${Math.floor(h / 24)} ngày`;
}

export function ArtCommentModal({ post, onClose, isLoggedIn, currentUserId }: Props) {
    const qc = useQueryClient();
    const { colors } = useAppTheme();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { controls } = useSafety();
    const [text, setText] = useState('');
    const [pendingSend, setPendingSend] = useState(false);
    const [reporting, setReporting] = useState<ArtComment | null>(null);

    const query = useArtComments(post?.id ?? '', !!post);
    const { mutate: addComment, isPending } = useAddArtComment(post?.id ?? '');

    const comments = useMemo(
        () => query.data?.pages.flatMap((p) => p.items) ?? [],
        [query.data],
    );

    const commentsDisabled = !controls.comments;

    const deleteComment = async (id: string) => {
        try {
            await ArtApi.deleteComment(id);
        } catch {
            return;
        }
        if (post) qc.invalidateQueries({ queryKey: artKeys.comments(post.id) });
    };

    const handleSend = () => {
        if (!text.trim() || !post) return;
        addComment(text.trim(), {
            onSuccess: () => setText(''),
        });
    };

    const handleSendPress = () => {
        if (!text.trim() || !post) return;
        if (commentsDisabled) return;
        setPendingSend(true);
    };

    const handleConfirmReminder = () => {
        setPendingSend(false);
        handleSend();
    };

    return (
        <Modal visible={!!post} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} />
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={styles.sheet}
            >
                <View style={styles.handle} />
                <View style={styles.header}>
                    <Text style={styles.title}>Bình luận</Text>
                    <Pressable onPress={onClose} hitSlop={10}>
                        <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
                    </Pressable>
                </View>

                <FlatList
                    data={comments}
                    keyExtractor={(c) => c.id}
                    style={styles.list}
                    contentContainerStyle={{ paddingBottom: spacing.lg }}
                    onEndReachedThreshold={0.3}
                    onEndReached={() => {
                        if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
                    }}
                    ListEmptyComponent={
                        query.isLoading ? (
                            <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
                        ) : (
                            <Text style={styles.empty}>Chưa có bình luận nào</Text>
                        )
                    }
                    ListFooterComponent={
                        query.hasNextPage ? (
                            <Pressable onPress={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                                <Text style={styles.moreBtn}>
                                    {query.isFetchingNextPage ? 'Đang tải...' : 'Xem thêm'}
                                </Text>
                            </Pressable>
                        ) : null
                    }
                    renderItem={({ item }) => (
                        <View style={styles.commentItem}>
                            {item.user.avatar ? (
                                <Image source={{ uri: item.user.avatar }} style={styles.cAvatar} />
                            ) : (
                                <View style={[styles.cAvatar, styles.cAvatarFallback]}>
                                    <Text style={styles.cAvatarLetter}>
                                        {(item.user.displayName || item.user.username)[0]?.toUpperCase()}
                                    </Text>
                                </View>
                            )}
                            <View style={styles.commentBody}>
                                <Text>
                                    <Text style={styles.commentUser}>
                                        {item.user.displayName || item.user.username}
                                    </Text>
                                    <Text style={styles.commentTime}>  {formatTime(item.createdAt)}</Text>
                                </Text>
                                <Text style={styles.commentText}>{item.content}</Text>
                            </View>
                            {currentUserId === item.user.id ? (
                                <Pressable onPress={() => deleteComment(item.id)} hitSlop={8}>
                                    <Ionicons name="trash-outline" size={16} color={colors.onSurfaceVariant} />
                                </Pressable>
                            ) : isLoggedIn ? (
                                <Pressable
                                    onPress={() => setReporting(item)}
                                    hitSlop={8}
                                    accessibilityLabel="Báo cáo bình luận"
                                >
                                    <Ionicons name="flag-outline" size={16} color={colors.onSurfaceVariant} />
                                </Pressable>
                            ) : null}
                        </View>
                    )}
                />

                {isLoggedIn ? (
                    commentsDisabled ? (
                        <Text style={styles.loginHint}>
                            Tính năng bình luận đã bị phụ huynh / người giám hộ tắt.
                        </Text>
                    ) : (
                        <View style={styles.inputRow}>
                            <TextInput
                                style={styles.input}
                                value={text}
                                onChangeText={setText}
                                placeholder="Viết bình luận..."
                                placeholderTextColor={colors.onSurfaceVariant}
                                multiline
                                maxLength={1000}
                            />
                            <Pressable
                                onPress={handleSendPress}
                                disabled={!text.trim() || isPending}
                                style={[styles.sendBtn, (!text.trim() || isPending) && { opacity: 0.4 }]}
                            >
                                {isPending ? (
                                    <ActivityIndicator size="small" color={colors.onPrimary} />
                                ) : (
                                    <Ionicons name="send" size={16} color={colors.onPrimary} />
                                )}
                            </Pressable>
                        </View>
                    )
                ) : (
                    <Text style={styles.loginHint}>Đăng nhập để bình luận</Text>
                )}
                {/* Edge-to-edge: chừa chỗ cho thanh điều hướng / home indicator. View đệm chứ
                    không paddingBottom vì KeyboardAvoidingView (iOS "padding") ghi đè paddingBottom. */}
                <View style={{ height: insets.bottom }} />
            </KeyboardAvoidingView>

            <SafetyReminderModal
                visible={pendingSend}
                action="gửi bình luận"
                onCancel={() => setPendingSend(false)}
                onConfirm={handleConfirmReminder}
            />

            <ReportModal
                visible={!!reporting}
                targetType="ART_COMMENT"
                targetId={reporting?.id}
                title="Báo cáo bình luận"
                subtitle={reporting?.content}
                onClose={() => setReporting(null)}
            />
        </Modal>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        backdrop: { flex: 1 },
        sheet: {
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            maxHeight: '70%',
            paddingBottom: Platform.OS === 'ios' ? 28 : 16,
        },
        handle: {
            width: 36,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.outlineVariant,
            alignSelf: 'center',
            marginTop: spacing.sm,
            marginBottom: spacing.md,
        },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.outlineVariant,
        },
        title: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        list: { flex: 1, paddingHorizontal: spacing.lg },
        empty: {
            textAlign: 'center',
            marginTop: spacing.xl,
            color: colors.onSurfaceVariant,
            fontFamily: 'Inter_400Regular',
            fontSize: 14,
        },
        commentItem: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.sm },
        commentBody: { flex: 1, gap: 2 },
        cAvatar: { width: 32, height: 32, borderRadius: 16 },
        cAvatarFallback: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
        cAvatarLetter: { fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.surface },
        commentUser: { fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        commentTime: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        moreBtn: { textAlign: 'center', paddingVertical: spacing.sm, fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.primary },
        commentText: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.onSurface, lineHeight: 20 },
        inputRow: {
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: spacing.sm,
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.sm,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.outlineVariant,
        },
        input: {
            flex: 1,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.xl,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            fontSize: 14,
            fontFamily: 'Inter_400Regular',
            color: colors.onSurface,
            maxHeight: 100,
        },
        sendBtn: {
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
        },
        loginHint: {
            textAlign: 'center',
            padding: spacing.md,
            color: colors.onSurfaceVariant,
            fontFamily: 'Inter_400Regular',
            fontSize: 13,
        },
    });
