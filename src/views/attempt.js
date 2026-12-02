import { db, addDoc, collection, serverTimestamp } from "../firebase.js";
import { gradeExam } from "../grading.js";
import { fmtClock } from "../util.js";
import { renderParts, countAnswered } from "./quiz-ui.js";
import { guard, go } from "../app.js";

// Màn hình làm bài dùng chung cho Tự đánh giá và Thi thử (môn trắc nghiệm).
export function runAttempt(el, ctx, { kind, subject, title, parts, minutes, topics = [], note = "" }) {
  const responses = {};
  const startedAt = Date.now();
  const deadline = minutes ? startedAt + minutes * 60000 : null;
  el.innerHTML = `
    <div class="exam-bar">
      <div><b>${title}</b><div class="small muted" id="answered"></div></div>
      <div class="row">${deadline ? `<span class="timer" id="timer"></span>` : ""}<button class="btn accent" id="submit">Nộp bài</button></div>
    </div>
    ${note ? `<div class="card" style="margin-bottom:14px;background:var(--accent-soft)">${note}</div>` : ""}
    <div id="paper"></div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn accent" id="submit2">Nộp bài</button></div>`;
  const paper = el.querySelector("#paper");
  renderParts(paper, parts, responses);
  const answeredEl = el.querySelector("#answered");
  const updateCount = () => { const c = countAnswered(parts, responses); answeredEl.textContent = `Đã làm ${c.done}/${c.total} câu`; };
  paper.addEventListener("answered", updateCount);
  updateCount();
  guard.message = "Bài làm chưa nộp sẽ bị mất. Em vẫn muốn rời trang?";

  let submitted = false, tick = null;
  async function submit(auto = false) {
    if (submitted) return;
    const c = countAnswered(parts, responses);
    if (!auto && c.done < c.total && !confirm(`Em mới làm ${c.done}/${c.total} câu. Nộp bài ngay?`)) return;
    submitted = true;
    clearInterval(tick);
    el.querySelectorAll("#submit,#submit2").forEach(b => { b.disabled = true; b.textContent = "Đang nộp…"; });
    const result = gradeExam(parts, responses);
    const data = {
      uid: ctx.user.uid, name: ctx.profile.name || "", className: ctx.profile.className || "",
      schoolId: ctx.profile.schoolId || "", provinceId: ctx.profile.provinceId || "",
      kind, subject, title, topics,
      earned: result.earned, max: result.max, score10: result.score10, pending: result.pending,
      detail: result.detail,
      parts: parts.map(p => ({ dang: p.dang, label: p.label || "", points: p.points || 0, pointsPerQuestion: p.pointsPerQuestion || 1, ids: p.items.map(q => q.id) })),
      responses: JSON.stringify(responses),
      durationSec: Math.round((Date.now() - startedAt) / 1000),
      submittedAt: serverTimestamp()
    };
    try {
      const ref = await addDoc(collection(db, "attempts"), data);
      guard.message = null;
      go(`/ket-qua/${ref.id}`);
    } catch (e) {
      console.error(e);
      submitted = false;
      el.querySelectorAll("#submit,#submit2").forEach(b => { b.disabled = false; b.textContent = "Nộp lại"; });
      alert("Chưa nộp được bài (lỗi mạng hoặc quyền truy cập). Đừng đóng trang, bấm Nộp lại.\n" + e.message);
    }
  }
  el.querySelector("#submit").onclick = () => submit();
  el.querySelector("#submit2").onclick = () => submit();

  if (deadline) {
    const timer = el.querySelector("#timer");
    const step = () => {
      const left = (deadline - Date.now()) / 1000;
      timer.textContent = fmtClock(left);
      if (left <= 0) { submit(true); }
    };
    step();
    tick = setInterval(step, 1000);
    window.addEventListener("hashchange", function stop() { clearInterval(tick); window.removeEventListener("hashchange", stop); });
  }
}
