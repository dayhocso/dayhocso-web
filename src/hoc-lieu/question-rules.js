// Quy tắc câu hỏi bổ sung: kiểm tra, đổi về định dạng ngân hàng, đọc dòng của tệp Excel tải lên.
// Hàm thuần (không gọi Firebase) để kiểm thử được bằng Node: node tools/test-bo-sung.mjs

export const MUC_DO = { nhan_biet: "Nhận biết", thong_hieu: "Thông hiểu", van_dung: "Vận dụng" };
export const DANG = { mcq: "Nhiều lựa chọn", true_false: "Đúng/Sai", short_answer: "Trả lời ngắn", essay: "Tự luận", essay_set: "Đề tự luận (đọc hiểu + viết)" };
export const PHAN_VAN = { "doc-hieu": "Đọc hiểu", viet: "Viết" };
// Phần đề thi thử Tiếng Anh nhận câu đơn lẻ (không có đoạn văn).
export const ANH_PHAN = { "": "Không – chỉ dùng cho Tự đánh giá", "sap-xep": "Câu 13–17. Sắp xếp câu" };

// Bỏ dấu, viết thường, gộp khoảng trắng: để so khớp tên môn, chủ đề, mức độ gõ tay trong Excel.
export const fold = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const normStem = s => String(s || "").toLowerCase().replace(/\s+/g, " ").replace(/[$\\{}]/g, "").trim();

// Lớp: các nhóm của mục ÔN LUYỆN. Ôn tập là ôn thi tốt nghiệp nên tính là lớp 12.
// Môn THCS (question-spec.json, cap "thcs") dùng các lớp 6–9, có mã môn riêng nên không lẫn vào ngân hàng THPT.
export const GROUPS = [
  { id: "on-tap", name: "Ôn tập (ôn thi tốt nghiệp)", short: "Ôn tập", lop: 12, cap: "thpt" },
  { id: "lop-10", name: "Lớp 10", short: "Lớp 10", lop: 10, cap: "thpt" },
  { id: "lop-11", name: "Lớp 11", short: "Lớp 11", lop: 11, cap: "thpt" },
  { id: "lop-12", name: "Lớp 12", short: "Lớp 12", lop: 12, cap: "thpt" },
  { id: "lop-6", name: "Lớp 6", short: "Lớp 6", lop: 6, cap: "thcs" },
  { id: "lop-7", name: "Lớp 7", short: "Lớp 7", lop: 7, cap: "thcs" },
  { id: "lop-8", name: "Lớp 8", short: "Lớp 8", lop: 8, cap: "thcs" },
  { id: "lop-9", name: "Lớp 9", short: "Lớp 9", lop: 9, cap: "thcs" }
];
const THPT_GROUPS = GROUPS.filter(g => g.cap === "thpt");
// Các lớp của một môn (môn THCS: lớp 6–9; môn THPT: Ôn tập, lớp 10–12).
export const groupsOf = s => s && s.cap === "thcs" ? GROUPS.filter(g => g.cap === "thcs") : THPT_GROUPS;
export const groupOf = id => GROUPS.find(g => g.id === id) || GROUPS[0];
// Câu trong tệp ngân hàng có sẵn không ghi nhóm: thuộc Ôn tập.
export const nhomOf = q => q.nhom || "on-tap";

