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
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await apiClient.get('/email-preferences/me');
      return res.data as any as { emailUpdatesEnabled: boolean };
    },
    staleTime: 5 * 60 * 1000,
  });
  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiClient.patch('/email-preferences/me', { enabled });
      return res.data as any as { emailUpdatesEnabled: boolean };
    },
    onSuccess: (result) => {
      queryClient.setQueryData(QUERY_KEY, result);
      showToast(result.emailUpdatesEnabled ? 'Đã bật email cập nhật' : 'Đã tắt email cập nhật', 'success');
    },
    onError: () => showToast('Không lưu được, thử lại sau', 'error'),
  });

  const enabled = data?.emailUpdatesEnabled ?? true;

  return (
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
        disabled={isLoading || mutation.isPending}
        onChange={(e) => mutation.mutate(e.target.checked)}
        className="w-5 h-5 shrink-0 text-primary border-outline-variant rounded focus:ring-primary"
      />
    </div>
  );
}
