# Máy chủ trong nước (thư mục `server/`)

Cập nhật 12/12/2026. Máy chủ Node.js + PostgreSQL thay Firebase, đặt trên Cloud Server tại Việt Nam (đề xuất Viettel IDC). dayhocso.vn hiện vẫn chạy Firebase; máy chủ này dùng khi chuyển.

## Thành phần

| Thay cho | Ở máy chủ mới | Tệp |
| --- | --- | --- |
| Firestore | PostgreSQL, bảng `docs(path, coll, id, data jsonb)` giữ nguyên mô hình tài liệu | `server/src/store.js` |
| Firestore Security Rules | Phân quyền phía máy chủ, chuyển nguyên từ `firebase/firestore.rules` | `server/src/policies.js` |
| Firebase Authentication | Bảng `accounts`, mật khẩu băm scrypt, phiên JWT 12 giờ; nhận mật khẩu đã băm của Firebase | `server/src/accounts.js` |
| Cloud Functions (34 hàm) | Chạy **nguyên mã** `functions/` qua lớp giả lập firebase-admin | `server/src/shims/` |
| Firebase SDK trong trình duyệt | Bộ kết nối `driver-vn.js`, cùng hợp đồng tầng dữ liệu | `src/core/driver-vn.js` |
| Firebase Hosting / GitHub Pages | Nginx phục vụ thư mục giao diện | `server/deploy/nginx-dayhocso.conf` |

Khi sửa `firestore.rules` phải sửa `policies.js` tương ứng (hai tệp giữ cùng thứ tự khối để đối chiếu), và ngược lại.

## Kiểm thử

```
TEST_DATABASE_URL=postgres://postgres@localhost:5432/dhs_test node server/test/run.mjs
```

15 nhóm kiểm thử chạy qua đúng bộ kết nối của trình duyệt: hợp đồng tầng dữ liệu; phân quyền tài khoản, kì thi, đề kín, ngân hàng câu hỏi (người soạn, người duyệt), bài tự luận (bắt đầu, nộp, chấm, hết giờ); hàm máy chủ `createUsers` (hạn mức, giao dịch, nhật kí), `setUserDisabled`, `logEvent`; đổi mật khẩu; nạp tài khoản băm kiểu Firebase. GitHub Actions chạy bộ này với PostgreSQL 16 mỗi lần đẩy mã. Ngoài ra đã chạy 105 trang giao diện (5 vai trò) trên máy chủ mới, đăng nhập bằng giao diện: không lỗi mới.

Chạy thử trên máy cá nhân:

```
cd server && npm ci
DATABASE_URL=postgres://... node tools/nap.mjs --mau --ghi        # dữ liệu giả, mật khẩu thu12345
DATABASE_URL=postgres://... STATIC_DIR=.. PORT=8090 node src/main.js
# mở http://localhost:8090/?driver=vn , đăng nhập qt | so | ht | gv | hs1
```

## Cài đặt trên Cloud Server (Ubuntu 24.04)

1. Cài phần mềm: `sudo apt install -y nginx postgresql-16 certbot python3-certbot-nginx`; Node.js 22 từ NodeSource; tạo người dùng hệ thống `dayhocso`.
2. Cơ sở dữ liệu: `sudo -u postgres createuser dayhocso -P` và `sudo -u postgres createdb -O dayhocso dayhocso`.
3. Mã nguồn: `git clone https://github.com/dayhocso/dayhocso-web /srv/dayhocso-web && cd /srv/dayhocso-web/server && npm ci --omit=dev`.
4. Cấu hình: chép `server/.env.example` thành `server/.env`, điền `DATABASE_URL`, `JWT_SECRET` (`openssl rand -hex 32`), `FIREBASE_HASH_CONFIG`.
5. Dịch vụ: chép `server/deploy/dayhocso.service` vào `/etc/systemd/system/`, `sudo systemctl enable --now dayhocso`.
6. Nginx: chép `server/deploy/nginx-dayhocso.conf`, bật trang, `sudo certbot --nginx -d dayhocso.vn -d www.dayhocso.vn`.
7. Sao lưu: cron `15 2 * * * /srv/dayhocso-web/server/deploy/sao-luu.sh` (giữ 14 bản, chép ra kho khác nếu đặt `SAO_LUU_DICH`).
8. Tường lửa: `sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable`; PostgreSQL chỉ nghe 127.0.0.1.
9. Kiểm tra: `curl https://dayhocso.vn/api/health` → `{"ok":true,"functions":34,...}`.

