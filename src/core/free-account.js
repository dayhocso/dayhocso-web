// Trang của tài khoản miễn phí: quyền đang có, phụ huynh xác nhận, xin vào trường, xóa tài khoản.
import { call, db, collection, query, where, getDocs, logout } from "./backend.js";
import { esc, toast } from "./util.js";
import { PROVINCES } from "./provinces.js";

export async function render(el, ctx) {
  const s = await call("freeStatus"), p = ctx.profile;
  const J = s.join;
  el.innerHTML = `<div class="page-head"><div><h1>Tài khoản miễn phí</h1><p class="muted">${esc(p.name)} · ${p.loai === "teacher" ? "Giáo viên" : "Học sinh"} · ${esc(p.username)}</p></div></div>
    ${s.choPhuHuynh ? `<div class="card" style="margin-bottom:16px"><h3>Chờ phụ huynh xác nhận</h3>
      <p>Đã gửi thư tới ${esc(s.emailPhuHuynh)}. Em vẫn học được các bài miễn phí; kết quả được lưu và phần luyện đề mở sau khi phụ huynh bấm đồng ý.</p>
      <form id="ph" class="row" style="gap:8px"><input type="email" name="email" placeholder="Đổi email phụ huynh (nếu cần)" aria-label="Email phụ huynh" style="flex:1;min-width:200px"><button class="btn small">Gửi lại thư</button></form></div>` : ""}
    <div class="grid two">
      <div class="card"><h3>Bạn đang có</h3><ul>
        <li>Bài đầu tiên của mỗi chuyên đề</li><li>${s.limits.mockPerSubject} đề thi thử mỗi môn</li>
        <li>${s.limits.practicePerDay} lượt luyện theo chủ đề mỗi ngày</li><li>Hồ sơ năng lực của mình</li></ul></div>
      <div class="card"><h3>Vào trường của bạn</h3>
        ${J && J.status === "cho" ? `<p><span class="pill accent">Chờ duyệt</span> ${esc(J.schoolName)}, lớp ${esc(J.className)}</p>` : ""}
        ${J && J.status === "tu_choi" ? `<p><span class="pill bad">Chưa được nhận</span> ${esc(J.schoolName)}${J.note ? ": " + esc(J.note) : ""}</p>` : ""}
        <p class="small muted">${p.loai === "teacher" ? "Hiệu trưởng duyệt xong, thầy cô có đủ quyền giáo viên của trường." : "Nhà trường duyệt xong, em được dùng các khóa học và kì thi của trường."} Kết quả đã học được giữ nguyên.</p>
        <form id="join"><div class="field"><label>Tỉnh/thành phố</label><select name="prov" required><option value="">— Chọn —</option>${PROVINCES.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></div>
          <div class="field"><label>Trường</label><select name="school" required disabled><option value="">Chọn tỉnh/thành phố trước</option></select></div>
          <div class="field"><label>Lớp</label><input name="lop" placeholder="12A1" required maxlength="20"></div><button class="btn">Gửi yêu cầu</button></form></div>
    </div>
    <div class="card" style="margin-top:16px"><h3>Xóa tài khoản</h3><p class="small muted">Xóa hẳn tài khoản và toàn bộ kết quả học. Không khôi phục được.</p><button class="btn small ghost danger" id="del">Xóa tài khoản của tôi</button></div>`;
  const run = async (fn, msg) => { try { await fn(); toast(msg); render(el, ctx); } catch (e) { toast(e.message, 6000); } };
  const ph = el.querySelector("#ph");
  if (ph) ph.onsubmit = e => { e.preventDefault(); run(() => call("resendParent", { email: ph.email.value.trim() }), "Đã gửi thư cho phụ huynh."); };
  const f = el.querySelector("#join");
  f.prov.onchange = async () => {
    const list = f.prov.value ? (await getDocs(query(collection(db, "schools"), where("provinceId", "==", f.prov.value)))).docs.map(d => ({ id: d.id, name: d.data().name })) : [];
    list.sort((a, b) => a.name.localeCompare(b.name, "vi"));
    f.school.disabled = !list.length;
    f.school.innerHTML = list.length ? `<option value="">— Chọn trường —</option>` + list.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("") : `<option value="">Chưa có trường nào ở đây dùng dhs</option>`;
  };
  f.onsubmit = e => { e.preventDefault(); run(() => call("requestJoin", { schoolId: f.school.value, className: f.lop.value }), "Đã gửi yêu cầu tới nhà trường."); };
  el.querySelector("#del").onclick = async () => {
    if (!confirm("Xóa hẳn tài khoản và toàn bộ kết quả học?")) return;
    try { await call("deleteMe"); toast("Đã xóa tài khoản."); await logout(); } catch (e) { toast(e.message, 6000); }
  };
}
