import { db, collection, query, where, getDocs } from "../firebase.js";
import { getSubject } from "../data.js";
import { esc } from "../util.js";

export async function render(el, ctx, subjectId) {
  const [s, prog] = await Promise.all([
    getSubject(subjectId),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid), where("subject", "==", subjectId))).catch(() => null)
  ]);
  if (!s) { el.innerHTML = `<div class="card">Không tìm thấy môn học.</div>`; return; }
  const state = {};
  if (prog) prog.docs.forEach(d => { const x = d.data(); state[x.lessonId] = x; });

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/hoc">Bài giảng SCORM ôn tập</a> / ${esc(s.name)}</div>
      <h1>${esc(s.name)}</h1><p class="muted">${s.topics.length} chuyên đề bám cấu trúc đề thi tốt nghiệp THPT.</p></div></div>
    ${s.topics.map((t, i) => {
      const ls = t.lessons || [];
      return `<section class="topic">
        <header><div><span class="small muted">Chuyên đề ${i + 1}</span><h3 style="margin:0">${esc(t.name)}</h3></div>
          <a class="btn small accent" href="#/tu-danh-gia/${s.id}?chu_de=${encodeURIComponent(t.id)}">Tự đánh giá chuyên đề</a></header>
        ${ls.length ? ls.map(l => {
          const st = state[l.id];
          const isDone = st && (st.status === "completed" || st.status === "passed");
          const cls = isDone ? "done" : st ? "doing" : "";
          const label = isDone ? "Đã hoàn thành" : st ? "Đang học" : "Chưa học";
          return `<div class="lesson"><span class="status ${cls}">${isDone ? "✓" : st ? "…" : ""}</span>
            <div class="grow"><b>${esc(l.title)}</b><div class="small muted">${l.minutes ? l.minutes + " phút · " : ""}${label}${st && st.score != null && st.score !== "" ? " · Câu hỏi chặn: " + esc(st.score) + "%" : ""}</div></div>
            <a class="btn small ${isDone ? "ghost" : ""}" href="#/bai/${l.id}">${isDone ? "Học lại" : st ? "Học tiếp" : "Bắt đầu"}</a></div>`;
        }).join("") : `<div class="lesson muted small">Bài giảng của chuyên đề này đang được biên soạn.</div>`}
      </section>`;
    }).join("")}`;
}
