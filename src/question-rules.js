// Quy tắc câu hỏi bổ sung: kiểm tra, đổi về định dạng ngân hàng, đọc dòng của tệp Excel tải lên.
// Hàm thuần (không gọi Firebase) để kiểm thử được bằng Node: node tools/test-bo-sung.mjs

export const MUC_DO = { nhan_biet: "Nhận biết", thong_hieu: "Thông hiểu", van_dung: "Vận dụng" };
export const DANG = { mcq: "Nhiều lựa chọn", true_false: "Đúng/Sai", short_answer: "Trả lời ngắn", essay_set: "Đề tự luận (đọc hiểu + viết)" };
export const PHAN_VAN = { "doc-hieu": "Đọc hiểu", viet: "Viết" };
// Phần đề thi thử Tiếng Anh nhận câu đơn lẻ (không có đoạn văn).
export const ANH_PHAN = { "": "Không – chỉ dùng cho Tự đánh giá", "sap-xep": "Câu 13–17. Sắp xếp câu" };

// Bỏ dấu, viết thường, gộp khoảng trắng: để so khớp tên môn, chủ đề, mức độ gõ tay trong Excel.
export const fold = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const normStem = s => String(s || "").toLowerCase().replace(/\s+/g, " ").replace(/[$\\{}]/g, "").trim();

// Môn bổ sung được: mọi môn của nhóm Ôn tập, kèm dạng câu và chủ đề.
// Chủ đề lấy theo thứ tự: danh mục (catalog) → question-spec.json → chủ đề thêm trên web (Firestore topics/).
export function buildSubjects(catalogSubjects, spec, dbTopics = []) {
  return catalogSubjects.filter(s => spec.subjects[s.id]).map(s => {
    const sp = spec.subjects[s.id];
    const topics = (s.topics && s.topics.length ? s.topics : sp.topics || []).map(t => ({ id: t.id, name: t.name }));
    for (const t of dbTopics.filter(x => x.subjectId === s.id)) if (!topics.some(x => x.id === t.id)) topics.push({ id: t.id, name: t.name });
    return { id: s.id, name: s.name, dang: sp.dang, topics, hasFile: !!s.bank };
  });
}

const MUC_ALIAS = { "nhan biet": "nhan_biet", nb: "nhan_biet", biet: "nhan_biet", "thong hieu": "thong_hieu", th: "thong_hieu", hieu: "thong_hieu", "van dung": "van_dung", vd: "van_dung", "van dung cao": "van_dung", vdc: "van_dung" };
const DANG_ALIAS = {
  mcq: "mcq", "nhieu lua chon": "mcq", "trac nghiem nhieu lua chon": "mcq", "nhieu phuong an": "mcq", "trac nghiem": "mcq", tn: "mcq", "4 lua chon": "mcq",
  "true false": "true_false", "dung sai": "true_false", "d s": "true_false", ds: "true_false", "trac nghiem dung sai": "true_false",
  "short answer": "short_answer", "tra loi ngan": "short_answer", tln: "short_answer", "trac nghiem tra loi ngan": "short_answer"
};
export const parseMucDo = v => MUC_ALIAS[fold(v)] || (MUC_DO[v] ? v : "");
export const parseDang = v => DANG_ALIAS[fold(v)] || (DANG[v] ? v : "");
export function findSubject(subjects, v) {
  const f = fold(v);
  return subjects.find(s => s.id === String(v).trim().toLowerCase() || fold(s.name) === f || fold(s.id) === f) || null;
}
export function findTopic(subject, v) {
  const f = fold(v);
  if (!f) return null;
  return subject.topics.find(t => t.id === String(v).trim() || fold(t.name) === f) || subject.topics.find(t => fold(t.name).startsWith(f)) || null;
}
// "Đ", "S", "Đúng", "Sai", "T", "F", "1", "0" → true/false; không đọc được → null.
export function parseTF(v) {
  const f = fold(v);
  if (["d", "dung", "t", "true", "1", "x"].includes(f)) return true;
  if (["s", "sai", "f", "false", "0"].includes(f)) return false;
  return null;
}
const num = v => typeof v === "number" ? v : Number(String(v ?? "").trim().replace(",", "."));

