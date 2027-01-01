// Phân tích chất lượng câu hỏi theo lí thuyết khảo thí cổ điển (CTT) từ các lượt làm bài đã chấm.
// Hàm thuần, không phụ thuộc trình duyệt, để kiểm thử được bằng Node.
import { gradeQuestion, normalizeShort } from "../kiem-tra/grading.js";

// Ngưỡng đánh giá. Độ phân biệt theo thang Ebel (1972); độ khó p là tỉ lệ điểm đạt được.
export const NGUONG = {
  minN: 30,          // dưới số lượt này: kết quả chỉ để tham khảo
  quaKho: 0.2,       // p < 0,2: quá khó
  kho: 0.4,
  de: 0.8,
  quaDe: 0.9,        // p > 0,9: quá dễ
  dpbRatTot: 0.4, dpbTot: 0.3, dpbDat: 0.2, // D ≥ 0,4 rất tốt; 0,3–0,39 tốt; 0,2–0,29 tạm được; < 0,2 kém
  nhieuChet: 0.05,   // phương án nhiễu được chọn dưới 5%: không có tác dụng
  saiChung: 0.25     // trả lời ngắn: một đáp số sai chiếm ≥ 25% số lượt
};

export const MUC_DO = { nhan_biet: "Nhận biết", thong_hieu: "Thông hiểu", van_dung: "Vận dụng" };
export const DANG = { mcq: "Nhiều lựa chọn", true_false: "Đúng/Sai", short_answer: "Trả lời ngắn", essay: "Tự luận" };

const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
function sd(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}
function pearson(xs, ys) {
  const n = xs.length;
  if (n < 5) return null;
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
const r3 = x => x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 1000) / 1000;

function parseResponses(a) {
  if (!a.responses) return {};
  if (typeof a.responses === "object") return a.responses;
  try { return JSON.parse(a.responses); } catch (e) { return {}; }
}

// Gom dữ liệu từng câu: điểm câu (0–1), tổng điểm bài (0–1), điểm phần còn lại, câu trả lời.
// Mỗi học sinh chỉ tính lần đầu gặp câu đó (làm lại thì đã biết đáp án, tỉ lệ đúng bị đẩy lên).
// doiLuc: mã câu → thời điểm sửa nội dung; bỏ các lượt làm bản cũ của câu.
const thoiDiem = a => { const t = a.submittedAt; return t && t.toMillis ? t.toMillis() : Number(t) || 0; };
export function collect(attempts, doiLuc = new Map()) {
  const rec = new Map(), gap = new Set();
  let used = 0;
  for (const a of attempts.slice().sort((x, y) => thoiDiem(x) - thoiDiem(y))) {
    if (a.pending || !a.max || !Array.isArray(a.detail) || !a.detail.length) continue;
    used++;
    const resp = parseResponses(a);
    const total = a.earned / a.max;
    for (const d of a.detail) {
      if (d.earned === null || d.earned === undefined || !d.max) continue;
      const doi = doiLuc.get(d.id);
      if (doi && thoiDiem(a) && thoiDiem(a) < doi) continue;
      if (a.uid) { const k = a.uid + "|" + d.id; if (gap.has(k)) continue; gap.add(k); }
      const restMax = a.max - d.max;
      const r = { f: d.earned / d.max, total, rest: restMax > 0 ? (a.earned - d.earned) / restMax : null, resp: resp[d.id], items: a.detail.length };
      if (!rec.has(d.id)) rec.set(d.id, []);
      rec.get(d.id).push(r);
    }
  }
  return { rec, used };
}

