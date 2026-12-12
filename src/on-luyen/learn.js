import { db, collection, query, where, getDocs } from "../core/firebase.js";
import { esc, toast } from "../core/util.js";
import { hashParams } from "../app.js";
import { listDbLessons } from "./lessons.js";
import { getCourseGroups, visibleCourses, LEGACY_GROUP, deleteCourse, getAllCourses } from "./courses.js";
import { editCourse } from "./course-ui.js";

// ÔN LUYỆN: các nhóm khóa học (THPT, THCS, Bồi dưỡng năng lực…); mỗi nhóm gồm các khóa, xếp theo phân mục.
// Người dùng chỉ thấy khóa được cấp quyền; Quản trị hệ thống thêm, sửa, xóa khóa ngay tại đây.
export async function render(el, ctx) {
  const admin = ctx.profile.role === "admin";
  const [groups, courses, prog, dbl] = await Promise.all([
    getCourseGroups(),
    visibleCourses(ctx.profile),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid))).catch(() => null),
    listDbLessons(ctx).catch(() => [])
  ]);
  const done = new Set(prog ? prog.docs.map(d => d.data()).filter(x => x.status === "completed" || x.status === "passed").map(x => x.lessonId) : []);
  const hp = hashParams();
  let want = hp.get("nhom");
  // Đường dẫn cũ ?nhom=on-tap / lop-10… → nhóm THPT, cuộn tới phân mục tương ứng.
  const legacy = LEGACY_GROUP(want);
  if (legacy) want = legacy;
  const count = g => courses.filter(c => c.groupId === g.id).length;
  const shown = admin ? groups : groups.filter(count);
  const group = shown.find(g => g.id === want) || shown.find(count) || shown[0];
  const orphans = admin ? courses.filter(c => c.orphan) : [];

  if (!group) {
    el.innerHTML = `<div class="page-head"><div><div class="crumbs">Ôn luyện</div><h1>Ôn luyện</h1></div></div>
      <div class="card muted">Tài khoản chưa được cấp khóa học nào. Liên hệ giáo viên, nhà trường hoặc cấp quản lý để được cấp quyền xem khóa học.</div>`;
    return;
  }
  const list = courses.filter(c => c.groupId === group.id);
  const sections = [...new Set(list.map(c => c.section || ""))];

  const card = c => {
    const subj = c.builtin ? c.subject : null;
    const lessons = [...(subj ? subj.topics.flatMap(t => t.lessons || []) : []), ...dbl.filter(l => l.subjectId === c.id)];
    const nTopics = (subj ? subj.topics.length : 0) + new Set(dbl.filter(l => l.subjectId === c.id && !(subj && subj.topics.some(t => t.id === l.topicId))).map(l => l.topicId)).size;
    const n = lessons.length, d = lessons.filter(l => done.has(l.id)).length;
    return `<div class="card subject-card course-card ${n ? "" : "soon"}">
      ${admin ? `<div class="tools"><button data-edit="${esc(c.id)}" title="Sửa khóa học">Sửa</button><button data-del="${esc(c.id)}" title="${c.builtin ? "Ẩn khóa học" : "Xóa khóa học"}">✕</button></div>` : ""}
      <a href="#/hoc/${esc(c.id)}" style="text-decoration:none;color:inherit;display:flex;flex-direction:column;gap:10px">
        <div><h3 class="name-badge">${esc(c.name)}</h3>
          ${c.status === "draft" ? `<span class="pill grey">Bản nháp</span> ` : ""}
          ${c.description ? `<p class="small" style="margin:6px 0 0">${esc(c.description)}</p>` : ""}
          <p class="small muted" style="margin:6px 0 0">${nTopics || n ? `${nTopics} chuyên đề · ${n} bài học` : "Đang biên soạn"}</p></div>
        ${n ? `<div class="progress"><i style="width:${d / n * 100}%"></i></div><span class="small muted">Đã hoàn thành ${d}/${n} bài</span>` : ""}
      </a></div>`;
  };

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Ôn luyện</div><h1>Ôn luyện</h1>
      <p class="muted">Khóa học nhiều định dạng: bài giảng SCORM, video SCORM có câu hỏi giữa video, tài liệu; tiến độ được lưu lại để học tiếp.</p></div>
      ${admin ? `<div class="row"><a class="btn ghost" href="#/quan-tri/khoa-hoc">Quản lý khóa học</a><button class="btn" id="addCourse">+ Thêm khóa học</button></div>` : ""}</div>
    <div class="tabs" role="tablist">
      ${shown.map(g => `<a role="tab" class="tab ${g.id === group.id ? "active" : ""}" href="#/hoc?nhom=${esc(g.id)}">${esc(g.name.toUpperCase())}${admin ? ` <span class="small">(${count(g)})</span>` : ""}</a>`).join("")}
    </div>
    <p class="muted small" style="margin:12px 0 4px">${esc(group.note || "")}</p>
    ${list.length ? sections.map(sct => `
      ${sct || sections.length > 1 ? `<div class="course-sec" id="sec-${esc(encodeURIComponent(sct))}"><h2>${esc(sct || "Khóa học khác")}</h2>
        ${admin ? `<button class="btn small ghost" data-addsec="${esc(sct)}">+ Thêm khóa vào mục này</button>` : ""}</div>` : ""}
      <div class="grid three">${list.filter(c => (c.section || "") === sct).map(card).join("")}</div>`).join("")
      : `<div class="card muted" style="margin-top:12px">${admin ? "Nhóm này chưa có khóa học. Bấm “+ Thêm khóa học” để tạo." : "Chưa có khóa học."}</div>`}
    ${orphans.length ? `<div class="course-sec"><h2>Chưa xếp nhóm</h2><span class="small muted">Nhóm của các khóa này đã bị xóa; bấm Sửa để chuyển nhóm.</span></div>
      <div class="grid three">${orphans.map(card).join("")}</div>` : ""}`;

  // Cuộn tới phân mục khi vào từ đường dẫn cũ (Ôn tập, Lớp 10…).
  const legacySec = { "on-tap": "Ôn thi tốt nghiệp THPT", "lop-10": "Lớp 10", "lop-11": "Lớp 11", "lop-12": "Lớp 12" }[hp.get("nhom")];
  if (legacySec && legacySec !== sections[0]) {
    const t = el.querySelector(`#sec-${CSS.escape(encodeURIComponent(legacySec))}`);
    if (t) setTimeout(() => t.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  if (!admin) return;
  const reload = () => { refreshNav(); render(el, ctx); };
  const all = await getAllCourses();
  el.querySelector("#addCourse").onclick = async () => { if (await editCourse(ctx, null, { groupId: group.id })) reload(); };
  el.querySelectorAll("[data-addsec]").forEach(b => b.onclick = async () => { if (await editCourse(ctx, null, { groupId: group.id, section: b.dataset.addsec })) reload(); });
  el.querySelectorAll("[data-edit]").forEach(b => b.onclick = async e => {
    e.preventDefault();
    if (await editCourse(ctx, all.find(c => c.id === b.dataset.edit))) reload();
  });
  el.querySelectorAll("[data-del]").forEach(b => b.onclick = async e => {
    e.preventDefault();
    const c = all.find(x => x.id === b.dataset.del);
    const n = dbl.filter(l => l.subjectId === c.id).length;
    if (!c.builtin && n) { toast(`Khóa “${c.name}” còn ${n} bài học. Xóa các bài học (và chuyên đề) trước khi xóa khóa.`, 6000); return; }
    if (!confirm(c.builtin
      ? `Ẩn khóa “${c.name}” (${c.section})? Khóa có sẵn chỉ ẩn khỏi Ôn luyện, khôi phục được ở trang Quản lý khóa học.`
      : `Xóa hẳn khóa “${c.name}”? Thao tác này không hoàn tác được.`)) return;
    try { await deleteCourse(c, ctx.user.uid); toast(c.builtin ? "Đã ẩn khóa học." : "Đã xóa khóa học."); reload(); }
    catch (ex) { toast("Không xóa được: " + ex.message, 5000); }
  });
}

// Cập nhật thanh điều hướng sau khi đổi nhóm/khóa.
export function refreshNav() { window.dispatchEvent(new Event("dhs:courses")); }
