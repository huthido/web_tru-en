'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Headphones, Loader2, Pause, Play, Sparkles, Square } from 'lucide-react';
import { chaptersService, type TtsAudioStatus } from '@/lib/api/chapters.service';
import { statisticsService } from '@/lib/api/statistics.service';
import { stripTtsEmotionTags } from '@/utils/tts-emotion';
import { disposeAudio, handOffAudio, isHandedOff, takeHandedOffAudio } from '@/lib/audio-handoff';

interface ChapterAudioPlayerProps {
    /** URL file audio tác giả tải lên; null/undefined = dùng text-to-speech. */
    audioUrl?: string | null;
    /** Nội dung chương (HTML) — nguồn cho text-to-speech. */
    content: string;
    /** Ngôn ngữ của truyện (BCP-47, vd 'vi-VN') — lọc danh sách giọng theo
     *  ngôn ngữ này. null/undefined = không lọc. Xem countryToTtsLang(). */
    preferredLang?: string | null;
    /** Id chương — cần cho tính năng giọng đọc AI (yêu cầu sinh + poll). */
    chapterId?: string;
    /** URL audio AI (VieNeu-TTS) server đã sinh sẵn. */
    ttsAudioUrl?: string | null;
    /** Trạng thái job sinh audio AI lúc load trang. */
    ttsAudioStatus?: TtsAudioStatus | null;
    /** Tên giọng đọc AI đã dùng để sinh audio. */
    ttsVoiceName?: string | null;
    /** User là TÁC GIẢ truyện/admin + chương miễn phí không khoá → hiện nút
     *  "Tạo giọng đọc AI". Độc giả thường không có nút này (audio dùng chung,
     *  quyền tạo thuộc chủ truyện). */
    canRequestTts?: boolean;
    /** User là tác giả truyện/admin → được sinh LẠI audio AI (đổi giọng). */
    canRegenerateTts?: boolean;
    /** Admin bật cho phép tải xuống audio (Settings.chapterAudioDownloadEnabled).
     *  false = ẩn nút download của player (chặn mềm). */
    allowDownload?: boolean;
    /** Tự phát ngay khi mount (vào chương do "tự chuyển chương" khi nghe). */
    autoPlay?: boolean;
    /** Có chương sau không — bật tuỳ chọn tự chuyển chương. */
    hasNext?: boolean;
    /** Gọi khi nghe hết chương (và người dùng bật tự chuyển) hoặc bấm "bài sau"
     *  trên màn hình khoá/tai nghe. */
    onRequestNext?: () => void;
    /** Bấm "bài trước" trên màn hình khoá/tai nghe. */
    onRequestPrev?: () => void;
    /** Thông tin hiện trên màn hình khoá (Media Session). */
    mediaMeta?: { title: string; artist?: string; artwork?: string | null };
    /**
     * Audio của chương sau (đã biết từ danh sách chương, không khoá). Có thì
     * khi nghe hết chương, CHÍNH thẻ <audio> đang phát đổi sang audio này và
     * được chuyển giao cho trang chương sau — phát tiếp được cả khi tắt màn
     * hình (iOS chặn play() của thẻ mới không có thao tác người dùng).
     */
    nextAudio?: { chapterId: string; url: string };
}

// --- Tiện ích nghe: tốc độ file audio, hẹn giờ tắt, tự chuyển chương ---
const FILE_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const RATE_KEY = 'yeu-audio-rate';
const AUTONEXT_KEY = 'yeu-audio-autonext';
/** sessionStorage: hẹn giờ phải sống qua các lần tự chuyển chương. */
const SLEEP_KEY = 'yeu-audio-sleep';
const SLEEP_OPTIONS = [15, 30, 45, 60];
const COLLAPSE_KEY = 'yeu-audio-collapsed';

type SleepState = { kind: 'time'; until: number } | { kind: 'end' } | null;

function readSleep(): SleepState {
    try {
        const raw = sessionStorage.getItem(SLEEP_KEY);
        if (!raw) return null;
        const s = JSON.parse(raw);
        if (s?.kind === 'time' && Number(s.until) > Date.now()) return { kind: 'time', until: Number(s.until) };
        if (s?.kind === 'end') return { kind: 'end' };
    } catch { /* bị chặn storage */ }
    return null;
}

function writeSleep(s: SleepState) {
    try {
        if (s) sessionStorage.setItem(SLEEP_KEY, JSON.stringify(s));
        else sessionStorage.removeItem(SLEEP_KEY);
    } catch { /* bị chặn storage */ }
}

interface ListenExtrasProps {
    showRate: boolean;
    rate: number;
    onRate: (r: number) => void;
    sleep: SleepState;
    onSleep: (s: SleepState) => void;
    showAutoNext: boolean;
    autoNext: boolean;
    onAutoNext: (v: boolean) => void;
}

/** Hàng tuỳ chọn dưới trình phát: tốc độ · hẹn giờ · tự chuyển chương. */
function ListenExtras({ showRate, rate, onRate, sleep, onSleep, showAutoNext, autoNext, onAutoNext }: ListenExtrasProps) {
    // Đếm ngược hiển thị (cập nhật mỗi 15s là đủ, đơn vị phút).
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (sleep?.kind !== 'time') return;
        const t = setInterval(() => setNow(Date.now()), 15000);
        return () => clearInterval(t);
    }, [sleep]);

    const sleepValue = !sleep ? '' : sleep.kind === 'end' ? 'end' : 'time';
    const minutesLeft = sleep?.kind === 'time' ? Math.max(1, Math.ceil((sleep.until - now) / 60000)) : 0;
    const selectCls = 'px-2 py-1.5 text-sm border border-outline-variant rounded-lg bg-surface-container text-on-surface';

    return (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            {showRate && (
                <select value={rate} onChange={(e) => onRate(Number(e.target.value))} className={selectCls} aria-label="Tốc độ nghe">
                    {FILE_RATES.map((r) => (
                        <option key={r} value={r}>{r}x</option>
                    ))}
                </select>
            )}
            <select
                value={sleepValue}
                onChange={(e) => {
                    const v = e.target.value;
                    if (!v) onSleep(null);
                    else if (v === 'end') onSleep({ kind: 'end' });
                    else if (v !== 'time') onSleep({ kind: 'time', until: Date.now() + Number(v) * 60000 });
                }}
                className={selectCls}
                aria-label="Hẹn giờ tắt"
            >
                <option value="">Hẹn giờ tắt</option>
                {sleep?.kind === 'time' && <option value="time">Tắt sau {minutesLeft} phút</option>}
                {SLEEP_OPTIONS.map((m) => (
                    <option key={m} value={m}>{m} phút</option>
                ))}
                <option value="end">Hết chương này</option>
            </select>
            {showAutoNext && (
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-on-surface-variant">
                    <input
                        type="checkbox"
                        checked={autoNext}
                        onChange={(e) => onAutoNext(e.target.checked)}
                        className="w-4 h-4 accent-primary"
                    />
                    Tự nghe chương sau
                </label>
            )}
        </div>
    );
}

