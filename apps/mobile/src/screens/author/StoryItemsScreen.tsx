import React, { useCallback, useMemo, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    FlatList,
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
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fontSize, radius, spacing, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { StoryItemsApi, type StoryItemManage } from '@/lib/api/story-items.service';
import { describeError } from '@/lib/error';
import { resolveImageUrl } from '@/lib/url';
import { normalizeImageToTarget, COVER_NORMALIZE } from '@/lib/image/normalize';
import type { RootNavigation, RootStackParamList } from '@/navigation/types';

const fmt = (n: number) => n.toLocaleString('vi-VN');

/** Khớp web /tac-gia/truyen/[storyId]/vat-pham. */
export const StoryItemsScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();
    const { storyId, storyTitle } = useRoute<RouteProp<RootStackParamList, 'StoryItems'>>().params;
    const qc = useQueryClient();
    const [editing, setEditing] = useState<StoryItemManage | null>(null);
    const [creating, setCreating] = useState(false);

    const q = useQuery({
        queryKey: ['story-items-manage', storyId],
        queryFn: () => StoryItemsApi.manage(storyId),
    });
    const reload = useCallback(() => qc.invalidateQueries({ queryKey: ['story-items-manage', storyId] }), [qc, storyId]);

    const removeMut = useMutation({
        mutationFn: (id: string) => StoryItemsApi.remove(id),
        onSuccess: (r) => {
            Alert.alert('Thành công', r?.message || 'Đã xoá vật phẩm');
            reload();
        },
        onError: (e) => Alert.alert('Lỗi', describeError(e) || 'Xoá thất bại'),
    });
    const toggleMut = useMutation({
        mutationFn: (it: StoryItemManage) => StoryItemsApi.update(it.id, { isActive: !it.isActive }),
        onSuccess: reload,
        onError: (e) => Alert.alert('Lỗi', describeError(e) || 'Lưu thất bại'),
    });

    const askDelete = (it: StoryItemManage) =>
        Alert.alert(
            'Xoá vật phẩm?',
            `Xoá "${it.name}"? Nếu đã có người mua, vật phẩm chỉ bị ngừng bán để giữ lịch sử.`,
            [
                { text: 'Huỷ', style: 'cancel' },
                { text: 'Xoá', style: 'destructive', onPress: () => removeMut.mutate(it.id) },
            ],
        );

    const header = (
        <View style={styles.headerCard}>
            <Pressable onPress={() => nav.goBack()}>
                <Text style={styles.back}>← Bảng điều khiển</Text>
            </Pressable>
            <Text style={styles.h1}>Vật phẩm: {storyTitle || 'Truyện'}</Text>
            <Text style={styles.sub}>
                Người đọc mua vật phẩm bằng xu; doanh thu về ví của bạn (đã trừ phí nền tảng).
            </Text>
            <Pressable style={styles.primaryBtn} onPress={() => setCreating(true)}>
                <Ionicons name="add" size={20} color={colors.onPrimary} />
                <Text style={styles.primaryText}>Thêm vật phẩm</Text>
            </Pressable>
        </View>
    );

    return (
        <View style={styles.container}>
            {q.isLoading ? (
                <ActivityIndicator style={{ marginTop: spacing.xl }} color={colors.primary} />
            ) : (
                <FlatList
                    data={q.data ?? []}
                    keyExtractor={(i) => i.id}
                    contentContainerStyle={styles.list}
                    ListHeaderComponent={header}
                    refreshing={q.isRefetching}
                    onRefresh={() => q.refetch()}
                    ListEmptyComponent={
                        <View style={styles.empty}>
                            <Text style={styles.emptyText}>
                                Chưa có vật phẩm nào. Bấm &quot;Thêm vật phẩm&quot; để tạo.
                            </Text>
                        </View>
                    }
                    renderItem={({ item }) => (
                        <View style={[styles.card, !item.isActive && { opacity: 0.6 }]}>
                            <Image
                                source={resolveImageUrl(item.imageUrl)}
                                style={styles.thumb}
                                contentFit="cover"
                            />
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <View style={styles.nameRow}>
                                    <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                                    {!item.isActive ? (
                                        <View style={styles.badge}>
                                            <Text style={styles.badgeText}>Ngừng bán</Text>
                                        </View>
                                    ) : null}
                                    {item.fileUrl ? (
                                        <Ionicons name="document-text-outline" size={16} color={colors.onSurfaceVariant} />
                                    ) : null}
                                </View>
                                <Text style={styles.meta}>
                                    {fmt(item.price)} xu · Đã bán {item.soldQuantity} · Thu {fmt(item.revenue)} xu
                                    {item.stock !== null ? ` · Tồn kho ${item.remaining}/${item.stock}` : ''}
                                </Text>
                                <View style={styles.rowActions}>
                                    <Switch
                                        value={item.isActive}
                                        onValueChange={() => toggleMut.mutate(item)}
                                        trackColor={{ true: colors.primary, false: colors.outlineVariant }}
                                    />
                                    <Text style={styles.metaSmall}>Đang bán</Text>
                                    <View style={{ flex: 1 }} />
                                    <Pressable style={styles.iconBtn} onPress={() => setEditing(item)} accessibilityLabel="Sửa">
                                        <Ionicons name="create-outline" size={18} color={colors.onSurface} />
                                    </Pressable>
                                    <Pressable
                                        style={[styles.iconBtn, { borderColor: colors.error }]}
                                        onPress={() => askDelete(item)}
                                        accessibilityLabel="Xoá"
                                    >
                                        <Ionicons name="trash-outline" size={18} color={colors.error} />
                                    </Pressable>
                                </View>
                            </View>
                        </View>
                    )}
                />
            )}

            {creating || editing ? (
                <ItemFormModal
                    storyId={storyId}
                    item={editing}
                    onClose={() => {
                        setCreating(false);
                        setEditing(null);
                    }}
                    onSaved={reload}
                />
            ) : null}
        </View>
    );
};

