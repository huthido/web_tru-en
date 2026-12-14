import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayerStatus } from 'expo-audio';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useListen, type ListenTrack } from '@/contexts/listen-context';
import { TtsApi } from '@/lib/api/tts.service';
import { describeError } from '@/lib/error';

interface Props {
    chapterId: string;
    storySlug: string;
    chapterSlug: string;
    /** Tên chương / tên truyện / ảnh bìa — hiện trên màn hình khoá. */
    title: string;
    artist?: string;
    artwork?: string | null;
    /** Audio tác giả tải lên — ưu tiên hơn giọng AI. */
    authorAudioUrl?: string | null;
    /** Tác giả của truyện hoặc admin: được bấm "Tạo giọng AI". */
    canGenerate: boolean;
    /**
     * Chương phát tiếp khi nghe hết (đã biết URL audio). Có giá trị thì trình
     * phát chung tự chuyển ngay — kể cả khi app đang ở nền; không có thì gọi onEnded.
     */
    next?: ListenTrack | null;
    onEnded?: () => void;
    autoPlay?: boolean;
    /** Cho phép tiếp tục phát khi app xuống nền. */
    background?: boolean;
    /** Báo tiến độ phát (0..1) để trang đọc tự cuộn theo giọng đọc. */
    onProgress?: (ratio: number, playing: boolean) => void;
}

const RATES = [1, 1.25, 1.5, 0.75];

