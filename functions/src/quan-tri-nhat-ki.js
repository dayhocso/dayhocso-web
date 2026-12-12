// Hàm máy chủ khối quan-tri-nhat-ki: logEvent, report8709
const { onCall, db, fail, caller, ms, CLIENT_EVENTS, writeLog } = require("../shared.js");

exports.logEvent = onCall(async req => {
  const c = await caller(req);
  const type = String(req.data?.type || "");
  if (!CLIENT_EVENTS.has(type)) fail("invalid-argument", "Loại sự kiện không hợp lệ.");
  let data = req.data?.data || {};
  try { data = JSON.parse(JSON.stringify(data).slice(0, 4000)); } catch (e) { data = { raw: String(data).slice(0, 2000) }; }
  await writeLog(req, c, type, { ...data, source: "client" }, true);
  return { ok: true };
});

// ---------- số liệu báo cáo theo mẫu kèm Công văn 8709 (Sở báo cáo Bộ trước 30/4/2027) ----------
// data: { from, to } (mili giây). Phạm vi: Quản trị toàn hệ thống, Sở trong tỉnh, Hiệu trưởng trong trường.
exports.report8709 = onCall(async req => {
  const c = await caller(req);
  if (!["admin", "province", "principal"].includes(c.role)) fail("permission-denied", "Chỉ Quản trị, Sở, Hiệu trưởng.");
  const from = Number(req.data?.from) || 0, to = Number(req.data?.to) || Date.now();
  let q = db.collection("exams");
  if (c.role === "province") q = q.where("provinceId", "==", c.provinceId);
  if (c.role === "principal") q = q.where("schoolId", "==", c.schoolId);
  const exams = (await q.get()).docs.map(d => ({ id: d.id, ...d.data() })).filter(e => ms(e.start) >= from && ms(e.start) <= to);
  const schoolNames = {};
  const ids = [...new Set(exams.map(e => e.schoolId))];
  for (let i = 0; i < ids.length; i += 100) {
    const snaps = await db.getAll(...ids.slice(i, i + 100).map(id => db.doc(`schools/${id}`)));
    snaps.forEach(s => { schoolNames[s.id] = s.exists ? s.data().name : s.id; });
  }
  const rows = [];
  for (const e of exams) {
    const [ss, lg] = await Promise.all([
      db.collection("examSessions").where("examId", "==", e.id).get(),
      db.collection("auditLogs").where("examId", "==", e.id).get()
    ]);
    const s = ss.docs.map(d => d.data());
    const logs = lg.docs.map(d => d.data());
    const done = s.filter(x => ["submitted", "locked"].includes(x.status));
    const cnt = t => logs.filter(l => l.type === t).length;
    rows.push({
      examId: e.id, name: e.name, subject: e.subjectName || e.subject, schoolId: e.schoolId, school: schoolNames[e.schoolId] || e.schoolId,
      start: ms(e.start), durationMin: e.durationMin, variants: e.variants || 1, classes: (e.classes || []).length,
      joined: s.length, submitted: done.length, avg: done.length ? Math.round(done.reduce((a, x) => a + (x.score10 || 0), 0) / done.length * 100) / 100 : null,
      locked: s.filter(x => x.status === "locked").length, suspended: s.filter(x => x.status === "suspended").length,
      transfers: s.reduce((a, x) => a + (x.transfers || 0), 0), violations: s.reduce((a, x) => a + (x.violations || 0), 0),
      help: cnt("exam.help"), offline: cnt("exam.offline"), deviceFail: logs.filter(l => l.type === "exam.devicecheck" && l.data && l.data.ok === false).length,
      paused: logs.filter(l => l.type === "exam.proctor" && l.data && ["pause", "pauseRoom"].includes(l.data.action)).length
    });
  }
  return { rows, scope: c.role, from, to };
});
