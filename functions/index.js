/* Chức năng máy chủ dayhocso.vn
 * - Tài khoản 4 cấp: Quản trị hệ thống → Quản lý cấp Sở → Hiệu trưởng → Giáo viên → Học sinh
 * - Hạn mức tài khoản theo cấp: Quản trị cấp cho Sở (tỉnh, mặc định 1000) → Sở chia cho trường → Hiệu trưởng chia cho lớp;
 *   tổng cấp cho cấp dưới không vượt hạn mức mình có (xem quota.js)
 * - Quyền xem khóa học (Ôn luyện): cấp trên cấp/thu hồi cho cấp dưới, chỉ trong các khóa mình có (xem course-access.js)
 * - Kì thi: vào thi bằng mã phòng, đề và đáp án giữ kín trên máy chủ, ghi vi phạm, coi thi */
// Điểm vào: gom các hàm gọi được của từng khối (xem src/). Dùng chung: shared.js.
Object.assign(exports, require("./src/quan-tri-tai-khoan.js"));
Object.assign(exports, require("./src/quan-tri-don-vi.js"));
Object.assign(exports, require("./src/kiem-tra-ki-thi.js"));
Object.assign(exports, require("./src/quan-tri-nhat-ki.js"));
Object.assign(exports, require("./src/on-luyen-luyen-de.js"));
Object.assign(exports, require("./src/hoc-lieu-ngan-hang.js"));
Object.assign(exports, require("./src/kiem-tra-tu-luan.js"));
