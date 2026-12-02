import { findLesson, lessonUrl } from "../data.js";
import { esc } from "../util.js";
import { startScorm, statusPill } from "../scorm.js";

// Trình phát bài giảng SCORM 1.2 trong danh mục Ôn luyện.
export async function render(el, ctx, lessonId) {
  const found = await findLesson(lessonId);
  if (!found) { el.innerHTML = `<div class="card">Không tìm thấy bài giảng.</div>`; return; }
  const { subject, topic, lesson } = found;

  el.innerHTML = `
    <div class="player">
      <div class="page-head" style="margin:0">
        <div><div class="crumbs"><a href="#/hoc">Ôn luyện</a> / <a href="#/hoc/${subject.id}">${esc(subject.name)}</a> / ${esc(topic.name)}</div>
          <h2 style="margin:0">${esc(lesson.title)}</h2></div>
        <div class="row"><span id="scormStatus"></span>
          ${subject.bank ? `<a class="btn small accent" href="#/tu-danh-gia/${subject.bank}?chu_de=${encodeURIComponent(topic.id)}">Tự đánh giá chuyên đề</a>` : ""}
          <a class="btn small ghost" href="#/hoc/${subject.id}">Thoát</a></div>
      </div>
      <div id="frameBox"></div>
    </div>`;
  await startScorm(ctx, {
    lessonKey: lessonId,
    meta: { subject: subject.id, topic: topic.id, title: lesson.title },
    onStatus: s => { const e = el.querySelector("#scormStatus"); if (e) e.innerHTML = statusPill(s); }
  });
  el.querySelector("#frameBox").outerHTML = `<iframe id="frame" title="${esc(lesson.title)}" src="${lessonUrl(lesson)}" allow="fullscreen; autoplay"></iframe>`;
}

export { addTime } from "../scorm.js";
