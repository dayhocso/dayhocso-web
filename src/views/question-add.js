import { getBankSubjects, getQuestions, resetBank } from "../data.js";
import { esc, toast, fmtDate } from "../util.js";
import { renderParts } from "./quiz-ui.js";
import { MUC_DO, DANG } from "../item-analysis.js";
import {
  STATUS, EDITABLE_SUBJECTS, ANH_PHAN, newCode, validate, normStem,
  listQuestions, getQuestion, saveQuestion, review, removeQuestion
} from "../question-bank.js";

// Bổ sung câu hỏi: giáo viên, cán bộ quản lí soạn câu và gửi duyệt; Quản trị hệ thống duyệt
// (hoặc lưu thẳng). Câu đã duyệt vào ngân hàng dùng cho Thi thử, Tự đánh giá và phân tích chất lượng.
const L = "ABCD";
const blank = (mon = "toan") => ({
  id: "", mon, lop: 12, chu_de: "", muc_do: "nhan_biet", dang: "mcq", de: "",
  lua_chon: ["", "", "", ""], dap_an: null, y: [0, 1, 2, 3].map(() => ({ nd: "", dung: null })),
  short: "", sai_so: "", phan: "", loi_giai: "", ghi_chu: ""
});

export async function render(el, ctx) {
  const p = ctx.profile, admin = p.role === "admin";
  const subs = (await getBankSubjects()).filter(s => EDITABLE_SUBJECTS.includes(s.id));
  let tab = "soan", list = [], q = blank(subs[0].id), editing = null, filter = admin ? "cho_duyet" : "";

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản lý</div><h1>Bổ sung câu hỏi</h1>
      <p class="muted">Soạn câu hỏi theo định dạng đề tốt nghiệp THPT (nhiều lựa chọn, Đúng/Sai, trả lời ngắn).
      ${admin ? "Câu Quản trị hệ thống lưu được đưa thẳng vào ngân hàng; câu giáo viên gửi chờ Quản trị duyệt." : "Câu gửi lên được Quản trị hệ thống duyệt trước khi vào ngân hàng."}
      Công thức Toán viết giữa hai dấu <code>$</code>, ví dụ <code>$x^2 + 1$</code>.</p></div></div>
    <div class="tabs" id="tabs" style="margin-bottom:16px"></div>
    <div id="body"><div class="card"><p class="muted">Đang tải…</p></div></div>`;
  const $ = s => el.querySelector(s);

  async function reload() {
    try { list = await listQuestions(p, ctx.user.uid); }
    catch (e) {
      console.error(e);
      list = [];
      toast(/permission/i.test(e.message) ? "Chưa mở quyền lưu câu hỏi trên máy chủ (quy tắc Firestore)." : "Không tải được danh sách câu: " + e.message, 6000);
    }
  }

  function tabs() {
    const pending = list.filter(x => x.trang_thai === "cho_duyet").length;
    const t = [["soan", editing ? "Sửa câu " + editing.id : "Soạn câu mới"], ["ds", (admin ? "Câu bổ sung" : "Câu đã gửi") + ` (${list.length})`]];
    $("#tabs").innerHTML = t.map(([k, v]) => `<a href="#" class="tab ${tab === k ? "active" : ""}" data-t="${k}">${esc(v)}${k === "ds" && admin && pending ? ` <span class="pill accent">${pending} chờ duyệt</span>` : ""}</a>`).join("");
    $("#tabs").querySelectorAll("a").forEach(a => a.onclick = e => { e.preventDefault(); tab = a.dataset.t; draw(); });
  }

  function draw() {
    tabs();
    if (tab === "soan") drawForm(); else drawList();
  }

  // ---------- Soạn câu ----------
  const subject = () => subs.find(s => s.id === q.mon);
  const opt = (v, cur, text) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(text)}</option>`;

  function drawForm() {
    const s = subject();
    $("#body").innerHTML = `
      <div class="grid two qb-grid">
        <div class="card">
          ${editing && editing.trang_thai === "tu_choi" && editing.ly_do ? `<p class="small qb-note bad"><b>Quản trị yêu cầu sửa:</b> ${esc(editing.ly_do)}</p>` : ""}
          <div class="qb-row">
            <label>Môn<select id="fMon" ${editing ? "disabled" : ""}>${subs.map(x => opt(x.id, q.mon, x.name)).join("")}</select></label>
            <label>Lớp<select id="fLop">${[10, 11, 12].map(n => opt(n, q.lop, "Lớp " + n)).join("")}</select></label>
            <label>Dạng<select id="fDang">${["mcq", "true_false", "short_answer"].filter(d => q.mon === "toan" || d === "mcq").map(d => opt(d, q.dang, DANG[d])).join("")}</select></label>
          </div>
          <div class="qb-row">
            <label>Chủ đề<select id="fChuDe"><option value="">– Chọn chủ đề –</option>${s.topics.map(t => opt(t.id, q.chu_de, t.name)).join("")}</select></label>
            <label>Mức độ<select id="fMucDo">${Object.entries(MUC_DO).map(([k, v]) => opt(k, q.muc_do, v)).join("")}</select></label>
          </div>
          ${q.mon === "anh" ? `<label>Dùng trong đề thi thử<select id="fPhan">${Object.entries(ANH_PHAN).map(([k, v]) => opt(k, q.phan, v)).join("")}</select></label>
            <p class="small muted" style="margin-top:-4px">Câu theo đoạn văn (quảng cáo, tờ rơi, đọc hiểu) cần soạn cả nhóm, hiện vẫn bổ sung qua tệp ngân hàng.</p>` : ""}
          <label>Đề bài<textarea id="fDe" rows="4" placeholder="${q.dang === "true_false" ? "Phần dẫn chung cho 4 ý" : "Nội dung câu hỏi"}">${esc(q.de)}</textarea></label>
          <div id="fBody">${bodyFields()}</div>
          <label>Lời giải<textarea id="fLoiGiai" rows="4" placeholder="Lời giải ngắn gọn, học sinh xem sau khi làm bài">${esc(q.loi_giai)}</textarea></label>
          <label>Nguồn, ghi chú cho người duyệt <span class="muted small">(không bắt buộc)</span><input id="fGhiChu" value="${esc(q.ghi_chu)}" placeholder="Ví dụ: tự biên soạn; phỏng theo đề tham khảo 2025"></label>
          <div id="fErr"></div>
          <div class="row" style="margin-top:12px">
            <button class="btn" id="fSave">${admin ? "Lưu vào ngân hàng" : editing ? "Gửi duyệt lại" : "Gửi duyệt"}</button>
            ${editing ? `<button class="btn ghost" id="fCancel">Hủy sửa</button>` : `<button class="btn ghost" id="fClear">Xóa trắng</button>`}
          </div>
        </div>
        <div class="card qb-preview">
          <div class="row" style="justify-content:space-between"><b>Xem trước</b><span class="small muted" id="pvMeta"></span></div>
          <div id="pvWarn"></div>
          <div id="pv" class="quiz"></div>
        </div>
      </div>`;
    wireForm();
    preview();
  }

  function bodyFields() {
    if (q.dang === "mcq") return `<div class="small muted" style="margin:4px 0 6px">Phương án – chọn ô tròn ở phương án đúng</div>
      ${q.lua_chon.map((o, i) => `<div class="qb-opt"><label class="qb-key" title="Đáp án đúng"><input type="radio" name="fKey" value="${i}" ${q.dap_an === i ? "checked" : ""}><b>${L[i]}</b></label>
        <input data-o="${i}" value="${esc(o)}" placeholder="Phương án ${L[i]}"></div>`).join("")}`;
    if (q.dang === "true_false") return `<div class="small muted" style="margin:4px 0 6px">4 ý, mỗi ý chọn Đúng hoặc Sai</div>
      ${q.y.map((y, i) => `<div class="qb-opt"><b class="qb-key">${"abcd"[i]})</b><input data-y="${i}" value="${esc(y.nd)}" placeholder="Ý ${"abcd"[i]}">
        <select data-yd="${i}" style="width:auto">${opt("", y.dung === null ? "" : y.dung, "Đ/S?")}${opt("true", y.dung, "Đúng")}${opt("false", y.dung, "Sai")}</select></div>`).join("")}`;
    return `<div class="qb-row">
      <label>Đáp số <span class="small muted">(tối đa 4 kí tự; nhiều đáp số chấp nhận, ngăn bằng dấu ;)</span><input id="fShort" value="${esc(q.short)}" placeholder="Ví dụ: 2,5 hoặc -12"></label>
      <label style="max-width:160px">Sai số cho phép<input id="fSaiSo" value="${esc(q.sai_so)}" inputmode="decimal" placeholder="0"></label></div>`;
  }

  function read() {
    const v = id => { const x = $("#" + id); return x ? x.value : ""; };
    q.lop = Number(v("fLop")) || 12;
    q.dang = v("fDang") || q.dang;
    q.chu_de = v("fChuDe");
    q.muc_do = v("fMucDo");
    q.phan = q.mon === "anh" ? v("fPhan") : "";
    q.de = v("fDe");
    q.loi_giai = v("fLoiGiai");
    q.ghi_chu = v("fGhiChu");
    el.querySelectorAll("[data-o]").forEach(x => { q.lua_chon[+x.dataset.o] = x.value; });
    const k = el.querySelector("input[name=fKey]:checked");
    if (q.dang === "mcq") q.dap_an = k ? Number(k.value) : null;
    el.querySelectorAll("[data-y]").forEach(x => { q.y[+x.dataset.y].nd = x.value; });
    el.querySelectorAll("[data-yd]").forEach(x => { q.y[+x.dataset.yd].dung = x.value === "" ? null : x.value === "true"; });
    if ($("#fShort")) { q.short = v("fShort"); q.sai_so = v("fSaiSo"); }
  }

  // Câu theo định dạng ngân hàng từ dữ liệu trên biểu mẫu.
  function item() {
    const out = { ...q, id: q.id || "XEM-TRUOC", de: q.de.trim(), loi_giai: q.loi_giai.trim() };
    if (q.dang === "mcq") out.lua_chon = q.lua_chon.map(x => x.trim());
    if (q.dang === "true_false") out.y = q.y.map(y => ({ nd: y.nd.trim(), dung: y.dung }));
    if (q.dang === "short_answer") {
      out.dap_an = q.short.split(";").map(x => x.trim().replace(",", ".")).filter(Boolean);
      out.sai_so = q.sai_so.trim().replace(",", ".");
    }
    return out;
  }

  let bankStems = null;
  async function stems() {
    if (!bankStems) bankStems = getQuestions(q.mon).then(b => new Map(b.filter(x => x.de).map(x => [normStem(x.de), x.id]))).catch(() => new Map());
    return bankStems;
  }

  let pvTimer;
  function preview() {
    const it = item();
    $("#pvMeta").textContent = [(subject().topics.find(t => t.id === it.chu_de) || {}).name, MUC_DO[it.muc_do]].filter(Boolean).join(" · ");
    const pv = $("#pv");
    if (!it.de) { pv.innerHTML = `<p class="muted small">Nhập đề bài để xem câu hỏi như học sinh thấy khi xem lại bài (có đáp án, lời giải).</p>`; }
    else {
      const show = { ...it };
      if (show.dang === "mcq") show.lua_chon = show.lua_chon.map((x, i) => x || `(phương án ${L[i]})`);
      if (show.dang === "true_false") show.y = show.y.map((y, i) => ({ nd: y.nd || `(ý ${"abcd"[i]})`, dung: !!y.dung }));
      renderParts(pv, [{ items: [show] }], {}, { review: true });
    }
    stems().then(m => {
      const dup = it.de && m.get(normStem(it.de));
      $("#pvWarn").innerHTML = dup && dup !== q.id ? `<p class="small qb-note bad">Đề bài trùng với câu <b>${esc(dup)}</b> đã có trong ngân hàng.</p>` : "";
    });
  }

  function wireForm() {
    const redraw = () => { read(); drawForm(); };
    $("#fMon").onchange = () => { const m = $("#fMon").value; q = blank(m); bankStems = null; drawForm(); };
    $("#fDang").onchange = redraw;
    const live = () => { clearTimeout(pvTimer); pvTimer = setTimeout(() => { read(); preview(); }, 250); };
    // Gán thẳng (không addEventListener) để vẽ lại biểu mẫu không cộng dồn trình xử lí.
    $("#body").oninput = live;
    $("#body").onchange = e => { if (!["fMon", "fDang"].includes(e.target.id)) live(); };
    if ($("#fClear")) $("#fClear").onclick = () => { q = blank(q.mon); drawForm(); };
    if ($("#fCancel")) $("#fCancel").onclick = () => { editing = null; q = blank(q.mon); draw(); };
    $("#fSave").onclick = save;
  }

  async function save() {
    read();
    const it = item();
    const errs = validate(it);
    $("#fErr").innerHTML = errs.length ? `<ul class="qa-flags">${errs.map(x => `<li class="bad">${esc(x)}</li>`).join("")}</ul>` : "";
    if (errs.length) return;
    const btn = $("#fSave");
    btn.disabled = true;
    try {
      if (!it.id || it.id === "XEM-TRUOC") it.id = newCode(it.mon, it.lop);
      await saveQuestion(it, ctx, editing);
      resetBank(it.mon);
      bankStems = null;
      toast(admin ? `Đã lưu ${it.id} vào ngân hàng.` : `Đã gửi ${it.id}, chờ Quản trị duyệt.`, 4000);
      const mon = q.mon;
      editing = null;
      q = blank(mon);
      // Giữ chủ đề, mức độ, dạng để soạn tiếp câu cùng loại.
      Object.assign(q, { chu_de: it.chu_de, muc_do: it.muc_do, dang: it.dang, lop: it.lop, phan: it.phan || "" });
      await reload();
      draw();
    } catch (e) {
      console.error(e);
      btn.disabled = false;
      $("#fErr").innerHTML = `<p class="error">${/permission/i.test(e.message) ? "Máy chủ chưa cho phép lưu câu hỏi. Cần cập nhật quy tắc Firestore (xem README)." : "Không lưu được: " + esc(e.message)}</p>`;
    }
  }

  function edit(x) {
    editing = x;
    q = {
      ...blank(x.mon), ...x,
      lua_chon: x.lua_chon ? x.lua_chon.slice() : ["", "", "", ""],
      dap_an: x.dang === "mcq" ? x.dap_an : null,
      y: x.y ? x.y.map(y => ({ ...y })) : blank().y,
      short: x.dang === "short_answer" ? [].concat(x.dap_an).join("; ").replace(/\./g, ",") : "",
      sai_so: x.sai_so ? String(x.sai_so) : "", ghi_chu: x.ghi_chu || ""
    };
    bankStems = null;
    tab = "soan";
    draw();
  }

  // ---------- Danh sách ----------
  function drawList() {
    const shown = list.filter(x => !filter || x.trang_thai === filter);
    const count = k => list.filter(x => x.trang_thai === k).length;
    const subName = id => (subs.find(s => s.id === id) || {}).name || id;
    const topicName = x => ((subs.find(s => s.id === x.mon) || { topics: [] }).topics.find(t => t.id === x.chu_de) || {}).name || x.chu_de;
    $("#body").oninput = $("#body").onchange = null;
    $("#body").innerHTML = `
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <select id="lFilter" style="width:auto">${opt("", filter, `Mọi trạng thái (${list.length})`)}${Object.entries(STATUS).map(([k, v]) => opt(k, filter, `${v.label} (${count(k)})`)).join("")}</select>
          <a class="btn ghost small" href="#/ngan-hang">Xem ngân hàng, chất lượng câu hỏi</a>
        </div>
        ${list.length ? "" : `<p class="muted">Chưa có câu nào. Mở thẻ “Soạn câu mới” để bổ sung câu hỏi.</p>`}
        <div class="table-wrap"><table class="qa-table">
          <thead><tr><th>Mã câu</th><th>Môn</th><th>Chủ đề</th><th>Mức độ</th><th>Dạng</th>${admin ? "<th>Người soạn</th>" : ""}<th>Cập nhật</th><th>Trạng thái</th><th></th></tr></thead>
          <tbody>${shown.map(x => `
            <tr class="qa-row" data-id="${esc(x.id)}">
              <td><b>${esc(x.id)}</b></td><td>${esc(subName(x.mon))}</td><td>${esc(topicName(x))}</td>
              <td>${esc(MUC_DO[x.muc_do] || "")}</td><td>${esc(DANG[x.dang] || "")}</td>
              ${admin ? `<td>${esc(x.createdByName || "")}</td>` : ""}
              <td class="small">${fmtDate(x.updatedAt || x.createdAt)}</td>
              <td><span class="pill ${STATUS[x.trang_thai]?.cls || "grey"}">${STATUS[x.trang_thai]?.label || x.trang_thai}</span></td>
              <td class="small muted">Xem ▾</td></tr>
            <tr class="qa-detail" data-for="${esc(x.id)}" hidden><td colspan="${admin ? 9 : 8}"><div class="qa-box">
              ${x.ly_do ? `<p class="small qb-note bad"><b>Yêu cầu sửa:</b> ${esc(x.ly_do)}</p>` : ""}
              ${x.ghi_chu ? `<p class="small muted">Ghi chú: ${esc(x.ghi_chu)}</p>` : ""}
              <div class="quiz" data-pv="${esc(x.id)}"></div>
              <div class="row" style="margin-top:10px">
                ${admin && x.trang_thai !== "da_duyet" ? `<button class="btn small" data-act="ok">Duyệt vào ngân hàng</button>` : ""}
                ${admin && x.trang_thai !== "tu_choi" ? `<input data-reason placeholder="Lí do, nội dung cần sửa" style="width:260px"><button class="btn small light" data-act="no">${x.trang_thai === "da_duyet" ? "Rút khỏi ngân hàng, yêu cầu sửa" : "Yêu cầu sửa"}</button>` : ""}
                ${admin || x.trang_thai !== "da_duyet" ? `<button class="btn small ghost" data-act="edit">Sửa</button>` : ""}
                ${admin || x.trang_thai !== "da_duyet" ? `<button class="btn small ghost" data-act="del">Xóa</button>` : ""}
              </div></div></td></tr>`).join("")}</tbody></table></div>
      </div>`;
    $("#lFilter").onchange = () => { filter = $("#lFilter").value; drawList(); };
    el.querySelectorAll(".qa-row").forEach(tr => tr.onclick = () => {
      const d = el.querySelector(`.qa-detail[data-for="${CSS.escape(tr.dataset.id)}"]`);
      d.hidden = !d.hidden;
      const x = list.find(y => y.id === tr.dataset.id);
      if (!d.hidden) renderParts(d.querySelector("[data-pv]"), [{ items: [x] }], {}, { review: true });
    });
    el.querySelectorAll("[data-act]").forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const id = b.closest(".qa-detail").dataset.for, x = list.find(y => y.id === id), act = b.dataset.act;
      if (act === "edit") return edit(await getQuestion(id).catch(() => x) || x);
      if (act === "del") {
        if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Bấm lần nữa để xóa"; return; }
      }
      const reason = act === "no" ? b.closest(".row").querySelector("[data-reason]").value.trim() : "";
      if (act === "no" && !reason) { toast("Ghi lí do để người soạn biết cần sửa gì."); return; }
      b.disabled = true;
      try {
        if (act === "del") await removeQuestion(id);
        else await review(id, act === "ok", reason, ctx.user.uid);
        resetBank(x.mon);
        toast(act === "del" ? `Đã xóa ${id}.` : act === "ok" ? `Đã duyệt ${id} vào ngân hàng.` : `Đã chuyển ${id} về người soạn để sửa.`);
        await reload();
        draw();
      } catch (er) { console.error(er); b.disabled = false; toast("Không thực hiện được: " + er.message, 5000); }
    });
  }

  await reload();
  if (admin && !list.some(x => x.trang_thai === "cho_duyet")) filter = "";
  draw();
}
