import { shuffle } from "./util.js";

// Dữ liệu nằm trong thư mục data/ của chính kho web (cùng tên miền),
// để gói SCORM trong khung iframe gọi được API của trang cha.
export const DATA_BASE = window.DAYHOCSO_DATA_BASE || "data/";

const cache = {};
async function getJSON(path) {
  if (!cache[path]) {
    cache[path] = fetch(DATA_BASE + path, { cache: "no-cache" }).then(r => {
      if (!r.ok) throw new Error(`Không tải được ${path} (${r.status})`);
      return r.json();
    });
  }
  return cache[path];
}

export const getCatalog = () => getJSON("catalog.json");
export const getBlueprints = () => getJSON("exams.json");
export const getQuestions = subject => getJSON(`questions/${subject}.json`);

// Danh mục chia nhóm: Ôn tập, Lớp 10, Lớp 11, Lớp 12; mỗi nhóm có các môn.
export function allSubjects(cat) {
  return cat.groups.flatMap(g => g.subjects.map(s => ({ ...s, group: g })));
}

export async function getSubject(id) {
  return allSubjects(await getCatalog()).find(s => s.id === id);
}

// Các môn có ngân hàng câu hỏi (dùng cho Kiểm tra – Đánh giá), lấy theo nhóm Ôn tập.
export async function getBankSubjects() {
  const cat = await getCatalog();
  return cat.groups.find(g => g.id === "on-tap").subjects.filter(s => s.bank);
}

// Tìm bài: trước trong danh mục (bài SCORM đóng gói), sau đó bài soạn trên web (Firestore).
export async function findLesson(lessonId) {
  const subjects = allSubjects(await getCatalog());
  for (const s of subjects) for (const t of s.topics) for (const l of t.lessons || []) {
    if (l.id === lessonId) return { subject: s, topic: t, lesson: { ...l, type: "scorm" } };
  }
  const { getDbLesson, listDbTopics } = await import("./lessons.js");
  const l = await getDbLesson(lessonId).catch(() => null);
  if (!l) return null;
  const subject = subjects.find(s => s.id === l.subjectId);
  if (!subject) return null;
  let topic = subject.topics.find(t => t.id === l.topicId);
  if (!topic) topic = (await listDbTopics(subject.id).catch(() => [])).find(t => t.id === l.topicId) || { id: l.topicId || "_khac", name: "Bài học khác" };
  return { subject, topic, lesson: l };
}

export function lessonUrl(lesson) {
  return DATA_BASE + lesson.path.replace(/\/?$/, "/") + (lesson.launch || "index.html");
}

// Tự đánh giá: rút ngẫu nhiên n câu (đã duyệt) theo chủ đề, mọi dạng trừ tự luận.
export async function buildPractice(subject, topicIds, n) {
  const bank = (await getQuestions(subject)).filter(q => q.trang_thai !== "nhap" && q.dang !== "essay");
  const pool = topicIds.length ? bank.filter(q => topicIds.includes(q.chu_de)) : bank;
  const items = shuffle(pool).slice(0, n);
  // Mỗi câu 1 điểm; câu Đúng/Sai chấm theo thang của Bộ rồi quy về 1 điểm.
  const groups = {};
  for (const q of items) (groups[q.dang] = groups[q.dang] || []).push(q);
  const order = ["mcq", "true_false", "short_answer"];
  return order.filter(d => groups[d]).map(d => ({ dang: d, points: 1, pointsPerQuestion: 1, items: groups[d] }));
}

// Thi thử: dựng đề theo bản mô tả trong exams.json; thiếu câu thì lấy đủ số đang có.
export async function buildMock(subject) {
  const bp = (await getBlueprints())[subject];
  const bank = (await getQuestions(subject)).filter(q => q.trang_thai !== "nhap");
  let short = false;
  const parts = bp.parts.map(p => {
    const pool = shuffle(bank.filter(q => q.dang === p.dang));
    const items = pool.slice(0, p.count);
    if (items.length < p.count) short = true;
    return { ...p, items };
  }).filter(p => p.items.length);
  return { blueprint: bp, parts, short };
}

export const TYPE_LABEL = {
  mcq: "Trắc nghiệm nhiều lựa chọn",
  true_false: "Trắc nghiệm Đúng/Sai",
  short_answer: "Trắc nghiệm trả lời ngắn",
  essay: "Tự luận"
};
