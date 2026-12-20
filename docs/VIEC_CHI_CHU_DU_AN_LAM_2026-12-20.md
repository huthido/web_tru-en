# Việc chỉ chủ dự án làm được (sau đợt rà soát 20/12/2026)

Code đã sửa nằm trong các commit chưa push/redeploy (xem `git log`). Những mục dưới đây agent KHÔNG tự làm được.

## Làm ngay
1. **Đổi mật khẩu admin** đang nằm thô trong `.mcp.json` (khối `yeu-author`); dùng tài khoản bot quyền AUTHOR thay cho admin.
2. **Cài sao lưu Postgres** (DB YÊU hiện KHÔNG có lịch sao lưu, chỉ Coolify sao lưu DB của nó và dự án "mamnon"): làm theo `docs/BACKUP.md`, nên đặt `BACKUP_REMOTE` chép sang máy khác, rồi khôi phục thử một lần.
3. **Push + Redeploy** khi sẵn sàng. Có 2 migration mới sẽ tự chạy: `20261220000000_art_painting_maturity`, `20261220010000_user_terms_consent` (đã thử trên Postgres 18 dựng từ cấu trúc prod: "No difference"). Sau deploy kiểm: trang truyện mở được khi có/không cookie, đăng nhập/đăng xuất web.
4. **Biến môi trường trên Coolify** (agent không sửa được): `APPLE_WEBHOOK_CLAWBACK_ENABLED`, biến webhook Google (`GOOGLE_PUBSUB_AUDIENCE`…) nếu muốn thu hồi xu khi hoàn tiền; `METRICS_TOKEN`; `TERMS_VERSION` khi đổi điều khoản.

## Quyết định nghiệp vụ
- Chống rửa tiền (nạp → ủng hộ tài khoản phụ → rút): hiện chỉ có cảnh báo cho admin ở `/quan-tri/rut-xu`. Có muốn giữ tiền N ngày / giới hạn rút / KYC?
- Hỏi tuổi khi đăng ký và PIN/khoá khi bật 18+ trên mobile (hiện chỉ tự khai).
- Có bật `Settings` các tính năng mặc định tắt (email giữ chân, quảng bá truyện) không.

## Thủ công trên cửa hàng
- Play Console: khai báo target audience, Data safety, content rating, ads, gửi lại review bằng `.aab` MỚI (xem file hướng dẫn Families Policy trong `docs/`). Khai báo kênh phản hồi/báo cáo an toàn trẻ em trong app (mobile nay có cả khi chưa đăng nhập).
- Build mobile mới bằng EAS (chế độ khách + sửa lỗi ở trên chỉ mới kiểm bằng tsc, CHƯA chạy trên máy/giả lập — thử đăng nhập, đăng xuất, mở truyện/đọc/nghe khi là khách, gửi báo cáo ẩn danh).

## Việc kỹ thuật còn lại (chưa làm, cần ngồi riêng)
- Nâng Node 20 → 22 trong Dockerfile (CI mới đã dùng 22; cần build thử trước khi deploy) và ghim digest image.
- Redis đặt mật khẩu + tăng maxmemory (cần đổi biến trên Coolify); cache Redis cho trang chủ (`getRecommended/getRandom/getBestOf*`); retention cho `view_logs`/`ad_*`/`audio_listens` — CẦN BẠN QUYẾT: các bảng này đang nuôi xếp hạng theo kỳ, biểu đồ lượt xem, đếm người nghe duy nhất và đối soát quảng cáo, xoá bản ghi cũ sẽ làm đổi số liệu (nên gộp thành bảng tổng theo ngày trước khi xoá).
- Đối soát hoàn tiền qua API Apple/Google; giám sát/cảnh báo TTS; healthcheck sâu (DB/Redis); `.env.example`/compose thiếu ~12 biến.
- Xoá tài khoản mới là xoá mềm, chưa có xuất dữ liệu cá nhân/quy trình bản quyền.
- Chạy đủ jest (máy dev chậm: >10 phút, bị timeout) trước khi release.
