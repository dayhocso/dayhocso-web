# Chức năng theo khối

Nền tảng gồm 4 khối: ÔN LUYỆN, KIỂM TRA – ĐÁNH GIÁ, HỌC LIỆU, QUẢN TRỊ (xem [kien-truc.md](kien-truc.md)). Mô tả chi tiết từng chức năng (ghi từ trước khi chia khối, đường dẫn tệp đã cập nhật):

## Kì thi: quy trình 5 bước (Kiểm tra – Đánh giá)

Kì thi thử (`#/ki-thi`) và đề kiểm tra định kì giao làm trên máy (`#/danh-gia-dinh-ki`) đi qua cùng 5 bước; mỗi lần chuyển bước ghi vào `exams/{id}.flow` và nhật ký hệ thống (`exam.flow`).

| Bước | Trạng thái (`status`) | Ai làm | Ghi chú |
|---|---|---|---|
| 1. Tạo đề | `draft` (nháp), `tra_lai` (bị trả lại) | Người ra đề (hiệu trưởng, giáo viên có quyền tạo kì thi) | Đề nhiều dạng thức trong một đề: nhiều lựa chọn, Đúng/Sai, trả lời ngắn, tự luận. Còn sửa được đề. |
| 2. Duyệt đề | `cho_duyet` | Hiệu trưởng, giáo viên được giao duyệt đề (`canReviewExam`), Quản trị | Xem đề kèm đáp án, hướng dẫn chấm; duyệt hoặc trả lại (bắt buộc ghi lí do). **Không tự duyệt đề mình ra.** Từ bước này đề bị khóa, chỉ đổi được mã phòng. |
| 3. Tổ chức thi | `open` | Người coi thi | Học sinh chỉ thấy và vào được kì thi đã duyệt. |
| 4. Chấm thi | `closed` | Người tạo, người được phân chấm | Kết thúc thi; chấm phần tự luận (`#/cham-thi/{id}`); mở lại được khi chưa công bố. |
| 5. Tổng hợp kết quả | `published` | Người tạo, hiệu trưởng | Công bố khi đã chấm hết tự luận; sau khi công bố không chấm lại. |

**Công bố điểm** (`exams/{id}.congBo`): `ngay` – học sinh thấy điểm khi nộp; `sau` – điểm giữ ở `examResults/` (chỉ cán bộ đọc), học sinh thấy khi công bố ở bước 5. Mặc định: đánh giá định kì và đề có tự luận là `sau`, thi thử trắc nghiệm là `ngay`. Kì thi tạo trước quy trình 5 bước giữ cách cũ.

Mã: quy tắc chuyển bước `functions/exam-flow.js` (hàm máy chủ `examFlow`, `examResults`), giao diện `src/kiem-tra/exam-flow.js`; quy tắc truy cập trong `firebase/firestore.rules` và `server/src/policies.js`; kiểm thử `tools/test-quy-trinh-thi.mjs`, `server/test/run.mjs`.


Hệ thống ôn tập và thi thử tốt nghiệp THPT, gồm các phân hệ:

1. **Ôn luyện** – nhóm khóa học (THPT, THCS, Bồi dưỡng năng lực…) → khóa học (xếp theo phân mục) → chuyên đề → bài học nhiều định dạng, mọi định dạng ghi tiến độ qua trình phát SCORM 1.2 vào Firestore:
   - *Bài giảng SCORM*: gói trình chiếu đóng gói sẵn trong `data/scorm/` (khai báo ở `data/catalog.json`).
   - *Video SCORM*: video YouTube có câu hỏi trắc nghiệm giữa video (gói dùng chung `data/scorm/video/`): dừng ở mốc câu hỏi, trả lời đúng mới xem tiếp, không tua vượt, hoàn thành khi xem đủ ngưỡng (mặc định 90%); tải được gói SCORM .zip để nhập vào Moodle.
   - *Tài liệu*: Google Drive, Docs/Slides, PDF nhúng trong trang.
   Quản trị hệ thống thêm chuyên đề và bài (Video SCORM, Tài liệu) ngay trên trang môn; dữ liệu ở `lessons/`, `topics/` trên Firestore.
   **Khóa học** (`src/on-luyen/courses.js`, trang Quản lý → Khóa học `#/quan-tri/khoa-hoc`, chỉ Quản trị hệ thống): thêm, sửa, xóa nhóm khóa học và khóa học; cũng sửa, xóa ngay trên trang Ôn luyện. Nhóm mặc định THPT, THCS, Bồi dưỡng năng lực (`courseGroups/` trên Firestore ghi đè hoặc thêm nhóm). Các môn có sẵn trong `data/catalog.json` là khóa của nhóm THPT, phân mục Ôn thi tốt nghiệp THPT, Lớp 10, 11, 12 (mã khóa = mã môn); `courses/{mã}` trên Firestore ghi đè tên, nhóm, phân mục, trạng thái hoặc ẩn khóa có sẵn, và lưu khóa thêm trên web (mã `kh-…`, chuyên đề, bài học ở `topics/`, `lessons/` như các môn có sẵn). Đường dẫn cũ `#/hoc?nhom=on-tap|lop-10…` mở nhóm THPT.
   **Quyền xem khóa học**: `users/{uid}.courseAccess` = `"all"` hoặc danh sách mã khóa; tài khoản tạo trước khi có tính năng (chưa có trường này) xem được tất cả. Khi tạo tài khoản (một tài khoản hoặc nhập Excel) chọn khóa được xem, mặc định giống quyền người tạo. Trang Tài khoản: khung Danh sách có bộ lọc Vai trò (chỉ hiện vai trò có trong danh sách) và Lớp; cột Khóa học sửa quyền từng người; chọn nhiều tài khoản để cấp thêm, thu hồi (có tùy chọn thu hồi lan xuống trường, lớp của người quản lý được chọn) hoặc đặt lại quyền. Cấp trên chỉ cấp được khóa mình đang có, cho cấp dưới trong phạm vi (Quản trị → Sở → Hiệu trưởng → Giáo viên → Học sinh lớp mình); máy chủ kiểm tra ở `functions/course-access.js` (hàm `setCourseAccess`, `createUsers`), kiểm thử `node tools/test-khoa-hoc.mjs`. Giới hạn: gói SCORM tĩnh trong `data/scorm/` vẫn mở được nếu biết đường dẫn; quyền chặn ở giao diện Ôn luyện, trang khóa và trình học.