// Kiểm tra một câu (dạng ngân hàng). Trả về danh sách lỗi; rỗng là hợp lệ.
export function validate(q, subject) {
  const e = [];
  if (!subject) e.push("Môn không có trong danh mục.");
  if (subject && !subject.dang.includes(q.dang)) e.push(`Môn ${subject.name} không dùng dạng "${DANG[q.dang] || q.dang || "?"}".`);
  if (subject && !subject.topics.some(t => t.id === q.chu_de)) e.push("Chưa chọn chủ đề (hoặc chủ đề không có trong danh mục của môn).");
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
  } else if (!e.length) e.push("Chưa chọn dạng câu hỏi.");
  if (!String(q.loi_giai || "").trim()) e.push("Chưa nhập lời giải.");
  return e;
}

// Câu hỏi dạng ngân hàng (bỏ các trường quản lí).
export function toBankItem(q) {
  const out = { id: q.id, mon: q.mon, lop: Number(q.lop) || 12, chu_de: q.chu_de, dang: q.dang };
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
    if (q.phan) out.phan = q.phan;
    out.loi_giai = String(q.loi_giai || "").trim();
  }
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
export const COLS = ["STT", "Môn", "Lớp", "Chủ đề", "Mức độ", "Dạng", "Đề bài", "A / ý a", "B / ý b", "C / ý c", "D / ý d", "Đáp án", "Sai số", "Lời giải", "Phần đề (Tiếng Anh)", "Ghi chú"];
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
    else if (!dang) errors.push(`Dạng "${get(r, "Dạng")}" không hợp lệ (Nhiều lựa chọn, Đúng/Sai, Trả lời ngắn).`);
    if (s && s.id === "van") errors.push("Ngữ văn soạn ở trang “Ngữ văn” của tệp mẫu.");
    const topic = s ? findTopic(s, get(r, "Chủ đề")) : null;
    if (s && get(r, "Chủ đề") && !topic) errors.push(`Chủ đề "${get(r, "Chủ đề")}" không có trong danh mục môn ${s.name} (xem trang Danh mục).`);
    const muc = parseMucDo(get(r, "Mức độ"));
    if (get(r, "Mức độ") && !muc) errors.push(`Mức độ "${get(r, "Mức độ")}" không hợp lệ.`);
    const opts = ["A / ý a", "B / ý b", "C / ý c", "D / ý d"].map(k => String(get(r, k)));
    const ans = String(get(r, "Đáp án"));
    const q = {
      mon: s ? s.id : String(get(r, "Môn")), lop: Number(get(r, "Lớp")) || 12, chu_de: topic ? topic.id : "",
      muc_do: muc, dang, de: String(de), loi_giai: String(get(r, "Lời giải")), ghi_chu: String(get(r, "Ghi chú"))
    };
    if (![10, 11, 12].includes(q.lop)) errors.push("Lớp phải là 10, 11 hoặc 12.");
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
    const skip = [!s && "Môn không", !dang && "Chưa chọn dạng", !dang && "Môn ", ans && "Chưa có đáp án", ans && "Mỗi ý cần", get(r, "Chủ đề") && "Chưa chọn chủ đề", get(r, "Mức độ") && "Chưa chọn mức"].filter(Boolean);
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
    if (get(r, "Lớp") !== "" && !q.lop) q.lop = Number(get(r, "Lớp")) || 12;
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
    q.lop = q.lop || 12;
    if (!q.chu_de && van) q.chu_de = (van.topics.find(t => t.id === "doc-hieu") || van.topics[0] || {}).id || "";
    q.cau.sort((a, b) => a.so - b.so);
    const errors = [...g.errors, ...validate(q, van)];
    if (q.cau.length === 7 && (q.cau.slice(0, 5).some(c => c.phan !== "doc-hieu") || q.cau.slice(5).some(c => c.phan !== "viet"))) errors.push("Câu 1–5 thuộc phần Đọc hiểu, câu 6–7 thuộc phần Viết.");
    if (!k) errors.push("Thiếu cột Đề số.");
    return { row: g.rows[0], rows: g.rows, de_so: k, q, errors };
  });
}
