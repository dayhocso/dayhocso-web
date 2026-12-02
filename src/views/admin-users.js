import { db, collection, getDocs, query, where, doc, updateDoc, call } from "../firebase.js";
import { PROVINCES, provinceName, ROLE_LABEL, CAN_CREATE, DEFAULT_PASSWORD } from "../provinces.js";
import { esc, toast, downloadCSV } from "../util.js";

const ROLE_IN = { hoc_sinh: "student", "học sinh": "student", hs: "student", student: "student",
  giao_vien: "teacher", "giáo viên": "teacher", gv: "teacher", teacher: "teacher",
  hieu_truong: "principal", "hiệu trưởng": "principal", principal: "principal" };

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

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản lý</div><h1>Tài khoản</h1>
      <p class="muted">${isTeacher ? `Học sinh lớp ${esc(p.className)}: đặt lại mật khẩu khi các em quên.` : "Cấp tài khoản theo đơn vị. Mỗi tài khoản có Tỉnh/thành phố, Trường, Lớp; cán bộ quản lý đăng nhập bằng email."}</p></div></div>
    <div class="card" style="margin-bottom:16px"><div class="row">
      ${isAdmin ? `<div><label class="small">Tỉnh/thành phố</label><select id="fProv" style="width:auto"><option value="">— Chọn —</option>${PROVINCES.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></div>` : ""}
      <div><label class="small">Trường</label><select id="fSchool" style="width:auto;min-width:240px"></select></div>
      <div><label class="small">Lớp</label><select id="fClass" style="width:auto"><option value="">Tất cả</option></select></div>
      <div id="quota" class="small muted" style="margin-left:auto"></div>
    </div></div>
    ${roles.length ? `<div class="grid two" style="margin-bottom:16px">
      <form class="card" id="one"><h3>Tạo một tài khoản</h3>
        <div class="grid two">
          <div class="field"><label>Vai trò</label><select name="role">${roles.map(r => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join("")}</select></div>
          <div class="field"><label id="uLabel">Tên đăng nhập</label><input name="username" required></div>
          <div class="field"><label>Họ và tên</label><input name="name" required></div>
          <div class="field" id="classField"><label>Lớp</label><input name="className" placeholder="12A1"></div>
        </div>
        <p class="small muted" id="scopeNote"></p>
        <p class="small muted">Mật khẩu mặc định: <b>${DEFAULT_PASSWORD}</b> — phải đổi ở lần đăng nhập đầu. Tài khoản email đăng nhập được cả bằng Google.</p>
        <p class="error" id="oneErr"></p>
        <button class="btn">Tạo tài khoản</button>
      </form>
      <div class="card"><h3>Nhập hàng loạt từ Excel/CSV</h3>
        <p class="small muted">Tài khoản được tạo vào <b>trường đang chọn</b> ở trên. Cột: <code>ten_dang_nhap</code> (học sinh) hoặc email (giáo viên), <code>ho_ten</code>, <code>vai_tro</code> (hoc_sinh / giao_vien${isAdmin || isProv ? " / hieu_truong" : ""}), <code>lop</code>; cột <code>mat_khau</code> không bắt buộc (bỏ trống = <b>${DEFAULT_PASSWORD}</b>).</p>
        <div class="row" style="margin-bottom:10px"><button class="btn small ghost" id="tpl">Tải tệp mẫu</button></div>
        <input type="file" id="file" accept=".xlsx,.xls,.csv"><div id="preview" style="margin-top:12px"></div>
      </div></div>` : ""}
    <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Danh sách</h3><span class="small muted" id="cnt"></span></div>
      <div class="table-wrap"><table><thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Lớp</th><th>Trạng thái</th><th></th></tr></thead><tbody id="list"></tbody></table></div></div>`;

  const fProv = el.querySelector("#fProv"), fSchool = el.querySelector("#fSchool"), fClass = el.querySelector("#fClass");
  const curSchool = () => schools.find(s => s.id === fSchool.value);
  const provOf = () => isAdmin ? (fProv.value || curSchool()?.provinceId || "") : p.provinceId;

  function fillSchools() {
    const prov = isAdmin ? fProv.value : p.provinceId;
    const list = schools.filter(s => !prov || s.provinceId === prov);
    fSchool.innerHTML = (isAdmin || isProv ? `<option value="">${isAdmin ? "— Cán bộ cấp Sở / chưa chọn trường —" : "— Cán bộ cấp Sở —"}</option>` : "")
      + list.map(s => `<option value="${s.id}" ${s.id === p.schoolId ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  }
  if (fProv) fProv.onchange = () => { fillSchools(); load(); };
  fSchool.onchange = load; fClass.onchange = draw;
  fillSchools();

  let users = [];
  async function load() {
    const s = curSchool();
    el.querySelector("#quota").innerHTML = s ? `Hạn mức trường: <b>${s.used || 0}/${s.quota ?? 200}</b>` : (provOf() ? esc(provinceName(provOf())) : "");
    let q = null;
    if (s) {
      q = isProv ? query(collection(db, "users"), where("provinceId", "==", p.provinceId), where("schoolId", "==", s.id))
        : query(collection(db, "users"), where("schoolId", "==", s.id));
    } else if (provOf() && (isAdmin || isProv)) {
      q = query(collection(db, "users"), where("provinceId", "==", provOf()), where("role", "==", "province"));
    } else if (isAdmin) {
      q = query(collection(db, "users"), where("role", "in", ["admin", "province"]));
    }
    users = q ? (await getDocs(q)).docs.map(d => ({ uid: d.id, ...d.data() })) : [];
    if (isTeacher) users = users.filter(u => u.role === "student" && u.className === p.className);
    const classes = [...new Set(users.map(u => u.className).filter(Boolean))].sort();
    fClass.innerHTML = `<option value="">Tất cả</option>` + classes.map(c => `<option ${isTeacher && c === p.className ? "selected" : ""}>${esc(c)}</option>`).join("");
    updateScopeNote();
    draw();
  }

  function draw() {
    const c = fClass.value;
    const list = users.filter(u => !c || u.className === c)
      .sort((a, b) => (a.role === b.role ? 0 : a.role === "student" ? 1 : -1) || (a.className || "").localeCompare(b.className || "") || a.name.localeCompare(b.name, "vi"));
    el.querySelector("#cnt").textContent = `${list.length} tài khoản`;
    const canToggleExam = isAdmin || p.role === "principal";
    el.querySelector("#list").innerHTML = list.map(u => {
      const mine = u.uid === ctx.user.uid;
      return `<tr><td><b>${esc(u.name)}</b><div class="small muted">${esc(u.username)}</div></td>
      <td>${ROLE_LABEL[u.role] || u.role}${u.role === "teacher" && u.canCreateExam ? ' <span class="pill accent">Tạo kì thi</span>' : ""}</td>
      <td>${esc(u.className)}</td>
      <td>${u.disabled ? '<span class="pill bad">Đã khóa</span>' : u.mustChangePassword ? '<span class="pill grey">Chưa đổi mật khẩu</span>' : '<span class="pill good">Đang dùng</span>'}</td>
      <td><div class="row" style="gap:6px">${mine ? "" : `
        <button class="btn small ghost" data-act="reset" data-u="${u.uid}">Đặt lại mật khẩu</button>
        ${isTeacher ? "" : `<button class="btn small ghost" data-act="${u.disabled ? "unlock" : "lock"}" data-u="${u.uid}">${u.disabled ? "Mở khóa" : "Khóa"}</button>`}
        ${canToggleExam && u.role === "teacher" ? `<button class="btn small ghost" data-act="exam" data-u="${u.uid}">${u.canCreateExam ? "Bỏ quyền tạo kì thi" : "Cho tạo kì thi"}</button>` : ""}
        ${isTeacher ? "" : `<button class="btn small ghost" data-act="delete" data-u="${u.uid}" style="color:var(--bad)">Xóa</button>`}`}</div></td></tr>`;
    }).join("") || `<tr><td colspan="5" class="muted">${curSchool() || provOf() ? "Chưa có tài khoản." : "Chọn tỉnh/thành và trường để xem."}</td></tr>`;
    el.querySelectorAll("[data-act]").forEach(b => b.onclick = () => act(b.dataset.act, users.find(u => u.uid === b.dataset.u)));
  }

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
      } else if (a === "exam") {
        await updateDoc(doc(db, "users", u.uid), { canCreateExam: !u.canCreateExam });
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
    el.querySelector("#uLabel").textContent = staff ? "Email" : "Tên đăng nhập";
    const s = curSchool();
    f.username.placeholder = staff ? "ten@truong.edu.vn" : `${s?.code || "truong"}.hs001`;
    el.querySelector("#classField").style.display = ["teacher", "student"].includes(r) ? "" : "none";
    el.querySelector("#scopeNote").textContent = r === "province"
      ? `Thuộc: ${provinceName(provOf()) || "chưa chọn tỉnh/thành"}`
      : `Thuộc: ${s ? s.name : "chưa chọn trường"} · ${provinceName(s?.provinceId || provOf())}`;
  }

  const one = el.querySelector("#one");
  if (one) {
    one.role.onchange = updateScopeNote;
    one.onsubmit = async e => {
      e.preventDefault();
      const err = el.querySelector("#oneErr"); err.textContent = "";
      const r = one.role.value, s = curSchool();
      if (r !== "province" && r !== "admin" && !s) { err.textContent = "Chọn trường trước."; return; }
      if (r === "province" && !provOf()) { err.textContent = "Chọn tỉnh/thành phố trước."; return; }
      const user = { role: r, username: one.username.value.trim().toLowerCase(), name: one.name.value.trim(),
        className: r === "principal" ? "Ban giám hiệu" : r === "province" ? "Sở GD&ĐT" : one.className.value.trim(),
        provinceId: r === "admin" ? "" : (s?.provinceId || provOf()), schoolId: ["province", "admin"].includes(r) ? "" : s.id,
        password: DEFAULT_PASSWORD };
      try {
        const { results } = await call("createUsers", { users: [user] });
        const x = results[0];
        if (!x.ok) { err.textContent = x.error; return; }
        toast(`Đã tạo ${x.username}. Mật khẩu mặc định: ${DEFAULT_PASSWORD} (đổi ở lần đăng nhập đầu).`, 6000);
        one.reset(); updateScopeNote();
        await reloadSchools(); load();
      } catch (ex) { err.textContent = ex.message; }
    };
    el.querySelector("#tpl").onclick = () => downloadCSV("mau-tai-khoan-dayhocso.csv", [["ten_dang_nhap", "ho_ten", "vai_tro", "lop"],
      [`${curSchool()?.code || "truong"}.hs001`, "Nguyễn Văn An", "hoc_sinh", "12A1"], ["giaovien@truong.edu.vn", "Trần Thị Bình", "giao_vien", "12A1"]]);
    el.querySelector("#file").onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      const s = curSchool();
      const box = el.querySelector("#preview");
      if (!s) { box.innerHTML = `<p class="error">Chọn trường trước khi nhập tệp.</p>`; return; }
      const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
      const wb = XLSX.read(await file.arrayBuffer());
      const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
      const rows = raw.map(r => ({
        username: String(r.ten_dang_nhap || r.email || "").trim().toLowerCase(), name: String(r.ho_ten || "").trim(),
        role: ROLE_IN[String(r.vai_tro || "").trim().toLowerCase()] || "student", className: String(r.lop || "").trim(),
        provinceId: s.provinceId, schoolId: s.id,
        password: String(r.mat_khau || "").trim() || DEFAULT_PASSWORD
      })).filter(r => r.username || r.name).filter(r => roles.includes(r.role));
      const room = (s.quota ?? 200) - (s.used || 0);
      box.innerHTML = `<p><b>${rows.length}</b> dòng hợp lệ về vai trò. Trường còn <b>${room}</b> suất.</p>
        ${rows.length > room ? `<p class="error">Vượt hạn mức trường; liên hệ cấp trên để tăng hạn mức.</p>` : ""}
        <button class="btn" id="go" ${rows.length && rows.length <= room ? "" : "disabled"}>Tạo ${rows.length} tài khoản</button> <span class="small muted" id="prog"></span>`;
      box.querySelector("#go").onclick = async () => {
        const btn = box.querySelector("#go"), prog = box.querySelector("#prog");
        btn.disabled = true;
        const out = [["tai_khoan", "ho_ten", "vai_tro", "lop", "mat_khau_tam", "ket_qua"]];
        for (let i = 0; i < rows.length; i += 100) {
          prog.textContent = `Đang tạo ${Math.min(i + 100, rows.length)}/${rows.length}…`;
          try {
            const { results } = await call("createUsers", { users: rows.slice(i, i + 100) });
            results.forEach(x => out.push([x.username, x.name, ROLE_LABEL[x.role] || "", x.className || "", x.password || "", x.ok ? "Đã tạo" : "Lỗi: " + x.error]));
          } catch (ex) { out.push(["", "", "", "", "", "Lỗi: " + ex.message]); }
        }
        const good = out.filter(r => r[5] === "Đã tạo").length;
        prog.textContent = `Xong: tạo được ${good}/${rows.length}. Mật khẩu mặc định ${DEFAULT_PASSWORD} (trừ dòng có cột mat_khau riêng); mỗi người phải đổi ở lần đăng nhập đầu. Kết quả đã được tải về.`;
        downloadCSV(`tai-khoan-moi-${s.code || "truong"}.csv`, out);
        await reloadSchools(); load();
      };
    };
  }
  load();
}
