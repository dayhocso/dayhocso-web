import { db, collection, query, where, getDocs } from "../firebase.js";
import { getCatalog } from "../data.js";
import { esc } from "../util.js";

export async function render(el, ctx) {
  const [cat, prog] = await Promise.all([
    getCatalog(),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid))).catch(() => null)
  ]);
  const done = new Set(prog ? prog.docs.map(d => d.data()).filter(x => x.status === "completed" || x.status === "passed").map(x => x.lessonId) : []);
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Phân hệ 1</div><h1>Bài giảng SCORM ôn tập</h1>
      <p class="muted">Chọn môn, học lần lượt từng chuyên đề. Học xong một chuyên đề thì làm bài tự đánh giá cùng chủ đề.</p></div></div>
    <div class="grid three">
      ${cat.subjects.map(s => {
        const lessons = s.topics.flatMap(t => t.lessons || []);
        const n = lessons.length, d = lessons.filter(l => done.has(l.id)).length;
        return `<a href="#/hoc/${s.id}" style="text-decoration:none;color:inherit"><div class="card subject-card">
          <div class="icon">${esc(s.short || s.name[0])}</div>
          <div><h3 style="margin:0">${esc(s.name)}</h3><p class="small muted" style="margin:0">${s.topics.length} chuyên đề · ${n} bài giảng</p></div>
          <div class="progress"><i style="width:${n ? d / n * 100 : 0}%"></i></div>
          <span class="small muted">Đã hoàn thành ${d}/${n} bài</span>
        </div></a>`;
      }).join("")}
    </div>`;
}
