import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import { StoryItemsApi, type StoryItemPublic } from '@/lib/api/stories.service';
import { useWalletBalance } from '@/lib/hooks/wallet';
import { resolveImageUrl } from '@/lib/url';
import { describeError } from '@/lib/error';

/** Vật phẩm của truyện (bán bằng yêu) — khớp StoryItemsSection của web. */
export function StoryItemsSection({
    storyId,
    onLogin,
    onTopup,
}: {
    storyId: string;
    onLogin: () => void;
    onTopup: () => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const items = useQuery({
        queryKey: ['story-items', storyId],
        queryFn: () => StoryItemsApi.list(storyId),
        staleTime: 60_000,
    });
    const [buying, setBuying] = useState<StoryItemPublic | null>(null);
    const [downloading, setDownloading] = useState<string | null>(null);

    const list = items.data ?? [];
    if (list.length === 0) return null;

    const download = async (it: StoryItemPublic) => {
        setDownloading(it.id);
        try {
            const { url } = await StoryItemsApi.getDownload(it.id);
            await Linking.openURL(url);
        } catch (e) {
            Alert.alert('Không tải được file', describeError(e));
        } finally {
            setDownloading(null);
        }
    };

    return (
        <View style={styles.section}>
            <View style={styles.head}>
                <Ionicons name="bag-handle-outline" size={20} color={colors.primary} />
                <Text style={styles.heading}>Vật phẩm</Text>
            </View>
            <View style={styles.grid}>
                {list.map((it) => {
                    const soldOut = it.remaining !== null && it.remaining <= 0;
                    return (
                        <View key={it.id} style={styles.card}>
                            <View style={styles.imgBox}>
                                <Image source={resolveImageUrl(it.imageUrl)} style={StyleSheet.absoluteFill} contentFit="cover" />
                                {it.ownedQuantity > 0 ? (
                                    <View style={styles.owned}>
                                        <Ionicons name="checkmark" size={12} color={colors.onPrimary} />
                                        <Text style={styles.ownedText}>Đã có {it.ownedQuantity}</Text>
                                    </View>
                                ) : null}
                            </View>
                            <View style={styles.body}>
                                <Text numberOfLines={1} style={styles.name}>{it.name}</Text>
                                {it.description ? (
                                    <Text numberOfLines={2} style={styles.desc}>{it.description}</Text>
                                ) : null}
                                <View style={styles.priceRow}>
                                    <Text style={styles.price}>{it.price.toLocaleString('vi-VN')} yêu</Text>
                                    {it.remaining !== null ? (
                                        <Text style={[styles.stock, soldOut && { color: colors.error }]}>
                                            {soldOut ? 'Hết hàng' : `Còn ${it.remaining}`}
                                        </Text>
                                    ) : null}
                                </View>
                                <View style={styles.actions}>
                                    <Pressable
                                        style={[styles.buyBtn, soldOut && { opacity: 0.5 }]}
                                        disabled={soldOut}
                                        onPress={() => setBuying(it)}
                                    >
                                        <Text style={styles.buyText}>Mua</Text>
                                    </Pressable>
                                    {it.hasFile && it.ownedQuantity > 0 ? (
                                        <Pressable
                                            style={styles.dlBtn}
                                            disabled={downloading === it.id}
                                            onPress={() => download(it)}
                                            accessibilityLabel="Tải file"
                                        >
                                            {downloading === it.id ? (
                                                <ActivityIndicator size="small" color={colors.onSurfaceVariant} />
                                            ) : (
                                                <Ionicons name="download-outline" size={16} color={colors.onSurfaceVariant} />
                                            )}
                                        </Pressable>
                                    ) : null}
                                </View>
                            </View>
                        </View>
                    );
                })}
            </View>
            {buying ? (
                <BuyItemModal
                    storyId={storyId}
                    item={buying}
                    onClose={() => setBuying(null)}
                    onLogin={onLogin}
                    onTopup={onTopup}
                />
            ) : null}
        </View>
    );
}

function BuyItemModal({
    storyId,
    item,
    onClose,
    onLogin,
    onTopup,
}: {
    storyId: string;
    item: StoryItemPublic;
    onClose: () => void;
    onLogin: () => void;
    onTopup: () => void;
}) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { isAuthenticated } = useAuth();
    const wallet = useWalletBalance();
    const qc = useQueryClient();
    const [qty, setQty] = useState(1);
    const [busy, setBusy] = useState(false);

    const maxQty = item.remaining !== null ? Math.max(1, Math.min(item.remaining, 999)) : 999;
    const total = item.price * qty;
    // Web: balance ?? coins — vật phẩm không dùng yêu thưởng nên chỉ cộng yêu nạp + yêu doanh thu.
    const w = isAuthenticated ? wallet.data : undefined;
    const balance = w ? (w.purchasedBalance ?? 0) + (w.earnedBalance ?? 0) : null;
    const notEnough = typeof balance === 'number' && balance < total;

    const confirm = async () => {
        if (!isAuthenticated) {
            onClose();
            onLogin();
            return;
        }
        setBusy(true);
        try {
            await StoryItemsApi.buy(item.id, qty);
            qc.invalidateQueries({ queryKey: ['story-items', storyId] });
            qc.invalidateQueries({ queryKey: ['wallet'] });
            onClose();
            Alert.alert('Thành công', `Đã mua "${item.name}"${qty > 1 ? ` x${qty}` : ''}`);
        } catch (e) {
            Alert.alert('Mua vật phẩm thất bại', describeError(e));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose}>
                <Pressable style={styles.modal}>
                    <View style={styles.modalHead}>
                        <Text style={styles.modalTitle}>Mua vật phẩm</Text>
                        <Pressable onPress={onClose} hitSlop={8}>
                            <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
                        </Pressable>
                    </View>
                    <View style={{ flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg }}>
                        <Image
                            source={resolveImageUrl(item.imageUrl)}
                            style={{ width: 80, height: 80, borderRadius: radius.md }}
                            contentFit="cover"
                        />
                        <View style={{ flex: 1 }}>
                            <Text style={styles.name}>{item.name}</Text>
                            {item.description ? (
                                <Text numberOfLines={2} style={styles.desc}>{item.description}</Text>
                            ) : null}
                            <Text style={[styles.price, { marginTop: 4 }]}>{item.price.toLocaleString('vi-VN')} yêu</Text>
                        </View>
                    </View>
                    <View style={styles.qtyRow}>
                        <Text style={styles.qtyLabel}>Số lượng</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                            <Pressable
                                style={[styles.qtyBtn, qty <= 1 && { opacity: 0.4 }]}
                                disabled={qty <= 1}
                                onPress={() => setQty((q) => Math.max(1, q - 1))}
                            >
                                <Ionicons name="remove" size={16} color={colors.onSurface} />
                            </Pressable>
                            <Text style={styles.qty}>{qty}</Text>
                            <Pressable
                                style={[styles.qtyBtn, qty >= maxQty && { opacity: 0.4 }]}
                                disabled={qty >= maxQty}
                                onPress={() => setQty((q) => Math.min(maxQty, q + 1))}
                            >
                                <Ionicons name="add" size={16} color={colors.onSurface} />
                            </Pressable>
                        </View>
                    </View>
                    <View style={styles.qtyRow}>
                        <Text style={styles.qtyLabel}>Tổng</Text>
                        <Text style={[styles.price, { fontSize: fontSize.lg }]}>{total.toLocaleString('vi-VN')} yêu</Text>
                    </View>
                    {typeof balance === 'number' ? (
                        <Text style={styles.balance}>Số dư: {balance.toLocaleString('vi-VN')} yêu</Text>
                    ) : null}
                    {notEnough ? (
                        <Pressable style={styles.confirmBtn} onPress={() => { onClose(); onTopup(); }}>
                            <Text style={styles.confirmText}>Không đủ yêu — Nạp thêm</Text>
                        </Pressable>
                    ) : (
                        <Pressable style={[styles.confirmBtn, busy && { opacity: 0.5 }]} disabled={busy} onPress={confirm}>
                            {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : null}
                            <Text style={styles.confirmText}>
                                {isAuthenticated ? `Mua (${total.toLocaleString('vi-VN')} yêu)` : 'Đăng nhập để mua'}
                            </Text>
                        </Pressable>
                    )}
                </Pressable>
            </Pressable>
        </Modal>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        section: { marginTop: spacing.sm, marginBottom: spacing.xl },
        head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.lg },
        heading: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.lg, color: colors.onSurface },
        grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
        card: {
            width: '48%',
            borderRadius: radius.lg,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
        },
        imgBox: { aspectRatio: 1, backgroundColor: colors.surfaceVariant },
        owned: {
            position: 'absolute',
            top: 8,
            left: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 2,
            borderRadius: radius.pill,
            backgroundColor: colors.primary,
        },
        ownedText: { fontFamily: 'Inter_700Bold', fontSize: 11, color: colors.onPrimary },
        body: { padding: spacing.md, gap: 6 },
        name: { fontFamily: 'Inter_700Bold', fontSize: fontSize.sm, color: colors.onSurface },
        desc: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
        priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
        price: { fontFamily: 'Inter_700Bold', fontSize: fontSize.sm, color: colors.primary },
        stock: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
        actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 },
        buyBtn: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: radius.md, backgroundColor: colors.primary },
        buyText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onPrimary },
        dlBtn: {
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
        modal: { backgroundColor: colors.surfaceContainer, borderRadius: radius.xl, padding: spacing.xl },
        modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
        modalTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.lg, color: colors.onSurface },
        qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
        qtyLabel: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
        qtyBtn: { padding: 6, borderRadius: radius.md, borderWidth: 1, borderColor: colors.outlineVariant },
        qty: { width: 40, textAlign: 'center', fontFamily: 'Inter_700Bold', fontSize: fontSize.md, color: colors.onSurface },
        balance: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant, marginBottom: spacing.lg },
        confirmBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            paddingVertical: 11,
            borderRadius: radius.md,
            backgroundColor: colors.primary,
        },
        confirmText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.onPrimary },
    });
