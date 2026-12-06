'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { apiClient } from '@/lib/api/client';

type State = 'confirm' | 'working' | 'unsubscribed' | 'resubscribed' | 'error';

/**
 * Trang đích của link "Huỷ nhận email cập nhật" trong thư. Không cần đăng nhập
 * (xác thực bằng token trong link). Phải bấm nút xác nhận mới huỷ — nếu huỷ
 * ngay khi mở trang thì bộ quét link của hộp thư có thể tự huỷ thay người dùng.
 */
export function UnsubscribeClient() {
  const params = useSearchParams();
  const u = params?.get('u') || '';
  const t = params?.get('t') || '';
  const [state, setState] = useState<State>(u && t ? 'confirm' : 'error');

  const unsubscribe = () => {
    setState('working');
    apiClient
      .post('/email-preferences/unsubscribe', { u, t })
      .then(() => setState('unsubscribed'))
      .catch(() => setState('error'));
  };

  const resubscribe = () => {
    setState('working');
    apiClient
      .post('/email-preferences/resubscribe', { u, t })
      .then(() => setState('resubscribed'))
      .catch(() => setState('error'));
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md bg-surface-container rounded-2xl p-8 text-center shadow-sm">
        {state === 'working' && <p className="text-on-surface-variant">Đang xử lý…</p>}

        {state === 'confirm' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">Huỷ nhận email cập nhật?</h1>
            <p className="text-sm text-on-surface-variant mb-6">
              Bạn sẽ không còn nhận email về chương mới hay báo cáo tuần. Email quan trọng về tài khoản (xác minh, đặt lại mật khẩu) vẫn được gửi.
            </p>
            <button
              type="button"
              onClick={unsubscribe}
              className="px-5 py-2.5 rounded-lg bg-primary text-on-primary font-medium hover:bg-primary/90"
            >
              Huỷ nhận email
            </button>
          </>
        )}

        {state === 'unsubscribed' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">Đã huỷ nhận email cập nhật</h1>
            <p className="text-sm text-on-surface-variant mb-6">
              Bạn sẽ không còn nhận email về chương mới hay báo cáo tuần.
            </p>
            <button
              type="button"
              onClick={resubscribe}
              className="px-5 py-2.5 rounded-lg bg-surface-container-high text-on-surface font-medium hover:bg-surface-container-highest"
            >
              Bấm nhầm? Nhận lại
            </button>
          </>
        )}

        {state === 'resubscribed' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">Đã bật lại email cập nhật</h1>
            <p className="text-sm text-on-surface-variant mb-6">Bạn sẽ tiếp tục nhận email khi truyện đang đọc có chương mới.</p>
          </>
        )}

        {state === 'error' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">Liên kết không hợp lệ</h1>
            <p className="text-sm text-on-surface-variant mb-6">
              Liên kết huỷ nhận đã hỏng hoặc không đầy đủ. Bạn có thể đăng nhập và tắt email cập nhật trong phần Cài đặt tài khoản.
            </p>
          </>
        )}

        <div className="mt-2">
          <Link href="/" className="text-sm font-semibold text-primary hover:underline">
            Về trang chủ
          </Link>
        </div>
      </div>
    </main>
  );
}
