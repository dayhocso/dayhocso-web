import { auth, onAuthStateChanged, getProfile, logout, bootstrapOwner, OWNER_EMAIL, signedInWithGoogle, db, doc, updateDoc, updatePassword, call } from "./firebase.js";
import { esc, toast, randomPassword } from "./util.js";
import { ROLE_LABEL } from "./provinces.js";
import { bankPerm } from "./question-rules.js";
import { extraQuestions } from "./data.js";
import { getCourseGroups, visibleCourses, LEGACY_GROUP, getCourse, resetCourses } from "./courses.js";

// Ngân hàng câu hỏi gồm tệp data/questions/ và các câu bổ sung đã duyệt trên Firestore.
// Ngân hàng câu hỏi chỉ đọc qua máy chủ (đã gộp câu bổ sung đã duyệt); người không có quyền bị từ chối.
extraQuestions.remote = mon => call("getBank", { subject: mon }).then(r => r.items || []);

const root = document.getElementById("app");
// Phiên bản giao diện. Mỗi lần cập nhật mã, tăng số này để trình duyệt tải các trang con mới,
// không trộn với bản cũ còn trong bộ nhớ đệm (GitHub Pages giữ tệp 10 phút).
export const VERSION = "20261211-1";
const V = "?v=" + VERSION;
export const ctx = { user: null, profile: null, navGroups: [] };

// Nhóm khóa học hiện trên thanh điều hướng: Quản trị thấy mọi nhóm, người khác chỉ nhóm có khóa được cấp.
async function loadNavGroups() {
  try {
    const [groups, courses] = await Promise.all([getCourseGroups(), visibleCourses(ctx.profile)]);
    ctx.navGroups = ctx.profile.role === "admin" ? groups : groups.filter(g => courses.some(c => c.groupId === g.id));
  } catch (e) { console.warn(e); ctx.navGroups = []; }
}
let lastGroup = "";


