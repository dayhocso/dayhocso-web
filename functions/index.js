/* Chức năng máy chủ dayhocso.vn
 * - Tài khoản 4 cấp: Quản trị hệ thống → Quản lý cấp Sở → Hiệu trưởng → Giáo viên → Học sinh
 * - Hạn mức tài khoản theo cấp: Quản trị cấp cho Sở (tỉnh, mặc định 1000) → Sở chia cho trường → Hiệu trưởng chia cho lớp;
 *   tổng cấp cho cấp dưới không vượt hạn mức mình có (xem quota.js)
 * - Quyền xem khóa học (Ôn luyện): cấp trên cấp/thu hồi cho cấp dưới, chỉ trong các khóa mình có (xem course-access.js)
 * - Kì thi: vào thi bằng mã phòng, đề và đáp án giữ kín trên máy chủ, ghi vi phạm, coi thi */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { gradeExam } = require("./grading.js");
const Q = require("./quota.js");
const CA = require("./course-access.js");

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

// ---------- tài khoản ----------
exports.createUsers = onCall(async req => {
  const c = await caller(req);
  const list = Array.isArray(req.data?.users) ? req.data.users.slice(0, 500) : [];
  if (!list.length) fail("invalid-argument", "Danh sách trống.");

  const rows = list.map(raw => {
    const u = {
      username: String(raw.username || "").trim().toLowerCase(),
      name: String(raw.name || "").trim(),
      role: raw.role,
      provinceId: raw.provinceId || "",
      schoolId: raw.schoolId || "",
      className: String(raw.className || "").trim(),
      password: raw.password ? String(raw.password) : DEFAULT_PASSWORD
    };
    // Khóa học được xem: không gửi thì giống quyền người tạo; chỉ cấp được khóa người tạo đang có.
    const acc = CA.forNewUser(CA.accessOf(c), raw.courses);
    // Cấp dưới luôn bị gắn vào đơn vị của người cấp.
    if (c.role === "province") u.provinceId = c.provinceId;
    if (c.role === "principal") { u.provinceId = c.provinceId; u.schoolId = c.schoolId; }
    u.courseAccess = acc.next;
    let error = validateNew(u) || acc.error || "";
    if (!error && !canManage(c, u, "create")) error = "Không có quyền tạo tài khoản này.";
    return { ...u, error };
  });

  // Kiểm tra trường tồn tại, cùng tỉnh, và giữ chỗ hạn mức theo từng trường trong một giao dịch.
  const bySchool = {};
  rows.filter(r => !r.error && r.schoolId).forEach(r => { (bySchool[r.schoolId] = bySchool[r.schoolId] || []).push(r); });
  for (const [schoolId, group] of Object.entries(bySchool)) {
    try {
      const classUsed = await classUsage(schoolId);
      let classErr = [];
      await db.runTransaction(async tx => {
        const ref = db.doc(`schools/${schoolId}`);
        const s = await tx.get(ref);
        if (!s.exists) throw new Error("Không tìm thấy trường.");
        const d = s.data();
        if (group.some(r => r.provinceId !== d.provinceId)) throw new Error("Trường không thuộc Tỉnh/thành phố đã chọn.");
        // Hạn mức lớp do Hiệu trưởng chia: giáo viên, học sinh chỉ vào lớp còn suất.
        classErr = Q.classAdmit({ quotas: d.classQuota || {}, classUsed, rows: group });
        const ok = group.filter((r, i) => !classErr[i]);
        const quota = d.quota ?? DEFAULT_SCHOOL_QUOTA, used = d.used || 0;
        if (used + ok.length > quota) throw new Error(`Vượt hạn mức của trường: đã dùng ${used}/${quota}, cần thêm ${ok.length}.`);
        if (ok.length) tx.update(ref, { used: used + ok.length });
      });
      group.forEach((r, i) => { if (classErr[i]) r.error = classErr[i]; });
    } catch (e) {
      group.forEach(r => { r.error = e.message; });
    }
  }

  const results = [];
  const refund = {};
  for (const r of rows) {
    if (r.error) { results.push({ username: r.username, name: r.name, ok: false, error: r.error }); continue; }
    try {
      const rec = await authAdmin.createUser({ email: toEmail(r.username), password: r.password, displayName: r.name });
      await db.doc(`users/${rec.uid}`).set({
        username: r.username, name: r.name, role: r.role,
        provinceId: r.provinceId, schoolId: r.schoolId, className: r.className,
        canCreateExam: false, disabled: false, mustChangePassword: true, courseAccess: r.courseAccess,
        createdBy: c.uid, createdAt: FieldValue.serverTimestamp()
      });
      results.push({ username: r.username, name: r.name, role: r.role, className: r.className, password: r.password, ok: true });
    } catch (e) {
      if (r.schoolId) refund[r.schoolId] = (refund[r.schoolId] || 0) + 1;
      const msg = e.code === "auth/email-already-exists" ? "Tên đăng nhập/email đã tồn tại." : e.message;
      results.push({ username: r.username, name: r.name, ok: false, error: msg });
    }
  }
  for (const [schoolId, n] of Object.entries(refund)) {
    await db.doc(`schools/${schoolId}`).update({ used: FieldValue.increment(-n) });
  }
  return { results };
});

