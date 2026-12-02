import { changePassword } from "../firebase.js";
import { toast } from "../util.js";
import { go } from "../app.js";

export function render(el, ctx) {
  const first = ctx.profile.mustChangePassword;
  el.innerHTML = `
    <div class="page-head"><div><h1>Đổi mật khẩu</h1>
      <p class="muted">${first ? "Đây là lần đăng nhập đầu tiên. Em cần đặt mật khẩu mới trước khi sử dụng." : "Mật khẩu mới tối thiểu 8 ký tự."}</p></div></div>
    <form class="card" id="f" style="max-width:440px">
      <div class="field"><label for="o">Mật khẩu hiện tại</label><input id="o" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="n">Mật khẩu mới</label><input id="n" type="password" autocomplete="new-password" minlength="8" required></div>
      <div class="field"><label for="r">Nhập lại mật khẩu mới</label><input id="r" type="password" autocomplete="new-password" minlength="8" required></div>
      <p class="error" id="err"></p>
      <button class="btn">Lưu mật khẩu mới</button>
    </form>`;
  const f = el.querySelector("#f"), err = el.querySelector("#err");
  f.onsubmit = async e => {
    e.preventDefault();
    err.textContent = "";
    if (f.n.value !== f.r.value) { err.textContent = "Hai lần nhập mật khẩu mới không khớp."; return; }
    if (f.n.value.length < 8) { err.textContent = "Mật khẩu mới cần ít nhất 8 ký tự."; return; }
    try {
      await changePassword(f.o.value, f.n.value);
      ctx.profile.mustChangePassword = false;
      toast("Đã đổi mật khẩu.");
      go("/");
    } catch (ex) {
      err.textContent = ex.code === "auth/invalid-credential" || ex.code === "auth/wrong-password"
        ? "Mật khẩu hiện tại không đúng." : "Không đổi được mật khẩu: " + ex.message;
    }
  };
}
