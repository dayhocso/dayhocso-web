// Trang không cần đăng nhập (máy chủ trong nước): đăng ký, quên mật khẩu, hoàn tất đăng nhập Google, phụ huynh xác nhận.
import { signup } from "./backend.js";
import { esc, toast } from "./util.js";
import { go, hashParams } from "../app.js";
import { pickerHtml, wirePicker, readPicker } from "./school-picker.js";
import * as legal from "./legal.js";

const frame = (root, title, body) => {
  root.innerHTML = `<div class="login" style="grid-template-columns:1fr"><section class="login-form"><div class="card">
    <img class="form-logo" src="assets/img/bieu-tuong-dhs.svg" alt="dhs"><h2 style="text-align:center">${esc(title)}</h2>${body}</div></section></div>`;
  return root.querySelector(".card");
};
const back = `<p class="small" style="margin:14px 0 0;text-align:center"><a href="#/">← Về trang đăng nhập</a></p>`;
// Gắn nút gửi: khóa nút khi đang chờ, hiện lỗi ngay trong biểu mẫu.
function onSubmit(form, fn) {
  const b = form.querySelector("button:not([type=button])"), err = form.querySelector(".error"), text = b.textContent;
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = ""; b.disabled = true; b.textContent = "Đang xử lí…";
    try { await fn(form); } catch (ex) { err.textContent = ex.message; }
    finally { b.disabled = false; b.textContent = text; }
  };
}
const field = (id, label, attrs) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${id}" ${attrs}></div>`;

// Phần khai chung của đăng ký bằng email và Google.
const who = name => `
  ${field("name", "Họ và tên", `autocomplete="name" required maxlength="80" value="${esc(name || "")}"`)}
  <div class="field"><label>Tôi là</label>
    <label class="opt" style="margin-bottom:6px"><input type="radio" name="loai" value="student" required> <span>Học sinh</span></label>
    <label class="opt"><input type="radio" name="loai" value="teacher"> <span>Giáo viên</span></label></div>
  ${pickerHtml()}
  <div data-hs class="hidden">
    <div class="field"><label>Em đã đủ 16 tuổi chưa?</label>
      <label class="opt" style="margin-bottom:6px"><input type="radio" name="tuoi" value="du"> <span>Đủ 16 tuổi trở lên</span></label>
      <label class="opt"><input type="radio" name="tuoi" value="chua"> <span>Chưa đủ 16 tuổi</span></label></div>
    <div data-ph class="hidden">${field("emailPhuHuynh", "Email của bố, mẹ hoặc người giám hộ", `type="email" autocomplete="off"`)}
      <p class="small muted">Em vào học được ngay. Hệ thống gửi thư xin phụ huynh đồng ý; sau khi phụ huynh bấm đồng ý, kết quả học được lưu và phần luyện đề mở ra.</p></div></div>`;
const consent = cfg => `<details class="small" style="margin:0 0 10px"><summary>Dữ liệu của bạn được dùng thế nào?</summary>
    <p>Lưu: họ tên, email, vai trò, trường bạn khai, kết quả học, loại thiết bị và địa chỉ mạng khi đăng nhập (90 ngày). Dùng để cấp tài khoản, ghi kết quả và chống dùng chung tài khoản; không bán, không dùng để quảng cáo.
    Bạn xem, sửa hoặc xóa tài khoản bất cứ lúc nào ở mục Tài khoản miễn phí. Khai trường chỉ để thống kê và giúp bạn xin vào trường; nhà trường không xem được kết quả khi chưa nhận bạn. Liên hệ: dayhocso.vn@gmail.com.</p></details>
  <label class="chk small" style="margin-bottom:10px;align-items:flex-start"><input type="checkbox" name="dongY" required style="margin-top:3px"> <span>Tôi đã đọc và đồng ý để dữ liệu được sử dụng như trên.</span></label>
  ${legal.links(cfg) ? `<label class="chk small" style="margin-bottom:10px;align-items:flex-start"><input type="checkbox" required style="margin-top:3px"> <span>Tôi đồng ý với ${legal.links(cfg)}.</span></label>` : ""}`;
