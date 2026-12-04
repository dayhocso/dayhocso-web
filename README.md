# dayhocso.vn – giao diện web

Hệ thống ôn tập và thi thử tốt nghiệp THPT, gồm các phân hệ:

1. **Ôn luyện** – nhóm Ôn tập / Lớp 10 / 11 / 12 → môn → chuyên đề → bài học nhiều định dạng, mọi định dạng ghi tiến độ qua trình phát SCORM 1.2 vào Firestore:
   - *Bài giảng SCORM*: gói trình chiếu đóng gói sẵn trong `data/scorm/` (khai báo ở `data/catalog.json`).
   - *Video SCORM*: video YouTube có câu hỏi trắc nghiệm giữa video (gói dùng chung `data/scorm/video/`): dừng ở mốc câu hỏi, trả lời đúng mới xem tiếp, không tua vượt, hoàn thành khi xem đủ ngưỡng (mặc định 90%); tải được gói SCORM .zip để nhập vào Moodle.
   - *Tài liệu*: Google Drive, Docs/Slides, PDF nhúng trong trang.
   Quản trị hệ thống thêm chuyên đề và bài (Video SCORM, Tài liệu) ngay trên trang môn; dữ liệu ở `lessons/`, `topics/` trên Firestore.
2. **Thi thử / Tự đánh giá** – đề theo cấu trúc QĐ 764/QĐ-BGDĐT (nhiều lựa chọn, Đúng/Sai, trả lời ngắn, tự luận Ngữ văn), hồ sơ năng lực theo chủ đề. Đề Tiếng Anh rút trọn nhóm câu theo đoạn văn (quảng cáo, tờ rơi, sắp xếp, điền câu, hai bài đọc).
3. **Ngân hàng câu hỏi** (`#/ngan-hang`, đường dẫn cũ `#/chat-luong` vẫn mở được; cán bộ quản lí và giáo viên), mọi môn, gồm các thẻ:
   - *Phân tích câu hỏi, Cơ cấu ngân hàng, Phổ điểm – độ tin cậy, Cách đọc chỉ số* (lọc theo môn, lớp): phân tích sau thi từ bài làm thật (độ khó, độ phân biệt nhóm 27%, tương quan câu – phần còn lại, phương án nhiễu, đáp số sai hay gặp, cảnh báo); cơ cấu theo chủ đề × mức độ; phổ điểm, Cronbach's alpha cho đề kì thi cố định.
   - *Bổ sung câu hỏi* (`#/ngan-hang/bo-sung`): soạn từng câu cho mọi môn và mọi lớp của mục Ôn luyện (Ôn tập, Lớp 10, 11, 12; câu lưu `nhom`, chủ đề theo chuyên đề của lớp đó) (dạng câu theo cấu trúc đề 2025 từng môn, Ngữ văn là đề tự luận 5 câu đọc hiểu + 2 câu viết), xem trước, cảnh báo trùng; **tải lên hàng loạt** bằng tệp mẫu `data/mau/mau-bo-sung-cau-hoi.xlsx` (kiểm tra từng dòng, báo lỗi theo số dòng Excel); Quản trị hệ thống duyệt, duyệt hàng loạt, yêu cầu sửa hoặc lưu thẳng. Câu lưu ở `questions/` trên Firestore; câu đã duyệt được gộp vào ngân hàng khi dựng đề thi thử, tự đánh giá và phân tích (mã dạng `TOAN12-BS-XXXXX`).
   - Môn, dạng câu, chủ đề từng lớp (bổ sung cho chuyên đề trong catalog và chuyên đề thêm trên web): `data/question-spec.json`. Đổi xong chạy `python3 tools/tao-mau-excel.py` để tạo lại tệp mẫu.

