# Kiến trúc và cấu trúc thư mục

Cập nhật 12/12/2026 (Đợt 1 cấu trúc lại).

## 4 khối chức năng

| Khối | Trên thanh bên | Mã giao diện | Hàm máy chủ |
| --- | --- | --- | --- |
| ÔN LUYỆN | Nhóm khóa học (THPT, THCS, Bồi dưỡng năng lực…), Luyện đề | `src/on-luyen/` | `functions/src/on-luyen-luyen-de.js` |
| KIỂM TRA – ĐÁNH GIÁ | Kì thi của tôi, Bài tự luận được giao, Kiểm tra máy (học sinh); Kì thi thử, Đánh giá định kì, Đề tự luận, Chấm bài (cán bộ); Hồ sơ năng lực | `src/kiem-tra/` | `functions/src/kiem-tra-ki-thi.js`, `kiem-tra-tu-luan.js` |
| HỌC LIỆU | Ngân hàng câu hỏi, Khóa học | `src/hoc-lieu/` | `functions/src/hoc-lieu-ngan-hang.js` |
| QUẢN TRỊ | Đơn vị & hạn mức, Tài khoản, Báo cáo, Báo cáo thi trên máy tính, Nhật ký | `src/quan-tri/` | `functions/src/quan-tri-tai-khoan.js`, `quan-tri-don-vi.js`, `quan-tri-nhat-ki.js` |

Dùng chung: `src/core/` (tầng dữ liệu `backend.js` với bộ kết nối Firebase và bộ nhớ – xem [tang-du-lieu.md](tang-du-lieu.md); tiện ích, danh mục tỉnh, dữ liệu, trang chủ, đăng nhập), `src/app.js` (định tuyến, thanh bên), `functions/shared.js` (khởi tạo, hằng số, kiểm tra quyền, nhật kí).

Mỗi kì thi (thi thử, đánh giá định kì) đi qua 5 bước: tạo đề, duyệt đề, tổ chức thi, chấm thi, tổng hợp kết quả. Đợt 2 sẽ gộp đề tự luận vào kì thi chung và thêm bước duyệt đề; Đợt 1 chỉ sắp xếp lại mã và thanh bên.

## Thư mục

```
src/
  app.js        định tuyến, thanh bên theo vai trò, VERSION
  core/         backend.js, driver-firebase.js, driver-memory.js, firebase-config.js, util.js, provinces.js, data.js, radar.js, home.js, login.js, password.js
  on-luyen/     learn, subject, player, course-ui, courses, lessons, scorm, luyen-de, practice, mock, result
  kiem-tra/     exam-join, sitting, attempt, quiz-ui, grading, exams-manage, exam-monitor, exam-essay-grade,
                exam-word, exam-word-dialog, periodic, essay*, device-check, device-test, seb, profile
  hoc-lieu/     quality, question-add, question-bank, question-rules, bank-export, bank-tabs, item-analysis,
                courses-manage, lesson-edit
  quan-tri/     admin-users, account-import, orgs, report, report-8709, audit-log
functions/
  index.js      chỉ gom các hàm của từng khối
  shared.js     dùng chung
  src/          hàm gọi được theo khối
  bank.js, exam-core.js, grading.js, quota.js, course-access.js   lõi thuần, có kiểm thử
data/           catalog, cấu trúc đề, mẫu Excel, gói SCORM
docs/           tài liệu
tools/          công cụ tạo khóa học, tệp mẫu, kiểm thử (test-*.mjs)
```

## Đường dẫn

Đường dẫn cũ vẫn mở được: `#/thi` → Luyện đề (`#/luyen-de`), `#/cham-van` → Chấm bài (`#/cham-bai`), `#/chat-luong` → Ngân hàng câu hỏi.

## Nền tảng kĩ thuật

- Trang tĩnh (HTML + ES modules, không cần build) trên GitHub Pages, tên miền dayhocso.vn.
- Firebase dự án `dayhocso-3acef`: Authentication, Firestore (asia-southeast1), Cloud Functions (Node 22).
- Kiểm thử tự động: GitHub Actions chạy `tools/test-*.mjs` mỗi lần đẩy mã (`.github/workflows/kiem-thu.yml`).
