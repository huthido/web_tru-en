-- Bằng chứng đồng ý Điều khoản/Chính sách lúc đăng ký. NULL = tài khoản cũ (trước khi lưu).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "termsAcceptedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "termsVersion" TEXT;
