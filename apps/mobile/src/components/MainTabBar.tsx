import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { radius, spacing, typography } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { CreateSheet } from '@/components/CreateSheet';

type IoniconName = keyof typeof Ionicons.glyphMap;

// Thứ tự giống thanh menu dưới của web: Trang chủ · Truyện · Mày tao · Tranh ·
// [Thêm → bảng Sáng tác] · Bạn.
const TAB_META: Record<
    string,
    { label: string; icon: IoniconName; iconActive: IoniconName }
> = {
    Home: { label: 'Trang chủ', icon: 'home-outline', iconActive: 'home' },
    Stories: { label: 'Truyện', icon: 'book-outline', iconActive: 'book' },
    Art: { label: 'Mày tao', icon: 'camera-outline', iconActive: 'camera' },
    Paintings: { label: 'Tranh', icon: 'color-palette-outline', iconActive: 'color-palette' },
    More: { label: 'Thêm', icon: 'add-outline', iconActive: 'add' },
    Profile: { label: 'Bạn', icon: 'person-circle-outline', iconActive: 'person-circle' },
};

/** Phần "cứng" của tab bar: barInner paddingTop (4) + height (60). */
const TAB_BAR_BASE_HEIGHT = 64;

/**
 * Khoảng trống phải chừa ở đáy ScrollView/FlatList để nội dung không nằm dưới
 * tab bar (tab bar là `position: absolute`).
 *
 * Trước đây các màn hard-code `paddingBottom: 100`, nhưng edge-to-edge làm
 * `insets.bottom` = chiều cao thanh điều hướng hệ thống (~24dp cử chỉ, ~48dp
 * 3 nút) — tổng vượt 100 nên item cuối bị che.
 */
export function useTabBarSpace() {
    const insets = useSafeAreaInsets();
    return TAB_BAR_BASE_HEIGHT + Math.max(insets.bottom, 8);
}

export function MainTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
    const insets = useSafeAreaInsets();
    const { isDark, colors } = useAppTheme();

    const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
    const [createOpen, setCreateOpen] = useState(false);

    return (
        <View
            style={[
                styles.wrapper,
                {
                    paddingBottom: Math.max(insets.bottom, 8),
                    // Landscape: cutout / thanh điều hướng cử chỉ nằm bên hông.
                    paddingLeft: insets.left,
                    paddingRight: insets.right,
                },
            ]}
        >
            <BlurView
                intensity={isDark ? 90 : 70}
                tint={isDark ? 'dark' : 'light'}
                style={StyleSheet.absoluteFill}
            />
            <View style={styles.barInner}>
                {state.routes.map((route, index) => {
                    const meta = TAB_META[route.name];
                    if (!meta) return null;
                    const isFocused = state.index === index;
                    const isFab = route.name === 'More';

                    const onPress = () => {
                        if (isFab) {
                            setCreateOpen(true);
                            return;
                        }
                        const event = navigation.emit({
                            type: 'tabPress',
                            target: route.key,
                            canPreventDefault: true,
                        });
                        if (!isFocused && !event.defaultPrevented) {
                            navigation.navigate(route.name as never);
                        }
                    };

                    if (isFab) {
                        return (
                            <Pressable
                                key={route.key}
                                onPress={onPress}
                                style={styles.fabSlot}
                                hitSlop={8}
                            >
                                <View style={styles.fab}>
                                    <Ionicons name="add" size={28} color={colors.onPrimary} />
                                </View>
                            </Pressable>
                        );
                    }

                    const pillBg = colors.primaryContainer;

                    return (
                        <Pressable
                            key={route.key}
                            onPress={onPress}
                            style={styles.tabSlot}
                            hitSlop={8}
                        >
                            <View style={[styles.iconPill, isFocused && { backgroundColor: pillBg }]}>
                                <Ionicons
                                    name={isFocused ? meta.iconActive : meta.icon}
                                    size={22}
                                    color={isFocused ? colors.primary : colors.onSurfaceVariant}
                                />
                            </View>
                            <Text
                                style={[
                                    styles.tabLabel,
                                    { color: isFocused ? colors.primary : colors.onSurfaceVariant },
                                    isFocused && styles.tabLabelActive,
                                ]}
                                numberOfLines={1}
                            >
                                {meta.label}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
            <CreateSheet open={createOpen} onClose={() => setCreateOpen(false)} />
        </View>
    );
}

function makeStyles(colors: ReturnType<typeof import('@/contexts/theme-context').useAppTheme>['colors'], isDark: boolean) {
    return StyleSheet.create({
        wrapper: {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: isDark ? 'rgba(0,0,0,0.85)' : 'rgba(252,242,246,0.8)',
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.outlineVariant,
        },
        barInner: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: spacing.sm,
            paddingTop: spacing.xs,
            height: TAB_BAR_BASE_HEIGHT - spacing.xs,
        },
        tabSlot: {
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            paddingVertical: spacing.xs,
        },
        iconPill: {
            width: 48,
            height: 28,
            borderRadius: 14,
            alignItems: 'center',
            justifyContent: 'center',
        },
        tabLabel: {
            ...typography.labelSm,
            fontSize: 10,
            letterSpacing: 0.3,
            textTransform: 'none',
        },
        tabLabelActive: {
            fontFamily: 'Inter_700Bold',
        },
        fabSlot: {
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
        },
        fab: {
            width: 52,
            height: 52,
            borderRadius: radius.pill,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: -20,
            shadowColor: colors.primary,
            shadowOpacity: 0.25,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 4 },
            elevation: 6,
        },
    });
}
