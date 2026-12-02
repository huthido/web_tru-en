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
 *   vị trí nào (kể cả sau `.`/`-`/`:`) khi đứng sau ký tự không phải chữ.
 * - Đuôi RỦI RO CAO (com/net/vn/bet/vip…) bị bắt cả khi dính liền chữ có dấu ("ởvn88.com").
 * - Trước khi dò: NFKC (gộp chữ full-width/biến thể), bỏ ký tự vô hình (U+200B…, U+00AD),
 *   chuẩn hoá kiểu né `abc[.]com`, `abc(.)com`, `abc[dot]com`, `abc (chấm) com`, `abc . com`.
 */

// Chữ cái (ASCII + Latin mở rộng/tiếng Việt) và chữ số.
const WORD = 'a-z0-9\\u00C0-\\u024F\\u1E00-\\u1EFF';

const SCHEME_RE = /(?:https?:\/\/|www\.)/i;
const DOMAIN_RE = new RegExp(
    `(?:^|[^${WORD}])[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,24}(?![${WORD}])`,
    'i',
);
const RISKY_TLDS =
    'com|net|org|vn|io|me|xyz|top|info|shop|site|live|fun|bet|vip|club|online|store|biz|cc|tv|' +
    'ly|gg|win|casino|poker|game|games|link|click|icu|buzz|cyou|sbs|cfd|bond|asia|pro|app|one|world|life|today|ws|pw|tk';
// Đuôi rủi ro: KHÔNG cần ranh giới phía trước (bắt cả "ởvn88.com"), chỉ cần không dính chữ phía sau.
const RISKY_RE = new RegExp(`[a-z0-9-]+\\.(?:${RISKY_TLDS})(?![a-z0-9])`, 'i');
const INVISIBLE_RE = new RegExp('[\\u00AD\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\uFEFF]', 'g');
const WIDE_DOT_RE = new RegExp('[\\uFF0E\\u3002\\uFE52\\u2024]', 'g');

export function normalizeForLinkCheck(s: string): string {
    return s
        .normalize('NFKC')
        .replace(INVISIBLE_RE, '')
        .replace(WIDE_DOT_RE, '.')
        .replace(/\s*[[(]\s*(?:\.|dot|chấm|cham)\s*[\])]\s*/gi, '.')
        .replace(/\s+(?:dot|chấm|cham)\s+(?=[a-z]{2,24}(?![a-z]))/gi, '.')
        .replace(/\s+\.\s+(?=[a-z]{2,24}(?![a-z]))/gi, '.');
}

export function containsLink(s: string | null | undefined): boolean {
    if (!s) return false;
    const n = normalizeForLinkCheck(s);
    return SCHEME_RE.test(n) || DOMAIN_RE.test(n) || RISKY_RE.test(n);
}
