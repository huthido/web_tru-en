import React, { useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';
import { RichEditor, RichToolbar, actions } from 'react-native-pell-rich-editor';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation } from '@react-navigation/native';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { ChaptersApi, type CreateChapterInput } from '@/lib/api/chapters.service';
import { StoriesApi } from '@/lib/api/stories.service';
import { describeError } from '@/lib/error';
import type { RootNavigation } from '@/navigation/types';
import {
    CHAPTER_INLINE_NORMALIZE,
    NORMALIZE_TARGET,
    normalizeImageToTarget,
} from '@/lib/image/normalize';

export interface ChapterFormValues {
    title: string;
    content: string;
    order?: number;
    price: string;
}

export interface ChapterFormProps {
    mode: 'create' | 'edit';
    initialValues?: Partial<ChapterFormValues>;
    storyId?: string;
    storyTitle?: string;
    /** accessType hiện tại của truyện — dùng cho cảnh báo "đặt giá nhưng truyện Miễn phí". */
    storyAccessType?: string;
    /** true = vừa tạo truyện xong được dẫn sang đây (web: ?moi=1). */
    justCreated?: boolean;
    onSubmit: (data: CreateChapterInput) => Promise<void>;
}

const TOOLBAR_ACTIONS = [
    actions.setBold,
    actions.setItalic,
    actions.setUnderline,
    actions.setStrikethrough,
    actions.heading1,
    actions.heading2,
    actions.insertBulletsList,
    actions.insertOrderedList,
    actions.blockquote,
    actions.alignLeft,
    actions.alignCenter,
    actions.insertImage,
    actions.undo,
    actions.redo,
];

const plainLength = (html: string) => html.replace(/<[^>]*>/g, '').length;