function wireWho(f) {
  const sync = () => {
    const e = f.elements, hs = e.loai.value === "student", nho = hs && e.tuoi.value === "chua";
    f.querySelector("[data-hs]").classList.toggle("hidden", !hs);
    f.querySelector("[data-ph]").classList.toggle("hidden", !nho);
    f.querySelectorAll("[name=tuoi]").forEach(x => { x.required = hs; });
    e.emailPhuHuynh.required = nho;
  };
  f.addEventListener("change", sync); sync(); wirePicker(f);
}
const readWho = f => { const e = f.elements; return { name: e.name.value, loai: e.loai.value, duoi16: e.tuoi.value !== "du", emailPhuHuynh: e.emailPhuHuynh.value, dongY: e.dongY.checked, truong: readPicker(f) }; };

function codeStep(root, title, email, extra, submit, resend) {
  const c = frame(root, title, `<p class="small">Đã gửi mã 6 số tới <b>${esc(email)}</b>. Không thấy thư thì xem trong mục Thư rác.</p>
    <form>${field("code", "Mã xác thực", `inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required style="font-size:1.4rem;letter-spacing:.3em;text-align:center"`)}${extra}
      <p class="error"></p><button class="btn" style="width:100%">Tiếp tục</button>
      <button type="button" class="btn ghost small" data-again style="width:100%;margin-top:8px">Gửi lại mã</button></form>${back}`);
  const f = c.querySelector("form");
  onSubmit(f, () => submit(f, f.code.value.replace(/\s/g, "")));
  f.querySelector("[data-again]").onclick = async e => {
    e.target.disabled = true;
    try { await resend(); toast("Đã gửi lại mã."); } catch (ex) { f.querySelector(".error").textContent = ex.message; }
    setTimeout(() => { e.target.disabled = false; }, 60000);
  };
  f.code.focus();
}

export async function render(root, path) {
  if (!signup) { go("/"); return; }
  const cfg = await signup.config();
  if (legal.PAGES[path]) return legal.render(root, path, cfg);
  if (path === "/dang-ky") {
    if (!cfg.register) { frame(root, "Đăng ký", `<p>Chức năng tự đăng ký chưa mở. Tài khoản do nhà trường hoặc quản trị viên cấp.</p>${back}`); return; }
    const c = frame(root, "Tạo tài khoản miễn phí", `<form>${who("")}
      ${field("email", "Email", `type="email" autocomplete="email" required`)}
      ${field("password", "Mật khẩu (ít nhất 8 ký tự)", `type="password" autocomplete="new-password" minlength="8" required`)}
      ${consent(cfg)}<p class="error"></p><button class="btn" style="width:100%">Gửi mã xác thực</button></form>${back}`);
    const f = c.querySelector("form"); wireWho(f);
    onSubmit(f, async () => {
      const d = { ...readWho(f), email: f.email.value.trim().toLowerCase(), password: f.password.value };
      await signup.register(d);
      codeStep(root, "Nhập mã xác thực", d.email, "", async (_f, code) => { await signup.verify({ email: d.email, code }); go("/"); }, () => signup.register(d));
    });
  } else if (path === "/quen-mat-khau") {
    if (!cfg.reset) { frame(root, "Quên mật khẩu", `<p>Liên hệ giáo viên chủ nhiệm hoặc quản trị viên để được đặt lại mật khẩu.</p>${back}`); return; }
    const c = frame(root, "Quên mật khẩu", `<p class="small muted">Dùng cho tài khoản có email. Tài khoản do trường cấp dạng tên ngắn thì nhờ giáo viên chủ nhiệm đặt lại.</p>
      <form>${field("email", "Email", `type="email" autocomplete="email" required`)}<p class="error"></p><button class="btn" style="width:100%">Gửi mã</button></form>${back}`);
    const f = c.querySelector("form");
    onSubmit(f, async () => {
      const email = f.email.value.trim().toLowerCase();
      await signup.reset({ email });
      codeStep(root, "Đặt lại mật khẩu", email, field("password", "Mật khẩu mới (ít nhất 8 ký tự)", `type="password" autocomplete="new-password" minlength="8" required`),
        async (g, code) => { await signup.resetVerify({ email, code, password: g.password.value }); toast("Đã đặt lại mật khẩu. Hãy đăng nhập.", 5000); go("/"); }, () => signup.reset({ email }));
    });
  } else if (path === "/google") await google(root, cfg);
  else await parent(root);
}