## Khóa học
- `data/khoa-hoc/toan-on-tap.json` – Khóa Ôn tập môn Toán: 65 bài Video SCORM (30 bài, mỗi bài 1–3 phần) từ danh sách phát “Ôn thi THPT - môn Toán” của kênh @dayhocso8389, mỗi video 2 câu hỏi ở 40% và 60% thời lượng. Tạo bằng `python3 tools/tao-khoa-toan-on-tap.py`; đã nhập vào Firestore (`lessons/` mã `toan-ot-bXX-pY`, `topics/` cho 3 chuyên đề mới), nên sửa từng bài trên web (trình soạn bài học) thay vì nhập lại.

## Kiến trúc
- Trang tĩnh (HTML + ES modules, không cần build) chạy trên GitHub Pages.
- Firebase dự án `dayhocso-3acef`: Authentication (Email/Password), Firestore (asia-southeast1).
- Dữ liệu (catalog, câu hỏi, gói SCORM) ở thư mục `data/` cùng kho, để gói SCORM trong iframe gọi được API của trang cha.

## Triển khai quy tắc Firestore
Dán nội dung `firebase/firestore.rules` vào Firebase Console → Firestore → Rules → Publish.

## Tài khoản
- **Hạn mức theo cấp** (Quản lý → Đơn vị & hạn mức; Hiệu trưởng: Hạn mức các lớp): Quản trị cấp cho Sở (tỉnh/thành) → Sở chia cho các trường → Hiệu trưởng chia cho các lớp; tổng cấp cho cấp dưới không vượt hạn mức mình có. Sở chưa được Quản trị cấp thì không chia được cho trường. Trường đã chia theo lớp thì giáo viên, học sinh chỉ được cấp tài khoản vào lớp có hạn mức và còn suất; hiệu trưởng chỉ tính vào hạn mức trường. Máy chủ kiểm tra (`functions/quota.js`, hàm `setClassQuotas`, `upsertSchool`, `createUsers`); kiểm thử `node tools/test-han-muc.mjs`. Quản trị hệ thống cấp, sửa, xóa được ở mọi cấp: hạn mức Sở, trường (hàm `deleteSchool`: Quản trị xóa được cả trường còn tài khoản, kèm xóa các tài khoản; Sở chỉ xóa trường chưa có tài khoản), hạn mức lớp, tài khoản mọi vai trò. Quản trị cấp vượt hạn mức cấp trên thì hạn mức cấp trên tự tăng cho khớp (trường → Sở); Sở, Hiệu trưởng không cấp vượt được.
- Quản lý → Tài khoản: biểu mẫu tạo một tài khoản có ô **Trường** (chọn trường có sẵn hoặc thêm trường mới với Quản trị, cấp Sở). Nhập hàng loạt bằng tệp mẫu Excel tải từ trang (trang Tài khoản có cột Trường, Tỉnh/thành phố, danh sách chọn lấy từ các trường trong phạm vi người dùng); một tệp tạo được tài khoản cho nhiều trường, trường chưa có thì tạo mới (hạn mức 200). Đọc tệp: `src/account-import.js`, kiểm thử `node tools/test-tai-khoan.mjs`.
- `dayhocso.vn@gmail.com` là chủ hệ thống, tự có quyền quản trị ở lần đăng nhập đầu.
- Học sinh/giáo viên đăng nhập bằng tên đăng nhập (ví dụ `thpta.hs001`), được quy đổi thành `thpta.hs001@hs.dayhocso.vn`.

## Nội dung trên Google Drive
Thư mục `10_Dayhocso`: mỗi môn một thư mục, trong đó có `01_Ôn tập`, `02_Lớp 10`, `03_Lớp 11`, `04_Lớp 12`. Mã thư mục lưu ở `data/drive-folders.json`; trình soạn khóa học hiện đường dẫn thư mục tương ứng.

## Cập nhật giao diện
Mỗi lần đẩy thay đổi mã, tăng `VERSION` trong `src/app.js` để trình duyệt tải bản mới thay vì dùng bản cũ trong bộ nhớ đệm.
