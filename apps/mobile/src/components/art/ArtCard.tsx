import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert,
    Image,
    Pressable,
    Share,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { ArtApi, type ArtPost } from '@/lib/api/art.service';
import type { RootNavigation } from '@/navigation/types';
import { useToggleArtLike, useDeleteArtPost } from '@/lib/hooks/art';
import { ReportModal } from '@/components/ReportModal';

interface Props {
    post: ArtPost;
    currentUserId?: string;
    onComment: (post: ArtPost) => void;
}

function timeAgo(iso: string) {
    const diff = Date.now() - new Date(iso).getTime();
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'vừa xong';
    if (m < 60) return `${m} phút trước`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} giờ trước`;
    const d = Math.floor(h / 24);
    if (d < 7) return `${d} ngày trước`;
    return new Date(iso).toLocaleDateString('vi-VN');
}

/** Bài đã đếm lượt xem trong phiên này — tránh đếm lặp khi cuộn qua lại. */
const viewedPosts = new Set<string>();
const NEWLINE = String.fromCharCode(10);

/** Dòng caption là đường dẫn truyện (/truyen/<slug>) → hiện link "Đọc truyện" như web. */
function getStorySlug(line: string): string | null {
    const input = line.trim();
    if (/\s/.test(input)) return null;
    const m = input.match(/^(?:https?:\/\/(?:www\.)?yeuyeu\.net)?\/truyen\/([\w%-]+)\/?$/i);
    return m ? decodeURIComponent(m[1]) : null;
}

function formatNum(n: number) {
    if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
    return String(n);
}

export function ArtCard({ post, currentUserId, onComment }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();

    // useWindowDimensions (không phải Dimensions.get) để ảnh co lại đúng khi
    // xoay ngang hoặc app chạy ở cửa sổ chia đôi trên màn hình lớn.
    const { width: screenWidth, height: screenHeight } = useWindowDimensions();
    const aspectRatio = post.width && post.height ? post.width / post.height : 1;
    // Trần 500px hợp lý ở màn dọc, nhưng ở landscape nó cao hơn cả viewport —
    // kẹp thêm theo 70% chiều cao cửa sổ.
    const imgHeight = Math.min(screenWidth / aspectRatio, 600, screenHeight * 0.7);

    const { mutate: toggleLike } = useToggleArtLike();
    const { mutate: deletePost } = useDeleteArtPost();

    const [viewDelta, setViewDelta] = useState(0);
    const [reportOpen, setReportOpen] = useState(false);
    useEffect(() => {
        // Mỗi bài đếm 1 lượt xem khi thẻ lên màn hình (web: IntersectionObserver).
        if (viewedPosts.has(post.id)) return;
        viewedPosts.add(post.id);
        ArtApi.viewPost(post.id).then(() => setViewDelta(1)).catch(() => undefined);
    }, [post.id]);

    const confirmDelete = () =>
        Alert.alert('Xóa bài', 'Xóa bài đăng này?', [
            { text: 'Hủy', style: 'cancel' },
            { text: 'Xóa bài', style: 'destructive', onPress: () => deletePost(post.id) },
        ]);

    const share = () =>
        Share.share({
            message: `${post.caption || `Bài đăng của ${post.user.displayName || post.user.username}`}
