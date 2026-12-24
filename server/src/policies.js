// Phân quyền đọc/ghi tài liệu từ trình duyệt – chuyển nguyên từ firebase/firestore.rules (bản 12/2026).
// Mỗi khối dưới đây ứng với một "match" trong tệp quy tắc; giữ cùng thứ tự để dễ đối chiếu khi sửa một trong hai.
// Hàm máy chủ (functions/) không đi qua các quy tắc này, giống Cloud Functions.
// Quy ước an toàn: trường thiếu hoặc so sánh với undefined luôn là "sai" (Firestore coi là lỗi → từ chối).
"use strict";
const V = require("./values.js");

const OWNER_EMAIL = "dayhocso.vn@gmail.com";
const isStr = v => typeof v === "string";
const isList = v => Array.isArray(v);
const def = v => v !== undefined && v !== null;
const eq = (a, b) => def(a) && def(b) && (a instanceof V.Timestamp || b instanceof V.Timestamp ? V.deepEqual(a, b) : (typeof a === "object" ? V.deepEqual(a, b) : a === b));
const inList = (v, list) => def(v) && list.some(x => eq(v, x));
const size = v => (isStr(v) || isList(v) ? v.length : -1);
const get = (o, k, dflt) => (o && def(o[k]) ? o[k] : dflt);
// Các khóa (cấp 1) khác nhau giữa hai bản – như diff().affectedKeys()
function changedKeys(before, after) {
  const ks = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...ks].filter(k => !(k in (before || {}) && k in (after || {}) && V.deepEqual(before[k], after[k])));
}
const hasOnly = (keys, allowed) => keys.every(k => allowed.includes(k));
const ms = t => (t instanceof V.Timestamp ? t.toMillis() : NaN);

const SUBJECTS = ["toan", "van", "anh", "li", "hoa", "sinh", "su", "dia", "ktpl", "tin", "cn",
  "toan-cs", "van-cs", "anh-cs", "khtn", "lsdl", "gdcd", "tin-cs", "cn-cs"];

// ctx: { uid, email, now: Timestamp, getDoc(path) → Promise<data|null> }; me() nạp hồ sơ users/{uid} một lần.
function makeCtx(user, getDoc, now = V.Timestamp.now()) {
  const ctx = { uid: user ? user.uid : null, email: user ? user.email : null, now, getDoc, _me: undefined };
  ctx.signedIn = () => !!ctx.uid;
  ctx.me = async () => {
    if (!ctx.uid) return null;
    if (ctx._me === undefined) ctx._me = await getDoc("users/" + ctx.uid);
    return ctx._me;
  };
  ctx.hasProfile = async () => ctx.signedIn() && !!(await ctx.me());
  ctx.role = async () => { const m = await ctx.me(); return m ? m.role : undefined; };
  ctx.is = async r => (await ctx.hasProfile()) && (await ctx.role()) === r;
  ctx.isAdmin = () => ctx.is("admin");
  ctx.isProvince = () => ctx.is("province");
  ctx.isPrincipal = () => ctx.is("principal");
  ctx.isTeacher = () => ctx.is("teacher");
  ctx.isSchoolStaff = async () => (await ctx.hasProfile()) && ["principal", "teacher"].includes(await ctx.role());
  ctx.isOwnerEmail = () => ctx.signedIn() && ctx.email === OWNER_EMAIL;
  ctx.inScope = async d => {
    if (await ctx.isAdmin()) return true;
    const m = await ctx.me();
    if ((await ctx.isProvince()) && eq(d && d.provinceId, m.provinceId)) return true;
    if ((await ctx.isSchoolStaff()) && eq(d && d.schoolId, m.schoolId)) return true;
    return false;
  };
  return ctx;
}

function match(path) {
  const s = String(path).split("/").filter(Boolean);
  const c = s[0];
  if (s.length === 2) return { c, id: s[1] };
  if (s.length === 4) return { c: c + "/" + s[2], parentId: s[1], id: s[3] };
  return { c: "?" };
}

