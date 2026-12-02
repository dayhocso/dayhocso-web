# dayhocso.vn – giao diện web

Hệ thống ôn tập và thi thử tốt nghiệp THPT, gồm 2 phân hệ:

1. **Bài giảng SCORM ôn tập** – học theo môn, chuyên đề; trình phát SCORM 1.2 ghi tiến độ vào Firestore.
2. **Thi thử / Tự đánh giá** – đề theo cấu trúc QĐ 764/QĐ-BGDĐT (nhiều lựa chọn, Đúng/Sai, trả lời ngắn, tự luận Ngữ văn), hồ sơ năng lực theo chủ đề.

## Kiến trúc
- Trang tĩnh (HTML + ES modules, không cần build) chạy trên GitHub Pages.
- Firebase dự án `dayhocso-3acef`: Authentication (Email/Password), Firestore (asia-southeast1).
- Dữ liệu (catalog, câu hỏi, gói SCORM) ở thư mục `data/` cùng kho, để gói SCORM trong iframe gọi được API của trang cha.

## Triển khai quy tắc Firestore
Dán nội dung `firebase/firestore.rules` vào Firebase Console → Firestore → Rules → Publish.

## Tài khoản
- `dayhocso.vn@gmail.com` là chủ hệ thống, tự có quyền quản trị ở lần đăng nhập đầu.
- Học sinh/giáo viên đăng nhập bằng tên đăng nhập (ví dụ `thpta.hs001`), được quy đổi thành `thpta.hs001@hs.dayhocso.vn`.
