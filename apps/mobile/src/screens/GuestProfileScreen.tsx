import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { RootNavigation } from '@/navigation/types';

/**
 * Tab "Bạn" cho khách (chưa đăng nhập): vẫn đọc/nghe/xem tranh được không cần tài khoản;
 * đăng nhập chỉ để lưu thư viện, theo dõi, bình luận, mua chương, đăng bài.
 */
export const GuestProfileScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <View style={styles.hero}>
                <Ionicons name="person-circle-outline" size={64} color={colors.onSurfaceVariant} />
                <Text style={styles.title}>Bạn đang xem với tư cách khách</Text>
                <Text style={styles.sub}>
                    Đăng nhập để lưu truyện vào thư viện, theo dõi tác giả, bình luận, mua chương và đăng bài.
                </Text>
            </View>

            <Pressable style={styles.primaryBtn} onPress={() => nav.navigate('Login')}>
                <Text style={styles.primaryText}>Đăng nhập</Text>
            </Pressable>
            <Pressable style={styles.secondaryBtn} onPress={() => nav.navigate('Register')}>
                <Text style={styles.secondaryText}>Tạo tài khoản</Text>
            </Pressable>

            <View style={styles.list}>
                <Pressable style={styles.row} onPress={() => nav.navigate('SafetyControls')}>
                    <Ionicons name="shield-outline" size={20} color={colors.onSurface} />
                    <Text style={styles.rowText}>An toàn & Quyền</Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.onSurfaceVariant} />
                </Pressable>
                <Pressable style={styles.row} onPress={() => nav.navigate('ChildSafety')}>
                    <Ionicons name="shield-checkmark-outline" size={20} color={colors.onSurface} />
                    <Text style={styles.rowText}>Tiêu chuẩn an toàn trẻ em</Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.onSurfaceVariant} />
                </Pressable>
            </View>
        </ScrollView>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        content: { padding: spacing.lg, gap: spacing.md },
        hero: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
        title: { ...typography.headlineSm, color: colors.onSurface, textAlign: 'center' },
        sub: { ...typography.bodyMd, color: colors.onSurfaceVariant, textAlign: 'center' },
        primaryBtn: {
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingVertical: spacing.md,
            alignItems: 'center',
        },
        primaryText: { ...typography.labelMd, color: colors.onPrimary },
        secondaryBtn: {
            borderWidth: 1,
            borderColor: colors.outline,
            borderRadius: radius.md,
            paddingVertical: spacing.md,
            alignItems: 'center',
        },
        secondaryText: { ...typography.labelMd, color: colors.onSurface },
        list: { marginTop: spacing.lg, backgroundColor: colors.surfaceContainer, borderRadius: radius.md },
        row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
        rowText: { ...typography.bodyMd, color: colors.onSurface, flex: 1 },
    });
