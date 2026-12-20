-- AlterTable: phân biệt "bị admin khoá" với "chưa kích hoạt", và mốc thu hồi access token
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "bannedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tokensRevokedAt" TIMESTAMP(3);

-- Backfill: tài khoản đã xác minh email, không phải đã xoá, đang isActive=false = bị admin khoá
UPDATE "users" SET "bannedAt" = NOW()
WHERE "isActive" = false AND "emailVerified" = true AND "deletedAt" IS NULL AND "bannedAt" IS NULL;
