import { getQuestionSubjects, getQuestions, resetBank, DATA_BASE } from "../core/data.js";
import { hashParams } from "../app.js";
import { esc, rich, renderMath, toast, fmtDate, fig, isImage } from "../core/util.js";
import { renderParts } from "../kiem-tra/quiz-ui.js";
import { bankTabs } from "./bank-tabs.js";
import { listDbTopics } from "../on-luyen/lessons.js";
import {
  STATUS, ANH_PHAN, MUC_DO, DANG, PHAN_VAN, GROUPS, groupsOf, groupOf, nhomOf, topicsOf, makeCode, validate, canonTopic, normStem, toBankItem,
  parseQuestionRows, parseVanRows, fold,
  listQuestions, getQuestion, saveQuestion, saveMany, review, removeQuestion, bankPerm
} from "./question-bank.js";
import { call } from "../core/backend.js";

// Ngân hàng câu hỏi → Bổ sung câu hỏi: soạn từng câu, tải lên hàng loạt từ tệp Excel mẫu, theo dõi và duyệt.
// Mọi câu mới đều chờ duyệt, kể cả câu Quản trị hệ thống soạn hoặc tải lên.
const L = "ABCD";
const TEMPLATE = "mau/mau-bo-sung-cau-hoi.xlsx";

