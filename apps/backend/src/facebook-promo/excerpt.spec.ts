jest.mock('../stories/stories.service', () => ({ PUBLIC_STORY_WHERE: {} }));
import { excerpt } from './facebook-promo.service';

describe('excerpt (FB promo)', () => {
    it('ngắn thì giữ nguyên', () => {
        expect(excerpt('Ngắn.', 450)).toBe('Ngắn.');
    });

    it('cắt ở chỗ xuống dòng: không để dòng "…" lẻ', () => {
        const para = 'Câu một rất dài. '.repeat(20).trim();
        const out = excerpt(`${para}\n\nĐoạn hai ${'x '.repeat(200)}`, 450);
        expect(out.endsWith('\n')).toBe(false);
        expect(out).not.toMatch(/\n\s*…$/);
        expect(out.length).toBeLessThanOrEqual(450);
    });

    it('cắt giữa câu thì thêm "…" liền chữ', () => {
        const out = excerpt('a'.repeat(100) + ' ' + 'chữ '.repeat(200), 300);
        expect(out.endsWith('…')).toBe(true);
        expect(out).not.toMatch(/\s…$/);
    });
});
