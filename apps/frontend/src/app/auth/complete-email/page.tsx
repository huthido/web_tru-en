'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { authService } from '@/lib/api/auth.service';
import { setSessionHint } from '@/lib/api/session-hint';
import Link from 'next/link';

function CompleteEmailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    const code = searchParams.get('code');
    if (!code) {
      router.push('/dang-nhap');
    }
  }, [searchParams, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email) {
      setError('Vui lòng nhập email');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Email không hợp lệ');
      return;
    }

    setIsSubmitting(true);

    try {
      const code = searchParams.get('code');
      if (!code) {
        throw new Error('Code is missing');
      }

      // Complete email with code (cookies will be set by backend)
      await authService.completeEmail(code, email);

      // Bật cờ phiên — đăng nhập OAuth không đi qua loginMutation.
      setSessionHint(true);

      // Wait a bit for cookies to be set
      await new Promise(resolve => setTimeout(resolve, 300));

      // Verify auth by calling getMe
      const response = await authService.getMe();
      if (response?.data?.user) {
        queryClient.setQueryData(['auth', 'me'], response.data.user);
        queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
        
        setIsSuccess(true);
        setTimeout(() => {
          router.push('/');
        }, 2000);
      } else {
        throw new Error('Failed to get user data');
      }
    } catch (err: any) {
      setError(err.response?.data?.error || err.message || 'Có lỗi xảy ra. Vui lòng thử lại.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-container-low px-4">
      <div className="max-w-md w-full bg-surface-container rounded-lg shadow-lg p-8">
        {!isSuccess ? (
          <>
            <div className="text-center mb-6">
              <div className="w-16 h-16 mx-auto mb-4 bg-primary/10 rounded-full flex items-center justify-center">
                <svg
                  className="w-8 h-8 text-primary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                  />
                </svg>
              </div>
              <h1 className="text-2xl font-bold text-on-surface mb-2">
                Hoàn tất đăng nhập
              </h1>
              <p className="text-on-surface-variant">
                Facebook của bạn không có email. Vui lòng nhập email để hoàn tất đăng nhập.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-on-surface-variant mb-2"
                >
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="your.email@example.com"
                  className="w-full px-4 py-2 border border-outline-variant rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent bg-surface-container text-on-surface placeholder:text-on-surface-variant"
                  required
                  disabled={isSubmitting}
                />
              </div>

              {error && (
                <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
                  <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2 px-4 bg-primary hover:bg-primary/90 text-on-primary font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? 'Đang xử lý...' : 'Hoàn tất'}
              </button>
            </form>

            <div className="mt-4 text-center">
              <Link
                href="/dang-nhap"
                className="text-sm text-primary hover:underline"
              >
                Quay lại đăng nhập
              </Link>
            </div>
          </>
        ) : (
          <div className="text-center">
            <div className="w-16 h-16 mx-auto mb-4 bg-green-100 dark:bg-green-900 rounded-full flex items-center justify-center">
              <svg
                className="w-8 h-8 text-green-600 dark:text-green-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-on-surface mb-2">
              Thành công!
            </h2>
            <p className="text-on-surface-variant mb-4">
              Email đã được cập nhật. Thư xác minh đang được gửi; nếu chưa thấy sau vài phút, hãy gửi lại trong trang Tài khoản. Đang chuyển hướng...
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * `useSearchParams()` buộc Next phải có <Suspense> bao quanh, nếu không lượt
 * prerender tĩnh sẽ ném "should be wrapped in a suspense boundary" và `next
 * build` thoát với mã lỗi — chặn toàn bộ bản deploy.
 */
export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-surface" />}>
      <CompleteEmailContent />
    </Suspense>
  );
}
