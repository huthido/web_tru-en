import React, { useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Image,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { PaintingsApi, type Painting, type PaintingInput } from '@/lib/api/paintings.service';
import { describeError } from '@/lib/error';

interface Props {
    /** Có `painting` = sửa, không có = đăng mới. */
    painting?: Painting;
    onClose: () => void;
    onSaved?: (p: Painting) => void;
}

/** Form đăng / sửa tranh (khớp web: ảnh, tiêu đề, mô tả, giá, liên hệ). */
export function PaintingFormModal({ painting, onClose, onSaved }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const qc = useQueryClient();
    const editing = !!painting;

    const [asset, setAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
    const [title, setTitle] = useState(painting?.title ?? '');
    const [description, setDescription] = useState(painting?.description ?? '');
    const [price, setPrice] = useState(painting?.price != null ? String(painting.price) : '');
    const [phone, setPhone] = useState(painting?.contactInfo?.phone ?? '');
    const [zalo, setZalo] = useState(painting?.contactInfo?.zalo ?? '');
    const [facebook, setFacebook] = useState(painting?.contactInfo?.facebook ?? '');
    const [saving, setSaving] = useState(false);
    const [isAdult, setIsAdult] = useState(painting?.maturity === 'MATURE');
    // Đã gắn 18+ thì chủ tranh không tự gỡ được (chỉ admin).
    const adultLocked = painting?.maturity === 'MATURE';

    const previewUri = asset?.uri ?? painting?.imageUrl;

    const pickImage = async () => {
        // Trình chọn ảnh của hệ thống không cần quyền; Google Play cấm xin READ_MEDIA_*.
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 0.85,
            allowsEditing: false,
        });
        if (!result.canceled && result.assets[0]) setAsset(result.assets[0]);
    };

    const submit = async () => {
        if (saving) return;
        const t = title.trim();
        if (!t) return Alert.alert('Thiếu tiêu đề', 'Nhập tiêu đề cho tranh.');
        if (!previewUri) return Alert.alert('Thiếu ảnh', 'Chọn ảnh tranh.');
        const fb = facebook.trim();
        if (fb && !/^https?:\/\//i.test(fb)) {
            return Alert.alert('Link Facebook không hợp lệ', 'Link phải bắt đầu bằng http:// hoặc https://');
        }
        const priceDigits = price.replace(/\D/g, '');
        setSaving(true);
        try {
            let imageUrl = painting?.imageUrl ?? '';
            if (asset) {
                const up = await PaintingsApi.uploadImage({
                    uri: asset.uri,
                    name: 'painting.jpg',
                    type: asset.mimeType ?? 'image/jpeg',
                });
                imageUrl = up.url;
            }
            const contactInfo: Record<string, string> = {};
            if (phone.trim()) contactInfo.phone = phone.trim();
            if (zalo.trim()) contactInfo.zalo = zalo.trim();
            if (fb) contactInfo.facebook = fb;
            const input: PaintingInput = {
                title: t,
                description: description.trim() || undefined,
                imageUrl,
                price: priceDigits ? parseInt(priceDigits, 10) : editing ? null : undefined,
                contactInfo,
                // Khi sửa tranh đã 18+ thì không gửi lại maturity (backend từ chối hạ nhãn).
                ...(adultLocked ? {} : { maturity: isAdult ? ('MATURE' as const) : ('ALL' as const) }),
            };
            const saved = painting
                ? await PaintingsApi.update(painting.id, input)
                : await PaintingsApi.create(input);
            qc.invalidateQueries({ queryKey: ['paintings'] });
            qc.invalidateQueries({ queryKey: ['author', 'paintings'] });
            onSaved?.(saved);
            onClose();
        } catch (e) {
            Alert.alert('Không lưu được', describeError(e));
            setSaving(false);
        }
    };

    const input = (
        value: string,
        set: (v: string) => void,
        placeholder: string,
        extra: object = {},
    ) => (
        <TextInput
            style={styles.input}
            value={value}
            onChangeText={set}
            placeholder={placeholder}
            placeholderTextColor={colors.onSurfaceVariant}
            {...extra}
        />
    );

    return (
        <Modal visible animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView
                style={styles.root}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <View style={styles.bar}>
                    <Text style={styles.barTitle}>{editing ? 'Sửa tranh' : 'Đăng tranh'}</Text>
                    <Pressable hitSlop={12} onPress={onClose}>
                        <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
                    </Pressable>
                </View>
                <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                    <Pressable style={styles.picker} onPress={pickImage}>
                        {previewUri ? (
                            <Image source={{ uri: previewUri }} style={styles.preview} resizeMode="contain" />
                        ) : (
                            <View style={styles.pickerEmpty}>
                                <Ionicons name="image-outline" size={32} color={colors.onSurfaceVariant} />
                                <Text style={styles.hint}>Chạm để chọn ảnh tranh</Text>
                            </View>
                        )}
                    </Pressable>
                    {previewUri ? (
                        <Pressable onPress={pickImage}>
                            <Text style={styles.link}>Đổi ảnh</Text>
                        </Pressable>
                    ) : null}

                    <Text style={styles.label}>Tiêu đề *</Text>
                    {input(title, setTitle, 'Tên bức tranh', { maxLength: 200 })}
                    <Text style={styles.label}>Mô tả</Text>
                    {input(description, setDescription, 'Chất liệu, kích thước, câu chuyện...', {
                        multiline: true,
                        maxLength: 2000,
                        style: [styles.input, { minHeight: 90, textAlignVertical: 'top' }],
                    })}
                    <Text style={styles.note}>
                        Chỉ đăng bán tranh thật (tác phẩm vật lý). Không bán file/tranh bản số qua gian hàng này.
                    </Text>
                    <Text style={styles.label}>Giá (đ) — để trống nếu thương lượng</Text>
                    {input(price, setPrice, 'VD: 500000', { keyboardType: 'number-pad' })}

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm }}>
                        <Text style={[styles.label, { flex: 1 }]}>
                            Tranh có nội dung 18+{adultLocked ? ' (đã gắn nhãn — chỉ admin gỡ được)' : ''}
                        </Text>
                        <Switch value={isAdult} onValueChange={setIsAdult} disabled={adultLocked} />
                    </View>

                    <Text style={styles.label}>Liên hệ mua tranh</Text>
                    {input(phone, setPhone, 'Số điện thoại', { keyboardType: 'phone-pad', maxLength: 50 })}
                    {input(zalo, setZalo, 'Zalo (số hoặc link zalo.me)', { maxLength: 200, autoCapitalize: 'none' })}
                    {input(facebook, setFacebook, 'Link Facebook (https://...)', {
                        maxLength: 500,
                        autoCapitalize: 'none',
                        keyboardType: 'url',
                    })}

                    <Pressable style={[styles.submit, saving && { opacity: 0.6 }]} onPress={submit} disabled={saving}>
                        {saving ? (
                            <ActivityIndicator color={colors.surface} />
                        ) : (
                            <Text style={styles.submitText}>{editing ? 'Lưu thay đổi' : 'Đăng tranh'}</Text>
                        )}
                    </Pressable>
                </ScrollView>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        root: { flex: 1, backgroundColor: colors.surface },
        bar: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.xxl,
            paddingBottom: spacing.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.outlineVariant,
        },
        barTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, color: colors.onSurface },
        body: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xxl * 2 },
        picker: {
            height: 240,
            borderRadius: radius.lg,
            overflow: 'hidden',
            backgroundColor: colors.surfaceVariant,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.outlineVariant,
        },
        preview: { width: '100%', height: '100%' },
        pickerEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
        hint: { fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.onSurfaceVariant },
        link: { fontFamily: 'Inter_500Medium', fontSize: 13, color: colors.primary, alignSelf: 'center' },
        note: { fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18, color: colors.onSurfaceVariant, marginTop: spacing.md },
        label: {
            fontFamily: 'Inter_700Bold',
            fontSize: 12,
            color: colors.onSurfaceVariant,
            marginTop: spacing.sm,
        },
        input: {
            fontFamily: 'Inter_400Regular',
            fontSize: 14,
            color: colors.onSurface,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            paddingHorizontal: 12,
            paddingVertical: 10,
        },
        submit: {
            marginTop: spacing.lg,
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 12,
            borderRadius: radius.md,
            backgroundColor: colors.primary,
        },
        submitText: { fontFamily: 'Inter_700Bold', fontSize: 14, color: colors.onPrimary },
    });
