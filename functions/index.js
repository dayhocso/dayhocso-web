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
const EX = require("./exam-core.js");
const BANK = require("./bank.js");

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

// ---------- tài khoản ----------
exports.createUsers = logged("user.create", async req => {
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
}, (d, r) => ({ count: (d.users || []).length, created: r ? r.results.filter(x => x.ok).map(x => x.username).slice(0, 200) : [], failed: r ? r.results.filter(x => !x.ok).length : null }));

async function target(uid) {
  const snap = await db.doc(`users/${uid}`).get();
  if (!snap.exists) fail("not-found", "Không tìm thấy tài khoản.");
  return { uid, ...snap.data() };
}

exports.resetPassword = logged("user.resetPassword", async req => {
  const c = await caller(req);
  const t = await target(req.data?.uid);
  if (!canManage(c, t, "reset")) fail("permission-denied", "Không có quyền đặt lại mật khẩu tài khoản này.");
  const password = randomPassword();
  await authAdmin.updateUser(t.uid, { password });
  await db.doc(`users/${t.uid}`).update({ mustChangePassword: true });
  return { username: t.username, password };
}, d => ({ target: d.uid }));

exports.setUserDisabled = logged("user.disable", async req => {
  const c = await caller(req);
  const t = await target(req.data?.uid);
  if (!canManage(c, t, "disable") || t.uid === c.uid) fail("permission-denied", "Không có quyền khóa/mở tài khoản này.");
  const disabled = Boolean(req.data?.disabled);
  await authAdmin.updateUser(t.uid, { disabled });
  await db.doc(`users/${t.uid}`).update({ disabled });
  return { ok: true };
}, d => ({ target: d.uid, disabled: !!d.disabled }));

exports.deleteUser = logged("user.delete", async req => {
  const c = await caller(req);
  const t = await target(req.data?.uid);
  if (!canManage(c, t, "delete") || t.uid === c.uid) fail("permission-denied", "Không có quyền xóa tài khoản này.");
  await authAdmin.deleteUser(t.uid).catch(() => null);
  await db.doc(`users/${t.uid}`).delete();
  if (t.schoolId) await db.doc(`schools/${t.schoolId}`).update({ used: FieldValue.increment(-1) }).catch(() => null);
  return { ok: true };
}, d => ({ target: d.uid }));

// Đổi vai trò tài khoản (chỉ Quản trị hệ thống). Gắn lại đơn vị theo vai trò mới, cập nhật số tài khoản đã dùng của trường,
// kiểm tra hạn mức trường và lớp; bỏ quyền ngân hàng câu hỏi, quyền tạo kì thi nếu vai trò mới không còn dùng được.
//   data = { uid, role, provinceId, schoolId, className }
exports.setUserRole = logged("user.role", async req => {
  const c = await caller(req);
  if (c.role !== "admin") fail("permission-denied", "Chỉ Quản trị hệ thống được đổi vai trò tài khoản.");
  const t = await target(req.data?.uid);
  if (t.uid === c.uid) fail("permission-denied", "Không tự đổi vai trò của chính mình.");
  const role = req.data?.role;
  const n = { role, name: t.name || "x", provinceId: "", schoolId: "", className: "" };
  if (role !== "admin") n.provinceId = String(req.data?.provinceId || "");
  if (["principal", "teacher", "student"].includes(role)) n.schoolId = String(req.data?.schoolId || "");
  if (Q.CLASS_ROLES.includes(role)) n.className = String(req.data?.className || "").trim().replace(/\s+/g, " ");
  const err = validateNew({ ...n, username: "a@b.c" });
  if (err) fail("invalid-argument", err);

  const sameSchool = n.schoolId === (t.schoolId || "");
  const sameSlot = sameSchool && n.className === (t.className || "") && Q.CLASS_ROLES.includes(role) === Q.CLASS_ROLES.includes(t.role);
  if (n.schoolId) {
    const classUsed = sameSlot ? {} : await classUsage(n.schoolId);
    if (!sameSlot && sameSchool && Q.CLASS_ROLES.includes(t.role) && t.className) classUsed[t.className] = Math.max(0, (classUsed[t.className] || 0) - 1);
    await db.runTransaction(async tx => {
      const ref = db.doc(`schools/${n.schoolId}`);
      const s = await tx.get(ref);
      if (!s.exists) throw new HttpsError("not-found", "Không tìm thấy trường.");
      const d = s.data();
      if (d.provinceId !== n.provinceId) throw new HttpsError("invalid-argument", "Trường không thuộc Tỉnh/thành phố đã chọn.");
      if (!sameSlot) {
        const e = Q.classAdmit({ quotas: d.classQuota || {}, classUsed, rows: [n] })[0];
        if (e) throw new HttpsError("failed-precondition", e);
      }
      if (!sameSchool) {
        const quota = d.quota ?? DEFAULT_SCHOOL_QUOTA, used = d.used || 0;
        if (used + 1 > quota) throw new HttpsError("failed-precondition", `Vượt hạn mức của trường: đã dùng ${used}/${quota}.`);
        tx.update(ref, { used: used + 1 });
      }
    });
  }
  if (!sameSchool && t.schoolId) await db.doc(`schools/${t.schoolId}`).update({ used: FieldValue.increment(-1) }).catch(() => null);

  const upd = { role, provinceId: n.provinceId, schoolId: n.schoolId, className: n.className,
    roleChangedBy: c.uid, roleChangedAt: FieldValue.serverTimestamp() };
  if (role !== "teacher") upd.canCreateExam = false;
  if (!["admin", "province", "principal", "teacher"].includes(role) && t.bankRole) { upd.bankRole = ""; upd.bankSubjects = []; }
  if (role === "admin") upd.courseAccess = "all";
  await db.doc(`users/${t.uid}`).update(upd);
  return { ok: true, from: t.role, to: role };
}, (d, r) => ({ target: d.uid, from: r ? r.from : null, role: d.role, schoolId: d.schoolId || "", className: d.className || "" }));

