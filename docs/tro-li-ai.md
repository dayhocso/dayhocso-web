# Trợ lí học tập AI trong bài H5P (bản thử)

Trạng thái 31/12/2026: bản mẫu, **mặc định tắt**. Chỉ mở cho Quản trị và giáo viên được chỉ định, chương "Cấu tạo nguyên tử" (Hoá 10). Học sinh bị chặn trong mã (`access` ở `server/src/tutor.js`), không mở được bằng cấu hình.

## Cách chạy

- `src/on-luyen/tro-li.js`: khung cạnh bài; nghe xAPI "answered" của H5P trong khung bài, không sửa gói bài.
- `server/src/tutor.js`: `aiStatus`, `aiAsk`, `aiReport` (gọi qua `/api/call/…`). Đọc đề, đáp án từ `content.json`; trình duyệt chỉ gửi mã câu, phương án đã chọn, câu hỏi gõ tay.
- Gợi ý 3 nấc cho mỗi câu mỗi ngày, máy chủ đếm: câu hỏi gợi mở → kiến thức then chốt → từng bước suy luận. Câu trả lời chép nguyên văn phương án đúng bị thay bằng lời gợi ý chung (chỉ kiểm được câu trắc nghiệm).
- Tắt khi tài khoản đang có bài thi trên máy (`examSessions`); chưa nhận biết bài tự luận.
- Có thể đặt `loi-giang.txt` cạnh `index.html` của bài để AI biết lời giảng trong video.

## Dữ liệu

- Gửi cho nhà cung cấp AI: nội dung bài, câu trả lời, câu hỏi gõ tay. Không gửi tên, trường, lớp, mã tài khoản. Email, liên kết, số điện thoại, dãy 12 số và họ tên của chính người dùng được che; tên người khác thì chưa che được.
- Bảng `ai_logs` giữ 90 ngày, gắn mã tài khoản; có trong bản xuất dữ liệu cá nhân, xóa cùng tài khoản miễn phí.

## Cấu hình (`server/.env`)

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `ANTHROPIC_API_KEY` | Khóa API, chỉ đặt trên máy chủ. Không có thì tắt | – |
| `AI_TEACHERS` | Tên đăng nhập giáo viên được thử, cách nhau dấu phẩy | trống |
| `AI_TOPICS` | `mã môn/mã chuyên đề`, cách nhau dấu phẩy | `hoa-10/cau-tao-nguyen-tu` |
| `AI_MODEL` | `claude-haiku-5-5` hoặc `claude-sonnet-5-6` | `claude-haiku-5-5` |
| `AI_DAILY` | Lượt mỗi người mỗi ngày | 30 |
| `AI_MONTHLY_USD` | Trần chi phí tháng do máy chủ tự tính; đặt thêm hạn mức ở trang quản lí API | 10 |

Máy chủ cần ra được `api.anthropic.com` (HTTPS).

## Đánh giá chất lượng

- `node server/tools/thu-ai.mjs thu ket-qua.csv 100`: sinh 100 gợi ý mẫu để giáo viên chấm.
- `node server/tools/thu-ai.mjs nhat-ki nhat-ki.csv`: nhật kí dùng thật, lượt bị báo sai lên đầu.

## Trước khi mở cho học sinh

1. Giáo viên chấm mẫu thử đạt yêu cầu.
2. Luật sư xác nhận mức rủi ro theo Luật Trí tuệ nhân tạo, Quyết định 33/2026/QĐ-TTg.
3. Bổ sung nhà cung cấp AI vào chính sách dữ liệu; xin người giám hộ đồng ý riêng cho học sinh dưới 16 tuổi.
4. Nối cờ `choPhuHuynh` và sự đồng ý riêng vào `access`; nhận biết bài tự luận đang làm.
