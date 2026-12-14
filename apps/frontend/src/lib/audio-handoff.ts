/**
 * Chuyển giao thẻ <audio> ĐANG PHÁT từ trang chương này sang trang chương sau.
 *
 * Vì sao: khi nghe hết chương lúc tắt màn hình / mở app khác, trang chương mới
 * tạo thẻ <audio> mới rồi gọi play() không có thao tác người dùng → iOS Safari
 * (và đôi khi Chrome) chặn, audio dừng ở cuối chương. Thẻ <audio> người dùng đã
 * bấm phát thì được phép phát tiếp nguồn khác ngay trong sự kiện `ended`. Vì vậy
 * trang cũ đổi src sang audio chương sau + play() trên CHÍNH thẻ đó, cất thẻ vào
 * một khung ẩn ngoài cây React (gỡ khỏi document thì trình duyệt tự pause, chuyển
 * chỗ thì không), và trang mới nhận lại thẻ thay vì tạo thẻ mới.
 */

interface Pending {
    el: HTMLAudioElement;
    chapterId: string;
    at: number;
}

let pending: Pending | null = null;
let holder: HTMLDivElement | null = null;
let sweepTimer: ReturnType<typeof setInterval> | null = null;

/** Quá thời gian này mà không trang nào nhận (người dùng đang nhìn màn hình) → dừng. */
const UNCLAIMED_MS = 20_000;

function getHolder(): HTMLDivElement {
    if (!holder || !holder.isConnected) {
        holder = document.createElement('div');
        holder.setAttribute('aria-hidden', 'true');
        holder.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;left:-9999px;top:0;';
        document.body.appendChild(holder);
    }
    return holder;
}

export function disposeAudio(el: HTMLAudioElement) {
    try {
        el.pause();
        el.removeAttribute('src');
        el.load();
    } catch { /* đã gỡ */ }
    el.remove();
}

function stopSweep() {
    if (sweepTimer) {
        clearInterval(sweepTimer);
        sweepTimer = null;
    }
}

/** Gọi trong `ended` SAU khi đã đổi src + play(): cất thẻ chờ trang chương `chapterId`. */
export function handOffAudio(el: HTMLAudioElement, chapterId: string) {
    if (pending && pending.el !== el) disposeAudio(pending.el);
    pending = { el, chapterId, at: Date.now() };
    getHolder().appendChild(el);
    stopSweep();
    // Điều hướng ở nền có thể chậm → chỉ dọn khi người dùng đang xem trang
    // (đã rời sang trang không phải chương đó) mà vẫn chưa ai nhận.
    sweepTimer = setInterval(() => {
        if (!pending) return stopSweep();
        if (document.visibilityState === 'visible' && Date.now() - pending.at > UNCLAIMED_MS) {
            disposeAudio(pending.el);
            pending = null;
            stopSweep();
        }
    }, 5_000);
}

export function isHandedOff(el: HTMLAudioElement | null): boolean {
    return !!el && pending?.el === el;
}

/**
 * Trang chương nhận thẻ đang chờ nếu đúng chương. Có thẻ chờ cho chương KHÁC
 * (người dùng tự bấm sang chương khác) thì dừng nó.
 */
export function takeHandedOffAudio(chapterId: string | undefined): HTMLAudioElement | null {
    if (!pending) return null;
    const p = pending;
    pending = null;
    stopSweep();
    if (chapterId && p.chapterId === chapterId) return p.el;
    disposeAudio(p.el);
    return null;
}
