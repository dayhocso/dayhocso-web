// Danh mục trường cho ô chọn khi tự đăng ký: xem đã có bao nhiêu trường, nạp tệp Excel của Bộ/Sở, nhận tên trường người dùng tự nhập.
import { call } from "../core/backend.js";
import { esc, toast } from "../core/util.js";
import { PROVINCES, provinceName } from "../core/provinces.js";
import { bare, plain, provinceOptions, loadWards } from "../core/school-picker.js";

// Nhận cột theo tên tiêu đề, dùng được ngay tệp "Danh sách trường THPT" của Bộ.
const COLS = {
  tinh: ["ten tinh/tp", "ten tinh", "tinh/tp", "tinh/thanh pho", "tinh", "thanh pho", "ma tinh/tp", "ma tinh"],
  maXa: ["ma xa/phuong", "ma xa", "ma phuong/xa", "ma phuong"], xa: ["ten xa/phuong", "ten xa", "ten phuong/xa", "phuong/xa", "xa/phuong", "phuong, xa", "phuong", "xa"],
  ma: ["ma truong"], ten: ["ten truong", "truong", "ten co so giao duc", "ten don vi", "don vi"], cap: ["cap hoc", "cap", "loai truong"]
};
const head = x => plain(x).replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ").trim();
export function toRows(grid) {
  const at = grid.slice(0, 30).findIndex(r => r.some(c => COLS.ten.includes(head(c))) && r.filter(c => String(c).trim()).length >= 2);
  if (at < 0) throw new Error("Không thấy dòng tiêu đề có cột “Tên trường”.");
  const h = grid[at].map(head), idx = {};
  for (const [k, names] of Object.entries(COLS)) { const n = names.find(x => h.includes(x)); idx[k] = n === undefined ? -1 : h.indexOf(n); }
  return { cot: Object.keys(idx).filter(k => idx[k] >= 0), rows: grid.slice(at + 1).map((r, i) => ({ dong: at + i + 2, ...Object.fromEntries(Object.entries(idx).map(([k, j]) => [k, j < 0 ? "" : String(r[j] ?? "").trim()])) })).filter(r => r.ten) };
}

