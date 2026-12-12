import { db, doc, getDoc, setDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp } from "../core/firebase.js";
import { DATA_BASE } from "../core/data.js";

// Bài học do Quản trị hệ thống soạn trên web, gắn vào nhóm → môn → chuyên đề của mục Ôn luyện.
//   lessons/{id} = { type, title, group, subjectId, topicId, status: draft|published, order, minutes,
//                    // type "video": youtube, duration, minWatch, questions: [{ id, at, text, options, answer, explain }]
//                    // type "doc":   url }
//   topics/{id}  = { subjectId, name, order }   (chuyên đề thêm trên web, ngoài danh mục có sẵn)
// Bài SCORM đóng gói sẵn (type "scorm") vẫn nằm trong data/catalog.json.

export const LESSON_TYPES = {
  scorm: { label: "Bài giảng SCORM", icon: "▤", hint: "Gói SCORM 1.2 dạng trình chiếu có câu hỏi chặn" },
  video: { label: "Video SCORM", icon: "▶", hint: "Video YouTube có câu hỏi trắc nghiệm giữa video, đóng gói chuẩn SCORM 1.2" },
  doc: { label: "Tài liệu", icon: "▧", hint: "Tài liệu đọc: Google Drive, Google Docs/Slides, PDF" }
};
// Định dạng soạn được trên web.
export const AUTHORABLE = ["video", "doc"];

export function newId(prefix = "") {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint32Array(10);
  crypto.getRandomValues(buf);
  return prefix + Array.from(buf, n => chars[n % chars.length]).join("");
}

// Nhận đường dẫn YouTube ở mọi dạng phổ biến, trả về mã video 11 ký tự.
export function parseYouTube(s) {
  s = String(s || "").trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/);
  return m ? m[1] : "";
}

// Đường dẫn tài liệu → địa chỉ nhúng được (Drive, Docs, Slides, Sheets dùng chế độ xem trước).
export function embedUrl(u) {
  u = String(u || "").trim();
  let m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:.*&)?id=)([\w-]{20,})/);
  if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
  m = u.match(/docs\.google\.com\/(document|presentation|spreadsheets)\/d\/([\w-]{20,})/);
  if (m) return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
  return /^https:\/\//.test(u) ? u : "";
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

const isAdmin = ctx => ctx.profile.role === "admin";
const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));

