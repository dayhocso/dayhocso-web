// Hàm máy chủ khối kiem-tra-ki-thi: createExam, examFlow, examResults, buildPeriodicPaper, examEssays, gradeExamEssay, joinExam, submitExam, reportViolation, examHelp, proctorAction, getExamLog, exportExamArchive, examPhoto, getExamPhotos
const { FLOW, resultRef, SCORE_KEYS, onCall, FieldValue, EX, BANK, db, fail, caller, examWithPrivate, papersOf, ms, ts, sessionView, toWrite, finish, canProctor, bankPapers, canGrade, roomCode, paperForClient, deviceSummary, VIOLATION_KINDS, logged } = require("../shared.js");

exports.createExam = logged("exam.create", async req => {
  const c = await caller(req);
  if (!(c.role === "principal" || (c.role === "teacher" && c.canCreateExam))) fail("permission-denied", "Không có quyền tạo kì thi.");
  const d = req.data || {};
  const name = String(d.name || "").trim().slice(0, 200);
  const subject = String(d.subject || "");
  const start = Number(d.start), end = Number(d.end), durationMin = Math.floor(Number(d.durationMin));
  const classes = Array.isArray(d.classes) ? [...new Set(d.classes.map(String))].slice(0, 60) : [];
  if (!name || !subject || !classes.length) fail("invalid-argument", "Thiếu tên kì thi, môn hoặc lớp dự thi.");
  if (!(end > start) || !(durationMin >= 5 && durationMin <= 240)) fail("invalid-argument", "Thời gian kì thi không hợp lệ.");
  const staff = await db.collection("users").where("schoolId", "==", c.schoolId).where("role", "in", ["principal", "teacher"]).get();
  const staffIds = new Set([c.uid, ...staff.docs.map(x => x.id)]);
  const rooms = (Array.isArray(d.rooms) ? d.rooms : []).slice(0, 50).map((r, i) => ({
    id: "p" + (i + 1), name: String(r.name || `Phòng ${i + 1}`).slice(0, 60),
    proctors: (r.proctors || []).map(String).filter(u => staffIds.has(u)).slice(0, 5)
  }));
  if (!rooms.length || rooms.some(r => !r.proctors.length)) fail("invalid-argument", "Mỗi phòng thi cần ít nhất một người coi thi của trường.");
  if (c.role === "teacher" && rooms.some(r => r.proctors.some(u => u !== c.uid))) fail("permission-denied", "Giáo viên chỉ tự phân mình coi thi.");

  const bps = await BANK.getBlueprints();
  // Kiểm tra định kì lớp 10–12 theo Công văn 7991 (d.cv = "7991"): cấu trúc chung trong exams.json (_cv7991_thpt).
  const bp = d.cv === "7991" && !(bps[subject] && bps[subject].cv) ? BANK.thptCv7991(bps, subject) : bps[subject];
  if (!bp || bp.kind === "essay_set") fail("invalid-argument", "Môn này chưa có cấu trúc đề trắc nghiệm.");
  const nVar = Math.max(1, Math.min(4, Math.floor(Number(d.variants) || 1)));
  let papers = [], short = false;
  if (d.source === "upload") {
    const qs = Array.isArray(d.questions) ? d.questions.slice(0, 500) : [];
    const bank = BANK.prepareBank(qs);
    const byDang = [];
    for (const { phan, ...pt } of bp.parts) if (!byDang.some(x => x.dang === pt.dang)) byDang.push({ ...pt, label: phan ? "Trắc nghiệm nhiều phương án lựa chọn" : pt.label });
    const parts = byDang.map(pt => { const items = BANK.groupByPassage(bank.filter(q => q.dang === pt.dang)); return { ...pt, count: items.length, items }; }).filter(pt => pt.items.length);
    if (!parts.length) fail("invalid-argument", "Tệp đề không có câu hỏi đúng định dạng.");
    papers = [parts];
  } else {
    const r = await bankPapers(d, bp, subject, nVar);
    papers = r.papers; short = r.short; if (r.missing.length) req.__missing = r.missing;
  }
  if (!papers[0].length) fail("failed-precondition", "Ngân hàng chưa có câu nào phù hợp với cấu trúc, ma trận đã chọn.");
  const codes = Object.fromEntries(rooms.map(r => [r.id, roomCode()]));
  const loai = d.loai === "dinh-ki" || bp.cv === "7991" ? "dinh-ki" : "thi-thu";
  const hasEssay = papers[0].some(p => p.dang === "essay");
  const congBo = d.congBo === "ngay" || d.congBo === "sau" ? d.congBo : FLOW.defaultCongBo({ loai, hasEssay });
  const ref = db.collection("exams").doc();
  const spec = ["basic", "pl3"].includes(d.minSpec) ? d.minSpec : "basic";
  await ref.set({
    name, subject, subjectName: String(d.subjectName || subject).slice(0, 80),
    schoolId: c.schoolId, provinceId: c.provinceId || "", classes,
    start: ts(start), end: ts(end), durationMin, source: d.source === "upload" ? "upload" : "bank",
    questionCount: papers[0].reduce((a, x) => a + x.items.length, 0), variants: papers.length,
    shuffleOptions: d.shuffleOptions !== false, releaseMode: d.releaseMode === "manual" ? "manual" : "auto", releasedRooms: [],
    requireFullscreen: d.requireFullscreen !== false, minSpec: spec, requireSEB: !!d.requireSEB, identityPhoto: !!d.identityPhoto, graceMin: Math.max(1, Math.min(30, Number(d.graceMin) || 5)),
    matrix: Array.isArray(d.matrix) && d.matrix.length ? d.matrix.slice(0, 200) : null,
    cv: bp.cv || "", topics: Array.isArray(d.topics) ? d.topics.map(String).slice(0, 100) : [], nhom: String(d.nhom || ""),
    hasEssay, summary: BANK.paperSummary(papers[0]),
    rooms, proctorUids: [...new Set(rooms.flatMap(r => r.proctors))],
    // Quy trình 5 bước: đề mới ở bước Tạo đề (nháp) hoặc gửi luôn sang bước Duyệt đề.
    loai, congBo, status: d.status === "draft" ? "draft" : "cho_duyet",
    flow: [{ at: Date.now(), by: c.uid, byName: c.name || "", action: "create", to: d.status === "draft" ? "draft" : "cho_duyet" }],
    createdBy: c.uid, createdByName: c.name || "", createdAt: FieldValue.serverTimestamp()
  });
  await db.doc(`exams/${ref.id}/private/data`).set({ codes, papers, parts: papers[0] });
  req.__log = { examId: ref.id, schoolId: c.schoolId, name, subject, variants: papers.length, short, matrix: !!d.matrix };
  return { id: ref.id, short, missing: req.__missing || [] };
});

