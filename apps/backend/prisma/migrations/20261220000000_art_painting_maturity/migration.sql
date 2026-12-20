-- Phân loại 18+ cho ảnh nghệ thuật, story ảnh 24h và tranh (dùng lại enum StoryMaturity).
-- Mặc định ALL nên không ẩn nội dung hiện có.
ALTER TABLE "art_posts"   ADD COLUMN IF NOT EXISTS "maturity" "StoryMaturity" NOT NULL DEFAULT 'ALL';
ALTER TABLE "art_stories" ADD COLUMN IF NOT EXISTS "maturity" "StoryMaturity" NOT NULL DEFAULT 'ALL';
ALTER TABLE "paintings"   ADD COLUMN IF NOT EXISTS "maturity" "StoryMaturity" NOT NULL DEFAULT 'ALL';
