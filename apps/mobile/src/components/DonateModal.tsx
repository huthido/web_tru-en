import React, { useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { WalletApi } from '@/lib/api/wallet.service';
import { walletKeys } from '@/lib/hooks/wallet';
import { describeError } from '@/lib/error';

const PRESETS = [10, 50, 100, 200, 500, 1000];

interface Props {
    visible: boolean;
    onClose: () => void;
    authorId?: string;
    authorName: string;
    storyId?: string;
    storyTitle?: string;
}

/** Tặng yêu cho tác giả — giống hộp "Ủng hộ" trên web. */
export const DonateModal: React.FC<Props> = ({ visible, onClose, authorId, authorName, storyId, storyTitle }) => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const qc = useQueryClient();
    const [amount, setAmount] = useState<number>(50);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);

    const submit = async () => {
        if (!authorId || busy) return;
        if (!amount || amount < 1) {
            Alert.alert('Số yêu chưa hợp lệ', 'Hãy chọn hoặc nhập số yêu muốn tặng.');
            return;
        }
        setBusy(true);
        try {
            await WalletApi.donate({ authorId, storyId, amount, message: message.trim() || undefined });
            qc.invalidateQueries({ queryKey: walletKeys.balance });
            qc.invalidateQueries({ queryKey: walletKeys.history });
            setMessage('');
            onClose();
            Alert.alert('Cảm ơn bạn!', `Đã tặng ${amount} yêu cho ${authorName}.`);
        } catch (err) {
            Alert.alert('Không tặng được', describeError(err));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <KeyboardAvoidingView
                style={styles.backdrop}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
                <View style={styles.card}>
                    <View style={styles.head}>
                        <Ionicons name="heart" size={20} color={colors.primary} />
                        <Text style={styles.title}>Ủng hộ tác giả</Text>
                    </View>
                    <Text style={styles.sub} numberOfLines={2}>
                        Tặng yêu cho {authorName}
                        {storyTitle ? ` · ${storyTitle}` : ''}
                    </Text>
                    <View style={styles.grid}>
                        {PRESETS.map((v) => (
                            <Pressable
                                key={v}
                                onPress={() => setAmount(v)}
                                style={[styles.chip, amount === v && styles.chipActive]}
                            >
                                <Text style={[styles.chipText, amount === v && styles.chipTextActive]}>{v}</Text>
                            </Pressable>
                        ))}
                    </View>
                    <TextInput
                        style={styles.input}
                        value={String(amount || '')}
                        onChangeText={(t) => setAmount(parseInt(t.replace(/\D/g, ''), 10) || 0)}
                        keyboardType="number-pad"
                        placeholder="Số yêu khác"
                        placeholderTextColor={colors.textMuted}
                    />
                    <TextInput
                        style={[styles.input, { minHeight: 64, textAlignVertical: 'top' }]}
                        value={message}
                        onChangeText={setMessage}
                        placeholder="Lời nhắn (không bắt buộc)"
                        placeholderTextColor={colors.textMuted}
                        multiline
                        maxLength={200}
                    />
                    <View style={styles.actions}>
                        <Pressable style={[styles.btn, styles.btnGhost]} onPress={onClose}>
                            <Text style={styles.btnGhostText}>Huỷ</Text>
                        </Pressable>
                        <Pressable style={[styles.btn, styles.btnPrimary]} onPress={submit} disabled={busy}>
                            {busy ? (
                                <ActivityIndicator color={colors.onPrimary} />
                            ) : (
                                <Text style={styles.btnPrimaryText}>Tặng {amount || 0} yêu</Text>
                            )}
                        </Pressable>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.lg },
        card: { backgroundColor: colors.surfaceContainer, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
        head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        title: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.lg, color: colors.onSurface },
        sub: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
        grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
        chip: {
            minWidth: '30%',
            flexGrow: 1,
            alignItems: 'center',
            paddingVertical: spacing.sm,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surface,
        },
        chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
        chipText: { fontFamily: 'Inter_500Medium', color: colors.onSurface },
        chipTextActive: { color: colors.onPrimary },
        input: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
            color: colors.onSurface,
            backgroundColor: colors.surface,
            fontFamily: 'Inter_400Regular',
        },
        actions: { flexDirection: 'row', gap: spacing.sm },
        btn: { flex: 1, paddingVertical: spacing.md, borderRadius: radius.pill, alignItems: 'center' },
        btnGhost: { backgroundColor: colors.surfaceContainerHigh },
        btnGhostText: { fontFamily: 'Inter_500Medium', color: colors.onSurface },
        btnPrimary: { backgroundColor: colors.primary },
        btnPrimaryText: { fontFamily: 'Inter_700Bold', color: colors.onPrimary },
    });
