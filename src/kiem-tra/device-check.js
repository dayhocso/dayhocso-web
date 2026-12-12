import { esc } from "../core/util.js";

// Kiểm tra máy trước khi thi (Công văn 8709/BGDĐT-QLCL, Phụ lục III và IV):
// máy không bảo đảm cấu hình thì không vào được phòng thi.
//   spec "basic": trình duyệt đủ tính năng, lưu được bài trên máy, một màn hình.
//   spec "pl3":   thêm CPU ≥ 6 nhân, RAM ≥ 8 GB (Phụ lục III).
// Kết quả: { ok, items: [{ key, label, ok, block, detail }], summary } – summary gửi lên máy chủ để ghi nhật ký.

export const SPEC_LABEL = { basic: "Kiểm tra cơ bản", pl3: "Theo Phụ lục III (CPU ≥ 6 nhân, RAM ≥ 8 GB)" };

export function deviceId() {
  try {
    let id = localStorage.getItem("dhs-device");
    if (!id) {
      const b = new Uint8Array(12); crypto.getRandomValues(b);
      id = Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("dhs-device", id);
    }
    return id;
  } catch (e) { return ""; }
}

export async function runChecks({ spec = "basic", requireFullscreen = true } = {}) {
  const items = [];
  const add = (key, label, ok, block, detail = "") => items.push({ key, label, ok, block: !ok && block, detail });

  const modern = !!(window.fetch && window.Promise && window.IntersectionObserver && window.crypto && crypto.subtle && "visibilityState" in document);
  add("browser", "Trình duyệt hỗ trợ làm bài thi", modern, true, modern ? navigator.userAgent.match(/(Edg|Chrome|Firefox|Safari)\/[\d.]+/)?.[0] || "" : "Dùng Chrome, Edge hoặc Firefox bản mới.");

  let store = false;
  try { localStorage.setItem("dhs-check", "1"); store = localStorage.getItem("dhs-check") === "1"; localStorage.removeItem("dhs-check"); } catch (e) { store = false; }
  add("storage", "Lưu được bài làm trên máy khi mất mạng", store, true, store ? "" : "Không dùng chế độ ẩn danh; bật lưu trữ trang web.");

  const cores = navigator.hardwareConcurrency || 0;
  const needCores = spec === "pl3" ? 6 : 2;
  add("cpu", `Bộ vi xử lý (cần ≥ ${needCores} nhân)`, !cores || cores >= needCores, spec === "pl3", cores ? `${cores} nhân` : "Trình duyệt không cho biết");

  // navigator.deviceMemory chỉ có trên Chrome, Edge và làm tròn, tối đa 8.
  const mem = navigator.deviceMemory || 0;
  if (spec === "pl3") add("ram", "Bộ nhớ RAM (cần ≥ 8 GB)", !mem || mem >= 8, true, mem ? `${mem >= 8 ? "≥ 8" : mem} GB` : "Trình duyệt không cho biết");
  else add("ram", "Bộ nhớ RAM", !mem || mem >= 2, false, mem ? `${mem >= 8 ? "≥ 8" : mem} GB` : "Trình duyệt không cho biết");

  const w = screen.width, h = screen.height;
  add("screen", "Màn hình đủ rộng (≥ 1024 × 600)", w >= 1024 && h >= 600, false, `${w} × ${h}`);

  const extended = screen.isExtended === true;
  add("monitors", "Chỉ dùng một màn hình", !extended, true, extended ? "Máy đang nối màn hình phụ. Tháo màn hình phụ rồi kiểm tra lại." : "");

  if (requireFullscreen) add("fullscreen", "Chạy được chế độ toàn màn hình", !!document.fullscreenEnabled, true, document.fullscreenEnabled ? "" : "Trình duyệt không cho phép toàn màn hình.");

  // Mạng và đồng hồ máy.
  let ms = null, skew = null;
  try {
    const t0 = performance.now();
    const r = await fetch("data/catalog.json?ping=" + Date.now(), { method: "HEAD", cache: "no-store" });
    ms = Math.round(performance.now() - t0);
    const d = r.headers.get("date");
    if (d) skew = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  } catch (e) { ms = null; }
  add("network", "Kết nối mạng", navigator.onLine && ms !== null, true, ms === null ? "Không kết nối được máy chủ." : `${ms} ms${ms > 1500 ? " (chậm)" : ""}`);
  if (skew !== null) add("clock", "Đồng hồ máy đúng giờ", Math.abs(skew) < 120, false, Math.abs(skew) < 120 ? "" : `Lệch ${skew} giây; thời gian làm bài vẫn tính theo máy chủ.`);

  const ok = items.every(i => !i.block);
  const summary = { cores, memGb: mem, screen: `${w}x${h}`, extended, ua: navigator.userAgent.slice(0, 160), ok, spec };
  return { ok, items, summary };
}

export function renderChecks(items) {
  return `<table class="check-table"><tbody>${items.map(i => `<tr>
    <td>${i.ok ? "✅" : i.block ? "⛔" : "⚠️"}</td><td><b>${esc(i.label)}</b>${i.detail ? `<div class="small muted">${esc(i.detail)}</div>` : ""}</td></tr>`).join("")}</tbody></table>`;
}
