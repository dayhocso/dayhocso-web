import { DRIVER, signup, login, loginGoogle, hasPendingGoogle, linkPendingGoogle } from "./backend.js";
import { esc, toast } from "./util.js";

const MSG = {
  "auth/invalid-credential": "Sai tên đăng nhập hoặc mật khẩu.",
  "auth/user-not-found": "Sai tên đăng nhập hoặc mật khẩu.",
  "auth/wrong-password": "Sai tên đăng nhập hoặc mật khẩu.",
  "auth/too-many-requests": "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút.",
  "auth/network-request-failed": "Không có kết nối mạng.",
  "auth/popup-blocked": "Trình duyệt chặn cửa sổ đăng nhập Google. Cho phép cửa sổ bật lên rồi thử lại.",
  "auth/unauthorized-domain": "Tên miền này chưa được phép đăng nhập Google. Liên hệ quản trị viên.",
  "auth/operation-not-allowed": "Đăng nhập bằng Google chưa được bật. Liên hệ quản trị viên."
};

export function render(root) {
  root.innerHTML = `
  <div class="login">
    <section class="login-hero">
      <div class="login-logo"><img src="assets/img/logo-dhs-nen-do.svg" alt="dhs – Dạy mọi nơi, Học mọi lúc"></div>
      <div>
        <h1>Ôn luyện và Kiểm tra – Đánh giá ở trường phổ thông</h1>
        <p style="opacity:.85;max-width:440px">Học theo từng chuyên đề, từng bài theo chương trình GDPT. Kiểm tra – đánh giá định kỳ, thi thử tốt nghiệp THPT.</p>
        <div class="parts" style="margin-top:22px">
          <div class="part learn"><b>ÔN LUYỆN</b><span class="small">Khóa học THPT, THCS, bồi dưỡng năng lực bằng bài giảng SCORM có câu hỏi chặn; luyện đề, chấm ngay.</span></div>
          <div class="part test"><b>KIỂM TRA – ĐÁNH GIÁ</b><span class="small">Kì thi thử và đánh giá định kì của nhà trường, Sở; tạo đề, duyệt đề, tổ chức thi, chấm thi, tổng hợp kết quả.</span></div>
        </div>
      </div>
      <p class="small" style="opacity:.7;margin:0">Tài khoản của trường do nhà trường hoặc quản trị viên cấp.</p>
    </section>
    <section class="login-form">
      <form class="card" id="f" autocomplete="on">
        <img class="form-logo" src="assets/img/bieu-tuong-dhs.svg" alt="dhs">
        <h2 style="text-align:center">Đăng nhập dayhocso.vn</h2>
        <div class="field"><label for="u">Tên đăng nhập</label><input id="u" name="username" autocomplete="username" required placeholder="ví dụ: thpta.hs001 hoặc email"></div>
        <div class="field"><label for="p">Mật khẩu</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
        <p class="error" id="err"></p>
        <div id="devs"></div>
        <button class="btn" style="width:100%" id="b">Đăng nhập</button>
        <div class="or"><span>hoặc</span></div>
        <button type="button" class="btn google" style="width:100%" id="g">
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.3-8.2 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
          Đăng nhập bằng Google</button>
        <p class="small muted" style="margin:8px 0 0">Dùng cho tài khoản email đã được cấp trên dayhocso (quản lý, giáo viên).</p>
        <p class="small muted" style="margin-top:14px" id="forgot">Quên mật khẩu? Liên hệ giáo viên chủ nhiệm hoặc quản trị viên để được đặt lại.</p>
      </form>
    </section>
  </div>`;
  const f = root.querySelector("#f"), err = root.querySelector("#err"), b = root.querySelector("#b");
  const devs = root.querySelector("#devs");
  // Vì sao máy này vừa bị thoát (đăng nhập ở máy khác, đăng xuất từ xa…).
  try { const n = sessionStorage.getItem("dhs-notice"); if (n) { err.textContent = n; toast(n, 9000); sessionStorage.removeItem("dhs-notice"); } } catch (e) { /* bỏ qua */ }
  // Máy chủ trong nước: Google, tự đăng ký, quên mật khẩu chỉ hiện khi máy chủ đã bật.
  if (DRIVER === "vn") {
    const parts = [root.querySelector(".or"), root.querySelector("#g"), root.querySelector("#g").nextElementSibling];
    for (const e of parts) e.style.display = "none";
    signup.config().then(c => {
      if (c.google) for (const e of parts) e.style.display = "";
      if (c.google && c.register) parts[2].textContent = "Chưa có tài khoản thì được tạo tài khoản miễn phí.";
      if (c.reset) root.querySelector("#forgot").innerHTML = `<a href="#/quen-mat-khau">Quên mật khẩu?</a> Tài khoản do trường cấp không có email thì nhờ giáo viên chủ nhiệm đặt lại.`;
      if (c.register) root.querySelector("#forgot").insertAdjacentHTML("beforebegin", `<a class="btn ghost" style="width:100%;margin-top:14px;text-align:center" href="#/dang-ky">Tạo tài khoản miễn phí</a>`);
    });
  }
  f.onsubmit = e => { e.preventDefault(); submit(); };
  async function submit(opts) {
    err.textContent = ""; devs.innerHTML = "";
    b.disabled = true; b.textContent = "Đang đăng nhập…";
    try {
      const cred = await login(f.u.value, f.p.value, opts);
      // Đang chờ liên kết Google cho email này: đăng nhập mật khẩu xong thì liên kết luôn.
      if (hasPendingGoogle()) {
        try { await linkPendingGoogle(cred.user); toast("Đã liên kết Google. Lần sau có thể bấm “Đăng nhập bằng Google”.", 5000); }
        catch (le) { console.warn(le); }
      }
    } catch (ex) {
      const own = ["auth/device-limit", "auth/exam-in-progress"].includes(ex.code);
      err.textContent = own ? ex.message : MSG[ex.code] || "Không đăng nhập được: " + ex.message;
      if (ex.code === "auth/device-limit" && ex.details && ex.details.canRemove) {
        devs.innerHTML = ex.details.devices.map(d => `<div class="row" style="justify-content:space-between;gap:8px;margin:0 0 8px">
          <span class="small"><b>${esc(d.label)}</b><br><span class="muted">Dùng lần cuối ${new Date(d.lastSeen).toLocaleString("vi-VN")}</span></span>
          <button type="button" class="btn small ghost" data-rm="${esc(d.id)}">Gỡ và đăng nhập</button></div>`).join("");
        devs.querySelectorAll("[data-rm]").forEach(x => x.onclick = () => submit({ removeDevice: x.dataset.rm }));
      }
      b.disabled = false; b.textContent = "Đăng nhập";
    }
  }
  const g = root.querySelector("#g");
  g.onclick = async () => {
    err.textContent = "";
    g.disabled = true;
    if (DRIVER === "vn") { location.href = signup.googleUrl; return; }
    try {
      await loginGoogle();
    } catch (ex) {
      if (ex.code === "auth/account-exists-with-different-credential") {
        f.u.value = ex.email || f.u.value;
        f.p.focus();
        err.textContent = `Email ${ex.email || "này"} đang đăng nhập bằng mật khẩu. Nhập mật khẩu (tài khoản mới: dayhocso@123) rồi bấm Đăng nhập một lần để liên kết Google.`;
      } else if (ex.code !== "auth/popup-closed-by-user" && ex.code !== "auth/cancelled-popup-request") {
        err.textContent = MSG[ex.code] || "Không đăng nhập được bằng Google: " + ex.message;
      }
    } finally { g.disabled = false; }
  };
}
