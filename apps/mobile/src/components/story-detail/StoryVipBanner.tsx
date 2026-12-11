import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CoinIcon } from '@/components/CoinIcon';
import { useQuery } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import { StoriesApi } from '@/lib/api/stories.service';
import { useBuyStory } from '@/lib/hooks/chapters';
import { useWalletBalance } from '@/lib/hooks/wallet';

/** Banner mua trọn bộ truyện VIP — khớp StoryVipBanner của web. Chỉ hiện khi truyện VIP. */
export function StoryVipBanner({ slug, onLogin, onTopup }: { slug: string; onLogin: () => void; onTopup: () => void }) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { isAuthenticated } = useAuth();
    const access = useQuery({
        queryKey: ['story-access', slug, isAuthenticated],
        queryFn: () => StoriesApi.getAccess(slug),
        staleTime: 60_000,
    });
    const wallet = useWalletBalance();
    const buy = useBuyStory(slug);
    const [error, setError] = useState<string | null>(null);

    const a = access.data;
    if (!a || a.accessType !== 'VIP') return null;

    const price = a.price;
    const owned = a.purchased || a.privileged;
    const w = isAuthenticated ? wallet.data : undefined;
    const balance = (w?.purchasedBalance ?? 0) + (w?.earnedBalance ?? 0) + (w?.bonusBalance ?? 0);
    const insufficient = isAuthenticated && !owned && balance < price;

    const handleBuy = async () => {
        setError(null);
        try {
            const res = await buy.mutateAsync();
            if (res && res.success === false) setError(res.message || 'Không thể mua truyện. Thử lại sau.');
            else access.refetch();
        } catch (e) {
            const err = e as { response?: { data?: { message?: string } }; message?: string };
            setError(err.response?.data?.message || err.message || 'Không thể mua truyện. Thử lại sau.');
        }
    };

    return (
        <View style={styles.card}>
            <View style={styles.crown}>
                <Ionicons name="trophy-outline" size={20} color="#d97706" />
            </View>
            <View style={{ flex: 1 }}>
                <Text style={styles.title}>Truyện VIP</Text>
                {owned ? (
                    <View style={styles.ownedRow}>
                        <Ionicons name="checkmark" size={16} color="#059669" />
                        <Text style={styles.owned}>Bạn đã mở khóa toàn bộ truyện này.</Text>
                    </View>
                ) : (
                    <>
                        <Text style={styles.desc}>Mua một lần để đọc toàn bộ chương của truyện này.</Text>
                        <View style={styles.row}>
                            <View style={styles.pricePill}>
                                <CoinIcon size={16} />
                                <Text style={styles.price}>{price.toLocaleString('vi-VN')} coin</Text>
                            </View>
                            {!isAuthenticated ? (
                                <Pressable style={styles.buyBtn} onPress={onLogin}>
                                    <Text style={styles.buyText}>Đăng nhập để mua</Text>
                                </Pressable>
                            ) : (
                                <Pressable
                                    style={[styles.buyBtn, (insufficient || buy.isPending) && { opacity: 0.5 }]}
                                    disabled={insufficient || buy.isPending}
                                    onPress={handleBuy}
                                >
                                    {buy.isPending ? (
                                        <ActivityIndicator color="#fff" size="small" />
                                    ) : (
                                        <Ionicons name="trophy-outline" size={16} color="#fff" />
                                    )}
                                    <Text style={styles.buyText}>{buy.isPending ? 'Đang mua...' : 'Mua trọn bộ'}</Text>
                                </Pressable>
                            )}
                            {isAuthenticated ? (
                                <Text style={styles.balance}>Số dư: {balance.toLocaleString('vi-VN')} coin</Text>
                            ) : null}
                        </View>
                        {insufficient ? (
                            <Pressable onPress={onTopup} style={styles.errRow}>
                                <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
                                <Text style={styles.err}>
                                    Số dư không đủ, cần thêm {(price - balance).toLocaleString('vi-VN')} coin.
                                </Text>
                            </Pressable>
                        ) : null}
                        {error ? (
                            <View style={styles.errRow}>
                                <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
                                <Text style={styles.err}>{error}</Text>
                            </View>
                        ) : null}
                    </>
                )}
            </View>
        </View>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        card: {
            flexDirection: 'row',
            gap: spacing.md,
            padding: spacing.lg,
            marginBottom: spacing.xl,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: '#fde68a',
            backgroundColor: '#fffbeb',
        },
        crown: {
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#fef3c7',
        },
        title: { fontFamily: 'BeVietnamPro_600SemiBold', fontSize: fontSize.md, color: '#1a1c1c' },
        desc: { marginTop: 4, fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: '#4b4549' },
        ownedRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
        owned: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: '#059669', flexShrink: 1 },
        row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, marginTop: spacing.md },
        pricePill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: spacing.md,
            paddingVertical: 6,
            borderRadius: radius.pill,
            backgroundColor: '#ffffff',
        },
        price: { fontFamily: 'Inter_700Bold', fontSize: fontSize.sm, color: '#1a1c1c' },
        buyBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: spacing.lg,
            paddingVertical: 8,
            borderRadius: radius.md,
            backgroundColor: '#f59e0b',
        },
        buyText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: '#ffffff' },
        balance: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: '#4b4549' },
        errRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm },
        err: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.danger, flexShrink: 1 },
    });
