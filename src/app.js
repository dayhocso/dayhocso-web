import { IS_DEV } from "./core/firebase-config.js";
import { DRIVER, auth, onAuthStateChanged, getProfile, logout, bootstrapOwner, OWNER_EMAIL, signedInWithGoogle, db, doc, updateDoc, updatePassword, call } from "./core/backend.js";
import { esc, toast, randomPassword } from "./core/util.js";
import { ROLE_LABEL } from "./core/provinces.js";
import { bankPerm } from "./hoc-lieu/question-rules.js";
import { extraQuestions } from "./core/data.js";
import { getCourseGroups, visibleCourses, LEGACY_GROUP, getCourse, resetCourses } from "./on-luyen/courses.js";

// Ngân hàng câu hỏi gồm tệp data/questions/ và các câu bổ sung đã duyệt trên Firestore.
// Ngân hàng câu hỏi chỉ đọc qua máy chủ (đã gộp câu bổ sung đã duyệt); người không có quyền bị từ chối.
extraQuestions.remote = mon => call("getBank", { subject: mon }).then(r => r.items || []);

const root = document.getElementById("app");
// Phiên bản giao diện. Mỗi lần cập nhật mã, tăng số này để trình duyệt tải các trang con mới,
// không trộn với bản cũ còn trong bộ nhớ đệm (GitHub Pages giữ tệp 10 phút).
export const VERSION = "20261226-1";
const V = "?v=" + VERSION;
export const ctx = { user: null, profile: null, navGroups: [] };

