// 34 đơn vị hành chính cấp tỉnh từ 01/7/2025 (Nghị quyết 202/2025/QH15).
export const PROVINCES = [
  ["ha-noi", "Thành phố Hà Nội"], ["hue", "Thành phố Huế"], ["hai-phong", "Thành phố Hải Phòng"],
  ["da-nang", "Thành phố Đà Nẵng"], ["ho-chi-minh", "Thành phố Hồ Chí Minh"], ["can-tho", "Thành phố Cần Thơ"],
  ["lai-chau", "Tỉnh Lai Châu"], ["dien-bien", "Tỉnh Điện Biên"], ["son-la", "Tỉnh Sơn La"],
  ["lang-son", "Tỉnh Lạng Sơn"], ["quang-ninh", "Tỉnh Quảng Ninh"], ["thanh-hoa", "Tỉnh Thanh Hóa"],
  ["nghe-an", "Tỉnh Nghệ An"], ["ha-tinh", "Tỉnh Hà Tĩnh"], ["cao-bang", "Tỉnh Cao Bằng"],
  ["tuyen-quang", "Tỉnh Tuyên Quang"], ["lao-cai", "Tỉnh Lào Cai"], ["thai-nguyen", "Tỉnh Thái Nguyên"],
  ["phu-tho", "Tỉnh Phú Thọ"], ["bac-ninh", "Tỉnh Bắc Ninh"], ["hung-yen", "Tỉnh Hưng Yên"],
  ["ninh-binh", "Tỉnh Ninh Bình"], ["quang-tri", "Tỉnh Quảng Trị"], ["quang-ngai", "Tỉnh Quảng Ngãi"],
  ["gia-lai", "Tỉnh Gia Lai"], ["khanh-hoa", "Tỉnh Khánh Hòa"], ["lam-dong", "Tỉnh Lâm Đồng"],
  ["dak-lak", "Tỉnh Đắk Lắk"], ["dong-nai", "Tỉnh Đồng Nai"], ["tay-ninh", "Tỉnh Tây Ninh"],
  ["vinh-long", "Tỉnh Vĩnh Long"], ["dong-thap", "Tỉnh Đồng Tháp"], ["ca-mau", "Tỉnh Cà Mau"],
  ["an-giang", "Tỉnh An Giang"]
].map(([id, name]) => ({ id, name }));

export const provinceName = id => (PROVINCES.find(p => p.id === id) || {}).name || id || "";

export const ROLE_LABEL = {
  admin: "Quản trị hệ thống", province: "Quản lý cấp Sở", principal: "Hiệu trưởng",
  teacher: "Giáo viên", student: "Học sinh", free: "Miễn phí"
};

// Vai trò mà mỗi cấp được phép tạo.
export const CAN_CREATE = {
  admin: ["province", "principal", "teacher", "student", "admin"],
  province: ["principal", "teacher", "student"],
  principal: ["teacher", "student"],
  teacher: [],
  student: []
};

// Mật khẩu mặc định khi cấp tài khoản mới; người dùng phải đổi ở lần đăng nhập đầu.
export const DEFAULT_PASSWORD = "dayhocso@123";

// Cấp dưới mà mỗi vai trò được xem, quản lý (không thấy tài khoản ngang cấp hoặc cấp trên; Quản trị thấy tất cả).
export const BELOW = {
  province: ["principal", "teacher", "student"],
  principal: ["teacher", "student"],
  teacher: ["student"],
  student: []
};
export function isBelow(c, t) {
  if (!t) return false;
  if (c.role === "admin") return true;
  if (t.uid && c.uid && t.uid === c.uid) return false;
  if (!(BELOW[c.role] || []).includes(t.role)) return false;
  if (c.role === "province") return t.provinceId === c.provinceId;
  if (c.role === "principal") return t.schoolId === c.schoolId;
  if (c.role === "teacher") return t.schoolId === c.schoolId && t.className === c.className;
  return false;
}
