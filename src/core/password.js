import { DRIVER, call, changePassword } from "./backend.js";
import { esc, toast } from "./util.js";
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
    </form>
    <div class="card hidden" id="devices" style="max-width:640px;margin-top:16px"></div>
    ${DRIVER === "vn" && !first ? `<div class="card" style="max-width:640px;margin-top:16px"><h3>Dữ liệu của tôi</h3><p class="small muted">Tải bản sao hồ sơ, kết quả học, bài làm và nhật ký đăng nhập của bạn (tệp JSON).</p><button class="btn small ghost" id="myData">Tải dữ liệu của tôi</button></div>` : ""}`;
  const dl = el.querySelector("#myData");
  if (dl) dl.onclick = () => downloadMine(dl);
  if (DRIVER === "vn" && !first) myDevices(el.querySelector("#devices")).catch(e => console.warn(e));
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

export async function downloadMine(btn) {
  btn.disabled = true;
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(await call("exportMe"), null, 2)], { type: "application/json" }));
    a.download = "du-lieu-cua-toi-dayhocso.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { toast(e.message, 6000); }
  btn.disabled = false;
}

// Thiết bị đang dùng tài khoản (máy chủ trong nước): gỡ thiết bị, đăng xuất khỏi mọi máy khác.
async function myDevices(box) {
  const s = await call("mySecurity");
  const next = s.nextRemoveAt ? new Date(s.nextRemoveAt).toLocaleDateString("vi-VN") : "";
  box.classList.remove("hidden");
  box.innerHTML = `<h3>Thiết bị của tôi</h3>
    <p class="small muted">${s.maxDevices ? `Dùng tối đa ${s.maxDevices} thiết bị; máy ở trường không tính. Mỗi lúc chỉ học trên ${s.maxSessions} máy: đăng nhập máy mới thì máy cũ tự thoát.` : `Đăng nhập cùng lúc tối đa ${s.maxSessions} máy.`}
      ${next ? `Lần tự gỡ thiết bị tiếp theo: từ ${next}.` : ""}</p>
    ${s.devices.map(d => `<div class="row" style="justify-content:space-between;gap:8px;margin:0 0 10px">
      <span><b>${esc(d.label)}</b> ${d.current ? `<span class="pill good">Máy này</span>` : ""}${d.school ? ` <span class="pill grey">Máy ở trường</span>` : ""}
        <br><span class="small muted">Dùng lần cuối ${new Date(d.lastSeen).toLocaleString("vi-VN")}</span></span>
      ${d.current || (next && s.maxDevices && !d.school) ? "" : `<button class="btn small ghost" data-rm="${esc(d.id)}">Gỡ</button>`}</div>`).join("")}
    <button class="btn small ghost" id="outAll">Đăng xuất khỏi mọi máy khác</button>`;
  const run = async (name, data, msg) => {
    try { await call(name, data); toast(msg); await myDevices(box); } catch (e) { toast(e.message, 6000); }
  };
  box.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => {
    if (confirm("Gỡ thiết bị này? Thiết bị sẽ bị đăng xuất." + (s.maxDevices ? " Mỗi tháng chỉ tự gỡ được 1 lần." : ""))) run("removeDevice", { device: b.dataset.rm }, "Đã gỡ thiết bị.");
  });
  box.querySelector("#outAll").onclick = () => run("endSessions", {}, "Đã đăng xuất khỏi các máy khác.");
}
