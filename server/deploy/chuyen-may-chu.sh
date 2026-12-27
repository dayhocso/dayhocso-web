#!/bin/bash
# Chuyển dayhocso.vn từ Firebase + GitHub Pages sang máy chủ này. Chạy bằng root, từng bước:
#   chuyen-may-chu.sh khoa                 tạo khóa chỉ đọc để tải mã khi kho GitHub ở chế độ riêng tư
#   chuyen-may-chu.sh cap-nhat             lấy mã mới nhất, giữ cấu hình của máy chủ, khởi động lại
#   chuyen-may-chu.sh nap <thư mục xuất>   sao lưu, xóa dữ liệu thử, nạp dữ liệu xuất từ Firebase, đối chiếu
#   chuyen-may-chu.sh https-thu            cài chứng chỉ cho thu.dayhocso.vn (chạy thử, chặn Google lập chỉ mục)
#   chuyen-may-chu.sh https                cài chứng chỉ (chạy SAU khi tên miền đã trỏ về máy chủ này)
#   chuyen-may-chu.sh mo-that              tạo tài khoản quản trị (tự gõ mật khẩu), khóa tài khoản mẫu
#   chuyen-may-chu.sh chuyen-huong         dayhocso.edu.vn tự chuyển sang dayhocso.vn (sau bước https)
#   chuyen-may-chu.sh don-truong           sao lưu, liệt kê rồi xóa trường thử nghiệm (tự gõ xác nhận)
#   chuyen-may-chu.sh dang-ky mo|tat       mở hoặc tắt tự đăng ký; mở thì phải có đủ hai văn bản trong data/phap-ly
#   chuyen-may-chu.sh kiem-tra             xem tình trạng
set -euo pipefail
DIR=${DHS_DIR:-/srv/dayhocso-web}; ENV="$DIR/server/.env"; KEY=/root/.ssh/dayhocso_deploy; BK=${DHS_BK:-/var/backups/dayhocso}
bao() { echo "=== $* ==="; }
doc_env() { set -a; . "$ENV"; set +a; }
# Trang mở bằng dayhocso.vn trên máy này phải gọi máy chủ này. Đặt tại chỗ, không đưa lên GitHub,
# để dayhocso.vn trên GitHub Pages vẫn chạy bình thường cho tới lúc đổi tên miền.
ten_mien_tai_cho() {
  sed -i 's/^export const VN_HOSTS = \[.*\];/export const VN_HOSTS = ["dayhocso.vn", "www.dayhocso.vn"];/' "$DIR/src/core/backend.js"
  grep -q '^export const VN_HOSTS = \["dayhocso.vn"' "$DIR/src/core/backend.js" || { echo "✗ Không đặt được tên miền trong backend.js"; exit 1; }
}
suc_khoe() { for _ in $(seq 1 20); do curl -fs "http://127.0.0.1:${PORT:-8080}/api/health" && { echo; return 0; }; sleep 1; done; echo "✗ Máy chủ không trả lời"; return 1; }

# Dừng nếu tên miền chưa trỏ về máy chủ này
tro_dung() { local IP T; IP=$(curl -fs4 https://api.ipify.org); T=$(getent ahostsv4 "$1" | awk '{print $1}' | sort -u | paste -sd, || true)
  [ "$IP" = "$T" ] || { echo "✗ $1 đang trỏ về ${T:-(chưa có)}, chưa phải $IP. Đổi DNS xong rồi chạy lại."; exit 1; }; }

case "${1:-}" in
khoa)
  mkdir -p /root/.ssh; chmod 700 /root/.ssh
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "dayhocso-viettel-chi-doc" -f "$KEY"
  ssh-keyscan -t ed25519 github.com 2>/dev/null >> /root/.ssh/known_hosts; sort -u /root/.ssh/known_hosts -o /root/.ssh/known_hosts
  ssh-keygen -lf /root/.ssh/known_hosts | grep -q 'SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU' || { echo "✗ Khóa máy chủ GitHub không khớp vân tay đã công bố"; exit 1; }
  git -C "$DIR" config core.sshCommand "ssh -i $KEY -o IdentitiesOnly=yes"
  bao "Dán dòng sau vào GitHub › dayhocso-web › Settings › Deploy keys (không chọn Allow write access)"
  cat "$KEY.pub" ;;
