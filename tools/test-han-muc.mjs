// Kiểm thử hạn mức tài khoản theo cấp (functions/quota.js): node tools/test-han-muc.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const Q = createRequire(import.meta.url)("../functions/quota.js");
let n = 0; const t = (name, fn) => { fn(); n++; console.log("✓", name); };

t("Sở chia cho trường không vượt hạn mức Quản trị cấp (ví dụ Hà Nội 1000)", () => {
  assert.equal(Q.provinceCheck({ role: "province", provQuota: 1000, allocated: 900, oldQuota: 0, newQuota: 100 }), "");
  assert.match(Q.provinceCheck({ role: "province", provQuota: 1000, allocated: 900, oldQuota: 0, newQuota: 101 }), /chỉ còn 100/);
  // Sửa hạn mức trường đang có 100 lên 200: tính lại sau khi trả 100 cũ.
  assert.equal(Q.provinceCheck({ role: "province", provQuota: 1000, allocated: 900, oldQuota: 100, newQuota: 200 }), "");
  assert.match(Q.provinceCheck({ role: "province", provQuota: 1000, allocated: 900, oldQuota: 100, newQuota: 201 }), /Vượt/);
});
t("Sở chưa được cấp hạn mức thì không chia được; Quản trị thì được", () => {
  assert.match(Q.provinceCheck({ role: "province", provQuota: 0, allocated: 0, oldQuota: 0, newQuota: 10 }), /chưa cấp/);
  assert.equal(Q.provinceCheck({ role: "admin", provQuota: 0, allocated: 0, oldQuota: 0, newQuota: 10 }), "");
  assert.match(Q.provinceCheck({ role: "admin", provQuota: 50, allocated: 40, oldQuota: 0, newQuota: 20 }), /Vượt/);
});
t("Hiệu trưởng chia cho lớp không vượt hạn mức trường (ví dụ Việt Đức 100)", () => {
  assert.equal(Q.classQuotaCheck({ schoolQuota: 100, schoolUsed: 0, quotas: { "10A1": 45, "10A2": 55 }, classUsed: {} }), "");
  assert.match(Q.classQuotaCheck({ schoolQuota: 100, schoolUsed: 0, quotas: { "10A1": 45, "10A2": 56 }, classUsed: {} }), /vượt hạn mức trường \(100\)/);
  // 1 tài khoản hiệu trưởng (ngoài lớp) chiếm 1 suất của trường.
  assert.match(Q.classQuotaCheck({ schoolQuota: 100, schoolUsed: 1, quotas: { "10A1": 45, "10A2": 55 }, classUsed: {} }), /tối đa 99/);
  assert.match(Q.classQuotaCheck({ schoolQuota: 100, schoolUsed: 30, quotas: { "10A1": 20 }, classUsed: { "10A1": 30 } }), /đang có 30/);
});
t("tạo tài khoản theo hạn mức lớp: lớp còn bao nhiêu suất nhận bấy nhiêu", () => {
  const S = c => ({ role: "student", className: c });
  assert.deepEqual(Q.classAdmit({ quotas: {}, classUsed: {}, rows: [S("12A1")] }), [""]);
  const e = Q.classAdmit({ quotas: { "12A1": 40 }, classUsed: { "12A1": 38 }, rows: [S("12A1"), S("12A1"), S("12A1"), S("12A2"), { role: "principal", className: "Ban giám hiệu" }] });
  assert.equal(e[0], ""); assert.equal(e[1], ""); assert.match(e[2], /đã đủ/); assert.match(e[3], /chưa được Hiệu trưởng phân/); assert.equal(e[4], "");
});
t("Sở giảm hạn mức trường không thấp hơn phần đã chia cho lớp", () => {
  assert.match(Q.schoolQuotaCheck({ newQuota: 80, used: 10, quotas: { "10A1": 45, "10A2": 45 }, classUsed: { "10A1": 5 } }), /đã chia cho các lớp \(90\)/);
  assert.equal(Q.schoolQuotaCheck({ newQuota: 100, used: 10, quotas: { "10A1": 45, "10A2": 45 }, classUsed: { "10A1": 9 } }), "");
  assert.match(Q.schoolQuotaCheck({ newQuota: 5, used: 10, quotas: {}, classUsed: {} }), /đang dùng \(10\)/);
});
t("chuẩn hóa bảng hạn mức lớp", () => {
  assert.deepEqual(Q.normalizeQuotas({ " 10A1 ": "45", "10A2": "", "": 3 }), { "10A1": 45 });
});
console.log(`\n${n} kiểm thử đạt.`);
