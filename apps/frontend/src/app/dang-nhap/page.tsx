'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { ImageSizes } from '@/utils/image-utils';
import { useAuth } from '@/contexts/auth-context';
import { useTheme } from '@/components/providers/theme-provider';
import { useSettings } from '@/lib/api/hooks/use-settings';

export default function LoginPage() {
  const router = useRouter();
  const { login, isLoggingIn, isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { data: settings } = useSettings();
  const [formData, setFormData] = useState({
    emailOrUsername: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [focusedField, setFocusedField] = useState<string | null>(null);

  // Lỗi trả về từ luồng OAuth (?error=...)
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('error');
    const msgs: Record<string, string> = {
      zalo_not_linked:
        'Tài khoản Zalo này chưa được liên kết. Hãy đăng ký/đăng nhập bằng Google, Facebook hoặc email trước, rồi vào Tài khoản → "Liên kết Zalo".',
      oauth_conflict: 'Email này đã có tài khoản đăng ký bằng mật khẩu. Hãy đăng nhập bằng email và mật khẩu.',
      email_unverified: 'Email này gắn với một tài khoản chưa được xác minh. Hãy đăng nhập bằng cách bạn đã dùng trước đó, hoặc dùng Google/Apple (có xác nhận email).',
      provider_email_unconfirmed: 'Email này đã có tài khoản nhưng nhà cung cấp đăng nhập không xác nhận bạn là chủ email. Hãy đăng nhập bằng cách bạn đã dùng trước đó (Google/Apple/email).',
      account_disabled: 'Tài khoản này đang bị khoá. Vui lòng liên hệ quản trị viên.',
      oauth_failed: 'Đăng nhập thất bại, vui lòng thử lại.',
    };
    if (code && msgs[code]) setError(msgs[code]);
  }, []);

  // 🔥 CRITICAL: Block redirect khi auth đang resolving
  // Redirect to home if already authenticated (but only after auth check complete)
  // CHỈ redirect khi:
  // 1. Auth check hoàn thành (!isAuthLoading && !isLoading)
  // 2. Không đang trong quá trình login (!isLoggingIn)
  // 3. Đã authenticated (isAuthenticated)
  // 4. Vẫn ở trang login (tránh redirect khi đã chuyển trang)
  useEffect(() => {
    // 🔥 CHẶN redirect khi auth đang resolving
    if (isAuthLoading || isLoading || isLoggingIn) {
      return;
    }

    // Chỉ redirect khi đã chắc chắn authenticated
    if (isAuthenticated) {
      const timer = setTimeout(() => {
        // Chỉ redirect nếu vẫn còn ở trang login (tránh redirect lại khi đã ở home)
        if (typeof window !== 'undefined' && window.location.pathname === '/dang-nhap') {
          router.replace('/');
        }
      }, 100); // Giảm delay xuống 100ms vì đã block redirect khi loading

      return () => clearTimeout(timer);
    }
  }, [isAuthenticated, isAuthLoading, isLoading, isLoggingIn, router]);

  // Loading animation on mount
  useEffect(() => {
    const timer = setTimeout(() => setIsLoading(false), 300);
    return () => clearTimeout(timer);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    try {
      // 🔥 FIXED: Pass rememberMe to login
      await login(formData.emailOrUsername, formData.password, rememberMe);
      // Redirect is handled by use-auth hook
    } catch (err: any) {
      setError(err.response?.data?.error || 'Đăng nhập thất bại');
    }
  };

  // Show loading while checking auth or initial loading
  if (isLoading || isAuthLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-container-low transition-colors duration-300">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  // Don't render login form if already authenticated (will redirect)
  if (isAuthenticated) {
    return null;
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-3 md:p-4 bg-surface-container-low transition-colors duration-300">
      {/* Header - Logo and Theme Toggle */}
      <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-4 md:px-6 py-3 md:py-4 bg-surface/90/90 backdrop-blur-md border-b border-outline-variant transition-all duration-300 shadow-sm">
        {/* Logo */}
        <Link
          href="/"
          className="flex items-center transition-all duration-300 hover:opacity-80 hover:scale-105 active:scale-95"
        >
          <div className="relative w-16 h-16 md:w-20 md:h-20 transition-transform duration-300 hover:rotate-12">
            {settings?.siteLogo ? (
              /* Dùng logo cấu hình trong DB — đồng nhất với Header/Sidebar. */
              <OptimizedImage
                src={settings.siteLogo}
                alt={settings.siteName || 'Logo'}
                fill
                objectFit="contain"
                sizes={ImageSizes.logo}
                quality={90}
                placeholder="empty"
                priority
              />
            ) : (
              /* Fallback khi chưa cấu hình siteLogo. */
              <>
                <OptimizedImage
                  src="/HUNGYEUDENLOGO.png"
                  alt="Logo"
                  fill
                  objectFit="contain"
                  sizes={ImageSizes.logo}
                  quality={90}
                  placeholder="empty"
                  priority
                  className="dark:hidden"
                />
                <OptimizedImage
                  src="/HUNGYEULOGO.png"
                  alt="Logo"
                  fill
                  objectFit="contain"
                  sizes={ImageSizes.logo}
                  quality={90}
                  placeholder="empty"
                  priority
                  className="hidden dark:block"
                />
              </>
            )}
          </div>
        </Link>

        {/* Theme Toggle Button */}
        <button
          type="button"
          onClick={toggleTheme}
          className="flex items-center gap-1.5 md:gap-2 px-3 md:px-4 py-1.5 md:py-2 rounded-full border-2 transition-all duration-300 hover:scale-105 active:scale-95 bg-surface-container border-primary shadow-sm hover:shadow-md"
          aria-label="Chuyển đổi giao diện"
        >
          {theme === 'light' ? (
            <>
              <svg width="18" height="18" className="md:w-[20px] md:h-[20px] transition-transform duration-300" viewBox="0 0 20 20" fill="none">
                <path
                  d="M10 3.33333V1.66667M10 18.3333V16.6667M16.6667 10H18.3333M1.66667 10H3.33333M15.7733 4.22667L16.8333 3.16667M3.16667 16.8333L4.22667 15.7733M15.7733 15.7733L16.8333 16.8333M3.16667 3.16667L4.22667 4.22667M14.1667 10C14.1667 12.3012 12.3012 14.1667 10 14.1667C7.69881 14.1667 5.83333 12.3012 5.83333 10C5.83333 7.69881 7.69881 5.83333 10 5.83333C12.3012 5.83333 14.1667 7.69881 14.1667 10Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  className="text-on-surface transition-colors duration-300"
                />
              </svg>
              <span className="text-xs md:text-sm font-medium text-on-surface transition-colors duration-300">
                Sáng
              </span>
            </>
          ) : (
            <>
              <svg width="18" height="18" className="md:w-[20px] md:h-[20px] transition-transform duration-300" viewBox="0 0 20 20" fill="none">
                <path
                  d="M10 3.33333C6.3181 3.33333 3.33333 6.3181 3.33333 10C3.33333 13.6819 6.3181 16.6667 10 16.6667C13.6819 16.6667 16.6667 13.6819 16.6667 10C16.6667 9.17157 16.4958 8.38014 16.1867 7.66667M10 1.66667V3.33333M10 16.6667V18.3333M18.3333 10H16.6667M3.33333 10H1.66667M15.7733 4.22667L14.7133 5.28667M5.28667 14.7133L4.22667 15.7733M15.7733 15.7733L14.7133 14.7133M5.28667 5.28667L4.22667 4.22667"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  className="text-on-surface transition-colors duration-300"
                />
              </svg>
              <span className="text-xs md:text-sm font-medium text-on-surface transition-colors duration-300">
                Tối
              </span>
            </>
          )}
        </button>
      </div>

      {/* Main Content Container */}
      <div className="w-full max-w-[400px] mt-16 md:mt-20 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="flex flex-col gap-4 md:gap-5">
          {/* Title */}
          <h2 className="text-3xl md:text-4xl font-bold text-on-surface transition-colors duration-300">
            Đăng nhập
          </h2>

          {/* Google Button */}
          <button
            type="button"
            onClick={() => {
              const apiUrl = process.env.NODE_ENV === 'development' ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001') : '';
              window.location.href = `${apiUrl}/api/auth/google`;
            }}
            className="w-full h-12 flex items-center justify-center gap-2.5 rounded-[10px] border-2 transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] bg-surface-container border-outline hover:bg-surface-container-high hover:shadow-md group"
          >
            <div className="w-5 h-5 relative transition-transform duration-300 group-hover:scale-110">
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <path
                  d="M19.6 10.2273C19.6 9.51818 19.5364 8.83636 19.4182 8.18182H10V12.05H15.3818C15.15 13.3 14.4455 14.3591 13.3864 15.0682V17.5773H16.6182C18.5091 15.8364 19.6 13.2727 19.6 10.2273Z"
                  fill="#4285F4"
                />
                <path
                  d="M10 20C12.7 20 14.9636 19.1045 16.6182 17.5773L13.3864 15.0682C12.4909 15.6682 11.3455 16.0227 10 16.0227C7.39545 16.0227 5.19091 14.2636 4.40455 11.9H1.06364V14.4909C2.70909 17.7591 6.09091 20 10 20Z"
                  fill="#34A853"
                />
                <path
                  d="M4.40455 11.9C4.20455 11.3 4.09091 10.6591 4.09091 10C4.09091 9.34091 4.20455 8.7 4.40455 8.1V5.50909H1.06364C0.386364 6.85909 0 8.38636 0 10C0 11.6136 0.386364 13.1409 1.06364 14.4909L4.40455 11.9Z"
                  fill="#FBBC05"
                />
                <path
                  d="M10 3.97727C11.4682 3.97727 12.7864 4.46818 13.8227 5.35455L16.6909 2.48636C14.9591 0.904545 12.6955 0 10 0C6.09091 0 2.70909 2.24091 1.06364 5.50909L4.40455 8.1C5.19091 5.73636 7.39545 3.97727 10 3.97727Z"
                  fill="#EA4335"
                />
              </svg>
            </div>
            <span className="text-sm md:text-base font-medium text-on-surface transition-colors duration-300">
              Đăng nhập bằng Google
            </span>
          </button>

          {/* Facebook Button */}
          <button
            type="button"
            onClick={() => {
              const apiUrl = process.env.NODE_ENV === 'development' ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001') : '';
              window.location.href = `${apiUrl}/api/auth/facebook`;
            }}
            className="w-full h-12 flex items-center justify-center gap-2.5 rounded-[10px] border-2 transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] bg-transparent border-outline hover:bg-surface-container-high hover:shadow-md group"
          >
            <div className="w-5 h-5 relative transition-transform duration-300 group-hover:scale-110">
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <path
                  d="M18.3333 10C18.3333 5.4 14.6 1.66667 10 1.66667C5.4 1.66667 1.66667 5.4 1.66667 10C1.66667 14.0167 4.68333 17.35 8.61667 18.1167V12.5H6.66667V10H8.61667V8.08333C8.61667 6.01667 9.85 4.83333 11.7167 4.83333C12.6 4.83333 13.5167 5 13.5167 5V7.16667H12.5333C11.5667 7.16667 11.25 7.75 11.25 8.35V10H13.4167L13.0167 12.5H11.25V18.1167C15.1833 17.35 18.3333 14.0167 18.3333 10Z"
                  fill="#1877F2"
                />
              </svg>
            </div>
            <span className="text-sm md:text-base font-medium text-on-surface transition-colors duration-300">
              Đăng nhập bằng Facebook
            </span>
          </button>

          {/* Zalo Button */}
          <button
            type="button"
            onClick={() => {
              const apiUrl = process.env.NODE_ENV === 'development' ? (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001') : '';
              window.location.href = `${apiUrl}/api/auth/zalo`;
            }}
            className="w-full h-12 flex items-center justify-center gap-2.5 rounded-[10px] border-2 transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] bg-transparent border-outline hover:bg-surface-container-high hover:shadow-md group"
          >
            <span className="w-5 h-5 rounded bg-[#0068FF] text-white text-[11px] font-bold flex items-center justify-center transition-transform duration-300 group-hover:scale-110">
              Z
            </span>
            <span className="text-sm md:text-base font-medium text-on-surface transition-colors duration-300">
              Đăng nhập bằng Zalo
            </span>
          </button>

          <p className="text-xs text-on-surface-variant text-center">
            Đăng nhập bằng Google, Facebook hoặc Zalo lần đầu sẽ tạo tài khoản mới, nghĩa là bạn đồng ý với{' '}
            <Link href="/dieu-khoan" target="_blank" className="text-primary underline">
              Điều khoản sử dụng
            </Link>{' '}
            và{' '}
            <Link href="/quyen-rieng-tu" target="_blank" className="text-primary underline">
              Chính sách bảo mật
            </Link>
            .
          </p>

          {/* Divider */}
          <div className="relative flex items-center my-2">
            <div className="flex-1 border-t border-outline transition-colors duration-300" />
            <div className="px-2 bg-surface-container-low transition-colors duration-300">
              <span className="text-base text-on-surface transition-colors duration-300">
                Hoặc
              </span>
            </div>
            <div className="flex-1 border-t border-outline transition-colors duration-300" />
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            {/* Error Message */}
            {error && (
              <div className="px-4 py-3 rounded-lg border border-red-500 bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-200 transition-all duration-300 animate-in fade-in slide-in-from-top-2 flex items-center gap-2">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <path
                    d="M10 18.3333C14.6024 18.3333 18.3333 14.6024 18.3333 10C18.3333 5.39763 14.6024 1.66667 10 1.66667C5.39763 1.66667 1.66667 5.39763 1.66667 10C1.66667 14.6024 5.39763 18.3333 10 18.3333Z"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M10 6.66667V10"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M10 13.3333H10.0083"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>{error}</span>
              </div>
            )}

            {/* Email Input */}
            <div className="relative">
              <label
                className={`absolute left-3 px-1 text-sm font-medium bg-surface-container-low text-on-surface transition-all duration-300 ${focusedField === 'email' || formData.emailOrUsername
                  ? '-top-2.5 opacity-100'
                  : 'top-3 opacity-0'
                  }`}
              >
                Email hoặc Username
              </label>
              <input
                type="text"
                value={formData.emailOrUsername}
                onChange={(e) => setFormData({ ...formData, emailOrUsername: e.target.value })}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField(null)}
                className="w-full h-12 px-3 rounded-[10px] border-2 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary transition-all duration-300 bg-surface-container border-outline-variant text-on-surface placeholder:text-on-surface-variant hover:border-outline-variant hover:border-outline"
                placeholder="Email hoặc Username"
                required
              />
            </div>

            {/* Password Input */}
            <div className="relative">
              <label
                className={`absolute left-3 px-1 text-sm font-medium bg-surface-container-low text-on-surface transition-all duration-300 z-10 ${focusedField === 'password' || formData.password
                  ? '-top-2.5 opacity-100'
                  : 'top-3 opacity-0'
                  }`}
              >
                Mật khẩu
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField(null)}
                  className="w-full h-12 px-3 pr-12 rounded-[10px] border-2 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary transition-all duration-300 bg-surface-container border-outline-variant text-on-surface placeholder:text-on-surface-variant hover:border-outline-variant hover:border-outline"
                  placeholder="Mật khẩu"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-on-surface-variant transition-all duration-300 hover:text-on-surface hover:scale-110 active:scale-95"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? (
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="transition-transform duration-300">
                      <path
                        d="M10 3.75C5.83333 3.75 2.27417 6.34167 0.833328 10C2.27417 13.6583 5.83333 16.25 10 16.25C14.1667 16.25 17.7258 13.6583 19.1667 10C17.7258 6.34167 14.1667 3.75 10 3.75ZM10 14.1667C7.69917 14.1667 5.83333 12.3008 5.83333 10C5.83333 7.69917 7.69917 5.83333 10 5.83333C12.3008 5.83333 14.1667 7.69917 14.1667 10C14.1667 12.3008 12.3008 14.1667 10 14.1667ZM10 7.5C8.61917 7.5 7.5 8.61917 7.5 10C7.5 11.3808 8.61917 12.5 10 12.5C11.3808 12.5 12.5 11.3808 12.5 10C12.5 8.61917 11.3808 7.5 10 7.5Z"
                        fill="currentColor"
                      />
                    </svg>
                  ) : (
                    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="transition-transform duration-300">
                      <path
                        d="M10 3.75C5.83333 3.75 2.27417 6.34167 0.833328 10C2.27417 13.6583 5.83333 16.25 10 16.25C14.1667 16.25 17.7258 13.6583 19.1667 10C17.7258 6.34167 14.1667 3.75 10 3.75ZM10 14.1667C7.69917 14.1667 5.83333 12.3008 5.83333 10C5.83333 7.69917 7.69917 5.83333 10 5.83333C12.3008 5.83333 14.1667 7.69917 14.1667 10C14.1667 12.3008 12.3008 14.1667 10 14.1667ZM10 7.5C8.61917 7.5 7.5 8.61917 7.5 10C7.5 11.3808 8.61917 12.5 10 12.5C11.3808 12.5 12.5 11.3808 12.5 10C12.5 8.61917 11.3808 7.5 10 7.5Z"
                        fill="currentColor"
                      />
                      <path
                        d="M0.833328 0.833328L19.1667 19.1667"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {/* Stay signed in & Forgot Password */}
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 cursor-pointer group">
                <div className="relative">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="w-5 h-5 rounded border-2 border-outline accent-primary transition-all duration-300 cursor-pointer appearance-none checked:bg-primary checked:border-primary focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                  />
                  {rememberMe && (
                    <svg
                      className="absolute top-0.5 left-0.5 w-4 h-4 text-on-primary pointer-events-none animate-in zoom-in duration-200"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
                <span className="text-base text-on-surface transition-colors duration-300 group-hover:opacity-80">
                  Ghi nhớ đăng nhập
                </span>
              </label>
              <Link
                href="/quen-mat-khau"
                className="text-base text-primary hover:underline transition-all duration-300 hover:text-primary"
              >
                Quên mật khẩu?
              </Link>
            </div>

            {/* Login Button */}
            <button
              type="submit"
              disabled={isLoggingIn}
              className="w-full h-12 flex items-center justify-center gap-2.5 rounded-[10px] text-on-primary font-medium text-lg transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 bg-primary hover:bg-primary/90 shadow-md hover:shadow-lg relative overflow-hidden group"
            >
              {isLoggingIn && (
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent animate-shimmer" />
              )}
              {isLoggingIn ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-2 border-current border-t-transparent" />
                  <span>Đang đăng nhập...</span>
                </>
              ) : (
                <>
                  <svg width="30" height="30" viewBox="0 0 30 30" fill="none" className="transition-transform duration-300 group-hover:translate-x-1">
                    <path
                      d="M3.75 5.625L15 15L26.25 5.625M26.25 5.625H3.75M26.25 5.625V24.375H3.75V5.625"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>Đăng nhập</span>
                </>
              )}
            </button>
          </form>

          {/* Register Link - Only show if registration is allowed */}
          {settings?.allowRegistration !== false && (
            <p className="text-center text-base text-on-surface transition-colors duration-300">
              Chưa có tài khoản?{' '}
              <Link
                href="/dang-ky"
                className="font-medium text-primary hover:underline transition-all duration-300 hover:text-primary"
              >
                Đăng ký ngay
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
