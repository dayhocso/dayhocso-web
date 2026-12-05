// Kiểm thử quyền xem khóa học theo cấp (functions/course-access.js): node tools/test-khoa-hoc.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const CA = createRequire(import.meta.url)("../functions/course-access.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("✓", name); };
const ALL = ["toan", "van", "anh", "kh-nls-1", "kh-toan9-2"];

t("tài khoản cũ chưa có trường courseAccess xem được tất cả; Quản trị luôn tất cả", () => {
  assert.equal(CA.accessOf({ role: "student" }), "all");
  assert.equal(CA.accessOf({ role: "admin", courseAccess: [] }), "all");
  assert.deepEqual(CA.accessOf({ role: "teacher", courseAccess: ["toan"] }), ["toan"]);
});
t("tạo tài khoản: không gửi danh sách thì giống quyền người tạo", () => {
  assert.deepEqual(CA.forNewUser("all", undefined), { next: "all" });
  assert.deepEqual(CA.forNewUser(["van", "toan"], undefined), { next: ["toan", "van"] });
  assert.deepEqual(CA.forNewUser(["toan"], []), { next: [] });
});
t("tạo tài khoản: chỉ cấp được khóa người tạo có", () => {
  assert.deepEqual(CA.forNewUser(["toan", "van"], ["toan"]), { next: ["toan"] });
  assert.match(CA.forNewUser(["toan"], ["toan", "anh"]).error, /ngoài quyền.*anh/);
  assert.match(CA.forNewUser(["toan"], "all").error, /Tất cả khóa học/);
  assert.deepEqual(CA.forNewUser("all", "all"), { next: "all" });
});
t("cấp thêm: gộp với quyền đang có", () => {
  assert.deepEqual(CA.nextAccess({ mine: "all", cur: ["toan"], mode: "add", want: ["anh"] }), { next: ["anh", "toan"] });
  assert.deepEqual(CA.nextAccess({ mine: ["toan", "anh"], cur: ["van"], mode: "add", want: ["anh"] }), { next: ["anh", "van"] });
  assert.match(CA.nextAccess({ mine: ["toan"], cur: [], mode: "add", want: ["anh"] }).error, /ngoài quyền/);
  assert.deepEqual(CA.nextAccess({ mine: "all", cur: [], mode: "add", want: "all" }), { next: "all" });
});
t("thu hồi: tách “Tất cả” thành từng khóa rồi bỏ khóa thu hồi", () => {
  assert.deepEqual(CA.nextAccess({ mine: "all", cur: "all", mode: "remove", want: ["anh"], allIds: ALL }), { next: ["kh-nls-1", "kh-toan9-2", "toan", "van"] });
  assert.deepEqual(CA.nextAccess({ mine: ["toan"], cur: ["toan", "van"], mode: "remove", want: ["van"] }), { next: ["toan"] });
  assert.deepEqual(CA.nextAccess({ mine: ["toan"], cur: ["toan", "van"], mode: "remove", want: "all" }), { next: [] });
});
t("đặt lại: giữ khóa của người nhận mà người cấp không quản lý", () => {
  assert.deepEqual(CA.nextAccess({ mine: ["toan", "anh"], cur: ["toan", "van"], mode: "set", want: ["anh"] }), { next: ["anh", "van"] });
  assert.deepEqual(CA.nextAccess({ mine: "all", cur: ["toan", "van"], mode: "set", want: ["anh"] }), { next: ["anh"] });
  assert.deepEqual(CA.nextAccess({ mine: ["toan"], cur: "all", mode: "set", want: [], allIds: ALL }), { next: ["anh", "kh-nls-1", "kh-toan9-2", "van"] });
});
t("chỉ cấp trên đổi được quyền của cấp dưới trong phạm vi", () => {
  const so = { uid: "so", role: "province", provinceId: "hn" }, ht = { uid: "ht", role: "principal", provinceId: "hn", schoolId: "s1" };
  const gv = { uid: "gv", role: "teacher", schoolId: "s1", className: "12A1" };
  const hs = { uid: "hs", role: "student", schoolId: "s1", className: "12A1", provinceId: "hn" };
  assert.ok(CA.canGrant({ uid: "a", role: "admin" }, so));
  assert.ok(!CA.canGrant({ uid: "a", role: "admin" }, { uid: "b", role: "admin" }));
  assert.ok(CA.canGrant(so, ht)); assert.ok(!CA.canGrant(so, { ...ht, provinceId: "hcm" }));
  assert.ok(CA.canGrant(ht, gv)); assert.ok(!CA.canGrant(gv, ht)); assert.ok(!CA.canGrant(ht, so));
  assert.ok(CA.canGrant(gv, hs)); assert.ok(!CA.canGrant(gv, { ...hs, className: "12A2" }));
  assert.ok(!CA.canGrant(hs, hs));
});
t("chuẩn hóa danh sách khóa", () => {
  assert.deepEqual(CA.normalize(["toan", " toan ", "x y", "", "anh"]), ["toan", "anh"]);
  assert.equal(CA.normalize("all"), "all"); assert.equal(CA.normalize("abc"), null);
});
console.log(`\n${n} kiểm thử đạt.`);
