import { db, doc, getDoc, setDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp } from "./firebase.js";
import { getCatalog, DATA_BASE } from "./data.js";

// Khóa học video: courses/{id} = { title, description, group, subjectId, subjectName, status,
//   lessons: [{ id, title, youtube, duration, minWatch, questions: [{ id, at, text, options, answer, explain }] }] }

export function newId(prefix = "") {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint32Array(8);
  crypto.getRandomValues(buf);
  return prefix + Array.from(buf, n => chars[n % chars.length]).join("");
}

// Mã tiến độ của một bài trong khóa (dùng trong progress/{uid}__{key}).
export const lessonKey = (courseId, lessonId) => `kh-${courseId}-${lessonId}`;

// Nhận đường dẫn YouTube ở mọi dạng phổ biến, trả về mã video 11 ký tự.
export function parseYouTube(s) {
  s = String(s || "").trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/);
  return m ? m[1] : "";
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  const mm = String(m).padStart(2, "0"), ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
// "1:05", "01:02:03", "65" → giây; sai định dạng → NaN.
export function parseTime(s) {
  const parts = String(s || "").trim().split(":");
  if (!parts.length || parts.length > 3 || parts.some(p => !/^\d+(\.\d+)?$/.test(p))) return NaN;
  return parts.map(Number).reduce((a, b) => a * 60 + b, 0);
}

export async function listCourses(ctx) {
  const ref = collection(db, "courses");
  const snap = await getDocs(ctx.profile.role === "admin" ? ref : query(ref, where("status", "==", "published")));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0));
}

export async function getCourse(id) {
  const s = await getDoc(doc(db, "courses", id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

export async function saveCourse(id, data, uid, isNew) {
  const payload = { ...data, lessonCount: data.lessons.length, updatedAt: serverTimestamp(), updatedBy: uid };
  if (isNew) { payload.createdAt = serverTimestamp(); payload.createdBy = uid; }
  delete payload.id;
  await setDoc(doc(db, "courses", id), payload, { merge: true });
}
export const removeCourse = id => deleteDoc(doc(db, "courses", id));

// Nhóm Ôn luyện và các môn (lấy từ danh mục).
export async function groupsAndSubjects() {
  const cat = await getCatalog();
  return cat.groups.map(g => ({ id: g.id, name: g.name, subjects: g.subjects.map(s => ({ id: s.id, name: s.name })) }));
}

// Thư mục Google Drive của môn/nhóm để lưu nội dung, gói SCORM.
let driveCache;
export async function driveFolder(group, subjectId) {
  driveCache = driveCache || fetch(DATA_BASE + "drive-folders.json", { cache: "no-cache" }).then(r => r.json()).catch(() => null);
  const d = await driveCache;
  if (!d) return null;
  const base = String(subjectId || "").replace(/-1[012]$/, "");
  const s = d.subjects[base];
  if (!s) return null;
  const id = (s.groups && s.groups[group]) || s.id;
  return { id, url: `https://drive.google.com/drive/folders/${id}`, name: s.name };
}

// Nội dung bài cho gói SCORM (bỏ các trường chỉ dùng nội bộ).
export function lessonPayload(course, l) {
  return {
    id: l.id, title: l.title, subject: course.subjectName || "", youtube: l.youtube,
    duration: l.duration || 0, minWatch: l.minWatch || 90,
    questions: (l.questions || []).map(q => ({ id: q.id, at: q.at, text: q.text, options: q.options, answer: q.answer, explain: q.explain || "" }))
  };
}

const xmlEsc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

// Gói SCORM 1.2 (.zip) cho cả khóa (mỗi bài một SCO) hoặc một bài; nhập được vào Moodle và LMS khác.
export async function buildScormZip(course, lessons) {
  if (!window.JSZip) {
    await new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
      s.onload = ok; s.onerror = () => fail(new Error("Không tải được thư viện nén JSZip."));
      document.head.appendChild(s);
    });
  }
  const runtime = {};
  for (const f of ["index.html", "video.js", "video.css"]) {
    const r = await fetch(DATA_BASE + "scorm/video/" + f, { cache: "no-cache" });
    if (!r.ok) throw new Error("Không tải được tệp mẫu " + f);
    runtime[f] = await r.text();
  }
  const zip = new window.JSZip();
  const ident = "dayhocso-" + course.id;
  const items = [], resources = [];
  lessons.forEach((l, i) => {
    const dir = `bai-${String(i + 1).padStart(2, "0")}/`;
    zip.file(dir + "index.html", runtime["index.html"]);
    zip.file(dir + "video.js", runtime["video.js"]);
    zip.file(dir + "video.css", runtime["video.css"]);
    zip.file(dir + "content.js", "window.LESSON = " + JSON.stringify(lessonPayload(course, l), null, 1) + ";\n");
    items.push(`      <item identifier="ITEM-${i + 1}" identifierref="RES-${i + 1}"><title>${xmlEsc(l.title)}</title></item>`);
    resources.push(`    <resource identifier="RES-${i + 1}" type="webcontent" adlcp:scormtype="sco" href="${dir}index.html">
      <file href="${dir}index.html"/><file href="${dir}content.js"/><file href="${dir}video.js"/><file href="${dir}video.css"/>
    </resource>`);
  });
  zip.file("imsmanifest.xml", `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${xmlEsc(ident)}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>${xmlEsc(course.title)}</title>
${items.join("\n")}
    </organization>
  </organizations>
  <resources>
${resources.join("\n")}
  </resources>
</manifest>
`);
  return zip.generateAsync({ type: "blob" });
}

export function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function slug(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "khoa-hoc";
}
