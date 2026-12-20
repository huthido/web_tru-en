import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { flushPendingNavigation, navigationRef } from './navigation-ref';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Alert } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth-context';
import { registerGuestAuthRequiredHandler } from '@/lib/api/client';
import { useAppTheme } from '@/contexts/theme-context';
import type { MainTabsParamList, RootStackParamList } from '@/navigation/types';
import { LoginScreen } from '@/screens/LoginScreen';
import { ForgotPasswordScreen } from '@/screens/ForgotPasswordScreen';
import { HomeScreen } from '@/screens/HomeScreen';
import { SearchScreen } from '@/screens/SearchScreen';
import { ArtFeedScreen } from '@/screens/ArtFeedScreen';
import { PaintingsScreen } from '@/screens/PaintingsScreen';
import { LibraryScreen } from '@/screens/LibraryScreen';
import { FeedbackScreen } from '@/screens/FeedbackScreen';
import { ChildSafetyScreen } from '@/screens/ChildSafetyScreen';
import { ChangePasswordScreen } from '@/screens/ChangePasswordScreen';
import { WalletScreen } from '@/screens/WalletScreen';
import { RewardsScreen } from '@/screens/RewardsScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { GuestProfileScreen } from '@/screens/GuestProfileScreen';
import { BlockedUsersScreen } from '@/screens/BlockedUsersScreen';
import { StoryDetailScreen } from '@/screens/StoryDetailScreen';
import { ReaderScreen } from '@/screens/ReaderScreen';
import { MyStoriesScreen } from '@/screens/author/MyStoriesScreen';
import { CreateStoryScreen } from '@/screens/author/CreateStoryScreen';
import { EditStoryScreen } from '@/screens/author/EditStoryScreen';
import { ChapterListScreen } from '@/screens/author/ChapterListScreen';
import { CreateChapterScreen } from '@/screens/author/CreateChapterScreen';
import { EditChapterScreen } from '@/screens/author/EditChapterScreen';
import { StoryItemsScreen } from '@/screens/author/StoryItemsScreen';
import { RegisterScreen } from '@/screens/RegisterScreen';
import { StoryAnalyticsScreen } from '@/screens/author/StoryAnalyticsScreen';
import { EarningsScreen } from '@/screens/author/EarningsScreen';
import { EligibilityScreen } from '@/screens/author/EligibilityScreen';
import { WithdrawalsScreen } from '@/screens/author/WithdrawalsScreen';
import { TransactionsScreen } from '@/screens/TransactionsScreen';
import { NotificationsScreen } from '@/screens/NotificationsScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { SafetyControlsScreen } from '@/screens/SafetyControlsScreen';
import { EditProfileScreen } from '@/screens/EditProfileScreen';
import { FollowersScreen } from '@/screens/FollowersScreen';
import { UserProfileScreen } from '@/screens/UserProfileScreen';
import { MainTabBar } from '@/components/MainTabBar';
import { MainHeader } from '@/components/MainHeader';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabsParamList>();

/** Route giữ chỗ cho nút "Đăng" — MainTabBar mở bảng Sáng tác thay vì vào màn này. */
function MoreStub() {
    return null;
}

function ArtTab() {
    const { user, isAuthenticated } = useAuth();
    return <ArtFeedScreen currentUserId={user?.id} isLoggedIn={isAuthenticated} />;
}

function ProfileTab() {
    const { isAuthenticated } = useAuth();
    return isAuthenticated ? <ProfileScreen /> : <GuestProfileScreen />;
}

function MainTabs() {
    return (
        <Tab.Navigator
            tabBar={(props) => <MainTabBar {...props} />}
            screenOptions={{
                header: () => <MainHeader />,
            }}
        >
            <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Trang chủ' }} />
            <Tab.Screen name="Stories" component={SearchScreen} options={{ title: 'Truyện' }} />
            <Tab.Screen name="Art" component={ArtTab} options={{ title: 'Mày tao' }} />
            <Tab.Screen name="Paintings" component={PaintingsScreen} options={{ title: 'Tranh' }} />
            <Tab.Screen name="More" component={MoreStub} options={{ title: 'Thêm' }} />
            <Tab.Screen name="Profile" component={ProfileTab} options={{ title: 'Bạn' }} />
        </Tab.Navigator>
    );
}