// Bài học trên Firestore: Quản trị thấy cả bản nháp, các vai khác chỉ bài đã xuất bản.
export async function listDbLessons(ctx, subjectId) {
  const w = [];
  if (subjectId) w.push(where("subjectId", "==", subjectId));
  if (!isAdmin(ctx)) w.push(where("status", "==", "published"));
  const ref = collection(db, "lessons");
  return rows(await getDocs(w.length ? query(ref, ...w) : ref)).sort((a, b) => (a.order || 0) - (b.order || 0));
}
export async function listDbTopics(subjectId) {
  const ref = collection(db, "topics");
  return rows(await getDocs(subjectId ? query(ref, where("subjectId", "==", subjectId)) : ref)).sort((a, b) => (a.order || 0) - (b.order || 0));
}
export async function getDbLesson(id) {
  const s = await getDoc(doc(db, "lessons", id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export async function saveLesson(id, data, uid, isNew) {
  const payload = { ...data, updatedAt: serverTimestamp(), updatedBy: uid };
  if (isNew) { payload.createdAt = serverTimestamp(); payload.createdBy = uid; }
  delete payload.id;
  await setDoc(doc(db, "lessons", id), payload, { merge: true });
}
export const setLessonOrder = (id, order) => setDoc(doc(db, "lessons", id), { order }, { merge: true });
export const removeLesson = id => deleteDoc(doc(db, "lessons", id));
export const saveTopic = (id, data) => setDoc(doc(db, "topics", id), data, { merge: true });
export const removeTopic = id => deleteDoc(doc(db, "topics", id));

// Gộp chuyên đề và bài của danh mục với chuyên đề, bài soạn trên web.
export function mergeSubject(subject, dbTopics, dbLessons) {
  // Thứ tự: chuyên đề trong catalog lấy số thứ tự theo vị trí (0, 1, 2…); chuyên đề thêm trên web lấy trường order
  // (thêm mới trên web có order lớn nên đứng sau; đặt order âm để đứng trước các chuyên đề có sẵn).
  const topics = subject.topics.map((t, i) => ({
    ...t, fromCatalog: true, order: t.order ?? i,
    lessons: (t.lessons || []).map(l => ({ ...l, type: "scorm", fromCatalog: true }))
  }));
  for (const t of dbTopics) topics.push({ id: t.id, name: t.name, lessons: [], fromCatalog: false, order: t.order ?? 1e15 });
  topics.sort((a, b) => a.order - b.order);
  const orphans = [];
  for (const l of dbLessons) {
    const t = topics.find(x => x.id === l.topicId);
    (t ? t.lessons : orphans).push(l);
  }
  if (orphans.length) topics.push({ id: "_khac", name: "Bài học khác", lessons: orphans, fromCatalog: false, virtual: true });
  return topics;
}

// Thư mục Google Drive của môn/nhóm để lưu nội dung.
let driveCache;
export async function driveFolder(group, subjectId) {
  driveCache = driveCache || fetch(DATA_BASE + "drive-folders.json", { cache: "no-cache" }).then(r => r.json()).catch(() => null);
  const d = await driveCache;
  const s = d && d.subjects[String(subjectId || "").replace(/-1[012]$/, "")];
  if (!s) return null;
  const id = (s.groups && s.groups[group]) || s.id;
  return { id, url: `https://drive.google.com/drive/folders/${id}`, name: s.name };
}

// Nội dung bài video cho trình phát / gói SCORM.
export function videoPayload(l, subjectName) {
  return {
    id: l.id, title: l.title, subject: subjectName || "", youtube: l.youtube,
    duration: l.duration || 0, minWatch: l.minWatch || 90,
    questions: (l.questions || []).map(q => ({ id: q.id, at: q.at, text: q.text, options: q.options, answer: q.answer, explain: q.explain || "" }))
  };
}

const xmlEsc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

// Gói SCORM 1.2 (.zip) cho một hoặc nhiều bài video (mỗi bài một SCO); nhập được vào Moodle, LMS khác.
export async function buildScormZip(title, lessons, subjectName) {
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
    runtime[f] = (await r.text()).replace(/\.(js|css)\?v=[\w-]+/g, ".$1");
  }
  const zip = new window.JSZip();
  const items = [], resources = [];
  const single = lessons.length === 1;
  lessons.forEach((l, i) => {
    const dir = single ? "" : `bai-${String(i + 1).padStart(2, "0")}/`;
    zip.file(dir + "index.html", runtime["index.html"]);
    zip.file(dir + "video.js", runtime["video.js"]);
    zip.file(dir + "video.css", runtime["video.css"]);
    zip.file(dir + "content.js", "window.LESSON = " + JSON.stringify(videoPayload(l, subjectName), null, 1) + ";\n");
    items.push(`      <item identifier="ITEM-${i + 1}" identifierref="RES-${i + 1}"><title>${xmlEsc(l.title)}</title></item>`);
    resources.push(`    <resource identifier="RES-${i + 1}" type="webcontent" adlcp:scormtype="sco" href="${dir}index.html">
      <file href="${dir}index.html"/><file href="${dir}content.js"/><file href="${dir}video.js"/><file href="${dir}video.css"/>
    </resource>`);
  });
  zip.file("imsmanifest.xml", `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="dayhocso-${xmlEsc(lessons[0].id)}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG-1">
    <organization identifier="ORG-1">
      <title>${xmlEsc(title)}</title>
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
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "bai-hoc";
}