cap-nhat)
  [ -f "$KEY" ] && git -C "$DIR" remote set-url origin git@github.com:dayhocso/dayhocso-web.git
  git -C "$DIR" checkout -q -- .; git -C "$DIR" pull -q --ff-only; ten_mien_tai_cho
  (cd "$DIR/server" && npm ci --omit=dev --silent)
  systemctl restart dayhocso; doc_env; suc_khoe; git -C "$DIR" log --oneline -1 ;;
nap)
  X="${2:?Thiếu thư mục xuất}"; [ -f "$X/manifest.json" ] && [ -f "$X/auth.json" ] || { echo "✗ $X thiếu manifest.json hoặc auth.json"; exit 1; }
  X=$(realpath "$X"); doc_env
  [ -n "${FIREBASE_HASH_CONFIG:-}" ] || { echo "✗ Chưa đặt FIREBASE_HASH_CONFIG trong $ENV: người dùng sẽ không đăng nhập được bằng mật khẩu cũ"; exit 1; }
  node -e 'const c=JSON.parse(process.env.FIREBASE_HASH_CONFIG);if(!(c.signerKey&&c.saltSeparator&&c.rounds&&c.memCost))process.exit(1)' 2>/dev/null || { echo "✗ FIREBASE_HASH_CONFIG sai. Ghi trong .env dạng: FIREBASE_HASH_CONFIG='{\"signerKey\":\"…\",\"saltSeparator\":\"…\",\"rounds\":8,\"memCost\":14}' (có dấu nháy đơn)"; exit 1; }
  bao "Đối chiếu tệp xuất (chưa ghi)"; (cd "$DIR/server" && node tools/nap.mjs --xuat "$X")
  mkdir -p "$BK"; F="$BK/truoc-khi-nap-$(date +%Y%m%d-%H%M%S).dump"
  bao "Sao lưu dữ liệu đang có: $F"; pg_dump -Fc -d "$DATABASE_URL" -f "$F"; chmod 600 "$F"
  [ -n "${DHS_THU:-}" ] || systemctl stop dayhocso
  bao "Xóa dữ liệu thử, nạp dữ liệu thật"
  psql -q "$DATABASE_URL" -c 'TRUNCATE docs, accounts, sessions, devices, email_codes, parent_consents'
  if ! (cd "$DIR/server" && node tools/nap.mjs --xuat "$X" --ghi); then
    bao "Nạp lỗi, khôi phục bản sao lưu"; pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" "$F"; [ -n "${DHS_THU:-}" ] || systemctl start dayhocso; exit 1; fi
  [ -n "${DHS_THU:-}" ] || { systemctl start dayhocso; suc_khoe; }
  echo "Tài khoản không có mật khẩu (chỉ đăng nhập bằng Google), cần đặt mật khẩu trước khi đổi tên miền:"
  psql "$DATABASE_URL" -Atc "SELECT '  ' || a.email || '  (' || coalesce(d.data->>'role','chưa có hồ sơ') || ')' FROM accounts a LEFT JOIN docs d ON d.path = 'users/' || a.uid WHERE a.password_hash IS NULL ORDER BY 1" ;;
https-thu)
  THU=thu.dayhocso.vn; tro_dung "$THU"
  apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
  sed -e "s/server_name dayhocso.vn www.dayhocso.vn;/server_name $THU;\n    add_header X-Robots-Tag noindex always;/" -e 's/"no-cache";/"no-cache"; add_header X-Robots-Tag noindex always;/' \
    "$DIR/server/deploy/nginx-dayhocso.conf" > /etc/nginx/sites-available/dayhocso; nginx -t -q; systemctl reload nginx
  certbot --nginx -d "$THU" --redirect --agree-tos -m dayhocso.vn@gmail.com --non-interactive
  curl -fsS "https://$THU/api/health"; echo ;;
