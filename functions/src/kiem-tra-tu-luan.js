// Hàm máy chủ khối kiem-tra-tu-luan: essayPhach, gradeBlind
const { FieldValue, db, fail, caller, logged, essayExamFor } = require("../shared.js");

exports.essayPhach = logged("essay.phach", async req => {
  const c = await caller(req);
  const e = await essayExamFor(c, String(req.data?.examId || ""), true);
  const subs = await db.collection("essaySubs").where("examId", "==", e.id).get();
  const pref = db.doc(`essayExams/${e.id}/private/phach`);
  const cur = (await pref.get()).data() || { map: {} };
  const used = new Set(Object.keys(cur.map || {}));
  const bySub = Object.fromEntries(Object.entries(cur.map || {}).map(([k, v]) => [v, k]));
  const crypto = require("crypto");
  let made = 0;
  const b = db.batch();
  for (const d of subs.docs) {
    const s = d.data();
    if (c.role !== "admin" && e.schoolId === "*" && s.schoolId !== c.schoolId) continue;
    if (!["submitted", "graded"].includes(s.status) || bySub[d.id]) continue;
    let code;
    do { code = String(1000 + crypto.randomInt(9000)); } while (used.has(code));
    used.add(code); cur.map[code] = d.id; bySub[d.id] = code; made++;
    b.set(db.doc(`essayBlind/${e.id}__${code}`), { examId: e.id, schoolId: s.schoolId, phach: code, answers: s.answers || {}, status: s.status,
      scores: s.scores || {}, notes: s.notes || {}, total: s.total ?? null, max: e.maxScore || null, comment: s.comment || "", submittedAt: s.submittedAt || null });
  }
  b.set(pref, { map: cur.map, updatedAt: FieldValue.serverTimestamp(), by: c.uid });
  await b.commit();
  req.__log = { examId: e.id, schoolId: e.schoolId, count: made, total: Object.keys(cur.map).length };
  return { made, total: Object.keys(cur.map).length };
});

// Giáo viên chấm theo số phách; máy chủ ghi điểm vào bản không tên và chép sang bài làm của học sinh.
exports.gradeBlind = logged("essay.grade", async req => {
  const c = await caller(req);
  const e = await essayExamFor(c, String(req.data?.examId || ""), false);
  const phach = String(req.data?.phach || "");
  const bref = db.doc(`essayBlind/${e.id}__${phach}`);
  const bl = await bref.get();
  if (!bl.exists) fail("not-found", "Không tìm thấy bài theo số phách.");
  if (c.role !== "admin" && bl.data().schoolId !== c.schoolId) fail("permission-denied", "Bài không thuộc trường của thầy/cô.");
  const map = ((await db.doc(`essayExams/${e.id}/private/phach`).get()).data() || {}).map || {};
  const subId = map[phach];
  if (!subId) fail("not-found", "Chưa có ghép phách cho bài này.");
  const scores = {}, notes = {};
  let total = 0;
  for (const q of e.cau || []) {
    const v = Number((req.data?.scores || {})[q.id]);
    if (!(v >= 0 && v <= Number(q.diem))) fail("invalid-argument", `Điểm câu ${q.id} không hợp lệ.`);
    scores[q.id] = v; total += v;
    notes[q.id] = String((req.data?.notes || {})[q.id] || "").slice(0, 1000);
  }
  total = Math.round(total * 100) / 100;
  const g = { scores, notes, total, max: e.maxScore || null, comment: String(req.data?.comment || "").slice(0, 3000), status: "graded",
    gradedBy: c.name || "", gradedByUid: c.uid, gradedAt: FieldValue.serverTimestamp() };
  await bref.update(g);
  await db.doc(`essaySubs/${subId}`).update(g);
  req.__log = { examId: e.id, schoolId: bl.data().schoolId, phach, total };
  return { ok: true, total };
});
