import React, { useEffect, useState } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Khoảng đệm cuối một bottom sheet (Modal) có ô nhập, để thanh điều hướng /
 * home indicator không che ô nhập (app bật edge-to-edge).
 *
 * - Dùng View đệm chứ không `paddingBottom` vì KeyboardAvoidingView
 *   (`behavior="padding"` trên iOS) ghi đè paddingBottom của style.
 * - Bàn phím đang mở → cao 0: phần bàn phím che đã gồm vùng thanh điều hướng,
 *   thêm inset sẽ đẩy ô nhập cách bàn phím một khoảng thừa.
 * - Sheet dùng spacer này thì KHÔNG đặt paddingBottom riêng (tránh cộng đôi).
 */
export function SheetBottomSpacer({ min = 16 }: { min?: number }) {
    const insets = useSafeAreaInsets();
    const [keyboardOpen, setKeyboardOpen] = useState(false);

    useEffect(() => {
        // iOS có sự kiện "Will" (khớp animation); Android chỉ có "Did".
        const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const s = Keyboard.addListener(showEvt, () => setKeyboardOpen(true));
        const h = Keyboard.addListener(hideEvt, () => setKeyboardOpen(false));
        return () => {
            s.remove();
            h.remove();
        };
    }, []);

    return <View style={{ height: keyboardOpen ? 0 : Math.max(insets.bottom, min) }} />;
}
