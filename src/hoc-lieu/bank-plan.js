// Mức độ thực tế của câu hỏi (từ bài làm của học sinh) và đề xuất loại bỏ, chỉnh sửa, bổ sung ngân hàng.
// Hàm thuần, kiểm thử bằng Node: node tools/test-de-xuat.mjs. Đề xuất chỉ để người duyệt quyết định, không tự đổi ngân hàng.
import { NGUONG } from "./item-analysis.js";
import { MUC_DO } from "./question-rules.js";

export const MUC = ["nhan_biet", "thong_hieu", "van_dung"];
// Quy ước của dayhocso (không phải ngưỡng pháp quy), sửa được trên trang.
export const QUY_UOC = {
  biet: 0.7,       // tỉ lệ đạt từ 70% trở lên: tương ứng Nhận biết
  vanDung: 0.4,    // dưới 40%: tương ứng Vận dụng; ở giữa: Thông hiểu
  minN: NGUONG.minN, // đủ để đề xuất sửa, đổi mức độ
  minLoai: 100,    // đủ để đề xuất loại bỏ
  heSo: 5,         // ngân hàng nên gấp mấy lần số câu của một đề
  moiChuDe: 20,    // số câu dùng được mỗi chủ đề
  tiLe: [4, 3, 3]
};

export const VIEC = {
  "loai": { label: "Loại bỏ", cls: "bad" },
  "kiem-dap-an": { label: "Kiểm tra đáp án ngay", cls: "bad" },
  "sua": { label: "Chỉnh sửa", cls: "accent" },
  "doi-muc": { label: "Đổi mức độ", cls: "accent" },
  "giu": { label: "Giữ nguyên", cls: "good" },
  "chua-du": { label: "Chưa đủ dữ liệu", cls: "grey" }
};

const so2 = x => x.toFixed(2).replace(".", ",");
const fmt = x => `${Math.round(x * 100)}%`;

