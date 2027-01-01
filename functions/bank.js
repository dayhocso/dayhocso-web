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

// Khóa nhóm đoạn văn: nhom là mã đoạn văn (đề tiếng Anh, đọc hiểu); nhom "on-tap", "lop-12" chỉ là lớp, mỗi câu đứng riêng.
// Cùng quy tắc ở functions/exam-core.js (blocks) và src/core/data.js.
const LOP = /^(on-tap|lop-\d+)$/;
function passageKey(q) { return q.nhom && !LOP.test(q.nhom) ? q.nhom : q.id; }

// Đề thi thử tốt nghiệp không lấy câu soạn riêng cho lớp 10, 11 (kiến thức lớp 10, 11 cần ôn thi nằm ở nhóm Ôn tập).
function forMock(q) { return q.nhom !== "lop-10" && q.nhom !== "lop-11"; }

// Mã chủ đề cũ hoặc trùng → mã dùng chung (question-spec.json, alias).
function canonTopic(alias, id) { return (alias && alias[id] && alias[id].to) || id; }

function groupByPassage(items) {
  const order = new Map();
  items.forEach((q, i) => { const k = passageKey(q); if (!order.has(k)) order.set(k, i); });
  return items.slice().sort((a, b) => (order.get(passageKey(a)) - order.get(passageKey(b))) || ((a.so || 0) - (b.so || 0)));
}

function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function pickForPart(pool, n, rand = Math.random) {
  if (!pool.some(q => passageKey(q) !== q.id)) return shuffle(pool, rand).slice(0, n);
  const groups = {};
  for (const q of pool) (groups[passageKey(q)] = groups[passageKey(q)] || []).push(q);
  const keys = shuffle(Object.keys(groups), rand);
  const out = [];
  for (const k of keys.sort((a, b) => (groups[b].length === n) - (groups[a].length === n))) {
    if (out.length >= n) break;
    if (out.length + groups[k].length > n && out.length) continue;
    out.push(...groups[k].sort((a, b) => (a.so || 0) - (b.so || 0)));
  }
  return out.slice(0, n);
}

// Rút n câu đứng riêng theo tỉ lệ mức độ (mặc định Biết – Hiểu – Vận dụng = 4 – 3 – 3); mức nào thiếu thì bù bằng mức khác.
const MUC = ["nhan_biet", "thong_hieu", "van_dung"];
function pickByLevel(pool, n, rand = Math.random, ratio = [4, 3, 3]) {
  if (pool.some(q => passageKey(q) !== q.id)) return pickForPart(pool, n, rand);
  const sum = ratio.reduce((a, x) => a + x, 0) || 1;
  const raw = ratio.map(x => n * x / sum), want = raw.map(Math.floor);
  const order = raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let i = 0, left = n - want.reduce((a, x) => a + x, 0); i < left; i++) want[order[i][1]]++;
  const all = shuffle(pool, rand);
  const out = MUC.flatMap((m, i) => all.filter(q => q.muc_do === m).slice(0, want[i]));
  const got = new Set(out);
  out.push(...all.filter(q => !got.has(q)).slice(0, Math.max(0, n - out.length)));
  return shuffle(out, rand);
}

