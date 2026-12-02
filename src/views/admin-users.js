import { db, collection, getDocs, createAccount } from "../firebase.js";
import { esc, toast, downloadCSV, randomPassword } from "../util.js";

const ROLE_IN = { hoc_sinh: "student", "học sinh": "student", hs: "student", student: "student",
  giao_vien: "teacher", "giáo viên": "teacher", gv: "teacher", teacher: "teacher", quan_tri: "admin", admin: "admin" };
const ROLE_OUT = { student: "Học sinh", teacher: "Giáo viên", admin: "Quản trị" };
const HEADERS = ["ten_dang_nhap", "ho_ten", "vai_tro", "lop", "mat_khau"];

export async function render(el) {
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản lý</div><h1>Cấp tài khoản</h1>
      <p class="muted">Tạo tài khoản hàng loạt từ tệp Excel/CSV hoặc tạo từng tài khoản. Lần đăng nhập đầu, người dùng phải đổi mật khẩu.</p></div></div>
    <div class="grid two">
      <div class="card">
        <h3>Nhập từ tệp Excel / CSV</h3>
        <p class="small muted">Các cột: <code>ten_dang_nhap</code>, <code>ho_ten</code>, <code>vai_tro</code> (hoc_sinh / giao_vien / quan_tri), <code>lop</code>, <code>mat_khau</code> (để trống để hệ thống tự sinh).</p>
        <div class="row" style="margin-bottom:12px"><button class="btn small ghost" id="tpl">Tải tệp mẫu</button></div>
        <input type="file" id="file" accept=".xlsx,.xls,.csv">
        <div id="preview" style="margin-top:12px"></div>
      </div>
      <form class="card" id="one">
        <h3>Tạo một tài khoản</h3>
        <div class="grid two">
          <div class="field"><label>Tên đăng nhập</label><input name="username" required placeholder="thpta.hs001"></div>
          <div class="field"><label>Họ và tên</label><input name="name" required></div>
          <div class="field"><label>Vai trò</label><select name="role"><option value="student">Học sinh</option><option value="teacher">Giáo viên</option><option value="admin">Quản trị</option></select></div>
          <div class="field"><label>Lớp</label><input name="className" placeholder="12A1"></div>
        </div>
        <div class="field"><label>Mật khẩu tạm (để trống để tự sinh)</label><input name="password" minlength="6"></div>
        <p class="error" id="oneErr"></p>
        <button class="btn">Tạo tài khoản</button>
      </form>
    </div>
    <div class="card" style="margin-top:18px"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Danh sách tài khoản</h3><span class="small muted" id="cnt"></span></div>
      <div class="table-wrap"><table><thead><tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th><th>Lớp</th><th>Trạng thái</th></tr></thead><tbody id="list"><tr><td colspan="5" class="muted">Đang tải…</td></tr></tbody></table></div>
      <p class="small muted" style="margin-top:10px">Đặt lại mật khẩu cho người khác cần chức năng chạy trên máy chủ (Cloud Functions) – sẽ bổ sung ở bước sau.</p></div>`;

  el.querySelector("#tpl").onclick = () => downloadCSV("mau-tai-khoan-dayhocso.csv", [HEADERS,
    ["thpta.hs001", "Nguyễn Văn An", "hoc_sinh", "12A1", ""],
    ["thpta.gv01", "Trần Thị Bình", "giao_vien", "12A1", ""]]);

  el.querySelector("#one").onsubmit = async e => {
    e.preventDefault();
    const f = e.target, err = el.querySelector("#oneErr");
    err.textContent = "";
    const row = { username: f.username.value.trim().toLowerCase(), name: f.name.value.trim(), role: f.role.value, className: f.className.value.trim(), password: f.password.value || randomPassword() };
    const v = validate(row);
    if (v) { err.textContent = v; return; }
    try {
      await createAccount(row);
      downloadCSV(`tai-khoan-${row.username}.csv`, [["ten_dang_nhap", "ho_ten", "lop", "mat_khau_tam"], [row.username, row.name, row.className, row.password]]);
      toast(`Đã tạo ${row.username}. Mật khẩu tạm đã được tải về.`);
      f.reset();
      loadList(el);
    } catch (ex) { err.textContent = msg(ex); }
  };

  el.querySelector("#file").onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    const rows = await parseFile(file);
    showPreview(el, rows);
  };

  loadList(el);
}

function validate(r) {
  if (!/^[a-z0-9._-]{3,40}$/.test(r.username)) return `Tên đăng nhập "${r.username}" chỉ gồm chữ thường không dấu, số, dấu chấm, gạch (3–40 ký tự).`;
  if (!r.name) return "Thiếu họ tên.";
  if (!["student", "teacher", "admin"].includes(r.role)) return "Vai trò không hợp lệ.";
  if (String(r.password).length < 6) return "Mật khẩu tạm cần ít nhất 6 ký tự.";
  return "";
}

function msg(ex) {
  if (ex.code === "auth/email-already-in-use") return "Tên đăng nhập đã tồn tại.";
  if (ex.code === "auth/weak-password") return "Mật khẩu quá yếu.";
  return ex.message;
}

async function parseFile(file) {
  const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
  const wb = XLSX.read(await file.arrayBuffer());
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json(sheet, { defval: "" });
  return raw.map(r => {
    const get = k => String(r[k] ?? r[k.toUpperCase()] ?? "").trim();
    return {
      username: get("ten_dang_nhap").toLowerCase(),
      name: get("ho_ten"),
      role: ROLE_IN[get("vai_tro").toLowerCase()] || "student",
      className: get("lop"),
      password: get("mat_khau") || randomPassword()
    };
  }).filter(r => r.username || r.name);
}

function showPreview(el, rows) {
  const box = el.querySelector("#preview");
  const seen = new Set();
  rows.forEach(r => {
    r.error = validate(r) || (seen.has(r.username) ? "Trùng tên đăng nhập trong tệp." : "");
    seen.add(r.username);
  });
  const ok = rows.filter(r => !r.error);
  box.innerHTML = `
    <p><b>${rows.length}</b> dòng, <b>${ok.length}</b> hợp lệ.</p>
    <div class="table-wrap" style="max-height:260px;overflow:auto"><table><thead><tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th><th>Lớp</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.username)}</td><td>${esc(r.name)}</td><td>${ROLE_OUT[r.role]}</td><td>${esc(r.className)}</td><td>${r.error ? `<span class="pill bad">${esc(r.error)}</span>` : ""}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="row" style="margin-top:12px"><button class="btn" id="go" ${ok.length ? "" : "disabled"}>Tạo ${ok.length} tài khoản</button><span id="prog" class="small muted"></span></div>`;
  box.querySelector("#go").onclick = async () => {
    const btn = box.querySelector("#go"), prog = box.querySelector("#prog");
    btn.disabled = true;
    const out = [["ten_dang_nhap", "ho_ten", "vai_tro", "lop", "mat_khau_tam", "ket_qua"]];
    let i = 0, good = 0;
    for (const r of ok) {
      i++;
      prog.textContent = `Đang tạo ${i}/${ok.length}…`;
      try { await createAccount(r); good++; out.push([r.username, r.name, ROLE_OUT[r.role], r.className, r.password, "Đã tạo"]); }
      catch (ex) { out.push([r.username, r.name, ROLE_OUT[r.role], r.className, "", "Lỗi: " + msg(ex)]); }
    }
    prog.textContent = `Xong: tạo được ${good}/${ok.length} tài khoản. Tệp danh sách mật khẩu tạm đã được tải về.`;
    downloadCSV("danh-sach-tai-khoan-moi.csv", out);
    loadList(el);
  };
}

async function loadList(el) {
  const snap = await getDocs(collection(db, "users"));
  const users = snap.docs.map(d => d.data()).sort((a, b) => (a.className || "").localeCompare(b.className || "") || (a.username || "").localeCompare(b.username || ""));
  el.querySelector("#cnt").textContent = `${users.length} tài khoản`;
  el.querySelector("#list").innerHTML = users.map(u => `<tr><td>${esc(u.username)}</td><td>${esc(u.name)}</td><td>${ROLE_OUT[u.role] || u.role}</td><td>${esc(u.className)}</td>
    <td>${u.mustChangePassword ? '<span class="pill grey">Chưa đổi mật khẩu</span>' : '<span class="pill good">Đang dùng</span>'}</td></tr>`).join("");
}
