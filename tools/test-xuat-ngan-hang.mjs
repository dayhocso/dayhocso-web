// Kiểm thử xuất ngân hàng (src/hoc-lieu/bank-export.js): node tools/test-xuat-ngan-hang.mjs
import assert from "node:assert/strict";
const E = await import("../src/hoc-lieu/bank-export.js");
const { parseQuestionRows, buildSubjects } = await import("../src/hoc-lieu/question-rules.js");
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("✓", name); };
const items = [
  { id: "T1", dang: "mcq", chu_de: "ham-so", muc_do: "nhan_biet", de: "Giá trị $x^2$ khi x=2?", lua_chon: ["2", "4", "6", "8"], dap_an: 1, loi_giai: "Vì $2^2=4$", yccd: "Tính giá trị" },
  { id: "T2", dang: "true_false", chu_de: "ham-so", muc_do: "thong_hieu", de: "Cho hàm số", y: [{ nd: "a", dung: true }, { nd: "b", dung: false }, { nd: "c", dung: true }, { nd: "d", dung: false }], loi_giai: "x" },
  { id: "T3", dang: "short_answer", chu_de: "ham-so", muc_do: "van_dung", de: "Tính", dap_an: ["2.5"], sai_so: 0.01, loi_giai: "y" }
];
await t("Excel theo tệp mẫu: đủ cột, đáp án A–D, Đ/S, đáp số dấu phẩy", () => {
  const r = E.toRows(items, "Toán", id => id === "ham-so" ? "Hàm số" : id);
  assert.equal(r.length, 3); assert.equal(r[0]["Đáp án"], "B"); assert.equal(r[1]["Đáp án"], "ĐSĐS"); assert.equal(r[2]["Đáp án"], "2,5");
  assert.equal(r[0]["Yêu cầu cần đạt"], "Tính giá trị"); assert.equal(r[0]["Chủ đề"], "Hàm số");
});
await t("Moodle XML: trắc nghiệm, 4 câu đúng/sai, câu số; công thức đổi sang \\( \\)", () => {
  const x = E.toMoodleXML(items, "dayhocso/Toán");
  assert.match(x, /<question type="multichoice">/); assert.equal((x.match(/type="truefalse"/g) || []).length, 4);
  assert.match(x, /type="numerical"[\s\S]*<tolerance>0.01<\/tolerance>/); assert.match(x, /\\\(x\^2\\\)/);
  assert.match(x, /<answer fraction="100" format="html"><text><!\[CDATA\[<p>4<\/p>\]\]><\/text><\/answer>/);
});
await t("Moodle XML: hình đề, phương án, lời giải thành tệp đính kèm", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const x = E.toMoodleXML([{ ...items[0], hinh: png, hinh_lg: png, hinh_pa: ["", png, "", ""] }]);
  assert.match(x, /@@PLUGINFILE@@\/T1-de\.png/); assert.match(x, /<file name="T1-de\.png" path="\/" encoding="base64">iVBORw0KGgo=<\/file>/);
  assert.match(x, /T1-loigiai\.png/); assert.match(x, /T1-pab\.png/);
});
const R = await import("../src/hoc-lieu/question-rules.js");
await t("kiểm tra hình: đúng định dạng, không quá lớn", () => {
  const q = { ...items[0], mon: "toan", nhom: "on-tap" };
  assert.ok(R.validate({ ...q, hinh: "javascript:alert(1)" }, null).some(e => e.startsWith("Hình không hợp lệ")));
  assert.ok(R.validate({ ...q, hinh: "data:image/png;base64," + "A".repeat(310000) }, null).some(e => e.startsWith("Có hình quá lớn")));
  assert.ok(!R.validate({ ...q, hinh: "data:image/svg+xml;base64,PHN2Zz4=" }, null).some(e => e.includes("Hình")));
  assert.equal(R.toBankItem({ ...q, hinh: "data:image/png;base64,AA==", hinh_pa: ["", "", "", ""] }).hinh_pa, undefined);
});
console.log(`\n${n} kiểm thử đạt.`);
