import * as SecureStore from 'expo-secure-store';
import type { ReaderThemeKey } from '@/theme';

const KEY = 'webtruyen.readerPrefs';

export interface ReaderPrefs {
    fontSize: number;
    lineHeight: number;
    theme: ReaderThemeKey;
    autoNext: boolean;
    /** Tiếp tục nghe khi thoát app / tắt màn hình. */
    backgroundAudio: boolean;
    /** Phiên bản cấu trúc đã lưu (2 = nghe nền mặc định BẬT). */
    v?: number;
}

const PREFS_VERSION = 2;

export const DEFAULT_READER_PREFS: ReaderPrefs = { fontSize: 16, lineHeight: 1.625, theme: 'light', autoNext: true, backgroundAudio: true, v: PREFS_VERSION };

export const readerPrefsStorage = {
    async load(): Promise<ReaderPrefs> {
        try {
            const raw = await SecureStore.getItemAsync(KEY);
            const saved = raw ? (JSON.parse(raw) as Partial<ReaderPrefs>) : {};
            // Bản cũ lưu sẵn backgroundAudio=false (mặc định cũ) — chuyển sang
            // mặc định BẬT một lần; ai tắt sau đó thì giữ lựa chọn của họ.
            if ((saved.v ?? 1) < PREFS_VERSION) {
                delete saved.backgroundAudio;
                saved.v = PREFS_VERSION;
            }
            return { ...DEFAULT_READER_PREFS, ...saved };
        } catch {
            return DEFAULT_READER_PREFS;
        }
    },
    async save(p: ReaderPrefs): Promise<void> {
        try { await SecureStore.setItemAsync(KEY, JSON.stringify(p)); } catch { /* bỏ qua */ }
    },
};
