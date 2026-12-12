// Kiểm thử đọc tệp nhập tài khoản: node tools/test-tai-khoan.mjs
import assert from "node:assert/strict";
import { parseAccountRows, quotaProblems, parseRole, findProvince } from "../src/quan-tri/account-import.js";
import { PROVINCES } from "../src/core/provinces.js";

const schools = [
  { id: "s1", name: "Trường THPT Thử nghiệm dayhocso", code: "thpta", provinceId: "ha-noi", quota: 200, used: 198 },
  { id: "s2", name: "Trường THPT Chu Văn An", code: "cva", provinceId: "ha-noi", quota: 200, used: 0 },
  { id: "s3", name: "Trường THPT Chu Văn An", code: "cvatn", provinceId: "thai-nguyen", quota: 200, used: 0 }
];
const base = { provinces: PROVINCES, schools, roles: ["principal", "teacher", "student"], defaultSchool: null, defaultProvince: "", canCreateSchool: true, lockedSchoolId: "", lockedProvinceId: "", defaultPassword: "dayhocso@123" };
const R = (o) => ({ "Họ và tên": "", "Tên đăng nhập / Email": "", "Vai trò": "", "Lớp": "", "Trường": "", "Tỉnh/thành phố": "", "Mật khẩu (không bắt buộc)": "", ...o });
let n = 0; const t = (name, fn) => { fn(); n++; console.log("✓", name); };

t("vai trò, tỉnh", () => {
  assert.equal(parseRole("Học sinh"), "student"); assert.equal(parseRole("GV"), "teacher"); assert.equal(parseRole("", "a@b.vn"), "teacher");
  assert.equal(findProvince(PROVINCES, "Tỉnh Thái Nguyên"), "thai-nguyen"); assert.equal(findProvince(PROVINCES, "TP Hà Nội"), "ha-noi");
});
t("trường theo tên không dấu, theo mã, trùng tên khác tỉnh", () => {
  const { items } = parseAccountRows([
    R({ "Họ và tên": "An", "Tên đăng nhập / Email": "cva.hs001", "Vai trò": "Học sinh", "Lớp": "12A1", "Trường": "truong thpt chu van an", "Tỉnh/thành phố": "Hà Nội" }),
    R({ "Họ và tên": "Bình", "Tên đăng nhập / Email": "b@x.vn", "Vai trò": "Giáo viên", "Lớp": "12A1", "Trường": "cvatn" })
  ], base);
  assert.deepEqual(items.map(x => x.errors), [[], []]);
  assert.equal(items[0].user.schoolId, "s2"); assert.equal(items[1].user.schoolId, "s3"); assert.equal(items[1].user.provinceId, "thai-nguyen");
});
t("trùng tên trường ở hai tỉnh mà không ghi tỉnh", () => {
  const { items, newSchools } = parseAccountRows([R({ "Họ và tên": "A", "Tên đăng nhập / Email": "a.hs1", "Lớp": "10A", "Trường": "Trường THPT Chu Văn An" })], base);
  assert.ok(items[0].errors[0].includes("nhiều trường")); assert.equal(newSchools.length, 0);
});
t("trường mới cần tỉnh; gộp các dòng cùng trường mới", () => {
  const { items, newSchools } = parseAccountRows([
    R({ "Họ và tên": "A", "Tên đăng nhập / Email": "nt.hs1", "Lớp": "10A", "Trường": "Trường THPT Nguyễn Trãi", "Tỉnh/thành phố": "Hà Nội" }),
    R({ "Họ và tên": "B", "Tên đăng nhập / Email": "nt.hs2", "Lớp": "10A", "Trường": "trường thpt nguyễn trãi", "Tỉnh/thành phố": "Hà Nội" }),
    R({ "Họ và tên": "C", "Tên đăng nhập / Email": "x.hs3", "Lớp": "10A", "Trường": "Trường X" })
  ], base);
  assert.equal(newSchools.length, 1); assert.deepEqual(items[0].errors, []); assert.equal(items[1].newSchool, items[0].newSchool);
  assert.ok(items[2].errors[0].includes("Tỉnh/thành phố"));
});
t("không tạo được trường thì báo lỗi; trường trống dùng trường đang chọn", () => {
  const { items } = parseAccountRows([R({ "Họ và tên": "A", "Tên đăng nhập / Email": "a.hs1", "Lớp": "10A", "Trường": "Trường Y" }), R({ "Họ và tên": "B", "Tên đăng nhập / Email": "b.hs1", "Lớp": "10A" })],
    { ...base, canCreateSchool: false, defaultSchool: schools[1] });
  assert.ok(items[0].errors[0].includes("Không có trường")); assert.equal(items[1].user.schoolId, "s2");
});
t("cột cũ (ten_dang_nhap, ho_ten, vai_tro, lop), hiệu trưởng khóa trường", () => {
  const { items } = parseAccountRows([{ ten_dang_nhap: "thpta.hs009", ho_ten: "Cũ", vai_tro: "hoc_sinh", lop: "11B" }, { ten_dang_nhap: "HT@x.vn", ho_ten: "Hiệu", vai_tro: "Hiệu trưởng" }],
    { ...base, roles: ["teacher", "student"], lockedSchoolId: "s1", lockedProvinceId: "ha-noi" });
  assert.deepEqual(items[0].errors, []); assert.equal(items[0].user.schoolId, "s1");
  assert.ok(items[1].errors.some(e => e.includes("không được tạo")));
});
t("lỗi lớp, tên đăng nhập, trùng trong tệp, hạn mức", () => {
  const rows = [R({ "Họ và tên": "A", "Tên đăng nhập / Email": "Nguyễn An", "Trường": "thpta" }), R({ "Họ và tên": "B", "Tên đăng nhập / Email": "thpta.b", "Lớp": "1", "Trường": "thpta" }),
    R({ "Họ và tên": "C", "Tên đăng nhập / Email": "thpta.c", "Lớp": "1", "Trường": "thpta" }), R({ "Họ và tên": "D", "Tên đăng nhập / Email": "thpta.c", "Lớp": "1", "Trường": "thpta" }),
    R({ "Họ và tên": "E", "Tên đăng nhập / Email": "thpta.e", "Lớp": "1", "Trường": "thpta" })];
  const { items } = parseAccountRows(rows, base);
  assert.ok(items[0].errors.some(e => e.includes("Thiếu Lớp")) && items[0].errors.some(e => e.includes("chữ thường")));
  assert.ok(items[3].errors.some(e => e.includes("Trùng")));
  assert.deepEqual(quotaProblems(items, schools), [{ name: schools[0].name, need: 3, room: 2 }]);
});
t("học sinh dùng email (ghi rõ vai trò); email sai báo lỗi", () => {
  const { items } = parseAccountRows([R({ "Họ và tên": "An", "Tên đăng nhập / Email": "An.HS@Gmail.com", "Vai trò": "Học sinh", "Lớp": "12A1", "Trường": "thpta" }),
    R({ "Họ và tên": "Bình", "Tên đăng nhập / Email": "binh@gmail", "Vai trò": "Học sinh", "Lớp": "12A1", "Trường": "thpta" })], base);
  assert.deepEqual(items[0].errors, []); assert.equal(items[0].user.role, "student"); assert.equal(items[0].user.username, "an.hs@gmail.com");
  assert.ok(items[1].errors.some(e => e.includes("không hợp lệ")));
});
console.log(`\n${n} kiểm thử đạt.`);
