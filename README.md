# dayhocso.vn – giao diện web

Hệ thống ôn tập và thi thử tốt nghiệp THPT, gồm các phân hệ:

1. **Bài giảng SCORM ôn tập** – học theo môn, chuyên đề; trình phát SCORM 1.2 ghi tiến độ vào Firestore.
2. **Khóa học video** – Quản trị hệ thống tạo khóa học gồm các bài giảng từ link YouTube, chèn câu hỏi trắc nghiệm tại các mốc thời gian; bài chạy như một gói SCORM 1.2 (`data/scorm/video/`): dừng ở mốc câu hỏi, phải trả lời đúng mới xem tiếp, không tua vượt, hoàn thành khi xem đủ ngưỡng (mặc định 90%). Tải được gói SCORM .zip của cả khóa để nhập vào Moodle.
3. **Thi thử / Tự đánh giá** – đề theo cấu trúc QĐ 764/QĐ-BGDĐT (nhiều lựa chọn, Đúng/Sai, trả lời ngắn, tự luận Ngữ văn), hồ sơ năng lực theo chủ đề.

## Kiến trúc
- Trang tĩnh (HTML + ES modules, không cần build) chạy trên GitHub Pages.
- Firebase dự án `dayhocso-3acef`: Authentication (Email/Password), Firestore (asia-southeast1).
- Dữ liệu (catalog, câu hỏi, gói SCORM) ở thư mục `data/` cùng kho, để gói SCORM trong iframe gọi được API của trang cha.

## Triển khai quy tắc Firestore
Dán nội dung `firebase/firestore.rules` vào Firebase Console → Firestore → Rules → Publish.

## Tài khoản
- `dayhocso.vn@gmail.com` là chủ hệ thống, tự có quyền quản trị ở lần đăng nhập đầu.
- Học sinh/giáo viên đăng nhập bằng tên đăng nhập (ví dụ `thpta.hs001`), được quy đổi thành `thpta.hs001@hs.dayhocso.vn`.

## Nội dung trên Google Drive
Thư mục `10_Dayhocso`: mỗi môn một thư mục, trong đó có `01_Ôn tập`, `02_Lớp 10`, `03_Lớp 11`, `04_Lớp 12`. Mã thư mục lưu ở `data/drive-folders.json`; trình soạn khóa học hiện đường dẫn thư mục tương ứng.
