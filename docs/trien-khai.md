# Triển khai

### Kiến trúc
- Trang tĩnh (HTML + ES modules, không cần build) chạy trên GitHub Pages.
- Firebase dự án `dayhocso-3acef`: Authentication (Email/Password), Firestore (asia-southeast1).
- Dữ liệu (catalog, câu hỏi, gói SCORM) ở thư mục `data/` cùng kho, để gói SCORM trong iframe gọi được API của trang cha.

## Triển khai quy tắc Firestore
Dán nội dung `firebase/firestore.rules` vào Firebase Console → Firestore → Rules → Publish.


### Cập nhật giao diện
Mỗi lần đẩy thay đổi mã, tăng `VERSION` trong `src/app.js` để trình duyệt tải bản mới thay vì dùng bản cũ trong bộ nhớ đệm.

## Môi trường thử (dayhocso-dev)

| | Bản thật | Bản thử |
| --- | --- | --- |
| Dự án Firebase | `dayhocso-3acef` (bí danh `prod`) | `dayhocso-dev` (bí danh `dev`) |
| Địa chỉ | https://dayhocso.vn (GitHub Pages) | https://dayhocso-dev.web.app (Firebase Hosting), máy cá nhân `localhost` |
| Gói | Blaze | Spark (chưa chạy được Cloud Functions) |

- `src/core/firebase-config.js` tự chọn cấu hình theo tên miền (`IS_DEV`); bản thử hiện nhãn **BẢN THỬ** ở thanh bên.
- Đã tạo trên dự án thử: Firestore (asia-southeast1, quy tắc như bản thật), Authentication (Email/Mật khẩu, Google), ứng dụng web `dayhocso-web-dev`.
- Đưa giao diện lên bản thử (Cloud Shell, trong thư mục kho): `npx -y firebase-tools@14 deploy --only hosting,firestore --project dev`
- Hàm máy chủ trên bản thử cần nâng dự án `dayhocso-dev` lên gói Blaze, rồi: `npx -y firebase-tools@14 deploy --only functions --project dev`
- Quy trình: sửa → đẩy lên GitHub (kiểm thử tự động) → triển khai lên `dev`, thử → triển khai lên `prod`.