// Đề kiểm tra định kì theo Công văn 7991 (trang Đánh giá định kì): rút đề từ ngân hàng theo ma trận, trả về đề kèm đáp án
// để giáo viên xuất Word, không tạo kì thi. Quyền như lập ma trận đề (Quản trị, hiệu trưởng, giáo viên được cấp quyền tạo kì thi).
exports.buildPeriodicPaper = logged("exam.periodicPaper", async req => {
  const c = await caller(req);
  if (!(c.role === "admin" || c.role === "principal" || (c.role === "teacher" && c.canCreateExam))) fail("permission-denied", "Không có quyền ra đề kiểm tra.");
  const d = req.data || {};
  const subject = String(d.subject || "");
  const bps = await BANK.getBlueprints();
  const bp = bps[subject] && bps[subject].cv ? bps[subject] : BANK.thptCv7991(bps, subject);
  if (!bp || bp.cv !== "7991") fail("invalid-argument", "Môn này chưa có cấu trúc đề kiểm tra định kì theo Công văn 7991.");
  const nVar = Math.max(1, Math.min(4, Math.floor(Number(d.variants) || 1)));
  const r = await bankPapers({ ...d, cv: "7991" }, bp, subject, nVar);
  if (!r.papers[0] || !r.papers[0].length) fail("failed-precondition", "Ngân hàng chưa có câu nào phù hợp với lớp, phạm vi và ma trận đã chọn.");
  req.__log = { subject, nhom: String(d.nhom || ""), variants: r.papers.length, short: r.short, schoolId: c.schoolId || "" };
  return { papers: r.papers, short: r.short, missing: r.missing, summary: BANK.paperSummary(r.papers[0]) };
});