// Làm mới bộ nhớ đệm mã: dò mọi tệp .js từ app.js theo các lệnh import, tải lại từng tệp (cache: "reload")
// để trình duyệt thay bản cũ, rồi tải lại trang. Mỗi phiên bản chỉ tự làm một lần (tránh lặp).
async function refreshCode(target) {
  const seen = new Set(), queue = [new URL("app.js", import.meta.url).href];
  while (queue.length && seen.size < 400) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      const text = await (await fetch(url, { cache: "reload" })).text();
      for (const m of text.matchAll(/["'`](\.{1,2}\/[\w./-]+\.js)["'`?]/g)) queue.push(new URL(m[1], url).href);
    } catch (e) { /* bỏ qua tệp lỗi */ }
  }
  try { sessionStorage.setItem("dhs-refreshed", target); } catch (e) { /* bỏ qua */ }
  location.reload();
}
// Khi mở trang: so phiên bản đang chạy với bản trên máy chủ; khác thì tự làm mới (người dùng không phải bấm Ctrl + F5).
(async () => {
  try {
    const live = ((await (await fetch(new URL("app.js", import.meta.url).href, { cache: "no-store" })).text()).match(/VERSION = "([^"]+)"/) || [])[1];
    if (live && live !== VERSION && sessionStorage.getItem("dhs-refreshed") !== live) await refreshCode(live);
  } catch (e) { /* ngoại tuyến: dùng bản đang có */ }
})();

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
  { re: /^\/$/, mod: "./core/home.js" },
  { re: /^\/hoc$/, mod: "./on-luyen/learn.js", nav: "hoc" },
  { re: /^\/hoc\/([\w-]+)$/, mod: "./on-luyen/subject.js", nav: "hoc" },
  { re: /^\/bai\/([\w-]+)$/, mod: "./on-luyen/player.js", nav: "hoc", bare: false },
  { re: /^\/quan-tri\/bai-hoc\/([\w-]+)$/, mod: "./hoc-lieu/lesson-edit.js", nav: "hoc", roles: ["admin"] },
  { re: /^\/quan-tri\/khoa-hoc$/, mod: "./hoc-lieu/courses-manage.js", nav: "khoa-hoc", roles: ["admin"] },
  // Luyện đề (trước là Thi thử / Tự đánh giá) thuộc ÔN LUYỆN; đường dẫn cũ #/thi vẫn mở trang này.
  { re: /^\/(?:luyen-de|thi)$/, mod: "./on-luyen/luyen-de.js", nav: "luyen-de" },
  { re: /^\/tu-danh-gia\/([\w-]+)$/, mod: "./on-luyen/practice.js", nav: "luyen-de" },
  { re: /^\/thi-thu\/([\w-]+)$/, mod: "./on-luyen/mock.js", nav: "luyen-de" },
  { re: /^\/ket-qua\/([\w-]+)$/, mod: "./on-luyen/result.js", nav: "luyen-de" },
  // KIỂM TRA – ĐÁNH GIÁ
  { re: /^\/ho-so$/, mod: "./kiem-tra/profile.js", nav: "ho-so" },
  { re: /^\/kiem-tra-may$/, mod: "./kiem-tra/device-test.js", nav: "kiem-tra-may" },
  { re: /^\/tham-gia-ki-thi$/, mod: "./kiem-tra/exam-join.js", nav: "tham-gia", roles: ["student"] },
  { re: /^\/ki-thi$/, mod: "./kiem-tra/exams-manage.js", nav: "ki-thi", roles: ["admin", "province", "principal", "teacher"] },
  { re: /^\/coi-thi\/([\w-]+)$/, mod: "./kiem-tra/exam-monitor.js", nav: "ki-thi", roles: ["admin", "principal", "teacher"] },
  { re: /^\/cham-thi\/([\w-]+)$/, mod: "./kiem-tra/exam-essay-grade.js", nav: "ki-thi", roles: ["admin", "principal", "teacher"] },
  { re: /^\/danh-gia-dinh-ki$/, mod: "./kiem-tra/periodic.js", nav: "dinh-ki", roles: ["admin", "principal", "teacher"] },
  { re: /^\/tu-luan$/, mod: "./kiem-tra/essay-hub.js", nav: "tu-luan" },
  { re: /^\/tu-luan\/de\/([\w-]+)$/, mod: "./kiem-tra/essay-edit.js", nav: "tu-luan", roles: ["admin", "principal", "teacher"] },
  { re: /^\/tu-luan\/lam\/([\w-]+)$/, mod: "./kiem-tra/essay-take.js", nav: "tu-luan", roles: ["student"] },
  { re: /^\/tu-luan\/cham\/([\w-]+)$/, mod: "./kiem-tra/essay-mark.js", nav: "tu-luan", roles: ["admin", "principal", "teacher"] },
  { re: /^\/tu-luan\/bai\/([\w-]+)$/, mod: "./kiem-tra/essay-view.js", nav: "tu-luan" },
  { re: /^\/(?:cham-bai|cham-van)$/, mod: "./kiem-tra/essay-grading.js", nav: "cham-bai", roles: ["admin", "principal", "teacher"] },
  // HỌC LIỆU
  { re: /^\/(?:ngan-hang|chat-luong)$/, mod: "./hoc-lieu/quality.js", nav: "ngan-hang", roles: ["admin", "province", "principal", "teacher"] },
  { re: /^\/(?:ngan-hang\/bo-sung|bo-sung-cau-hoi)$/, mod: "./hoc-lieu/question-add.js", nav: "ngan-hang", roles: ["admin", "province", "principal", "teacher"] },
  // QUẢN TRỊ
  { re: /^\/don-vi$/, mod: "./quan-tri/orgs.js", nav: "don-vi", roles: ["admin", "province", "principal"] },
  { re: /^\/quan-tri\/tai-khoan$/, mod: "./quan-tri/admin-users.js", nav: "tai-khoan", roles: ["admin", "province", "principal", "teacher"] },
  { re: /^\/quan-tri\/danh-muc-truong$/, mod: "./quan-tri/school-catalog.js", nav: "danh-muc-truong", roles: ["admin"] },
  { re: /^\/bao-cao$/, mod: "./quan-tri/report.js", nav: "bao-cao", roles: ["admin", "province", "principal", "teacher"] },
  { re: /^\/bao-cao-8709$/, mod: "./quan-tri/report-8709.js", nav: "bao-cao-8709", roles: ["admin", "province", "principal"] },
  { re: /^\/nhat-ky$/, mod: "./quan-tri/audit-log.js", nav: "nhat-ky", roles: ["admin", "province", "principal"] },
  { re: /^\/tai-khoan-mien-phi$/, mod: "./core/free-account.js", nav: "mien-phi", roles: ["free"] },
  { re: /^\/doi-mat-khau$/, mod: "./core/password.js", nav: "" }
];

