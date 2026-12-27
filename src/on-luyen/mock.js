import { getSubject, getBlueprints } from "../core/data.js";
import { call } from "../core/backend.js";
import { esc, rich, fmtClock } from "../core/util.js";
import { guard, go } from "../app.js";
import { runAttempt } from "../kiem-tra/attempt.js";
import { aiNote } from "./ai-note.js";

export async function render(el, ctx, subjectId) {
  const [s, bps] = await Promise.all([getSubject(subjectId), getBlueprints()]);
  const bp = bps[subjectId];
  if (!s || !bp) { el.innerHTML = `<div class="card">Môn này chưa có đề thi thử.</div>`; return; }

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/luyen-de">Luyện đề</a> / ${esc(s.name)}</div>
      <h1>${esc(bp.title)}</h1><p class="muted">${esc(bp.note || "")}</p></div></div>
    <div class="card" style="max-width:680px">
      <h3>Quy định làm bài</h3>
      <ul>
        <li>Thời gian làm bài: <b>${bp.minutes} phút</b>. Hết giờ hệ thống tự nộp.</li>
        ${bp.parts.map(p => `<li>${esc(p.label)}: ${p.count} câu${p.points ? `, ${String(p.points).replace(".", ",")} điểm/câu` : ""}${p.dang === "true_false" ? ", mỗi câu 4 ý, tối đa 1 điểm/câu" : ""}.</li>`).join("")}
        ${bp.kind === "essay_set" ? "<li>Bài làm được giáo viên chấm theo hướng dẫn chấm; điểm hiện ở mục Hồ sơ năng lực sau khi chấm xong.</li>" : "<li>Chấm tự động ngay khi nộp, có lời giải chi tiết.</li>"}
        <li>Không tải lại trang khi đang làm bài.</li>
      </ul>
      <button class="btn accent" id="go">Bắt đầu làm bài</button>
    </div>${aiNote()}`;

  el.querySelector("#go").onclick = async () => {
    const btn = el.querySelector("#go"); btn.disabled = true; btn.textContent = "Đang rút đề…";
    let r;
    try { r = await call("startPaper", { kind: "mock", subject: subjectId }); }
    catch (e) { btn.disabled = false; btn.textContent = "Bắt đầu làm bài"; alert("Chưa tạo được đề: " + e.message); return; }
    if (r.essay) return runEssay(el, ctx, s, bp, r);
    runAttempt(el, ctx, {
      paperId: r.paperId, title: r.title, parts: r.parts, minutes: r.minutes,
      note: r.short ? "Ngân hàng câu hỏi chưa đủ số câu của đề chính thức; đây là đề rút gọn, điểm được quy về thang 10." : ""
    });
  };
}

// Ngữ văn: đề tự luận gồm đoạn trích đọc hiểu và hai câu viết.
async function runEssay(el, ctx, s, bp, paper) {
  const de = paper.essay;
  const startedAt = Date.now(), deadline = startedAt + bp.minutes * 60000;
  el.innerHTML = `
    <div class="exam-bar"><div><b>${esc(bp.title)}</b><div class="small muted">${esc(de.tieu_de || "")}</div></div>
      <div class="row"><span class="timer" id="timer"></span><button class="btn accent" id="submit">Nộp bài</button></div></div>
    <h3 class="part-title">I. ĐỌC HIỂU (4,0 điểm)</h3>
    <div class="q"><p class="small muted">Đọc đoạn trích sau và trả lời các câu hỏi:</p><div style="font-style:italic">${rich(de.doan_trich)}</div>
      ${de.nguon ? `<p class="small muted" style="margin-top:8px">(${esc(de.nguon)})</p>` : ""}</div>
    ${de.cau.map((c, i) => `${i === 5 ? `<h3 class="part-title">II. VIẾT (6,0 điểm)</h3>` : ""}
      <div class="q"><div class="stem"><span class="num">Câu ${i < 5 ? i + 1 : i - 4}</span>(${String(c.diem).replace(".", ",")} điểm). ${rich(c.hoi)}</div>
      <textarea data-c="${c.id}" rows="${c.phan === "viet" ? (c.diem >= 4 ? 18 : 9) : 4}" placeholder="Viết câu trả lời…"></textarea>
      <div class="small muted" data-count="${c.id}">0 chữ</div></div>`).join("")}
    <div class="row" style="justify-content:flex-end"><button class="btn accent" id="submit2">Nộp bài</button></div>`;
  const answers = {};
  el.querySelectorAll("textarea").forEach(t => t.addEventListener("input", () => {
    answers[t.dataset.c] = t.value;
    el.querySelector(`[data-count="${t.dataset.c}"]`).textContent = (t.value.trim() ? t.value.trim().split(/\s+/).length : 0) + " chữ";
  }));
  guard.message = "Bài làm chưa nộp sẽ bị mất. Em vẫn muốn rời trang?";
  let done = false;
  const timer = el.querySelector("#timer");
  const tick = setInterval(() => {
    const left = (deadline - Date.now()) / 1000;
    timer.textContent = fmtClock(left);
    if (left <= 0) submit(true);
  }, 1000);
  window.addEventListener("hashchange", function stop() { clearInterval(tick); window.removeEventListener("hashchange", stop); });

  async function submit(auto) {
    if (done) return;
    const empty = de.cau.filter(c => !(answers[c.id] || "").trim()).length;
    if (!auto && empty && !confirm(`Còn ${empty} câu để trống. Nộp bài ngay?`)) return;
    done = true; clearInterval(tick);
    try {
      const ref = await call("submitPaper", { paperId: paper.paperId, responses: JSON.stringify(answers) });
      guard.message = null;
      go(`/ket-qua/${ref.attemptId}`);
    } catch (e) {
      done = false;
      alert("Chưa nộp được bài. Đừng đóng trang, bấm Nộp bài lại.\n" + e.message);
    }
  }
  el.querySelector("#submit").onclick = () => submit(false);
  el.querySelector("#submit2").onclick = () => submit(false);
}
