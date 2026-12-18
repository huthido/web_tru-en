import React, { useMemo, useState } from 'react';
import {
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
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useSafety } from '@/contexts/safety-context';
import { useAuth } from '@/contexts/auth-context';
import { CommentsApi, type Comment } from '@/lib/api/comments.service';
import { describeError } from '@/lib/error';
import { ReportModal } from '@/components/ReportModal';

interface Props {
    visible: boolean;
    chapterId?: string;
    onClose: () => void;
}

export function ChapterCommentsSheet({ visible, chapterId, onClose }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    // Edge-to-edge: sheet tràn xuống dưới thanh điều hướng — chừa đáy bằng inset (View đệm cuối sheet).
    const insets = useSafeAreaInsets();
    const { controls } = useSafety();
    const { isAuthenticated, user: authUser } = useAuth();
    const qc = useQueryClient();
    const [text, setText] = useState('');
    const [error, setError] = useState('');
    const [reporting, setReporting] = useState<Comment | null>(null);

    const key = ['chapter-comments', chapterId] as const;
    const query = useInfiniteQuery({
        queryKey: key,
        enabled: visible && !!chapterId && controls.comments,
        initialPageParam: 1,
        queryFn: ({ pageParam }) => CommentsApi.listChapter(chapterId!, pageParam, 20),
        getNextPageParam: (last, all) =>
            all.reduce((n, p) => n + p.comments.length, 0) < last.total ? all.length + 1 : undefined,
    });
    const comments = useMemo(() => query.data?.pages.flatMap((p) => p.comments) ?? [], [query.data]);

    const send = useMutation({
        mutationFn: () => CommentsApi.createChapter(chapterId!, text.trim()),
        onSuccess: () => {
            setText('');
            setError('');
            qc.invalidateQueries({ queryKey: key });
        },
        onError: (e) => setError(describeError(e)),
    });
    const like = useMutation({
        mutationFn: (id: string) => CommentsApi.like(id),
        onSuccess: () => qc.invalidateQueries({ queryKey: key }),
        onError: (e) => setError(describeError(e)),
    });

    const renderItem = ({ item }: { item: Comment }) => (
        <View style={styles.item}>
            <Text style={styles.name}>{item.user.displayName || item.user.username}</Text>
            <Text style={styles.body}>
                {item.isDeleted
                    ? 'Bình luận đã bị xoá'
                    : item.content.split(/(@[\w.]+)/g).map((part, i) =>
                          part.startsWith('@') && part.length > 1 ? (
                              <Text key={i} style={styles.mention}>{part}</Text>
                          ) : (
                              part
                          ),
                      )}
            </Text>
            <View style={styles.metaRow}>
                <Text style={styles.date}>{new Date(item.createdAt).toLocaleDateString('vi-VN')}</Text>
                {isAuthenticated && !item.isDeleted ? (
                    <Pressable style={styles.likeBtn} hitSlop={8} onPress={() => like.mutate(item.id)}>
                        <Ionicons
                            name={item.likedByMe ? 'heart' : 'heart-outline'}
                            size={15}
                            color={item.likedByMe ? colors.danger : colors.onSurfaceVariant}
                        />
                        <Text style={styles.date}>{item.likeCount ?? 0}</Text>
                    </Pressable>
                ) : null}
                {isAuthenticated && !item.isDeleted && item.user.id !== authUser?.id ? (
                    <Pressable hitSlop={8} onPress={() => setReporting(item)} accessibilityLabel="Báo cáo bình luận">
                        <Text style={styles.date}>Báo cáo</Text>
                    </Pressable>
                ) : null}
            </View>
        </View>
    );

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} />
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={styles.sheet}
            >
                <View style={styles.header}>
                    <Text style={styles.title}>Bình luận chương</Text>
                    <Pressable onPress={onClose} hitSlop={10}>
                        <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
                    </Pressable>
                </View>

                {!controls.comments ? (
                    <Text style={styles.empty}>Bình luận đang tắt trong Kiểm soát an toàn.</Text>
                ) : (
                    <FlatList
                        data={comments}
                        keyExtractor={(c) => c.id}
                        renderItem={renderItem}
                        onEndReachedThreshold={0.4}
                        onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && query.fetchNextPage()}
                        ListEmptyComponent={
                            query.isLoading ? (
                                <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
                            ) : query.isError ? (
                                <View style={{ alignItems: 'center' }}>
                                    <Text style={styles.empty}>{describeError(query.error)}</Text>
                                    <Pressable onPress={() => query.refetch()}>
                                        <Text style={styles.mention}>Thử lại</Text>
                                    </Pressable>
                                </View>
                            ) : (
                                <Text style={styles.empty}>Chưa có bình luận nào.</Text>
                            )
                        }
                    />
                )}

                {controls.comments ? (
                    isAuthenticated ? (
                        <View>
                            {error ? <Text style={styles.error}>{error}</Text> : null}
                            <View style={styles.inputRow}>
                                <TextInput
                                    style={styles.input}
                                    placeholder="Viết bình luận…"
                                    placeholderTextColor={colors.onSurfaceVariant}
                                    value={text}
                                    onChangeText={setText}
                                    maxLength={1000}
                                    multiline
                                />
                                <Pressable
                                    disabled={!text.trim() || send.isPending}
                                    onPress={() => send.mutate()}
                                    style={[styles.sendBtn, (!text.trim() || send.isPending) && { opacity: 0.5 }]}
                                >
                                    <Ionicons name="send" size={18} color={colors.onPrimary} />
                                </Pressable>
                            </View>
                        </View>
                    ) : (
                        <Text style={styles.empty}>Đăng nhập để bình luận.</Text>
                    )
                ) : null}
                {/* Chừa chỗ cho thanh điều hướng / home indicator. Dùng View đệm chứ không
                    paddingBottom vì KeyboardAvoidingView (iOS "padding") ghi đè paddingBottom. */}
                <View style={{ height: insets.bottom }} />
            </KeyboardAvoidingView>

            <ReportModal
                visible={!!reporting}
                targetType="COMMENT"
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
        backdrop: { flex: 1, backgroundColor: colors.overlay },
        sheet: {
            maxHeight: '75%',
            minHeight: '45%',
            backgroundColor: colors.surfaceContainerLowest,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            padding: spacing.lg,
        },
        header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
        title: { fontSize: fontSize.lg, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        item: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.outlineVariant },
        name: { fontSize: fontSize.sm, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        body: { marginTop: 2, fontSize: fontSize.md, color: colors.onSurface, fontFamily: 'Inter_400Regular' },
        metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: 4 },
        mention: { color: colors.primary, fontFamily: 'Inter_700Bold' },
        date: { fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
        likeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
        empty: { textAlign: 'center', color: colors.onSurfaceVariant, marginVertical: spacing.xl, fontFamily: 'Inter_400Regular' },
        error: { color: colors.danger, fontSize: fontSize.sm, marginBottom: 4 },
        inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: spacing.sm },
        input: {
            flex: 1,
            maxHeight: 100,
            borderRadius: radius.lg,
            backgroundColor: colors.surfaceContainerLow,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
            color: colors.onSurface,
            fontFamily: 'Inter_400Regular',
        },
        sendBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    });
