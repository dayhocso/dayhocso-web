import { getBankSubjects, getBlueprints } from "../data.js";
import { esc } from "../util.js";

export async function render(el) {
  const [subs, bp] = await Promise.all([getBankSubjects(), getBlueprints()]);
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Thi thử / Tự đánh giá</h1>
      <p class="muted">Tự đánh giá để luyện theo chủ đề; thi thử để làm đề đủ cấu trúc, tính giờ như thi thật.</p></div>
      <a class="btn ghost" href="#/ho-so">Xem hồ sơ năng lực</a></div>
    <div class="grid three">
      ${subs.map(s => {
        const b = bp[s.id];
        const canPractice = s.id !== "van";
        return `<div class="card subject-card">
          <div class="icon" style="background:var(--accent-soft);color:var(--accent-dark)">${esc(s.short || s.name[0])}</div>
          <h3 style="margin:0">${esc(s.name)}</h3>
          ${b ? `<p class="small muted" style="margin:0">Thi thử: ${b.minutes} phút. ${esc(b.note || "")}</p>` : ""}
          <div class="row" style="margin-top:auto">
            ${canPractice ? `<a class="btn small ghost" href="#/tu-danh-gia/${s.id}">Tự đánh giá</a>` : ""}
            ${b ? `<a class="btn small accent" href="#/thi-thu/${s.id}">Thi thử</a>` : ""}
          </div>
        </div>`;
      }).join("")}
    </div>`;
}
