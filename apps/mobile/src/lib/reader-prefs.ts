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
}

export const DEFAULT_READER_PREFS: ReaderPrefs = { fontSize: 16, lineHeight: 1.625, theme: 'light', autoNext: true, backgroundAudio: false };

export const readerPrefsStorage = {
    async load(): Promise<ReaderPrefs> {
        try {
            const raw = await SecureStore.getItemAsync(KEY);
            return { ...DEFAULT_READER_PREFS, ...(raw ? (JSON.parse(raw) as Partial<ReaderPrefs>) : {}) };
        } catch {
            return DEFAULT_READER_PREFS;
        }
    },
    async save(p: ReaderPrefs): Promise<void> {
        try { await SecureStore.setItemAsync(KEY, JSON.stringify(p)); } catch { /* bỏ qua */ }
    },
};
