// Kiểm thử quy trình 5 bước của kì thi: functions/exam-flow.js (máy chủ) và src/kiem-tra/exam-flow.js (giao diện) cùng quy tắc.
//   node tools/test-quy-trinh-thi.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const F = require("../functions/exam-flow.js");
const src = await import("node:fs").then(fs => fs.readFileSync(new URL("../src/kiem-tra/exam-flow.js", import.meta.url), "utf8"));
// Phần quy tắc của bản giao diện (bỏ các dòng import trình duyệt).
const U = await import("data:text/javascript," + encodeURIComponent(src.replace(/^import .*$/gm, "").replace(/\besc\(/g, "String(").replace(/fmtDate\(/g, "String(")));
let n = 0;
const t = (name, fn) => { fn(); n++; };

const ht = { uid: "ht", role: "principal", schoolId: "s1" }, gv = { uid: "gv", role: "teacher", schoolId: "s1" };
const gv2 = { uid: "gv2", role: "teacher", schoolId: "s1", canReviewExam: true }, ht2 = { uid: "ht2", role: "principal", schoolId: "s2" };
const qt = { uid: "qt", role: "admin" };
const ex = (status, extra) => ({ id: "e", schoolId: "s1", createdBy: "gv", status, ...extra });

t("bước theo trạng thái", () => {
  assert.deepEqual(["draft", "tra_lai", "cho_duyet", "open", "closed", "published"].map(F.stepOf), [1, 1, 2, 3, 4, 5]);
  assert.deepEqual(["draft", "tra_lai", "cho_duyet", "open", "closed", "published"].map(U.stepOf), [1, 1, 2, 3, 4, 5]);
});
t("không tự duyệt; người duyệt hợp lệ", () => {
  for (const [who, ok] of [[gv, false], [ht, true], [gv2, true], [ht2, false], [qt, true], [{ uid: "gv3", role: "teacher", schoolId: "s1" }, false]]) {
    assert.equal(F.canReview(who, ex("cho_duyet")), ok, who.uid);
    assert.equal(U.canReview(who, ex("cho_duyet")), ok, "giao diện " + who.uid);
  }
  assert.equal(F.canReview(ht, ex("cho_duyet", { createdBy: "ht" })), false, "hiệu trưởng không tự duyệt đề mình");
  assert.match(F.transition(gv, ex("cho_duyet"), "approve").error, /Không tự duyệt/);
});
t("chuỗi chuyển bước hợp lệ", () => {
  let e = ex("draft");
  for (const [who, act, to] of [[gv, "submit", "cho_duyet"], [ht, "reject", "tra_lai"], [gv, "submit", "cho_duyet"], [ht, "approve", "open"],
    [gv, "close", "closed"], [gv, "reopen", "open"], [gv, "close", "closed"], [ht, "publish", "published"]]) {
    const r = F.transition(who, e, act, { note: "lí do" });
    assert.equal(r.error, undefined, act); assert.equal(r.status, to, act);
    e = { ...e, status: r.status };
  }
});
t("bước sai bị từ chối", () => {
  assert.ok(F.transition(ht, ex("draft"), "approve").error, "chưa gửi duyệt");
  assert.ok(F.transition(ht, ex("cho_duyet"), "reject").error, "trả lại phải có lí do");
  assert.ok(F.transition(gv, ex("open"), "publish").error, "chưa kết thúc thi");
  assert.match(F.transition(gv, ex("closed"), "publish", { pending: 3 }).error, /3 bài/);
  assert.ok(F.transition(gv, ex("published"), "reopen").error, "đã công bố thì không mở lại");
  assert.ok(F.transition(gv2, ex("open", { createdBy: "ht" }), "close").error, "người duyệt không quản lý kì thi");
  assert.ok(F.transition(gv, ex("open"), "xoa").error);
});
t("công bố điểm", () => {
  assert.equal(F.defaultCongBo({ loai: "dinh-ki" }), "sau");
  assert.equal(F.defaultCongBo({ loai: "thi-thu", hasEssay: true }), "sau");
  assert.equal(F.defaultCongBo({ loai: "thi-thu" }), "ngay");
  assert.equal(F.scoresHidden(ex("closed", { congBo: "sau" })), true);
  assert.equal(F.scoresHidden(ex("published", { congBo: "sau" })), false);
  assert.equal(F.scoresHidden(ex("open", { hasEssay: true })), false, "kì thi cũ (không có congBo) giữ cách cũ");
  assert.equal(F.loaiOf({ cv: "7991" }), "dinh-ki");
});
t("giao diện hiện đúng nút", () => {
  const html = U.flowTable([ex("cho_duyet", { name: "A", flow: [] })], ht, {});
  assert.match(html, /data-review="e"/); assert.doesNotMatch(U.flowTable([ex("cho_duyet", { name: "A" })], gv, {}), /Duyệt đề…/);
  assert.match(U.flowTable([ex("closed", { name: "A", hasEssay: true })], gv, {}), /cham-thi\/e[\s\S]*data-flow="publish"/);
});
console.log(n + " nhóm kiểm thử quy trình kì thi đạt.");
