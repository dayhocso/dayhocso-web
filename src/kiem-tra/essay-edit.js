import { db, collection, query, where, getDocs, Timestamp } from "../core/firebase.js";
import { getBankSubjects } from "../core/data.js";
import { esc, toast, round2 } from "../core/util.js";
import { getExam, getGuide, saveExam, newId, listSubs } from "./essay.js";
import { canEdit } from "./essay-hub.js";

// Soạn đề tự luận: đề bài từng câu, thang điểm, hướng dẫn chấm (lưu riêng, học sinh không đọc được),
// lớp được giao, giới hạn thời gian và hạn nộp.
export async function render(el, ctx, id) {
  const p = { ...ctx.profile, uid: ctx.user.uid };
  const isNew = id === "moi";
  const exam = isNew ? null : await getExam(id);
  if (!isNew && !exam) { el.innerHTML = `<div class="card">Không tìm thấy đề.</div>`; return; }
  if (exam && !canEdit(p, exam)) { el.innerHTML = `<div class="card">Chỉ người soạn đề, hiệu trưởng hoặc Quản trị sửa được đề này.</div>`; return; }
  const [guide, subs, subjects] = await Promise.all([
    exam ? getGuide(id) : { cau: {}, chung: "" },
    exam ? listSubs(p, id).catch(() => []) : [],
    getBankSubjects().catch(() => [])
  ]);
  const admin = p.role === "admin";
  const schools = admin ? (await getDocs(collection(db, "schools"))).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, "vi")) : [];
  const e = exam || { title: "", subject: "", intro: "", cau: [{ id: "c1", hoi: "", diem: 10 }], timeLimit: 0, closeAt: null, allowLink: true,
    schoolId: admin ? "*" : p.schoolId, classNames: [] };
  const local = ts => { if (!ts) return ""; const d = ts.toDate ? ts.toDate() : new Date(ts); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

  el.innerHTML = `<div class="page-head"><div><div class="crumbs"><a href="#/tu-luan">Thi tự luận</a></div><h1>${isNew ? "Tạo đề tự luận" : "Sửa đề tự luận"}</h1>
      <p class="muted">Hướng dẫn chấm chỉ giáo viên, cán bộ nhà trường và Quản trị xem được, hiện bên cạnh bài làm khi chấm.</p></div></div>
    ${subs.length ? `<div class="card" style="margin-bottom:14px;border-color:var(--accent)"><b>Đề đã có ${subs.length} bài làm.</b> <span class="small">Đổi câu hỏi hoặc thang điểm có thể làm lệch điểm các bài đã chấm.</span></div>` : ""}
    <form id="f">
      <div class="card" style="margin-bottom:14px"><div class="grid two">
        <div class="field"><label>Tên đề</label><input name="title" required maxlength="160" value="${esc(e.title)}" placeholder="Kiểm tra giữa kì – Nghị luận xã hội"></div>
        <div class="field"><label>Môn</label><input name="subject" list="subList" maxlength="60" value="${esc(e.subject)}" placeholder="Ngữ văn">
          <datalist id="subList">${subjects.map(s => `<option value="${esc(s.name)}">`).join("")}</datalist></div>
        ${admin ? `<div class="field"><label>Giao cho</label><select name="school"><option value="*">Mọi trường</option>
          ${schools.map(s => `<option value="${esc(s.id)}" ${s.id === e.schoolId ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>` : ""}
        <div class="field"><label>Thời gian làm bài (phút, 0 = không giới hạn)</label><input name="timeLimit" type="number" min="0" max="600" value="${e.timeLimit || 0}"></div>
        <div class="field"><label>Hạn nộp bài (để trống nếu không đặt)</label><input name="closeAt" type="datetime-local" value="${local(e.closeAt)}"></div>
        <div class="field"><label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" name="allowLink" style="width:auto" ${e.allowLink !== false ? "checked" : ""}>
          Cho học sinh nộp kèm đường dẫn bài viết tay (ảnh chụp, bản scan trên Google Drive)</label></div>
        <div class="field"><label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" name="blind" style="width:auto" ${e.blind ? "checked" : ""}>
          Chấm theo số phách: giáo viên chấm không thấy tên học sinh (hiệu trưởng hoặc người ra đề làm phách, ghép phách)</label></div>
      </div>
      <div class="field"><label>Lớp được giao</label><div class="row" id="cls"><span class="small muted">Đang tải…</span></div>
        <p class="small muted" style="margin:4px 0 0">Không chọn lớp nào thì mọi lớp trong phạm vi đều thấy đề.</p></div>
      <div class="field"><label>Ngữ liệu, yêu cầu chung (không bắt buộc)</label><textarea name="intro" rows="5" placeholder="Đọc đoạn trích sau và thực hiện các yêu cầu…">${esc(e.intro || "")}</textarea></div>
      </div>
      <h3>Câu hỏi và hướng dẫn chấm</h3>
      <div id="qs"></div>
      <button type="button" class="btn small ghost" id="addQ" style="margin-bottom:14px">+ Thêm câu</button>
      <div class="card"><div class="field"><label>Lưu ý chung khi chấm (không bắt buộc)</label>
        <textarea name="chung" rows="3" placeholder="Chấp nhận cách diễn đạt khác nếu đúng ý; trừ điểm lỗi chính tả…">${esc(guide.chung || "")}</textarea></div>
        <p class="error" id="err"></p>
        <div class="row" style="justify-content:space-between"><b id="sum"></b>
        <div class="row"><a class="btn ghost" href="#/tu-luan">Hủy</a>
          <button class="btn ghost" data-status="draft">Lưu nháp</button>
          <button class="btn accent" data-status="open">${exam?.status === "open" ? "Lưu" : "Lưu và mở đề"}</button></div></div></div>
    </form>`;

  const f = el.querySelector("#f");
  // Lớp: lấy từ học sinh của trường được giao.
  const clsBox = el.querySelector("#cls");
  const loadClasses = async () => {
    const sid = admin ? f.school.value : p.schoolId;
    if (sid === "*") { clsBox.innerHTML = `<span class="small muted">Đề cho mọi trường: giao theo tên lớp, ví dụ 12A1, 12A2 (cách nhau bởi dấu phẩy).</span>
      <input id="clsText" value="${esc((e.classNames || []).join(", "))}" placeholder="Để trống = mọi lớp">`; return; }
    const snap = await getDocs(query(collection(db, "users"), where("schoolId", "==", sid), where("role", "==", "student"))).catch(() => null);
    const classes = [...new Set([...(snap ? snap.docs.map(d => d.data().className) : []), ...(e.classNames || [])].filter(Boolean))].sort();
    clsBox.innerHTML = classes.map(c => `<label class="opt" style="margin:0"><input type="checkbox" name="cl" value="${esc(c)}" ${(e.classNames || []).includes(c) ? "checked" : ""}> <span>${esc(c)}</span></label>`).join("")
      || `<span class="small muted">Trường chưa có học sinh được gán lớp.</span>`;
  };
  if (admin) f.school.onchange = loadClasses;
  loadClasses();

  const qs = el.querySelector("#qs");
  const sum = () => {
    const t = round2([...qs.querySelectorAll(".qd")].reduce((s, i) => s + (Number(i.value) || 0), 0));
    el.querySelector("#sum").textContent = `Tổng điểm: ${t}`;
    return t;
  };
  const addQ = (c = { id: "", hoi: "", diem: 1 }) => {
    const div = document.createElement("div");
    div.className = "card qbox"; div.style.marginBottom = "12px"; div.dataset.id = c.id || newId().slice(3);
    div.innerHTML = `<div class="row" style="justify-content:space-between"><b class="qn"></b>
        <div class="row"><label style="margin:0">Điểm</label><input class="qd" type="number" min="0.25" max="100" step="0.25" value="${c.diem}" style="width:100px">
        <button type="button" class="btn small ghost qx">Xóa câu</button></div></div>
      <div class="field" style="margin-top:10px"><label>Đề bài</label><textarea class="qh" rows="3" required>${esc(c.hoi)}</textarea></div>
      <div class="field" style="margin:0"><label>Hướng dẫn chấm, đáp án, biểu điểm</label>
        <textarea class="qg" rows="5" placeholder="- Ý 1 (0,5 điểm): …&#10;- Ý 2 (0,5 điểm): …">${esc(guide.cau?.[c.id] || "")}</textarea></div>`;
    qs.appendChild(div);
    div.querySelector(".qd").oninput = sum;
    div.querySelector(".qx").onclick = () => {
      if (qs.children.length === 1) { toast("Đề cần ít nhất một câu."); return; }
      div.remove(); renumber(); sum();
    };
    renumber(); sum();
  };
  const renumber = () => [...qs.children].forEach((d, i) => { d.querySelector(".qn").textContent = "Câu " + (i + 1); });
  (e.cau || []).forEach(addQ);
  el.querySelector("#addQ").onclick = () => addQ();

  let status = "open";
  f.querySelectorAll("[data-status]").forEach(b => b.onclick = () => { status = b.dataset.status; });
  f.onsubmit = async ev => {
    ev.preventDefault();
    const err = el.querySelector("#err");
    const cau = [...qs.children].map(d => ({ id: d.dataset.id, hoi: d.querySelector(".qh").value.trim(), diem: Number(d.querySelector(".qd").value) }));
    if (cau.some(c => !c.hoi)) { err.textContent = "Còn câu chưa có đề bài."; return; }
    if (cau.some(c => !(c.diem > 0))) { err.textContent = "Điểm mỗi câu phải lớn hơn 0."; return; }
    if (cau.length > 30) { err.textContent = "Mỗi đề tối đa 30 câu."; return; }
    const schoolId = admin ? f.school.value : p.schoolId;
    const classNames = schoolId === "*"
      ? (el.querySelector("#clsText")?.value || "").split(",").map(s => s.trim()).filter(Boolean)
      : [...f.querySelectorAll("input[name=cl]:checked")].map(i => i.value);
    const closeAt = f.closeAt.value ? Timestamp.fromDate(new Date(f.closeAt.value)) : null;
    if (closeAt && status === "open" && closeAt.toDate() < new Date()) { err.textContent = "Hạn nộp đã qua. Đặt hạn mới hoặc để trống."; return; }
    const school = schools.find(s => s.id === schoolId);
    const data = {
      title: f.title.value.trim(), subject: f.subject.value.trim(), intro: f.intro.value.trim(),
      cau, maxScore: sum(), timeLimit: Math.max(0, Math.round(Number(f.timeLimit.value) || 0)), closeAt,
      allowLink: f.allowLink.checked, blind: f.blind.checked, status: exam?.status === "open" && status === "draft" ? "draft" : status,
      schoolId, provinceId: schoolId === "*" ? "" : (school ? school.provinceId || "" : p.provinceId || ""), classNames
    };
    if (isNew) Object.assign(data, { createdBy: p.uid, createdByName: p.name || "" });
    const g = { cau: Object.fromEntries([...qs.children].map(d => [d.dataset.id, d.querySelector(".qg").value.trim()])), chung: f.chung.value.trim() };
    err.textContent = "";
    try {
      await saveExam(isNew ? newId() : id, data, g, isNew);
      toast(data.status === "open" ? "Đã lưu và mở đề." : "Đã lưu nháp.");
      location.hash = "#/tu-luan";
    } catch (x) { console.error(x); err.textContent = "Không lưu được: " + x.message; }
  };
}