// Môn bổ sung được: mọi môn của nhóm Ôn tập, kèm dạng câu và chủ đề theo từng lớp (nhóm của ÔN LUYỆN).
// Chủ đề của một nhóm = chuyên đề trong catalog của môn ở nhóm đó + danh sách trong question-spec.json
// + chuyên đề thêm trên web (Firestore topics/, theo mã môn của nhóm, ví dụ "li-10"). Nhóm trống thì dùng chủ đề của Ôn tập.
// catalogGroups: catalog.groups (hoặc chỉ danh sách môn của Ôn tập, như các bản trước).
export function buildSubjects(catalogGroups, spec, dbTopics = []) {
  const groups = Array.isArray(catalogGroups) && catalogGroups[0] && catalogGroups[0].subjects ? catalogGroups : [{ id: "on-tap", subjects: catalogGroups }];
  const onTap = (groups.find(g => g.id === "on-tap") || groups[0]).subjects;
  // Môn THCS: khai báo trong question-spec.json (cap "thcs", groups: { "lop-9": [chủ đề] }), không cần có trong catalog.
  const thcs = Object.entries(spec.subjects).filter(([, sp]) => sp.cap === "thcs").map(([id, sp]) => {
    const byGroup = {};
    for (const g of groupsOf({ cap: "thcs" })) {
      const list = [];
      const add = t => { if (t && t.id && !list.some(x => x.id === t.id)) list.push({ id: t.id, name: t.name }); };
      ((sp.groups || {})[g.id] || []).forEach(add);
      dbTopics.filter(t => t.subjectId === id && (t.nhom || "lop-9") === g.id).forEach(add);
      byGroup[g.id] = list;
    }
    const topics = [];
    for (const g of groupsOf({ cap: "thcs" })) for (const t of byGroup[g.id]) if (!topics.some(x => x.id === t.id)) topics.push(t);
    return { id, name: sp.name || id, cap: "thcs", dang: sp.dang, groups: byGroup, topics, hasFile: false };
  });
  return onTap.filter(s => spec.subjects[s.id]).map(s => {
    const sp = spec.subjects[s.id], alias = sp.alias || {};
    const byGroup = {};
    for (const g of THPT_GROUPS) {
      const cg = groups.find(x => x.id === g.id);
      const num = g.id === "on-tap" ? "" : g.id.slice(4);
      const gs = cg && cg.subjects.find(x => x.id === (num ? `${s.id}-${num}` : s.id));
      const list = [];
      // Mã trùng chủ đề được quy về một mã chung (alias) nên mỗi chủ đề chỉ hiện một lần.
      const add = t => { const id = t && canonTopic({ alias }, t.id); if (id && !list.some(x => x.id === id)) list.push({ id, name: t.name, ...(t.cu ? { cu: true } : {}) }); };
      (gs && gs.topics || []).forEach(add);
      (g.id === "on-tap" ? (list.length ? [] : sp.topics || []) : (sp.groups || {})[g.id] || []).forEach(add);
      dbTopics.filter(t => t.subjectId === (gs ? gs.id : s.id)).forEach(add);
      byGroup[g.id] = list;
    }
    for (const g of THPT_GROUPS) if (!byGroup[g.id].length) byGroup[g.id] = byGroup["on-tap"].slice();
    const topics = [];
    for (const g of THPT_GROUPS) for (const t of byGroup[g.id]) if (!topics.some(x => x.id === t.id)) topics.push(t);
    return { id: s.id, name: s.name, cap: "thpt", dang: sp.dang, groups: byGroup, topics, alias, hasFile: !!s.bank };
  }).concat(thcs);
}
// Mã chủ đề cũ hoặc trùng → mã dùng chung (question-spec.json, alias).
export const canonTopic = (subject, id) => ((subject && subject.alias || {})[id] || {}).to || id;
export const topicsOf = (subject, nhom) => subject ? (subject.groups[nhom || "on-tap"] || (subject.cap === "thcs" ? [] : subject.topics)) : [];