// ---------- ĐỌC ----------
async function canRead(ctx, path, d /* dữ liệu hiện có hoặc null */) {
  const { c, id, parentId } = match(path);
  const R = d || {};
  const me = await ctx.me();
  switch (c) {
    case "users":
      return ctx.signedIn() && (ctx.uid === id || await ctx.isAdmin()
        || ((await ctx.isProvince()) && eq(R.provinceId, me.provinceId) && inList(R.role, ["principal", "teacher", "student"]))
        || ((await ctx.isPrincipal()) && eq(R.schoolId, me.schoolId) && inList(R.role, ["teacher", "student"]))
        || ((await ctx.isTeacher()) && eq(R.schoolId, me.schoolId) && R.role === "student"));
    case "provinces": case "schools": return ctx.hasProfile();
    case "progress": return ctx.signedIn() && (eq(R.uid, ctx.uid) || await ctx.inScope(R));
    case "lessons": return (await ctx.hasProfile()) && (R.status === "published" || await ctx.isAdmin());
    case "courseGroups": case "courses": case "topics": return ctx.hasProfile();
    case "questions": {
      const reviewer = await isReviewer(ctx, R.mon);
      return (await ctx.isAdmin()) || ((await ctx.hasProfile()) && eq(R.createdBy, ctx.uid)) || reviewer;
    }
    case "attempts": return ctx.signedIn() && (eq(R.uid, ctx.uid) || await ctx.inScope(R));
    case "essayExams":
      return (await ctx.isAdmin())
        || ((await ctx.isSchoolStaff()) && (eq(R.schoolId, me.schoolId) || R.schoolId === "*"))
        || ((await ctx.hasProfile()) && (await ctx.role()) === "student" && inList(R.status, ["open", "closed"])
            && (eq(R.schoolId, me.schoolId) || R.schoolId === "*"));
    case "essayExams/private": {
      const ex = (await ctx.getDoc("essayExams/" + parentId)) || {};
      return (await ctx.isAdmin()) || ((await ctx.isSchoolStaff()) && (eq(ex.schoolId, me.schoolId) || ex.schoolId === "*"));
    }
    case "essaySubs":
      return ctx.signedIn() && (eq(R.uid, ctx.uid) || await ctx.isAdmin() || ((await ctx.isSchoolStaff()) && eq(R.schoolId, me.schoolId)));
    case "essayBlind": return (await ctx.isAdmin()) || ((await ctx.isSchoolStaff()) && eq(R.schoolId, me.schoolId));
    case "exams":
      return (ctx.signedIn() && await ctx.inScope(R))
        || ((await ctx.hasProfile()) && (await ctx.role()) === "student" && eq(R.schoolId, me.schoolId)
            && inList(get(R, "status", "draft"), ["open", "closed", "published"]));
    case "exams/private": {
      const ex = (await ctx.getDoc("exams/" + parentId)) || {};
      return (await ctx.isAdmin()) || ((await ctx.isSchoolStaff()) && eq(ex.schoolId, me.schoolId));
    }
    case "examResults": return ctx.signedIn() && (await ctx.role()) !== "student" && await ctx.inScope(R);
    case "examSessions": return ctx.signedIn() && (eq(R.uid, ctx.uid) || await ctx.inScope(R));
    case "examSessions/photos": return false;
    case "auditLogs":
      return (await ctx.isAdmin()) || ((await ctx.isProvince()) && eq(R.provinceId, me.provinceId))
        || ((await ctx.isPrincipal()) && eq(R.schoolId, me.schoolId));
    case "papers": return false;
    case "archives": return ctx.inScope(R);
    case "bankFiles": return ctx.isAdmin();
    default: return false;
  }
}

async function bankSubj(ctx, mon) { const m = await ctx.me(); const subs = get(m, "bankSubjects", []); return isList(subs) && (subs.includes(mon) || subs.includes("*")); }
async function isEditor(ctx, mon) { return (await ctx.hasProfile()) && ["editor", "reviewer"].includes(get(await ctx.me(), "bankRole", "")) && (await bankSubj(ctx, mon)); }
async function isReviewer(ctx, mon) { return (await ctx.hasProfile()) && get(await ctx.me(), "bankRole", "") === "reviewer" && (await bankSubj(ctx, mon)); }

function validQ(d, qid) {
  const imgOk = (!("hinh" in d) || (isStr(d.hinh) && d.hinh.length <= 300000))
    && (!("hinh_lg" in d) || (isStr(d.hinh_lg) && d.hinh_lg.length <= 300000))
    && (!("hinh_pa" in d) || (isList(d.hinh_pa) && d.hinh_pa.length === 4));
  return d.id === qid && imgOk && SUBJECTS.includes(d.mon)
    && isStr(d.chu_de) && d.chu_de.length > 0
    && [6, 7, 8, 9, 10, 11, 12].includes(d.lop)
    && (d.dang === "essay_set"
      ? (d.mon === "van" && isStr(d.tieu_de) && d.tieu_de.length > 0
         && isStr(d.doan_trich) && d.doan_trich.length < 50000 && isList(d.cau) && d.cau.length === 7)
      : (["mcq", "true_false", "short_answer", "essay"].includes(d.dang)
         && ["nhan_biet", "thong_hieu", "van_dung"].includes(d.muc_do)
         && isStr(d.de) && d.de.length > 0 && d.de.length < 20000
         && isStr(d.loi_giai) && d.loi_giai.length > 0));
}
const validE = d => isStr(d.title) && d.title.length > 0 && d.title.length <= 160
  && isList(d.cau) && d.cau.length > 0 && d.cau.length <= 30
  && ["draft", "open", "closed"].includes(d.status) && isStr(d.schoolId) && isList(d.classNames);