## Chuyển dữ liệu (ngày chuyển)

1. Thông báo trước cho trường; chọn ngày không có kì thi.
2. Xuất từ Firebase (Cloud Shell): `node tools/xuat-du-lieu.mjs --project dayhocso-3acef --out ~/xuat` và `npx -y firebase-tools@14 auth:export ~/xuat/auth.json --format=json --project dayhocso-3acef`.
3. Chép thư mục xuất lên máy chủ mới (scp), đặt `FIREBASE_HASH_CONFIG='{...}'` (có dấu nháy đơn) trong `server/.env`, rồi `sudo server/deploy/chuyen-may-chu.sh nap ~/xuat`: đối chiếu, sao lưu, xóa dữ liệu thử, nạp; lỗi thì tự khôi phục. Cuối cùng in các tài khoản chưa có mật khẩu.
4. `sudo server/deploy/chuyen-may-chu.sh cap-nhat`: lấy mã mới, đặt `VN_HOSTS` tại chỗ. Không thêm dayhocso.vn vào `VN_HOSTS` trên nhánh main khi tên miền còn trỏ GitHub Pages: trang thật sẽ hỏng ngay.
5. Trỏ DNS dayhocso.vn, www (Mắt Bão) về IP máy chủ mới, chạy `sudo server/deploy/chuyen-may-chu.sh https`; kiểm tra đăng nhập từng vai trò. Không chạy lại `cai-dat.sh` sau bước này (ghi đè cấu hình HTTPS).
6. Xóa thư mục xuất trên Cloud Shell và máy chủ sau khi đối chiếu xong.

## Còn phải làm trước khi chuyển

| Việc | Ghi chú |
| --- | --- |
| Đăng nhập bằng Google | Máy chủ mới chưa có; tài khoản quản trị đăng nhập bằng email + mật khẩu (đặt mật khẩu trước ngày chuyển) |
| Diễn tập với dữ liệu thật | Xuất `dayhocso-dev` hoặc bản sao bản thật, nạp, đối chiếu; thử đăng nhập một tài khoản Firebase thật để xác nhận tham số băm |
| Thử tải | 500 học sinh nộp bài cùng lúc; đo thời gian phản hồi trên Cloud Server thật |
| Hồ sơ cấp độ an toàn hệ thống thông tin | Theo Luật An ninh mạng; nhà cung cấp hỗ trợ tài liệu hạ tầng |
| Theo dõi thời gian thực | Màn hình coi thi đang hỏi lại 4 giây một lần; đủ cho quy mô thí điểm |

## Phiên đăng nhập và thiết bị (chống dùng chung tài khoản)

Chỉ có trên máy chủ trong nước: `server/src/sessions.js`, bảng `sessions`, `devices` (tự tạo khi khởi động).

- Học sinh: 1 phiên, tối đa 3 thiết bị (30 ngày không dùng thì bỏ), mỗi tháng tự gỡ 1 thiết bị. Giáo viên, quản lý: 2 phiên, không giới hạn thiết bị.
- Mạng có từ 15 tài khoản cùng trường đăng nhập trong 7 ngày coi là mạng của trường; thiết bị ở đó không tính.
- Đang làm bài thi trên máy còn liên lạc (2 phút gần nhất): không cho đăng nhập máy khác, trừ khi giám thị bấm “Cho đổi máy”.
- “Nghi dùng chung”: đổi máy từ 6 lần trong 24 giờ, hoặc bị chặn quá số thiết bị từ 3 lần trong 7 ngày. Chỉ đánh dấu, không tự khóa.
- Dữ liệu lưu: mã máy ngẫu nhiên, địa chỉ mạng, loại trình duyệt, thời điểm; xóa sau 90 ngày. Cần nêu trong chính sách dữ liệu cá nhân.
- Mức giới hạn: hằng `LIMITS` ở đầu tệp.

## Tự đăng ký, nhóm Miễn phí, đăng nhập bằng Google

