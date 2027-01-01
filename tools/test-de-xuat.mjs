// Kiểm thử mức độ thực tế và đề xuất loại, sửa, bổ sung: node tools/test-de-xuat.mjs
import assert from "node:assert/strict";
import { analyzeBank, collect } from "../src/hoc-lieu/item-analysis.js";
import { keHoach, chia, mucThucTe, trungNhau, nhuCauDe, QUY_UOC } from "../src/hoc-lieu/bank-plan.js";
import { gradeExam } from "../src/kiem-tra/grading.js";
let n = 0; const t = (name, fn) => { fn(); n++; console.log("✓", name); };
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const normal = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// Mô phỏng 600 học sinh làm đề 30 câu; độ khó thật biết trước, cài sẵn các câu lỗi.
const mk = (id, b, muc_do, x = {}) => ({ id, b, muc_do, dang: "mcq", chu_de: "c1", nhom: "lop-12", de: "Câu " + id, lua_chon: ["1", "2", "3", "4"], dap_an: 0, loi_giai: "g", ...x });
const bank = [];
for (let i = 0; i < 10; i++) { bank.push(mk("NB" + i, -1.6, "nhan_biet")); bank.push(mk("TH" + i, -0.1, "thong_hieu")); }
for (let i = 0; i < 6; i++) bank.push(mk("VD" + i, 1.9, "van_dung", { dang: "short_answer", dap_an: ["5"] }));
bank.push(mk("SAIDAPAN", 0, "thong_hieu"), mk("LECH", -1.8, "van_dung"), mk("CHET", 0, "thong_hieu"), mk("QUAKHO", 9, "van_dung", { dang: "short_answer", dap_an: ["7"] }));
const parts = [{ dang: "mcq", points: 1, items: bank.filter(q => q.dang === "mcq") }, { dang: "short_answer", points: 1, items: bank.filter(q => q.dang === "short_answer") }];
const attempts = [];
for (let s = 0; s < 600; s++) {
  const th = normal(), resp = {};
  for (const q of bank) {
    const ok = rnd() < 1 / (1 + Math.exp(-1.7 * (th - q.b)));
    if (q.id === "SAIDAPAN") resp[q.id] = ok ? 2 : Math.floor(rnd() * 4);
    else if (q.id === "CHET") resp[q.id] = ok ? 0 : 1;
    else resp[q.id] = q.dang === "mcq" ? (ok ? 0 : 1 + Math.floor(rnd() * 3)) : ok ? q.dap_an[0] : "-" + Math.floor(rnd() * 9 + 1);
  }
  attempts.push({ uid: "u" + s, submittedAt: 1000 + s, ...gradeExam(parts, resp), responses: JSON.stringify(resp) });
}
const plan = (b, a, o) => keHoach(b, analyzeBank(b, a).items, o);
const kh = plan(bank, attempts), lay = id => kh.list.find(x => x.id === id);

t("câu sai đáp án, câu cực khó, câu lệch mức, phương án chết được nhận ra", () => {
  assert.equal(lay("SAIDAPAN").viec, "kiem-dap-an"); assert.match(lay("SAIDAPAN").ly[0], /chọn C/);
  assert.equal(lay("QUAKHO").viec, "loai");
  assert.equal(lay("LECH").viec, "doi-muc"); assert.equal(lay("LECH").muc, "nhan_biet");
  assert.equal(lay("CHET").viec, "sua"); assert.match(lay("CHET").ly.join(" "), /C, D/);
});
t("câu bình thường không bị đề xuất loại hay nghi sai đáp án; mức độ khớp", () => {
  const xs = kh.list.filter(x => /^(NB|TH|VD)/.test(x.id));
  assert.ok(xs.every(x => !["loai", "kiem-dap-an"].includes(x.viec)), JSON.stringify(xs.filter(x => x.viec !== "giu")));
  assert.ok(xs.filter(x => x.muc === x.muc_do).length >= xs.length * 0.9);
});
t("ít dữ liệu: dưới 30 lượt không đề xuất, 30–99 lượt không đề xuất loại và ghi sơ bộ", () => {
  assert.ok(plan(bank, attempts.slice(0, 20)).list.every(x => x.viec === "chua-du"));
  const s = plan(bank, attempts.slice(0, 60));
  assert.equal(s.dem.loai, 0); assert.ok(s.list.filter(x => x.viec !== "giu").every(x => x.soBo));
});
t("mỗi học sinh tính lần đầu; câu sửa nội dung bỏ bài làm cũ", () => {
  const a = (uid, at, earned) => ({ uid, submittedAt: at, max: 2, earned, detail: [{ id: "A", earned, max: 1 }, { id: "B", earned: 0, max: 1 }] });
  const xs = [a("u1", 20, 1), a("u1", 10, 0), a("u2", 30, 1)];
  assert.deepEqual(collect(xs).rec.get("A").map(r => r.f), [0, 1]);
  const r = collect(xs, new Map([["A", 15]])).rec;
  assert.deepEqual(r.get("A").map(x => x.f), [1, 1]); assert.equal(r.get("B").length, 2);
});
t("câu trùng: chỉ bỏ câu giống hệt trong cùng lớp, giữ câu có nhiều dữ liệu", () => {
  const b = [mk("A1", 0, "nhan_biet", { de: "Giải  x" }), mk("A2", 0, "nhan_biet", { de: "Giải x", lua_chon: ["4", "3", "2", "1"] }), mk("A3", 0, "nhan_biet", { de: "Giải X" }),
    mk("A4", 0, "nhan_biet", { de: "Giải x", nhom: "lop-10" }), mk("A5", 0, "nhan_biet", { de: "Giải x", lua_chon: ["1", "2", "3", "5"] })];
  assert.deepEqual([...trungNhau(b, new Map([["A2", { n: 50, D: 0.4 }]]))], [["A1", "A2"]]);
});
t("bổ sung: chia 4–3–3, trừ câu nên loại, thấy cả chủ đề chưa có câu", () => {
  assert.deepEqual(chia(20, [4, 3, 3]), [8, 6, 6]); assert.deepEqual(chia(7, [4, 3, 3]), [3, 2, 2]);
  const k = plan(bank, attempts, { topics: [{ id: "c1", name: "Một" }, { id: "c2", name: "Hai" }] });
  const c1 = k.chuDe.find(x => x.id === "c1"), c2 = k.chuDe.find(x => x.id === "c2");
  assert.equal(c2.thieu, QUY_UOC.moiChuDe); assert.equal(c1.co - c1.dung, 2);
  assert.equal(c1.o[2].dung, 7); assert.equal(c1.thieu, 0);
  const nc = nhuCauDe({ parts: [{ dang: "mcq", count: 12 }] }, true);
  assert.deepEqual(nc.map(x => x.can), [24, 18, 18]);
  assert.equal(nhuCauDe({ rows: [{ dang: "mcq", muc_do: "nhan_biet", count: 8 }] }, true)[0].can, 40);
});
t("ngưỡng mức độ", () => { assert.equal(mucThucTe(0.7), "nhan_biet"); assert.equal(mucThucTe(0.4), "thong_hieu"); assert.equal(mucThucTe(0.39), "van_dung"); assert.equal(mucThucTe(null), ""); });
console.log(`\n${n} kiểm thử đạt.`);