2. **Thi thử / Tự đánh giá** – đề theo cấu trúc QĐ 764/QĐ-BGDĐT (nhiều lựa chọn, Đúng/Sai, trả lời ngắn, tự luận Ngữ văn), hồ sơ năng lực theo chủ đề. Đề Tiếng Anh rút trọn nhóm câu theo đoạn văn (quảng cáo, tờ rơi, sắp xếp, điền câu, hai bài đọc).
3. **Ngân hàng câu hỏi** (`#/ngan-hang`, đường dẫn cũ `#/chat-luong` vẫn mở được; **chỉ Quản trị hệ thống** xem và sửa, quy tắc Firestore chỉ cho Quản trị ghi `questions/`; câu đã duyệt vẫn được mọi tài khoản đọc để dựng đề thi thử, tự đánh giá), mọi môn, gồm các thẻ:
   - *Phân tích câu hỏi, Cơ cấu ngân hàng, Phổ điểm – độ tin cậy, Cách đọc chỉ số* (lọc theo môn, lớp): phân tích sau thi từ bài làm thật (độ khó, độ phân biệt nhóm 27%, tương quan câu – phần còn lại, phương án nhiễu, đáp số sai hay gặp, cảnh báo); cơ cấu theo chủ đề × mức độ; phổ điểm, Cronbach's alpha cho đề kì thi cố định.
   - *Bổ sung câu hỏi* (`#/ngan-hang/bo-sung`): soạn từng câu cho mọi môn và mọi lớp của mục Ôn luyện (Ôn tập, Lớp 10, 11, 12; câu lưu `nhom`, chủ đề theo chuyên đề của lớp đó) (dạng câu theo cấu trúc đề 2025 từng môn, Ngữ văn là đề tự luận 5 câu đọc hiểu + 2 câu viết), xem trước, cảnh báo trùng; **tải lên hàng loạt** bằng tệp mẫu `data/mau/mau-bo-sung-cau-hoi.xlsx` (kiểm tra từng dòng, báo lỗi theo số dòng Excel); Quản trị hệ thống duyệt, duyệt hàng loạt, yêu cầu sửa; câu mới luôn ở trạng thái Chờ duyệt, kể cả câu Quản trị tải lên. Câu lưu ở `questions/` trên Firestore; câu đã duyệt được gộp vào ngân hàng khi dựng đề thi thử, tự đánh giá và phân tích (mã dạng `TOAN12-BS-XXXXX`).
   - Môn, dạng câu, chủ đề từng lớp (bổ sung cho chuyên đề trong catalog và chuyên đề thêm trên web): `data/question-spec.json`. Đổi xong chạy `python3 tools/tao-mau-excel.py` để tạo lại tệp mẫu.

4. **Thi tự luận** (`#/tu-luan`, vào từ trang Thi thử / Tự đánh giá; thẻ môn thi tự luận Ngữ văn có thêm nút Chấm bài → `#/cham-bai` (đường dẫn cũ `#/cham-van`); `src/kiem-tra/essay.js`, `src/kiem-tra/essay-*.js`): giáo viên, hiệu trưởng, Quản trị soạn đề tự luận (ngữ liệu chung, từng câu kèm điểm), hướng dẫn chấm từng câu lưu riêng ở `essayExams/{id}/private/guide` nên học sinh không đọc được; giao cho lớp, đặt thời gian làm bài, hạn nộp. Học sinh làm bài (tự lưu nháp, có thể kèm đường dẫn bài viết tay trên Drive), nộp bài vào `essaySubs/{mã đề}__{uid}`. Bài nộp hiện ở mục Chấm bài của đề: giáo viên cùng trường chấm từng câu cạnh hướng dẫn chấm, nhận xét, trả bài cho làm lại, xuất bảng điểm CSV. Học sinh xem điểm, nhận xét ở trang Thi tự luận và Hồ sơ năng lực. Quy tắc Firestore khóa giờ làm bài theo giờ máy chủ (cho thêm 2 phút).
5. **Biểu đồ mạng nhện** (`->`, SVG không cần thư viện): Hồ sơ năng lực có mạng nhện các môn (từ 3 môn có dữ liệu) và mạng nhện chủ đề mỗi môn; Báo cáo có mạng nhện năng lực lớp theo chủ đề một môn, chồng được một học sinh để so sánh.