async function google(root, cfg) {
  const ve = hashParams().get("ve");
  history.replaceState(null, "", "#/google"); // không giữ mã dùng một lần trên thanh địa chỉ
  if (!ve) { frame(root, "Đăng nhập Google", `<p>Chưa đăng nhập được bằng Google. Hãy thử lại.</p>${back}`); return; }
  const finish = async (extra = {}) => {
    const r = await signup.google({ ve, ...extra });
    if (!r.needRegister) { go("/"); return; }
    const c = frame(root, "Hoàn tất đăng ký", `<p class="small">Email Google: <b>${esc(r.email)}</b></p><form>${who(r.name)}${consent(cfg)}<p class="error"></p><button class="btn" style="width:100%">Tạo tài khoản miễn phí</button></form>${back}`);
    const f = c.querySelector("form"); wireWho(f);
    onSubmit(f, () => finish({ dangKy: readWho(f) }));
  };
  const failed = ex => {
    const ds = ex.code === "auth/device-limit" && ex.details && ex.details.canRemove ? ex.details.devices : [];
    const c = frame(root, "Đăng nhập Google", `<p class="error">${esc(ex.message)}</p>${ds.map(d => `<p class="row" style="justify-content:space-between"><b class="small">${esc(d.label)}</b><button class="btn small ghost" data-rm="${esc(d.id)}">Gỡ và đăng nhập</button></p>`).join("")}${back}`);
    c.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => finish({ removeDevice: b.dataset.rm }).catch(failed));
  };
  frame(root, "Đăng nhập Google", `<p class="muted">Đang đăng nhập…</p>`);
  await finish().catch(failed);
}

async function parent(root) {
  const ma = hashParams().get("ma") || "";
  let s;
  try { s = await signup.parent({ ma }); } catch (e) { frame(root, "Phụ huynh xác nhận", `<p class="error">${esc(e.message)}</p>${back}`); return; }
  const c = frame(root, "Phụ huynh xác nhận", `<p>Em <b>${esc(s.name)}</b> (${esc(s.email)}) đăng ký tài khoản học miễn phí và khai chưa đủ 16 tuổi.</p>
    <p class="small"><b>Dữ liệu được lưu:</b> họ tên, email, trường em khai, kết quả học và luyện đề, loại thiết bị và địa chỉ mạng khi đăng nhập (90 ngày).</p>
    <p class="small"><b>Mục đích:</b> cấp tài khoản, ghi kết quả học, chống dùng chung tài khoản. Không bán, không dùng để quảng cáo.</p>
    <p class="small"><b>Quyền của phụ huynh:</b> rút lại đồng ý và xóa toàn bộ dữ liệu bất cứ lúc nào bằng chính liên kết này. Liên hệ: dayhocso.vn@gmail.com.</p>
    ${s.agreed ? `<p class="pill good">Phụ huynh đã đồng ý</p>` : `<button class="btn" data-a="dong-y" style="width:100%">Tôi là người giám hộ và đồng ý</button>`}
    <button class="btn ghost" data-a="khong" style="width:100%;margin-top:8px">${s.agreed ? "Rút lại đồng ý, xóa tài khoản" : "Không đồng ý, xóa tài khoản"}</button><p class="error"></p>`);
  c.querySelectorAll("[data-a]").forEach(b => b.onclick = async () => {
    if (b.dataset.a === "khong" && !confirm("Xóa tài khoản và toàn bộ dữ liệu của em? Không khôi phục được.")) return;
    try {
      const r = await signup.parent({ ma, traLoi: b.dataset.a });
      frame(root, "Cảm ơn phụ huynh", r.deleted ? `<p>Đã xóa tài khoản và dữ liệu của em ${esc(r.name)}.</p>` : `<p>Đã ghi nhận đồng ý. Em ${esc(r.name)} tải lại trang là dùng được phần luyện đề.</p>`);
    } catch (e) { c.querySelector(".error").textContent = e.message; }
  });
}