async function target(uid) {
  const snap = await db.doc(`users/${uid}`).get();
  if (!snap.exists) fail("not-found", "Không tìm thấy tài khoản.");
  return { uid, ...snap.data() };
}

exports.resetPassword = onCall(async req => {
  const c = await caller(req);
  const t = await target(req.data?.uid);
  if (!canManage(c, t, "reset")) fail("permission-denied", "Không có quyền đặt lại mật khẩu tài khoản này.");
  const password = randomPassword();
  await authAdmin.updateUser(t.uid, { password });
  await db.doc(`users/${t.uid}`).update({ mustChangePassword: true });
  return { username: t.username, password };
});

exports.setUserDisabled = onCall(async req => {
  const c = await caller(req);
  const t = await target(req.data?.uid);
  if (!canManage(c, t, "disable") || t.uid === c.uid) fail("permission-denied", "Không có quyền khóa/mở tài khoản này.");
  const disabled = Boolean(req.data?.disabled);
  await authAdmin.updateUser(t.uid, { disabled });
  await db.doc(`users/${t.uid}`).update({ disabled });
  return { ok: true };
});

exports.deleteUser = onCall(async req => {
  const c = await caller(req);
  const t = await target(req.data?.uid);
  if (!canManage(c, t, "delete") || t.uid === c.uid) fail("permission-denied", "Không có quyền xóa tài khoản này.");
  await authAdmin.deleteUser(t.uid).catch(() => null);
  await db.doc(`users/${t.uid}`).delete();
  if (t.schoolId) await db.doc(`schools/${t.schoolId}`).update({ used: FieldValue.increment(-1) }).catch(() => null);
  return { ok: true };
});

