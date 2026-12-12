import { esc } from "../core/util.js";
import { countAnswered } from "./quiz-ui.js";

// Tiện ích khi làm bài (Công văn 8709, Phụ lục IV mục 3b), dùng chung cho kì thi, thi thử, tự đánh giá:
// - bảng số câu: câu đã làm, câu đánh dấu, bấm để chuyển đến câu;
// - đánh dấu câu để xem lại, ghi chú riêng từng câu;
// - phóng to, thu nhỏ phần đề và bài làm;
// - ghi nhận thời gian làm từng câu (giây) để phân tích câu hỏi.
// state = { flags: {id: true}, notes: {id: "..."}, timing: {id: giây} } – có thể nạp lại sau khi mất mạng.
export function attachTools({ bar, paper, parts, responses, state = {}, onChange = () => {}, isPaused = () => false }) {
  const flags = state.flags || {}, notes = state.notes || {}, timing = state.timing || {};
  const order = parts.flatMap(p => p.items.map(q => q.id));
  const num = Object.fromEntries(order.map((id, i) => [id, i + 1]));

  // Thanh công cụ: phóng to, thu nhỏ; bảng số câu.
  const tools = document.createElement("div");
  tools.className = "sit-tools";
  tools.innerHTML = `<div class="row" style="gap:6px;align-items:center">
      <button type="button" class="btn small ghost" data-z="-1" title="Thu nhỏ chữ" aria-label="Thu nhỏ chữ">A−</button>
      <button type="button" class="btn small ghost" data-z="1" title="Phóng to chữ" aria-label="Phóng to chữ">A+</button>
      <span class="small muted" id="zoomPct"></span>
      <span class="small muted" style="margin-left:8px"><span class="nav-dot done"></span> đã làm <span class="nav-dot flag"></span> đánh dấu</span></div>
    <div class="qnav" role="navigation" aria-label="Bảng số câu">${order.map(id => `<button type="button" data-go="${esc(id)}">${num[id]}</button>`).join("")}</div>`;
  bar.after(tools);

  let zoom = 1;
  try { zoom = Number(localStorage.getItem("dhs-zoom")) || 1; } catch (e) { /* bỏ qua */ }
  const applyZoom = () => {
    paper.style.fontSize = `${zoom}rem`;
    tools.querySelector("#zoomPct").textContent = Math.round(zoom * 100) + "%";
    try { localStorage.setItem("dhs-zoom", String(zoom)); } catch (e) { /* bỏ qua */ }
  };
  tools.querySelectorAll("[data-z]").forEach(b => b.onclick = () => {
    zoom = Math.min(1.8, Math.max(0.8, Math.round((zoom + 0.1 * Number(b.dataset.z)) * 10) / 10));
    applyZoom();
  });
  applyZoom();

  // Nút đánh dấu, ghi chú trên mỗi câu.
  for (const id of order) {
    const box = paper.querySelector(`#q-${CSS.escape(id)}`);
    if (!box) continue;
    const t = document.createElement("div");
    t.className = "q-tools";
    t.innerHTML = `<button type="button" class="btn small ghost" data-flag="${esc(id)}">${flags[id] ? "★ Bỏ đánh dấu" : "☆ Đánh dấu xem lại"}</button>
      <button type="button" class="btn small ghost" data-note="${esc(id)}">✎ Ghi chú</button>
      <textarea class="q-note" data-notebox="${esc(id)}" rows="2" placeholder="Ghi chú riêng của em (không chấm điểm)" ${notes[id] ? "" : "hidden"}>${esc(notes[id] || "")}</textarea>`;
    box.appendChild(t);
    if (flags[id]) box.classList.add("flagged");
  }
  paper.addEventListener("click", e => {
    const f = e.target.closest("[data-flag]"), n = e.target.closest("[data-note]");
    if (f) {
      const id = f.dataset.flag;
      flags[id] = !flags[id]; if (!flags[id]) delete flags[id];
      f.textContent = flags[id] ? "★ Bỏ đánh dấu" : "☆ Đánh dấu xem lại";
      paper.querySelector(`#q-${CSS.escape(id)}`).classList.toggle("flagged", !!flags[id]);
      refresh(); onChange();
    }
    if (n) {
      const box = paper.querySelector(`[data-notebox="${CSS.escape(n.dataset.note)}"]`);
      box.hidden = !box.hidden; if (!box.hidden) box.focus();
    }
  });
  paper.addEventListener("input", e => {
    const t = e.target.closest("[data-notebox]");
    if (!t) return;
    const id = t.dataset.notebox;
    if (t.value.trim()) notes[id] = t.value.slice(0, 2000); else delete notes[id];
    onChange();
  });

  tools.querySelector(".qnav").onclick = e => {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    const box = paper.querySelector(`#q-${CSS.escape(b.dataset.go)}`);
    if (box) { box.scrollIntoView({ behavior: "smooth", block: "center" }); current = b.dataset.go; refresh(); }
  };

  // Câu đang làm: câu vừa bấm vào, nếu không thì câu hiện rõ nhất trên màn hình.
  let current = order[0];
  const visible = new Map();
  const io = new IntersectionObserver(es => {
    es.forEach(x => visible.set(x.target.id.slice(2), x.intersectionRatio));
  }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
  order.forEach(id => { const b = paper.querySelector(`#q-${CSS.escape(id)}`); if (b) io.observe(b); });
  let lastTouch = 0;
  const touch = e => {
    const box = e.target.closest && e.target.closest(".q[id^='q-']");
    if (box) { current = box.id.slice(2); lastTouch = Date.now(); }
  };
  paper.addEventListener("pointerdown", touch);
  paper.addEventListener("focusin", touch);
  const tick = setInterval(() => {
    if (document.visibilityState !== "visible" || isPaused()) return;
    if (Date.now() - lastTouch > 20000) {
      let best = current, r = 0;
      for (const [id, v] of visible) if (v > r) { r = v; best = id; }
      current = best;
    }
    if (current) timing[current] = (timing[current] || 0) + 1;
  }, 1000);

  function refresh() {
    tools.querySelectorAll("[data-go]").forEach(b => {
      const id = b.dataset.go, r = responses[id];
      const done = Array.isArray(r) ? r.every(x => x !== null && x !== undefined) : r !== undefined && r !== null && r !== "";
      b.classList.toggle("done", done);
      b.classList.toggle("flag", !!flags[id]);
      b.classList.toggle("cur", id === current);
    });
  }
  paper.addEventListener("answered", refresh);
  refresh();

  return {
    state: { flags, notes, timing },
    flaggedCount: () => Object.keys(flags).length,
    count: () => countAnswered(parts, responses),
    refresh,
    destroy() { clearInterval(tick); io.disconnect(); tools.remove(); }
  };
}
