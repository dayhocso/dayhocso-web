/* Dùng chung cho mọi hàm máy chủ dayhocso.vn: khởi tạo Firebase, hằng số, kiểm tra quyền, nhật kí.
 * Các hàm gọi được nằm trong src/ theo 4 khối (on-luyen, kiem-tra, hoc-lieu, quan-tri). */
const { onCall, HttpsError } = require("firebase-functions/v2/https");

const { setGlobalOptions } = require("firebase-functions/v2");

const { initializeApp } = require("firebase-admin/app");

const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");

const { getAuth } = require("firebase-admin/auth");

const { gradeExam } = require("./grading.js");

const Q = require("./quota.js");

const CA = require("./course-access.js");

const EX = require("./exam-core.js");

const BANK = require("./bank.js");
// Quy trình 5 bước của kì thi (tạo đề – duyệt đề – tổ chức thi – chấm thi – tổng hợp kết quả).
const FLOW = require("./exam-flow.js");

initializeApp();

setGlobalOptions({ region: "asia-southeast1", maxInstances: 20 });

const db = getFirestore();

const authAdmin = getAuth();

const USER_DOMAIN = "hs.dayhocso.vn";

const DEFAULT_SCHOOL_QUOTA = 200;

// Mật khẩu mặc định khi cấp tài khoản mới (người dùng phải đổi ở lần đăng nhập đầu).
const DEFAULT_PASSWORD = "dayhocso@123";

const ROLES = ["admin", "province", "principal", "teacher", "student"];

const STAFF = ["admin", "province", "principal", "teacher"];

// ---------- tiện ích ----------
function fail(code, msg) { throw new HttpsError(code, msg); }

async function caller(req) {
  if (!req.auth) fail("unauthenticated", "Chưa đăng nhập.");
  const snap = await db.doc(`users/${req.auth.uid}`).get();
  if (!snap.exists) fail("permission-denied", "Tài khoản chưa được cấp quyền.");
  const p = { uid: req.auth.uid, ...snap.data() };
  req.__caller = p;
  if (p.disabled) fail("permission-denied", "Tài khoản đang bị khóa.");
  return p;
}

function toEmail(username) {
  const u = String(username || "").trim().toLowerCase();
  return u.includes("@") ? u : `${u}@${USER_DOMAIN}`;
}

function randomPassword(len = 8) {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = require("crypto").randomBytes(len);
  return Array.from(bytes, b => chars[b % chars.length]).join("");
}

// Người gọi có được quản lý tài khoản đích không.
function canManage(c, t, action) {
  if (c.role === "admin") return true;
  if (c.role === "province") return t.provinceId === c.provinceId && ["principal", "teacher", "student"].includes(t.role);
  if (c.role === "principal") return t.schoolId === c.schoolId && ["teacher", "student"].includes(t.role);
  if (c.role === "teacher") return action === "reset" && t.role === "student" && t.schoolId === c.schoolId && t.className === c.className;
  return false;
}

async function provinceAllocated(provinceId, tx) {
  const q = db.collection("schools").where("provinceId", "==", provinceId);
  const snap = tx ? await tx.get(q) : await q.get();
  let t = 0;
  snap.forEach(d => { t += d.data().quota ?? DEFAULT_SCHOOL_QUOTA; });
  return t;
}

// Số tài khoản giáo viên, học sinh theo lớp của một trường (đếm trực tiếp, không lệch khi đổi lớp).
async function classUsage(schoolId) {
  const snap = await db.collection("users").where("schoolId", "==", schoolId).select("className", "role").get();
  const used = {};
  snap.forEach(d => { const u = d.data(); if (Q.CLASS_ROLES.includes(u.role) && u.className) used[u.className] = (used[u.className] || 0) + 1; });
  return used;
}

function validateNew(u) {
  if (!ROLES.includes(u.role)) return "Vai trò không hợp lệ.";
  if (!u.name) return "Thiếu họ tên.";
  if (u.role !== "admin" && !u.provinceId) return "Thiếu Tỉnh/thành phố.";
  if (["principal", "teacher", "student"].includes(u.role) && !u.schoolId) return "Thiếu Trường.";
  if (["teacher", "student"].includes(u.role) && !u.className) return "Thiếu Lớp.";
  if (u.role === "student") {
    // Học sinh: tên đăng nhập ngắn (quy đổi thành ...@hs.dayhocso.vn) hoặc email riêng.
    if (u.username.includes("@")) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.username)) return `Email "${u.username}" không hợp lệ.`;
    } else if (!/^[a-z0-9._-]{3,40}$/.test(u.username)) return `Tên đăng nhập "${u.username}" chỉ gồm chữ thường không dấu, số, dấu chấm, gạch (3–40 ký tự), hoặc dùng email.`;
  } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(u.username)) {
    return `Tài khoản quản lý, giáo viên phải dùng email (${u.username}).`;
  }
  if (u.password && String(u.password).length < 6) return "Mật khẩu tạm cần ít nhất 6 ký tự.";
  return "";
}