// Phân tích một câu hỏi từ danh sách bản ghi.
export function analyzeItem(q, rows, T = NGUONG) {
  const n = rows.length;
  const out = { id: q.id, chu_de: q.chu_de, muc_do: q.muc_do, dang: q.dang, n, p: null, D: null, r: null, flags: [], rating: "chua-du", options: null, tfItems: null, wrong: null };
  if (!n) { out.rating = "chua-dung"; return out; }
  const fs = rows.map(x => x.f);
  out.p = r3(mean(fs));
  // Nhóm cao, nhóm thấp: 27% số lượt có tổng điểm cao nhất, thấp nhất.
  const sorted = rows.slice().sort((a, b) => b.total - a.total);
  const k = n >= 4 ? Math.max(1, Math.round(n * 0.27)) : 0;
  const hi = k ? sorted.slice(0, k) : [], lo = k ? sorted.slice(-k) : [];
  if (k) out.D = r3(mean(hi.map(x => x.f)) - mean(lo.map(x => x.f)));
  const withRest = rows.filter(x => x.rest !== null);
  out.r = r3(pearson(withRest.map(x => x.f), withRest.map(x => x.rest)));

  if (q.dang === "mcq" && Array.isArray(q.lua_chon)) {
    const count = list => {
      const c = q.lua_chon.map(() => 0); let blank = 0;
      for (const x of list) {
        const v = x.resp;
        if (v === undefined || v === null || v === "") blank++;
        else if (c[Number(v)] !== undefined) c[Number(v)]++;
      }
      const tot = list.length || 1;
      return { pct: c.map(v => v / tot), blank: blank / tot };
    };
    const all = count(rows), up = count(hi), down = count(lo);
    out.options = q.lua_chon.map((text, i) => ({ i, text, key: i === Number(q.dap_an), all: r3(all.pct[i]), hi: k ? r3(up.pct[i]) : null, lo: k ? r3(down.pct[i]) : null }));
    out.blank = r3(all.blank);
  }
  if (q.dang === "true_false" && Array.isArray(q.y)) {
    out.tfItems = q.y.map((it, i) => {
      const ok = list => mean(list.map(x => Array.isArray(x.resp) && x.resp[i] !== null && x.resp[i] !== undefined && Boolean(x.resp[i]) === Boolean(it.dung) ? 1 : 0));
      return { i, text: it.nd, dung: it.dung, p: r3(ok(rows)), D: k ? r3(ok(hi) - ok(lo)) : null };
    });
  }
  if (q.dang === "short_answer") {
    const freq = {};
    let answered = 0;
    for (const x of rows) {
      const v = normalizeShort(x.resp);
      if (!v) continue;
      answered++;
      if (!gradeQuestion(q, x.resp).correct) freq[v] = (freq[v] || 0) + 1;
    }
    out.wrong = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([v, c]) => ({ v, c, pct: r3(c / n) }));
    out.blank = r3(1 - answered / n);
  }
  out.flags = flagsFor(q, out, T);
  out.rating = rate(out, T);
  return out;
}

