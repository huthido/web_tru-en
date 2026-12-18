import { apiClient } from './client';

export type BugSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type BugReportStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

/** Một tin trong cuộc trao đổi admin ↔ người gửi. */
export interface BugReportMessage {
  id: string;
  fromAdmin: boolean;
  content: string;
  createdAt: string;
}

export interface BugReport {
  id: string;
  title: string;
  platform: 'WEB' | 'ANDROID' | 'IOS' | 'OTHER';
  severity: BugSeverity;
  status: BugReportStatus;
  createdAt: string;
  resolvedAt?: string | null;
  /** Có ở /bug-reports/mine và hộp thư admin. */
  description?: string;
  messages?: BugReportMessage[];
}

export interface CreateBugReportInput {
  title: string;
  description: string;
  severity?: BugSeverity;
  pageUrl?: string;
  deviceInfo?: string;
}

/** Bản ghi đầy đủ admin nhận được (GET /admin/bug-reports). */
export interface AdminBugReport extends BugReport {
  description: string;
  pageUrl?: string | null;
  deviceInfo?: string | null;
  appVersion?: string | null;
  adminNote?: string | null;
  reporter?: { id: string; username: string; displayName?: string | null } | null;
}

export interface AdminBugReportsResponse {
  data: AdminBugReport[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export const BUG_STATUS_LABELS: Record<BugReportStatus, string> = {
  OPEN: 'Mới',
  IN_PROGRESS: 'Đang xử lý',
  RESOLVED: 'Đã xử lý',
  CLOSED: 'Đã đóng',
};

export const BUG_SEVERITY_LABELS: Record<BugSeverity, string> = {
  LOW: 'Nhẹ',
  MEDIUM: 'Vừa',
  HIGH: 'Nặng',
  CRITICAL: 'Nghiêm trọng',
};

/**
 * Hộp thư Góp ý & Báo lỗi của admin. App mobile gửi mọi góp ý / phản ánh /
 * báo cáo an toàn trẻ em vào đây (tiêu đề có tiền tố loại, vd "[An toàn trẻ em]").
 */
export const adminBugReportsService = {
  list: async (params?: {
    page?: number;
    limit?: number;
    status?: BugReportStatus | '';
    severity?: BugSeverity | '';
  }): Promise<AdminBugReportsResponse> => {
    const r = await apiClient.get<AdminBugReportsResponse>('/admin/bug-reports', {
      params: {
        page: params?.page,
        limit: params?.limit,
        ...(params?.status ? { status: params.status } : {}),
        ...(params?.severity ? { severity: params.severity } : {}),
      },
    });
    return r.data as unknown as AdminBugReportsResponse;
  },

  update: async (id: string, input: { status?: BugReportStatus; adminNote?: string }) => {
    const r = await apiClient.patch(`/admin/bug-reports/${id}`, input);
    return r.data;
  },

  /**
   * Trả lời người gửi — họ nhận thông báo. `notifyError`: NO_REPORTER = tài khoản
   * đã xoá; SEND_FAILED = trả lời đã lưu nhưng tạo thông báo lỗi.
   */
  reply: async (
    id: string,
    content: string,
  ): Promise<{ notified: boolean; notifyError: 'NO_REPORTER' | 'SEND_FAILED' | null }> => {
    const r = await apiClient.post(`/admin/bug-reports/${id}/reply`, { content });
    return r.data as unknown as { notified: boolean; notifyError: 'NO_REPORTER' | 'SEND_FAILED' | null };
  },
};

export const bugReportsService = {
  create: async (input: CreateBugReportInput): Promise<BugReport> => {
    const response = await apiClient.post<BugReport>('/bug-reports', {
      ...input,
      platform: 'WEB',
    });
    // Interceptor đã bóc envelope ở runtime — type của client chưa phản ánh.
    return response.data as unknown as BugReport;
  },

  /** Người gửi nhắn thêm / trả lời lại admin. */
  reply: async (id: string, content: string): Promise<BugReportMessage> => {
    const r = await apiClient.post(`/bug-reports/${id}/messages`, { content });
    return r.data as unknown as BugReportMessage;
  },

  listMine: async (): Promise<BugReport[]> => {
    const response = await apiClient.get<BugReport[]>('/bug-reports/mine');
    const data = response.data as unknown as BugReport[];
    return Array.isArray(data) ? data : [];
  },
};
