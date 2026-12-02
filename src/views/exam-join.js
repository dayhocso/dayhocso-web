import { db, collection, query, where, getDocs, doc, updateDoc, serverTimestamp, call } from "../firebase.js";
import { esc, fmtDate, fmtClock, toast } from "../util.js";
import { renderParts, countAnswered } from "./quiz-ui.js";
import { guard } from "../app.js";

// Tham gia kì thi: học sinh chỉ thấy kì thi đang mở của lớp mình, vào bằng mã phòng.
export async function render(el, ctx) {
  const p = ctx.profile;
  const [examSnap, mySnap] = await Promise.all([
    getDocs(query(collection(db, "exams"), where("schoolId", "==", p.schoolId || "-"), where("status", "==", "open"))),
    getDocs(query(collection(db, "examSessions"), where("uid", "==", ctx.user.uid)))
  ]);
  const mine = Object.fromEntries(mySnap.docs.map(d => [d.data().examId, d.data()]));
  const now = Date.now();
  const exams = examSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(e => (e.classes || []).includes(p.className) && e.end.toMillis() > now - 86400000)
    .sort((a, b) => a.start.toMillis() - b.start.toMillis());

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Tham gia kì thi</h1>
      <p class="muted">Kì thi do nhà trường tổ chức. Em cần mã phòng thi do thầy cô coi thi cung cấp.</p></div></div>
    ${exams.length ? `<div class="grid two">${exams.map(e => {
      const s = mine[e.id];
      const live = now >= e.start.toMillis() && now <= e.end.toMillis();
      const state = s && s.status !== "doing" ? `<span class="pill good">Đã nộp · ${s.score10 ?? ""} điểm</span>`
        : s ? `<span class="pill accent">Đang làm dở</span>` : live ? `<span class="pill good">Đang diễn ra</span>` : now < e.start.toMillis() ? `<span class="pill grey">Sắp diễn ra</span>` : `<span class="pill bad">Đã hết giờ</span>`;
      return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(e.name)}</h3>${state}</div>
        <p class="small muted" style="margin:6px 0 12px">${esc(e.subjectName || e.subject)} · ${e.durationMin} phút · ${e.questionCount || ""} câu<br>Mở từ ${fmtDate(e.start)} đến ${fmtDate(e.end)}</p>
        ${(!s || s.status === "doing") && live ? `<form class="row" data-exam="${e.id}"><input name="code" placeholder="Mã phòng thi" required style="max-width:180px;text-transform:uppercase;letter-spacing:.1em" autocomplete="off">
          <button class="btn accent">${s ? "Vào làm tiếp" : "Vào thi"}</button></form><p class="error" data-err="${e.id}"></p>` : ""}</div>`;
    }).join("")}</div>`
    : `<div class="card muted">Hiện chưa có kì thi nào dành cho lớp ${esc(p.className || "")}.</div>`}`;

  el.querySelectorAll("form[data-exam]").forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const examId = f.dataset.exam, err = el.querySelector(`[data-err="${examId}"]`);
    err.textContent = "";
    const btn = f.querySelector("button"); btn.disabled = true; btn.textContent = "Đang vào phòng…";
    try {
      const data = await call("joinExam", { examId, code: f.code.value });
      sit(el, ctx, exams.find(x => x.id === examId), data);
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = "Vào thi"; }
  });
}

