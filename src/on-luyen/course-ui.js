import { esc, toast } from "../core/util.js";
import { courseLabel, saveCourse, newCourseId, getCourseGroups } from "./courses.js";

// Hộp thoại dùng chung. Trả về { box, close, done } — done là Promise nhận giá trị truyền vào close().
export function modal(title, body, { okText = "Lưu", wide = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "modal-back";
  wrap.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true">
    <div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="modal-x" aria-label="Đóng">×</button></div>
    <div class="modal-body">${body}</div>
    <p class="error" data-err></p>
    <div class="modal-foot"><button type="button" class="btn ghost" data-cancel>Hủy</button><button type="button" class="btn" data-ok>${esc(okText)}</button></div>
  </div>`;
  document.body.appendChild(wrap);
  let resolve;
  const done = new Promise(r => { resolve = r; });
  const close = v => { wrap.remove(); document.removeEventListener("keydown", onKey); resolve(v); };
  const onKey = e => { if (e.key === "Escape") close(null); };
  document.addEventListener("keydown", onKey);
  wrap.querySelector(".modal-x").onclick = () => close(null);
  wrap.querySelector("[data-cancel]").onclick = () => close(null);
  wrap.addEventListener("mousedown", e => { if (e.target === wrap) close(null); });
  const box = wrap.querySelector(".modal");
  box.error = msg => { box.querySelector("[data-err]").textContent = msg || ""; };
  box.ok = box.querySelector("[data-ok]");
  return { box, close, done };
}

// Danh sách chọn khóa học, chia theo nhóm → phân mục.
//   courses: các khóa được phép chọn; selected: "all" | Set; allowAll: cho chọn "Tất cả khóa học (kể cả khóa thêm sau)".
export function coursePicker(host, { courses, groups, selected, allowAll }) {
  const sel = new Set(selected === "all" ? courses.map(c => c.id) : [...selected].filter(id => courses.some(c => c.id === id)));
  let all = selected === "all" && allowAll;
  const byGroup = groups.map(g => ({ g, list: courses.filter(c => c.groupId === g.id) })).filter(x => x.list.length);
  const orphan = courses.filter(c => !groups.some(g => g.id === c.groupId));
  if (orphan.length) byGroup.push({ g: { id: "_", name: "Chưa xếp nhóm" }, list: orphan });

  host.innerHTML = `
    ${allowAll ? `<label class="chk strong"><input type="checkbox" data-all ${all ? "checked" : ""}> Tất cả khóa học, kể cả khóa thêm sau này</label>` : ""}
    <div class="row" style="margin:8px 0;gap:8px">
      <input type="search" data-q placeholder="Tìm khóa học…" style="flex:1;min-width:160px">
      <button type="button" class="btn small ghost" data-pick="1">Chọn hết</button>
      <button type="button" class="btn small ghost" data-pick="0">Bỏ chọn</button>
      <span class="small muted" data-count></span>
    </div>
    <div class="cpick" data-list>
      ${byGroup.map(({ g, list }) => {
        const secs = [...new Set(list.map(c => c.section || ""))];
        return `<fieldset class="cgroup" data-g="${esc(g.id)}"><legend><label class="chk"><input type="checkbox" data-gchk="${esc(g.id)}"> <b>${esc(g.name)}</b></label></legend>
          ${secs.map(sct => `<div class="csec">${sct ? `<div class="small muted">${esc(sct)}</div>` : ""}<div class="cgrid">
            ${list.filter(c => (c.section || "") === sct).map(c => `<label class="chk" data-name="${esc((courseLabel(c) + " " + g.name).toLowerCase())}">
              <input type="checkbox" data-c="${esc(c.id)}" ${sel.has(c.id) ? "checked" : ""}> ${esc(c.name)}${c.status === "draft" ? ' <span class="pill grey">Nháp</span>' : ""}</label>`).join("")}
          </div></div>`).join("")}</fieldset>`;
      }).join("") || `<p class="muted small">Chưa có khóa học nào để cấp.</p>`}
    </div>`;

  const $$ = s => [...host.querySelectorAll(s)];
  function sync() {
    $$("[data-c]").forEach(b => { b.checked = sel.has(b.dataset.c); b.disabled = all; });
    $$("[data-gchk]").forEach(b => {
      const ids = $$(`[data-g="${CSS.escape(b.dataset.gchk)}"] [data-c]`).map(x => x.dataset.c);
      const n = ids.filter(id => sel.has(id)).length;
      b.checked = n === ids.length && n > 0; b.indeterminate = n > 0 && n < ids.length; b.disabled = all;
    });
    host.querySelector("[data-count]").textContent = all ? "Tất cả khóa học" : `Đã chọn ${sel.size}/${courses.length} khóa`;
  }
  host.addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.all !== undefined) { all = t.checked; if (all) courses.forEach(c => sel.add(c.id)); }
    else if (t.dataset.c) t.checked ? sel.add(t.dataset.c) : sel.delete(t.dataset.c);
    else if (t.dataset.gchk) $$(`[data-g="${CSS.escape(t.dataset.gchk)}"] [data-c]`).forEach(b => t.checked ? sel.add(b.dataset.c) : sel.delete(b.dataset.c));
    sync();
  });
  $$("[data-pick]").forEach(b => b.onclick = () => {
    const visible = $$("[data-c]").filter(x => x.closest("label").style.display !== "none").map(x => x.dataset.c);
    visible.forEach(id => b.dataset.pick === "1" ? sel.add(id) : sel.delete(id));
    sync();
  });
  host.querySelector("[data-q]").oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    $$("[data-name]").forEach(l => { l.style.display = !q || l.dataset.name.includes(q) ? "" : "none"; });
  };
  sync();
  return { value: () => all ? "all" : [...sel] };
}

// Mô tả ngắn quyền xem khóa học của một tài khoản.
export function accessText(access, courses) {
  if (access === undefined || access === null || access === "all") return "Tất cả";
  const n = (Array.isArray(access) ? access : []).filter(id => courses.some(c => c.id === id)).length;
  return n ? `${n} khóa` : "Chưa cấp";
}

// Thêm / sửa một khóa học (Quản trị hệ thống). Trả về khóa đã lưu hoặc null.
export async function editCourse(ctx, course, preset = {}) {
  const groups = await getCourseGroups();
  const c = course || { name: "", groupId: preset.groupId || groups[0]?.id || "", section: preset.section || "", description: "", status: "draft", order: Date.now() };
  const { box, close, done } = modal(course ? `Sửa khóa học` : "Thêm khóa học", `
    <div class="field"><label>Tên khóa học *</label><input data-f="name" maxlength="120" placeholder="Ví dụ: Toán 9 – Ôn thi vào lớp 10"></div>
    <div class="grid two">
      <div class="field"><label>Nhóm *</label><select data-f="groupId">${groups.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select></div>
      <div class="field"><label>Phân mục <span class="small muted">(tùy chọn)</span></label><input data-f="section" maxlength="60" placeholder="Ví dụ: Lớp 9, Ôn thi vào 10, Năng lực số"></div>
    </div>
    <div class="field"><label>Mô tả ngắn</label><textarea data-f="description" rows="2" maxlength="400"></textarea></div>
    <div class="grid two">
      <div class="field"><label>Trạng thái</label><select data-f="status"><option value="draft">Bản nháp (chỉ Quản trị thấy)</option><option value="published">Mở cho người được cấp quyền</option></select></div>
      <div class="field"><label>Thứ tự hiển thị</label><input data-f="order" type="number" step="1"></div>
    </div>
    ${course && course.builtin ? `<p class="small muted">Khóa có sẵn (mã ${esc(course.id)}): bài giảng SCORM đóng gói giữ nguyên, sửa được tên, nhóm, phân mục, trạng thái.</p>` : ""}
    ${course ? "" : `<p class="small muted">Sau khi lưu, mở khóa học để thêm chuyên đề và bài học (Video SCORM, Tài liệu).</p>`}`);
  const f = k => box.querySelector(`[data-f="${k}"]`);
  ["name", "groupId", "section", "description", "status", "order"].forEach(k => { f(k).value = c[k] ?? ""; });
  if (!groups.some(g => g.id === c.groupId) && groups[0]) f("groupId").value = groups[0].id;
  f("name").focus();
  box.ok.onclick = async () => {
    const data = {
      name: f("name").value.trim(), groupId: f("groupId").value, section: f("section").value.trim(),
      description: f("description").value.trim(), status: f("status").value, order: Number(f("order").value) || 0
    };
    if (!data.name) return box.error("Nhập tên khóa học.");
    if (!data.groupId) return box.error("Chọn nhóm (thêm nhóm ở trang Quản lý khóa học).");
    box.ok.disabled = true;
    try {
      const id = course ? course.id : newCourseId(data.name);
      await saveCourse(id, course ? data : { ...data, deleted: false, createdBy: ctx.user.uid }, ctx.user.uid);
      toast(course ? "Đã lưu khóa học." : "Đã thêm khóa học.");
      close({ id, ...data });
    } catch (e) { box.error("Không lưu được: " + e.message); box.ok.disabled = false; }
  };
  return done;
}