function examOpenFor(ctx, e, started) {
  const now = ctx.now.toMillis();
  return e && e.status === "open"
    && (!def(e.closeAt) || now < ms(e.closeAt))
    && (get(e, "timeLimit", 0) === 0 || now < ms(started) + (Number(e.timeLimit) + 2) * 60000);
}

// ---------- GHI ----------
// op: "create" | "update" | "delete"; before/after: dữ liệu trước/sau (null nếu không có).
async function canWrite(ctx, op, path, before, after) {
  const { c, id, parentId } = match(path);
  const R = before || {}, N = after || {};
  const me = await ctx.me();
  const upd = op === "update", cre = op === "create", del = op === "delete";
  switch (c) {
    case "users":
      if (cre) return ctx.isOwnerEmail() && ctx.uid === id && N.role === "admin";
      if (upd) return (await ctx.isAdmin())
        || (ctx.uid === id && hasOnly(changedKeys(R, N), ["mustChangePassword", "lastLogin"]))
        || ((await ctx.isPrincipal()) && eq(R.schoolId, me.schoolId) && inList(R.role, ["teacher", "student"])
            && hasOnly(changedKeys(R, N), ["canCreateExam", "canReviewExam", "className", "name"]));
      return false;
    case "provinces": case "schools": return false;
    case "progress":
      // Học sinh dưới 16 tuổi tự đăng ký: chưa lưu kết quả khi phụ huynh chưa đồng ý.
      if ((cre || upd) && get(me, "choPhuHuynh", false) === true) return false;
      if (cre || upd) return (await ctx.hasProfile()) && eq(N.uid, ctx.uid) && id === ctx.uid + "__" + N.lessonId;
      return ctx.isAdmin();
    case "lessons":
      if (cre || upd) return (await ctx.isAdmin()) && ["draft", "published"].includes(N.status) && ["video", "doc"].includes(N.type)
        && isStr(N.title) && N.title.length > 0 && isStr(N.subjectId) && isStr(N.topicId);
      return ctx.isAdmin();
    case "courseGroups":
      if (cre || upd) return (await ctx.isAdmin()) && isStr(N.name) && N.name.length > 0 && N.name.length <= 60;
      return ctx.isAdmin();
    case "courses":
      if (cre || upd) return (await ctx.isAdmin()) && (get(N, "deleted", false) === true
        || (isStr(N.name) && N.name.length > 0 && N.name.length <= 120 && isStr(N.groupId) && N.groupId.length > 0
            && ["draft", "published"].includes(get(N, "status", "published"))));
      return ctx.isAdmin();
    case "topics":
      if (cre || upd) return (await ctx.isAdmin()) && isStr(N.name) && N.name.length > 0;
      return ctx.isAdmin();
    case "questions":
      if (cre) return validQ(N, id) && ((await ctx.isAdmin())
        || ((await isEditor(ctx, N.mon)) && eq(N.createdBy, ctx.uid) && N.trang_thai === "cho_duyet"));
      if (upd) return validQ(N, id) && eq(N.mon, R.mon) && ((await ctx.isAdmin())
        || (eq(R.createdBy, ctx.uid) && R.trang_thai !== "da_duyet" && (await isEditor(ctx, R.mon))
            && N.trang_thai === "cho_duyet" && eq(N.createdBy, ctx.uid))
        || ((await isReviewer(ctx, R.mon)) && def(R.createdBy) && R.createdBy !== ctx.uid
            && eq(N.createdBy, R.createdBy) && ["da_duyet", "tu_choi", "cho_duyet"].includes(N.trang_thai)));
      return (await ctx.isAdmin()) || (eq(R.createdBy, ctx.uid) && R.trang_thai !== "da_duyet");
    case "attempts":
      if (cre) return false;
      if (upd) return ((await ctx.isAdmin()) || ((await ctx.isSchoolStaff()) && eq(R.schoolId, me.schoolId))) && eq(N.uid, R.uid);
      return ctx.isAdmin();
    case "essayExams": {
      const canManage = async () => (await ctx.isAdmin()) || ((await ctx.isSchoolStaff()) && eq(R.schoolId, me.schoolId)
        && ((await ctx.isPrincipal()) || eq(R.createdBy, ctx.uid)));
      if (cre) return validE(N) && ((await ctx.isAdmin())
        || ((await ctx.isSchoolStaff()) && eq(N.schoolId, me.schoolId) && eq(N.createdBy, ctx.uid)));
      if (upd) return (await canManage()) && validE(N) && eq(N.createdBy, R.createdBy)
        && ((await ctx.isAdmin()) || eq(N.schoolId, R.schoolId));
      return canManage();
    }
    case "essayExams/private": {
      const ex = (await ctx.getDoc("essayExams/" + parentId)) || {};
      return (await ctx.isAdmin()) || ((await ctx.isSchoolStaff()) && eq(ex.schoolId, me.schoolId)
        && ((await ctx.isPrincipal()) || eq(ex.createdBy, ctx.uid)));
    }
    case "essaySubs": {
      if (cre) {
        const ex = def(N.examId) ? await ctx.getDoc("essayExams/" + N.examId) : null;
        return (await ctx.hasProfile()) && (await ctx.role()) === "student"
          && id === N.examId + "__" + ctx.uid
          && eq(N.uid, ctx.uid) && eq(N.schoolId, me.schoolId)
          && N.className === get(me, "className", "")
          && N.status === "draft"
          && N.startedAt instanceof V.Timestamp && N.startedAt.toMillis() === ctx.now.toMillis()
          && hasOnly(Object.keys(N), ["examId", "examTitle", "uid", "name", "username", "className", "schoolId",
               "provinceId", "answers", "link", "status", "startedAt", "savedAt"])
          && !!ex && (eq(ex.schoolId, me.schoolId) || ex.schoolId === "*")
          && (get(ex, "classNames", []).length === 0 || get(ex, "classNames", []).includes(get(me, "className", "")))
          && examOpenFor(ctx, ex, ctx.now);
      }
      if (upd) {
        const ex = def(R.examId) ? await ctx.getDoc("essayExams/" + R.examId) : null;
        const student = eq(R.uid, ctx.uid) && R.status === "draft" && ["draft", "submitted"].includes(N.status)
          && hasOnly(changedKeys(R, N), ["answers", "link", "status", "savedAt", "submittedAt"])
          && examOpenFor(ctx, ex, R.startedAt);
        if (student) return true;
        return ((await ctx.isAdmin()) || ((await ctx.isSchoolStaff()) && eq(R.schoolId, me.schoolId)))
          && ["submitted", "graded"].includes(R.status) && ["graded", "draft"].includes(N.status)
          && hasOnly(changedKeys(R, N), ["scores", "notes", "total", "max", "comment", "status", "gradedBy", "gradedByUid", "gradedAt"]);
      }
      return (await ctx.isAdmin()) || ((await ctx.isPrincipal()) && eq(R.schoolId, me.schoolId));
    }
    case "essayBlind": return false;
    case "exams": {
      if (cre) {
        const canCreateExam = (await ctx.isPrincipal()) || ((await ctx.isTeacher()) && get(me, "canCreateExam", false) === true);
        return canCreateExam && eq(N.schoolId, me.schoolId) && eq(N.createdBy, ctx.uid) && get(N, "status", "draft") === "draft";
      }
      if (await ctx.isAdmin()) return true;
      const canEdit = ((await ctx.isPrincipal()) && eq(R.schoolId, me.schoolId)) || ((await ctx.isTeacher()) && eq(R.createdBy, ctx.uid));
      if (upd) return canEdit && !changedKeys(R, N).some(k => EXAM_FLOW_KEYS.includes(k));
      return ((await ctx.isPrincipal()) && eq(R.schoolId, me.schoolId))
        || ((await ctx.isTeacher()) && eq(R.createdBy, ctx.uid) && inList(get(R, "status", "draft"), ["draft", "tra_lai", "cho_duyet"]));
    }
    case "exams/private": {
      const ex = (await ctx.getDoc("exams/" + parentId)) || {};
      if (await ctx.isAdmin()) return true;
      const may = ((await ctx.isPrincipal()) && eq(ex.schoolId, me.schoolId))
        || ((await ctx.isTeacher()) && (eq(ex.createdBy, ctx.uid) || get(ex, "proctorUids", []).includes(ctx.uid)));
      return may && (inList(get(ex, "status", "draft"), ["draft", "tra_lai"]) || (upd && hasOnly(changedKeys(R, N), ["codes"])));
    }
    case "examResults": return false;
    case "examSessions":
      if (upd) return ctx.signedIn() && eq(R.uid, ctx.uid) && R.status === "doing"
        && hasOnly(changedKeys(R, N), ["responses", "savedAt", "timing"])
        && isStr(N.responses) && N.responses.length < 200000
        && (!("timing" in N) || (isStr(N.timing) && N.timing.length < 50000));
      return false;
    default: return false;
  }
}

// Trường của quy trình 5 bước chỉ máy chủ đổi (hàm examFlow) – như firestore.rules flowKeys().
const EXAM_FLOW_KEYS = ["status", "flow", "loai", "congBo", "createdBy", "reviewedBy", "reviewedByName", "reviewedAt", "reviewNote", "publishedAt", "publishedBy"];

module.exports = { makeCtx, canRead, canWrite, changedKeys, match };