Mặc định **tắt**. Chỉ bật khi trang đã có HTTPS và chính sách dữ liệu đã được rà soát.

Trong `server/.env`:

| Biến | Tác dụng |
| --- | --- |
| `PUBLIC_URL` | Địa chỉ trang, `https://dayhocso.vn` (khi thử: `https://thu.dayhocso.vn`); dùng trong thư và khi quay về từ Google |
| `MAIL_USER`, `MAIL_PASS` | Hộp thư Gmail và **mật khẩu ứng dụng** 16 kí tự (cần bật xác minh 2 bước). Có hai biến này thì mở "Quên mật khẩu" |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud › Credentials › OAuth client ID › Web application. Redirect URI: `<PUBLIC_URL>/api/auth/google/callback` |
| `OPEN_REGISTER=1` | Mở tự đăng ký |

Sửa xong: `systemctl restart dayhocso`.

Quyền của nhóm Miễn phí (`role: "free"`, `loai: "student" | "teacher"`):

- Bài đầu tiên của mỗi chuyên đề; 1 đề thi thử mỗi môn; 3 lượt luyện mỗi ngày; hồ sơ năng lực của mình.
- Không xem, không quản lý được tài khoản khác, ngân hàng câu hỏi hay kì thi. 1 phiên, 2 thiết bị.
- Khóa bài giảng chỉ ở giao diện (tệp bài giảng là tệp tĩnh công khai); giới hạn luyện đề, thi thử do máy chủ kiểm soát.
- Xin vào trường: người quản lý trường duyệt ở Quản trị › Tài khoản; duyệt xong mới có vai trò Học sinh/Giáo viên và tính vào hạn mức.
- Dưới 16 tuổi: vào học ngay; chỉ lưu kết quả và mở luyện đề sau khi phụ huynh đồng ý qua email; 30 ngày không trả lời thì tự xóa.

Google: Gmail hoặc Google Workspace trùng email với tài khoản có sẵn thì vào thẳng tài khoản đó. Email khác loại phải đăng nhập bằng mật khẩu.

## Tên miền

- **dayhocso.vn**: tên miền chính. Chỉ trỏ về máy Viettel sau khi đã nạp dữ liệu thật từ Firebase.
- **thu.dayhocso.vn**: chạy thử trên máy Viettel trước ngày chuyển (`chuyen-may-chu.sh https-thu`).
- **dayhocso.edu.vn**: tên miền phụ, tự chuyển sang dayhocso.vn (`chuyen-may-chu.sh chuyen-huong`).

Từ 25/12/2026: tài khoản trên Firebase đều là tài khoản thử nên **chuyển thẳng dayhocso.vn**, bỏ bước nạp dữ liệu. Thứ tự: `cap-nhat` → `mo-that` → đổi DNS `@`, `www` về máy Viettel → `https`.

## Danh mục trường (ô chọn khi tự đăng ký)

- THPT: Tỉnh → Trường. THCS: Tỉnh → Phường/Xã → Trường. Không có trong danh mục thì tự nhập; Quản trị nhận vào danh mục ở **Quản trị › Danh mục trường**.
- 34 tỉnh, 3.321 xã phường: `data/xa-phuong.json` (mã theo Quyết định 19/2025/QĐ-TTg).
- Trường nằm ở bảng `school_catalog`, tách khỏi trường đã ký (`schools`); khai trường không cấp thêm quyền.
- Nạp danh sách THPT 2026 của Bộ: `cd server && DATABASE_URL=... node tools/nap-truong.mjs --bo` để đối chiếu, thêm `--ghi` để nạp. Tệp khác nạp ở trang Quản trị.

## Thời hạn lưu dữ liệu

Máy chủ tự chạy mỗi ngày (`server/src/retention.js`): nhật kí 12 tháng, ảnh webcam 60 ngày, tài khoản miễn phí không đăng nhập 24 tháng (báo trước 30 ngày), bài thi của tài khoản đã xóa 24 tháng. Đổi con số thì sửa cả chính sách.

`LEGAL_VERSION`: đặt khi hai văn bản đã được luật sư rà soát và chép vào `data/phap-ly/chinh-sach-du-lieu.md`, `data/phap-ly/dieu-khoan.md`.
