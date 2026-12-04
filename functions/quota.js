// Hạn mức tài khoản theo cấp: Quản trị → Sở (tỉnh/thành) → Trường → Lớp.
// Mỗi cấp chỉ chia cho cấp dưới trong phạm vi hạn mức mình có. Hàm thuần để kiểm thử: node tools/test-han-muc.mjs

// Tài khoản tính vào hạn mức lớp: giáo viên, học sinh (có lớp). Hiệu trưởng chỉ tính vào hạn mức trường.
const CLASS_ROLES = ["teacher", "student"];

// Hạn mức mặc định của mỗi Sở khi Quản trị chưa cấp riêng.
const DEFAULT_PROVINCE_QUOTA = 1000;
const provinceQuotaOf = q => Number(q) > 0 ? Number(q) : DEFAULT_PROVINCE_QUOTA;

// Chia hạn mức Sở cho trường (Quản trị hay Sở đều không vượt). provQuota trống/0 = mặc định 1000.
function provinceCheck({ provQuota, allocated, oldQuota, newQuota }) {
  const quota = provinceQuotaOf(provQuota);
  const others = (allocated || 0) - (oldQuota || 0);
  if (others + newQuota > quota) {
    return `Vượt hạn mức của Sở: hạn mức ${quota}${Number(provQuota) > 0 ? "" : " (mặc định)"}, đã chia cho các trường khác ${others}, chỉ còn ${Math.max(0, quota - others)} để cấp cho trường này.`;
  }
  return "";
}

// Tổng đã chia cho lớp và phần tài khoản không thuộc lớp nào có hạn mức (hiệu trưởng, lớp chưa phân).
function classTotals(quotas, classUsed, schoolUsed) {
  const allocated = Object.values(quotas || {}).reduce((t, q) => t + (Number(q) || 0), 0);
  const inClasses = Object.keys(quotas || {}).reduce((t, c) => t + (classUsed[c] || 0), 0);
  return { allocated, reserved: Math.max(0, (schoolUsed || 0) - inClasses) };
}

// Hạn mức trường mới không nhỏ hơn số đã dùng và phần đã chia cho các lớp.
function schoolQuotaCheck({ newQuota, used, quotas, classUsed }) {
  if (newQuota < (used || 0)) return `Hạn mức không được nhỏ hơn số tài khoản trường đang dùng (${used}).`;
  const { allocated, reserved } = classTotals(quotas, classUsed || {}, used);
  if (allocated + reserved > newQuota) return `Hạn mức không được nhỏ hơn phần Hiệu trưởng đã chia cho các lớp (${allocated}) cộng tài khoản ngoài lớp (${reserved}).`;
  return "";
}

// Hiệu trưởng chia hạn mức trường cho các lớp. quotas: { "12A1": 45, ... }.
function classQuotaCheck({ schoolQuota, schoolUsed, quotas, classUsed }) {
  for (const [c, q] of Object.entries(quotas)) {
    if (!String(c).trim()) return "Tên lớp trống.";
    if (!Number.isInteger(q) || q < 0) return `Hạn mức lớp ${c} phải là số nguyên không âm.`;
    if (q < (classUsed[c] || 0)) return `Lớp ${c} đang có ${classUsed[c]} tài khoản, hạn mức không được nhỏ hơn số này.`;
  }
  const { allocated, reserved } = classTotals(quotas, classUsed, schoolUsed);
  if (allocated + reserved > schoolQuota) {
    return `Tổng hạn mức các lớp (${allocated})${reserved ? ` cộng ${reserved} tài khoản ngoài lớp (hiệu trưởng, lớp chưa phân)` : ""} vượt hạn mức trường (${schoolQuota}). Các lớp chỉ được chia tối đa ${Math.max(0, schoolQuota - reserved)} tài khoản.`;
  }
  return "";
}

// Xét từng tài khoản khi tạo. Trường đã chia hạn mức theo lớp (có ít nhất một lớp có hạn mức) thì giáo viên,
// học sinh chỉ vào lớp có hạn mức; lớp còn bao nhiêu suất thì nhận bấy nhiêu tài khoản đầu tiên, phần dư báo lỗi.
// rows: [{ role, className }]. Trả về mảng lỗi ("" = được tạo) theo thứ tự rows.
function classAdmit({ quotas, classUsed, rows }) {
  const on = Object.keys(quotas || {}).length > 0;
  const taken = {};
  return rows.map(r => {
    if (!on || !CLASS_ROLES.includes(r.role)) return "";
    const c = r.className;
    if (!(c in quotas)) return `Lớp ${c} chưa được Hiệu trưởng phân hạn mức tài khoản.`;
    const used = (classUsed[c] || 0) + (taken[c] || 0);
    if (used + 1 > quotas[c]) return `Vượt hạn mức lớp ${c}: lớp được ${quotas[c]} tài khoản, đã đủ.`;
    taken[c] = (taken[c] || 0) + 1;
    return "";
  });
}

// Chuẩn hóa bảng hạn mức lớp gửi lên: bỏ lớp có hạn mức trống, gộp khoảng trắng tên lớp.
function normalizeQuotas(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    const c = String(k).trim().replace(/\s+/g, " ");
    if (!c || v === "" || v === null || v === undefined) continue;
    out[c] = Number(v);
  }
  return out;
}

module.exports = { CLASS_ROLES, DEFAULT_PROVINCE_QUOTA, provinceQuotaOf, provinceCheck, classTotals, schoolQuotaCheck, classQuotaCheck, classAdmit, normalizeQuotas };
