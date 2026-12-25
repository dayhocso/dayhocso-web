import { DRIVER, db, collection, getDocs, query, where, doc, updateDoc, call } from "../core/backend.js";
import { PROVINCES, provinceName, ROLE_LABEL, CAN_CREATE, DEFAULT_PASSWORD, BELOW, isBelow } from "../core/provinces.js";
import { esc, toast, downloadCSV } from "../core/util.js";
import { ACCOUNT_COLS, parseAccountRows, quotaProblems } from "./account-import.js";
import { getCourseGroups, getAllCourses, accessOf, courseLabel } from "../on-luyen/courses.js";
import { modal, coursePicker, accessText } from "../on-luyen/course-ui.js";
import { BANK_ROLE } from "../hoc-lieu/question-rules.js";

const BANK_SUBJECTS = { toan: "Toán", van: "Ngữ văn", anh: "Tiếng Anh", li: "Vật lí", hoa: "Hóa học", sinh: "Sinh học", su: "Lịch sử", dia: "Địa lí", ktpl: "GD Kinh tế và Pháp luật", tin: "Tin học", cn: "Công nghệ",
  "toan-cs": "Toán (THCS)", "van-cs": "Ngữ văn (THCS)", "anh-cs": "Tiếng Anh (THCS)", khtn: "Khoa học tự nhiên", lsdl: "Lịch sử và Địa lí", gdcd: "Giáo dục công dân", "tin-cs": "Tin học (THCS)", "cn-cs": "Công nghệ (THCS)" };

// Cấp trên đổi được quyền xem khóa học của cấp dưới trong phạm vi (máy chủ kiểm tra lại: functions/course-access.js).
function canGrant(c, t) {
  if (!t || c.uid === t.uid || t.role === "admin") return false;
  if (c.role === "admin") return true;
  if (c.role === "province") return t.provinceId === c.provinceId && ["principal", "teacher", "student"].includes(t.role);
  if (c.role === "principal") return t.schoolId === c.schoolId && ["teacher", "student"].includes(t.role);
  if (c.role === "teacher") return t.role === "student" && t.schoolId === c.schoolId && t.className === c.className;
  return false;
}

