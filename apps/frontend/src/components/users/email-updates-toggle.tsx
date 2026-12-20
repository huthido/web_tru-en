'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useToastContext } from '@/components/providers/toast-provider';

const QUERY_KEY = ['email-preferences', 'me'];

/**
 * Công tắc "Nhận email cập nhật" ở trang tài khoản: email chương mới của
 * truyện đang đọc + báo cáo tuần cho tác giả. Email về tài khoản (xác minh,
 * đặt lại mật khẩu) không phụ thuộc công tắc này.
 */
export function EmailUpdatesToggle() {
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await apiClient.get('/email-preferences/me');
      return res.data as any as { emailUpdatesEnabled: boolean; promoEmailOptIn: boolean };
    },
    staleTime: 5 * 60 * 1000,
  });
  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiClient.patch('/email-preferences/me', { enabled });
      return res.data as any as { emailUpdatesEnabled: boolean };
    },
    onSuccess: (result) => {
      queryClient.setQueryData(QUERY_KEY, (old: any) => ({ ...(old || {}), ...result }));
      showToast(result.emailUpdatesEnabled ? 'Đã bật email cập nhật' : 'Đã tắt email cập nhật', 'success');
    },
    onError: () => showToast('Không lưu được, thử lại sau', 'error'),
  });

  const promoMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiClient.patch('/email-preferences/me/promo', { enabled });
      return res.data as any as { promoEmailOptIn: boolean };
    },
    onSuccess: (result) => {
      queryClient.setQueryData(QUERY_KEY, (old: any) => ({ ...(old || {}), ...result }));
      showToast(result.promoEmailOptIn ? 'Đã đồng ý nhận email quảng bá' : 'Đã tắt email quảng bá', 'success');
    },
    onError: () => showToast('Không lưu được, thử lại sau', 'error'),
  });

  const enabled = data?.emailUpdatesEnabled ?? true;
  const promo = data?.promoEmailOptIn ?? false;
  const unavailable = isLoading || isError || !data;

  if (isError) {
    return (
      <div className="bg-surface-container rounded-2xl shadow-lg p-6 md:p-8 flex items-center justify-between gap-4">
        <p className="text-sm text-on-surface-variant">Không tải được tuỳ chọn email.</p>
        <button type="button" onClick={() => refetch()} className="text-sm font-semibold text-primary underline">
          Thử lại
        </button>
      </div>
    );
  }

  return (
    <>
    <div className="bg-surface-container rounded-2xl shadow-lg p-6 md:p-8 flex items-center justify-between gap-4">
      <div>
        <h2 className="text-base md:text-lg font-bold text-on-surface">Nhận email cập nhật</h2>
        <p className="text-sm text-on-surface-variant mt-1">
          Email khi truyện bạn đang đọc có chương mới, và báo cáo tuần nếu bạn là tác giả. Email về tài khoản vẫn luôn được gửi.
        </p>
      </div>
      <input
        type="checkbox"
        aria-label="Nhận email cập nhật"
        checked={enabled}
        disabled={unavailable || mutation.isPending}
        onChange={(e) => mutation.mutate(e.target.checked)}
        className="w-5 h-5 shrink-0 text-primary border-outline-variant rounded focus:ring-primary"
      />
    </div>
    <div className="bg-surface-container rounded-2xl shadow-lg p-6 md:p-8 flex items-center justify-between gap-4 mt-4">
      <div>
        <h2 className="text-base md:text-lg font-bold text-on-surface">Nhận email quảng bá</h2>
        <p className="text-sm text-on-surface-variant mt-1">
          Gợi ý truyện được đọc nhiều trong tuần (thư có nhãn [QC]). Mặc định tắt; chỉ gửi khi bạn bật, độc lập với công tắc phía trên. Huỷ nhận trong thư sẽ tắt cả hai.
        </p>
      </div>
      <input
        type="checkbox"
        aria-label="Nhận email quảng bá"
        checked={promo}
        disabled={unavailable || promoMutation.isPending}
        onChange={(e) => promoMutation.mutate(e.target.checked)}
        className="w-5 h-5 shrink-0 text-primary border-outline-variant rounded focus:ring-primary"
      />
    </div>
    </>
  );
}
