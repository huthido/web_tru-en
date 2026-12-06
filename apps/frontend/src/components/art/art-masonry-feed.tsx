'use client';

import { useRef, useCallback } from 'react';
import { useArtFeed } from '@/lib/api/hooks/use-art';
import { ArtCard } from './art-card';
import { Fragment } from 'react';
import Link from 'next/link';
import { Loader2, ImageIcon, BookOpen } from 'lucide-react';
import { OptimizedImage } from '@/components/ui/optimized-image';
import { shouldUnoptimizeImage } from '@/utils/image-utils';
import { usePromotedStories } from '@/components/home/personal-rows';
import type { Story } from '@/lib/api/stories.service';

/** Cứ bấy nhiêu bài đăng thì chèn một thẻ truyện đang được quảng bá. */
const PROMOTED_EVERY = 5;

/** Thẻ truyện được quảng bá chèn giữa bảng tin — luôn gắn nhãn "Được quảng bá". */
function PromotedStoryCard({ story }: { story: Story }) {
  const author = story.authorName || story.author?.displayName || story.author?.username || null;
  return (
    <Link
      href={`/truyen/${story.slug}`}
      className="flex gap-3 p-3 bg-surface border border-outline-variant/20 rounded-2xl shadow-sm hover:bg-surface-container transition-colors"
    >
      <div className="relative w-20 h-28 flex-shrink-0 rounded-lg overflow-hidden bg-surface-variant">
        {story.coverImage && (
          <OptimizedImage
            src={story.coverImage}
            alt={story.title}
            fill
            sizes="80px"
            objectFit="cover"
            quality={70}
            unoptimized={shouldUnoptimizeImage(story.coverImage)}
          />
        )}
      </div>
      <div className="flex-1 min-w-0 flex flex-col">
        <span className="self-start text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant mb-1">
          Được quảng bá
        </span>
        <p className="text-sm font-bold text-on-surface line-clamp-2">{story.title}</p>
        {author && <p className="text-xs text-on-surface-variant line-clamp-1 mt-0.5">{author}</p>}
        {story.description && (
          <p className="text-xs text-on-surface-variant line-clamp-2 mt-1">{story.description}</p>
        )}
        <span className="mt-auto pt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary">
          <BookOpen className="w-3.5 h-3.5" /> Đọc truyện
        </span>
      </div>
    </Link>
  );
}

interface Props {
  currentUserId?: string;
}

function SkeletonPost() {
  return (
    <div className="bg-surface border border-outline-variant/20 rounded-2xl overflow-hidden shadow-sm animate-pulse">
      <div className="flex items-center gap-3 px-4 py-3">
        <div className="w-9 h-9 rounded-full bg-surface-variant" />
        <div className="flex-1 space-y-1.5">
          <div className="h-3 w-28 bg-surface-variant rounded" />
          <div className="h-2.5 w-16 bg-surface-variant rounded" />
        </div>
      </div>
      <div className="bg-surface-variant" style={{ height: 320 }} />
      <div className="px-4 py-3 space-y-2">
        <div className="h-3 w-20 bg-surface-variant rounded" />
        <div className="h-3 w-48 bg-surface-variant rounded" />
      </div>
    </div>
  );
}

export function ArtMasonryFeed({ currentUserId }: Props) {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading } = useArtFeed();

  const refCallback = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage();
        },
        { rootMargin: '300px' },
      );
      obs.observe(node);
      return () => obs.disconnect();
    },
    [hasNextPage, isFetchingNextPage, fetchNextPage],
  );

  const posts = data?.pages.flatMap((p) => p.items) ?? [];
  const { data: promoted = [] } = usePromotedStories(12);

  if (isLoading) {
    return (
      <div className="max-w-xl mx-auto space-y-4 px-0 sm:px-4">
        {[0, 1, 2].map((i) => <SkeletonPost key={i} />)}
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <div className="py-20 flex flex-col items-center gap-3 text-on-surface-variant">
        <ImageIcon className="w-14 h-14 opacity-25" />
        <p className="text-sm font-medium">Chưa có bài đăng nào</p>
        <p className="text-xs opacity-60">Hãy là người đăng ảnh đầu tiên!</p>
      </div>
    );
  }

  return (
    <>
      <div className="max-w-xl mx-auto space-y-4 px-0 sm:px-4">
        {posts.map((post, index) => {
          const slot = (index + 1) / PROMOTED_EVERY;
          const story =
            promoted.length > 0 && Number.isInteger(slot) ? promoted[(slot - 1) % promoted.length] : null;
          return (
            <Fragment key={post.id}>
              <ArtCard post={post} currentUserId={currentUserId} />
              {story && <PromotedStoryCard story={story} />}
            </Fragment>
          );
        })}
      </div>

      <div ref={refCallback} className="h-1" />

      {isFetchingNextPage && (
        <div className="flex justify-center py-6">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
        </div>
      )}
    </>
  );
}
