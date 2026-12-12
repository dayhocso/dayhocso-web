// Nhập tài khoản hàng loạt từ tệp Excel/CSV: đọc cột (tên tiếng Việt hoặc mã cũ), xác định Tỉnh/thành, Trường, vai trò.
// Hàm thuần (không gọi Firebase) để kiểm thử bằng Node: node tools/test-tai-khoan.mjs
import { fold } from "../hoc-lieu/question-rules.js";

// Cột của tệp mẫu (trang "Tài khoản"). Tên cột cũ (ten_dang_nhap, ho_ten, vai_tro, lop, mat_khau) vẫn đọc được.
export const ACCOUNT_COLS = ["STT", "Họ và tên", "Tên đăng nhập / Email", "Vai trò", "Lớp", "Trường", "Tỉnh/thành phố", "Mật khẩu (không bắt buộc)"];
const HEAD = {
  name: ["ho va ten", "ho ten", "ho_ten", "hoten", "ten"],
  username: ["ten dang nhap email", "ten dang nhap", "ten_dang_nhap", "email", "tai khoan", "username"],
  role: ["vai tro", "vai_tro", "role"],
  className: ["lop", "class"],
  school: ["truong", "ten truong", "school"],
  province: ["tinh thanh pho", "tinh", "tinh thanh", "thanh pho", "province"],
  password: ["mat khau khong bat buoc", "mat khau", "mat_khau", "password"]
};
const headKey = h => { const f = fold(h).replace(/_/g, " "); return Object.keys(HEAD).find(k => HEAD[k].some(x => fold(x).replace(/_/g, " ") === f)); };

export function parseRole(v, username = "") {
  const f = fold(v);
  if (!f) return String(username).includes("@") ? "teacher" : "student";
  if (["hoc sinh", "hs", "student"].includes(f)) return "student";
  if (["giao vien", "gv", "teacher"].includes(f)) return "teacher";
  if (["hieu truong", "ht", "ban giam hieu", "principal", "pho hieu truong"].includes(f)) return "principal";
  return "";
}

// "Tỉnh Nghệ An", "nghe an", "TP Hà Nội", "ha-noi" → mã tỉnh; không có → "".
export function findProvince(provinces, v) {
  const f = fold(v).replace(/^(tinh|thanh pho|tp)\s+/, "");
  if (!f) return "";
  const p = provinces.find(x => x.id === String(v).trim() || fold(x.name).replace(/^(tinh|thanh pho)\s+/, "") === f);
  return p ? p.id : "";
}

// Tìm trường theo tên (không phân biệt dấu, hoa thường) hoặc mã viết tắt; ưu tiên trường cùng tỉnh.
export function findSchool(schools, v, provinceId = "") {
  const f = fold(v);
  if (!f) return null;
  const hits = schools.filter(s => fold(s.name) === f || (s.code && s.code === String(v).trim().toLowerCase()));
  if (provinceId) return hits.find(s => s.provinceId === provinceId) || null;
  return hits.length === 1 ? hits[0] : null;
}
const sameName = (schools, v) => schools.filter(s => fold(s.name) === fold(v)).length;

