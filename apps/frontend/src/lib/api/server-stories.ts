/**
 * Đọc truyện/chương từ phía server để:
 *  - sinh metadata (title, description, canonical, og),
 *  - nạp sẵn dữ liệu vào react-query cache trước khi render (HydrationBoundary),
 *    nhờ đó HTML trả về đã có nội dung thật thay vì spinner.
 */
import { serverGet } from './server-api';
import type { Story } from './stories.service';
import type { Chapter } from './chapters.service';

const STORY_REVALIDATE = 300; // 5 phút
const CHAPTER_REVALIDATE = 600; // 10 phút

export async function getStoryServer(slug: string): Promise<Story | null> {
  if (!slug) return null;
  const story = await serverGet<Story>(`/stories/${slug}`, { revalidate: STORY_REVALIDATE });
  return story && (story as any).id ? story : null;
}

/** Slug trên URL có thể còn ở dạng mã hoá (%E4…) — giải mã rồi mới so, không thì trang tự chuyển hướng vào chính nó. */
function sameSlug(urlSlug: string, slug: string): boolean {
  if (urlSlug === slug) return true;
  try {
    return decodeURIComponent(urlSlug) === slug;
  } catch {
    return true; // URL hỏng: không chuyển hướng
  }
}

/**
 * Truyện đã đổi tên: API vẫn tìm ra truyện theo đường dẫn cũ, nhưng `story.slug` là đường dẫn đang dùng.
 * Trả đường dẫn đang dùng (đã mã hoá để ghép vào URL) khi cần chuyển hướng; null = URL đang đúng.
 */
export async function getMovedStorySlug(urlSlug: string): Promise<string | null> {
  const story = await getStoryServer(urlSlug);
  if (!story || sameSlug(urlSlug, story.slug)) return null;
  // Hỏi lại, không dùng bản lưu 5 phút: truyện vừa đổi về tên cũ thì hai bản lưu trỏ vào nhau → chuyển hướng vòng.
  const fresh = await serverGet<Story>(`/stories/${urlSlug}`, { revalidate: 0 });
  return fresh?.slug && !sameSlug(urlSlug, fresh.slug) ? encodeURIComponent(fresh.slug) : null;
}

export async function getChaptersServer(slug: string): Promise<Chapter[]> {
  if (!slug) return [];
  const payload = await serverGet<Chapter[] | { data: Chapter[] }>(
    `/stories/${slug}/chapters`,
    { revalidate: STORY_REVALIDATE }
  );

  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray((payload as any).data)) return (payload as any).data;
  return [];
}

export async function getChapterServer(
  storySlug: string,
  chapterSlug: string
): Promise<Chapter | null> {
  if (!storySlug || !chapterSlug) return null;
  const chapter = await serverGet<Chapter>(
    `/stories/${storySlug}/chapters/${chapterSlug}`,
    { revalidate: CHAPTER_REVALIDATE }
  );
  return chapter && (chapter as any).id ? chapter : null;
}

/** Bỏ thẻ HTML để lấy phần chữ dùng cho meta description. */
export function toPlainText(html?: string | null): string {
  if (!html) return '';
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(text: string, max: number = 160): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 3).trimEnd()}...`;
}
