import { apiClient, unwrap } from './client';
import type { CoinPackage, CoinTransaction, TransactionType, UserWallet } from './types';

export interface TransactionHistoryParams {
    page?: number;
    limit?: number;
    types?: TransactionType[];
    startDate?: string; // ISO 8601
    endDate?: string;
}

export interface TransactionHistoryResult {
    items: CoinTransaction[];
    total: number;
    page: number;
    limit: number;
}

export interface EarningsBreakdown {
    /** Doanh thu gross trước phí. */
    totalGross: number;
    /** Tiền đã trừ phí nền tảng — tác giả nhận thực. */
    totalNet: number;
    /** Phần phí nền tảng (gross - net). */
    totalPlatformFee: number;
    /** Tỉ lệ phí hiện tại tính theo phần trăm (vd 30 = 30%). */
    platformFeePercent: number;
    /** Số lượt ủng hộ (chỉ /wallet/donations/me). */
    donationCount?: number;
    /** Số lượt mua (chỉ chapter-sales / story-sales). */
    salesCount?: number;
}

export interface TodayEarnings {
    donationNet: number;
    chapterNet: number;
    storyNet: number;
    total: number;
    counts?: { donations: number; chapterSales: number; storySales: number };
}

export type WithdrawalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'PROCESSING' | 'COMPLETED';

export interface Withdrawal {
    id: string;
    userId: string;
    amount: number;
    status: WithdrawalStatus;
    /** Backend (WithdrawalRequest) trả bankAccountNumber / bankAccountName. */
    bankAccountNumber?: string | null;
    bankAccountName?: string | null;
    /** @deprecated trường cũ — backend không có. */
    bankAccount?: string | null;
    bankName?: string | null;
    /** Ghi chú của admin / lý do từ chối. */
    note?: string | null;
    reviewerNotes?: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface WithdrawalRequestInput {
    amount: number;
    bankName: string;
    bankAccountNumber: string;
    bankAccountName: string;
}

export const WalletApi = {
    /** Số dư + cờ lock của user đang đăng nhập. */
    async getBalance(): Promise<UserWallet> {
        const res = await apiClient.get('/wallet/balance');
        return unwrap<UserWallet>(res);
    },

    /** Tặng yêu cho tác giả (giống web: POST /wallet/donate). */
    async donate(data: { authorId: string; storyId?: string; amount: number; message?: string }): Promise<void> {
        await apiClient.post('/wallet/donate', data);
    },

    /** Lịch sử giao dịch — pagination + filter type/date. */
    async getHistory(params: TransactionHistoryParams = {}): Promise<TransactionHistoryResult> {
        const qs = new URLSearchParams();
        if (params.page) qs.set('page', String(params.page));
        if (params.limit) qs.set('limit', String(params.limit));
        if (params.types && params.types.length > 0) qs.set('type', params.types.join(','));
        if (params.startDate) qs.set('startDate', params.startDate);
        if (params.endDate) qs.set('endDate', params.endDate);
        const url = qs.toString() ? `/wallet/history?${qs.toString()}` : '/wallet/history';
        const res = await apiClient.get(url);
        return (
            unwrap<TransactionHistoryResult>(res) ?? { items: [], total: 0, page: 1, limit: 20 }
        );
    },

    /** Các gói yêu đang bán (public — không cần auth). */
    async listCoinPackages(): Promise<CoinPackage[]> {
        const res = await apiClient.get('/payments/coin-packages');
        return unwrap<CoinPackage[]>(res) ?? [];
    },

    // ─── Author earnings ────────────────────────────────────────────────

    async myDonations(): Promise<EarningsBreakdown> {
        const res = await apiClient.get('/wallet/donations/me');
        return unwrap<EarningsBreakdown>(res);
    },

    async myChapterSales(): Promise<EarningsBreakdown> {
        const res = await apiClient.get('/wallet/chapter-sales/me');
        return unwrap<EarningsBreakdown>(res);
    },

    async myStorySales(): Promise<EarningsBreakdown> {
        const res = await apiClient.get('/wallet/story-sales/me');
        return unwrap<EarningsBreakdown>(res);
    },

    async myTodayEarnings(): Promise<TodayEarnings> {
        const res = await apiClient.get('/wallet/today-earnings/me');
        return unwrap<TodayEarnings>(res);
    },

    // ─── Withdrawals ────────────────────────────────────────────────────

    async myWithdrawals(): Promise<Withdrawal[]> {
        const res = await apiClient.get('/wallet/withdrawals/me');
        return unwrap<Withdrawal[]>(res) ?? [];
    },

    async requestWithdrawal(input: WithdrawalRequestInput): Promise<Withdrawal> {
        const res = await apiClient.post('/wallet/withdrawals', input);
        return unwrap<Withdrawal>(res);
    },
};
