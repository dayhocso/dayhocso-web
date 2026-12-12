#!/bin/sh
# Sao lưu PostgreSQL hằng ngày (cron: 15 2 * * * /srv/dayhocso-web/server/deploy/sao-luu.sh)
# Giữ 14 bản gần nhất trên máy; chép thêm ra kho lưu trữ khác (rclone/ổ mạng của nhà cung cấp) theo SAO_LUU_DICH.
set -eu
DIR=/var/backups/dayhocso
mkdir -p "$DIR"
F="$DIR/dayhocso-$(date +%Y%m%d-%H%M).dump"
pg_dump -Fc -d dayhocso -f "$F"
sha256sum "$F" > "$F.sha256"
ls -1t "$DIR"/dayhocso-*.dump | tail -n +15 | while read -r old; do rm -f "$old" "$old.sha256"; done
if [ -n "${SAO_LUU_DICH:-}" ]; then rclone copy "$F" "$SAO_LUU_DICH" && rclone copy "$F.sha256" "$SAO_LUU_DICH"; fi
