import React, { useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    KeyboardAvoidingView,
    Linking,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useAuth } from '@/contexts/auth-context';
import { AuthApi } from '@/lib/api/auth.service';
import type { OAuthProvider } from '@/lib/api/oauth.service';
import type { RootNavigation } from '@/navigation/types';

type Field = 'email' | 'username' | 'displayName' | 'password' | 'confirmPassword';

/** Bố cục khớp trang /dang-ky trên web: Đăng ký → Google → Facebook → Hoặc → form → Đăng nhập. */
export const RegisterScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const insets = useSafeAreaInsets();
    const nav = useNavigation<RootNavigation>();
    const { refreshUser, signInWith, signInWithApple } = useAuth();
    const [appleAvailable, setAppleAvailable] = useState(false);
    useEffect(() => {
        if (Platform.OS !== 'ios') return;
        AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => setAppleAvailable(false));
    }, []);
    const [form, setForm] = useState({
        email: '',
        username: '',
        displayName: '',
        password: '',
        confirmPassword: '',
    });
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);
    const [focused, setFocused] = useState<Field | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const set = (k: Field) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

    const submit = async () => {
        setError(null);
        setNotice(null);
        const { email, username, displayName, password, confirmPassword } = form;
        if (!email.trim() || !username.trim() || !password) {
            setError('Vui lòng nhập email, username và mật khẩu.');
            return;
        }
        if (password !== confirmPassword) return setError('Mật khẩu xác nhận không khớp');
        if (password.length < 8) return setError('Mật khẩu phải có ít nhất 8 ký tự');
        if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password)) {
            return setError('Mật khẩu phải chứa ít nhất 1 chữ hoa, 1 chữ thường và 1 số');
        }
        if (username.trim().length < 3) return setError('Username phải có ít nhất 3 ký tự');
        if (!/^[a-zA-Z0-9_]+$/.test(username.trim())) {
            return setError('Username chỉ được chứa chữ cái, số và dấu gạch dưới');
        }
        setBusy(true);
        try {
            const r = await AuthApi.register({
                email: email.trim(),
                username: username.trim(),
                password,
                confirmPassword,
                displayName: displayName.trim() || undefined,
            });
            if (r.requiresVerification) {
                setNotice(r.message || 'Đăng ký thành công! Vui lòng kiểm tra email để xác thực tài khoản.');
            } else {
                await refreshUser(); // đã có token → vào app
            }
        } catch (e: any) {
            setError(e?.response?.data?.error || e?.response?.data?.message || e?.message || 'Đăng ký thất bại');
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
            if (!credential.identityToken) throw new Error('Apple không trả về identityToken');
            await signInWithApple({
                identityToken: credential.identityToken,
                fullName: credential.fullName
                    ? { givenName: credential.fullName.givenName, familyName: credential.fullName.familyName }
                    : undefined,
            });
        } catch (e: any) {
            if (e?.code === 'ERR_REQUEST_CANCELED') return;
            setError(e?.message || 'Đăng ký bằng Apple thất bại');
        } finally {
            setBusy(false);
        }
    };

    const input = (
        k: Field,
        placeholder: string,
        extra: Record<string, unknown> = {},
    ) => (
        <TextInput
            placeholder={placeholder}
            placeholderTextColor={colors.onSurfaceVariant}
            value={form[k]}
            onChangeText={set(k)}
            onFocus={() => setFocused(k)}
            onBlur={() => setFocused(null)}
            editable={!busy}
            style={[styles.input, focused === k && styles.inputFocused]}
            {...extra}
        />
    );

    const eye = (shown: boolean, toggle: () => void) => (
        <Pressable
            style={styles.eyeBtn}
            onPress={toggle}
            hitSlop={8}
            accessibilityLabel={shown ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        >
            <Ionicons name={shown ? 'eye-outline' : 'eye-off-outline'} size={20} color={colors.onSurfaceVariant} />
        </Pressable>
    );

    return (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
            <ScrollView
                contentContainerStyle={[
                    styles.inner,
                    { paddingTop: spacing.lg, paddingBottom: insets.bottom + spacing.xl },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <Image source={require('../../assets/logo-heart.png')} style={styles.logo} tintColor={colors.onSurface} resizeMode="contain" />
                <Text style={styles.title}>Đăng ký</Text>

                <Pressable
                    style={[styles.socialButton, { backgroundColor: colors.surfaceContainer }]}
                    onPress={() => handleOAuth('google')}
                    disabled={busy}
                >
                    <Ionicons name="logo-google" size={20} color="#4285F4" />
                    <Text style={styles.socialText}>Đăng ký bằng Google</Text>
                </Pressable>
                <Pressable
                    style={[styles.socialButton, { backgroundColor: 'transparent' }]}
                    onPress={() => handleOAuth('facebook')}
                    disabled={busy}
                >
                    <Ionicons name="logo-facebook" size={20} color="#1877F2" />
                    <Text style={styles.socialText}>Đăng ký bằng Facebook</Text>
                </Pressable>
                {Platform.OS === 'ios' && appleAvailable ? (
                    <AppleAuthentication.AppleAuthenticationButton
                        buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP}
                        buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                        cornerRadius={10}
                        style={{ height: 48, width: '100%', marginBottom: spacing.md }}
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
                {notice ? (
                    <View style={styles.noticeBox}>
                        <Ionicons name="mail-outline" size={20} color={colors.primary} />
                        <Text style={styles.noticeText}>{notice}</Text>
                    </View>
                ) : null}

                {input('email', 'Email', { autoCapitalize: 'none', autoCorrect: false, keyboardType: 'email-address' })}
                {input('username', 'Username', { autoCapitalize: 'none', autoCorrect: false })}
                {input('displayName', 'Tên hiển thị')}

                <View>
                    {input('password', 'Mật khẩu', {
                        secureTextEntry: !showPassword,
                        autoCapitalize: 'none',
                    })}
                    {eye(showPassword, () => setShowPassword((v) => !v))}
                </View>
                <View>
                    {input('confirmPassword', 'Xác nhận mật khẩu', {
                        secureTextEntry: !showConfirm,
                        autoCapitalize: 'none',
                    })}
                    {eye(showConfirm, () => setShowConfirm((v) => !v))}
                </View>

                <Pressable style={[styles.button, busy && { opacity: 0.5 }]} onPress={submit} disabled={busy}>
                    {busy ? (
                        <>
                            <ActivityIndicator color={colors.onPrimary} />
                            <Text style={styles.buttonText}>Đang đăng ký...</Text>
                        </>
                    ) : (
                        <>
                            <Ionicons name="mail-outline" size={22} color={colors.onPrimary} />
                            <Text style={styles.buttonText}>Đăng ký</Text>
                        </>
                    )}
                </Pressable>

                <Text style={styles.footerRow}>
                    Bằng việc đăng ký, bạn đồng ý với{' '}
                    <Text style={styles.footerLink} onPress={() => Linking.openURL('https://yeuyeu.net/terms')}>
                        Điều khoản sử dụng
                    </Text>{' '}
                    và{' '}
                    <Text style={styles.footerLink} onPress={() => Linking.openURL('https://yeuyeu.net/privacy')}>
                        Chính sách bảo mật
                    </Text>
                    .
                </Text>

                <Text style={styles.footerRow}>
                    Đã có tài khoản?{' '}
                    <Text style={styles.footerLink} onPress={() => nav.navigate('Login')}>
                        Đăng nhập
                    </Text>
                </Text>
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surfaceContainerLow },
        inner: { flexGrow: 1, paddingHorizontal: spacing.lg, gap: spacing.lg },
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
        noticeBox: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            borderRadius: radius.sm,
            borderWidth: 1,
            borderColor: colors.primary,
            backgroundColor: colors.surfaceContainer,
        },
        noticeText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.onSurface },
        input: {
            height: 48,
            paddingHorizontal: 12,
            paddingRight: 48,
            borderRadius: 10,
            borderWidth: 2,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
            fontFamily: 'Inter_400Regular',
            fontSize: 16,
            color: colors.onSurface,
        },
        inputFocused: { borderColor: colors.primary },
        eyeBtn: {
            position: 'absolute',
            right: 12,
            top: 0,
            bottom: 0,
            width: 32,
            alignItems: 'center',
            justifyContent: 'center',
        },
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
        footerRow: {
            textAlign: 'center',
            fontFamily: 'Inter_400Regular',
            fontSize: 16,
            color: colors.onSurface,
        },
        footerLink: { fontFamily: 'Inter_500Medium', color: colors.primary },
    });
