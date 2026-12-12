import { db, doc, setDoc, deleteDoc, collection, getDocs, serverTimestamp } from "../core/firebase.js";
import { getCatalog } from "../core/data.js";

// KHÓA HỌC của mục Ôn luyện, chia theo nhóm (THPT, THCS, Bồi dưỡng năng lực…).
//   courseGroups/{id} = { name, note, order, deleted? }       nhóm khóa học; nhóm mặc định ở DEFAULT_GROUPS
//   courses/{id}      = { name, groupId, section, description, order, status: published|draft, deleted? }
// Khóa có sẵn là các môn trong data/catalog.json (mã = mã môn, ví dụ "toan", "toan-10"); tài liệu courses/{mã môn}
// trên Firestore ghi đè tên, nhóm, phân mục, trạng thái hoặc ẩn (deleted). Khóa thêm trên web chỉ có trên Firestore;
// chuyên đề, bài học của khóa nằm ở topics/, lessons/ (subjectId = mã khóa) như các môn có sẵn.
// Quyền xem: users/{uid}.courseAccess = "all" | [mã khóa]; chưa có trường này (tài khoản cũ) = "all".
// Quyền chỉ đổi qua máy chủ (createUsers, setCourseAccess), cấp trên chỉ cấp được khóa mình có.

export const DEFAULT_GROUPS = [
  { id: "thpt", name: "THPT", note: "Ôn thi tốt nghiệp THPT và học theo Lớp 10, 11, 12.", order: 1 },
  { id: "thcs", name: "THCS", note: "Khóa học cho học sinh Trung học cơ sở.", order: 2 },
  { id: "boi-duong", name: "Bồi dưỡng năng lực", note: "Bồi dưỡng năng lực cho giáo viên, cán bộ quản lí và người học.", order: 3 }
];
// Phân mục của các môn có sẵn (nhóm trong catalog) khi đưa vào nhóm THPT.
const SECTION_OF = { "on-tap": "Ôn thi tốt nghiệp THPT", "lop-10": "Lớp 10", "lop-11": "Lớp 11", "lop-12": "Lớp 12" };
export const LEGACY_GROUP = id => SECTION_OF[id] ? "thpt" : "";

let cache = null;
export function resetCourses() { cache = null; }

const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));

async function loadAll() {
  if (!cache) {
    cache = Promise.all([
      getCatalog(),
      getDocs(collection(db, "courseGroups")).then(rows).catch(() => []),
      getDocs(collection(db, "courses")).then(rows).catch(() => [])
    ]).then(([cat, dbGroups, dbCourses]) => {
      const groups = DEFAULT_GROUPS.map(g => ({ ...g, builtin: true }));
      for (const g of dbGroups) {
        const i = groups.findIndex(x => x.id === g.id);
        if (i >= 0) groups[i] = { ...groups[i], ...g };
        else groups.push({ order: 99, ...g, builtin: false });
      }
      const over = Object.fromEntries(dbCourses.map(c => [c.id, c]));
      const courses = [];
      cat.groups.forEach((cg, gi) => cg.subjects.forEach((s, si) => {
        courses.push({
          id: s.id, name: s.name, groupId: "thpt", section: SECTION_OF[cg.id] || cg.name, description: "",
          order: gi * 100 + si, status: "published", ...(over[s.id] || {}),
          builtin: true, subject: { ...s, group: cg }
        });
        delete over[s.id];
      }));
      for (const c of Object.values(over)) courses.push({ order: 9999, status: "draft", section: "", description: "", ...c, builtin: false });
      const alive = groups.filter(g => !g.deleted).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name, "vi"));
      const groupIds = new Set(alive.map(g => g.id));
      // Khóa thuộc nhóm đã xóa vẫn giữ, Quản trị thấy ở mục "Chưa xếp nhóm" để chuyển nhóm.
      courses.forEach(c => { c.orphan = !groupIds.has(c.groupId); });
      courses.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, "vi"));
      return { groups: alive, allGroups: groups, courses };
    });
  }
  return cache;
}

export async function getCourseGroups() { return (await loadAll()).groups; }
export async function getAllCourses() { return (await loadAll()).courses.filter(c => !c.deleted); }