export function ChapterForm({
    mode,
    initialValues,
    storyId,
    storyTitle,
    storyAccessType,
    justCreated,
    onSubmit,
}: ChapterFormProps) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const richRef = useRef<RichEditor>(null);
    const isEdit = mode === 'edit';

    const [title, setTitle] = useState(initialValues?.title ?? '');
    const [content, setContent] = useState(initialValues?.content ?? '');
    const [price, setPrice] = useState(
        initialValues?.price && initialValues.price !== '0' ? initialValues.price : '',
    );
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const len = plainLength(content);
    const disabled = submitting || len < 100;
    const submitLabel = isEdit ? 'Cập nhật chương' : 'Tạo chương';

    const onAddImage = async () => {
        try {
            const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!perm.granted) {
                Alert.alert('Thiếu quyền', 'App cần truy cập thư viện ảnh để chèn ảnh vào chương.');
                return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                quality: 1,
            });
            if (result.canceled || !result.assets[0]) return;
            const asset = result.assets[0];
            const normalized = await normalizeImageToTarget(
                asset.uri,
                CHAPTER_INLINE_NORMALIZE,
                NORMALIZE_TARGET.chapterImage,
            );
            const { url } = await ChaptersApi.uploadImage({
                uri: normalized.uri,
                name: asset.fileName ?? 'chapter-image.jpg',
                type: 'image/jpeg',
            });
            richRef.current?.insertImage(url);
        } catch (err) {
            Alert.alert('Lỗi upload', describeError(err));
        }
    };

    const doSubmit = async () => {
        const p = Math.max(0, Math.floor(Number(price)) || 0);
        try {
            setSubmitting(true);
            await onSubmit({ title: title.trim(), content: content.trim(), price: p });
        } catch (err) {
            setErrors({
                submit:
                    describeError(err) ||
                    (isEdit ? 'Có lỗi xảy ra khi cập nhật chương' : 'Có lỗi xảy ra khi tạo chương'),
            });
        } finally {
            setSubmitting(false);
        }
    };

    const onPressSubmit = async () => {
        setErrors({});
        if (!title.trim()) {
            setErrors({ title: 'Tên chương là bắt buộc' });
            return;
        }
        if (!content.trim()) {
            setErrors({ content: 'Nội dung chương là bắt buộc' });
            return;
        }
        if (content.trim().length < 100) {
            setErrors({ content: 'Nội dung chương phải có ít nhất 100 ký tự' });
            return;
        }
        const p = Math.max(0, Math.floor(Number(price)) || 0);
        // Đặt giá nhưng truyện còn "Miễn phí" → giá bị bỏ qua; hỏi chuyển sang Freemium.
        if (p > 0 && storyAccessType === 'FREE' && storyId) {
            Alert.alert(
                'Truyện đang ở chế độ Miễn phí',
                'Bạn vừa đặt giá coin cho chương này, nhưng truyện đang là Miễn phí nên giá sẽ bị bỏ qua — chương vẫn đọc được miễn phí. Chuyển truyện sang Freemium (đặt giá theo từng chương) ngay bây giờ?',
                [
                    { text: 'Để sau, vẫn lưu chương', onPress: () => void doSubmit() },
                    {
                        text: 'Chuyển sang Freemium',
                        onPress: async () => {
                            try {
                                await StoriesApi.update(storyId, { accessType: 'FREEMIUM' });
                                await doSubmit();
                            } catch (err) {
                                setErrors({ submit: describeError(err) || 'Không đổi được hình thức truyện' });
                            }
                        },
                    },
                ],
            );
            return;
        }
        await doSubmit();
    };

    const SubmitBtn = ({ style }: { style?: object }) => (
        <Pressable
            style={[styles.submitBtn, style, disabled && { opacity: 0.5 }]}
            onPress={onPressSubmit}
            disabled={disabled}
        >
            {submitting ? (
                <ActivityIndicator color={colors.onPrimary} />
            ) : (
                <Text style={styles.submitText}>{submitLabel}</Text>
            )}
        </Pressable>
    );

    return (
        <KeyboardAvoidingView
            style={styles.screen}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}
        >
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
            >
                {justCreated && !isEdit ? (
                    <View style={styles.okBox}>
                        <Text style={styles.okTitle}>Đã tạo truyện 🎉 Bước 2: viết chương đầu tiên.</Text>
                        <Text style={styles.okText}>
                            Nhập tên chương và nội dung (tối thiểu 100 ký tự) rồi bấm Tạo chương. Sau đó vào Kênh tác
                            giả bấm Gửi duyệt để truyện hiển thị công khai.
                        </Text>
                    </View>
                ) : null}

                {/* Header */}
                <View style={styles.headerCard}>
                    <Text style={styles.h1}>{isEdit ? 'Chỉnh sửa chương' : 'Tạo chương mới'}</Text>
                    {storyTitle ? (
                        <Text style={styles.sub}>
                            Truyện: <Text style={styles.subStrong}>{storyTitle}</Text>
                        </Text>
                    ) : null}
                    <View style={styles.btnRow}>
                        <Pressable style={[styles.cancelBtn, { flex: 1 }]} onPress={() => nav.goBack()}>
                            <Text style={styles.cancelText}>Hủy</Text>
                        </Pressable>
                        <SubmitBtn style={{ flex: 1 }} />
                    </View>
                </View>

                <View style={styles.formCard}>
                    {/* Title */}
                    <View style={styles.field}>
                        <Text style={styles.label}>
                            Tên chương <Text style={styles.req}>*</Text>
                        </Text>
                        <TextInput
                            value={title}
                            onChangeText={setTitle}
                            placeholder={isEdit ? 'Nhập tên chương' : 'VD: Chương 1: Khởi đầu'}
                            placeholderTextColor={colors.onSurfaceVariant}
                            style={styles.input}
                            maxLength={200}
                        />
                        <Text style={styles.hint}>{title.length}/200 ký tự</Text>
                        {errors.title ? <Text style={styles.err}>{errors.title}</Text> : null}
                    </View>

                    {/* Content */}
                    <View style={styles.field}>
                        <Text style={styles.label}>
                            Nội dung chương <Text style={styles.req}>*</Text>
                        </Text>
                        <View style={styles.editorWrap}>
                            <RichEditor
                                ref={richRef}
                                initialContentHTML={initialValues?.content ?? ''}
                                onChange={setContent}
                                placeholder="Nhập nội dung chương (tối thiểu 100 ký tự)..."
                                editorStyle={{
                                    backgroundColor: colors.surface,
                                    color: colors.onSurface,
                                    placeholderColor: colors.onSurfaceVariant,
                                }}
                                style={styles.editor}
                                useContainer
                                initialHeight={400}
                            />
                        </View>
                        <View style={styles.counterRow}>
                            <Text style={[styles.hint, len < 100 && !isEdit && { color: '#f97316', fontFamily: 'Inter_500Medium' }]}>
                                {len.toLocaleString('vi-VN')} ký tự
                                {len < 100 ? ` (cần thêm ${100 - len}${isEdit ? ' ký tự nữa' : ''})` : ''}
                            </Text>
                            <Text style={styles.hint}>Hỗ trợ chèn ảnh</Text>
                        </View>
                        {errors.content ? <Text style={styles.err}>{errors.content}</Text> : null}
                    </View>

                    {/* Price */}
                    <View style={styles.field}>
                        <Text style={styles.label}>Giá mở khóa (coin)</Text>
                        <TextInput
                            value={price}
                            onChangeText={(v) => setPrice(v.replace(/[^0-9]/g, ''))}
                            placeholder="0"
                            placeholderTextColor={colors.onSurfaceVariant}
                            keyboardType="numeric"
                            style={[styles.input, { width: 192 }]}
                        />
                        <Text style={styles.hint}>
                            Để <Text style={{ fontFamily: 'Inter_500Medium' }}>0</Text> nếu chương miễn phí. Khi {'>'} 0,
                            độc giả phải trả số coin này để mở khóa; bạn nhận phần coin sau khi trừ phí nền tảng.
                        </Text>
                    </View>

                    {errors.submit ? (
                        <View style={styles.errBox}>
                            <Text style={styles.errBoxText}>{errors.submit}</Text>
                        </View>
                    ) : null}

                    <View style={[styles.btnRow, styles.btnRowBottom]}>
                        <Pressable style={styles.cancelBtn} onPress={() => nav.goBack()}>
                            <Text style={styles.cancelText}>Hủy</Text>
                        </Pressable>
                        <SubmitBtn />
                    </View>
                </View>
            </ScrollView>

            <RichToolbar
                editor={richRef}
                actions={TOOLBAR_ACTIONS}
                iconTint={colors.onSurfaceVariant}
                selectedIconTint={colors.primary}
                onPressAddImage={onAddImage}
                style={styles.toolbar}
            />
        </KeyboardAvoidingView>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        scroll: { flex: 1 },
        content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
        okBox: {
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: 'rgba(34,197,94,0.5)',
            backgroundColor: 'rgba(34,197,94,0.12)',
            padding: spacing.lg,
            gap: 4,
        },
        okTitle: { fontSize: fontSize.sm, fontFamily: 'Inter_700Bold', color: '#15803d' },
        okText: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: '#15803d' },
        headerCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.lg,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: spacing.sm,
        },
        h1: { fontSize: fontSize.xxl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        sub: { fontSize: fontSize.md, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        subStrong: { fontFamily: 'Inter_500Medium', color: colors.onSurface },
        formCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.xl,
            gap: spacing.xl,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        field: { gap: spacing.sm },
        label: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
        req: { color: colors.error },
        hint: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        err: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.error },
        input: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.md,
            backgroundColor: colors.surfaceContainer,
            color: colors.onSurface,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm + 2,
            fontSize: fontSize.md,
            fontFamily: 'Inter_400Regular',
        },
        editorWrap: {
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            overflow: 'hidden',
            minHeight: 400,
            backgroundColor: colors.surface,
        },
        editor: { flex: 1, minHeight: 400 },
        counterRow: { flexDirection: 'row', justifyContent: 'space-between' },
        toolbar: {
            backgroundColor: colors.surfaceContainerLow,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.outlineVariant,
        },
        errBox: {
            padding: spacing.lg,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.error,
            backgroundColor: colors.errorContainer,
        },
        errBoxText: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onErrorContainer },
        btnRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
        btnRowBottom: {
            justifyContent: 'flex-end',
            paddingTop: spacing.lg,
            borderTopWidth: 1,
            borderTopColor: colors.outlineVariant,
        },
        submitBtn: {
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.sm + 2,
            alignItems: 'center',
            justifyContent: 'center',
        },
        submitText: { color: colors.onPrimary, fontFamily: 'Inter_500Medium', fontSize: fontSize.md },
        cancelBtn: {
            backgroundColor: colors.surfaceContainerHigh,
            borderRadius: radius.md,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.sm + 2,
            alignItems: 'center',
            justifyContent: 'center',
        },
        cancelText: { color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium', fontSize: fontSize.md },
    });