https://yeuyeu.net/nghe-thuat#bai-${post.id}`,
        }).catch(() => undefined);

    const isOwner = currentUserId === post.user.id;
    const authorName = post.user.displayName || post.user.username;

    return (
        <View style={styles.card}>
            {/* Header */}
            <View style={styles.header}>
                <Pressable
                    style={styles.authorRow}
                    onPress={() => nav.navigate('UserProfile', { username: post.user.username })}
                >
                    {post.user.avatar ? (
                        <Image source={{ uri: post.user.avatar }} style={styles.avatar} />
                    ) : (
                        <View style={[styles.avatar, styles.avatarFallback]}>
                            <Text style={[styles.avatarLetter, { color: colors.primary }]}>
                                {authorName[0]?.toUpperCase()}
                            </Text>
                        </View>
                    )}
                    <View style={styles.authorInfo}>
                        <Text style={styles.authorName} numberOfLines={1}>{authorName}</Text>
                        <Text style={styles.timeAgo}>{timeAgo(post.createdAt)}</Text>
                    </View>
                </Pressable>

                {isOwner && (
                    <Pressable
                        onPress={confirmDelete}
                        hitSlop={10}
                        style={styles.menuBtn}
                    >
                        <Ionicons name="trash-outline" size={18} color={colors.error} />
                    </Pressable>
                )}
                {!isOwner && currentUserId ? (
                    <Pressable
                        onPress={() => setReportOpen(true)}
                        hitSlop={10}
                        style={styles.menuBtn}
                        accessibilityLabel="Báo cáo bài đăng"
                    >
                        <Ionicons name="flag-outline" size={18} color={colors.onSurfaceVariant} />
                    </Pressable>
                ) : null}
            </View>

            {/* Caption — nằm trên ảnh như web; dòng /truyen/<slug> thành link "Đọc truyện" */}
            {post.caption ? (
                <Text style={styles.caption}>
                    {post.caption.split(/\r?\n/).map((line, i) => {
                        const slug = getStorySlug(line);
                        return (
                            <Text key={i}>
                                {i > 0 ? NEWLINE : ''}
                                {slug ? (
                                    <Text
                                        style={styles.storyLink}
                                        onPress={() => nav.navigate('StoryDetail', { slug })}
                                    >
                                        Đọc truyện
                                    </Text>
                                ) : (
                                    line
                                )}
                            </Text>
                        );
                    })}
                </Text>
            ) : null}

            {/* Image — double tap to like. Bài chỉ có chữ thì bỏ qua. */}
            {post.imageUrl ? (
                <Pressable onPress={() => currentUserId && toggleLike(post.id)}>
                    <Image
                        source={{ uri: post.imageUrl }}
                        style={{ width: screenWidth, height: imgHeight }}
                        resizeMode="cover"
                    />
                </Pressable>
            ) : null}

            {/* Actions */}
            <View style={styles.actions}>
                <Pressable
                    style={styles.actionBtn}
                    onPress={() => currentUserId && toggleLike(post.id)}
                >
                    <Ionicons
                        name={post.likedByMe ? 'heart' : 'heart-outline'}
                        size={24}
                        color={post.likedByMe ? '#e05080' : colors.onSurfaceVariant}
                    />
                    <Text style={[styles.actionCount, post.likedByMe && { color: '#e05080' }]}>
                        {formatNum(post.likeCount)}
                    </Text>
                </Pressable>

                <Pressable style={styles.actionBtn} onPress={() => onComment(post)}>
                    <Ionicons name="chatbubble-outline" size={22} color={colors.onSurfaceVariant} />
                    <Text style={styles.actionCount}>{formatNum(post.commentCount)}</Text>
                </Pressable>

                <Pressable style={styles.actionBtn} onPress={share} accessibilityLabel="Chia sẻ">
                    <Ionicons name="share-social-outline" size={22} color={colors.onSurfaceVariant} />
                </Pressable>

                <View style={[styles.actionBtn, { marginLeft: 'auto' }]}>
                    <Ionicons name="eye-outline" size={22} color={colors.onSurfaceVariant} />
                    <Text style={styles.actionCount}>{formatNum((post.viewCount ?? 0) + viewDelta)}</Text>
                </View>
            </View>

            {/* Xem tất cả bình luận */}
            <View style={styles.captionWrap}>
                {post.commentCount > 0 && (
                    <Pressable onPress={() => onComment(post)}>
                        <Text style={styles.commentLink}>
                            Xem tất cả {formatNum(post.commentCount)} bình luận
                        </Text>
                    </Pressable>
                )}
            </View>

            {/* Chỉ dựng Modal khi mở — thẻ nằm trong danh sách dài. */}
            {reportOpen ? (
                <ReportModal
                    visible
                    targetType="ART_POST"
                    targetId={post.id}
                    title="Báo cáo bài đăng"
                    subtitle={post.caption || `Bài đăng của ${authorName}`}
                    onClose={() => setReportOpen(false)}
                />
            ) : null}
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        card: {
            backgroundColor: colors.surface,
            borderRadius: radius.lg,
            overflow: 'hidden',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.outlineVariant,
            marginBottom: spacing.lg,
        },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
        },
        authorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
        avatar: { width: 36, height: 36, borderRadius: 18, overflow: 'hidden' },
        avatarFallback: {
            backgroundColor: colors.primaryContainer,
            alignItems: 'center',
            justifyContent: 'center',
        },
        avatarLetter: { fontSize: 14, fontFamily: 'Inter_700Bold' },
        authorInfo: { flex: 1 },
        authorName: { fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        timeAgo: { fontSize: 11, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
        menuBtn: { padding: spacing.xs },
        actions: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.lg,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
        },
        actionBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
        actionCount: { fontSize: 14, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
        captionWrap: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: 4 },
        caption: {
            paddingHorizontal: spacing.lg,
            paddingBottom: spacing.md,
            fontSize: 14,
            color: colors.onSurface,
            fontFamily: 'Inter_400Regular',
            lineHeight: 22,
        },
        storyLink: { color: colors.primary, fontFamily: 'Inter_500Medium', textDecorationLine: 'underline' },
        commentLink: { fontSize: 12, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
    });