// Đề theo bản mô tả (data/exams.json); phần có muc_do: [4, 3, 3] thì theo tỉ lệ riêng của phần. exclude: mã câu đã dùng ở đề gốc khác (để các đề gốc khác nhau nhiều nhất có thể).
function buildMock(bp, bank, rand = Math.random, exclude = new Set()) {
  const ready = bank.filter(q => q.trang_thai !== "nhap" && forMock(q));
  let short = false;
  const parts = bp.parts.map(p => {
    const all = ready.filter(q => q.dang === p.dang && (!p.phan || q.phan === p.phan));
    const fresh = all.filter(q => !exclude.has(q.id));
    let items = pickByLevel(fresh.length >= p.count ? fresh : all, p.count, rand, p.muc_do);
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

// ---------- ma trận đề (Công văn 8709, Phụ lục IV mục 2; Công văn 7991 cho THCS) ----------
// matrix: [{ dang, chu_de?, muc_do?, phan?, count }], parts: cấu hình điểm theo dạng (lấy từ cấu trúc đề của môn).
// Câu được rút đúng từng ô của ma trận; ô thiếu câu thì báo thiếu (short) và lấy đủ số đang có.
// Không có scope (thi thử): dòng để "Mọi chủ đề" không lấy câu riêng của lớp 10, 11; muốn lấy thì chọn rõ chủ đề.
// scope: { topics: [chu_de…], nhom: "lop-9" } giới hạn phạm vi kiến thức (kiểm tra giữa kì, cuối kì).
const MATRIX_DANG = ["mcq", "true_false", "short_answer", "essay"];
const MATRIX_LABEL = { mcq: "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn", true_false: "PHẦN II. Câu trắc nghiệm Đúng/Sai", short_answer: "PHẦN III. Câu trắc nghiệm trả lời ngắn", essay: "PHẦN IV. Tự luận" };
function inScope(q, scope) {
  if (!scope) return true;
  if (Array.isArray(scope.topics) && scope.topics.length && !scope.topics.includes(q.chu_de)) return false;
  if (scope.nhom && q.nhom !== scope.nhom) return false;
  return true;
}
function buildFromMatrix(matrix, bank, partCfg = {}, rand = Math.random, exclude = new Set(), scope = null) {
  const ready = bank.filter(q => q.trang_thai !== "nhap" && MATRIX_DANG.includes(q.dang) && inScope(q, scope));
  const taken = new Set();
  const missing = [];
  const byDang = {};
  for (const [i, row] of (matrix || []).entries()) {
    const n = Math.max(0, Math.min(100, Math.floor(Number(row.count) || 0)));
    if (!n) continue;
    const pool = ready.filter(q => q.dang === row.dang && (row.chu_de ? q.chu_de === row.chu_de : scope || forMock(q)) && (!row.muc_do || q.muc_do === row.muc_do)
      && (!row.phan || q.phan === row.phan) && !taken.has(q.id));
    const fresh = pool.filter(q => !exclude.has(q.id));
    const items = pickForPart(fresh.length >= n ? fresh : pool, n, rand);
    items.forEach(q => taken.add(q.id));
    if (items.length < n) missing.push({ row: i + 1, need: n, have: items.length });
    (byDang[row.dang] = byDang[row.dang] || []).push(...items);
  }
  const parts = MATRIX_DANG.filter(d => byDang[d] && byDang[d].length).map(d => ({
    dang: d, label: (partCfg[d] && partCfg[d].label) || MATRIX_LABEL[d], count: byDang[d].length,
    points: (partCfg[d] && partCfg[d].points) || (d === "mcq" ? 0.25 : d === "short_answer" ? 0.5 : d === "essay" ? 1 : 0),
    pointsPerQuestion: (partCfg[d] && partCfg[d].pointsPerQuestion) || 1,
    items: groupByPassage(byDang[d])
  }));
  return { parts, short: missing.length > 0, missing };
}

// Ma trận mặc định theo Công văn 7991 (data/exams.json: rows, rowsNoShort) và cấu hình điểm từng phần.
// Không dùng trả lời ngắn: phần Đúng/Sai nhận cả 2 điểm của phần trả lời ngắn (4 câu Đúng/Sai).
function cv7991(bp, useShort) {
  const rows = (useShort ? bp.rows : bp.rowsNoShort) || [];
  const partCfg = Object.fromEntries((bp.parts || []).filter(p => useShort || p.dang !== "short_answer").map(p => [p.dang, p]));
  if (!useShort && partCfg.true_false) partCfg.true_false = { ...partCfg.true_false, label: "PHẦN II. Câu trắc nghiệm Đúng/Sai" };
  if (partCfg.essay) partCfg.essay = { ...partCfg.essay, label: useShort ? "PHẦN IV. Tự luận" : "PHẦN III. Tự luận" };
  return { rows: rows.map(r => ({ chu_de: "", ...r })), partCfg };
}

// Môn THPT: cấu trúc đề kiểm tra định kì theo Công văn 7991 dựng từ phần dùng chung _cv7991_thpt của exams.json.
function thptCv7991(bps, subject) {
  const t = bps && bps._cv7991_thpt, m = t && t.subjects && t.subjects[subject];
  if (!m) return null;
  return { cv: "7991", title: `Kiểm tra định kì – ${m.name}`, minutes: m.minutes || 45, useShort: !!m.useShort,
    parts: t.parts, rows: t.rows, rowsNoShort: t.rowsNoShort };
}

// Điểm tối đa của đề và tỉ lệ điểm theo mức độ, theo trắc nghiệm/tự luận (để kiểm tra ma trận).
function paperSummary(parts) {
  const lv = { nhan_biet: 0, thong_hieu: 0, van_dung: 0 };
  let tn = 0, tl = 0;
  for (const p of parts) for (const q of p.items) {
    const pts = p.dang === "true_false" ? (p.pointsPerQuestion || 1) : p.dang === "essay" ? Number(q.diem) || p.points || 1 : p.points || 0;
    if (lv[q.muc_do] !== undefined) lv[q.muc_do] += pts;
    if (p.dang === "essay") tl += pts; else tn += pts;
  }
  const r = x => Math.round(x * 100) / 100;
  return { total: r(tn + tl), tn: r(tn), tl: r(tl), nhan_biet: r(lv.nhan_biet), thong_hieu: r(lv.thong_hieu), van_dung: r(lv.van_dung) };
}

function bankStats(bank) {
  const out = {};
  for (const q of bank) {
    if (!MATRIX_DANG.includes(q.dang) || q.trang_thai === "nhap") continue;
    const k = [q.dang, q.chu_de || "", q.muc_do || ""].join("|");
    out[k] = (out[k] || 0) + 1;
  }
  return out;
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

// Máy chủ trong nước đặt DHS_DATA_DIR (thư mục data/ của kho) để đọc tệp tại chỗ thay vì tải qua mạng.
async function fetchJSON(url) {
  if (process.env.DHS_DATA_DIR && url.startsWith(SITE)) {
    const file = require("path").join(process.env.DHS_DATA_DIR, url.slice(SITE.length));
    try { return JSON.parse(await require("fs").promises.readFile(file, "utf8")); }
    catch (e) { if (e.code === "ENOENT") return null; throw e; }
  }
  const r = await fetch(url, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Không tải được ${url} (${r.status})`);
  return r.json();
}

const getAlias = mon => cached("spec", 300000, () => fetchJSON(SITE + "question-spec.json").then(x => x || {}))
  .then(s => (s.subjects && s.subjects[mon] && s.subjects[mon].alias) || {});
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
    const alias = await getAlias(mon);
    return prepareBank(raw.concat(add)).map(q => { const c = canonTopic(alias, q.chu_de); return c === q.chu_de ? q : { ...q, chu_de: c }; });
  });
}
function forgetBank(mon) { if (mon) delete cache["bank:" + mon]; else for (const k in cache) delete cache[k]; }

module.exports = { passageKey, forMock, canonTopic, getAlias, pickByLevel, prepareBank, groupByPassage, pickForPart, buildMock, buildPractice, buildFromMatrix, cv7991, thptCv7991, paperSummary, inScope, bankStats, stripEssaySet, cleanItem, getBlueprints, loadBank, forgetBank, shuffle };
