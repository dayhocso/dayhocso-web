import { getCourse, lessonKey, lessonPayload } from "../courses.js";
import { DATA_BASE } from "../data.js";
import { esc } from "../util.js";
import { startScorm, statusPill } from "../scorm.js";

// Học một bài trong khóa: gói SCORM video dùng chung, nội dung bài truyền qua window.DHS_VIDEO_LESSON.
export async function render(el, ctx, courseId, lessonId) {
  const c = await getCourse(courseId).catch(() => null);
  const ls = c?.lessons || [];
  const idx = ls.findIndex(l => l.id === lessonId);
  if (!c || idx < 0) { el.innerHTML = `<div class="card">Không tìm thấy bài giảng.</div>`; return; }
  const l = ls[idx], prev = ls[idx - 1], next = ls[idx + 1];

  el.innerHTML = `
    <div class="player video">
      <div class="page-head" style="margin:0">
        <div><div class="crumbs"><a href="#/khoa-hoc">Khóa học video</a> / <a href="#/khoa-hoc/${c.id}">${esc(c.title)}</a> / Bài ${idx + 1}/${ls.length}</div>
          <h2 style="margin:0">${esc(l.title)}</h2></div>
        <div class="row"><span id="scormStatus"></span>
          ${prev ? `<a class="btn small ghost" href="#/khoa-hoc/${c.id}/${prev.id}">← Bài trước</a>` : ""}
          ${next ? `<a class="btn small ghost" href="#/khoa-hoc/${c.id}/${next.id}">Bài sau →</a>` : ""}
          <a class="btn small ghost" href="#/khoa-hoc/${c.id}">Thoát</a></div>
      </div>
      <div id="frameBox"></div>
    </div>`;
  window.DHS_VIDEO_LESSON = lessonPayload(c, l);
  await startScorm(ctx, {
    lessonKey: lessonKey(c.id, l.id),
    meta: { courseId: c.id, courseLessonId: l.id, courseTitle: c.title, title: l.title, subject: c.subjectId || "", topic: "" },
    onStatus: s => { const e = el.querySelector("#scormStatus"); if (e) e.innerHTML = statusPill(s); }
  });
  // Thêm tham số để trình duyệt không dùng lại khung của bài trước.
  el.querySelector("#frameBox").outerHTML = `<iframe id="frame" title="${esc(l.title)}" src="${DATA_BASE}scorm/video/index.html?l=${encodeURIComponent(l.id)}" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
}
