// Các thẻ của trang Ngân hàng câu hỏi (dùng chung cho trang phân tích và trang Bổ sung câu hỏi).
export const BANK_TABS = [
  ["items", "Phân tích câu hỏi"],
  ["plan", "Mức độ & đề xuất"],
  ["bank", "Cơ cấu ngân hàng"],
  ["bo-sung", "Bổ sung câu hỏi"],
  ["scores", "Phổ điểm, độ tin cậy"],
  ["guide", "Cách đọc chỉ số"]
];
export const tabHref = (k, mon) => k === "bo-sung" ? `#/ngan-hang/bo-sung${mon ? "?mon=" + mon : ""}` : `#/ngan-hang?tab=${k}${mon ? "&mon=" + mon : ""}`;
// inPage = true: các thẻ phân tích đổi tại chỗ (data-t), thẻ Bổ sung chuyển trang.
export function bankTabs(active, { inPage = false, mon = "" } = {}) {
  return BANK_TABS.map(([k, v]) => `<a href="${tabHref(k, mon)}" class="tab ${k === active ? "active" : ""}" ${inPage && k !== "bo-sung" ? `data-t="${k}"` : ""}>${v}</a>`).join("");
}
