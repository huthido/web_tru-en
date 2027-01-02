-- Bài "Mày tao" được đăng chỉ có chữ, không bắt buộc ảnh.
ALTER TABLE "art_posts" ALTER COLUMN "imageUrl" DROP NOT NULL;
