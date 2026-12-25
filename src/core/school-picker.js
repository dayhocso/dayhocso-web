// Ô chọn trường phụ thuộc: THPT = Tỉnh → Trường; THCS = Tỉnh → Phường/Xã → Trường.
// Trường không có trong danh mục (hoặc danh mục chưa có tỉnh, xã đó) thì người dùng tự nhập tên.
import { signup } from "./backend.js";
import { esc } from "./util.js";
import { PROVINCES } from "./provinces.js";

export const bare = n => n.replace(/^(Thành phố|Tỉnh) /, "");
export const plain = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
let wards = null;
export const loadWards = () => (wards = wards || fetch("data/xa-phuong.json").then(r => { if (!r.ok) throw new Error("Chưa tải được danh sách phường/xã."); return r.json(); }).then(j => j.xa).catch(e => { wards = null; throw e; }));
export const provinceOptions = sel => [...PROVINCES].sort((a, b) => bare(a.name).localeCompare(bare(b.name), "vi")).map(p => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(bare(p.name))}</option>`).join("");
const KHAC = "__khac";

export const pickerHtml = () => `<div data-truong>
  <div class="field"><label>Cấp học</label><div class="row" style="gap:8px;flex-wrap:nowrap">
    <label class="opt" style="flex:1"><input type="radio" name="cap" value="thpt" required> <span>THPT</span></label>
    <label class="opt" style="flex:1"><input type="radio" name="cap" value="thcs"> <span>THCS</span></label></div></div>
  <div data-buoc="tinh" class="field hidden"><label for="tinh">Tỉnh/thành phố</label><select id="tinh" name="tinh"><option value="">— Chọn —</option>${provinceOptions()}</select></div>
  <div data-buoc="xa" class="field hidden"><label for="xa">Phường/xã của trường</label><input type="search" data-loc="xa" class="hidden" placeholder="Gõ để tìm nhanh" aria-label="Tìm phường, xã" style="margin-bottom:6px"><select id="xa" name="xa"></select></div>
  <div data-buoc="truong" class="field hidden"><label for="truong">Trường</label><input type="search" data-loc="truong" class="hidden" placeholder="Gõ để tìm nhanh" aria-label="Tìm trường" style="margin-bottom:6px"><select id="truong" name="truong"></select></div>
  <div data-buoc="khac" class="field hidden"><label for="tenTruong">Tên trường</label><input id="tenTruong" name="tenTruong" maxlength="120" placeholder="Ví dụ: THCS Nguyễn Trãi" autocomplete="off"><p class="small muted" data-ghi style="margin:6px 0 0"></p></div></div>`;

// Ô chọn có tìm nhanh: gõ không dấu cũng tìm được.
function options(box, name, items, last = "") {
  const sel = box.querySelector(`[name=${name}]`), loc = box.querySelector(`[data-loc=${name}]`);
  const draw = () => {
    const q = plain(loc.value).split(/\s+/).filter(Boolean), keep = sel.value;
    const hit = items.filter(x => q.every(w => x.tim.includes(w)));
    sel.innerHTML = `<option value="">— ${q.length ? `Chọn (${hit.length} kết quả)` : "Chọn"} —</option>` + hit.map(x => `<option value="${esc(x.v)}">${esc(x.t)}</option>`).join("") + last;
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
    else if (keep) sel.dispatchEvent(new Event("change", { bubbles: true }));
  };
  loc.value = ""; loc.classList.toggle("hidden", items.length < 12); loc.oninput = draw; sel.value = ""; draw();
}

export function wirePicker(form) {
  const box = form.querySelector("[data-truong]"), e = form.elements;
  const step = (k, on) => { const x = box.querySelector(`[data-buoc=${k}]`); x.classList.toggle("hidden", !on); x.querySelectorAll("select, input:not([type=search])").forEach(i => { i.required = on; if (!on && i.name !== "tinh") i.value = ""; }); };
  let turn = 0;
  async function schools() {
    const my = ++turn, cap = e.cap.value, tinh = e.tinh.value, xa = e.xa.value;
    step("truong", false); step("khac", false);
    if (!cap || !tinh || (cap === "thcs" && !xa)) return;
    let list = [], loi = "";
    try { list = await signup.schools(cap === "thcs" ? { tinh, cap, xa } : { tinh, cap }); } catch (ex) { loi = ex.message + " "; }
    if (my !== turn) return;
    const ghi = box.querySelector("[data-ghi]");
    if (!list.length) { ghi.textContent = loi + "Danh mục chưa có trường ở đây. Nhập đúng tên ghi trên biển trường."; step("khac", true); return; }
    ghi.textContent = "Nhập đúng tên ghi trên biển trường. Quản trị viên sẽ bổ sung vào danh mục.";
    // Trùng tên trong tỉnh thì ghi thêm phường, xã để phân biệt.
    const n = {}; list.forEach(s => { n[s.ten] = (n[s.ten] || 0) + 1; });
    const ten = Object.fromEntries(((await loadWards().catch(() => ({})))[tinh] || []));
    if (my !== turn) return;
    options(box, "truong", list.map(s => { const t = n[s.ten] > 1 ? `${s.ten} (${ten[s.xa] || s.xa})` : s.ten; return { v: s.xa + "|" + s.ten, t, tim: plain(t) }; }), `<option value="${KHAC}">Không thấy trường của tôi</option>`);
    step("truong", true);
  }
  async function tinhDoi() {
    turn++; step("xa", false); step("truong", false); step("khac", false);
    step("tinh", !!e.cap.value);
    if (e.cap.value !== "thcs" || !e.tinh.value) return schools();
    const my = turn;
    try {
      const w = (await loadWards())[e.tinh.value] || [];
      if (my !== turn) return;
      options(box, "xa", w.map(x => ({ v: x[0], t: x[1], tim: plain(x[1]) }))); step("xa", true);
    } catch (ex) { box.querySelector("[data-ghi]").textContent = ex.message; }
  }
  box.addEventListener("change", ev => {
    const k = ev.target.name;
    if (k === "cap" || k === "tinh") tinhDoi();
    else if (k === "xa") schools();
    else if (k === "truong") step("khac", ev.target.value === KHAC);
  });
}
export function readPicker(form) {
  const e = form.elements, v = e.truong.value, at = v.indexOf("|"), chon = v && v !== KHAC;
  return { cap: e.cap.value, tinh: e.tinh.value, xa: chon ? v.slice(0, at) : e.xa.value, ten: chon ? v.slice(at + 1) : e.tenTruong.value, tuNhap: !chon };
}