export const RootNavigator: React.FC = () => {
    const { isAuthenticated, isBooting } = useAuth();
    const { isDark, colors } = useAppTheme();

    // Khách bấm thao tác cần tài khoản (like, theo dõi, bình luận, mua...) → nhắc đăng nhập (tối đa 1 lần / 4 giây).
    const lastPrompt = useRef(0);
    useEffect(() => {
        registerGuestAuthRequiredHandler(() => {
            if (Date.now() - lastPrompt.current < 4000) return;
            lastPrompt.current = Date.now();
            Alert.alert('Cần đăng nhập', 'Hãy đăng nhập để dùng chức năng này.', [
                { text: 'Để sau', style: 'cancel' },
                {
                    text: 'Đăng nhập',
                    onPress: () => {
                        if (navigationRef.isReady()) navigationRef.navigate('Login');
                    },
                },
            ]);
        });
    }, []);

    // Đổi trạng thái đăng nhập:
    //  - Đăng xuất / hết phiên: XOÁ toàn bộ cache truy vấn (lịch sử đọc, thông báo, chương đã mua… của tài khoản cũ
    //    không được lộ cho người dùng chung máy). Các màn chỉ-đăng-nhập tự bị gỡ khỏi ngăn xếp; màn công khai đang mở giữ nguyên.
    //  - Đăng nhập (kể cả OAuth/Apple): làm mới cache (quyền 18+, đã thích/theo dõi…) và CHỈ khi đang ở màn Đăng nhập/Đăng ký
    //    mới reset về trang chủ — khôi phục phiên ngầm (mạng chậm lúc khởi động) không được đá người đang đọc về trang chủ.
    const queryClient = useQueryClient();
    const wasAuthed = useRef(isAuthenticated);
    useEffect(() => {
        if (wasAuthed.current === isAuthenticated) return;
        wasAuthed.current = isAuthenticated;
        if (!isAuthenticated) {
            // resetQueries (không phải clear): báo cho các màn đang mở bỏ dữ liệu cũ ngay, không chờ render lại.
            // Reset TRƯỚC (báo cả observer đã tắt vì enabled=false), rồi mới bỏ các truy vấn không còn ai dùng.
            queryClient.resetQueries();
            queryClient.removeQueries({ type: 'inactive' });
            return;
        }
        queryClient.invalidateQueries();
        if (!navigationRef.isReady()) return;
        const current = navigationRef.getCurrentRoute()?.name;
        if (current === 'Login' || current === 'Register' || current === 'ForgotPassword') {
            navigationRef.resetRoot({ index: 0, routes: [{ name: 'MainTabs' }] });
        }
    }, [isAuthenticated, queryClient]);

    const navTheme = isDark
        ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: colors.background, card: colors.surfaceContainerLow } }
        : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: colors.background, card: colors.primaryContainer } };

    if (isBooting) {
        return (
            <View style={[styles.booting, { backgroundColor: colors.background }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    return (
        <NavigationContainer ref={navigationRef} onReady={flushPendingNavigation} theme={navTheme}>
            <Stack.Navigator
                screenOptions={{
                    headerStyle: { backgroundColor: colors.primaryContainer },
                    headerTintColor: colors.onSurface,
                    headerTitleStyle: {
                        fontFamily: 'BeVietnamPro_700Bold',
                        fontSize: 18,
                    },
                    headerShadowVisible: false,
                }}
            >
                {/* Màn ai cũng vào được (khách xem/đọc/nghe không cần tài khoản) */}
                        <Stack.Screen
                            name="MainTabs"
                            component={MainTabs}
                            options={{ headerShown: false }}
                        />
                        <Stack.Screen
                            name="StoryDetail"
                            component={StoryDetailScreen}
                            options={{ title: 'Chi tiết truyện' }}
                        />
                        <Stack.Screen
                            name="Reader"
                            component={ReaderScreen}
                            options={{ headerShown: false }}
                        />
                        <Stack.Screen
                            name="UserProfile"
                            component={UserProfileScreen}
                            options={{ title: 'Trang cá nhân' }}
                        />
                        <Stack.Screen
                            name="SafetyControls"
                            component={SafetyControlsScreen}
                            options={{ title: 'An toàn & Quyền' }}
                        />
                        <Stack.Screen
                            name="ChildSafety"
                            component={ChildSafetyScreen}
                            options={{ title: 'An toàn trẻ em' }}
                        />
                        <Stack.Screen
                            name="Login"
                            component={LoginScreen}
                            options={{ headerShown: false }}
                        />
                        <Stack.Screen
                            name="ForgotPassword"
                            component={ForgotPasswordScreen}
                            options={{ title: 'Quên mật khẩu' }}
                        />
                        <Stack.Screen
                            name="Register"
                            component={RegisterScreen}
                            options={{ title: 'Đăng ký' }}
                        />
                        <Stack.Screen
                            name="Feedback"
                            component={FeedbackScreen}
                            options={{ title: 'Góp ý & Báo cáo' }}
                        />
                {isAuthenticated ? (
                    <>
                        <Stack.Screen
                            name="MyStories"
                            component={MyStoriesScreen}
                            options={{ title: 'Quản lý truyện của tôi' }}
                        />
                        <Stack.Screen
                            name="CreateStory"
                            component={CreateStoryScreen}
                            options={{ title: 'Tạo truyện mới' }}
                        />
                        <Stack.Screen
                            name="EditStory"
                            component={EditStoryScreen}
                            options={{ title: 'Chỉnh sửa truyện' }}
                        />
                        <Stack.Screen
                            name="ChapterList"
                            component={ChapterListScreen}
                            options={{ title: 'Quản lý chương' }}
                        />
                        <Stack.Screen
                            name="CreateChapter"
                            component={CreateChapterScreen}
                            options={{ title: 'Tạo chương mới' }}
                        />
                        <Stack.Screen
                            name="EditChapter"
                            component={EditChapterScreen}
                            options={{ title: 'Chỉnh sửa chương' }}
                        />
                        <Stack.Screen
                            name="StoryItems"
                            component={StoryItemsScreen}
                            options={{ title: 'Vật phẩm' }}
                        />
                        <Stack.Screen
                            name="StoryAnalytics"
                            component={StoryAnalyticsScreen}
                            options={{ title: 'Thống kê' }}
                        />
                        <Stack.Screen
                            name="Earnings"
                            component={EarningsScreen}
                            options={{ title: 'Trung tâm Kiếm tiền' }}
                        />
                        <Stack.Screen
                            name="Eligibility"
                            component={EligibilityScreen}
                            options={{ title: 'Mở khoá kiếm tiền' }}
                        />
                        <Stack.Screen
                            name="Withdrawals"
                            component={WithdrawalsScreen}
                            options={{ title: 'Rút yêu' }}
                        />
                        <Stack.Screen
                            name="Wallet"
                            component={WalletScreen}
                            options={{ title: 'Ví yêu' }}
                        />
                        <Stack.Screen
                            name="Rewards"
                            component={RewardsScreen}
                            options={{ title: 'Yêu thưởng' }}
                        />
                        <Stack.Screen
                            name="Transactions"
                            component={TransactionsScreen}
                            options={{ title: 'Lịch sử giao dịch' }}
                        />
                        <Stack.Screen
                            name="BlockedUsers"
                            component={BlockedUsersScreen}
                            options={{ title: 'Người đã chặn' }}
                        />
                        <Stack.Screen
                            name="Notifications"
                            component={NotificationsScreen}
                            options={{ title: 'Thông báo' }}
                        />
                        <Stack.Screen
                            name="Settings"
                            component={SettingsScreen}
                            options={{ title: 'Cài đặt' }}
                        />
                        <Stack.Screen
                            name="EditProfile"
                            component={EditProfileScreen}
                            options={{ title: 'Sửa hồ sơ' }}
                        />
                        <Stack.Screen
                            name="Followers"
                            component={FollowersScreen}
                            options={{ title: 'Người theo dõi' }}
                        />
                        <Stack.Screen
                            name="Library"
                            component={LibraryScreen}
                            options={{ title: 'Thư viện' }}
                        />
                        <Stack.Screen
                            name="ChangePassword"
                            component={ChangePasswordScreen}
                            options={{ title: 'Mật khẩu' }}
                        />
                    </>
                ) : null}
            </Stack.Navigator>
        </NavigationContainer>
    );
};

const styles = {
    booting: {
        flex: 1,
        justifyContent: 'center' as const,
        alignItems: 'center' as const,
    },
};
