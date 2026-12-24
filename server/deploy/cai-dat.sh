#!/bin/bash
# Cài máy chủ dayhocso trên Ubuntu 24.04 (Viettel IDC Cloud Server…). Chạy bằng root, chạy lại được nhiều lần.
#   curl -fsSL https://raw.githubusercontent.com/dayhocso/dayhocso-web/main/server/deploy/cai-dat.sh | bash -s -- --mau
# Tùy chọn:
#   --mau            nạp dữ liệu mẫu (tài khoản qt, so, ht, gv, hs1, hs2; mật khẩu ngẫu nhiên in ra cuối)
#   --ten-mien X     tên miền (bỏ trống: truy cập bằng địa chỉ IP)
# Không nạp dữ liệu thật: dữ liệu học sinh chỉ chuyển theo docs/may-chu-trong-nuoc.md, mục "Chuyển dữ liệu".
set -euo pipefail
MAU=0; TEN_MIEN=""
while [ $# -gt 0 ]; do case "$1" in --mau) MAU=1;; --ten-mien) TEN_MIEN="$2"; shift;; esac; shift; done
[ "$(id -u)" = 0 ] || { echo "Cần chạy bằng root"; exit 1; }
DIR=/srv/dayhocso-web
buoc() { echo; echo "=== $* ==="; }
export DEBIAN_FRONTEND=noninteractive

buoc "1/8 Cài phần mềm (nginx, PostgreSQL, git)"
apt-get update -qq
apt-get install -y -qq nginx cron postgresql git curl ufw ca-certificates >/dev/null

buoc "2/8 Cài Node.js 22"
if ! node -v 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
node -v

buoc "3/8 Người dùng hệ thống và mã nguồn"
id dayhocso >/dev/null 2>&1 || useradd --system --home /srv --shell /usr/sbin/nologin dayhocso
# Bỏ chỉnh sửa tại chỗ (nếu có) rồi lấy bản mới nhất.
if [ -d "$DIR/.git" ]; then git -C "$DIR" checkout -q -- . ; git -C "$DIR" pull -q --ff-only; else git clone -q --depth 1 https://github.com/dayhocso/dayhocso-web "$DIR"; fi
(cd "$DIR/server" && npm ci --omit=dev --silent)
git -C "$DIR" log --oneline -1

buoc "4/8 Cơ sở dữ liệu"
ENV="$DIR/server/.env"
if [ ! -f "$ENV" ]; then
  DBPW=$(openssl rand -hex 16)
  sudo -u postgres psql -qc "CREATE ROLE dayhocso LOGIN PASSWORD '$DBPW'" 2>/dev/null || sudo -u postgres psql -qc "ALTER ROLE dayhocso PASSWORD '$DBPW'"
  sudo -u postgres psql -lqt | cut -d'|' -f1 | grep -qw dayhocso || sudo -u postgres createdb -O dayhocso dayhocso
  cat > "$ENV" <<EOT
NODE_ENV=production
DATABASE_URL=postgres://dayhocso:$DBPW@127.0.0.1:5432/dayhocso
JWT_SECRET=$(openssl rand -hex 32)
PORT=8080
HOST=127.0.0.1
TRUST_PROXY=1
SESSION_HOURS=12
EOT
fi
chown dayhocso:dayhocso "$ENV"; chmod 600 "$ENV"
echo "Cấu hình: $ENV (chỉ người dùng dayhocso đọc được)"

buoc "5/8 Dịch vụ dayhocso"
cp "$DIR/server/deploy/dayhocso.service" /etc/systemd/system/dayhocso.service
systemctl daemon-reload
systemctl enable -q dayhocso
systemctl restart dayhocso

buoc "6/8 Nginx"
CONF=/etc/nginx/sites-available/dayhocso
cp "$DIR/server/deploy/nginx-dayhocso.conf" "$CONF"
if [ -n "$TEN_MIEN" ]; then sed -i "s/server_name .*;/server_name $TEN_MIEN;/" "$CONF"; else sed -i "s/server_name .*;/server_name _;/" "$CONF"; fi
ln -sf "$CONF" /etc/nginx/sites-enabled/dayhocso
rm -f /etc/nginx/sites-enabled/default
chmod o+rx /srv "$DIR"
nginx -t -q && systemctl reload nginx

buoc "7/8 Tường lửa, sao lưu hằng ngày"
ufw allow OpenSSH >/dev/null; ufw allow 'Nginx Full' >/dev/null; ufw --force enable >/dev/null
ufw status | head -5
chmod +x "$DIR/server/deploy/sao-luu.sh"
echo "15 2 * * * postgres $DIR/server/deploy/sao-luu.sh" > /etc/cron.d/dayhocso-sao-luu
mkdir -p /var/backups/dayhocso && chown postgres:postgres /var/backups/dayhocso

buoc "8/8 Kiểm tra"
for i in $(seq 1 20); do curl -fs http://127.0.0.1:8080/api/health >/dev/null && break; sleep 1; done
curl -fs http://127.0.0.1:8080/api/health && echo
if [ "$MAU" = 1 ]; then
  MK="Thu-$(openssl rand -hex 4)"
  (cd "$DIR/server" && set -a && . ./.env && set +a && node tools/nap.mjs --mau --ghi --mat-khau "$MK" | tail -2)
  echo "Dữ liệu mẫu: tài khoản qt (Quản trị), so, ht, gv, hs1, hs2 – mật khẩu: $MK"
fi
IP=$(curl -fs4 https://api.ipify.org || hostname -I | cut -d' ' -f1)
echo; echo "XONG. Mở: http://${TEN_MIEN:-$IP}/"