// Quyền xem khóa học của một hồ sơ: "all" hoặc tập mã khóa.
export function accessOf(profile) {
  if (!profile) return new Set();
  if (profile.role === "admin") return "all";
  const a = profile.courseAccess;
  return a === undefined || a === null || a === "all" ? "all" : new Set(Array.isArray(a) ? a : []);
}
export function canSee(profile, courseId) {
  const a = accessOf(profile);
  return a === "all" || a.has(courseId);
}

// Khóa người dùng được thấy: chưa ẩn, đã mở (Quản trị thấy cả bản nháp) và được cấp quyền.
export async function visibleCourses(profile) {
  const admin = profile.role === "admin";
  return (await getAllCourses()).filter(c => (admin || c.status !== "draft") && canSee(profile, c.id));
}

export async function getCourse(id) {
  return (await loadAll()).courses.find(c => c.id === id) || null;
}
export async function groupName(id) {
  const g = (await loadAll()).allGroups.find(x => x.id === id);
  return g ? g.name : "Chưa xếp nhóm";
}
// Tên khóa đầy đủ để phân biệt các khóa cùng tên ở nhiều phân mục (ví dụ Toán – Lớp 10).
export const courseLabel = c => c.name + (c.section ? " – " + c.section : "");

// Đối tượng "môn" dùng cho trang môn, trình học, soạn bài: môn có sẵn giữ nguyên dữ liệu catalog,
// khóa thêm trên web không có chuyên đề trong catalog. nav = nhóm khóa học để hiện đường dẫn.
export async function courseAsSubject(id) {
  const c = await getCourse(id);
  if (!c || c.deleted) return null;
  const nav = { id: c.groupId, name: await groupName(c.groupId) };
  if (c.builtin) return { ...c.subject, name: c.name, nav, course: c };
  return { id: c.id, name: c.name, topics: [], group: { id: c.groupId, name: nav.name }, nav, course: c };
}

// ---------- ghi (chỉ Quản trị hệ thống, theo quy tắc Firestore) ----------
export function newCourseId(name) {
  const base = String(name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "khoa";
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const r = Array.from(crypto.getRandomValues(new Uint32Array(4)), n => chars[n % chars.length]).join("");
  return `kh-${base}-${r}`;
}
// Luôn ghi đủ tên, nhóm, trạng thái (quy tắc Firestore kiểm tra các trường này), kể cả khi chỉ đổi một trường
// của khóa có sẵn chưa có tài liệu ghi đè.
const fields = c => c ? { name: c.name, groupId: c.groupId, section: c.section || "", description: c.description || "", status: c.status || "published", order: c.order ?? 0 } : {};
export async function saveCourse(id, data, uid) {
  const cur = await getCourse(id).catch(() => null);
  await setDoc(doc(db, "courses", id), { ...fields(cur), ...data, updatedAt: serverTimestamp(), updatedBy: uid }, { merge: true });
  resetCourses();
}
// Khóa có sẵn (catalog) chỉ ẩn đi; khóa thêm trên web xóa hẳn (bài học, chuyên đề phải xóa trước).
export async function deleteCourse(c, uid) {
  if (c.builtin) await setDoc(doc(db, "courses", c.id), { ...fields(c), deleted: true, updatedAt: serverTimestamp(), updatedBy: uid }, { merge: true });
  else await deleteDoc(doc(db, "courses", c.id));
  resetCourses();
}
export async function restoreCourse(id, uid) {
  const c = await getCourse(id);
  await setDoc(doc(db, "courses", id), { ...fields(c), deleted: false, updatedAt: serverTimestamp(), updatedBy: uid }, { merge: true });
  resetCourses();
}
export async function hiddenBuiltins() { return (await loadAll()).courses.filter(c => c.deleted && c.builtin); }

export async function saveGroup(id, data, uid) {
  await setDoc(doc(db, "courseGroups", id), { ...data, updatedAt: serverTimestamp(), updatedBy: uid }, { merge: true });
  resetCourses();
}
export async function deleteGroup(g, uid) {
  if (g.builtin) await setDoc(doc(db, "courseGroups", g.id), { name: g.name, deleted: true, updatedAt: serverTimestamp(), updatedBy: uid }, { merge: true });
  else await deleteDoc(doc(db, "courseGroups", g.id));
  resetCourses();
}
export function newGroupId(name) { return newCourseId(name).replace(/^kh-/, "nh-"); }