exports.examEssays = onCall(async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  if (!canGrade(c, exam)) fail("permission-denied", "Không có quyền chấm bài của kì thi này.");
  const snap = await db.collection(FLOW.scoresHidden(exam) ? "examResults" : "attempts").where("examId", "==", exam.id).get();
  const out = [];
  for (const d of snap.docs) {
    const a = d.data();
    const responses = JSON.parse(a.responses || "{}");
    const essays = papersOf(exam, priv, a.uid).flatMap(p => p.items.filter(q => q.dang === "essay"));
    if (!essays.length) continue;
    out.push({
      uid: a.uid, name: a.name, className: a.className, maDe: a.maDe || "", pending: !!a.pending, score10: a.score10 ?? null,
      autoEarned: a.autoEarned ?? a.earned ?? 0, penaltyPct: a.penaltyPct || 0, essayScores: a.essayScores || {}, gradedByName: a.gradedByName || "",
      essays: essays.map(q => ({ id: q.id, de: q.de, hinh: q.hinh || "", diem: Number(q.diem) || 1, huong_dan: q.loi_giai || "", answer: String(responses[q.id] ?? "") }))
    });
  }
  out.sort((x, y) => String(x.className).localeCompare(String(y.className)) || String(x.name).localeCompare(String(y.name), "vi"));
  return { exam: { id: exam.id, name: exam.name, subjectName: exam.subjectName || exam.subject }, items: out };
});

exports.gradeExamEssay = logged("exam.gradeEssay", async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  if (!canGrade(c, exam)) fail("permission-denied", "Không có quyền chấm bài của kì thi này.");
  const uid = String(req.data?.uid || "");
  if (exam.status === "published") fail("failed-precondition", "Kì thi đã công bố kết quả, không chấm lại được.");
  const ref = resultRef(exam, uid);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Không tìm thấy bài làm.");
  const a = snap.data();
  const essays = papersOf(exam, priv, uid).flatMap(p => p.items.filter(q => q.dang === "essay"));
  const raw = req.data?.scores || {};
  const scores = {};
  for (const q of essays) {
    const mx = Number(q.diem) || 1;
    const v = Number(raw[q.id]);
    if (!Number.isFinite(v) || v < 0 || v > mx) fail("invalid-argument", `Điểm câu tự luận phải từ 0 đến ${mx}.`);
    scores[q.id] = Math.round(v * 4) / 4; // bước chấm 0,25 điểm
  }
  const essayEarned = Object.values(scores).reduce((x, y) => x + y, 0);
  const earned = Math.round(((a.autoEarned ?? 0) + essayEarned) * 100) / 100;
  const raw10 = a.max ? Math.round(earned / a.max * 1000) / 100 : 0;
  const score10 = Math.round(raw10 * (100 - (a.penaltyPct || 0))) / 100;
  const detail = (a.detail || []).map(x => x.dang === "essay" && scores[x.id] !== undefined ? { ...x, earned: scores[x.id] } : x);
  const note = String(req.data?.note || "").slice(0, 1000);
  await ref.update({ essayScores: scores, essayNote: note, earned, score10, pending: false, detail, gradedBy: c.uid, gradedByName: c.name || "", gradedAt: FieldValue.serverTimestamp() });
  await ref.update({ rawScore10: raw10 });
  if (!FLOW.scoresHidden(exam)) await db.doc(`examSessions/${exam.id}__${uid}`).update({ earned, rawScore10: raw10, score10, pending: false, detail }).catch(() => null);
  else await db.doc(`examSessions/${exam.id}__${uid}`).update({ pending: false }).catch(() => null);
  req.__log = { examId: exam.id, schoolId: exam.schoolId, uid, score10 };
  return { score10, earned };
});

