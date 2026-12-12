import { db, collection, getDocs, query, where, doc, updateDoc, call } from "../core/firebase.js";
import { getBlueprints, getQuestionSubjects } from "../core/data.js";
import { MUC_DO, DANG } from "../hoc-lieu/question-rules.js";
import { esc, toast, fmtDate } from "../core/util.js";

// Đánh giá định kì: xây dựng đề kiểm tra định kì (giữa kì, cuối kì) theo Công văn 7991/BGDĐT-GDTrH
// – chọn môn, lớp, phạm vi chủ đề, sửa ma trận mặc định 7–3 và 4–3–3 – rồi
//   (1) giao cho lớp làm trên máy (tạo kì thi của trường), hoặc (2) tải đề và đáp án ra file Word.

const KI = ["Kiểm tra giữa học kì I", "Kiểm tra cuối học kì I", "Kiểm tra giữa học kì II", "Kiểm tra cuối học kì II", "Kiểm tra định kì"];
const PTS = { mcq: 0.25, true_false: 1, short_answer: 0.5, essay: 1 };
const STATUS = { draft: ["grey", "Nháp"], open: ["good", "Đang mở"], closed: ["bad", "Đã đóng"] };

function schoolYear(d = new Date()) {
  const y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}–${y + 1}`;
}
function guessKi(d = new Date()) {
  const m = d.getMonth() + 1;
  return m >= 9 && m <= 11 ? 0 : m === 12 || m === 1 ? 1 : m >= 2 && m <= 3 ? 2 : 3;
}
const f2 = x => String(Math.round(x * 100) / 100).replace(".", ",");

export async function render(el, ctx) {
  const p = ctx.profile;
  const school = ["principal", "teacher"].includes(p.role);
  const canBuild = p.role === "admin" || p.role === "principal" || (p.role === "teacher" && p.canCreateExam);
  const canAssign = school && canBuild;
  el.innerHTML = `<div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Đánh giá định kì</h1>
    <p class="muted">Xây dựng đề kiểm tra giữa kì, cuối kì theo Công văn 7991/BGDĐT-GDTrH: trắc nghiệm khách quan 7 điểm, tự luận 3 điểm;
      mức độ Biết – Hiểu – Vận dụng khoảng 4 – 3 – 3. Đề rút từ ngân hàng câu hỏi đã duyệt, rồi giao cho lớp làm trên máy hoặc tải về file Word.</p></div></div>
    <div id="body"><div class="card muted">Đang tải…</div></div>`;
  const body = el.querySelector("#body");
  if (!canBuild) {
    body.innerHTML = `<div class="card">Bạn chưa có quyền ra đề kiểm tra. Hiệu trưởng cấp quyền “Cho tạo kì thi” cho giáo viên trong mục Tài khoản.</div>`;
    return;
  }

  const [bps, qsubs, examSnap, peopleSnap] = await Promise.all([
    getBlueprints(), getQuestionSubjects().catch(() => []),
    school ? getDocs(query(collection(db, "exams"), where("schoolId", "==", p.schoolId))).catch(() => null) : null,
    school ? getDocs(query(collection(db, "users"), where("schoolId", "==", p.schoolId), where("role", "in", p.role === "principal" ? ["teacher", "student"] : ["student"]))).catch(() => null) : null
  ]);

  // Môn có cấu trúc đề theo Công văn 7991: môn THCS (cv: "7991") và môn THPT lớp 10–12 (cấu trúc chung _cv7991_thpt, mã môn kèm @7991).
  const T7 = bps._cv7991_thpt || { subjects: {} };
  const subjects = [
    ...qsubs.filter(q => bps[q.id] && bps[q.id].cv === "7991").map(q => ({ id: q.id, mon: q.id, name: q.name.replace(/\s*\((THCS|THPT)\)\s*/g, " ").trim(), cap: "THCS", bp: bps[q.id] })),
    ...Object.entries(T7.subjects || {}).filter(([id]) => qsubs.some(q => q.id === id)).map(([id, m]) => ({
      id: id + "@7991", mon: id, name: m.name, cap: "THPT",
      bp: { cv: "7991", minutes: m.minutes || 45, useShort: !!m.useShort, parts: T7.parts, rows: T7.rows, rowsNoShort: T7.rowsNoShort,
        note: "Trắc nghiệm khách quan 7 điểm, tự luận 3 điểm" + (m.useShort ? "." : "; môn không dùng trả lời ngắn, 2 điểm chuyển sang Đúng/Sai.") } }))
  ];
  if (!subjects.length) { body.innerHTML = `<div class="card muted">Chưa có môn nào có cấu trúc đề kiểm tra định kì.</div>`; return; }

  const people = [{ uid: ctx.user.uid, ...p }, ...(peopleSnap ? peopleSnap.docs.map(d => ({ uid: d.id, ...d.data() })) : [])];
  const teachers = people.filter(u => ["teacher", "principal"].includes(u.role));
  const classesAll = [...new Set(people.filter(u => u.role === "student" && u.className).map(u => u.className))].sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
  const exams = (examSnap ? examSnap.docs.map(d => ({ id: d.id, ...d.data() })) : [])
    .filter(e => e.cv === "7991" && (p.role === "principal" || e.createdBy === ctx.user.uid || (e.proctorUids || []).includes(ctx.user.uid)))
    .sort((a, b) => (b.start?.seconds || 0) - (a.start?.seconds || 0));

  // ---- trạng thái của đề đang dựng ----
  const st = { sub: subjects[0], nhom: "", topics: new Set(), useShort: true, rows: [], stats: {}, ki: guessKi() };
  const qsOf = s => qsubs.find(x => x.id === s.mon) || { groups: {}, topics: [], dang: ["mcq"] };
  const groupsOf = s => Object.keys(qsOf(s).groups || {}).filter(g => /^lop-/.test(g) && (qsOf(s).groups[g] || []).length);
  const lopNum = () => st.nhom.replace("lop-", "");

  body.innerHTML = `
    <form class="card" id="f" style="margin-bottom:18px" autocomplete="off">
      <h3>1. Thông tin đề</h3>
      <div class="grid two">
        <div class="field"><label>Kì kiểm tra</label><select name="ki">${KI.map((k, i) => `<option value="${i}" ${i === st.ki ? "selected" : ""}>${k}</option>`).join("")}</select></div>
        <div class="field"><label>Năm học</label><input name="year" value="${schoolYear()}"></div>
        <div class="field"><label>Môn</label><select name="sub">${["THCS", "THPT"].map(cap => {
          const list = subjects.filter(s => s.cap === cap);
          return list.length ? `<optgroup label="${cap}">${list.map(s => `<option value="${s.id}">${esc(s.name)}${cap === "THPT" ? " (THPT)" : ""}</option>`).join("")}</optgroup>` : "";
        }).join("")}</select></div>
        <div class="field"><label>Lớp (khối)</label><select name="nhom"></select></div>
        <div class="field"><label>Thời gian làm bài (phút)</label><input name="duration" type="number" min="15" max="180" required></div>
        <div class="field"><label>Số đề gốc</label><select name="variants">${[1, 2, 3, 4].map(n => `<option value="${n}" ${n === 2 ? "selected" : ""}>${n} đề gốc${n > 1 ? " (câu khác nhau)" : ""}</option>`).join("")}</select></div>
      </div>
      <div class="field"><label>Tên đề</label><input name="name" required></div>
      <p class="small muted" id="note" style="margin:0 0 8px"></p>
      <label class="opt" style="margin:0 0 8px"><input type="checkbox" name="short"> <span>Có phần trả lời ngắn (bỏ chọn: 2 điểm chuyển sang Đúng/Sai)</span></label>
      <div class="field"><label>Phạm vi kiểm tra (chọn các chủ đề đã học đến thời điểm kiểm tra; không chọn là cả năm)</label><div class="row" id="topics" style="gap:4px 14px"></div></div>
      <h3 style="margin-top:18px">2. Ma trận đề</h3>
      <p class="small muted" style="margin-top:0">Ma trận mặc định theo Công văn 7991; sửa được dạng câu, chủ đề, mức độ, số câu từng dòng. Cột “Ngân hàng có” là số câu đã duyệt phù hợp.</p>
      <div id="mx"></div>
      <h3 style="margin-top:18px">3. Sử dụng đề</h3>
      <p class="error" id="err"></p>
      <div class="row">
        <button type="button" class="btn accent" id="word">Tạo file Word (đề + đáp án)</button>
        ${canAssign ? `<button type="button" class="btn ghost" id="assignShow">Giao cho lớp làm trên máy…</button>` : ""}
      </div>
      ${canAssign ? `<div id="assign" class="card" style="display:none;margin-top:14px;background:var(--soft,#faf6ef)">
        <h3 style="margin-top:0">Giao cho lớp</h3>
        <p class="small muted" style="margin-top:0">Tạo kì thi của trường: học sinh các lớp được giao vào phòng bằng mã phòng thi, làm trắc nghiệm trên máy (chấm tự động),
          phần tự luận gõ trên máy và giáo viên chấm ở trang Chấm tự luận. Đề và đáp án của kì thi vẫn xuất Word được ở danh sách bên dưới.</p>
        <div class="field"><label>Lớp làm bài</label><div class="row" id="cls">${classesAll.map(c => `<label class="opt" style="margin:0"><input type="checkbox" name="cls" value="${esc(c)}"> <span>${esc(c)}</span></label>`).join("") || '<span class="muted small">Trường chưa có học sinh.</span>'}</div></div>
        <div class="grid two">
          <div class="field"><label>Bắt đầu</label><input name="start" type="datetime-local"></div>
          <div class="field"><label>Kết thúc (hết giờ vào phòng)</label><input name="end" type="datetime-local"></div>
        </div>
        <div class="field"><label>Phòng thi và người coi thi</label><div id="rooms"></div>
          <button type="button" class="btn small ghost" id="addRoom">+ Thêm phòng</button></div>
        <label class="opt" style="margin:0 0 6px"><input type="checkbox" name="fullscreen" checked> <span>Bắt buộc làm bài ở chế độ toàn màn hình</span></label>
        <div class="row" style="margin-top:8px"><button type="button" class="btn accent" data-go="open">Giao và mở ngay</button><button type="button" class="btn ghost" data-go="draft">Lưu nháp</button></div>
      </div>` : ""}
    </form>
    ${school ? `<div class="card"><h3>Đề kiểm tra định kì đã giao</h3><div class="table-wrap"><table>
      <thead><tr><th>Đề</th><th>Thời gian</th><th>Lớp</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${exams.map(e => `<tr><td><b>${esc(e.name)}</b><div class="small muted">${esc(e.subjectName || e.subject)} · ${e.durationMin} phút · ${e.variants || 1} đề gốc${e.summary ? ` · TN ${f2(e.summary.tn)} – TL ${f2(e.summary.tl)}` : ""}</div></td>
        <td class="small">${fmtDate(e.start)} → ${fmtDate(e.end)}</td><td class="small">${esc((e.classes || []).join(", "))}</td>
        <td><span class="pill ${(STATUS[e.status] || STATUS.draft)[0]}">${(STATUS[e.status] || STATUS.draft)[1]}</span></td>
        <td><div class="row" style="gap:6px"><a class="btn small accent" href="#/coi-thi/${e.id}">Coi thi</a>
          ${e.hasEssay ? `<a class="btn small ghost" href="#/cham-thi/${e.id}">Chấm tự luận</a>` : ""}
          ${p.role === "principal" || e.createdBy === ctx.user.uid ? `<button class="btn small ghost" data-wordx="${e.id}">Xuất Word</button>
            <button class="btn small ghost" data-st="${e.id}" data-to="${e.status === "open" ? "closed" : "open"}">${e.status === "open" ? "Đóng" : "Mở"}</button>` : ""}</div></td></tr>`).join("")
        || `<tr><td colspan="5" class="muted">Chưa giao đề kiểm tra định kì nào.</td></tr>`}</tbody></table></div></div>` : ""}`;

  const f = body.querySelector("#f");
  const mx = body.querySelector("#mx");
  const err = body.querySelector("#err");

  const defaultName = () => `${KI[Number(f.ki.value)]} – ${st.sub.name}${st.nhom ? " " + lopNum() : ""} – Năm học ${f.year.value.trim()}`;
  let nameTouched = false;
  f.name.oninput = () => { nameTouched = true; };
  const refreshName = () => { if (!nameTouched) f.name.value = defaultName(); };
  f.ki.onchange = refreshName; f.year.oninput = refreshName;

  function resetRows() {
    st.rows = ((st.useShort ? st.sub.bp.rows : st.sub.bp.rowsNoShort) || []).map(r => ({ chu_de: "", ...r }));
  }
  async function fetchStats() {
    st.stats = {};
    try { st.stats = (await call("bankStats", { subject: st.sub.mon, ...(st.nhom ? { nhom: st.nhom } : {}) })).stats || {}; } catch (e) { /* chưa triển khai */ }
  }
  const topicList = () => ((qsOf(st.sub).groups || {})[st.nhom] || []);
  function drawTopics() {
    body.querySelector("#topics").innerHTML = topicList().map(t => `<label class="opt" style="margin:0"><input type="checkbox" data-tp="${esc(t.id)}" ${st.topics.has(t.id) ? "checked" : ""}> <span>${esc(t.name)}</span></label>`).join("")
      || '<span class="small muted">Môn này chưa khai báo chủ đề theo lớp.</span>';
    body.querySelectorAll("[data-tp]").forEach(x => x.onchange = () => { x.checked ? st.topics.add(x.dataset.tp) : st.topics.delete(x.dataset.tp); drawMx(); });
  }
  const avail = r => Object.entries(st.stats).filter(([k]) => { const [d, c, m] = k.split("|"); return d === r.dang && (!r.chu_de || c === r.chu_de) && (!r.muc_do || m === r.muc_do)
    && (!st.topics.size || st.topics.has(c)); }).reduce((a, [, v]) => a + v, 0);
  const dangs = () => (qsOf(st.sub).dang || ["mcq"]).filter(d => d !== "essay_set" && (st.useShort || d !== "short_answer"));
  function summary() {
    const lv = { nhan_biet: 0, thong_hieu: 0, van_dung: 0, "": 0 }; let tn = 0, tl = 0;
    for (const r of st.rows) { const pt = (PTS[r.dang] || 0) * (Number(r.count) || 0); lv[r.muc_do || ""] += pt; if (r.dang === "essay") tl += pt; else tn += pt; }
    const ok = Math.abs(tn + tl - 10) < 1e-6;
    return `<div class="small" style="margin-top:6px">Tổng <b class="${ok ? "" : "error"}">${f2(tn + tl)}</b> điểm · trắc nghiệm ${f2(tn)} – tự luận ${f2(tl)} (Công văn 7991: 7 – 3)
      · Biết ${f2(lv.nhan_biet)} – Hiểu ${f2(lv.thong_hieu)} – Vận dụng ${f2(lv.van_dung)}${lv[""] ? ` – chưa gán mức độ ${f2(lv[""])}` : ""} (khuyến nghị 4 – 3 – 3).
      Điểm mỗi câu: nhiều lựa chọn 0,25; Đúng/Sai 1 (4 ý); trả lời ngắn 0,5; tự luận theo điểm của câu.</div>`;
  }
  function drawMx() {
    const tps = topicList().filter(t => !st.topics.size || st.topics.has(t.id));
    const sel = (name, i, cur, opts) => `<select data-${name}="${i}" style="width:auto">${opts.map(([v, t]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
    mx.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Dạng câu</th><th>Chủ đề</th><th>Mức độ</th><th>Số câu</th><th>Ngân hàng có</th><th></th></tr></thead><tbody>
      ${st.rows.map((r, i) => { const a = avail(r); return `<tr>
        <td>${sel("d", i, r.dang, dangs().map(d => [d, DANG[d]]))}</td>
        <td>${sel("c", i, r.chu_de, [["", "Mọi chủ đề trong phạm vi"], ...tps.map(t => [t.id, t.name])])}</td>
        <td>${sel("m", i, r.muc_do, [["", "Mọi mức độ"], ...Object.entries(MUC_DO)])}</td>
        <td><input data-n="${i}" type="number" min="1" max="100" value="${r.count}" style="width:80px"></td>
        <td>${a >= r.count ? `<span class="pill good">${a}</span>` : `<span class="pill bad" title="Ngân hàng không đủ câu cho dòng này">${a}</span>`}</td>
        <td><button type="button" class="btn small ghost" data-x="${i}" aria-label="Xóa dòng">✕</button></td></tr>`; }).join("")}</tbody></table></div>
      <div class="row" style="margin-top:6px"><button type="button" class="btn small ghost" id="mxAdd">+ Thêm dòng</button>
        <button type="button" class="btn small ghost" id="mxReset">Về ma trận mặc định</button></div>${summary()}`;
    mx.querySelectorAll("[data-d]").forEach(x => x.onchange = () => { st.rows[+x.dataset.d].dang = x.value; drawMx(); });
    mx.querySelectorAll("[data-c]").forEach(x => x.onchange = () => { st.rows[+x.dataset.c].chu_de = x.value; drawMx(); });
    mx.querySelectorAll("[data-m]").forEach(x => x.onchange = () => { st.rows[+x.dataset.m].muc_do = x.value; drawMx(); });
    mx.querySelectorAll("[data-n]").forEach(x => x.onchange = () => { st.rows[+x.dataset.n].count = Math.max(1, Number(x.value) || 1); drawMx(); });
    mx.querySelectorAll("[data-x]").forEach(x => x.onclick = () => { st.rows.splice(+x.dataset.x, 1); drawMx(); });
    mx.querySelector("#mxAdd").onclick = () => { st.rows.push({ dang: dangs()[0], chu_de: "", muc_do: "", count: 1 }); drawMx(); };
    mx.querySelector("#mxReset").onclick = () => { resetRows(); drawMx(); };
  }
  async function onNhom() {
    st.topics = new Set();
    refreshName(); drawTopics();
    mx.innerHTML = `<p class="muted small">Đang đếm câu trong ngân hàng…</p>`;
    await fetchStats(); drawMx();
  }
  async function onSubject() {
    st.sub = subjects.find(s => s.id === f.sub.value);
    st.useShort = st.sub.bp.useShort !== false;
    f.short.checked = st.useShort;
    f.duration.value = st.sub.bp.minutes || 60;
    body.querySelector("#note").textContent = st.sub.bp.note || "";
    const groups = groupsOf(st.sub);
    st.nhom = groups[groups.length - 1] || "";
    f.nhom.innerHTML = groups.map(g => `<option value="${g}" ${g === st.nhom ? "selected" : ""}>${esc(g.replace("lop-", "Lớp "))}</option>`).join("") || `<option value="">(chưa có lớp)</option>`;
    resetRows();
    await onNhom();
  }
  f.sub.onchange = onSubject;
  f.nhom.onchange = () => { st.nhom = f.nhom.value; onNhom(); };
  f.short.onchange = () => { st.useShort = f.short.checked; resetRows(); drawMx(); };
  await onSubject();

  const payload = () => ({
    subject: st.sub.mon, cv: "7991", useShort: st.useShort, topics: [...st.topics], nhom: st.nhom,
    matrix: st.rows.filter(r => r.count > 0).filter(r => st.useShort || r.dang !== "short_answer"), variants: Number(f.variants.value)
  });
  const subjectName = () => `${st.sub.name}${st.nhom ? " – lớp " + lopNum() : ""}`;
  const check = () => {
    err.textContent = "";
    if (!f.name.value.trim()) { err.textContent = "Nhập tên đề."; f.name.focus(); return false; }
    if (!st.rows.some(r => r.count > 0)) { err.textContent = "Ma trận chưa có dòng nào."; return false; }
    return true;
  };
  const shortMsg = r => r.short ? ` Lưu ý: ngân hàng chưa đủ câu${r.missing && r.missing.length ? ` ở dòng ${r.missing.map(m => m.row).join(", ")} của ma trận` : ""}, đề ít câu hơn ma trận.` : "";

  // (2) Tạo file Word: rút đề trên máy chủ (không tạo kì thi), mở hộp thoại xuất đề / đáp án.
  body.querySelector("#word").onclick = async e => {
    if (!check()) return;
    const btn = e.currentTarget; btn.disabled = true; const old = btn.textContent; btn.textContent = "Đang rút đề…";
    try {
      const r = await call("buildPeriodicPaper", payload());
      if (r.short) toast(shortMsg(r).trim(), 6000);
      const { openWordDialog } = await import("./exam-word-dialog.js");
      await openWordDialog({ name: f.name.value.trim(), subjectName: subjectName(), durationMin: Number(f.duration.value), provinceId: p.provinceId || "", schoolId: p.schoolId || "" }, r.papers);
    } catch (ex) { err.textContent = "Không tạo được đề: " + (ex.message || ex); }
    btn.disabled = false; btn.textContent = old;
  };

  // (1) Giao cho lớp: tạo kì thi của trường với ma trận này.
  if (canAssign) {
    const box = body.querySelector("#assign");
    const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const now = new Date();
    f.start.value = local(now); f.end.value = local(new Date(now.getTime() + 2 * 3600000));
    body.querySelector("#assignShow").onclick = () => { box.style.display = box.style.display === "none" ? "" : "none"; if (box.style.display === "") box.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
    // Tự chọn các lớp cùng khối với lớp của đề (6A, 6B… khi đề lớp 6).
    const tickByGrade = () => f.querySelectorAll("[name=cls]").forEach(i => { i.checked = !!st.nhom && new RegExp("^" + lopNum() + "(\\D|$)").test(i.value); });
    tickByGrade();
    f.nhom.addEventListener("change", tickByGrade); f.sub.addEventListener("change", () => setTimeout(tickByGrade, 0));
    const roomsBox = body.querySelector("#rooms");
    const addRoom = () => {
      const i = roomsBox.children.length + 1;
      const div = document.createElement("div");
      div.className = "row room"; div.style.marginBottom = "8px";
      div.innerHTML = `<input class="rname" value="Phòng ${i}" style="width:140px"><select class="rproc" style="width:auto">${(p.role === "teacher" ? teachers.filter(t => t.uid === ctx.user.uid) : teachers)
        .map(t => `<option value="${t.uid}" ${t.uid === ctx.user.uid ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
        <span class="small muted">Mã phòng tạo tự động</span>`;
      roomsBox.appendChild(div);
    };
    addRoom();
    body.querySelector("#addRoom").onclick = addRoom;
    box.querySelectorAll("[data-go]").forEach(b => b.onclick = async () => {
      if (!check()) return;
      const cls = [...f.querySelectorAll("[name=cls]:checked")].map(i => i.value);
      if (!cls.length) { err.textContent = "Chọn ít nhất một lớp làm bài."; return; }
      const start = new Date(f.start.value), end = new Date(f.end.value);
      if (!(end > start)) { err.textContent = "Thời gian kết thúc phải sau thời gian bắt đầu."; return; }
      const rooms = [...roomsBox.querySelectorAll(".room")].map((r, i) => ({ name: r.querySelector(".rname").value.trim() || `Phòng ${i + 1}`, proctors: [r.querySelector(".rproc").value] }));
      const btns = box.querySelectorAll("button"); btns.forEach(x => x.disabled = true);
      try {
        const r = await call("createExam", {
          ...payload(), name: f.name.value.trim(), subjectName: subjectName(), classes: cls,
          start: start.getTime(), end: end.getTime(), durationMin: Number(f.duration.value), source: "bank",
          releaseMode: "auto", minSpec: "basic", graceMin: 5, shuffleOptions: true, requireFullscreen: f.fullscreen.checked,
          requireSEB: false, identityPhoto: false, rooms, status: b.dataset.go
        });
        toast(`Đã giao đề cho ${cls.join(", ")}. Mã phòng xem trong trang Coi thi.${shortMsg(r)}`, 6000);
        location.hash = `#/coi-thi/${r.id}`;
      } catch (ex) { err.textContent = "Không giao được đề: " + (ex.message || ex); btns.forEach(x => x.disabled = false); }
    });
  }

  body.querySelectorAll("[data-wordx]").forEach(b => b.onclick = async () => {
    const e = exams.find(x => x.id === b.dataset.wordx);
    b.disabled = true;
    try { const { openWordExport } = await import("./exam-word-dialog.js"); await openWordExport(e); }
    catch (ex) { toast("Không mở được chức năng xuất Word: " + ex.message, 5000); }
    b.disabled = false;
  });
  body.querySelectorAll("[data-st]").forEach(b => b.onclick = async () => {
    await updateDoc(doc(db, "exams", b.dataset.st), { status: b.dataset.to });
    call("logEvent", { type: b.dataset.to === "open" ? "exam.open" : "exam.close", data: { examId: b.dataset.st } }).catch(() => null);
    toast(b.dataset.to === "open" ? "Đã mở kì thi." : "Đã đóng kì thi.");
    render(el, ctx);
  });
}