// Mức độ theo kết quả làm bài: p là tỉ lệ đạt, [lo, hi] là khoảng tin cậy 95%.
export function mucThucTe(p, Q = QUY_UOC) {
  if (p === null || p === undefined) return "";
  return p >= Q.biet ? "nhan_biet" : p < Q.vanDung ? "van_dung" : "thong_hieu";
}
export function khoangTinCay(s) {
  if (s.p === null || !s.n) return null;
  // Câu mọi người cùng đúng hoặc cùng sai vẫn có sai số: dùng khoảng Wilson làm mức tối thiểu.
  const z = 1.96, n = s.n, d = 1 + z * z / n, mid = (s.p + z * z / (2 * n)) / d;
  const half = z * Math.sqrt(s.p * (1 - s.p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

// Câu giống hệt nhau trong cùng lớp (cùng đề bài, phương án hoặc ý, đoạn văn, hình). Chỉ bỏ qua khác biệt khoảng trắng:
// "m" và "M", dấu ngoặc trong công thức có thể đổi nghĩa nên không gộp.
const normStem = s => String(s || "").normalize("NFC").replace(/\s+/g, " ").trim();
const key = q => [q.dang, /^(on-tap|lop-\d+)$/.test(q.nhom) ? q.nhom : "on-tap", normStem(q.de), normStem(q.doan_van), q.so || "", (q.hinh || "").slice(0, 400) + (q.hinh || "").length,
  (q.lua_chon || []).map(normStem).sort().join("¦"), (q.hinh_pa || []).map(x => String(x).length + String(x).slice(-60)).join("¦"), (q.y || []).map(y => normStem(y.nd)).sort().join("¦")].join("‖");
export function trungNhau(bank, byId = new Map()) {
  const groups = new Map();
  for (const q of bank) {
    if (["essay_set", "doan_van"].includes(q.dang) || !normStem(q.de)) continue;
    const k = key(q);
    (groups.get(k) || groups.set(k, []).get(k)).push(q);
  }
  const out = new Map(); // mã câu nên bỏ → mã câu giữ lại
  const diem = q => { const s = byId.get(q.id) || {}; return (s.n >= 30 && s.D !== null ? s.D : 0) * 1000 + (s.n || 0) / 1000; };
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const sorted = g.slice().sort((a, b) => diem(b) - diem(a));
    sorted.slice(1).forEach(q => out.set(q.id, sorted[0].id));
  }
  return out;
}

// Đề xuất cho một câu. s: kết quả analyzeItem.
export function deXuat(q, s, { trung = null, Q = QUY_UOC, T = NGUONG } = {}) {
  const ci = khoangTinCay(s), muc = s.n >= Q.minN ? mucThucTe(s.p, Q) : "";
  const out = { id: q.id, chu_de: q.chu_de, dang: q.dang, muc_do: q.muc_do, nhom: q.nhom || "on-tap", n: s.n, p: s.p, ci, D: s.D, r: s.r, muc, viec: "giu", ly: [], lam: [], soBo: false };
  const ly = t => out.ly.push(t), lam = t => out.lam.push(t);
  if (trung) { out.viec = "loai"; ly(`Trùng nội dung với câu ${trung}.`); lam(`Giữ câu ${trung}, rút câu này.`); return out; }
  if (s.n < Q.minN || s.p === null) { out.viec = "chua-du"; ly(s.n ? `Mới có ${s.n} lượt, cần ${Q.minN}.` : "Chưa có học sinh nào làm."); return out; }

  out.soBo = s.n < Q.minLoai;

  // 1. Dấu hiệu sai đáp án: nhóm giỏi chọn phương án khác nhiều hơn, hoặc câu phân biệt ngược.
  const k = s.options && s.options.find(o => o.key);
  const hon = k && s.D < T.dpbDat ? s.options.filter(o => !o.key && o.hi !== null && o.hi > k.hi).sort((a, b) => b.hi - a.hi)[0] : null;
  const yAm = (s.tfItems || []).filter(t => t.D !== null && t.D < 0);
  // Ít lượt thì D của từng ý dao động mạnh: cần chênh lệch lớn hơn mới báo.
  const yAmRo = yAm.filter(t => t.D <= (s.n < Q.minLoai ? -0.25 : -0.1));
  const nguoc = s.D !== null && s.D < 0 && (s.r === null || s.r < 0);
  if (hon || nguoc || yAmRo.length) {
    out.viec = "kiem-dap-an";
    if (hon) { ly(`Nhóm điểm cao chọn ${"ABCD"[hon.i]} (${fmt(hon.hi)}) nhiều hơn đáp án ${"ABCD"[k.i]} (${fmt(k.hi)}).`); lam(`Giải lại câu; nếu ${"ABCD"[hon.i]} đúng thì sửa đáp án, nếu cả hai đều đúng thì viết lại phương án.`); }
    if (nguoc) { ly("Học sinh điểm thấp làm đúng nhiều hơn học sinh điểm cao."); if (!hon) lam("Giải lại câu, kiểm tra đáp án và cách hỏi."); }
    for (const t of yAmRo) { ly(`Ý ${"abcd"[t.i]}) phân biệt ngược.`); lam(`Kiểm tra lại giá trị Đúng/Sai và cách diễn đạt ý ${"abcd"[t.i]}).`); }
    return out;
  }

  // 2. Câu không còn giá trị đo: cực khó hoặc cực dễ và gần như không phân biệt, đã đủ nhiều lượt.
  const cuc = s.p > 0.95 && q.muc_do !== "nhan_biet" ? "de" : s.p < 0.1 ? "kho" : "";
  if (s.n >= Q.minLoai && cuc && s.D !== null && s.D < 0.1) {
    out.viec = "loai";
    ly(`${cuc === "de" ? "Gần như ai cũng làm đúng" : "Gần như không ai làm đúng"} (${fmt(s.p)}) và không phân biệt được học sinh (D = ${so2(s.D)}).`);
    lam("Rút khỏi ngân hàng, soạn câu khác cùng chủ đề và mức độ.");
    return out;
  }

  // 3. Câu cần sửa.
  const chet = (s.options || []).filter(o => !o.key && o.all < T.nhieuChet);
  // Câu rất dễ thì D thấp là bình thường: câu Nhận biết không coi là lỗi, câu gắn mức cao hơn thì xét đổi mức độ.
  const deHopLe = s.p > T.de && (q.muc_do === "nhan_biet" || s.D >= 0.1);
  if (s.D !== null && s.D < T.dpbDat && !deHopLe) { ly(`Độ phân biệt thấp (D = ${so2(s.D)}).`); lam("Viết lại phần hỏi cho rõ, bỏ dữ kiện gây nhiễu không cần thiết."); }
  if (s.p < T.quaKho) { ly(`Quá khó: chỉ đạt ${fmt(s.p)}.`); lam("Kiểm tra câu có vượt yêu cầu cần đạt không; bớt bước tính hoặc thêm dữ kiện."); }
  // Câu dễ thì phương án nào cũng ít người chọn nên không kết luận về phương án nhiễu.
  if (chet.length >= 2 && s.p <= T.de) { ly(`Phương án ${chet.map(o => "ABCD"[o.i]).join(", ")} gần như không ai chọn.`); lam("Thay bằng phương án dựa trên lỗi học sinh hay mắc."); }
  if (s.wrong && s.wrong[0] && s.wrong[0].pct >= T.saiChung) { ly(`${fmt(s.wrong[0].pct)} học sinh cùng ghi “${String(s.wrong[0].v).replace(".", ",")}”.`); lam("Kiểm tra đáp số, yêu cầu làm tròn, đơn vị."); }
  const yKho = (s.tfItems || []).filter(t => t.p !== null && t.p < 0.15);
  if (yKho.length) { ly(`Ý ${yKho.map(t => "abcd"[t.i] + ")").join(", ")} dưới 15% học sinh xác định đúng.`); lam("Xem lại cách diễn đạt của các ý này."); }
  if (out.ly.length) out.viec = "sua";

  // 4. Lệch mức độ: chỉ kết luận khi cả khoảng tin cậy nằm ngoài khoảng của mức đang gắn.
  if (MUC.includes(q.muc_do) && muc && muc !== q.muc_do) {
    const [a, b] = { nhan_biet: [Q.biet, 1.01], thong_hieu: [Q.vanDung, Q.biet], van_dung: [-0.01, Q.vanDung] }[q.muc_do];
    if (ci[1] < a || ci[0] >= b) {
      out.lech = true;
      ly(`Đang gắn ${MUC_DO[q.muc_do]} nhưng kết quả (${fmt(s.p)}) ứng với ${MUC_DO[muc]}.`);
      if (out.viec === "giu") { out.viec = "doi-muc"; lam(`Đối chiếu yêu cầu cần đạt; nếu phù hợp thì đổi sang ${MUC_DO[muc]}.`); }
    }
  }
  if (out.viec === "giu") out.soBo = false;
  if (out.viec === "giu") ly("Chưa thấy vấn đề.");
  return out;
}

// Chia một số câu theo tỉ lệ mức độ, tổng giữ nguyên.
export function chia(n, tiLe) {
  const sum = tiLe.reduce((a, x) => a + x, 0) || 1, raw = tiLe.map(x => n * x / sum), out = raw.map(Math.floor);
  raw.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, n - out.reduce((a, x) => a + x, 0)).forEach(([, i]) => out[i]++);
  return out;
}

// Nhu cầu theo cấu trúc đề. bp: bản mô tả đề của môn; nhom: lớp đang chọn ("" = ôn thi tốt nghiệp).
export function nhuCauDe(bp, useShort, Q = QUY_UOC) {
  if (!bp) return [];
  if (bp.rows) return ((useShort ? bp.rows : bp.rowsNoShort) || []).map(r => ({ dang: r.dang, muc_do: r.muc_do, phan: "", mot: r.count, can: r.count * Q.heSo }));
  return (bp.parts || []).flatMap(p => p.phan ? [{ dang: p.dang, muc_do: "", phan: p.phan, label: p.label, mot: p.count, can: p.count * Q.heSo }]
    : chia(p.count * Q.heSo, p.muc_do || Q.tiLe).map((can, i) => ({ dang: p.dang, muc_do: MUC[i], phan: "", mot: p.count, can })));
}

// Kế hoạch cả ngân hàng: đề xuất từng câu, ma trận mức độ khai báo × thực tế, phần cần bổ sung.
// topics: [{ id, name }] chủ đề của phạm vi đang xem (để thấy cả chủ đề chưa có câu nào).
export function keHoach(bank, items, { topics = [], bp = null, useShort = true, Q = QUY_UOC } = {}) {
  const byId = new Map(items.map(s => [s.id, s]));
  const qs = bank.filter(q => byId.has(q.id));
  const trung = trungNhau(qs, byId);
  const list = qs.map(q => deXuat(q, byId.get(q.id), { trung: trung.get(q.id), Q }));
  const dem = Object.fromEntries(Object.keys(VIEC).map(k => [k, list.filter(x => x.viec === k).length]));

  // Ma trận: hàng là mức đang gắn, cột là mức theo kết quả (chỉ câu đủ lượt).
  const maTran = Object.fromEntries(MUC.map(a => [a, Object.fromEntries(MUC.map(b => [b, 0]))]));
  let du = 0, khop = 0;
  for (const x of list) if (x.muc && maTran[x.muc_do]) { du++; maTran[x.muc_do][x.muc]++; if (x.muc === x.muc_do) khop++; }

  // Câu còn dùng được: không tính câu đề xuất loại hoặc nghi sai đáp án.
  const bo = new Set(list.filter(x => ["loai", "kiem-dap-an"].includes(x.viec)).map(x => x.id));
  const conLai = qs.filter(q => !bo.has(q.id));
  const de = nhuCauDe(bp, useShort, Q).map(r => {
    const loc = a => a.filter(q => q.dang === r.dang && (!r.muc_do || q.muc_do === r.muc_do) && (!r.phan || q.phan === r.phan)).length;
    const co = loc(qs), dung = loc(conLai);
    return { ...r, co, dung, thieu: Math.max(0, r.can - dung) };
  });
  const may = a => a.filter(q => ["mcq", "true_false", "short_answer"].includes(q.dang));
  // Chủ đề cũ (cu) đã tách sang các chương khác: không yêu cầu soạn thêm.
  const cu = new Set(topics.filter(t => t.cu).map(t => t.id));
  const names = new Map(topics.filter(t => !t.cu).map(t => [t.id, t.name]));
  for (const q of qs) if (q.chu_de && !cu.has(q.chu_de) && !names.has(q.chu_de)) names.set(q.chu_de, q.chu_de);
  const can = chia(Q.moiChuDe, Q.tiLe);
  const chuDe = [...names].map(([id, name]) => {
    const co = may(qs).filter(q => q.chu_de === id), dung = may(conLai).filter(q => q.chu_de === id);
    const o = MUC.map((m, i) => { const c = dung.filter(q => q.muc_do === m).length; return { muc_do: m, can: can[i], dung: c, thieu: Math.max(0, can[i] - c) }; });
    return { id, name, co: co.length, dung: dung.length, o, thieu: o.reduce((a, x) => a + x.thieu, 0) };
  }).sort((a, b) => b.thieu - a.thieu);
  return { list, dem, maTran, du, khop, de, chuDe, thieuChuDe: chuDe.reduce((a, x) => a + x.thieu, 0), thieuDe: de.reduce((a, x) => a + x.thieu, 0) };
}
