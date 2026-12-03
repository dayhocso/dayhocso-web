# dayhocso-data

Dữ liệu cho dayhocso.vn.

- `catalog.json` – môn → chuyên đề → bài giảng SCORM.
- `exams.json` – bản mô tả đề thi thử theo môn.
- `questions/<mon>.json` – ngân hàng câu hỏi (dạng `mcq`, `true_false`, `short_answer`, `essay_set`).
  - Mỗi câu có `chu_de` (khớp mã chuyên đề trong catalog), `muc_do` (`nhan_biet`, `thong_hieu`, `van_dung`), `lop`, `loi_giai`.
  - Câu theo đoạn văn (Tiếng Anh): bản ghi `dang: "doan_van"` chứa `noi_dung` (chỗ trống ghi `{1}`, `{2}`…) và `huong_dan`;
    các câu của nhóm có `nhom` (mã đoạn văn), `so` (số chỗ trống/thứ tự trong nhóm), `phan` (phần đề: `quang-cao`, `to-roi`, `sap-xep`, `dien-cau`, `doc-hieu-1`, `doc-hieu-2`).
  - Trả lời ngắn: đáp số không quá 4 kí tự (theo phiếu trả lời từ năm 2025), dấu thập phân ghi `.`; `sai_so` nếu chấp nhận sai số.
- `question-spec.json` – môn, dạng câu, chủ đề dùng cho mục Bổ sung câu hỏi; `mau/mau-bo-sung-cau-hoi.xlsx` – tệp mẫu tải lên hàng loạt (tạo bằng `python3 tools/tao-mau-excel.py`).
- Kiểm tra ngân hàng trước khi đẩy: `node tools/kiem-tra-ngan-hang.mjs`; kiểm thử dựng đề và phân tích chất lượng: `node tools/test-chat-luong.mjs`; kiểm thử đọc tệp tải lên: `node tools/test-bo-sung.mjs`.
- `scorm/<mon>/<chuyen-de>/<ma-bai>/` – gói SCORM 1.2 đã giải nén; `scorm-zip/` – bản .zip dùng được trên Moodle.

Mọi câu hỏi và bài giảng mẫu do dayhocso biên soạn.
