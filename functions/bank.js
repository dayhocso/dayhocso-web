// Ngân hàng câu hỏi phía máy chủ: đọc ngân hàng (không gửi nguyên ngân hàng xuống trình duyệt),
// dựng đề thi thử, tự đánh giá và đề kì thi. Hàm dựng đề là hàm thuần (kiểm thử bằng Node).

const SITE = "https://dayhocso.vn/data/";

function prepareBank(raw) {
  const passages = Object.fromEntries(raw.filter(q => q.dang === "doan_van").map(p => [p.id, p]));
  return raw.filter(q => q.dang !== "doan_van").map(q => {
    const p = q.nhom && passages[q.nhom];
    return p ? { ...q, doan_van: p.noi_dung, huong_dan: p.huong_dan || "" } : q;
  });
}

function groupByPassage(items) {
  const order = new Map();
  items.forEach((q, i) => { const k = q.nhom || q.id; if (!order.has(k)) order.set(k, i); });
  return items.slice().sort((a, b) => (order.get(a.nhom || a.id) - order.get(b.nhom || b.id)) || ((a.so || 0) - (b.so || 0)));
}

function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function pickForPart(pool, n, rand = Math.random) {
  if (!pool.some(q => q.nhom)) return shuffle(pool, rand).slice(0, n);
  const groups = {};
  for (const q of pool) (groups[q.nhom || q.id] = groups[q.nhom || q.id] || []).push(q);
  const keys = shuffle(Object.keys(groups), rand);
  const out = [];
  for (const k of keys.sort((a, b) => (groups[b].length === n) - (groups[a].length === n))) {
    if (out.length >= n) break;
    if (out.length + groups[k].length > n && out.length) continue;
    out.push(...groups[k].sort((a, b) => (a.so || 0) - (b.so || 0)));
  }
  return out.slice(0, n);
}

// Đề theo bản mô tả (data/exams.json). exclude: mã câu đã dùng ở đề gốc khác (để các đề gốc khác nhau nhiều nhất có thể).
function buildMock(bp, bank, rand = Math.random, exclude = new Set()) {
  const ready = bank.filter(q => q.trang_thai !== "nhap");
  let short = false;
  const parts = bp.parts.map(p => {
    const all = ready.filter(q => q.dang === p.dang && (!p.phan || q.phan === p.phan));
    const fresh = all.filter(q => !exclude.has(q.id));
    let items = pickForPart(fresh.length >= p.count ? fresh : all, p.count, rand);
    if (items.length < p.count) short = true;
    return { ...p, items };
  }).filter(p => p.items.length);
  return { parts, short };
}

function buildPractice(bank, topicIds, n, rand = Math.random) {
  const ready = bank.filter(q => q.trang_thai !== "nhap" && !["essay", "essay_set"].includes(q.dang));
  const pool = topicIds && topicIds.length ? ready.filter(q => topicIds.includes(q.chu_de)) : ready;
  const items = groupByPassage(shuffle(pool, rand).slice(0, n));
  const groups = {};
  for (const q of items) (groups[q.dang] = groups[q.dang] || []).push(q);
  const label = { mcq: "Trắc nghiệm nhiều lựa chọn", true_false: "Trắc nghiệm Đúng/Sai", short_answer: "Trả lời ngắn" };
  return ["mcq", "true_false", "short_answer"].filter(d => groups[d]).map(d => ({ dang: d, label: label[d], points: 1, pointsPerQuestion: 1, items: groups[d] }));
}

// Đề tự luận Ngữ văn gửi cho học sinh: bỏ hướng dẫn chấm.
function stripEssaySet(de) {
  return { id: de.id, tieu_de: de.tieu_de || "", doan_trich: de.doan_trich, nguon: de.nguon || "",
    cau: (de.cau || []).map(({ huong_dan, ...c }) => c) };
}

// Trường quản lý của bản ghi Firestore questions/ không đưa vào đề.
const META = ["ghi_chu", "trang_thai", "ly_do", "createdBy", "createdByName", "createdAt", "updatedAt", "reviewedBy", "reviewedAt", "schoolId", "provinceId"];
function cleanItem(d) {
  const q = { ...d };
  for (const k of META) delete q[k];
  return q;
}

// ---------- đọc dữ liệu (cần Firestore, có bộ nhớ đệm 5 phút) ----------
const cache = {};
async function cached(key, ms, fn) {
  const c = cache[key];
  if (c && Date.now() - c.at < ms) return c.val;
  const val = await fn();
  cache[key] = { at: Date.now(), val };
  return val;
}

async function fetchJSON(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Không tải được ${url} (${r.status})`);
  return r.json();
}

const getBlueprints = () => cached("bp", 300000, () => fetchJSON(SITE + "exams.json").then(x => x || {}));

// Ngân hàng một môn: bankFiles/{mon} (ngân hàng gốc, chỉ máy chủ và Quản trị đọc) + câu bổ sung đã duyệt.
// Khi chưa chuyển ngân hàng gốc vào Firestore thì đọc tệp cũ trên trang (giai đoạn chuyển tiếp).
async function loadBank(db, mon) {
  return cached("bank:" + mon, 300000, async () => {
    const f = await db.doc(`bankFiles/${mon}`).get();
    let raw;
    if (f.exists) raw = JSON.parse(f.data().json || "[]");
    else raw = (await fetchJSON(SITE + `questions/${mon}.json`).catch(() => null)) || [];
    const extra = await db.collection("questions").where("mon", "==", mon).where("trang_thai", "==", "da_duyet").get();
    const ids = new Set(raw.map(q => q.id));
    const add = extra.docs.map(d => cleanItem({ id: d.id, ...d.data() })).filter(q => !ids.has(q.id));
    return prepareBank(raw.concat(add));
  });
}
function forgetBank(mon) { if (mon) delete cache["bank:" + mon]; else for (const k in cache) delete cache[k]; }

module.exports = { prepareBank, groupByPassage, pickForPart, buildMock, buildPractice, stripEssaySet, cleanItem, getBlueprints, loadBank, forgetBank, shuffle };