function flagsFor(q, s, T) {
  const f = [];
  const add = (level, text) => f.push({ level, text });
  if (s.n < T.minN) add("info", `Mới có ${s.n} lượt làm, cần ít nhất ${T.minN} lượt để kết luận.`);
  if (s.p !== null && s.p < T.quaKho) add("warn", "Quá khó: dưới 20% học sinh làm đúng.");
  if (s.p !== null && s.p > T.quaDe) add("warn", "Quá dễ: trên 90% học sinh làm đúng, ít giá trị phân loại.");
  if (s.D !== null && s.D < 0) add("bad", "Độ phân biệt âm: nhóm điểm thấp làm đúng nhiều hơn nhóm điểm cao. Kiểm tra lại đáp án hoặc cách hỏi.");
  else if (s.D !== null && s.D < T.dpbDat) add("warn", "Độ phân biệt kém (D < 0,2): câu hỏi không tách được học sinh giỏi và học sinh yếu.");
  if (s.r !== null && s.r < 0 && !(s.D !== null && s.D < 0)) add("bad", "Tương quan với phần còn lại của bài âm.");
  if (s.options) {
    const key = s.options.find(o => o.key);
    for (const o of s.options) {
      if (o.key) continue;
      const L = "ABCD"[o.i];
      if (s.n >= 10 && o.all < T.nhieuChet) add("info", `Phương án nhiễu ${L} gần như không ai chọn (${Math.round(o.all * 100)}%), nên thay phương án hợp lí hơn.`);
      // Nhóm điểm cao chọn phương án nhiễu nhiều hơn đáp án: nghiêm trọng khi câu không còn phân biệt được.
      if (o.hi !== null && key && o.hi > key.hi) add(s.D !== null && s.D >= T.dpbDat ? "warn" : "bad", `Nhóm điểm cao chọn ${L} nhiều hơn đáp án. Có thể đáp án sai hoặc phương án ${L} cũng đúng.`);
      else if (o.hi !== null && o.lo !== null && o.hi > o.lo && o.hi >= 0.1) add("warn", `Phương án nhiễu ${L} thu hút nhóm điểm cao nhiều hơn nhóm điểm thấp: xem lại cách diễn đạt.`);
    }
  }
  if (s.tfItems) for (const it of s.tfItems) {
    if (it.D !== null && it.D < 0) add("bad", `Ý ${"abcd"[it.i]}) có độ phân biệt âm: kiểm tra lại mệnh đề Đúng/Sai.`);
    if (it.p !== null && it.p < 0.15 && s.n >= 10) add("warn", `Ý ${"abcd"[it.i]}) rất ít học sinh xác định đúng (${Math.round(it.p * 100)}%).`);
  }
  if (s.wrong && s.wrong[0] && s.wrong[0].pct >= T.saiChung) add("warn", `Nhiều học sinh cùng ghi “${s.wrong[0].v.replace(".", ",")}” (${Math.round(s.wrong[0].pct * 100)}%). Kiểm tra đáp án, yêu cầu làm tròn hoặc cách ghi đáp số.`);
  // Đối chiếu mức độ thiết kế với kết quả thực tế.
  if (s.p !== null && s.n >= T.minN) {
    if (q.muc_do === "nhan_biet" && s.p < T.kho) add("info", "Câu gắn mức Nhận biết nhưng tỉ lệ làm đúng thấp: xem lại mức độ hoặc cách hỏi.");
    if (q.muc_do === "van_dung" && s.p > T.de) add("info", "Câu gắn mức Vận dụng nhưng phần lớn học sinh làm đúng: có thể nên hạ mức độ.");
  }
  return f;
}

// Xếp loại câu hỏi.
export const RATING = {
  "chua-dung": { label: "Chưa có dữ liệu", cls: "grey" },
  "chua-du": { label: "Chưa đủ dữ liệu", cls: "grey" },
  "loai": { label: "Rà soát ngay", cls: "bad" },
  "kem": { label: "Cần sửa", cls: "accent" },
  "tam": { label: "Tạm được", cls: "" },
  "tot": { label: "Tốt", cls: "good" },
  "rat-tot": { label: "Rất tốt", cls: "good" }
};
function rate(s, T) {
  if (!s.n) return "chua-dung";
  if (s.flags.some(f => f.level === "bad")) return "loai";
  if (s.n < T.minN || s.D === null) return "chua-du";
  if (s.D < T.dpbDat || s.p < T.quaKho || s.p > T.quaDe) return "kem";
  if (s.D < T.dpbTot) return "tam";
  if (s.D < T.dpbRatTot) return "tot";
  return "rat-tot";
}

export function difficultyLabel(p, T = NGUONG) {
  if (p === null || p === undefined) return "–";
  if (p < T.quaKho) return "Quá khó";
  if (p < T.kho) return "Khó";
  if (p <= T.de) return "Vừa sức";
  if (p <= T.quaDe) return "Dễ";
  return "Quá dễ";
}

// Phân tích toàn bộ ngân hàng của một môn.
export function analyzeBank(bank, attempts, T = NGUONG) {
  const { rec, used } = collect(attempts, new Map(bank.filter(q => q.noi_dung_luc).map(q => [q.id, q.noi_dung_luc])));
  const items = bank.filter(q => q.dang !== "essay_set" && q.dang !== "doan_van").map(q => analyzeItem(q, rec.get(q.id) || [], T));
  const tally = {};
  for (const it of items) tally[it.rating] = (tally[it.rating] || 0) + 1;
  return { items, attempts: used, tally };
}

