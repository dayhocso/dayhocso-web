import { shuffle } from "./util.js";

// Dữ liệu nằm trong thư mục data/ của chính kho web (cùng tên miền),
// để gói SCORM trong khung iframe gọi được API của trang cha.
export const DATA_BASE = window.DAYHOCSO_DATA_BASE || "data/";

const cache = {};
async function getJSON(path) {
  if (!cache[path]) {
    cache[path] = fetch(DATA_BASE + path, { cache: "no-cache" }).then(r => {
      if (!r.ok) throw Object.assign(new Error(`Không tải được ${path} (${r.status})`), { status: r.status });
      return r.json();
    });
  }
  return cache[path];
}

export const getCatalog = () => getJSON("catalog.json");
export const getBlueprints = () => getJSON("exams.json");
// Ngân hàng câu hỏi. Bản ghi dạng "doan_van" là đoạn văn dùng chung cho một nhóm câu (đề Tiếng Anh):
// gắn nội dung đoạn văn vào từng câu của nhóm rồi bỏ bản ghi đoạn văn khỏi danh sách câu hỏi.
// Câu bổ sung trên web (đã duyệt) được gộp vào qua extraQuestions; trên Node (tools/) không có nguồn này.
const banks = {};
export const extraQuestions = { load: null };
// Trên trang web: ngân hàng chỉ lấy qua máy chủ (getBank, cần quyền) – xem app.js. Trên Node (tools/): đọc tệp.
export function getQuestions(subject) {
  if (!banks[subject] && extraQuestions.remote) banks[subject] = extraQuestions.remote(subject).then(prepareBank);
  if (!banks[subject]) {
    banks[subject] = Promise.all([
      // Môn chưa có tệp ngân hàng (Vật lí, Hóa học…) chỉ gồm câu bổ sung trên web.
      getJSON(`questions/${subject}.json`).catch(e => { if (e.status === 404) return []; throw e; }),
      extraQuestions.load ? extraQuestions.load(subject).catch(e => { console.warn("Không tải được câu bổ sung:", e); return []; }) : []
    ]).then(([raw, extra]) => {
      const ids = new Set(raw.map(q => q.id));
      return prepareBank(raw.concat(extra.filter(q => !ids.has(q.id))));
    });
  }
  return banks[subject];
}
// Gọi sau khi duyệt hoặc sửa câu để lần dựng đề sau lấy ngân hàng mới.
export function resetBank(subject) { if (subject) delete banks[subject]; else for (const k in banks) delete banks[k]; }
export const getRawQuestions = subject => getJSON(`questions/${subject}.json`);

export function prepareBank(raw) {
  const passages = Object.fromEntries(raw.filter(q => q.dang === "doan_van").map(p => [p.id, p]));
  return raw.filter(q => q.dang !== "doan_van").map(q => {
    const p = q.nhom && passages[q.nhom];
    return p ? { ...q, doan_van: p.noi_dung, huong_dan: p.huong_dan || "" } : q;
  });
}

// Khóa nhóm đoạn văn: nhom là mã đoạn văn (đề tiếng Anh, đọc hiểu); nhom "on-tap", "lop-12" chỉ là lớp, mỗi câu đứng riêng.
const passageKey = q => (q.nhom && !/^(on-tap|lop-\d+)$/.test(q.nhom) ? q.nhom : q.id);

// Xếp các câu cùng đoạn văn đứng liền nhau, theo thứ tự trong đoạn.
export function groupByPassage(items) {
  const order = new Map();
  items.forEach((q, i) => { const k = passageKey(q); if (!order.has(k)) order.set(k, i); });
  return items.slice().sort((a, b) => (order.get(passageKey(a)) - order.get(passageKey(b))) || ((a.so || 0) - (b.so || 0)));
}

// Rút n câu cho một phần đề. Câu có đoạn văn chung được rút theo cả nhóm.
export function pickForPart(pool, n) {
  if (!pool.some(q => passageKey(q) !== q.id)) return shuffle(pool).slice(0, n);
  const groups = {};
  for (const q of pool) (groups[passageKey(q)] = groups[passageKey(q)] || []).push(q);
  const keys = shuffle(Object.keys(groups));
  // Ưu tiên nhóm vừa đúng số câu còn thiếu, sau đó lấy lần lượt.
  const out = [];
  for (const k of keys.sort((a, b) => (groups[b].length === n) - (groups[a].length === n))) {
    if (out.length >= n) break;
    if (out.length + groups[k].length > n && out.length) continue;
    out.push(...groups[k].sort((a, b) => (a.so || 0) - (b.so || 0)));
  }
  return out.slice(0, n);
}

// Mọi môn bổ sung câu hỏi được (nhóm Ôn tập), kèm dạng câu và chủ đề (xem data/question-spec.json).
export const getQuestionSpec = () => getJSON("question-spec.json");
export async function getQuestionSubjects(dbTopics = []) {
  const [cat, spec] = await Promise.all([getCatalog(), getQuestionSpec()]);
  const { buildSubjects } = await import("../hoc-lieu/question-rules.js");
  return buildSubjects(cat.groups, spec, dbTopics);
}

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
  const { getDbLesson, listDbTopics } = await import("../on-luyen/lessons.js");
  const l = await getDbLesson(lessonId).catch(() => null);
  if (!l) return null;
  let subject = subjects.find(s => s.id === l.subjectId);
  if (!subject) {
    const { courseAsSubject } = await import("../on-luyen/courses.js");
    subject = await courseAsSubject(l.subjectId).catch(() => null);
  }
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
  const items = groupByPassage(shuffle(pool).slice(0, n));
  // Mỗi câu 1 điểm; câu Đúng/Sai chấm theo thang của Bộ rồi quy về 1 điểm.
  const groups = {};
  for (const q of items) (groups[q.dang] = groups[q.dang] || []).push(q);
  const order = ["mcq", "true_false", "short_answer"];
  return order.filter(d => groups[d]).map(d => ({ dang: d, points: 1, pointsPerQuestion: 1, items: groups[d] }));
}

// Thi thử: dựng đề theo bản mô tả trong exams.json; thiếu câu thì lấy đủ số đang có.
export async function buildMock(subject) {
  const bp = (await getBlueprints())[subject];
  const bank = (await getQuestions(subject)).filter(q => q.trang_thai !== "nhap" && !["lop-10", "lop-11"].includes(q.nhom));
  let short = false;
  const parts = bp.parts.map(p => {
    // Phần có "phan" (đề Tiếng Anh) rút đúng loại câu của phần đó; còn lại rút theo dạng câu.
    const pool = bank.filter(q => q.dang === p.dang && (!p.phan || q.phan === p.phan));
    const items = pickForPart(pool, p.count);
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