const ItemFormModal: React.FC<{
    storyId: string;
    item: StoryItemManage | null;
    onClose: () => void;
    onSaved: () => void;
}> = ({ storyId, item, onClose, onSaved }) => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const [name, setName] = useState(item?.name ?? '');
    const [description, setDescription] = useState(item?.description ?? '');
    const [imageUrl, setImageUrl] = useState(item?.imageUrl ?? '');
    const [fileUrl, setFileUrl] = useState(item?.fileUrl ?? '');
    const [price, setPrice] = useState(item ? String(item.price) : '');
    const [isActive, setIsActive] = useState(item?.isActive ?? true);
    const [limitStock, setLimitStock] = useState(item ? item.stock !== null : false);
    const [stock, setStock] = useState(item && item.stock !== null ? String(item.stock) : '');
    const [uploading, setUploading] = useState(false);
    const [busy, setBusy] = useState(false);

    const pickImage = async () => {
        try {
            const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!perm.granted) {
                Alert.alert('Thiếu quyền', 'App cần truy cập thư viện ảnh để chọn ảnh vật phẩm.');
                return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                quality: 1,
            });
            if (result.canceled || !result.assets[0]) return;
            const asset = result.assets[0];
            setUploading(true);
            const normalized = await normalizeImageToTarget(asset.uri, COVER_NORMALIZE, 2 * 1024 * 1024);
            const url = await StoryItemsApi.uploadImage({
                uri: normalized.uri,
                name: asset.fileName ?? 'item.jpg',
                type: 'image/jpeg',
            });
            setImageUrl(url);
        } catch (e) {
            Alert.alert('Lỗi', describeError(e) || 'Tải ảnh lỗi');
        } finally {
            setUploading(false);
        }
    };

    const submit = async () => {
        const priceNum = Number(price);
        const stockNum = limitStock ? Number(stock) : null;
        if (!name.trim()) return Alert.alert('Lỗi', 'Nhập tên vật phẩm');
        if (!imageUrl) return Alert.alert('Lỗi', 'Tải ảnh vật phẩm');
        if (!Number.isInteger(priceNum) || priceNum < 1) return Alert.alert('Lỗi', 'Giá không hợp lệ');
        if (limitStock && (!Number.isInteger(stockNum!) || stockNum! < 0)) {
            return Alert.alert('Lỗi', 'Tồn kho không hợp lệ');
        }
        setBusy(true);
        try {
            const dto = {
                name: name.trim(),
                description: description.trim(),
                imageUrl,
                fileUrl: fileUrl.trim(),
                price: priceNum,
                stock: stockNum,
                isActive,
            };
            if (item) await StoryItemsApi.update(item.id, dto);
            else await StoryItemsApi.create(storyId, dto);
            onSaved();
            onClose();
        } catch (e) {
            Alert.alert('Lỗi', describeError(e) || 'Lưu thất bại');
        } finally {
            setBusy(false);
        }
    };

    const ph = colors.onSurfaceVariant;
    return (
        <Modal visible animationType="slide" onRequestClose={onClose} transparent>
            <KeyboardAvoidingView
                style={styles.modalBackdrop}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <View style={styles.modalSheet}>
                    <View style={styles.modalHead}>
                        <Text style={styles.modalTitle}>{item ? 'Sửa vật phẩm' : 'Thêm vật phẩm'}</Text>
                        <Pressable onPress={onClose} hitSlop={8}>
                            <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
                        </Pressable>
                    </View>
                    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md }}>
                        <Text style={styles.label}>Ảnh vật phẩm *</Text>
                        <View style={styles.imgRow}>
                            {imageUrl ? (
                                <Image source={resolveImageUrl(imageUrl)} style={styles.imgPreview} contentFit="cover" />
                            ) : (
                                <View style={[styles.imgPreview, styles.imgEmpty]}>
                                    <Ionicons name="cube-outline" size={30} color={ph} />
                                </View>
                            )}
                            <Pressable style={styles.outlineBtn} onPress={pickImage} disabled={uploading}>
                                {uploading ? (
                                    <ActivityIndicator size="small" color={colors.primary} />
                                ) : (
                                    <Ionicons name="cloud-upload-outline" size={18} color={colors.onSurface} />
                                )}
                                <Text style={styles.outlineText}>{imageUrl ? 'Đổi ảnh' : 'Tải ảnh'}</Text>
                            </Pressable>
                        </View>

                        <Text style={styles.label}>Tên *</Text>
                        <TextInput
                            value={name}
                            onChangeText={setName}
                            maxLength={200}
                            placeholder="Vd: Ngoại truyện đặc biệt"
                            placeholderTextColor={ph}
                            style={styles.input}
                        />

                        <Text style={styles.label}>Mô tả</Text>
                        <TextInput
                            value={description}
                            onChangeText={setDescription}
                            multiline
                            placeholderTextColor={ph}
                            style={[styles.input, { minHeight: 64, textAlignVertical: 'top' }]}
                        />

                        <Text style={styles.label}>Giá (xu) *</Text>
                        <TextInput
                            value={price}
                            onChangeText={(t) => setPrice(t.replace(/[^0-9]/g, ''))}
                            keyboardType="number-pad"
                            placeholderTextColor={ph}
                            style={styles.input}
                        />

                        <View style={styles.switchRow}>
                            <Text style={styles.switchLabel}>Đang bán</Text>
                            <Switch
                                value={isActive}
                                onValueChange={setIsActive}
                                trackColor={{ true: colors.primary, false: colors.outlineVariant }}
                            />
                        </View>

                        <View style={styles.switchRow}>
                            <Text style={styles.switchLabel}>Giới hạn số lượng (tồn kho)</Text>
                            <Switch
                                value={limitStock}
                                onValueChange={setLimitStock}
                                trackColor={{ true: colors.primary, false: colors.outlineVariant }}
                            />
                        </View>
                        {limitStock ? (
                            <TextInput
                                value={stock}
                                onChangeText={(t) => setStock(t.replace(/[^0-9]/g, ''))}
                                keyboardType="number-pad"
                                placeholder="Số lượng tối đa"
                                placeholderTextColor={ph}
                                style={styles.input}
                            />
                        ) : null}

                        <Text style={styles.label}>File tải về (tuỳ chọn)</Text>
                        <TextInput
                            value={fileUrl}
                            onChangeText={setFileUrl}
                            autoCapitalize="none"
                            autoCorrect={false}
                            keyboardType="url"
                            placeholder="Dán link file (https://…)"
                            placeholderTextColor={ph}
                            style={styles.input}
                        />
                        <Text style={styles.hint}>
                            Chọn file từ máy chưa hỗ trợ trong app — tải file ở bản web rồi dán link, hoặc dán link có sẵn.
                            Chỉ người đã mua tải được.
                        </Text>

                        <Pressable
                            style={[styles.primaryBtn, (busy || uploading) && { opacity: 0.5 }]}
                            onPress={submit}
                            disabled={busy || uploading}
                        >
                            {busy ? <ActivityIndicator size="small" color={colors.onPrimary} /> : null}
                            <Text style={styles.primaryText}>{item ? 'Lưu' : 'Thêm vật phẩm'}</Text>
                        </Pressable>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surfaceContainerLow },
        list: { padding: spacing.lg, gap: spacing.md },
        headerCard: { gap: spacing.sm, marginBottom: spacing.sm },
        back: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.primary },
        h1: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 22, color: colors.onSurface },
        sub: { fontFamily: 'Inter_400Regular', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
        primaryBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            height: 46,
            borderRadius: radius.md,
            backgroundColor: colors.primary,
        },
        primaryText: { fontFamily: 'Inter_500Medium', fontSize: 16, color: colors.onPrimary },
        empty: { padding: spacing.xl, borderRadius: radius.md, backgroundColor: colors.surfaceContainer },
        emptyText: {
            textAlign: 'center',
            fontFamily: 'Inter_400Regular',
            fontSize: fontSize.sm,
            color: colors.onSurfaceVariant,
        },
        card: {
            flexDirection: 'row',
            gap: spacing.md,
            padding: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainer,
        },
        thumb: { width: 64, height: 64, borderRadius: radius.sm, backgroundColor: colors.surfaceVariant },
        nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
        name: { flexShrink: 1, fontFamily: 'Inter_700Bold', fontSize: 15, color: colors.onSurface },
        badge: {
            paddingHorizontal: spacing.sm,
            paddingVertical: 2,
            borderRadius: 999,
            backgroundColor: colors.surfaceVariant,
        },
        badgeText: { fontFamily: 'Inter_400Regular', fontSize: 11, color: colors.onSurfaceVariant },
        meta: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant, marginTop: 2 },
        metaSmall: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
        rowActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
        iconBtn: {
            padding: 8,
            borderRadius: radius.sm,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
        modalSheet: {
            maxHeight: '92%',
            padding: spacing.lg,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            backgroundColor: colors.surfaceContainer,
        },
        modalHead: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: spacing.md,
        },
        modalTitle: { fontFamily: 'BeVietnamPro_700Bold', fontSize: 18, color: colors.onSurface },
        label: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurfaceVariant },
        input: {
            minHeight: 44,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: radius.sm,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            backgroundColor: colors.surfaceContainerLow,
            fontFamily: 'Inter_400Regular',
            fontSize: 15,
            color: colors.onSurface,
        },
        imgRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
        imgPreview: { width: 80, height: 80, borderRadius: radius.sm },
        imgEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceVariant },
        outlineBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
            borderRadius: radius.sm,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
        },
        outlineText: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurface },
        switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
        switchLabel: { fontFamily: 'Inter_500Medium', fontSize: fontSize.sm, color: colors.onSurface },
        hint: { fontFamily: 'Inter_400Regular', fontSize: fontSize.xs, color: colors.onSurfaceVariant },
    });