async function target(uid) {
  const snap = await db.doc(`users/${uid}`).get();
  if (!snap.exists) fail("not-found", "Không tìm thấy tài khoản.");
  return { uid, ...snap.data() };
}

// ---------- kì thi (Công văn 8709/BGDĐT-QLCL, Phụ lục IV) ----------
async function examWithPrivate(examId) {
  const [e, p] = await Promise.all([db.doc(`exams/${examId}`).get(), db.doc(`exams/${examId}/private/data`).get()]);
  if (!e.exists || !p.exists) fail("not-found", "Không tìm thấy kì thi.");
  return { exam: { id: examId, ...e.data() }, priv: p.data() };
}

const papersOf = (exam, priv, uid) => EX.paperFor(priv, uid, { shuffleOptions: exam.shuffleOptions !== false });

const ms = t => (t && t.toMillis ? t.toMillis() : Number(t) || 0);

const ts = n => Timestamp.fromMillis(n);

// Kết quả bài thi: khi kì thi công bố điểm sau (bước 5), điểm và bài chấm giữ ở examResults (chỉ cán bộ đọc),
// học sinh chưa thấy; khi công bố, máy chủ chuyển sang attempts và examSessions.
const resultRef = (exam, uid) => db.doc(`${FLOW.scoresHidden(exam) ? "examResults" : "attempts"}/exam__${exam.id}__${uid}`);
const SCORE_KEYS = ["earned", "max", "rawScore10", "penaltyPct", "score10", "autoEarned", "detail"];

const sessionView = s => ({ ...s, deadlineMs: ms(s.deadline) });

// Ghi các trường của chuyển trạng thái (deadlineMs → deadline kiểu Timestamp).
function toWrite(set) {
  const w = { ...set };
  if (w.deadlineMs !== undefined) { w.deadline = ts(w.deadlineMs); delete w.deadlineMs; }
  if (w.pausedAt !== undefined) w.pausedAt = ts(w.pausedAt);
  return w;
}

async function finish(sessionRef, exam, priv, s, reason) {
  const parts = papersOf(exam, priv, s.uid);
  const responses = s.responses ? JSON.parse(s.responses) : {};
  const ids = parts.flatMap(p => p.items.map(q => q.id));
  const timing = EX.cleanTiming(s.timing, ids, exam.durationMin * 60 + 3600);
  if (reason === "suspended") {
    await sessionRef.update({ status: "suspended", score10: null, submittedAt: FieldValue.serverTimestamp(), endReason: reason });
    return { score10: null, suspended: true };
  }
  const r = gradeExam(parts, responses);
  const pen = EX.penaltyPct(s.violations || 0);
  // Đề có tự luận: điểm phần trắc nghiệm có ngay, điểm bài chờ giáo viên chấm phần tự luận (pending).
  const score10 = r.pending ? null : Math.round(r.score10 * (100 - pen)) / 100;
  const held = FLOW.scoresHidden(exam);
  const scores = { earned: r.earned, max: r.max, rawScore10: r.pending ? null : r.score10, penaltyPct: pen, score10, autoEarned: r.earned, detail: r.detail };
  await sessionRef.update({ status: reason === "locked" ? "locked" : "submitted", ...(held ? { held: true } : scores),
    pending: r.pending, submittedAt: FieldValue.serverTimestamp(), endReason: reason });
  // Lưu bài làm theo phương án gốc để phân tích câu hỏi, đáp án nhiễu (giữ ở examResults khi chưa công bố điểm).
  await resultRef(exam, s.uid).set({ rawScore10: scores.rawScore10,
    uid: s.uid, name: s.name, className: s.className, schoolId: exam.schoolId, provinceId: exam.provinceId || "", kind: "exam", examId: exam.id,
    subject: exam.subject, title: exam.name, earned: r.earned, max: r.max, score10, pending: r.pending, autoEarned: r.earned, detail: r.detail,
    parts: parts.map(p => ({ dang: p.dang, label: p.label || "", points: p.points || 0, pointsPerQuestion: p.pointsPerQuestion || 1, ids: p.items.map(q => q.id) })),
    responses: JSON.stringify(EX.toOriginal(parts, responses)), timing, maDe: s.maDe || "", violations: s.violations || 0, penaltyPct: pen,
    durationSec: s.startedAt ? Math.round((Date.now() - ms(s.startedAt)) / 1000) : 0,
    submittedAt: FieldValue.serverTimestamp(), hideAnswers: true
  });
  if (held) return { held: true, pending: r.pending };
  return { score10, penaltyPct: pen, pending: r.pending, autoEarned: r.earned };
}

