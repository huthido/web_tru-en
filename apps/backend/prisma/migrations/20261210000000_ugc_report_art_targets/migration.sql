-- Cho phép báo cáo bài ảnh và bình luận ở bảng tin Nghệ thuật ("Mày tao").
-- Trước đây enum chỉ có STORY/CHAPTER/COMMENT/USER/PAINTING nên ảnh do người
-- dùng đăng — loại nội dung rủi ro nhất về an toàn trẻ em — lại không báo cáo
-- được (Google Play Child Safety Standards: cơ chế báo cáo trong ứng dụng).
ALTER TYPE "UgcReportTargetType" ADD VALUE IF NOT EXISTS 'ART_POST';
ALTER TYPE "UgcReportTargetType" ADD VALUE IF NOT EXISTS 'ART_COMMENT';