function path() { return (location.hash.replace(/^#/, "").split("?")[0] || "/").replace(/\/+$/, "") || "/"; }
export function hashParams() { return new URLSearchParams(location.hash.split("?")[1] || ""); }
export function go(p) { location.hash = "#" + p; }

function shell(nav) {
  const p = ctx.profile;
  const r = p.role;
  const school = r === "principal" || r === "teacher";
  const grader = ["admin", "principal", "teacher"].includes(r);
  const bank = bankPerm(p);
  const lib = bank.any || r === "admin";
  const link = (href, key, text, cls = "") => `<a href="#${href}" class="${cls} ${nav === key ? "active" : ""}">${text}</a>`;
  return `
  <div class="shell" id="shell">
    <div class="topbar"><button id="menuBtn" aria-label="Mở menu">☰</button><img src="assets/img/bieu-tuong-dhs-trang.svg" alt="dhs" class="top-logo"><b>dayhocso.vn</b></div>
    <button class="side-toggle" id="sideShow" title="Hiện thanh điều hướng" aria-label="Hiện thanh điều hướng">☰</button>
    <aside class="sidebar">
      <div class="brand-row">
        <a class="brand" href="#/" title="Trang chủ dayhocso.vn"><img src="assets/img/logo-dhs-nen-do.svg" alt="dhs – Dạy mọi nơi, Học mọi lúc"></a>${IS_DEV ? `<span class="pill bad" title="Dự án dayhocso-dev, dữ liệu thử" style="margin:0 0 6px 8px;font-size:.7rem">BẢN THỬ</span>` : ""}
        <button class="side-hide" id="sideHide" title="Ẩn thanh điều hướng" aria-label="Ẩn thanh điều hướng">«</button>
      </div>
      <nav class="nav">
        ${link("/", "home", "Trang chủ")}
        ${r === "free" ? link("/tai-khoan-mien-phi", "mien-phi", "Tài khoản miễn phí") : ""}
        <div class="nav-sec learn"><div class="nav-group">ÔN LUYỆN</div>
        ${ctx.navGroups.map(g => link("/hoc?nhom=" + g.id, "hoc:" + g.id, esc(g.name), "learn")).join("")
          || `<span class="small muted" style="padding:4px 12px;display:block">Chưa được cấp khóa học</span>`}
        ${link("/luyen-de", "luyen-de", "Luyện đề", "learn")}</div>
        <div class="nav-sec test"><div class="nav-group">KIỂM TRA – ĐÁNH GIÁ</div>
        ${r === "student" ? link("/tham-gia-ki-thi", "tham-gia", "Kì thi của tôi", "test") : ""}
        ${r === "student" ? link("/tu-luan", "tu-luan", "Bài tự luận được giao", "test") : ""}
        ${r === "student" ? link("/kiem-tra-may", "kiem-tra-may", "Kiểm tra máy trước khi thi", "test") : ""}
        ${school || r === "admin" || r === "province" ? link("/ki-thi", "ki-thi", "Kì thi thử", "test") : ""}
        ${grader ? link("/danh-gia-dinh-ki", "dinh-ki", "Đánh giá định kì", "test") : ""}
        ${grader ? link("/tu-luan", "tu-luan", "Đề tự luận", "test") : ""}
        ${grader ? link("/cham-bai", "cham-bai", "Chấm bài", "test") : ""}
        ${link("/ho-so", "ho-so", "Hồ sơ năng lực", "test")}</div>
        ${lib ? `<div class="nav-sec lib"><div class="nav-group">HỌC LIỆU</div>
          ${bank.any ? link(bank.admin || p.bankRole === "reviewer" ? "/ngan-hang" : "/ngan-hang/bo-sung", "ngan-hang", "Ngân hàng câu hỏi", "lib") : ""}
          ${r === "admin" ? link("/quan-tri/khoa-hoc", "khoa-hoc", "Khóa học", "lib") : ""}</div>` : ""}
        ${r !== "student" ? `<div class="nav-sec admin"><div class="nav-group">QUẢN TRỊ</div>
          ${["admin", "province", "principal"].includes(r) ? link("/don-vi", "don-vi", r === "principal" ? "Hạn mức các lớp" : "Đơn vị & hạn mức", "adm") : ""}
          ${link("/quan-tri/tai-khoan", "tai-khoan", "Tài khoản", "adm")}
          ${r === "admin" && DRIVER === "vn" ? link("/quan-tri/danh-muc-truong", "danh-muc-truong", "Danh mục trường", "adm") : ""}
          ${link("/bao-cao", "bao-cao", "Báo cáo", "adm")}
          ${["admin", "province", "principal"].includes(r) ? link("/bao-cao-8709", "bao-cao-8709", "Báo cáo thi trên máy tính", "adm") : ""}
          ${["admin", "province", "principal"].includes(r) ? link("/nhat-ky", "nhat-ky", "Nhật ký hệ thống", "adm") : ""}</div>` : ""}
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

// Trang mở được khi chưa đăng nhập (đăng ký, quên mật khẩu, Google, phụ huynh xác nhận).
const PUBLIC = /^\/(dang-ky|quen-mat-khau|google|phu-huynh|chinh-sach-du-lieu|dieu-khoan)$/;
async function render() {
  if (PUBLIC.test(path()) && (!ctx.user || /^\/(phu-huynh|chinh-sach-du-lieu|dieu-khoan)$/.test(path()))) return (await import("./core/signup.js" + V)).render(root, path());
  if (!ctx.user) {
    const m = await import("./core/login.js" + V);
    return m.render(root);
  }
  if (!ctx.profile) return; // vừa đăng nhập, đang tải hồ sơ: vẽ sau khi tải xong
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
    if (hr) hr.onclick = () => { hr.disabled = true; refreshCode(VERSION + "-" + Date.now()); };
    // Lần đầu gặp lỗi bản cũ trong phiên: tự làm mới, không chờ bấm.
    if (stale && sessionStorage.getItem("dhs-auto-" + VERSION) !== "1") { try { sessionStorage.setItem("dhs-auto-" + VERSION, "1"); } catch (er) { /* bỏ qua */ } refreshCode(VERSION); }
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
