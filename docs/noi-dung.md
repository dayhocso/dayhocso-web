# Nội dung học liệu

### Khóa học
- `data/khoa-hoc/toan-on-tap.json` – Khóa Ôn tập môn Toán: 65 bài Video SCORM (30 bài, mỗi bài 1–3 phần) từ danh sách phát “Ôn thi THPT - môn Toán” của kênh @dayhocso8389, mỗi video 2 câu hỏi ở 40% và 60% thời lượng. Tạo bằng `python3 tools/tao-khoa-toan-on-tap.py`; đã nhập vào Firestore (`lessons/` mã `toan-ot-bXX-pY`, `topics/` cho 3 chuyên đề mới), nên sửa từng bài trên web (trình soạn bài học) thay vì nhập lại.

- `data/khoa-hoc/anh-on-tap.json` – Khóa Ôn tập môn Tiếng Anh: 60 bài Video SCORM (30 bài × 2 phần) từ danh sách phát “Ôn thi THPT - môn Tiếng Anh” của kênh @dayhocso8389, câu hỏi soạn theo bộ slide từng bài (P1 ở 45% và cuối video, P2 ở 25% và cuối video; Bài 1 dùng mốc dò theo khung hình, dừng trước khi video hiện đáp án). Tạo bằng `python3 tools/tao-khoa-anh-on-tap.py`; đã nhập vào Firestore (`lessons/` mã `anh-ot-bXX-pY`, `topics/` cho 2 chuyên đề mới `anh-unit`, `anh-luyen-de`). Bài giảng SCORM cũ “Present perfect và past simple” đã gỡ khỏi Tiếng Anh · Ôn tập (vẫn còn ở Tiếng Anh lớp 10).


### Nội dung trên Google Drive
Thư mục `10_Dayhocso`: mỗi môn một thư mục, trong đó có `01_Ôn tập`, `02_Lớp 10`, `03_Lớp 11`, `04_Lớp 12`. Mã thư mục lưu ở `data/drive-folders.json`; trình soạn khóa học hiện đường dẫn thư mục tương ứng.