// ---------- quyền xem khóa học ----------
// Cấp, thu hồi hoặc đặt lại quyền xem khóa học cho nhiều tài khoản cấp dưới.
//   data = { uids: [...], mode: "add" | "remove" | "set", courses: "all" | [mã khóa],
//            allIds: [mọi mã khóa] (để tách "Tất cả" khi thu hồi), cascade: true (thu hồi cả ở tài khoản cấp dưới của người nhận) }
exports.setCourseAccess = logged("user.courseAccess", async req => {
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
}, (d, r) => ({ mode: d.mode, courses: d.courses, count: (d.uids || []).length, cascade: !!d.cascade }));

// ---------- đơn vị và hạn mức ----------
exports.upsertProvince = logged("org.province", async req => {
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
}, d => ({ id: d.id, name: d.name, quota: d.quota }));

exports.upsertSchool = logged("org.school", async req => {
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
}, (d, r) => ({ id: d.id || (r && r.id) || "", name: d.name, quota: d.quota, provinceId: d.provinceId || "" }));

// Xóa trường. Quản trị xóa được mọi trường, kể cả trường còn tài khoản (withUsers: xóa luôn các tài khoản đó);
// Sở chỉ xóa được trường của tỉnh mình khi trường chưa có tài khoản. Hạn mức trường được trả lại cho Sở.
exports.deleteSchool = logged("org.deleteSchool", async req => {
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
}, (d, r) => ({ id: d.id, withUsers: !!d.withUsers, deletedUsers: r ? r.deletedUsers : null }));

// Hiệu trưởng (hoặc Sở, Quản trị) chia hạn mức của trường cho các lớp.
// data: { schoolId, quotas: { "12A1": 45, ... } } – thay toàn bộ bảng; lớp không có trong bảng thì không còn hạn mức riêng.
exports.setClassQuotas = logged("org.classQuota", async req => {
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
}, d => ({ schoolId: d.schoolId, quotas: d.quotas }));

// ---------- kì thi (Công văn 8709/BGDĐT-QLCL, Phụ lục IV) ----------
async function examWithPrivate(examId) {
  const [e, p] = await Promise.all([db.doc(`exams/${examId}`).get(), db.doc(`exams/${examId}/private/data`).get()]);
  if (!e.exists || !p.exists) fail("not-found", "Không tìm thấy kì thi.");
  return { exam: { id: examId, ...e.data() }, priv: p.data() };
}

