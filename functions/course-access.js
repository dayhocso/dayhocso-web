/* Quyền xem khóa học (mục Ôn luyện) theo cấp: Quản trị → Sở → Hiệu trưởng → Giáo viên → Học sinh.
 * users/{uid}.courseAccess = "all" | [mã khóa]; chưa có trường này (tài khoản tạo trước khi có tính năng) = "all".
 * Người cấp chỉ cấp được khóa mình đang có; Quản trị luôn có "all". Thu hồi không cần có khóa đó.
 * Đổi quyền theo kiểu "set" giữ nguyên các khóa của người nhận nằm ngoài quyền người cấp.
 * Kiểm thử: node tools/test-khoa-hoc.mjs */

const ID = /^[A-Za-z0-9_-]{1,80}$/;

function accessOf(p) {
  if (!p) return [];
  if (p.role === "admin") return "all";
  const a = p.courseAccess;
  return a === undefined || a === null || a === "all" ? "all" : (Array.isArray(a) ? a.filter(x => typeof x === "string") : []);
}

// Chuẩn hóa danh sách khóa gửi lên: "all" hoặc mảng mã hợp lệ, không trùng (tối đa 1000).
function normalize(input) {
  if (input === "all") return "all";
  if (!Array.isArray(input)) return null;
  return [...new Set(input.map(x => String(x || "").trim()).filter(x => ID.test(x)))].slice(0, 1000);
}

// Khóa người cấp (quyền mine) được cấp trong danh sách want. Trả về { ok: mảng | "all", denied: mảng }.
function grantable(mine, want) {
  if (want === "all") return mine === "all" ? { ok: "all", denied: [] } : { ok: [], denied: ["all"] };
  if (mine === "all") return { ok: want.slice(), denied: [] };
  const has = new Set(mine);
  return { ok: want.filter(x => has.has(x)), denied: want.filter(x => !has.has(x)) };
}

// "all" → danh sách đầy đủ (allIds do giao diện gửi lên, chỉ dùng khi phải tách "all" thành từng khóa).
const expand = (a, allIds) => a === "all" ? allIds.slice() : a;

/* Tính quyền mới của người nhận.
 *   mine: quyền người cấp; cur: quyền hiện tại của người nhận; mode: add | remove | set; want: "all" | mảng
 * Trả về { next, error } — next là "all" hoặc mảng (đã sắp xếp). */
function nextAccess({ mine, cur, mode, want, allIds = [] }) {
  if (want === null || want === undefined) return { error: "Danh sách khóa học không hợp lệ." };
  if (mode === "add") {
    const g = grantable(mine, want);
    if (g.denied.length) return { error: deniedMsg(g.denied) };
    if (cur === "all" || g.ok === "all") return { next: "all" };
    return { next: [...new Set([...cur, ...g.ok])].sort() };
  }
  if (mode === "remove") {
    if (want === "all") return { next: [] };
    const drop = new Set(want);
    return { next: expand(cur, allIds).filter(x => !drop.has(x)).sort() };
  }
  if (mode === "set") {
    const g = grantable(mine, want);
    if (g.denied.length) return { error: deniedMsg(g.denied) };
    if (g.ok === "all") return { next: "all" };
    if (mine === "all") return { next: [...new Set(g.ok)].sort() };
    // Giữ các khóa người nhận đang có mà người cấp không quản lý.
    const has = new Set(mine);
    const keep = expand(cur, allIds).filter(x => !has.has(x));
    return { next: [...new Set([...keep, ...g.ok])].sort() };
  }
  return { error: "Thao tác không hợp lệ." };
}

function deniedMsg(denied) {
  return denied[0] === "all"
    ? "Chỉ người có quyền xem tất cả khóa học mới cấp được “Tất cả khóa học”."
    : `Không cấp được khóa ngoài quyền của mình: ${denied.slice(0, 5).join(", ")}${denied.length > 5 ? "…" : ""}.`;
}

// Quyền cho tài khoản mới: không gửi danh sách thì giống quyền người tạo.
function forNewUser(mine, input) {
  if (input === undefined) return { next: mine === "all" ? "all" : mine.slice().sort() };
  const want = normalize(input);
  if (want === null) return { error: "Danh sách khóa học không hợp lệ." };
  return nextAccess({ mine, cur: [], mode: "set", want });
}

// Người gọi có được đổi quyền khóa học của tài khoản đích không (cấp trên với cấp dưới trong phạm vi).
function canGrant(c, t) {
  if (!c || !t || c.uid === t.uid || t.role === "admin") return false;
  if (c.role === "admin") return true;
  if (c.role === "province") return t.provinceId === c.provinceId && ["principal", "teacher", "student"].includes(t.role);
  if (c.role === "principal") return t.schoolId === c.schoolId && ["teacher", "student"].includes(t.role);
  if (c.role === "teacher") return t.role === "student" && t.schoolId === c.schoolId && t.className === c.className;
  return false;
}

module.exports = { accessOf, normalize, grantable, nextAccess, forNewUser, canGrant };
