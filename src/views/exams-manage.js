import { db, collection, getDocs, query, where, doc, updateDoc, call } from "../firebase.js";
import { getBankSubjects, getBlueprints } from "../data.js";
import { SPEC_LABEL } from "../device-check.js";
import { esc, toast, fmtDate } from "../util.js";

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
  const [subs, bps, examSnap, staffSnap] = await Promise.all([
    getBankSubjects(), getBlueprints(),
    getDocs(query(collection(db, "exams"), where("schoolId", "==", p.schoolId))),
    // Hiệu trưởng đọc giáo viên, học sinh của trường; giáo viên chỉ đọc học sinh (không xem tài khoản ngang cấp).
    getDocs(query(collection(db, "users"), where("schoolId", "==", p.schoolId), where("role", "in", p.role === "principal" ? ["teacher", "student"] : ["student"])))
  ]);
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
        <label class="opt" style="margin:0"><input type="checkbox" name="requireFullscreen" checked> <span>Bắt buộc làm bài ở chế độ toàn màn hình (thoát ra tính là vi phạm)</span></label></div>
      <div class="field" id="upField" style="display:none"><label>Tệp đề (.json, cùng định dạng ngân hàng câu hỏi)</label><input type="file" name="file" accept=".json"></div>
      <div class="field"><label>Lớp dự thi</label><div class="row">${classes.map(c => `<label class="opt" style="margin:0"><input type="checkbox" name="cls" value="${esc(c)}"> <span>${esc(c)}</span></label>`).join("") || '<span class="muted small">Trường chưa có học sinh.</span>'}</div></div>
      <div class="field"><label>Phòng thi và người coi thi</label><div id="rooms"></div>
        <button type="button" class="btn small ghost" id="addRoom">+ Thêm phòng</button></div>
      <p class="error" id="err"></p>
      <div class="row"><button class="btn accent" name="open" value="1">Tạo và mở ngay</button><button class="btn ghost" name="draft" value="1">Lưu nháp</button></div>
    </form>` : `<div class="card muted">Bạn được phân công coi thi. Hiệu trưởng có thể cấp quyền tạo kì thi trong mục Tài khoản.</div>`}`;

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
  };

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
        name: f.name.value.trim(), subject, subjectName: subs.find(x => x.id === subject).name, classes: cls,
        start: start.getTime(), end: end.getTime(), durationMin: Number(f.duration.value), source: f.source.value, questions,
        variants: Number(f.variants.value), releaseMode: f.releaseMode.value, minSpec: f.minSpec.value, graceMin: Number(f.graceMin.value),
        shuffleOptions: f.shuffleOptions.checked, requireFullscreen: f.requireFullscreen.checked, rooms, status: mode
      });
      toast(r.short ? "Đã tạo kì thi. Lưu ý: ngân hàng chưa đủ câu cho đề đầy đủ." : "Đã tạo kì thi. Mã phòng xem trong trang Coi thi.", 5000);
      location.hash = `#/coi-thi/${r.id}`;
    } catch (ex) { err.textContent = "Không tạo được kì thi: " + ex.message; btns.forEach(b => b.disabled = false); }
  };
}