// Bảng định tuyến: mẫu đường dẫn → mô-đun giao diện.
const routes = [
  { re: /^\/$/, mod: "./views/home.js" },
  { re: /^\/hoc$/, mod: "./views/learn.js", nav: "hoc" },
  { re: /^\/hoc\/([\w-]+)$/, mod: "./views/subject.js", nav: "hoc" },
  { re: /^\/bai\/([\w-]+)$/, mod: "./views/player.js", nav: "hoc", bare: false },
  { re: /^\/quan-tri\/bai-hoc\/([\w-]+)$/, mod: "./views/lesson-edit.js", nav: "hoc", roles: ["admin"] },
  { re: /^\/quan-tri\/khoa-hoc$/, mod: "./views/courses-manage.js", nav: "khoa-hoc", roles: ["admin"] },
  { re: /^\/thi$/, mod: "./views/test-hub.js", nav: "thi" },
  { re: /^\/tu-danh-gia\/([\w-]+)$/, mod: "./views/practice.js", nav: "thi" },
  { re: /^\/thi-thu\/([\w-]+)$/, mod: "./views/mock.js", nav: "thi" },
  { re: /^\/ket-qua\/([\w-]+)$/, mod: "./views/result.js", nav: "thi" },
  { re: /^\/ho-so$/, mod: "./views/profile.js", nav: "ho-so" },
  { re: /^\/doi-mat-khau$/, mod: "./views/password.js", nav: "" },
  { re: /^\/kiem-tra-may$/, mod: "./views/device-test.js", nav: "kiem-tra-may" },
  { re: /^\/bao-cao-8709$/, mod: "./views/report-8709.js", nav: "bao-cao-8709", roles: ["admin", "province", "principal"] },
  { re: /^\/nhat-ky$/, mod: "./views/audit-log.js", nav: "nhat-ky", roles: ["admin", "province", "principal"] },
  { re: /^\/tham-gia-ki-thi$/, mod: "./views/exam-join.js", nav: "tham-gia", roles: ["student"] },
  { re: /^\/ki-thi$/, mod: "./views/exams-manage.js", nav: "ki-thi", roles: ["principal", "teacher"] },
  { re: /^\/coi-thi\/([\w-]+)$/, mod: "./views/exam-monitor.js", nav: "ki-thi", roles: ["admin", "principal", "teacher"] },
  { re: /^\/cham-thi\/([\w-]+)$/, mod: "./views/exam-essay-grade.js", nav: "ki-thi", roles: ["admin", "principal", "teacher"] },
  { re: /^\/quan-tri\/tai-khoan$/, mod: "./views/admin-users.js", nav: "tai-khoan", roles: ["admin", "province", "principal", "teacher"] },
  { re: /^\/don-vi$/, mod: "./views/orgs.js", nav: "don-vi", roles: ["admin", "province", "principal"] },
  { re: /^\/bao-cao$/, mod: "./views/report.js", nav: "bao-cao", roles: ["admin", "province", "principal", "teacher"] },
  // Ngân hàng câu hỏi (phân tích, cơ cấu, bổ sung câu hỏi): chỉ Quản trị hệ thống xem và sửa.
  { re: /^\/(?:ngan-hang|chat-luong)$/, mod: "./views/quality.js", nav: "ngan-hang", roles: ["admin", "province", "principal", "teacher"] },
  { re: /^\/(?:ngan-hang\/bo-sung|bo-sung-cau-hoi)$/, mod: "./views/question-add.js", nav: "ngan-hang", roles: ["admin", "province", "principal", "teacher"] },
  // Thi tự luận và chấm bài Ngữ văn nằm trong trang Thi thử / Tự đánh giá (thanh bên sáng mục "thi").
  { re: /^\/tu-luan$/, mod: "./views/essay-hub.js", nav: "thi" },
  { re: /^\/tu-luan\/de\/([\w-]+)$/, mod: "./views/essay-edit.js", nav: "thi", roles: ["admin", "principal", "teacher"] },
  { re: /^\/tu-luan\/lam\/([\w-]+)$/, mod: "./views/essay-take.js", nav: "thi", roles: ["student"] },
  { re: /^\/tu-luan\/cham\/([\w-]+)$/, mod: "./views/essay-mark.js", nav: "thi", roles: ["admin", "principal", "teacher"] },
  { re: /^\/tu-luan\/bai\/([\w-]+)$/, mod: "./views/essay-view.js", nav: "thi" },
  { re: /^\/cham-van$/, mod: "./views/essay-grading.js", nav: "thi", roles: ["admin", "principal", "teacher"] },
  { re: /^\/danh-gia-dinh-ki$/, mod: "./views/periodic.js", nav: "dinh-ki", roles: ["admin", "principal", "teacher"] }
];

