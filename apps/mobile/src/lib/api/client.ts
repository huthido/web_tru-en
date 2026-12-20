import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/**
 * Bearer-token API client for the mobile app.
 *
 * Why different from the web frontend's client?
 * - Web uses cookie-based auth (`withCredentials: true`) — works because the
 *   browser auto-attaches the HttpOnly refresh cookie.
 * - Mobile has no cookie jar — we persist accessToken + refreshToken in
 *   `expo-secure-store` (encrypted) and inject `Authorization: Bearer <jwt>`
 *   on every request. Refresh is an explicit POST that swaps the pair.
 *
 * Single-flight refresh: while one refresh is in progress, concurrent 401s
 * queue and resume with the new token. Prevents the multi-refresh storm
 * described in apps/frontend/src/lib/api/client.ts.
 */

export interface ApiResponse<T = any> {
    success: boolean;
    data?: T;
    message?: string;
    error?: string;
    timestamp: string;
}

export interface PaginatedResponse<T> {
    data: T[];
    meta: { page: number; limit: number; total: number; totalPages: number };
}

/**
 * Resolved API base URL — includes the `/api` suffix, e.g.
 * `http://10.0.2.2:3009/api`. Sourced from app.config.ts → extra.apiUrl.
 */
export const API_BASE_URL: string =
    (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ??
    'http://10.0.2.2:3009/api';

/** Unwrap the `{ success, data, timestamp }` envelope to the inner payload. */
export function unwrap<T>(res: AxiosResponse<ApiResponse<T>>): T {
    const body = res.data as any;
    // Nhận diện envelope tường minh để `data: null` trả về null thay vì lọt cả
    // object envelope ra ngoài (bug khi dùng `?? res.data`).
    if (body && typeof body === 'object' && 'success' in body && 'data' in body) {
        return body.data as T;
    }
    return body as T;
}

const ACCESS_TOKEN_KEY = 'webtruyen.accessToken';
const REFRESH_TOKEN_KEY = 'webtruyen.refreshToken';

export const tokenStorage = {
    async getAccess(): Promise<string | null> {
        try { return await SecureStore.getItemAsync(ACCESS_TOKEN_KEY); } catch { return null; }
    },
    async getRefresh(): Promise<string | null> {
        try { return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY); } catch { return null; }
    },
    async setPair(access: string, refresh: string) {
        await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, access);
        await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refresh);
    },
    async clear() {
        await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
        await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
    },
};

const VISITOR_ID_KEY = 'webtruyen.visitorId';
let visitorIdCache: string | null = null;

/**
 * Mã khách ẩn danh (ngẫu nhiên, lưu secure-store) gửi kèm mọi request qua
 * header X-Visitor-Id — backend chỉ lưu băm để đếm người đọc thật.
 */
export async function getVisitorId(): Promise<string> {
    if (visitorIdCache) return visitorIdCache;
    try {
        const saved = await SecureStore.getItemAsync(VISITOR_ID_KEY);
        if (saved) {
            visitorIdCache = saved;
            return saved;
        }
    } catch { /* rơi xuống sinh mã mới */ }
    let id = '';
    for (let i = 0; i < 4; i++) id += Math.random().toString(36).slice(2, 10);
    id = `m${id}`;
    visitorIdCache = id;
    try { await SecureStore.setItemAsync(VISITOR_ID_KEY, id); } catch { /* không lưu được cũng không sao */ }
    return id;
}

/** Hook callers can register so the auth context can react to a forced logout. */
let onAuthFailureHandler: (() => void) | null = null;
/** Khách (chưa đăng nhập) thực hiện thao tác ghi cần tài khoản → UI nhắc đăng nhập. */
let onGuestAuthRequiredHandler: (() => void) | null = null;
export function registerGuestAuthRequiredHandler(handler: () => void) {
    onGuestAuthRequiredHandler = handler;
}
export function registerAuthFailureHandler(handler: () => void) {
    onAuthFailureHandler = handler;
}

class ApiClient {
    private client: AxiosInstance;
    private isRefreshing = false;
    private refreshSubscribers: Array<(token: string | null, err?: unknown) => void> = [];

    constructor() {
        this.client = axios.create({
            baseURL: API_BASE_URL,
            timeout: 30000,
            // X-Client-Type tells the backend CookieInterceptor to keep the
            // accessToken/refreshToken in the response body (mobile has no
            // cookie jar) instead of stripping them into HttpOnly cookies.
            headers: { 'Content-Type': 'application/json', 'X-Client-Type': 'mobile' },
        });

        this.setupInterceptors();
    }