const papersOf = (exam, priv, uid) => EX.paperFor(priv, uid, { shuffleOptions: exam.shuffleOptions !== false });
const ms = t => (t && t.toMillis ? t.toMillis() : Number(t) || 0);
const ts = n => Timestamp.fromMillis(n);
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
  await sessionRef.update({ status: reason === "locked" ? "locked" : "submitted", earned: r.earned, max: r.max, rawScore10: r.pending ? null : r.score10, penaltyPct: pen, score10,
    pending: r.pending, autoEarned: r.earned, detail: r.detail, submittedAt: FieldValue.serverTimestamp(), endReason: reason });
  // Lưu bài làm theo phương án gốc để phân tích câu hỏi, đáp án nhiễu.
  await db.collection("attempts").doc(`exam__${exam.id}__${s.uid}`).set({
    uid: s.uid, name: s.name, className: s.className, schoolId: exam.schoolId, provinceId: exam.provinceId || "", kind: "exam", examId: exam.id,
    subject: exam.subject, title: exam.name, earned: r.earned, max: r.max, score10, pending: r.pending, autoEarned: r.earned, detail: r.detail,
    parts: parts.map(p => ({ dang: p.dang, label: p.label || "", points: p.points || 0, pointsPerQuestion: p.pointsPerQuestion || 1, ids: p.items.map(q => q.id) })),
    responses: JSON.stringify(EX.toOriginal(parts, responses)), timing, maDe: s.maDe || "", violations: s.violations || 0, penaltyPct: pen,
    durationSec: s.startedAt ? Math.round((Date.now() - ms(s.startedAt)) / 1000) : 0,
    submittedAt: FieldValue.serverTimestamp(), hideAnswers: true
  });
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
  const used = new Set();
  const matrix = Array.isArray(d.matrix) && d.matrix.length ? d.matrix.slice(0, 200).map(r => ({
    dang: String(r.dang || ""), chu_de: String(r.chu_de || ""), muc_do: String(r.muc_do || ""), phan: String(r.phan || ""), count: Number(r.count) || 0 })) : null;
  let partCfg = Object.fromEntries(bp.parts.map(p => [p.dang, p]));
  // Kiểm tra định kì THCS (Công văn 7991): phạm vi chủ đề, lớp; có/không phần trả lời ngắn; ma trận mặc định 4–3–3.
  let scope = null, rows = matrix;
  if (bp.cv === "7991") {
    const useShort = d.useShort === undefined ? !!bp.useShort : !!d.useShort;
    const cv = BANK.cv7991(bp, useShort);
    partCfg = cv.partCfg;
    rows = (matrix || cv.rows).filter(r => useShort || r.dang !== "short_answer");
    scope = { topics: Array.isArray(d.topics) ? d.topics.map(String).slice(0, 100) : [], nhom: String(d.nhom || "") };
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
    hasEssay: papers[0].some(p => p.dang === "essay"), summary: BANK.paperSummary(papers[0]),
    rooms, proctorUids: [...new Set(rooms.flatMap(r => r.proctors))], status: d.status === "draft" ? "draft" : "open",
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

// ---------- chấm phần tự luận của kì thi trên máy tính (đề THCS theo Công văn 7991) ----------
// Người chấm: Quản trị, người tạo kì thi, hiệu trưởng của trường, giám thị được phân công.
// Danh sách bài để chấm: câu tự luận (đề, hướng dẫn chấm, điểm tối đa) và bài làm của học sinh.
function canGrade(c, exam) {
  return canProctor(c, exam) || (c.role === "teacher" && c.schoolId === exam.schoolId && (exam.graders || []).includes(c.uid));
}

exports.examEssays = onCall(async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  if (!canGrade(c, exam)) fail("permission-denied", "Không có quyền chấm bài của kì thi này.");
  const snap = await db.collection("attempts").where("examId", "==", exam.id).get();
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
  const ref = db.doc(`attempts/exam__${exam.id}__${uid}`);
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
  await db.doc(`examSessions/${exam.id}__${uid}`).update({ earned, rawScore10: raw10, score10, pending: false, detail }).catch(() => null);
  req.__log = { examId: exam.id, schoolId: exam.schoolId, uid, score10 };
  return { score10, earned };
});

function roomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(require("crypto").randomBytes(6), b => chars[b % chars.length]).join("");
}

function paperForClient(exam, priv, uid) {
  return papersOf(exam, priv, uid).map(p => ({ ...p, items: p.items.map(EX.strip) }));
}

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
    await ref.update({ photoAt: FieldValue.serverTimestamp() });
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