exports.joinExam = logged("exam.join", async req => {
  const c = await caller(req);
  if (c.role !== "student") fail("permission-denied", "Chỉ học sinh tham gia kì thi.");
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  req.__log = { examId: exam.id, schoolId: exam.schoolId, device: deviceSummary(req.data?.device) };
  const now = Date.now();
  if (exam.schoolId !== c.schoolId || !(exam.classes || []).includes(c.className)) fail("permission-denied", "Em không thuộc danh sách dự thi.");
  const ref = db.doc(`examSessions/${exam.id}__${c.uid}`);
  let snap = await ref.get();
  const s0 = snap.exists ? sessionView(snap.data()) : null;
  // Bài đang làm dở hoặc đang chờ được vào lại sau giờ mở phòng; vào mới thì phải trong giờ mở.
  if (!s0 && (exam.status !== "open" || now < ms(exam.start) || now > ms(exam.end))) fail("failed-precondition", "Kì thi chưa mở hoặc đã kết thúc.");
  if (exam.status === "closed" && s0 && s0.status === "waiting") fail("failed-precondition", "Kì thi đã đóng.");
  const code = String(req.data?.code || "").trim().toUpperCase();
  let roomId = s0 ? s0.roomId : Object.keys(priv.codes || {}).find(k => String(priv.codes[k]).toUpperCase() === code);
  if (!s0 && !roomId) fail("permission-denied", "Mã phòng thi không đúng.");
  if (s0 && code && String(priv.codes[roomId] || "").toUpperCase() !== code && !Object.values(priv.codes || {}).some(v => String(v).toUpperCase() === code)) fail("permission-denied", "Mã phòng thi không đúng.");
  // Kì thi bắt buộc làm trong Safe Exam Browser (ứng dụng khóa máy): kiểm tra trình duyệt gửi yêu cầu.
  const ua = String(((req.rawRequest && req.rawRequest.headers) || {})["user-agent"] || "");
  if (exam.requireSEB && !/\bSEB\//.test(ua)) { req.__log.refused = "không dùng Safe Exam Browser"; fail("failed-precondition", "Kì thi này phải làm trong ứng dụng thi Safe Exam Browser. Mở tệp cấu hình do nhà trường cung cấp."); }
  // Xác minh danh tính bằng ảnh chụp từ webcam khi vào phòng (nếu kì thi yêu cầu).
  const photo = typeof req.data?.photo === "string" && /^data:image\/jpeg;base64,/.test(req.data.photo) && req.data.photo.length < 120000 ? req.data.photo : "";
  if (exam.identityPhoto && !photo && !s0) fail("failed-precondition", "Kì thi yêu cầu chụp ảnh xác minh danh tính. Cho phép trình duyệt dùng webcam rồi vào lại.");
  if (exam.identityPhoto && !(s0 && s0.photoConsentAt) && req.data?.photoConsent !== true) fail("failed-precondition", "Cần đồng ý chụp ảnh xác minh danh tính. Không đồng ý thì báo giám thị để được bố trí hình thức kiểm tra khác.");
  const deviceId = String(req.data?.deviceId || "").slice(0, 64);
  const durationMs = exam.durationMin * 60000;
  const dec = EX.joinDecision(s0, deviceId, now, durationMs, EX.released(exam, roomId));
  if (dec.error) { req.__log.refused = dec.error; fail("failed-precondition", dec.error); }
  const device = deviceSummary(req.data?.device);
  if (dec.create) {
    const base = {
      examId: exam.id, schoolId: exam.schoolId, provinceId: exam.provinceId || "", uid: c.uid, name: c.name, username: c.username, className: c.className,
      roomId, status: dec.create, deviceId, device, maDe: EX.maDe(priv, c.uid, exam.id), violations: 0, responses: "{}", timing: "{}",
      joinedAt: FieldValue.serverTimestamp()
    };
    if (dec.create === "doing") { base.startedAt = FieldValue.serverTimestamp(); base.deadline = ts(Math.min(now + durationMs, ms(exam.end) + durationMs)); }
    await ref.set(base);
  } else if (dec.set && Object.keys(dec.set).length) {
    const w = toWrite(dec.set);
    w.device = device;
    if (dec.set.status === "doing" && !s0.startedAt) w.startedAt = FieldValue.serverTimestamp();
    await ref.update(w);
    if (dec.transferred) req.__log.transferred = true;
  }
  if (photo) {
    await ref.collection("photos").add({ at: FieldValue.serverTimestamp(), kind: "join", data: photo });
    await ref.update({ photoAt: FieldValue.serverTimestamp(), ...(s0 && s0.photoConsentAt ? {} : { photoConsentAt: FieldValue.serverTimestamp() }) });
  }
  snap = await ref.get();
  const s = sessionView(snap.data());
  if (s.status === "waiting") return { waiting: true, status: "waiting", maDe: s.maDe, roomId };
  if (s.status === "paused") return { paused: true, status: "paused", maDe: s.maDe, roomId };
  return {
    status: s.status, parts: paperForClient(exam, priv, c.uid), deadline: s.deadlineMs, serverNow: Date.now(),
    violations: s.violations || 0, responses: s.responses || "{}", timing: s.timing || "{}", savedAt: ms(s.savedAt), maDe: s.maDe, roomId
  };
});

exports.submitExam = logged("exam.submit", async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  req.__log = { examId: exam.id, schoolId: exam.schoolId };
  const ref = db.doc(`examSessions/${exam.id}__${c.uid}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Chưa vào phòng thi.");
  const s = sessionView(snap.data());
  if (s.status !== "doing") {
    if (["submitted", "locked"].includes(s.status)) return s.held ? { held: true, pending: !!s.pending, already: true } : { score10: s.score10, penaltyPct: s.penaltyPct || 0, already: true };
    fail("failed-precondition", s.status === "paused" ? "Bài thi đang tạm dừng." : "Bài thi đã kết thúc.");
  }
  const late = Date.now() > s.deadlineMs + EX.graceMs(exam);
  req.__log.late = late;
  if (!late && typeof req.data?.responses === "string") s.responses = req.data.responses.slice(0, 200000);
  if (!late && typeof req.data?.timing === "string") s.timing = req.data.timing.slice(0, 50000);
  await ref.update({ responses: s.responses || "{}", timing: s.timing || "{}" });
  return finish(ref, exam, priv, s, late ? "timeout" : "submitted");
});

exports.reportViolation = logged("exam.violation", async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  const kind = VIOLATION_KINDS[req.data?.kind] ? req.data.kind : "tab";
  req.__log = { examId: exam.id, schoolId: exam.schoolId, kind };
  const ref = db.doc(`examSessions/${exam.id}__${c.uid}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().status !== "doing") return { locked: snap.exists && snap.data().status === "locked" };
  const violations = (snap.data().violations || 0) + 1;
  await ref.update({ violations, lastViolationAt: FieldValue.serverTimestamp(), [`violationKinds.${kind}`]: FieldValue.increment(1) });
  req.__log.count = violations;
  if (violations >= 5) {
    const s = { ...sessionView(snap.data()), violations };
    if (typeof req.data?.responses === "string") s.responses = req.data.responses.slice(0, 200000);
    const r = await finish(ref, exam, priv, s, "locked");
    return { violations, penaltyPct: r.penaltyPct, locked: true };
  }
  return { violations, penaltyPct: EX.penaltyPct(violations), locked: false };
});

