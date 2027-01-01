// Hàm máy chủ khối on-luyen-luyen-de: startPaper, submitPaper, reviewAttempt
const { onCall, FieldValue, gradeExam, EX, BANK, db, fail, caller, ms } = require("../shared.js");

// ---------- đề thi thử, tự đánh giá rút trên máy chủ (ngân hàng không gửi xuống trình duyệt) ----------
// startPaper: { kind: "mock" | "practice", subject, topics, n, minutes } → đề không có đáp án, lưu bản đầy đủ ở papers/{id}.
exports.startPaper = onCall(async req => {
  const c = await caller(req);
  const d = req.data || {};
  const subject = String(d.subject || "");
  const bps = await BANK.getBlueprints();
  const bank = await BANK.loadBank(db, subject);
  let parts = [], short = false, title = "", minutes = 0, essay = null;
  if (d.kind === "mock") {
    const bp = bps[subject];
    if (!bp) fail("not-found", "Môn này chưa có đề thi thử.");
    title = bp.title; minutes = bp.minutes;
    if (bp.kind === "essay_set") {
      const sets = bank.filter(x => x.dang === "essay_set" && BANK.forMock(x));
      if (!sets.length) fail("not-found", "Chưa có đề Ngữ văn.");
      essay = sets[Math.floor(Math.random() * sets.length)];
    } else {
      const r = BANK.buildMock(bp, bank);
      parts = r.parts; short = r.short;
    }
  } else if (d.kind === "practice") {
    const n = Math.max(1, Math.min(40, Math.floor(Number(d.n) || 10)));
    const alias = await BANK.getAlias(subject);
    parts = BANK.buildPractice(bank, Array.isArray(d.topics) ? d.topics.map(x => BANK.canonTopic(alias, String(x))).slice(0, 50) : [], n);
    short = parts.reduce((a, p) => a + p.items.length, 0) < n;
    title = String(d.title || "Tự đánh giá").slice(0, 200);
    minutes = Math.max(0, Math.min(180, Math.floor(Number(d.minutes) || 0)));
  } else fail("invalid-argument", "Loại bài không hợp lệ.");
  const ref = db.collection("papers").doc();
  await ref.set({ uid: c.uid, kind: d.kind, subject, title, minutes, topics: Array.isArray(d.topics) ? d.topics.slice(0, 50) : [],
    parts: JSON.stringify(parts), essaySetId: essay ? essay.id : null, createdAt: FieldValue.serverTimestamp(), used: false });
  return { paperId: ref.id, title, minutes, short, total: parts.reduce((a, p) => a + p.items.length, 0),
    parts: parts.map(p => ({ ...p, items: p.items.map(EX.strip) })), essay: essay ? BANK.stripEssaySet(essay) : null };
});

exports.submitPaper = onCall(async req => {
  const c = await caller(req);
  const ref = db.doc(`papers/${req.data?.paperId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().uid !== c.uid) fail("not-found", "Không tìm thấy bài làm.");
  const pp = snap.data();
  if (pp.used) fail("failed-precondition", "Bài này đã nộp.");
  const responses = (() => { try { return JSON.parse(String(req.data?.responses || "{}").slice(0, 200000)); } catch (e) { return {}; } })();
  const durationSec = Math.max(0, Math.round((Date.now() - ms(pp.createdAt)) / 1000));
  const base = { uid: c.uid, name: c.name || "", className: c.className || "", schoolId: c.schoolId || "", provinceId: c.provinceId || "",
    kind: pp.kind, subject: pp.subject, title: pp.title, durationSec, paperId: ref.id, submittedAt: FieldValue.serverTimestamp() };
  let data;
  if (pp.essaySetId) {
    const de = (await BANK.loadBank(db, pp.subject)).find(x => x.id === pp.essaySetId);
    data = { ...base, essaySetId: pp.essaySetId, topics: ["doc-hieu", "nghi-luan"], earned: null, max: 10, score10: null, pending: true,
      detail: (de ? de.cau : []).map(q => ({ id: q.id, chu_de: q.phan === "viet" ? "nghi-luan" : "doc-hieu", dang: "essay", earned: null, max: q.diem })),
      responses: JSON.stringify(responses) };
  } else {
    const parts = JSON.parse(pp.parts || "[]");
    const r = gradeExam(parts, responses);
    const ids = parts.flatMap(p => p.items.map(q => q.id));
    data = { ...base, topics: pp.topics && pp.topics.length ? pp.topics : [...new Set(parts.flatMap(p => p.items.map(q => q.chu_de)))],
      earned: r.earned, max: r.max, score10: r.score10, pending: r.pending, detail: r.detail,
      parts: parts.map(p => ({ dang: p.dang, label: p.label || "", points: p.points || 0, pointsPerQuestion: p.pointsPerQuestion || 1, ids: p.items.map(q => q.id) })),
      responses: JSON.stringify(responses), timing: EX.cleanTiming(req.data?.timing, ids, durationSec + 60) };
  }
  const a = await db.collection("attempts").add(data);
  await ref.update({ used: true, attemptId: a.id });
  return { attemptId: a.id };
});

// Xem lại bài thi thử, tự đánh giá đã nộp: chỉ câu của bài đó (kèm đáp án, lời giải). Kì thi chính thức không xem đáp án.
exports.reviewAttempt = onCall(async req => {
  const c = await caller(req);
  const snap = await db.doc(`attempts/${req.data?.attemptId}`).get();
  if (!snap.exists) fail("not-found", "Không tìm thấy bài làm.");
  const a = snap.data();
  const staffOk = c.role === "admin" || (c.role === "province" && a.provinceId === c.provinceId) || (["principal", "teacher"].includes(c.role) && a.schoolId === c.schoolId);
  if (a.uid !== c.uid && !staffOk) fail("permission-denied", "Không có quyền xem bài làm này.");
  const bank = await BANK.loadBank(db, a.subject);
  if (a.essaySetId) {
    const de = bank.find(x => x.id === a.essaySetId);
    return { essay: de ? (staffOk && a.uid !== c.uid ? de : BANK.stripEssaySet(de)) : null };
  }
  if (a.hideAnswers && !staffOk) return { questions: [] };
  const ids = new Set((a.parts || []).flatMap(p => p.ids || []));
  return { questions: bank.filter(q => ids.has(q.id)) };
});
