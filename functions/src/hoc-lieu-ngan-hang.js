// Hàm máy chủ khối hoc-lieu-ngan-hang: getBank, importBankFile, setBankRole, bankStats
const { onCall, FieldValue, BANK, db, fail, caller, target, logged, BANK_SUBJECTS } = require("../shared.js");

// Ngân hàng một môn cho người có quyền (Quản trị; giáo viên, hiệu trưởng chỉ nhận đề tự luận Ngữ văn để chấm).
exports.getBank = onCall(async req => {
  const c = await caller(req);
  const subject = String(req.data?.subject || "");
  const bank = await BANK.loadBank(db, subject);
  const subs = Array.isArray(c.bankSubjects) ? c.bankSubjects : [];
  if (c.role === "admin" || (c.bankRole === "reviewer" && (subs.includes("*") || subs.includes(subject)))) return { items: bank };
  if (["principal", "teacher"].includes(c.role) && subject === "van") return { items: bank.filter(q => q.dang === "essay_set") };
  fail("permission-denied", "Không có quyền xem ngân hàng câu hỏi.");
});

// Nạp ngân hàng gốc của một môn vào Firestore (chỉ Quản trị). data: { subject, items: [...] }
exports.importBankFile = logged("bank.import", async req => {
  const c = await caller(req);
  if (c.role !== "admin") fail("permission-denied", "Chỉ Quản trị hệ thống.");
  const subject = String(req.data?.subject || "");
  const items = Array.isArray(req.data?.items) ? req.data.items : null;
  if (!/^[a-z]{2,6}$/.test(subject) || !items) fail("invalid-argument", "Dữ liệu không hợp lệ.");
  const json = JSON.stringify(items);
  if (json.length > 900000) fail("invalid-argument", "Ngân hàng quá lớn cho một bản ghi.");
  await db.doc(`bankFiles/${subject}`).set({ json, count: items.length, updatedAt: FieldValue.serverTimestamp(), updatedBy: c.uid });
  BANK.forgetBank(subject);
  req.__log = { subject, count: items.length };
  return { ok: true, count: items.length };
});

exports.setBankRole = logged("user.bankRole", async req => {
  const c = await caller(req);
  const t = await target(req.data?.uid);
  const role = ["", "editor", "reviewer"].includes(req.data?.role) ? req.data.role : null;
  if (role === null) fail("invalid-argument", "Quyền không hợp lệ.");
  const subjects = Array.isArray(req.data?.subjects) ? [...new Set(req.data.subjects.map(String))].filter(x => x === "*" || BANK_SUBJECTS.includes(x)) : [];
  if (role && !subjects.length) fail("invalid-argument", "Chọn ít nhất một môn.");
  if (!["province", "principal", "teacher"].includes(t.role)) fail("failed-precondition", "Chỉ giao cho cán bộ Sở, hiệu trưởng, giáo viên.");
  const ok = c.role === "admin" || (c.role === "province" && t.provinceId === c.provinceId && ["principal", "teacher"].includes(t.role))
    || (c.role === "principal" && t.schoolId === c.schoolId && t.role === "teacher");
  if (!ok) fail("permission-denied", "Không có quyền giao biên soạn, duyệt cho tài khoản này.");
  await db.doc(`users/${t.uid}`).update({ bankRole: role, bankSubjects: role ? subjects : [], bankRoleBy: c.uid, bankRoleAt: FieldValue.serverTimestamp() });
  req.__log = { target: t.uid, targetName: t.name, role, subjects, schoolId: t.schoolId || "" };
  return { ok: true };
});

// Số câu đã duyệt theo dạng × chủ đề × mức độ (không gửi nội dung) để lập ma trận đề.
exports.bankStats = onCall(async req => {
  const c = await caller(req);
  if (!(c.role === "admin" || c.role === "principal" || (c.role === "teacher" && c.canCreateExam) || c.bankRole === "reviewer")) fail("permission-denied", "Không có quyền.");
  const bank = await BANK.loadBank(db, String(req.data?.subject || ""));
  const nhom = String(req.data?.nhom || "");
  // mock: số câu dùng được cho dòng "Mọi chủ đề" của ma trận thi thử (không gồm câu riêng của lớp 10, 11).
  return { stats: BANK.bankStats(nhom ? bank.filter(q => q.nhom === nhom) : bank), ...(nhom ? {} : { mock: BANK.bankStats(bank.filter(BANK.forMock)) }) };
});
