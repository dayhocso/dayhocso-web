import { db, collection, query, where, getDocs } from "../firebase.js";
import { listCourses, groupsAndSubjects, lessonKey } from "../courses.js";
import { esc } from "../util.js";
import { hashParams } from "../app.js";

// Danh sách khóa học video. Quản trị hệ thống thấy cả bản nháp và nút soạn.
export async function render(el, ctx) {
  const admin = ctx.profile.role === "admin";
  const [courses, groups, prog] = await Promise.all([
    listCourses(ctx),
    groupsAndSubjects(),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid))).catch(() => null)
  ]);
  const done = new Set(prog ? prog.docs.map(d => d.data()).filter(x => x.status === "completed" || x.status === "passed").map(x => x.lessonId) : []);
  const want = hashParams().get("nhom") || "";
  const shown = courses.filter(c => !want || c.group === want);
  const gName = id => (groups.find(g => g.id === id) || {}).name || "";

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Ôn luyện</div><h1>Khóa học video</h1>
      <p class="muted">Bài giảng video chuẩn SCORM, có câu hỏi trắc nghiệm giữa video; tiến độ được lưu để học tiếp.</p></div>
      ${admin ? `<a class="btn accent" href="#/quan-tri/khoa-hoc/moi">+ Tạo khóa học</a>` : ""}</div>
    <div class="tabs" role="tablist">
      <a role="tab" class="tab ${want ? "" : "active"}" href="#/khoa-hoc">TẤT CẢ</a>
      ${groups.map(g => `<a role="tab" class="tab ${g.id === want ? "active" : ""}" href="#/khoa-hoc?nhom=${g.id}">${esc(g.name.toUpperCase())}</a>`).join("")}
    </div>
    <div class="grid three" style="margin-top:16px">
      ${shown.length ? shown.map(c => {
        const ls = c.lessons || [];
        const d = ls.filter(l => done.has(lessonKey(c.id, l.id))).length;
        const nq = ls.reduce((a, l) => a + (l.questions || []).length, 0);
        return `<div class="card course-card">
          <a class="cover" href="#/khoa-hoc/${c.id}" style="${ls[0]?.youtube ? `background-image:url(https://i.ytimg.com/vi/${esc(ls[0].youtube)}/hqdefault.jpg)` : ""}">
            ${c.status === "draft" ? `<span class="pill grey">Bản nháp</span>` : ""}</a>
          <div class="small muted">${esc(gName(c.group))}${c.subjectName ? " · " + esc(c.subjectName) : ""}</div>
          <h3 style="margin:0"><a href="#/khoa-hoc/${c.id}" style="color:inherit;text-decoration:none">${esc(c.title)}</a></h3>
          <p class="small muted" style="margin:0">${ls.length} bài giảng · ${nq} câu hỏi giữa video</p>
          ${ls.length ? `<div class="progress"><i style="width:${d / ls.length * 100}%"></i></div><span class="small muted">Đã hoàn thành ${d}/${ls.length} bài</span>` : ""}
          ${admin ? `<div class="row"><a class="btn small ghost" href="#/quan-tri/khoa-hoc/${c.id}">Soạn khóa học</a></div>` : ""}
        </div>`;
      }).join("") : `<div class="card muted">${admin ? "Chưa có khóa học nào. Bấm “Tạo khóa học” để bắt đầu." : "Chưa có khóa học nào được mở trong mục này."}</div>`}
    </div>`;
}
