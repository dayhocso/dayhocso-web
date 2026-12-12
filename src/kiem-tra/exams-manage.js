import { db, collection, getDocs, query, where, doc, updateDoc, call } from "../core/firebase.js";
import { getBankSubjects, getBlueprints, getQuestionSubjects } from "../core/data.js";
import { MUC_DO, DANG } from "../hoc-lieu/question-rules.js";
import { SPEC_LABEL } from "./device-check.js";
import { esc, toast, fmtDate } from "../core/util.js";

const STATUS = { draft: ["grey", "Nháp"], open: ["good", "Đang mở"], closed: ["bad", "Đã đóng"] };

export function roomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = new Uint32Array(6); crypto.getRandomValues(b);
  return Array.from(b, n => chars[n % chars.length]).join("");
}

// Quản lý kì thi của trường: tạo kì thi, phát mã phòng, mở/đóng, vào phòng coi thi.
export async function render(el, ctx) {
  const p = ctx.profile;
  const canCreate = p.role === "principal" || (p.role === "teacher" && p.canCreateExam);
  const [subs0, bps, examSnap, staffSnap, qsubs] = await Promise.all([
    getBankSubjects(), getBlueprints(),
    getDocs(query(collection(db, "exams"), where("schoolId", "==", p.schoolId))),
    // Hiệu trưởng đọc giáo viên, học sinh của trường; giáo viên chỉ đọc học sinh (không xem tài khoản ngang cấp).
    getDocs(query(collection(db, "users"), where("schoolId", "==", p.schoolId), where("role", "in", p.role === "principal" ? ["teacher", "student"] : ["student"]))),
    getQuestionSubjects().catch(() => [])
  ]);
  // Môn THPT (ôn thi tốt nghiệp) và môn THCS có cấu trúc đề kiểm tra định kì theo Công văn 7991.
  // Môn THPT: thêm lựa chọn "kiểm tra định kì lớp 10–12 theo CV 7991" (mã môn kèm hậu tố @7991, cấu trúc chung _cv7991_thpt).
  const T7 = bps._cv7991_thpt || { subjects: {} };
  for (const [id, m] of Object.entries(T7.subjects || {})) bps[id + "@7991"] = { cv: "7991", title: `Kiểm tra định kì – ${m.name}`, minutes: m.minutes, useShort: !!m.useShort,
    note: "Kiểm tra định kì lớp 10–12 theo Công văn 7991/BGDĐT-GDTrH: trắc nghiệm khách quan 7 điểm, tự luận 3 điểm" + (m.useShort ? "." : "; môn không dùng trả lời ngắn, 2 điểm chuyển sang Đúng/Sai."),
    parts: T7.parts, rows: T7.rows, rowsNoShort: T7.rowsNoShort };
  const subs = [...subs0, ...qsubs.filter(q => q.cap === "thcs" && bps[q.id]).map(q => ({ id: q.id, name: q.name + " – kiểm tra định kì (CV 7991)" })),
    ...Object.entries(T7.subjects || {}).filter(([id]) => qsubs.some(q => q.id === id)).map(([id, m]) => ({ id: id + "@7991", name: m.name + " (THPT) – kiểm tra định kì lớp 10–12 (CV 7991)" }))];
  const people = [{ uid: ctx.user.uid, ...p }, ...staffSnap.docs.map(d => ({ uid: d.id, ...d.data() }))];
  const teachers = people.filter(u => ["teacher", "principal"].includes(u.role));
  const classes = [...new Set(people.filter(u => u.role === "student").map(u => u.className))].sort();
  const exams = examSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(e => p.role === "principal" || e.createdBy === ctx.user.uid || (e.rooms || []).some(r => (r.proctors || []).includes(ctx.user.uid)))
    .sort((a, b) => (b.start?.seconds || 0) - (a.start?.seconds || 0));
  const testable = subs.filter(s => bps[s.id] && bps[s.id].kind !== "essay_set");

  const local = d => { const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 16); };
  const now = new Date();

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Quản lý kì thi</h1>
      <p class="muted">Kì thi của nhà trường. Học sinh chỉ thấy kì thi khi kì thi đang mở, đúng lớp, và phải nhập mã phòng thi.</p></div></div>
    <div class="card" style="margin-bottom:18px"><h3>Danh sách kì thi</h3><div class="table-wrap"><table>
      <thead><tr><th>Kì thi</th><th>Thời gian</th><th>Lớp</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${exams.map(e => `<tr><td><b>${esc(e.name)}</b><div class="small muted">${esc(e.subjectName || e.subject)} · ${e.durationMin} phút · ${(e.rooms || []).length} phòng${e.variants ? ` · ${e.variants} đề gốc` : ""}${e.releaseMode === "manual" ? " · giám thị phát đề" : ""}</div></td>
        <td class="small">${fmtDate(e.start)} → ${fmtDate(e.end)}</td><td class="small">${esc((e.classes || []).join(", "))}</td>
        <td><span class="pill ${STATUS[e.status][0]}">${STATUS[e.status][1]}</span></td>
        <td><div class="row" style="gap:6px"><a class="btn small accent" href="#/coi-thi/${e.id}">Coi thi</a>
          ${p.role === "principal" || p.role === "admin" || e.createdBy === ctx.user.uid ? `<button class="btn small ghost" data-word="${e.id}" title="Tải đề thi, đáp án và hướng dẫn chấm dạng Word">Xuất Word</button>` : ""}
          ${p.role === "principal" || e.createdBy === ctx.user.uid ? `<button class="btn small ghost" data-st="${e.id}" data-to="${e.status === "open" ? "closed" : "open"}">${e.status === "open" ? "Đóng" : "Mở"}</button>` : ""}</div></td></tr>`).join("")
        || `<tr><td colspan="5" class="muted">Chưa có kì thi.</td></tr>`}</tbody></table></div></div>
    ${canCreate ? `<form class="card" id="f"><h3>Tạo kì thi mới</h3>
      <div class="grid two">
        <div class="field"><label>Tên kì thi</label><input name="name" required placeholder="Thi thử tốt nghiệp lần 1 – Toán"></div>
        <div class="field"><label>Môn</label><select name="subject">${testable.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select></div>
        <div class="field"><label>Bắt đầu</label><input name="start" type="datetime-local" required value="${local(now)}"></div>
        <div class="field"><label>Kết thúc (hết giờ vào phòng)</label><input name="end" type="datetime-local" required value="${local(new Date(now.getTime() + 3 * 3600000))}"></div>
        <div class="field"><label>Thời gian làm bài (phút)</label><input name="duration" type="number" min="5" max="240" value="90" required></div>
        <div class="field"><label>Nguồn đề</label><select name="source">
          <option value="bank">Rút ngẫu nhiên từ ngân hàng câu hỏi (theo cấu trúc đề)</option>
          <option value="upload">Tải lên tệp đề riêng (JSON, giữ kín đáp án)</option></select></div>
        <div class="field" id="varField"><label>Số đề gốc</label><select name="variants">
          <option value="1">1 đề gốc</option><option value="2">2 đề gốc</option><option value="3">3 đề gốc</option><option value="4" selected>4 đề gốc</option></select>
          <div class="small muted">Học sinh được chia vào các đề gốc; mỗi em nhận thứ tự câu, phương án và mã đề riêng.</div></div>
        <div class="field"><label>Phát đề</label><select name="releaseMode">
          <option value="auto">Tự động khi học sinh vào phòng trong giờ thi</option>
          <option value="manual">Giám thị bấm “Phát đề” cho cả phòng cùng lúc</option></select></div>
        <div class="field"><label>Kiểm tra máy trước khi vào phòng</label><select name="minSpec">
          ${Object.entries(SPEC_LABEL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}</select></div>
        <div class="field"><label>Ân hạn nộp bài khi mất mạng (phút)</label><input name="graceMin" type="number" min="1" max="30" value="5"></div>
      </div>
      <div class="field"><label class="opt" style="margin:0 0 6px"><input type="checkbox" name="shuffleOptions" checked> <span>Trộn thứ tự phương án A, B, C, D (câu có “Cả A và B”, “Tất cả…” giữ nguyên)</span></label>
        <label class="opt" style="margin:0 0 6px"><input type="checkbox" name="requireFullscreen" checked> <span>Bắt buộc làm bài ở chế độ toàn màn hình (thoát ra tính là vi phạm)</span></label>
        <label class="opt" style="margin:0 0 6px"><input type="checkbox" name="requireSEB"> <span>Bắt buộc làm bài trong ứng dụng thi Safe Exam Browser (khóa máy: không mở được ứng dụng khác, điều khiển từ xa, màn hình phụ). Tải tệp cấu hình ở trang Coi thi.</span></label>
        <label class="opt" style="margin:0"><input type="checkbox" name="identityPhoto"> <span>Xác minh danh tính bằng ảnh webcam (chụp khi vào phòng và 5 phút một lần; dùng cho kì thi có học sinh nhiều trường)</span></label></div>
      <div class="field" id="mxField"><label>Cấu trúc đề</label><select name="structure">
          <option value="bp">Theo cấu trúc định dạng đề thi tốt nghiệp THPT của môn</option>
          <option value="matrix">Theo ma trận tự lập (dạng câu × chủ đề × mức độ)</option></select>
        <div id="cvBox" style="display:none;margin-top:8px"></div>
        <div id="mx" style="display:none;margin-top:8px"></div></div>
      <div class="field" id="upField" style="display:none"><label>Tệp đề (.json, cùng định dạng ngân hàng câu hỏi)</label><input type="file" name="file" accept=".json"></div>
      <div class="field"><label>Lớp dự thi</label><div class="row">${classes.map(c => `<label class="opt" style="margin:0"><input type="checkbox" name="cls" value="${esc(c)}"> <span>${esc(c)}</span></label>`).join("") || '<span class="muted small">Trường chưa có học sinh.</span>'}</div></div>
      <div class="field"><label>Phòng thi và người coi thi</label><div id="rooms"></div>
        <button type="button" class="btn small ghost" id="addRoom">+ Thêm phòng</button></div>
      <p class="error" id="err"></p>
      <div class="row"><button class="btn accent" name="open" value="1">Tạo và mở ngay</button><button class="btn ghost" name="draft" value="1">Lưu nháp</button></div>
    </form>` : `<div class="card muted">Bạn được phân công coi thi. Hiệu trưởng có thể cấp quyền tạo kì thi trong mục Tài khoản.</div>`}`;

  el.querySelectorAll("[data-word]").forEach(b => b.onclick = async () => {
    const e = exams.find(x => x.id === b.dataset.word);
    b.disabled = true;
    try { const { openWordExport } = await import("./exam-word-dialog.js"); await openWordExport(e); }
    catch (ex) { toast("Không mở được chức năng xuất Word: " + ex.message, 5000); }
    b.disabled = false;
  });
  el.querySelectorAll("[data-st]").forEach(b => b.onclick = async () => {
    await updateDoc(doc(db, "exams", b.dataset.st), { status: b.dataset.to });
    call("logEvent", { type: b.dataset.to === "open" ? "exam.open" : "exam.close", data: { examId: b.dataset.st } }).catch(() => null);
    toast(b.dataset.to === "open" ? "Đã mở kì thi." : "Đã đóng kì thi.");
    render(el, ctx);
  });
  const f = el.querySelector("#f");
  if (!f) return;

  const roomsBox = el.querySelector("#rooms");
  const addRoom = () => {
    const i = roomsBox.children.length + 1;
    const div = document.createElement("div");
    div.className = "row room"; div.style.marginBottom = "8px";
    div.innerHTML = `<input class="rname" value="Phòng ${i}" style="width:140px"><select class="rproc" style="width:auto">${teachers.map(t => `<option value="${t.uid}" ${t.uid === ctx.user.uid ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
      <span class="small muted">Mã phòng tạo tự động</span>`;
    roomsBox.appendChild(div);
  };
  addRoom();
  el.querySelector("#addRoom").onclick = addRoom;
  f.source.onchange = () => {
    el.querySelector("#upField").style.display = f.source.value === "upload" ? "" : "none";
    el.querySelector("#varField").style.display = f.source.value === "upload" ? "none" : "";
    el.querySelector("#mxField").style.display = f.source.value === "upload" ? "none" : "";
  };

  // ---- Ma trận đề: mỗi dòng một ô (dạng câu, chủ đề, mức độ, số câu); hiện số câu đang có trong ngân hàng ----
  const mxBox = el.querySelector("#mx");
  const cvBox = el.querySelector("#cvBox");
  const sid = () => f.subject.value.split("@")[0];
  const isCv = () => !!(bps[f.subject.value] && bps[f.subject.value].cv === "7991");
  // Phạm vi kiến thức của đề THCS: lớp, các chủ đề được kiểm tra (để trống là cả năm), có dùng phần trả lời ngắn.
  let scopeTopics = new Set(), useShort = true, nhom = "";
  const PTS = { mcq: 0.25, true_false: 1, short_answer: 0.5, essay: 1 };
  let stats = {}, rows = [];
  const topicsAll = sub => {
    const s = qsubs.find(x => x.id === sub);
    if (!s) return [];
    const seen = new Map();
    for (const list of [s.topics, ...Object.values(s.groups || {})]) for (const t of list || []) if (!seen.has(t.id)) seen.set(t.id, t.name);
    for (const k of Object.keys(stats)) { const c = k.split("|")[1]; if (c && !seen.has(c)) seen.set(c, c); }
    return [...seen].map(([id, name]) => ({ id, name }));
  };
  const avail = r => Object.entries(stats).filter(([k]) => { const [d, c, m] = k.split("|"); return d === r.dang && (!r.chu_de || c === r.chu_de) && (!r.muc_do || m === r.muc_do)
    && (!isCv() || !scopeTopics.size || scopeTopics.has(c)); }).reduce((a, [, v]) => a + v, 0);
  // Tổng điểm, tỉ lệ trắc nghiệm/tự luận và theo mức độ của ma trận (đối chiếu Công văn 7991: 7–3; Biết–Hiểu–Vận dụng 4–3–3).
  function summary() {
    const lv = { nhan_biet: 0, thong_hieu: 0, van_dung: 0, "": 0 }; let tn = 0, tl = 0;
    for (const r of rows) { const pt = (PTS[r.dang] || 0) * (Number(r.count) || 0); lv[r.muc_do || ""] += pt; if (r.dang === "essay") tl += pt; else tn += pt; }
    const f2 = x => String(Math.round(x * 100) / 100).replace(".", ",");
    const ok = Math.abs(tn + tl - 10) < 1e-6;
    return `<div class="small" style="margin-top:6px">Tổng <b class="${ok ? "" : "error"}">${f2(tn + tl)}</b> điểm · trắc nghiệm ${f2(tn)} – tự luận ${f2(tl)} (Công văn 7991: 7 – 3)
      · Biết ${f2(lv.nhan_biet)} – Hiểu ${f2(lv.thong_hieu)} – Vận dụng ${f2(lv.van_dung)}${lv[""] ? ` – chưa gán mức độ ${f2(lv[""])}` : ""} (khuyến nghị 4 – 3 – 3).
      Điểm mỗi câu: nhiều lựa chọn 0,25; Đúng/Sai 1 (4 ý); trả lời ngắn 0,5; tự luận theo điểm của câu (ngân hàng THCS: 1 điểm/câu).</div>`;
  }
  function drawCv() {
    const q = qsubs.find(x => x.id === sid());
    if (!isCv() || !q) { cvBox.style.display = "none"; return; }
    const groups = Object.keys(q.groups || {}).filter(g => /^lop-/.test(g) && (q.groups[g] || []).length);
    if (!nhom || !groups.includes(nhom)) nhom = groups[groups.length - 1] || "";
    const tps = (q.groups || {})[nhom] || [];
    cvBox.style.display = "";
    cvBox.innerHTML = `<div class="card" style="background:var(--soft,#faf6ef)">
      <p class="small" style="margin-top:0">${esc(bps[f.subject.value].note || "")}</p>
      <div class="row"><label>Lớp</label><select id="cvNhom" style="width:auto">${groups.map(g => `<option value="${g}" ${g === nhom ? "selected" : ""}>${esc(g.replace("lop-", "Lớp "))}</option>`).join("")}</select>
        <label class="opt" style="margin:0"><input type="checkbox" id="cvShort" ${useShort ? "checked" : ""}> <span>Có phần trả lời ngắn (bỏ chọn: 2 điểm chuyển sang Đúng/Sai)</span></label></div>
      <div class="field" style="margin-top:8px"><label>Phạm vi kiểm tra (chọn các chủ đề đã học; không chọn là cả năm)</label>
        <div class="row" style="gap:4px 14px">${tps.map(t => `<label class="opt" style="margin:0"><input type="checkbox" data-tp="${esc(t.id)}" ${scopeTopics.has(t.id) ? "checked" : ""}> <span>${esc(t.name)}</span></label>`).join("")}</div></div></div>`;
    cvBox.querySelector("#cvNhom").onchange = async e => { nhom = e.target.value; scopeTopics = new Set(); await fetchStats(); drawCv(); drawMx(); };
    cvBox.querySelector("#cvShort").onchange = e => { useShort = e.target.checked; resetCvRows(); drawMx(); };
    cvBox.querySelectorAll("[data-tp]").forEach(x => x.onchange = () => { x.checked ? scopeTopics.add(x.dataset.tp) : scopeTopics.delete(x.dataset.tp); drawMx(); });
  }
  function resetCvRows() {
    const bp = bps[f.subject.value];
    rows = ((useShort ? bp.rows : bp.rowsNoShort) || []).map(r => ({ chu_de: "", ...r }));
  }
  const dangs = sub => (qsubs.find(x => x.id === sub) || { dang: ["mcq"] }).dang.filter(d => d !== "essay_set");
  function drawMx() {
    const sub = sid(), tps = topicsAll(sub).filter(t => !isCv() || ((qsubs.find(x => x.id === sub) || {}).groups?.[nhom] || []).some(x => x.id === t.id)).filter(t => !isCv() || !scopeTopics.size || scopeTopics.has(t.id));
    const sel = (name, i, cur, opts) => `<select data-${name}="${i}" style="width:auto">${opts.map(([v, t]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    const total = d => rows.filter(r => r.dang === d).reduce((a, r) => a + (Number(r.count) || 0), 0);
    mxBox.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Dạng câu</th><th>Chủ đề</th><th>Mức độ</th><th>Số câu</th><th>Ngân hàng có</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => { const a = avail(r); return `<tr>
        <td>${sel("d", i, r.dang, dangs(sub).map(d => [d, DANG[d]]))}</td>
        <td>${sel("c", i, r.chu_de, [["", "Mọi chủ đề"], ...tps.map(t => [t.id, t.name])])}</td>
        <td>${sel("m", i, r.muc_do, [["", "Mọi mức độ"], ...Object.entries(MUC_DO)])}</td>
        <td><input data-n="${i}" type="number" min="1" max="100" value="${r.count}" style="width:80px"></td>
        <td>${a >= r.count ? `<span class="pill good">${a}</span>` : `<span class="pill bad" title="Không đủ câu">${a}</span>`}</td>
        <td><button type="button" class="btn small ghost" data-x="${i}">✕</button></td></tr>`; }).join("")}</tbody></table></div>
      <div class="row" style="margin-top:6px"><button type="button" class="btn small ghost" id="mxAdd">+ Thêm dòng</button>
      <span class="small muted">Tổng: ${dangs(sub).map(d => `${DANG[d]} ${total(d)} câu`).join(" · ")}. Điểm mỗi câu theo cấu trúc đề của môn.</span></div>${isCv() ? summary() : ""}`;
    mxBox.querySelectorAll("[data-d]").forEach(x => x.onchange = () => { rows[+x.dataset.d].dang = x.value; drawMx(); });
    mxBox.querySelectorAll("[data-c]").forEach(x => x.onchange = () => { rows[+x.dataset.c].chu_de = x.value; drawMx(); });
    mxBox.querySelectorAll("[data-m]").forEach(x => x.onchange = () => { rows[+x.dataset.m].muc_do = x.value; drawMx(); });
    mxBox.querySelectorAll("[data-n]").forEach(x => x.onchange = () => { rows[+x.dataset.n].count = Math.max(1, Number(x.value) || 1); drawMx(); });
    mxBox.querySelectorAll("[data-x]").forEach(x => x.onclick = () => { rows.splice(+x.dataset.x, 1); drawMx(); });
    mxBox.querySelector("#mxAdd").onclick = () => { rows.push({ dang: dangs(sub)[0], chu_de: "", muc_do: "", count: 1 }); drawMx(); };
  }
  async function fetchStats() {
    stats = {};
    try { stats = (await call("bankStats", { subject: sid(), ...(isCv() && nhom ? { nhom } : {}) })).stats || {}; } catch (e) { /* chưa triển khai */ }
  }
  async function loadStats() {
    const bp = bps[f.subject.value];
    if (isCv()) { useShort = bp.useShort !== false; resetCvRows(); drawCv(); await fetchStats(); drawMx(); return; }
    await fetchStats();
    // Ma trận khởi đầu: theo cấu trúc đề của môn, chia đều 3 mức độ.
    rows = bp ? bp.parts.filter(p => !p.phan).map(p => ({ dang: p.dang, chu_de: "", muc_do: "", count: p.count })) : [];
    if (f.structure.value === "matrix") drawMx();
  }
  // Môn THCS: luôn dựng đề theo ma trận Công văn 7991 (ma trận mặc định, sửa được từng dòng).
  function onSubject() {
    const cv = isCv(), sel = f.structure;
    sel.innerHTML = cv ? `<option value="matrix">Theo Công văn 7991: ma trận mặc định (sửa được từng dòng)</option>`
      : `<option value="bp">Theo cấu trúc định dạng đề thi tốt nghiệp THPT của môn</option><option value="matrix">Theo ma trận tự lập (dạng câu × chủ đề × mức độ)</option>`;
    if (cv) { f.duration.value = bps[f.subject.value].minutes || 60; scopeTopics = new Set(); nhom = ""; }
    else cvBox.style.display = "none";
    mxBox.style.display = sel.value === "matrix" ? "" : "none";
    if (sel.value === "matrix") loadStats();
  }
  f.structure.onchange = () => { mxBox.style.display = f.structure.value === "matrix" ? "" : "none"; if (f.structure.value === "matrix") loadStats(); };
  f.subject.addEventListener("change", onSubject);
  onSubject();

  let mode = "open";
  f.querySelector("[name=open]").onclick = () => { mode = "open"; };
  f.querySelector("[name=draft]").onclick = () => { mode = "draft"; };
  f.onsubmit = async e => {
    e.preventDefault();
    const err = el.querySelector("#err"); err.textContent = "";
    const cls = [...f.querySelectorAll("[name=cls]:checked")].map(i => i.value);
    if (!cls.length) { err.textContent = "Chọn ít nhất một lớp dự thi."; return; }
    const start = new Date(f.start.value), end = new Date(f.end.value);
    if (!(end > start)) { err.textContent = "Thời gian kết thúc phải sau thời gian bắt đầu."; return; }
    const subject = f.subject.value;
    let questions = null;
    if (f.source.value === "upload") {
      const file = f.file.files[0];
      if (!file) { err.textContent = "Chọn tệp đề."; return; }
      try { questions = JSON.parse(await file.text()); if (!Array.isArray(questions)) throw new Error("Tệp phải là danh sách câu hỏi."); }
      catch (ex) { err.textContent = "Không đọc được đề: " + ex.message; return; }
    }
    const rooms = [...roomsBox.querySelectorAll(".room")].map((r, i) => ({ name: r.querySelector(".rname").value.trim() || `Phòng ${i + 1}`, proctors: [r.querySelector(".rproc").value] }));
    const btns = f.querySelectorAll("button"); btns.forEach(b => b.disabled = true);
    try {
      const r = await call("createExam", {
        name: f.name.value.trim(), subject: subject.split("@")[0], subjectName: subs.find(x => x.id === subject).name.replace(/ – kiểm tra định kì.*$/, "") + (isCv() && nhom ? ` – lớp ${nhom.replace("lop-", "")}` : ""), classes: cls,
        start: start.getTime(), end: end.getTime(), durationMin: Number(f.duration.value), source: f.source.value, questions,
        matrix: f.source.value === "bank" && f.structure.value === "matrix" ? rows.filter(r => r.count > 0) : null,
        ...(isCv() ? { cv: "7991", useShort, topics: [...scopeTopics], nhom } : {}),
        variants: Number(f.variants.value), releaseMode: f.releaseMode.value, minSpec: f.minSpec.value, graceMin: Number(f.graceMin.value),
        shuffleOptions: f.shuffleOptions.checked, requireFullscreen: f.requireFullscreen.checked, requireSEB: f.requireSEB.checked, identityPhoto: f.identityPhoto.checked, rooms, status: mode
      });
      toast(r.short ? `Đã tạo kì thi. Lưu ý: ngân hàng chưa đủ câu${r.missing && r.missing.length ? ` ở dòng ${r.missing.map(m => m.row).join(", ")} của ma trận` : " cho đề đầy đủ"}.` : "Đã tạo kì thi. Mã phòng xem trong trang Coi thi.", 6000);
      location.hash = `#/coi-thi/${r.id}`;
    } catch (ex) { err.textContent = "Không tạo được kì thi: " + ex.message; btns.forEach(b => b.disabled = false); }
  };
}
