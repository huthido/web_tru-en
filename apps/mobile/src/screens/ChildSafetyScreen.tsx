import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { radius, spacing, typography, type ThemeColors } from '@/theme';
import { useAppTheme } from '@/contexts/theme-context';
import { htmlToBlocks } from '@/lib/html';
import { PagesApi } from '@/lib/api/feedback.service';
import type { RootNavigation } from '@/navigation/types';

const TITLE = 'Tiêu chuẩn an toàn cho trẻ em';

/**
 * Bản rút gọn dùng khi không tải được trang từ máy chủ (mất mạng…) — người
 * dùng vẫn đọc được điều cấm và vẫn báo cáo được ngay trong ứng dụng.
 */
const FALLBACK: string[] = [
    'YÊU nghiêm cấm tuyệt đối việc bóc lột và xâm hại tình dục trẻ em (CSAE), bao gồm mọi tài liệu xâm hại tình dục trẻ em (CSAM): hình ảnh, video, tranh vẽ, truyện, âm thanh hay văn bản tình dục hoá người dưới 18 tuổi, và mọi hành vi dụ dỗ, gạ gẫm trẻ em.',
    'Nội dung vi phạm bị gỡ ngay, tài khoản bị khoá vĩnh viễn và vụ việc được báo cho cơ quan có thẩm quyền theo quy định pháp luật.',
    'Bạn có thể báo cáo nội dung hoặc tài khoản vi phạm bằng nút Báo cáo ở truyện, bình luận, bài đăng, trang cá nhân, hoặc gửi trực tiếp cho đội ngũ YÊU bằng nút bên dưới.',
];

/**
 * Tiêu chuẩn an toàn cho trẻ em — hiển thị ngay trong ứng dụng nội dung trang
 * `/an-toan-tre-em` do admin soạn (bảng pages, slug `child-safety`), kèm lối
 * tắt gửi báo cáo an toàn trẻ em.
 */
export const ChildSafetyScreen: React.FC = () => {
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const nav = useNavigation<RootNavigation>();

    const pageQ = useQuery({
        queryKey: ['page', 'child-safety'],
        queryFn: () => PagesApi.get('child-safety'),
        staleTime: 60 * 60 * 1000,
    });

    const title = pageQ.data?.title?.trim() || TITLE;
    const paragraphs = useMemo(() => {
        const blocks = htmlToBlocks(pageQ.data?.content)
            .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
            .map((b) => b.text);
        // Dòng đầu của trang thường lặp lại tiêu đề — bỏ để khỏi hiện hai lần.
        if (blocks.length && blocks[0].toLowerCase() === title.toLowerCase()) blocks.shift();
        return blocks.length ? blocks : FALLBACK;
    }, [pageQ.data, title]);

    return (
        <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
            <View style={styles.hero}>
                <Ionicons name="shield-checkmark" size={28} color={colors.primary} />
                <Text style={styles.title}>{title}</Text>
            </View>

            {pageQ.isLoading ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.xl }} />
            ) : (
                <View style={styles.body}>
                    {paragraphs.map((text, i) => (
                        <Text
                            key={i}
                            // Dòng ngắn đánh số ("1. …") là tiêu đề mục trong bản admin soạn.
                            style={/^\d+\.\s/.test(text) && text.length < 80 ? styles.heading : styles.paragraph}
                        >
                            {text}
                        </Text>
                    ))}
                </View>
            )}

            <Pressable
                style={styles.reportBtn}
                onPress={() => nav.navigate('Feedback', { category: 'CHILD_SAFETY' })}
            >
                <Ionicons name="flag" size={16} color={colors.onPrimary} />
                <Text style={styles.reportBtnText}>Báo cáo vấn đề an toàn trẻ em</Text>
            </Pressable>
            <Text style={styles.hint}>
                Nếu một trẻ đang gặp nguy hiểm, hãy gọi Tổng đài Quốc gia Bảo vệ Trẻ em 111 (miễn
                phí, 24/7).
            </Text>
        </ScrollView>
    );
};

const makeStyles = (colors: ThemeColors) =>
    StyleSheet.create({
        screen: { flex: 1, backgroundColor: colors.background },
        content: { padding: spacing.lg, paddingBottom: spacing.xl * 2, gap: spacing.lg },
        hero: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.md,
            padding: spacing.md,
            borderRadius: radius.lg,
            backgroundColor: colors.primaryContainer,
        },
        title: { ...typography.bodyMd, fontFamily: 'BeVietnamPro_700Bold', color: colors.onSurface, flex: 1 },
        body: { gap: spacing.md },
        heading: { ...typography.bodyMd, fontFamily: 'Inter_700Bold', color: colors.onSurface, marginTop: spacing.sm },
        paragraph: { ...typography.bodyMd, color: colors.onSurface, lineHeight: 23 },
        reportBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: spacing.sm,
            backgroundColor: colors.primary,
            borderRadius: radius.md,
            paddingVertical: spacing.md,
        },
        reportBtnText: { color: colors.onPrimary, fontWeight: '700', fontSize: 15 },
        hint: { ...typography.bodySm, color: colors.onSurfaceVariant, textAlign: 'center', lineHeight: 20 },
    });
