import { call } from "../core/firebase.js";
import { esc, rich, renderMath, fig, toast, downloadCSV } from "../core/util.js";

// Chấm phần tự luận của kì thi trên máy tính (đề kiểm tra định kì THCS theo Công văn 7991).
// Phần trắc nghiệm đã được máy chấm; giáo viên đọc bài làm từng câu tự luận, đối chiếu hướng dẫn chấm, cho điểm (bước 0,25).
// Mặc định ẩn tên học sinh khi chấm (chỉ hiện số thứ tự bài và mã đề) để chấm khách quan.
const num = x => String(x ?? "").replace(".", ",");

export async function render(el, ctx, examId) {
  el.innerHTML = `<div class="card"><p class="muted">Đang tải bài làm…</p></div>`;
  let data;
  try { data = await call("examEssays", { examId }); }
  catch (e) { el.innerHTML = `<div class="card"><h2>Không mở được</h2><p class="muted">${esc(e.message)}</p></div>`; return; }
  const items = data.items;
  let cur = Math.max(0, items.findIndex(x => x.pending));
  let showNames = false, onlyPending = false;

  const head = () => {
    const done = items.filter(x => !x.pending).length;
    return `<div class="page-head"><div><div class="crumbs"><a href="#/ki-thi">Quản lý kì thi</a> / <a href="#/coi-thi/${examId}">Coi thi</a> / Chấm tự luận</div>
      <h1>Chấm tự luận: ${esc(data.exam.name)}</h1>
      <p class="muted">${esc(data.exam.subjectName)} · ${items.length} bài có phần tự luận · đã chấm ${done}, còn ${items.length - done}. Phần trắc nghiệm đã được chấm tự động.</p></div>
      <div class="row"><label class="opt" style="margin:0"><input type="checkbox" id="names" ${showNames ? "checked" : ""}> <span>Hiện tên học sinh</span></label>
        <label class="opt" style="margin:0"><input type="checkbox" id="onlyP" ${onlyPending ? "checked" : ""}> <span>Chỉ bài chưa chấm</span></label>
        <button class="btn ghost small" id="csv">Xuất điểm CSV</button></div></div>`;
  };
  const who = (x, i) => showNames ? `${esc(x.name)} · ${esc(x.className)}` : `Bài số ${i + 1}`;

  function draw() {
    if (!items.length) { el.innerHTML = head() + `<div class="card muted">Chưa có bài làm nộp lên có phần tự luận.</div>`; bind(); return; }
    const list = items.map((x, i) => ({ x, i })).filter(({ x }) => !onlyPending || x.pending);
    if (!list.some(({ i }) => i === cur) && list.length) cur = list[0].i;
    const a = items[cur];
    el.innerHTML = head() + `<div class="grid" style="grid-template-columns:240px 1fr;gap:16px;align-items:start">
      <div class="card" style="max-height:75vh;overflow:auto;padding:8px">${list.map(({ x, i }) => `<a href="#" data-i="${i}" class="row" style="justify-content:space-between;padding:6px 8px;border-radius:8px;${i === cur ? "background:var(--soft,#f4efe6)" : ""}">
          <span>${who(x, i)}<span class="small muted"> · mã đề ${esc(x.maDe)}</span></span>
          ${x.pending ? `<span class="pill grey">Chưa chấm</span>` : `<span class="pill good">${num(x.score10)}</span>`}</a>`).join("") || `<p class="muted small">Không còn bài chưa chấm.</p>`}</div>
      <div>${a ? sheet(a, cur) : ""}</div></div>`;
    renderMath(el);
    bind();
  }

  function sheet(a, i) {
    const given = a.essayScores || {};
    return `<form class="card" id="g"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${who(a, i)} · mã đề ${esc(a.maDe)}</h3>
        <span class="small muted">Trắc nghiệm: <b>${num(a.autoEarned)}</b> điểm${a.penaltyPct ? ` · trừ ${a.penaltyPct}% do vi phạm` : ""}${a.gradedByName ? ` · đã chấm bởi ${esc(a.gradedByName)}` : ""}</span></div>
      ${a.essays.map((q, k) => `<div class="q" style="margin-top:14px">
        <div class="stem"><span class="num">Câu tự luận ${k + 1}</span> (${num(q.diem)} điểm). ${rich(q.de)}</div>${fig(q.hinh)}
        <div class="small muted" style="margin-top:8px">Bài làm của học sinh:</div>
        <div class="passage" style="white-space:pre-wrap">${esc(q.answer) || '<span class="muted">(Bỏ trống)</span>'}</div>
        <details style="margin-top:8px" open><summary class="small"><b>Hướng dẫn chấm</b></summary><div class="explain">${rich(q.huong_dan) || '<span class="muted">Chưa có hướng dẫn chấm.</span>'}</div></details>
        <div class="row" style="margin-top:8px"><label>Điểm câu ${k + 1}</label>
          <input type="number" name="s_${esc(q.id)}" min="0" max="${q.diem}" step="0.25" value="${given[q.id] ?? ""}" required style="width:100px"> <span class="muted">/ ${num(q.diem)}</span></div>
      </div>`).join("")}
      <p class="error" id="err"></p>
      <div class="row"><button class="btn accent">Lưu điểm${items.some((x, j) => j !== i && x.pending) ? " và sang bài tiếp" : ""}</button>
        <span class="small muted">Điểm bài = điểm trắc nghiệm + điểm tự luận, quy về thang 10${a.penaltyPct ? ", trừ phần trăm vi phạm" : ""}.</span></div></form>`;
  }

  function bind() {
    const n = el.querySelector("#names"); if (n) n.onchange = () => { showNames = n.checked; draw(); };
    const o = el.querySelector("#onlyP"); if (o) o.onchange = () => { onlyPending = o.checked; draw(); };
    el.querySelector("#csv").onclick = () => downloadCSV(`diem-tu-luan-${examId}.csv`, [["Họ tên", "Lớp", "Mã đề", "Trắc nghiệm", ...(items[0]?.essays || []).map((_, k) => `Tự luận ${k + 1}`), "Điểm bài (thang 10)", "Trạng thái"],
      ...items.map(x => [x.name, x.className, x.maDe, x.autoEarned, ...x.essays.map(q => (x.essayScores || {})[q.id] ?? ""), x.score10 ?? "", x.pending ? "Chưa chấm" : "Đã chấm"])]);
    el.querySelectorAll("[data-i]").forEach(b => b.onclick = e => { e.preventDefault(); cur = +b.dataset.i; draw(); });
    const g = el.querySelector("#g");
    if (!g) return;
    g.onsubmit = async e => {
      e.preventDefault();
      const a = items[cur];
      const scores = Object.fromEntries(a.essays.map(q => [q.id, Number(g[`s_${q.id}`].value)]));
      const btn = g.querySelector("button"); btn.disabled = true;
      try {
        const r = await call("gradeExamEssay", { examId, uid: a.uid, scores });
        Object.assign(a, { essayScores: scores, score10: r.score10, pending: false, gradedByName: ctx.profile.name || "" });
        toast(`Đã lưu: ${num(r.score10)} điểm.`);
        const next = items.findIndex((x, j) => j > cur && x.pending);
        const any = items.findIndex(x => x.pending);
        if (next >= 0) cur = next; else if (any >= 0) cur = any;
        draw();
      } catch (ex) { el.querySelector("#err").textContent = "Không lưu được: " + ex.message; btn.disabled = false; }
    };
  }
  draw();
}
