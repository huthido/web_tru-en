import { useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import * as Linking from 'expo-linking';
import { navigateToActionUrl } from '@/navigation/navigation-ref';
import { useAuth } from '@/contexts/auth-context';
import { registerForPush } from './registerPush';

/**
 * Component không render UI — chỉ cắm side-effect:
 *
 * 1. Khi user login → gọi `registerForPush()` để xin permission + lưu
 *    Expo push token vào backend.
 * 2. Bấm push (app nền hoặc đang tắt hẳn) → mở đúng màn theo `actionUrl`
 *    qua `navigateToActionUrl` (góp ý, truyện, chương). URL ngoài app thì
 *    mở bằng trình duyệt.
 * 3. Foreground notification handler đã được setup ở App.tsx (alert +
 *    sound + badge bật).
 *
 * Đặt component này bên trong `<AuthProvider>` để có quyền dùng `useAuth`.
 */
export function PushBootstrap() {
    const { user } = useAuth();
    const tokenRef = useRef<string | null>(null);

    useEffect(() => {
        if (!user) return;
        (async () => {
            const t = await registerForPush();
            if (t) tokenRef.current = t;
        })();
    }, [user?.id]);

    useEffect(() => {
        // Mỗi lần bấm chỉ xử lý một lần — lần mở lạnh có thể tới cả qua listener lẫn
        // getLastNotificationResponseAsync.
        const handled = new Set<string>();
        const handle = (response: Notifications.NotificationResponse | null) => {
            if (!response) return;
            const id = response.notification.request.identifier;
            if (handled.has(id)) return;
            handled.add(id);
            const data: any = response.notification.request.content.data ?? {};
            const actionUrl: string | undefined = data?.actionUrl;
            if (!actionUrl) return;
            if (navigateToActionUrl(actionUrl)) return;
            // Không có màn trong app: chỉ mở ra ngoài khi là URL đầy đủ.
            if (/^https?:\/\//.test(actionUrl)) {
                Linking.openURL(actionUrl).catch(() => undefined);
            }
        };

        const sub = Notifications.addNotificationResponseReceivedListener(handle);
        // App đang tắt hẳn, mở lên do bấm push.
        Notifications.getLastNotificationResponseAsync()
            .then(handle)
            .catch(() => undefined);
        return () => sub.remove();
    }, []);

    return null;
}
