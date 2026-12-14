import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { setAudioModeAsync, useAudioPlayer, type AudioPlayer } from 'expo-audio';
import { StatisticsApi } from '@/lib/api/statistics.service';

/**
 * Trình phát audio chương DÙNG CHUNG cho cả app (một instance duy nhất).
 *
 * Vì sao không để mỗi màn đọc tự tạo player: khi nghe hết chương lúc app đang
 * ở nền (tắt màn hình / mở app khác), màn đọc phải chuyển sang chương sau.
 * Nếu player gắn với màn đọc thì lúc chuyển sẽ huỷ player cũ, tải chương mới
 * rồi mới tạo player mới — khoảng lặng đó đủ để iOS treo app và Android
 * (không có foreground service) giết tiến trình. Ở đây player sống ở gốc app,
 * hết chương thì `replace()` sang audio chương sau NGAY trong sự kiện kết thúc
 * (URL đã biết trước từ danh sách chương), màn đọc chỉ đi theo sau.
 *
 * expo-audio ≥ 1.1: `setActiveForLockScreen` hiện điều khiển trên màn hình khoá
 * và chạy foreground service "mediaPlayback" trên Android → hệ điều hành không
 * giết app khi đang phát nền.
 */

export interface ListenTrack {
    chapterId: string;
    storySlug: string;
    chapterSlug: string;
    url: string;
    kind: 'author' | 'ai';
    title: string;
    artist?: string;
    artwork?: string | null;
}

/** Sự kiện "đã tự sang chương sau" để màn đọc điều hướng theo. */
export interface AutoAdvance {
    from: ListenTrack;
    to: ListenTrack;
    at: number;
}

interface ListenContextValue {
    player: AudioPlayer;
    track: ListenTrack | null;
    /** Nạp audio của một chương (bỏ qua nếu đang là chương đó). */
    load: (t: ListenTrack, autoPlay?: boolean) => void;
    /** Chương phát tiếp khi hết chương `forChapterId` (null = dừng / để màn đọc xử lý). */
    setNext: (forChapterId: string, t: ListenTrack | null) => void;
    /** Dừng hẳn và gỡ điều khiển màn hình khoá. */
    stop: () => void;
    rate: number;
    setRate: (r: number) => void;
    /** Cho phép phát khi app xuống nền. */
    setBackground: (on: boolean) => void;
    /** Màn đọc đang mở giữ player; nhả ra → dừng nếu không màn đọc nào giữ lại. */
    claim: () => () => void;
    /** Hết chương mà không có chương sau phát được (màn đọc tự xử lý). */
    onEnded: (cb: (t: ListenTrack) => void) => () => void;
    lastAdvance: AutoAdvance | null;
}

const ListenContext = createContext<ListenContextValue | null>(null);

/** Khoảng chờ trước khi dừng hẳn khi rời màn đọc (đủ cho navigation.replace gắn màn mới). */
const RELEASE_GRACE_MS = 1500;