function deviceSummary(dv) {
  if (!dv || typeof dv !== "object") return {};
  const n = (x, m) => Math.max(0, Math.min(m, Number(x) || 0));
  return { cores: n(dv.cores, 512), memGb: n(dv.memGb, 1024), screen: String(dv.screen || "").slice(0, 20), extended: !!dv.extended,
    ua: String(dv.ua || "").slice(0, 160), ok: !!dv.ok, spec: String(dv.spec || "").slice(0, 10) };
}

exports.submitExam = logged("exam.submit", async req => {
  const c = await caller(req);
  const { exam, priv } = await examWithPrivate(req.data?.examId);
  req.__log = { examId: exam.id, schoolId: exam.schoolId };
  const ref = db.doc(`examSessions/${exam.id}__${c.uid}`);
  const snap = await ref.get();
  if (!snap.exists) fail("not-found", "Chưa vào phòng thi.");
  const s = sessionView(snap.data());
  if (s.status !== "doing") {
    if (["submitted", "locked"].includes(s.status)) return { score10: s.score10, penaltyPct: s.penaltyPct || 0, already: true };
    fail("failed-precondition", s.status === "paused" ? "Bài thi đang tạm dừng." : "Bài thi đã kết thúc.");
  }
  const late = Date.now() > s.deadlineMs + EX.graceMs(exam);
  req.__log.late = late;
  if (!late && typeof req.data?.responses === "string") s.responses = req.data.responses.slice(0, 200000);
  if (!late && typeof req.data?.timing === "string") s.timing = req.data.timing.slice(0, 50000);
  await ref.update({ responses: s.responses || "{}", timing: s.timing || "{}" });
  return finish(ref, exam, priv, s, late ? "timeout" : "submitted");
});

const VIOLATION_KINDS = { tab: "Chuyển tab/ứng dụng", fullscreen: "Thoát toàn màn hình" };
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

// ---------- nhật ký người dùng ----------
// Sự kiện phát sinh trên máy người dùng: đăng nhập, mất mạng, rời toàn màn hình, sao chép, phím bị chặn, kiểm tra thiết bị…
const CLIENT_EVENTS = new Set(["login", "logout", "exam.offline", "exam.online", "exam.blur", "exam.copy", "exam.key", "exam.screens", "exam.check", "exam.devicecheck",
  "bank.edit", "bank.review", "bank.import", "bank.export", "exam.archive", "essay.phach", "exam.open", "exam.close", "essay.grade", "page.error"]);
exports.logEvent = onCall(async req => {
  const c = await caller(req);
  const type = String(req.data?.type || "");
  if (!CLIENT_EVENTS.has(type)) fail("invalid-argument", "Loại sự kiện không hợp lệ.");
  let data = req.data?.data || {};
  try { data = JSON.parse(JSON.stringify(data).slice(0, 4000)); } catch (e) { data = { raw: String(data).slice(0, 2000) }; }
  await writeLog(req, c, type, { ...data, source: "client" }, true);
  return { ok: true };
});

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
      const sets = bank.filter(x => x.dang === "essay_set");
      if (!sets.length) fail("not-found", "Chưa có đề Ngữ văn.");
      essay = sets[Math.floor(Math.random() * sets.length)];
    } else {
      const r = BANK.buildMock(bp, bank);
      parts = r.parts; short = r.short;
    }
  } else if (d.kind === "practice") {
    const n = Math.max(1, Math.min(40, Math.floor(Number(d.n) || 10)));
    parts = BANK.buildPractice(bank, Array.isArray(d.topics) ? d.topics.map(String).slice(0, 50) : [], n);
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

// ---------- phân quyền biên soạn, duyệt câu hỏi (Công văn 8709, Phụ lục IV mục 2) ----------
// data: { uid, role: "" | "editor" | "reviewer", subjects: ["toan", ...] | ["*"] }
// Quản trị giao cho mọi tài khoản cán bộ; Sở giao cho hiệu trưởng, giáo viên trong tỉnh; Hiệu trưởng giao cho giáo viên của trường.
const BANK_SUBJECTS = ["toan", "van", "anh", "li", "hoa", "sinh", "su", "dia", "ktpl", "tin", "cn",
  "toan-cs", "van-cs", "anh-cs", "khtn", "lsdl", "gdcd", "tin-cs", "cn-cs"];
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
  return { stats: BANK.bankStats(nhom ? bank.filter(q => q.nhom === nhom) : bank) };
});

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
  const students = sessions.docs.map(d => {
    const s = d.data();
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
