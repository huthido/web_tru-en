import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { authService, LoginRequest, RegisterRequest, ChangePasswordRequest } from '../auth.service';
import { hasSessionHint, setSessionHint } from '../session-hint';
import { rewardsService } from '../rewards.service';

async function unregisterWebPushForThisBrowser(): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) await rewardsService.webPushUnsubscribe(sub.endpoint);
  } catch {
    /* best-effort — không chặn đăng xuất */
  }
}

export const useAuth = () => {
  const router = useRouter();
  const queryClient = useQueryClient();

  // 🔥 SIMPLIFIED: Listen for logout event from interceptor
  useEffect(() => {
    const handleLogout = () => {
      setSessionHint(false);
      queryClient.setQueryData(['auth', 'me'], null);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('auth:logout', handleLogout);
      return () => window.removeEventListener('auth:logout', handleLogout);
    }
  }, [queryClient]);

  // 🔥 FIXED: Get current user - only fetch when needed
  const { data: userData, isLoading, error } = useQuery({
    queryKey: ['auth', 'me'],
    // Chỉ hỏi /auth/me khi trình duyệt này từng đăng nhập (có cờ phiên).
    // Khách vãng lai bỏ qua hẳn → console không còn dòng 401 đỏ.
    enabled: hasSessionHint(),
    queryFn: async () => {
      try {
        // Timeout ngắn: server treo thì báo sớm (thử lại/nút "Thử lại") thay vì giữ màn chờ ~30s mỗi lượt.
        const response = await authService.getMe(8000);
        return response.data?.user;
      } catch (error: any) {
        // 401 = cờ phiên cũ nhưng cookie đã hết hạn. Dọn cờ, coi như khách.
        if (error.response?.status === 401) {
          setSessionHint(false);
          console.info('ℹ️ Phiên đăng nhập đã kết thúc — bạn đang xem với tư cách khách.');
          return null;
        }
        throw error;
      }
    },
    // Lỗi tạm thời (mạng/5xx/429, vd. đang deploy) thì thử lại có backoff; lỗi khác (401 đã xử lý ở trên) không.
    retry: (failureCount, err: any) => {
      const status = err?.response?.status;
      const transient = status === undefined || status >= 500 || status === 429;
      return transient && failureCount < 2;
    },
    retryDelay: (attempt) => Math.min(1500 * 2 ** attempt, 8000),
    retryOnMount: false,
    refetchOnWindowFocus: false, // Don't refetch on window focus
    refetchOnReconnect: false, // Don't refetch on reconnect
    staleTime: 10 * 60 * 1000, // 10 minutes - data stays fresh longer
    gcTime: 15 * 60 * 1000, // 15 minutes
    placeholderData: (previousData) => previousData,
    throwOnError: false,
  });

  // 🔥 Register mutation - handle both verification and auto-login cases
  const registerMutation = useMutation({
    mutationFn: (data: RegisterRequest) => authService.register(data),
    onSuccess: async (response) => {
      // If email verification is required, redirect to success page
      if (response.data?.requiresVerification) {
        router.replace(`/auth/registration-success?email=${encodeURIComponent(response.data.email || '')}`);
      } else if (response.data?.accessToken && response.data?.user) {
        // If no verification required, user is auto-logged in
        setSessionHint(true);
        // Wait for cookies to be set by the interceptor
        await new Promise(resolve => setTimeout(resolve, 800));
        
        // Invalidate all queries to force fresh fetch with new auth
        await queryClient.invalidateQueries();
        
        // Wait a bit more to ensure queries start fetching
        await new Promise(resolve => setTimeout(resolve, 200));
        
        // Redirect to home
        router.replace('/');
      } else {
        // Fallback: redirect to home
        await queryClient.refetchQueries({ queryKey: ['auth', 'me'] });
        router.replace('/');
      }
    },
  });

  // 🔥 FIXED: Login mutation - wait for cookies then invalidate all queries
  const loginMutation = useMutation({
    mutationFn: (data: LoginRequest) => authService.login(data),
    onSuccess: async () => {
      setSessionHint(true);
      // Wait for cookies to be set by the interceptor
      await new Promise(resolve => setTimeout(resolve, 800));

      // Invalidate all queries to force fresh fetch with new auth
      await queryClient.invalidateQueries();

      // Wait a bit more to ensure queries start fetching
      await new Promise(resolve => setTimeout(resolve, 200));

      // Redirect to home
      router.replace('/');
    },
  });

  // Logout mutation
  const logoutMutation = useMutation({
    mutationFn: async () => {
      // Gỡ đăng ký Web Push của trình duyệt này khỏi tài khoản TRƯỚC khi đăng
      // xuất (cần còn phiên) — máy dùng chung không nhận thông báo của người cũ.
      await unregisterWebPushForThisBrowser();
      return authService.logout();
    },
    onSuccess: () => {
      setSessionHint(false);
      queryClient.setQueryData(['auth', 'me'], null);
      // Danh sách bình luận chứa likedByMe của người vừa đăng xuất → tải lại.
      queryClient.invalidateQueries({ queryKey: ['comments'] });
      router.push('/dang-nhap');
    },
  });

  // Change password mutation
  const changePasswordMutation = useMutation({
    mutationFn: (data: ChangePasswordRequest) => authService.changePassword(data),
  });

  // Update email mutation
  const updateEmailMutation = useMutation({
    mutationFn: (email: string) => authService.updateEmail(email),
    onSuccess: async () => {
      await queryClient.refetchQueries({ queryKey: ['auth', 'me'] });
    },
  });

  return {
    user: userData,
    isLoading,
    error,
    isAuthenticated: !!userData,
    // /auth/me lỗi tạm thời (mạng/5xx sau khi đã thử lại): chưa biết đăng nhập hay chưa, KHÔNG phải khách.
    isUnavailable: !userData && !!error,
    retryAuth: () => queryClient.refetchQueries({ queryKey: ['auth', 'me'] }),
    register: registerMutation.mutate,
    registerAsync: registerMutation.mutateAsync,
    isRegistering: registerMutation.isPending,
    login: loginMutation.mutate,
    loginAsync: loginMutation.mutateAsync,
    isLoggingIn: loginMutation.isPending,
    logout: logoutMutation.mutate,
    logoutAsync: logoutMutation.mutateAsync,
    isLoggingOut: logoutMutation.isPending,
    changePassword: changePasswordMutation.mutate,
    changePasswordAsync: changePasswordMutation.mutateAsync,
    isChangingPassword: changePasswordMutation.isPending,
    updateEmail: updateEmailMutation.mutateAsync,
    isUpdatingEmail: updateEmailMutation.isPending,
  };
};