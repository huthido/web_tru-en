import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import { StoriesApi } from '@/lib/api/stories.service';
import type { RootNavigation } from '@/navigation/types';

type IoniconName = keyof typeof Ionicons.glyphMap;

interface Action {
    key: string;
    label: string;
    hint: string;
    icon: IoniconName;
    primary?: boolean;
    onPress: () => void;
}

/**
 * Bảng "Sáng tác" của nút "Thêm" ở thanh menu dưới — giống MobileCreateSheet
 * trên web: đăng truyện, thêm chương vào truyện gần nhất, quản lý truyện,
 * đăng ảnh Mày tao.
 */
export function CreateSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const insets = useSafeAreaInsets();
    const nav = useNavigation<RootNavigation>();
    const { isAuthenticated } = useAuth();

    const latest = useQuery({
        queryKey: ['stories', 'me', 'latest-for-create-sheet'],
        queryFn: async () => (await StoriesApi.myList({ page: 1, limit: 1 })).data[0] ?? null,
        enabled: open && isAuthenticated,
        staleTime: 30_000,
    });

    // Khách chưa đăng nhập được dẫn tới trang đăng nhập (giống web).
    const go = (fn: () => void) => () => {
        onClose();
        if (!isAuthenticated) {
            nav.navigate('Login');
            return;
        }
        fn();
    };

    const actions: Action[] = [
        {
            key: 'new',
            label: 'Đăng truyện mới',
            hint: 'Tạo truyện: bìa, mô tả, thể loại rồi thêm chương',
            icon: 'book-outline',
            primary: true,
            onPress: go(() => nav.navigate('CreateStory')),
        },
    ];
    const story = latest.data;
    if (story) {
        actions.push({
            key: 'chapter',
            label: 'Thêm chương mới',
            hint: `Vào truyện "${story.title}"`,
            icon: 'document-text-outline',
            onPress: go(() =>
                nav.navigate('CreateChapter', { storyId: story.id, storySlug: story.slug }),
            ),
        });
    }
    actions.push(
        {
            key: 'manage',
            label: 'Quản lý truyện của tôi',
            hint: 'Sửa truyện, chương, gửi duyệt, thống kê',
            icon: 'grid-outline',
            onPress: go(() => nav.navigate('MyStories')),
        },
        {
            key: 'art',
            label: 'Đăng ảnh Mày tao',
            hint: 'Chia sẻ ảnh, tranh nghệ thuật',
            icon: 'camera-outline',
            onPress: go(() => nav.navigate('MainTabs', { screen: 'Art' } as never)),
        },
    );

    return (
        <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} />
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
                <View style={styles.handle} />
                <Text style={styles.title}>Sáng tác</Text>
                {!isAuthenticated && (
                    <Text style={styles.note}>
                        Bạn cần đăng nhập để đăng truyện. Chọn một mục bên dưới để đăng nhập rồi tiếp tục.
                    </Text>
                )}
                {actions.map((a) => (
                    <Pressable
                        key={a.key}
                        style={[styles.row, a.primary && styles.rowPrimary]}
                        onPress={a.onPress}
                    >
                        <View style={[styles.iconBox, a.primary && styles.iconBoxPrimary]}>
                            <Ionicons
                                name={a.icon}
                                size={22}
                                color={a.primary ? colors.onPrimary : colors.primary}
                            />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={[styles.label, a.primary && { color: colors.onPrimary }]}>{a.label}</Text>
                            <Text numberOfLines={1} style={[styles.hint, a.primary && { color: colors.onPrimary, opacity: 0.85 }]}>
                                {a.hint}
                            </Text>
                        </View>
                        <Ionicons
                            name="chevron-forward"
                            size={18}
                            color={a.primary ? colors.onPrimary : colors.onSurfaceVariant}
                        />
                    </Pressable>
                ))}
                {isAuthenticated && (
                    <Text style={styles.note}>
                        Quy trình: tạo truyện → thêm ít nhất 1 chương → bấm “Gửi duyệt” trong Kênh tác giả. Admin duyệt
                        xong truyện sẽ hiển thị công khai.
                    </Text>
                )}
            </View>
        </Modal>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        backdrop: { flex: 1, backgroundColor: colors.overlay },
        sheet: {
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.sm,
            gap: spacing.sm,
        },
        handle: {
            alignSelf: 'center',
            width: 40,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.outlineVariant,
            marginBottom: spacing.sm,
        },
        title: { ...typography.headlineSm, color: colors.onSurface, marginBottom: spacing.xs },
        row: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            padding: spacing.md,
            borderRadius: radius.lg,
            backgroundColor: colors.surfaceContainer,
        },
        rowPrimary: { backgroundColor: colors.primary },
        iconBox: {
            width: 40,
            height: 40,
            borderRadius: radius.pill,
            backgroundColor: colors.surfaceContainerHigh,
            alignItems: 'center',
            justifyContent: 'center',
        },
        iconBoxPrimary: { backgroundColor: 'rgba(255,255,255,0.15)' },
        note: { ...typography.bodySm, fontSize: 12, color: colors.onSurfaceVariant, paddingHorizontal: 4 },
        label: { ...typography.labelMd, color: colors.onSurface },
        hint: { ...typography.bodySm, fontSize: 12, color: colors.onSurfaceVariant },
    });
