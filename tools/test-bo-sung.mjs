// Kiểm thử đọc dòng tải lên và kiểm tra câu bổ sung: node tools/test-bo-sung.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { buildSubjects, parseQuestionRows, parseVanRows, validate, toBankItem, canonTopic, topicsOf, COLS, COLS_VAN } from "../src/hoc-lieu/question-rules.js";

const data = new URL("../data/", import.meta.url);
const cat = JSON.parse(readFileSync(new URL("catalog.json", data)));
const spec = JSON.parse(readFileSync(new URL("question-spec.json", data)));
const subs = buildSubjects(cat.groups, spec);
let n = 0;
const t = (name, fn) => { fn(); n++; console.log("✓", name); };
const row = a => Object.fromEntries(COLS.map((c, i) => [c, a[i] ?? ""]));

t("đủ 11 môn, môn nào cũng có chủ đề", () => {
  assert.equal(subs.filter(s => s.cap === "thpt").length, 11);
  assert.equal(subs.filter(s => s.cap === "thcs").length, 8);
  for (const s of subs.filter(s => s.cap === "thpt")) assert.ok(s.topics.length > 0, s.id);
});
t("nhiều lựa chọn, tên môn/chủ đề/mức độ gõ không dấu", () => {
  const [r] = parseQuestionRows([row([1, "Toan", 12, "nguyen ham va tich phan", "NB", "Nhieu lua chon", "Đề", "1", "2", "3", "4", "c", "", "Giải"])], subs);
  assert.deepEqual(r.errors, []);
  assert.equal(r.q.mon, "toan"); assert.equal(r.q.chu_de, "nguyen-ham-tich-phan"); assert.equal(r.q.dap_an, 2); assert.equal(r.q.muc_do, "nhan_biet");
});
t("Đúng/Sai: đáp án Đ,S,Đ,Đ và ĐSĐĐ", () => {
  for (const a of ["Đ,S,Đ,Đ", "ĐSĐĐ", "Đúng; Sai; Đúng; Đúng"]) {
    const [r] = parseQuestionRows([row([1, "Vật lí", 12, "khi-li-tuong", "Thông hiểu", "Đúng/Sai", "Dẫn", "a", "b", "c", "d", a, "", "Giải"])], subs);
    assert.deepEqual(r.errors, [], a);
    assert.deepEqual(r.q.y.map(y => y.dung), [true, false, true, true]);
  }
});
t("trả lời ngắn: số Excel, dấu phẩy, quá 4 kí tự", () => {
  let [r] = parseQuestionRows([row([1, "Hóa học", 12, "Ester – lipid", "Vận dụng", "Trả lời ngắn", "Đề", "", "", "", "", 8.2, "", "Giải"])], subs);
  assert.deepEqual(r.errors, []); assert.deepEqual(r.q.dap_an, ["8.2"]);
  [r] = parseQuestionRows([row([1, "Hóa học", 12, "Ester – lipid", "Vận dụng", "Trả lời ngắn", "Đề", "", "", "", "", "12,345", "", "Giải"])], subs);
  assert.ok(r.errors.some(e => e.includes("4 kí tự")));
});
t("dạng không dùng cho môn, chủ đề sai, thiếu lời giải", () => {
  const [r] = parseQuestionRows([row([1, "Lịch sử", 12, "Không có", "Nhận biết", "Trả lời ngắn", "Đề", "", "", "", "", "5", "", ""])], subs);
  assert.ok(r.errors.some(e => e.includes("không dùng dạng")));
  assert.ok(r.errors.some(e => e.includes("Chủ đề")));
  assert.ok(r.errors.some(e => e.includes("lời giải")));
});
t("bỏ qua dòng trống, báo đúng số dòng Excel", () => {
  const rs = parseQuestionRows([row([]), row([2, "Toán", 12, "Xác suất có điều kiện", "Nhận biết", "Nhiều lựa chọn", "Đề", "1", "2", "3", "4", "E", "", "G"])], subs);
  assert.equal(rs.length, 1); assert.equal(rs[0].row, 3);
  assert.ok(rs[0].errors.some(e => e.includes("A, B, C hoặc D")));
});
t("Ngữ văn: gộp 7 dòng thành một đề, kiểm tra tổng điểm", () => {
  const vr = (k, so, phan, diem, extra = {}) => Object.fromEntries(COLS_VAN.map(c => [c, { "Đề số": k, "Câu": so, "Phần": phan, "Điểm": diem, "Yêu cầu": "Yêu cầu " + so, "Hướng dẫn chấm": "HD " + so, ...extra }[c] ?? ""]));
  const pts = [0.5, 0.5, 1, 1, 1, 2, 4];
  const rows = pts.map((d, i) => vr(1, i + 1, i < 5 ? "Đọc hiểu" : "Viết", d, i ? {} : { "Tên đề": "Đề 6", "Văn bản đọc hiểu": "Văn bản", "Chủ đề": "Đọc hiểu" }));
  rows.push(...pts.map((d, i) => vr(2, i + 1, i < 5 ? "Đọc hiểu" : "Viết", i === 6 ? 3 : d, i ? {} : { "Tên đề": "Đề 7", "Văn bản đọc hiểu": "VB" })));
  const [a, b] = parseVanRows(rows, subs);
  assert.deepEqual(a.errors, []); assert.equal(a.q.cau.length, 7); assert.equal(a.q.chu_de, "doc-hieu");
  assert.ok(b.errors.some(e => e.includes("Tổng điểm")));
  const it = toBankItem({ ...a.q, id: "VAN12-BS-AAAAA" });
  assert.equal(it.cau[6].id, "c7"); assert.equal(it.bo_sung, true);
});
t("Lớp theo nhóm ÔN LUYỆN: chủ đề riêng từng lớp", () => {
  const li = subs.find(x => x.id === "li");
  assert.deepEqual(Object.keys(li.groups), ["on-tap", "lop-10", "lop-11", "lop-12"]);
  let [r] = parseQuestionRows([row([1, "Vật lí", "Lớp 10", "Động học", "Nhận biết", "Nhiều lựa chọn", "Đề", "1", "2", "3", "4", "A", "", "G"])], subs);
  assert.deepEqual(r.errors, []); assert.equal(r.q.nhom, "lop-10"); assert.equal(r.q.lop, 10); assert.equal(r.q.chu_de, "l10-dong-hoc");
  [r] = parseQuestionRows([row([1, "Vật lí", "Lớp 12", "Động học", "Nhận biết", "Nhiều lựa chọn", "Đề", "1", "2", "3", "4", "A", "", "G"])], subs);
  assert.ok(r.errors.some(e => e.includes("Lớp 12")));
  [r] = parseQuestionRows([row([1, "Toán", "", "Ứng dụng đạo hàm", "Nhận biết", "Nhiều lựa chọn", "Đề", "1", "2", "3", "4", "A", "", "G"])], subs);
  assert.deepEqual(r.errors, []); assert.equal(r.q.nhom, "on-tap");
  [r] = parseQuestionRows([row([1, "Toán", "Lớp 9", "", "Nhận biết", "Nhiều lựa chọn", "Đề", "1", "2", "3", "4", "A", "", "G"])], subs);
  assert.ok(r.errors.some(e => e.startsWith("Lớp không hợp lệ")));
  assert.equal(toBankItem({ ...r.q, nhom: "lop-11", id: "X" }).lop, 11);
});
t("câu bổ sung hợp lệ theo kiểm tra ngân hàng", () => {
  const s = subs.find(x => x.id === "sinh");
  assert.deepEqual(validate({ mon: "sinh", lop: 12, chu_de: "tien-hoa", muc_do: "van_dung", dang: "short_answer", de: "x", dap_an: ["-0.5"], loi_giai: "y" }, s), []);
});
console.log(`\n${n} kiểm thử đạt.`);

