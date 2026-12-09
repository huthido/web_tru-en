import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { fontSize, spacing, typography, type ThemeColors } from '../theme';
import { useAppTheme } from '@/contexts/theme-context';
import { formatCount, formatRating } from '../lib/format';
import { StoryCover } from './StoryCover';
import type { RootNavigation } from '@/navigation/types';

/** Minimal shape a poster card needs — satisfied by Story and StoryRef. */
export interface StoryCardData {
    title: string;
    coverImage?: string | null;
    authorName?: string | null;
    author?: { displayName?: string | null; username?: string } | null;
    rating?: number;
    viewCount?: number;
}

interface Props {
    data: StoryCardData;
    width?: number;
    onPress: () => void;
}

/** Vertical poster card used in horizontal rows and grids. */
export function StoryCard({ data, width = 118, onPress }: Props) {
    const nav = useNavigation<RootNavigation>();
    const { colors } = useAppTheme();
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const author =
        data.authorName ||
        data.author?.displayName ||
        data.author?.username ||
        'Đang cập nhật';
    const authorUsername = data.author?.username;
    return (
        <Pressable style={{ width }} onPress={onPress}>
            <StoryCover uri={data.coverImage} width={width} />
            <Text numberOfLines={2} style={styles.title}>
                {data.title}
            </Text>
            {authorUsername ? (
                <Pressable
                    onPress={(e) => {
                        e.stopPropagation();
                        nav.navigate('UserProfile', { username: authorUsername });
                    }}
                    hitSlop={6}
                >
                    <Text numberOfLines={1} style={[styles.author, styles.authorLink]}>
                        {author}
                    </Text>
                </Pressable>
            ) : (
                <Text numberOfLines={1} style={styles.author}>
                    {author}
                </Text>
            )}
            <View style={styles.ratingRow}>
                <Ionicons name="star" size={13} color={colors.star} />
                <Text style={styles.rating}>{formatRating(data.rating)}</Text>
                <Text style={styles.rating}>·</Text>
                <Ionicons name="eye-outline" size={12} color={colors.onSurfaceVariant} />
                <Text style={styles.rating}>{formatCount(data.viewCount)}</Text>
            </View>
        </Pressable>
    );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
    title: {
        marginTop: spacing.sm,
        ...typography.bodySm,
        fontFamily: 'Inter_700Bold',
        fontSize: fontSize.md,
        lineHeight: 20,
        color: colors.onSurface,
    },
    author: {
        marginTop: 2,
        ...typography.bodySm,
        fontSize: fontSize.sm,
        color: colors.onSurfaceVariant,
    },
    authorLink: { color: colors.primary },
    ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },
    rating: { ...typography.bodySm, fontSize: fontSize.sm, color: colors.onSurfaceVariant },
});
