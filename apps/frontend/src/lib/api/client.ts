import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { hasSessionHint, setSessionHint } from './session-hint';

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  timestamp: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

const VISITOR_KEY = 'yeu_vid';
let cachedVisitorId: string | null = null;

/** Mã ngẫu nhiên lưu localStorage; trả null khi chạy trên server hoặc bị chặn storage. */
function getVisitorId(): string | null {
  if (typeof window === 'undefined') return null;
  if (cachedVisitorId) return cachedVisitorId;
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      const bytes = new Uint8Array(16);
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      id = '';
      for (let i = 0; i < bytes.length; i++) id += ('0' + bytes[i].toString(16)).slice(-2);
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    cachedVisitorId = id;
    return id;
  } catch {
    return null;
  }
}

class ApiClient {
  private client: AxiosInstance;
  private isRefreshing = false;
  private refreshSubscribers: Array<(failure?: unknown) => void> = [];

  constructor() {
    // 🍎 iOS Safari Fix: Use relative path in production to avoid cross-origin cookies
    // In production: Frontend will proxy /api to backend via Next.js rewrites
    // In development: Use full backend URL
    //
    // Server-side (SSR/generateMetadata) axios cannot resolve a relative
    // baseURL — every request would fail and metadata fell back to
    // "Đang tải...". On the server, call the backend directly:
    // INTERNAL_API_URL (Docker network) → NEXT_PUBLIC_API_URL, same
    // priority as server-settings.ts.
    const isDevelopment = process.env.NODE_ENV === 'development';
    const isServer = typeof window === 'undefined';
    const needsAbsoluteUrl = isDevelopment || isServer;
    const apiUrl = needsAbsoluteUrl
      ? (process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001')
      : ''; // Use relative path in production (browser)

    // Ensure baseURL ends with /api since backend has global prefix 'api'
    const baseURL = needsAbsoluteUrl
      ? (apiUrl.endsWith('/api') ? apiUrl : `${apiUrl}/api`)
      : '/api'; // Relative path - will be proxied by Next.js

    this.client = axios.create({
      baseURL,
      timeout: 30000,
      withCredentials: true,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.setupInterceptors();
  }

  private setupInterceptors() {
    // Request interceptor
    this.client.interceptors.request.use(
      (config) => {
        // Cookies are automatically sent with withCredentials: true
        // Mã khách ẩn danh (chỉ ở trình duyệt) — backend dùng để đếm người đọc
        // thật khác nhau mỗi ngày (POST /statistics/views), không định danh ai.
        const visitorId = getVisitorId();
        if (visitorId && config.headers) {
          (config.headers as any)['X-Visitor-Id'] = visitorId;
        }
        return config;
      },
      (error) => {
        return Promise.reject(error);
      }
    );

    // 🔥 FIXED: Simplified response interceptor - no more race conditions
    this.client.interceptors.response.use(
      (response: AxiosResponse<any>) => {
        // The backend wraps every response in a { success, data, timestamp }
        // envelope (global ResponseInterceptor). Unwrap it here — in ONE place —
        // so every caller can rely on `response.data` being the actual payload,
        // never the envelope. This removes the envelope-vs-raw guesswork that
        // each service used to handle ad-hoc.
        const body = response.data;
        if (
          body &&
          typeof body === 'object' &&
          !Array.isArray(body) &&
          'success' in body &&
          'data' in body
        ) {
          response.data = body.data;
        }
        return response;
      },
      async (error) => {
        const originalRequest = error.config;

        // Handle 401 - Unauthorized
        if (error.response?.status === 401 && !originalRequest._retry) {
          // Skip refresh for login/register/refresh endpoints
          const skipRefreshPaths = ['/auth/login', '/auth/register', '/auth/refresh'];
          const isSkipPath = skipRefreshPaths.some(path => originalRequest?.url?.includes(path));

          if (isSkipPath) {
            return Promise.reject(error);
          }

          // Không có cờ phiên ⇒ chắc chắn là khách: bỏ qua refresh để tránh
          // thêm một request /auth/refresh 401 nữa trong console.
          // Ngoại lệ: server báo rõ "hãy làm mới token" (route công khai thấy cookie refresh_token nhưng access token
          // đã hết hạn) → vẫn refresh dù cờ phiên đã mất (vd. xoá localStorage).
          const d = error.response?.data;
          const recoverable = JSON.stringify(d ?? '').includes('hãy làm mới token');
          if (!hasSessionHint() && !recoverable) {
            return Promise.reject(error);
          }

          // 🔥 FIX: Prevent multiple refresh requests
          if (!this.isRefreshing) {
            this.isRefreshing = true;
            originalRequest._retry = true;

            try {
              // Try to refresh token
              const refreshResponse = await axios.post(
                `${this.client.defaults.baseURL}/auth/refresh`,
                {},
                { withCredentials: true }
              );

              if (refreshResponse.data?.success) {
                this.isRefreshing = false;
                setSessionHint(true);
                // Notify all subscribers
                this.onRefreshSuccess();
                // Retry original request
                return this.client(originalRequest);
              } else {
                // Refresh returned success: false
                throw new Error('Refresh failed');
              }
            } catch (refreshError) {
              this.isRefreshing = false;
              this.onRefreshFailure(refreshError);
              // Chỉ đăng xuất khi server thật sự TỪ CHỐI phiên. Lỗi mạng / 5xx / 429 (vd. đang deploy)
              // thì giữ phiên, request này thất bại và lần sau thử lại.
              if (!ApiClient.isTransient(refreshError)) this.handleAuthFailure();
              return Promise.reject(refreshError);
            }
          } else {
            // 🔥 Queue requests while refreshing
            return new Promise((resolve, reject) => {
              this.subscribeTokenRefresh((failure) => {
                if (failure === undefined) {
                  resolve(this.client(originalRequest));
                } else {
                  // Lỗi tạm thời thì trả đúng lỗi đó (không phải 401) để nơi gọi không coi là hết phiên.
                  reject(ApiClient.isTransient(failure) ? failure : error);
                }
              });
            });
          }
        }

        return Promise.reject(error);
      }
    );
  }

  // 🔥 NEW: Token refresh queue management
  private static isTransient(err: unknown): boolean {
    if (!axios.isAxiosError(err)) return false; // success:false = bị từ chối
    const status = err.response?.status;
    return status === undefined || status >= 500 || status === 429;
  }

  private subscribeTokenRefresh(callback: (failure?: unknown) => void) {
    this.refreshSubscribers.push(callback);
  }

  private onRefreshSuccess() {
    this.refreshSubscribers.forEach(callback => callback());
    this.refreshSubscribers = [];
  }

  private onRefreshFailure(failure: unknown) {
    this.refreshSubscribers.forEach(callback => callback(failure));
    this.refreshSubscribers = [];
  }

  // 🔥 FIXED: Handle auth failure - only logout/redirect when truly unauthorized
  private handleAuthFailure() {
    if (typeof window !== 'undefined') {
      // Refresh thất bại — cookie đã hết hạn. Dọn cờ phiên để lần tải sau
      // không gọi /auth/me nữa (console sạch).
      setSessionHint(false);
      console.info('ℹ️ Phiên đăng nhập đã hết hạn — vui lòng đăng nhập lại nếu cần.');
      const currentPath = window.location.pathname;

      // Define protected routes that require auth
      const protectedRoutes = ['/thu-vien', '/tai-khoan', '/lich-su', '/yeu-thich', '/dang-theo-doi', '/tac-gia', '/quan-tri'];
      const isProtectedRoute = protectedRoutes.some(route => currentPath.startsWith(route));

      // Define public routes that don't need auth
      const publicRoutes = ['/', '/dang-nhap', '/dang-ky', '/bao-tri', '/truyen/', '/stories/', '/tim-kiem', '/categories', '/auth/'];
      const isPublicRoute = publicRoutes.some(route => currentPath === route || currentPath.startsWith(route));

      // 🔥 CRITICAL FIX: Always dispatch logout event to clear state
      window.dispatchEvent(new CustomEvent('auth:logout', { detail: { reason: 'refresh_failed' } }));

      // Only redirect to login if on protected route
      if (isProtectedRoute && !isPublicRoute) {
        window.location.href = '/dang-nhap';
      }
    }
  }

  public get<T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<ApiResponse<T>>> {
    return this.client.get<ApiResponse<T>>(url, config);
  }

  public post<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
  ): Promise<AxiosResponse<ApiResponse<T>>> {
    return this.client.post<ApiResponse<T>>(url, data, config);
  }

  public put<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
  ): Promise<AxiosResponse<ApiResponse<T>>> {
    return this.client.put<ApiResponse<T>>(url, data, config);
  }

  public patch<T = any>(
    url: string,
    data?: any,
    config?: AxiosRequestConfig
  ): Promise<AxiosResponse<ApiResponse<T>>> {
    return this.client.patch<ApiResponse<T>>(url, data, config);
  }

  public delete<T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<ApiResponse<T>>> {
    return this.client.delete<ApiResponse<T>>(url, config);
  }
}

export const apiClient = new ApiClient();