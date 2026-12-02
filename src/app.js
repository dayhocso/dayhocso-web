import { auth, onAuthStateChanged, getProfile, logout, bootstrapOwner, OWNER_EMAIL } from "./firebase.js";
import { esc, toast } from "./util.js";

const root = document.getElementById("app");
export const ctx = { user: null, profile: null };

const ROLE_LABEL = { admin: "Quản trị", teacher: "Giáo viên", student: "Học sinh" };

// Bảng định tuyến: mẫu đường dẫn → mô-đun giao diện.
const routes = [
  { re: /^\/$/, mod: "./views/home.js" },
  { re: /^\/hoc$/, mod: "./views/learn.js", nav: "hoc" },
  { re: /^\/hoc\/([\w-]+)$/, mod: "./views/subject.js", nav: "hoc" },
  { re: /^\/bai\/([\w-]+)$/, mod: "./views/player.js", nav: "hoc", bare: false },
  { re: /^\/thi$/, mod: "./views/test-hub.js", nav: "thi" },
  { re: /^\/tu-danh-gia\/([\w-]+)$/, mod: "./views/practice.js", nav: "thi" },
  { re: /^\/thi-thu\/([\w-]+)$/, mod: "./views/mock.js", nav: "thi" },
  { re: /^\/ket-qua\/([\w-]+)$/, mod: "./views/result.js", nav: "thi" },
  { re: /^\/ho-so$/, mod: "./views/profile.js", nav: "ho-so" },
  { re: /^\/doi-mat-khau$/, mod: "./views/password.js", nav: "" },
  { re: /^\/quan-tri\/tai-khoan$/, mod: "./views/admin-users.js", nav: "tai-khoan", roles: ["admin"] },
  { re: /^\/bao-cao$/, mod: "./views/report.js", nav: "bao-cao", roles: ["admin", "teacher"] },
  { re: /^\/cham-van$/, mod: "./views/essay-grading.js", nav: "cham-van", roles: ["admin", "teacher"] }
];

function path() { return (location.hash.replace(/^#/, "").split("?")[0] || "/").replace(/\/+$/, "") || "/"; }
export function hashParams() { return new URLSearchParams(location.hash.split("?")[1] || ""); }
export function go(p) { location.hash = "#" + p; }

function shell(nav) {
  const p = ctx.profile;
  const staff = p.role === "admin" || p.role === "teacher";
  const link = (href, key, text, cls = "") => `<a href="#${href}" class="${cls} ${nav === key ? "active" : ""}">${text}</a>`;
  return `
  <div class="shell" id="shell">
    <div class="topbar"><button id="menuBtn" aria-label="Mở menu">☰</button><b>dayhocso</b></div>
    <aside class="sidebar">
      <a class="brand" href="#/"><img src="assets/img/logo.svg" alt=""><div><b>dayhocso</b><span>Ôn tập &amp; thi thử THPT</span></div></a>
      <nav class="nav">
        ${link("/", "home", "Trang chủ")}
        <div class="nav-group">Học</div>
        ${link("/hoc", "hoc", "Bài giảng SCORM ôn tập", "learn")}
        <div class="nav-group">Kiểm tra</div>
        ${link("/thi", "thi", "Thi thử / Tự đánh giá", "test")}
        ${link("/ho-so", "ho-so", "Hồ sơ năng lực", "test")}
        ${staff ? `<div class="nav-group">Quản lý</div>
          ${link("/bao-cao", "bao-cao", "Báo cáo lớp")}
          ${link("/cham-van", "cham-van", "Chấm bài Ngữ văn")}` : ""}
        ${p.role === "admin" ? link("/quan-tri/tai-khoan", "tai-khoan", "Cấp tài khoản") : ""}
      </nav>
      <div class="who">
        <b>${esc(p.name)}</b>
        <span class="small">${ROLE_LABEL[p.role] || ""}${p.className ? " · " + esc(p.className) : ""}</span>
        <div class="row" style="margin-top:8px">
          <a class="btn small light" href="#/doi-mat-khau">Đổi mật khẩu</a>
          <button class="btn small light" id="logoutBtn">Đăng xuất</button>
        </div>
      </div>
    </aside>
    <main class="main" id="view"></main>
  </div>`;
}

async function render() {
  if (!ctx.user) {
    const m = await import("./views/login.js");
    return m.render(root);
  }
  let p = path();
  if (ctx.profile.mustChangePassword && p !== "/doi-mat-khau") { go("/doi-mat-khau"); return; }
  const route = routes.find(r => r.re.test(p)) || routes[0];
  if (route.roles && !route.roles.includes(ctx.profile.role)) { go("/"); return; }
  const params = p.match(route.re).slice(1);
  root.innerHTML = shell(route.nav || "home");
  document.getElementById("logoutBtn").onclick = () => logout();
  const shellEl = document.getElementById("shell");
  document.getElementById("menuBtn").onclick = () => shellEl.classList.toggle("open");
  shellEl.querySelectorAll(".nav a").forEach(a => a.addEventListener("click", () => shellEl.classList.remove("open")));
  const view = document.getElementById("view");
  try {
    const m = await import(route.mod);
    await m.render(view, ctx, ...params);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card"><h2>Không mở được trang</h2><p class="muted">${esc(e.message)}</p></div>`;
  }
  window.scrollTo(0, 0);
}

// Trang có thể chặn rời đi khi đang làm bài.
export const guard = { message: null };
window.addEventListener("hashchange", e => {
  if (guard.message && !confirm(guard.message)) {
    history.replaceState(null, "", e.oldURL);
    return;
  }
  guard.message = null;
  render();
});

onAuthStateChanged(auth, async user => {
  ctx.user = user;
  ctx.profile = null;
  if (user) {
    let profile = await getProfile(user.uid).catch(() => null);
    if (!profile && user.email === OWNER_EMAIL) {
      await bootstrapOwner(user);
      profile = await getProfile(user.uid);
    }
    if (!profile) {
      toast("Tài khoản chưa được cấp quyền trên dayhocso. Liên hệ quản trị viên.", 5000);
      await logout();
      return;
    }
    ctx.profile = profile;
  }
  render();
});
