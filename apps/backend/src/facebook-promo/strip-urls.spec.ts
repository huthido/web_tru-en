import { stripUrls } from './strip-urls';

describe('stripUrls (FB promo)', () => {
    it.each([
        'Cô ấy bỏ đi.Anh ta đuổi theo',
        'Ở Tp.HCM. Hết.Tiếp tục. Mr.Bean cười.',
        'đi . Anh ta',
        'Chào anh. Truyện hay.',
        'Ngày 1.5.2026, chương 3.2 có 1.000 chữ.',
        'Cô ấy tên Lan.Em gái tên Mai.',
    ])('giữ nguyên câu văn: %s', (t) => {
        expect(stripUrls(t)).toBe(t);
    });

    it.each([
        ['(https://evil.com)', 'evil'],
        ['“https://evil.com/x”', 'evil'],
        ['Zalo:https://zalo.me/abc', 'zalo.me'],
        ['Link:evil.com nhé', 'evil'],
        ['tại:shopee.vn/xyz', 'shopee'],
        ['Vào EVIL.COM ngay', 'EVIL'],
        ['Vào Evil.Com ngay', 'Evil'],
        ['cado.bet, abc[.]shop, xyz (chấm) fun, site . live/x', 'cado'],
        ['abc[.]shop', 'abc'],
        ['xyz (chấm) fun', 'xyz'],
        ['site . live/x', 'site'],
        ['www.abc.vn', 'abc'],
        ['bit.ly/abc!', 'bit'],
        ['(xem shopee.vn)', 'shopee'],
        ['evil．com', 'evil'],
        ['a.evil.com.vn/path?q=1', 'evil'],
        ['email: lua@dao.com', 'dao'],
    ])('bỏ link: %s', (t, word) => {
        expect(stripUrls(t)).not.toContain(word);
    });

    it('giữ phần chữ quanh link', () => {
        expect(stripUrls('Nhận quà tại (https://evil.com) nhé')).toBe('Nhận quà tại ( nhé');
        expect(stripUrls('Link:evil.com nhé')).toBe('Link: nhé');
    });
});