// ---------- quyền xem khóa học ----------
// Cấp, thu hồi hoặc đặt lại quyền xem khóa học cho nhiều tài khoản cấp dưới.
//   data = { uids: [...], mode: "add" | "remove" | "set", courses: "all" | [mã khóa],
//            allIds: [mọi mã khóa] (để tách "Tất cả" khi thu hồi), cascade: true (thu hồi cả ở tài khoản cấp dưới của người nhận) }
exports.setCourseAccess = onCall(async req => {
  const c = await caller(req);
  if (!STAFF.includes(c.role)) fail("permission-denied", "Không có quyền cấp khóa học.");
  const d = req.data || {};
  const uids = Array.isArray(d.uids) ? [...new Set(d.uids.map(String))].slice(0, 500) : [];
  if (!uids.length) fail("invalid-argument", "Chưa chọn tài khoản.");
  if (!["add", "remove", "set"].includes(d.mode)) fail("invalid-argument", "Thao tác không hợp lệ.");
  const want = CA.normalize(d.courses);
  if (want === null) fail("invalid-argument", "Danh sách khóa học không hợp lệ.");
  const allIds = CA.normalize(Array.isArray(d.allIds) ? d.allIds : []) || [];
  const mine = CA.accessOf(c);

  const targets = [];
  for (let i = 0; i < uids.length; i += 100) {
    const snaps = await db.getAll(...uids.slice(i, i + 100).map(u => db.doc(`users/${u}`)));
    snaps.forEach(sn => { if (sn.exists) targets.push({ uid: sn.id, ...sn.data() }); });
  }
  // Thu hồi lan xuống: Sở → mọi tài khoản của tỉnh; Hiệu trưởng → giáo viên, học sinh của trường; Giáo viên → học sinh lớp.
  if (d.mode === "remove" && d.cascade) {
    const seen = new Set(targets.map(t => t.uid));
    for (const t of targets.slice()) {
      let q = null;
      if (t.role === "province") q = db.collection("users").where("provinceId", "==", t.provinceId);
      else if (t.role === "principal") q = db.collection("users").where("schoolId", "==", t.schoolId);
      else if (t.role === "teacher") q = db.collection("users").where("schoolId", "==", t.schoolId).where("className", "==", t.className);
      if (!q) continue;
      const snap = await q.get();
      snap.forEach(sn => {
        const u = { uid: sn.id, ...sn.data() };
        const below = { province: ["principal", "teacher", "student"], principal: ["teacher", "student"], teacher: ["student"] }[t.role];
        if (!seen.has(u.uid) && below.includes(u.role)) { seen.add(u.uid); targets.push({ ...u, cascaded: true }); }
      });
    }
  }

  const results = [];
  const writes = [];
  for (const t of targets) {
    if (!CA.canGrant(c, t)) { if (!t.cascaded) results.push({ uid: t.uid, name: t.name, ok: false, error: t.role === "admin" ? "Quản trị luôn xem được mọi khóa học." : "Không có quyền với tài khoản này." }); continue; }
    const r = CA.nextAccess({ mine, cur: CA.accessOf(t), mode: d.mode, want, allIds });
    if (r.error) { results.push({ uid: t.uid, name: t.name, ok: false, error: r.error }); continue; }
    writes.push([t.uid, r.next]);
    results.push({ uid: t.uid, name: t.name, ok: true, cascaded: !!t.cascaded, courseAccess: r.next });
  }
  for (let i = 0; i < writes.length; i += 400) {
    const b = db.batch();
    writes.slice(i, i + 400).forEach(([uid, next]) => b.update(db.doc(`users/${uid}`), { courseAccess: next, courseAccessBy: c.uid, courseAccessAt: FieldValue.serverTimestamp() }));
    await b.commit();
  }
  return { results };
});

// ---------- đơn vị và hạn mức ----------
exports.upsertProvince = onCall(async req => {
  const c = await caller(req);
  if (c.role !== "admin") fail("permission-denied", "Chỉ Quản trị hệ thống đặt hạn mức tỉnh.");
  const { id, name } = req.data || {};
  const quota = Math.max(0, Math.floor(Number(req.data?.quota) || 0));
  if (!id || !name) fail("invalid-argument", "Thiếu mã hoặc tên tỉnh.");
  const ref = db.doc(`provinces/${id}`);
  // Đã chia = tổng hạn mức các trường của tỉnh (đếm trực tiếp, kể cả trường tạo trước khi tỉnh có hạn mức).
  const allocated = await provinceAllocated(id);
  // Để trống (0) = về mặc định 1000.
  if (Q.provinceQuotaOf(quota) < allocated) fail("failed-precondition", `Hạn mức của Sở không được nhỏ hơn tổng đã chia cho các trường (${allocated}).`);
  await ref.set({ name, quota, allocated }, { merge: true });
  return { ok: true };
});

