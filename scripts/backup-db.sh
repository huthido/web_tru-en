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

trap 'rm -f "$TMP"' EXIT   # lỗi giữa chừng thì không để file .partial; sau mv thì trap vô hại

docker exec "$PG" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc --no-owner > "$TMP" \
  || { echo "$(date -Is) LỖI: pg_dump thất bại" >&2; exit 1; }

# Bản hỏng/rỗng thì không giữ và báo lỗi (không xoá các bản cũ).
SIZE="$(stat -c %s "$TMP")"
[ "$SIZE" -gt 1048576 ] || { rm -f "$TMP"; echo "$(date -Is) LỖI: bản sao quá nhỏ ($SIZE byte)" >&2; exit 1; }
# Đọc HẾT dữ liệu (không chỉ mục lục) để phát hiện file cụt/hỏng trước khi đẩy bản tốt cũ ra khỏi vòng giữ.
docker exec -i "$PG" pg_restore -f /dev/null < "$TMP" \
  || { rm -f "$TMP"; echo "$(date -Is) LỖI: bản sao không đọc lại được (pg_restore)" >&2; exit 1; }

mv "$TMP" "$OUT"
chmod 600 "$OUT"
echo "$(date -Is) OK $OUT ($SIZE byte)"

# Giữ KEEP bản mới nhất.
ls -1t "$DEST"/yeuyeu-*.dump 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f --

if [ -n "${BACKUP_REMOTE:-}" ]; then
  if rsync -a -e "ssh -o BatchMode=yes -o ConnectTimeout=20" "$OUT" "$BACKUP_REMOTE"; then
    echo "$(date -Is) đã chép ra $BACKUP_REMOTE"
  else
    # Bản trên máy vẫn còn và đã xoay vòng, nhưng thoát mã ≠ 0 để cron/giám sát thấy bản ngoài máy KHÔNG cập nhật.
    echo "$(date -Is) LỖI: chép ra $BACKUP_REMOTE thất bại (bản trên máy vẫn còn)" >&2
    exit 2
  fi
fi
# Giám sát chủ động (tuỳ chọn): đặt BACKUP_PING_URL (vd healthchecks.io) để biết cả khi cron KHÔNG chạy.
[ -z "${BACKUP_PING_URL:-}" ] || curl -fsS -m 15 "$BACKUP_PING_URL" > /dev/null || echo "$(date -Is) CẢNH BÁO: ping giám sát thất bại" >&2
