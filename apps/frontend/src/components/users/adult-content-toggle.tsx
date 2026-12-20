'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useToastContext } from '@/components/providers/toast-provider';

const QUERY_KEY = ['users', 'me', 'adult-content'];

/**
 * Công tắc "Xem nội dung người lớn (18+)" ở trang tài khoản. Mặc định TẮT: truyện, ảnh, tranh gắn nhãn 18+
 * bị ẩn. Bật = tự xác nhận đã đủ 18 tuổi. Bật xong làm mới mọi danh sách để nội dung hiện đúng.
 */
export function AdultContentToggle() {
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await apiClient.get('/users/me/adult-content');
      return res.data as any as { allowAdultContent: boolean };
    },
    staleTime: 5 * 60 * 1000,
  });
  const mutation = useMutation({
    mutationFn: async (allow: boolean) => {
      const res = await apiClient.patch('/users/me/adult-content', { allow });
      return res.data as any as { allowAdultContent: boolean };
    },
    onSuccess: async (result) => {
      queryClient.setQueryData(QUERY_KEY, result);
      // Danh sách truyện/ảnh/tranh đã cache theo quyền cũ.
      await queryClient.invalidateQueries();
      showToast(result.allowAdultContent ? 'Đã bật xem nội dung 18+' : 'Đã tắt xem nội dung 18+', 'success');
    },
    onError: () => showToast('Không lưu được, thử lại sau', 'error'),
  });

  const enabled = data?.allowAdultContent ?? false;

  const onChange = (checked: boolean) => {
    if (checked && !window.confirm('Bạn xác nhận đã đủ 18 tuổi và muốn xem nội dung dành cho người lớn?')) return;
    mutation.mutate(checked);
  };

  return (
    <div className="bg-surface-container rounded-2xl shadow-lg p-6 md:p-8 flex items-center justify-between gap-4">
      <div>
        <h2 className="text-base md:text-lg font-bold text-on-surface">Xem nội dung người lớn (18+)</h2>
        <p className="text-sm text-on-surface-variant mt-1">
          Hiện truyện, ảnh và tranh được gắn nhãn 18+. Chỉ bật nếu bạn đã đủ 18 tuổi.
        </p>
        {isError && (
          <p className="text-sm text-red-500 mt-1">
            Không đọc được cài đặt.{' '}
            <button type="button" onClick={() => refetch()} className="underline">Thử lại</button>
          </p>
        )}
      </div>
      <input
        type="checkbox"
        aria-label="Xem nội dung người lớn (18+)"
        checked={enabled}
        disabled={isLoading || isError || mutation.isPending}
        onChange={(e) => onChange(e.target.checked)}
        className="w-5 h-5 shrink-0 text-primary border-outline-variant rounded focus:ring-primary"
      />
    </div>
  );
}
