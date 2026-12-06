-- Đo người đọc thật: mã khách ẩn danh (băm) cho view_logs.
ALTER TABLE "view_logs" ADD COLUMN IF NOT EXISTS "visitorId" TEXT;

-- Email giữ chân: cờ nhận email + mốc gửi gần nhất.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "emailUpdatesEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastDigestEmailAt" TIMESTAMP(3);

-- Cài đặt: email giữ chân + quảng bá truyện (đều mặc định TẮT).
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "emailDigestEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "authorWeeklyReportEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "storyPromotionEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "storyPromotionPricePerDay" INTEGER NOT NULL DEFAULT 20;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "storyPromotionMaxActive" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "storyPromotionFreeDays" INTEGER NOT NULL DEFAULT 0;

-- Giao dịch xu quảng bá truyện.
ALTER TYPE "TransactionType" ADD VALUE IF NOT EXISTS 'STORY_PROMOTION';

-- Quảng bá truyện.
DO $$ BEGIN
  CREATE TYPE "StoryPromotionSource" AS ENUM ('PAID', 'FREE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "story_promotions" (
    "id" TEXT NOT NULL,
    "storyId" TEXT NOT NULL,
    "buyerId" TEXT,
    "days" INTEGER NOT NULL,
    "coinsPaid" INTEGER NOT NULL DEFAULT 0,
    "source" "StoryPromotionSource" NOT NULL DEFAULT 'PAID',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "story_promotions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "story_promotions_storyId_endsAt_idx" ON "story_promotions"("storyId", "endsAt");
CREATE INDEX IF NOT EXISTS "story_promotions_endsAt_idx" ON "story_promotions"("endsAt");
CREATE INDEX IF NOT EXISTS "story_promotions_buyerId_idx" ON "story_promotions"("buyerId");

DO $$ BEGIN
  ALTER TABLE "story_promotions" ADD CONSTRAINT "story_promotions_storyId_fkey"
    FOREIGN KEY ("storyId") REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "story_promotions" ADD CONSTRAINT "story_promotions_buyerId_fkey"
    FOREIGN KEY ("buyerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
