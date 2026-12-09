import React, { useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Image,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import { PromotionsApi } from '@/lib/api/promotions.service';
import type { Story } from '@/lib/api/types';
import type { RootNavigation } from '@/navigation/types';
import { useArtFeed, useArtStories, useCreateArtStory } from '@/lib/hooks/art';
import type { ArtPost } from '@/lib/api/art.service';
import { ArtCard } from '@/components/art/ArtCard';
import { ArtStoryRing } from '@/components/art/ArtStoryRing';
import { ArtCommentModal } from '@/components/art/ArtCommentModal';
import { ArtUploadModal } from '@/components/art/ArtUploadModal';
import { SafetyReminderModal } from '@/components/safety/SafetyReminderModal';
import { useSafety } from '@/contexts/safety-context';
import { useTabBarSpace } from '@/components/MainTabBar';

/** Cứ bấy nhiêu bài đăng thì chèn một thẻ truyện đang được quảng bá (khớp web). */
const PROMOTED_EVERY = 5;

interface Props {
    currentUserId?: string;
    isLoggedIn: boolean;
}

/** Thẻ truyện được quảng bá chèn giữa bảng tin — luôn gắn nhãn "Được quảng bá". */
function PromotedStoryCard({ story }: { story: Story }) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const author = story.authorName || story.author?.displayName || story.author?.username || null;
    return (
        <Pressable style={styles.promoCard} onPress={() => nav.navigate('StoryDetail', { slug: story.slug })}>
            <View style={styles.promoCover}>
                {story.coverImage ? (
                    <Image source={{ uri: story.coverImage }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                ) : null}
            </View>
            <View style={styles.promoBody}>
                <Text style={styles.promoBadge}>Được quảng bá</Text>
                <Text style={styles.promoTitle} numberOfLines={2}>{story.title}</Text>
                {author ? <Text style={styles.promoMeta} numberOfLines={1}>{author}</Text> : null}
                {story.description ? (
                    <Text style={styles.promoDesc} numberOfLines={2}>{story.description}</Text>
                ) : null}
                <View style={styles.promoCta}>
                    <Ionicons name="book-outline" size={14} color={colors.primary} />
                    <Text style={styles.promoCtaText}>Đọc truyện</Text>
                </View>
            </View>
        </Pressable>
    );
}

function SkeletonPost() {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    return (
        <View style={[styles.skeletonCard, { backgroundColor: colors.surface }]}>
            <View style={styles.skeletonHeader}>
                <View style={[styles.skeletonAvatar, { backgroundColor: colors.surfaceVariant }]} />
                <View style={{ gap: 6, flex: 1 }}>
                    <View style={[styles.skeletonLine, { width: 100, backgroundColor: colors.surfaceVariant }]} />
                    <View style={[styles.skeletonLine, { width: 60, backgroundColor: colors.surfaceVariant }]} />
                </View>
            </View>
            <View style={[styles.skeletonImg, { backgroundColor: colors.surfaceVariant }]} />
            <View style={[styles.skeletonLine, { margin: spacing.lg, width: 140, backgroundColor: colors.surfaceVariant }]} />
        </View>
    );
}

export function ArtFeedScreen({ currentUserId, isLoggedIn }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { controls } = useSafety();
    const artDisabled = !controls.artUpload;
    // +56 để FAB đăng ảnh cũng không đè lên post cuối.
    const tabBarSpace = useTabBarSpace() + 56;

    const [commentPost, setCommentPost] = useState<ArtPost | null>(null);
    const [showUpload, setShowUpload] = useState(false);
    const [pendingStory, setPendingStory] = useState(false);

    const { data, isLoading, isFetchingNextPage, fetchNextPage, hasNextPage } = useArtFeed();
    const { data: stories = [] } = useArtStories();
    const { mutate: createStory } = useCreateArtStory();
    const { data: promoted = [] } = useQuery({
        queryKey: ['story-promotions', 'featured', 12],
        queryFn: () => PromotionsApi.getFeatured(12),
        staleTime: 5 * 60 * 1000,
    });

    const posts = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);

    const handleAddStory = async () => {
        if (artDisabled) return;
        setPendingStory(true);
    };

    const doAddStory = async () => {
        setPendingStory(false);
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
            Alert.alert('Cần quyền truy cập ảnh', 'Vui lòng cho phép ứng dụng truy cập thư viện ảnh trong Cài đặt.');
            return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 0.85,
        });
        if (!result.canceled && result.assets[0]) {
            const asset = result.assets[0];
            createStory({ uri: asset.uri, name: 'story.jpg', type: asset.mimeType ?? 'image/jpeg' });
        }
    };

    const renderHeader = () => (
        <>
            {/* Story ring */}
            {(isLoggedIn || stories.length > 0) && (
                <View style={styles.storySection}>
                    <ArtStoryRing
                        stories={stories}
                        isLoggedIn={isLoggedIn}
                        onAddStory={isLoggedIn && !artDisabled ? handleAddStory : undefined}
                    />
                </View>
            )}
            {isLoggedIn && !artDisabled && (
                <View style={styles.postRow}>
                    <Pressable style={styles.postBtn} onPress={() => setShowUpload(true)}>
                        <Ionicons name="add" size={16} color={colors.surface} />
                        <Text style={styles.postBtnText}>Đăng ảnh</Text>
                    </Pressable>
                </View>
            )}
        </>
    );

    const renderEmpty = () => {
        if (isLoading) return <View style={styles.center}><ActivityIndicator color={colors.primary} size="large" /></View>;
        return (
            <View style={styles.empty}>
                <Ionicons name="image-outline" size={56} color={colors.outlineVariant} />
                <Text style={[styles.emptyText, { color: colors.onSurfaceVariant }]}>Chưa có bài đăng nào</Text>
                {isLoggedIn && (
                    <Text style={[styles.emptyHint, { color: colors.onSurfaceVariant }]}>Hãy là người đăng ảnh đầu tiên!</Text>
                )}
            </View>
        );
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            {isLoading ? (
                <>
                    {renderHeader()}
                    <SkeletonPost />
                    <SkeletonPost />
                </>
            ) : (
                <FlatList
                    data={posts}
                    keyExtractor={(p) => p.id}
                    ListHeaderComponent={renderHeader}
                    ListEmptyComponent={renderEmpty}
                    renderItem={({ item, index }) => {
                        const slot = (index + 1) / PROMOTED_EVERY;
                        const story =
                            promoted.length > 0 && Number.isInteger(slot)
                                ? promoted[(slot - 1) % promoted.length]
                                : null;
                        return (
                            <>
                                <ArtCard
                                    post={item}
                                    currentUserId={currentUserId}
                                    onComment={setCommentPost}
                                />
                                {story ? <PromotedStoryCard story={story} /> : null}
                            </>
                        );
                    }}
                    onEndReachedThreshold={0.4}
                    onEndReached={() => {
                        if (hasNextPage && !isFetchingNextPage) fetchNextPage();
                    }}
                    ListFooterComponent={
                        isFetchingNextPage ? (
                            <ActivityIndicator color={colors.primary} style={styles.loadMore} />
                        ) : null
                    }
                    contentContainerStyle={[styles.listContent, { paddingBottom: tabBarSpace }]}
                    showsVerticalScrollIndicator={false}
                />
            )}

            {/* FAB đăng ảnh */}
            {isLoggedIn && !artDisabled && (
                <Pressable style={[styles.fab, { backgroundColor: colors.onSurface }]}
                    accessibilityLabel="Đăng ảnh nghệ thuật"
                    onPress={() => setShowUpload(true)}
                >
                    <Ionicons name="add" size={28} color={colors.surface} />
                </Pressable>
            )}

            <ArtCommentModal
                post={commentPost}
                onClose={() => setCommentPost(null)}
                isLoggedIn={isLoggedIn}
                currentUserId={currentUserId}
            />

            {showUpload && <ArtUploadModal onClose={() => setShowUpload(false)} />}

            <SafetyReminderModal
                visible={pendingStory}
                action="đăng câu chuyện (story) ảnh của bạn"
                onCancel={() => setPendingStory(false)}
                onConfirm={doAddStory}
            />
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        container: { flex: 1 },
        // paddingBottom được ghi đè bằng useTabBarSpace() ở chỗ dùng.
        listContent: {},
        storySection: { paddingTop: spacing.md, paddingBottom: spacing.lg },
        postRow: { alignItems: 'flex-end', paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
        postBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: radius.pill,
            backgroundColor: colors.onSurface,
        },
        postBtnText: { fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.surface },
        promoCard: {
            flexDirection: 'row',
            gap: spacing.md,
            padding: spacing.md,
            marginBottom: spacing.lg,
            backgroundColor: colors.surface,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.outlineVariant,
        },
        promoCover: {
            width: 80,
            height: 112,
            borderRadius: radius.sm,
            overflow: 'hidden',
            backgroundColor: colors.surfaceVariant,
        },
        promoBody: { flex: 1, minWidth: 0 },
        promoBadge: {
            alignSelf: 'flex-start',
            fontSize: 10,
            fontFamily: 'Inter_700Bold',
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 4,
            overflow: 'hidden',
            marginBottom: 4,
            backgroundColor: colors.surfaceContainerHigh,
            color: colors.onSurfaceVariant,
        },
        promoTitle: { fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        promoMeta: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 2 },
        promoDesc: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant, marginTop: 4 },
        promoCta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 'auto', paddingTop: 4 },
        promoCtaText: { fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primary },
        center: { paddingVertical: spacing.xxl * 2, alignItems: 'center' },
        empty: { paddingVertical: spacing.xxl * 2, alignItems: 'center', gap: spacing.sm },
        emptyText: { fontSize: 15, fontFamily: 'Inter_500Medium' },
        emptyHint: { fontSize: 13, fontFamily: 'Inter_400Regular', opacity: 0.7 },
        loadMore: { marginVertical: spacing.lg },
        fab: {
            position: 'absolute',
            bottom: 90,
            right: spacing.lg,
            width: 56,
            height: 56,
            borderRadius: 28,
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#000',
            shadowOpacity: 0.2,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 4 },
            elevation: 6,
        },
        skeletonCard: { marginBottom: spacing.lg, borderRadius: radius.lg, overflow: 'hidden' },
        skeletonHeader: { flexDirection: 'row', gap: spacing.sm, padding: spacing.lg, alignItems: 'center' },
        skeletonAvatar: { width: 36, height: 36, borderRadius: 18 },
        skeletonImg: { height: 320 },
        skeletonLine: { height: 12, borderRadius: radius.sm },
    });
