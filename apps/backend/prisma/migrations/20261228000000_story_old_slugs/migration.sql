-- Đường dẫn cũ của truyện đã đổi tên: link đã chia sẻ vẫn mở được.
CREATE TABLE IF NOT EXISTS "story_old_slugs" (
    "slug" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "story_old_slugs_pkey" PRIMARY KEY ("slug"),
    CONSTRAINT "story_old_slugs_storyId_fkey" FOREIGN KEY ("storyId") REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "story_old_slugs_storyId_idx" ON "story_old_slugs"("storyId");

-- Hai truyện đã đổi tên sau khi bài giới thiệu lên Trang Facebook (link trong bài đang chết, 28/12/2026).
-- Bỏ qua nếu truyện không còn, hoặc đường dẫn cũ đã có truyện khác dùng.
INSERT INTO "story_old_slugs" ("slug", "storyId")
SELECT v."slug", s."id"
FROM (VALUES
    ('the-gioi', 'cmxbkydm50ni9aumohls01ghd'),
    ('xuyen-khong-den-mat-the-cung-nhau-phien-luu', 'cmxn7qtu700c214a5r230wyig')
) AS v("slug", "storyId")
JOIN "stories" s ON s."id" = v."storyId"
WHERE NOT EXISTS (SELECT 1 FROM "stories" o WHERE o."slug" = v."slug")
ON CONFLICT DO NOTHING;