function canProctor(c, exam, roomId) {
  if (c.role === "admin" || exam.createdBy === c.uid) return true;
  if (c.role === "principal" && c.schoolId === exam.schoolId) return true;
  return (exam.rooms || []).some(r => (!roomId || r.id === roomId) && (r.proctors || []).includes(c.uid));
}

// Tạo kì thi trên máy chủ: dựng một hoặc nhiều đề gốc từ ngân hàng (giáo viên không tải ngân hàng về máy).
// Rút đề từ ngân hàng theo cấu trúc đề của môn hoặc theo ma trận; đề kiểm tra định kì (Công văn 7991) theo lớp, phạm vi chủ đề.
// Dùng chung cho tạo kì thi và tạo đề kiểm tra định kì (xuất Word).
async function bankPapers(d, bp, subject, nVar) {
  const papers = []; let short = false, missing = [];
  const bank = await BANK.loadBank(db, subject);
  const alias = await BANK.getAlias(subject), canon = x => BANK.canonTopic(alias, String(x || ""));
  const used = new Set();
  const matrix = Array.isArray(d.matrix) && d.matrix.length ? d.matrix.slice(0, 200).map(r => ({
    dang: String(r.dang || ""), chu_de: canon(r.chu_de), muc_do: String(r.muc_do || ""), phan: String(r.phan || ""), count: Number(r.count) || 0 })) : null;
  let partCfg = Object.fromEntries(bp.parts.map(p => [p.dang, p]));
  // Kiểm tra định kì THCS (Công văn 7991): phạm vi chủ đề, lớp; có/không phần trả lời ngắn; ma trận mặc định 4–3–3.
  let scope = null, rows = matrix;
  if (bp.cv === "7991") {
    const useShort = d.useShort === undefined ? !!bp.useShort : !!d.useShort;
    const cv = BANK.cv7991(bp, useShort);
    partCfg = cv.partCfg;
    rows = (matrix || cv.rows).filter(r => useShort || r.dang !== "short_answer");
    scope = { topics: Array.isArray(d.topics) ? d.topics.map(canon).slice(0, 100) : [], nhom: String(d.nhom || "") };
  }
  for (let v = 0; v < nVar; v++) {
    const r = rows ? BANK.buildFromMatrix(rows, bank, partCfg, Math.random, used, scope) : BANK.buildMock(bp, bank, Math.random, used);
    if (r.missing && r.missing.length) missing = r.missing;
    if (r.short) short = true;
    r.parts.forEach(p => p.items.forEach(q => used.add(q.id)));
    papers.push(r.parts);
  }
  return { papers, short, missing };
}

// ---------- chấm phần tự luận của kì thi trên máy tính (đề THCS theo Công văn 7991) ----------
// Người chấm: Quản trị, người tạo kì thi, hiệu trưởng của trường, giám thị được phân công.
// Danh sách bài để chấm: câu tự luận (đề, hướng dẫn chấm, điểm tối đa) và bài làm của học sinh.
function canGrade(c, exam) {
  return canProctor(c, exam) || (c.role === "teacher" && c.schoolId === exam.schoolId && (exam.graders || []).includes(c.uid));
}

function roomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(require("crypto").randomBytes(6), b => chars[b % chars.length]).join("");
}

function paperForClient(exam, priv, uid) {
  return papersOf(exam, priv, uid).map(p => ({ ...p, items: p.items.map(EX.strip) }));
}

function deviceSummary(dv) {
  if (!dv || typeof dv !== "object") return {};
  const n = (x, m) => Math.max(0, Math.min(m, Number(x) || 0));
  return { cores: n(dv.cores, 512), memGb: n(dv.memGb, 1024), screen: String(dv.screen || "").slice(0, 20), extended: !!dv.extended,
    ua: String(dv.ua || "").slice(0, 160), ok: !!dv.ok, spec: String(dv.spec || "").slice(0, 10) };
}

const VIOLATION_KINDS = { tab: "Chuyển tab/ứng dụng", fullscreen: "Thoát toàn màn hình" };

// ---------- nhật ký người dùng ----------
// Sự kiện phát sinh trên máy người dùng: đăng nhập, mất mạng, rời toàn màn hình, sao chép, phím bị chặn, kiểm tra thiết bị…
const CLIENT_EVENTS = new Set(["login", "logout", "exam.offline", "exam.online", "exam.blur", "exam.copy", "exam.key", "exam.screens", "exam.check", "exam.devicecheck",
  "bank.edit", "bank.review", "bank.import", "bank.export", "exam.archive", "essay.phach", "exam.open", "exam.close", "essay.grade", "page.error"]);

