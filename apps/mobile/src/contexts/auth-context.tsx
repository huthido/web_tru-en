import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { AuthApi, AuthUser } from '@/lib/api/auth.service';
import { registerAuthFailureHandler, tokenStorage } from '@/lib/api/client';
import { signInWithOAuth, type OAuthProvider } from '@/lib/api/oauth.service';

interface AuthContextValue {
    user: AuthUser | null;
    isAuthenticated: boolean;
    isBooting: boolean;
    login: (emailOrUsername: string, password: string) => Promise<void>;
    signInWith: (provider: OAuthProvider) => Promise<void>;
    signInWithApple: (input: {
        identityToken: string;
        fullName?: { givenName?: string | null; familyName?: string | null };
    }) => Promise<void>;
    logout: () => Promise<void>;
    deleteAccount: (password?: string) => Promise<void>;
    /** Tải lại /auth/me để đồng bộ user sau khi sửa hồ sơ. */
    refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const useAuth = () => {
    const ctx = useContext(AuthContext);
    if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
    return ctx;
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<AuthUser | null>(null);
    const [isBooting, setIsBooting] = useState(true);
    const userRef = useRef<AuthUser | null>(null);
    userRef.current = user;

    // Quay lại foreground mà còn token nhưng chưa có user (lần khởi động gặp server bận): thử lại /auth/me.
    useEffect(() => {
        const sub = AppState.addEventListener('change', async (state) => {
            if (state !== 'active' || userRef.current) return;
            if (!(await tokenStorage.getAccess())) return;
            const me = await AuthApi.me(10000);
            if (me) setUser(me);
        });
        return () => sub.remove();
    }, []);

    // On forced logout from the API client (refresh failed), clear state.
    useEffect(() => {
        registerAuthFailureHandler(() => {
            // Bị buộc đăng xuất giữa chừng thì phải nói rõ (app chỉ về chế độ khách, không tự nhảy màn Đăng nhập).
            if (userRef.current) Alert.alert('Phiên đăng nhập đã hết', 'Vui lòng đăng nhập lại.');
            userRef.current = null;
            setUser(null);
        });
    }, []);

    // Boot: if a token exists, try `/auth/me`. Cheap if it succeeds; clears
    // the token pair if not.
    useEffect(() => {
        let mounted = true;
        (async () => {
            const token = await tokenStorage.getAccess();
            if (!token) {
                if (mounted) setIsBooting(false);
                return;
            }
            // Lần đầu giới hạn 8s để không giữ spinner lâu khi mạng/server chậm.
            const me = await AuthApi.me(8000);
            if (mounted) {
                setUser(me);
                setIsBooting(false);
            }
            // me() trả null cả khi lỗi mạng/5xx. Token còn (interceptor chưa xoá = chưa bị từ chối) thì
            // thử lại Ở NỀN (không chặn màn khởi động) để người dùng tự vào lại khi server hồi phục.
            for (let i = 0; !me && mounted && i < 4 && (await tokenStorage.getAccess()); i++) {
                await new Promise((r) => setTimeout(r, 4000 * (i + 1)));
                const retry = mounted && (await tokenStorage.getAccess()) ? await AuthApi.me(10000) : null;
                if (retry && mounted) {
                    setUser(retry);
                    break;
                }
            }
        })();
        return () => {
            mounted = false;
        };
    }, []);

    const login = useCallback(async (emailOrUsername: string, password: string) => {
        const u = await AuthApi.login({ emailOrUsername, password });
        setUser(u);
    }, []);

    const signInWith = useCallback(async (provider: OAuthProvider) => {
        // signInWithOAuth stores tokens; then we fetch /auth/me to get the user.
        await signInWithOAuth(provider);
        const me = await AuthApi.me();
        if (!me) throw new Error('Không lấy được thông tin tài khoản sau khi đăng nhập.');
        setUser(me);
    }, []);

    const signInWithApple = useCallback(
        async (input: { identityToken: string; fullName?: { givenName?: string | null; familyName?: string | null } }) => {
            const u = await AuthApi.verifyApple(input);
            setUser(u);
        },
        [],
    );

    const logout = useCallback(async () => {
        await AuthApi.logout();
        setUser(null);
    }, []);

    const deleteAccount = useCallback(async (password?: string) => {
        await AuthApi.deleteAccount(password);
        setUser(null);
    }, []);

    const refreshUser = useCallback(async () => {
        const me = await AuthApi.me();
        if (me) setUser(me);
    }, []);

    const value = useMemo<AuthContextValue>(
        () => ({
            user,
            isAuthenticated: !!user,
            isBooting,
            login,
            signInWith,
            signInWithApple,
            logout,
            deleteAccount,
            refreshUser,
        }),
        [user, isBooting, login, signInWith, signInWithApple, logout, deleteAccount, refreshUser],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
