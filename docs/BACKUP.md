# Sao lưu & khôi phục Postgres (yeuvps)

**Hiện trạng (kiểm tra 20/12/2026):** Coolify chỉ sao lưu DB của chính nó và DB dự án khác ("mamnon"). **DB của YÊU (~172 MB) KHÔNG có lịch sao lưu nào**, `archive_mode=off`. Bản cũ duy nhất là `/root/backup.sql` (Neon, 01/2026). Mất ổ đĩa/xoá nhầm volume = mất toàn bộ dữ liệu.

## Cài sao lưu hằng ngày (một lần, root trên yeuvps)

```bash
scp scripts/backup-db.sh yeuvps:/tmp/ && ssh yeuvps 'install -m 750 /tmp/backup-db.sh /usr/local/bin/yeu-backup-db && /usr/local/bin/yeu-backup-db'
ssh yeuvps "( crontab -l 2>/dev/null; echo '15 3 * * * /usr/local/bin/yeu-backup-db >> /var/log/yeu-backup.log 2>&1' ) | crontab -"
```

- Lưu ở `/var/backups/yeuyeu/`, giữ 14 bản (`BACKUP_KEEP`), mỗi bản được đọc lại toàn bộ (`pg_restore -f /dev/null`) và từ chối bản rỗng/nhỏ bất thường.
- **Chép ra ngoài máy** (nên làm — cùng ổ đĩa thì không cứu được khi hỏng đĩa): đặt `BACKUP_REMOTE="user@host:/duong/dan/"` trong dòng cron, ví dụ chép sang vps103/ottovps (cần khoá ssh không mật khẩu).
- Giám sát: đặt `BACKUP_PING_URL` (healthchecks.io…) để được báo cả khi cron không chạy; chép ra ngoài lỗi thì script thoát mã 2.
- Kiểm tra: `ssh yeuvps 'tail -5 /var/log/yeu-backup.log; ls -la /var/backups/yeuyeu'`.

## Khôi phục thử (nên làm định kỳ, ví dụ mỗi quý — bản sao chưa từng khôi phục thử thì chưa phải bản sao)

```bash
# trên máy có Docker, đã chép file .dump về
docker run -d --name pgtest -e POSTGRES_PASSWORD=pw -e POSTGRES_USER=user -e POSTGRES_DB=web_truyen_db -p 5544:5432 postgres:18-alpine
until docker exec pgtest pg_isready -h 127.0.0.1 -U user -d web_truyen_db; do sleep 1; done   # chờ Postgres sẵn sàng
docker exec -i pgtest pg_restore -U user -d web_truyen_db --no-owner --exit-on-error < yeuyeu-YYYYmmdd-HHMM.dump
docker exec pgtest psql -U user -d web_truyen_db -Atc 'select count(*) from users; select count(*) from stories; select count(*) from chapters'
docker rm -f pgtest
```

Chỉ khôi phục lên DB **mới/tạm**; khôi phục đè prod cần dừng backend trước và hỏi chủ dự án.
