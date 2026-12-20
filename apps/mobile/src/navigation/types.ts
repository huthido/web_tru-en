import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { FeedbackCategory } from '@/lib/api/feedback.service';

export type RootStackParamList = {
    Login: undefined;
    ForgotPassword: undefined;
    Register: undefined;
    MainTabs: undefined;
    StoryDetail: { slug: string };
    Reader: { storySlug: string; chapterSlug: string; autoPlay?: boolean };
    // Author flows
    MyStories: undefined;
    CreateStory: undefined;
    EditStory: { storyId: string };
    ChapterList: { storyId: string; storySlug: string; storyTitle?: string };
    CreateChapter: { storyId: string; storySlug: string };
    EditChapter: { storyId: string; storySlug: string; chapterId: string };
    StoryItems: { storyId: string; storyTitle?: string };
    StoryAnalytics: { storyId: string; storyTitle?: string };
    Earnings: undefined;
    Eligibility: undefined;
    Withdrawals: undefined;
    Wallet: undefined;
    Rewards: undefined;
    Transactions: undefined;
    Notifications: undefined;
    BlockedUsers: undefined;
    Settings: undefined;
    SafetyControls: undefined;
    EditProfile: undefined;
    Followers: undefined;
    UserProfile: { username: string };
    // Thư viện rời tab bar (PDF fix nav) — truy cập từ Tài khoản.
    Library: undefined;
    // Góp ý & Báo cáo trong ứng dụng (thay màn Báo lỗi cũ) + Tiêu chuẩn an toàn trẻ em.
    Feedback: { category?: FeedbackCategory; /** Mở sẵn cuộc trao đổi (bấm thông báo trả lời). */ openId?: string } | undefined;
    ChildSafety: undefined;
    ChangePassword: undefined;
};

// Thứ tự tab giống web: Trang chủ · Truyện · Mày tao · Tranh · [Thêm] · Bạn.
export type MainTabsParamList = {
    Home: undefined;
    Stories: { sortBy?: 'newest' | 'popular' | 'rating' | 'viewCount'; category?: string } | undefined;
    Art: undefined;
    Paintings: undefined;
    // More chỉ là route giữ chỗ — bấm sẽ mở bảng "Sáng tác" (xem MainTabBar).
    More: undefined;
    Profile: undefined;
};

/** Navigation prop for pushing root-stack screens (StoryDetail / Reader). */
export type RootNavigation = NativeStackNavigationProp<RootStackParamList>;

/** Navigation prop for jumping between bottom tabs from a tab screen. */
export type TabNavigation = BottomTabNavigationProp<MainTabsParamList>;