export async function render(el, ctx) {
  const p = ctx.profile, admin = p.role === "admin";
  const perm = bankPerm(p), reviewer = perm.role === "reviewer" || admin;
  const canRev = x => perm.canReview(x.mon, x.createdBy, ctx.user.uid);
  const dbTopics = await listDbTopics().catch(() => []);
  // Người soạn, người duyệt chỉ làm việc với các môn được giao.
  const subs = (await getQuestionSubjects(dbTopics)).filter(s => perm.canEdit(s.id));
  if (!subs.length) { el.innerHTML = `<div class="card">Tài khoản chưa được giao môn nào để soạn câu hỏi. Liên hệ Quản trị hoặc Hiệu trưởng.</div>`; return; }
  const logBank = (type, data) => call("logEvent", { type, data }).catch(() => null);
  const spec = await fetch(DATA_BASE + "question-spec.json", { cache: "no-cache" }).then(r => r.json());
  const hp = hashParams();
  const sub0 = subs.find(s => s.id === hp.get("mon")) || subs[0];
  const nhom0 = GROUPS.some(g => g.id === hp.get("nhom")) ? hp.get("nhom") : "on-tap";
  let tab = "soan", list = [], editing = null, filter = "", fLop = "";
  let q = blank(sub0, nhom0);
  let upload = null; // { name, items: [{ row, q, errors, dup }], filter }

  function blank(s, nhom = "on-tap") {
    // Môn THCS chỉ có lớp 6–9, môn THPT chỉ có Ôn tập, lớp 10–12.
    if (!groupsOf(s).some(g => g.id === nhom)) nhom = (groupsOf(s).find(g => (s.groups[g.id] || []).length) || groupsOf(s)[0]).id;
    return {
      id: "", mon: s.id, nhom, lop: groupOf(nhom).lop, chu_de: "", muc_do: "nhan_biet", dang: s.dang[0], de: "",
      lua_chon: ["", "", "", ""], dap_an: null, y: [0, 1, 2, 3].map(() => ({ nd: "", dung: null })),
      short: "", sai_so: "", diem: "", phan: "", hinh: "", hinh_lg: "", hinh_pa: ["", "", "", ""], loi_giai: "", ghi_chu: "", yccd: "", khong_tron: false,
      tieu_de: "", the_loai: "", doan_trich: "", nguon: "",
      cau: spec.van_cau.map(c => ({ phan: c.phan, diem: c.diem, hoi: "", huong_dan: "" }))
    };
  }
  const subject = (id = q.mon) => subs.find(s => s.id === id);
  const subName = id => (subject(id) || {}).name || id;
  const topicName = x => ((subject(x.mon) || { topics: [] }).topics.find(t => t.id === canonTopic(subject(x.mon), x.chu_de)) || {}).name || x.chu_de || "–";
  const opt = (v, cur, text) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(text)}</option>`;

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Học liệu</div><h1>Ngân hàng câu hỏi</h1>
      <p class="muted">Bổ sung câu hỏi cho mọi môn theo định dạng đề tốt nghiệp THPT: soạn từng câu hoặc tải lên hàng loạt bằng tệp Excel mẫu.
      ${admin ? "Câu mới, kể cả câu Quản trị soạn hoặc tải lên, ở trạng thái Chờ duyệt. Duyệt ở thẻ Danh sách thì câu mới được đưa vào đề." : `Câu gửi lên được người duyệt (tổ trưởng chuyên môn hoặc Quản trị) duyệt trước khi vào ngân hàng; người duyệt không tự duyệt câu mình soạn. Môn được giao: ${esc(subs.map(s => s.name).join(", "))}.`}</p></div></div>
    <div class="tabs" style="margin-bottom:12px">${perm.canSeeBank(sub0.id) ? bankTabs("bo-sung", { mon: sub0.id }) : ""}</div>
    <div class="seg" id="subtabs"></div>
    <div id="body"><div class="card"><p class="muted">Đang tải…</p></div></div>`;
  const $ = s => el.querySelector(s);

  async function reload() {
    try { list = await listQuestions(p, ctx.user.uid); }
    catch (e) {
      console.error(e);
      list = [];
      toast(/permission/i.test(e.message) ? "Máy chủ chưa mở quyền lưu câu hỏi (quy tắc Firestore)." : "Không tải được danh sách câu: " + e.message, 6000);
    }
  }

  function subtabs() {
    const pending = list.filter(x => x.trang_thai === "cho_duyet").length;
    const t = [["soan", editing ? "Sửa câu " + editing.id : "Soạn từng câu"], ["tai-len", "Tải lên hàng loạt"], ["ds", (reviewer ? "Câu bổ sung" : "Câu đã gửi") + ` (${list.length})`]];
    $("#subtabs").innerHTML = t.map(([k, v]) => `<a href="#" class="${tab === k ? "active" : ""}" data-t="${k}">${esc(v)}${k === "ds" && reviewer && pending ? ` <span class="pill accent">${pending} chờ duyệt</span>` : ""}</a>`).join("");
    $("#subtabs").querySelectorAll("a").forEach(a => a.onclick = e => { e.preventDefault(); tab = a.dataset.t; draw(); });
  }

  function draw() {
    subtabs();
    const body = $("#body");
    body.oninput = body.onchange = null;
    if (tab === "soan") drawForm(); else if (tab === "tai-len") drawUpload(); else drawList();
  }

  // ---------- Xem trước ----------
  function essayHtml(x) {
    return `<div class="q">
      <div class="stem"><b>${esc(x.tieu_de || "(Tên đề)")}</b>${x.the_loai ? ` <span class="small muted">· ${esc(x.the_loai)}</span>` : ""}</div>
      <div class="passage">${rich(x.doan_trich || "(Văn bản đọc hiểu)")}${x.nguon ? `<div class="small muted" style="margin-top:6px"><i>${esc(x.nguon)}</i></div>` : ""}</div>
      ${["doc-hieu", "viet"].map(ph => `<h4 style="margin:12px 0 6px">${ph === "doc-hieu" ? "I. ĐỌC HIỂU" : "II. VIẾT"}</h4>
        ${(x.cau || []).map((c, i) => c.phan !== ph ? "" : `<div style="margin-bottom:8px"><b>Câu ${i + 1}</b> <span class="small muted">(${String(c.diem).replace(".", ",")} điểm)</span>. ${rich(c.hoi || "…")}
          ${c.huong_dan ? `<div class="explain"><b>Hướng dẫn chấm.</b> ${rich(c.huong_dan)}</div>` : ""}</div>`).join("")}`).join("")}
    </div>`;
  }
  function showQuestion(container, x) {
    if (x.dang === "essay_set") { container.innerHTML = essayHtml(x); renderMath(container); }
    else if (x.dang === "essay") {
      container.innerHTML = `<div class="q"><div class="stem">${rich(x.de || "")}${Number(x.diem) > 0 ? ` <span class="small muted">(${String(x.diem).replace(".", ",")} điểm)</span>` : ""}</div>${fig(x.hinh)}
        ${x.loi_giai ? `<div class="explain"><b>Hướng dẫn chấm.</b> ${rich(x.loi_giai)}${fig(x.hinh_lg)}</div>` : ""}</div>`;
      renderMath(container);
    }
    else renderParts(container, [{ items: [x] }], {}, { review: true });
  }

  // ---------- Soạn từng câu ----------
  function drawForm() {
    const s = subject(), van = q.dang === "essay_set";
    $("#body").innerHTML = `
      <div class="grid two qb-grid">
        <div class="card">
          ${editing && editing.trang_thai === "tu_choi" && editing.ly_do ? `<p class="small qb-note bad"><b>Quản trị yêu cầu sửa:</b> ${esc(editing.ly_do)}</p>` : ""}
          <div class="qb-row">
            <label>Môn<select id="fMon" ${editing ? "disabled" : ""}>${subs.map(x => opt(x.id, q.mon, x.name)).join("")}</select></label>
            <label>Lớp<select id="fNhom">${groupsOf(s).map(g => opt(g.id, q.nhom, g.name)).join("")}</select></label>
            ${van ? "" : `<label>Dạng<select id="fDang">${s.dang.map(d => opt(d, q.dang, DANG[d])).join("")}</select></label>`}
          </div>
          <div class="qb-row">
            <label>Chủ đề<select id="fChuDe"><option value="">– Chọn chủ đề –</option>${topicsOf(s, q.nhom).map(t => opt(t.id, q.chu_de, t.name)).join("")}</select></label>
            ${van ? `<label>Thể loại văn bản<input id="fTheLoai" value="${esc(q.the_loai)}" placeholder="Ví dụ: Truyện ngắn, Thơ, Tùy bút"></label>`
              : `<label>Mức độ<select id="fMucDo">${Object.entries(MUC_DO).map(([k, v]) => opt(k, q.muc_do, v)).join("")}</select></label>`}
          </div>
          ${van ? vanFields() : `
            ${q.mon === "anh" ? `<label>Dùng trong đề thi thử<select id="fPhan">${Object.entries(ANH_PHAN).map(([k, v]) => opt(k, q.phan, v)).join("")}</select></label>
              <p class="small muted" style="margin-top:-6px">Câu theo đoạn văn (quảng cáo, tờ rơi, đọc hiểu) vẫn bổ sung qua tệp ngân hàng.</p>` : ""}
            <label>Đề bài<textarea id="fDe" rows="4" placeholder="${q.dang === "true_false" ? "Phần dẫn chung cho 4 ý" : "Nội dung câu hỏi"}">${esc(q.de)}</textarea></label>
            ${imgPicker("hinh", "Hình vẽ của đề", q.hinh)}
            <div>${bodyFields()}</div>
            ${q.dang === "essay" ? `<label>Hướng dẫn chấm, biểu điểm<textarea id="fLoiGiai" rows="5" placeholder="Các ý cần đạt và điểm từng ý; học sinh xem sau khi bài được chấm">${esc(q.loi_giai)}</textarea></label>`
              : `<label>Lời giải<textarea id="fLoiGiai" rows="4" placeholder="Lời giải ngắn gọn, học sinh xem sau khi làm bài">${esc(q.loi_giai)}</textarea></label>`}
            ${imgPicker("hinh_lg", q.dang === "essay" ? "Hình của hướng dẫn chấm" : "Hình của lời giải", q.hinh_lg)}
            <label>Yêu cầu cần đạt <span class="muted small">(theo chương trình môn học; dùng khi lập ma trận đề)</span><input id="fYccd" value="${esc(q.yccd || "")}" placeholder="Ví dụ: Nhận biết được tính đơn điệu của hàm số qua bảng biến thiên"></label>
            ${q.dang === "mcq" ? `<label class="opt" style="margin:0 0 8px"><input type="checkbox" id="fKhongTron" ${q.khong_tron ? "checked" : ""}> <span>Không trộn thứ tự phương án khi thi (phương án nhắc tới phương án khác)</span></label>` : ""}`}
          <label>Nguồn, ghi chú cho người duyệt <span class="muted small">(không bắt buộc)</span><input id="fGhiChu" value="${esc(q.ghi_chu)}" placeholder="Ví dụ: tự biên soạn; phỏng theo đề tham khảo 2025"></label>
          <p class="small muted">Công thức viết giữa hai dấu <code>$</code>, ví dụ <code>$x^2 + 1$</code>; xuống dòng bằng Enter.</p>
          <div id="fErr"></div>
          <div class="row" style="margin-top:12px">
            <button class="btn" id="fSave">${admin && editing && editing.trang_thai === "da_duyet" ? "Lưu thay đổi" : editing ? "Gửi duyệt lại" : "Gửi duyệt"}</button>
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

  function vanFields() {
    return `
      <label>Tên đề<input id="fTieuDe" value="${esc(q.tieu_de)}" placeholder="Ví dụ: Đề thi thử số 6"></label>
      <label>Văn bản đọc hiểu<textarea id="fDoanTrich" rows="7">${esc(q.doan_trich)}</textarea></label>
      <label>Nguồn văn bản<input id="fNguon" value="${esc(q.nguon)}" placeholder="Tác giả, tác phẩm, nhà xuất bản, năm"></label>
      ${q.cau.map((c, i) => `<div class="qb-cau">
        <div class="row" style="justify-content:space-between"><b>Câu ${i + 1} · ${PHAN_VAN[c.phan]}</b>
          <label class="small" style="margin:0;display:flex;gap:6px;align-items:center">Điểm<input data-cd="${i}" value="${String(c.diem).replace(".", ",")}" inputmode="decimal" style="width:70px;margin:0"></label></div>
        <textarea data-ch="${i}" rows="2" placeholder="Yêu cầu của câu ${i + 1}">${esc(c.hoi)}</textarea>
        <textarea data-cg="${i}" rows="2" placeholder="Hướng dẫn chấm, biểu điểm">${esc(c.huong_dan)}</textarea></div>`).join("")}
      <p class="small muted" id="fTotal"></p>`;
  }

  // Ô chọn hình: ảnh PNG, JPEG (thu nhỏ trên máy trước khi lưu) hoặc SVG.
  function imgPicker(key, label, src) {
    return `<div class="qb-img"><span class="small muted" style="min-width:150px">${esc(label)}</span>
      ${isImage(src) ? `<img src="${src.replace(/"/g, "%22")}" alt="">` : ""}
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg" data-imgfile="${key}">
      ${src ? `<button type="button" class="btn small ghost" data-imgdel="${key}">Xóa hình</button>` : ""}</div>`;
  }
  const setImg = (key, v) => { if (key.startsWith("pa")) q.hinh_pa[+key.slice(2)] = v; else q[key] = v; };

  function bodyFields() {
    if (q.dang === "essay") return `<label style="max-width:200px">Điểm của câu <span class="small muted">(tùy chọn)</span><input id="fDiem" value="${esc(String(q.diem ?? "").replace(".", ","))}" inputmode="decimal" placeholder="Ví dụ: 1"></label>`;
    if (q.dang === "mcq") return `<div class="small muted" style="margin:4px 0 6px">Phương án – chọn ô tròn ở phương án đúng</div>
      ${q.lua_chon.map((o, i) => `<div class="qb-opt"><label class="qb-key" title="Đáp án đúng"><input type="radio" name="fKey" value="${i}" ${q.dap_an === i ? "checked" : ""}><b>${L[i]}</b></label>
        <input data-o="${i}" value="${esc(o)}" placeholder="Phương án ${L[i]}"></div>`).join("")}
      <details ${q.hinh_pa.some(x => x) ? "open" : ""} style="margin:4px 0 10px"><summary class="small">Hình cho phương án (khi phương án là hình vẽ, đồ thị)</summary>
        ${q.hinh_pa.map((h, i) => imgPicker("pa" + i, "Phương án " + L[i], h)).join("")}</details>`;
    if (q.dang === "true_false") return `<div class="small muted" style="margin:4px 0 6px">4 ý, mỗi ý chọn Đúng hoặc Sai</div>
      ${q.y.map((y, i) => `<div class="qb-opt"><b class="qb-key">${"abcd"[i]})</b><input data-y="${i}" value="${esc(y.nd)}" placeholder="Ý ${"abcd"[i]}">
        <select data-yd="${i}" style="width:auto">${opt("", y.dung === null ? "" : y.dung, "Đ/S?")}${opt("true", y.dung, "Đúng")}${opt("false", y.dung, "Sai")}</select></div>`).join("")}`;
    return `<div class="qb-row">
      <label>Đáp số <span class="small muted">(tối đa 4 kí tự; nhiều đáp số chấp nhận, ngăn bằng dấu ;)</span><input id="fShort" value="${esc(q.short)}" placeholder="Ví dụ: 2,5 hoặc -12"></label>
      <label style="max-width:160px">Sai số cho phép<input id="fSaiSo" value="${esc(q.sai_so)}" inputmode="decimal" placeholder="0"></label></div>`;
  }

  function read() {
    const v = id => { const x = $("#" + id); return x ? x.value : ""; };
    q.nhom = v("fNhom") || q.nhom;
    q.lop = groupOf(q.nhom).lop;
    if ($("#fDang")) q.dang = v("fDang");
    q.chu_de = v("fChuDe");
    q.ghi_chu = v("fGhiChu");
    if (q.dang === "essay_set") {
      q.the_loai = v("fTheLoai"); q.tieu_de = v("fTieuDe"); q.doan_trich = v("fDoanTrich"); q.nguon = v("fNguon");
      el.querySelectorAll("[data-cd]").forEach(x => { q.cau[+x.dataset.cd].diem = Number(String(x.value).replace(",", ".")) || 0; });
      el.querySelectorAll("[data-ch]").forEach(x => { q.cau[+x.dataset.ch].hoi = x.value; });
      el.querySelectorAll("[data-cg]").forEach(x => { q.cau[+x.dataset.cg].huong_dan = x.value; });
      return;
    }
    q.muc_do = v("fMucDo");
    q.phan = q.mon === "anh" ? v("fPhan") : "";
    q.de = v("fDe");
    q.loi_giai = v("fLoiGiai");
    q.yccd = v("fYccd");
    q.khong_tron = !!($("#fKhongTron") && $("#fKhongTron").checked);
    el.querySelectorAll("[data-o]").forEach(x => { q.lua_chon[+x.dataset.o] = x.value; });
    const k = el.querySelector("input[name=fKey]:checked");
    if (q.dang === "mcq") q.dap_an = k ? Number(k.value) : null;
    el.querySelectorAll("[data-y]").forEach(x => { q.y[+x.dataset.y].nd = x.value; });
    el.querySelectorAll("[data-yd]").forEach(x => { q.y[+x.dataset.yd].dung = x.value === "" ? null : x.value === "true"; });
    if ($("#fShort")) { q.short = v("fShort"); q.sai_so = v("fSaiSo"); }
    if ($("#fDiem")) q.diem = String(v("fDiem")).trim().replace(",", ".");
  }

  // Câu theo định dạng ngân hàng từ dữ liệu trên biểu mẫu.
  function item() {
    const out = { ...q, id: q.id || "XEM-TRUOC" };
    if (q.dang === "short_answer") {
      out.dap_an = q.short.split(";").map(x => x.trim().replace(",", ".")).filter(Boolean);
      out.sai_so = q.sai_so.trim().replace(",", ".");
    }
    return out;
  }

  // Đề đã có trong ngân hàng, để cảnh báo trùng (Ngữ văn so theo văn bản đọc hiểu).
  const stemOf = x => normStem(x.dang === "essay_set" ? x.doan_trich : x.de);
  const stemsCache = {};
  function stems(mon) {
    if (!stemsCache[mon]) stemsCache[mon] = getQuestions(mon).then(b => new Map(b.map(x => [stemOf(x), x.id]).filter(([k]) => k))).catch(() => new Map());
    return stemsCache[mon];
  }

  let pvTimer;
  function preview() {
    const it = item();
    $("#pvMeta").textContent = [groupOf(it.nhom).short, topicName(it) === "–" ? "" : topicName(it), it.dang === "essay_set" ? "" : MUC_DO[it.muc_do]].filter(Boolean).join(" · ");
    const pv = $("#pv");
    if (it.dang !== "essay_set" && !it.de.trim()) pv.innerHTML = `<p class="muted small">Nhập đề bài để xem câu hỏi như học sinh thấy khi xem lại bài (có đáp án, lời giải).</p>`;
    else {
      const show = { ...it };
      if (show.dang === "mcq") show.lua_chon = show.lua_chon.map((x, i) => x || `(phương án ${L[i]})`);
      if (show.dang === "true_false") show.y = show.y.map((y, i) => ({ nd: y.nd || `(ý ${"abcd"[i]})`, dung: !!y.dung }));
      showQuestion(pv, show);
    }
    if ($("#fTotal")) {
      const t = it.cau.reduce((a, c) => a + (Number(c.diem) || 0), 0);
      $("#fTotal").textContent = `Tổng điểm: ${String(t).replace(".", ",")} / 10`;
      $("#fTotal").className = "small " + (Math.abs(t - 10) > 1e-9 ? "error" : "muted");
    }
    stems(it.mon).then(m => {
      const dup = stemOf(it) && m.get(stemOf(it));
      $("#pvWarn").innerHTML = dup && dup !== q.id ? `<p class="small qb-note bad">${it.dang === "essay_set" ? "Văn bản đọc hiểu" : "Đề bài"} trùng với <b>${esc(dup)}</b> đã có trong ngân hàng.</p>` : "";
    });
  }

  function wireForm() {
    const body = $("#body");
    $("#fMon").onchange = () => { q = blank(subject($("#fMon").value), q.nhom); drawForm(); };
    // Đổi lớp: danh sách chủ đề theo lớp đó; giữ chủ đề nếu lớp mới cũng có.
    $("#fNhom").onchange = () => {
      read();
      if (!topicsOf(subject(), q.nhom).some(t => t.id === q.chu_de)) q.chu_de = "";
      drawForm();
    };
    if ($("#fDang")) $("#fDang").onchange = () => { read(); drawForm(); };
    body.querySelectorAll("[data-imgfile]").forEach(inp => inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      read();
      try { setImg(inp.dataset.imgfile, await readImage(f)); drawForm(); }
      catch (e) { toast(e.message, 6000); inp.value = ""; }
    });
    body.querySelectorAll("[data-imgdel]").forEach(b => b.onclick = () => { read(); setImg(b.dataset.imgdel, ""); drawForm(); });
    const live = () => { clearTimeout(pvTimer); pvTimer = setTimeout(() => { read(); preview(); }, 250); };
    // Gán thẳng (không addEventListener) để vẽ lại biểu mẫu không cộng dồn trình xử lí.
    body.oninput = live;
    body.onchange = e => { if (!["fMon", "fDang", "fNhom"].includes(e.target.id) && !e.target.dataset.imgfile) live(); };
    if ($("#fClear")) $("#fClear").onclick = () => { q = blank(subject(), q.nhom); drawForm(); };
    if ($("#fCancel")) $("#fCancel").onclick = () => { editing = null; q = blank(subject(), q.nhom); draw(); };
    $("#fSave").onclick = save;
  }

  async function save() {
    read();
    const it = item();
    const errs = validate(it, subject());
    $("#fErr").innerHTML = errs.length ? `<ul class="qa-flags">${errs.map(x => `<li class="bad">${esc(x)}</li>`).join("")}</ul>` : "";
    if (errs.length) return;
    const btn = $("#fSave");
    btn.disabled = true;
    try {
      if (!it.id || it.id === "XEM-TRUOC") it.id = makeCode(it.mon, it.lop);
      await saveQuestion(it, ctx, editing);
      resetBank(it.mon);
      delete stemsCache[it.mon];
      toast(admin && editing && editing.trang_thai === "da_duyet" ? `Đã lưu ${it.id}.` : `Đã gửi ${it.id}, chờ duyệt.`, 4000);
      logBank("bank.edit", { id: it.id, mon: it.mon, action: editing ? "update" : "create" });
      editing = null;
      q = blank(subject(it.mon), it.nhom);
      // Giữ lớp, chủ đề, mức độ, dạng để soạn tiếp câu cùng loại.
      if (it.dang !== "essay_set") Object.assign(q, { chu_de: it.chu_de, muc_do: it.muc_do, dang: it.dang, phan: it.phan || "" });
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
    const b = blank(subject(x.mon), nhomOf(x));
    q = {
      ...b, ...x, nhom: nhomOf(x), chu_de: canonTopic(subject(x.mon), x.chu_de),
      lua_chon: x.lua_chon ? x.lua_chon.slice() : b.lua_chon,
      dap_an: x.dang === "mcq" ? x.dap_an : null,
      y: x.y ? x.y.map(y => ({ ...y })) : b.y,
      hinh: x.hinh || "", hinh_lg: x.hinh_lg || "", hinh_pa: Array.isArray(x.hinh_pa) ? x.hinh_pa.slice() : b.hinh_pa,
      short: x.dang === "short_answer" ? [].concat(x.dap_an).join("; ").replace(/\./g, ",") : "",
      sai_so: x.sai_so ? String(x.sai_so) : "", ghi_chu: x.ghi_chu || "",
      cau: x.cau ? x.cau.map(c => ({ ...c })) : b.cau
    };
    tab = "soan";
    draw();
  }

  // ---------- Tải lên hàng loạt ----------
  function drawUpload() {
    const ok = upload ? upload.items.filter(x => !x.errors.length) : [];
    const bad = upload ? upload.items.filter(x => x.errors.length) : [];
    $("#body").innerHTML = `
      <div class="grid two">
        <div class="card"><h3>1. Tải tệp mẫu</h3>
          <p class="small">Tệp Excel gồm trang <b>Câu hỏi</b> (mọi môn trừ Ngữ văn: nhiều lựa chọn, Đúng/Sai, trả lời ngắn), trang <b>Ngữ văn</b> (mỗi dòng một câu của đề, các dòng cùng “Đề số” là một đề), trang <b>Danh mục</b> (môn, chủ đề, dạng câu từng môn), trang <b>Ví dụ</b> và <b>Hướng dẫn</b>.</p>
          <a class="btn ghost" href="${DATA_BASE + TEMPLATE}" download="Mau bo sung cau hoi dayhocso.xlsx">⬇ Tải tệp mẫu Excel</a>
          <ul class="small muted qb-tips">
            <li>Lớp theo mục ÔN LUYỆN: Ôn tập, Lớp 10, Lớp 11, Lớp 12 (để trống là Ôn tập). Chủ đề phải thuộc đúng môn và lớp đó.</li>
            <li>Môn, chủ đề ghi tên hoặc mã như ở trang Danh mục; mức độ: Nhận biết, Thông hiểu, Vận dụng.</li>
            <li>Đáp án: nhiều lựa chọn ghi A–D; Đúng/Sai ghi 4 giá trị theo ý a–d, ví dụ <code>Đ,S,Đ,Đ</code>; trả lời ngắn ghi đáp số (tối đa 4 kí tự), nhiều đáp số ngăn bằng dấu <code>;</code>.</li>
            <li>Công thức viết giữa hai dấu <code>$</code>. Mỗi lần tải tối đa 1.000 câu.</li>
          </ul></div>
        <div class="card"><h3>2. Chọn tệp đã điền</h3>
          <p class="small muted">Nhận tệp .xlsx (theo mẫu) hoặc .csv (cột như trang Câu hỏi). Hệ thống kiểm tra từng dòng trước khi lưu.</p>
          <input type="file" id="uFile" accept=".xlsx,.xls,.csv">
          <div id="uMsg" class="small" style="margin-top:8px">${upload ? `Tệp <b>${esc(upload.name)}</b>: ${upload.items.length} câu/đề, <span style="color:var(--good)">${ok.length} hợp lệ</span>${bad.length ? `, <span style="color:var(--bad)">${bad.length} có lỗi</span>` : ""}.` : ""}</div>
          ${ok.length ? `<button class="btn" id="uSave" style="margin-top:12px">Gửi duyệt ${ok.length} câu</button>
            ${bad.length ? `<p class="small muted">Các dòng có lỗi không được lưu; sửa trong tệp rồi tải lên lại.</p>` : ""}` : ""}
        </div>
      </div>
      ${upload ? `<div class="card" style="margin-top:16px">
        <div class="row" style="justify-content:space-between;margin-bottom:8px"><h3 style="margin:0">Kết quả kiểm tra</h3>
          <select id="uFilter" style="width:auto">${opt("", upload.filter, "Tất cả")}${opt("bad", upload.filter, "Chỉ dòng có lỗi")}${opt("ok", upload.filter, "Chỉ dòng hợp lệ")}</select></div>
        <div class="table-wrap"><table class="qa-table"><thead><tr><th>Dòng</th><th>Môn</th><th>Lớp</th><th>Chủ đề</th><th>Dạng</th><th>Nội dung</th><th>Kiểm tra</th></tr></thead>
        <tbody>${upload.items.map((x, i) => (upload.filter === "bad" && !x.errors.length) || (upload.filter === "ok" && x.errors.length) ? "" : `
          <tr class="qa-row" data-i="${i}"><td class="small">${x.sheet === "van" ? "Ngữ văn, dòng " + x.rows[0] + "–" + x.rows[x.rows.length - 1] : "Câu hỏi, dòng " + x.row}</td>
            <td>${esc(subName(x.q.mon))}</td><td class="small">${groupOf(x.q.nhom).short}</td><td class="small">${esc(topicName(x.q))}</td><td class="small">${esc(DANG[x.q.dang] || "")}</td>
            <td class="small">${esc(String(x.q.dang === "essay_set" ? x.q.tieu_de : x.q.de).slice(0, 90))}</td>
            <td>${x.errors.length ? `<ul class="qa-flags" style="margin:0">${x.errors.map(m => `<li class="bad">${esc(m)}</li>`).join("")}</ul>` : `<span class="pill good">Hợp lệ</span>`}
              ${x.dup ? `<div class="small" style="color:var(--accent-dark)">Trùng ${x.dup === "file" ? "một dòng khác trong tệp" : "câu " + esc(x.dup) + " trong ngân hàng"}</div>` : ""}</td></tr>
          <tr class="qa-detail" data-for="${i}" hidden><td colspan="7"><div class="quiz" data-pv></div></td></tr>`).join("")}</tbody></table></div>
      </div>` : ""}`;
    $("#uFile").onchange = e => e.target.files[0] && readFile(e.target.files[0]);
    if ($("#uFilter")) $("#uFilter").onchange = () => { upload.filter = $("#uFilter").value; drawUpload(); };
    if ($("#uSave")) $("#uSave").onclick = saveUpload;
    el.querySelectorAll("#body .qa-row").forEach(tr => tr.onclick = () => {
      const d = el.querySelector(`.qa-detail[data-for="${tr.dataset.i}"]`);
      d.hidden = !d.hidden;
      if (d.hidden) return;
      const box = d.querySelector("[data-pv]");
      const show = { ...upload.items[+tr.dataset.i].q, id: "XEM-TRUOC" };
      if (show.dang === "true_false") show.y = show.y.map(y => ({ ...y, dung: !!y.dung }));
      if (show.dang === "mcq") show.lua_chon = (show.lua_chon || []).map(x => x || "…");
      try { showQuestion(box, show); } catch (er) { box.textContent = "Chưa xem trước được vì dòng còn lỗi."; }
    });
  }

  async function loadSheetJS() {
    if (window.XLSX) return;
    await new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
      s.onload = ok; s.onerror = () => fail(new Error("Không tải được thư viện đọc Excel."));
      document.head.appendChild(s);
    });
  }

  async function readFile(file) {
    $("#uMsg").textContent = "Đang đọc tệp…";
    try {
      await loadSheetJS();
      const X = window.XLSX;
      const wb = X.read(await file.arrayBuffer(), { type: "array" });
      const toRows = ws => X.utils.sheet_to_json(ws, { defval: "", blankrows: true, raw: true });
      const sheet = name => { const k = wb.SheetNames.find(n => fold(n) === fold(name)); return k ? toRows(wb.Sheets[k]) : null; };
      let qRows = sheet("Câu hỏi");
      const vRows = sheet("Ngữ văn");
      if (!qRows && !vRows) qRows = toRows(wb.Sheets[wb.SheetNames[0]]);
      const items = [
        ...parseQuestionRows(qRows || [], subs).map(x => ({ ...x, sheet: "cau-hoi" })),
        ...parseVanRows(vRows || [], subs).map(x => ({ ...x, sheet: "van" }))
      ];
      if (!items.length) throw new Error("Không thấy câu hỏi nào. Kiểm tra tệp có trang “Câu hỏi” hoặc “Ngữ văn” theo mẫu, dòng đầu là tên cột.");
      if (items.length > 1000) throw new Error(`Tệp có ${items.length} câu, vượt quá 1.000 câu mỗi lần. Chia thành nhiều tệp.`);
      // Cảnh báo trùng trong tệp và với ngân hàng (không chặn lưu).
      const seen = new Set();
      for (const x of items) {
        const st = stemOf(x.q);
        if (!st) continue;
        const k = x.q.mon + "|" + st;
        if (seen.has(k)) x.dup = "file";
        seen.add(k);
        const m = await stems(x.q.mon);
        if (!x.dup && m.get(st)) x.dup = m.get(st);
      }
      upload = { name: file.name, items, filter: items.some(x => x.errors.length) ? "bad" : "" };
      drawUpload();
    } catch (e) {
      console.error(e);
      upload = null;
      drawUpload();
      $("#uMsg").innerHTML = `<span class="error">${esc(e.message)}</span>`;
    }
  }

  async function saveUpload() {
    const good = upload.items.filter(x => !x.errors.length).map(x => ({ ...x.q, id: makeCode(x.q.mon, x.q.lop) }));
    const btn = $("#uSave");
    btn.disabled = true;
    try {
      await saveMany(good, ctx, n => { btn.textContent = `Đang lưu ${n}/${good.length}…`; });
      for (const m of new Set(good.map(x => x.mon))) { resetBank(m); delete stemsCache[m]; }
      toast(`Đã gửi ${good.length} câu, chờ duyệt.`, 5000);
      logBank("bank.edit", { action: "upload", count: good.length });
      upload = null;
      await reload();
      tab = "ds";
      draw();
    } catch (e) {
      console.error(e);
      btn.disabled = false;
      btn.textContent = "Lưu lại";
      toast(/permission/i.test(e.message) ? "Máy chủ chưa cho phép lưu câu hỏi (quy tắc Firestore)." : "Không lưu được: " + e.message, 6000);
    }
  }

  // ---------- Danh sách ----------
  function drawList() {
    const shown = list.filter(x => (!filter || x.trang_thai === filter) && (!fLop || nhomOf(x) === fLop));
    const count = k => list.filter(x => x.trang_thai === k).length;
    const cols = reviewer ? 10 : 9;
    $("#body").innerHTML = `
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <select id="lFilter" style="width:auto">${opt("", filter, `Mọi trạng thái (${list.length})`)}${Object.entries(STATUS).map(([k, v]) => opt(k, filter, `${v.label} (${count(k)})`)).join("")}</select>
          <select id="lLop" style="width:auto">${opt("", fLop, "Mọi lớp")}${GROUPS.map(g => opt(g.id, fLop, `${g.short} (${list.filter(x => nhomOf(x) === g.id).length})`)).join("")}</select>
          ${reviewer && list.filter(x => x.trang_thai === "cho_duyet" && canRev(x)).length > 1 ? `<button class="btn small" id="okAll">Duyệt tất cả ${list.filter(x => x.trang_thai === "cho_duyet" && canRev(x)).length} câu chờ duyệt</button>` : ""}
        </div>
        ${list.length ? "" : `<p class="muted">Chưa có câu nào. Soạn từng câu hoặc tải lên hàng loạt bằng tệp Excel mẫu.</p>`}
        <div class="table-wrap"><table class="qa-table">
          <thead><tr><th>Mã câu</th><th>Môn</th><th>Lớp</th><th>Chủ đề</th><th>Mức độ</th><th>Dạng</th>${reviewer ? "<th>Người soạn</th>" : ""}<th>Cập nhật</th><th>Trạng thái</th><th></th></tr></thead>
          <tbody>${shown.map(x => `
            <tr class="qa-row" data-id="${esc(x.id)}">
              <td><b>${esc(x.id)}</b></td><td>${esc(subName(x.mon))}</td><td class="small">${groupOf(nhomOf(x)).short}</td><td class="small">${esc(topicName(x))}</td>
              <td class="small">${esc(MUC_DO[x.muc_do] || "")}</td><td class="small">${esc(x.dang === "essay_set" ? "Đề tự luận" : DANG[x.dang] || "")}</td>
              ${reviewer ? `<td class="small">${esc(x.createdByName || "")}</td>` : ""}
              <td class="small">${fmtDate(x.updatedAt || x.createdAt)}</td>
              <td><span class="pill ${STATUS[x.trang_thai]?.cls || "grey"}">${STATUS[x.trang_thai]?.label || esc(x.trang_thai)}</span></td>
              <td class="small muted">Xem ▾</td></tr>
            <tr class="qa-detail" data-for="${esc(x.id)}" hidden><td colspan="${cols}"><div class="qa-box">
              ${x.ly_do ? `<p class="small qb-note bad"><b>Yêu cầu sửa:</b> ${esc(x.ly_do)}</p>` : ""}
              ${x.ghi_chu ? `<p class="small muted">Ghi chú: ${esc(x.ghi_chu)}</p>` : ""}
              ${x.yccd ? `<p class="small muted">Yêu cầu cần đạt: ${esc(x.yccd)}</p>` : ""}
              <div class="quiz" data-pv></div>
              <div class="row" style="margin-top:10px">
                ${canRev(x) && x.trang_thai !== "da_duyet" ? `<button class="btn small" data-act="ok">Duyệt vào ngân hàng</button>` : ""}
                ${canRev(x) && x.trang_thai !== "tu_choi" ? `<input data-reason placeholder="Lí do, nội dung cần sửa" style="width:260px"><button class="btn small light" data-act="no">${x.trang_thai === "da_duyet" ? "Rút khỏi ngân hàng, yêu cầu sửa" : "Yêu cầu sửa"}</button>` : ""}
                ${admin || (x.createdBy === ctx.user.uid && x.trang_thai !== "da_duyet") ? `<button class="btn small ghost" data-act="edit">Sửa</button><button class="btn small ghost" data-act="del">Xóa</button>` : ""}
              </div></div></td></tr>`).join("")}</tbody></table></div>
      </div>`;
    $("#lFilter").onchange = () => { filter = $("#lFilter").value; drawList(); };
    $("#lLop").onchange = () => { fLop = $("#lLop").value; drawList(); };
    if ($("#okAll")) $("#okAll").onclick = async () => {
      const b = $("#okAll");
      if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Bấm lần nữa để duyệt tất cả"; return; }
      b.disabled = true;
      const pend = list.filter(x => x.trang_thai === "cho_duyet" && canRev(x));
      try {
        for (const x of pend) await review(x.id, true, "", ctx.user.uid);
        logBank("bank.review", { ok: true, count: pend.length, ids: pend.map(x => x.id).slice(0, 100) });
        for (const m of new Set(pend.map(x => x.mon))) resetBank(m);
        toast(`Đã duyệt ${pend.length} câu.`);
      } catch (e) { toast("Không duyệt được: " + e.message, 5000); }
      await reload();
      draw();
    };
    el.querySelectorAll("#body .qa-row").forEach(tr => tr.onclick = () => {
      const d = el.querySelector(`.qa-detail[data-for="${CSS.escape(tr.dataset.id)}"]`);
      d.hidden = !d.hidden;
      if (!d.hidden) showQuestion(d.querySelector("[data-pv]"), toBankItem(list.find(y => y.id === tr.dataset.id)));
    });
    el.querySelectorAll("[data-act]").forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const id = b.closest(".qa-detail").dataset.for, x = list.find(y => y.id === id), act = b.dataset.act;
      if (act === "edit") return edit(await getQuestion(id).catch(() => x) || x);
      if (act === "del" && b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Bấm lần nữa để xóa"; return; }
      const reason = act === "no" ? b.closest(".row").querySelector("[data-reason]").value.trim() : "";
      if (act === "no" && !reason) { toast("Ghi lí do để người soạn biết cần sửa gì."); return; }
      b.disabled = true;
      try {
        if (act === "del") await removeQuestion(id);
        else await review(id, act === "ok", reason, ctx.user.uid);
        logBank(act === "del" ? "bank.edit" : "bank.review", { id, mon: x.mon, action: act === "del" ? "delete" : act === "ok" ? "approve" : "return", reason });
        resetBank(x.mon);
        toast(act === "del" ? `Đã xóa ${id}.` : act === "ok" ? `Đã duyệt ${id} vào ngân hàng.` : `Đã chuyển ${id} về người soạn để sửa.`);
        await reload();
        draw();
      } catch (er) { console.error(er); b.disabled = false; toast("Không thực hiện được: " + er.message, 5000); }
    });
  }

  await reload();
  if (reviewer && list.some(x => x.trang_thai === "cho_duyet" && canRev(x))) filter = "cho_duyet";
  draw();
}

// Đọc tệp hình thành ảnh nhúng: SVG giữ nguyên (tối đa 200 KB); ảnh khác thu nhỏ còn tối đa 1000×800 điểm ảnh,
// lưu PNG (nét vẽ rõ), nếu vẫn lớn thì chuyển JPEG và thu nhỏ dần cho vừa giới hạn của ngân hàng.
async function readImage(file) {
  const LIMIT = 280000;
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) {
    const text = await file.text();
    if (text.length > 200000) throw new Error("Tệp SVG quá lớn (tối đa 200 KB).");
    if (!/<svg[\s>]/i.test(text)) throw new Error("Tệp không phải hình SVG.");
    const bytes = new TextEncoder().encode(text);
    let bin = ""; bytes.forEach(b => { bin += String.fromCharCode(b); });
    return "data:image/svg+xml;base64," + btoa(bin);
  }
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Chỉ nhận ảnh PNG, JPEG, WebP, GIF hoặc SVG.");
  if (file.size > 15e6) throw new Error("Ảnh quá lớn (tối đa 15 MB trước khi thu nhỏ).");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error("Không đọc được ảnh.")); i.src = url; });
    let scale = Math.min(1, 1000 / img.naturalWidth, 800 / img.naturalHeight);
    for (let k = 0; k < 6; k++) {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      const png = c.toDataURL("image/png");
      if (png.length <= LIMIT) return png;
      const jpg = c.toDataURL("image/jpeg", 0.85);
      if (jpg.length <= LIMIT) return jpg;
      scale *= 0.75;
    }
    throw new Error("Ảnh quá lớn, không thu nhỏ được cho vừa ngân hàng.");
  } finally { URL.revokeObjectURL(url); }
}