export async function render(el) {
  const s = await call("catalogStatus");
  const of = (t, c) => s.muc.find(x => x.tinh === t && x.cap === c);
  const sum = c => s.muc.filter(x => x.cap === c).reduce((a, x) => a + x.n, 0);
  el.innerHTML = `<div class="page-head"><div><div class="crumbs">Quản trị</div><h1>Danh mục trường</h1>
      <p class="muted">Dùng cho ô chọn trường khi tự đăng ký. Chọn trường ở đây không cấp thêm quyền; trường đã ký và hạn mức tài khoản quản lý ở mục Đơn vị.</p></div></div>
    <div class="grid two" style="margin-bottom:16px"><div class="card"><h3>THPT</h3><p style="font-size:1.6rem;margin:0"><b>${sum("thpt").toLocaleString("vi-VN")}</b> trường</p><p class="small muted">${s.muc.filter(x => x.cap === "thpt").length}/34 tỉnh, thành</p></div>
      <div class="card"><h3>THCS</h3><p style="font-size:1.6rem;margin:0"><b>${sum("thcs").toLocaleString("vi-VN")}</b> trường</p><p class="small muted">${s.muc.filter(x => x.cap === "thcs").reduce((a, x) => a + x.xa, 0).toLocaleString("vi-VN")}/3.321 phường, xã</p></div></div>
    <div class="card" style="margin-bottom:16px"><h3>Nạp danh sách trường</h3>
      <p class="small muted">Tệp Excel hoặc CSV, có dòng tiêu đề gồm: <b>Tên tỉnh</b>, <b>Mã xã/phường</b> hoặc <b>Tên xã/phường</b>, <b>Tên trường</b>; nên có <b>Mã trường</b>, <b>Cấp học</b>. Tệp “Danh sách trường THPT” của Bộ GDĐT dùng được ngay. Danh sách mới thay toàn bộ danh sách cũ của những tỉnh và cấp học có trong tệp.</p>
      <div class="row" style="gap:8px;align-items:flex-end"><div class="field" style="margin:0"><label for="lv">Cấp học của tệp</label><select id="lv"><option value="">Theo cột Cấp học, tên trường</option><option value="thpt">THPT</option><option value="thcs">THCS</option></select></div>
        <div class="field" style="margin:0"><label for="tp">Tỉnh (nếu tệp không có cột tỉnh)</label><select id="tp"><option value="">—</option>${provinceOptions()}</select></div>
        <input type="file" id="file" accept=".xlsx,.xls,.csv" aria-label="Chọn tệp"></div><div id="out" style="margin-top:12px"></div></div>
    ${s.tuNhap.length ? `<div class="card" style="margin-bottom:16px"><h3>Trường người dùng tự nhập (${s.tuNhap.length})</h3><p class="small muted">Sửa tên cho đúng rồi thêm vào danh mục. Tài khoản đã khai tên này được gắn lại theo tên mới.</p>
      ${s.tuNhap.map((t, i) => `<form class="lesson" data-i="${i}" style="flex-wrap:wrap;gap:8px"><div class="grow" style="min-width:220px"><input name="ten" value="${esc(t.ten)}" maxlength="120" aria-label="Tên trường"><div class="small muted">${t.cap.toUpperCase()} · ${esc(provinceName(t.tinh))} · ${t.n} người</div></div>
        <select name="xa" required aria-label="Phường, xã" data-tinh="${t.tinh}" style="max-width:220px"><option value="${esc(t.xa || "")}">${esc(t.xaTen || "— Phường/xã —")}</option></select><button class="btn small">Thêm</button></form>`).join("")}</div>` : ""}
    <div class="card"><h3>Theo tỉnh, thành phố</h3><div class="table-wrap"><table><thead><tr><th>Tỉnh/thành phố</th><th>THPT</th><th>THCS</th><th>Phường, xã có THCS</th><th>Nguồn</th></tr></thead><tbody>
      ${[...PROVINCES].sort((a, b) => bare(a.name).localeCompare(bare(b.name), "vi")).map(p => { const a = of(p.id, "thpt"), b = of(p.id, "thcs"); return `<tr><td>${esc(bare(p.name))}</td><td>${a ? a.n : "–"}</td><td>${b ? b.n : "–"}</td><td>${b ? b.xa : 0}/${s.tongXa[p.id]}</td><td class="small muted">${esc([...new Set([a, b].filter(Boolean).map(x => x.nguon))].join("; "))}</td></tr>`; }).join("")}</tbody></table></div></div>`;

  el.querySelectorAll("form[data-i]").forEach(f => {
    const t = s.tuNhap[+f.dataset.i];
    if (!t.xa) f.xa.onfocus = async () => { f.xa.onfocus = null; f.xa.insertAdjacentHTML("beforeend", ((await loadWards())[t.tinh] || []).map(w => `<option value="${w[0]}">${esc(w[1])}</option>`).join("")); };
    f.onsubmit = async e => { e.preventDefault(); if (!f.xa.value) { toast("Chọn phường, xã."); return; }
      try { await call("catalogAdopt", { cap: t.cap, tinh: t.tinh, xa: f.xa.value, xaCu: t.xa || "", ten: f.ten.value, tenCu: t.ten }); toast("Đã thêm vào danh mục."); render(el); } catch (ex) { toast(ex.message, 6000); } };
  });

  const out = el.querySelector("#out"), file = el.querySelector("#file"), lv = el.querySelector("#lv"), tp = el.querySelector("#tp");
  const go = async () => {
    if (!file.files[0]) return;
    out.innerHTML = `<p class="muted">Đang đọc tệp…</p>`;
    try {
      const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
      const wb = XLSX.read(await file.files[0].arrayBuffer());
      const { rows } = toRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false }));
      if (tp.value) rows.forEach(r => { r.tinh = r.tinh || tp.value; });
      const d = { rows, level: lv.value, source: file.files[0].name.replace(/\.\w+$/, "") };
      const r = await call("catalogImport", { ...d, dryRun: true });
      out.innerHTML = `<p><b>${r.tong}</b> trường ở ${r.tinh} tỉnh: ${r.thpt} THPT, ${r.thcs} THCS.${r.boQua ? ` Bỏ qua ${r.boQua} mục cũ hoặc trường nghề.` : ""}</p>
        ${r.soLoi ? `<details><summary class="error">${r.soLoi} dòng chưa nhận được, sẽ không nạp</summary><ul class="small">${r.loi.map(x => `<li>Dòng ${x.dong}: ${esc(x.ten)} – ${esc(x.loi)}</li>`).join("")}</ul></details>` : ""}
        ${r.tong ? `<button class="btn" id="ok">Nạp ${r.tong} trường</button>` : ""}`;
      const ok = out.querySelector("#ok");
      if (ok) ok.onclick = async () => { ok.disabled = true; try { await call("catalogImport", { ...d, dryRun: false }); toast("Đã nạp danh mục trường."); render(el); } catch (ex) { toast(ex.message, 6000); ok.disabled = false; } };
    } catch (ex) { out.innerHTML = `<p class="error">${esc(ex.message)}</p>`; }
  };
  file.onchange = lv.onchange = tp.onchange = go;
}
