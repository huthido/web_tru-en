import { useEffect, useRef } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import * as Updates from 'expo-updates';

const BUNDLE_ID = 'com.yeuyeu.webtruyen';
const SKIP_KEY = 'webtruyen.skipStoreVersion';
const CHECK_GAP_MS = 6 * 60 * 60 * 1000; // không kiểm tra quá 1 lần / 6 giờ

/** So sánh phiên bản dạng x.y.z; trả >0 nếu a mới hơn b. */
function cmpVersion(a: string, b: string): number {
    const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
    const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (d !== 0) return d;
    }
    return 0;
}

/** Bản cập nhật OTA (JS) — tải xong thì hỏi khởi động lại. */
async function checkOta(): Promise<boolean> {
    if (__DEV__ || !Updates.isEnabled) return false;
    try {
        const res = await Updates.checkForUpdateAsync();
        if (!res.isAvailable) return false;
        await Updates.fetchUpdateAsync();
        Alert.alert('Có bản cập nhật mới', 'YÊU đã tải xong bản cập nhật. Khởi động lại để dùng ngay?', [
            { text: 'Để sau', style: 'cancel' },
            { text: 'Khởi động lại', onPress: () => Updates.reloadAsync().catch(() => undefined) },
        ]);
        return true;
    } catch {
        return false;
    }
}

/** Bản mới trên App Store (iOS) — cần cài từ cửa hàng. */
async function checkAppStore(): Promise<void> {
    if (Platform.OS !== 'ios' || __DEV__) return;
    try {
        const current = Constants.expoConfig?.version ?? '0.0.0';
        const res = await fetch(`https://itunes.apple.com/lookup?bundleId=${BUNDLE_ID}&country=vn`);
        const json = await res.json();
        const info = json?.results?.[0];
        const latest: string | undefined = info?.version;
        if (!latest || cmpVersion(latest, current) <= 0) return;
        const skipped = await SecureStore.getItemAsync(SKIP_KEY).catch(() => null);
        if (skipped === latest) return;
        const url: string = info.trackViewUrl;
        Alert.alert('Có phiên bản mới', `YÊU ${latest} đã có trên App Store. Cập nhật để có tính năng và bản sửa lỗi mới nhất.`, [
            { text: 'Bỏ qua bản này', style: 'cancel', onPress: () => SecureStore.setItemAsync(SKIP_KEY, latest).catch(() => undefined) },
            { text: 'Cập nhật', onPress: () => url && Linking.openURL(url).catch(() => undefined) },
        ]);
    } catch {
        /* mất mạng — bỏ qua */
    }
}

/** Không render gì; kiểm tra bản cập nhật khi mở app và mỗi lần quay lại app. */
export function UpdatePrompt() {
    const last = useRef(0);
    useEffect(() => {
        const run = async () => {
            const now = Date.now();
            if (now - last.current < CHECK_GAP_MS) return;
            last.current = now;
            const ota = await checkOta();
            if (!ota) await checkAppStore();
        };
        const t = setTimeout(run, 4000); // đợi app ổn định sau khi mở
        const sub = AppState.addEventListener('change', (s) => {
            if (s === 'active') run();
        });
        return () => {
            clearTimeout(t);
            sub.remove();
        };
    }, []);
    return null;
}