async function writeLog(req, c, type, data, ok) {
  const h = (req.rawRequest && req.rawRequest.headers) || {};
  const ip = String(h["x-forwarded-for"] || (req.rawRequest && req.rawRequest.ip) || "").split(",")[0].trim();
  const examId = data && data.examId ? String(data.examId) : null;
  await db.collection("auditLogs").add({
    at: FieldValue.serverTimestamp(), type, ok,
    uid: c ? c.uid : (req.auth ? req.auth.uid : ""), name: c ? c.name || "" : "", role: c ? c.role || "" : "", username: c ? c.username || "" : "",
    schoolId: (data && data.schoolId) || (c ? c.schoolId || "" : ""), provinceId: c ? c.provinceId || "" : "", className: c ? c.className || "" : "",
    examId, data: data || {}, ip, ua: String(h["user-agent"] || "").slice(0, 200)
  });
}

// Bọc chức năng máy chủ: ghi nhật ký mọi lần gọi (thành công hay bị từ chối). Dữ liệu ghi lấy từ req.__log (không ghi mật khẩu).
function logged(type, fn, pick) {
  return onCall(async req => {
    try {
      const r = await fn(req);
      const data = req.__log || (pick ? pick(req.data || {}, r) : {});
      await writeLog(req, req.__caller, type, data, true).catch(e => console.error("log", e));
      return r;
    } catch (e) {
      await writeLog(req, req.__caller, type, { ...(req.__log || (pick ? pick(req.data || {}, null) : {})), error: String(e.message || e).slice(0, 300) }, false).catch(() => null);
      throw e;
    }
  });
}

// ---------- phân quyền biên soạn, duyệt câu hỏi (Công văn 8709, Phụ lục IV mục 2) ----------
// data: { uid, role: "" | "editor" | "reviewer", subjects: ["toan", ...] | ["*"] }
// Quản trị giao cho mọi tài khoản cán bộ; Sở giao cho hiệu trưởng, giáo viên trong tỉnh; Hiệu trưởng giao cho giáo viên của trường.
const BANK_SUBJECTS = ["toan", "van", "anh", "li", "hoa", "sinh", "su", "dia", "ktpl", "tin", "cn",
  "toan-cs", "van-cs", "anh-cs", "khtn", "lsdl", "gdcd", "tin-cs", "cn-cs"];

// ---------- làm phách, chấm tự luận theo số phách (Công văn 8709, Phụ lục IV mục 4) ----------
// essayBlind/{examId}__{phách}: bài làm không có thông tin học sinh (giáo viên chấm đọc bản này).
// essayExams/{id}/private/phach: { map: { phách: mã bài làm } } – chỉ hiệu trưởng, người ra đề, Quản trị đọc (ghép phách).
async function essayExamFor(c, examId, manage) {
  const s = await db.doc(`essayExams/${examId}`).get();
  if (!s.exists) fail("not-found", "Không tìm thấy đề.");
  const e = { id: s.id, ...s.data() };
  const sameSchool = c.schoolId && (e.schoolId === c.schoolId || e.schoolId === "*");
  const isMgr = c.role === "admin" || (c.role === "principal" && sameSchool) || e.createdBy === c.uid;
  if (manage && !isMgr) fail("permission-denied", "Chỉ hiệu trưởng, người ra đề hoặc Quản trị làm phách, ghép phách.");
  if (!manage && !(isMgr || (["principal", "teacher"].includes(c.role) && sameSchool))) fail("permission-denied", "Không có quyền chấm đề này.");
  return e;
}

// Xóa dữ liệu học tập khi xóa tài khoản. Bài thi do trường tổ chức (examSessions, examResults, essaySubs) giữ theo thời hạn riêng.
async function purgeLearning(uid) {
  for (const coll of ["progress", "attempts", "papers", "joinRequests"]) {
    for (;;) {
      const s = await db.collection(coll).where("uid", "==", uid).limit(400).get();
      if (!s.size) break;
      const b = db.batch(); s.docs.forEach(d => b.delete(d.ref)); await b.commit();
    }
  }
}

module.exports = { purgeLearning, FLOW, resultRef, SCORE_KEYS, onCall, HttpsError, setGlobalOptions, initializeApp, getFirestore, FieldValue, Timestamp, getAuth, gradeExam, Q, CA, EX, BANK, db, authAdmin, USER_DOMAIN, DEFAULT_SCHOOL_QUOTA, DEFAULT_PASSWORD, ROLES, STAFF, fail, caller, toEmail, randomPassword, canManage, provinceAllocated, classUsage, validateNew, target, examWithPrivate, papersOf, ms, ts, sessionView, toWrite, finish, canProctor, bankPapers, canGrade, roomCode, paperForClient, deviceSummary, VIOLATION_KINDS, CLIENT_EVENTS, writeLog, logged, BANK_SUBJECTS, essayExamFor };
