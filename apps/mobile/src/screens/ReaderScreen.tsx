import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Alert,
    Modal,
    Platform,
    TextInput,
    NativeScrollEvent,
    NativeSyntheticEvent,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
    useWindowDimensions,
    FlatList,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { CoinIcon } from '@/components/CoinIcon';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { fontSize, radius, readerThemes, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { ReaderThemeKey } from '@/theme';
import type { RootStackParamList } from '@/navigation/types';
import { htmlToBlocks } from '@/lib/html';
import { resolveImageUrl } from '@/lib/url';
import { useBuyChapter, useBuyStory, useChapter, useChapters } from '@/lib/hooks/chapters';
import { useChapterProgress, useSaveProgress } from '@/lib/hooks/library';
import { describeError } from '@/lib/error';
import { ErrorView, Loading } from '@/components/ui';
import { ChapterAudioBar } from '@/components/ChapterAudioBar';
import { useListen, type ListenTrack } from '@/contexts/listen-context';
import { ChapterCommentsSheet } from '@/components/ChapterCommentsSheet';
import { AdBanner } from '@/components/AdBanner';
import { useStory } from '@/lib/hooks/stories';
import { useWalletBalance } from '@/lib/hooks/wallet';
import { useAuth } from '@/contexts/auth-context';
import { StatisticsApi } from '@/lib/api/statistics.service';
import { DEFAULT_READER_PREFS, readerPrefsStorage, type ReaderPrefs } from '@/lib/reader-prefs';

type Props = NativeStackScreenProps<RootStackParamList, 'Reader'>;

const MIN_FONT = 12;
const MAX_FONT = 28;
/** Bề rộng tối đa của cột chữ khi đọc trên màn hình rộng (px). */
const READ_MAX_W = 720;
const SAVE_DEBOUNCE_MS = 1500;
const LINE_HEIGHTS = [1.5, 1.625, 1.8, 2];
type ReaderFont = 'soft' | 'serif' | 'sans';
const FONT_OPTIONS: { value: ReaderFont; label: string; family?: string }[] = [
    { value: 'soft', label: 'Mềm' },
    { value: 'serif', label: 'Có chân', family: Platform.OS === 'ios' ? 'Georgia' : 'serif' },
    { value: 'sans', label: 'Không chân', family: 'Inter_400Regular' },
];
/** Mặc định như web (cỡ 16, giãn dòng 1.625) dùng cho "Khôi phục mặc định". */
const WEB_DEFAULT_PREFS = { fontSize: 16, lineHeight: 1.625, theme: 'light' as ReaderThemeKey, font: 'soft' as ReaderFont };
type Prefs = ReaderPrefs & { font?: ReaderFont };

export const ReaderScreen: React.FC<Props> = ({ route, navigation }) => {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { storySlug, chapterSlug, autoPlay } = route.params;
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();

    const chapter = useChapter(storySlug, chapterSlug);
    const chapters = useChapters(storySlug);
    const chapterId = chapter.data?.id;
    const savedProgress = useChapterProgress(chapterId);
    const saveProgress = useSaveProgress();
    const buyChapter = useBuyChapter(storySlug, chapterSlug);
    const buyStory = useBuyStory(storySlug);

    const { user } = useAuth();
    const [prefs, setPrefs] = useState<Prefs>(DEFAULT_READER_PREFS);
    const prefsLoaded = useRef(false);
    const readerFontSize = prefs.fontSize;
    const themeKey: ReaderThemeKey = prefs.theme;
    const setReaderFontSize = (fn: (v: number) => number) => updatePrefs({ fontSize: fn(prefs.fontSize) });
    const setThemeKey = (t: ReaderThemeKey) => updatePrefs({ theme: t });
    const updatePrefs = (patch: Partial<Prefs>) => {
        const next = { ...prefs, ...patch };
        setPrefs(next);
        readerPrefsStorage.save(next);
    };
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [listOpen, setListOpen] = useState(false);
    const [commentsOpen, setCommentsOpen] = useState(false);
    const [fabOpen, setFabOpen] = useState(false);
    const [chapterSearch, setChapterSearch] = useState('');
    const [progressPct, setProgressPct] = useState(0);
    const [unlockError, setUnlockError] = useState<string | null>(null);
    const wallet = useWalletBalance();
    const storyInfo = useStory(storySlug);

    // Nạp cài đặt đọc đã lưu (cỡ chữ, giãn dòng, nền, tự chuyển chương).
    useEffect(() => {
        readerPrefsStorage.load().then((p) => {
            prefsLoaded.current = true;
            setPrefs(p);
        });
    }, []);
    // "Mặc định" (light) theo giao diện sáng/tối của app như web (auto); sepia/ban đêm là màu cố định.
    const theme =
        themeKey === 'light'
            ? { key: 'light' as const, bg: colors.surfaceContainer, text: colors.onSurface, muted: colors.onSurfaceVariant }
            : readerThemes[themeKey];
    const fontFamily = FONT_OPTIONS.find((f) => f.value === (prefs.font ?? 'soft'))?.family;

    const scrollRef = useRef<ScrollView>(null);
    // Tự cuộn theo giọng đọc (khớp use-audio-scroll-sync của web): ước lượng vị trí theo tỉ lệ độ dài chữ.
    const [followAudio, setFollowAudio] = useState(true);
    const [audioPlaying, setAudioPlaying] = useState(false);
    const readCardY = useRef(0);
    const blockLayouts = useRef<Record<number, { y: number; h: number }>>({});
    const lastAutoY = useRef(-1);
    const layoutH = useRef(0);
    const contentH = useRef(0);
    const restored = useRef(false);
    const lastSaved = useRef(0);
    const currentProgress = useRef(0);
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const isLocked = !!chapter.data?.isLocked;

    // Giữ trình phát chung khi màn đọc đang mở (gắn NGAY khi mount, không chờ
    // tải chương — lúc tự chuyển chương ở nền màn mới có thể tải chậm).
    const listen = useListen();
    const { claim, stop: stopListen, lastAdvance } = listen;
    useEffect(() => claim(), [claim]);
    // Chương khoá không có thanh audio → dừng audio chương trước nếu còn phát.
    useEffect(() => {
        if (isLocked && chapterId && listen.track && listen.track.chapterId !== chapterId) stopListen();
    }, [isLocked, chapterId, listen.track, stopListen]);

    // Ghi lượt đọc thật sau 3 giây (bỏ chương khoá + chính tác giả/admin).
    const storyAuthorId = chapter.data?.story?.authorId;
    const isOwner = !!user && (user.role === 'ADMIN' || user.id === storyAuthorId);
    useEffect(() => {
        if (!chapterId || isLocked || isOwner) return;
        const t = setTimeout(() => StatisticsApi.recordView({ chapterId }), 3000);
        return () => clearTimeout(t);
    }, [chapterId, isLocked, isOwner]);

    const blocks = useMemo(
        () => htmlToBlocks(chapter.data?.content),
        [chapter.data?.content],
    );

    useEffect(() => {
        blockLayouts.current = {};
        lastAutoY.current = -1;
        setFollowAudio(true);
    }, [chapter.data?.id]);

    const onAudioProgress = useCallback(
        (ratio: number, playing: boolean) => {
            setAudioPlaying((p) => (p === playing ? p : playing));
            if (!playing || !followAudio) return;
            const lens = blocks.map((b) => (b.type === 'text' ? b.text.length : 0));
            const total = lens.reduce((a, b) => a + b, 0);
            if (total <= 0) return;
            const want = ratio * total;
            let acc = 0;
            for (let i = 0; i < blocks.length; i++) {
                const len = lens[i];
                if (len === 0) continue;
                if (want <= acc + len) {
                    const lay = blockLayouts.current[i];
                    if (!lay) return;
                    const y = readCardY.current + lay.y + ((want - acc) / len) * lay.h - layoutH.current * 0.3;
                    const target = Math.max(0, y);
                    if (Math.abs(target - lastAutoY.current) < 24) return;
                    lastAutoY.current = target;
                    scrollRef.current?.scrollTo({ y: target, animated: true });
                    return;
                }
                acc += len;
            }
        },
        [blocks, followAudio],
    );

    const sortedChapters = useMemo(
        () => [...(chapters.data ?? [])].sort((a, b) => a.order - b.order),
        [chapters.data],
    );
    const currentIndex = sortedChapters.findIndex((c) => c.slug === chapterSlug);
    const prevChapter = currentIndex > 0 ? sortedChapters[currentIndex - 1] : undefined;
    const nextChapter =
        currentIndex >= 0 && currentIndex < sortedChapters.length - 1
            ? sortedChapters[currentIndex + 1]
            : undefined;

    // Reset progress bookkeeping whenever the chapter changes.
    useEffect(() => {
        restored.current = false;
        lastSaved.current = 0;
        currentProgress.current = 0;
    }, [chapterSlug]);

    const saveMutate = saveProgress.mutate;
    const flushSave = useCallback(() => {
        if (!chapterId || isLocked) return;
        const p = Math.round(currentProgress.current);
        if (p > lastSaved.current + 1 || (p >= 95 && lastSaved.current < 95)) {
            lastSaved.current = p;
            saveMutate({ chapterId, progress: p });
        }
    }, [chapterId, isLocked, saveMutate]);

    // Flush remaining progress on unmount / chapter switch (chỉ khi chương/khoá đổi, không theo mỗi render).
    const flushRef = useRef(flushSave);
    flushRef.current = flushSave;
    useEffect(() => {
        return () => {
            if (saveTimer.current) clearTimeout(saveTimer.current);
            flushRef.current();
        };
    }, [chapterId, isLocked]);

    // Restore the saved scroll position once the content + layout are measured.
    const tryRestore = useCallback(() => {
        if (restored.current || isLocked) return;
        const target = savedProgress.data?.progress ?? 0;
        if (layoutH.current === 0 || contentH.current === 0) return;
        // Chờ tiến độ đã lưu tải xong (query đang chạy) rồi mới khôi phục.
        if (savedProgress.isPending && savedProgress.fetchStatus !== 'idle') return;
        restored.current = true;
        if (target <= 1) return;
        const maxScroll = Math.max(0, contentH.current - layoutH.current);
        if (maxScroll <= 0) return;
        scrollRef.current?.scrollTo({ y: (target / 100) * maxScroll, animated: false });
    }, [isLocked, savedProgress.data?.progress, savedProgress.isPending, savedProgress.fetchStatus]);

    useEffect(() => {
        tryRestore();
    }, [tryRestore]);

    const onScroll = useCallback(
        (e: NativeSyntheticEvent<NativeScrollEvent>) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            layoutH.current = layoutMeasurement.height;
            contentH.current = contentSize.height;
            const maxScroll = Math.max(1, contentSize.height - layoutMeasurement.height);
            currentProgress.current = Math.max(
                0,
                Math.min(100, (contentOffset.y / maxScroll) * 100),
            );
            const pct = Math.round(currentProgress.current);
            setProgressPct((prev) => (prev === pct ? prev : pct));
            if (saveTimer.current) clearTimeout(saveTimer.current);
            saveTimer.current = setTimeout(flushSave, SAVE_DEBOUNCE_MS);
        },
        [flushSave],
    );

    const goToChapter = (slug: string, play?: boolean) =>
        navigation.replace('Reader', { storySlug, chapterSlug: slug, autoPlay: play });

    // Chương sau phát được ngay (không khoá, đã có audio) → trình phát chung tự
    // chuyển sang nó khi hết chương, kể cả khi app ở nền / tắt màn hình.
    const storyTitleForAudio = chapter.data?.story?.title || storyInfo.data?.title || '';
    const coverForAudio = chapter.data?.story?.coverImage || storyInfo.data?.coverImage || null;
    const nextTrack = useMemo<ListenTrack | null>(() => {
        if (!prefs.autoNext || !nextChapter || nextChapter.isLocked) return null;
        const url =
            nextChapter.audioUrl ||
            (nextChapter.ttsAudioStatus === 'READY' ? nextChapter.ttsAudioUrl : null);
        if (!url) return null;
        return {
            chapterId: nextChapter.id,
            storySlug,
            chapterSlug: nextChapter.slug,
            url,
            kind: nextChapter.audioUrl ? 'author' : 'ai',
            title: nextChapter.title,
            artist: storyTitleForAudio,
            artwork: coverForAudio ? resolveImageUrl(coverForAudio) : null,
        };
    }, [prefs.autoNext, nextChapter, storySlug, storyTitleForAudio, coverForAudio]);

    // Trình phát đã tự sang chương sau → màn đọc đi theo (không phát lại).
    const handledAdvance = useRef(0);
    useEffect(() => {
        if (!lastAdvance || !chapterId || handledAdvance.current === lastAdvance.at) return;
        if (lastAdvance.from.chapterId !== chapterId || lastAdvance.to.storySlug !== storySlug) return;
        handledAdvance.current = lastAdvance.at;
        navigation.replace('Reader', { storySlug, chapterSlug: lastAdvance.to.chapterSlug });
    }, [lastAdvance, chapterId, storySlug, navigation]);

    const onUnlock = async () => {
        if (!chapter.data) return;
        setUnlockError(null);
        try {
            const result =
                chapter.data.lockType === 'STORY'
                    ? await buyStory.mutateAsync()
                    : await buyChapter.mutateAsync(chapter.data.id);
            if (result && result.success === false) {
                setUnlockError(result.message || 'Không thể mở khóa. Vui lòng thử lại.');
            }
        } catch (err) {
            const e = err as { response?: { data?: { message?: string; error?: string } }; message?: string };
            setUnlockError(
                e.response?.data?.message || e.response?.data?.error || e.message || 'Không thể mở khóa. Vui lòng thử lại.',
            );
        }
    };

    if (chapter.isLoading) {
        return (
            <View style={[styles.fill, { backgroundColor: colors.background }]}>
                <Loading />
            </View>
        );
    }
    if (chapter.isError || !chapter.data) {
        const status = (chapter.error as { response?: { status?: number } } | null)?.response?.status;
        if (status === 403 || status === 404) {
            const unpublished = status === 403;
            return (
                <View style={[styles.fill, styles.notFound, { backgroundColor: colors.background }]}>
                    <Text style={styles.notFoundTitle}>
                        {unpublished ? 'Chương chưa được xuất bản' : 'Không tìm thấy chương'}
                    </Text>
                    {unpublished ? (
                        <Text style={styles.notFoundText}>
                            Chương này thuộc truyện đang ở chế độ nháp hoặc chờ duyệt. Nếu bạn là tác giả, hãy đăng nhập để xem nội dung của mình.
                        </Text>
                    ) : null}
                    <Pressable onPress={() => navigation.goBack()}>
                        <Text style={styles.notFoundLink}>Quay lại trang truyện</Text>
                    </Pressable>
                </View>
            );
        }
        return (
            <View style={[styles.fill, { backgroundColor: colors.background }]}>
                <ErrorView
                    message={describeError(chapter.error) || 'Không tải được chương'}
                    onRetry={() => chapter.refetch()}
                />
            </View>
        );
    }

    const c = chapter.data;
    const sidePad = Math.max(spacing.lg + insets.left, (width - READ_MAX_W) / 2);
    const contentWidth = width - sidePad * 2 - spacing.xl * 2;
    const unlocking = buyChapter.isPending || buyStory.isPending;
    const storyTitle = c.story?.title || storyInfo.data?.title || 'Truyện';
    const accessType = storyInfo.data?.accessType || c.accessType;
    const hidePaidLabels = accessType === 'FREEMIUM';

    const q = chapterSearch.trim().toLowerCase();
    const filteredChapters = q
        ? sortedChapters.filter(
              (ch) =>
                  (ch.title || `Chương ${ch.order || ''}`).toLowerCase().includes(q) ||
                  String(ch.order ?? '').includes(q),
          )
        : sortedChapters;
    const filteredIndex = filteredChapters.findIndex((ch) => ch.slug === chapterSlug);

    // Paywall (khớp ChapterPaywall của web)
    const isStoryLock = c.lockType === 'STORY';
    const lockPrice = c.lockPrice ?? c.price ?? 0;
    const bonus = wallet.data?.bonusBalance ?? 0;
    const balance = user ? (wallet.data?.purchasedBalance ?? 0) + (wallet.data?.earnedBalance ?? 0) + bonus : 0;
    const insufficient = !!user && balance < lockPrice;
    const subject = isStoryLock ? storyTitle : c.title;

    const navCard = (kind: 'prev' | 'next') => {
        const target = kind === 'prev' ? prevChapter : nextChapter;
        const enabled = !!target;
        const icon = (
            <View style={[styles.navCircle, { backgroundColor: enabled ? colors.primary : colors.surfaceVariant }]}>
                <Ionicons
                    name={kind === 'prev' ? 'chevron-back' : 'chevron-forward'}
                    size={20}
                    color={enabled ? colors.onPrimary : colors.onSurfaceVariant}
                />
            </View>
        );
        return (
            <Pressable
                style={[
                    styles.navCard,
                    enabled ? styles.navCardOn : styles.navCardOff,
                    { flexDirection: kind === 'prev' ? 'row' : 'row-reverse' },
                ]}
                disabled={!enabled}
                onPress={() => target && goToChapter(target.slug)}
            >
                {icon}
                <Text style={[styles.navLabel, { color: enabled ? colors.onSurface : colors.onSurfaceVariant, fontFamily: enabled ? 'Inter_700Bold' : 'Inter_400Regular' }]}>
                    {kind === 'prev' ? 'Trước' : 'Sau'}
                </Text>
            </Pressable>
        );
    };

    const fabItem = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress?: () => void, right?: string) => (
        <Pressable
            style={[styles.fabItem, !onPress && { opacity: 0.5 }]}
            disabled={!onPress}
            onPress={() => {
                setFabOpen(false);
                onPress?.();
            }}
        >
            <Ionicons name={icon} size={18} color={colors.onSurfaceVariant} />
            <Text style={styles.fabItemText}>{label}</Text>
            {right ? <Text style={styles.fabItemRight}>{right}</Text> : null}
        </Pressable>
    );

    const chip = (active: boolean, label: string, onPress: () => void, fam?: string) => (
        <Pressable key={label} style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
            <Text style={[styles.chipText, active && { color: colors.onPrimary }, fam ? { fontFamily: fam } : null]}>{label}</Text>
        </Pressable>
    );
    const sectionTitle = (t: string) => <Text style={styles.sheetLabel}>{t}</Text>;

    return (
        <View style={[styles.fill, { backgroundColor: colors.background }]}>
            <StatusBar style={isDark ? 'light' : 'dark'} />

            {/* Header */}
            <View
                style={[
                    styles.header,
                    {
                        paddingTop: insets.top + 6,
                        paddingLeft: spacing.lg + insets.left,
                        paddingRight: spacing.lg + insets.right,
                        backgroundColor: colors.background,
                        borderBottomColor: colors.outlineVariant,
                    },
                ]}
            >
                <Pressable hitSlop={8} onPress={() => navigation.goBack()}>
                    <Ionicons name="chevron-back" size={26} color={colors.onSurface} />
                </Pressable>
                <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.onSurface }]}>
                    {c.title}
                </Text>
            </View>
            <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progressPct}%`, backgroundColor: colors.primary }]} />
            </View>

            <ScrollView
                ref={scrollRef}
                style={styles.fill}
                contentContainerStyle={[
                    styles.content,
                    {
                        paddingLeft: sidePad,
                        paddingRight: sidePad,
                        // Edge-to-edge: chừa chỗ cho thanh điều hướng cử chỉ + nút menu nổi.
                        paddingBottom: spacing.xxl + insets.bottom + 64,
                    },
                ]}
                scrollEventThrottle={16}
                onScroll={onScroll}
                onScrollBeginDrag={() => setFollowAudio(false)}
                onContentSizeChange={(_w, h) => {
                    contentH.current = h;
                    tryRestore();
                }}
                onLayout={(e) => {
                    layoutH.current = e.nativeEvent.layout.height;
                    tryRestore();
                }}
            >
                <AdBanner position="TOP" />

                {/* Tiêu đề truyện + chương + thống kê (như phần đầu trang web) */}
                <Pressable style={styles.backLink} onPress={() => navigation.goBack()}>
                    <Ionicons name="arrow-back" size={20} color={colors.primary} />
                    <Text numberOfLines={1} style={styles.backLinkText}>Quay lại: {storyTitle}</Text>
                </Pressable>
                <Text style={[styles.chapterTitle, { color: colors.onSurface }]}>{c.title}</Text>
                <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                        <Ionicons name="time-outline" size={16} color={colors.onSurfaceVariant} />
                        <Text style={styles.metaText}>{c.readingTime} phút đọc</Text>
                    </View>
                    <Text style={styles.metaText}>•</Text>
                    <View style={styles.metaItem}>
                        <Ionicons name="document-text-outline" size={16} color={colors.onSurfaceVariant} />
                        <Text style={styles.metaText}>{(c.wordCount ?? 0).toLocaleString('vi-VN')} từ</Text>
                    </View>
                    <Text style={styles.metaText}>•</Text>
                    <View style={styles.metaItem}>
                        <Ionicons name="eye-outline" size={16} color={colors.onSurfaceVariant} />
                        <Text style={styles.metaText}>{(c.viewCount ?? 0).toLocaleString('vi-VN')} lượt xem</Text>
                    </View>
                </View>

                {!isLocked ? (
                    <ChapterAudioBar
                        chapterId={c.id}
                        storySlug={storySlug}
                        chapterSlug={chapterSlug}
                        title={c.title}
                        artist={storyTitle}
                        artwork={coverForAudio ? resolveImageUrl(coverForAudio) : null}
                        next={nextTrack}
                        authorAudioUrl={c.audioUrl}
                        canGenerate={isOwner}
                        autoPlay={!!autoPlay}
                        background={prefs.backgroundAudio}
                        onProgress={onAudioProgress}
                        onEnded={() => {
                            if (prefs.autoNext && nextChapter) goToChapter(nextChapter.slug, true);
                        }}
                    />
                ) : null}

                {audioPlaying && !followAudio && !isLocked ? (
                    <Pressable
                        style={[styles.followChip, { borderColor: colors.primary }]}
                        onPress={() => {
                            lastAutoY.current = -1;
                            setFollowAudio(true);
                        }}
                    >
                        <Ionicons name="navigate-outline" size={14} color={colors.primary} />
                        <Text style={{ fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.primary }}>
                            Cuộn theo giọng đọc
                        </Text>
                    </Pressable>
                ) : null}

                {/* Khung đọc: thẻ bo góc, nền theo màu nền đã chọn */}
                <View
                    style={[styles.readCard, { backgroundColor: theme.bg }]}
                    onLayout={(e) => {
                        readCardY.current = e.nativeEvent.layout.y;
                    }}
                >
                    {blocks.map((block, i) => (
                        <React.Fragment key={i}>
                        {block.type === 'text' ? (
                            <Text
                                onLayout={(e) => {
                                    blockLayouts.current[i] = { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height };
                                }}
                                style={{
                                    fontSize: readerFontSize,
                                    lineHeight: readerFontSize * prefs.lineHeight,
                                    color: isLocked ? theme.muted : theme.text,
                                    marginBottom: spacing.md,
                                    ...(fontFamily ? { fontFamily } : null),
                                }}
                            >
                                {block.text}
                            </Text>
                        ) : (
                            <Image
                                source={resolveImageUrl(block.uri)}
                                style={{
                                    width: contentWidth,
                                    height: contentWidth * 1.1,
                                    marginBottom: spacing.md,
                                }}
                                contentFit="contain"
                            />
                        )}
                        {/* Quảng cáo xen kẽ giữa chương (INLINE, non-personalized) — mỗi ~12 đoạn, tối đa 2 chỗ */}
                        {!isLocked && (i + 1) % 12 === 0 && i + 1 < blocks.length && i + 1 <= 24 ? (
                            <AdBanner position="INLINE" />
                        ) : null}
                        </React.Fragment>
                    ))}

                    {isLocked ? (
                        <View style={styles.paywall}>
                            <View style={styles.paywallIcon}>
                                <Ionicons name="lock-closed" size={28} color="#d97706" />
                            </View>
                            <Text style={styles.paywallTitle}>
                                {isStoryLock ? 'Truyện VIP — cần mở khóa' : 'Chương này cần mở khóa'}
                            </Text>
                            <Text style={styles.paywallText}>
                                Mở khóa <Text style={{ fontFamily: 'Inter_700Bold', color: '#1a1c1c' }}>“{subject}”</Text>{' '}
                                {isStoryLock
                                    ? 'để đọc toàn bộ chương và ủng hộ tác giả.'
                                    : 'để đọc toàn bộ nội dung và ủng hộ tác giả.'}
                            </Text>
                            <View style={styles.pricePill}>
                                <CoinIcon size={18} />
                                <Text style={styles.priceText}>{lockPrice.toLocaleString('vi-VN')} yêu</Text>
                            </View>

                            {!user ? (
                                <>
                                    <Pressable style={styles.unlockBtn} onPress={() => navigation.navigate('Login')}>
                                        <Text style={styles.unlockText}>Đăng nhập để mở khóa</Text>
                                    </Pressable>
                                    <Text style={styles.paywallHint}>Bạn cần đăng nhập và có đủ yêu để mở khóa.</Text>
                                </>
                            ) : (
                                <>
                                    <Text style={styles.paywallBalance}>
                                        Số dư của bạn:{' '}
                                        <Text style={{ fontFamily: 'Inter_700Bold' }}>{balance.toLocaleString('vi-VN')} yêu</Text>
                                        {bonus > 0 ? `\n(gồm ${bonus.toLocaleString('vi-VN')} yêu thưởng — được trừ trước)` : ''}
                                    </Text>
                                    {insufficient ? (
                                        <View style={styles.alertBox}>
                                            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                                            <Text style={styles.alertText}>
                                                Số dư không đủ. Bạn cần thêm {(lockPrice - balance).toLocaleString('vi-VN')} yêu.
                                            </Text>
                                        </View>
                                    ) : null}
                                    {unlockError ? (
                                        <View style={styles.alertBox}>
                                            <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                                            <Text style={styles.alertText}>{unlockError}</Text>
                                        </View>
                                    ) : null}
                                    {insufficient ? (
                                        <>
                                            <Pressable style={styles.unlockBtn} onPress={() => navigation.navigate('Wallet')}>
                                                <Ionicons name="add-circle-outline" size={18} color="#fff" />
                                                <Text style={styles.unlockText}>Nạp yêu để mở khóa</Text>
                                            </Pressable>
                                            <Text style={styles.paywallHint}>
                                                Nạp xong bạn có thể quay lại đúng chương này để đọc tiếp.
                                            </Text>
                                        </>
                                    ) : (
                                        <Pressable
                                            style={[styles.unlockBtn, unlocking && styles.unlockBtnDisabled]}
                                            disabled={unlocking}
                                            onPress={onUnlock}
                                        >
                                            <Ionicons name="lock-closed-outline" size={18} color="#fff" />
                                            <Text style={styles.unlockText}>
                                                {unlocking
                                                    ? 'Đang mở khóa...'
                                                    : `${isStoryLock ? 'Mở khóa cả truyện' : 'Mở khóa chương'} ${lockPrice.toLocaleString('vi-VN')} yêu`}
                                            </Text>
                                        </Pressable>
                                    )}
                                </>
                            )}
                        </View>
                    ) : null}
                </View>

                <View style={{ marginTop: spacing.xl }}>
                    <AdBanner position="BOTTOM" />
                </View>

                {/* Điều hướng Trước / Sau */}
                <View style={styles.navRow}>
                    <View style={{ flex: 1 }}>{navCard('prev')}</View>
                    <View style={{ flex: 1 }}>{navCard('next')}</View>
                </View>

                {/* Bình luận chương (web hiện ngay dưới; app mở bảng trượt) */}
                {!isLocked ? (
                    <Pressable style={styles.commentsBtn} onPress={() => setCommentsOpen(true)}>
                        <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primary} />
                        <Text style={styles.commentsBtnText}>Bình luận chương</Text>
                    </Pressable>
                ) : null}
            </ScrollView>

            {/* Nút menu nổi (FAB) — như web: Danh sách chương, Cài đặt đọc, Chương trước/sau */}
            <View style={[styles.fabWrap, { bottom: spacing.lg + insets.bottom, right: spacing.lg + insets.right }]} pointerEvents="box-none">
                {fabOpen ? (
                    <View style={styles.fabMenu}>
                        <View style={styles.fabSection}>
                            {fabItem('list', 'Danh sách chương', () => setListOpen(true))}
                        </View>
                        <View style={styles.fabSection}>
                            {fabItem('text', 'Cài đặt đọc', () => setSettingsOpen(true), `${readerFontSize}px`)}
                        </View>
                        {!isLocked ? (
                            <View style={styles.fabSection}>
                                {fabItem('chatbubble-ellipses-outline', 'Bình luận chương', () => setCommentsOpen(true))}
                            </View>
                        ) : null}
                        {fabItem('chevron-back', 'Chương trước', prevChapter ? () => goToChapter(prevChapter.slug) : undefined)}
                        {fabItem('chevron-forward', 'Chương sau', nextChapter ? () => goToChapter(nextChapter.slug) : undefined)}
                    </View>
                ) : null}
                <Pressable
                    style={styles.fab}
                    onPress={() => setFabOpen((v) => !v)}
                    accessibilityLabel={fabOpen ? 'Đóng menu' : 'Mở menu'}
                >
                    <Ionicons name={fabOpen ? 'close' : 'menu'} size={24} color={colors.onPrimary} />
                </Pressable>
            </View>

            <ChapterCommentsSheet
                visible={commentsOpen}
                chapterId={c.id}
                onClose={() => setCommentsOpen(false)}
            />

            {/* Danh sách chương — giống drawer trên web */}
            <Modal
                visible={listOpen}
                transparent
                animationType="slide"
                onRequestClose={() => setListOpen(false)}
            >
                <Pressable style={styles.sheetBackdrop} onPress={() => setListOpen(false)}>
                    <Pressable style={[styles.sheet, { height: '75%' }]}>
                        <Text style={styles.sheetTitle}>
                            Danh sách chương ({sortedChapters.length})
                        </Text>
                        <View style={styles.searchBox}>
                            <Ionicons name="search" size={16} color={colors.onSurfaceVariant} />
                            <TextInput
                                style={styles.searchInput}
                                placeholder="Tìm kiếm chương..."
                                placeholderTextColor={colors.onSurfaceVariant}
                                value={chapterSearch}
                                onChangeText={setChapterSearch}
                            />
                        </View>
                        <FlatList
                            data={filteredChapters}
                            keyExtractor={(ch) => ch.id}
                            initialScrollIndex={!q && filteredIndex > 3 ? filteredIndex - 3 : 0}
                            getItemLayout={(_, i) => ({ length: 44, offset: 44 * i, index: i })}
                            ListEmptyComponent={
                                <Text style={styles.listEmpty}>Không tìm thấy chương nào</Text>
                            }
                            renderItem={({ item: ch, index }) => {
                                const active = ch.slug === chapterSlug;
                                return (
                                    <Pressable
                                        style={{
                                            height: 44,
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: spacing.sm,
                                            paddingHorizontal: spacing.md,
                                            borderRadius: radius.sm,
                                            backgroundColor: active ? colors.primary : 'transparent',
                                        }}
                                        onPress={() => {
                                            setListOpen(false);
                                            if (!active) goToChapter(ch.slug);
                                        }}
                                    >
                                        <Text
                                            numberOfLines={1}
                                            style={{
                                                flex: 1,
                                                fontFamily: active ? 'Inter_700Bold' : 'Inter_400Regular',
                                                fontSize: fontSize.sm,
                                                color: active ? colors.onPrimary : colors.onSurfaceVariant,
                                            }}
                                        >
                                            {ch.title || `Chương ${ch.order || index + 1}`}
                                        </Text>
                                        {!hidePaidLabels && ch.price > 0 ? (
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                                                <Ionicons
                                                    name="lock-closed"
                                                    size={11}
                                                    color={active ? '#fef3c7' : '#d97706'}
                                                />
                                                <Text style={{ fontSize: 11, color: active ? '#fef3c7' : '#d97706' }}>
                                                    {ch.price}
                                                </Text>
                                            </View>
                                        ) : null}
                                    </Pressable>
                                );
                            }}
                        />
                        {q ? (
                            <Text style={styles.searchCount}>
                                Tìm thấy {filteredChapters.length} / {sortedChapters.length} chương
                            </Text>
                        ) : null}
                    </Pressable>
                </Pressable>
            </Modal>

            <Modal
                visible={settingsOpen}
                transparent
                animationType="slide"
                onRequestClose={() => setSettingsOpen(false)}
            >
                <Pressable style={styles.sheetBackdrop} onPress={() => setSettingsOpen(false)}>
                    <Pressable style={styles.sheet}>
                        <Text style={styles.sheetTitle}>Cài đặt đọc</Text>

                        {sectionTitle('CỠ CHỮ')}
                        <View style={styles.fontRow}>
                            <Pressable
                                style={[styles.stepBtn, readerFontSize <= MIN_FONT && { opacity: 0.4 }]}
                                disabled={readerFontSize <= MIN_FONT}
                                onPress={() => setReaderFontSize((v) => Math.max(MIN_FONT, v - 2))}
                            >
                                <Text style={styles.fontBtnSmall}>A−</Text>
                            </Pressable>
                            <Text style={styles.fontValue}>{readerFontSize}px</Text>
                            <Pressable
                                style={[styles.stepBtn, readerFontSize >= MAX_FONT && { opacity: 0.4 }]}
                                disabled={readerFontSize >= MAX_FONT}
                                onPress={() => setReaderFontSize((v) => Math.min(MAX_FONT, v + 2))}
                            >
                                <Text style={styles.fontBtnLarge}>A+</Text>
                            </Pressable>
                        </View>

                        {sectionTitle('KIỂU CHỮ')}
                        <View style={styles.chipRow}>
                            {FONT_OPTIONS.map((f) =>
                                chip((prefs.font ?? 'soft') === f.value, f.label, () => updatePrefs({ font: f.value }), f.family),
                            )}
                        </View>

                        {sectionTitle('GIÃN DÒNG')}
                        <View style={styles.chipRow}>
                            {LINE_HEIGHTS.map((lh) =>
                                chip(
                                    Math.abs(prefs.lineHeight - lh) < 0.05,
                                    lh === 1.625 ? '1.6' : String(lh),
                                    () => updatePrefs({ lineHeight: lh }),
                                ),
                            )}
                        </View>

                        {sectionTitle('MÀU NỀN')}
                        <View style={styles.themeRow}>
                            {(Object.keys(readerThemes) as ReaderThemeKey[]).map((key) => {
                                const t = key === 'light' ? null : readerThemes[key];
                                return (
                                    <Pressable
                                        key={key}
                                        style={[
                                            styles.themeSwatch,
                                            t ? { backgroundColor: t.bg } : { backgroundColor: colors.surfaceContainerHigh },
                                            themeKey === key && styles.themeSwatchActive,
                                        ]}
                                        onPress={() => setThemeKey(key)}
                                    >
                                        <Text style={{ color: t ? t.text : colors.onSurface, fontFamily: 'Inter_700Bold', fontSize: 12 }}>
                                            {key === 'light' ? 'Mặc định' : key === 'paper' ? 'Giấy trắng' : key === 'sepia' ? 'Sepia' : 'Ban đêm'}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>

                        {sectionTitle('ÂM THANH')}
                        <Pressable
                            style={[styles.toggleRow, prefs.autoNext && styles.toggleRowOn]}
                            onPress={() => updatePrefs({ autoNext: !prefs.autoNext })}
                        >
                            <Text style={styles.toggleText}>Tự chuyển chương khi nghe xong</Text>
                            <Text style={[styles.toggleState, prefs.autoNext && { color: colors.primary }]}>{prefs.autoNext ? 'BẬT' : 'TẮT'}</Text>
                        </Pressable>
                        <Pressable
                            style={[styles.toggleRow, prefs.backgroundAudio && styles.toggleRowOn]}
                            onPress={() => updatePrefs({ backgroundAudio: !prefs.backgroundAudio })}
                        >
                            <Text style={styles.toggleText}>Nghe nền khi tắt màn hình</Text>
                            <Text style={[styles.toggleState, prefs.backgroundAudio && { color: colors.primary }]}>{prefs.backgroundAudio ? 'BẬT' : 'TẮT'}</Text>
                        </Pressable>

                        <Pressable onPress={() => updatePrefs(WEB_DEFAULT_PREFS)}>
                            <Text style={styles.resetText}>Khôi phục mặc định</Text>
                        </Pressable>

                        <Pressable
                            style={styles.sheetClose}
                            onPress={() => setSettingsOpen(false)}
                        >
                            <Text style={styles.sheetCloseText}>Xong</Text>
                        </Pressable>
                    </Pressable>
                </Pressable>
            </Modal>
        </View>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    fill: { flex: 1 },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingBottom: spacing.sm,
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    // Header title — Plus Jakarta SemiBold mid-size, dùng `theme.text` để
    // theo dõi sepia/dark mode.
    headerTitle: { flex: 1, fontSize: fontSize.md, fontFamily: 'BeVietnamPro_600SemiBold' },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl },
    progressTrack: { height: 3, backgroundColor: 'transparent' },
    progressFill: { height: 3 },
    backLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md, alignSelf: 'flex-start' },
    backLinkText: { flexShrink: 1, fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.primary },
    chapterTitle: {
        fontSize: 30,
        lineHeight: 36,
        fontFamily: 'BeVietnamPro_700Bold',
        marginBottom: spacing.md,
    },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xl },
    metaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    metaText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    followChip: {
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        borderRadius: radius.pill,
        borderWidth: 1,
        marginBottom: spacing.sm,
    },
    readCard: { borderRadius: radius.md, padding: spacing.xl },
    notFound: { alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
    notFoundTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: fontSize.xxl, color: colors.onSurface, textAlign: 'center' },
    notFoundText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.md, color: colors.onSurfaceVariant, textAlign: 'center' },
    notFoundLink: { fontFamily: 'Inter_500Medium', fontSize: fontSize.md, color: colors.primary },
    paywall: {
        alignItems: 'center',
        gap: spacing.sm,
        marginTop: spacing.lg,
        padding: spacing.xl,
        backgroundColor: '#fffbeb',
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: '#fde68a',
    },
    paywallIcon: {
        width: 56,
        height: 56,
        borderRadius: 28,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#fef3c7',
        marginBottom: spacing.sm,
    },
    paywallTitle: { fontSize: fontSize.lg, fontFamily: 'BeVietnamPro_700Bold', color: '#1a1c1c', textAlign: 'center' },
    paywallText: {
        fontSize: fontSize.sm,
        color: '#4b4549',
        textAlign: 'center',
        fontFamily: 'Inter_400Regular',
        lineHeight: 20,
    },
    pricePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.pill,
        backgroundColor: '#ffffff',
        marginVertical: spacing.sm,
    },
    priceText: { fontFamily: 'Inter_700Bold', fontSize: fontSize.md, color: '#1a1c1c' },
    paywallBalance: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: '#4b4549', textAlign: 'center' },
    paywallHint: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: '#4b4549', textAlign: 'center' },
    alertBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: '#fecaca',
        backgroundColor: '#fef2f2',
    },
    alertText: { flexShrink: 1, fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.danger },
    unlockBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        backgroundColor: '#f59e0b',
        paddingHorizontal: spacing.xl,
        paddingVertical: 10,
        borderRadius: radius.md,
        marginTop: spacing.sm,
    },
    unlockBtnDisabled: { opacity: 0.6 },
    unlockText: { color: '#ffffff', fontFamily: 'Inter_500Medium', fontSize: fontSize.md },
    navRow: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md },
    navCard: {
        alignItems: 'center',
        gap: spacing.md,
        padding: 20,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
    },
    navCardOn: { backgroundColor: colors.surfaceContainer },
    navCardOff: { backgroundColor: colors.surfaceContainerLow },
    navCircle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    navLabel: { fontSize: fontSize.sm },
    commentsBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: spacing.sm,
        marginTop: spacing.lg,
        paddingVertical: spacing.md,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
    },
    commentsBtnText: { fontFamily: 'Inter_700Bold', fontSize: fontSize.md, color: colors.primary },
    fabWrap: { position: 'absolute', alignItems: 'flex-end' },
    fab: {
        width: 56,
        height: 56,
        borderRadius: 28,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.primary,
        elevation: 6,
        shadowColor: '#000',
        shadowOpacity: 0.25,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 },
    },
    fabMenu: {
        marginBottom: spacing.md,
        minWidth: 200,
        padding: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
        elevation: 8,
        shadowColor: '#000',
        shadowOpacity: 0.2,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
    },
    fabSection: { marginBottom: spacing.sm, paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant },
    fabItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: 10 },
    fabItemText: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    fabItemRight: { marginLeft: 'auto', fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainer,
        marginBottom: spacing.sm,
    },
    searchInput: { flex: 1, paddingVertical: 8, fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurface },
    searchCount: {
        marginTop: spacing.sm,
        paddingTop: spacing.sm,
        borderTopWidth: 1,
        borderTopColor: colors.outlineVariant,
        textAlign: 'center',
        fontFamily: 'Inter_400Regular',
        fontSize: fontSize.xs,
        color: colors.onSurfaceVariant,
    },
    listEmpty: { padding: spacing.lg, textAlign: 'center', fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
    stepBtn: { width: 48, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceContainerHigh },
    chipRow: { flexDirection: 'row', gap: spacing.sm },
    chip: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 9,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainerHigh,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurface },
    toggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.md,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        backgroundColor: colors.surfaceContainerLow,
        marginBottom: spacing.sm,
    },
    toggleRowOn: { borderColor: colors.primary },
    toggleText: { flexShrink: 1, fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurface },
    toggleState: { fontFamily: 'Inter_700Bold', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    resetText: { marginTop: spacing.sm, textAlign: 'center', paddingVertical: spacing.sm, fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.primary },
    sheetBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    sheet: {
        backgroundColor: colors.surfaceContainerLowest,
        borderTopLeftRadius: radius.xl,
        borderTopRightRadius: radius.xl,
        padding: spacing.xl,
        gap: spacing.sm,
    },
    sheetTitle: {
        fontSize: fontSize.lg,
        fontFamily: 'BeVietnamPro_700Bold',
        color: colors.onSurface,
        marginBottom: spacing.sm,
    },
    sheetLabel: {
        fontSize: fontSize.xs,
        letterSpacing: 0.5,
        color: colors.onSurfaceVariant,
        marginTop: spacing.md,
        fontFamily: 'Inter_500Medium',
    },
    fontRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: spacing.md,
    },
    fontBtn: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: spacing.md,
        backgroundColor: colors.surfaceContainerLow,
        borderRadius: radius.md,
    },
    fontBtnSmall: { fontSize: 14, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
    fontBtnLarge: { fontSize: 24, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
    fontValue: { fontSize: fontSize.lg, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface, flex: 1, textAlign: 'center' },
    themeRow: { flexDirection: 'row', gap: spacing.md },
    themeSwatch: {
        flex: 1,
        height: 56,
        borderRadius: radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: colors.outlineVariant,
    },
    themeSwatchActive: { borderColor: colors.primary },
    sheetClose: {
        marginTop: spacing.lg,
        backgroundColor: colors.primary,
        paddingVertical: spacing.md,
        borderRadius: radius.pill,
        alignItems: 'center',
    },
    sheetCloseText: { color: colors.onPrimary, fontFamily: 'Inter_700Bold', fontSize: fontSize.md },
});
