// Kiểm thử dựng đề theo nhóm đoạn văn và phân tích chất lượng câu hỏi: node tools/test-chat-luong.mjs
import assert from "node:assert/strict";
import { buildMock, getQuestions, analyzeBank, cronbachAlpha, scoreStats } from "./_bank.mjs";
import { gradeExam } from "../src/kiem-tra/grading.js";

let pass = 0;
const ok = (name, fn) => { fn(); pass++; console.log("✓", name); };

// 1. Đề Tiếng Anh: đủ 40 câu, mỗi phần là trọn một đoạn văn, đúng thứ tự chỗ trống.
for (let t = 0; t < 30; t++) {
  const { parts, short } = await buildMock("anh");
  assert.equal(short, false);
  assert.equal(parts.reduce((a, p) => a + p.items.length, 0), 40);
  for (const p of parts) {
    assert.equal(p.items.length, p.count, p.phan);
    if (p.phan !== "sap-xep") {
      assert.equal(new Set(p.items.map(q => q.nhom)).size, 1, p.phan);
      assert.deepEqual(p.items.map(q => q.so), p.items.map((_, i) => i + 1));
      assert.ok(p.items[0].doan_van, "câu có đoạn văn");
    }
  }
}
ok("Đề Tiếng Anh rút trọn nhóm câu theo đoạn văn, đủ 40 câu", () => {});

const toan = await buildMock("toan");
ok("Đề Toán đúng cấu trúc 12 – 4 – 6", () => assert.deepEqual(toan.parts.map(p => p.items.length), [12, 4, 6]));

// 2. Mô phỏng 400 học sinh làm đề cố định. Câu hỏi theo mô hình 2PL; cài sẵn một câu sai đáp án
//    (học sinh giỏi chọn phương án khác) và một câu có phương án nhiễu không ai chọn.
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const normal = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const bank = await getQuestions("toan");
const parts = toan.parts;
const items = parts.flatMap(p => p.items);
const bad = items.find(q => q.dang === "mcq"), deadQ = items.filter(q => q.dang === "mcq")[1];
const diff = Object.fromEntries(items.map((q, i) => [q.id, -1.2 + 2.4 * (i / items.length)]));
const attempts = [];
for (let s = 0; s < 400; s++) {
  const th = normal(), resp = {};
  for (const q of items) {
    const pr = 1 / (1 + Math.exp(-1.7 * (th - diff[q.id])));
    if (q.dang === "mcq") {
      const key = q.dap_an, wrong = [0, 1, 2, 3].filter(i => i !== key);
      if (q === bad) resp[q.id] = th > 0.3 ? wrong[0] : (rnd() < 0.5 ? key : wrong[1]);
      else if (q === deadQ) resp[q.id] = rnd() < pr ? key : wrong[rnd() < 0.5 ? 0 : 1];
      else resp[q.id] = rnd() < pr ? key : wrong[Math.floor(rnd() * 3)];
    } else if (q.dang === "true_false") resp[q.id] = q.y.map(y => rnd() < pr ? y.dung : !y.dung);
    else resp[q.id] = rnd() < pr ? String(q.dap_an[0]) : "-99";
  }
  const g = gradeExam(parts, resp);
  attempts.push({ kind: "exam", examId: "E1", ...g, responses: JSON.stringify(resp) });
}
const a = analyzeBank(bank, attempts);
const get = id => a.items.find(x => x.id === id);

ok("Câu sai đáp án bị gắn “Rà soát ngay”, độ phân biệt âm", () => {
  const s = get(bad.id);
  assert.equal(s.rating, "loai");
  assert.ok(s.D < 0);
  assert.ok(s.flags.some(f => /Nhóm điểm cao chọn/.test(f.text)));
});
ok("Phương án nhiễu không ai chọn được phát hiện", () => {
  assert.ok(get(deadQ.id).flags.some(f => /gần như không ai chọn/.test(f.text)));
});
ok("Câu bình thường có độ phân biệt dương, phần lớn từ Tạm được trở lên", () => {
  const normalItems = items.filter(q => q !== bad && q !== deadQ).map(q => get(q.id));
  assert.ok(normalItems.every(s => s.D > 0));
  assert.ok(normalItems.filter(s => ["tam", "tot", "rat-tot"].includes(s.rating)).length >= normalItems.length * 0.7);
});
ok("Câu chưa xuất hiện trong bài làm: Chưa có dữ liệu", () => {
  const unused = a.items.find(x => !items.some(q => q.id === x.id));
  assert.equal(unused.n, 0); assert.equal(unused.rating, "chua-dung");
});
ok("Độ tin cậy Cronbach's alpha của đề cố định ở mức chấp nhận được", () => {
  const r = cronbachAlpha(attempts);
  assert.ok(r && r.alpha > 0.7 && r.alpha < 1, JSON.stringify(r));
  assert.equal(r.k, 22);
});
ok("Thống kê phổ điểm", () => {
  const s = scoreStats(attempts);
  assert.equal(s.n, 400); assert.equal(s.bins.reduce((x, y) => x + y, 0), 400);
  assert.ok(s.mean > 2 && s.mean < 8);
});
ok("Bài chờ chấm và bài không có chi tiết được bỏ qua", () => {
  const r = analyzeBank(bank, [{ pending: true, max: 10, earned: 0, detail: [] }, { max: 10, earned: 5 }]);
  assert.equal(r.attempts, 0);
});
console.log(`\n${pass} kiểm thử đạt.`);
