import { db, collection, getDocs, query, where, call } from "../firebase.js";
import { PROVINCES, provinceName } from "../provinces.js";
import { esc, toast } from "../util.js";

// Đơn vị & hạn mức: Quản trị hệ thống đặt hạn mức tỉnh; Quản trị/cấp Sở tạo trường, chia hạn mức.
export async function render(el, ctx) {
  const p = ctx.profile;
  const isAdmin = p.role === "admin";
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản lý</div><h1>Đơn vị và hạn mức tài khoản</h1>
      <p class="muted">${isAdmin ? "Đặt hạn mức cho tỉnh/thành và từng trường. Hạn mức trường mặc định 200 tài khoản." : `Các trường thuộc ${esc(provinceName(p.provinceId))}. Tổng hạn mức các trường không vượt hạn mức của tỉnh.`}</p></div></div>
    ${isAdmin ? `<div class="card" style="margin-bottom:18px"><h3>Hạn mức theo tỉnh/thành</h3>
      <p class="small muted">Để trống = không giới hạn tổng (Quản trị hệ thống tự cấp cho từng trường).</p>
      <div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Tỉnh/thành phố</th><th>Hạn mức tỉnh</th><th>Đã chia cho trường</th><th></th></tr></thead><tbody id="prov"></tbody></table></div></div>` : ""}
    <div class="grid two">
      <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Trường</h3>
        ${isAdmin ? `<select id="pf" style="width:auto"><option value="">Tất cả tỉnh/thành</option>${PROVINCES.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>` : ""}</div>
        <div class="table-wrap"><table><thead><tr><th>Trường</th><th>Tỉnh/thành</th><th>Đã dùng / Hạn mức</th><th></th></tr></thead><tbody id="schools"><tr><td colspan="4" class="muted">Đang tải…</td></tr></tbody></table></div></div>
      <form class="card" id="sf"><h3 id="sfTitle">Thêm trường</h3>
        <input type="hidden" name="id">
        <div class="field"><label>Tỉnh/thành phố</label><select name="provinceId" ${isAdmin ? "" : "disabled"}>${PROVINCES.map(x => `<option value="${x.id}" ${x.id === p.provinceId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
        <div class="field"><label>Tên trường</label><input name="name" required placeholder="Trường THPT …"></div>
        <div class="grid two">
          <div class="field"><label>Mã viết tắt (dùng làm tiền tố tên đăng nhập)</label><input name="code" placeholder="thpta" pattern="[a-z0-9]{2,12}"></div>
          <div class="field"><label>Hạn mức tài khoản</label><input name="quota" type="number" min="0" value="200"></div>
        </div>
        <p class="error" id="sErr"></p>
        <div class="row"><button class="btn">Lưu trường</button><button type="button" class="btn ghost" id="sReset">Thêm mới</button></div>
      </form>
    </div>`;

  let provDocs = {};
  async function loadProvinces() {
    if (!isAdmin) return;
    const snap = await getDocs(collection(db, "provinces"));
    provDocs = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
    el.querySelector("#prov").innerHTML = PROVINCES.map(x => {
      const d = provDocs[x.id] || {};
      return `<tr><td>${esc(x.name)}</td><td><input type="number" min="0" style="width:120px" data-p="${x.id}" value="${d.quota || ""}" placeholder="Không giới hạn"></td>
        <td>${d.allocated || 0}</td><td><button class="btn small ghost" data-save="${x.id}">Lưu</button></td></tr>`;
    }).join("");
    el.querySelectorAll("[data-save]").forEach(b => b.onclick = async () => {
      const id = b.dataset.save, v = el.querySelector(`[data-p="${id}"]`).value;
      try { await call("upsertProvince", { id, name: provinceName(id), quota: Number(v) || 0 }); toast("Đã lưu hạn mức tỉnh."); loadProvinces(); }
      catch (e) { toast(e.message, 5000); }
    });
  }

  let schools = [];
  async function loadSchools() {
    const q = isAdmin ? collection(db, "schools") : query(collection(db, "schools"), where("provinceId", "==", p.provinceId));
    const snap = await getDocs(q);
    schools = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
    drawSchools();
  }
  function drawSchools() {
    const f = isAdmin ? el.querySelector("#pf").value : "";
    const list = schools.filter(s => !f || s.provinceId === f);
    el.querySelector("#schools").innerHTML = list.map(s => `<tr><td><b>${esc(s.name)}</b>${s.code ? `<div class="small muted">${esc(s.code)}</div>` : ""}</td>
      <td class="small">${esc(provinceName(s.provinceId))}</td>
      <td><div class="progress" style="width:110px"><i style="width:${s.quota ? Math.min(100, (s.used || 0) / s.quota * 100) : 0}%"></i></div><span class="small">${s.used || 0} / ${s.quota ?? 200}</span></td>
      <td><button class="btn small ghost" data-edit="${s.id}">Sửa</button></td></tr>`).join("") || `<tr><td colspan="4" class="muted">Chưa có trường.</td></tr>`;
    el.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
      const s = schools.find(x => x.id === b.dataset.edit), f = el.querySelector("#sf");
      f.id.value = s.id; f.provinceId.value = s.provinceId; f.name.value = s.name; f.code.value = s.code || ""; f.quota.value = s.quota ?? 200;
      el.querySelector("#sfTitle").textContent = "Sửa trường";
    });
  }
  if (isAdmin) el.querySelector("#pf").onchange = drawSchools;
  el.querySelector("#sReset").onclick = () => { const f = el.querySelector("#sf"); f.reset(); f.id.value = ""; el.querySelector("#sfTitle").textContent = "Thêm trường"; if (!isAdmin) f.provinceId.value = p.provinceId; };
  el.querySelector("#sf").onsubmit = async e => {
    e.preventDefault();
    const f = e.target, err = el.querySelector("#sErr");
    err.textContent = "";
    try {
      await call("upsertSchool", { id: f.id.value || undefined, provinceId: isAdmin ? f.provinceId.value : p.provinceId, name: f.name.value, code: f.code.value, quota: f.quota.value });
      toast("Đã lưu trường.");
      el.querySelector("#sReset").click();
      loadSchools(); loadProvinces();
    } catch (ex) { err.textContent = ex.message; }
  };
  await Promise.all([loadProvinces(), loadSchools()]);
}
