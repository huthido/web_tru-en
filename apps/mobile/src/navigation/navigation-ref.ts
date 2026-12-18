import { createNavigationContainerRef } from '@react-navigation/native';
import type { RootStackParamList } from './types';

/**
 * Ref điều hướng toàn cục — cho code ngoài cây màn hình (vd bấm push) chuyển màn.
 * App không dùng `linking` của React Navigation nên push phải đi đường này.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

type Target = { [K in keyof RootStackParamList]: { name: K; params: RootStackParamList[K] } }[keyof RootStackParamList];

/**
 * Đổi `actionUrl` (đường dẫn web của thông báo) thành màn trong app.
 * Trả null khi app chưa có màn tương ứng.
 */
export function routeForActionUrl(actionUrl?: string | null): Target | null {
    if (!actionUrl) return null;
    // Bỏ phần domain nếu là URL đầy đủ (https://yeuyeu.net/...).
    const path = actionUrl.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '');

    // Admin trả lời góp ý → /bao-loi?id=<id>&m=<mã tin>
    const fb = path.match(/^\/bao-loi(?:\?id=([^&#]+))?/);
    if (fb) {
        return { name: 'Feedback', params: fb[1] ? { openId: decodeURIComponent(fb[1]) } : undefined };
    }

    const m = path.match(/\/truyen\/([^/?#]+)(?:\/chuong\/([^/?#]+))?/);
    if (m) {
        return m[2]
            ? { name: 'Reader', params: { storySlug: m[1], chapterSlug: m[2] } }
            : { name: 'StoryDetail', params: { slug: m[1] } };
    }
    return null;
}

// actionUrl tới khi NavigationContainer chưa sẵn sàng (app mở lạnh từ push).
let pending: string | null = null;

/** Điều hướng theo actionUrl; chưa sẵn sàng thì giữ lại, `flushPendingNavigation` sẽ chạy. */
export function navigateToActionUrl(actionUrl?: string | null): boolean {
    const target = routeForActionUrl(actionUrl);
    if (!target) return false;
    if (!navigationRef.isReady()) {
        pending = actionUrl ?? null;
        return true;
    }
    // Màn chỉ đăng ký khi đã đăng nhập (vd Feedback) — chưa có thì bỏ qua thay vì báo lỗi.
    const names = navigationRef.getRootState()?.routeNames ?? [];
    if (!names.includes(target.name)) return false;
    (navigationRef.navigate as (name: string, params?: object) => void)(target.name, target.params ?? undefined);
    return true;
}

/** Gọi ở `onReady` của NavigationContainer. */
export function flushPendingNavigation() {
    if (!pending) return;
    const url = pending;
    pending = null;
    navigateToActionUrl(url);
}
