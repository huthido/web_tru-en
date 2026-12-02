/**
 * Bỏ mọi URL/tên miền trong nội dung do tác giả/người dùng viết (tên truyện, mô tả,
 * tên tác giả) trước khi đăng lên Trang Facebook chính thức — bài chỉ được có link
 * truyện của YÊU.
 *
 * - URL có scheme (`http://`, `https://`, `www.`) bị xoá ở BẤT KỲ vị trí nào, kể cả
 *   dính chữ/dấu câu phía trước: `(https://x.com)`, `Zalo:https://…`.
 * - Tên miền trần được tìm ở bất kỳ vị trí nào trong từ, TLD so theo danh sách
 *   KHÔNG phân biệt hoa thường (`X.COM` vẫn bị bắt), với ranh giới hiểu cả chữ tiếng
 *   Việt: "đi.Anh", "Hết.Tiếp", "Tp.HCM", "Mr.Bean" không phải tên miền.
 * - Chuẩn hoá trước các kiểu né: `abc[.]com`, `abc(.)com`, `abc[dot]com`,
 *   `abc (chấm) com`, `abc . com`, dấu chấm full-width.
 */

// Chữ cái (ASCII + Latin mở rộng/tiếng Việt) và chữ số: dùng làm "ranh giới từ".
const WORD = 'a-z0-9\\u00C0-\\u024F\\u1E00-\\u1EFF';

// TLD phổ biến + hay dùng cho spam/lừa đảo/cờ bạc. Chủ ý KHÔNG chứa đuôi trùng chữ
// tiếng Việt không dấu hay gặp sau dấu chấm viết dính.
const TLDS = [
    'com', 'net', 'org', 'vn', 'io', 'me', 'xyz', 'top', 'info', 'shop', 'site', 'live', 'fun', 'bet',
    'app', 'link', 'club', 'online', 'store', 'biz', 'cc', 'tv', 'ly', 'gg', 'co', 'to', 'us', 'uk',
    'ru', 'cn', 'asia', 'pro', 'win', 'vip', 'tk', 'ml', 'ga', 'cf', 'gq', 'pw', 'su', 'ws', 'one',
    'click', 'today', 'life', 'world', 'space', 'website', 'tech', 'dev', 'page', 'blog', 'news', 'mobi',
    'game', 'games', 'casino', 'poker', 'social', 'chat', 'email', 'icu', 'buzz', 'cyou', 'sbs', 'cfd',
    'bond', 'rest', 'lol', 'mom', 'love', 'sex', 'xxx', 'porn', 'adult', 'cam', 'tube', 'video', 'stream',
    'gift', 'money', 'cash', 'loan', 'finance', 'trade', 'market', 'shopping', 'sale', 'deals', 'store',
    'host', 'cloud', 'digital', 'network', 'media', 'agency', 'zone', 'plus', 'run', 'ink', 'wtf', 'ai',
    'id', 'th', 'ph', 'my', 'sg', 'kr', 'jp', 'tw', 'hk', 'eu', 'de', 'fr', 'ca', 'au',
];
const TLD_RE = `(?:${Array.from(new Set(TLDS)).join('|')})`;

// (tiền tố không phải chữ)(nhãn ASCII . ... . TLD)(không theo sau bởi chữ)(đường dẫn tuỳ chọn)
const DOMAIN_RE = new RegExp(
    `(^|[^${WORD}.@-])((?:[a-z0-9@](?:[a-z0-9-]*[a-z0-9])?\\.)+${TLD_RE})(?![${WORD}-])((?:[/:?#][^\\s]*)?)`,
    'gi',
);

export function stripUrls(s: string): string {
    let out = s
        .replace(/[．。﹒]/g, '.') // dấu chấm full-width
        .replace(/\s*[[(]\s*(?:\.|dot|chấm|cham)\s*[\])]\s*/gi, '.')
        .replace(new RegExp(`\\s+\\.\\s+(?=${TLD_RE}(?![${WORD}]))`, 'gi'), '.')
        .replace(/(?:https?:\/\/|www\.)\S*/gi, '')
        // email: bỏ phần tên trước @ (tên miền phía sau bị DOMAIN_RE xoá)
        .replace(/[a-z0-9._%+-]+@(?=[a-z0-9-]+\.)/gi, '@');
    // lặp vì một từ có thể chứa nhiều tên miền liền nhau
    for (let i = 0; i < 3; i++) {
        const next = out.replace(DOMAIN_RE, '$1');
        if (next === out) break;
        out = next;
    }
    return out.replace(/[ \t]{2,}/g, ' ').trim();
}
