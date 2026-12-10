import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import { useSafety } from '@/contexts/safety-context';
import { CommentsApi, StoryCommentsApi, type Comment, type StoryCommentSort } from '@/lib/api/comments.service';
import { describeError } from '@/lib/error';
import { timeAgo } from '@/lib/format';
import { ReportModal } from '@/components/ReportModal';

const LIMIT = 5;
const MAX_LEN = 5000;

/** Mục Bình luận + đánh giá ở cuối trang truyện — khớp CommentSection của web. */
export function StoryComments({
    storyId,
    onLogin,
    onOpenUser,
    onRated,
}: {
    storyId: string;
    onLogin: () => void;
    onOpenUser: (username: string) => void;
    onRated: () => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { isAuthenticated, user: authUser } = useAuth();
    const { controls } = useSafety();
    const qc = useQueryClient();
    const [page, setPage] = useState(1);
    const [sort, setSort] = useState<StoryCommentSort>('newest');
    const [text, setText] = useState('');
    const [rating, setRating] = useState<number | null>(null);
    const [replyTo, setReplyTo] = useState<Comment | null>(null);
    const [editing, setEditing] = useState<Comment | null>(null);
    const [editText, setEditText] = useState('');
    const [reporting, setReporting] = useState<Comment | null>(null);

    const key = ['story-comments', storyId, page, sort] as const;
    const query = useQuery({
        queryKey: key,
        queryFn: () => StoryCommentsApi.list(storyId, page, LIMIT, sort),
        enabled: controls.comments,
    });
    const comments = query.data?.comments ?? [];
    const total = query.data?.total ?? 0;
    const totalPages = Math.ceil(total / LIMIT);

    const submit = useMutation({
        mutationFn: async () => {
            const content = text.trim();
            if (replyTo) {
                await CommentsApi.reply(replyTo.id, content);
                return { rateError: null as unknown };
            }
            await StoryCommentsApi.create(storyId, content);
            // Bình luận đã đăng; lỗi đánh giá được trả về để báo riêng, không bắt gửi lại bình luận.
            if (rating && rating > 0) {
                try { await StoryCommentsApi.rate(storyId, rating); } catch (e) { return { rateError: e }; }
            }
            return { rateError: null as unknown };
        },
        onSuccess: (res) => {
            const rateFailed = !!res?.rateError;
            if (rateFailed) {
                Alert.alert('Đã đăng bình luận', `Chưa lưu được đánh giá sao: ${describeError(res.rateError)}. Bạn thử đánh giá lại nhé.`);
            }
            const rated = !replyTo && !!rating && !rateFailed;
            setText('');
            setRating(null);
            setReplyTo(null);
            qc.invalidateQueries({ queryKey: ['story-comments', storyId] });
            if (rated) onRated();
        },
        onError: (e) => Alert.alert('Không gửi được', describeError(e)),
    });
    const like = useMutation({
        mutationFn: (id: string) => CommentsApi.like(id),
        onSuccess: () => qc.invalidateQueries({ queryKey: ['story-comments', storyId] }),
        onError: (e) => Alert.alert('Không thực hiện được', describeError(e)),
    });

    const saveEdit = useMutation({
        mutationFn: () => CommentsApi.update(editing!.id, editText.trim()),
        onSuccess: () => {
            setEditing(null);
            setEditText('');
            qc.invalidateQueries({ queryKey: ['story-comments', storyId] });
        },
        onError: (e) => Alert.alert('Không sửa được', describeError(e)),
    });
    const remove = useMutation({
        mutationFn: (id: string) => CommentsApi.remove(id),
        onSuccess: () => qc.invalidateQueries({ queryKey: ['story-comments', storyId] }),
        onError: (e) => Alert.alert('Không xoá được', describeError(e)),
    });
    const confirmRemove = (id: string) =>
        Alert.alert('Xoá bình luận', 'Bạn chắc chắn muốn xoá bình luận này?', [
            { text: 'Huỷ', style: 'cancel' },
            { text: 'Xoá', style: 'destructive', onPress: () => remove.mutate(id) },
        ]);

    const changeSort = (next: StoryCommentSort) => {
        if (next === sort) return;
        setSort(next);
        setPage(1);
    };

    const renderComment = (c: Comment, depth: number) => (
        <View key={c.id} style={[styles.item, depth > 0 && styles.reply]}>
            <Pressable onPress={() => c.user?.username && onOpenUser(c.user.username)}>
                <Text style={styles.name}>{c.user?.displayName || c.user?.username}</Text>
            </Pressable>
            {editing?.id === c.id ? (
                <View style={{ gap: spacing.sm }}>
                    <TextInput
                        style={styles.input}
                        value={editText}
                        onChangeText={setEditText}
                        multiline
                        maxLength={MAX_LEN}
                        autoFocus
                        placeholderTextColor={colors.onSurfaceVariant}
                    />
                    <View style={{ flexDirection: 'row', gap: spacing.lg }}>
                        <Pressable
                            hitSlop={8}
                            disabled={!editText.trim() || saveEdit.isPending}
                            onPress={() => saveEdit.mutate()}
                        >
                            <Text style={[styles.date, { color: colors.primary, opacity: !editText.trim() || saveEdit.isPending ? 0.5 : 1 }]}>Lưu</Text>
                        </Pressable>
                        <Pressable hitSlop={8} onPress={() => setEditing(null)}>
                            <Text style={styles.date}>Huỷ</Text>
                        </Pressable>
                    </View>
                </View>
            ) : (
            <Text style={styles.body}>
                {c.isDeleted
                    ? 'Bình luận đã bị xoá'
                    : c.content.split(/(@[\w.]+)/g).map((part, i) =>
                          part.startsWith('@') && part.length > 1 ? (
                              <Text key={i} style={{ color: colors.primary }}>{part}</Text>
                          ) : (
                              part
                          ),
                      )}
            </Text>
            )}
            <View style={styles.metaRow}>
                <Text style={styles.date}>{timeAgo(c.createdAt)}</Text>
                {!c.isDeleted ? (
                    <Pressable
                        style={styles.metaBtn}
                        hitSlop={8}
                        onPress={() => (isAuthenticated ? like.mutate(c.id) : onLogin())}
                    >
                        <Ionicons
                            name={c.likedByMe ? 'heart' : 'heart-outline'}
                            size={15}
                            color={c.likedByMe ? colors.danger : colors.onSurfaceVariant}
                        />
                        <Text style={styles.date}>{c.likeCount ?? 0}</Text>
                    </Pressable>
                ) : null}
                {!c.isDeleted && depth < 3 ? (
                    <Pressable
                        hitSlop={8}
                        onPress={() => (isAuthenticated ? setReplyTo(c) : onLogin())}
                    >
                        <Text style={[styles.date, { color: colors.primary }]}>Trả lời</Text>
                    </Pressable>
                ) : null}
                {!c.isDeleted && authUser && c.user?.id === authUser.id ? (
                    <>
                        <Pressable
                            hitSlop={8}
                            onPress={() => {
                                setEditing(c);
                                setEditText(c.content);
                            }}
                        >
                            <Text style={styles.date}>Sửa</Text>
                        </Pressable>
                        <Pressable hitSlop={8} onPress={() => confirmRemove(c.id)}>
                            <Text style={[styles.date, { color: colors.danger }]}>Xoá</Text>
                        </Pressable>
                    </>
                ) : null}
                {!c.isDeleted && authUser && c.user?.id !== authUser.id ? (
                    <Pressable hitSlop={8} onPress={() => setReporting(c)} accessibilityLabel="Báo cáo bình luận">
                        <Text style={styles.date}>Báo cáo</Text>
                    </Pressable>
                ) : null}
            </View>
            {(c.replies ?? []).map((r) => renderComment(r, depth + 1))}
        </View>
    );

    return (
        <View style={styles.wrap}>
            <View style={styles.head}>
                <Text style={styles.heading}>Bình luận{total > 0 ? ` (${total})` : ''}</Text>
                {total > 1 ? (
                    <View style={styles.sortGroup}>
                        {([
                            { key: 'newest', label: 'Mới nhất' },
                            { key: 'top', label: 'Nổi bật' },
                        ] as { key: StoryCommentSort; label: string }[]).map((o) => (
                            <Pressable
                                key={o.key}
                                onPress={() => changeSort(o.key)}
                                style={[styles.sortChip, sort === o.key && { backgroundColor: colors.primary }]}
                            >
                                <Text
                                    style={[
                                        styles.sortText,
                                        { color: sort === o.key ? colors.onPrimary : colors.onSurfaceVariant },
                                    ]}
                                >
                                    {o.label}
                                </Text>
                            </Pressable>
                        ))}
                    </View>
                ) : null}
            </View>

            {!controls.comments ? (
                <View style={styles.card}>
                    <Text style={styles.muted}>Bình luận đang tắt trong Kiểm soát an toàn.</Text>
                </View>
            ) : (
                <>
                    {isAuthenticated ? (
                        <View style={styles.card}>
                            {!replyTo ? (
                                <View style={styles.ratingBox}>
                                    <Text style={styles.ratingLabel}>
                                        Đánh giá truyện {rating ? `(${rating} sao)` : '(Tùy chọn)'}
                                    </Text>
                                    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                                        {[1, 2, 3, 4, 5].map((s) => (
                                            <Pressable key={s} hitSlop={4} onPress={() => setRating(rating === s ? null : s)}>
                                                <Ionicons
                                                    name={rating && s <= rating ? 'star' : 'star-outline'}
                                                    size={30}
                                                    color={rating && s <= rating ? '#eab308' : colors.outlineVariant}
                                                />
                                            </Pressable>
                                        ))}
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.replyBar}>
                                    <Text style={styles.ratingLabel} numberOfLines={1}>
                                        Trả lời {replyTo.user?.displayName || replyTo.user?.username}
                                    </Text>
                                    <Pressable hitSlop={8} onPress={() => setReplyTo(null)}>
                                        <Ionicons name="close" size={18} color={colors.onSurfaceVariant} />
                                    </Pressable>
                                </View>
                            )}
                            <TextInput
                                style={styles.input}
                                placeholder="Viết bình luận của bạn..."
                                placeholderTextColor={colors.onSurfaceVariant}
                                value={text}
                                onChangeText={setText}
                                multiline
                                maxLength={MAX_LEN}
                                editable={!submit.isPending}
                            />
                            <View style={styles.formFoot}>
                                <Text style={styles.date}>{MAX_LEN - text.length} ký tự còn lại</Text>
                                <Pressable
                                    style={[styles.send, (!text.trim() || submit.isPending) && { opacity: 0.5 }]}
                                    disabled={!text.trim() || submit.isPending}
                                    onPress={() => submit.mutate()}
                                >
                                    {submit.isPending ? <ActivityIndicator size="small" color={colors.onPrimary} /> : null}
                                    <Text style={styles.sendText}>Bình luận</Text>
                                </Pressable>
                            </View>
                        </View>
                    ) : (
                        <View style={[styles.card, { alignItems: 'center' }]}>
                            <Text style={[styles.muted, { marginBottom: spacing.md }]}>Vui lòng đăng nhập để bình luận</Text>
                            <Pressable style={styles.send} onPress={onLogin}>
                                <Text style={styles.sendText}>Đăng nhập</Text>
                            </Pressable>
                        </View>
                    )}

                    {query.isLoading ? (
                        <ActivityIndicator color={colors.primary} style={{ margin: spacing.xl }} />
                    ) : comments.length === 0 ? (
                        <View style={[styles.card, { alignItems: 'center', padding: spacing.xl }]}>
                            <Text style={styles.muted}>Chưa có bình luận nào. Hãy là người đầu tiên bình luận!</Text>
                        </View>
                    ) : (
                        <>
                            <View style={{ gap: spacing.md }}>{comments.map((c) => renderComment(c, 0))}</View>
                            {totalPages > 1 ? (
                                <View style={styles.pager}>
                                    <Pressable
                                        style={[styles.pageBtn, page === 1 && { opacity: 0.5 }]}
                                        disabled={page === 1}
                                        onPress={() => setPage((p) => Math.max(1, p - 1))}
                                    >
                                        <Text style={styles.pageText}>Trước</Text>
                                    </Pressable>
                                    <Text style={styles.date}>Trang {page} / {totalPages}</Text>
                                    <Pressable
                                        style={[styles.pageBtn, page === totalPages && { opacity: 0.5 }]}
                                        disabled={page === totalPages}
                                        onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    >
                                        <Text style={styles.pageText}>Sau</Text>
                                    </Pressable>
                                </View>
                            ) : null}
                        </>
                    )}
                </>
            )}

            <ReportModal
                visible={!!reporting}
                targetType="COMMENT"
                targetId={reporting?.id}
                title="Báo cáo bình luận"
                subtitle={reporting?.content}
                onClose={() => setReporting(null)}
            />
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        wrap: { marginTop: spacing.xl, gap: spacing.lg },
        head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
        heading: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.xl, color: colors.onSurface },
        sortGroup: {
            flexDirection: 'row',
            padding: 2,
            borderRadius: radius.pill,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
        },
        sortChip: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: radius.pill },
        sortText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm },
        card: {
            padding: spacing.lg,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
        },
        muted: { fontFamily: 'Inter_400Regular', fontSize: fontSize.md, color: colors.onSurfaceVariant, textAlign: 'center' },
        ratingBox: { paddingBottom: spacing.md, marginBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant, gap: spacing.sm },
        ratingLabel: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurfaceVariant, flexShrink: 1 },
        replyBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
        input: {
            minHeight: 90,
            padding: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surface,
            color: colors.onSurface,
            fontFamily: 'Inter_400Regular',
            fontSize: fontSize.md,
            textAlignVertical: 'top',
        },
        formFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md },
        send: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: spacing.xl,
            paddingVertical: 9,
            borderRadius: radius.md,
            backgroundColor: colors.primary,
        },
        sendText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onPrimary },
        item: {
            padding: spacing.lg,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
            gap: 4,
        },
        reply: { marginTop: spacing.sm, backgroundColor: colors.surface },
        name: { fontFamily: 'Inter_700Bold', fontSize: fontSize.sm, color: colors.onSurface },
        body: { fontFamily: 'Inter_400Regular', fontSize: fontSize.md, color: colors.onSurface, lineHeight: 22 },
        metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: 2 },
        metaBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
        date: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
        pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md },
        pageBtn: {
            paddingHorizontal: spacing.lg,
            paddingVertical: 8,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
        },
        pageText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    });
