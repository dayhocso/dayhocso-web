import { db, doc, getDoc, updateDoc, collection, query, where, getDocs, call } from "../firebase.js";
import { esc, toast, fmtDate, fmtClock, downloadCSV } from "../util.js";
import { roomCode } from "./exams-manage.js";

// Phòng coi thi: mã phòng, theo dõi thí sinh, cộng giờ, cho thi lại, thu bài, xuất kết quả.
export async function render(el, ctx, examId) {
  const p = ctx.profile;
  const examSnap = await getDoc(doc(db, "exams", examId));
  if (!examSnap.exists()) { el.innerHTML = `<div class="card">Không tìm thấy kì thi.</div>`; return; }
  const exam = { id: examId, ...examSnap.data() };
  const privRef = doc(db, "exams", examId, "private", "data");
  const studentsSnap = await getDocs(query(collection(db, "users"), where("schoolId", "==", exam.schoolId), where("role", "==", "student")));
  const expected = studentsSnap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => exam.classes.includes(u.className));
  const myRooms = p.role === "principal" || p.role === "admin" || exam.createdBy === ctx.user.uid
    ? exam.rooms : exam.rooms.filter(r => (r.proctors || []).includes(ctx.user.uid));

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/ki-thi">Quản lý kì thi</a> / Coi thi</div>
      <h1>${esc(exam.name)}</h1><p class="muted">${esc(exam.subjectName || exam.subject)} · ${exam.durationMin} phút · ${fmtDate(exam.start)} → ${fmtDate(exam.end)} · Lớp ${esc(exam.classes.join(", "))}</p></div>
      <div class="row"><button class="btn ghost small" id="refresh">Làm mới</button><button class="btn ghost small" id="csv">Xuất kết quả CSV</button></div></div>
    <div class="grid three" style="margin-bottom:16px" id="rooms"></div>
    <div class="card" style="margin-bottom:16px" id="stats"></div>
    <div class="card"><h3>Thí sinh</h3><div class="table-wrap"><table><thead><tr><th>Thí sinh</th><th>Phòng</th><th>Trạng thái</th><th>Còn lại</th><th>Chuyển tab</th><th>Điểm</th><th></th></tr></thead>
      <tbody id="list"><tr><td colspan="7" class="muted">Đang tải…</td></tr></tbody></table></div>
      <p class="small muted" style="margin-top:8px">Chuyển tab: lần 1 cảnh báo, từ lần 2 trừ 10% mỗi lần, lần 5 khóa bài và chấm phần đã làm.</p></div>`;

  async function drawRooms() {
    const priv = (await getDoc(privRef)).data() || { codes: {} };
    el.querySelector("#rooms").innerHTML = myRooms.map(r => `<div class="card"><div class="small muted">${esc(r.name)}</div>
      <div style="font-size:1.8rem;font-weight:700;letter-spacing:.15em;color:var(--accent-dark)">${esc(priv.codes[r.id] || "—")}</div>
      <button class="btn small ghost" data-code="${r.id}">Đổi mã phòng</button></div>`).join("");
    el.querySelectorAll("[data-code]").forEach(b => b.onclick = async () => {
      if (!confirm("Đổi mã phòng? Thí sinh chưa vào phòng sẽ phải dùng mã mới.")) return;
      await updateDoc(privRef, { [`codes.${b.dataset.code}`]: roomCode() });
      drawRooms();
    });
  }

  let sessions = [];
  async function load() {
    const snap = await getDocs(query(collection(db, "examSessions"), where("examId", "==", examId), where("schoolId", "==", exam.schoolId)));
    sessions = snap.docs.map(d => d.data());
    const roomIds = new Set(myRooms.map(r => r.id));
    const mine = sessions.filter(s => roomIds.has(s.roomId));
    const roomName = id => (exam.rooms.find(r => r.id === id) || {}).name || id;
    const label = { doing: ["accent", "Đang làm"], submitted: ["good", "Đã nộp"], locked: ["bad", "Bị khóa"] };
    const reason = { timeout: "hết giờ", collected: "thu bài", locked: "vi phạm" };
    el.querySelector("#list").innerHTML = mine.sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name, "vi")).map(s => `<tr>
      <td><b>${esc(s.name)}</b><div class="small muted">${esc(s.className)} · ${esc(s.username || "")}</div></td>
      <td class="small">${esc(roomName(s.roomId))}</td>
      <td><span class="pill ${label[s.status][0]}">${label[s.status][1]}</span>${s.endReason && reason[s.endReason] ? `<div class="small muted">${reason[s.endReason]}</div>` : ""}</td>
      <td class="small">${s.status === "doing" ? fmtClock((s.deadline.toMillis() - Date.now()) / 1000) : ""}${s.extraMin ? ` (+${s.extraMin}')` : ""}</td>
      <td>${s.violations ? `<span class="pill ${s.violations >= 2 ? "bad" : "accent"}">${s.violations}</span>` : "0"}</td>
      <td>${s.score10 != null ? `<b>${s.score10}</b>${s.penaltyPct ? ` <span class="small muted">(−${s.penaltyPct}%)</span>` : ""}` : ""}</td>
      <td><div class="row" style="gap:6px">${s.status === "doing" ? `<button class="btn small ghost" data-a="extend" data-u="${s.uid}">+5 phút</button><button class="btn small ghost" data-a="collect" data-u="${s.uid}">Thu bài</button>` : ""}
        <button class="btn small ghost" data-a="reset" data-u="${s.uid}">Cho thi lại</button></div></td></tr>`).join("")
      || `<tr><td colspan="7" class="muted">Chưa có thí sinh vào phòng.</td></tr>`;
    el.querySelectorAll("[data-a]").forEach(b => b.onclick = async () => {
      const a = b.dataset.a;
      if (a === "reset" && !confirm("Xóa bài làm và cho thí sinh thi lại từ đầu?")) return;
      if (a === "collect" && !confirm("Thu bài và chấm phần đã làm của thí sinh này?")) return;
      try { await call("proctorAction", { examId, uid: b.dataset.u, action: a, minutes: 5 }); toast("Đã thực hiện."); load(); }
      catch (e) { toast(e.message, 5000); }
    });
    const joined = new Set(sessions.map(s => s.uid));
    const done = sessions.filter(s => s.status !== "doing");
    const avg = done.length ? (done.reduce((a, s) => a + (s.score10 || 0), 0) / done.length).toFixed(2) : "–";
    el.querySelector("#stats").innerHTML = `<div class="row" style="gap:28px">
      <div><div class="small muted">Dự kiến</div><b style="font-size:1.4rem">${expected.length}</b></div>
      <div><div class="small muted">Đã vào phòng</div><b style="font-size:1.4rem">${joined.size}</b></div>
      <div><div class="small muted">Đã nộp</div><b style="font-size:1.4rem">${done.length}</b></div>
      <div><div class="small muted">Điểm trung bình</div><b style="font-size:1.4rem">${avg}</b></div>
      <div class="small muted">Vắng: ${esc(expected.filter(u => !joined.has(u.uid)).map(u => u.name).slice(0, 12).join(", ")) || "không"}${expected.length - joined.size > 12 ? "…" : ""}</div></div>`;
  }

  el.querySelector("#refresh").onclick = load;
  el.querySelector("#csv").onclick = () => downloadCSV(`ket-qua-${exam.name}.csv`, [["Họ tên", "Tên đăng nhập", "Lớp", "Phòng", "Trạng thái", "Chuyển tab", "Trừ (%)", "Điểm"],
    ...expected.map(u => {
      const s = sessions.find(x => x.uid === u.uid);
      return [u.name, u.username, u.className, s ? s.roomId : "", s ? s.status : "vắng", s ? s.violations : "", s ? s.penaltyPct || 0 : "", s && s.score10 != null ? s.score10 : ""];
    })]);
  await Promise.all([drawRooms(), load()]);
  const timer = setInterval(() => { if (location.hash.startsWith(`#/coi-thi/${examId}`)) load(); else clearInterval(timer); }, 10000);
}