function fmt(sec: number): string {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function ChapterAudioBar({
    chapterId,
    storySlug,
    chapterSlug,
    title,
    artist,
    artwork,
    authorAudioUrl,
    canGenerate,
    next,
    onEnded,
    autoPlay,
    background,
    onProgress,
}: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const qc = useQueryClient();
    const [requesting, setRequesting] = useState(false);
    const listen = useListen();
    const { player, load, stop, setNext, setBackground, rate, setRate } = listen;

    // Chỉ hỏi trạng thái AI khi tác giả không có audio riêng. Poll 15s khi còn đang xử lý.
    const tts = useQuery({
        queryKey: ['tts', chapterId],
        queryFn: () => TtsApi.getStatus(chapterId),
        enabled: !authorAudioUrl,
        refetchInterval: (q) => {
            const st = (q.state.data as { status?: string } | undefined)?.status;
            return st === 'PENDING' || st === 'PROCESSING' ? 15_000 : false;
        },
    });

    const aiUrl = tts.data?.status === 'READY' ? (tts.data.url ?? null) : null;
    const source = authorAudioUrl || aiUrl || null;
    const kind: 'author' | 'ai' = authorAudioUrl ? 'author' : 'ai';

    const track = useMemo<ListenTrack | null>(
        () => (source ? { chapterId, storySlug, chapterSlug, url: source, kind, title, artist, artwork } : null),
        [source, chapterId, storySlug, chapterSlug, kind, title, artist, artwork],
    );

    useEffect(() => {
        setBackground(!!background);
    }, [background, setBackground]);

    const isCurrent = listen.track?.chapterId === chapterId;
    const otherPlaying = !!listen.track && !isCurrent;

    // Nạp audio chương này vào trình phát chung. Đã tự chuyển sang chương này
    // (đang phát) thì load() bỏ qua, không phát lại từ đầu.
    useEffect(() => {
        if (track) load(track, !!autoPlay);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [track, autoPlay, load]);

    // Mở chương khác không có audio (hoặc đang chờ AI) → dừng audio chương cũ.
    useEffect(() => {
        if (!source && otherPlaying && !tts.isLoading) stop();
    }, [source, otherPlaying, tts.isLoading, stop]);

    useEffect(() => {
        setNext(chapterId, next ?? null);
    }, [chapterId, next, setNext]);

    // Hết chương mà không có chương sau phát được → để màn đọc xử lý.
    const onEndedRef = React.useRef(onEnded);
    onEndedRef.current = onEnded;
    useEffect(
        () => listen.onEnded((t) => {
            if (t.chapterId === chapterId) onEndedRef.current?.();
        }),
        [listen.onEnded, chapterId],
    );

    const status = useAudioPlayerStatus(player);
    const playing = isCurrent && !!status.playing;
    const currentTime = isCurrent ? status.currentTime : 0;
    const duration = isCurrent ? status.duration : 0;

    useEffect(() => {
        if (!onProgress) return;
        const dur = duration || 0;
        onProgress(dur > 0 ? Math.min(1, Math.max(0, currentTime / dur)) : 0, playing);
    }, [currentTime, duration, playing, onProgress]);

    const toggle = () => {
        if (!track) return;
        if (!isCurrent) {
            load(track, true);
            return;
        }
        if (status.playing) player.pause();
        else load(track, true);
    };
    const skip = (delta: number) => {
        if (!isCurrent) return;
        const t = Math.max(0, Math.min(duration || 0, currentTime + delta));
        player.seekTo(t);
    };
    const rateIdx = Math.max(0, RATES.indexOf(rate));
    const cycleRate = () => setRate(RATES[(rateIdx + 1) % RATES.length]);

    const generate = useCallback(async () => {
        setRequesting(true);
        try {
            await TtsApi.request(chapterId);
            await qc.invalidateQueries({ queryKey: ['tts', chapterId] });
        } catch (err) {
            const e = err as { response?: { status?: number } };
            // 403 do thiếu/hết gói tháng (thông báo server nhắc "gói giọng đọc AI")
            // mới mời mua gói; các 403 khác hiện đúng lời server.
            if (e.response?.status === 403 && /gói giọng đọc AI/i.test(describeError(err))) {
                offerSubscription(() => generate());
            } else {
                Alert.alert('Không tạo được giọng AI', describeError(err));
            }
        } finally {
            setRequesting(false);
        }
    }, [chapterId, qc]);

    if (!source) {
        const st = tts.data?.status;
        if (tts.isLoading) return null;
        if (tts.isError) {
            return (
                <View style={styles.bar}>
                    <Ionicons name="alert-circle-outline" size={20} color={colors.danger} />
                    <Text style={[styles.hint, styles.flex]}>Không tải được trạng thái audio.</Text>
                    <Pressable style={styles.genBtn} onPress={() => tts.refetch()}>
                        <Text style={styles.genText}>Thử lại</Text>
                    </Pressable>
                </View>
            );
        }
        if (tts.data && tts.data.enabled === false) return null;
        if (st === 'PENDING' || st === 'PROCESSING') {
            return (
                <View style={styles.bar}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={styles.hint}>Giọng AI đang được tạo, vài phút nữa nghe được…</Text>
                </View>
            );
        }
        if (!canGenerate) return null;
        return (
            <View style={styles.bar}>
                <Ionicons name="headset-outline" size={20} color={colors.primary} />
                <Text style={[styles.hint, styles.flex]}>
                    {st === 'FAILED' ? 'Tạo giọng AI lỗi — thử lại.' : 'Chưa có audio cho chương này.'}
                </Text>
                <Pressable style={styles.genBtn} disabled={requesting} onPress={generate}>
                    <Text style={styles.genText}>{requesting ? 'Đang gửi…' : 'Tạo giọng AI'}</Text>
                </Pressable>
            </View>
        );
    }

    const dur = duration || 0;
    const pct = dur > 0 ? Math.min(100, (currentTime / dur) * 100) : 0;

    return (
        <View style={styles.bar}>
            <Pressable hitSlop={6} onPress={toggle} style={styles.playBtn}>
                {isCurrent && !status.isLoaded && !status.playing ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                    <Ionicons name={playing ? 'pause' : 'play'} size={20} color={colors.onPrimary} />
                )}
            </Pressable>
            <Pressable hitSlop={6} onPress={() => skip(-15)}>
                <Ionicons name="play-back" size={20} color={colors.onSurface} />
            </Pressable>
            <View style={styles.flex}>
                <View style={styles.track}>
                    <View style={[styles.fill, { width: `${pct}%` }]} />
                </View>
                <Text style={styles.time}>
                    {fmt(currentTime)} / {fmt(dur)} · {kind === 'ai' ? 'Giọng AI' : 'Tác giả đọc'}
                </Text>
            </View>
            <Pressable hitSlop={6} onPress={() => skip(15)}>
                <Ionicons name="play-forward" size={20} color={colors.onSurface} />
            </Pressable>
            <Pressable hitSlop={6} onPress={cycleRate} style={styles.rateBtn}>
                <Text style={styles.rateText}>{RATES[rateIdx]}x</Text>
            </Pressable>
        </View>
    );
}

/** Tác giả chưa có gói tháng: cho chọn mức rồi chạy tiếp thao tác tạo audio. */
async function offerSubscription(retry: () => void) {
    try {
        const info = await TtsApi.getSubscription();
        if (!info.plans.length) {
            Alert.alert('Chưa tạo được', 'Hiện chưa tạo được giọng AI, thử lại sau.');
            return;
        }
        Alert.alert(
            'Cần gói giọng đọc AI',
            'Mua gói tháng để tạo giọng AI cho truyện của bạn (trừ yêu nạp/yêu doanh thu).',
            [
                ...info.plans.slice(0, 3).map((p) => ({
                    text: `${p.months} tháng · ${p.coins.toLocaleString('vi-VN')} yêu`,
                    onPress: async () => {
                        try {
                            await TtsApi.subscribe(p.months);
                            retry();
                        } catch (err) {
                            Alert.alert('Không mua được gói', describeError(err));
                        }
                    },
                })),
                { text: 'Để sau', style: 'cancel' as const },
            ],
        );
    } catch (err) {
        Alert.alert('Lỗi', describeError(err));
    }
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        bar: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            backgroundColor: colors.surfaceContainerLow,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.outlineVariant,
        },
        flex: { flex: 1 },
        hint: { fontSize: fontSize.sm, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
        playBtn: {
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
        },
        track: { height: 4, borderRadius: 2, backgroundColor: colors.outlineVariant, overflow: 'hidden' },
        fill: { height: 4, backgroundColor: colors.primary },
        time: { marginTop: 3, fontSize: fontSize.xs, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular' },
        rateBtn: {
            paddingHorizontal: spacing.sm,
            paddingVertical: 4,
            borderRadius: radius.pill,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        rateText: { fontSize: fontSize.xs, color: colors.onSurface, fontFamily: 'Inter_700Bold' },
        genBtn: {
            backgroundColor: colors.primary,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.xs + 2,
            borderRadius: radius.pill,
        },
        genText: { color: colors.onPrimary, fontSize: fontSize.sm, fontFamily: 'Inter_700Bold' },
    });
