# Phương án chuyển về máy chủ trong nước

Cập nhật 12/12/2026. Thí điểm khoảng 500 học sinh chạy trên Firebase (`dayhocso-3acef`, Singapore); sau thí điểm chuyển dữ liệu và dịch vụ về máy chủ đặt tại Việt Nam.

## Đã chuẩn bị

| Việc | Tệp | Trạng thái |
| --- | --- | --- |
| Giao diện chỉ đi qua tầng dữ liệu | `src/core/backend.js`, `docs/tang-du-lieu.md` | Xong, có kiểm thử ranh giới |
| Bộ kết nối bộ nhớ (khuôn cho bộ kết nối mới, kiểm thử không cần Firebase) | `src/core/driver-memory.js` | Xong, 11 kiểm thử hợp đồng, 105 trang |
| Logic nghiệp vụ máy chủ tách khỏi Firebase | `functions/grading.js`, `exam-core.js`, `bank.js`, `quota.js`, `course-access.js` | Có từ trước, có kiểm thử |
| Xuất toàn bộ Firestore ra JSON + băm SHA-256 | `tools/xuat-du-lieu.mjs` | Xong |
| Nạp lại vào dự án khác để diễn tập | `tools/nap-du-lieu.mjs` | Xong (chặn ghi vào bản thật) |
| Máy chủ trong nước: PostgreSQL, phân quyền, đăng nhập, 34 hàm máy chủ, bộ kết nối `driver-vn.js` | `server/`, [may-chu-trong-nuoc.md](may-chu-trong-nuoc.md) | Xong, 15 nhóm kiểm thử + 105 trang giao diện |
| Nạp dữ liệu xuất từ Firebase vào PostgreSQL | `server/tools/nap.mjs` | Xong, tự đối chiếu sau khi nạp |

## Kiến trúc đích (đề xuất)

| Thành phần | Firebase hiện nay | Máy chủ trong nước |
| --- | --- | --- |
| Giao diện | GitHub Pages | Nginx phục vụ thư mục tĩnh |
| Dữ liệu | Firestore | PostgreSQL 16: mỗi bộ sưu tập một bảng `(id text, data jsonb)`, chỉ mục theo các trường truy vấn (`schoolId`, `uid`, `role`, `examId`…) |
| Đăng nhập | Firebase Authentication | Dịch vụ đăng nhập riêng (Node.js) dùng lại mật khẩu đã băm (scrypt của Firebase) nên người dùng không phải đặt lại; phiên bằng JWT |
| Hàm máy chủ | Cloud Functions (34 hàm) | Node.js 22 + Express: mỗi hàm thành một đường `POST /api/<tên>`, giữ nguyên logic trong `functions/src` |
| Quyền truy cập | `firestore.rules` | Viết lại thành lớp kiểm quyền phía máy chủ, kiểm thử theo từng quy tắc |
| Theo dõi thời gian thực (coi thi) | `onSnapshot` | WebSocket hoặc hỏi lại 5 giây một lần |
| Nơi đặt | Singapore | Nhà cung cấp đám mây trong nước (Viettel IDC, VNPT, FPT, CMC…), có sao lưu hằng ngày |

Phía trình duyệt chỉ cần thêm `src/core/driver-vn.js` (gọi `/api/...`) và đổi lựa chọn trong `backend.js`.

## Các bước

1. Trong thí điểm: mọi thay đổi giao diện tiếp tục đi qua `backend.js`; thêm hàm máy chủ thì viết logic ở tệp thuần (không gọi Firebase) để mang sang dễ.
2. Dựng máy chủ trong nước, bộ kết nối `driver-vn.js` và lớp kiểm quyền; chạy `tools/test-tang-du-lieu.mjs` và kiểm thử giao diện trên bộ kết nối mới.
3. Diễn tập: xuất `dayhocso-dev` → nạp vào máy chủ mới → đối chiếu số tài liệu, băm, đăng nhập thử từng vai trò.
4. Chuyển thật vào ngày không có kì thi: khóa ghi trên Firebase → `tools/xuat-du-lieu.mjs` + `firebase auth:export` bản thật → nạp → đối chiếu → trỏ tên miền dayhocso.vn sang máy chủ mới.
5. Giữ dữ liệu Firebase ở chế độ chỉ đọc 30 ngày để đối chiếu, rồi xóa theo đúng cam kết trong chính sách dữ liệu.

## Lệnh xuất dữ liệu (Cloud Shell)

```
cd ~/dayhocso-web && git pull && npm ci --prefix functions
node tools/xuat-du-lieu.mjs --project dayhocso-dev --out ~/xuat-dev
npx -y firebase-tools@14 auth:export ~/xuat-dev/auth.json --format=json --project dayhocso-dev
node tools/nap-du-lieu.mjs --project <dự án đích> --in ~/xuat-dev          # chạy thử: chỉ đối chiếu
```

Thư mục xuất chứa dữ liệu cá nhân của học sinh: chỉ để trong Cloud Shell hoặc máy chủ đích, không tải về máy cá nhân, không gửi qua thư, xóa sau khi chuyển xong.
