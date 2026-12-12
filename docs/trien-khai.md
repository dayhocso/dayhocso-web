# Triển khai

### Kiến trúc
- Trang tĩnh (HTML + ES modules, không cần build) chạy trên GitHub Pages.
- Firebase dự án `dayhocso-3acef`: Authentication (Email/Password), Firestore (asia-southeast1).
- Dữ liệu (catalog, câu hỏi, gói SCORM) ở thư mục `data/` cùng kho, để gói SCORM trong iframe gọi được API của trang cha.

## Triển khai quy tắc Firestore
Dán nội dung `firebase/firestore.rules` vào Firebase Console → Firestore → Rules → Publish.


### Cập nhật giao diện
Mỗi lần đẩy thay đổi mã, tăng `VERSION` trong `src/app.js` để trình duyệt tải bản mới thay vì dùng bản cũ trong bộ nhớ đệm.
