// Kiểm thử lõi kì thi (functions/exam-core.js, functions/bank.js): node tools/test-ki-thi.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const EX = req("../functions/exam-core.js");
const BANK = req("../functions/bank.js");
const { gradeExam } = req("../functions/grading.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("✓", name); };

const mcq = (id, extra = {}) => ({ id, dang: "mcq", de: id, lua_chon: ["a" + id, "b" + id, "c" + id, "d" + id], dap_an: 2, ...extra });
const priv = { parts: [
  { dang: "mcq", points: 0.25, items: [mcq("Q1"), mcq("Q2"), mcq("Q3", { lua_chon: ["x", "y", "Cả A và B", "z"] }), mcq("G1", { nhom: "P", so: 1 }), mcq("G2", { nhom: "P", so: 2 }), mcq("Q4")] },
  { dang: "true_false", pointsPerQuestion: 1, items: [{ id: "T1", dang: "true_false", y: [{ nd: "a", dung: true }, { nd: "b", dung: false }, { nd: "c", dung: true }, { nd: "d", dung: false }] }] }
] };

t("mỗi học sinh một thứ tự câu, cố định khi vào lại; câu cùng đoạn văn không bị tách", () => {
  const a1 = EX.paperFor(priv, "hs1"), a2 = EX.paperFor(priv, "hs1"), b = EX.paperFor(priv, "hs2");
  assert.deepEqual(a1, a2);
  const ids = p => p[0].items.map(q => q.id).join(",");
  const many = new Set(["hs1", "hs2", "hs3", "hs4", "hs5", "hs6"].map(u => ids(EX.paperFor(priv, u))));
  assert.ok(many.size > 1);
  for (const u of ["hs1", "hs2", "hs3", "hs4", "hs5"]) {
    const s = ids(EX.paperFor(priv, u));
    assert.match(s, /G1,G2/);
  }
  assert.equal(ids(b).split(",").length, 6);
});

t("trộn phương án: đáp án đổi chỗ theo, chấm đúng; câu có 'Cả A và B' giữ nguyên", () => {
  for (const u of ["u1", "u2", "u3", "u4", "u5", "u6", "u7"]) {
    const parts = EX.paperFor(priv, u);
    const q1 = parts[0].items.find(q => q.id === "Q1");
    assert.equal(q1.lua_chon[q1.dap_an], "cQ1");
    const q3 = parts[0].items.find(q => q.id === "Q3");
    assert.deepEqual(q3.lua_chon, ["x", "y", "Cả A và B", "z"]); assert.equal(q3.perm, undefined);
    // Học sinh chọn đúng theo vị trí hiển thị → được điểm; quy về phương án gốc = 2.
    const resp = { Q1: q1.dap_an };
    const r = gradeExam(parts, resp);
    assert.equal(r.detail.find(d => d.id === "Q1").correct, true);
    assert.equal(EX.toOriginal(parts, resp).Q1, 2);
  }
  const off = EX.paperFor(priv, "u1", { shuffleOptions: false });
  assert.deepEqual(off[0].items.find(q => q.id === "Q1").lua_chon, ["aQ1", "bQ1", "cQ1", "dQ1"]);
});

t("nhiều đề gốc: học sinh được chia đều vào các đề, mã đề bắt đầu bằng số đề gốc", () => {
  const p2 = { papers: [priv.parts, [{ dang: "mcq", points: 0.25, items: [mcq("R1"), mcq("R2")] }]] };
  const seen = new Set();
  for (let i = 0; i < 40; i++) { const v = EX.variantOf(p2, "hs" + i); seen.add(v); assert.equal(EX.maDe(p2, "hs" + i, "e1")[0], String(v + 1)); }
  assert.deepEqual([...seen].sort(), [0, 1]);
  assert.match(EX.maDe(p2, "hs1", "e1"), /^\d{4}$/);
});

t("đề gửi học sinh không còn đáp án, lời giải, hoán vị", () => {
  const q = EX.strip({ ...mcq("Q"), loi_giai: "x", perm: [1, 0, 2, 3], y: [{ nd: "a", dung: true }] });
  assert.equal(q.dap_an, undefined); assert.equal(q.loi_giai, undefined); assert.equal(q.perm, undefined); assert.deepEqual(q.y, [{ nd: "a" }]);
});

t("tạm dừng giữ thời gian còn lại; tiếp tục cộng lại đúng", () => {
  const now = 1_000_000;
  const p = EX.proctorTransition({ status: "doing", deadlineMs: now + 600000 }, "pause", now);
  assert.equal(p.set.status, "paused"); assert.equal(p.set.remainingMs, 600000);
  const r = EX.proctorTransition({ status: "paused", remainingMs: 600000 }, "resume", now + 300000);
  assert.equal(r.set.deadlineMs, now + 300000 + 600000);
  assert.ok(EX.proctorTransition({ status: "submitted" }, "pause", now).error);
});

t("đổi máy: máy mới vào được, thời gian còn lại giữ nguyên; máy lạ bị chặn khi chưa cho đổi", () => {
  const now = 5_000_000;
  const s = { status: "doing", deadlineMs: now + 1200000, deviceId: "A" };
  assert.match(EX.joinDecision(s, "B", now, 3600000, true).error, /máy khác/);
  assert.deepEqual(EX.joinDecision(s, "A", now, 3600000, true).set, {});
  const tr = EX.proctorTransition(s, "transfer", now + 60000);
  assert.equal(tr.set.remainingMs, 1140000); assert.equal(tr.set.allowTransfer, true);
  const s2 = { ...s, ...tr.set };
  const j = EX.joinDecision(s2, "B", now + 200000, 3600000, true);
  assert.equal(j.transferred, true); assert.equal(j.set.deviceId, "B"); assert.equal(j.set.deadlineMs, now + 200000 + 1140000);
  assert.equal(EX.joinDecision({ status: "paused", deviceId: "A" }, "A", now, 1, true).paused, true);
});

t("phát đề đồng loạt: chưa phát thì chờ, phát rồi mới tính giờ", () => {
  const exam = { releaseMode: "manual", releasedRooms: ["p1"] };
  assert.equal(EX.released(exam, "p1"), true); assert.equal(EX.released(exam, "p2"), false);
  assert.equal(EX.released({}, "p9"), true);
  assert.deepEqual(EX.joinDecision(null, "A", 0, 1, false), { create: "waiting" });
  assert.equal(EX.joinDecision({ status: "waiting" }, "A", 0, 1, false).waiting, true);
  assert.equal(EX.joinDecision({ status: "waiting" }, "A", 100, 3000, true).set.deadlineMs, 3100);
});

t("đình chỉ phải ghi lý do; cộng giờ khi tạm dừng cộng vào thời gian còn lại", () => {
  assert.match(EX.proctorTransition({ status: "doing" }, "suspend", 0, { reason: "" }).error, /lý do/);
  assert.equal(EX.proctorTransition({ status: "doing" }, "suspend", 0, { reason: "Sử dụng tài liệu" }).finish, "suspended");
  assert.equal(EX.proctorTransition({ status: "paused", remainingMs: 1000 }, "extend", 0, { minutes: 5 }).set.remainingMs, 301000);
});

t("thời gian từng câu: bỏ mã lạ, số âm; tổng không vượt thời gian làm bài", () => {
  assert.deepEqual(EX.cleanTiming('{"Q1":30,"Q2":-5,"X":99,"Q3":"12.7"}', ["Q1", "Q2", "Q3"], 0), { Q1: 30, Q3: 12 });
  const c = EX.cleanTiming({ Q1: 600, Q2: 600 }, ["Q1", "Q2"], 600);
  assert.ok(c.Q1 + c.Q2 <= 600);
  assert.deepEqual(EX.cleanTiming("hỏng", ["Q1"], 0), {});
});

t("ân hạn nộp bài khi mất mạng: mặc định 2 phút, giới hạn 1–30", () => {
  assert.equal(EX.graceMs({}), 120000); assert.equal(EX.graceMs({ graceMin: 5 }), 300000); assert.equal(EX.graceMs({ graceMin: 99 }), 1800000);
});

t("dựng nhiều đề gốc từ ngân hàng: các đề khác câu khi ngân hàng đủ", () => {
  const bank = Array.from({ length: 30 }, (_, i) => mcq("B" + i));
  const bp = { parts: [{ dang: "mcq", count: 10, points: 0.25 }] };
  const used = new Set();
  const a = BANK.buildMock(bp, bank, Math.random, used); a.parts[0].items.forEach(q => used.add(q.id));
  const b = BANK.buildMock(bp, bank, Math.random, used);
  assert.equal(a.parts[0].items.length, 10); assert.equal(b.parts[0].items.length, 10);
  assert.equal(b.parts[0].items.filter(q => used.has(q.id)).length, 0);
  // Ngân hàng không đủ: đề sau được dùng lại câu.
  const c = BANK.buildMock({ parts: [{ dang: "mcq", count: 25 }] }, bank, Math.random, used);
  assert.equal(c.parts[0].items.length, 25);
});

t("đề tự luận gửi học sinh không có hướng dẫn chấm; câu bổ sung bỏ trường quản lý", () => {
  const de = BANK.stripEssaySet({ id: "V1", doan_trich: "x", cau: [{ id: "c1", hoi: "?", diem: 1, huong_dan: "bí mật" }] });
  assert.equal(de.cau[0].huong_dan, undefined);
  const q = BANK.cleanItem({ id: "X", de: "?", trang_thai: "da_duyet", createdBy: "u", ghi_chu: "n" });
  assert.deepEqual(Object.keys(q), ["id", "de"]);
});

t("ma trận đề: rút đúng từng ô (dạng × chủ đề × mức độ), báo ô thiếu câu", () => {
  const bank = [];
  for (let i = 0; i < 6; i++) bank.push(mcq("H" + i, { chu_de: "ham-so", muc_do: "nhan_biet" }));
  for (let i = 0; i < 3; i++) bank.push(mcq("V" + i, { chu_de: "vecto", muc_do: "thong_hieu" }));
  bank.push({ id: "S1", dang: "short_answer", chu_de: "ham-so", muc_do: "van_dung", dap_an: ["1"] });
  const m = [{ dang: "mcq", chu_de: "ham-so", muc_do: "nhan_biet", count: 4 }, { dang: "mcq", chu_de: "vecto", muc_do: "thong_hieu", count: 5 }, { dang: "short_answer", count: 1 }];
  const r = BANK.buildFromMatrix(m, bank, { mcq: { points: 0.25, label: "PHẦN I" } });
  const mc = r.parts.find(p => p.dang === "mcq");
  assert.equal(mc.items.filter(q => q.chu_de === "ham-so").length, 4);
  assert.equal(mc.items.filter(q => q.chu_de === "vecto").length, 3);
  assert.equal(mc.label, "PHẦN I"); assert.equal(mc.points, 0.25);
  assert.equal(r.short, true); assert.deepEqual(r.missing, [{ row: 2, need: 5, have: 3 }]);
  assert.equal(r.parts.find(p => p.dang === "short_answer").points, 0.5);
  const st = BANK.bankStats(bank);
  assert.equal(st["mcq|ham-so|nhan_biet"], 6); assert.equal(st["short_answer|ham-so|van_dung"], 1);
});

t("hình phương án trộn cùng phương án; hình lời giải không gửi cho học sinh", () => {
  const P = { parts: [{ dang: "mcq", items: [mcq("H1", { hinh_pa: ["h0", "h1", "h2", "h3"], hinh_lg: "lg", hinh: "de" })] }] };
  for (const u of ["hs1", "hs2", "hs3", "hs4"]) {
    const q = EX.paperFor(P, u)[0].items[0];
    q.lua_chon.forEach((o, i) => assert.equal(q.hinh_pa[i], "h" + "abcd".indexOf(o[0])));
    const s = EX.strip(q);
    assert.equal(s.hinh_lg, undefined); assert.equal(s.hinh, "de"); assert.equal(s.dap_an, undefined);
  }
});

t("đề THCS theo Công văn 7991: ma trận mặc định 7–3, phạm vi chủ đề và lớp, phần tự luận", () => {
  const fs = req("node:fs");
  const bps = JSON.parse(fs.readFileSync(new URL("../data/exams.json", import.meta.url)));
  const bp = bps["toan-cs"];
  assert.equal(bp.cv, "7991");
  const bank = [];
  const add = (dang, chu_de, muc_do, k, extra = {}) => { for (let i = 0; i < k; i++) bank.push({ id: `${dang}-${chu_de}-${muc_do}-${i}`, dang, chu_de, muc_do, nhom: "lop-9", ...extra,
    ...(dang === "mcq" ? { lua_chon: ["a", "b", "c", "d"], dap_an: 0 } : dang === "true_false" ? { y: [{ nd: "a", dung: true }, { nd: "b", dung: false }, { nd: "c", dung: true }, { nd: "d", dung: false }] }
      : dang === "short_answer" ? { dap_an: ["1"] } : { diem: 1, loi_giai: "HDC" }) }); };
  for (const c of ["c1", "c2"]) { add("mcq", c, "nhan_biet", 10); add("mcq", c, "thong_hieu", 6); add("true_false", c, "nhan_biet", 3); add("true_false", c, "thong_hieu", 3);
    add("short_answer", c, "van_dung", 5); add("essay", c, "van_dung", 4); }
  add("mcq", "c1", "nhan_biet", 5, { nhom: "lop-8" });
  for (const useShort of [true, false]) {
    const cv = BANK.cv7991(bp, useShort);
    const r = BANK.buildFromMatrix(cv.rows, bank, cv.partCfg, Math.random, new Set(), { topics: ["c1"], nhom: "lop-9" });
    assert.equal(r.short, false, JSON.stringify(r.missing));
    assert.ok(r.parts.every(p => p.items.every(q => q.chu_de === "c1" && q.nhom === "lop-9")));
    const s = BANK.paperSummary(r.parts);
    assert.equal(s.total, 10); assert.equal(s.tn, 7); assert.equal(s.tl, 3);
    if (!useShort) { assert.deepEqual([s.nhan_biet, s.thong_hieu, s.van_dung], [4, 3, 3]); assert.ok(!r.parts.some(p => p.dang === "short_answer")); }
    const es = r.parts.find(p => p.dang === "essay");
    assert.equal(es.items.length, 3); assert.match(es.label, useShort ? /PHẦN IV/ : /PHẦN III/);
    assert.equal(EX.strip(es.items[0]).loi_giai, undefined);
  }
});

t("chấm bài có tự luận: trắc nghiệm chấm máy, tự luận chờ giáo viên chấm", () => {
  const parts = [{ dang: "mcq", points: 0.25, items: [mcq("M1"), mcq("M2")] }, { dang: "essay", points: 1, items: [{ id: "E1", dang: "essay", diem: 1.5 }] }];
  const r = gradeExam(parts, { M1: 2, M2: 0, E1: "Bài làm" });
  assert.equal(r.pending, true); assert.equal(r.earned, 0.25); assert.equal(r.max, 2);
  assert.equal(r.detail.find(d => d.id === "E1").earned, null);
});

t("kiểm tra định kì lớp 10–12 (THPT) theo CV 7991: cấu trúc chung, chỉ rút câu đúng lớp", () => {
  const fs = req("node:fs");
  const bps = JSON.parse(fs.readFileSync(new URL("../data/exams.json", import.meta.url)));
  const li = BANK.thptCv7991(bps, "li"), su = BANK.thptCv7991(bps, "su");
  assert.equal(li.cv, "7991"); assert.equal(li.useShort, true); assert.equal(su.useShort, false);
  assert.equal(BANK.thptCv7991(bps, "khong-co"), null);
  const sum = rows => rows.reduce((a, r) => a + ({ mcq: 0.25, true_false: 1, short_answer: 0.5, essay: 1 }[r.dang]) * r.count, 0);
  assert.equal(sum(BANK.cv7991(li, true).rows), 10); assert.equal(sum(BANK.cv7991(su, false).rows), 10);
  for (const m of ["van", "anh"]) { const b = BANK.thptCv7991(bps, m); assert.equal(b.useShort, false); assert.equal(sum(BANK.cv7991(b, false).rows), 10); }
  assert.equal(BANK.inScope({ chu_de: "x" }, { nhom: "lop-12" }), false, "câu ôn thi không ghi lớp không vào đề định kì");
  assert.equal(BANK.inScope({ chu_de: "x", nhom: "lop-12" }, { nhom: "lop-12", topics: [] }), true);
});

t("nhóm Ôn tập, lớp N không phải đoạn văn: rút ngẫu nhiên và trộn thứ tự cho từng học sinh", () => {
  for (const nhom of ["on-tap", "lop-9"]) {
    const pool = Array.from({ length: 300 }, (_, i) => mcq(nhom + i, { nhom, chu_de: "c", muc_do: "nhan_biet" }));
    const seen = new Set();
    for (let i = 0; i < 50; i++) BANK.buildFromMatrix([{ dang: "mcq", chu_de: "c", count: 12 }], pool).parts[0].items.forEach(q => seen.add(q.id));
    assert.ok(seen.size > 150, `${nhom}: chỉ gặp ${seen.size} câu`);
    const orders = new Set(Array.from({ length: 40 }, (_, i) => EX.paperFor({ parts: [{ dang: "mcq", items: pool.slice(0, 12) }] }, "hs" + i)[0].items.map(q => q.id).join()));
    assert.ok(orders.size > 30, `${nhom}: ${orders.size} thứ tự câu`);
  }
});

t("thi thử tốt nghiệp: không lẫn câu riêng lớp 10, 11; mức độ 4–3–3, thiếu mức thì bù", () => {
  const bank = [];
  for (const nhom of [undefined, "on-tap", "lop-10", "lop-11", "lop-12"]) for (const muc_do of ["nhan_biet", "thong_hieu", "van_dung"])
    for (let i = 0; i < 20; i++) bank.push(mcq(`${nhom}-${muc_do}-${i}`, { nhom, muc_do, chu_de: nhom || "x" }));
  const bp = { parts: [{ dang: "mcq", count: 10 }] };
  const dem = (items, m) => items.filter(q => q.muc_do === m).length;
  for (let i = 0; i < 50; i++) {
    const it = BANK.buildMock(bp, bank).parts[0].items;
    assert.ok(it.every(q => q.nhom !== "lop-10" && q.nhom !== "lop-11"));
    assert.deepEqual([dem(it, "nhan_biet"), dem(it, "thong_hieu"), dem(it, "van_dung")], [4, 3, 3]);
    assert.ok(BANK.buildFromMatrix([{ dang: "mcq", count: 10 }], bank).parts[0].items.every(BANK.forMock));
  }
  assert.equal(BANK.buildFromMatrix([{ dang: "mcq", chu_de: "lop-10", count: 5 }], bank).parts[0].items.length, 5, "chọn rõ chủ đề lớp 10 thì vẫn lấy");
  const thieu = BANK.buildMock(bp, bank.filter(q => q.muc_do !== "van_dung"));
  assert.equal(thieu.parts[0].items.length, 10); assert.equal(thieu.short, false);
  assert.equal(new Set(thieu.parts[0].items.map(q => q.id)).size, 10);
});

t("câu cùng lớp (nhom lop-N) được rút ngẫu nhiên, không bị coi là một đoạn văn", () => {
  const pool = Array.from({ length: 40 }, (_, i) => ({ id: "q" + i, nhom: "lop-12", dang: "mcq" }));
  const seen = new Set(); for (let k = 0; k < 20; k++) seen.add(BANK.pickForPart(pool, 5).map(q => q.id).join());
  assert.ok(seen.size > 1, "mỗi lần rút phải khác nhau");
  const p = [{ id: "a", nhom: "P1", so: 2 }, { id: "b", nhom: "P1", so: 1 }, { id: "c" }];
  assert.deepEqual(BANK.groupByPassage(p).map(q => q.id), ["b", "a", "c"]);
  assert.deepEqual(BANK.pickForPart(p.slice(0, 2), 2).map(q => q.id), ["b", "a"]);
});

console.log(`\n${n} nhóm kiểm thử đạt.`);
