import { db, collection, getDocs, getDoc, doc, query, where, call } from "../firebase.js";
import { PROVINCES, provinceName } from "../provinces.js";
import { esc, toast } from "../util.js";

// Đơn vị & hạn mức – chia hạn mức tài khoản từ cao xuống thấp: Quản trị → Sở → Trường → Lớp.
// Mỗi cấp chỉ chia cho cấp dưới trong phạm vi hạn mức mình có (máy chủ kiểm tra, xem functions/quota.js).
const CLASS_ROLES = ["teacher", "student"];
const fmt = n => Number(n || 0).toLocaleString("vi-VN");

export async function render(el, ctx) {
  const p = ctx.profile;
  const isAdmin = p.role === "admin", isProv = p.role === "province", isPrin = p.role === "principal";
  const chain = `<div class="quota-chain small">
      <span class="${isAdmin ? "on" : ""}">Quản trị hệ thống</span> → <span class="${isProv ? "on" : ""}">Sở (tỉnh/thành)</span> →
      <span class="${isPrin ? "on" : ""}">Trường</span> → <span>Lớp</span>
      <span class="muted">· Tổng cấp cho cấp dưới không vượt hạn mức của cấp trên.</span></div>`;

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản lý</div><h1>Đơn vị và hạn mức tài khoản</h1>
      <p class="muted">${isAdmin ? "Cấp hạn mức cho từng Sở (tỉnh/thành); Sở chia cho các trường, Hiệu trưởng chia cho các lớp."
        : isProv ? `Hạn mức của Sở ${esc(provinceName(p.provinceId))} do Quản trị hệ thống cấp. Sở chia cho các trường; tổng không vượt hạn mức của Sở.`
        : "Hạn mức của trường do Sở cấp. Hiệu trưởng chia cho các lớp; tổng không vượt hạn mức của trường."}</p>${chain}</div></div>
    <div id="top"></div>
    <div id="mid"></div>
    <div id="cls"></div>`;
  const $ = s => el.querySelector(s);

  let provDocs = {}, schools = [];
  async function loadProvinces() {
    if (isAdmin) provDocs = Object.fromEntries((await getDocs(collection(db, "provinces"))).docs.map(d => [d.id, d.data()]));
    else if (isProv) { const s = await getDoc(doc(db, "provinces", p.provinceId)); provDocs = { [p.provinceId]: s.exists() ? s.data() : {} }; }
  }
  async function loadSchools() {
    const q = isAdmin ? collection(db, "schools") : isProv ? query(collection(db, "schools"), where("provinceId", "==", p.provinceId)) : null;
    if (q) schools = (await getDocs(q)).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "vi"));
    else { const s = await getDoc(doc(db, "schools", p.schoolId)); schools = s.exists() ? [{ id: s.id, ...s.data() }] : []; }
  }
  // Đã chia của Sở = tổng hạn mức các trường thuộc tỉnh (máy chủ tính cùng cách).
  const allocOf = pid => schools.filter(s => s.provinceId === pid).reduce((t, s) => t + (s.quota ?? 200), 0);
  const classAlloc = s => Object.values(s.classQuota || {}).reduce((t, q) => t + q, 0);

  // ---------- Quản trị: hạn mức từng Sở ----------
  function drawProvinces() {
    if (!isAdmin) return "";
    return `<div class="card" style="margin-bottom:18px"><h3>Quản trị hệ thống cấp cho Sở (tỉnh/thành)</h3>
      <p class="small muted">Để trống = Sở chưa được cấp: Sở không tự chia được cho trường. Quản trị cấp được trực tiếp cho trường, cho lớp ở mọi cấp; khi cấp vượt, hạn mức cấp trên tự tăng cho khớp.</p>
      <div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th>Tỉnh/thành phố</th><th>Hạn mức của Sở</th><th>Đã chia cho trường</th><th>Còn lại</th><th></th></tr></thead><tbody>
      ${PROVINCES.map(x => {
        const d = provDocs[x.id] || {};
        return `<tr><td>${esc(x.name)}</td><td><input type="number" min="0" style="width:120px" data-p="${x.id}" value="${d.quota || ""}" placeholder="Chưa cấp"></td>
          <td>${fmt(allocOf(x.id))}</td><td>${d.quota ? fmt(d.quota - allocOf(x.id)) : "–"}</td><td><button class="btn small ghost" data-save="${x.id}">Lưu</button></td></tr>`;
      }).join("")}</tbody></table></div></div>`;
  }

  // ---------- Sở: hạn mức của mình ----------
  function drawProvCard() {
    if (!isProv) return "";
    const d = provDocs[p.provinceId] || {};
    if (!d.quota) return `<div class="card qb-note bad" style="margin-bottom:18px">Quản trị hệ thống chưa cấp hạn mức tài khoản cho Sở (các trường hiện có tổng ${fmt(allocOf(p.provinceId))}). Sở chưa chia thêm được cho các trường; liên hệ Quản trị hệ thống.</div>`;
    return quotaCard("Hạn mức của Sở", d.quota, allocOf(p.provinceId), "đã chia cho các trường", "còn chia được");
  }
  function quotaCard(title, quota, given, givenLabel, leftLabel, extra = "") {
    const pct = quota ? Math.min(100, given / quota * 100) : 0;
    return `<div class="card" style="margin-bottom:18px"><div class="grid four qa-stats">
      <div><div class="small muted">${title}</div><div class="qa-big">${fmt(quota)}</div></div>
      <div><div class="small muted">${givenLabel}</div><div class="qa-big">${fmt(given)}</div></div>
      <div><div class="small muted">${leftLabel}</div><div class="qa-big" style="color:${quota - given > 0 ? "var(--good)" : "var(--bad)"}">${fmt(Math.max(0, quota - given))}</div></div>
      <div>${extra}</div></div>
      <div class="progress" style="margin-top:10px"><i style="width:${pct}%"></i></div></div>`;
  }

  // ---------- Sở, Quản trị: các trường ----------
  function drawSchools() {
    if (isPrin) return "";
    const f = isAdmin ? ($("#pf")?.value || "") : "";
    const pd = isAdmin && f ? provDocs[f] || {} : null;
    const list = schools.filter(s => !f || s.provinceId === f);
    return `<div class="grid two">
      <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Trường</h3>
        ${isAdmin ? `<select id="pf" style="width:auto"><option value="">Tất cả tỉnh/thành</option>${PROVINCES.map(x => `<option value="${x.id}" ${x.id === f ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>` : ""}</div>
        ${pd ? `<p class="small">Sở ${esc(provinceName(f))}: hạn mức <b>${pd.quota ? fmt(pd.quota) : "chưa cấp"}</b>, đã chia <b>${fmt(allocOf(f))}</b>${pd.quota ? `, còn <b>${fmt(pd.quota - allocOf(f))}</b>` : ""}.</p>` : ""}
        <div class="table-wrap"><table><thead><tr><th>Trường</th>${isAdmin ? "<th>Tỉnh/thành</th>" : ""}<th>Hạn mức trường</th><th>Đã chia cho lớp</th><th>Đã cấp tài khoản</th><th></th></tr></thead><tbody>
        ${list.map(s => `<tr><td><b>${esc(s.name)}</b>${s.code ? `<div class="small muted">${esc(s.code)}</div>` : ""}</td>
          ${isAdmin ? `<td class="small">${esc(provinceName(s.provinceId))}</td>` : ""}
          <td>${fmt(s.quota ?? 200)}</td>
          <td class="small">${Object.keys(s.classQuota || {}).length ? `${fmt(classAlloc(s))} <span class="muted">(${Object.keys(s.classQuota).length} lớp)</span>` : '<span class="muted">Chưa chia</span>'}</td>
          <td><div class="progress" style="width:100px"><i style="width:${s.quota ? Math.min(100, (s.used || 0) / s.quota * 100) : 0}%"></i></div><span class="small">${fmt(s.used)} / ${fmt(s.quota ?? 200)}</span></td>
          <td><div class="row" style="gap:6px"><button class="btn small ghost" data-edit="${s.id}">Sửa</button><button class="btn small ghost" data-cls="${s.id}">Các lớp</button>
            ${isAdmin || !(s.used || 0) ? `<button class="btn small ghost" data-del="${s.id}" style="color:var(--bad)">Xóa</button>` : ""}</div></td></tr>`).join("") || `<tr><td colspan="6" class="muted">Chưa có trường.</td></tr>`}
        </tbody></table></div></div>
      <form class="card" id="sf"><h3 id="sfTitle">Thêm trường</h3>
        <input type="hidden" name="id">
        <div class="field"><label>Tỉnh/thành phố</label><select name="provinceId" ${isAdmin ? "" : "disabled"}>${PROVINCES.map(x => `<option value="${x.id}" ${x.id === (f || p.provinceId) ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
        <div class="field"><label>Tên trường</label><input name="name" required placeholder="Trường THPT …"></div>
        <div class="grid two">
          <div class="field"><label>Mã viết tắt (tiền tố tên đăng nhập)</label><input name="code" placeholder="thpta" pattern="[a-z0-9]{2,12}"></div>
          <div class="field"><label>Hạn mức tài khoản của trường</label><input name="quota" type="number" min="0" value="100"></div>
        </div>
        <p class="small muted" id="sHint"></p>
        <p class="error" id="sErr"></p>
        <div class="row"><button class="btn">Lưu trường</button><button type="button" class="btn ghost" id="sReset">Thêm mới</button></div>
      </form></div>`;
  }

  function hint() {
    const f = $("#sf"); if (!f) return;
    const pid = isAdmin ? f.provinceId.value : p.provinceId, d = provDocs[pid] || {};
    const cur = f.id.value ? (schools.find(s => s.id === f.id.value)?.quota ?? 200) : 0;
    $("#sHint").textContent = d.quota ? `Sở ${provinceName(pid)} còn chia được ${fmt(d.quota - allocOf(pid) + cur)} tài khoản cho trường này.` : isAdmin ? `Sở ${provinceName(pid)} chưa được cấp hạn mức.` : "";
  }

  // ---------- Lớp của một trường ----------
  let clsState = null;
  async function openClasses(id) {
    const s = schools.find(x => x.id === id);
    if (!s) return;
    $("#cls").innerHTML = `<div class="card" style="margin-top:18px"><p class="muted">Đang tải các lớp…</p></div>`;
    const q = isProv ? query(collection(db, "users"), where("provinceId", "==", p.provinceId), where("schoolId", "==", s.id))
      : query(collection(db, "users"), where("schoolId", "==", s.id));
    let used = {}, principals = 0;
    try {
      (await getDocs(q)).docs.forEach(d => { const u = d.data(); if (CLASS_ROLES.includes(u.role) && u.className) used[u.className] = (used[u.className] || 0) + 1; else principals++; });
    } catch (e) { toast("Không đọc được danh sách tài khoản: " + e.message, 5000); }
    const quotas = { ...(s.classQuota || {}) };
    const names = [...new Set([...Object.keys(quotas), ...Object.keys(used)])].sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
    clsState = { s, used, quotas, names };
    drawClasses();
    if (!isPrin) $("#cls").scrollIntoView({ behavior: "smooth" });
  }

  function drawClasses() {
    const { s, used, quotas, names } = clsState;
    const quota = s.quota ?? 200;
    const alloc = Object.values(quotas).reduce((t, v) => t + (Number(v) || 0), 0);
    const inAlloc = Object.keys(quotas).reduce((t, c) => t + (used[c] || 0), 0);
    const reserved = Math.max(0, (s.used || 0) - inAlloc);
    const left = quota - reserved - alloc;
    $("#cls").innerHTML = `
      ${isPrin ? quotaCard(`Hạn mức của trường (Sở cấp)`, quota, alloc + reserved, "đã chia cho lớp + ngoài lớp", "còn chia được",
        `<div class="small muted">Đã cấp tài khoản</div><div class="qa-big">${fmt(s.used)}</div>`) : ""}
      <div class="card" ${isPrin ? "" : 'style="margin-top:18px"'}>
        <div class="row" style="justify-content:space-between"><h3 style="margin:0">${isPrin ? "Chia hạn mức cho các lớp" : `Các lớp – ${esc(s.name)}`}</h3>
          <span class="small" id="clsTotals">${totalsHtml()}</span></div>
        <p class="small muted">${Object.keys(s.classQuota || {}).length ? "Giáo viên, học sinh chỉ được cấp tài khoản vào lớp có hạn mức và còn suất." : "Trường chưa chia hạn mức theo lớp: tài khoản chỉ tính theo hạn mức trường. Khi lưu bảng dưới, các lớp chưa có hạn mức sẽ không cấp thêm tài khoản được."}
          Hiệu trưởng chỉ tính vào hạn mức trường. Để trống hạn mức một lớp = bỏ lớp đó khỏi bảng chia.</p>
        <div class="table-wrap"><table class="qa-mini"><thead><tr><th>Lớp</th><th class="c">Đang có tài khoản</th><th class="c">Hạn mức lớp</th><th class="c">Còn trống</th></tr></thead><tbody>
          ${names.map(c => `<tr><td><b>${esc(c)}</b></td><td class="c">${fmt(used[c])}</td>
            <td class="c"><input type="number" min="${used[c] || 0}" data-c="${esc(c)}" value="${quotas[c] ?? ""}" placeholder="–" style="width:90px"></td>
            <td class="c" data-left="${esc(c)}">${leftCell(c)}</td></tr>`).join("") || `<tr><td colspan="4" class="muted">Chưa có lớp. Thêm lớp ở dưới.</td></tr>`}
        </tbody></table></div>
        <div class="row" style="margin-top:10px">
          <input id="newCls" placeholder="Thêm lớp, ví dụ 10A1 (nhiều lớp: 10A1, 10A2, 10A3)" style="width:300px">
          <input id="newClsQ" type="number" min="0" placeholder="Hạn mức mỗi lớp" style="width:150px">
          <button class="btn small ghost" id="addCls">Thêm</button>
          <span style="flex:1"></span>
          <button class="btn" id="saveCls">Lưu hạn mức lớp</button>
        </div>
        <p class="error" id="cErr"></p>
      </div>`;
    $("#cls").querySelectorAll("[data-c]").forEach(inp => inp.oninput = () => { clsState.quotas[inp.dataset.c] = inp.value === "" ? "" : Number(inp.value); drawTotals(); });
    $("#addCls").onclick = () => {
      const list = $("#newCls").value.split(/[,;]/).map(x => x.trim().replace(/\s+/g, " ")).filter(Boolean);
      const v = $("#newClsQ").value;
      if (!list.length) return;
      for (const c of list) { if (!clsState.names.includes(c)) clsState.names.push(c); if (v !== "") clsState.quotas[c] = Number(v); }
      clsState.names.sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
      drawClasses();
    };
    $("#saveCls").onclick = saveClasses;
  }
  // Cập nhật tổng tại chỗ (không vẽ lại bảng để ô đang gõ không mất con trỏ).
  function totalsHtml() {
    const { s, used, quotas } = clsState;
    const quota = s.quota ?? 200;
    const alloc = Object.values(quotas).reduce((t, v) => t + (Number(v) || 0), 0);
    const inAlloc = Object.keys(quotas).filter(c => quotas[c] !== "").reduce((t, c) => t + (used[c] || 0), 0);
    const reserved = Math.max(0, (s.used || 0) - inAlloc);
    const left = quota - reserved - alloc;
    return `Trường: <b>${fmt(quota)}</b> · Ngoài lớp (hiệu trưởng, lớp chưa phân): <b>${fmt(reserved)}</b> · Đã chia cho lớp: <b>${fmt(alloc)}</b> · Còn: <b style="color:${left >= 0 ? "var(--good)" : "var(--bad)"}">${left >= 0 ? fmt(left) : "vượt " + fmt(-left)}</b>`;
  }
  function leftCell(c) {
    const { used, quotas } = clsState, q = quotas[c];
    if (q === undefined || q === "") return "–";
    const v = q - (used[c] || 0);
    return v >= 0 ? fmt(v) : `<span style="color:var(--bad)">thiếu ${fmt(-v)}</span>`;
  }
  function drawTotals() {
    $("#clsTotals").innerHTML = totalsHtml();
    $("#cls").querySelectorAll("[data-left]").forEach(td => { td.innerHTML = leftCell(td.dataset.left); });
  }

  async function saveClasses() {
    const { s, quotas } = clsState;
    const clean = Object.fromEntries(Object.entries(quotas).filter(([, v]) => v !== "" && v !== null && v !== undefined));
    const btn = $("#saveCls"); btn.disabled = true; $("#cErr").textContent = "";
    try {
      const r = await call("setClassQuotas", { schoolId: s.id, quotas: clean });
      toast("Đã lưu hạn mức các lớp." + (r.schoolQuotaRaisedTo ? ` Hạn mức trường tăng lên ${fmt(r.schoolQuotaRaisedTo)}.` : "") + (r.provinceQuotaRaisedTo ? ` Hạn mức Sở tăng lên ${fmt(r.provinceQuotaRaisedTo)}.` : ""), 6000);
      await loadSchools();
      drawAll();
      await openClasses(s.id);
    } catch (e) { $("#cErr").textContent = e.message; btn.disabled = false; }
  }

  // ---------- Vẽ và gắn sự kiện ----------
  function drawAll() {
    $("#top").innerHTML = drawProvinces() + drawProvCard();
    $("#mid").innerHTML = drawSchools();
    el.querySelectorAll("[data-save]").forEach(b => b.onclick = async () => {
      const id = b.dataset.save, v = el.querySelector(`[data-p="${id}"]`).value;
      try { await call("upsertProvince", { id, name: provinceName(id), quota: Number(v) || 0 }); toast("Đã lưu hạn mức của Sở."); await loadProvinces(); drawAll(); }
      catch (e) { toast(e.message, 6000); }
    });
    const pf = $("#pf"); if (pf) pf.onchange = () => { $("#mid").innerHTML = drawSchools(); wireSchools(); };
    wireSchools();
  }
  function wireSchools() {
    const f = $("#sf"); if (!f) return;
    el.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => {
      const s = schools.find(x => x.id === b.dataset.edit);
      f.id.value = s.id; f.provinceId.value = s.provinceId; f.name.value = s.name; f.code.value = s.code || ""; f.quota.value = s.quota ?? 200;
      $("#sfTitle").textContent = "Sửa trường"; hint();
    });
    el.querySelectorAll("[data-cls]").forEach(b => b.onclick = () => openClasses(b.dataset.cls));
    // Xóa trường: bấm hai lần để xác nhận; trường còn tài khoản thì chỉ Quản trị xóa được (xóa luôn các tài khoản).
    el.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      const s = schools.find(x => x.id === b.dataset.del), n = s.used || 0;
      if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = n ? `Bấm lần nữa: xóa trường và ${n} tài khoản` : "Bấm lần nữa để xóa"; return; }
      b.disabled = true;
      try {
        const r = await call("deleteSchool", { id: s.id, withUsers: n > 0 });
        toast(`Đã xóa ${s.name}${r.deletedUsers ? ` và ${r.deletedUsers} tài khoản` : ""}. Hạn mức trả lại cho Sở.`, 5000);
        if (clsState && clsState.s.id === s.id) { clsState = null; $("#cls").innerHTML = ""; }
        await Promise.all([loadProvinces(), loadSchools()]);
        drawAll();
      } catch (e) { toast(e.message, 6000); b.disabled = false; }
    });
    const pf = $("#pf"); if (pf) { const sel = $("#pf"); sel.onchange = () => { $("#mid").innerHTML = drawSchools(); wireSchools(); }; }
    f.provinceId.onchange = hint;
    $("#sReset").onclick = () => { f.reset(); f.id.value = ""; $("#sfTitle").textContent = "Thêm trường"; if (!isAdmin) f.provinceId.value = p.provinceId; hint(); };
    f.onsubmit = async e => {
      e.preventDefault();
      const err = $("#sErr"); err.textContent = "";
      try {
        const r = await call("upsertSchool", { id: f.id.value || undefined, provinceId: isAdmin ? f.provinceId.value : p.provinceId, name: f.name.value, code: f.code.value, quota: f.quota.value });
        toast("Đã lưu trường." + (r.provinceQuotaRaisedTo ? ` Hạn mức Sở ${provinceName(isAdmin ? f.provinceId.value : p.provinceId)} tăng lên ${fmt(r.provinceQuotaRaisedTo)}.` : ""), 6000);
        await Promise.all([loadProvinces(), loadSchools()]);
        drawAll();
      } catch (ex) { err.textContent = ex.message; }
    };
    hint();
  }

  await Promise.all([loadProvinces(), loadSchools()]);
  drawAll();
  if (isPrin) {
    if (!schools.length) { $("#cls").innerHTML = `<div class="card"><p class="muted">Không tìm thấy trường của tài khoản này.</p></div>`; return; }
    await openClasses(p.schoolId);
  }
}
