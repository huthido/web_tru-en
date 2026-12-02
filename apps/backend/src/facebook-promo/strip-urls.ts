/**
 * Phát hiện link/tên miền trong nội dung do tác giả/người dùng viết (tên truyện, mô tả,
 * tên tác giả) trước khi đăng lên Trang Facebook chính thức.
 *
 * KHÔNG xoá chữ (xoá thì hoặc lọt link, hoặc cắt nhầm câu tiếng Việt) — chỉ trả có/không:
 * FacebookPromoService bỏ cả mô tả, hoặc không tự đăng truyện, khi thấy dấu hiệu link.
 * Vì thế bộ dò cố ý RỘNG: nhận nhầm ("Lan.Ai ngờ") chỉ làm bài ngắn đi, không bao giờ
 * đăng ra câu bị cắt hay lọt link.
 *
 * - Mọi `http(s)://`, `www.` ở bất kỳ vị trí nào.
 * - Mọi `nhãn.nhãn` ASCII với đuôi chữ cái 2–24 ký tự, không phân biệt hoa thường, ở bất kỳ
 *   vị trí nào (kể cả sau `.`/`-`/`:`) — trừ khi dính liền chữ có dấu ("đi.Anh", "Hết.Tiếp").
 * - Chuẩn hoá trước các kiểu né: `abc[.]com`, `abc(.)com`, `abc[dot]com`, `abc (chấm) com`,
 *   `abc . com`, dấu chấm full-width, email.
 */

// Chữ cái (ASCII + Latin mở rộng/tiếng Việt) và chữ số.
const WORD = 'a-z0-9\\u00C0-\\u024F\\u1E00-\\u1EFF';

const SCHEME_RE = /(?:https?:\/\/|www\.)/i;
const DOMAIN_RE = new RegExp(
    `(?:^|[^${WORD}])[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,24}(?![${WORD}])`,
    'i',
);

export function normalizeForLinkCheck(s: string): string {
    return s
        .replace(/[．。﹒]/g, '.') // dấu chấm full-width
        .replace(/\s*[[(]\s*(?:\.|dot|chấm|cham)\s*[\])]\s*/gi, '.')
        .replace(/\s+(?:dot|chấm|cham)\s+(?=[a-z]{2,24}(?![a-z]))/gi, '.')
        .replace(/\s+\.\s+(?=[a-z]{2,24}(?![a-z]))/gi, '.');
}

export function containsLink(s: string | null | undefined): boolean {
    if (!s) return false;
    const n = normalizeForLinkCheck(s);
    return SCHEME_RE.test(n) || DOMAIN_RE.test(n);
}
