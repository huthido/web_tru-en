import React from 'react';
import { permanentRedirect } from 'next/navigation';
import { getMovedStorySlug } from '@/lib/api/server-stories';

type Props = { children: React.ReactNode; params: { slug: string } };

/**
 * Link cũ của truyện đã đổi tên → 308 sang đường dẫn đang dùng.
 *
 * Vì sao có nhóm (chi-tiet): chuyển hướng phải nằm NGOÀI loading.tsx. Bên trong nó, màn hình chờ đã được gửi kèm mã
 * 200, chuyển hướng chỉ còn chạy bằng JS nên Facebook/Google không theo được. Còn `[slug]/layout.tsx` thì chạy cho cả
 * trang chương, đặt ở đó sẽ kéo link chương về trang truyện. Đừng đưa loading.tsx trở lại `[slug]/`.
 */
export default async function StoryDetailLayout({ children, params }: Props) {
  const moved = await getMovedStorySlug(params.slug);
  if (moved) permanentRedirect(`/truyen/${moved}`);
  return <>{children}</>;
}
