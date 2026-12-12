import { esc, toast } from "../core/util.js";
import {
  getCourseGroups, getAllCourses, hiddenBuiltins, deleteCourse, restoreCourse, saveGroup, deleteGroup, newGroupId, saveCourse
} from "../on-luyen/courses.js";
import { listDbLessons } from "../on-luyen/lessons.js";
import { editCourse, modal } from "../on-luyen/course-ui.js";
import { refreshNav } from "../on-luyen/learn.js";

// Quản lý khóa học (Quản trị hệ thống): nhóm khóa học và danh sách khóa; thêm, sửa, xóa, ẩn/khôi phục.
export async function render(el, ctx) {
  const [groups, courses, hidden, lessons] = await Promise.all([getCourseGroups(), getAllCourses(), hiddenBuiltins(), listDbLessons(ctx).catch(() => [])]);
  const nLessons = id => {
    const c = courses.find(x => x.id === id);
    return (c && c.builtin ? c.subject.topics.reduce((a, t) => a + (t.lessons || []).length, 0) : 0) + lessons.filter(l => l.subjectId === id).length;
  };
  const filter = sessionStorage.getItem("dhs.kh.nhom") || "";
  const shown = courses.filter(c => !filter || (filter === "_" ? c.orphan : c.groupId === filter));

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Học liệu</div><h1>Khóa học</h1>
      <p class="muted">Nhóm khóa học hiện trên thanh điều hướng mục ÔN LUYỆN. Người dùng chỉ thấy khóa được cấp quyền (Quản lý → Tài khoản → Khóa học).</p></div>
      <div class="row"><a class="btn ghost" href="#/hoc">Xem mục Ôn luyện</a></div></div>

    <div class="card" style="margin-bottom:16px">
      <div class="row" style="justify-content:space-between"><h3 style="margin:0">Nhóm khóa học</h3><button class="btn small" id="addGroup">+ Thêm nhóm</button></div>
      <div class="table-wrap"><table><thead><tr><th>Thứ tự</th><th>Tên nhóm</th><th>Ghi chú</th><th>Số khóa</th><th></th></tr></thead><tbody>
        ${groups.map(g => {
          const n = courses.filter(c => c.groupId === g.id).length;
          return `<tr><td>${esc(g.order ?? "")}</td><td><b>${esc(g.name)}</b></td><td class="small">${esc(g.note || "")}</td><td>${n}</td>
            <td><div class="row" style="gap:6px"><button class="btn small ghost" data-gedit="${esc(g.id)}">Sửa</button>
              <button class="btn small ghost danger" data-gdel="${esc(g.id)}" ${n ? `disabled title="Chuyển hoặc xóa các khóa trong nhóm trước"` : ""}>Xóa</button></div></td></tr>`;
        }).join("")}
      </tbody></table></div>
    </div>

    <div class="card">
      <div class="row" style="justify-content:space-between">
        <h3 style="margin:0">Danh sách khóa học</h3>
        <div class="row">
          <select id="fGroup" style="width:auto"><option value="">Tất cả nhóm (${courses.length})</option>
            ${groups.map(g => `<option value="${esc(g.id)}" ${filter === g.id ? "selected" : ""}>${esc(g.name)} (${courses.filter(c => c.groupId === g.id).length})</option>`).join("")}
            ${courses.some(c => c.orphan) ? `<option value="_" ${filter === "_" ? "selected" : ""}>Chưa xếp nhóm</option>` : ""}</select>
          <button class="btn small" id="addCourse">+ Thêm khóa học</button></div></div>
      <div class="table-wrap"><table><thead><tr><th>Khóa học</th><th>Nhóm / phân mục</th><th>Bài học</th><th>Trạng thái</th><th></th></tr></thead><tbody>
        ${shown.map(c => `<tr><td><a href="#/hoc/${esc(c.id)}"><b>${esc(c.name)}</b></a>
            <div class="small muted">${esc(c.id)}${c.builtin ? " · có sẵn" : ""}</div></td>
          <td>${c.orphan ? '<span class="pill bad">Chưa xếp nhóm</span>' : esc(groups.find(g => g.id === c.groupId)?.name || "")}<div class="small muted">${esc(c.section || "")}</div></td>
          <td>${nLessons(c.id)}</td>
          <td>${c.status === "draft" ? '<span class="pill grey">Bản nháp</span>' : '<span class="pill good">Đang mở</span>'}</td>
          <td><div class="row" style="gap:6px">
            <button class="btn small ghost" data-cedit="${esc(c.id)}">Sửa</button>
            <button class="btn small ghost" data-cstat="${esc(c.id)}">${c.status === "draft" ? "Mở" : "Chuyển nháp"}</button>
            <button class="btn small ghost danger" data-cdel="${esc(c.id)}">${c.builtin ? "Ẩn" : "Xóa"}</button></div></td></tr>`).join("")
          || `<tr><td colspan="5" class="muted">Chưa có khóa học.</td></tr>`}
      </tbody></table></div>
      ${hidden.length ? `<details style="margin-top:12px"><summary class="small">Khóa có sẵn đã ẩn (${hidden.length})</summary>
        <div class="row" style="margin-top:8px;gap:6px">${hidden.map(c => `<button class="btn small ghost" data-restore="${esc(c.id)}">↺ ${esc(c.name)} – ${esc(c.section || "")}</button>`).join("")}</div></details>` : ""}
    </div>`;

  const reload = () => { refreshNav(); render(el, ctx); };
  const uid = ctx.user.uid;
  el.querySelector("#fGroup").onchange = e => { sessionStorage.setItem("dhs.kh.nhom", e.target.value); render(el, ctx); };
  el.querySelector("#addCourse").onclick = async () => { if (await editCourse(ctx, null, { groupId: filter && filter !== "_" ? filter : "" })) reload(); };
  el.querySelectorAll("[data-cedit]").forEach(b => b.onclick = async () => { if (await editCourse(ctx, courses.find(c => c.id === b.dataset.cedit))) reload(); });
  el.querySelectorAll("[data-cstat]").forEach(b => b.onclick = async () => {
    const c = courses.find(x => x.id === b.dataset.cstat);
    try { await saveCourse(c.id, { status: c.status === "draft" ? "published" : "draft" }, uid); reload(); }
    catch (e) { toast("Không lưu được: " + e.message, 5000); }
  });
  el.querySelectorAll("[data-cdel]").forEach(b => b.onclick = async () => {
    const c = courses.find(x => x.id === b.dataset.cdel);
    const n = lessons.filter(l => l.subjectId === c.id).length;
    if (!c.builtin && n) { toast(`Khóa “${c.name}” còn ${n} bài học. Xóa các bài học trước khi xóa khóa.`, 6000); return; }
    if (!confirm(c.builtin ? `Ẩn khóa “${c.name}” (${c.section})? Khôi phục được ở cuối trang này.` : `Xóa hẳn khóa “${c.name}”? Thao tác này không hoàn tác được.`)) return;
    try { await deleteCourse(c, uid); toast(c.builtin ? "Đã ẩn khóa học." : "Đã xóa khóa học."); reload(); }
    catch (e) { toast("Không xóa được: " + e.message, 5000); }
  });
  el.querySelectorAll("[data-restore]").forEach(b => b.onclick = async () => {
    try { await restoreCourse(b.dataset.restore, uid); toast("Đã khôi phục khóa học."); reload(); }
    catch (e) { toast("Không khôi phục được: " + e.message, 5000); }
  });

  const editGroup = async g => {
    const { box, close, done } = modal(g ? "Sửa nhóm khóa học" : "Thêm nhóm khóa học", `
      <div class="field"><label>Tên nhóm *</label><input data-f="name" maxlength="60" placeholder="Ví dụ: Tiểu học, Kĩ năng sống, Năng lực số"></div>
      <div class="field"><label>Ghi chú (hiện dưới tên nhóm)</label><input data-f="note" maxlength="200"></div>
      <div class="field"><label>Thứ tự trên thanh điều hướng</label><input data-f="order" type="number" step="1"></div>`);
    const f = k => box.querySelector(`[data-f="${k}"]`);
    f("name").value = g?.name || ""; f("note").value = g?.note || ""; f("order").value = g?.order ?? groups.length + 1;
    f("name").focus();
    box.ok.onclick = async () => {
      const data = { name: f("name").value.trim(), note: f("note").value.trim(), order: Number(f("order").value) || 0, deleted: false };
      if (!data.name) return box.error("Nhập tên nhóm.");
      if (groups.some(x => x.id !== g?.id && x.name.toLowerCase() === data.name.toLowerCase())) return box.error("Đã có nhóm cùng tên.");
      box.ok.disabled = true;
      try { await saveGroup(g ? g.id : newGroupId(data.name), data, uid); close(true); }
      catch (e) { box.error("Không lưu được: " + e.message); box.ok.disabled = false; }
    };
    if (await done) { toast("Đã lưu nhóm."); reload(); }
  };
  el.querySelector("#addGroup").onclick = () => editGroup(null);
  el.querySelectorAll("[data-gedit]").forEach(b => b.onclick = () => editGroup(groups.find(g => g.id === b.dataset.gedit)));
  el.querySelectorAll("[data-gdel]").forEach(b => b.onclick = async () => {
    const g = groups.find(x => x.id === b.dataset.gdel);
    if (!confirm(`Xóa nhóm “${g.name}”?`)) return;
    try { await deleteGroup(g, uid); toast("Đã xóa nhóm."); reload(); }
    catch (e) { toast("Không xóa được: " + e.message, 5000); }
  });
}
