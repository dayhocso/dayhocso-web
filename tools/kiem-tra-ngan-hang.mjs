// Kiểm tra ngân hàng câu hỏi trước khi đẩy lên: node tools/kiem-tra-ngan-hang.mjs
// Báo lỗi cấu trúc (thoát mã 1) và in thống kê cơ cấu, mức đáp ứng cấu trúc đề thi thử.
import { readFileSync } from "node:fs";
import { prepare, bankStructure } from "./_bank.mjs";

const root = new URL("../data/", import.meta.url);
// Ngân hàng không còn trong kho công khai: đọc bản sao ở bank-private/ (hoặc thư mục BANK_DIR).
const bankDir = process.env.BANK_DIR ? new URL("file://" + process.env.BANK_DIR.replace(/\/?$/, "/")) : new URL("../bank-private/", import.meta.url);
const exams = JSON.parse(readFileSync(new URL("exams.json", root)));
const catalog = JSON.parse(readFileSync(new URL("catalog.json", root)));
const onTap = catalog.groups.find(g => g.id === "on-tap").subjects;
let errors = 0;
const err = (id, m) => { errors++; console.log(`  ✗ ${id}: ${m}`); };
const seen = new Set();

for (const mon of ["toan", "anh", "van"]) {
  const raw = JSON.parse(readFileSync(new URL(`${mon}.json`, bankDir)));
  const topics = new Set((onTap.find(s => s.id === mon) || { topics: [] }).topics.map(t => t.id));
  const passages = new Map(raw.filter(q => q.dang === "doan_van").map(p => [p.id, p]));
  console.log(`\n== ${mon}: ${raw.length} bản ghi`);
  for (const q of raw) {
    if (seen.has(q.id)) err(q.id, "trùng mã"); seen.add(q.id);
    if (q.mon !== mon) err(q.id, `mon = ${q.mon}`);
    if (q.dang === "doan_van") {
      const items = raw.filter(x => x.nhom === q.id);
      if (!items.length) err(q.id, "đoạn văn không có câu hỏi");
      for (const m of (q.noi_dung || "").matchAll(/\{(\d+)\}/g)) if (!items.some(x => x.so === Number(m[1]))) err(q.id, `chỗ trống {${m[1]}} không có câu tương ứng`);
      continue;
    }
    if (q.dang !== "essay_set" && !topics.has(q.chu_de)) err(q.id, `chủ đề ${q.chu_de} chưa khai báo trong catalog`);
    if (q.dang !== "essay_set" && !["nhan_biet", "thong_hieu", "van_dung"].includes(q.muc_do)) err(q.id, "thiếu mức độ");
    if (q.nhom && !passages.has(q.nhom)) err(q.id, `nhóm ${q.nhom} không có đoạn văn`);
    if (q.dang === "mcq") {
      if (!Array.isArray(q.lua_chon) || q.lua_chon.length !== 4) err(q.id, "cần đúng 4 phương án");
      else if (new Set(q.lua_chon).size !== 4) err(q.id, "phương án trùng nhau");
      if (!(q.dap_an >= 0 && q.dap_an <= 3)) err(q.id, "đáp án ngoài A–D");
    } else if (q.dang === "true_false") {
      if (!Array.isArray(q.y) || q.y.length !== 4 || q.y.some(y => typeof y.dung !== "boolean")) err(q.id, "cần 4 ý có giá trị Đúng/Sai");
    } else if (q.dang === "short_answer") {
      const a = [].concat(q.dap_an);
      if (!a.length) err(q.id, "thiếu đáp án");
      // Phiếu trả lời 2025: 4 ô, gồm cả dấu "-" và dấu phẩy.
      for (const x of a) if (String(x).replace(".", ",").length > 4) err(q.id, `đáp án "${x}" quá 4 kí tự của phiếu trả lời`);
    } else if (q.dang === "essay_set") {
      const s = (q.cau || []).reduce((t, c) => t + c.diem, 0);
      if (Math.abs(s - 10) > 1e-9) err(q.id, `tổng điểm ${s} khác 10`);
      if ((q.cau || []).some(c => !c.huong_dan)) err(q.id, "câu thiếu hướng dẫn chấm");
    } else err(q.id, `dạng câu lạ: ${q.dang}`);
    if (q.dang !== "essay_set" && !q.loi_giai) err(q.id, "thiếu lời giải");
  }
  const bank = prepare(raw), st = bankStructure(bank, exams[mon]);
  if (mon === "van") { console.log(`  ${raw.length} đề tự luận`); continue; }
  console.log(`  Câu hỏi: ${st.total} | Dạng:`, st.types, "| Mức độ:", st.levels);
  console.log(`  Đáp án MCQ A/B/C/D: ${st.keys.join(" / ")}`);
  for (const s of st.supply) {
    console.log(`  ${s.have >= s.need ? "✓" : "✗"} ${s.label}: cần ${s.need}, có ${s.have}${s.groups ? ` (${s.groups} đoạn văn)` : ""} → gấp ${s.ratio}`);
    if (s.have < s.need) err(mon, `phần "${s.label}" chưa đủ câu`);
  }
}
console.log(errors ? `\n${errors} lỗi.` : "\nNgân hàng hợp lệ.");
process.exit(errors ? 1 : 0);
