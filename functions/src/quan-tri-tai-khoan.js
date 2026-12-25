// Hàm máy chủ khối quan-tri-tai-khoan: createUsers, resetPassword, setUserDisabled, deleteUser, setUserRole, setCourseAccess
const { HttpsError, FieldValue, Q, CA, db, authAdmin, DEFAULT_SCHOOL_QUOTA, DEFAULT_PASSWORD, STAFF, fail, caller, toEmail, randomPassword, canManage, classUsage, validateNew, target, logged, purgeLearning } = require("../shared.js");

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
        canCreateExam: false, canReviewExam: false, disabled: false, mustChangePassword: true, courseAccess: r.courseAccess,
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
  await purgeLearning(t.uid);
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
  if (role !== "teacher") { upd.canCreateExam = false; upd.canReviewExam = false; }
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
