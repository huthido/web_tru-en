import 'react-native-gesture-handler';
import React, { useCallback, useEffect } from 'react';
import { Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import mobileAds, { MaxAdContentRating } from 'react-native-google-mobile-ads';
import { requestTrackingPermissionsAsync } from 'expo-tracking-transparency';
import {
    useFonts as useFonts,
    BeVietnamPro_600SemiBold,
    BeVietnamPro_700Bold,
} from '@expo-google-fonts/be-vietnam-pro';
import {
    Inter_400Regular,
    Inter_500Medium,
    Inter_700Bold,
} from '@expo-google-fonts/inter';
import { AuthProvider } from '@/contexts/auth-context';
import { ThemeProvider, useAppTheme } from '@/contexts/theme-context';
import { SafetyProvider } from '@/contexts/safety-context';
import { ListenProvider } from '@/contexts/listen-context';
import { RootNavigator } from '@/navigation';
import { PushBootstrap } from '@/lib/push/PushBootstrap';
import { AgeGateModal } from '@/components/safety/AgeGateModal';
import { UpdatePrompt } from '@/components/UpdatePrompt';

// Giữ splash screen tới khi font load xong — tránh FOUC khi text render system
// font rồi flick sang Be Vietnam Pro sau ~200ms.
SplashScreen.preventAutoHideAsync().catch(() => undefined);

// Foreground notification: vẫn hiển thị alert + sound + badge (mặc định Expo
// im lặng khi app foreground để tránh phá UX). User muốn biết ngay khi có
// donation/comment mới dù đang xem app.
Notifications.setNotificationHandler({
    handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
        shouldShowBanner: true,
        shouldShowList: true,
    }),
});

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 60_000,
            refetchOnWindowFocus: false,
        },
    },
});

async function bootstrapAdMob() {
    // iOS chưa có AdMob App ID → không init SDK (thiếu GADApplicationIdentifier sẽ crash).
    if (Platform.OS === 'ios' && !Constants.expoConfig?.extra?.admobIosEnabled) return;
    try {
        if (Platform.OS === 'ios') {
            await requestTrackingPermissionsAsync();
        }
        // Families Policy — app khai báo là app gia đình (target cả trẻ em), nên:
        //  - maxAdContentRating = G (General) — quảng cáo phù hợp mọi lứa tuổi,
        //    không phải T (Teen / 13+).
        //  - tagForChildDirectedTreatment = true — đúng khai báo "directed to
        //    children" trên Play Console; khiến AdMob giới hạn định dạng/nội dung.
        //  - tagForUnderAgeOfConsent = true — không nhắm quảng cáo personal cũng
        //    như không xử lý dữ liệu trên đối tượng chưa đủ tuổi đồng ý (COPPA/GDPR).
        await mobileAds().setRequestConfiguration({
            maxAdContentRating: MaxAdContentRating.G,
            tagForChildDirectedTreatment: true,
            tagForUnderAgeOfConsent: true,
        });
        await mobileAds().initialize();
    } catch (err) {
        console.warn('[admob] init failed (sẽ không hiển thị AdMob ads):', err);
    }
}

function ThemedStatusBar() {
    const { isDark } = useAppTheme();
    return <StatusBar style={isDark ? 'light' : 'dark'} />;
}

export default function App() {
    const [fontsLoaded] = useFonts({
        BeVietnamPro_600SemiBold,
        BeVietnamPro_700Bold,
        Inter_400Regular,
        Inter_500Medium,
        Inter_700Bold,
    });

    useEffect(() => {
        bootstrapAdMob();
    }, []);

    const onLayoutRootView = useCallback(async () => {
        if (fontsLoaded) {
            await SplashScreen.hideAsync().catch(() => undefined);
        }
    }, [fontsLoaded]);

    if (!fontsLoaded) {
        // Trả về null — splash screen vẫn hiển thị (preventAutoHideAsync).
        return null;
    }

    return (
        <View style={{ flex: 1 }} onLayout={onLayoutRootView}>
            <SafeAreaProvider>
                <QueryClientProvider client={queryClient}>
                    <ThemeProvider>
                        <SafetyProvider>
                            <AuthProvider>
                                <ListenProvider>
                                    <PushBootstrap />
                                    <RootNavigator />
                                    <AgeGateModal />
                                    <UpdatePrompt />
                                    <ThemedStatusBar />
                                </ListenProvider>
                            </AuthProvider>
                        </SafetyProvider>
                    </ThemeProvider>
                </QueryClientProvider>
            </SafeAreaProvider>
        </View>
    );
}
