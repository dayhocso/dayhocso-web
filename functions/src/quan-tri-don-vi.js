// Hàm máy chủ khối quan-tri-don-vi: upsertProvince, upsertSchool, deleteSchool, setClassQuotas
const { FieldValue, Q, db, authAdmin, DEFAULT_SCHOOL_QUOTA, fail, caller, provinceAllocated, classUsage, logged, purgeLearning } = require("../shared.js");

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
    await purgeLearning(u.id);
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