exports.upsertSchool = onCall(async req => {
  const c = await caller(req);
  if (!["admin", "province"].includes(c.role)) fail("permission-denied", "Chỉ Quản trị hệ thống hoặc cấp Sở quản lý trường.");
  const d = req.data || {};
  const provinceId = c.role === "province" ? c.provinceId : d.provinceId;
  const name = String(d.name || "").trim();
  if (!provinceId || !name) fail("invalid-argument", "Thiếu Tỉnh/thành phố hoặc tên trường.");
  const quota = d.quota === undefined || d.quota === "" ? DEFAULT_SCHOOL_QUOTA : Math.max(0, Math.floor(Number(d.quota)));

  const classUsed = d.id ? await classUsage(d.id) : {};
  return db.runTransaction(async tx => {
    const ref = d.id ? db.doc(`schools/${d.id}`) : db.collection("schools").doc();
    const old = d.id ? await tx.get(ref) : null;
    if (d.id && !old.exists) fail("not-found", "Không tìm thấy trường.");
    if (old && c.role === "province" && old.data().provinceId !== c.provinceId) fail("permission-denied", "Trường không thuộc tỉnh của bạn.");
    if (old && old.data().provinceId !== provinceId) fail("failed-precondition", "Không đổi được tỉnh/thành của trường đã có.");
    const used = old ? (old.data().used || 0) : 0;
    const e1 = Q.schoolQuotaCheck({ newQuota: quota, used, quotas: old ? old.data().classQuota || {} : {}, classUsed });
    if (e1) fail("failed-precondition", e1);
    const oldQuota = old ? (old.data().quota ?? DEFAULT_SCHOOL_QUOTA) : 0;
    const pref = db.doc(`provinces/${provinceId}`);
    const p = await tx.get(pref);
    const allocated = await provinceAllocated(provinceId, tx);
    // Tổng hạn mức các trường không vượt hạn mức Quản trị cấp cho Sở.
    const e2 = Q.provinceCheck({ provQuota: p.exists ? p.data().quota || 0 : 0, allocated, oldQuota, newQuota: quota });
    if (e2) fail("failed-precondition", e2);
    tx.set(pref, { allocated: allocated - oldQuota + quota }, { merge: true });
    tx.set(ref, { name, provinceId, quota, used, code: String(d.code || "").trim().toLowerCase(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { id: ref.id };
  });
});

// Xóa trường. Quản trị xóa được mọi trường, kể cả trường còn tài khoản (withUsers: xóa luôn các tài khoản đó);
// Sở chỉ xóa được trường của tỉnh mình khi trường chưa có tài khoản. Hạn mức trường được trả lại cho Sở.
exports.deleteSchool = onCall(async req => {
  const c = await caller(req);
  const id = String(req.data?.id || "");
  const ref = db.doc(`schools/${id}`);
  const s = id ? await ref.get() : null;
  if (!s || !s.exists) fail("not-found", "Không tìm thấy trường.");
  const d = s.data();
  if (!(c.role === "admin" || (c.role === "province" && d.provinceId === c.provinceId))) fail("permission-denied", "Chỉ Quản trị hệ thống hoặc Sở quản lý trường được xóa trường.");
  const us = await db.collection("users").where("schoolId", "==", id).get();
  if (us.size && !(c.role === "admin" && req.data?.withUsers)) {
    fail("failed-precondition", c.role === "admin"
      ? `Trường còn ${us.size} tài khoản. Chọn xóa cả các tài khoản này nếu muốn xóa trường.`
      : `Trường còn ${us.size} tài khoản; chỉ Quản trị hệ thống xóa được trường còn tài khoản.`);
  }
  if (us.docs.some(x => x.id === c.uid)) fail("failed-precondition", "Không xóa được trường chứa tài khoản đang đăng nhập.");
  let deleted = 0;
  for (const u of us.docs) {
    await authAdmin.deleteUser(u.id).catch(() => null);
    await u.ref.delete();
    deleted++;
  }
  await ref.delete();
  return { ok: true, deletedUsers: deleted };
});

// Hiệu trưởng (hoặc Sở, Quản trị) chia hạn mức của trường cho các lớp.
// data: { schoolId, quotas: { "12A1": 45, ... } } – thay toàn bộ bảng; lớp không có trong bảng thì không còn hạn mức riêng.
exports.setClassQuotas = onCall(async req => {
  const c = await caller(req);
  const schoolId = String(req.data?.schoolId || "");
  if (!schoolId) fail("invalid-argument", "Thiếu trường.");
  const quotas = Q.normalizeQuotas(req.data?.quotas);
  const classUsed = await classUsage(schoolId);
  return db.runTransaction(async tx => {
    const ref = db.doc(`schools/${schoolId}`);
    const s = await tx.get(ref);
    if (!s.exists) fail("not-found", "Không tìm thấy trường.");
    const d = s.data();
    const allowed = c.role === "admin" || (c.role === "province" && d.provinceId === c.provinceId) || (c.role === "principal" && c.schoolId === schoolId);
    if (!allowed) fail("permission-denied", "Chỉ Hiệu trưởng của trường (hoặc Sở, Quản trị) chia hạn mức cho lớp.");
    const err = Q.classQuotaCheck({ schoolQuota: d.quota ?? DEFAULT_SCHOOL_QUOTA, schoolUsed: d.used || 0, quotas, classUsed });
    if (err) fail("failed-precondition", err);
    tx.update(ref, { classQuota: quotas, classQuotaAt: FieldValue.serverTimestamp(), classQuotaBy: c.uid });
    return { ok: true, classUsed };
  });
});

// ---------- kì thi ----------
async function examWithPrivate(examId) {
  const [e, p] = await Promise.all([db.doc(`exams/${examId}`).get(), db.doc(`exams/${examId}/private/data`).get()]);
  if (!e.exists || !p.exists) fail("not-found", "Không tìm thấy kì thi.");
  return { exam: { id: examId, ...e.data() }, priv: p.data() };
}

// Bỏ đáp án và lời giải trước khi gửi đề cho học sinh.
function strip(q) {
  const { dap_an, loi_giai, sai_so, ...rest } = q;
  if (rest.y) rest.y = rest.y.map(({ nd }) => ({ nd }));
  return rest;
}

function shuffled(arr, seed) {
  const a = arr.slice();
  let x = 0;
  for (const ch of seed) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  for (let i = a.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) >>> 0;
    const j = x % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Đề của từng học sinh: cùng bộ câu, đảo thứ tự câu trong mỗi phần.
function partsFor(priv, uid) {
  return priv.parts.map((p, k) => ({ ...p, items: shuffled(p.items, uid + k) }));
}

function penaltyPct(v) { return v >= 2 ? Math.min(100, (v - 1) * 10) : 0; }

async function finish(sessionRef, exam, priv, s, reason) {
  const parts = partsFor(priv, s.uid);
  const responses = s.responses ? JSON.parse(s.responses) : {};
  const r = gradeExam(parts, responses);
  const pen = penaltyPct(s.violations || 0);
  const score10 = Math.round(r.score10 * (100 - pen)) / 100;
  await sessionRef.update({ status: reason === "locked" ? "locked" : "submitted", earned: r.earned, max: r.max, rawScore10: r.score10, penaltyPct: pen, score10, detail: r.detail, submittedAt: FieldValue.serverTimestamp(), endReason: reason });
  await db.collection("attempts").doc(`exam__${exam.id}__${s.uid}`).set({
    uid: s.uid, name: s.name, className: s.className, schoolId: exam.schoolId, kind: "exam", examId: exam.id,
    subject: exam.subject, title: exam.name, earned: r.earned, max: r.max, score10, pending: false, detail: r.detail,
    parts: parts.map(p => ({ dang: p.dang, label: p.label || "", points: p.points || 0, pointsPerQuestion: p.pointsPerQuestion || 1, ids: p.items.map(q => q.id) })),
    responses: s.responses || "{}", violations: s.violations || 0, penaltyPct: pen,
    durationSec: s.startedAt ? Math.round((Date.now() - s.startedAt.toMillis()) / 1000) : 0,
    submittedAt: FieldValue.serverTimestamp(), hideAnswers: true
  });
  return { score10, penaltyPct: pen };
}

exports.joinExam = onCall(async req => {
  const c = await caller(req);
  if (c.role !== "student") fail("permission-denied", "Chỉ học sinh tham gia kì thi.");
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  const now = Date.now();
  if (exam.schoolId !== c.schoolId || !(exam.classes || []).includes(c.className)) fail("permission-denied", "Em không thuộc danh sách dự thi.");
  if (exam.status !== "open" || now < exam.start.toMillis() || now > exam.end.toMillis()) fail("failed-precondition", "Kì thi chưa mở hoặc đã kết thúc.");
  const code = String(req.data?.code || "").trim().toUpperCase();
  const roomId = Object.keys(priv.codes || {}).find(k => String(priv.codes[k]).toUpperCase() === code);
  if (!roomId) fail("permission-denied", "Mã phòng thi không đúng.");

  const ref = db.doc(`examSessions/${exam.id}__${c.uid}`);
  let s = await ref.get();
  if (s.exists && s.data().status !== "doing") fail("failed-precondition", "Em đã nộp bài kì thi này.");
  if (!s.exists) {
    await ref.set({
      examId: exam.id, schoolId: exam.schoolId, uid: c.uid, name: c.name, username: c.username, className: c.className,
      roomId, status: "doing", startedAt: FieldValue.serverTimestamp(),
      deadline: Timestamp.fromMillis(Math.min(now + exam.durationMin * 60000, exam.end.toMillis() + 0)),
      violations: 0, responses: "{}"
    });
    s = await ref.get();
  }
  const parts = partsFor(priv, c.uid).map(p => ({ ...p, items: p.items.map(strip) }));
  return { parts, deadline: s.data().deadline.toMillis(), violations: s.data().violations, responses: s.data().responses };
});

exports.submitExam = onCall(async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  const ref = db.doc(`examSessions/${exam.id}__${c.uid}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Chưa vào phòng thi.");
  const s = snap.data();
  if (s.status !== "doing") fail("failed-precondition", "Bài đã được nộp.");
  // Cho phép trễ 2 phút do mạng; quá hạn thì chấm bài đã lưu.
  const late = Date.now() > s.deadline.toMillis() + 120000;
  if (!late && typeof req.data?.responses === "string") s.responses = req.data.responses.slice(0, 200000);
  await ref.update({ responses: s.responses || "{}" });
  return finish(ref, exam, priv, s, late ? "timeout" : "submitted");
});

exports.reportViolation = onCall(async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  const ref = db.doc(`examSessions/${exam.id}__${c.uid}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().status !== "doing") return { locked: snap.exists && snap.data().status === "locked" };
  const violations = (snap.data().violations || 0) + 1;
  await ref.update({ violations, lastViolationAt: FieldValue.serverTimestamp() });
  if (violations >= 5) {
    const s = { ...snap.data(), violations };
    if (typeof req.data?.responses === "string") s.responses = req.data.responses.slice(0, 200000);
    const r = await finish(ref, exam, priv, s, "locked");
    return { violations, penaltyPct: r.penaltyPct, locked: true };
  }
  return { violations, penaltyPct: penaltyPct(violations), locked: false };
});

exports.proctorAction = onCall(async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  const isProctor = (exam.rooms || []).some(r => (r.proctors || []).includes(c.uid));
  const allowed = c.role === "admin" || (c.role === "principal" && c.schoolId === exam.schoolId) || exam.createdBy === c.uid || isProctor;
  if (!allowed) fail("permission-denied", "Không có quyền coi thi kì thi này.");
  const ref = db.doc(`examSessions/${exam.id}__${req.data?.uid}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Thí sinh chưa vào phòng thi.");
  const s = snap.data();
  const action = req.data?.action;
  if (action === "extend") {
    const minutes = Math.max(1, Math.min(60, Number(req.data?.minutes) || 5));
    await ref.update({ deadline: Timestamp.fromMillis(s.deadline.toMillis() + minutes * 60000), extraMin: (s.extraMin || 0) + minutes });
    return { ok: true };
  }
  if (action === "reset") {
    await ref.delete();
    await db.doc(`attempts/exam__${exam.id}__${s.uid}`).delete().catch(() => null);
    return { ok: true };
  }
  if (action === "collect") {
    if (s.status !== "doing") return { ok: true };
    return finish(ref, exam, priv, s, "collected");
  }
  fail("invalid-argument", "Thao tác không hợp lệ.");
});
