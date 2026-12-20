import React, { useMemo, useState } from 'react';
import {
    FlatList,
    Image,
    Modal,
    Pressable,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { ArtApi, type ArtStory } from '@/lib/api/art.service';
import { artKeys } from '@/lib/hooks/art';

interface Props {
    stories: ArtStory[];
    isLoggedIn: boolean;
    onAddStory?: () => void;
}

export function ArtStoryRing({ stories, isLoggedIn, onAddStory }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const [viewing, setViewing] = useState<ArtStory | null>(null);
    const qc = useQueryClient();

    const openStory = (story: ArtStory) => {
        setViewing(story);
        if (isLoggedIn) ArtApi.viewStory(story.id).catch(() => undefined); // khách không ghi lượt xem (endpoint cần tài khoản)
        qc.setQueryData(artKeys.stories, (old: ArtStory[] | undefined) =>
            old?.map((s) => (s.id === story.id ? { ...s, seenByMe: true } : s)),
        );
    };

    const renderAvatar = (user: ArtStory['user'], size: number) =>
        user.avatar ? (
            <Image source={{ uri: user.avatar }} style={{ width: size, height: size, borderRadius: size / 2 }} />
        ) : (
            <View
                style={{
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    backgroundColor: colors.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                }}
            >
                <Text style={{ color: colors.surface, fontFamily: 'Inter_700Bold', fontSize: size * 0.4 }}>
                    {(user.displayName || user.username)[0]?.toUpperCase()}
                </Text>
            </View>
        );

    // Thanh tiến độ story 24h — % còn lại (khớp web).
    const remaining = viewing
        ? Math.max(0, Math.min(100, ((new Date(viewing.expiresAt).getTime() - Date.now()) / (24 * 3600_000)) * 100))
        : 0;

    // Ảnh story tỉ lệ 2:3. Kẹp theo CẢ bề ngang lẫn bề cao cửa sổ, nếu không ở
    // landscape / màn hình lớn khung ảnh sẽ cao vượt viewport.
    const { width, height } = useWindowDimensions();
    const viewerW = Math.min(width - 32, (height - 64) / 1.5);

    const renderItem = ({ item }: { item: ArtStory }) => (
        <Pressable onPress={() => openStory(item)} style={styles.storySlot}>
            <View style={[styles.ring, item.seenByMe ? styles.ringSeen : styles.ringUnseen]}>
                <View style={styles.avatarWrap}>{renderAvatar(item.user, 50)}</View>
            </View>
            <Text style={styles.storyName} numberOfLines={1}>
                {item.user.displayName || item.user.username}
            </Text>
        </Pressable>
    );

    if (!isLoggedIn && stories.length === 0) return null;

    return (
        <>
            <FlatList
                horizontal
                data={stories}
                keyExtractor={(s) => s.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.row}
                ListHeaderComponent={
                    isLoggedIn ? (
                        <Pressable onPress={onAddStory} style={styles.storySlot}>
                            <View style={[styles.ring, styles.addRing]}>
                                <Ionicons name="add" size={26} color={colors.primary} />
                            </View>
                            <Text style={styles.storyName} numberOfLines={1}>
                                Thêm
                            </Text>
                        </Pressable>
                    ) : null
                }
                renderItem={renderItem}
            />

            <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
                <Pressable style={styles.overlay} onPress={() => setViewing(null)}>
                    <Pressable style={styles.closeBtn} onPress={() => setViewing(null)} hitSlop={10}>
                        <Ionicons name="close" size={26} color="#fff" />
                    </Pressable>
                    {viewing && (
                        <View style={[styles.storyViewer, { width: viewerW }]}>
                            <View style={styles.progressTrack}>
                                <View style={[styles.progressFill, { width: `${remaining}%` }]} />
                            </View>
                            <View style={styles.storyUserRow}>
                                {renderAvatar(viewing.user, 32)}
                                <Text style={styles.storyUsername}>
                                    {viewing.user.displayName || viewing.user.username}
                                </Text>
                            </View>
                            <Image
                                source={{ uri: viewing.imageUrl }}
                                style={[styles.storyImg, { width: viewerW, height: viewerW * 1.5 }]}
                                resizeMode="contain"
                            />
                        </View>
                    )}
                </Pressable>
            </Modal>
        </>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        row: { paddingHorizontal: spacing.lg, gap: spacing.md },
        storySlot: { alignItems: 'center', gap: 4, width: 60 },
        ring: {
            width: 60,
            height: 60,
            borderRadius: 30,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 2.5,
            overflow: 'hidden',
        },
        ringUnseen: { borderColor: colors.primary },
        avatarWrap: { width: 50, height: 50, borderRadius: 25, overflow: 'hidden' },
        ringSeen: { borderColor: colors.outlineVariant },
        addRing: { borderColor: colors.outlineVariant, borderStyle: 'dashed', backgroundColor: colors.surfaceContainer },
        avatar: { width: 54, height: 54, borderRadius: 27 },
        storyName: { fontSize: 10, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular', textAlign: 'center', width: 56 },
        overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center' },
        storyViewer: { gap: spacing.sm },
        closeBtn: { position: 'absolute', top: spacing.xxl, right: spacing.lg, padding: spacing.sm },
        progressTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)' },
        progressFill: { height: '100%', borderRadius: 2, backgroundColor: '#fff' },
        storyImg: { borderRadius: radius.lg },
        storyUserRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        storyUsername: { fontFamily: 'Inter_500Medium', fontSize: 14, color: '#fff' },
    });
