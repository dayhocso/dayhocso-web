import { db, collection, query, where, orderBy, limit, startAfter, getDocs } from "../core/backend.js";
import { esc, downloadCSV } from "../core/util.js";
import { ROLE_LABEL } from "../core/provinces.js";

// Nhật ký hệ thống (Công văn 8709/BGDĐT-QLCL, Phụ lục IV mục 1): ghi lại hoạt động người dùng,
// đặc biệt các hoạt động có nguy cơ ảnh hưởng đến minh bạch, khách quan, công bằng của kiểm tra, đánh giá.
// Chỉ máy chủ ghi; không ai sửa, xóa. Quản trị xem toàn hệ thống, Sở xem trong tỉnh, Hiệu trưởng xem trong trường.
const GROUPS = {
  "": "Mọi sự kiện",
  login: "Đăng nhập, đăng xuất",
  risk: "Có nguy cơ (vi phạm, bị từ chối, mất mạng, phím bị chặn, màn hình phụ, đình chỉ)",
  exam: "Kì thi",
  user: "Tài khoản, đơn vị, hạn mức",
  bank: "Ngân hàng câu hỏi"
};
const TYPE = {
  login: "Đăng nhập", logout: "Đăng xuất",
  "account.register": "Tự đăng ký", "account.resetByEmail": "Đặt lại mật khẩu qua email", "account.joinAccept": "Nhận vào trường", "account.joinReject": "Từ chối vào trường",
  "account.deviceLimit": "Quá số thiết bị", "account.examBlocked": "Đăng nhập khi đang thi", "account.signOutAll": "Đăng xuất mọi máy", "account.removeDevice": "Gỡ thiết bị",
  "user.create": "Tạo tài khoản", "user.resetPassword": "Đặt lại mật khẩu", "user.disable": "Khóa/mở tài khoản", "user.delete": "Xóa tài khoản", "user.courseAccess": "Cấp quyền khóa học",
  "org.province": "Hạn mức Sở", "org.school": "Thêm/sửa trường", "org.deleteSchool": "Xóa trường", "org.classQuota": "Hạn mức lớp",
  "exam.create": "Tạo kì thi", "exam.open": "Mở kì thi", "exam.close": "Đóng kì thi", "exam.join": "Vào phòng thi", "exam.submit": "Nộp bài", "exam.violation": "Vi phạm khi thi",
  "exam.help": "Cần hỗ trợ", "exam.proctor": "Thao tác giám thị", "exam.offline": "Mất mạng khi thi", "exam.online": "Có mạng lại", "exam.blur": "Rời cửa sổ thi",
  "exam.copy": "Sao chép/dán bị chặn", "exam.key": "Phím bị chặn", "exam.screens": "Màn hình phụ", "exam.devicecheck": "Kiểm tra máy khi vào thi", "exam.check": "Tự kiểm tra máy",
  "bank.edit": "Sửa câu hỏi", "bank.review": "Duyệt câu hỏi", "bank.import": "Nạp ngân hàng", "essay.grade": "Chấm tự luận", "page.error": "Lỗi trang"
};
const RISK = new Set(["exam.violation", "exam.offline", "exam.blur", "exam.copy", "exam.key", "exam.screens", "user.delete", "org.deleteSchool", "user.resetPassword"]);
const inGroup = (l, g) => !g || (g === "login" ? ["login", "logout"].includes(l.type)
  : g === "risk" ? RISK.has(l.type) || l.ok === false || (l.data && ["suspend", "reset", "transfer"].includes(l.data.action)) || (l.data && l.data.ok === false)
  : l.type.startsWith(g + "."));

