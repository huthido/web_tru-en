'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { apiClient } from '@/lib/api/client';

type State = 'confirm' | 'working' | 'unsubscribed' | 'resubscribed' | 'error' | 'retry';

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
  // Giá trị "email cập nhật" trước khi huỷ — để "Nhận lại" không bật email người dùng đã tự tắt.
  const [previous, setPrevious] = useState<boolean | null>(true);
  const [lastAction, setLastAction] = useState<'unsubscribe' | 'resubscribe'>('unsubscribe');

  // 400 = liên kết sai/hết hạn; lỗi mạng, 429, 5xx = tạm thời, cho thử lại.
  const failed = (err: any) => setState(err?.response?.status === 400 ? 'error' : 'retry');

  const unsubscribe = () => {
    setLastAction('unsubscribe');
    setState('working');
    apiClient
      .post('/email-preferences/unsubscribe', { u, t })
      .then((res: any) => {
        const prev = res?.data?.previousEmailUpdates;
        // null = server không xác định được trạng thái trước đó → không cho "Nhận lại" (tránh nói sai).
        setPrevious(prev === null ? null : typeof prev === 'boolean' ? prev : true);
        setState('unsubscribed');
      })
      .catch(failed);
  };

  const resubscribe = () => {
    setLastAction('resubscribe');
    setState('working');
    apiClient
      .post('/email-preferences/resubscribe', { u, t, emailUpdates: previous ?? true })
      .then(() => setState('resubscribed'))
      .catch(failed);
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="w-full max-w-md bg-surface-container rounded-2xl p-8 text-center shadow-sm">
        {state === 'working' && <p className="text-on-surface-variant">Đang xử lý…</p>}

        {state === 'confirm' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">Huỷ nhận email cập nhật?</h1>
            <p className="text-sm text-on-surface-variant mb-6">
              Bạn sẽ không còn nhận email về chương mới, báo cáo tuần, và cả email quảng bá (thư có nhãn [QC]). Email quan trọng về tài khoản (xác minh, đặt lại mật khẩu) vẫn được gửi.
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
              Bạn sẽ không còn nhận email về chương mới, báo cáo tuần hay email quảng bá. &ldquo;Nhận lại&rdquo; chỉ bật lại email cập nhật; muốn nhận lại email quảng bá, hãy bật ở Cài đặt tài khoản.
            </p>
            {previous === null && (
              <p className="text-sm text-on-surface-variant mb-6">
                Không xác định được trạng thái email cập nhật trước khi huỷ. Nếu muốn nhận lại, hãy bật trong Cài đặt tài khoản.
              </p>
            )}
            {previous !== null && <button
              type="button"
              onClick={resubscribe}
              className="px-5 py-2.5 rounded-lg bg-surface-container-high text-on-surface font-medium hover:bg-surface-container-highest"
            >
              Bấm nhầm? Nhận lại
            </button>}
          </>
        )}

        {state === 'resubscribed' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">
              {previous ? 'Đã bật lại email cập nhật' : 'Đã khôi phục như trước khi huỷ'}
            </h1>
            <p className="text-sm text-on-surface-variant mb-6">
              {previous
                ? 'Bạn sẽ tiếp tục nhận email khi truyện đang đọc có chương mới. Email quảng bá vẫn tắt.'
                : 'Đã khôi phục như trước khi huỷ (email cập nhật vẫn tắt theo lựa chọn của bạn). Email quảng bá vẫn tắt.'}
            </p>
          </>
        )}

        {state === 'retry' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">Chưa xử lý được</h1>
            <p className="text-sm text-on-surface-variant mb-6">
              Có lỗi tạm thời (mạng hoặc máy chủ đang bận). Chưa xác nhận được yêu cầu đã được lưu hay chưa, vui lòng thử lại.
            </p>
            <button
              type="button"
              onClick={lastAction === 'unsubscribe' ? unsubscribe : resubscribe}
              className="px-5 py-2.5 rounded-lg bg-primary text-on-primary font-medium hover:bg-primary/90"
            >
              Thử lại
            </button>
          </>
        )}

        {state === 'error' && (
          <>
            <h1 className="text-xl font-bold text-on-surface mb-2">Liên kết không hợp lệ</h1>
            <p className="text-sm text-on-surface-variant mb-6">
              Liên kết huỷ nhận đã hỏng hoặc không đầy đủ. Bạn có thể đăng nhập và tắt cả &ldquo;Nhận email cập nhật&rdquo; lẫn &ldquo;Nhận email quảng bá&rdquo; trong phần Cài đặt tài khoản.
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
