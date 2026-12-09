/**
 * Design tokens — Luminous Petal (light) + Vivid Reader (dark).
 * Alias cũ (`bg`, `text`, `textMuted`, `border`) trỏ về tokens mới để screens
 * chưa refactor vẫn chạy.
 */

export const lightColors = {
    // === Luminous Petal tokens (Material Design 3-style) ===
    primary: '#db2777', // warm gray-brown — primary actions, focused borders
    primaryContainer: '#fcf2f6', // soft pink-white — large surface highlights
    onPrimary: '#ffffff',
    onPrimaryContainer: '#746e71',
    primaryFixed: '#eae0e4',
    primaryFixedDim: '#cdc4c8',

    secondary: '#5f5e5e',
    secondaryContainer: '#f4e8ef',
    onSecondary: '#ffffff',
    onSecondaryContainer: '#4b4549',

    tertiary: '#be185d',
    tertiaryContainer: '#fff1f5',
    onTertiary: '#ffffff',
    onTertiaryContainer: '#7b6b72',

    background: '#fcf2f6',
    onBackground: '#1a1c1c',
    surface: '#fcf2f6',
    surfaceDim: '#dadada',
    surfaceBright: '#fcf2f6',
    surfaceContainerLowest: '#ffffff',
    surfaceContainerLow: '#f9f0f5',
    surfaceContainer: '#f4e8ef',
    surfaceContainerHigh: '#eedee8',
    surfaceContainerHighest: '#e7d4e0',
    onSurface: '#1a1c1c',
    onSurfaceVariant: '#4b4549',
    surfaceVariant: '#dcc8d5',
    surfaceTint: '#db2777',
    inverseSurface: '#2f3131',
    inverseOnSurface: '#f1f1f1',
    inversePrimary: '#cdc4c8',

    outline: '#7c7579',
    outlineVariant: '#cdc4c8',

    error: '#ba1a1a',
    errorContainer: '#ffdad6',
    onError: '#ffffff',
    onErrorContainer: '#93000a',

    // === Functional ===
    star: '#FFB300',
    coin: '#F4A100',
    success: '#2E7D32',
    danger: '#ba1a1a',
    overlay: 'rgba(0,0,0,0.5)',
    white: '#FFFFFF',

    // === Backwards-compat alias — đừng dùng cho code mới, refactor screens
    // dần dần sang token chuẩn ở trên. ===
    primaryDark: '#be185d',
    primarySoft: '#fcf2f6',
    bg: '#fcf2f6',
    text: '#1a1c1c',
    textMuted: '#4b4549',
    border: '#cdc4c8',
} as const;

/** Backward-compat alias — code cũ import `colors` vẫn dùng được. */
export const colors = lightColors;

/**
 * Kiểu palette dùng chung cho `makeStyles(colors)` ở các màn/component.
 * Value nới rộng thành `string` để cả `lightColors` lẫn `darkColors` (literal
 * khác nhau) đều gán được vào cùng type — tránh TS2322 ở theme-context.
 */
export type ThemeColors = { readonly [K in keyof typeof lightColors]: string };

