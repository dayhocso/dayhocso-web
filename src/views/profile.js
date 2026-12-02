import { db, collection, query, where, getDocs } from "../firebase.js";
import { getBankSubjects } from "../data.js";
import { topicProfile } from "../grading.js";
import { esc, fmtDate } from "../util.js";

// Hồ sơ năng lực: tỉ lệ đúng theo chủ đề qua mọi lượt làm bài, kèm gợi ý bài giảng.
export async function render(el, ctx) {
  const [subs, snap] = await Promise.all([
    getBankSubjects(),
    getDocs(query(collection(db, "attempts"), where("uid", "==", ctx.user.uid)))
  ]);
  const all = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.submittedAt?.seconds || 0) - (a.submittedAt?.seconds || 0));
  el.innerHTML = `<div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Hồ sơ năng lực</h1>
    <p class="muted">Tổng hợp từ ${all.length} lượt làm bài. Chủ đề có tỉ lệ đúng dưới 60% được gợi ý học lại.</p></div></div>
    <div class="grid two" id="subjects"></div>
    <div class="card" style="margin-top:18px"><h3>Lịch sử làm bài</h3><div class="table-wrap"><table>
      <thead><tr><th>Bài</th><th>Loại</th><th>Ngày</th><th>Điểm</th></tr></thead>
      <tbody>${all.map(a => `<tr><td><a href="#/ket-qua/${a.id}">${esc(a.title)}</a></td>
        <td>${a.kind === "mock" ? '<span class="pill accent">Thi thử</span>' : a.kind === "exam" ? '<span class="pill bad">Kì thi</span>' : '<span class="pill">Tự đánh giá</span>'}</td>
        <td class="small">${fmtDate(a.submittedAt)}</td>
        <td>${a.pending ? '<span class="pill grey">Chờ chấm</span>' : `<b>${a.score10}</b>`}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Chưa có bài làm.</td></tr>`}</tbody>
    </table></div></div>`;

  el.querySelector("#subjects").innerHTML = subs.map(s => {
    const mine = all.filter(a => a.subject === s.id && !a.pending);
    const prof = topicProfile(mine);
    const mocks = mine.filter(a => a.kind === "mock").map(a => a.score10);
    const name = id => (s.topics.find(t => t.id === id) || {}).name || id;
    return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(s.name)}</h3>
      ${mocks.length ? `<span class="pill accent">Thi thử gần nhất: ${mocks[0]}</span>` : ""}</div>
      ${prof.length ? prof.map(p => `<div class="bar-row"><span class="small">${esc(name(p.topic))}</span>
        <div class="progress ${p.ratio < .6 ? "accent" : ""}"><i style="width:${Math.round(p.ratio * 100)}%"></i></div>
        <b class="small">${Math.round(p.ratio * 100)}%</b></div>
        ${p.ratio < .6 ? `<div class="small" style="margin:-2px 0 6px"><a href="#/hoc/${s.id}">→ Học lại bài giảng chuyên đề này</a></div>` : ""}`).join("")
        : `<p class="small muted" style="margin-top:8px">Chưa có dữ liệu. <a href="#/thi">Làm bài tự đánh giá</a>.</p>`}
    </div>`;
  }).join("");
}