const MUC_ALIAS = { "nhan biet": "nhan_biet", nb: "nhan_biet", biet: "nhan_biet", "thong hieu": "thong_hieu", th: "thong_hieu", hieu: "thong_hieu", "van dung": "van_dung", vd: "van_dung", "van dung cao": "van_dung", vdc: "van_dung" };
const DANG_ALIAS = {
  mcq: "mcq", "nhieu lua chon": "mcq", "trac nghiem nhieu lua chon": "mcq", "nhieu phuong an": "mcq", "trac nghiem": "mcq", tn: "mcq", "4 lua chon": "mcq",
  "true false": "true_false", "dung sai": "true_false", "d s": "true_false", ds: "true_false", "trac nghiem dung sai": "true_false",
  "short answer": "short_answer", "tra loi ngan": "short_answer", tln: "short_answer", "trac nghiem tra loi ngan": "short_answer",
  essay: "essay", "tu luan": "essay", tl: "essay"
};
export const parseMucDo = v => MUC_ALIAS[fold(v)] || (MUC_DO[v] ? v : "");
export const parseDang = v => DANG_ALIAS[fold(v)] || (DANG[v] ? v : "");
export function findSubject(subjects, v) {
  const f = fold(v);
  return subjects.find(s => s.id === String(v).trim().toLowerCase() || fold(s.name) === f || fold(s.id) === f) || null;
}
export function findTopic(subject, v, nhom) {
  const f = fold(v);
  if (!f) return null;
  const list = nhom ? topicsOf(subject, nhom) : subject.topics;
  // Tên chủ đề có thể kèm "Chương IV." đứng trước: gõ có hay không có phần này đều khớp.
  const bare = n => fold(n).replace(/^chuong [ivxl]+ /, "");
  const id = canonTopic(subject, String(v).trim());
  const old = Object.values(subject.alias || {}).find(a => fold(a.name) === f || bare(a.name) === f);
  return list.find(t => t.id === id || fold(t.name) === f || bare(t.name) === f)
    || (old && list.find(t => t.id === old.to))
    || list.find(t => fold(t.name).startsWith(f) || bare(t.name).startsWith(f)) || null;
}
// "Ôn tập", "ôn thi", "Lớp 10", "10", 11 → mã nhóm; ô trống → Ôn tập; không đọc được → "".
export function parseNhom(v) {
  const f = fold(v).replace(/^lop ?/, "");
  if (!f) return "on-tap";
  if (/^(on tap|on thi|ot|on tap on thi.*|on tap .*)$/.test(f)) return "on-tap";
  const m = f.match(/^(6|7|8|9|10|11|12)$/);
  return m ? "lop-" + m[1] : "";
}
// "Đ", "S", "Đúng", "Sai", "T", "F", "1", "0" → true/false; không đọc được → null.
export function parseTF(v) {
  const f = fold(v);
  if (["d", "dung", "t", "true", "1", "x"].includes(f)) return true;
  if (["s", "sai", "f", "false", "0"].includes(f)) return false;
  return null;
}
const num = v => typeof v === "number" ? v : Number(String(v ?? "").trim().replace(",", "."));

// Hình của câu hỏi: hinh (đề), hinh_lg (lời giải, không gửi cho học sinh khi thi), hinh_pa (4 phương án trắc nghiệm).
// Lưu ngay trong câu dưới dạng ảnh nhúng (data:image/...), mỗi hình tối đa IMG_MAX kí tự, cả câu tối đa IMG_TOTAL.
export const IMG_MAX = 300000, IMG_TOTAL = 700000;
const IMG_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$|^data:image\/svg\+xml(;base64)?,/;
const imgsOf = q => [q.hinh, q.hinh_lg, ...(Array.isArray(q.hinh_pa) ? q.hinh_pa : [])].filter(x => x);
function imageErrors(q) {
  const e = [];
  const list = imgsOf(q);
  if (list.some(x => typeof x !== "string" || !IMG_RE.test(x))) e.push("Hình không hợp lệ (chỉ nhận PNG, JPEG, WebP, GIF hoặc SVG).");
  if (list.some(x => String(x).length > IMG_MAX)) e.push("Có hình quá lớn; hãy dùng ảnh nhỏ hơn (tối đa khoảng 220 KB mỗi hình).");
  if (list.reduce((t, x) => t + String(x).length, 0) > IMG_TOTAL) e.push("Tổng dung lượng hình của câu quá lớn (tối đa khoảng 500 KB).");
  if (q.hinh_pa && (!Array.isArray(q.hinh_pa) || q.hinh_pa.length !== 4)) e.push("Hình phương án cần đúng 4 ô (để trống ô không có hình).");
  return e;
}

