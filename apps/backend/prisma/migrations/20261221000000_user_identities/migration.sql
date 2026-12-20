-- CreateTable: nhiều danh tính OAuth cho một người dùng (không ghi đè nhau)
CREATE TABLE IF NOT EXISTS "user_identities" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "user_identities_provider_providerId_key" ON "user_identities"("provider", "providerId");
CREATE INDEX IF NOT EXISTS "user_identities_userId_idx" ON "user_identities"("userId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "user_identities" ADD CONSTRAINT "user_identities_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Backfill từ cột provider/providerId hiện có (bỏ tài khoản mật khẩu và tài khoản đã xoá)
INSERT INTO "user_identities" ("id", "userId", "provider", "providerId")
SELECT 'ui_' || md5(random()::text || clock_timestamp()::text || "id"), "id", "provider", "providerId"
FROM "users"
WHERE "provider" IS NOT NULL AND "provider" <> 'local' AND "providerId" IS NOT NULL AND "deletedAt" IS NULL
ON CONFLICT DO NOTHING;
