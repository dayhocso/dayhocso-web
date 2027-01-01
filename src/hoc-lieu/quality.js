import { db, collection, query, where, getDocs, call } from "../core/backend.js";
import { getQuestionSubjects, getBlueprints, getQuestions, resetBank } from "../core/data.js";
import { hashParams } from "../app.js";
import { bankTabs } from "./bank-tabs.js";
import { GROUPS, nhomOf, bankPerm } from "./question-rules.js";
import { planView } from "./bank-plan-view.js";
import { esc, rich, renderMath, downloadCSV } from "../core/util.js";
import { analyzeBank, bankStructure, scoreStats, cronbachAlpha, alphaLabel, difficultyLabel, RATING, MUC_DO, DANG, NGUONG } from "./item-analysis.js";

// Ngân hàng câu hỏi: phân tích sau thi (độ khó, độ phân biệt, phương án nhiễu), cơ cấu ngân hàng, phổ điểm.
const KIND = { all: "Tất cả bài làm", mock: "Luyện đề đủ cấu trúc", practice: "Luyện theo chủ đề", exam: "Kì thi của trường" };
const ORDER = ["loai", "kem", "tam", "tot", "rat-tot", "chua-du", "chua-dung"];
const num = (x, d = 2) => x === null || x === undefined ? "–" : Number(x).toFixed(d).replace(".", ",");
const pct = x => x === null || x === undefined ? "–" : Math.round(x * 100) + "%";