export async function render(el, ctx) {
  const p = ctx.profile;
  const scope = p.role === "admin" ? "toàn hệ thống" : p.role === "province" ? "trong tỉnh/thành" : "trong trường";
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản trị</div><h1>Nhật ký hệ thống</h1>
      <p class="muted">Hoạt động người dùng ${scope}: đăng nhập, tài khoản, kì thi, thao tác giám thị, vi phạm. Nhật ký do máy chủ ghi, không sửa, xóa được.</p></div>
      <button class="btn ghost" id="csv">Xuất CSV</button></div>
    <div class="card" style="margin-bottom:14px"><div class="grid three">
      <div class="field"><label>Nhóm sự kiện</label><select id="g">${Object.entries(GROUPS).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>
      <div class="field"><label>Tìm (tên, tên đăng nhập, lớp, IP, nội dung)</label><input id="q" autocomplete="off"></div>
      <div class="field"><label>Từ ngày</label><input id="from" type="date"></div>
    </div></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Sự kiện</th><th>Chi tiết</th><th>IP · trình duyệt</th></tr></thead>
      <tbody id="list"><tr><td colspan="5" class="muted">Đang tải…</td></tr></tbody></table></div>
      <div class="row" style="margin-top:10px;justify-content:space-between"><span class="small muted" id="cnt"></span><button class="btn small ghost" id="more">Tải thêm</button></div></div>`;

  const base = collection(db, "auditLogs");
  const cons = p.role === "admin" ? [] : p.role === "province" ? [where("provinceId", "==", p.provinceId)] : [where("schoolId", "==", p.schoolId)];
  let rows = [], last = null, end = false;
  async function load() {
    const q = query(base, ...cons, orderBy("at", "desc"), ...(last ? [startAfter(last)] : []), limit(300));
    const snap = await getDocs(q);
    if (snap.docs.length < 300) end = true;
    last = snap.docs[snap.docs.length - 1] || last;
    rows = rows.concat(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    draw();
  }
  const filtered = () => {
    const g = el.querySelector("#g").value, t = el.querySelector("#q").value.trim().toLowerCase(), from = el.querySelector("#from").value;
    const fromMs = from ? new Date(from + "T00:00:00").getTime() : 0;
    return rows.filter(l => inGroup(l, g) && (!fromMs || (l.at && l.at.toMillis() >= fromMs))
      && (!t || [l.name, l.username, l.className, l.ip, TYPE[l.type], detail(l)].join(" ").toLowerCase().includes(t)));
  };
  function draw() {
    const list = filtered();
    el.querySelector("#list").innerHTML = list.map(l => `<tr${l.ok === false ? ` style="color:var(--bad)"` : RISK.has(l.type) ? ` style="background:var(--accent-soft)"` : ""}>
      <td class="small">${l.at ? l.at.toDate().toLocaleString("vi-VN") : ""}</td>
      <td class="small"><b>${esc(l.name || "")}</b><div class="muted">${esc(ROLE_LABEL[l.role] || l.role || "")}${l.className ? " · " + esc(l.className) : ""}${l.username ? " · " + esc(l.username) : ""}</div></td>
      <td class="small">${esc(TYPE[l.type] || l.type)}${l.ok === false ? " (bị từ chối)" : ""}</td>
      <td class="small">${esc(detail(l))}</td>
      <td class="small muted">${esc(l.ip || "")}<div>${esc(browser(l.ua))}</div></td></tr>`).join("") || `<tr><td colspan="5" class="muted">Không có sự kiện phù hợp.</td></tr>`;
    el.querySelector("#cnt").textContent = `Hiển thị ${list.length}/${rows.length} sự kiện đã tải.`;
    el.querySelector("#more").hidden = end;
  }
  ["#g", "#q", "#from"].forEach(s => el.querySelector(s).addEventListener("input", draw));
  el.querySelector("#more").onclick = () => load();
  el.querySelector("#csv").onclick = () => downloadCSV(`nhat-ky-he-thong-${new Date().toISOString().slice(0, 10)}.csv`,
    [["Thời gian", "Họ tên", "Tên đăng nhập", "Vai trò", "Lớp", "Sự kiện", "Kết quả", "Chi tiết", "Mã kì thi", "IP", "Trình duyệt"],
      ...filtered().map(l => [l.at ? l.at.toDate().toLocaleString("vi-VN") : "", l.name, l.username, ROLE_LABEL[l.role] || l.role, l.className, TYPE[l.type] || l.type,
        l.ok === false ? "bị từ chối" : "thành công", detail(l), l.examId || "", l.ip, l.ua])]);
  try { await load(); } catch (e) { el.querySelector("#list").innerHTML = `<tr><td colspan="5" class="error">${esc(e.message)}</td></tr>`; }
}

function browser(ua = "") {
  const m = ua.match(/(Edg|OPR|Chrome|Firefox|Safari)\/(\d+)/);
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return [m ? `${m[1] === "Edg" ? "Edge" : m[1]} ${m[2]}` : "", os].filter(Boolean).join(" · ");
}

function detail(l) {
  const d = l.data || {};
  const out = [];
  if (d.error) out.push("Lỗi: " + d.error);
  if (d.method) out.push(d.method === "google" ? "bằng Google" : "bằng mật khẩu");
  if (d.name && l.type.startsWith("exam.create")) out.push(d.name);
  if (d.action) out.push(d.action);
  if (d.targetName) out.push("thí sinh " + d.targetName);
  if (d.kind) out.push(d.kind === "fullscreen" ? "thoát toàn màn hình" : "chuyển tab/ứng dụng");
  if (d.count !== undefined && d.count !== null && !Array.isArray(d.count)) out.push("số lượng " + d.count);
  if (d.created && d.created.length) out.push("tạo: " + d.created.slice(0, 10).join(", ") + (d.created.length > 10 ? "…" : ""));
  if (d.failed !== undefined && d.failed !== null) out.push(Array.isArray(d.failed) ? "không đạt: " + d.failed.join(", ") : "lỗi: " + d.failed);
  if (d.target) out.push("tài khoản " + d.target);
  if (d.reason) out.push("lý do: " + d.reason);
  if (d.minutes) out.push("+" + d.minutes + " phút");
  if (d.message) out.push(d.message);
  if (d.key) out.push(d.key);
  if (d.subject) out.push("môn " + d.subject);
  if (d.quota !== undefined) out.push("hạn mức " + d.quota);
  if (d.examId) out.push("kì thi " + d.examId);
  if (d.refused) out.push(d.refused);
  return out.join(" · ");
}
