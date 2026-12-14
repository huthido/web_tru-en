'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { shouldUnoptimizeImage, ImageSizes } from '@/utils/image-utils';
import { Sidebar } from '@/components/layouts/sidebar';
import { Header } from '@/components/layouts/header';
import { Loading } from '@/components/ui/loading';
import { useChapter, useChapters } from '@/lib/api/hooks/use-chapters';
import { useStory } from '@/lib/api/hooks/use-stories';
import { useAuth } from '@/lib/api/hooks/use-auth';
import { statisticsService } from '@/lib/api/statistics.service';
import { useActiveAds, useTrackAdView, useTrackAdClick } from '@/lib/api/hooks/use-ads';
import { AdType, AdPosition } from '@/lib/api/ads.service';
import { AdSlot } from '@/components/ads/ad-slot';
import { InlineAdsRenderer } from '@/components/ads/inline-ads-renderer';
import {
    markChapterCompleted,
    shouldShowPopup,
    getNextPopupAdIndex,
    getNextBannerAdIndex,
    updateChapterReadingTime,
    updateChapterScrollProgress,
    hasValidReading,
    getPopupDelay,
} from '@/utils/reading-tracker';
import { useSaveProgress, useChapterProgress } from '@/lib/api/hooks/use-reading-history';
import { ChapterPaywall } from '@/components/stories/chapter-paywall';
import { LazyChapterComments } from '@/components/comments/lazy-chapter-comments';
import { PopupAdOverlay } from '@/components/ads/popup-ad-overlay';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ReaderSettingsPanel } from '@/components/reader/reader-settings-panel';
import { ReadingProgressBar } from '@/components/reader/reading-progress-bar';
import { useReaderSettings, READER_FONTS, READER_WIDTHS, READER_THEMES } from '@/hooks/use-reader-settings';
import { ChapterAudioPlayer, countryToTtsLang, type ChapterAudioPlayerHandle } from '@/components/stories/chapter-audio-player';
import { stripTtsEmotionTags } from '@/utils/tts-emotion';
import { useSettings } from '@/lib/api/hooks/use-settings';
import { useAudioScrollSync } from '@/hooks/use-audio-scroll-sync';
import { BookOpen, Search, Menu, Type, ChevronLeft, ChevronRight, X, Lock, ArrowDown, List } from 'lucide-react';

