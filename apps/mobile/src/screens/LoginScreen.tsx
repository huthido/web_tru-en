import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import { AuthApi } from '@/lib/api/auth.service';
import type { OAuthProvider } from '@/lib/api/oauth.service';
import type { RootNavigation } from '@/navigation/types';

/** Bố cục khớp trang /dang-nhap trên web: Đăng nhập → Google → Facebook → Hoặc → form → Đăng ký ngay. */
export const LoginScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const insets = useSafeAreaInsets();
    const { refreshUser, signInWith, signInWithApple } = useAuth();
    const nav = useNavigation<RootNavigation>();
    const [emailOrUsername, setEmailOrUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const [focused, setFocused] = useState<'email' | 'password' | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [appleAvailable, setAppleAvailable] = useState(false);

    useEffect(() => {
        if (Platform.OS !== 'ios') return;
        AppleAuthentication.isAvailableAsync()
            .then((ok) => setAppleAvailable(ok))
            .catch(() => setAppleAvailable(false));
    }, []);

    const submit = async () => {
        setError(null);
        if (!emailOrUsername.trim() || !password) {
            setError('Vui lòng nhập email/username và mật khẩu.');
            return;
        }
        setBusy(true);
        try {
            await AuthApi.login({ emailOrUsername: emailOrUsername.trim(), password, rememberMe });
            await refreshUser();
        } catch (e: any) {
            setError(e?.response?.data?.error || e?.response?.data?.message || e?.message || 'Đăng nhập thất bại');
        } finally {
            setBusy(false);
        }
    };

    const handleOAuth = async (provider: OAuthProvider) => {
        setError(null);
        setBusy(true);
        try {
            await signInWith(provider);
        } catch (e: any) {
            const msg = e?.message || 'Lỗi không xác định';
            // Người dùng tự huỷ — không báo lỗi.
            if (!/đã huỷ/i.test(msg)) setError(msg);
        } finally {
            setBusy(false);
        }
    };

    const handleApple = async () => {
        setError(null);
        setBusy(true);
        try {
            const credential = await AppleAuthentication.signInAsync({
                requestedScopes: [
                    AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
                    AppleAuthentication.AppleAuthenticationScope.EMAIL,
                ],
            });
            if (!credential.identityToken) {
                throw new Error('Apple không trả về identityToken');
            }
            await signInWithApple({
                identityToken: credential.identityToken,
                fullName: credential.fullName
                    ? { givenName: credential.fullName.givenName, familyName: credential.fullName.familyName }
                    : undefined,
            });
        } catch (e: any) {
            // ERR_REQUEST_CANCELED = người dùng đóng bảng Apple.
            if (e?.code === 'ERR_REQUEST_CANCELED') return;
            setError(e?.message || 'Đăng nhập Apple thất bại');
        } finally {
            setBusy(false);
        }
    };

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.container}
        >
            <ScrollView
                contentContainerStyle={[
                    styles.inner,
                    { paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <Image source={require('../../assets/logo-heart.png')} style={styles.logo} tintColor={colors.onSurface} resizeMode="contain" />

                <Text style={styles.title}>Đăng nhập</Text>

                <Pressable
                    style={[styles.socialButton, { backgroundColor: colors.surfaceContainer }]}
                    onPress={() => handleOAuth('google')}
                    disabled={busy}
                >
                    <Ionicons name="logo-google" size={20} color="#4285F4" />
                    <Text style={styles.socialText}>Đăng nhập bằng Google</Text>
                </Pressable>

                <Pressable
                    style={[styles.socialButton, { backgroundColor: 'transparent' }]}
                    onPress={() => handleOAuth('facebook')}
                    disabled={busy}
                >
                    <Ionicons name="logo-facebook" size={20} color="#1877F2" />
                    <Text style={styles.socialText}>Đăng nhập bằng Facebook</Text>
                </Pressable>

                {Platform.OS === 'ios' && appleAvailable ? (
                    <AppleAuthentication.AppleAuthenticationButton
                        buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                        buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                        cornerRadius={10}
                        style={styles.appleButton}
                        onPress={handleApple}
                    />
                ) : null}

                <View style={styles.dividerRow}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>Hoặc</Text>
                    <View style={styles.dividerLine} />
                </View>

                {error ? (
                    <View style={styles.errorBox}>
                        <Ionicons name="alert-circle-outline" size={20} color={colors.error} />
                        <Text style={styles.errorText}>{error}</Text>
                    </View>
                ) : null}

                <TextInput
                    placeholder="Email hoặc Username"
                    placeholderTextColor={colors.onSurfaceVariant}
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={emailOrUsername}
                    onChangeText={setEmailOrUsername}
                    onFocus={() => setFocused('email')}
                    onBlur={() => setFocused(null)}
                    editable={!busy}
                    style={[styles.input, focused === 'email' && styles.inputFocused]}
                />

                <View>
                    <TextInput
                        placeholder="Mật khẩu"
                        placeholderTextColor={colors.onSurfaceVariant}
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        value={password}
                        onChangeText={setPassword}
                        onFocus={() => setFocused('password')}
                        onBlur={() => setFocused(null)}
                        editable={!busy}
                        style={[styles.input, styles.inputPassword, focused === 'password' && styles.inputFocused]}
                    />
                    <Pressable
                        style={styles.eyeBtn}
                        onPress={() => setShowPassword((v) => !v)}
                        hitSlop={8}
                        accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                        <Ionicons
                            name={showPassword ? 'eye-outline' : 'eye-off-outline'}
                            size={20}
                            color={colors.onSurfaceVariant}
                        />
                    </Pressable>
                </View>

                <View style={styles.optionsRow}>
                    <Pressable
                        style={styles.rememberRow}
                        onPress={() => setRememberMe((v) => !v)}
                        disabled={busy}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: rememberMe }}
                    >
                        <View style={[styles.checkbox, rememberMe && styles.checkboxOn]}>
                            {rememberMe ? <Ionicons name="checkmark" size={14} color={colors.onPrimary} /> : null}
                        </View>
                        <Text style={styles.rememberText}>Ghi nhớ đăng nhập</Text>
                    </Pressable>
                    <Pressable onPress={() => nav.navigate('ForgotPassword')} disabled={busy}>
                        <Text style={styles.forgotText}>Quên mật khẩu?</Text>
                    </Pressable>
                </View>

                <Pressable
                    style={[styles.button, busy && { opacity: 0.5 }]}
                    onPress={submit}
                    disabled={busy}
                >
                    {busy ? (
                        <>
                            <ActivityIndicator color={colors.onPrimary} />
                            <Text style={styles.buttonText}>Đang đăng nhập...</Text>
                        </>
                    ) : (
                        <>
                            <Ionicons name="mail-outline" size={22} color={colors.onPrimary} />
                            <Text style={styles.buttonText}>Đăng nhập</Text>
                        </>
                    )}
                </Pressable>

                <Text style={styles.registerRow}>
                    Chưa có tài khoản?{' '}
                    <Text
                        style={styles.registerLink}
                        onPress={() => nav.navigate('Register')}
                    >
                        Đăng ký ngay
                    </Text>
                </Text>

                {/* Lối thoát: không cần tài khoản vẫn đọc/nghe/xem được */}
                <Text
                    style={styles.registerRow}
                    onPress={() =>
                        nav.canGoBack()
                            ? nav.goBack()
                            : nav.reset({ index: 0, routes: [{ name: 'MainTabs' }] })
                    }
                >
                    Xem với tư cách khách
                </Text>
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surfaceContainerLow },
        inner: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.lg, gap: spacing.lg },
        logo: { width: 64, height: 64, alignSelf: 'center' },
        title: { ...typography.headlineMd, color: colors.onSurface },
        socialButton: {
            height: 48,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            borderRadius: 10,
            borderWidth: 2,
            borderColor: colors.outline,
        },
        socialText: { fontFamily: 'Inter_500Medium', fontSize: 15, color: colors.onSurface },
        appleButton: { height: 48 },
        dividerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
        dividerLine: { flex: 1, height: 1, backgroundColor: colors.outline },
        dividerText: { fontFamily: 'Inter_400Regular', fontSize: 16, color: colors.onSurface },
        errorBox: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            borderRadius: radius.sm,
            borderWidth: 1,
            borderColor: colors.error,
            backgroundColor: colors.errorContainer,
        },
        errorText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.onErrorContainer },
        input: {
            height: 48,
            paddingHorizontal: 12,
            borderRadius: 10,
            borderWidth: 2,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
            fontFamily: 'Inter_400Regular',
            fontSize: 16,
            color: colors.onSurface,
        },
        inputFocused: { borderColor: colors.primary },
        inputPassword: { paddingRight: 48 },
        eyeBtn: {
            position: 'absolute',
            right: 12,
            top: 0,
            bottom: 0,
            width: 32,
            alignItems: 'center',
            justifyContent: 'center',
        },
        optionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
        rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        checkbox: {
            width: 20,
            height: 20,
            borderRadius: 4,
            borderWidth: 2,
            borderColor: colors.outline,
            alignItems: 'center',
            justifyContent: 'center',
        },
        checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
        rememberText: { fontFamily: 'Inter_400Regular', fontSize: 16, color: colors.onSurface },
        forgotText: { fontFamily: 'Inter_400Regular', fontSize: 16, color: colors.primary },
        button: {
            height: 48,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            borderRadius: 10,
            backgroundColor: colors.primary,
        },
        buttonText: { fontFamily: 'Inter_500Medium', fontSize: 18, color: colors.onPrimary },
        registerRow: {
            textAlign: 'center',
            fontFamily: 'Inter_400Regular',
            fontSize: 16,
            color: colors.onSurface,
        },
        registerLink: { fontFamily: 'Inter_500Medium', color: colors.primary },
    });