// Kiểm tra một câu (dạng ngân hàng). Trả về danh sách lỗi; rỗng là hợp lệ.
export function validate(q, subject) {
  const e = imageErrors(q);
  if (!subject) e.push("Môn không có trong danh mục.");
  if (subject && !subject.dang.includes(q.dang)) e.push(`Môn ${subject.name} không dùng dạng "${DANG[q.dang] || q.dang || "?"}".`);
  if (!groupsOf(subject).some(g => g.id === nhomOf(q))) e.push(`Lớp không hợp lệ (${groupsOf(subject).map(g => g.short).join(", ")}).`);
  if (subject && !topicsOf(subject, nhomOf(q)).some(t => t.id === q.chu_de)) e.push(`Chưa chọn chủ đề (hoặc chủ đề không có trong danh mục ${subject.name} – ${groupOf(nhomOf(q)).short}).`);
  if (q.dang === "essay_set") {
    if (!String(q.tieu_de || "").trim()) e.push("Chưa nhập tên đề.");
    if (!String(q.doan_trich || "").trim()) e.push("Chưa nhập văn bản đọc hiểu.");
    const cau = q.cau || [];
    if (cau.length !== 7) e.push("Đề Ngữ văn cần 7 câu: 5 câu đọc hiểu, 2 câu viết.");
    cau.forEach((c, i) => {
      if (!String(c.hoi || "").trim()) e.push(`Câu ${i + 1}: chưa nhập yêu cầu.`);
      if (!String(c.huong_dan || "").trim()) e.push(`Câu ${i + 1}: chưa nhập hướng dẫn chấm.`);
      if (!(c.diem > 0)) e.push(`Câu ${i + 1}: điểm phải lớn hơn 0.`);
    });
    const s = cau.reduce((t, c) => t + (Number(c.diem) || 0), 0);
    if (cau.length && Math.abs(s - 10) > 1e-9) e.push(`Tổng điểm là ${String(s).replace(".", ",")}, cần đúng 10.`);
    return e;
  }
  if (!MUC_DO[q.muc_do]) e.push("Chưa chọn mức độ.");
  if (!String(q.de || "").trim()) e.push("Chưa nhập đề bài.");
  if (q.dang === "mcq") {
    const o = (q.lua_chon || []).map(x => String(x ?? "").trim());
    if (o.length !== 4 || o.some(x => !x)) e.push("Cần đủ 4 phương án A, B, C, D.");
    else if (new Set(o).size !== 4) e.push("Có phương án trùng nhau.");
    if (!(q.dap_an >= 0 && q.dap_an <= 3)) e.push("Chưa có đáp án đúng (A, B, C hoặc D).");
  } else if (q.dang === "true_false") {
    if (!Array.isArray(q.y) || q.y.length !== 4 || q.y.some(y => !String(y.nd || "").trim())) e.push("Cần đủ 4 ý a, b, c, d.");
    if ((q.y || []).some(y => typeof y.dung !== "boolean")) e.push("Mỗi ý cần có đáp án Đúng hoặc Sai.");
  } else if (q.dang === "short_answer") {
    const a = [].concat(q.dap_an || []).filter(x => String(x).trim());
    if (!a.length) e.push("Chưa có đáp số.");
    // Phiếu trả lời từ năm 2025: 4 ô, tính cả dấu "-" và dấu phẩy.
    for (const x of a) if (String(x).replace(".", ",").length > 4) e.push(`Đáp số "${String(x).replace(".", ",")}" dài hơn 4 kí tự của phiếu trả lời.`);
    if (q.sai_so !== undefined && q.sai_so !== "" && !(Number(q.sai_so) >= 0)) e.push("Sai số phải là số không âm.");
  } else if (q.dang === "essay") {
    if (q.diem !== undefined && q.diem !== "" && !(Number(q.diem) > 0)) e.push("Điểm của câu tự luận phải lớn hơn 0.");
  } else if (!e.length) e.push("Chưa chọn dạng câu hỏi.");
  if (!String(q.loi_giai || "").trim()) e.push(q.dang === "essay" ? "Chưa nhập hướng dẫn chấm." : "Chưa nhập lời giải.");
  return e;
}

