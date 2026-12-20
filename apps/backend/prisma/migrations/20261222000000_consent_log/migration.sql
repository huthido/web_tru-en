-- Email quảng bá chỉ gửi khi người dùng đồng ý chủ động (mặc định false).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "promoEmailOptIn" BOOLEAN NOT NULL DEFAULT false;

-- Nhật ký đồng ý/từ chối.
CREATE TABLE IF NOT EXISTS "consent_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "version" TEXT,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "consent_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "consent_logs_userId_type_createdAt_idx" ON "consent_logs"("userId", "type", "createdAt");

-- Backfill: ghi lại các đồng ý điều khoản đã có để có dấu vết.
INSERT INTO "consent_logs" ("id", "userId", "type", "granted", "version", "source", "createdAt")
SELECT 'cl_' || md5(random()::text || clock_timestamp()::text || "id"), "id", 'TERMS', true, "termsVersion", 'backfill', "termsAcceptedAt"
FROM "users"
WHERE "termsAcceptedAt" IS NOT NULL
ON CONFLICT DO NOTHING;