// Học sinh báo cần hỗ trợ kỹ thuật (hiện ngay trên màn hình giám thị).
exports.examHelp = logged("exam.help", async req => {
  const c = await caller(req);
  const examId = String(req.data?.examId || "");
  const ref = db.doc(`examSessions/${examId}__${c.uid}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Chưa vào phòng thi.");
  const msg = String(req.data?.message || "").trim().slice(0, 300);
  req.__log = { examId, schoolId: snap.data().schoolId, message: msg, cancel: !!req.data?.cancel };
  await ref.update(req.data?.cancel ? { helpAt: null, helpMsg: "" } : { helpAt: FieldValue.serverTimestamp(), helpMsg: msg || "Cần hỗ trợ kỹ thuật" });
  return { ok: true };
});

exports.proctorAction = logged("exam.proctor", async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  const action = String(req.data?.action || "");
  req.__log = { examId: exam.id, schoolId: exam.schoolId, action, target: req.data?.uid || "", roomId: req.data?.roomId || "", reason: req.data?.reason || "", minutes: req.data?.minutes || "" };
  const now = Date.now();

  // Thao tác cả phòng: phát đề, tạm dừng / tiếp tục cả phòng.
  if (["release", "pauseRoom", "resumeRoom"].includes(action)) {
    const roomId = String(req.data?.roomId || "");
    if (!(exam.rooms || []).some(r => r.id === roomId)) fail("not-found", "Không tìm thấy phòng thi.");
    if (!canProctor(c, exam, roomId)) fail("permission-denied", "Không có quyền coi thi phòng này.");
    const snap = await db.collection("examSessions").where("examId", "==", exam.id).where("roomId", "==", roomId).get();
    let n = 0;
    const b = db.batch();
    if (action === "release") {
      await db.doc(`exams/${exam.id}`).update({ releasedRooms: FieldValue.arrayUnion(roomId), [`releasedAt.${roomId}`]: FieldValue.serverTimestamp() });
      // Học sinh đang chờ nhận đề cùng lúc: giờ làm bài tính từ lúc phát.
      snap.forEach(d => { if (d.data().status === "waiting") { b.update(d.ref, { status: "doing", startedAt: FieldValue.serverTimestamp(), deadline: ts(now + exam.durationMin * 60000) }); n++; } });
    } else {
      snap.forEach(d => {
        const s = sessionView(d.data());
        const t = EX.proctorTransition(s, action === "pauseRoom" ? "pause" : "resume", now);
        if (!t.error) { b.update(d.ref, toWrite(t.set)); n++; }
      });
    }
    if (n) await b.commit();
    req.__log.count = n;
    return { ok: true, count: n };
  }

  const ref = db.doc(`examSessions/${exam.id}__${req.data?.uid}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Thí sinh chưa vào phòng thi.");
  const s = sessionView(snap.data());
  if (!canProctor(c, exam, s.roomId)) fail("permission-denied", "Không có quyền coi thi phòng này.");
  req.__log.targetName = s.name;
  if (action === "reset") {
    await ref.delete();
    await db.doc(`attempts/exam__${exam.id}__${s.uid}`).delete().catch(() => null);
    await db.doc(`examResults/exam__${exam.id}__${s.uid}`).delete().catch(() => null);
    return { ok: true };
  }
  if (action === "collect") {
    if (s.status !== "doing" && s.status !== "paused") return { ok: true };
    return finish(ref, exam, priv, s, "collected");
  }
  if (action === "helpDone") { await ref.update({ helpAt: null, helpMsg: "", helpDoneBy: c.name || c.uid }); return { ok: true }; }
  const t = EX.proctorTransition(s, action, now, { minutes: req.data?.minutes, reason: req.data?.reason });
  if (t.error) fail("failed-precondition", t.error);
  const w = toWrite(t.set);
  if (action === "extend") w.extraMin = FieldValue.increment(t.minutes);
  await ref.update(w);
  if (t.finish) return finish(ref, exam, priv, { ...s, ...t.set }, t.finish);
  return { ok: true };
});

// Nhật ký một kì thi cho người coi thi, hiệu trưởng (máy chủ kiểm tra quyền).
exports.getExamLog = onCall(async req => {
  const c = await caller(req);
  const snapE = await db.doc(`exams/${req.data?.examId}`).get();
  if (!snapE.exists) fail("not-found", "Không tìm thấy kì thi.");
  const exam = { id: snapE.id, ...snapE.data() };
  if (!canProctor(c, exam) && !(c.role === "province" && c.provinceId === exam.provinceId)) fail("permission-denied", "Không có quyền xem nhật ký kì thi.");
  const snap = await db.collection("auditLogs").where("examId", "==", exam.id).orderBy("at", "desc").limit(1000).get();
  return { logs: snap.docs.map(d => { const x = d.data(); return { ...x, at: ms(x.at) }; }) };
});

// ---------- hồ sơ lưu trữ kì thi (Công văn 8709, Phụ lục IV mục 6; nguyên tắc: toàn vẹn, xác thực, truy xuất) ----------
// Trả về toàn bộ dữ liệu một kì thi: thông tin, đề gốc kèm đáp án, bài làm từng học sinh (theo mã đề và theo phương án gốc),
// thời gian từng câu, điểm, nhật ký. Mã băm SHA-256 của hồ sơ lưu ở archives/ để hậu kiểm.
exports.exportExamArchive = logged("exam.archive", async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  if (!(c.role === "admin" || exam.createdBy === c.uid || (c.role === "principal" && c.schoolId === exam.schoolId)
    || (c.role === "province" && c.provinceId === exam.provinceId))) fail("permission-denied", "Chỉ hiệu trưởng, người tạo kì thi, Sở hoặc Quản trị xuất hồ sơ.");
  const [sessions, logs] = await Promise.all([
    db.collection("examSessions").where("examId", "==", exam.id).get(),
    db.collection("auditLogs").where("examId", "==", exam.id).orderBy("at", "desc").get()
  ]);
  const papers = EX.basePapers(priv);
  const held = await heldResults(exam);
  const students = sessions.docs.map(d => {
    const s = { ...d.data(), ...(held[d.data().uid] || {}) };
    const parts = papersOf(exam, priv, s.uid);
    const resp = (() => { try { return JSON.parse(s.responses || "{}"); } catch (e) { return {}; } })();
    return {
      uid: s.uid, name: s.name, username: s.username, className: s.className, roomId: s.roomId, maDe: s.maDe || "", variant: EX.variantOf(priv, s.uid) + 1,
      status: s.status, endReason: s.endReason || "", suspendReason: s.suspendReason || "", violations: s.violations || 0, violationKinds: s.violationKinds || {},
      penaltyPct: s.penaltyPct || 0, transfers: s.transfers || 0, extraMin: s.extraMin || 0, rawScore10: s.rawScore10 ?? null, score10: s.score10 ?? null,
      startedAt: ms(s.startedAt) || null, submittedAt: ms(s.submittedAt) || null, device: s.device || {},
      order: parts.map(p => p.items.map(q => ({ id: q.id, perm: q.perm || null }))),
      responses: resp, responsesOriginal: EX.toOriginal(parts, resp),
      timing: (() => { try { return JSON.parse(s.timing || "{}"); } catch (e) { return {}; } })(), detail: s.detail || []
    };
  });
  const archive = {
    format: "dayhocso-exam-archive/1", createdAt: new Date().toISOString(), createdBy: { uid: c.uid, name: c.name || "" },
    exam: { ...exam, start: ms(exam.start), end: ms(exam.end), createdAt: ms(exam.createdAt) },
    papers, rooms: exam.rooms || [], students,
    logs: logs.docs.map(d => { const x = d.data(); return { ...x, at: ms(x.at) }; }).reverse()
  };
  const json = JSON.stringify(archive);
  const hash = require("crypto").createHash("sha256").update(json).digest("hex");
  await db.collection("archives").add({ examId: exam.id, schoolId: exam.schoolId, provinceId: exam.provinceId || "", hash, bytes: json.length,
    students: students.length, createdAt: FieldValue.serverTimestamp(), createdBy: c.uid });
  req.__log = { examId: exam.id, schoolId: exam.schoolId, hash, students: students.length };
  return { json, hash };
});

