// Quy trình 5 bước của một kì thi (thi thử, đánh giá định kì): logic thuần, không gọi cơ sở dữ liệu.
//   1 Tạo đề        draft (nháp), tra_lai (bị trả lại)
//   2 Duyệt đề      cho_duyet
//   3 Tổ chức thi   open (đã duyệt, học sinh vào phòng được trong giờ thi)
//   4 Chấm thi      closed (kết thúc thi; chấm tự luận, chờ công bố)
//   5 Tổng hợp      published (đã công bố kết quả)
// Kì thi tạo trước 12/2026 có status open/closed, coi như đã duyệt.
"use strict";

const STEPS = [
  { n: 1, key: "tao-de", name: "Tạo đề", statuses: ["draft", "tra_lai"] },
  { n: 2, key: "duyet-de", name: "Duyệt đề", statuses: ["cho_duyet"] },
  { n: 3, key: "to-chuc", name: "Tổ chức thi", statuses: ["open"] },
  { n: 4, key: "cham-thi", name: "Chấm thi", statuses: ["closed"] },
  { n: 5, key: "tong-hop", name: "Tổng hợp kết quả", statuses: ["published"] }
];
const STATUS_LABEL = { draft: "Nháp", tra_lai: "Bị trả lại", cho_duyet: "Chờ duyệt", open: "Đã duyệt – tổ chức thi",
  closed: "Đã kết thúc – chấm thi", published: "Đã công bố kết quả" };

const stepOf = status => (STEPS.find(s => s.statuses.includes(status)) || STEPS[0]).n;

// Loại kì thi: đánh giá định kì (Công văn 7991) hoặc thi thử.
const loaiOf = exam => exam.loai || (exam.cv === "7991" ? "dinh-ki" : "thi-thu");

// Công bố điểm: "ngay" (học sinh thấy điểm khi nộp) hoặc "sau" (sau khi chấm xong và công bố ở bước 5).
// Mặc định khi tạo: đánh giá định kì và đề có tự luận công bố sau; thi thử trắc nghiệm công bố ngay.
// Kì thi tạo trước khi có quy trình 5 bước (không có trường congBo) giữ cách cũ: công bố ngay.
const defaultCongBo = d => (d.loai === "dinh-ki" || d.hasEssay ? "sau" : "ngay");
function congBoOf(exam) {
  return exam.congBo === "sau" ? "sau" : "ngay";
}
// Điểm của học sinh đang bị giữ (chưa công bố)?
const scoresHidden = exam => congBoOf(exam) === "sau" && exam.status !== "published";

const sameSchool = (c, exam) => !!c.schoolId && c.schoolId === exam.schoolId;
const isCreator = (c, exam) => c.uid === exam.createdBy;
// Người quản lý kì thi: người tạo, hiệu trưởng cùng trường, Quản trị.
const canManage = (c, exam) => c.role === "admin" || isCreator(c, exam) || (c.role === "principal" && sameSchool(c, exam));
// Người duyệt đề: Quản trị; hiệu trưởng hoặc giáo viên được giao duyệt đề (canReviewExam) cùng trường; không tự duyệt đề mình ra.
function canReview(c, exam) {
  if (isCreator(c, exam)) return false;
  if (c.role === "admin") return true;
  return sameSchool(c, exam) && (c.role === "principal" || (c.role === "teacher" && c.canReviewExam === true));
}

// Kiểm tra một bước chuyển; trả về { status, error }.
function transition(c, exam, action, opts = {}) {
  const st = exam.status;
  const bad = error => ({ error });
  switch (action) {
    case "submit": // gửi duyệt
      if (!canManage(c, exam)) return bad("Không có quyền gửi duyệt kì thi này.");
      if (!["draft", "tra_lai"].includes(st)) return bad("Chỉ gửi duyệt kì thi đang soạn hoặc bị trả lại.");
      return { status: "cho_duyet" };
    case "approve":
    case "reject":
      if (isCreator(c, exam)) return bad("Không tự duyệt đề mình ra. Nhờ hiệu trưởng hoặc giáo viên được giao duyệt đề.");
      if (!canReview(c, exam)) return bad("Không có quyền duyệt đề kì thi này.");
      if (st !== "cho_duyet") return bad("Kì thi không ở bước chờ duyệt.");
      if (action === "reject" && !String(opts.note || "").trim()) return bad("Ghi lí do trả lại để người ra đề sửa.");
      return { status: action === "approve" ? "open" : "tra_lai" };
    case "close":
      if (!canManage(c, exam)) return bad("Không có quyền đóng kì thi này.");
      if (st !== "open") return bad("Kì thi chưa ở bước tổ chức thi.");
      return { status: "closed" };
    case "reopen":
      if (!canManage(c, exam)) return bad("Không có quyền mở lại kì thi này.");
      if (st !== "closed") return bad("Chỉ mở lại kì thi đã kết thúc, chưa công bố.");
      return { status: "open" };
    case "publish":
      if (!canManage(c, exam)) return bad("Không có quyền công bố kết quả kì thi này.");
      if (st !== "closed") return bad("Kết thúc kì thi (bước 3) trước khi công bố kết quả.");
      if (opts.pending > 0) return bad(`Còn ${opts.pending} bài chưa chấm phần tự luận.`);
      return { status: "published" };
    default: return bad("Thao tác không hợp lệ.");
  }
}

module.exports = { STEPS, STATUS_LABEL, stepOf, loaiOf, defaultCongBo, congBoOf, scoresHidden, canManage, canReview, transition };