function path() { return (location.hash.replace(/^#/, "").split("?")[0] || "/").replace(/\/+$/, "") || "/"; }
export function hashParams() { return new URLSearchParams(location.hash.split("?")[1] || ""); }
export function go(p) { location.hash = "#" + p; }

function shell(nav) {
  const p = ctx.profile;
  const r = p.role;
  const school = r === "principal" || r === "teacher";
  const link = (href, key, text, cls = "") => `<a href="#${href}" class="${cls} ${nav === key ? "active" : ""}">${text}</a>`;
  return `
  <div class="shell" id="shell">
    <div class="topbar"><button id="menuBtn" aria-label="Mở menu">☰</button><img src="assets/img/logo-mark.png" alt="dhs" class="top-logo"><b>dayhocso.vn</b></div>
    <button class="side-toggle" id="sideShow" title="Hiện thanh điều hướng" aria-label="Hiện thanh điều hướng">☰</button>
    <aside class="sidebar">
      <div class="brand-row">
        <a class="brand" href="#/" title="Trang chủ dayhocso.vn"><img src="assets/img/logo-mark.png" alt="dhs"><span>Dạy mọi nơi – Học mọi lúc</span></a>
        <button class="side-hide" id="sideHide" title="Ẩn thanh điều hướng" aria-label="Ẩn thanh điều hướng">«</button>
      </div>
      <nav class="nav">
        ${link("/", "home", "Trang chủ")}
        <div class="nav-sec learn"><div class="nav-group">ÔN LUYỆN</div>
        ${ctx.navGroups.map(g => link("/hoc?nhom=" + g.id, "hoc:" + g.id, esc(g.name), "learn")).join("")
          || `<span class="small muted" style="padding:4px 12px;display:block">Chưa được cấp khóa học</span>`}</div>
        <div class="nav-sec test"><div class="nav-group">KIỂM TRA – ĐÁNH GIÁ</div>
        ${link("/thi", "thi", "Thi thử / Tự đánh giá", "test")}
        ${r === "student" ? link("/tham-gia-ki-thi", "tham-gia", "Tham gia kì thi", "test") : ""}
        ${r === "student" ? link("/kiem-tra-may", "kiem-tra-may", "Kiểm tra máy trước khi thi", "test") : ""}
        ${school ? link("/ki-thi", "ki-thi", "Quản lý kì thi", "test") : ""}
        ${["admin", "principal", "teacher"].includes(r) ? link("/danh-gia-dinh-ki", "dinh-ki", "Đánh giá định kì", "test") : ""}
        ${link("/ho-so", "ho-so", "Hồ sơ năng lực", "test")}</div>
        ${r !== "student" ? `<div class="nav-sec admin"><div class="nav-group">QUẢN LÝ</div>
          ${["admin", "province", "principal"].includes(r) ? link("/don-vi", "don-vi", r === "principal" ? "Hạn mức các lớp" : "Đơn vị & hạn mức", "adm") : ""}
          ${link("/quan-tri/tai-khoan", "tai-khoan", "Tài khoản", "adm")}
          ${r === "admin" ? link("/quan-tri/khoa-hoc", "khoa-hoc", "Khóa học", "adm") : ""}
          ${link("/bao-cao", "bao-cao", "Báo cáo", "adm")}
          ${["admin", "province", "principal"].includes(r) ? link("/bao-cao-8709", "bao-cao-8709", "Báo cáo thi trên máy tính", "adm") : ""}
          ${["admin", "province", "principal"].includes(r) ? link("/nhat-ky", "nhat-ky", "Nhật ký hệ thống", "adm") : ""}
          ${bankPerm(p).any ? link(bankPerm(p).admin || p.bankRole === "reviewer" ? "/ngan-hang" : "/ngan-hang/bo-sung", "ngan-hang", "Ngân hàng câu hỏi", "adm") : ""}</div>` : ""}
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
    const m = await import("./views/login.js" + V);
    return m.render(root);
  }
  let p = path();
  if (ctx.profile.mustChangePassword && p !== "/doi-mat-khau") { go("/doi-mat-khau"); return; }
  const route = routes.find(r => r.re.test(p)) || routes[0];
  if (route.roles && !route.roles.includes(ctx.profile.role)) { go("/"); return; }
  const params = p.match(route.re).slice(1);
  let navKey = route.nav || "home";
  if (route.nav === "hoc") {
    // Nhóm đang xem: theo tham số ?nhom (đường dẫn cũ on-tap, lop-10… thuộc THPT), theo khóa của trang môn,
    // còn trang bài học, soạn bài giữ nhóm vừa xem.
    let g = "";
    if (p === "/hoc") { const n = hashParams().get("nhom"); g = LEGACY_GROUP(n) || n || ""; }
    else if (/^\/hoc\//.test(p)) g = (await getCourse(params[0]).catch(() => null))?.groupId || "";
    g = g || lastGroup || ctx.navGroups[0]?.id || "";
    if (p === "/hoc" && !ctx.navGroups.some(x => x.id === g)) g = ctx.navGroups[0]?.id || "";
    lastGroup = g;
    navKey = "hoc:" + g;
  }
  root.innerHTML = shell(navKey);
  document.getElementById("logoutBtn").onclick = async () => { await call("logEvent", { type: "logout" }).catch(() => null); try { sessionStorage.removeItem("dhs-login"); } catch (e) { /* bỏ qua */ } logout(); };
  const shellEl = document.getElementById("shell");
  document.getElementById("menuBtn").onclick = () => shellEl.classList.toggle("open");
  // Ẩn/hiện thanh điều hướng trên máy tính; ghi nhớ lựa chọn trong trình duyệt.
  const setCollapsed = v => {
    shellEl.classList.toggle("collapsed", v);
    try { localStorage.setItem("dhs.sidebar", v ? "hidden" : "shown"); } catch (e) { /* trình duyệt chặn lưu */ }
  };
  let saved = null;
  try { saved = localStorage.getItem("dhs.sidebar"); } catch (e) { /* bỏ qua */ }
  shellEl.classList.toggle("collapsed", saved === "hidden");
  document.getElementById("sideHide").onclick = () => setCollapsed(true);
  document.getElementById("sideShow").onclick = () => setCollapsed(false);
  shellEl.querySelectorAll(".nav a").forEach(a => a.addEventListener("click", () => shellEl.classList.remove("open")));
  const view = document.getElementById("view");
  try {
    const m = await import(route.mod + V);
    await m.render(view, ctx, ...params);
  } catch (e) {
    console.error(e);
    const stale = /dynamically imported module|Importing a module script failed|error loading dynamically|does not provide an export named/i.test(e.message);
    view.innerHTML = `<div class="card"><h2>Không mở được trang</h2>
      <p class="muted">${stale ? "Hệ thống vừa được cập nhật, trình duyệt còn giữ bản cũ. Bấm “Tải lại” để dùng bản mới." : esc(e.message)}</p>
      ${stale ? `<button class="btn" id="hardReload">Tải lại</button>` : ""}</div>`;
    const hr = document.getElementById("hardReload");
    if (hr) hr.onclick = async () => {
      // Bỏ các tệp mã đã lưu đệm rồi tải lại trang.
      try { await Promise.all(performance.getEntriesByType("resource").map(x => x.name).filter(u => u.includes("/src/")).map(u => fetch(u, { cache: "reload" }))); } catch (er) { /* bỏ qua */ }
      location.reload();
    };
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
      const google = signedInWithGoogle(user);
      toast(google
        ? `Email Google ${user.email} chưa được cấp tài khoản trên dayhocso. Liên hệ nhà trường hoặc quản trị viên.`
        : "Tài khoản chưa được cấp quyền trên dayhocso. Liên hệ quản trị viên.", 7000);
      // Tài khoản Google vừa tự sinh khi đăng nhập (chưa được cấp) thì xóa đi, không để tồn đọng.
      const fresh = user.metadata.creationTime && user.metadata.creationTime === user.metadata.lastSignInTime;
      if (google && fresh && user.providerData.length === 1) { try { await user.delete(); } catch (e) { /* bỏ qua */ } }
      await logout();
      return;
    }
    // Đăng nhập bằng Google thì không cần đổi mật khẩu tạm; thay mật khẩu mặc định bằng chuỗi ngẫu nhiên
    // để không ai dùng được dayhocso@123 vào tài khoản này (quên thì nhờ quản trị đặt lại).
    if (profile.mustChangePassword && signedInWithGoogle(user)) {
      try {
        if (user.providerData.some(x => x.providerId === "password")) await updatePassword(user, randomPassword(24));
        await updateDoc(doc(db, "users", user.uid), { mustChangePassword: false });
        profile.mustChangePassword = false;
      } catch (e) { console.warn(e); }
    }
    ctx.profile = profile;
    // Nhật ký đăng nhập: mỗi phiên trình duyệt ghi một lần (máy chủ ghi giờ, IP, trình duyệt).
    try {
      if (sessionStorage.getItem("dhs-login") !== user.uid) {
        sessionStorage.setItem("dhs-login", user.uid);
        call("logEvent", { type: "login", data: { method: signedInWithGoogle(user) ? "google" : "password" } }).catch(() => null);
      }
    } catch (e) { /* bỏ qua */ }
    resetCourses();
    await loadNavGroups();
  }
  render();
});

// Quản trị vừa đổi nhóm/khóa học: tải lại danh sách và thanh điều hướng.
window.addEventListener("dhs:courses", async () => {
  if (!ctx.profile) return;
  resetCourses();
  await loadNavGroups();
  const nav = document.querySelector(".nav-sec.learn");
  if (!nav) return;
  const active = nav.querySelector("a.active")?.getAttribute("href");
  nav.innerHTML = `<div class="nav-group">ÔN LUYỆN</div>` + ctx.navGroups.map(g =>
    `<a href="#/hoc?nhom=${esc(g.id)}" class="learn ${active === "#/hoc?nhom=" + g.id ? "active" : ""}">${esc(g.name)}</a>`).join("");
});