// Ảnh chụp định kỳ trong khi thi (kì thi có xác minh danh tính); giám thị xem ở trang Coi thi.
exports.examPhoto = onCall(async req => {
  const c = await caller(req);
  const examId = String(req.data?.examId || "");
  const ref = db.doc(`examSessions/${examId}__${c.uid}`);
  const snap = await ref.get();
  if (!snap.exists || !["doing", "paused"].includes(snap.data().status)) fail("failed-precondition", "Không trong giờ thi.");
  const photo = typeof req.data?.photo === "string" && /^data:image\/jpeg;base64,/.test(req.data.photo) && req.data.photo.length < 120000 ? req.data.photo : "";
  if (!photo) fail("invalid-argument", "Ảnh không hợp lệ.");
  const last = snap.data().photoAt;
  if (last && Date.now() - ms(last) < 60000) return { ok: true, skipped: true };
  await ref.collection("photos").add({ at: FieldValue.serverTimestamp(), kind: "periodic", data: photo });
  await ref.update({ photoAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

exports.getExamPhotos = onCall(async req => {
  const c = await caller(req);
  const snapE = await db.doc(`exams/${req.data?.examId}`).get();
  if (!snapE.exists) fail("not-found", "Không tìm thấy kì thi.");
  const exam = { id: snapE.id, ...snapE.data() };
  const ref = db.doc(`examSessions/${exam.id}__${req.data?.uid}`);
  const s = await ref.get();
  if (!s.exists) fail("not-found", "Thí sinh chưa vào phòng.");
  if (!canProctor(c, exam, s.data().roomId)) fail("permission-denied", "Không có quyền.");
  const ph = await ref.collection("photos").orderBy("at", "desc").limit(30).get();
  return { photos: ph.docs.map(d => ({ at: ms(d.data().at), kind: d.data().kind, data: d.data().data })) };
});

// ---------- quy trình 5 bước: tạo đề – duyệt đề – tổ chức thi – chấm thi – tổng hợp kết quả ----------
// Điểm đang giữ (chưa công bố) theo học sinh, cho cán bộ.
async function heldResults(exam) {
  if (!FLOW.scoresHidden(exam)) return {};
  const snap = await db.collection("examResults").where("examId", "==", exam.id).get();
  return Object.fromEntries(snap.docs.map(d => { const a = d.data(); return [a.uid, Object.fromEntries(SCORE_KEYS.map(k => [k, a[k] ?? null]).concat([["pending", !!a.pending]]))]; }));
}

// Chuyển bước: submit (gửi duyệt), approve / reject (duyệt đề, trả lại kèm lí do), close (kết thúc thi, sang chấm thi),
// reopen (mở lại khi chưa công bố), publish (công bố kết quả: chuyển điểm đang giữ cho học sinh).
exports.examFlow = logged("exam.flow", async req => {
  const c = await caller(req);
  const action = String(req.data?.action || "");
  const note = String(req.data?.note || "").trim().slice(0, 1000);
  const ref = db.doc(`exams/${req.data?.examId}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Không tìm thấy kì thi.");
  const exam = { id: snap.id, ...snap.data(), status: snap.data().status || "draft" };
  req.__log = { examId: exam.id, schoolId: exam.schoolId, action, from: exam.status };
  let pending = 0;
  if (action === "publish") {
    const coll = FLOW.scoresHidden(exam) ? "examResults" : "attempts";
    const res = await db.collection(coll).where("examId", "==", exam.id).get();
    pending = res.docs.filter(d => d.data().pending).length;
  }
  const t = FLOW.transition(c, exam, action, { note, pending });
  if (t.error) fail(t.error.startsWith("Không có quyền") || t.error.startsWith("Không tự duyệt") ? "permission-denied" : "failed-precondition", t.error);
  const entry = { at: Date.now(), by: c.uid, byName: c.name || "", action, from: exam.status, to: t.status, ...(note ? { note } : {}) };
  const w = { status: t.status, flow: FieldValue.arrayUnion(entry) };
  if (action === "approve" || action === "reject") Object.assign(w, { reviewedBy: c.uid, reviewedByName: c.name || "", reviewedAt: FieldValue.serverTimestamp(), reviewNote: note });
  if (action === "publish") {
    Object.assign(w, { publishedAt: FieldValue.serverTimestamp(), publishedBy: c.uid });
    if (FLOW.scoresHidden(exam)) {
      // Chuyển điểm đang giữ sang bài làm (attempts) và phiên thi của học sinh.
      const res = await db.collection("examResults").where("examId", "==", exam.id).get();
      let b = db.batch(), n = 0;
      for (const d of res.docs) {
        const a = d.data();
        b.set(db.doc(`attempts/${d.id}`), a);
        const sc = Object.fromEntries(SCORE_KEYS.map(k => [k, a[k] ?? null]));
        b.update(db.doc(`examSessions/${exam.id}__${a.uid}`), { ...sc, pending: !!a.pending, held: false });
        b.delete(d.ref);
        if (++n % 150 === 0) { await b.commit(); b = db.batch(); }
      }
      await b.commit();
      req.__log.published = res.size;
    }
  }
  await ref.update(w);
  req.__log.to = t.status;
  return { ok: true, status: t.status };
});

// Điểm đang giữ của kì thi (bước chấm thi) cho người coi, chấm thi; trang Coi thi gộp với phiên thi.
exports.examResults = onCall(async req => {
  const c = await caller(req);
  const snap = await db.doc(`exams/${req.data?.examId}`).get();
  if (!snap.exists) fail("not-found", "Không tìm thấy kì thi.");
  const exam = { id: snap.id, ...snap.data() };
  if (!canGrade(c, exam) && !(c.role === "province" && c.provinceId === exam.provinceId)) fail("permission-denied", "Không có quyền xem kết quả kì thi.");
  return { held: FLOW.scoresHidden(exam), results: await heldResults(exam) };
});
