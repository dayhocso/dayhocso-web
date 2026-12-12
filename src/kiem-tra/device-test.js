import { esc } from "../core/util.js";
import { runChecks, renderChecks, SPEC_LABEL } from "./device-check.js";
import { call } from "../core/firebase.js";

// Học sinh tự kiểm tra máy trước khi thi (Công văn 8709, Phụ lục IV mục 3b): cấu hình, mạng, chuột, bàn phím.
const KEYS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "-", "Backspace", "Tab", "Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "];
const KEY_LABEL = { Backspace: "⌫ Xóa", Tab: "Tab", Enter: "Enter", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", " ": "Cách", ",": "," };

export async function render(el) {
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Kiểm tra máy trước khi thi</h1>
      <p class="muted">Kiểm tra cấu hình, mạng, chuột và bàn phím. Máy không đạt các mục có dấu ⛔ sẽ không vào được phòng thi.</p></div></div>
    <div class="grid two">
      <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Cấu hình và mạng</h3>
        <select id="spec" style="width:auto">${Object.entries(SPEC_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>
        <div id="auto" style="margin-top:10px"><p class="muted">Đang kiểm tra…</p></div>
        <button class="btn small ghost" id="again">Kiểm tra lại</button></div>
      <div class="card"><h3>Chuột</h3><p class="small muted">Bấm vào ba ô dưới đây, sau đó lăn chuột trong khung.</p>
        <div class="row" id="clicks">${[1, 2, 3].map(i => `<button type="button" class="btn ghost" data-c="${i}">Ô ${i}</button>`).join("")}</div>
        <div id="wheel" class="wheel-box"><div style="height:400px;padding:10px" class="small muted">Lăn chuột ở đây ↓</div></div>
        <p id="mouseOk" class="small"></p></div>
    </div>
    <div class="card" style="margin-top:16px"><h3>Bàn phím</h3><p class="small muted">Bấm lần lượt các phím dùng khi làm bài (số, dấu phẩy, dấu trừ, xóa, Tab, Enter, mũi tên, phím cách). Phím đã nhận chuyển sang màu xanh.</p>
      <div class="keys">${KEYS.map(k => `<span class="key" data-k="${esc(k)}">${esc(KEY_LABEL[k] || k)}</span>`).join("")}</div>
      <input id="typeTest" placeholder="Gõ thử đáp số, ví dụ -1,25" style="max-width:280px;margin-top:10px" autocomplete="off">
      <p id="keyOk" class="small"></p></div>`;

  const auto = async () => {
    const spec = el.querySelector("#spec").value;
    el.querySelector("#auto").innerHTML = `<p class="muted">Đang kiểm tra…</p>`;
    const r = await runChecks({ spec, requireFullscreen: true });
    el.querySelector("#auto").innerHTML = `<p><b>${r.ok ? "✅ Máy đạt yêu cầu" : "⛔ Máy chưa đạt yêu cầu"}</b></p>${renderChecks(r.items)}`;
    call("logEvent", { type: "exam.check", data: { spec, ok: r.ok, failed: r.items.filter(i => !i.ok).map(i => i.key) } }).catch(() => null);
  };
  el.querySelector("#again").onclick = auto;
  el.querySelector("#spec").onchange = auto;
  auto();

  const clicked = new Set(); let wheel = false;
  const mouseState = () => { el.querySelector("#mouseOk").innerHTML = clicked.size === 3 && wheel ? "✅ Chuột hoạt động tốt." : `Đã bấm ${clicked.size}/3 ô${wheel ? ", đã lăn chuột" : ""}.`; };
  el.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { clicked.add(b.dataset.c); b.classList.add("accent"); mouseState(); });
  el.querySelector("#wheel").addEventListener("wheel", () => { wheel = true; mouseState(); }, { passive: true });
  mouseState();

  const got = new Set();
  const onKey = e => {
    if (!location.hash.startsWith("#/kiem-tra-may")) { document.removeEventListener("keydown", onKey); return; }
    if (KEYS.includes(e.key)) {
      got.add(e.key);
      const s = el.querySelector(`[data-k="${CSS.escape(e.key)}"]`);
      if (s) s.classList.add("ok");
      if (e.target.id !== "typeTest" && ["Tab", " ", "ArrowUp", "ArrowDown"].includes(e.key)) e.preventDefault();
    }
    el.querySelector("#keyOk").innerHTML = got.size === KEYS.length ? "✅ Bàn phím hoạt động tốt." : `Đã nhận ${got.size}/${KEYS.length} phím.`;
  };
  document.addEventListener("keydown", onKey);
}
