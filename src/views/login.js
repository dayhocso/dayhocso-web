import { login } from "../firebase.js";

const MSG = {
  "auth/invalid-credential": "Sai tên đăng nhập hoặc mật khẩu.",
  "auth/user-not-found": "Sai tên đăng nhập hoặc mật khẩu.",
  "auth/wrong-password": "Sai tên đăng nhập hoặc mật khẩu.",
  "auth/too-many-requests": "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút.",
  "auth/network-request-failed": "Không có kết nối mạng."
};

export function render(root) {
  root.innerHTML = `
  <div class="login">
    <section class="login-hero">
      <div class="row"><img src="assets/img/logo.svg" width="40" height="40" alt=""><b style="font-size:1.2rem">dayhocso.vn</b></div>
      <div>
        <h1>Ôn tập và thi thử tốt nghiệp THPT</h1>
        <p style="opacity:.85;max-width:440px">Học theo lộ trình từng chuyên đề, rồi tự kiểm tra bằng đề đúng cấu trúc của Bộ Giáo dục và Đào tạo.</p>
        <div class="parts" style="margin-top:22px">
          <div class="part learn"><b>Bài giảng SCORM ôn tập</b><span class="small">Video, slide và câu hỏi chặn theo từng chuyên đề, lưu tiến độ học.</span></div>
          <div class="part test"><b>Thi thử / Tự đánh giá</b><span class="small">Đề trắc nghiệm nhiều lựa chọn, Đúng/Sai, trả lời ngắn; chấm ngay, ra hồ sơ năng lực.</span></div>
        </div>
      </div>
      <p class="small" style="opacity:.7;margin:0">Tài khoản do nhà trường hoặc quản trị viên cấp.</p>
    </section>
    <section class="login-form">
      <form class="card" id="f" autocomplete="on">
        <h2>Đăng nhập</h2>
        <div class="field"><label for="u">Tên đăng nhập</label><input id="u" name="username" autocomplete="username" required placeholder="ví dụ: thpta.hs001"></div>
        <div class="field"><label for="p">Mật khẩu</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
        <p class="error" id="err"></p>
        <button class="btn" style="width:100%" id="b">Đăng nhập</button>
        <p class="small muted" style="margin-top:14px">Quên mật khẩu? Liên hệ giáo viên chủ nhiệm hoặc quản trị viên để được đặt lại.</p>
      </form>
    </section>
  </div>`;
  const f = root.querySelector("#f"), err = root.querySelector("#err"), b = root.querySelector("#b");
  f.onsubmit = async e => {
    e.preventDefault();
    err.textContent = "";
    b.disabled = true; b.textContent = "Đang đăng nhập…";
    try {
      await login(f.u.value, f.p.value);
    } catch (ex) {
      err.textContent = MSG[ex.code] || "Không đăng nhập được: " + ex.message;
      b.disabled = false; b.textContent = "Đăng nhập";
    }
  };
}