/**
 * Map `Story.country` → ngôn ngữ giọng TTS. Truyện không có field language
 * riêng nên dùng country làm tín hiệu; truyện dịch vẫn chọn lại được giọng
 * khác qua nút "Hiện tất cả giọng".
 */
const COUNTRY_TO_LANG: Record<string, string> = {
    VN: 'vi-VN',
    CN: 'zh-CN',
    KR: 'ko-KR',
    JP: 'ja-JP',
    US: 'en-US',
};

export function countryToTtsLang(country?: string | null): string | null {
    if (!country) return null;
    return COUNTRY_TO_LANG[country.toUpperCase()] || null;
}

/** Bóc HTML thành text thuần cho TTS. */
function toPlainText(html: string): string {
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&quot;/gi, '"')
        .replace(/[ \t]+/g, ' ')
        .trim();
}

/**
 * Chia text thành đoạn ngắn (~250 ký tự, cắt theo câu) vì Chrome tự dừng
 * các utterance quá dài. Đọc lần lượt từng đoạn.
 */
function splitIntoChunks(text: string, maxLen = 250): string[] {
    // Không dùng regex lookbehind — iOS 12 Safari sẽ lỗi cú pháp lúc parse.
    const sentences = (text.match(/[^.!?…。\n]+[.!?…。]*\s*/g) || [text])
        .map((s) => s.trim())
        .filter(Boolean);
    const chunks: string[] = [];
    let current = '';
    for (const sentence of sentences) {
        if (current && current.length + sentence.length + 1 > maxLen) {
            chunks.push(current);
            current = sentence;
        } else {
            current = current ? `${current} ${sentence}` : sentence;
        }
        // Câu đơn lẻ quá dài: cắt cứng theo maxLen
        while (current.length > maxLen) {
            chunks.push(current.slice(0, maxLen));
            current = current.slice(maxLen);
        }
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
}

type TtsState = 'idle' | 'playing' | 'paused';

const TTS_RATES = [0.75, 1, 1.25, 1.5];
const TTS_VOICE_STORAGE_KEY = 'yeu-tts-voice';

/** So khớp giọng với ngôn ngữ theo mã 2 chữ đầu ('vi-VN' khớp 'vi'). */
function matchesLang(v: SpeechSynthesisVoice, lang: string): boolean {
    return !!v.lang && v.lang.toLowerCase().slice(0, 2) === lang.toLowerCase().slice(0, 2);
}

function isVietnameseVoice(v: SpeechSynthesisVoice): boolean {
    return matchesLang(v, 'vi');
}

/** Rút gọn tên giọng cho dropdown (bỏ prefix hãng + suffix ngôn ngữ dài). */
function voiceLabel(v: SpeechSynthesisVoice): string {
    const name = v.name
        .replace(/^(Microsoft|Google|Apple)\s+/i, '')
        .replace(/\s+-\s+.*$/, '');
    return `${name} (${v.lang})`;
}

interface HostedAudioProps {
    src: string;
    chapterId?: string;
    audioRef: React.MutableRefObject<HTMLAudioElement | null>;
    allowDownload?: boolean;
    onPlay: () => void;
    onEnded: () => void;
    onLoadedMetadata: () => void;
    /** Nhận thẻ đang phát từ chương trước (không có sự kiện play). */
    onAdopted: () => void;
}

/**
 * Thẻ <audio controls> do JS tạo (không qua JSX) để có thể nhận lại thẻ đang
 * phát được chuyển giao từ trang chương trước — xem lib/audio-handoff.ts.
 */
function HostedAudio({ src, chapterId, audioRef, allowDownload, onPlay, onEnded, onLoadedMetadata, onAdopted }: HostedAudioProps) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const elRef = useRef<HTMLAudioElement | null>(null);
    const adoptedRef = useRef(false);
    const disposeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const handlers = useRef({ onPlay, onEnded, onLoadedMetadata, onAdopted });
    handlers.current = { onPlay, onEnded, onLoadedMetadata, onAdopted };

    useLayoutEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        // StrictMode chạy cleanup rồi mount lại: huỷ lệnh dọn đã hẹn, giữ thẻ cũ.
        if (disposeTimer.current) {
            clearTimeout(disposeTimer.current);
            disposeTimer.current = null;
        }
        let el = elRef.current;
        let adopted = false;
        if (!el) {
            el = takeHandedOffAudio(chapterId);
            adopted = !!el;
            if (!el) {
                el = document.createElement('audio');
                el.preload = 'metadata';
                el.src = src;
            }
            el.controls = true;
            el.className = 'w-full';
            elRef.current = el;
            adoptedRef.current = adopted;
        }
        host.appendChild(el);
        audioRef.current = el;

        const play = () => handlers.current.onPlay();
        const ended = () => handlers.current.onEnded();
        const meta = () => handlers.current.onLoadedMetadata();
        el.addEventListener('play', play);
        el.addEventListener('ended', ended);
        el.addEventListener('loadedmetadata', meta);
        if (adopted) handlers.current.onAdopted();

        const thisEl = el;
        return () => {
            thisEl.removeEventListener('play', play);
            thisEl.removeEventListener('ended', ended);
            thisEl.removeEventListener('loadedmetadata', meta);
            if (audioRef.current === thisEl) audioRef.current = null;
            // Đã chuyển giao cho chương sau → để nguyên cho trang mới nhận.
            if (isHandedOff(thisEl)) {
                elRef.current = null;
                return;
            }
            disposeTimer.current = setTimeout(() => {
                disposeTimer.current = null;
                if (elRef.current === thisEl) elRef.current = null;
                disposeAudio(thisEl);
            }, 0);
        };
        // Chỉ chạy khi mount: đổi src xử lý ở effect dưới.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const el = elRef.current;
        if (!el) return;
        // Thẻ nhận từ chương trước đang phát đúng audio chương này — không nạp lại.
        if (adoptedRef.current) {
            adoptedRef.current = false;
            return;
        }
        if (el.getAttribute('src') !== src) el.src = src;
    }, [src]);

    // Chặn mềm tải xuống khi admin chưa bật.
    useEffect(() => {
        const el = elRef.current;
        if (!el) return;
        if (allowDownload) {
            el.removeAttribute('controlslist');
            return;
        }
        el.setAttribute('controlslist', 'nodownload');
        const block = (e: Event) => e.preventDefault();
        el.addEventListener('contextmenu', block);
        return () => el.removeEventListener('contextmenu', block);
    }, [allowDownload]);

    return <div ref={hostRef} className="flex-1 min-w-0" />;
}

