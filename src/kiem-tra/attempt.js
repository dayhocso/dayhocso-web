import { call } from "../core/firebase.js";
import { fmtClock, esc } from "../core/util.js";
import { renderParts, countAnswered } from "./quiz-ui.js";
import { attachTools } from "./sitting.js";
import { guard, go } from "../app.js";

// Màn hình làm bài dùng chung cho Tự đánh giá và Thi thử (môn trắc nghiệm).
// Đề do máy chủ rút (startPaper), không có đáp án; nộp bài thì máy chủ chấm (submitPaper).
export function runAttempt(el, ctx, { paperId, title, parts, minutes, note = "" }) {
  const responses = {};
  const startedAt = Date.now();
  const deadline = minutes ? startedAt + minutes * 60000 : null;
  el.innerHTML = `
    <div class="exam-bar">
      <div><b>${esc(title)}</b><div class="small muted" id="answered"></div></div>
      <div class="row">${deadline ? `<span class="timer" id="timer"></span>` : ""}<button class="btn accent" id="submit">Nộp bài</button></div>
    </div>
    ${note ? `<div class="card" style="margin-bottom:14px;background:var(--accent-soft)">${note}</div>` : ""}
    <div id="paper"></div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn accent" id="submit2">Nộp bài</button></div>`;
  const paper = el.querySelector("#paper");
  renderParts(paper, parts, responses);
  const tools = attachTools({ bar: el.querySelector(".exam-bar"), paper, parts, responses });
  window.addEventListener("hashchange", function off() { tools.destroy(); window.removeEventListener("hashchange", off); });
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
    try {
      const r = await call("submitPaper", { paperId, responses: JSON.stringify(responses), timing: JSON.stringify(tools.state.timing) });
      guard.message = null;
      go(`/ket-qua/${r.attemptId}`);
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