t("Toán 10, Hóa 10, Toán 12: mỗi chủ đề một mã; tên và mã cũ vẫn nhận", () => {
  const toan = subs.find(x => x.id === "toan"), hoa = subs.find(x => x.id === "hoa");
  assert.equal(topicsOf(toan, "lop-12").length, 6);
  assert.equal(topicsOf(hoa, "lop-10").length, 7);
  for (const s of [toan, hoa]) for (const [cu, a] of Object.entries(s.alias)) {
    assert.ok(s.topics.some(x => x.id === a.to), `${cu} → ${a.to}`);
    assert.ok(!s.topics.some(x => x.id === cu), cu);
    assert.equal(canonTopic(s, cu), a.to);
    const lop = cu.startsWith("toan12") ? "Lớp 12" : "Lớp 10";
    for (const v of [cu, a.name]) {
      const [r] = parseQuestionRows([row([1, s.name, lop, v, "Nhận biết", "Nhiều lựa chọn", "Đề", "1", "2", "3", "4", "A", "", "G"])], subs);
      assert.deepEqual(r.errors, [], v); assert.equal(r.q.chu_de, a.to);
    }
  }
});

// Ngân hàng THCS: mã môn riêng, lớp 6–9, dạng Tự luận.
t("môn THCS: lớp 9, tự luận, không nhận lớp THPT", () => {
  const s = subs.find(x => x.id === "toan-cs");
  assert.ok(s && s.cap === "thcs" && s.groups["lop-9"].length === 10);
  const q = { mon: "toan-cs", nhom: "lop-9", lop: 9, chu_de: "t9-c1", muc_do: "van_dung", dang: "essay", de: "Giải hệ", loi_giai: "x = 1 (0,5 đ)", diem: 1 };
  assert.deepEqual(validate(q, s), []);
  assert.equal(toBankItem({ ...q, id: "X" }).lop, 9);
  assert.ok(validate({ ...q, nhom: "lop-12" }, s).some(e => e.startsWith("Lớp không hợp lệ")));
  assert.ok(!subs.find(x => x.id === "toan").groups["lop-9"]);
});
console.log(n, "kiểm thử đạt.");