// Tài khoản: mỗi cấp quản lý tài khoản trong phạm vi đơn vị của mình.
export async function render(el, ctx) {
  const p = ctx.profile;
  const roles = CAN_CREATE[p.role] || [];
  const isAdmin = p.role === "admin", isProv = p.role === "province", isTeacher = p.role === "teacher";

  // Danh sách trường người dùng được thấy.
  const schoolSnap = await getDocs(isAdmin ? collection(db, "schools")
    : isProv ? query(collection(db, "schools"), where("provinceId", "==", p.provinceId))
    : collection(db, "schools"));
  let schools = schoolSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (!isAdmin && !isProv) schools = schools.filter(s => s.id === p.schoolId);
  schools.sort((a, b) => a.name.localeCompare(b.name, "vi"));

  // Khóa học: người dùng chỉ cấp được khóa mình đang có (Quản trị: mọi khóa, kể cả bản nháp).
  const [cGroups, cAll] = await Promise.all([getCourseGroups(), getAllCourses()]);
  const mine = accessOf(p);
  const grantableCourses = cAll.filter(c => isAdmin || (c.status !== "draft" && (mine === "all" || mine.has(c.id))));
  const allIds = cAll.map(c => c.id);
  const mineVal = mine === "all" ? "all" : grantableCourses.map(c => c.id);
  let newAccess = mineVal;
  const accessSummary = a => a === "all" ? "Tất cả khóa học" : !a.length ? "Chưa cấp khóa nào"
    : a.length <= 3 ? a.map(id => { const c = cAll.find(x => x.id === id); return c ? courseLabel(c) : id; }).join("; ") : `${a.length} khóa học`;
  // Chọn khóa học trong hộp thoại; trả về "all" | mảng mã, hoặc null nếu hủy.
  async function pickCourses(title, selected, { okText = "Xong", extra = "" } = {}) {
    const { box, close, done } = modal(title, `${extra}<div data-pick></div>`, { okText, wide: true });
    const picker = coursePicker(box.querySelector("[data-pick]"), { courses: grantableCourses, groups: cGroups, selected, allowAll: mine === "all" });
    box.ok.onclick = () => close({ value: picker.value(), cascade: !!box.querySelector("[data-cascade]")?.checked });
    return done;
  }

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản trị</div><h1>Tài khoản</h1>
      <p class="muted">${isTeacher ? `Học sinh lớp ${esc(p.className)}: đặt lại mật khẩu khi các em quên.` : "Cấp tài khoản theo đơn vị. Mỗi tài khoản có Tỉnh/thành phố, Trường, Lớp; cán bộ quản lý đăng nhập bằng email."}</p></div></div>
    <div class="card" style="margin-bottom:16px"><div class="row">
      ${isAdmin ? `<div><label class="small">Tỉnh/thành phố</label><select id="fProv" style="width:auto"><option value="">— Chọn —</option>${PROVINCES.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></div>` : ""}
      <div><label class="small">Trường</label><select id="fSchool" style="width:auto;min-width:240px"></select></div>
      <div id="quota" class="small muted" style="margin-left:auto"></div>
    </div></div>
    <div id="joins"></div>
    ${roles.length ? `<div class="grid two" style="margin-bottom:16px">
      <form class="card" id="one"><h3>Tạo một tài khoản</h3>
        <div class="grid two">
          <div class="field"><label>Vai trò</label><select name="role">${roles.map(r => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join("")}</select></div>
          <div class="field"><label id="uLabel">Tên đăng nhập</label><input name="username" required></div>
          <div class="field"><label>Họ và tên</label><input name="name" required></div>
          <div class="field" id="classField"><label>Lớp</label><input name="className" placeholder="12A1"></div>
          <div class="field" id="schoolField" style="grid-column:1/-1"><label>Trường</label>
            <select name="school"></select>
            ${isAdmin || isProv ? `<div class="grid two" id="newSchool" style="margin-top:8px;display:none">
              <input name="newSchoolName" placeholder="Tên trường mới, ví dụ: Trường THPT Nguyễn Trãi">
              <input name="newSchoolCode" placeholder="Mã viết tắt (tùy chọn), ví dụ: nguyentrai" pattern="[a-z0-9]{2,12}">
            </div>` : ""}</div>
        </div>
        <div class="field"><label>Khóa học được xem</label>
          <div class="row" style="gap:8px"><span id="accSum" class="grow small"></span><button type="button" class="btn small ghost" id="accPick">Chọn khóa học…</button></div></div>
        <p class="small muted" id="scopeNote"></p>
        <p class="small muted">Mật khẩu mặc định: <b>${DEFAULT_PASSWORD}</b> — phải đổi ở lần đăng nhập đầu. Tài khoản email đăng nhập được cả bằng Google.</p>
        <p class="error" id="oneErr"></p>
        <button class="btn">Tạo tài khoản</button>
      </form>
      <div class="card"><h3>Nhập hàng loạt từ Excel/CSV</h3>
        <p class="small muted">Tệp mẫu gồm các cột: Họ và tên, Tên đăng nhập / Email, Vai trò (Học sinh, Giáo viên${isAdmin || isProv ? ", Hiệu trưởng" : ""}), Lớp, <b>Trường</b>${isAdmin ? ", Tỉnh/thành phố" : ""}, Mật khẩu (bỏ trống = <b>${DEFAULT_PASSWORD}</b>).
          ${p.role === "principal" ? "Mọi tài khoản thuộc trường của thầy/cô." : `Cột Trường chọn trong danh sách trường của tệp mẫu; để trống thì dùng <b>trường đang chọn</b> ở đầu trang.${isAdmin || isProv ? " Trường chưa có trên hệ thống sẽ được tạo mới (hạn mức 200)." : ""}`}</p>
        <p class="small">Khóa học cấp cho các tài khoản trong tệp: <b id="accSum2"></b> <span class="small muted">(đổi ở ô “Khóa học được xem” của biểu mẫu bên cạnh)</span></p>
        <div class="row" style="margin-bottom:10px"><button class="btn small ghost" id="tpl">⬇ Tải tệp mẫu Excel</button></div>
        <input type="file" id="file" accept=".xlsx,.xls,.csv"><div id="preview" style="margin-top:12px"></div>
      </div></div>` : ""}
    <div class="card"><div class="row" style="align-items:flex-end;gap:12px;flex-wrap:wrap"><h3 style="margin:0">Danh sách</h3>
        <div><label class="small">Vai trò</label><select id="fRole" style="width:auto"><option value="">Tất cả</option></select></div>
        <div><label class="small">Lớp</label><select id="fClass" style="width:auto"><option value="">Tất cả</option></select></div>
        <span class="small muted" id="cnt" style="margin-left:auto"></span></div>
      <div class="bulk-bar hidden" id="bulk"><b id="bulkN"></b>
        <button class="btn small" data-bulk="add">Cấp thêm khóa học</button>
        <button class="btn small ghost" data-bulk="remove">Thu hồi khóa học</button>
        <button class="btn small ghost" data-bulk="set">Đặt lại quyền khóa học</button>
        <button class="btn small ghost" data-bulk="clear">Bỏ chọn</button></div>
      <div class="table-wrap"><table><thead><tr><th><input type="checkbox" id="selAll" class="acc-sel" title="Chọn mọi tài khoản cấp được khóa học"></th><th>Tài khoản</th><th>Vai trò</th><th>Lớp</th><th>Khóa học</th><th>Trạng thái</th><th></th></tr></thead><tbody id="list"></tbody></table></div></div>`;

  const fProv = el.querySelector("#fProv"), fSchool = el.querySelector("#fSchool"), fClass = el.querySelector("#fClass"), fRole = el.querySelector("#fRole");
  const curSchool = () => schools.find(s => s.id === fSchool.value);
  const provOf = () => isAdmin ? (fProv.value || curSchool()?.provinceId || "") : p.provinceId;

  function fillSchools() {
    const prov = isAdmin ? fProv.value : p.provinceId;
    const list = schools.filter(s => !prov || s.provinceId === prov);
    fSchool.innerHTML = (isAdmin || isProv ? `<option value="">${isAdmin ? "— Cán bộ cấp Sở / chưa chọn trường —" : "— Chọn trường —"}</option>` : "")
      + list.map(s => `<option value="${s.id}" ${s.id === p.schoolId ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  }
  if (fProv) fProv.onchange = () => { fillSchools(); fillFormSchools(); load(); };
  fSchool.onchange = () => { syncFormSchool(); load(); }; fClass.onchange = draw; fRole.onchange = draw;
  fillSchools();

  // Ô Trường của biểu mẫu "Tạo một tài khoản": cùng danh sách với bộ lọc ở đầu trang, thêm lựa chọn trường mới.
  function fillFormSchools() {
    const f = el.querySelector("#one");
    if (!f) return;
    const prov = isAdmin ? fProv.value : p.provinceId;
    const list = schools.filter(s => !prov || s.provinceId === prov);
    f.school.innerHTML = (isAdmin || isProv ? `<option value="">— Chọn trường —</option>` : "")
      + list.map(s => `<option value="${s.id}">${esc(s.name)}${isAdmin && !prov ? ` · ${esc(provinceName(s.provinceId))}` : ""}</option>`).join("")
      + (isAdmin || isProv ? `<option value="__new">+ Thêm trường mới…</option>` : "");
    syncFormSchool();
  }
  function syncFormSchool() {
    const f = el.querySelector("#one");
    if (!f) return;
    if ([...f.school.options].some(o => o.value === fSchool.value)) f.school.value = fSchool.value;
    const nb = el.querySelector("#newSchool");
    if (nb) nb.style.display = f.school.value === "__new" ? "" : "none";
  }
  async function fetchSchools() {
    const snap = await getDocs(isAdmin ? collection(db, "schools") : isProv ? query(collection(db, "schools"), where("provinceId", "==", p.provinceId)) : collection(db, "schools"));
    schools = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (!isAdmin && !isProv) schools = schools.filter(s => s.id === p.schoolId);
    schools.sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }

  // Yêu cầu vào trường của người dùng miễn phí (máy chủ trong nước).
  async function loadJoins() {
    const list = await call("listJoin"), box = el.querySelector("#joins");
    box.innerHTML = !list.length ? "" : `<div class="card" style="margin-bottom:16px"><h3>Yêu cầu vào trường (${list.length})</h3>
      <p class="small muted">Người gửi tự khai vai trò và lớp. Kiểm tra đúng là giáo viên, học sinh của trường rồi mới duyệt; mỗi tài khoản được nhận tính vào hạn mức.</p>
      ${list.map(r => `<div class="lesson"><div class="grow"><b>${esc(r.name)}</b> · ${r.loai === "teacher" ? "Giáo viên" : "Học sinh"} · lớp ${esc(r.className)}<div class="small muted">${esc(r.username)} · ${esc(r.schoolName)}</div></div>
        <button class="btn small" data-ok="${esc(r.uid)}">Duyệt</button><button class="btn small ghost" data-no="${esc(r.uid)}">Từ chối</button></div>`).join("")}</div>`;
    const decide = async (uid, accept) => {
      const note = accept ? "" : prompt("Lí do từ chối (người gửi sẽ thấy):", "");
      if (note === null) return;
      try { await call("decideJoin", { uid, accept, note }); toast(accept ? "Đã nhận vào trường." : "Đã từ chối."); await loadJoins(); load(); } catch (e) { toast(e.message, 6000); }
    };
    box.querySelectorAll("[data-ok]").forEach(b => b.onclick = () => decide(b.dataset.ok, true));
    box.querySelectorAll("[data-no]").forEach(b => b.onclick = () => decide(b.dataset.no, false));
  }
  if (DRIVER === "vn" && !isTeacher) loadJoins().catch(e => console.warn(e));

  let users = [];
  async function load() {
    const s = curSchool();
    el.querySelector("#quota").innerHTML = s ? `Hạn mức trường: <b>${s.used || 0}/${s.quota ?? 200}</b>` : (provOf() ? esc(provinceName(provOf())) : "");
    let q = null;
    // Chỉ đọc tài khoản cấp dưới (quy tắc Firestore cũng chỉ cho đọc như vậy).
    const lower = isAdmin ? [] : [where("role", "in", BELOW[p.role] || ["-"])];
    if (s) {
      q = isProv ? query(collection(db, "users"), where("provinceId", "==", p.provinceId), where("schoolId", "==", s.id), ...lower)
        : query(collection(db, "users"), where("schoolId", "==", s.id), ...lower);
    } else if (provOf() && isAdmin) {
      q = query(collection(db, "users"), where("provinceId", "==", provOf()), where("role", "==", "province"));
    } else if (isAdmin) {
      q = query(collection(db, "users"), where("role", "in", DRIVER === "vn" ? ["admin", "province", "free"] : ["admin", "province"]));
    }
    users = q ? (await getDocs(q)).docs.map(d => ({ uid: d.id, ...d.data() })) : [];
    users = users.filter(u => isBelow({ ...p, uid: ctx.user.uid }, { ...u }));
    const classes = [...new Set(users.map(u => u.className).filter(Boolean))].sort();
    const keepClass = fClass.value, keepRole = fRole.value;
    fClass.innerHTML = `<option value="">Tất cả</option>` + classes.map(c => `<option ${c === keepClass || (!keepClass && isTeacher && c === p.className) ? "selected" : ""}>${esc(c)}</option>`).join("");
    // Bộ lọc Vai trò: chỉ các vai trò có trong danh sách, theo thứ tự cấp.
    const roleOrder = ["admin", "province", "principal", "teacher", "student", "free"];
    const present = roleOrder.filter(r => users.some(u => u.role === r));
    fRole.innerHTML = `<option value="">Tất cả</option>` + present.map(r => `<option value="${r}" ${r === keepRole ? "selected" : ""}>${esc(ROLE_LABEL[r] || r)}</option>`).join("");
    updateScopeNote();
    security = {};
    draw();
    // Máy chủ trong nước: dấu hiệu dùng chung tài khoản, tải sau để không chậm danh sách.
    if (DRIVER === "vn" && users.length) call("accountSecurity", { uids: users.map(u => u.uid) }).then(r => { security = r; draw(); }).catch(e => console.warn(e));
  }
  let security = {};

  function draw() {
    const c = fClass.value;
    const sc = curSchool();
    if (sc) {
      const cq = sc.classQuota || {};
      const inClass = users.filter(u => ["teacher", "student"].includes(u.role) && u.className === c).length;
      el.querySelector("#quota").innerHTML = `Hạn mức trường: <b>${sc.used || 0}/${sc.quota ?? 200}</b>`
        + (c && cq[c] !== undefined ? ` · Lớp ${esc(c)}: <b>${inClass}/${cq[c]}</b>` : c && Object.keys(cq).length ? ` · Lớp ${esc(c)}: <span style="color:var(--bad)">chưa phân hạn mức</span>` : "");
    }
    const r = fRole.value;
    const list = users.filter(u => (!c || u.className === c) && (!r || u.role === r))
      .sort((a, b) => (a.role === b.role ? 0 : a.role === "student" ? 1 : -1) || (a.className || "").localeCompare(b.className || "") || a.name.localeCompare(b.name, "vi"));
    el.querySelector("#cnt").textContent = c || r ? `${list.length}/${users.length} tài khoản` : `${list.length} tài khoản`;
    shownList = list;
    const canToggleExam = isAdmin || p.role === "principal";
    el.querySelector("#list").innerHTML = list.map(u => {
      const mine = u.uid === ctx.user.uid;
      const g = canGrant(p, u);
      const acc = u.role === "admin" ? "all" : u.courseAccess;
      return `<tr class="${selected.has(u.uid) ? "sel" : ""}"><td>${g ? `<input type="checkbox" class="acc-sel" data-sel="${u.uid}" ${selected.has(u.uid) ? "checked" : ""}>` : ""}</td>
      <td><b>${esc(u.name)}</b><div class="small muted">${esc(u.username)}${u.role === "free" && u.khaiTruong ? `<br>Khai: ${esc(u.khaiTruong.ten)}, ${esc(provinceName(u.khaiTruong.tinh))}` : ""}</div></td>
      <td>${ROLE_LABEL[u.role] || u.role}${u.role === "free" ? ` · ${u.loai === "teacher" ? "Giáo viên" : "Học sinh"}${u.choPhuHuynh ? ' <span class="pill grey">Chờ phụ huynh</span>' : ""}` : ""}${u.role === "teacher" && u.canCreateExam ? ' <span class="pill accent">Tạo kì thi</span>' : ""}${u.role === "teacher" && u.canReviewExam ? ' <span class="pill accent">Duyệt đề thi</span>' : ""}${u.bankRole ? ` <span class="pill grey" title="${esc((u.bankSubjects || []).map(x => x === "*" ? "mọi môn" : BANK_SUBJECTS[x] || x).join(", "))}">${u.bankRole === "reviewer" ? "Duyệt câu hỏi" : "Soạn câu hỏi"}</span>` : ""}</td>
      <td>${esc(u.className)}</td>
      <td>${g ? `<button class="btn small ghost" data-act="courses" data-u="${u.uid}" title="${esc(accessSummary(acc === undefined || acc === "all" ? "all" : acc))}">${esc(accessText(acc, cAll))}</button>` : `<span class="small muted">${esc(accessText(acc, cAll))}</span>`}</td>
      <td>${u.disabled ? '<span class="pill bad">Đã khóa</span>' : u.mustChangePassword ? '<span class="pill grey">Chưa đổi mật khẩu</span>' : '<span class="pill good">Đang dùng</span>'}${security[u.uid]?.reasons.length ? ` <span class="pill bad" title="${esc(security[u.uid].reasons.join("; "))}">Nghi dùng chung</span>` : ""}</td>
      <td><div class="row" style="gap:6px">${mine ? "" : `
        <button class="btn small ghost" data-act="reset" data-u="${u.uid}">Đặt lại mật khẩu</button>
        ${security[u.uid] ? `<button class="btn small ghost" data-act="devices" data-u="${u.uid}">Thiết bị (${security[u.uid].devices.length})</button>` : ""}
        ${isTeacher ? "" : `<button class="btn small ghost" data-act="${u.disabled ? "unlock" : "lock"}" data-u="${u.uid}">${u.disabled ? "Mở khóa" : "Khóa"}</button>`}
        ${canToggleExam && u.role === "teacher" ? `<button class="btn small ghost" data-act="exam" data-u="${u.uid}">${u.canCreateExam ? "Bỏ quyền tạo kì thi" : "Cho tạo kì thi"}</button>` : ""}
        ${canToggleExam && u.role === "teacher" ? `<button class="btn small ghost" data-act="review" data-u="${u.uid}">${u.canReviewExam ? "Bỏ quyền duyệt đề" : "Cho duyệt đề thi"}</button>` : ""}
        ${(isAdmin && ["province", "principal", "teacher"].includes(u.role)) || (isProv && ["principal", "teacher"].includes(u.role)) || (p.role === "principal" && u.role === "teacher") ? `<button class="btn small ghost" data-act="bank" data-u="${u.uid}">Ngân hàng câu hỏi</button>` : ""}
        ${isAdmin ? `<button class="btn small ghost" data-act="role" data-u="${u.uid}">Đổi vai trò</button>` : ""}
        ${isTeacher ? "" : `<button class="btn small ghost" data-act="delete" data-u="${u.uid}" style="color:var(--bad)">Xóa</button>`}`}</div></td></tr>`;
    }).join("") || `<tr><td colspan="7" class="muted">${users.length ? "Không có tài khoản khớp bộ lọc Vai trò, Lớp." : curSchool() || (isAdmin && provOf()) ? "Chưa có tài khoản cấp dưới." : isProv ? "Chọn trường để xem tài khoản cấp dưới." : "Chọn tỉnh/thành và trường để xem."}</td></tr>`;
    el.querySelectorAll("[data-act]").forEach(b => b.onclick = () => act(b.dataset.act, users.find(u => u.uid === b.dataset.u)));
    el.querySelectorAll("[data-sel]").forEach(b => b.onchange = () => { b.checked ? selected.add(b.dataset.sel) : selected.delete(b.dataset.sel); b.closest("tr").classList.toggle("sel", b.checked); syncBulk(); });
    syncBulk();
  }

  // ---------- quyền xem khóa học ----------
  const selected = new Set();
  let shownList = [];
  function syncBulk() {
    const ids = [...selected].filter(id => shownList.some(u => u.uid === id));
    el.querySelector("#bulk").classList.toggle("hidden", !ids.length);
    el.querySelector("#bulkN").textContent = `Đã chọn ${ids.length} tài khoản`;
    const able = shownList.filter(u => canGrant(p, u));
    const sa = el.querySelector("#selAll");
    sa.checked = able.length > 0 && able.every(u => selected.has(u.uid));
    sa.indeterminate = !sa.checked && able.some(u => selected.has(u.uid));
    sa.disabled = !able.length;
  }
  el.querySelector("#selAll").onchange = e => {
    shownList.filter(u => canGrant(p, u)).forEach(u => e.target.checked ? selected.add(u.uid) : selected.delete(u.uid));
    draw();
  };
  async function applyAccess(uids, mode, courses, cascade) {
    const { results } = await call("setCourseAccess", { uids, mode, courses, cascade, allIds });
    const ok = results.filter(r => r.ok), bad = results.filter(r => !r.ok), down = ok.filter(r => r.cascaded).length;
    toast(`Đã cập nhật ${ok.length - down} tài khoản${down ? ` và ${down} tài khoản cấp dưới` : ""}.${bad.length ? ` ${bad.length} lỗi: ${bad[0].name || ""} – ${bad[0].error}` : ""}`, bad.length ? 8000 : 4000);
    ok.forEach(r => { const u = users.find(x => x.uid === r.uid); if (u) u.courseAccess = r.courseAccess; });
  }
  el.querySelectorAll("[data-bulk]").forEach(b => b.onclick = async () => {
    const mode = b.dataset.bulk;
    if (mode === "clear") { selected.clear(); draw(); return; }
    const uids = [...selected].filter(id => shownList.some(u => u.uid === id));
    const picked = users.filter(u => uids.includes(u.uid));
    const managers = picked.filter(u => ["province", "principal", "teacher"].includes(u.role)).length;
    const title = { add: "Cấp thêm khóa học", remove: "Thu hồi khóa học", set: "Đặt lại quyền khóa học" }[mode] + ` cho ${uids.length} tài khoản`;
    const extra = mode === "add" ? `<p class="small muted">Các khóa chọn dưới đây được thêm vào quyền đang có của từng tài khoản.</p>`
      : mode === "remove" ? `<p class="small muted">Các khóa chọn dưới đây bị gỡ khỏi quyền của từng tài khoản.</p>
          ${managers ? `<label class="chk" style="margin-bottom:6px"><input type="checkbox" data-cascade checked> Thu hồi cả ở các tài khoản cấp dưới của ${managers} người quản lý đã chọn (trường, lớp thuộc quyền)</label>` : ""}`
      : `<p class="small muted">Quyền của từng tài khoản được thay bằng đúng các khóa chọn dưới đây${mine === "all" ? "" : " (khóa ngoài quyền của thầy/cô được giữ nguyên)"}.</p>`;
    const r = await pickCourses(title, mode === "set" ? mineVal : [], { okText: { add: "Cấp", remove: "Thu hồi", set: "Lưu" }[mode], extra });
    if (!r) return;
    if (mode !== "set" && r.value !== "all" && !r.value.length) { toast("Chưa chọn khóa học nào."); return; }
    try { await applyAccess(uids, mode, r.value, mode === "remove" && r.cascade); selected.clear(); draw(); }
    catch (e) { toast(e.message, 6000); }
  });

  async function act(a, u) {
    try {
      if (a === "reset") {
        if (!confirm(`Đặt lại mật khẩu cho ${u.name}?`)) return;
        const r = await call("resetPassword", { uid: u.uid });
        downloadCSV(`mat-khau-moi-${u.username.split("@")[0]}.csv`, [["tai_khoan", "ho_ten", "mat_khau_tam"], [r.username, u.name, r.password]]);
        alert(`Mật khẩu tạm mới của ${u.name}: ${r.password}\n(Tệp CSV cũng đã được tải về.) Lần đăng nhập tới phải đổi mật khẩu.`);
      } else if (a === "lock" || a === "unlock") {
        await call("setUserDisabled", { uid: u.uid, disabled: a === "lock" });
        toast(a === "lock" ? "Đã khóa tài khoản." : "Đã mở khóa.");
      } else if (a === "delete") {
        if (!confirm(`Xóa hẳn tài khoản ${u.name} (${u.username})? Thao tác này không hoàn tác được; hạn mức được trả lại cho trường.`)) return;
        await call("deleteUser", { uid: u.uid });
        toast("Đã xóa tài khoản.");
      } else if (a === "devices") {
        const s = security[u.uid];
        const m = modal(`Thiết bị của ${u.name}`, `${s.reasons.length ? `<p class="error">Nghi dùng chung: ${esc(s.reasons.join("; "))}. Nên hỏi lại học sinh trước khi xử lí.</p>` : ""}
          ${s.devices.map(d => `<label class="opt" style="margin:0 0 6px"><input type="checkbox" value="${esc(d.id)}"> <span>${esc(d.label)}${d.school ? " (máy ở trường)" : ""}<br><span class="small muted">Dùng lần cuối ${new Date(d.lastSeen).toLocaleString("vi-VN")}</span></span></label>`).join("") || `<p class="muted">Chưa có thiết bị nào trong 30 ngày.</p>`}
          <p class="small muted">Chọn thiết bị cần gỡ. Không chọn gì: chỉ đăng xuất tài khoản khỏi mọi máy.</p>`, { okText: "Thực hiện" });
        m.box.ok.onclick = async () => {
          const ids = [...m.box.querySelectorAll("input:checked")].map(x => x.value);
          try {
            for (const id of ids) await call("removeDevice", { uid: u.uid, device: id });
            if (!ids.length) await call("endSessions", { uid: u.uid });
            m.close(); toast(ids.length ? `Đã gỡ ${ids.length} thiết bị.` : "Đã đăng xuất khỏi mọi máy."); load();
          } catch (e) { toast(e.message, 6000); }
        };
        return;
      } else if (a === "courses") {
        const cur = accessOf(u);
        const r = await pickCourses(`Khóa học của ${u.name}`, cur, { okText: "Lưu",
          extra: `<p class="small muted">${esc(ROLE_LABEL[u.role] || "")}${u.className ? " · " + esc(u.className) : ""} — đánh dấu các khóa tài khoản này được xem.${mine === "all" ? "" : " Khóa ngoài quyền của thầy/cô (nếu có) được giữ nguyên."}</p>` });
        if (!r) return;
        await applyAccess([u.uid], "set", r.value, false);
        draw(); return;
      } else if (a === "bank") {
        const cur = new Set(u.bankSubjects || []);
        const m = modal(`Biên soạn, duyệt câu hỏi – ${u.name}`, `
          <p class="small muted">Theo Công văn 8709/BGDĐT-QLCL: phân quyền biên soạn, duyệt câu hỏi theo môn. Người duyệt không tự duyệt câu mình soạn.</p>
          <div class="field"><label>Quyền</label><select id="bRole">${Object.entries(BANK_ROLE).map(([k, v]) => `<option value="${k}" ${(u.bankRole || "") === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></div>
          <div class="field"><label>Môn được giao</label><label class="opt" style="margin:0 0 4px"><input type="checkbox" value="*" ${cur.has("*") ? "checked" : ""}> <span>Mọi môn</span></label>
            ${Object.entries(BANK_SUBJECTS).map(([k, v]) => `<label class="opt" style="margin:0 0 4px"><input type="checkbox" value="${k}" ${cur.has(k) ? "checked" : ""}> <span>${esc(v)}</span></label>`).join("")}</div>`);
        m.box.ok.onclick = async () => {
          const role = m.box.querySelector("#bRole").value;
          const subjects = [...m.box.querySelectorAll("input[type=checkbox]:checked")].map(x => x.value);
          try { await call("setBankRole", { uid: u.uid, role, subjects }); m.close(true); toast("Đã lưu quyền ngân hàng câu hỏi."); load(); }
          catch (e) { m.box.error(e.message); }
        };
        await m.done; return;
      } else if (a === "role") {
        // Quản trị đổi vai trò: chọn lại đơn vị phù hợp với vai trò mới (máy chủ kiểm tra hạn mức trường, lớp).
        const m = modal(`Đổi vai trò – ${u.name}`, `
          <p class="small muted">${esc(u.username)} · hiện là <b>${esc(ROLE_LABEL[u.role] || u.role)}</b>. Vai trò mới quyết định phạm vi quản lý: Sở cần Tỉnh/thành phố; Hiệu trưởng cần Trường; Giáo viên, Học sinh cần Trường và Lớp.</p>
          <div class="field"><label>Vai trò mới</label><select id="rRole">${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${k === u.role ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></div>
          <div class="field" data-need="prov"><label>Tỉnh/thành phố</label><select id="rProv"><option value="">— Chọn —</option>${PROVINCES.map(x => `<option value="${x.id}" ${x.id === u.provinceId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
          <div class="field" data-need="school"><label>Trường</label><select id="rSchool"></select></div>
          <div class="field" data-need="class"><label>Lớp</label><input id="rClass" value="${esc(u.className || "")}" placeholder="Ví dụ 12A1"></div>
          <p class="small muted">Khi đổi sang Học sinh, quyền biên soạn/duyệt câu hỏi bị bỏ; chỉ Giáo viên giữ quyền tạo kì thi.</p>`, { okText: "Đổi vai trò" });
        const B = m.box, rRole = B.querySelector("#rRole"), rProv = B.querySelector("#rProv"), rSchool = B.querySelector("#rSchool");
        const fillS = () => { const keep = rSchool.value || u.schoolId; rSchool.innerHTML = `<option value="">— Chọn trường —</option>` + schools.filter(s => s.provinceId === rProv.value).map(s => `<option value="${s.id}" ${s.id === keep ? "selected" : ""}>${esc(s.name)}</option>`).join(""); };
        const sync = () => { const r = rRole.value;
          B.querySelector("[data-need=prov]").style.display = r === "admin" ? "none" : "";
          B.querySelector("[data-need=school]").style.display = ["principal", "teacher", "student"].includes(r) ? "" : "none";
          B.querySelector("[data-need=class]").style.display = ["teacher", "student"].includes(r) ? "" : "none"; };
        rRole.onchange = sync; rProv.onchange = fillS; fillS(); sync();
        B.ok.onclick = async () => {
          const role = rRole.value;
          if (role === u.role && rSchool.value === (u.schoolId || "") && B.querySelector("#rClass").value.trim() === (u.className || "") && rProv.value === (u.provinceId || "")) { m.close(false); return; }
          if (!confirm(`Đổi ${u.name} từ "${ROLE_LABEL[u.role] || u.role}" sang "${ROLE_LABEL[role]}"?`)) return;
          try { await call("setUserRole", { uid: u.uid, role, provinceId: rProv.value, schoolId: rSchool.value, className: B.querySelector("#rClass").value.trim() });
            m.close(true); toast(`Đã đổi vai trò của ${u.name} thành ${ROLE_LABEL[role]}.`); await reloadSchools(); load(); }
          catch (e) { B.error(e.message); }
        };
        await m.done; return;
      } else if (a === "exam") {
        await updateDoc(doc(db, "users", u.uid), { canCreateExam: !u.canCreateExam });
      } else if (a === "review") {
        await updateDoc(doc(db, "users", u.uid), { canReviewExam: !u.canReviewExam });
      }
      await reloadSchools(); load();
    } catch (e) { toast(e.message, 5000); }
  }

  async function reloadSchools() {
    if (!curSchool()) return;
    const snap = await getDocs(isProv ? query(collection(db, "schools"), where("provinceId", "==", p.provinceId)) : collection(db, "schools"));
    const fresh = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    schools = schools.map(s => fresh.find(x => x.id === s.id) || s);
  }

  function updateScopeNote() {
    const f = el.querySelector("#one");
    if (!f) return;
    const r = f.role.value, staff = r !== "student";
    el.querySelector("#uLabel").textContent = staff ? "Email" : "Tên đăng nhập hoặc email";
    const s = curSchool();
    f.username.placeholder = staff ? "ten@truong.edu.vn" : `${s?.code || "truong"}.hs001 hoặc email`;
    el.querySelector("#classField").style.display = ["teacher", "student"].includes(r) ? "" : "none";
    el.querySelector("#schoolField").style.display = ["province", "admin"].includes(r) ? "none" : "";
    f.school.disabled = !isAdmin && !isProv;
    el.querySelector("#scopeNote").textContent = r === "province"
      ? `Thuộc: ${provinceName(provOf()) || "chưa chọn tỉnh/thành"}`
      : r === "admin" ? "" : s ? `Tỉnh/thành: ${provinceName(s.provinceId)}` : f.school.value === "__new" ? `Trường mới thuộc: ${provinceName(provOf()) || "chọn tỉnh/thành ở đầu trang"}` : "";
  }

  const one = el.querySelector("#one");
  function showAccess() {
    const t = accessSummary(newAccess);
    const a = el.querySelector("#accSum"), b = el.querySelector("#accSum2");
    if (a) a.innerHTML = esc(t) + (newAccess === mineVal ? ' <span class="muted">(giống quyền của thầy/cô)</span>' : "");
    if (b) b.textContent = t;
  }
  if (one) {
    showAccess();
    el.querySelector("#accPick").onclick = async () => {
      const r = await pickCourses("Khóa học được xem của tài khoản mới", newAccess);
      if (r) { newAccess = r.value; showAccess(); }
    };
    one.role.onchange = updateScopeNote;
    one.school.onchange = () => {
      const v = one.school.value;
      const nb = el.querySelector("#newSchool");
      if (nb) nb.style.display = v === "__new" ? "" : "none";
      if (v !== "__new") { fSchool.value = v; load(); } else updateScopeNote();
    };
    one.onsubmit = async e => {
      e.preventDefault();
      const err = el.querySelector("#oneErr"); err.textContent = "";
      const r = one.role.value;
      let s = one.school.value && one.school.value !== "__new" ? schools.find(x => x.id === one.school.value) : (!isAdmin && !isProv ? curSchool() : null);
      if (r !== "province" && r !== "admin" && one.school.value === "__new") {
        const name = one.newSchoolName.value.trim();
        if (!name) { err.textContent = "Nhập tên trường mới."; return; }
        if (!provOf()) { err.textContent = "Chọn tỉnh/thành phố ở đầu trang cho trường mới."; return; }
        const same = schools.find(x => x.provinceId === provOf() && x.name.toLowerCase() === name.toLowerCase());
        if (same) s = same;
        else {
          try {
            const { id } = await call("upsertSchool", { provinceId: provOf(), name, code: one.newSchoolCode.value.trim(), quota: 200 });
            await fetchSchools(); fillSchools(); fSchool.value = id; fillFormSchools();
            s = schools.find(x => x.id === id);
            toast(`Đã thêm ${name} (hạn mức 200 tài khoản).`);
          } catch (ex) { err.textContent = "Không tạo được trường: " + ex.message; return; }
        }
      }
      if (r !== "province" && r !== "admin" && !s) { err.textContent = "Chọn trường."; return; }
      if (r === "province" && !provOf()) { err.textContent = "Chọn tỉnh/thành phố trước."; return; }
      const user = { role: r, username: one.username.value.trim().toLowerCase(), name: one.name.value.trim(),
        className: r === "principal" ? "Ban giám hiệu" : r === "province" ? "Sở GD&ĐT" : one.className.value.trim(),
        provinceId: r === "admin" ? "" : (s?.provinceId || provOf()), schoolId: ["province", "admin"].includes(r) ? "" : s.id,
        password: DEFAULT_PASSWORD, courses: newAccess };
      try {
        const { results } = await call("createUsers", { users: [user] });
        const x = results[0];
        if (!x.ok) { err.textContent = x.error; return; }
        toast(`Đã tạo ${x.username}. Mật khẩu mặc định: ${DEFAULT_PASSWORD} (đổi ở lần đăng nhập đầu).`, 6000);
        one.reset(); syncFormSchool(); updateScopeNote();
        await reloadSchools(); load();
      } catch (ex) { err.textContent = ex.message; }
    };
    el.querySelector("#tpl").onclick = downloadTemplate;
    el.querySelector("#file").onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      const box = el.querySelector("#preview");
      box.innerHTML = `<p class="small muted">Đang đọc tệp…</p>`;
      let parsed;
      try {
        const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
        const wb = XLSX.read(await file.arrayBuffer());
        const name = wb.SheetNames.find(n => /^t[aà]i kho[aả]n$/i.test(n.trim())) || wb.SheetNames[0];
        const raw = XLSX.utils.sheet_to_json(wb.Sheets[name], { defval: "", raw: false });
        parsed = parseAccountRows(raw, {
          provinces: PROVINCES, schools, roles, defaultSchool: curSchool() || null, defaultProvince: provOf(),
          canCreateSchool: isAdmin || isProv, lockedSchoolId: p.role === "principal" ? p.schoolId : "",
          lockedProvinceId: isProv || p.role === "principal" ? p.provinceId : "", defaultPassword: DEFAULT_PASSWORD
        });
      } catch (ex) { box.innerHTML = `<p class="error">Không đọc được tệp: ${esc(ex.message)}</p>`; return; }
      const { items, newSchools } = parsed;
      const ok = items.filter(x => !x.errors.length), bad = items.filter(x => x.errors.length);
      const over = quotaProblems(items, schools);
      const perSchool = {};
      ok.forEach(x => { perSchool[x.schoolName] = (perSchool[x.schoolName] || 0) + 1; });
      box.innerHTML = `
        <p><b>${items.length}</b> dòng: <span style="color:var(--good)">${ok.length} hợp lệ</span>${bad.length ? `, <span style="color:var(--bad)">${bad.length} có lỗi (không tạo)</span>` : ""}.</p>
        <p class="small">${Object.entries(perSchool).map(([n, c]) => `${esc(n)}: <b>${c}</b>`).join(" · ")}</p>
        ${newSchools.length ? `<p class="small">Sẽ tạo <b>${newSchools.length}</b> trường mới (hạn mức 200): ${newSchools.map(x => `${esc(x.name)} (${esc(provinceName(x.provinceId))})`).join("; ")}.</p>` : ""}
        ${over.map(o => `<p class="error">${esc(o.name)}: cần ${o.need} tài khoản, còn ${o.room} suất. Liên hệ cấp trên để tăng hạn mức.</p>`).join("")}
        ${bad.length ? `<div class="table-wrap" style="max-height:260px;overflow:auto"><table><thead><tr><th>Dòng</th><th>Họ và tên</th><th>Tài khoản</th><th>Lỗi</th></tr></thead><tbody>
          ${bad.map(x => `<tr><td>${x.row}</td><td>${esc(x.user.name)}</td><td class="small">${esc(x.user.username)}</td><td class="small" style="color:var(--bad)">${x.errors.map(esc).join("<br>")}</td></tr>`).join("")}</tbody></table></div>` : ""}
        <button class="btn" id="go" style="margin-top:10px" ${ok.length && !over.length ? "" : "disabled"}>Tạo ${ok.length} tài khoản</button> <span class="small muted" id="prog"></span>`;
      box.querySelector("#go").onclick = async () => {
        const btn = box.querySelector("#go"), prog = box.querySelector("#prog");
        btn.disabled = true;
        const out = [["tai_khoan", "ho_ten", "vai_tro", "lop", "truong", "mat_khau_tam", "ket_qua"]];
        // Tạo trường mới trước, rồi gắn mã trường cho các dòng thuộc trường đó.
        const used = new Set(ok.filter(x => x.newSchool).map(x => x.newSchool.key));
        for (const ns of newSchools.filter(x => used.has(x.key))) {
          prog.textContent = `Đang tạo trường ${ns.name}…`;
          try {
            const { id } = await call("upsertSchool", { provinceId: ns.provinceId, name: ns.name, quota: 200 });
            ns.id = id;
          } catch (ex) { ns.error = ex.message; }
        }
        const rows = [];
        for (const x of ok) {
          if (x.newSchool) {
            if (x.newSchool.error) { out.push([x.user.username, x.user.name, ROLE_LABEL[x.user.role], x.user.className, x.schoolName, "", "Lỗi tạo trường: " + x.newSchool.error]); continue; }
            x.user.schoolId = x.newSchool.id;
          }
          x.user.courses = newAccess;
          rows.push(x);
        }
        for (let i = 0; i < rows.length; i += 100) {
          prog.textContent = `Đang tạo ${Math.min(i + 100, rows.length)}/${rows.length}…`;
          const part = rows.slice(i, i + 100);
          try {
            const { results } = await call("createUsers", { users: part.map(x => x.user) });
            results.forEach((x, k) => out.push([x.username, x.name, ROLE_LABEL[x.role] || ROLE_LABEL[part[k].user.role] || "", x.className || part[k].user.className, part[k].schoolName, x.ok ? x.password : "", x.ok ? "Đã tạo" : "Lỗi: " + x.error]));
          } catch (ex) { part.forEach(x => out.push([x.user.username, x.user.name, "", "", x.schoolName, "", "Lỗi: " + ex.message])); }
        }
        const good = out.filter(r => r[6] === "Đã tạo").length;
        prog.textContent = `Xong: tạo được ${good}/${ok.length}. Mỗi người phải đổi mật khẩu ở lần đăng nhập đầu. Kết quả đã được tải về.`;
        downloadCSV(`tai-khoan-moi-${new Date().toISOString().slice(0, 10)}.csv`, out);
        await fetchSchools(); fillSchools(); fillFormSchools(); load();
      };
    };
  }

  // Tệp mẫu Excel: trang Tài khoản (danh sách chọn Vai trò, Trường, Tỉnh), trang Danh sách trường theo phạm vi người dùng, trang Hướng dẫn.
  async function downloadTemplate() {
    const btn = el.querySelector("#tpl");
    btn.disabled = true;
    try {
      if (!window.ExcelJS) await new Promise((ok, fail) => {
        const sc = document.createElement("script");
        sc.src = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
        sc.onload = ok; sc.onerror = () => fail(new Error("Không tải được thư viện Excel."));
        document.head.appendChild(sc);
      });
      const wb = new window.ExcelJS.Workbook();
      const head = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E7C86" } };
      const style = ws => { ws.getRow(1).eachCell(c => { c.fill = head; c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.alignment = { vertical: "middle", horizontal: "center", wrapText: true }; }); ws.getRow(1).height = 30; ws.views = [{ state: "frozen", ySplit: 1 }]; };
      const isPrin = p.role === "principal";
      const mine = isPrin ? schools.filter(s => s.id === p.schoolId) : schools.filter(s => !isAdmin || !fProv.value || s.provinceId === fProv.value);
      const sel = curSchool();
      const roleNames = roles.filter(r => ["student", "teacher", "principal"].includes(r)).map(r => ROLE_LABEL[r]);

      const ws = wb.addWorksheet("Tài khoản");
      ws.columns = ACCOUNT_COLS.map((h, i) => ({ header: h, width: [6, 26, 30, 14, 10, 38, 24, 18][i] }));
      style(ws);
      const ex = [
        ["Nguyễn Văn An", `${sel?.code || "truong"}.hs001`, "Học sinh", "12A1"],
        ["Lê Thị Hoa", `${sel?.code || "truong"}.hs002`, "Học sinh", "12A1"],
        ["Trần Thị Bình", "binh.tt@truong.edu.vn", "Giáo viên", "12A1"]
      ];
      ex.forEach((r, i) => ws.addRow([i + 1, ...r, sel ? sel.name : (mine[0]?.name || ""), sel ? provinceName(sel.provinceId) : (mine[0] ? provinceName(mine[0].provinceId) : ""), ""]));
      for (let r = 2; r <= 1001; r++) {
        ws.getCell(`D${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"${roleNames.join(",")}"`], showInputMessage: true, promptTitle: "Vai trò", prompt: roleNames.join(", ") };
        ws.getCell(`F${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`'Danh sách trường'!$A$2:$A$${Math.max(2, mine.length + 1)}`], showErrorMessage: false, showInputMessage: true, promptTitle: "Trường", prompt: isAdmin || isProv ? "Chọn trong danh sách, hoặc ghi tên trường mới (hệ thống tạo trường, hạn mức 200)." : "Trường của thầy/cô." };
        ws.getCell(`G${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`'Danh sách trường'!$E$2:$E$${PROVINCES.length + 1}`], showErrorMessage: false };
        ["B", "C", "E", "H"].forEach(c => { ws.getCell(`${c}${r}`).numFmt = "@"; });
      }

      const ds = wb.addWorksheet("Danh sách trường");
      ds.columns = [{ header: "Trường", width: 44 }, { header: "Mã", width: 12 }, { header: "Tỉnh/thành phố", width: 26 }, { header: "Còn suất", width: 10 }, { header: "Tỉnh/thành phố (34 đơn vị)", width: 28 }];
      style(ds);
      mine.forEach((s, i) => { const row = ds.getRow(i + 2); row.getCell(1).value = s.name; row.getCell(2).value = s.code || ""; row.getCell(3).value = provinceName(s.provinceId); row.getCell(4).value = (s.quota ?? 200) - (s.used || 0); });
      PROVINCES.forEach((x, i) => { ds.getRow(i + 2).getCell(5).value = x.name; });

      const hd = wb.addWorksheet("Hướng dẫn");
      hd.getColumn(1).width = 110;
      [
        ["MẪU NHẬP TÀI KHOẢN HÀNG LOẠT – dayhocso.vn", true],
        ["Điền mỗi tài khoản một dòng ở trang “Tài khoản” (xóa 3 dòng ví dụ), lưu tệp rồi tải lên ở Quản lý → Tài khoản → Nhập hàng loạt.", false],
        ["Họ và tên: bắt buộc.", false],
        ["Tên đăng nhập / Email: học sinh dùng tên đăng nhập chữ thường không dấu (ví dụ thpta.hs001) hoặc email; giáo viên, hiệu trưởng dùng email. Tài khoản email đăng nhập được cả bằng Google. Học sinh dùng email thì ghi rõ Vai trò là Học sinh.", false],
        [`Vai trò: ${roleNames.join(", ")}. Lớp: bắt buộc với học sinh, giáo viên (ví dụ 12A1).`, false],
        [isPrin ? "Trường: mọi tài khoản thuộc trường của thầy/cô, cột Trường có thể để trống." : `Trường: chọn trong danh sách (trang “Danh sách trường”). Để trống thì tài khoản vào trường đang chọn ở đầu trang Tài khoản.${isAdmin || isProv ? " Ghi tên trường chưa có thì hệ thống tạo trường mới, hạn mức 200 tài khoản." : ""}`, false],
        [isAdmin ? "Tỉnh/thành phố: cần khi tạo trường mới hoặc khi có hai trường trùng tên ở hai tỉnh." : "Tỉnh/thành phố: có thể để trống.", false],
        [`Mật khẩu: không bắt buộc; để trống là ${DEFAULT_PASSWORD}. Mọi người phải đổi mật khẩu ở lần đăng nhập đầu.`, false],
        ["Mỗi trường có hạn mức tài khoản (xem cột Còn suất); vượt hạn mức thì hệ thống không tạo, cần cấp trên tăng hạn mức.", false]
      ].forEach(([t, b], i) => { const c = hd.getCell(`A${i + 1}`); c.value = t; c.alignment = { wrapText: true, vertical: "top" }; if (b) c.font = { bold: true, size: 14, color: { argb: "FF0E7C86" } }; });
      wb.views = [{ activeTab: 0 }];

      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `Mau nhap tai khoan dayhocso${sel?.code ? " " + sel.code : ""}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (ex) { toast(ex.message, 5000); }
    btn.disabled = false;
  }
  fillFormSchools();
  load();
}