// Câu hỏi dạng ngân hàng (bỏ các trường quản lí).
export function toBankItem(q) {
  const nhom = nhomOf(q);
  const out = { id: q.id, mon: q.mon, nhom, lop: groupOf(nhom).lop, chu_de: q.chu_de, dang: q.dang };
  if (q.dang === "essay_set") {
    Object.assign(out, {
      tieu_de: String(q.tieu_de || "").trim(), the_loai: String(q.the_loai || "").trim(),
      doan_trich: String(q.doan_trich || "").trim(), nguon: String(q.nguon || "").trim(),
      cau: (q.cau || []).map((c, i) => ({ id: "c" + (i + 1), phan: c.phan, diem: Number(c.diem), hoi: String(c.hoi).trim(), huong_dan: String(c.huong_dan).trim() }))
    });
  } else {
    out.muc_do = q.muc_do;
    out.de = String(q.de || "").trim();
    if (q.dang === "mcq") { out.lua_chon = q.lua_chon.map(x => String(x).trim()); out.dap_an = Number(q.dap_an); }
    if (q.dang === "true_false") out.y = q.y.map(y => ({ nd: String(y.nd).trim(), dung: y.dung }));
    if (q.dang === "short_answer") { out.dap_an = [].concat(q.dap_an); if (q.sai_so !== undefined && q.sai_so !== "" && Number(q.sai_so) > 0) out.sai_so = Number(q.sai_so); }
    if (q.dang === "essay" && Number(q.diem) > 0) out.diem = Number(q.diem);
    if (q.hinh) out.hinh = q.hinh;
    if (q.hinh_lg) out.hinh_lg = q.hinh_lg;
    if (q.dang === "mcq" && Array.isArray(q.hinh_pa) && q.hinh_pa.some(x => x)) out.hinh_pa = q.hinh_pa.map(x => x || "");
    if (q.phan) out.phan = q.phan;
    if (q.dang === "mcq" && q.khong_tron) out.khong_tron = true;
    out.loi_giai = String(q.loi_giai || "").trim();
  }
  // Yêu cầu cần đạt (theo chương trình GDPT 2018) – dùng khi lập ma trận đề.
  if (String(q.yccd || "").trim()) out.yccd = String(q.yccd).trim().slice(0, 500);
  out.bo_sung = true;
  return out;
}

export function newCode(mon, lop, rand = Math.random) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += chars[Math.floor(rand() * chars.length)];
  return `${mon.toUpperCase()}${lop}-BS-${s}`;
}

// ---------- Tệp Excel mẫu ----------
// Cột của trang "Câu hỏi" (mọi môn trừ Ngữ văn) và trang "Ngữ văn".
export const COLS = ["STT", "Môn", "Lớp", "Chủ đề", "Mức độ", "Dạng", "Đề bài", "A / ý a", "B / ý b", "C / ý c", "D / ý d", "Đáp án", "Sai số", "Lời giải", "Phần đề (Tiếng Anh)", "Ghi chú", "Yêu cầu cần đạt", "Không trộn phương án"];
export const COLS_VAN = ["Đề số", "Tên đề", "Thể loại", "Lớp", "Chủ đề", "Văn bản đọc hiểu", "Nguồn văn bản", "Câu", "Phần", "Điểm", "Yêu cầu", "Hướng dẫn chấm", "Ghi chú"];

const cell = (r, k) => { const v = r[k]; return v === undefined || v === null ? "" : typeof v === "number" ? v : String(v).trim(); };
const keyOf = r => { const o = {}; for (const k of Object.keys(r)) o[fold(k)] = r[k]; return o; };
const get = (r, name) => cell(r, fold(name));

