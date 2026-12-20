import type { Ionicons } from '@expo/vector-icons';
import { apiClient, unwrap } from './client';
import { BugReportsApi, type BugReport, type BugSeverity } from './bug-reports.service';

/**
 * Góp ý / phản ánh / báo cáo gửi NGAY TRONG ứng dụng (Google Play Child Safety
 * Standards: "in-app feedback mechanism").
 *
 * Dùng chung hộp thư `/bug-reports` của admin (trang quản trị Báo lỗi + MCP):
 * loại phản hồi được ghi thành tiền tố tiêu đề, mức độ suy ra từ loại — vấn đề
 * an toàn trẻ em luôn là CRITICAL để nổi lên đầu.
 */
export type FeedbackCategory =
    | 'SUGGESTION'
    | 'CHILD_SAFETY'
    | 'CONTENT'
    | 'HARASSMENT'
    | 'BUG'
    | 'OTHER';

export interface FeedbackCategoryOption {
    value: FeedbackCategory;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    severity: BugSeverity;
    placeholder: string;
}

export const FEEDBACK_CATEGORIES: FeedbackCategoryOption[] = [
    {
        value: 'SUGGESTION',
        label: 'Góp ý',
        icon: 'bulb-outline',
        severity: 'LOW',
        placeholder: 'Bạn muốn YÊU cải thiện điều gì?',
    },
    {
        value: 'CHILD_SAFETY',
        label: 'An toàn trẻ em',
        icon: 'shield-checkmark-outline',
        severity: 'CRITICAL',
        placeholder:
            'Mô tả điều bạn thấy: tên truyện / bài đăng / tài khoản liên quan, ở đâu trong ứng dụng, khi nào…',
    },
    {
        value: 'CONTENT',
        label: 'Nội dung vi phạm',
        icon: 'alert-circle-outline',
        severity: 'HIGH',
        placeholder: 'Nội dung nào vi phạm (tên truyện, chương, bài đăng…) và vi phạm điều gì?',
    },
    {
        value: 'HARASSMENT',
        label: 'Quấy rối / lừa đảo',
        icon: 'hand-left-outline',
        severity: 'HIGH',
        placeholder: 'Tài khoản nào, đã làm gì với bạn hoặc người khác?',
    },
    {
        value: 'BUG',
        label: 'Lỗi ứng dụng',
        icon: 'bug-outline',
        severity: 'MEDIUM',
        placeholder: 'Các bước tái hiện lỗi:\n1. Mở màn hình...\n2. Nhấn vào...\n3. Lỗi xảy ra: ...',
    },
    {
        value: 'OTHER',
        label: 'Khác',
        icon: 'chatbox-ellipses-outline',
        severity: 'LOW',
        placeholder: 'Nội dung bạn muốn gửi tới đội ngũ YÊU',
    },
];

/** Độ dài tối thiểu của nội dung — khớp CreateBugReportDto.description. */
export const FEEDBACK_MIN_LENGTH = 10;

export const FeedbackApi = {
    async create(category: FeedbackCategory, message: string, guest = false): Promise<BugReport> {
        const option = FEEDBACK_CATEGORIES.find((c) => c.value === category) ?? FEEDBACK_CATEGORIES[0];
        const text = message.trim();
        const firstLine = text.split(/\r?\n/)[0].trim();
        // Backend giới hạn tiêu đề 200 ký tự.
        const title = `[${option.label}] ${firstLine}`.slice(0, 200);
        return BugReportsApi.create(
            {
                title,
                description: text,
                severity: option.severity,
                pageUrl: `mobile:feedback/${category.toLowerCase()}`,
            },
            guest,
        );
    },

    listMine: () => BugReportsApi.listMine(),
    reply: (id: string, content: string) => BugReportsApi.reply(id, content),
};

export interface StaticPageContent {
    title?: string;
    description?: string;
    content?: string;
}

/** Trang nội dung tĩnh do admin soạn (điều khoản, tiêu chuẩn an toàn trẻ em…). */
export const PagesApi = {
    async get(slug: string): Promise<StaticPageContent | null> {
        const res = await apiClient.get(`/pages/${encodeURIComponent(slug)}`);
        return unwrap<StaticPageContent | null>(res);
    },
};
