import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { UserBlocksApi, type BlockedUser } from '@/lib/api/user-blocks.service';
import { describeError } from '@/lib/error';

/** Danh sách người đã chặn + bỏ chặn (Apple 1.2: chặn phải đảo ngược được). */
export const BlockedUsersScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const qc = useQueryClient();
    const [list, setList] = useState<BlockedUser[] | null>(null);
    const [error, setError] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);

    const load = useCallback(() => {
        setError(false);
        UserBlocksApi.listMyBlocks()
            .then(setList)
            .catch((e) => {
                console.warn('Không tải được danh sách chặn', e);
                setError(true);
            });
    }, []);
    useEffect(load, [load]);

    const unblock = async (b: BlockedUser) => {
        setBusyId(b.blocked.id);
        try {
            await UserBlocksApi.unblock(b.blocked.id);
            setList((cur) => (cur ?? []).filter((x) => x.blocked.id !== b.blocked.id));
            // Bình luận / bài ảnh của người này sẽ hiện lại → làm mới các danh sách đã cache.
            qc.invalidateQueries();
        } catch (e) {
            Alert.alert('Không bỏ chặn được', describeError(e));
        } finally {
            setBusyId(null);
        }
    };

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <Text style={styles.intro}>
                Bình luận và bài đăng của người bị chặn được ẩn khỏi bạn. Bỏ chặn để thấy lại.
            </Text>
            {error ? (
                <Pressable onPress={load} style={styles.retry}>
                    <Text style={styles.retryText}>Không tải được danh sách. Bấm để thử lại.</Text>
                </Pressable>
            ) : list === null ? (
                <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />
            ) : list.length === 0 ? (
                <Text style={styles.empty}>Bạn chưa chặn ai.</Text>
            ) : (
                list.map((b) => (
                    <View key={b.id} style={styles.row}>
                        {b.blocked.avatar ? (
                            <Image source={{ uri: b.blocked.avatar }} style={styles.avatar} />
                        ) : (
                            <View style={[styles.avatar, styles.avatarFallback]} />
                        )}
                        <View style={styles.body}>
                            <Text style={styles.name} numberOfLines={1}>
                                {b.blocked.displayName || b.blocked.username}
                            </Text>
                            <Text style={styles.sub} numberOfLines={1}>
                                @{b.blocked.username}
                            </Text>
                        </View>
                        <Pressable
                            style={[styles.btn, busyId === b.blocked.id && { opacity: 0.5 }]}
                            disabled={busyId !== null}
                            onPress={() => unblock(b)}
                        >
                            <Text style={styles.btnText}>Bỏ chặn</Text>
                        </Pressable>
                    </View>
                ))
            )}
        </ScrollView>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        content: { padding: spacing.lg, gap: spacing.md },
        intro: { ...typography.bodyMd, color: colors.onSurfaceVariant },
        empty: { ...typography.bodyMd, color: colors.onSurfaceVariant, textAlign: 'center', marginTop: spacing.xl },
        retry: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceContainer },
        retryText: { ...typography.bodyMd, color: colors.error, textAlign: 'center' },
        row: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            padding: spacing.md,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
        },
        avatar: { width: 44, height: 44, borderRadius: 22 },
        avatarFallback: { backgroundColor: colors.outline },
        body: { flex: 1 },
        name: { ...typography.bodyMd, color: colors.onSurface, fontWeight: '700' },
        sub: { ...typography.bodySm, color: colors.onSurfaceVariant },
        btn: { borderWidth: 1, borderColor: colors.outline, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
        btnText: { ...typography.labelMd, color: colors.onSurface },
    });
