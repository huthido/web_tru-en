// @ts-check
/**
 * Expo config (replaces the old static app.json).
 *
 * `extra.apiUrl` is sourced from the EXPO_PUBLIC_API_URL env var so that
 * dev / staging / production builds can point at different backends without
 * editing source. See `.env.example` for the per-platform host cheatsheet.
 *
 * Fallback host targets the Android emulator (10.0.2.2 = host loopback) on
 * the backend's local port (apps/backend/.env → PORT=3009).
 *
 * Native (Android / iOS) only — there is no `web` target: token storage uses
 * expo-secure-store, which has no web implementation.
 *
 * NOTE: kept as plain `.js` (not `.ts`) — EAS Build cloud worker loads this
 * file via Node ESM without a TypeScript transformer, so `import type` /
 * type annotations break the "Read app config" phase.
 */

/** @type {import('expo/config').ExpoConfig} */
const config = {
  // Tên 3 chữ cái — in hoa bắt buộc để không bị lu mờ cạnh các app khác.
  name: 'YÊU',
  slug: 'web-truyen-hungyeu',
  owner: 'huthido.dev',
  version: '1.0.0',
  // 'default' = không khoá hướng. Android 16 (SDK 36) bỏ qua khoá hướng trên
  // thiết bị màn hình lớn và Play Console cảnh báo nếu app còn khai báo, nên
  // mở khoá hẳn thay vì để hệ thống ép ngầm. Layout dùng useWindowDimensions.
  orientation: 'default',
  scheme: 'webtruyen',
  userInterfaceStyle: 'automatic',
  newArchEnabled: true,
  updates: {
    url: 'https://u.expo.dev/582547a6-04e0-49ca-91b9-b58dd2ce428f',
  },
  icon: './assets/icon.png',
  splash: {
    image: './assets/splash.png',
    resizeMode: 'contain',
    // Brand đen trắng: splash nền đen + tim trắng.
    backgroundColor: '#000000',
  },
  // Native only — no web target (expo-secure-store has no web support).
  platforms: ['ios', 'android'],
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.yeuyeu.webtruyen',
    usesAppleSignIn: true,
    icon: './assets/icon.png',
    runtimeVersion: {
      policy: 'appVersion',
    },
    infoPlist: {
      // Nghe truyện nền (mặc định bật trong cài đặt đọc) cần background mode audio.
      // Android: expo-audio ≥ 1.1 tự khai foreground service mediaPlayback.
      UIBackgroundModes: ['audio'],
      // App chỉ dùng HTTPS/TLS chuẩn → khỏi hỏi export compliance mỗi lần upload.
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.yeuyeu.webtruyen',
    // Chọn ảnh bằng trình chọn của hệ thống nên không cần quyền đọc thư viện;
    // Google Play từ chối app xin các quyền này.
    blockedPermissions: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
      // expo-audio tự khai quyền ghi âm; app chỉ PHÁT audio (nghe truyện) —
      // giữ quyền thừa này là thêm một mục phải giải trình với Play (app gia đình).
      'android.permission.RECORD_AUDIO',
    ],
    runtimeVersion: '1.0.0',
    // Vẽ tràn viền (Android 15+ bật mặc định cho app target SDK 35). Khai báo
    // tường minh để prebuild luôn ghi edgeToEdgeEnabled=true vào gradle.properties.
    edgeToEdgeEnabled: true,
    // Không set `androidStatusBar` / `androidNavigationBar`: các key đó sinh ra
    // android:statusBarColor + android:enforceNavigationBarContrast trong
    // styles.xml — đều là attribute đã deprecated từ API 35.
    adaptiveIcon: {
      // Foreground = tim trắng trên nền trong suốt; nền đen ở đây.
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#000000',
    },
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:3009/api',
    // AdMob iOS chỉ bật khi có App ID iOS thật (EXPO_PUBLIC_ADMOB_IOS_APP_ID);
    // thiếu thì iOS không init SDK và không hiện banner AdMob.
    admobIosEnabled: !!process.env.EXPO_PUBLIC_ADMOB_IOS_APP_ID,
    eas: {
      projectId: '582547a6-04e0-49ca-91b9-b58dd2ce428f',
    },
  },
  plugins: [
    'expo-secure-store',
    'expo-apple-authentication',
    [
      'react-native-iap',
      {
        paymentProvider: 'Play Store',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission:
          'App YÊU cần truy cập thư viện ảnh để bạn chọn ảnh bìa cho truyện của mình.',
      },
    ],
    [
      'expo-tracking-transparency',
      {
        userTrackingPermission:
          'App YÊU dùng dữ liệu này để hiển thị quảng cáo phù hợp hơn với sở thích của bạn.',
      },
    ],
    [
      'expo-notifications',
      {
        // Android status-bar icon phải là trắng-trên-trong-suốt.
        icon: './assets/notification-icon.png',
        color: '#000000',
      },
    ],
    // SDK quảng cáo luôn được link vào app, thiếu App ID là văng khi mở → luôn
    // đăng ký plugin; thiếu env thì dùng ID mẫu của Google.
    [
      'react-native-google-mobile-ads',
      {
        androidAppId:
          process.env.EXPO_PUBLIC_ADMOB_ANDROID_APP_ID ||
          'ca-app-pub-3940256099942544~3347511713',
        // SDK được link vào bản iOS: thiếu GADApplicationIdentifier là app
        // văng ngay khi mở. Chưa có App ID thật thì dùng ID mẫu của Google
        // (quảng cáo iOS vẫn tắt, xem extra.admobIosEnabled).
        iosAppId:
          process.env.EXPO_PUBLIC_ADMOB_IOS_APP_ID ||
          'ca-app-pub-3940256099942544~1458002511',
        userTrackingUsageDescription:
          'App YÊU dùng dữ liệu này để hiển thị quảng cáo phù hợp hơn với sở thích của bạn.',
        skAdNetworkItems: [],
      },
    ],
  ],
};

module.exports = config;
