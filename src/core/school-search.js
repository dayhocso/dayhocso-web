// Tìm trường theo chữ đang gõ, không cần dấu (dùng cho ô gợi ý tên trường; không phụ thuộc trình duyệt).
export const plain = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
const gon = x => plain(x).replace(/\b(truong|thpt|thcs|th)\b|[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
// Tìm trường theo chữ đang gõ: mọi từ đều phải có; tên bắt đầu bằng chữ đang gõ xếp trước.
export function timTruong(items, q) {
  const w = plain(q).replace(/^\s*truong\s+/, "").split(/[^a-z0-9]+/).filter(Boolean), dau = gon(q);
  return items.filter(x => w.every(k => x.tim.includes(k))).map((x, i) => [dau && x.gon.startsWith(dau) ? 0 : 1, i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
// Gõ đủ tên (có hoặc không có dấu, "Trường") mà chỉ một trường khớp thì coi như đã chọn trường đó.
export function trungTen(items, q) {
  const f = s => plain(s).replace(/^\s*truong\s+/, "").replace(/[^a-z0-9]+/g, " ").trim(), a = f(q), h = a ? items.filter(x => f(x.ten) === a) : [];
  return h.length === 1 ? h[0] : null;
}
export const mucTruong = (list, tenXa = {}) => {
  const n = {}; list.forEach(s => { n[s.ten] = (n[s.ten] || 0) + 1; });
  return list.map(s => ({ ...s, t: n[s.ten] > 1 ? `${s.ten} (${tenXa[s.xa] || s.xa})` : s.ten })).map(s => ({ ...s, tim: plain(s.t), gon: gon(s.ten) }));
};