export function ListenProvider({ children }: { children: React.ReactNode }) {
    const player = useAudioPlayer(null, { updateInterval: 500 });
    const [track, setTrack] = useState<ListenTrack | null>(null);
    const [lastAdvance, setLastAdvance] = useState<AutoAdvance | null>(null);
    const trackRef = useRef<ListenTrack | null>(null);
    const nextRef = useRef<{ forChapterId: string; track: ListenTrack } | null>(null);
    const [rate, setRateState] = useState(1);
    const rateRef = useRef(1);
    const claims = useRef(0);
    const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const endedFor = useRef<string | null>(null);
    const countedFor = useRef<string | null>(null);
    const endedListeners = useRef(new Set<(t: ListenTrack) => void>());
    const background = useRef<boolean | null>(null);

    const setBackground = useCallback((on: boolean) => {
        if (background.current === on) return;
        background.current = on;
        setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: on, interruptionMode: 'doNotMix' }).catch((err) => {
            // Không ghi nhận cờ → lần gọi sau (đổi chương / mở lại màn đọc) thử lại.
            if (background.current === on) background.current = null;
            console.warn('[listen] setAudioModeAsync thất bại', err);
        });
        const t = trackRef.current;
        if (!on) {
            try { player.clearLockScreenControls(); } catch { /* bỏ qua */ }
        } else if (t && player.playing) {
            try {
                player.setActiveForLockScreen(
                    true,
                    { title: t.title, artist: t.artist, albumTitle: 'YÊU', artworkUrl: t.artwork || undefined },
                    { showSeekForward: true, showSeekBackward: true },
                );
            } catch { /* bỏ qua */ }
        }
    }, [player]);

    const showOnLockScreen = useCallback(
        (t: ListenTrack) => {
            // Tắt "nghe nền" thì app xuống nền là audio dừng — không cần
            // thông báo/foreground service.
            if (!background.current) return;
            try {
                player.setActiveForLockScreen(
                    true,
                    { title: t.title, artist: t.artist, albumTitle: 'YÊU', artworkUrl: t.artwork || undefined },
                    { showSeekForward: true, showSeekBackward: true },
                );
            } catch { /* nền tảng không hỗ trợ */ }
        },
        [player],
    );

    const load = useCallback(
        (t: ListenTrack, autoPlay?: boolean) => {
            const cur = trackRef.current;
            // Cùng chương mà đang phát thì giữ nguyên (URL đọc lại từ API có thể
            // khác chút): tránh phát lại từ đầu sau khi đã tự chuyển chương.
            const keep = !!cur && cur.chapterId === t.chapterId && (cur.url === t.url || player.playing);
            if (!keep) {
                trackRef.current = t;
                endedFor.current = null;
                countedFor.current = null;
                player.replace({ uri: t.url });
                setTrack(t);
            }
            try { player.setPlaybackRate(rateRef.current); } catch { /* chưa nạp */ }
            // Chỉ giữ màn hình khoá khi thật sự phát (tránh thông báo "đang phát" lúc chỉ mở chương).
            if (autoPlay) {
                // Nghe lại chương đã hết → lần kết thúc sau vẫn phải xử lý (tự sang chương / onEnded).
                endedFor.current = null;
                showOnLockScreen(t);
                try { player.play(); } catch { /* chưa nạp xong */ }
            }
        },
        [player, showOnLockScreen],
    );

    const setNext = useCallback((forChapterId: string, t: ListenTrack | null) => {
        nextRef.current = t ? { forChapterId, track: t } : null;
    }, []);

    const setRate = useCallback(
        (r: number) => {
            rateRef.current = r;
            setRateState(r);
            try { player.setPlaybackRate(r); } catch { /* chưa nạp */ }
        },
        [player],
    );

    const stop = useCallback(() => {
        try { player.pause(); } catch { /* đã huỷ */ }
        try { player.clearLockScreenControls(); } catch { /* bỏ qua */ }
        trackRef.current = null;
        nextRef.current = null;
        setTrack(null);
    }, [player]);

    const claim = useCallback(
        () => {
            claims.current += 1;
            if (releaseTimer.current) {
                clearTimeout(releaseTimer.current);
                releaseTimer.current = null;
            }
            let released = false;
            return () => {
                if (released) return;
                released = true;
                claims.current -= 1;
                if (claims.current > 0) return;
                if (releaseTimer.current) clearTimeout(releaseTimer.current);
                releaseTimer.current = setTimeout(() => {
                    releaseTimer.current = null;
                    if (claims.current <= 0) stop();
                }, RELEASE_GRACE_MS);
            };
        },
        [stop],
    );

    const onEnded = useCallback((cb: (t: ListenTrack) => void) => {
        endedListeners.current.add(cb);
        return () => {
            endedListeners.current.delete(cb);
        };
    }, []);

    // Nghe trực tiếp sự kiện của player (không qua render) để chuyển chương
    // ngay cả khi màn đọc chưa kịp render lại lúc app ở nền.
    useEffect(() => {
        const sub = player.addListener('playbackStatusUpdate', (st) => {
            const cur = trackRef.current;
            if (!cur) return;
            if (st.playing && countedFor.current !== cur.chapterId) {
                countedFor.current = cur.chapterId;
                StatisticsApi.recordListen(cur.chapterId, cur.kind);
                showOnLockScreen(cur);
            }
            if (!st.didJustFinish || endedFor.current === cur.chapterId) return;
            endedFor.current = cur.chapterId;
            const next = nextRef.current?.forChapterId === cur.chapterId ? nextRef.current.track : null;
            if (next && next.chapterId !== cur.chapterId) {
                nextRef.current = null;
                load(next, true);
                setLastAdvance({ from: cur, to: next, at: Date.now() });
                return;
            }
            endedListeners.current.forEach((cb) => cb(cur));
        });
        return () => sub.remove();
    }, [player, load, showOnLockScreen]);

    const value = useMemo<ListenContextValue>(
        () => ({ player, track, load, setNext, stop, rate, setRate, setBackground, claim, onEnded, lastAdvance }),
        [player, track, load, setNext, stop, rate, setRate, setBackground, claim, onEnded, lastAdvance],
    );
    return <ListenContext.Provider value={value}>{children}</ListenContext.Provider>;
}

export function useListen(): ListenContextValue {
    const ctx = useContext(ListenContext);
    if (!ctx) throw new Error('useListen phải nằm trong ListenProvider');
    return ctx;
}