/** Dark palette — Vivid Reader (warm dark surface). */
export const darkColors = {
    primary: '#ffffff',
    primaryContainer: '#262626',
    onPrimary: '#000000',
    onPrimaryContainer: '#f5f5f5',
    primaryFixed: '#e5e5e5',
    primaryFixedDim: '#aaaaaa',

    secondary: '#d9d9d9',
    secondaryContainer: '#262626',
    onSecondary: '#000000',
    onSecondaryContainer: '#f5f5f5',

    tertiary: '#e5e5e5',
    tertiaryContainer: '#262626',
    onTertiary: '#000000',
    onTertiaryContainer: '#f5f5f5',

    background: '#000000',
    onBackground: '#f5f5f5',
    surface: '#000000',
    surfaceDim: '#000000',
    surfaceBright: '#2c2c2c',
    surfaceContainerLowest: '#000000',
    surfaceContainerLow: '#0c0c0c',
    surfaceContainer: '#141414',
    surfaceContainerHigh: '#202020',
    surfaceContainerHighest: '#2c2c2c',
    onSurface: '#f5f5f5',
    onSurfaceVariant: '#aaaaaa',
    surfaceVariant: '#2c2c2c',
    surfaceTint: '#ffffff',
    inverseSurface: '#f5f5f5',
    inverseOnSurface: '#141414',
    inversePrimary: '#000000',

    outline: '#737373',
    outlineVariant: '#333333',

    error: '#ffb4ab',
    errorContainer: '#93000a',
    onError: '#690005',
    onErrorContainer: '#ffdad6',

    star: '#FFB300',
    coin: '#F4A100',
    success: '#4CAF50',
    danger: '#ffb4ab',
    overlay: 'rgba(0,0,0,0.65)',
    white: '#FFFFFF',

    primaryDark: '#d9d9d9',
    primarySoft: '#262626',
    bg: '#000000',
    text: '#f5f5f5',
    textMuted: '#aaaaaa',
    border: '#333333',
} as const;

export const spacing = {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
} as const;

export const radius = {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    pill: 999,
} as const;

export const fontSize = {
    xs: 11,
    sm: 13,
    md: 15,
    lg: 17,
    xl: 20,
    xxl: 24,
} as const;

/**
 * Typography presets — apply trực tiếp lên `<Text style={typography.bodyMd}>`.
 * Font family được load qua expo-google-fonts trong App.tsx; nếu chưa load xong,
 * RN fall back sang system font (App.tsx hold splash đến khi sẵn sàng).
 */
export const typography = {
    headlineXl: {
        fontFamily: 'BeVietnamPro_700Bold',
        fontSize: 48,
        lineHeight: 56,
        letterSpacing: -0.96, // -0.02em ở 48px
    },
    headlineLg: {
        fontFamily: 'BeVietnamPro_600SemiBold',
        fontSize: 32,
        lineHeight: 40,
        letterSpacing: -0.32,
    },
    headlineMd: {
        // Mobile heading default (theo design `headline-lg-mobile`)
        fontFamily: 'BeVietnamPro_600SemiBold',
        fontSize: 28,
        lineHeight: 36,
    },
    headlineSm: {
        fontFamily: 'BeVietnamPro_600SemiBold',
        fontSize: 22,
        lineHeight: 28,
    },
    bodyLg: {
        fontFamily: 'Inter_400Regular',
        fontSize: 18,
        lineHeight: 28,
    },
    bodyMd: {
        fontFamily: 'Inter_400Regular',
        fontSize: 16,
        lineHeight: 24,
    },
    bodySm: {
        fontFamily: 'Inter_400Regular',
        fontSize: 14,
        lineHeight: 20,
    },
    labelMd: {
        fontFamily: 'Inter_500Medium',
        fontSize: 14,
        lineHeight: 20,
        letterSpacing: 0.28, // 0.02em
    },
    labelSm: {
        fontFamily: 'Inter_700Bold',
        fontSize: 12,
        lineHeight: 16,
        letterSpacing: 0.6, // 0.05em
        textTransform: 'uppercase' as const,
    },
} as const;

/** Background/text pairs for the chapter reader's theme toggle. */
export const readerThemes = {
    light: { key: 'light', bg: '#fcf2f6', text: '#1a1c1c', muted: '#4b4549' },
    paper: { key: 'paper', bg: '#FFFFFF', text: '#1a1a1a', muted: '#6b6b6b' },
    sepia: { key: 'sepia', bg: '#F3E9D2', text: '#3B2F1B', muted: '#9B8B6A' },
    dark: { key: 'dark', bg: '#15131A', text: '#D9D3DB', muted: '#6E6776' },
} as const;

export type ReaderThemeKey = keyof typeof readerThemes;
