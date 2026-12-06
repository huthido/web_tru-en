import React, { useMemo, useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PromotionsApi } from '@/lib/api/promotions.service';
import { describeError } from '@/lib/error';

interface Props { visible: boolean; storyId?: string; onClose: () => void }

/** Trả xu để truyện hiện ở mục "Được quảng bá" trên trang chủ. */
export function PromoteStoryModal({ visible, storyId, onClose }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const qc = useQueryClient();
    const [days, setDays] = useState(1);
    const [busy, setBusy] = useState(false);
    const info = useQuery({
        queryKey: ['promotion-info', storyId],
        queryFn: () => PromotionsApi.getInfo(storyId!),
        enabled: visible && !!storyId,
    });
    const d = info.data;
    const max = Math.max(0, Math.min(d?.maxDays ?? 0, 30));
    const choices = [1, 3, 7, 14, 30].filter((n) => n <= max);
    const chosen = choices.includes(days) ? days : choices[0] ?? 0;

    const buy = async () => {
        if (!storyId || !chosen) return;
        setBusy(true);
        try {
            await PromotionsApi.buy(storyId, chosen);
            Alert.alert('Thành công', `Đã quảng bá truyện ${chosen} ngày.`);
            qc.invalidateQueries({ queryKey: ['promotion-info', storyId] });
            qc.invalidateQueries({ queryKey: ['promoted'] });
            qc.invalidateQueries({ queryKey: ['wallet'] });
            onClose();
        } catch (e) {
            Alert.alert('Không quảng bá được', describeError(e));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose}>
                <Pressable style={styles.card}>
                    <Text style={styles.title}>Quảng bá truyện</Text>
                    {info.isLoading ? <Text style={styles.note}>Đang tải…</Text> : null}
                    {info.isError ? (
                        <>
                            <Text style={styles.note}>{describeError(info.error)}</Text>
                            <Pressable onPress={() => info.refetch()}><Text style={styles.close}>Thử lại</Text></Pressable>
                        </>
                    ) : null}
                    {d && (!d.enabled || !d.eligible) ? (
                        <Text style={styles.note}>
                            {!d.enabled ? 'Tính năng quảng bá đang tắt.' : 'Chỉ truyện công khai, không 18+ mới quảng bá được.'}
                        </Text>
                    ) : null}
                    {d && d.enabled && d.eligible && !chosen ? (
                        <Text style={styles.note}>Hiện đã hết chỗ hoặc truyện đã xếp đủ lịch quảng bá.</Text>
                    ) : null}
                    {d && d.enabled && d.eligible && chosen ? (
                        <>
                            <Text style={styles.note}>{d.pricePerDay.toLocaleString('vi-VN')} xu / ngày (trừ xu nạp hoặc xu doanh thu, không dùng xu thưởng).</Text>
                            <View style={styles.row}>
                                {choices.map((n) => (
                                    <Pressable key={n} style={[styles.chip, n === chosen && styles.chipOn]} onPress={() => setDays(n)}>
                                        <Text style={[styles.chipText, n === chosen && styles.chipTextOn]}>{n} ngày</Text>
                                    </Pressable>
                                ))}
                            </View>
                            <Pressable style={[styles.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={buy}>
                                <Text style={styles.btnText}>
                                    {busy ? 'Đang xử lý…' : `Trả ${(chosen * d.pricePerDay).toLocaleString('vi-VN')} xu`}
                                </Text>
                            </Pressable>
                        </>
                    ) : null}
                    <Pressable onPress={onClose}><Text style={styles.close}>Đóng</Text></Pressable>
                </Pressable>
            </Pressable>
        </Modal>
    );
}

const makeStyles = (c: ThemeColors) =>
    StyleSheet.create({
        backdrop: { flex: 1, backgroundColor: c.overlay, justifyContent: 'center', padding: spacing.xl },
        card: { backgroundColor: c.surfaceContainerLowest, borderRadius: radius.xl, padding: spacing.xl, gap: spacing.md },
        title: { fontSize: fontSize.lg, color: c.onSurface, fontFamily: 'PlusJakartaSans_700Bold' },
        note: { fontSize: fontSize.sm, color: c.onSurfaceVariant, fontFamily: 'DMSans_400Regular', lineHeight: 20 },
        row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        chip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, borderWidth: 1, borderColor: c.outlineVariant },
        chipOn: { backgroundColor: c.primary, borderColor: c.primary },
        chipText: { color: c.onSurface, fontFamily: 'DMSans_500Medium' },
        chipTextOn: { color: c.onPrimary },
        btn: { backgroundColor: c.primary, paddingVertical: spacing.md, borderRadius: radius.pill, alignItems: 'center' },
        btnText: { color: c.onPrimary, fontFamily: 'DMSans_700Bold', fontSize: fontSize.md },
        close: { textAlign: 'center', color: c.onSurfaceVariant, marginTop: spacing.xs },
    });
