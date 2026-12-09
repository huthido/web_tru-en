import React, { useMemo, useState } from 'react';
import {
    KeyboardAvoidingView,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import type { RootStackParamList } from '@/navigation/types';
import { AuthApi } from '@/lib/api/auth.service';

type Props = NativeStackScreenProps<RootStackParamList, 'ForgotPassword'>;

export const ForgotPasswordScreen: React.FC<Props> = ({ navigation }) => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const [email, setEmail] = useState('');
    const [busy, setBusy] = useState(false);
    const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const submit = async () => {
        setError(null);
        const trimmed = email.trim();
        if (!trimmed) {
            setError('Vui lòng nhập email tài khoản của bạn.');
            return;
        }
        setBusy(true);
        try {
            await AuthApi.forgotPassword(trimmed);
            setSubmittedEmail(trimmed);
        } catch (err) {
            const e = err as {
                response?: { data?: { error?: string; message?: string } };
            };
            setError(
                e.response?.data?.error ||
                    e.response?.data?.message ||
                    'Có lỗi xảy ra. Vui lòng thử lại.',
            );
        } finally {
            setBusy(false);
        }
    };

    if (submittedEmail) {
        return (
            <View style={styles.screen}>
                <View style={styles.inner}>
                    <Text style={styles.brand}>YÊU</Text>
                    <Text style={[styles.title, styles.center]}>Kiểm tra email</Text>
                    <Text style={[styles.subtitle, styles.center]}>
                        Nếu email <Text style={styles.bold}>{submittedEmail}</Text> tồn tại trong hệ
                        thống, chúng tôi đã gửi link đặt lại mật khẩu. Vui lòng kiểm tra hộp thư (kể
                        cả mục spam). Link có hiệu lực trong 1 giờ.
                    </Text>
                    <Pressable style={styles.primaryBtn} onPress={() => navigation.goBack()}>
                        <Text style={styles.primaryBtnText}>Quay lại đăng nhập</Text>
                    </Pressable>
                </View>
            </View>
        );
    }

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.screen}
        >
            <View style={styles.inner}>
                <Text style={styles.brand}>YÊU</Text>
                <Text style={styles.title}>Quên mật khẩu</Text>
                <Text style={styles.subtitle}>
                    Nhập email tài khoản của bạn. Chúng tôi sẽ gửi link để đặt lại mật khẩu.
                </Text>

                {error ? (
                    <View style={styles.errorBox}>
                        <Text style={styles.errorText}>{error}</Text>
                    </View>
                ) : null}

                <View>
                    <Text style={styles.label}>Email</Text>
                    <TextInput
                        placeholder="email@example.com"
                        placeholderTextColor={colors.onSurfaceVariant}
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="email-address"
                        value={email}
                        onChangeText={setEmail}
                        style={styles.input}
                        editable={!busy}
                    />
                </View>

                <Pressable
                    style={[styles.primaryBtn, busy && styles.primaryBtnDisabled]}
                    onPress={submit}
                    disabled={busy}
                >
                    <Text style={styles.primaryBtnText}>{busy ? 'Đang gửi...' : 'Gửi link đặt lại'}</Text>
                </Pressable>

                <Text style={styles.footerRow}>
                    Nhớ mật khẩu rồi?{' '}
                    <Text style={styles.linkText} onPress={() => navigation.goBack()}>
                        Đăng nhập
                    </Text>
                </Text>
            </View>
        </KeyboardAvoidingView>
    );
};

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.surfaceContainerLow },
    inner: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing.lg, gap: 20 },
    brand: { ...typography.headlineSm, color: colors.onSurface, alignSelf: 'center' },
    title: { ...typography.headlineMd, color: colors.onSurface },
    center: { textAlign: 'center' },
    subtitle: { ...typography.bodySm, color: colors.onSurfaceVariant },
    label: {
        fontFamily: 'Inter_500Medium',
        fontSize: 14,
        color: colors.onSurfaceVariant,
        marginBottom: 6,
    },
    errorBox: {
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.error,
        backgroundColor: colors.errorContainer,
    },
    errorText: { fontFamily: 'Inter_400Regular', fontSize: 14, color: colors.onErrorContainer },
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
    primaryBtn: {
        height: 48,
        borderRadius: 10,
        backgroundColor: colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    primaryBtnDisabled: { opacity: 0.5 },
    primaryBtnText: { fontFamily: 'Inter_500Medium', fontSize: 18, color: colors.onPrimary },
    footerRow: {
        textAlign: 'center',
        fontFamily: 'Inter_400Regular',
        fontSize: 14,
        color: colors.onSurface,
    },
    linkText: { fontFamily: 'Inter_500Medium', color: colors.primary },
    bold: { fontFamily: 'Inter_700Bold', color: colors.onSurface },
});
