// Ô chọn trường phụ thuộc: THPT = Tỉnh → Trường; THCS = Tỉnh → Phường/Xã → Trường.
// Ô tên trường gợi ý theo chữ đang gõ (không cần dấu) từ danh mục và các trường đang dùng dhs; không có thì giữ tên tự nhập.
import { signup } from "./backend.js";
import { esc, toast } from "./util.js";
import { PROVINCES } from "./provinces.js";
import { plain, timTruong, trungTen, mucTruong } from "./school-search.js";
export { plain };

export const bare = n => n.replace(/^(Thành phố|Tỉnh) /, "");
let wards = null;
export const loadWards = () => (wards = wards || fetch("data/xa-phuong.json").then(r => { if (!r.ok) throw new Error("Chưa tải được danh sách phường/xã."); return r.json(); }).then(j => j.xa).catch(e => { wards = null; throw e; }));
export const provinceOptions = sel => [...PROVINCES].sort((a, b) => bare(a.name).localeCompare(bare(b.name), "vi")).map(p => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(bare(p.name))}</option>`).join("");
export const pickerHtml = () => `<div data-truong>
  <div class="field"><label>Cấp học</label><div class="row" style="gap:8px;flex-wrap:nowrap">
    <label class="opt" style="flex:1"><input type="radio" name="cap" value="thpt" required> <span>THPT</span></label>
    <label class="opt" style="flex:1"><input type="radio" name="cap" value="thcs"> <span>THCS</span></label></div></div>
  <div data-buoc="tinh" class="field hidden"><label for="tinh">Tỉnh/thành phố</label><select id="tinh" name="tinh"><option value="">— Chọn —</option>${provinceOptions()}</select></div>
  <div data-buoc="xa" class="field hidden"><label for="xa">Phường/xã của trường</label><input type="search" data-loc="xa" class="hidden" placeholder="Gõ để tìm nhanh" aria-label="Tìm phường, xã" style="margin-bottom:6px"><select id="xa" name="xa"></select></div>
  <div data-buoc="truong" class="field hidden goi-y-o"><label for="tenTruong">Tên trường</label>
    <input id="tenTruong" name="tenTruong" maxlength="120" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="goiYTruong" aria-describedby="ghiTruong" placeholder="Gõ vài chữ rồi chọn, ví dụ: chu van an">
    <div id="goiYTruong" class="goi-y hidden" role="listbox" aria-label="Trường gợi ý"></div><p id="ghiTruong" class="small muted" data-ghi role="status" style="margin:6px 0 0"></p></div></div>`;

// Ô chọn có tìm nhanh: gõ không dấu cũng tìm được.
function options(box, name, items) {
  const sel = box.querySelector(`[name=${name}]`), loc = box.querySelector(`[data-loc=${name}]`);
  const draw = () => {
    const q = plain(loc.value).split(/\s+/).filter(Boolean), keep = sel.value;
    const hit = items.filter(x => q.every(w => x.tim.includes(w)));
    sel.innerHTML = `<option value="">— ${q.length ? `Chọn (${hit.length} kết quả)` : "Chọn"} —</option>` + hit.map(x => `<option value="${esc(x.v)}">${esc(x.t)}</option>`).join("");
    if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
    else if (keep) sel.dispatchEvent(new Event("change", { bubbles: true }));
  };
  loc.value = ""; loc.classList.toggle("hidden", items.length < 12); loc.oninput = draw; sel.value = ""; draw();
}

export function wirePicker(form) {
  const box = form.querySelector("[data-truong]"), e = form.elements;
  const step = (k, on) => { const x = box.querySelector(`[data-buoc=${k}]`); x.classList.toggle("hidden", !on); x.querySelectorAll("select, input:not([type=search])").forEach(i => { i.required = on; if (!on && i.name !== "tinh") i.value = ""; }); };
  const o = e.tenTruong, ds = box.querySelector("#goiYTruong"), ghi = box.querySelector("[data-ghi]");
  let turn = 0, items = [], hit = [], at = -1;
  const dong = () => { ds.classList.add("hidden"); o.setAttribute("aria-expanded", "false"); o.removeAttribute("aria-activedescendant"); at = -1; };
  const chon = x => { o.value = x.ten; o.dataset.xa = x.xa; o.dataset.chon = "1"; ghi.textContent = "✓ " + x.t; dong(); };
  function goiY() {
    const q = o.value.trim(), dung = trungTen(items, q);
    delete o.dataset.chon; if (dung) { o.dataset.chon = "1"; o.dataset.xa = dung.xa; }
    hit = timTruong(items, q); at = -1;
    ds.innerHTML = hit.slice(0, 50).map((x, i) => `<div role="option" id="gy${i}" data-i="${i}" aria-selected="false">${esc(x.t)}</div>`).join("");
    const mo = !!hit.length; ds.classList.toggle("hidden", !mo); o.setAttribute("aria-expanded", String(mo));
    ghi.textContent = !items.length ? "Hệ thống chưa có trường ở đây. Nhập đúng tên ghi trên biển trường." : dung ? "✓ " + dung.t : !q ? "Gõ tên trường, không cần dấu." : mo ? `Có ${hit.length} trường khớp. Chọn trường của bạn trong danh sách.` : "Không thấy trường này trong hệ thống. Kiểm tra lại tên; nếu đúng thì cứ tiếp tục, quản trị viên sẽ bổ sung.";
  }
  const den = i => {
    const op = [...ds.children]; if (!op.length) return;
    at = (i + op.length) % op.length; op.forEach((x, j) => x.setAttribute("aria-selected", String(j === at)));
    op[at].scrollIntoView({ block: "nearest" }); o.setAttribute("aria-activedescendant", "gy" + at);
  };
  o.addEventListener("input", goiY);
  o.addEventListener("focus", () => { if (!o.dataset.chon) goiY(); });
  o.addEventListener("blur", dong);
  o.addEventListener("keydown", ev => {
    const mo = !ds.classList.contains("hidden");
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); if (!mo) goiY(); den(ev.key === "ArrowDown" ? at + 1 : at < 0 ? -1 : at - 1); }
    else if (ev.key === "Enter" && mo && at >= 0) { ev.preventDefault(); chon(hit[at]); }
    else if (ev.key === "Escape" && mo) { ev.preventDefault(); dong(); }
  });
  ds.addEventListener("mousedown", ev => ev.preventDefault()); // giữ con trỏ ở ô nhập khi bấm hoặc cuộn danh sách
  ds.addEventListener("click", ev => { const x = ev.target.closest("[data-i]"); if (x) chon(hit[x.dataset.i]); });
  const xoaTruong = () => { items = []; delete o.dataset.chon; delete o.dataset.xa; ghi.textContent = ""; dong(); step("truong", false); };
  async function schools() {
    const my = ++turn, cap = e.cap.value, tinh = e.tinh.value, xa = e.xa.value;
    xoaTruong();
    if (!cap || !tinh || (cap === "thcs" && !xa)) return;
    let list = [], loi = "";
    try { list = await signup.schools(cap === "thcs" ? { tinh, cap, xa } : { tinh, cap }); } catch (ex) { loi = ex.message + " Nhập đúng tên ghi trên biển trường."; }
    const ten = Object.fromEntries(((await loadWards().catch(() => ({})))[tinh] || []));
    if (my !== turn) return;
    items = mucTruong(list, ten); step("truong", true);
    ghi.textContent = loi || (items.length ? "Gõ tên trường, không cần dấu." : "Hệ thống chưa có trường ở đây. Nhập đúng tên ghi trên biển trường.");
  }
  async function tinhDoi() {
    turn++; step("xa", false); xoaTruong();
    step("tinh", !!e.cap.value);
    if (e.cap.value !== "thcs" || !e.tinh.value) return schools();
    const my = turn;
    try {
      const w = (await loadWards())[e.tinh.value] || [];
      if (my !== turn) return;
      options(box, "xa", w.map(x => ({ v: x[0], t: x[1], tim: plain(x[1]) }))); step("xa", true);
    } catch (ex) { toast(ex.message, 6000); }
  }
  box.addEventListener("change", ev => {
    const k = ev.target.name;
    if (k === "cap" || k === "tinh") tinhDoi();
    else if (k === "xa") schools();
  });
}
export function readPicker(form) {
  const e = form.elements, o = e.tenTruong, chon = o.dataset.chon === "1";
  return { cap: e.cap.value, tinh: e.tinh.value, xa: (chon && o.dataset.xa) || e.xa.value, ten: o.value.trim(), tuNhap: !chon };
}