// Đọc trang "Câu hỏi": rows là mảng đối tượng {tên cột: giá trị} (SheetJS sheet_to_json).
// Trả về [{ row, q, errors }]; dòng trống bị bỏ qua.
export function parseQuestionRows(rows, subjects) {
  const out = [];
  rows.forEach((raw, i) => {
    const r = keyOf(raw);
    const de = get(r, "Đề bài");
    if (!de && !get(r, "Môn") && !get(r, "A / ý a")) return;
    const errors = [];
    const s = findSubject(subjects, get(r, "Môn"));
    const dang = parseDang(get(r, "Dạng"));
    if (!get(r, "Dạng")) errors.push("Thiếu cột Dạng.");
    else if (!dang) errors.push(`Dạng "${get(r, "Dạng")}" không hợp lệ (Nhiều lựa chọn, Đúng/Sai, Trả lời ngắn, Tự luận).`);
    if (s && s.id === "van") errors.push("Ngữ văn soạn ở trang “Ngữ văn” của tệp mẫu.");
    const nhom = parseNhom(get(r, "Lớp"));
    if (!nhom) errors.push(`Lớp "${get(r, "Lớp")}" không hợp lệ (Ôn tập, Lớp 6–12).`);
    const topic = s && nhom ? findTopic(s, get(r, "Chủ đề"), nhom) : null;
    if (s && nhom && get(r, "Chủ đề") && !topic) errors.push(`Chủ đề "${get(r, "Chủ đề")}" không có trong danh mục ${s.name} – ${groupOf(nhom).short} (xem trang Danh mục).`);
    const muc = parseMucDo(get(r, "Mức độ"));
    if (get(r, "Mức độ") && !muc) errors.push(`Mức độ "${get(r, "Mức độ")}" không hợp lệ.`);
    const opts = ["A / ý a", "B / ý b", "C / ý c", "D / ý d"].map(k => String(get(r, k)));
    const ans = String(get(r, "Đáp án"));
    const q = {
      mon: s ? s.id : String(get(r, "Môn")), nhom: nhom || "on-tap", lop: groupOf(nhom).lop, chu_de: topic ? topic.id : "",
      muc_do: muc, dang, de: String(de), loi_giai: String(get(r, "Lời giải")), ghi_chu: String(get(r, "Ghi chú")),
      yccd: String(get(r, "Yêu cầu cần đạt")), khong_tron: ["x", "co", "có", "1", "true"].includes(fold(String(get(r, "Không trộn phương án"))))
    };
    if (dang === "mcq") {
      q.lua_chon = opts;
      const k = fold(ans).toUpperCase();
      q.dap_an = k.length === 1 && "ABCD".includes(k) ? "ABCD".indexOf(k) : null;
      if (ans && q.dap_an === null) errors.push(`Đáp án "${ans}" phải là A, B, C hoặc D.`);
      if (s && s.id === "anh") {
        const ph = fold(get(r, "Phần đề (Tiếng Anh)"));
        q.phan = ph.startsWith("sap xep") ? "sap-xep" : "";
      }
    } else if (dang === "true_false") {
      const parts = ans.split(/[\s,;/|-]+/).filter(Boolean);
      const vals = parts.length === 4 ? parts.map(parseTF) : fold(ans).replace(/ /g, "").length === 4 ? [...fold(ans).replace(/ /g, "")].map(parseTF) : [];
      q.y = opts.map((nd, j) => ({ nd, dung: vals.length === 4 ? vals[j] : null }));
      if (ans && (vals.length !== 4 || vals.some(v => v === null))) errors.push(`Đáp án Đúng/Sai "${ans}" cần 4 giá trị, ví dụ: Đ,S,Đ,Đ.`);
    } else if (dang === "short_answer") {
      q.dap_an = ans.split(";").map(x => x.trim().replace(",", ".")).filter(Boolean);
      const ss = get(r, "Sai số");
      q.sai_so = ss === "" ? "" : num(ss);
    }
    if (!s) errors.push(get(r, "Môn") ? `Môn "${get(r, "Môn")}" không có trong danh mục.` : "Thiếu cột Môn.");
    // Lỗi đã báo khi đọc ô (dạng, đáp án) thì không báo lặp lần nữa.
    const skip = [!s && "Môn không", !dang && "Chưa chọn dạng", !dang && "Môn ", ans && "Chưa có đáp án", ans && "Mỗi ý cần", get(r, "Chủ đề") && "Chưa chọn chủ đề", !nhom && "Lớp không", get(r, "Mức độ") && "Chưa chọn mức"].filter(Boolean);
    errors.push(...validate(q, s).filter(m => !skip.some(x => m.startsWith(x))));
    out.push({ row: i + 2, q, errors: [...new Set(errors)] });
  });
  return out;
}

