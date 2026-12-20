#!/usr/bin/env bash
# Sao lưu Postgres của YÊU — CHẠY TRÊN yeuvps (dữ liệu không rời server trừ khi bạn đặt BACKUP_REMOTE).
#
# Cài (một lần, bằng root trên yeuvps):
#   install -m 750 scripts/backup-db.sh /usr/local/bin/yeu-backup-db
#   ( crontab -l 2>/dev/null; echo '15 3 * * * /usr/local/bin/yeu-backup-db >> /var/log/yeu-backup.log 2>&1' ) | crontab -
#
# Mỗi lần chạy: pg_dump -Fc qua container postgres → kiểm tra đọc lại được (pg_restore -l) → giữ KEEP bản mới nhất.
# Tuỳ chọn chép ra ngoài máy: BACKUP_REMOTE="user@host:/duong/dan/" (rsync qua ssh, dùng khoá có sẵn).
# Khôi phục thử: xem docs/BACKUP.md.
set -euo pipefail

DEST="${BACKUP_DIR:-/var/backups/yeuyeu}"
KEEP="${BACKUP_KEEP:-14}"
DB_USER="${BACKUP_DB_USER:-user}"
DB_NAME="${BACKUP_DB_NAME:-web_truyen_db}"

mkdir -p "$DEST"
chmod 700 "$DEST"

PG="$(docker ps -qf name=^postgres | head -n1)"
[ -n "$PG" ] || { echo "$(date -Is) LỖI: không thấy container postgres" >&2; exit 1; }

# Chặn đầy đĩa: cần ≥ 2GB trống.
FREE_KB="$(df -Pk "$DEST" | awk 'NR==2{print $4}')"
[ "$FREE_KB" -gt 2097152 ] || { echo "$(date -Is) LỖI: đĩa còn < 2GB, bỏ qua sao lưu" >&2; exit 1; }

STAMP="$(date +%Y%m%d-%H%M)"
TMP="$DEST/.yeuyeu-$STAMP.dump.partial"
OUT="$DEST/yeuyeu-$STAMP.dump"

docker exec "$PG" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc --no-owner > "$TMP"

# Bản hỏng/rỗng thì không giữ và báo lỗi (không xoá các bản cũ).
SIZE="$(stat -c %s "$TMP")"
[ "$SIZE" -gt 1048576 ] || { rm -f "$TMP"; echo "$(date -Is) LỖI: bản sao quá nhỏ ($SIZE byte)" >&2; exit 1; }
docker exec -i "$PG" pg_restore -l < "$TMP" > /dev/null || { rm -f "$TMP"; echo "$(date -Is) LỖI: pg_restore -l không đọc được bản sao" >&2; exit 1; }

mv "$TMP" "$OUT"
chmod 600 "$OUT"
echo "$(date -Is) OK $OUT ($SIZE byte)"

# Giữ KEEP bản mới nhất.
ls -1t "$DEST"/yeuyeu-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f --

if [ -n "${BACKUP_REMOTE:-}" ]; then
  rsync -a -e "ssh -o BatchMode=yes -o ConnectTimeout=20" "$OUT" "$BACKUP_REMOTE" \
    && echo "$(date -Is) đã chép ra $BACKUP_REMOTE" \
    || echo "$(date -Is) CẢNH BÁO: chép ra $BACKUP_REMOTE thất bại (bản trên máy vẫn còn)" >&2
fi