/**
 * Khối "Nghe chương này" trên trang đọc:
 * - Tác giả có tải audio → phát file đó bằng <audio>.
 * - Không có audio → đọc nội dung chương bằng Web Speech API (giọng vi-VN
 *   nếu thiết bị có). Trình duyệt không hỗ trợ TTS thì ẩn hẳn khối này.
 *
 * Sử dụng forwardRef để component cha có thể truy cập audio element
 * (dùng cho auto-scroll sync).
 */
/** Handle type exposed via ref — có getElement() để tránh stale closure. */
export interface ChapterAudioPlayerHandle {
    getElement: () => HTMLAudioElement | null;
    /** Lấy vị trí hiện tại (ms) — dùng cho Web Speech API (không có timeupdate). */
    getPositionMs?: () => number;
    /** true khi audio đang phát (dùng cho Web Speech polling). */
    isPlaying?: boolean;
    /** Tổng thời lượng ước tính (ms) — dùng cho Web Speech API. */
    totalDurationMs?: number;
}

const ChapterAudioPlayerInner = forwardRef<ChapterAudioPlayerHandle, ChapterAudioPlayerProps>(
function ChapterAudioPlayerInner(props, ref) {
    const {
        audioUrl,
        content,
        preferredLang,
        chapterId,
        ttsAudioUrl,
        ttsAudioStatus,
        ttsVoiceName,
        canRequestTts,
        canRegenerateTts,
        allowDownload,
        autoPlay,
        hasNext,
        onRequestNext,
        onRequestPrev,
        mediaMeta,
        nextAudio,
    } = props;
    const [ttsSupported, setTtsSupported] = useState(false);
    // Giọng đọc AI (VieNeu-TTS) — sinh trên server, cache theo chương.
    const [aiUrl, setAiUrl] = useState<string | null>(ttsAudioUrl ?? null);
    const [aiStatus, setAiStatus] = useState<TtsAudioStatus | null>(ttsAudioStatus ?? null);
    const [aiRequesting, setAiRequesting] = useState(false);
    const [aiError, setAiError] = useState('');
    const [ttsState, setTtsState] = useState<TtsState>('idle');
    const [rate, setRate] = useState(1);
    const [progress, setProgress] = useState(0); // 0-100 theo số đoạn đã đọc
    const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [voiceURI, setVoiceURI] = useState('');
    // Tắt lọc theo ngôn ngữ truyện (truyện dịch muốn nghe giọng Việt...)
    const [showAllVoices, setShowAllVoices] = useState(false);

    const chunksRef = useRef<string[]>([]);
    const chunkIndexRef = useRef(0);
    const stoppedRef = useRef(false);
    const authorAudioRef = useRef<HTMLAudioElement | null>(null);
    const aiAudioRef = useRef<HTMLAudioElement | null>(null);

    // Web Speech API: theo dõi chunk hiện tại + ước tính vị trí (ms).
    const totalTextLengthRef = useRef(0);
    const chunkTextLengthsRef = useRef<number[]>([]);
    const WEB_SPEECH_WPM = 150; // từ/phút — tốc độ đọc trung bình tiếng Việt
    const WEB_SPEECH_CHARS_PER_MS = (WEB_SPEECH_WPM * 5) / 60000; // ~12.5 chars/ms

    // Expose audio element + Web Speech position cho component cha.
    useImperativeHandle(ref, () => ({
        getElement: () => aiAudioRef.current || authorAudioRef.current,
        getPositionMs: ttsState !== 'idle' ? () => {
            const chunks = chunksRef.current;
            const chunkIdx = chunkIndexRef.current;
            if (chunks.length === 0) return 0;

            // Tính tổng duration ước tính dựa trên tổng ký tự
            const totalMs = totalTextLengthRef.current / WEB_SPEECH_CHARS_PER_MS;

            // Tính thời gian đã qua = tổng duration các chunk đã đọc xong
            let elapsedMs = 0;
            for (let i = 0; i < chunkIdx && i < chunks.length; i++) {
                elapsedMs += (chunkTextLengthsRef.current[i] || chunks[i].length) / WEB_SPEECH_CHARS_PER_MS;
            }

            // Thêm ước tính phần trăm chunk hiện tại (dựa trên progress)
            const chunkProgress = progress / 100;
            const currentChunkMs = (chunkTextLengthsRef.current[chunkIdx] || chunks[chunkIdx]?.length || 0) / WEB_SPEECH_CHARS_PER_MS;
            elapsedMs += currentChunkMs * chunkProgress;

            return Math.min(elapsedMs, totalMs);
        } : undefined,
        isPlaying: ttsState === 'playing',
        totalDurationMs: totalTextLengthRef.current > 0
            ? totalTextLengthRef.current / WEB_SPEECH_CHARS_PER_MS
            : undefined,
    }));
    // Ghi lượt nghe MỖI LẦN bấm nút nghe (bấm play / Nghe). Debounce ngắn để
    // gộp các sự kiện trùng của cùng 1 lần bấm (vd play bắn 2 lần).
    const lastListenAtRef = useRef(0);
    const trackListen = useCallback((source: string) => {
        if (!chapterId) return;
        const now = Date.now();
        if (now - lastListenAtRef.current < 800) return;
        lastListenAtRef.current = now;
        statisticsService.recordChapterListen(chapterId, source);
    }, [chapterId]);
    const rateRef = useRef(1);
    rateRef.current = rate;
    const voiceURIRef = useRef('');
    voiceURIRef.current = voiceURI;

    // --- Tốc độ file audio, hẹn giờ, tự chuyển chương ---
    const [fileRate, setFileRate] = useState(1);
    const [autoNext, setAutoNext] = useState(true);
    const [sleep, setSleepState] = useState<SleepState>(null);
    const [autoplayBlocked, setAutoplayBlocked] = useState(false);

    useEffect(() => {
        try {
            const r = Number(localStorage.getItem(RATE_KEY));
            if (FILE_RATES.indexOf(r) !== -1) setFileRate(r);
            if (localStorage.getItem(AUTONEXT_KEY) === '0') setAutoNext(false);
        } catch { /* private mode */ }
        setSleepState(readSleep());
    }, []);

    // Thu gọn: ẩn các tuỳ chọn phụ (giọng, tốc độ, hẹn giờ...). Mặc định thu gọn
    // trên điện thoại; lựa chọn của người dùng được nhớ lại. Chỉ ẩn bằng CSS để
    // audio đang phát không bị ngắt.
    const [collapsed, setCollapsed] = useState(false);
    useEffect(() => {
        try {
            const saved = localStorage.getItem(COLLAPSE_KEY);
            if (saved === '1' || saved === '0') { setCollapsed(saved === '1'); return; }
        } catch { /* private mode */ }
        setCollapsed(window.innerWidth < 768);
    }, []);
    const toggleCollapsed = useCallback(() => {
        setCollapsed((c) => {
            try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* private mode */ }
            return !c;
        });
    }, []);
    const collapseBtn = (
        <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Hiện tuỳ chọn nghe' : 'Ẩn tuỳ chọn nghe'}
            className="ml-auto shrink-0 p-1.5 rounded-full text-on-surface-variant hover:bg-surface-container-high transition-colors"
        >
            <ChevronDown size={18} className={`transition-transform ${collapsed ? '' : 'rotate-180'}`} />
        </button>
    );

    const getFileAudio = useCallback(
        () => aiAudioRef.current || authorAudioRef.current,
        []
    );

    const changeFileRate = useCallback((r: number) => {
        setFileRate(r);
        try { localStorage.setItem(RATE_KEY, String(r)); } catch { /* private mode */ }
    }, []);

    const changeAutoNext = useCallback((v: boolean) => {
        setAutoNext(v);
        try { localStorage.setItem(AUTONEXT_KEY, v ? '1' : '0'); } catch { /* private mode */ }
    }, []);

    const setSleep = useCallback((s: SleepState) => {
        setSleepState(s);
        writeSleep(s);
    }, []);

    // Trình duyệt reset playbackRate khi nạp nguồn mới → áp lại mỗi lần.
    const applyFileRate = useCallback(() => {
        const el = getFileAudio();
        if (el) el.playbackRate = fileRate;
    }, [getFileAudio, fileRate]);
    useEffect(() => {
        applyFileRate();
    }, [applyFileRate, aiUrl, audioUrl]);

    // Refs cho các callback gọi từ sự kiện (tránh closure cũ).
    const autoNextRef = useRef(autoNext);
    autoNextRef.current = autoNext;
    const sleepRef = useRef<SleepState>(sleep);
    sleepRef.current = sleep;
    const hasNextRef = useRef(hasNext);
    hasNextRef.current = hasNext;
    const onRequestNextRef = useRef(onRequestNext);
    onRequestNextRef.current = onRequestNext;
    const onRequestPrevRef = useRef(onRequestPrev);
    onRequestPrevRef.current = onRequestPrev;
    const nextAudioRef = useRef(nextAudio);
    nextAudioRef.current = nextAudio;
    const fileRateRef = useRef(1);

    /** Nghe hết chương: dừng nếu hẹn "hết chương", không thì tự sang chương sau. */
    const handleNaturalEnd = useCallback(() => {
        if (sleepRef.current?.kind === 'end') {
            setSleep(null);
            return;
        }
        if (!autoNextRef.current || !hasNextRef.current) return;
        // Đang phát file audio và chương sau đã có audio: phát tiếp NGAY trên
        // chính thẻ này (vẫn trong sự kiện ended → iOS cho phép kể cả khi tắt
        // màn hình), rồi chuyển giao thẻ cho trang chương sau.
        const el = aiAudioRef.current || authorAudioRef.current;
        const na = nextAudioRef.current;
        if (el && na) {
            try {
                el.src = na.url;
                el.playbackRate = fileRateRef.current;
                const p = el.play();
                if (p && typeof p.catch === 'function') {
                    p.catch((err) => {
                        // Trang sau nhận thẻ đang dừng → onAdopted hiện "Bấm ▶".
                        console.warn('[audio] không tự phát được chương sau', err);
                    });
                }
                handOffAudio(el, na.chapterId);
            } catch { /* trình duyệt cũ: trang sau tự phát như trước */ }
        }
        onRequestNextRef.current?.();
    }, [setSleep]);
    const onNaturalEndRef = useRef(handleNaturalEnd);
    onNaturalEndRef.current = handleNaturalEnd;

    useEffect(() => {
        const supported =
            typeof window !== 'undefined' &&
            'speechSynthesis' in window &&
            typeof window.SpeechSynthesisUtterance !== 'undefined';
        setTtsSupported(supported);
        if (!supported) return;

        // Nạp danh sách giọng — Chrome trả rỗng lần đầu rồi bắn voiceschanged.
        // Sắp xếp: giọng khớp ngôn ngữ truyện → giọng Việt → còn lại theo tên.
        const loadVoices = () => {
            const list = window.speechSynthesis.getVoices();
            if (list.length === 0) return;
            const rank = (v: SpeechSynthesisVoice) =>
                preferredLang && matchesLang(v, preferredLang) ? 0 : isVietnameseVoice(v) ? 1 : 2;
            setVoices([...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)));
        };
        loadVoices();
        window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
        return () => {
            window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
        };
    }, [preferredLang]);

    // Danh sách giọng hiển thị: lọc theo ngôn ngữ truyện, trừ khi người dùng
    // bấm "Hiện tất cả giọng" hoặc thiết bị không có giọng nào khớp.
    const visibleVoices = useMemo(() => {
        if (!preferredLang || showAllVoices) return voices;
        const filtered = voices.filter((v) => matchesLang(v, preferredLang));
        return filtered.length > 0 ? filtered : voices;
    }, [voices, preferredLang, showAllVoices]);

    // Có giọng ngoài bộ lọc không → mới cần nút bật/tắt "tất cả giọng".
    const hasHiddenVoices =
        !!preferredLang &&
        voices.some((v) => !matchesLang(v, preferredLang)) &&
        voices.some((v) => matchesLang(v, preferredLang));

    // Giữ lựa chọn hợp lệ khi danh sách hiển thị đổi: ưu tiên giọng đã lưu
    // (nếu còn trong danh sách), không thì giọng đầu tiên.
    useEffect(() => {
        if (visibleVoices.length === 0) return;
        if (voiceURI && visibleVoices.some((v) => v.voiceURI === voiceURI)) return;
        let saved = '';
        try {
            saved = localStorage.getItem(TTS_VOICE_STORAGE_KEY) || '';
        } catch { /* private mode */ }
        const next =
            (saved && visibleVoices.find((v) => v.voiceURI === saved)) || visibleVoices[0];
        setVoiceURI(next.voiceURI);
        voiceURIRef.current = next.voiceURI;
    }, [visibleVoices, voiceURI]);

    const stopTts = useCallback(() => {
        stoppedRef.current = true;
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
        }
        chunkIndexRef.current = 0;
        setTtsState('idle');
        setProgress(0);
    }, []);

    // Đổi chương / rời trang → dừng đọc. Phải đặt cờ dừng TRƯỚC cancel():
    // trình duyệt bắn onend/onerror khi huỷ, nếu không chặn thì chuỗi đọc cũ
    // chạy tiếp (đọc chương cũ đè trang mới) rồi tự chuyển sang chương kế
    // của chương CŨ khi hết.
    useEffect(() => {
        return () => {
            stoppedRef.current = true;
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
            }
        };
    }, [content]);

    const pickVoice = useCallback((): SpeechSynthesisVoice | null => {
        const list = window.speechSynthesis.getVoices();
        return (
            list.find((v) => v.voiceURI === voiceURIRef.current) ||
            (preferredLang ? list.find((v) => matchesLang(v, preferredLang)) : undefined) ||
            list.find(isVietnameseVoice) ||
            null
        );
    }, [preferredLang]);

    const speakFrom = useCallback((index: number) => {
        const chunks = chunksRef.current;
        if (index >= chunks.length) {
            stopTts();
            onNaturalEndRef.current();
            return;
        }
        chunkIndexRef.current = index;
        setProgress(Math.round((index / chunks.length) * 100));

        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        utterance.rate = rateRef.current;
        const voice = pickVoice();
        if (voice) {
            utterance.voice = voice;
            utterance.lang = voice.lang || preferredLang || 'vi-VN';
        } else {
            utterance.lang = preferredLang || 'vi-VN';
        }

        utterance.onend = () => {
            if (stoppedRef.current) return;
            speakFrom(index + 1);
        };
        utterance.onerror = () => {
            if (stoppedRef.current) return;
            // Lỗi 1 đoạn (voice bị ngắt...) → thử đoạn kế tiếp thay vì chết hẳn.
            speakFrom(index + 1);
        };

        window.speechSynthesis.speak(utterance);
    }, [pickVoice, stopTts]);

    const startTts = useCallback(() => {
        // Bỏ tag biểu cảm AI ([cười]...) — giọng thiết bị sẽ đọc thành lời.
        const text = stripTtsEmotionTags(toPlainText(content));
        if (!text) return;

        trackListen('webspeech');
        window.speechSynthesis.cancel();
        stoppedRef.current = false;
        const chunks = splitIntoChunks(text);
        chunksRef.current = chunks;

        // Lưu độ dài text cho Web Speech position tracking.
        totalTextLengthRef.current = text.length;
        chunkTextLengthsRef.current = chunks.map((c) => c.length);

        setTtsState('playing');

        // getVoices() có thể rỗng ở lần gọi đầu (Chrome nạp voice bất đồng bộ).
        if (window.speechSynthesis.getVoices().length === 0) {
            const onVoices = () => {
                window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
                if (!stoppedRef.current) speakFrom(0);
            };
            window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
            // Fallback nếu voiceschanged không bao giờ bắn
            setTimeout(() => {
                window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
                if (!stoppedRef.current && !window.speechSynthesis.speaking) speakFrom(0);
            }, 300);
        } else {
            speakFrom(0);
        }
    }, [content, speakFrom]);

    const pauseTts = useCallback(() => {
        window.speechSynthesis.pause();
        setTtsState('paused');
    }, []);

    const resumeTts = useCallback(() => {
        if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
        } else {
            // Utterance cũ đã bị huỷ (vd đổi giọng lúc tạm dừng) → đọc lại
            // đoạn hiện tại với cài đặt mới.
            stoppedRef.current = false;
            speakFrom(chunkIndexRef.current);
        }
        setTtsState('playing');
    }, [speakFrom]);

    /**
     * Áp giọng/tốc độ mới giữa chừng: utterance đang chạy không đổi được,
     * phải cancel rồi đọc lại đoạn hiện tại. cancel() kích hoạt onend/onerror
     * của utterance cũ — chặn chuỗi đọc tiếp bằng cờ stoppedRef.
     */
    const applySettingsChange = useCallback(() => {
        if (ttsState === 'playing') {
            window.speechSynthesis.cancel();
            stoppedRef.current = true;
            setTimeout(() => {
                stoppedRef.current = false;
                speakFrom(chunkIndexRef.current);
            }, 50);
        } else if (ttsState === 'paused') {
            // Huỷ utterance cũ; bấm "Tiếp tục" sẽ đọc lại đoạn này (resumeTts).
            window.speechSynthesis.cancel();
            stoppedRef.current = true;
        }
    }, [ttsState, speakFrom]);

    const changeRate = useCallback((newRate: number) => {
        setRate(newRate);
        rateRef.current = newRate;
        applySettingsChange();
    }, [applySettingsChange]);

    const changeVoice = useCallback((uri: string) => {
        setVoiceURI(uri);
        voiceURIRef.current = uri;
        try {
            localStorage.setItem(TTS_VOICE_STORAGE_KEY, uri);
        } catch { /* private mode */ }
        applySettingsChange();
    }, [applySettingsChange]);

    // Đang PENDING/PROCESSING → poll trạng thái mỗi 8s tới khi xong/lỗi.
    useEffect(() => {
        if (!chapterId || aiUrl) return;
        if (aiStatus !== 'PENDING' && aiStatus !== 'PROCESSING') return;
        let cancelled = false;
        const interval = setInterval(async () => {
            try {
                const res = await chaptersService.getTtsStatus(chapterId);
                if (cancelled) return;
                // Chỉ nhận url khi status READY — lúc sinh LẠI, url cũ vẫn còn
                // trong DB nhưng status là PENDING/PROCESSING.
                if (res.status === 'READY' && res.url) {
                    setAiUrl(res.url);
                    setAiStatus('READY');
                } else if (res.status && res.status !== aiStatus) {
                    setAiStatus(res.status);
                }
            } catch {
                /* mạng chập chờn — lần poll sau thử lại */
            }
        }, 8000);
        return () => {
            cancelled = true;
            clearInterval(interval);
        };
    }, [chapterId, aiStatus, aiUrl]);

    // Audio AI xuất hiện giữa lúc Web Speech đang đọc → dừng đọc (UI chuyển
    // sang player audio, không còn nút dừng của Web Speech).
    useEffect(() => {
        if (aiUrl && typeof window !== 'undefined' && 'speechSynthesis' in window) {
            window.speechSynthesis.cancel();
        }
    }, [aiUrl]);

    const requestAi = useCallback(async () => {
        if (!chapterId) return;
        setAiRequesting(true);
        setAiError('');
        try {
            const res = await chaptersService.requestTts(chapterId);
            // Sinh lại: status quay về PENDING dù url cũ vẫn còn → ẩn player
            // cũ, hiện tiến trình và poll tới khi có audio mới.
            if (res.status === 'PENDING' || res.status === 'PROCESSING') {
                setAiUrl(null);
                setAiStatus(res.status);
            } else if (res.url) {
                setAiUrl(res.url);
                setAiStatus('READY');
            } else {
                setAiStatus(res.status || 'PENDING');
            }
        } catch (err: any) {
            const status = err?.response?.status;
            const message = err?.response?.data?.error || err?.response?.data?.message;
            if (status === 401) {
                setAiError('Đăng nhập để tạo giọng đọc AI.');
            } else if (status === 503) {
                setAiError('Tính năng giọng đọc AI chưa được bật trên máy chủ.');
            } else {
                setAiError(
                    typeof message === 'string' && message
                        ? message
                        : 'Không tạo được giọng đọc AI, vui lòng thử lại sau.'
                );
            }
        } finally {
            setAiRequesting(false);
        }
    }, [chapterId]);

    // Hẹn giờ theo phút: tới giờ thì tạm dừng mọi nguồn đang phát.
    useEffect(() => {
        if (sleep?.kind !== 'time') return;
        const stopAll = () => {
            getFileAudio()?.pause();
            if (typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking) {
                window.speechSynthesis.pause();
                setTtsState('paused');
            }
            setSleep(null);
        };
        const ms = sleep.until - Date.now();
        if (ms <= 0) {
            stopAll();
            return;
        }
        const t = setTimeout(stopAll, ms);
        return () => clearTimeout(t);
    }, [sleep, getFileAudio, setSleep]);

    // Tự phát khi vào chương bằng "tự nghe chương sau". Trình duyệt chặn
    // (thường là iOS) thì hiện nhắc bấm ▶.
    const autoPlayDoneRef = useRef(false);
    useEffect(() => {
        if (!autoPlay || autoPlayDoneRef.current) return;
        const el = getFileAudio();
        if (el) {
            autoPlayDoneRef.current = true;
            el.playbackRate = fileRate;
            const p = el.play();
            if (p && typeof p.catch === 'function') p.catch(() => setAutoplayBlocked(true));
            return;
        }
        // Không có file audio: đọc bằng giọng thiết bị — trừ khi audio AI đang
        // được tạo (khi xong sẽ tự hiện player).
        const aiPending = aiStatus === 'PENDING' || aiStatus === 'PROCESSING';
        if (!audioUrl && !aiUrl && !aiPending && ttsSupported) {
            autoPlayDoneRef.current = true;
            startTts();
        }
    }, [autoPlay, getFileAudio, audioUrl, aiUrl, aiStatus, ttsSupported, fileRate, startTts]);

    // Media Session: tên chương + nút bài trước/sau trên màn hình khoá, tai nghe.
    // Boolean thay vì hàm: cha truyền arrow mới mỗi lần render → tránh đăng ký lại handler liên tục.
    const hasPrev = !!onRequestPrev;
    const metaTitle = mediaMeta?.title;
    const metaArtist = mediaMeta?.artist;
    const metaArtwork = mediaMeta?.artwork;
    useEffect(() => {
        if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
        const ms = navigator.mediaSession;
        try {
            if (metaTitle && typeof MediaMetadata !== 'undefined') {
                ms.metadata = new MediaMetadata({
                    title: metaTitle,
                    artist: metaArtist || '',
                    album: 'YÊU',
                    artwork: metaArtwork ? [{ src: metaArtwork, sizes: '512x512' }] : [],
                });
            }
        } catch { /* trình duyệt cũ */ }
        const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
            try { ms.setActionHandler(action, handler); } catch { /* action không hỗ trợ */ }
        };
        set('nexttrack', hasNext ? () => onRequestNextRef.current?.() : null);
        set('previoustrack', hasPrev ? () => onRequestPrevRef.current?.() : null);
        set('seekbackward', (d) => {
            const el = getFileAudio();
            if (el) el.currentTime = Math.max(0, el.currentTime - (d.seekOffset || 15));
        });
        set('seekforward', (d) => {
            const el = getFileAudio();
            if (el) el.currentTime = Math.min(el.duration || Infinity, el.currentTime + (d.seekOffset || 15));
        });
        return () => {
            set('nexttrack', null);
            set('previoustrack', null);
            set('seekbackward', null);
            set('seekforward', null);
        };
    }, [metaTitle, metaArtist, metaArtwork, hasNext, hasPrev, getFileAudio]);

    // Thu gọn: bỏ nền/viền/đổ bóng, chỉ còn nút Nghe (hoặc thanh audio) + nút mở rộng.
    const containerCls = collapsed
        ? 'mb-2 sticky top-[72px] md:top-[80px] z-30'
        : 'mb-4 p-3 md:p-4 bg-surface-container rounded-lg shadow-md sticky top-[72px] md:top-[80px] z-30';
    const extras = (fileMode: boolean) => collapsed ? null : (
        <ListenExtras
            showRate={fileMode}
            rate={fileRate}
            onRate={changeFileRate}
            sleep={sleep}
            onSleep={setSleep}
            showAutoNext={!!hasNext && !!onRequestNext}
            autoNext={autoNext}
            onAutoNext={changeAutoNext}
        />
    );
    // Thanh audio + nút thu gọn/mở rộng chung một dòng (không tốn dòng riêng cho nút).
    const audioRow = (audio: React.ReactNode) => (
        <div className="flex items-center gap-1">
            {audio}
            {collapseBtn}
        </div>
    );
    const blockedHint = autoplayBlocked ? (
        <p className="mt-2 text-xs text-primary">Bấm ▶ để nghe tiếp chương này.</p>
    ) : null;
    fileRateRef.current = fileRate;
    const hostedAudio = (src: string, audioRef: React.MutableRefObject<HTMLAudioElement | null>, source: 'author' | 'ai') => (
        <HostedAudio
            src={src}
            chapterId={chapterId}
            audioRef={audioRef}
            allowDownload={allowDownload}
            onPlay={() => { setAutoplayBlocked(false); trackListen(source); }}
            onEnded={handleNaturalEnd}
            onLoadedMetadata={applyFileRate}
            onAdopted={() => {
                const el = audioRef.current;
                const playing = !!el && !el.paused;
                // Thẻ nhận lại đang dừng = play() ở chương trước bị chặn → nhắc bấm ▶.
                setAutoplayBlocked(!playing);
                // Phát được sau đó (người dùng bấm ▶) thì sự kiện play tự xoá lời nhắc.
                if (playing) trackListen(source);
            }}
        />
    );

    // --- Trường hợp 1: có file audio của tác giả ---
    if (audioUrl) {
        return (
            <div className={containerCls}>
                {!collapsed && (
                    <div className="flex items-center gap-2 mb-2 text-sm font-medium text-on-surface">
                        <Headphones size={18} className="text-primary" />
                        <span>Nghe chương này</span>
                        <span className="text-xs font-normal text-on-surface-variant hidden sm:inline">(audio do tác giả tải lên)</span>
                    </div>
                )}
                {audioRow(hostedAudio(audioUrl, authorAudioRef, 'author'))}
                {blockedHint}
                {extras(true)}
            </div>
        );
    }

    // --- Trường hợp 2: audio AI (VieNeu-TTS) đã sinh xong ---
    if (aiUrl) {
        return (
            <div className={containerCls}>
                {!collapsed && (
                <div className="flex flex-wrap items-center gap-2 mb-2 text-sm font-medium text-on-surface">
                    <Headphones size={18} className="text-primary" />
                    <span>Nghe chương này</span>
                    <span className="text-xs font-normal text-on-surface-variant hidden sm:inline">(giọng đọc AI)</span>
                    {/* Tác giả/admin: sinh lại audio sau khi đổi giọng đọc AI. */}
                    {canRegenerateTts && chapterId && (
                        <button
                            type="button"
                            onClick={requestAi}
                            disabled={aiRequesting}
                            title="Sinh lại audio bằng giọng đọc AI hiện tại của bạn"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-outline-variant text-primary hover:bg-surface-container-high transition-colors disabled:opacity-50"
                        >
                            {aiRequesting ? (
                                <Loader2 size={13} className="animate-spin" />
                            ) : (
                                <Sparkles size={13} />
                            )}
                            Tạo lại với giọng mới
                        </button>
                    )}
                </div>
                )}
                {audioRow(hostedAudio(aiUrl, aiAudioRef, 'ai'))}
                {blockedHint}
                {extras(true)}
                {aiError && <p className="mt-2 text-xs text-error">{aiError}</p>}
            </div>
        );
    }

    // --- Trường hợp 3: Web Speech API + khu giọng đọc AI ---
    // Nút tạo chỉ dành cho tác giả; độc giả vẫn thấy tiến trình khi đang sinh
    // (audio tự hiện khi xong nhờ poll).
    const showAiRequest = !!chapterId && !!canRequestTts;
    const aiInProgress = aiStatus === 'PENDING' || aiStatus === 'PROCESSING';
    const showAiSection = showAiRequest || (!!chapterId && aiInProgress);
    if (!ttsSupported && !showAiSection) return null;

    return (
        <div className={containerCls}>
            <div className="flex flex-wrap items-center gap-3">
                <div className={`${collapsed ? 'hidden ' : ''}flex items-center gap-2 text-sm font-medium text-on-surface`}>
                    <Headphones size={18} className="text-primary" />
                    <span>Nghe chương này</span>
                </div>

                {ttsSupported && (
                <div className="flex items-center gap-2 ml-auto">
                    {ttsState === 'idle' && (
                        <button
                            onClick={startTts}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-primary/90 text-on-primary rounded-full text-sm font-medium transition-colors"
                        >
                            <Play size={15} />
                            Nghe
                        </button>
                    )}
                    {ttsState === 'playing' && (
                        <button
                            onClick={pauseTts}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-primary/90 text-on-primary rounded-full text-sm font-medium transition-colors"
                        >
                            <Pause size={15} />
                            Tạm dừng
                        </button>
                    )}
                    {ttsState === 'paused' && (
                        <button
                            onClick={resumeTts}
                            className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary hover:bg-primary/90 text-on-primary rounded-full text-sm font-medium transition-colors"
                        >
                            <Play size={15} />
                            Tiếp tục
                        </button>
                    )}
                    {ttsState !== 'idle' && (
                        <button
                            onClick={stopTts}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-surface-container-high hover:bg-surface-container-highest text-on-surface-variant rounded-full text-sm transition-colors"
                            aria-label="Dừng đọc"
                        >
                            <Square size={14} />
                        </button>
                    )}

                    {!collapsed && visibleVoices.length > 0 && (
                        <select
                            value={voiceURI}
                            onChange={(e) => changeVoice(e.target.value)}
                            className="max-w-[180px] px-2 py-1.5 text-sm border border-outline-variant rounded-lg bg-surface-container text-on-surface truncate"
                            aria-label="Giọng đọc"
                            title="Giọng đọc"
                        >
                            {visibleVoices.map((v) => (
                                <option key={v.voiceURI} value={v.voiceURI}>{voiceLabel(v)}</option>
                            ))}
                        </select>
                    )}

                    {!collapsed && <select
                        value={rate}
                        onChange={(e) => changeRate(Number(e.target.value))}
                        className="px-2 py-1.5 text-sm border border-outline-variant rounded-lg bg-surface-container text-on-surface"
                        aria-label="Tốc độ đọc"
                    >
                        {TTS_RATES.map((r) => (
                            <option key={r} value={r}>{r}x</option>
                        ))}
                    </select>}
                    {collapseBtn}
                </div>
                )}
                {!ttsSupported && collapseBtn}
            </div>

            {ttsSupported && extras(false)}

            {ttsState !== 'idle' && (
                <div className="mt-3 h-1.5 bg-surface-container-high rounded-full overflow-hidden">
                    <div
                        className="h-full bg-primary transition-all duration-500"
                        style={{ width: `${progress}%` }}
                    />
                </div>
            )}

            {ttsSupported && !collapsed && (
                <p className="mt-2 text-xs text-on-surface-variant">
                    {hasHiddenVoices && !showAllVoices
                        ? 'Giọng đọc được lọc theo ngôn ngữ của truyện.'
                        : 'Đọc bằng giọng đọc của thiết bị (danh sách giọng phụ thuộc thiết bị/trình duyệt). Trên điện thoại, giọng này dừng khi tắt màn hình hoặc mở ứng dụng khác — audio/giọng AI thì nghe nền được.'}
                    {hasHiddenVoices && (
                        <button
                            type="button"
                            onClick={() => setShowAllVoices((s) => !s)}
                            className="ml-1.5 text-primary hover:underline"
                        >
                            {showAllVoices ? 'Chỉ hiện giọng phù hợp' : 'Hiện tất cả giọng'}
                        </button>
                    )}
                </p>
            )}

            {/* Giọng đọc AI: sinh 1 lần trên server (VieNeu-TTS), mọi người
                dùng chung. Đang sinh thì poll (useEffect) tới khi có URL.
                Nút tạo chỉ hiện cho tác giả (showAiRequest). */}
            {showAiSection && (!collapsed || aiInProgress) && (
                <div className="mt-3 pt-3 border-t border-outline-variant/50 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {aiInProgress ? (
                        <span
                            className="inline-flex items-center gap-2 text-sm text-on-surface-variant"
                            title={ttsVoiceName ? `Giọng: ${ttsVoiceName}` : undefined}
                        >
                            <Loader2 size={15} className="animate-spin text-primary" />
                            Đang tạo giọng đọc AI… có thể mất vài phút. Audio sẽ tự xuất hiện tại đây.
                        </span>
                    ) : showAiRequest ? (
                        <button
                            type="button"
                            onClick={requestAi}
                            disabled={aiRequesting}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium border border-outline-variant text-primary hover:bg-surface-container-high transition-colors disabled:opacity-60"
                        >
                            <Sparkles size={15} />
                            {aiStatus === 'FAILED' ? 'Tạo lại giọng đọc AI' : 'Tạo giọng đọc AI'}
                        </button>
                    ) : null}
                    {showAiRequest && (
                        aiError ? (
                            <span className="text-xs text-error">{aiError}</span>
                        ) : aiStatus === 'FAILED' ? (
                            <span className="text-xs text-on-surface-variant">
                                Lần tạo trước gặp lỗi — bạn có thể thử lại.
                            </span>
                        ) : !aiInProgress ? (
                            <span className="text-xs text-on-surface-variant">
                                Đọc bằng giọng AI bạn đã cài — tạo một lần, mọi độc giả dùng chung.
                            </span>
                        ) : null
                    )}
                </div>
            )}
        </div>
    );
});

export const ChapterAudioPlayer = ChapterAudioPlayerInner;
