# dayhocso.vn – giao diện web

Hệ thống ôn tập và thi thử tốt nghiệp THPT, gồm các phân hệ:

1. **Ôn luyện** – nhóm Ôn tập / Lớp 10 / 11 / 12 → môn → chuyên đề → bài học nhiều định dạng, mọi định dạng ghi tiến độ qua trình phát SCORM 1.2 vào Firestore:
   - *Bài giảng SCORM*: gói trình chiếu đóng gói sẵn trong `data/scorm/` (khai báo ở `data/catalog.json`).
   - *Video SCORM*: video YouTube có câu hỏi trắc nghiệm giữa video (gói dùng chung `data/scorm/video/`): dừng ở mốc câu hỏi, trả lời đúng mới xem tiếp, không tua vượt, hoàn thành khi xem đủ ngưỡng (mặc định 90%); tải được gói SCORM .zip để nhập vào Moodle.
   - *Tài liệu*: Google Drive, Docs/Slides, PDF nhúng trong trang.
   Quản trị hệ thống thêm chuyên đề và bài (Video SCORM, Tài liệu) ngay trên trang môn; dữ liệu ở `lessons/`, `topics/` trên Firestore.
2. **Thi thử / Tự đánh giá** – đề theo cấu trúc QĐ 764/QĐ-BGDĐT (nhiều lựa chọn, Đúng/Sai, trả lời ngắn, tự luận Ngữ văn), hồ sơ năng lực theo chủ đề. Đề Tiếng Anh rút trọn nhóm câu theo đoạn văn (quảng cáo, tờ rơi, sắp xếp, điền câu, hai bài đọc).
3. **Ngân hàng câu hỏi** (`#/ngan-hang`, đường dẫn cũ `#/chat-luong` vẫn mở được; cán bộ quản lí và giáo viên) – phân tích sau thi từ bài làm thật: độ khó, độ phân biệt (nhóm 27%), tương quan câu – phần còn lại, phân bố phương án nhiễu, đáp số sai hay gặp, cảnh báo câu cần rà soát; cơ cấu ngân hàng theo chủ đề × mức độ; phổ điểm và Cronbach's alpha cho đề kì thi cố định.
4. **Bổ sung câu hỏi** (`#/bo-sung-cau-hoi`) – giáo viên, cán bộ quản lí soạn câu Toán (nhiều lựa chọn, Đúng/Sai, trả lời ngắn) và Tiếng Anh (nhiều lựa chọn đơn lẻ, sắp xếp câu) trên web, xem trước như học sinh thấy, cảnh báo đề trùng; Quản trị hệ thống duyệt, yêu cầu sửa hoặc lưu thẳng. Câu lưu ở `questions/` trên Firestore, câu đã duyệt được gộp vào ngân hàng khi dựng đề thi thử, tự đánh giá và phân tích chất lượng (mã câu dạng `TOAN12-BS-XXXXX`).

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

## Cập nhật giao diện
Mỗi lần đẩy thay đổi mã, tăng `VERSION` trong `src/app.js` để trình duyệt tải bản mới thay vì dùng bản cũ trong bộ nhớ đệm.