// Thống kê điểm của các lượt làm bài (thang 10).
export function scoreStats(attempts) {
  const xs = attempts.filter(a => !a.pending && typeof a.score10 === "number").map(a => a.score10);
  const sorted = xs.slice().sort((a, b) => a - b);
  const q = t => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(t * (sorted.length - 1) + 0.5))] : null;
  const bins = Array.from({ length: 10 }, () => 0);
  for (const x of xs) bins[Math.min(9, Math.floor(x))]++;
  return { n: xs.length, mean: r3(mean(xs)), sd: r3(sd(xs)), min: sorted[0] ?? null, median: q(0.5), max: sorted[sorted.length - 1] ?? null, bins };
}

// Độ tin cậy Cronbach's alpha (với câu 0/1 chính là KR-20) cho đề cố định:
// chỉ tính trên các lượt làm cùng một bộ câu hỏi (kì thi do nhà trường tổ chức).
export function cronbachAlpha(attempts) {
  const rows = attempts.filter(a => !a.pending && Array.isArray(a.detail) && a.detail.length);
  if (rows.length < 10) return null;
  const ids = rows[0].detail.map(d => d.id).sort();
  const same = rows.filter(a => a.detail.length === ids.length && a.detail.map(d => d.id).sort().every((x, i) => x === ids[i]));
  if (same.length < 10 || ids.length < 2) return null;
  const score = (a, id) => { const d = a.detail.find(x => x.id === id); return d && d.earned !== null ? d.earned : 0; };
  const itemVar = ids.map(id => sd(same.map(a => score(a, id))) ** 2).reduce((a, b) => a + b, 0);
  const totVar = sd(same.map(a => ids.reduce((s, id) => s + score(a, id), 0))) ** 2;
  if (!totVar) return null;
  const k = ids.length;
  return { alpha: r3(k / (k - 1) * (1 - itemVar / totVar)), n: same.length, k };
}

export function alphaLabel(a) {
  if (a === null || a === undefined) return "–";
  if (a >= 0.9) return "Rất cao";
  if (a >= 0.8) return "Tốt";
  if (a >= 0.7) return "Chấp nhận được";
  if (a >= 0.6) return "Thấp";
  return "Không đạt";
}

// Cơ cấu ngân hàng: số câu theo chủ đề × mức độ × dạng, phân bố đáp án, mức đáp ứng bản mô tả đề.
export function bankStructure(bank, blueprint) {
  const qs = bank.filter(q => q.dang !== "essay_set" && q.dang !== "doan_van");
  const topics = {}, levels = {}, types = {};
  for (const q of qs) {
    const t = topics[q.chu_de] = topics[q.chu_de] || { total: 0, nhan_biet: 0, thong_hieu: 0, van_dung: 0, mcq: 0, true_false: 0, short_answer: 0 };
    t.total++; t[q.muc_do] = (t[q.muc_do] || 0) + 1; t[q.dang] = (t[q.dang] || 0) + 1;
    levels[q.muc_do] = (levels[q.muc_do] || 0) + 1;
    types[q.dang] = (types[q.dang] || 0) + 1;
  }
  const keys = [0, 0, 0, 0];
  for (const q of qs) if (q.dang === "mcq" && keys[q.dap_an] !== undefined) keys[q.dap_an]++;
  const supply = (blueprint && blueprint.parts || []).map(p => {
    const pool = qs.filter(q => q.dang === p.dang && (!p.phan || q.phan === p.phan) && !["lop-10", "lop-11"].includes(q.nhom));
    const groups = new Set(pool.map(q => q.nhom).filter(x => x && !/^(on-tap|lop-\d+)$/.test(x))).size;
    return { label: p.label, need: p.count, have: pool.length, groups, ratio: p.count ? r3(pool.length / p.count) : null };
  });
  return { total: qs.length, topics, levels, types, keys, supply };
}