https)
  tro_dung dayhocso.vn; tro_dung www.dayhocso.vn
  apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
  cp "$DIR/server/deploy/nginx-dayhocso.conf" /etc/nginx/sites-available/dayhocso; nginx -t -q; systemctl reload nginx
  certbot --nginx -d dayhocso.vn -d www.dayhocso.vn --redirect --agree-tos -m dayhocso.vn@gmail.com --non-interactive
  grep -q '^PUBLIC_URL=' "$ENV" && sed -i 's|^PUBLIC_URL=.*|PUBLIC_URL=https://dayhocso.vn|' "$ENV" || echo 'PUBLIC_URL=https://dayhocso.vn' >> "$ENV"
  systemctl restart dayhocso; suc_khoe; curl -fsS https://dayhocso.vn/api/health; echo ;;
mo-that)
  doc_env; (cd "$DIR/server" && node tools/mo-that.mjs) ;;
don-truong)
  doc_env; mkdir -p "$BK"; F="$BK/dayhocso-$(date +%Y%m%d-%H%M%S)-truoc-don.dump"; pg_dump -Fc "$DATABASE_URL" -f "$F"; chmod 600 "$F"; bao "Đã sao lưu: $F"
  (cd "$DIR/server" && node tools/don-truong.mjs) ;;
dang-ky)
  dat() { sed -i "/^$1=/d" "$ENV"; [ -z "$2" ] || echo "$1=$2" >> "$ENV"; }
  [ -z "$(tail -c1 "$ENV")" ] || echo >> "$ENV"
  case "${2:-}" in
  mo)
    for f in dieu-khoan chinh-sach-du-lieu; do T="$DIR/data/phap-ly/$f.md"
      [ -s "$T" ] || { echo "✗ Chưa có $T"; exit 1; }; ! grep -qE '\[|Dự thảo' "$T" || { echo "✗ $T còn chỗ chưa điền"; exit 1; }; done
    dat LEGAL_VERSION "$(cat "$DIR/data/phap-ly/phien-ban.txt")"; dat OPEN_REGISTER 1 ;;
  tat) dat OPEN_REGISTER "" ;;
  *) echo "Cần: dang-ky mo | dang-ky tat"; exit 1 ;;
  esac
  systemctl restart dayhocso; doc_env; suc_khoe; curl -fs "http://127.0.0.1:${PORT:-8080}/api/config"; echo ;;
chuyen-huong)
  tro_dung dayhocso.edu.vn; tro_dung www.dayhocso.edu.vn
  printf 'server {\n    listen 80;\n    server_name dayhocso.edu.vn www.dayhocso.edu.vn;\n    location / { return 301 https://dayhocso.vn$request_uri; }\n}\n' > /etc/nginx/sites-available/dayhocso-edu
  ln -sf /etc/nginx/sites-available/dayhocso-edu /etc/nginx/sites-enabled/; nginx -t -q; systemctl reload nginx
  certbot --nginx -d dayhocso.edu.vn -d www.dayhocso.edu.vn --no-redirect --agree-tos -m dayhocso.vn@gmail.com --non-interactive
  curl -sI https://dayhocso.edu.vn/ | grep -i '^location' ;;
kiem-tra)
  doc_env; suc_khoe; git -C "$DIR" log --oneline -1; grep '^export const VN_HOSTS' "$DIR/src/core/backend.js"
  psql "$DATABASE_URL" -Atc "SELECT coll, count(*) FROM docs GROUP BY 1 ORDER BY 2 DESC LIMIT 20" -c "SELECT 'accounts', count(*) FROM accounts"; df -h / | tail -1 ;;
*) sed -n 2,14p "$0"; exit 1 ;;
esac