export async function render(el, ctx) {
  const p = ctx.profile;
  const perm = bankPerm(p);
  if (!perm.admin && p.bankRole !== "reviewer") { location.hash = "#/ngan-hang/bo-sung"; return; }
  const [allSubs, bps] = await Promise.all([getQuestionSubjects(), getBlueprints()]);
  // Người duyệt chỉ xem ngân hàng các môn được giao.
  const subs = allSubs.filter(s => perm.canSeeBank(s.id));
  if (!subs.length) { el.innerHTML = `<div class="card">Tài khoản chưa được giao môn nào.</div>`; return; }
  const hp = hashParams();
  let tab = ["items", "plan", "bank", "scores", "guide"].includes(hp.get("tab")) ? hp.get("tab") : "items";
  const mon0 = subs.some(s => s.id === hp.get("mon")) ? hp.get("mon") : subs[0].id;
  const sq = p.role === "admin" ? collection(db, "schools")
    : p.role === "province" ? query(collection(db, "schools"), where("provinceId", "==", p.provinceId)) : null;
  const schools = sq ? (await getDocs(sq)).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "vi")) : [];

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Học liệu</div><h1>Ngân hàng câu hỏi</h1>
      <p class="muted">Cơ cấu ngân hàng và chất lượng từng câu theo lí thuyết khảo thí cổ điển: độ khó, độ phân biệt, phương án nhiễu và độ tin cậy của đề, tính từ bài làm thật của học sinh. Thêm câu mới ở mục <a href="#/bo-sung-cau-hoi">Bổ sung câu hỏi</a>.</p></div>
      <div class="row">
        <select id="lop" style="width:auto" title="Lớp (theo mục Ôn luyện)"><option value="">Mọi lớp</option>${GROUPS.map(g => `<option value="${g.id}">${g.short}</option>`).join("")}</select>
        <select id="sub" style="width:auto">${subs.map(s => `<option value="${s.id}" ${s.id === mon0 ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
        ${sq ? `<select id="sch" style="width:auto"><option value="">${p.role === "admin" ? "Toàn hệ thống" : "Toàn tỉnh"}</option>${schools.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select>` : ""}
        <select id="kind" style="width:auto">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
        <select id="exp" style="width:auto" title="Xuất ngân hàng môn đang chọn"><option value="">Xuất ngân hàng…</option><option value="xlsx">Excel (theo tệp mẫu, nhập lại được)</option><option value="json">JSON (dayhocso)</option><option value="moodle">Moodle XML</option></select>
      </div></div>
    <div class="tabs" id="tabs" style="margin-bottom:16px">${bankTabs(tab, { inPage: true, mon: mon0 })}
    </div>
    <div id="body"><div class="card"><p class="muted">Đang tải…</p></div></div>`;

  const $ = s => el.querySelector(s);
  let cache = {}, state = null;
  $("#exp").onchange = async () => {
    const kind = $("#exp").value; $("#exp").value = "";
    if (!kind) return;
    const sub = $("#sub").value, s = subs.find(x => x.id === sub);
    const E = await import("./bank-export.js");
    const items = await getQuestions(sub);
    const topic = id => { for (const l of [s.topics, ...Object.values(s.groups || {})]) { const t = (l || []).find(x => x.id === id); if (t) return t.name; } return id; };
    const grp = q => (GROUPS.find(g => g.id === nhomOf(q)) || { name: "Ôn tập" }).name;
    const day = new Date().toISOString().slice(0, 10);
    if (kind === "json") E.download(`ngan-hang-${sub}-${day}.json`, JSON.stringify(items, null, 1));
    if (kind === "moodle") E.download(`ngan-hang-${sub}-${day}.xml`, E.toMoodleXML(items, "dayhocso/" + s.name), "application/xml");
    if (kind === "xlsx") {
      const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(E.toRows(items, s.name, topic, grp)), "Câu hỏi");
      XLSX.writeFile(wb, `ngan-hang-${sub}-${day}.xlsx`);
    }
    call("logEvent", { type: "bank.export", data: { subject: sub, format: kind, count: items.length } }).catch(() => null);
  };
  const filters = { rating: "", topic: "", q: "" };

  async function loadAttempts(sub, school) {
    const key = sub + "|" + school;
    if (cache[key]) return cache[key];
    const w = [where("subject", "==", sub)];
    if (p.role === "province") w.push(where("provinceId", "==", p.provinceId));
    if (p.role === "principal" || p.role === "teacher") w.push(where("schoolId", "==", p.schoolId));
    else if (school) w.push(where("schoolId", "==", school));
    const snap = await getDocs(query(collection(db, "attempts"), ...w));
    return (cache[key] = snap.docs.map(d => ({ id: d.id, ...d.data() })));
  }

  async function load() {
    const body = $("#body");
    body.innerHTML = `<div class="card"><p class="muted">Đang tải bài làm và ngân hàng câu hỏi…</p></div>`;
    const sub = $("#sub").value, school = $("#sch") ? $("#sch").value : "", kind = $("#kind").value;
    try {
      const [full, all] = await Promise.all([getQuestions(sub), loadAttempts(sub, school)]);
      // Lọc theo lớp (nhóm của ÔN LUYỆN); câu trong tệp ngân hàng có sẵn thuộc Ôn tập.
      const lop = $("#lop").value;
      const bank = lop ? full.filter(q => nhomOf(q) === lop) : full;
      const attempts = kind === "all" ? all : all.filter(a => a.kind === kind);
      const subject = subs.find(s => s.id === sub);
      state = { sub, lop, subject, bank, attempts, all, bp: bps[sub], analysis: analyzeBank(bank, attempts) };
      draw();
    } catch (e) {
      console.error(e);
      body.innerHTML = `<div class="card"><p class="error">Không tải được dữ liệu: ${esc(e.message)}</p></div>`;
    }
  }

  function draw() {
    const body = $("#body");
    if (tab === "items") body.innerHTML = state.sub === "van" ? essayView() : itemsView();
    if (tab === "plan") { planView(body, state, { bps, uid: ctx.user.uid, perm, detailHtml, reload: () => { resetBank(state.sub); cache = {}; return load(); } }); renderMath(body); return; }
    if (tab === "bank") body.innerHTML = bankView();
    if (tab === "scores") body.innerHTML = scoresView();
    if (tab === "guide") body.innerHTML = guideView();
    if (tab === "items" && state.sub !== "van") wireItems();
    renderMath(body);
  }

  const topicName = id => (state.subject.topics.find(t => t.id === id) || {}).name || id || "–";

  // ---------- Phân tích câu hỏi ----------
  function filtered() {
    const q = filters.q.trim().toLowerCase();
    return state.analysis.items
      .filter(it => !filters.rating || it.rating === filters.rating)
      .filter(it => !filters.topic || it.chu_de === filters.topic)
      .filter(it => !q || it.id.toLowerCase().includes(q))
      .sort((a, b) => ORDER.indexOf(a.rating) - ORDER.indexOf(b.rating) || (b.n - a.n));
  }

  function itemsView() {
    const a = state.analysis, t = a.tally;
    const withData = a.items.filter(i => i.n > 0).length, enough = a.items.filter(i => i.n >= NGUONG.minN).length;
    const review = (t.loai || 0) + (t.kem || 0);
    const topics = [...new Set(a.items.map(i => i.chu_de))];
    return `
      <div class="grid four qa-stats">
        <div class="card"><div class="small muted">Lượt làm bài được phân tích</div><div class="qa-big">${a.attempts}</div></div>
        <div class="card"><div class="small muted">Câu đã có học sinh làm</div><div class="qa-big">${withData}<span class="small muted"> / ${a.items.length}</span></div></div>
        <div class="card"><div class="small muted">Câu đủ dữ liệu (≥ ${NGUONG.minN} lượt)</div><div class="qa-big">${enough}</div></div>
        <div class="card"><div class="small muted">Câu cần sửa hoặc rà soát</div><div class="qa-big" style="color:var(--bad)">${review}</div></div>
      </div>
      <div class="card" style="margin-top:16px">
        <div class="row" style="justify-content:space-between;margin-bottom:10px">
          <div class="row">
            <select id="fRating" style="width:auto"><option value="">Mọi xếp loại</option>${ORDER.map(k => `<option value="${k}" ${filters.rating === k ? "selected" : ""}>${RATING[k].label} (${t[k] || 0})</option>`).join("")}</select>
            <select id="fTopic" style="width:auto"><option value="">Mọi chủ đề</option>${topics.map(k => `<option value="${k}" ${filters.topic === k ? "selected" : ""}>${esc(topicName(k))}</option>`).join("")}</select>
            <input id="fQ" placeholder="Tìm mã câu" value="${esc(filters.q)}" style="width:160px">
          </div>
          <button class="btn ghost small" id="csv">Xuất CSV</button>
        </div>
        ${a.attempts ? "" : `<p class="small" style="background:var(--accent-soft);padding:10px 12px;border-radius:10px">Chưa có bài làm nào trong phạm vi đang chọn. Khi học sinh làm tự đánh giá, thi thử hoặc kì thi, các chỉ số sẽ tự cập nhật.</p>`}
        <div class="table-wrap"><table class="qa-table">
          <thead><tr><th>Mã câu</th><th>Chủ đề</th><th>Mức độ</th><th>Dạng</th><th class="c">Lượt</th><th class="c" title="Tỉ lệ điểm đạt được">Độ khó p</th><th class="c" title="Nhóm 27% cao trừ nhóm 27% thấp">Độ phân biệt D</th><th class="c" title="Tương quan câu – phần còn lại của bài">r</th><th>Xếp loại</th><th>Cảnh báo</th></tr></thead>
          <tbody id="rows">${rowsHtml()}</tbody></table></div>
      </div>`;
  }

  function rowsHtml() {
    const list = filtered();
    if (!list.length) return `<tr><td colspan="10" class="muted">Không có câu nào khớp bộ lọc.</td></tr>`;
    return list.map(it => {
      const r = RATING[it.rating];
      const warn = it.flags.filter(f => f.level !== "info").length, info = it.flags.filter(f => f.level === "info").length;
      return `<tr class="qa-row" data-id="${esc(it.id)}">
        <td><b>${esc(it.id)}</b></td><td class="small">${esc(topicName(it.chu_de))}</td>
        <td class="small">${MUC_DO[it.muc_do] || "–"}</td><td class="small">${DANG[it.dang] || it.dang}</td>
        <td class="c">${it.n}</td>
        <td class="c">${num(it.p)}<div class="small muted">${difficultyLabel(it.p)}</div></td>
        <td class="c">${dBar(it.D)}</td><td class="c">${num(it.r)}</td>
        <td><span class="pill ${r.cls}">${r.label}</span></td>
        <td class="small">${warn ? `<span class="pill bad">${warn}</span>` : ""} ${info ? `<span class="pill grey">${info} ghi chú</span>` : ""}</td></tr>
        <tr class="qa-detail hidden" data-for="${esc(it.id)}"><td colspan="10"></td></tr>`;
    }).join("");
  }

  function dBar(D) {
    if (D === null || D === undefined) return "–";
    const w = Math.min(100, Math.abs(D) * 100);
    const cls = D < 0 ? "neg" : D < NGUONG.dpbDat ? "low" : D < NGUONG.dpbTot ? "mid" : "ok";
    return `<div class="dbar ${cls}"><i style="width:${w}%"></i></div><span class="small">${num(D)}</span>`;
  }

  function detailHtml(id) {
    const it = state.analysis.items.find(x => x.id === id);
    const q = state.bank.find(x => x.id === id);
    if (!it || !q) return "";
    let dist = "";
    if (it.options) dist = `<table class="qa-mini"><thead><tr><th>Phương án</th><th>Nội dung</th><th class="c">Tất cả</th><th class="c">Nhóm cao</th><th class="c">Nhóm thấp</th></tr></thead><tbody>
      ${it.options.map(o => `<tr class="${o.key ? "key" : ""}"><td><b>${"ABCD"[o.i]}</b>${o.key ? ' <span class="pill good">Đáp án</span>' : ""}</td><td>${rich(o.text)}</td>
        <td class="c">${bar(o.all)}</td><td class="c">${bar(o.hi)}</td><td class="c">${bar(o.lo)}</td></tr>`).join("")}
      <tr><td class="muted">Bỏ trống</td><td></td><td class="c">${pct(it.blank)}</td><td></td><td></td></tr></tbody></table>`;
    if (it.tfItems) dist = `<table class="qa-mini"><thead><tr><th>Ý</th><th>Mệnh đề</th><th class="c">Đáp án</th><th class="c">Tỉ lệ xác định đúng</th><th class="c">Độ phân biệt</th></tr></thead><tbody>
      ${it.tfItems.map(t => `<tr><td><b>${"abcd"[t.i]})</b></td><td>${rich(t.text)}</td><td class="c">${t.dung ? "Đúng" : "Sai"}</td><td class="c">${bar(t.p)}</td><td class="c">${num(t.D)}</td></tr>`).join("")}</tbody></table>`;
    if (it.wrong) dist = `<p class="small"><b>Đáp án:</b> ${esc([].concat(q.dap_an).join(" hoặc ").replace(/\./g, ","))} · Bỏ trống: ${pct(it.blank)}</p>
      ${it.wrong.length ? `<table class="qa-mini"><thead><tr><th>Đáp số sai hay gặp</th><th class="c">Số lượt</th><th class="c">Tỉ lệ</th></tr></thead><tbody>${it.wrong.map(w => `<tr><td>${esc(w.v.replace(/\./g, ","))}</td><td class="c">${w.c}</td><td class="c">${pct(w.pct)}</td></tr>`).join("")}</tbody></table>` : `<p class="small muted">Chưa có đáp số sai.</p>`}`;
    return `<div class="qa-box">
      ${q.doan_van ? `<details style="margin-bottom:8px"><summary class="small">Xem đoạn văn của nhóm câu</summary><div class="passage">${rich(q.doan_van).replace(/\{(\d+)\}/g, (m, d) => `<b>(${d})</b> ____`)}</div></details>` : ""}
      <div class="stem">${q.de ? rich(q.de) : `<span class="muted">Chỗ trống (${q.so}) trong đoạn văn.</span>`}</div>
      ${it.flags.length ? `<ul class="qa-flags">${it.flags.map(f => `<li class="${f.level}">${esc(f.text)}</li>`).join("")}</ul>` : `<p class="small" style="color:var(--good)">Không có cảnh báo.</p>`}
      ${it.n ? dist : `<p class="small muted">Câu này chưa xuất hiện trong bài làm nào.</p>`}
      ${q.loi_giai ? `<div class="explain"><b>Lời giải.</b> ${rich(q.loi_giai)}</div>` : ""}
    </div>`;
  }
  const bar = x => x === null || x === undefined ? "–" : `<div class="obar"><i style="width:${Math.round(x * 100)}%"></i></div><span class="small">${pct(x)}</span>`;

  function wireItems() {
    const rows = $("#rows");
    const redraw = () => { rows.innerHTML = rowsHtml(); };
    $("#fRating").onchange = e => { filters.rating = e.target.value; redraw(); };
    $("#fTopic").onchange = e => { filters.topic = e.target.value; redraw(); };
    $("#fQ").oninput = e => { filters.q = e.target.value; redraw(); };
    rows.onclick = e => {
      const tr = e.target.closest(".qa-row");
      if (!tr) return;
      const det = rows.querySelector(`.qa-detail[data-for="${CSS.escape(tr.dataset.id)}"]`);
      if (det.classList.toggle("hidden")) return;
      if (!det.dataset.ready) { det.firstElementChild.innerHTML = detailHtml(tr.dataset.id); det.dataset.ready = "1"; renderMath(det); }
    };
    $("#csv").onclick = () => {
      const out = [["Mã câu", "Chủ đề", "Mức độ", "Dạng", "Số lượt", "Độ khó p", "Độ phân biệt D", "Tương quan r", "Xếp loại", "Cảnh báo"]];
      for (const it of filtered()) out.push([it.id, topicName(it.chu_de), MUC_DO[it.muc_do] || "", DANG[it.dang] || it.dang, it.n, num(it.p, 3), num(it.D, 3), num(it.r, 3), RATING[it.rating].label, it.flags.map(f => f.text).join(" | ")]);
      downloadCSV(`chat-luong-cau-hoi-${state.sub}.csv`, out);
    };
  }

  // ---------- Ngữ văn: điểm trung bình từng câu của mỗi đề ----------
  function essayView() {
    const graded = state.attempts.filter(a => a.essaySetId && !a.pending);
    const sets = state.bank.filter(q => q.dang === "essay_set");
    return `<div class="card"><p class="muted small">Ngữ văn chấm tự luận nên không tính độ phân biệt theo phương án. Bảng dưới cho biết điểm trung bình từng câu của mỗi đề (${graded.length} bài đã chấm), giúp phát hiện câu hỏi quá khó, quá dễ hoặc hướng dẫn chấm chưa thống nhất.</p>
      ${sets.map(s => {
        const xs = graded.filter(a => a.essaySetId === s.id);
        return `<h3 style="margin-top:18px">${esc(s.tieu_de)} <span class="small muted">${esc(s.the_loai || "")} · ${xs.length} bài</span></h3>
        <div class="table-wrap"><table class="qa-mini"><thead><tr><th>Câu</th><th>Yêu cầu</th><th class="c">Điểm tối đa</th><th class="c">Điểm TB</th><th class="c">Tỉ lệ đạt</th></tr></thead><tbody>
        ${s.cau.map((c, i) => {
          const ds = xs.map(a => (a.detail || []).find(d => d.id === c.id)).filter(d => d && d.earned !== null && d.earned !== undefined);
          const m = ds.length ? ds.reduce((t, d) => t + d.earned, 0) / ds.length : null;
          return `<tr><td>${i < 5 ? "Đọc hiểu " + (i + 1) : "Viết " + (i - 4)}</td><td class="small">${rich(c.hoi)}</td><td class="c">${num(c.diem, 1)}</td><td class="c">${num(m)}</td><td class="c">${m === null ? "–" : bar(m / c.diem)}</td></tr>`;
        }).join("")}</tbody></table></div>`;
      }).join("")}</div>`;
  }

  // ---------- Cơ cấu ngân hàng ----------
  function bankView() {
    if (state.sub === "van") {
      const sets = state.bank.filter(q => q.dang === "essay_set");
      return `<div class="card"><h3>Ngân hàng đề Ngữ văn</h3><p>${sets.length} đề, mỗi đề gồm 5 câu đọc hiểu (4,0 điểm) và 2 câu viết (6,0 điểm), kèm hướng dẫn chấm.</p>
        <ul>${sets.map(s => `<li>${esc(s.tieu_de)} – ${esc(s.the_loai || "")}</li>`).join("")}</ul></div>`;
    }
    const b = bankStructure(state.bank, state.bp);
    const lv = ["nhan_biet", "thong_hieu", "van_dung"], ty = ["mcq", "true_false", "short_answer"].filter(k => b.types[k]);
    const kt = b.keys.reduce((a, x) => a + x, 0) || 1;
    return `<div class="card" style="margin-bottom:16px"><h3>Theo chủ đề, mức độ, dạng câu</h3><div class="table-wrap"><table class="qa-mini">
        <thead><tr><th>Chủ đề</th>${lv.map(l => `<th class="c">${MUC_DO[l]}</th>`).join("")}${ty.map(t => `<th class="c">${DANG[t]}</th>`).join("")}<th class="c">Tổng</th></tr></thead>
        <tbody>${Object.entries(b.topics).map(([k, v]) => `<tr><td>${esc(topicName(k))}</td>${lv.map(l => `<td class="c">${v[l] || 0}</td>`).join("")}${ty.map(t => `<td class="c">${v[t] || 0}</td>`).join("")}<td class="c"><b>${v.total}</b></td></tr>`).join("")}
        <tr><td><b>Tổng</b></td>${lv.map(l => `<td class="c"><b>${b.levels[l] || 0}</b></td>`).join("")}${ty.map(t => `<td class="c"><b>${b.types[t] || 0}</b></td>`).join("")}<td class="c"><b>${b.total}</b></td></tr></tbody></table></div></div>
      <div class="grid two"><div class="card"><h3>Mức đáp ứng cấu trúc đề thi thử</h3>
        <p class="small muted">Nên có ít nhất 3–5 lần số câu mỗi phần để các đề thi thử ít trùng nhau.</p>
        <div class="table-wrap"><table class="qa-mini"><thead><tr><th>Phần</th><th class="c">Cần</th><th class="c">Đang có</th><th class="c">Gấp</th></tr></thead><tbody>
        ${b.supply.length ? "" : `<tr><td colspan="4" class="muted small">Môn này chưa có cấu trúc đề thi thử trên hệ thống.</td></tr>`}
        ${b.supply.map(s => `<tr><td class="small">${esc(s.label)}</td><td class="c">${s.need}</td><td class="c">${s.have}${s.groups ? `<div class="small muted">${s.groups} đoạn văn</div>` : ""}</td>
          <td class="c"><span class="pill ${s.ratio < 1 ? "bad" : s.ratio < 3 ? "accent" : "good"}">${num(s.ratio, 1)} lần</span></td></tr>`).join("")}</tbody></table></div></div>
        <div class="card"><h3>Phân bố đáp án câu nhiều lựa chọn</h3>
        ${b.keys.map((c, i) => `<div class="bar-row"><span class="small">Đáp án ${"ABCD"[i]}</span><div class="progress"><i style="width:${c / kt * 100}%"></i></div><b class="small">${c}</b></div>`).join("")}
        <p class="small muted">Đáp án nên rải tương đối đều (khoảng 25% mỗi phương án) để học sinh không đoán theo vị trí.</p>
      </div></div>`;
  }

  // ---------- Phổ điểm, độ tin cậy ----------
  function scoresView() {
    const kinds = ["mock", "practice", "exam"].filter(k => state.attempts.some(a => a.kind === k));
    if (!kinds.length) return `<div class="card"><p class="muted">Chưa có bài làm nào trong phạm vi đang chọn.</p></div>`;
    const exams = {};
    for (const a of state.attempts.filter(x => x.kind === "exam" && x.examId)) (exams[a.examId] = exams[a.examId] || { title: a.title, rows: [] }).rows.push(a);
    return `<div class="grid two">${kinds.map(k => {
      const s = scoreStats(state.attempts.filter(a => a.kind === k));
      const mx = Math.max(1, ...s.bins);
      return `<div class="card"><h3>${KIND[k]}</h3>
        <p class="small">${s.n} bài · Điểm TB <b>${num(s.mean)}</b> · Độ lệch chuẩn ${num(s.sd)} · Trung vị ${num(s.median)} · Thấp nhất ${num(s.min)} · Cao nhất ${num(s.max)}</p>
        <div class="hist">${s.bins.map((c, i) => `<div title="${i}–${i + 1} điểm: ${c} bài"><i style="height:${c / mx * 100}%"></i><span>${i}</span></div>`).join("")}</div>
        <p class="small muted">Phổ điểm theo khoảng 1 điểm (0 đến 10).</p></div>`;
    }).join("")}</div>
    ${Object.keys(exams).length ? `<div class="card" style="margin-top:16px"><h3>Độ tin cậy của đề kì thi (Cronbach's alpha)</h3>
      <p class="small muted">Chỉ tính cho đề cố định (mọi học sinh làm cùng bộ câu) và có từ 10 bài trở lên. Đề thi thử rút ngẫu nhiên nên không tính chỉ số này.</p>
      <div class="table-wrap"><table class="qa-mini"><thead><tr><th>Kì thi</th><th class="c">Số bài</th><th class="c">Số câu</th><th class="c">Alpha</th><th>Đánh giá</th></tr></thead><tbody>
      ${Object.values(exams).map(e => { const r = cronbachAlpha(e.rows); return `<tr><td>${esc(e.title)}</td><td class="c">${e.rows.length}</td><td class="c">${r ? r.k : "–"}</td><td class="c">${r ? num(r.alpha) : "–"}</td><td>${r ? alphaLabel(r.alpha) : '<span class="muted small">Chưa đủ dữ liệu</span>'}</td></tr>`; }).join("")}
      </tbody></table></div></div>` : ""}`;
  }

  function guideView() {
    return `<div class="card qa-guide">
      <h3>Các chỉ số</h3>
      <ul>
        <li><b>Độ khó p</b>: tỉ lệ điểm học sinh đạt được trên câu đó (0–1). Câu Đúng/Sai tính theo thang điểm của Bộ (1, 2, 3, 4 ý đúng được 0,1; 0,25; 0,5; 1 điểm). p &lt; 0,2: quá khó; 0,2–0,4: khó; 0,4–0,8: vừa sức; 0,8–0,9: dễ; trên 0,9: quá dễ.</li>
        <li><b>Độ phân biệt D</b>: xếp các bài làm theo tổng điểm, lấy 27% bài cao nhất và 27% bài thấp nhất; D là hiệu độ khó của hai nhóm. Theo thang Ebel: D ≥ 0,4 rất tốt; 0,3–0,39 tốt; 0,2–0,29 tạm được, nên chỉnh sửa; dưới 0,2 kém; D âm là dấu hiệu đáp án sai hoặc câu hỏi gây hiểu nhầm.</li>
        <li><b>Tương quan r</b>: hệ số tương quan giữa điểm câu và điểm phần còn lại của bài (không tính câu đó). r càng cao, câu càng đo đúng năng lực chung mà bài kiểm tra hướng tới.</li>
        <li><b>Phương án nhiễu</b>: phương án sai tốt là phương án được một số học sinh yếu chọn và ít học sinh giỏi chọn. Phương án dưới 5% lượt chọn không có tác dụng; phương án được nhóm cao chọn nhiều hơn đáp án cần rà soát ngay.</li>
        <li><b>Độ tin cậy (Cronbach's alpha)</b> của đề cố định: từ 0,7 trở lên chấp nhận được, từ 0,8 tốt.</li>
      </ul>
      <h3>Xếp loại câu hỏi</h3>
      <ul>
        <li><span class="pill bad">Rà soát ngay</span> có cảnh báo nghiêm trọng (độ phân biệt âm, nhóm giỏi chọn phương án sai nhiều hơn đáp án).</li>
        <li><span class="pill accent">Cần sửa</span> D &lt; 0,2 hoặc quá khó, quá dễ.</li>
        <li><span class="pill">Tạm được</span> 0,2 ≤ D &lt; 0,3. <span class="pill good">Tốt</span> 0,3 ≤ D &lt; 0,4. <span class="pill good">Rất tốt</span> D ≥ 0,4.</li>
        <li><span class="pill grey">Chưa đủ dữ liệu</span> dưới ${NGUONG.minN} lượt làm: chỉ số dao động mạnh, chỉ để tham khảo.</li>
      </ul>
      <h3>Lưu ý khi đọc kết quả</h3>
      <ul>
        <li>Mỗi học sinh chỉ tính lần đầu gặp câu; câu đã sửa nội dung trên web thì chỉ tính các bài làm sau khi sửa.</li>
        <li>Bài tự đánh giá có số câu ít và học sinh tự chọn chủ đề, nên độ phân biệt tính từ thi thử và kì thi đáng tin hơn. Dùng bộ lọc nguồn dữ liệu để so sánh.</li>
        <li>Chỉ số phụ thuộc nhóm học sinh: cùng một câu có thể dễ với trường này, khó với trường khác.</li>
        ${p.role === "province" ? "<li>Bài làm kì thi do trường tổ chức không gắn mã tỉnh nên không có trong phạm vi Toàn tỉnh; chọn từng trường để xem.</li>" : ""}
        <li>Kết quả là căn cứ để giáo viên xem lại câu hỏi, không tự động loại câu khỏi ngân hàng.</li>
      </ul></div>`;
  }

  $("#tabs").onclick = e => {
    const a = e.target.closest(".tab"); if (!a || !a.dataset.t) return;
    e.preventDefault();
    tab = a.dataset.t;
    el.querySelectorAll("#tabs .tab").forEach(x => x.classList.toggle("active", x === a));
    if (state) draw();
  };
  $("#sub").onchange = () => {
    filters.topic = "";
    const b = el.querySelector('#tabs a:not([data-t])');
    if (b) b.href = "#/ngan-hang/bo-sung?mon=" + $("#sub").value;
    load();
  };
  $("#kind").onchange = load;
  $("#lop").onchange = () => { filters.topic = ""; load(); };
  if ($("#sch")) $("#sch").onchange = load;
  load();
}
