import { db, collection, query, where, getDocs } from "../core/firebase.js";
import { getBankSubjects } from "../core/data.js";
import { topicProfile } from "./grading.js";
import { esc, fmtDate } from "../core/util.js";
import { radarSVG } from "../core/radar.js";
import { mySubs } from "./essay.js";

// Kĩ năng của bài thi tự luận Ngữ văn (không còn là chuyên đề của khóa học).
const SKILL = { "doc-hieu": "Đọc hiểu", "nghi-luan": "Viết nghị luận" };

// Hồ sơ năng lực: tỉ lệ đúng theo chủ đề qua mọi lượt làm bài, kèm gợi ý bài giảng.
export async function render(el, ctx) {
  const [subs, snap, essays] = await Promise.all([
    getBankSubjects(),
    getDocs(query(collection(db, "attempts"), where("uid", "==", ctx.user.uid))),
    mySubs(ctx.user.uid).catch(() => [])
  ]);
  const all = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.submittedAt?.seconds || 0) - (a.submittedAt?.seconds || 0));
  el.innerHTML = `<div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Hồ sơ năng lực</h1>
    <p class="muted">Tổng hợp từ ${all.length} lượt làm bài. Chủ đề có tỉ lệ đúng dưới 60% được gợi ý học lại.</p></div></div>
    <div class="card" id="overall" style="margin-bottom:18px;display:none"></div>
    <div class="grid" id="subjects" style="grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr))"></div>
    ${essays.length ? `<div class="card" style="margin-top:18px"><h3>Bài thi tự luận</h3><div class="table-wrap"><table>
      <thead><tr><th>Đề</th><th>Nộp lúc</th><th>Điểm</th></tr></thead>
      <tbody>${essays.filter(x => x.status !== "draft").sort((a, b) => (b.submittedAt?.seconds || 0) - (a.submittedAt?.seconds || 0)).map(x => `<tr>
        <td><a href="#/tu-luan/bai/${x.id}">${esc(x.examTitle)}</a></td><td class="small">${fmtDate(x.submittedAt)}</td>
        <td>${x.status === "graded" ? `<b>${x.total}</b> / ${x.max}` : '<span class="pill grey">Chờ chấm</span>'}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">Chưa nộp bài nào.</td></tr>`}</tbody>
    </table></div></div>` : ""}
    <div class="card" style="margin-top:18px"><h3>Lịch sử làm bài</h3><div class="table-wrap"><table>
      <thead><tr><th>Bài</th><th>Loại</th><th>Ngày</th><th>Điểm</th></tr></thead>
      <tbody>${all.map(a => `<tr><td><a href="#/ket-qua/${a.id}">${esc(a.title)}</a></td>
        <td>${a.kind === "mock" ? '<span class="pill accent">Luyện đề đủ cấu trúc</span>' : a.kind === "exam" ? '<span class="pill bad">Kì thi</span>' : '<span class="pill">Luyện theo chủ đề</span>'}</td>
        <td class="small">${fmtDate(a.submittedAt)}</td>
        <td>${a.pending ? '<span class="pill grey">Chờ chấm</span>' : `<b>${a.score10}</b>`}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Chưa có bài làm.</td></tr>`}</tbody>
    </table></div></div>`;

  const overall = [];
  el.querySelector("#subjects").innerHTML = subs.map(s => {
    const mine = all.filter(a => a.subject === s.id && !a.pending);
    const prof = topicProfile(mine);
    const mocks = mine.filter(a => a.kind === "mock").map(a => a.score10);
    const name = id => (s.topics.find(t => t.id === id) || {}).name || SKILL[id] || id;
    if (prof.length) {
      const e = prof.reduce((t, x) => t + x.ratio * x.n, 0), n = prof.reduce((t, x) => t + x.n, 0);
      overall.push({ name: s.name, ratio: n ? e / n : 0 });
    }
    // Mạng nhện theo thứ tự chủ đề của môn (chủ đề lạ xếp cuối) để hình dạng ổn định giữa các lần xem.
    const order = id => { const i = s.topics.findIndex(t => t.id === id); return i < 0 ? 999 : i; };
    const axes = prof.slice().sort((a, b) => order(a.topic) - order(b.topic));
    const radar = axes.length >= 3 ? radarSVG({ axes: axes.map(p => name(p.topic)), series: [{ name: s.name, values: axes.map(p => p.ratio) }], size: 620, font: 16 }) : "";
    return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(s.name)}</h3>
      ${mocks.length ? `<span class="pill accent">Thi thử gần nhất: ${mocks[0]}</span>` : ""}</div>
      ${radar}
      ${prof.length ? `${radar ? `<details><summary class="small">Chi tiết theo chủ đề</summary>` : ""}${prof.map(p => `<div class="bar-row"><span class="small">${esc(name(p.topic))}</span>
        <div class="progress ${p.ratio < .6 ? "accent" : ""}"><i style="width:${Math.round(p.ratio * 100)}%"></i></div>
        <b class="small">${Math.round(p.ratio * 100)}%</b></div>
        ${p.ratio < .6 ? `<div class="small" style="margin:-2px 0 6px"><a href="#/hoc/${s.id}">→ Học lại bài giảng chuyên đề này</a></div>` : ""}`).join("")}${radar ? "</details>" : ""}`
        : `<p class="small muted" style="margin-top:8px">Chưa có dữ liệu. <a href="#/luyen-de">Luyện đề</a>.</p>`}
    </div>`;
  }).join("");
  // Mạng nhện tổng hợp các môn (tỉ lệ đúng trung bình mỗi môn), khi đã có dữ liệu từ 3 môn trở lên.
  if (overall.length >= 3) {
    const box = el.querySelector("#overall");
    box.style.display = "";
    box.innerHTML = `<h3>Năng lực các môn</h3><p class="small muted" style="margin:0">Tỉ lệ điểm đạt trung bình mỗi môn qua mọi lượt tự đánh giá, thi thử, kì thi. Đường đứt nét là mốc 60%.</p>
      ${radarSVG({ axes: overall.map(o => o.name), series: [{ name: "Tỉ lệ đạt", values: overall.map(o => o.ratio) }] })}`;
  }
}
