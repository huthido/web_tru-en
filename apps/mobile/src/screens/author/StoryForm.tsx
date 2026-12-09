import React, { useMemo, useState } from 'react';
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
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useQuery } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { CategoriesApi } from '@/lib/api/categories.service';
import { ChaptersApi } from '@/lib/api/chapters.service';
import { StoriesApi, type CreateStoryInput, type UpdateStoryInput } from '@/lib/api/stories.service';
import type { StoryAccessType } from '@/lib/api/types';
import { describeError } from '@/lib/error';
import type { RootNavigation } from '@/navigation/types';
import { AdRevenueToggle } from '@/components/AdRevenueToggle';
import { resolveImageUrl } from '@/lib/url';
import {
    COVER_NORMALIZE,
    NORMALIZE_TARGET,
    normalizeImageToTarget,
} from '@/lib/image/normalize';

/** Khớp ArrayMaxSize(10) ở backend DTO. */
const MAX_STORY_CATEGORIES = 10;

const ACCESS_OPTIONS: Array<{ value: StoryAccessType; editLabel: string; createLabel: string }> = [
    {
        value: 'FREE',
        editLabel: 'Miễn phí — ai cũng đọc được',
        createLabel: 'Miễn phí — ai cũng đọc được',
    },
    {
        value: 'FREEMIUM',
        editLabel: 'Freemium — đặt giá coin từng chương',
        createLabel: 'Freemium — đặt giá coin từng chương ở trang chương',
    },
    {
        value: 'VIP',
        editLabel: 'VIP — mua một lần mở khóa cả truyện',
        createLabel: 'VIP — mua một lần để mở khóa cả truyện',
    },
];

const COUNTRY_OPTIONS = [
    { value: 'VN', label: 'Việt Nam' },
    { value: 'CN', label: 'Trung Quốc' },
    { value: 'KR', label: 'Hàn Quốc' },
    { value: 'JP', label: 'Nhật Bản' },
    { value: 'US', label: 'Mỹ' },
    { value: 'OTHER', label: 'Khác' },
];

const STATUS_OPTIONS = [
    { value: 'DRAFT', label: 'Bản nháp' },
    { value: 'ONGOING', label: 'Đang ra' },
    { value: 'COMPLETED', label: 'Hoàn thành' },
    { value: 'PUBLISHED', label: 'Đã xuất bản' },
    { value: 'ARCHIVED', label: 'Lưu trữ' },
];

/** Bỏ dấu để gõ "kiem hiep" vẫn ra "Kiếm Hiệp" (giống CategoryPicker web). */
function normalizeText(text: string) {
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/đ/g, 'd');
}

export interface StoryFormValues {
    title: string;
    description: string;
    coverImage: string;
    categoryIds: string[];
    country: string;
    accessType: StoryAccessType;
    price: string;
    status: string;
}

export interface StoryFormProps {
    initialValues?: Partial<StoryFormValues>;
    submitLabel: string;
    onSubmit: (data: CreateStoryInput & UpdateStoryInput) => Promise<void>;
    /** Khi có (edit mode) — render thêm toggle "Nhận xu quảng cáo" + ô Trạng thái. */
    storyId?: string;
    storySlug?: string;
    initialAdRevenueEnabled?: boolean;
}

