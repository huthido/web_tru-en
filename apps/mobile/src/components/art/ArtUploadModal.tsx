import React, { useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Image,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    Switch,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { useCreateArtPost } from '@/lib/hooks/art';
import { describeError } from '@/lib/error';
import { useSafety } from '@/contexts/safety-context';
import { SafetyReminderModal } from '@/components/safety/SafetyReminderModal';

const NEWLINE = String.fromCharCode(10);

interface Props {
    onClose: () => void;
}

/** Lỗi 413/429/5xx từ server là câu kỹ thuật tiếng Anh — đổi sang câu người dùng hiểu. */
function postErrorMessage(err: unknown): string {
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 413) return 'Ảnh vượt quá 10MB, hãy chọn ảnh nhỏ hơn.';
    if (status === 429) return 'Bạn thao tác quá nhanh. Đợi một chút rồi thử lại.';
    if (status && status >= 500) return `Máy chủ đang lỗi (${status}). Thử lại sau nhé.`;
    return describeError(err);
}

export function ArtUploadModal({ onClose }: Props) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const { controls } = useSafety();

    const [image, setImage] = useState<ImagePicker.ImagePickerAsset | null>(null);
    const [caption, setCaption] = useState('');
    const [pendingPost, setPendingPost] = useState(false);
    const [isAdult, setIsAdult] = useState(false);
    const [storyLink, setStoryLink] = useState('');

    // Link truyện được lưu thành một dòng riêng cuối caption (khớp web).
    const linkInput = storyLink.trim();
    const storyPath = (() => {
        if (!linkInput || /\s/.test(linkInput)) return null;
        const m = linkInput.match(/^(?:https?:\/\/(?:www\.)?yeuyeu\.net)?\/(truyen\/[\w%-]+)\/?$/i);
        return m ? `/${m[1]}` : null;
    })();
    const postCaption = [caption.trim(), storyPath].filter(Boolean).join(NEWLINE);
    const invalidLink = Boolean(linkInput && !storyPath);
    const tooLong = postCaption.length > 500;
    // Cần ít nhất chữ (hoặc link truyện) hay một ảnh.
    const isEmpty = !image && !postCaption;

    const { mutate: createPost, isPending } = useCreateArtPost();

    const artDisabled = !controls.artUpload;

    // Đang gửi thì không cho đóng: modal gỡ đi là onError không chạy và mất chữ đã viết.
    const close = () => {
        if (!isPending) onClose();
    };

    const pickImage = async () => {
        if (artDisabled) return;
        // Trình chọn ảnh của hệ thống không cần quyền; Google Play cấm xin READ_MEDIA_*.
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 0.85,
            allowsEditing: false,
        });
        if (!result.canceled && result.assets[0]) {
            setImage(result.assets[0]);
        }
    };

    const handlePost = () => {
        if (isEmpty || invalidLink || tooLong) return;
        createPost(
            {
                file: image ? { uri: image.uri, name: 'art.jpg', type: image.mimeType ?? 'image/jpeg' } : undefined,
                caption: postCaption || undefined,
                maturity: isAdult ? 'MATURE' : 'ALL',
                width: image?.width,
                height: image?.height,
            },
            {
                onSuccess: onClose,
                onError: (err) => {
                    console.error('Đăng bài Mày tao lỗi', err);
                    Alert.alert('Không đăng được bài', postErrorMessage(err));
                },
            },
        );
    };

    const handlePostPress = () => {
        if (isEmpty || artDisabled || invalidLink || tooLong) return;
        setPendingPost(true);
    };

    const handleConfirmReminder = () => {
        setPendingPost(false);
        handlePost();
    };

    return (
        <Modal visible transparent animationType="slide" onRequestClose={close}>
            <Pressable style={styles.backdrop} onPress={close} />
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={styles.sheet}
            >
                <View style={styles.handle} />
                <View style={styles.header}>
                    <Text style={styles.title}>Đăng bài</Text>
                    <Pressable onPress={close} disabled={isPending} hitSlop={10}>
                        <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
                    </Pressable>
                </View>

                {artDisabled ? (
                    <View style={styles.disabled}>
                        <Ionicons name="lock-closed-outline" size={32} color={colors.onSurfaceVariant} />
                        <Text style={styles.disabledText}>
                            Tính năng đăng ảnh đã bị phụ huynh / người giám hộ tắt.
                        </Text>
                    </View>
                ) : (
                    <View style={styles.body}>
                        {/* Caption */}
                        <TextInput
                            style={styles.captionInput}
                            value={caption}
                            onChangeText={setCaption}
                            placeholder="Bạn đang nghĩ gì?"
                            placeholderTextColor={colors.onSurfaceVariant}
                            multiline
                            maxLength={500}
                            numberOfLines={3}
                        />
                        <Text style={styles.charCount}>{postCaption.length}/500</Text>

                        {/* Nhãn 18+ */}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                            <Text style={[styles.linkLabel, { flex: 1 }]}>
                                Bài có nội dung 18+ <Text style={styles.linkOptional}>(chỉ hiện với người đã bật xem nội dung người lớn)</Text>
                            </Text>
                            <Switch value={isAdult} onValueChange={setIsAdult} />
                        </View>

                        {/* Link truyện */}
                        <View style={{ gap: spacing.xs }}>
                            <Text style={styles.linkLabel}>
                                Chèn link truyện <Text style={styles.linkOptional}>(tuỳ chọn)</Text>
                            </Text>
                            <TextInput
                                style={styles.linkInput}
                                value={storyLink}
                                onChangeText={setStoryLink}
                                placeholder="https://yeuyeu.net/truyen/ten-truyen"
                                placeholderTextColor={colors.onSurfaceVariant}
                                autoCapitalize="none"
                                autoCorrect={false}
                                keyboardType="url"
                            />
                            {invalidLink || tooLong ? (
                                <Text style={styles.linkError}>
                                    {invalidLink
                                        ? 'Hãy dán đường dẫn tới trang truyện trên YÊU.'
                                        : 'Mô tả và link truyện vượt quá 500 ký tự. Hãy rút ngắn mô tả hoặc bỏ link.'}
                                </Text>
                            ) : null}
                        </View>

                        {/* Image picker */}
                        {image ? (
                            <View style={styles.previewWrap}>
                                <Image source={{ uri: image.uri }} style={styles.preview} resizeMode="cover" />
                                <Pressable
                                    style={styles.removeBtn}
                                    onPress={() => setImage(null)}
                                >
                                    <Ionicons name="close-circle" size={24} color="#fff" />
                                </Pressable>
                            </View>
                        ) : (
                            <Pressable style={styles.pickZone} onPress={pickImage}>
                                <Ionicons name="image-outline" size={40} color={colors.onSurfaceVariant} />
                                <Text style={styles.pickText}>
                                    Chạm để <Text style={{ color: colors.primary, fontFamily: 'Inter_500Medium' }}>chọn ảnh</Text>
                                </Text>
                                <Text style={styles.pickHint}>Ảnh không bắt buộc — PNG, JPG, WEBP, tối đa 10MB</Text>
                            </Pressable>
                        )}

                        {/* Submit */}
                        <Pressable
                            style={[styles.postBtn, (isEmpty || isPending || invalidLink || tooLong) && { opacity: 0.4 }]}
                            disabled={isEmpty || isPending || invalidLink || tooLong}
                            onPress={handlePostPress}
                        >
                            {isPending ? (
                                <>
                                    <ActivityIndicator color={colors.surface} />
                                    <Text style={styles.postBtnText}>Đang đăng...</Text>
                                </>
                            ) : (
                                <>
                                    <Ionicons name="cloud-upload-outline" size={18} color={colors.surface} />
                                    <Text style={styles.postBtnText}>Đăng bài</Text>
                                </>
                            )}
                        </Pressable>
                    </View>
                )}
            </KeyboardAvoidingView>

            <SafetyReminderModal
                visible={pendingPost}
                action="đăng bài của bạn"
                onCancel={() => setPendingPost(false)}
                onConfirm={handleConfirmReminder}
            />
        </Modal>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
        sheet: {
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            paddingBottom: Platform.OS === 'ios' ? 34 : 20,
        },
        handle: {
            width: 36,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.outlineVariant,
            alignSelf: 'center',
            marginTop: spacing.sm,
        },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.outlineVariant,
        },
        title: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.onSurface },
        disabled: {
            padding: spacing.xl,
            alignItems: 'center',
            gap: spacing.md,
        },
        disabledText: {
            ...typography.bodyMd,
            color: colors.onSurfaceVariant,
            textAlign: 'center',
        },
        body: { padding: spacing.lg, gap: spacing.md },
        pickZone: {
            borderWidth: 1.5,
            borderStyle: 'dashed',
            borderColor: colors.outlineVariant,
            borderRadius: radius.lg,
            paddingVertical: spacing.xxl,
            alignItems: 'center',
            gap: spacing.sm,
            backgroundColor: colors.surfaceContainerLow,
        },
        pickText: { fontSize: 14, color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium' },
        pickHint: { fontSize: 12, color: colors.onSurfaceVariant, fontFamily: 'Inter_400Regular', opacity: 0.6 },
        previewWrap: { position: 'relative', borderRadius: radius.lg, overflow: 'hidden' },
        preview: { width: '100%', height: 220, borderRadius: radius.lg },
        removeBtn: { position: 'absolute', top: spacing.sm, right: spacing.sm },
        captionInput: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.lg,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm,
            fontSize: 14,
            fontFamily: 'Inter_400Regular',
            color: colors.onSurface,
            minHeight: 80,
            textAlignVertical: 'top',
        },
        linkLabel: { fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.onSurface },
        linkOptional: { fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        linkInput: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.lg,
            paddingHorizontal: spacing.lg,
            paddingVertical: 10,
            fontSize: 14,
            fontFamily: 'Inter_400Regular',
            color: colors.onSurface,
        },
        linkError: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.error },
        charCount: { fontSize: 11, color: colors.onSurfaceVariant, textAlign: 'right', marginTop: -spacing.sm },
        postBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: colors.onSurface,
            borderRadius: radius.lg,
            paddingVertical: 10,
        },
        postBtnText: { fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.surface },
    });
