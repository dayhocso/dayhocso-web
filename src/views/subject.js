import { db, collection, query, where, getDocs } from "../firebase.js";
import { lessonKey } from "../courses.js";
import { getSubject } from "../data.js";
import { esc } from "../util.js";

export async function render(el, ctx, subjectId) {
  const [s, prog, cs] = await Promise.all([
    getSubject(subjectId),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid))).catch(() => null),
    getDocs(query(collection(db, "courses"), where("subjectId", "==", subjectId), where("status", "==", "published"))).catch(() => null)
  ]);
  const courses = cs ? cs.docs.map(d => ({ id: d.id, ...d.data() })) : [];
  if (!s) { el.innerHTML = `<div class="card">Không tìm thấy môn học.</div>`; return; }
  // Một bài giảng có thể dùng chung ở nhiều nhóm (ví dụ Ôn tập và Lớp 12), nên tra tiến độ theo mã bài.
  const state = {};
  if (prog) prog.docs.forEach(d => { const x = d.data(); state[x.lessonId] = x; });
  const g = s.group;

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/hoc">Ôn luyện</a> / <a href="#/hoc?nhom=${g.id}">${esc(g.name)}</a> / ${esc(s.name)}</div>
      <h1>${esc(s.name)}${s.grade ? " " + s.grade : ""}</h1>
      <p class="muted">${s.topics.length ? `${s.topics.length} chuyên đề${g.id === "on-tap" ? " bám cấu trúc đề thi tốt nghiệp THPT" : ""}.` : ""}</p></div>
      ${s.bank ? `<a class="btn accent" href="#/tu-danh-gia/${s.bank}">Tự đánh giá môn ${esc(s.name)}</a>` : ""}</div>
    ${courses.length ? `<section class="topic"><header><div><span class="small muted">Bài giảng video có câu hỏi</span><h3 style="margin:0">Khóa học video</h3></div></header>
      ${courses.map(c => {
        const ls = c.lessons || [];
        const d = ls.filter(l => { const x = state[lessonKey(c.id, l.id)]; return x && (x.status === "completed" || x.status === "passed"); }).length;
        return `<div class="lesson"><span class="status ${d === ls.length && d ? "done" : d ? "doing" : ""}">${d === ls.length && d ? "✓" : "▶"}</span>
          <div class="grow"><b>${esc(c.title)}</b><div class="small muted">${ls.length} bài · đã hoàn thành ${d}/${ls.length}</div></div>
          <a class="btn small" href="#/khoa-hoc/${c.id}">Vào khóa học</a></div>`;
      }).join("")}</section>` : ""}
    ${s.topics.length || courses.length ? "" : `<div class="card muted">Bài giảng của môn này đang được biên soạn.</div>`}
    ${s.topics.map((t, i) => {
      const ls = t.lessons || [];
      return `<section class="topic">
        <header><div><span class="small muted">Chuyên đề ${i + 1}</span><h3 style="margin:0">${esc(t.name)}</h3></div>
          ${s.bank ? `<a class="btn small accent" href="#/tu-danh-gia/${s.bank}?chu_de=${encodeURIComponent(t.id)}">Tự đánh giá chuyên đề</a>` : ""}</header>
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