function sit(el, ctx, exam, data) {
  const responses = JSON.parse(data.responses || "{}");
  let violations = data.violations || 0, done = false;
  el.innerHTML = `
    <div class="exam-bar"><div><b>${esc(exam.name)}</b><div class="small muted" id="answered"></div></div>
      <div class="row"><span class="small" id="viol"></span><span class="timer" id="timer"></span><button class="btn accent" id="submit">Nộp bài</button></div></div>
    <div class="card" style="margin-bottom:14px;background:var(--accent-soft)">Không rời khỏi trang làm bài. Mỗi lần chuyển sang tab hoặc ứng dụng khác đều bị ghi lại: lần 1 cảnh báo, từ lần 2 trừ 10% điểm mỗi lần, lần 5 bài bị khóa.</div>
    <div id="paper"></div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn accent" id="submit2">Nộp bài</button></div>`;
  const paper = el.querySelector("#paper");
  renderParts(paper, data.parts, responses);
  const sessRef = doc(db, "examSessions", `${exam.id}__${ctx.user.uid}`);
  const answered = el.querySelector("#answered");
  const upd = () => { const c = countAnswered(data.parts, responses); answered.textContent = `Đã làm ${c.done}/${c.total} câu`; };
  const showViol = () => { el.querySelector("#viol").innerHTML = violations ? `<span class="pill ${violations >= 2 ? "bad" : "accent"}">Chuyển tab: ${violations}/5</span>` : ""; };
  paper.addEventListener("answered", upd); upd(); showViol();
  guard.message = "Em đang trong phòng thi. Rời trang vẫn được tính giờ; bài đã làm được lưu tạm. Vẫn rời trang?";

  let dirty = false;
  paper.addEventListener("answered", () => { dirty = true; });
  const save = async () => {
    if (!dirty || done) return;
    dirty = false;
    try { await updateDoc(sessRef, { responses: JSON.stringify(responses), savedAt: serverTimestamp() }); }
    catch (e) { dirty = true; }
  };
  const saver = setInterval(save, 15000);

  const onHide = async () => {
    if (document.visibilityState !== "hidden" || done) return;
    try {
      const r = await call("reportViolation", { examId: exam.id, responses: JSON.stringify(responses) });
      violations = r.violations ?? violations;
      showViol();
      if (r.locked) { finishView(true); return; }
      setTimeout(() => alert(violations === 1
        ? "Cảnh báo: em vừa rời trang làm bài. Từ lần sau mỗi lần rời trang bị trừ 10% điểm."
        : `Em đã rời trang ${violations} lần, bị trừ ${r.penaltyPct}% điểm. Đến lần 5 bài sẽ bị khóa.`), 300);
    } catch (e) { /* mất mạng: không chặn làm bài */ }
  };
  document.addEventListener("visibilitychange", onHide);

  const timerEl = el.querySelector("#timer");
  const tick = setInterval(() => {
    const left = (data.deadline - Date.now()) / 1000;
    timerEl.textContent = fmtClock(left);
    if (left <= 0) submit(true);
  }, 1000);

  function cleanup() {
    clearInterval(tick); clearInterval(saver);
    document.removeEventListener("visibilitychange", onHide);
    guard.message = null;
  }
  window.addEventListener("hashchange", function stop() { cleanup(); window.removeEventListener("hashchange", stop); });

  async function submit(auto) {
    if (done) return;
    const c = countAnswered(data.parts, responses);
    if (!auto && c.done < c.total && !confirm(`Em mới làm ${c.done}/${c.total} câu. Nộp bài ngay?`)) return;
    done = true;
    el.querySelectorAll("#submit,#submit2").forEach(b => { b.disabled = true; b.textContent = "Đang nộp…"; });
    try {
      const r = await call("submitExam", { examId: exam.id, responses: JSON.stringify(responses) });
      cleanup();
      finishView(false, r);
    } catch (e) {
      done = false;
      el.querySelectorAll("#submit,#submit2").forEach(b => { b.disabled = false; b.textContent = "Nộp lại"; });
      toast("Chưa nộp được bài: " + e.message + ". Đừng đóng trang, bấm Nộp lại.", 6000);
    }
  }
  el.querySelector("#submit").onclick = () => submit(false);
  el.querySelector("#submit2").onclick = () => submit(false);

  function finishView(locked, r) {
    cleanup(); done = true;
    el.innerHTML = `<div class="card" style="max-width:560px">
      <h2>${locked ? "Bài thi đã bị khóa" : "Đã nộp bài"}</h2>
      ${locked ? `<p>Em đã rời trang làm bài 5 lần. Hệ thống đã chấm phần bài đã làm.</p>` : ""}
      ${r ? `<div class="row" style="margin:10px 0"><span class="score-big">${r.score10}</span><span class="muted">/ 10 điểm</span></div>
        ${r.penaltyPct ? `<p class="small muted">Đã trừ ${r.penaltyPct}% do chuyển tab.</p>` : ""}` : ""}
      <p class="small muted">Đáp án và lời giải của kì thi do nhà trường công bố sau.</p>
      <a class="btn ghost" href="#/tham-gia-ki-thi">Về danh sách kì thi</a></div>`;
  }
}
