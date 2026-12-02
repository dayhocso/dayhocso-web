import { db, collection, query, where, getDocs } from "../firebase.js";
import { getCourse, groupsAndSubjects, lessonKey, fmtTime } from "../courses.js";
import { esc } from "../util.js";

// Trang một khóa học: danh sách bài và tiến độ của học sinh.
export async function render(el, ctx, courseId) {
  const [c, groups, prog] = await Promise.all([
    getCourse(courseId).catch(() => null),
    groupsAndSubjects(),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid))).catch(() => null)
  ]);
  if (!c) { el.innerHTML = `<div class="card">Không tìm thấy khóa học hoặc khóa học chưa được mở.</div>`; return; }
  const state = {};
  if (prog) prog.docs.forEach(d => { const x = d.data(); state[x.lessonId] = x; });
  const ls = c.lessons || [];
  const g = groups.find(x => x.id === c.group);
  const isDone = st => st && (st.status === "completed" || st.status === "passed");
  const nDone = ls.filter(l => isDone(state[lessonKey(c.id, l.id)])).length;
  const next = ls.find(l => !isDone(state[lessonKey(c.id, l.id)]));

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/khoa-hoc">Khóa học video</a>${g ? ` / <a href="#/khoa-hoc?nhom=${g.id}">${esc(g.name)}</a>` : ""}</div>
      <h1>${esc(c.title)} ${c.status === "draft" ? `<span class="pill grey">Bản nháp</span>` : ""}</h1>
      <p class="muted">${c.subjectName ? esc(c.subjectName) + " · " : ""}${ls.length} bài giảng · đã hoàn thành ${nDone}/${ls.length}</p></div>
      <div class="row">
        ${ctx.profile.role === "admin" ? `<a class="btn ghost" href="#/quan-tri/khoa-hoc/${c.id}">Soạn khóa học</a>` : ""}
        ${next ? `<a class="btn" href="#/khoa-hoc/${c.id}/${next.id}">${nDone ? "Học tiếp" : "Bắt đầu học"}</a>` : ""}
      </div></div>
    ${c.description ? `<div class="card" style="margin-bottom:16px">${esc(c.description).replace(/\n/g, "<br>")}</div>` : ""}
    <section class="topic">
      ${ls.length ? ls.map((l, i) => {
        const st = state[lessonKey(c.id, l.id)];
        const dn = isDone(st);
        const label = dn ? "Đã hoàn thành" : st ? "Đang học" : "Chưa học";
        const nq = (l.questions || []).length;
        return `<div class="lesson"><span class="status ${dn ? "done" : st ? "doing" : ""}">${dn ? "✓" : i + 1}</span>
          <div class="grow"><b>${esc(l.title)}</b><div class="small muted">${l.duration ? fmtTime(l.duration) + " · " : ""}${nq} câu hỏi · ${label}${st && st.score !== "" && st.score != null ? " · Đúng ngay lần đầu: " + esc(st.score) + "%" : ""}</div></div>
          <a class="btn small ${dn ? "ghost" : ""}" href="#/khoa-hoc/${c.id}/${l.id}">${dn ? "Học lại" : st ? "Học tiếp" : "Bắt đầu"}</a></div>`;
      }).join("") : `<div class="lesson muted small">Khóa học chưa có bài giảng.</div>`}
    </section>`;
}
