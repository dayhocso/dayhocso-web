import { db, collection, query, where, getDocs } from "../core/backend.js";
import { courseAsSubject, canSee } from "./courses.js";
import { esc, toast } from "../core/util.js";
import { isFree, openIds } from "./free.js";
import {
  LESSON_TYPES, AUTHORABLE, listDbLessons, listDbTopics, mergeSubject, saveTopic, removeTopic,
  setLessonOrder, newId, fmtTime
} from "./lessons.js";

// Trang khóa học (môn có sẵn trong catalog hoặc khóa thêm trên web): chuyên đề → bài học nhiều định dạng.
// Quản trị hệ thống thêm chuyên đề, thêm bài (Video SCORM, Tài liệu), sửa, sắp xếp ngay tại đây.
export async function render(el, ctx, subjectId) {
  const admin = ctx.profile.role === "admin";
  const [s, prog, dbLessons, dbTopics] = await Promise.all([
    courseAsSubject(subjectId),
    getDocs(query(collection(db, "progress"), where("uid", "==", ctx.user.uid))).catch(() => null),
    listDbLessons(ctx, subjectId).catch(() => []),
    listDbTopics(subjectId).catch(() => [])
  ]);
  if (!s || (!admin && s.course.status === "draft")) { el.innerHTML = `<div class="card">Không tìm thấy khóa học hoặc khóa chưa được mở.</div>`; return; }
  if (!canSee(ctx.profile, s.id)) {
    el.innerHTML = `<div class="card"><h2>${esc(s.name)}</h2><p class="muted">Tài khoản chưa được cấp quyền xem khóa học này. Liên hệ giáo viên, nhà trường hoặc cấp quản lý để được cấp quyền.</p><a class="btn ghost" href="#/hoc">← Về Ôn luyện</a></div>`;
    return;
  }
  // Một bài giảng có thể dùng chung ở nhiều nhóm (ví dụ Ôn tập và Lớp 12), nên tra tiến độ theo mã bài.
  const state = {};
  if (prog) prog.docs.forEach(d => { const x = d.data(); state[x.lessonId] = x; });
  const g = s.group;
  const topics = mergeSubject(s, dbTopics, dbLessons);
  const open = isFree(ctx.profile) ? openIds(topics) : null;
  const nLessons = topics.reduce((a, t) => a + t.lessons.length, 0);

  const lessonRow = (l, t, i) => {
    const st = state[l.id];
    const isDone = st && (st.status === "completed" || st.status === "passed");
    const label = isDone ? "Đã hoàn thành" : st ? "Đang học" : "Chưa học";
    const T = LESSON_TYPES[l.type] || LESSON_TYPES.scorm;
    const info = [];
    if (l.type === "video") { if (l.duration) info.push(fmtTime(l.duration)); info.push(`${(l.questions || []).length} câu hỏi`); }
    else if (l.minutes) info.push(l.minutes + " phút");
    info.push(label);
    if (st && st.score != null && st.score !== "" && l.type !== "doc") info.push((l.type === "video" ? "Đúng ngay lần đầu: " : "Câu hỏi chặn: ") + esc(st.score) + "%");
    const dbs = t.lessons.filter(x => !x.fromCatalog);
    const k = dbs.indexOf(l);
    return `<div class="lesson"><span class="status ${isDone ? "done" : st ? "doing" : ""}">${isDone ? "✓" : st ? "…" : ""}</span>
      <div class="grow"><b>${esc(l.title)}</b> <span class="fmt fmt-${l.type}" title="${esc(T.hint)}">${T.icon} ${T.label}</span>
        ${l.status === "draft" ? `<span class="pill grey">Bản nháp</span>` : ""}
        <div class="small muted">${info.join(" · ")}</div></div>
      ${admin && !l.fromCatalog ? `<span class="ce-tools">
          <button title="Lên" data-mv="-1" data-id="${l.id}" data-t="${t.id}" ${k > 0 ? "" : "disabled"}>↑</button>
          <button title="Xuống" data-mv="1" data-id="${l.id}" data-t="${t.id}" ${k < dbs.length - 1 ? "" : "disabled"}>↓</button></span>
        <a class="btn small ghost" href="#/quan-tri/bai-hoc/${l.id}">Sửa</a>` : ""}
      ${open && !open.has(l.id) ? `<span class="pill grey" title="Có trong gói trả phí hoặc khi thuộc một trường dùng dhs">🔒 Gói đầy đủ</span></div>` : `<a class="btn small ${isDone ? "ghost" : ""}" href="#/bai/${l.id}">${isDone ? "Học lại" : st ? "Học tiếp" : "Bắt đầu"}</a></div>`}`;
  };

  const addMenu = t => admin && !t.virtual ? `<div class="add-row">
      <span class="small muted">Thêm bài:</span>
      ${AUTHORABLE.map(ty => `<a class="btn small ghost" href="#/quan-tri/bai-hoc/moi?mon=${encodeURIComponent(s.id)}&chu_de=${encodeURIComponent(t.id)}&loai=${ty}">+ ${LESSON_TYPES[ty].label}</a>`).join("")}
    </div>` : "";

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/hoc">Ôn luyện</a> / <a href="#/hoc?nhom=${esc(s.nav.id)}">${esc(s.nav.name)}</a>${s.course.section ? " / " + esc(s.course.section) : ""} / ${esc(s.name)}</div>
      <h1>${esc(s.name)}${s.grade && !s.name.includes(String(s.grade)) ? " " + s.grade : ""}</h1>
      ${s.course.description ? `<p style="margin:4px 0 0">${esc(s.course.description)}</p>` : ""}
      <p class="muted">${topics.length ? `${topics.length} chuyên đề · ${nLessons} bài học${g.id === "on-tap" ? " bám cấu trúc đề thi tốt nghiệp THPT" : ""}.` : ""}</p></div>
      <div class="row">
        ${admin ? `<button class="btn ghost" id="addTopic">+ Thêm chuyên đề</button>` : ""}
        ${s.bank ? `<a class="btn accent" href="#/tu-danh-gia/${s.bank}">Luyện đề môn ${esc(s.name)}</a>` : ""}</div></div>
    ${topics.length ? "" : `<div class="card muted">${admin ? "Khóa này chưa có chuyên đề. Bấm “Thêm chuyên đề” để bắt đầu soạn." : "Bài giảng của khóa này đang được biên soạn."}</div>`}
    ${topics.map((t, i) => `<section class="topic">
        <header><div><span class="small muted">${t.virtual ? "Chưa xếp chuyên đề" : "Chuyên đề " + (i + 1)}</span><h3 style="margin:0">${esc(t.name)}</h3></div>
          <div class="row">
            ${admin && !t.fromCatalog && !t.virtual ? `<button class="btn small ghost" data-rename="${t.id}">Đổi tên</button>${t.lessons.length ? "" : `<button class="btn small ghost danger" data-deltopic="${t.id}">Xóa</button>`}` : ""}
            ${s.bank && t.fromCatalog ? `<a class="btn small accent" href="#/tu-danh-gia/${s.bank}?chu_de=${encodeURIComponent(t.id)}">Luyện đề chuyên đề</a>` : ""}</div></header>
        ${t.lessons.length ? t.lessons.map(l => lessonRow(l, t, i)).join("") : `<div class="lesson muted small">Bài học của chuyên đề này đang được biên soạn.</div>`}
        ${addMenu(t)}
      </section>`).join("")}`;

  if (!admin) return;
  const reload = () => render(el, ctx, subjectId);
  el.querySelector("#addTopic").onclick = async () => {
    const name = (prompt(`Tên chuyên đề mới của khóa ${s.name}${s.course.section ? " (" + s.course.section + ")" : ""}:`) || "").trim();
    if (!name) return;
    try { await saveTopic(newId("cd"), { subjectId: s.id, group: g.id, name, order: Date.now() }); toast("Đã thêm chuyên đề."); reload(); }
    catch (e) { toast("Không thêm được: " + e.message, 5000); }
  };
  el.querySelectorAll("[data-rename]").forEach(b => b.onclick = async () => {
    const t = topics.find(x => x.id === b.dataset.rename);
    const name = (prompt("Tên chuyên đề:", t.name) || "").trim();
    if (!name || name === t.name) return;
    try { await saveTopic(t.id, { name }); reload(); } catch (e) { toast("Không lưu được: " + e.message, 5000); }
  });
  el.querySelectorAll("[data-deltopic]").forEach(b => b.onclick = async () => {
    const t = topics.find(x => x.id === b.dataset.deltopic);
    if (!confirm(`Xóa chuyên đề “${t.name}”?`)) return;
    try { await removeTopic(t.id); reload(); } catch (e) { toast("Không xóa được: " + e.message, 5000); }
  });
  // Đổi chỗ hai bài soạn trên web trong cùng chuyên đề.
  el.querySelectorAll("[data-mv]").forEach(b => b.onclick = async () => {
    const t = topics.find(x => x.id === b.dataset.t);
    const dbs = t.lessons.filter(x => !x.fromCatalog);
    const i = dbs.findIndex(x => x.id === b.dataset.id), j = i + Number(b.dataset.mv);
    const a = dbs[i], c = dbs[j];
    if (!a || !c) return;
    let oa = a.order || 0, oc = c.order || 0;
    if (oa === oc) oc = oa + (j > i ? 1 : -1);
    try { await Promise.all([setLessonOrder(a.id, oc), setLessonOrder(c.id, oa)]); reload(); }
    catch (e) { toast("Không sắp xếp được: " + e.message, 5000); }
  });
}
