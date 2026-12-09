import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';

interface Props {
    isPublished?: boolean;
    chapterCount?: number;
    onAddChapter: () => void;
    onManageChapters: () => void;
    onEdit: () => void;
    onStats: () => void;
    onAuthorHub: () => void;
}

/** Thanh công cụ tác giả — khớp StoryOwnerBar của web. */
export function StoryOwnerBar(p: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const noChapters = typeof p.chapterCount === 'number' && p.chapterCount === 0;
    const actions: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void; primary?: boolean }[] = [
        { label: noChapters ? 'Thêm chương đầu tiên' : 'Thêm chương', icon: 'document-text-outline', onPress: p.onAddChapter, primary: true },
        { label: 'Quản lý chương', icon: 'list-outline', onPress: p.onManageChapters },
        { label: 'Sửa truyện', icon: 'pencil-outline', onPress: p.onEdit },
        { label: 'Thống kê', icon: 'bar-chart-outline', onPress: p.onStats },
    ];
    return (
        <View style={styles.box}>
            <View style={styles.head}>
                <Ionicons name="create-outline" size={16} color={colors.primary} />
                <Text style={styles.headText}>Bạn là tác giả truyện này</Text>
                {!p.isPublished ? (
                    <View style={styles.draft}>
                        <Text style={styles.draftText}>Chưa xuất bản</Text>
                    </View>
                ) : null}
            </View>
            <View style={styles.grid}>
                {actions.map((a) => (
                    <Pressable
                        key={a.label}
                        onPress={a.onPress}
                        style={[styles.action, a.primary ? styles.actionPrimary : styles.actionNormal]}
                    >
                        <Ionicons name={a.icon} size={16} color={a.primary ? colors.onPrimary : colors.onSurface} />
                        <Text
                            numberOfLines={1}
                            style={[styles.actionText, { color: a.primary ? colors.onPrimary : colors.onSurface }]}
                        >
                            {a.label}
                        </Text>
                    </Pressable>
                ))}
            </View>
            {!p.isPublished ? (
                <Text style={styles.note}>
                    {noChapters
                        ? 'Truyện cần ít nhất 1 chương rồi mới gửi duyệt được. Vào Kênh tác giả để bấm "Gửi duyệt". '
                        : 'Đã có chương? Vào Kênh tác giả và bấm "Gửi duyệt" để admin duyệt và hiển thị công khai. '}
                    <Text style={styles.noteLink} onPress={p.onAuthorHub}>
                        Mở Kênh tác giả
                    </Text>
                </Text>
            ) : null}
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        box: {
            padding: spacing.md,
            marginBottom: spacing.lg,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors.primary + '4D',
            backgroundColor: colors.primary + '0D',
        },
        head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md, flexWrap: 'wrap' },
        headText: { fontFamily: 'Inter_700Bold', fontSize: fontSize.sm, color: colors.onSurface },
        draft: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 4, backgroundColor: '#fef9c3' },
        draftText: { fontFamily: 'Inter_500Medium', fontSize: 11, color: '#854d0e' },
        grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        action: {
            width: '48.5%',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 10,
            paddingHorizontal: spacing.sm,
            borderRadius: radius.md,
        },
        actionPrimary: { backgroundColor: colors.primary },
        actionNormal: { backgroundColor: colors.surfaceContainer, borderWidth: 1, borderColor: colors.outlineVariant },
        actionText: { fontFamily: 'Inter_700Bold', fontSize: 12, flexShrink: 1 },
        note: { marginTop: spacing.md, fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
        noteLink: { color: colors.primary, fontFamily: 'Inter_500Medium' },
    });
