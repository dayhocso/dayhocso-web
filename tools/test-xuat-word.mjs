// Kiểm thử xuất đề thi ra Word (src/kiem-tra/exam-word.js): node tools/test-xuat-word.mjs [thư-mục-ghi-tệp-mẫu]
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
const W = await import("../src/kiem-tra/exam-word.js");
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("✓", name); };

await t("LaTeX → công thức Word: phân số, căn, mũ, chỉ số, kí hiệu, độ", () => {
  const x = W.latexToOmml("\\dfrac{a+1}{b} + \\sqrt{x^2_1} \\le 3 \\cdot \\pi, 60^\\circ, \\mathbb{R}, \\overline{AB}, \\widehat{ABC}, \\text{cm}");
  assert.match(x, /<m:f><m:num>.*a.*<\/m:num><m:den>.*b.*<\/m:den><\/m:f>/);
  assert.match(x, /<m:rad>.*<m:degHide m:val="1"\/>.*<m:sSubSup>/);
  assert.match(x, /≤/); assert.match(x, /·/); assert.match(x, /π/); assert.match(x, /60°/); assert.match(x, /ℝ/);
  assert.match(x, /<m:bar>/); assert.match(x, /<m:acc>/); assert.match(x, /<m:nor\/>.*cm/);
});
await t("Tách công thức trong văn bản, bỏ qua \\$; chữ đậm/nghiêng; xuống dòng", () => {
  assert.deepEqual(W.splitMath("Giá \\$5 và $x^2$ rồi $$y$$"), [{ text: "Giá $5 và " }, { math: "x^2" }, { text: " rồi " }, { math: "y" }]);
  const r = W.rich("<b>Đậm</b> thường\ndòng 2");
  assert.match(r, /<w:b\/><\/w:rPr><w:t xml:space="preserve">Đậm/); assert.match(r, /<w:br\/>/);
});
await t("Công thức lạ không làm hỏng tệp", () => {
  for (const s of ["\\begin{cases} x=1 \\\\ y=2 \\end{cases}", "\\left\\{ x \\right.", "a^", "\\unknowncmd{x}", "{{{", "\\frac{1}"]) W.latexToOmml(s);
});

const load = f => { const d = JSON.parse(readFileSync(f, "utf8")); return Array.isArray(d) ? d : d.questions; };
const qs = existsSync("bank-private/thcs6/toan6-t1.json") ? load("bank-private/thcs6/toan6-t1.json") : [
  { id: "a", dang: "mcq", de: "Tính $\\dfrac{1}{2}+\\dfrac{1}{3}$", lua_chon: ["$\\dfrac{5}{6}$", "1", "2", "3"], dap_an: 0 },
  { id: "b", dang: "true_false", de: "Xét", y: [{ nd: "a", dung: true }, { nd: "b", dung: false }, { nd: "c", dung: true }, { nd: "d", dung: false }] },
  { id: "c", dang: "short_answer", de: "Tính", dap_an: ["2.5"] }, { id: "d", dang: "essay", de: "Giải", loi_giai: "Bước 1 (0,5 điểm).\nBước 2 (0,5 điểm)." }];
const pick = (d, k) => qs.filter(q => q.dang === d).slice(0, k);
const paper = off => [
  { dang: "mcq", label: "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn", points: 0.25, items: qs.filter(q => q.dang === "mcq").slice(off, off + 12) },
  { dang: "true_false", label: "PHẦN II. Câu trắc nghiệm Đúng/Sai", pointsPerQuestion: 1, items: qs.filter(q => q.dang === "true_false").slice(off, off + 2) },
  { dang: "short_answer", label: "PHẦN III. Câu trắc nghiệm trả lời ngắn", points: 0.5, items: qs.filter(q => q.dang === "short_answer").slice(off, off + 4) },
  { dang: "essay", label: "PHẦN IV. Tự luận", points: 1, items: qs.filter(q => q.dang === "essay").slice(off, off + 3) }];
const papers = [paper(0), paper(3)];
const exam = { name: "Kiểm tra giữa học kì I", subjectName: "Toán – lớp 6", durationMin: 90 };
const info = { line1: "SỞ GIÁO DỤC VÀ ĐÀO TẠO HÀ NỘI", line2: "TRƯỜNG THCS THỬ NGHIỆM", official: true };

await t("Điểm từng phần theo cấu trúc Công văn 7991 (3 + 2 + 2 + 3)", () => {
  assert.deepEqual(papers[0].map(W.partPoints), [3, 2, 2, 3]);
});
let files;
await t("Đề thi: 2 đề gốc → 2 phần, chân trang mã đề 101, 102; tài liệu XML hợp lệ về cặp thẻ", () => {
  files = W.buildDocx(exam, papers, info, "de");
  const doc = files.find(f => f.name === "word/document.xml").data;
  assert.equal((doc.match(/<w:sectPr>/g) || []).length, 2);
  assert.ok(files.some(f => f.name === "word/footer2.xml" && /Mã đề 102/.test(f.data)));
  assert.match(doc, /Mã đề thi 101/); assert.match(doc, /PHẦN I\. Câu trắc nghiệm nhiều phương án lựa chọn.*\(3,0 điểm\)/);
  assert.match(doc, /HẾT/); assert.ok(!/undefined|NaN/.test(doc));
  for (const tag of ["w:p", "w:tbl", "w:tr", "w:tc", "m:oMath", "m:f", "m:r"]) {
    const open = (doc.match(new RegExp(`<${tag}[ >]`, "g")) || []).length, close = (doc.match(new RegExp(`</${tag}>`, "g")) || []).length;
    assert.equal(open, close, tag);
  }
});
let key;
await t("Đáp án: bảng đáp án phần I, Đúng/Sai, trả lời ngắn, hướng dẫn chấm tự luận có điểm từng ý", () => {
  key = W.buildDocx(exam, papers, info, "dapan", null, { solutions: true });
  const doc = key.find(f => f.name === "word/document.xml").data;
  assert.match(doc, /ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM/); assert.match(doc, /Mã đề 102/);
  assert.match(doc, /chính xác 01 ý trong 01 câu hỏi được 0,1 điểm/);
  assert.match(doc, /Nội dung – hướng dẫn chấm/); assert.match(doc, />0,25</);
  assert.ok(!/undefined|NaN/.test(doc));
});
await t("Hình nhúng: ảnh có trong danh sách → tệp media và quan hệ; thiếu ảnh → ghi [Hình vẽ]", () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const p = [[{ dang: "mcq", points: 0.25, items: [{ id: "h", dang: "mcq", de: "Hình bên", hinh: png, lua_chon: ["1", "2", "3", "4"], dap_an: 0 }, { id: "k", dang: "mcq", de: "Thiếu", hinh: "data:image/svg+xml,<svg/>", lua_chon: ["1", "2", "3", "4"], dap_an: 1 }] }]];
  assert.deepEqual(W.imageSources(p).length, 2);
  const f = W.buildDocx(exam, p, info, "de", { [png]: { b64: png.split(",")[1], ext: "png", w: 200, h: 100 } });
  assert.ok(f.some(x => x.name === "word/media/image1.png" && x.base64));
  assert.match(f.find(x => x.name === "word/_rels/document.xml.rels").data, /media\/image1\.png/);
  assert.match(f.find(x => x.name === "word/document.xml").data, /\[Hình vẽ\]/);
});

const out = process.argv[2];
if (out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/de.json`, JSON.stringify(files)); writeFileSync(`${out}/dapan.json`, JSON.stringify(key));
  console.log("Đã ghi danh sách tệp vào", out);
}
console.log(`\n${n} kiểm thử đạt.`);
