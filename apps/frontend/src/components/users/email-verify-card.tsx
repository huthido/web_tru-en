'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth-context';
import { apiClient } from '@/lib/api/client';

/** Nhắc xác minh email + gửi lại thư, chỉ hiện khi tài khoản có email thật chưa xác minh. */
export function EmailVerifyCard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');

  const email: string = user?.email || '';
  if (!user || user.emailVerified !== false || /@(facebook|zalo)\.placeholder$/i.test(email)) return null;

  const resend = async () => {
    setSending(true);
    setMessage('');
    try {
      // Có thể đã xác minh ở thiết bị khác: tải lại trạng thái trước, thẻ tự ẩn nếu đã xong.
      await queryClient.refetchQueries({ queryKey: ['auth', 'me'] });
      const fresh: any = queryClient.getQueryData(['auth', 'me']);
      if (fresh?.emailVerified === true) return;
      await apiClient.post('/auth/resend-verification', { email });
      setMessage('Đã yêu cầu gửi thư. Hãy kiểm tra hộp thư (cả mục thư rác) sau vài phút; nếu vẫn không thấy, hãy liên hệ hỗ trợ.');
    } catch (err: any) {
      setMessage(
        err?.response?.status === 429
          ? 'Bạn thử quá nhiều lần, vui lòng đợi 1 phút.'
          : 'Không gửi được thư, vui lòng thử lại sau.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-surface-container border border-outline-variant rounded-2xl shadow-lg p-6">
      <h2 className="text-lg font-bold text-on-surface mb-2">Email chưa được xác minh</h2>
      <p className="text-on-surface-variant mb-4 break-words">
        Hãy mở thư xác minh đã gửi tới <strong>{email}</strong>.
      </p>
      <button
        type="button"
        onClick={resend}
        disabled={sending}
        className="px-4 py-2 rounded-lg bg-primary text-on-primary disabled:opacity-60"
      >
        {sending ? 'Đang gửi…' : 'Gửi lại thư xác minh'}
      </button>
      {message && <p className="text-on-surface-variant mt-3">{message}</p>}
    </div>
  );
}