    private setupInterceptors() {
        this.client.interceptors.request.use(async (config) => {
            const token = await tokenStorage.getAccess();
            config.headers = config.headers ?? {};
            if (token) (config.headers as any).Authorization = `Bearer ${token}`;
            (config.headers as any)['X-Visitor-Id'] = await getVisitorId();
            return config;
        });

        this.client.interceptors.response.use(
            (response) => response,
            async (error) => {
                const originalRequest = error.config;
                if (!error.response || error.response.status !== 401 || originalRequest._retry) {
                    return Promise.reject(error);
                }

                // Don't try to refresh for auth endpoints themselves.
                const skip = ['/auth/login', '/auth/register', '/auth/refresh'];
                if (skip.some((p) => originalRequest?.url?.includes(p))) {
                    return Promise.reject(error);
                }

                if (this.isRefreshing) {
                    // Queue until the in-flight refresh resolves.
                    return new Promise((resolve, reject) => {
                        this.refreshSubscribers.push((newToken, refreshErr) => {
                            // Refresh lỗi tạm thời → trả đúng lỗi đó (không phải 401) để không bị hiểu là hết phiên.
                            if (!newToken) return reject(refreshErr ?? error);
                            originalRequest.headers.Authorization = `Bearer ${newToken}`;
                            resolve(this.client(originalRequest));
                        });
                    });
                }

                this.isRefreshing = true;
                originalRequest._retry = true;

                try {
                    const refreshToken = await tokenStorage.getRefresh();
                    if (!refreshToken && !(await tokenStorage.getAccess())) {
                        // Khách: không có phiên để làm mới. Chỉ thao tác GHI do người dùng bấm mới cần nhắc đăng nhập;
                        // GET nền thất bại 401 thì im lặng (không spam hộp thoại).
                        if (String(originalRequest?.method ?? 'get').toLowerCase() !== 'get') onGuestAuthRequiredHandler?.();
                        this.notifyRefreshed(null, error);
                        return Promise.reject(error);
                    }

                    const refreshRes = await axios.post(
                        `${this.client.defaults.baseURL}/auth/refresh`,
                        { refreshToken },
                        // Bare axios call — must set X-Client-Type itself so the
                        // backend returns the new accessToken in the body.
                        { timeout: 15000, headers: { 'X-Client-Type': 'mobile' } },
                    );

                    const payload = refreshRes.data?.data ?? refreshRes.data;
                    const newAccess: string | undefined = payload?.accessToken;
                    // Backend's /auth/refresh does not rotate the refresh token,
                    // so fall back to the existing one — always a string here.
                    const newRefresh: string = payload?.refreshToken ?? refreshToken;
                    if (!newAccess) throw new Error('Refresh returned no accessToken');

                    await tokenStorage.setPair(newAccess, newRefresh);
                    this.notifyRefreshed(newAccess);

                    originalRequest.headers.Authorization = `Bearer ${newAccess}`;
                    return this.client(originalRequest);
                } catch (refreshError) {
                    this.notifyRefreshed(null, refreshError);
                    // Chỉ đăng xuất khi server từ chối phiên. Mất mạng / 5xx / 429 (vd. đang deploy)
                    // thì giữ token để lần sau refresh lại.
                    const status = axios.isAxiosError(refreshError) ? refreshError.response?.status : 401;
                    const transient = status === undefined || status >= 500 || status === 429;
                    if (!transient) {
                        await tokenStorage.clear();
                        onAuthFailureHandler?.();
                    }
                    return Promise.reject(refreshError);
                } finally {
                    this.isRefreshing = false;
                }
            },
        );
    }

    private notifyRefreshed(token: string | null, err?: unknown) {
        this.refreshSubscribers.forEach((cb) => cb(token, err));
        this.refreshSubscribers = [];
    }

    get<T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<ApiResponse<T>>> {
        return this.client.get<ApiResponse<T>>(url, config);
    }
    post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<ApiResponse<T>>> {
        return this.client.post<ApiResponse<T>>(url, data, config);
    }
    patch<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<AxiosResponse<ApiResponse<T>>> {
        return this.client.patch<ApiResponse<T>>(url, data, config);
    }
    delete<T = any>(url: string, config?: AxiosRequestConfig): Promise<AxiosResponse<ApiResponse<T>>> {
        return this.client.delete<ApiResponse<T>>(url, config);
    }
}

export const apiClient = new ApiClient();