// Đọc trang "Ngữ văn": mỗi dòng một câu, các dòng cùng "Đề số" gộp thành một đề.
export function parseVanRows(rows, subjects) {
  const van = subjects.find(s => s.id === "van");
  const groups = new Map();
  rows.forEach((raw, i) => {
    const r = keyOf(raw);
    const k = String(get(r, "Đề số"));
    if (!k && !get(r, "Yêu cầu")) return;
    const g = groups.get(k) || { rows: [], q: { mon: "van", dang: "essay_set", cau: [] }, errors: [] };
    groups.set(k, g);
    g.rows.push(i + 2);
    const q = g.q;
    for (const [col, f] of [["Tên đề", "tieu_de"], ["Thể loại", "the_loai"], ["Văn bản đọc hiểu", "doan_trich"], ["Nguồn văn bản", "nguon"], ["Ghi chú", "ghi_chu"]]) {
      const v = get(r, col);
      if (v !== "" && !q[f]) q[f] = String(v);
    }
    if (get(r, "Lớp") !== "" && !q.nhom) {
      q.nhom = parseNhom(get(r, "Lớp"));
      if (!q.nhom) { g.errors.push(`Lớp "${get(r, "Lớp")}" không hợp lệ (Ôn tập, Lớp 10, Lớp 11, Lớp 12).`); q.nhom = "on-tap"; }
    }
    if (get(r, "Chủ đề") !== "" && !q.chu_de) {
      const t = van && findTopic(van, get(r, "Chủ đề"));
      if (t) q.chu_de = t.id; else g.errors.push(`Chủ đề "${get(r, "Chủ đề")}" không có trong danh mục Ngữ văn.`);
    }
    const ph = fold(get(r, "Phần"));
    q.cau.push({
      so: Number(get(r, "Câu")) || q.cau.length + 1,
      phan: ph.startsWith("viet") ? "viet" : "doc-hieu", diem: num(get(r, "Điểm")),
      hoi: String(get(r, "Yêu cầu")), huong_dan: String(get(r, "Hướng dẫn chấm"))
    });
  });
  return [...groups.entries()].map(([k, g]) => {
    const q = g.q;
    q.nhom = q.nhom || "on-tap";
    q.lop = groupOf(q.nhom).lop;
    const vt = topicsOf(van, q.nhom);
    if (!q.chu_de && van) q.chu_de = (vt.find(t => t.id === "doc-hieu") || vt[0] || {}).id || "";
    q.cau.sort((a, b) => a.so - b.so);
    const errors = [...g.errors, ...validate(q, van)];
    if (q.cau.length === 7 && (q.cau.slice(0, 5).some(c => c.phan !== "doc-hieu") || q.cau.slice(5).some(c => c.phan !== "viet"))) errors.push("Câu 1–5 thuộc phần Đọc hiểu, câu 6–7 thuộc phần Viết.");
    if (!k) errors.push("Thiếu cột Đề số.");
    return { row: g.rows[0], rows: g.rows, de_so: k, q, errors };
  });
}

// ---------- Phân quyền biên soạn, duyệt câu hỏi (Công văn 8709, Phụ lục IV mục 2) ----------
// users/{uid}.bankRole: "editor" (soạn, gửi duyệt) | "reviewer" (soạn và duyệt câu của người khác) | ""
// users/{uid}.bankSubjects: mã môn được giao ("*" = mọi môn). Quản trị hệ thống có mọi quyền.
export const BANK_ROLE = { "": "Không", editor: "Soạn câu hỏi", reviewer: "Soạn và duyệt câu hỏi" };
export function bankPerm(p = {}) {
  const admin = p.role === "admin";
  const role = admin ? "admin" : (p.bankRole || "");
  const subs = Array.isArray(p.bankSubjects) ? p.bankSubjects : [];
  const has = mon => admin || subs.includes("*") || subs.includes(mon);
  return {
    admin, role,
    any: admin || ((role === "editor" || role === "reviewer") && subs.length > 0),
    subjects: admin ? "*" : subs,
    canEdit: mon => admin || ((role === "editor" || role === "reviewer") && has(mon)),
    // Người duyệt không tự duyệt câu mình soạn (bốn mắt).
    canReview: (mon, createdBy, uid) => admin || (role === "reviewer" && has(mon) && createdBy !== uid),
    canSeeBank: mon => admin || (role === "reviewer" && has(mon))
  };
}
