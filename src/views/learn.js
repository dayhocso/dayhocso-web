import { db, collection, query, where, getDocs } from "../firebase.js";
import { getCatalog } from "../data.js";
import { esc } from "../util.js";
import { hashParams } from "../app.js";
import { listDbLessons } from "../lessons.js";

// ÔN LUYỆN: nhóm Ôn tập (ôn thi tốt nghiệp) và Lớp 10, 11, 12; mỗi nhóm gồm các môn.
export async function render(el, ctx) {
  const [cat, prog, dbl] = await Promise.all([
    getCatalog(),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid))).catch(() => null),
    listDbLessons(ctx).catch(() => [])
  ]);
  const done = new Set(prog ? prog.docs.map(d => d.data()).filter(x => x.status === "completed" || x.status === "passed").map(x => x.lessonId) : []);
  const want = hashParams().get("nhom");
  const group = cat.groups.find(g => g.id === want) || cat.groups.find(g => g.id === (ctx.profile.grade ? "lop-" + ctx.profile.grade : "on-tap")) || cat.groups[0];

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Ôn luyện</div><h1>Ôn luyện</h1>
      <p class="muted">Bài học nhiều định dạng: bài giảng SCORM, video SCORM có câu hỏi giữa video, tài liệu; tiến độ được lưu lại để học tiếp.</p></div></div>
    <div class="tabs" role="tablist">
      ${cat.groups.map(g => `<a role="tab" class="tab ${g.id === group.id ? "active" : ""}" href="#/hoc?nhom=${g.id}">${esc(g.name.toUpperCase())}</a>`).join("")}
    </div>
    <p class="muted small" style="margin:12px 0 16px">${esc(group.note || "")}</p>
    <div class="grid three">
      ${group.subjects.map(s => {
        const lessons = [...s.topics.flatMap(t => t.lessons || []), ...dbl.filter(l => l.subjectId === s.id)];
        const nTopics = s.topics.length + new Set(dbl.filter(l => l.subjectId === s.id && !s.topics.some(t => t.id === l.topicId)).map(l => l.topicId)).size;
        const n = lessons.length, d = lessons.filter(l => done.has(l.id)).length;
        return `<a href="#/hoc/${s.id}" style="text-decoration:none;color:inherit"><div class="card subject-card ${n ? "" : "soon"}">
          <div class="icon">${esc(s.short || s.name[0])}</div>
          <div><h3 style="margin:0">${esc(s.name)}</h3><p class="small muted" style="margin:0">${nTopics || n ? `${nTopics} chuyên đề · ${n} bài học` : "Đang biên soạn"}</p></div>
          ${n ? `<div class="progress"><i style="width:${d / n * 100}%"></i></div><span class="small muted">Đã hoàn thành ${d}/${n} bài</span>` : ""}
        </div></a>`;
      }).join("")}
    </div>`;
}
