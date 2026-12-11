import React from 'react';
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

// Màu đồng vàng là màu nhận diện, cố ý giống nhau ở cả giao diện sáng lẫn tối.
const FACE = '#FFC83D';
const RIM = '#E69A00';
const HEART = '#B45309';

/** Biểu tượng yêu YÊU: đồng vàng có trái tim ở giữa. Dùng cho mọi chỗ hiển thị yêu. */
export function CoinIcon({ size = 16 }: { size?: number }) {
    return (
        <View
            style={{
                width: size,
                height: size,
                borderRadius: size / 2,
                borderWidth: Math.max(1, Math.round(size * 0.08)),
                borderColor: RIM,
                backgroundColor: FACE,
                alignItems: 'center',
                justifyContent: 'center',
            }}
        >
            <Ionicons name="heart" size={Math.round(size * 0.62)} color={HEART} />
        </View>
    );
}
