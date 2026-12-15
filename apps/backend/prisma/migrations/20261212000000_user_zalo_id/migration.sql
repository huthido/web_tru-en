-- AlterTable
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "zaloId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "users_zaloId_key" ON "users"("zaloId");