export default function ChapterReadingPage() {
    const params = useParams();
    const router = useRouter();
    const storySlug = params.slug as string;
    const chapterSlug = params.chapterSlug as string;

    // ALL HOOKS MUST BE CALLED BEFORE ANY EARLY RETURNS
    const { data: chapter, isLoading: chapterLoading, error: chapterError } = useChapter(storySlug, chapterSlug);
    const { data: chaptersResponse, isLoading: chaptersLoading } = useChapters(storySlug);
    const { data: story } = useStory(storySlug);
    const { user } = useAuth();
    // Settings public (cache react-query) — lấy cờ cho phép tải xuống audio.
    const { data: siteSettings } = useSettings();

    // Tác giả truyện hoặc admin — quyền tạo/tạo lại giọng đọc AI.
    const isStoryOwner =
        !!user &&
        (user.id === ((story as any)?.data?.authorId || (story as any)?.authorId) ||
            (user as any).role === 'ADMIN');

    // Ghi lượt ĐỌC thật từ trình duyệt (trang được cache ISR nên backend không
    // tự đếm được). Chỉ tính khi mở được nội dung (không tính chương đang khoá)
    // và không phải chủ truyện/admin; chờ 3 giây để bỏ lượt thoát ngay.
    const viewedChapterRef = useRef<string | null>(null);
    const viewChapterId: string | undefined = (chapter as any)?.data?.id || (chapter as any)?.id;
    const viewChapterLocked: boolean = !!((chapter as any)?.data?.isLocked ?? (chapter as any)?.isLocked);
    useEffect(() => {
        if (!viewChapterId || viewChapterLocked || isStoryOwner) return;
        if (viewedChapterRef.current === viewChapterId) return;
        const timer = setTimeout(() => {
            viewedChapterRef.current = viewChapterId;
            statisticsService.recordView({ chapterId: viewChapterId });
        }, 3000);
        return () => clearTimeout(timer);
    }, [viewChapterId, viewChapterLocked, isStoryOwner]);

    // Chống copy nội dung chương (chặn mềm client): bật theo settings admin
    // (mặc định bật kể cả khi settings chưa load), miễn cho tác giả/admin.
    const copyProtected =
        ((siteSettings as any)?.copyProtectionEnabled ?? true) && !isStoryOwner;

    // Chặn phím tắt CTRL + chọn/chép/in/nguồn trang khi chống copy bật.
    useEffect(() => {
        if (!copyProtected) return;
        const handler = (e: KeyboardEvent) => {
            const ctrl = e.ctrlKey || e.metaKey;
            if (ctrl && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); return; }
            if (ctrl && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); return; }
            if (ctrl && (e.key === 'u' || e.key === 'U')) { e.preventDefault(); return; }
            if (ctrl && (e.key === 's' || e.key === 'S')) { e.preventDefault(); return; }
            if (e.key === 'F12') { e.preventDefault(); return; }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [copyProtected]);

    const copyGuardProps = copyProtected
        ? {
            onCopy: (e: React.ClipboardEvent) => e.preventDefault(),
            onCut: (e: React.ClipboardEvent) => e.preventDefault(),
            onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
            onDragStart: (e: React.DragEvent) => e.preventDefault(),
            onSelectStart: (e: React.SyntheticEvent) => { e.nativeEvent.stopImmediatePropagation(); e.preventDefault(); },
        }
        : {};

    // Chốt status lỗi vào state vì react-query xoá `error` về null trong lúc refetch
    // (403 = truyện/chương chưa xuất bản, tách khỏi 404 để hiển thị đúng thông báo).
    const [chapterErrorStatus, setChapterErrorStatus] = useState<number | null>(null);
    useEffect(() => {
        const status = (chapterError as any)?.response?.status;
        if (status) setChapterErrorStatus(status);
    }, [chapterError]);

    // Cài đặt khung đọc (cỡ chữ, font, giãn dòng, độ rộng, nền) — lưu localStorage.
    const { settings: readerSettings, update: updateReaderSettings, reset: resetReaderSettings } = useReaderSettings();
    const [showReaderSettings, setShowReaderSettings] = useState(false);
    const [showMobileChapterList, setShowMobileChapterList] = useState(false);
    // Quảng cáo popup hiện thành lớp phủ (không còn chuyển trang).
    const [activePopupAd, setActivePopupAd] = useState<any>(null);
    const activePopupAdRef = useRef<any>(null);
    activePopupAdRef.current = activePopupAd;
    // Vào chương bằng "tự nghe chương sau" (?nghe=1) → tự phát audio.
    const [autoPlayAudio, setAutoPlayAudio] = useState(false);
    // Mặc định danh sách chương luôn được bật (hiển thị) khi vào trang
    const [showChapterList, setShowChapterList] = useState(true);
    const [chapterSearchTerm, setChapterSearchTerm] = useState('');
    const [isChapterCompleted, setIsChapterCompleted] = useState(false);
    const [showFloatingMenu, setShowFloatingMenu] = useState(false);
    const contentRef = useRef<HTMLDivElement>(null);
    const floatingMenuRef = useRef<HTMLDivElement>(null);
    const hasTrackedCompletion = useRef<string | null>(null); // Track which chapterId has been tracked
    const saveProgressTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const lastSavedProgressRef = useRef<number>(-1);
    const hasInitializedHistory = useRef(false);
    const chapterStartTimeRef = useRef<number>(0);
    const readingTimeIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const shouldRedirectToAdRef = useRef<boolean>(false);
    const pendingAdRef = useRef<any>(null);
    const isRestoringScrollRef = useRef<boolean>(false); // Flag to prevent saving during scroll restore
    const audioPlayerRef = useRef<ChapterAudioPlayerHandle | null>(null);
    const [audioScrollEnabled, setAudioScrollEnabled] = useState(true);

    // Fetch active ads
    const { data: popupAds = [] } = useActiveAds(AdType.POPUP);
    // top/bottom/inline ads giờ đọc qua AdSlot → useSlotAds, không cần fetch
    // trực tiếp ở đây nữa. Giữ lại bottomAds vì còn dùng cho rotate-by-chapter
    // (xem `bottomAd` useMemo dưới).
    const { data: bottomAds = [] } = useActiveAds(AdType.BANNER, AdPosition.BOTTOM);
    const trackAdView = useTrackAdView();
    const trackAdClick = useTrackAdClick();

    // Extract chapter data (cần ở trên để xác định audio mode)
    const chapterData = (chapter as any)?.data || (chapter as any);

    // Xác định chế độ audio đang dùng để quyết định auto-scroll có bật không.
    // AI TTS luôn bật (mặc định). Author audio & Web Speech theo settings admin.
    const hasAuthorAudio = !!chapterData?.audioUrl;
    const hasAiTts = !!chapterData?.ttsAudioUrl;
    const audioMode = hasAuthorAudio ? 'author' : hasAiTts ? 'ai' : 'webspeech';

    const audioScrollSyncMasterEnabled = (siteSettings as any)?.audioScrollSyncEnabled ?? true;
    const isAudioScrollModeEnabled =
        audioMode === 'ai' ? audioScrollSyncMasterEnabled
        : audioMode === 'author' ? audioScrollSyncMasterEnabled && ((siteSettings as any)?.audioScrollSyncAuthorAudio ?? false)
        : audioScrollSyncMasterEnabled && ((siteSettings as any)?.audioScrollSyncWebSpeech ?? false);

    // Auto-scroll sync: đồng bộ cuộn + highlight đoạn văn với audio playback.
    // Truyền Web Speech position callback khi cần (giữ identity ổn định để
    // effect trong hook không cleanup/re-run mỗi lần trang re-render).
    const getWebSpeechPositionMs = React.useCallback(
        () => audioPlayerRef.current?.getPositionMs?.() ?? 0,
        []
    );
    const { isAutoScrolling } = useAudioScrollSync({
        playerRef: audioPlayerRef,
        contentRef,
        enabled: audioScrollEnabled && isAudioScrollModeEnabled,
        getPositionMs: audioMode === 'webspeech' ? getWebSpeechPositionMs : undefined,
    });

    // Spec mục 4: FREEMIUM ẩn nhãn trả phí ở danh sách chương.
    const storyAccessType = (story as any)?.data?.accessType || (story as any)?.accessType
        || chapterData?.accessType;
    const hidePaidLabels = storyAccessType === 'FREEMIUM';

    // Reading history hooks (must be after chapterData is defined)
    const saveProgress = useSaveProgress();
    const chapterId = chapterData?.id;
    const { data: savedProgress, isLoading: isLoadingProgress } = useChapterProgress(chapterId || '', !!user && !!chapterId);

    // Get popup ad with rotation (show different ads each time)
    const popupAd = useMemo(() => {
        if (!Array.isArray(popupAds) || popupAds.length === 0) return null;
        // Filter ads with valid imageUrl
        const validAds = popupAds.filter((ad: any) => ad.imageUrl);
        if (validAds.length === 0) return null;
        // Rotate through ads (only when popup is triggered, not on every render)
        // We'll select the ad when popup is actually shown
        return validAds; // Return all valid ads, we'll select one when showing popup
    }, [popupAds]);

    // Get banner ads (can show multiple or rotate)
    const bottomAdsList = useMemo(() => {
        if (!Array.isArray(bottomAds) || bottomAds.length === 0) return [];
        // Filter ads with valid imageUrl
        const validAds = bottomAds.filter((ad: any) => ad.imageUrl);
        return validAds;
    }, [bottomAds]);

    // Select one banner to show (rotate)
    const bottomAd = useMemo(() => {
        if (bottomAdsList.length === 0) return null;
        // Rotate through ads based on visitCount
        const adIndex = getNextBannerAdIndex(bottomAdsList.length);
        return bottomAdsList[adIndex] || bottomAdsList[0] || null;
    }, [bottomAdsList]);

    // Inline ads logic đã chuyển sang <InlineAdsRenderer> component đa năng
    // (đọc slot 'reading.inline' và rule per ad từ DB).

    // Extract chapters array from response
    // useChapters hook already handles the response format, so chaptersResponse should be an array
    const chapters = Array.isArray(chaptersResponse) ? chaptersResponse : [];

    // Sort chapters by order to ensure correct navigation
    const sortedChapters = useMemo(() => {
        if (!chapters || chapters.length === 0) return [];
        return [...chapters].sort((a: any, b: any) => {
            const orderA = a.order ?? 0;
            const orderB = b.order ?? 0;
            return orderA - orderB;
        });
    }, [chapters]);

    // Find current chapter by slug in sorted array (handle URL encoding)
    const currentChapterIndex = useMemo(() => {
        if (!sortedChapters.length || !chapterSlug) return -1;

        // Normalize both slugs for comparison
        const normalizeSlug = (slug: string) => {
            try {
                return decodeURIComponent(slug).toLowerCase().trim();
            } catch {
                return slug.toLowerCase().trim();
            }
        };

        const normalizedChapterSlug = normalizeSlug(chapterSlug);

        return sortedChapters.findIndex((ch: any) => {
            if (!ch.slug) return false;
            const normalizedChSlug = normalizeSlug(ch.slug);
            return normalizedChSlug === normalizedChapterSlug;
        });
    }, [sortedChapters, chapterSlug]);

    // Find previous and next chapters based on sorted array index
    // This ensures correct navigation even if there are gaps in order numbers
    const { prevChapter, nextChapter } = useMemo(() => {
        if (currentChapterIndex < 0 || sortedChapters.length === 0) {
            return { prevChapter: null, nextChapter: null };
        }

        const prev = currentChapterIndex > 0
            ? sortedChapters[currentChapterIndex - 1]
            : null;
        const next = currentChapterIndex < sortedChapters.length - 1
            ? sortedChapters[currentChapterIndex + 1]
            : null;

        return { prevChapter: prev, nextChapter: next };
    }, [currentChapterIndex, sortedChapters]);

    // Audio chương sau (danh sách chương đã ẩn audio của chương khoá) — để
    // trình phát nối tiếp ngay trên thẻ đang phát khi nghe nền.
    const nextAudio = useMemo(() => {
        const n = nextChapter as any;
        if (!n?.id || n.isLocked) return undefined;
        const url = n.audioUrl || (n.ttsAudioStatus === 'READY' ? n.ttsAudioUrl : null);
        return url ? { chapterId: n.id as string, url: url as string } : undefined;
    }, [nextChapter]);

    // Filter chapters based on search term
    const filteredChapters = useMemo(() => {
        if (!chapterSearchTerm.trim()) {
            return sortedChapters;
        }
        const searchLower = chapterSearchTerm.toLowerCase().trim();
        return sortedChapters.filter((ch: any) => {
            const title = (ch.title || `Chương ${ch.order || ''}`).toLowerCase();
            const order = ch.order?.toString() || '';
            return title.includes(searchLower) || order.includes(searchLower);
        });
    }, [sortedChapters, chapterSearchTerm]);

    // Mark chapter as visited when page loads and check for ad redirect
    useEffect(() => {
        if (!chapterData) return;

        // Mark chapter as visited immediately when page loads
        const chapterId = `${storySlug}-${chapterSlug}`;

        // Only track if we haven't tracked this specific chapter yet
        if (hasTrackedCompletion.current === chapterId) {
            return; // Already tracked this chapter
        }

        const wasNewVisit = markChapterCompleted(chapterId); // Always mark visit (increments visitCount)
        hasTrackedCompletion.current = chapterId; // Mark this chapter as tracked

        // Check if should redirect to ad page immediately (after visiting enough chapters)
        // Use popupInterval from ad if available, otherwise use default
        // Use popupAds directly to avoid dependency array size changes
        if (Array.isArray(popupAds) && popupAds.length > 0) {
            const validAds = popupAds.filter((ad: any) => ad.imageUrl);

            if (validAds.length > 0) {
                // Ưu tiên quảng cáo có popupInterval riêng, mặc định 3 chương
                const adWithInterval = validAds.find((ad: any) => ad.popupInterval) || validAds[0];
                const popupInterval = adWithInterval?.popupInterval || 3;

                if (shouldShowPopup(chapterId, popupInterval)) {
                    const adIndex = getNextPopupAdIndex(validAds.length);
                    const selectedAd = validAds[adIndex] || validAds[0];

                    if (selectedAd && selectedAd.imageUrl) {
                        // Hiện lớp phủ ngay trên trang đọc (trước đây chuyển
                        // sang /xem-quang-cao rồi quay lại → mất chỗ đang đọc).
                        setActivePopupAd(selectedAd);
                    }
                }
            }
        }

        // Start tracking reading time (only if not redirecting)
        chapterStartTimeRef.current = Date.now();

        // Update reading time every 5 seconds
        readingTimeIntervalRef.current = setInterval(() => {
            if (chapterStartTimeRef.current > 0) {
                const elapsed = Date.now() - chapterStartTimeRef.current;
                updateChapterReadingTime(chapterId, elapsed);
                chapterStartTimeRef.current = Date.now(); // Reset for next interval
            }
        }, 5000);

        return () => {
            if (readingTimeIntervalRef.current) {
                clearInterval(readingTimeIntervalRef.current);
                readingTimeIntervalRef.current = null;
            }
            // Save final reading time before unmount
            if (chapterStartTimeRef.current > 0) {
                const elapsed = Date.now() - chapterStartTimeRef.current;
                updateChapterReadingTime(chapterId, elapsed);
            }
        };
    }, [chapterData, storySlug, chapterSlug, popupAds, router]);

    // ?nghe=1 (do tự chuyển chương khi đang nghe) → bật tự phát, rồi bỏ
    // param khỏi URL để tải lại trang không tự phát nữa. Đọc từ
    // window.location thay vì useSearchParams để không phá ISR của trang.
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const search = window.location.search;
        if (search.indexOf('nghe=1') === -1) {
            setAutoPlayAudio(false);
            return;
        }
        setAutoPlayAudio(true);
        try {
            window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash);
        } catch { /* bỏ qua */ }
    }, [chapterSlug]);

    // Phím ← / → chuyển chương (desktop). Bỏ qua khi đang gõ chữ hoặc có
    // phím bổ trợ (giữ phím tắt của trình duyệt).
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const target = e.target as HTMLElement | null;
            const tag = target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
            // ←/→ trên trình phát audio là tua; khi quảng cáo đang hiện thì không cho lách.
            if (tag === 'AUDIO' || tag === 'VIDEO' || activePopupAdRef.current) return;
            if (e.key === 'ArrowLeft' && prevChapter?.slug) {
                router.push(`/truyen/${storySlug}/chuong/${prevChapter.slug}`);
            } else if (e.key === 'ArrowRight' && nextChapter?.slug) {
                router.push(`/truyen/${storySlug}/chuong/${nextChapter.slug}`);
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [prevChapter, nextChapter, storySlug, router]);

    // Mở drawer chương (mobile) → cuộn tới chương đang đọc
    useEffect(() => {
        if (!showMobileChapterList) return;
        const t = setTimeout(() => {
            const list = document.getElementById('mobile-chapter-list');
            const active = list?.querySelector('[data-active="true"]') as HTMLElement | null;
            if (list && active) list.scrollTop = active.offsetTop - list.clientHeight / 2;
        }, 50);
        return () => clearTimeout(t);
    }, [showMobileChapterList]);

    // Reset completion tracking when chapter changes
    useEffect(() => {
        setIsChapterCompleted(false);
        hasTrackedCompletion.current = null; // Reset to null so new chapter can be tracked
        lastSavedProgressRef.current = -1;
        hasInitializedHistory.current = false;
        shouldRedirectToAdRef.current = false;
        pendingAdRef.current = null;
        chapterStartTimeRef.current = 0;
        isRestoringScrollRef.current = false; // Reset restore flag

        // Clear any pending save timeout
        if (saveProgressTimeoutRef.current) {
            clearTimeout(saveProgressTimeoutRef.current);
            saveProgressTimeoutRef.current = null;
        }

        // Clear reading time interval
        if (readingTimeIntervalRef.current) {
            clearInterval(readingTimeIntervalRef.current);
            readingTimeIntervalRef.current = null;
        }
    }, [chapterSlug]);

    // Initialize reading history when chapter loads (if user is logged in)
    useEffect(() => {
        if (!user || !chapterId || !chapterData || isLoadingProgress || hasInitializedHistory.current) return;

        // If no saved progress exists (lastRead is null means no entry in database), initialize with 0% to create reading history entry
        // Check both: savedProgress is undefined/null OR lastRead is null
        const shouldInitialize = !savedProgress || savedProgress.lastRead === null;

        if (shouldInitialize) {
            hasInitializedHistory.current = true;
            // Wait a bit to ensure chapter data is fully loaded
            const initTimer = setTimeout(() => {
                // Log for debugging (development only)
                if (process.env.NODE_ENV === 'development') {
                    console.log('Initializing reading history:', { chapterId, userId: (user as any).id, savedProgress });
                }
                saveProgress.mutate(
                    { chapterId, progress: 0 },
                    {
                        onSuccess: (data) => {
                            if (process.env.NODE_ENV === 'development') {
                                console.log('Reading history initialized:', data);
                            }
                            lastSavedProgressRef.current = 0;
                        },
                        onError: (error) => {
                            console.error('Failed to initialize reading history:', error);
                            hasInitializedHistory.current = false; // Reset on error so we can retry
                        }
                    }
                );
            }, 500);

            return () => clearTimeout(initTimer);
        } else if (savedProgress && savedProgress.progress !== undefined) {
            // Update last saved progress if we have saved data
            // Log for debugging (development only)
            if (process.env.NODE_ENV === 'development') {
                console.log('Loaded saved progress:', { chapterId, progress: savedProgress.progress, lastRead: savedProgress.lastRead });
            }
            lastSavedProgressRef.current = savedProgress.progress;
            hasInitializedHistory.current = true; // Mark as initialized if we have existing data
        }
    }, [user, chapterId, chapterData, savedProgress, isLoadingProgress, saveProgress]);

    // Restore scroll position from saved progress
    useEffect(() => {
        if (!contentRef.current || !savedProgress || !user || !chapterId) return;

        const progress = savedProgress.progress || 0;
        if (progress > 0 && progress < 100) {
            // Set flag to prevent saving during restore
            isRestoringScrollRef.current = true;

            // Calculate scroll position based on progress using window scroll
            const contentElement = contentRef.current;
            const contentTop = contentElement.offsetTop;
            const contentHeight = contentElement.scrollHeight;
            const viewportHeight = window.innerHeight;
            // Calculate target scroll position based on progress
            // progress = (viewportBottom - contentTop) / contentHeight * 100
            // => viewportBottom = contentTop + (progress / 100) * contentHeight
            // => scrollTop = viewportBottom - viewportHeight = contentTop + (progress / 100) * contentHeight - viewportHeight
            const targetScroll = Math.max(0, contentTop + (progress / 100) * contentHeight - viewportHeight);

            // Smooth scroll to saved position
            setTimeout(() => {
                window.scrollTo({
                    top: targetScroll,
                    behavior: 'smooth'
                });

                // Reset flag after scroll completes (smooth scroll takes ~500ms)
                setTimeout(() => {
                    isRestoringScrollRef.current = false;
                }, 600);
            }, 100);
        }
    }, [savedProgress, user, chapterId]); // Removed chapterData from dependencies

    // Auto-save reading progress on scroll
    useEffect(() => {
        if (!contentRef.current || !user || !chapterId) return;

        const contentElement = contentRef.current;

        const handleScroll = () => {
            if (!contentElement || !chapterId) return;

            // Skip saving if we're restoring scroll position or auto-scrolling
            if (isRestoringScrollRef.current || isAutoScrolling) return;

            // Calculate progress based on window scroll position relative to content element
            const contentTop = contentElement.offsetTop;
            const contentHeight = contentElement.scrollHeight;
            const viewportHeight = window.innerHeight;
            const scrollTop = window.scrollY;
            const viewportBottom = scrollTop + viewportHeight;

            const contentStart = contentTop;
            const contentEnd = contentTop + contentHeight;

            // If viewport hasn't reached content yet, progress is 0
            if (viewportBottom < contentStart) {
                return;
            }

            // If viewport has passed content, progress is 100
            if (scrollTop >= contentEnd) {
                const progress = 100;
                const progressDiff = Math.abs(progress - lastSavedProgressRef.current);
                if (progressDiff >= 1) {
                    if (saveProgressTimeoutRef.current) {
                        clearTimeout(saveProgressTimeoutRef.current);
                    }
                    saveProgressTimeoutRef.current = setTimeout(() => {
                        if (user && chapterId) {
                            saveProgress.mutate(
                                { chapterId, progress },
                                {
                                    onSuccess: () => {
                                        lastSavedProgressRef.current = progress;
                                    },
                                    onError: (error) => {
                                        console.error('Failed to save reading progress:', error);
                                    }
                                }
                            );
                        }
                    }, 1000);
                }
                return;
            }

            // Calculate progress percentage (0-100)
            // Progress = how much of content has been scrolled through viewport
            const scrolledThrough = Math.max(0, viewportBottom - contentStart);
            const progress = Math.min(100, Math.max(0, Math.round((scrolledThrough / contentHeight) * 100)));

            // Update scroll progress in tracker
            const chapterTrackerId = `${storySlug}-${chapterSlug}`;
            updateChapterScrollProgress(chapterTrackerId, progress);

            // Save progress if changed (reduced threshold to 1% for better tracking)
            const progressDiff = Math.abs(progress - lastSavedProgressRef.current);
            if (progressDiff >= 1 || progress === 100) {
                // Clear existing timeout
                if (saveProgressTimeoutRef.current) {
                    clearTimeout(saveProgressTimeoutRef.current);
                }

                // Debounce: save after 1 second of no scrolling (reduced from 2s)
                saveProgressTimeoutRef.current = setTimeout(() => {
                    if (user && chapterId) {
                        // Log for debugging (development only)
                        if (process.env.NODE_ENV === 'development') {
                            console.log('Saving reading progress:', { chapterId, progress, userId: (user as any).id, lastSaved: lastSavedProgressRef.current });
                        }
                        saveProgress.mutate(
                            { chapterId, progress },
                            {
                                onSuccess: (data) => {
                                    if (process.env.NODE_ENV === 'development') {
                                        console.log('Reading progress saved successfully:', data);
                                    }
                                    lastSavedProgressRef.current = progress;
                                },
                                onError: (error) => {
                                    console.error('Failed to save reading progress:', error);
                                }
                            }
                        );
                    }
                }, 1000); // 1 second debounce (reduced from 2s)
            }
        };

        window.addEventListener('scroll', handleScroll, { passive: true });

        // Also save immediately when progress reaches 100%
        const checkAndSaveComplete = () => {
            if (!contentElement || !user || !chapterId) return;

            // Skip saving if we're restoring scroll position or auto-scrolling
            if (isRestoringScrollRef.current || isAutoScrolling) return;

            const contentTop = contentElement.offsetTop;
            const contentHeight = contentElement.scrollHeight;
            const viewportHeight = window.innerHeight;
            const scrollTop = window.scrollY;
            const viewportBottom = scrollTop + viewportHeight;

            if (viewportBottom >= contentTop) {
                const scrolledThrough = Math.max(0, viewportBottom - contentTop);
                const progress = Math.min(100, Math.max(0, Math.round((scrolledThrough / contentHeight) * 100)));

                // Save immediately if reached 100% or very close (>= 90%)
                if (progress >= 90 && lastSavedProgressRef.current < 90) {
                    if (saveProgressTimeoutRef.current) {
                        clearTimeout(saveProgressTimeoutRef.current);
                    }
                    // Log for debugging (development only)
                    if (process.env.NODE_ENV === 'development') {
                        console.log('Saving progress immediately (>= 90%):', { chapterId, progress });
                    }
                    saveProgress.mutate(
                        { chapterId, progress },
                        {
                            onSuccess: () => {
                                if (process.env.NODE_ENV === 'development') {
                                    console.log('Progress saved immediately:', progress);
                                }
                                lastSavedProgressRef.current = progress;
                            },
                            onError: (error) => {
                                console.error('Failed to save progress immediately:', error);
                            }
                        }
                    );
                }
            }
        };

        // Check on scroll end
        let scrollEndTimer: NodeJS.Timeout;
        const handleScrollEnd = () => {
            clearTimeout(scrollEndTimer);
            scrollEndTimer = setTimeout(() => {
                checkAndSaveComplete();
            }, 500);
        };
        window.addEventListener('scroll', handleScrollEnd, { passive: true });

        return () => {
            window.removeEventListener('scroll', handleScroll);
            window.removeEventListener('scroll', handleScrollEnd);
            if (saveProgressTimeoutRef.current) {
                clearTimeout(saveProgressTimeoutRef.current);
            }
            if (scrollEndTimer) {
                clearTimeout(scrollEndTimer);
            }
        };
    }, [user, chapterId, saveProgress, storySlug, chapterSlug, isAutoScrolling]); // Removed chapterData, added storySlug and chapterSlug

    // Get back URL - always go to parent page (story detail page)
    // Except if coming from author edit context
    const getBackUrl = () => {
        if (typeof window !== 'undefined') {
            const referrer = document.referrer;
            // If coming from author edit context, go back to chapter management
            if (referrer.includes('/tac-gia/truyen/') && referrer.includes('/chapters/') && referrer.includes('/edit')) {
                // Extract story slug from referrer
                const match = referrer.match(/\/tac-gia\/stories\/([^/]+)\/chapters/);
                if (match && match[1]) {
                    return `/tac-gia/truyen/${match[1]}/chuong`;
                }
            }
            // If coming from chapter management page, go back there
            if (referrer.includes('/tac-gia/truyen/') && referrer.includes('/chapters') && !referrer.includes('/edit') && !referrer.includes('/create')) {
                return referrer;
            }
        }
        // Always return to story detail page (parent page)
        return `/truyen/${storySlug}`;
    };

    const handleBack = () => {
        const backUrl = getBackUrl();
        router.push(backUrl);
    };

    const normalizeSlugForCompare = (slug: string) => {
        try {
            return decodeURIComponent(slug).toLowerCase().trim();
        } catch {
            return slug.toLowerCase().trim();
        }
    };
    const activeChapterSlug = chapterSlug ? normalizeSlugForCompare(chapterSlug) : '';

    /** Danh sách link chương — dùng cho sidebar desktop và drawer mobile. */
    const renderChapterLinks = (onNavigate?: () => void) =>
        filteredChapters.length > 0 ? (
            filteredChapters.map((ch: any, index: number) => {
                const isActive = !!ch.slug && normalizeSlugForCompare(ch.slug) === activeChapterSlug;
                return (
                    <Link
                        key={ch.id}
                        href={`/truyen/${storySlug}/chuong/${ch.slug}`}
                        onClick={onNavigate}
                        data-active={isActive ? 'true' : undefined}
                        className={`block px-3 py-2 rounded text-sm transition-colors ${isActive
                            ? 'bg-primary text-on-primary font-semibold shadow-sm'
                            : 'text-on-surface-variant hover:bg-surface-container-high'
                            }`}
                    >
                        <span className="flex items-center justify-between gap-2">
                            <span className="truncate">{ch.title || `Chương ${ch.order || (index + 1)}`}</span>
                            {!hidePaidLabels && ch.price > 0 && (
                                <span className={`flex-shrink-0 inline-flex items-center gap-0.5 text-[11px] ${isActive ? 'text-amber-100' : 'text-amber-600 dark:text-amber-400'}`} title={`${ch.price} yêu`}>
                                    <Lock size={11} />
                                    {ch.price}
                                </span>
                            )}
                        </span>
                    </Link>
                );
            })
        ) : (
            <div className="px-3 py-4 text-center text-sm text-on-surface-variant">
                Không tìm thấy chương nào
            </div>
        );

    const chapterSearchInput = (
        <div className="relative mb-3">
            <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-on-surface-variant"
                size={16}
            />
            <input
                type="text"
                placeholder="Tìm kiếm chương..."
                value={chapterSearchTerm}
                onChange={(e) => setChapterSearchTerm(e.target.value)}
                className="w-full pl-10 pr-3 py-2 text-sm border border-outline-variant rounded-lg bg-surface-container text-on-surface placeholder:text-on-surface-variant focus:ring-2 focus:ring-primary focus:border-primary"
            />
        </div>
    );

    // Áp cài đặt đọc
    const readerFontCss = (READER_FONTS.find((f) => f.value === readerSettings.font) || READER_FONTS[0]).css;
    const readerMaxWidth = (READER_WIDTHS.find((w) => w.value === readerSettings.width) || READER_WIDTHS[1]).maxWidth;
    // Chương còn khoá: màn mở khoá dùng màu theo theme site → không áp nền cố định.
    const readerTheme = chapterData?.isLocked
        ? READER_THEMES[0]
        : READER_THEMES.find((t) => t.value === readerSettings.theme) || READER_THEMES[0];
    const storyTitleText: string = (story as any)?.data?.title || (story as any)?.title || '';
    const storyCover: string | null = (story as any)?.data?.coverImage || (story as any)?.coverImage || null;

    // Early returns AFTER all hooks
    if (chapterLoading) {
        return (
            <div className="min-h-screen bg-surface">
                <Sidebar />
                <div className="md:ml-60">
                    <Header />
                    <div className="flex items-center justify-center min-h-[calc(100vh-200px)]">
                        <Loading />
                    </div>
                </div>
            </div>
        );
    }

    if (chapterError || !chapterData) {
        // 403 = truyện/chương chưa xuất bản (nháp/chờ duyệt) — tách khỏi 404
        // để người dùng không tưởng nội dung bị mất.
        const isUnpublished = chapterErrorStatus === 403;
        return (
            <div className="min-h-screen bg-surface">
                <Sidebar />
                <div className="md:ml-60">
                    <Header />
                    <div className="flex items-center justify-center min-h-[calc(100vh-200px)] px-4">
                        <div className="text-center">
                            <h1 className="font-display text-2xl font-bold text-on-surface mb-4">
                                {isUnpublished ? 'Chương chưa được xuất bản' : 'Không tìm thấy chương'}
                            </h1>
                            {isUnpublished && (
                                <p className="text-on-surface-variant max-w-md mb-4">
                                    Chương này thuộc truyện đang ở chế độ nháp hoặc chờ duyệt.
                                    Nếu bạn là tác giả, hãy đăng nhập để xem nội dung của mình.
                                </p>
                            )}
                            <Link
                                href={`/truyen/${storySlug}`}
                                className="text-primary hover:text-primary/80"
                            >
                                Quay lại trang truyện
                            </Link>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-surface transition-colors duration-300">
            <ReadingProgressBar targetRef={contentRef} />
            <Sidebar />
            <div className="md:ml-60 pb-16 md:pb-0">
                <Header />

                {/* Top Banner Ad — slot 'reading.top' */}
                <AdSlot slotKey="reading.top" />

                <main className="pt-4 md:pt-8 pb-12 min-h-[calc(100vh-60px)]">
                    {/* Story Header - Centered */}
                    <div className="w-full px-4 md:px-6 lg:pr-[300px] mb-8">
                        <div className="max-w-4xl mx-auto md:text-center text-left">
                            <button
                                onClick={handleBack}
                                className="text-primary hover:text-primary/80 mb-4 inline-flex items-center gap-2 font-medium transition-colors"
                            >
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M19 12H5M12 19l-7-7 7-7" />
                                </svg>
                                <span>Quay lại: {(story as any)?.data?.title || (story as any)?.title || 'Truyện'}</span>
                            </button>
                            <h1 className="font-display text-3xl md:text-4xl font-bold text-on-surface mb-4 leading-tight">
                                {chapterData.title}
                            </h1>
                            <div className="flex items-center md:justify-center justify-start gap-3 text-sm text-on-surface-variant">
                                <div className="flex items-center gap-1.5">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <circle cx="12" cy="12" r="10" />
                                        <polyline points="12 6 12 12 16 14" />
                                    </svg>
                                    <span>{chapterData.readingTime} phút đọc</span>
                                </div>
                                <span className="text-on-surface-variant">•</span>
                                <div className="flex items-center gap-1.5">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                        <polyline points="14 2 14 8 20 8" />
                                    </svg>
                                    <span>{chapterData.wordCount.toLocaleString()} từ</span>
                                </div>
                                <span className="text-on-surface-variant">•</span>
                                <div className="flex items-center gap-1.5">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                        <circle cx="12" cy="12" r="3" />
                                    </svg>
                                    <span>{chapterData.viewCount.toLocaleString()} lượt xem</span>
                                </div>
                            </div>
                        </div>
                    </div>



                    {/* Main Layout: Content full width, Sidebar sticky outside */}
                    <div className="w-full">
                        {/* Content Area - Full Width with Sidebar */}
                        <div className="w-full px-4 md:px-6">
                            <div className="flex gap-6 items-start">
                                {/* Chapter List Sidebar - Always visible with sticky */}
                                {showChapterList && (
                                    <aside className="hidden md:block w-64 flex-shrink-0 self-start sticky top-[80px]" style={{ position: 'sticky', top: '80px', alignSelf: 'flex-start' }}>
                                        <div className="bg-surface-container rounded-lg p-4 shadow-sm max-h-[calc(100vh-100px)] overflow-y-auto chapter-list-scrollbar">
                                            <h3 className="font-display font-bold text-on-surface mb-3">
                                                Danh sách chương
                                            </h3>

                                            {chapterSearchInput}

                                            <div className="space-y-1">
                                                {renderChapterLinks()}
                                            </div>

                                            {/* Show count if searching */}
                                            {chapterSearchTerm.trim() && (
                                                <div className="mt-3 pt-3 border-t border-outline-variant text-xs text-on-surface-variant text-center">
                                                    Tìm thấy {filteredChapters.length} / {sortedChapters.length} chương
                                                </div>
                                            )}
                                        </div>
                                    </aside>
                                )}

                                {/* Chapter Content — độ rộng theo cài đặt đọc */}
                                <div className="flex-1 min-w-0 mx-auto" style={{ maxWidth: readerMaxWidth }}>
                                    {/* Nghe chương: file audio tác giả tải lên, hoặc TTS đọc nội dung.
                                        Chương khoá thì ẩn (audioUrl đã bị server ẩn, content chỉ là teaser). */}
                                    {!chapterData.isLocked && (
                                        <ChapterAudioPlayer
                                            ref={audioPlayerRef}
                                            key={chapterData.id}
                                            audioUrl={chapterData.audioUrl}
                                            content={chapterData.content}
                                            preferredLang={countryToTtsLang(
                                                (story as any)?.data?.country || (story as any)?.country
                                            )}
                                            chapterId={chapterData.id}
                                            ttsAudioUrl={chapterData.ttsAudioUrl}
                                            ttsAudioStatus={chapterData.ttsAudioStatus}
                                            ttsVoiceName={chapterData.ttsVoiceName}
                                            // Tắt tạo giọng AI trên trang đọc — chỉ nghe audio đã có.
                                            canRequestTts={false}
                                            canRegenerateTts={false}
                                            // Admin bật mới cho tải xuống audio.
                                            allowDownload={
                                                (siteSettings as any)?.chapterAudioDownloadEnabled === true
                                            }
                                            autoPlay={autoPlayAudio}
                                            hasNext={!!nextChapter}
                                            nextAudio={nextAudio}
                                            onRequestNext={nextChapter?.slug
                                                ? () => router.push(`/truyen/${storySlug}/chuong/${nextChapter.slug}?nghe=1`)
                                                : undefined}
                                            onRequestPrev={prevChapter?.slug
                                                ? () => router.push(`/truyen/${storySlug}/chuong/${prevChapter.slug}?nghe=1`)
                                                : undefined}
                                            mediaMeta={{
                                                title: chapterData.title,
                                                artist: storyTitleText,
                                                artwork: storyCover,
                                            }}
                                        />
                                    )}
                                    <div
                                        ref={contentRef}
                                        data-chapter-content={copyProtected ? 'true' : undefined}
                                        className={`rounded-lg p-6 md:p-8 lg:p-12 shadow-sm transition-colors ${readerTheme.bg ? '' : 'bg-surface-container'}`}
                                        style={{
                                            fontSize: `${readerSettings.fontSize}px`,
                                            ...(readerTheme.bg ? { backgroundColor: readerTheme.bg, color: readerTheme.fg } : {}),
                                            // Chống chọn text: áp dụng cả CSS lẫn inline để đúng trên mọi trình duyệt.
                                            ...(copyProtected ? {
                                                userSelect: 'none' as const,
                                                WebkitUserSelect: 'none' as const,
                                                WebkitTouchCallout: 'none' as const,
                                                MozUserSelect: 'none' as const,
                                            } : {}),
                                        }}
                                        {...copyGuardProps}
                                    >
                                        <div
                                            className={`whitespace-pre-wrap ${readerTheme.bg ? '' : 'text-on-surface'}`}
                                            style={{
                                                fontFamily: readerFontCss,
                                                lineHeight: readerSettings.lineHeight,
                                                maxWidth: '100%',
                                                // Kế thừa chống chọn từ div cha
                                                ...(copyProtected ? {
                                                    userSelect: 'none' as const,
                                                    WebkitUserSelect: 'none' as const,
                                                } : {}),
                                            }}
                                        >
                                            {chapterData.isLocked ? (
                                                <ChapterPaywall
                                                    storySlug={storySlug}
                                                    chapterSlug={chapterSlug}
                                                    chapterId={chapterData.id}
                                                    title={chapterData.title}
                                                    storyTitle={(story as any)?.data?.title || (story as any)?.title}
                                                    price={chapterData.lockPrice ?? chapterData.price}
                                                    lockType={chapterData.lockType === 'STORY' ? 'STORY' : 'CHAPTER'}
                                                    preview={chapterData.content}
                                                />
                                            ) : (
                                                <InlineAdsRenderer
                                                    // Ẩn tag biểu cảm giọng AI ([cười]...) khỏi chữ hiển thị.
                                                    content={stripTtsEmotionTags(chapterData.content)}
                                                    slotKey="reading.inline"
                                                    defaultRule={{ afterParagraph: 5, repeatEvery: 5 }}
                                                />
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* Sidebar Ads — slot 'reading.sidebar' */}
                                <AdSlot slotKey="reading.sidebar" />
                            </div>
                        </div>
                    </div>

                    {/* Bottom Banner Ad — slot 'reading.bottom' */}
                    <div className="w-full px-4 md:px-6 mt-8 mb-8">
                        <div className="max-w-4xl mx-auto">
                            <AdSlot slotKey="reading.bottom" />
                        </div>
                    </div>

                    {/* Navigation */}
                    <div className="w-full px-4 md:px-6  mt-8 mb-8">
                        <div className="max-w-4xl mx-auto">
                            <div className="flex items-center justify-between gap-4">
                                <div className="flex-1">
                                    {prevChapter ? (
                                        <Link
                                            href={shouldRedirectToAdRef.current && pendingAdRef.current
                                                ? `/xem-quang-cao/${pendingAdRef.current.id}?return=/truyen/${storySlug}/chuong/${prevChapter.slug}&story=${storySlug}&prev=${prevChapter.slug}${nextChapter ? `&next=${nextChapter.slug}` : ''}`
                                                : `/truyen/${storySlug}/chuong/${prevChapter.slug}`}
                                            className="group block p-5 bg-surface-container hover:bg-surface-container-high rounded-xl shadow-md hover:shadow-lg border border-outline-variant transition-all duration-300 hover:scale-[1.02]"
                                            onClick={() => {
                                                // Reset redirect flag after clicking
                                                shouldRedirectToAdRef.current = false;
                                                pendingAdRef.current = null;
                                            }}
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="flex-shrink-0 w-10 h-10 rounded-full bg-primary flex items-center justify-center text-on-primary group-hover:bg-primary/90 transition-colors">
                                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                        <path d="M15 18l-6-6 6-6" />
                                                    </svg>
                                                </div>
                                                <div className="text-sm font-semibold text-on-surface group-hover:text-primary transition-colors">
                                                    Trước
                                                </div>
                                            </div>
                                        </Link>
                                    ) : (
                                        <div className="p-5 bg-surface-container-low rounded-xl border border-outline-variant">
                                            <div className="flex items-center gap-3">
                                                <div className="flex-shrink-0 w-10 h-10 rounded-full bg-surface-variant flex items-center justify-center text-on-surface-variant">
                                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                        <path d="M15 18l-6-6 6-6" />
                                                    </svg>
                                                </div>
                                                <div className="text-sm text-on-surface-variant">Trước</div>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="flex-1">
                                    {nextChapter ? (
                                        <Link
                                            href={shouldRedirectToAdRef.current && pendingAdRef.current
                                                ? `/xem-quang-cao/${pendingAdRef.current.id}?return=/truyen/${storySlug}/chuong/${nextChapter.slug}&story=${storySlug}&next=${nextChapter.slug}${prevChapter ? `&prev=${prevChapter.slug}` : ''}`
                                                : `/truyen/${storySlug}/chuong/${nextChapter.slug}`}
                                            className="group block p-5 bg-surface-container hover:bg-surface-container-high rounded-xl shadow-md hover:shadow-lg border border-outline-variant transition-all duration-300 hover:scale-[1.02] text-right"
                                            onClick={() => {
                                                // Reset redirect flag after clicking
                                                shouldRedirectToAdRef.current = false;
                                                pendingAdRef.current = null;
                                            }}
                                        >
                                            <div className="flex items-center gap-3 flex-row-reverse">
                                                <div className="flex-shrink-0 w-10 h-10 rounded-full bg-primary flex items-center justify-center text-on-primary group-hover:bg-primary/90 transition-colors">
                                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                        <path d="M9 18l6-6-6-6" />
                                                    </svg>
                                                </div>
                                                <div className="text-sm font-semibold text-on-surface group-hover:text-primary transition-colors">
                                                    Sau
                                                </div>
                                            </div>
                                        </Link>
                                    ) : (
                                        <div className="p-5 bg-surface-container-low rounded-xl border border-outline-variant text-right">
                                            <div className="flex items-center gap-3 flex-row-reverse">
                                                <div className="flex-shrink-0 w-10 h-10 rounded-full bg-surface-variant flex items-center justify-center text-on-surface-variant">
                                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                        <path d="M9 18l6-6-6-6" />
                                                    </svg>
                                                </div>
                                                <div className="text-sm text-on-surface-variant">Sau</div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Bình luận chương (tải khi cuộn tới; ẩn khi chương còn khoá) */}
                    {chapterData?.id && !chapterData.isLocked && (
                        <LazyChapterComments chapterId={chapterData.id} />
                    )}
                </main>
            </div >

            {activePopupAd && (
                <PopupAdOverlay ad={activePopupAd} onClose={() => setActivePopupAd(null)} />
            )}

            {/* Cài đặt đọc */}
            <BottomSheet open={showReaderSettings} onClose={() => setShowReaderSettings(false)} title="Cài đặt đọc">
                <div className="px-5 pb-5 overflow-y-auto">
                    <ReaderSettingsPanel
                        settings={readerSettings}
                        onChange={updateReaderSettings}
                        onReset={resetReaderSettings}
                    />
                </div>
            </BottomSheet>

            {/* Danh sách chương trên mobile */}
            <BottomSheet open={showMobileChapterList} onClose={() => setShowMobileChapterList(false)} title={`Danh sách chương (${sortedChapters.length})`}>
                <div className="px-4 pb-4 flex flex-col min-h-0">
                    {chapterSearchInput}
                    <div
                        id="mobile-chapter-list"
                        className="relative space-y-1 overflow-y-auto max-h-[60vh] chapter-list-scrollbar"
                    >
                        {renderChapterLinks(() => setShowMobileChapterList(false))}
                    </div>
                </div>
            </BottomSheet>

            {/* Floating Action Button with Menu — nâng lên trên bottom nav ở mobile */}
            < div ref={floatingMenuRef} className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-50" >
                {/* Menu Options */}
                {
                    showFloatingMenu && (
                        <div className="absolute bottom-16 right-0 mb-2 bg-surface-container rounded-lg shadow-xl border border-outline-variant p-2 min-w-[200px] animate-in fade-in slide-in-from-bottom-2 duration-200">
                            {/* Danh sách chương — mobile mở drawer */}
                            <div className="md:hidden mb-2 pb-2 border-b border-outline-variant">
                                <button
                                    onClick={() => {
                                        setShowMobileChapterList(true);
                                        setShowFloatingMenu(false);
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-on-surface-variant hover:bg-surface-container-high rounded-lg transition-colors"
                                >
                                    <List size={18} />
                                    <span>Danh sách chương</span>
                                </button>
                            </div>

                            {/* Chapter List Toggle - Desktop Only */}
                            <div className="hidden md:block mb-2 pb-2 border-b border-outline-variant">
                                <button
                                    onClick={() => {
                                        setShowChapterList(!showChapterList);
                                        setShowFloatingMenu(false);
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-on-surface-variant hover:bg-surface-container-high rounded-lg transition-colors"
                                >
                                    <BookOpen size={18} />
                                    <span>{showChapterList ? 'Ẩn danh sách chương' : 'Hiện danh sách chương'}</span>
                                </button>
                            </div>

                            {/* Audio Auto-Scroll Toggle */}
                            <div className="mb-2 pb-2 border-b border-outline-variant">
                                <button
                                    onClick={() => {
                                        setAudioScrollEnabled(!audioScrollEnabled);
                                        setShowFloatingMenu(false);
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-surface-container-high rounded-lg transition-colors"
                                >
                                    <ArrowDown size={18} className={audioScrollEnabled ? 'text-primary' : 'text-on-surface-variant'} />
                                    <span className={audioScrollEnabled ? 'text-primary font-medium' : 'text-on-surface-variant'}>
                                        {audioScrollEnabled ? 'Tắt tự cuộn' : 'Bật tự cuộn'}
                                    </span>
                                    <div className={`ml-auto w-9 h-5 rounded-full transition-colors relative ${audioScrollEnabled ? 'bg-primary' : 'bg-surface-container-highest'}`}>
                                        <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${audioScrollEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                    </div>
                                </button>
                            </div>

                            {/* Cài đặt đọc: cỡ chữ, font, giãn dòng, nền... */}
                            <div className="mb-2 pb-2 border-b border-outline-variant">
                                <button
                                    onClick={() => {
                                        setShowReaderSettings(true);
                                        setShowFloatingMenu(false);
                                    }}
                                    className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-on-surface-variant hover:bg-surface-container-high rounded-lg transition-colors"
                                >
                                    <Type size={18} />
                                    <span>Cài đặt đọc</span>
                                    <span className="ml-auto text-xs text-on-surface-variant">{readerSettings.fontSize}px</span>
                                </button>
                            </div>

                            {/* Chapter Navigation */}
                            <div className="space-y-1">
                                {prevChapter ? (
                                    <Link
                                        href={shouldRedirectToAdRef.current && pendingAdRef.current
                                            ? `/xem-quang-cao/${pendingAdRef.current.id}?return=/truyen/${storySlug}/chuong/${prevChapter.slug}&story=${storySlug}&prev=${prevChapter.slug}${nextChapter ? `&next=${nextChapter.slug}` : ''}`
                                            : `/truyen/${storySlug}/chuong/${prevChapter.slug}`}
                                        onClick={() => {
                                            setShowFloatingMenu(false);
                                            shouldRedirectToAdRef.current = false;
                                            pendingAdRef.current = null;
                                        }}
                                        className="flex items-center gap-3 px-3 py-2.5 text-sm text-on-surface-variant hover:bg-surface-container-high rounded-lg transition-colors"
                                    >
                                        <ChevronLeft size={18} />
                                        <span>Chương trước</span>
                                    </Link>
                                ) : (
                                    <div className="flex items-center gap-3 px-3 py-2.5 text-sm text-on-surface-variant cursor-not-allowed">
                                        <ChevronLeft size={18} />
                                        <span>Chương trước</span>
                                    </div>
                                )}
                                {nextChapter ? (
                                    <Link
                                        href={shouldRedirectToAdRef.current && pendingAdRef.current
                                            ? `/xem-quang-cao/${pendingAdRef.current.id}?return=/truyen/${storySlug}/chuong/${nextChapter.slug}&story=${storySlug}&next=${nextChapter.slug}${prevChapter ? `&prev=${prevChapter.slug}` : ''}`
                                            : `/truyen/${storySlug}/chuong/${nextChapter.slug}`}
                                        onClick={() => {
                                            setShowFloatingMenu(false);
                                            shouldRedirectToAdRef.current = false;
                                            pendingAdRef.current = null;
                                        }}
                                        className="flex items-center gap-3 px-3 py-2.5 text-sm text-on-surface-variant hover:bg-surface-container-high rounded-lg transition-colors"
                                    >
                                        <ChevronRight size={18} />
                                        <span>Chương sau</span>
                                    </Link>
                                ) : (
                                    <div className="flex items-center gap-3 px-3 py-2.5 text-sm text-on-surface-variant cursor-not-allowed">
                                        <ChevronRight size={18} />
                                        <span>Chương sau</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )
                }

                {/* FAB Button */}
                <button
                    onClick={() => setShowFloatingMenu(!showFloatingMenu)}
                    className="w-14 h-14 flex items-center justify-center bg-primary hover:bg-primary/90 rounded-full shadow-lg hover:shadow-xl text-on-primary transition-all duration-200 hover:scale-110 active:scale-95"
                    aria-label={showFloatingMenu ? 'Đóng menu' : 'Mở menu'}
                >
                    {showFloatingMenu ? (
                        <X size={24} className="transition-transform duration-200" />
                    ) : (
                        <Menu size={24} className="transition-transform duration-200" />
                    )}
                </button>
            </div >
        </div >
    );
}