// rows: mảng đối tượng {tên cột: giá trị}. ctx: { provinces, schools, roles (vai trò người nhập được tạo),
//   defaultSchool (trường đang chọn), defaultProvince, canCreateSchool, lockedSchoolId (hiệu trưởng), lockedProvinceId (cấp Sở),
//   defaultPassword }.
// Trả về { items: [{ row, user, schoolName, newSchool, errors }], newSchools: [{ key, name, provinceId }] }.
export function parseAccountRows(rows, ctx) {
  const items = [], newSchools = new Map();
  rows.forEach((raw, i) => {
    const r = {};
    for (const [k, v] of Object.entries(raw)) { const hk = headKey(k); if (hk && r[hk] === undefined) r[hk] = String(v ?? "").trim(); }
    if (!r.name && !r.username) return;
    const errors = [];
    const username = (r.username || "").toLowerCase();
    const role = parseRole(r.role, username);
    if (!role) errors.push(`Vai trò "${r.role}" không hợp lệ (Học sinh, Giáo viên, Hiệu trưởng).`);
    else if (!ctx.roles.includes(role)) errors.push(`Bạn không được tạo tài khoản vai trò này.`);

    let provinceId = ctx.lockedProvinceId || findProvince(ctx.provinces, r.province);
    if (r.province && !ctx.lockedProvinceId && !provinceId) errors.push(`Không nhận ra Tỉnh/thành phố "${r.province}".`);
    let school = null, newSchool = null;
    if (ctx.lockedSchoolId) school = ctx.schools.find(s => s.id === ctx.lockedSchoolId) || null;
    else if (r.school) {
      school = findSchool(ctx.schools, r.school, provinceId);
      if (!school && !provinceId && sameName(ctx.schools, r.school) > 1) errors.push(`Có nhiều trường tên "${r.school}" ở các tỉnh khác nhau: ghi thêm cột Tỉnh/thành phố.`);
      else if (!school) {
        const pid = provinceId || ctx.defaultProvince || "";
        if (!ctx.canCreateSchool) errors.push(`Không có trường "${r.school}" trong danh sách.`);
        else if (!pid) errors.push(`Trường "${r.school}" chưa có trên hệ thống: ghi thêm cột Tỉnh/thành phố để tạo trường mới.`);
        else {
          const key = pid + "|" + fold(r.school);
          if (!newSchools.has(key)) newSchools.set(key, { key, name: r.school.replace(/\s+/g, " "), provinceId: pid });
          newSchool = newSchools.get(key);
        }
      }
    } else school = ctx.defaultSchool || null;
    if (school) {
      if (provinceId && school.provinceId !== provinceId) errors.push(`Trường "${school.name}" không thuộc tỉnh/thành đã ghi.`);
      provinceId = school.provinceId;
    } else if (newSchool) provinceId = newSchool.provinceId;
    else if (!errors.length) errors.push("Thiếu Trường: ghi cột Trường hoặc chọn trường ở đầu trang.");

    const className = role === "principal" ? (r.className || "Ban giám hiệu") : r.className;
    if (["teacher", "student"].includes(role) && !className) errors.push("Thiếu Lớp.");
    if (!r.name) errors.push("Thiếu Họ và tên.");
    if (role === "student" && username.includes("@") && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(username)) errors.push(`Email học sinh "${username}" không hợp lệ.`);
    if (role === "student" && !username.includes("@") && !/^[a-z0-9._-]{3,40}$/.test(username)) errors.push(`Tên đăng nhập học sinh "${username}" chỉ gồm chữ thường không dấu, số, dấu chấm, gạch (3–40 kí tự), hoặc dùng email.`);
    if (role && role !== "student" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(username)) errors.push(`Giáo viên, hiệu trưởng đăng nhập bằng email ("${username}").`);
    if (r.password && r.password.length < 6) errors.push("Mật khẩu cần ít nhất 6 kí tự.");
    items.push({
      row: i + 2, errors, newSchool,
      schoolName: school ? school.name : newSchool ? newSchool.name : "",
      user: { username, name: r.name || "", role, className: className || "", provinceId, schoolId: school ? school.id : "", password: r.password || ctx.defaultPassword }
    });
  });
  // Trùng tên đăng nhập trong tệp.
  const seen = new Map();
  for (const it of items) {
    if (!it.user.username) continue;
    if (seen.has(it.user.username)) it.errors.push(`Trùng tên đăng nhập với dòng ${seen.get(it.user.username)}.`);
    else seen.set(it.user.username, it.row);
  }
  return { items, newSchools: [...newSchools.values()] };
}

// Kiểm tra hạn mức từng trường (trường mới mặc định 200). Trả về [{ name, need, room }] các trường vượt.
export function quotaProblems(items, schools, defaultQuota = 200) {
  const need = new Map();
  for (const it of items.filter(x => !x.errors.length)) {
    const k = it.user.schoolId || "new:" + it.newSchool.key;
    need.set(k, (need.get(k) || 0) + 1);
  }
  const out = [];
  for (const [k, n] of need) {
    const s = schools.find(x => x.id === k);
    const room = s ? (s.quota ?? defaultQuota) - (s.used || 0) : defaultQuota;
    if (n > room) out.push({ name: s ? s.name : items.find(x => x.newSchool && "new:" + x.newSchool.key === k).newSchool.name, need: n, room });
  }
  return out;
}
