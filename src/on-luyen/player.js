import { findLesson, lessonUrl, DATA_BASE } from "../core/data.js";
import { esc, toast } from "../core/util.js";
import { startScorm, statusPill } from "./scorm.js";
import { LESSON_TYPES, videoPayload, embedUrl } from "./lessons.js";
import { courseAsSubject, canSee } from "./courses.js";
import { lessonLocked } from "./free.js";
import { attachTutor } from "./tro-li.js";

// Trình học một bài trong mục Ôn luyện. Mọi định dạng đều ghi tiến độ qua phiên SCORM 1.2 dùng chung:
//  - scorm: gói trình chiếu đóng gói sẵn trong data/scorm/...
//  - video: gói SCORM video YouTube dùng chung (data/scorm/video), nội dung bài truyền qua window.DHS_VIDEO_LESSON
//  - doc:   tài liệu nhúng (Drive, Docs, PDF), học sinh bấm “Đã học xong” để hoàn thành
export async function render(el, ctx, lessonId) {
  const found = await findLesson(lessonId);
  if (!found) { el.innerHTML = `<div class="card">Không tìm thấy bài học hoặc bài chưa được mở.</div>`; return; }
  const { subject, topic, lesson } = found;
  const type = lesson.type || "scorm";
  const admin = ctx.profile.role === "admin";
  if (lesson.status === "draft" && !admin) { el.innerHTML = `<div class="card">Bài học này chưa được mở.</div>`; return; }
  const course = await courseAsSubject(subject.id);
  if (!admin && (!course || course.course.status === "draft" || !canSee(ctx.profile, subject.id))) {
    el.innerHTML = `<div class="card"><p>Tài khoản chưa được cấp quyền xem khóa học chứa bài này.</p><a class="btn ghost" href="#/hoc">← Về Ôn luyện</a></div>`; return;
  }
  if (await lessonLocked(ctx, subject.id, lessonId)) {
    el.innerHTML = `<div class="card"><h2>${esc(lesson.title)}</h2><p>Bài này có trong gói đầy đủ. Tài khoản miễn phí học được bài đầu tiên của mỗi chuyên đề.</p><a class="btn" href="#/tai-khoan-mien-phi">Xin vào trường của bạn</a> <a class="btn ghost" href="#/hoc/${esc(subject.id)}">← Về khóa học</a></div>`; return;
  }
  const nav = course ? course.nav : subject.group;
  const docSrc = type === "doc" ? embedUrl(lesson.url) : "";

  el.innerHTML = `
    <div class="player ${type}">
      <div class="page-head" style="margin:0">
        <div><div class="crumbs"><a href="#/hoc?nhom=${esc(nav.id)}">${esc(nav.name)}</a> / <a href="#/hoc/${subject.id}">${esc(course ? course.name : subject.name)}</a> / ${esc(topic.name)}</div>
          <h2 style="margin:0">${esc(lesson.title)} <span class="fmt fmt-${type}">${LESSON_TYPES[type].icon} ${LESSON_TYPES[type].label}</span>
            ${lesson.status === "draft" ? `<span class="pill grey">Bản nháp</span>` : ""}</h2></div>
        <div class="row"><span class="small muted" title="Tài khoản đang học">${esc(ctx.profile.name)}${ctx.profile.className ? " · " + esc(ctx.profile.className) : ""}</span><span id="scormStatus"></span>
          ${type === "doc" ? `<button class="btn small" id="markDone">✓ Đã học xong</button>
            <a class="btn small ghost" href="${esc(lesson.url)}" target="_blank" rel="noopener">Mở tab mới</a>` : ""}
          ${admin && type !== "scorm" ? `<a class="btn small ghost" href="#/quan-tri/bai-hoc/${lesson.id}">Sửa bài</a>` : ""}
          ${subject.bank && topic.id && !String(topic.id).startsWith("_") ? `<a class="btn small accent" href="#/tu-danh-gia/${subject.bank}?chu_de=${encodeURIComponent(topic.id)}">Luyện đề chuyên đề</a>` : ""}
          <a class="btn small ghost" href="#/hoc/${subject.id}">Thoát</a></div>
      </div>
      <div id="frameBox"></div>
      <p id="nhanAi" class="small muted hidden" style="margin:6px 0 0">Video của kênh Dạy học số trong bài dùng giọng đọc do AI tạo.</p>
    </div>`;

  await startScorm(ctx, {
    lessonKey: lessonId,
    meta: { subject: subject.id, topic: topic.id || "", title: lesson.title, type },
    onStatus: s => { const e = el.querySelector("#scormStatus"); if (e) e.innerHTML = statusPill(s); }
  });

  let src;
  if (type === "video") {
    window.DHS_VIDEO_LESSON = videoPayload(lesson, subject.name);
    // Tham số để trình duyệt không dùng lại khung của bài trước.
    src = `${DATA_BASE}scorm/video/index.html?l=${encodeURIComponent(lesson.id)}`;
  } else if (type === "doc") {
    src = docSrc;
    const api = window.API;
    if (api.LMSGetValue("cmi.core.lesson_status") === "not attempted") { api.LMSSetValue("cmi.core.lesson_status", "incomplete"); }
    el.querySelector("#markDone").onclick = () => {
      api.LMSSetValue("cmi.core.session_time", "0000:00:00");
      api.LMSSetValue("cmi.core.lesson_status", "completed");
      toast("Đã ghi nhận em học xong tài liệu.");
    };
  } else {
    src = lessonUrl(lesson);
  }
  el.querySelector("#frameBox").outerHTML = src
    ? `<iframe id="frame" title="${esc(lesson.title)}" src="${esc(src)}" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
    : `<div class="card">Đường dẫn tài liệu chưa hợp lệ.</div>`;
  if (type === "scorm") attachTutor(el, ctx, lessonId).catch(e => console.warn("trợ lí AI", e));
  const ai = await aiVoice();
  if (ai.bai.includes(lesson.id) || (type === "video" && ai.video.includes(lesson.youtube))) el.querySelector("#nhanAi")?.classList.remove("hidden");
}
// Bài có video dùng giọng đọc AI (data/nhan-ai.json).
let ds = null;
const aiVoice = () => (ds = ds || fetch(DATA_BASE + "nhan-ai.json").then(r => r.json()).catch(e => { console.warn("nhãn AI", e); ds = null; return { video: [], bai: [] }; }));

export { addTime } from "./scorm.js";