export function StoryForm({
    initialValues,
    submitLabel,
    onSubmit,
    storyId,
    storySlug,
    initialAdRevenueEnabled,
}: StoryFormProps) {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const isEdit = !!storyId;
    const [title, setTitle] = useState(initialValues?.title ?? '');
    const [description, setDescription] = useState(initialValues?.description ?? '');
    const [coverImage, setCoverImage] = useState(initialValues?.coverImage ?? '');
    const [categoryIds, setCategoryIds] = useState<string[]>(initialValues?.categoryIds ?? []);
    const [country, setCountry] = useState<string>(initialValues?.country ?? 'VN');
    const [status, setStatus] = useState<string>(initialValues?.status ?? 'DRAFT');
    const [accessType, setAccessType] = useState<StoryAccessType>(initialValues?.accessType ?? 'FREE');
    const [price, setPrice] = useState<string>(
        initialValues?.price && initialValues.price !== '0' ? initialValues.price : '',
    );
    const [catQuery, setCatQuery] = useState('');
    const [uploading, setUploading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const categoriesQuery = useQuery({
        queryKey: ['categories'],
        queryFn: () => CategoriesApi.list(),
        staleTime: 30 * 60_000,
    });
    const categories = categoriesQuery.data ?? [];

    const filteredCategories = useMemo(() => {
        const q = normalizeText(catQuery.trim());
        if (!q) return categories;
        return categories.filter((c) => normalizeText(c.name).indexOf(q) !== -1);
    }, [categories, catQuery]);

    const toggleCategory = (id: string) => {
        setCategoryIds((prev) => {
            if (prev.includes(id)) return prev.filter((x) => x !== id);
            if (prev.length >= MAX_STORY_CATEGORIES) return prev;
            return [...prev, id];
        });
    };

    const pickCover = async () => {
        try {
            const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!perm.granted) {
                Alert.alert('Thiếu quyền', 'App cần truy cập thư viện ảnh để chọn bìa truyện.');
                return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsEditing: true,
                aspect: [3, 4],
                quality: 1,
            });
            if (result.canceled || !result.assets[0]) return;
            const asset = result.assets[0];
            setUploading(true);
            setErrors((e) => ({ ...e, coverImage: '' }));
            const normalized = await normalizeImageToTarget(
                asset.uri,
                COVER_NORMALIZE,
                NORMALIZE_TARGET.cover,
            );
            const { coverImage: url } = await StoriesApi.uploadCover({
                uri: normalized.uri,
                name: asset.fileName ?? 'cover.jpg',
                type: 'image/jpeg',
            });
            setCoverImage(url);
        } catch (err) {
            setErrors((e) => ({ ...e, coverImage: describeError(err) || 'Có lỗi xảy ra khi upload ảnh' }));
        } finally {
            setUploading(false);
        }
    };

    const buildPayload = (accessOverride?: StoryAccessType): CreateStoryInput & UpdateStoryInput => {
        const at = accessOverride ?? accessType;
        const priceNum = at === 'VIP' ? Math.max(0, Math.floor(Number(price)) || 0) : 0;
        if (isEdit) {
            return {
                title: title.trim(),
                description,
                coverImage,
                categoryIds,
                country,
                status,
                accessType: at,
                price: priceNum,
            };
        }
        const tags = categories.filter((c) => categoryIds.includes(c.id)).map((c) => c.name);
        return {
            title: title.trim(),
            description: description || undefined,
            coverImage: coverImage.trim() || undefined,
            categoryIds: categoryIds.length ? categoryIds : undefined,
            tags: tags.length ? tags : undefined,
            country: country || undefined,
            accessType: at,
            price: priceNum,
        };
    };

    const save = async (accessOverride?: StoryAccessType) => {
        try {
            setSubmitting(true);
            await onSubmit(buildPayload(accessOverride));
        } catch (err) {
            setErrors({
                submit:
                    describeError(err) ||
                    (isEdit ? 'Có lỗi xảy ra khi cập nhật truyện' : 'Có lỗi xảy ra khi tạo truyện'),
            });
        } finally {
            setSubmitting(false);
        }
    };

    const onPressSubmit = async () => {
        setErrors({});
        if (!title.trim()) {
            setErrors({ title: isEdit ? 'Vui lòng nhập tiêu đề truyện' : 'Tiêu đề là bắt buộc' });
            return;
        }
        if (categoryIds.length > MAX_STORY_CATEGORIES) {
            setErrors({
                submit: isEdit
                    ? `Truyện đang có ${categoryIds.length} thể loại — mỗi truyện chỉ được tối đa ${MAX_STORY_CATEGORIES}. Hãy bỏ bớt ở mục Thể loại rồi lưu lại.`
                    : `Mỗi truyện chỉ được chọn tối đa ${MAX_STORY_CATEGORIES} thể loại.`,
            });
            return;
        }
        if (isEdit && accessType === 'VIP' && (Math.floor(Number(price)) || 0) <= 0) {
            setErrors({
                submit:
                    'Truyện VIP phải có giá mở khóa > 0 coin. Hãy nhập giá ở ô "Giá mở khóa cả truyện" hoặc đổi sang Freemium/Miễn phí.',
            });
            return;
        }

        // Có chương đã đặt giá nhưng truyện để Miễn phí → giá không có tác dụng.
        if (isEdit && accessType === 'FREE' && storySlug) {
            try {
                const chapters = await ChaptersApi.list(storySlug);
                const paid = chapters.filter((c) => (c.price ?? 0) > 0).length;
                if (paid > 0) {
                    Alert.alert(
                        'Có chương đã đặt giá nhưng truyện đang Miễn phí',
                        `Truyện có ${paid} chương đã đặt giá coin, nhưng ở chế độ Miễn phí thì giá bị bỏ qua và ai cũng đọc được. Chuyển sang Freemium để các chương đó thực sự thu phí? (Muốn bán cả truyện một lần thì chọn VIP.)`,
                        [
                            { text: 'Giữ Miễn phí & lưu', onPress: () => void save('FREE') },
                            {
                                text: 'Chuyển sang Freemium & lưu',
                                onPress: () => {
                                    setAccessType('FREEMIUM');
                                    setPrice('');
                                    void save('FREEMIUM');
                                },
                            },
                        ],
                    );
                    return;
                }
            } catch {
                // Không đọc được danh sách chương → cứ lưu bình thường.
            }
        }
        await save();
    };

    const coverPreview = resolveImageUrl(coverImage);
    const accessHint = isEdit
        ? 'FREEMIUM: vào từng chương để đặt giá; nhãn trả phí được ẩn với độc giả.'
        : 'FREEMIUM: vào từng chương để đặt giá; nhãn trả phí được ẩn với độc giả. VIP: đặt giá cả truyện bên dưới.';

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView
                style={styles.screen}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
            >
                <View>
                    <Text style={styles.h1}>{isEdit ? 'Chỉnh sửa truyện' : 'Tạo truyện mới'}</Text>
                    {isEdit ? <Text style={styles.sub}>Cập nhật thông tin truyện của bạn</Text> : null}
                </View>

                <View style={isEdit ? styles.formEdit : styles.formCard}>
                    {/* Title */}
                    <View style={styles.field}>
                        <Text style={styles.label}>
                            {isEdit ? 'Tiêu đề truyện' : 'Tiêu đề'} <Text style={styles.req}>*</Text>
                        </Text>
                        <TextInput
                            value={title}
                            onChangeText={setTitle}
                            placeholder={
                                isEdit ? 'Nhập tiêu đề truyện' : 'Nhập tiêu đề truyện (slug sẽ được tạo tự động)'
                            }
                            placeholderTextColor={colors.onSurfaceVariant}
                            style={styles.input}
                        />
                        {errors.title ? <Text style={styles.err}>{errors.title}</Text> : null}
                    </View>

                    {/* Description */}
                    <View style={styles.field}>
                        <Text style={styles.label}>Mô tả</Text>
                        <TextInput
                            value={description}
                            onChangeText={setDescription}
                            placeholder="Nhập mô tả truyện"
                            placeholderTextColor={colors.onSurfaceVariant}
                            style={[styles.input, styles.textarea]}
                            multiline
                        />
                    </View>

                    {/* Cover */}
                    <View style={styles.field}>
                        <Text style={styles.label}>Ảnh bìa</Text>
                        {isEdit && coverPreview ? (
                            <View style={styles.coverWide}>
                                <Image source={coverPreview} style={StyleSheet.absoluteFill} contentFit="contain" />
                            </View>
                        ) : null}
                        <View style={styles.coverActions}>
                            <Pressable
                                style={[styles.secondaryBtn, uploading && { opacity: 0.5 }]}
                                onPress={pickCover}
                                disabled={uploading}
                            >
                                <Text style={styles.secondaryText}>
                                    {uploading ? 'Đang upload...' : isEdit ? 'Chọn ảnh bìa' : 'Upload từ máy tính'}
                                </Text>
                            </Pressable>
                            {!isEdit ? <Text style={styles.sub}>hoặc</Text> : null}
                        </View>
                        {!isEdit ? (
                            <TextInput
                                value={coverImage}
                                onChangeText={setCoverImage}
                                placeholder="Nhập URL ảnh"
                                placeholderTextColor={colors.onSurfaceVariant}
                                style={styles.input}
                                autoCapitalize="none"
                                keyboardType="url"
                            />
                        ) : null}
                        {errors.coverImage ? <Text style={styles.err}>{errors.coverImage}</Text> : null}
                        {!isEdit && coverPreview ? (
                            <View style={styles.coverSmall}>
                                <Image source={coverPreview} style={StyleSheet.absoluteFill} contentFit="cover" />
                            </View>
                        ) : null}
                    </View>

                    {/* Categories */}
                    <View style={styles.field}>
                        <Text style={styles.label}>
                            Thể loại{' '}
                            <Text style={styles.labelHint}>Chọn tối đa {MAX_STORY_CATEGORIES} thể loại</Text>
                        </Text>
                        {categories.length === 0 ? (
                            <Text style={styles.sub}>
                                Chưa có thể loại nào. Vui lòng liên hệ admin để thêm thể loại.
                            </Text>
                        ) : (
                            <View style={styles.catBox}>
                                <TextInput
                                    value={catQuery}
                                    onChangeText={setCatQuery}
                                    placeholder="Tìm thể loại..."
                                    placeholderTextColor={colors.onSurfaceVariant}
                                    style={styles.input}
                                />
                                <Text style={categoryIds.length > MAX_STORY_CATEGORIES ? styles.err : styles.sub}>
                                    Đã chọn {categoryIds.length}/{MAX_STORY_CATEGORIES}
                                </Text>
                                <View style={styles.chipRow}>
                                    {filteredCategories.map((c) => {
                                        const selected = categoryIds.includes(c.id);
                                        return (
                                            <Pressable
                                                key={c.id}
                                                style={[styles.chip, selected && styles.chipActive]}
                                                onPress={() => toggleCategory(c.id)}
                                            >
                                                <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                                                    {c.name}
                                                </Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                                {filteredCategories.length === 0 ? (
                                    <Text style={styles.sub}>Không tìm thấy thể loại phù hợp.</Text>
                                ) : null}
                            </View>
                        )}
                    </View>

                    {/* Country */}
                    <View style={styles.field}>
                        <Text style={styles.label}>Quốc gia</Text>
                        <View style={styles.chipRow}>
                            {COUNTRY_OPTIONS.map((o) => (
                                <Pressable
                                    key={o.value}
                                    style={[styles.chip, country === o.value && styles.chipActive]}
                                    onPress={() => setCountry(o.value)}
                                >
                                    <Text style={[styles.chipText, country === o.value && styles.chipTextActive]}>
                                        {o.label}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>
                    </View>

                    {/* Status — chỉ có ở trang sửa (giống web) */}
                    {isEdit ? (
                        <View style={styles.field}>
                            <Text style={styles.label}>Trạng thái</Text>
                            <View style={styles.chipRow}>
                                {STATUS_OPTIONS.map((o) => (
                                    <Pressable
                                        key={o.value}
                                        style={[styles.chip, status === o.value && styles.chipActive]}
                                        onPress={() => setStatus(o.value)}
                                    >
                                        <Text style={[styles.chipText, status === o.value && styles.chipTextActive]}>
                                            {o.label}
                                        </Text>
                                    </Pressable>
                                ))}
                            </View>
                        </View>
                    ) : null}

                    {/* Access type */}
                    <View style={styles.field}>
                        <Text style={styles.label}>Hình thức truyện</Text>
                        <View style={{ gap: spacing.sm }}>
                            {ACCESS_OPTIONS.map((o) => {
                                const selected = accessType === o.value;
                                return (
                                    <Pressable
                                        key={o.value}
                                        style={[styles.optionRow, selected && styles.optionRowActive]}
                                        onPress={() => setAccessType(o.value)}
                                    >
                                        <View style={[styles.radio, selected && styles.radioOn]}>
                                            {selected ? <View style={styles.radioDot} /> : null}
                                        </View>
                                        <Text style={styles.optionLabel}>
                                            {isEdit ? o.editLabel : o.createLabel}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>
                        <Text style={styles.hint}>{accessHint}</Text>
                    </View>

                    {accessType === 'VIP' ? (
                        <View style={styles.field}>
                            <Text style={styles.label}>Giá mở khóa cả truyện (coin)</Text>
                            <TextInput
                                value={price}
                                onChangeText={(v) => setPrice(v.replace(/[^0-9]/g, ''))}
                                placeholder="0"
                                placeholderTextColor={colors.onSurfaceVariant}
                                keyboardType="numeric"
                                style={[styles.input, { width: 192 }]}
                            />
                            <Text style={styles.hint}>
                                Độc giả trả số coin này để đọc toàn bộ chương. Bạn nhận phần còn lại sau phí nền tảng.
                            </Text>
                        </View>
                    ) : null}

                    {/* Toggle nhận xu quảng cáo — chỉ ở trang sửa */}
                    {storyId ? (
                        <AdRevenueToggle storyId={storyId} initialEnabled={!!initialAdRevenueEnabled} />
                    ) : null}

                    {errors.submit ? (
                        <View style={styles.errBox}>
                            <Text style={styles.errBoxText}>{errors.submit}</Text>
                        </View>
                    ) : null}

                    {/* Buttons */}
                    <View style={styles.btnRow}>
                        {isEdit ? (
                            <>
                                <Pressable
                                    style={[styles.submitBtn, { flex: 1 }, submitting && { opacity: 0.5 }]}
                                    onPress={onPressSubmit}
                                    disabled={submitting}
                                >
                                    {submitting ? (
                                        <ActivityIndicator color={colors.onPrimary} />
                                    ) : (
                                        <Text style={styles.submitText}>{submitLabel}</Text>
                                    )}
                                </Pressable>
                                <Pressable style={styles.cancelBtn} onPress={() => nav.goBack()}>
                                    <Text style={styles.cancelText}>Hủy</Text>
                                </Pressable>
                            </>
                        ) : (
                            <>
                                <Pressable style={styles.cancelBtn} onPress={() => nav.goBack()}>
                                    <Text style={styles.cancelText}>Hủy</Text>
                                </Pressable>
                                <Pressable
                                    style={[styles.submitBtn, submitting && { opacity: 0.5 }]}
                                    onPress={onPressSubmit}
                                    disabled={submitting}
                                >
                                    {submitting ? (
                                        <ActivityIndicator color={colors.onPrimary} />
                                    ) : (
                                        <Text style={styles.submitText}>{submitLabel}</Text>
                                    )}
                                </Pressable>
                            </>
                        )}
                    </View>
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        content: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl },
        h1: { fontSize: fontSize.xxl, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface },
        sub: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        formCard: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.xl,
            gap: spacing.xl,
        },
        formEdit: { gap: spacing.xl },
        field: { gap: spacing.sm },
        label: { fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurfaceVariant },
        labelHint: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
        req: { color: colors.error },
        err: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.error },
        hint: { fontSize: fontSize.xs, fontFamily: 'Inter_400Regular', color: colors.onSurfaceVariant },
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
        textarea: { minHeight: 144, textAlignVertical: 'top' },
        coverWide: {
            height: 320,
            borderRadius: radius.md,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceVariant,
        },
        coverSmall: {
            width: 192,
            height: 256,
            borderRadius: radius.md,
            overflow: 'hidden',
            borderWidth: 2,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceVariant,
        },
        coverActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
        secondaryBtn: {
            backgroundColor: colors.surfaceVariant,
            borderRadius: radius.md,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.sm + 2,
        },
        secondaryText: { color: colors.onSurfaceVariant, fontSize: fontSize.md, fontFamily: 'Inter_500Medium' },
        catBox: {
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: radius.lg,
            padding: spacing.md,
            gap: spacing.sm,
        },
        chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
        chip: {
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.pill,
            paddingHorizontal: spacing.md,
            paddingVertical: 6,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
        chipText: { color: colors.onSurface, fontSize: fontSize.sm, fontFamily: 'Inter_500Medium' },
        chipTextActive: { color: colors.onPrimary, fontFamily: 'Inter_700Bold' },
        optionRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.sm,
            backgroundColor: colors.surfaceContainer,
            borderRadius: radius.md,
            padding: spacing.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        optionRowActive: { borderColor: colors.primary, backgroundColor: colors.primaryContainer },
        optionLabel: { flex: 1, fontSize: fontSize.sm, fontFamily: 'Inter_500Medium', color: colors.onSurface },
        radio: {
            width: 20,
            height: 20,
            borderRadius: 10,
            borderWidth: 2,
            borderColor: colors.outline,
            alignItems: 'center',
            justifyContent: 'center',
        },
        radioOn: { borderColor: colors.primary },
        radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
        errBox: {
            padding: spacing.lg,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.error,
            backgroundColor: colors.errorContainer,
        },
        errBoxText: { fontSize: fontSize.sm, fontFamily: 'Inter_400Regular', color: colors.onErrorContainer },
        btnRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md, paddingTop: spacing.sm },
        submitBtn: {
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.md,
            alignItems: 'center',
            justifyContent: 'center',
        },
        submitText: { color: colors.onPrimary, fontFamily: 'Inter_500Medium', fontSize: fontSize.md },
        cancelBtn: {
            backgroundColor: colors.surfaceVariant,
            borderRadius: radius.md,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.md,
            alignItems: 'center',
            justifyContent: 'center',
        },
        cancelText: { color: colors.onSurfaceVariant, fontFamily: 'Inter_500Medium', fontSize: fontSize.md },
    });
