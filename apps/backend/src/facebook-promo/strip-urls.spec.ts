import { containsLink } from './strip-urls';

describe('containsLink (FB promo)', () => {
    it.each([
        'Cô ấy bỏ đi.Anh ta đuổi theo',
        'Hết.Tiếp tục.',
        'đi . Anh ta',
        'Chào anh. Truyện hay.',
        'Ngày 1.5.2026, chương 3.2 có 1.000 chữ.',
        'Cô ấy tên Lan. Em gái tên Mai.',
        '',
    ])('không có link: %s', (t) => {
        expect(containsLink(t)).toBe(false);
    });

    it.each([
        '(https://evil.com)',
        '“https://evil.com/x”',
        'Zalo:https://zalo.me/abc',
        'Link:evil.com nhé',
        'tại:shopee.vn/xyz',
        'Vào EVIL.COM ngay',
        'Vào Evil.Com ngay',
        'abc[.]shop',
        'xyz (chấm) fun',
        'xyz chấm fun',
        'site . live/x',
        'www.abc.vn',
        'bit.ly/abc!',
        'goo.gl/xxx',
        'is.gd/xxx',
        'rb.gy/abc',
        'evil.in',
        'evil.pl',
        'Liên hệ ...evil.com',
        'Xem tại:-evil.com',
        'đọc full ..shopee.vn/abc',
        'evil．com',
        'email: lua@dao.com',
        'Tiktok.com',
        'Đọc full ởvn88.com',
        'Vàoabc88.bet',
        'vn88\u200B.com',
        'vn88\u2060.\u00ADcom',
        'ｅｖｉｌ．ｃｏｍ',
    ])('có link: %s', (t) => {
        expect(containsLink(t)).toBe(true);
    });
});
