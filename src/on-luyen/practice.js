import { getSubject } from "../core/data.js";
import { call } from "../core/backend.js";
import { esc } from "../core/util.js";
import { hashParams } from "../app.js";
import { runAttempt } from "../kiem-tra/attempt.js";
import { aiNote } from "./ai-note.js";

export async function render(el, ctx, subjectId) {
  const s = await getSubject(subjectId);
  if (!s) { el.innerHTML = `<div class="card">Không tìm thấy môn học.</div>`; return; }
  const pre = hashParams().get("chu_de");
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/luyen-de">Luyện đề</a> / ${esc(s.name)}</div>
      <h1>Luyện theo chủ đề – ${esc(s.name)}</h1><p class="muted">Chọn chủ đề và số câu. Kết quả chỉ để em tự tham khảo.</p></div></div>
    <form class="card" id="cfg" style="max-width:640px">
      <div class="field"><label>Chủ đề</label>
        ${s.topics.map(t => `<label class="opt" style="margin-bottom:6px"><input type="checkbox" name="t" value="${t.id}" ${!pre || pre === t.id ? "checked" : ""}> <span>${esc(t.name)}</span></label>`).join("")}
      </div>
      <div class="grid two">
        <div class="field"><label for="n">Số câu</label><select id="n"><option>5</option><option selected>10</option><option>15</option><option>20</option></select></div>
        <div class="field"><label for="m">Thời gian</label><select id="m"><option value="0">Không giới hạn</option><option value="10">10 phút</option><option value="15" selected>15 phút</option><option value="30">30 phút</option></select></div>
      </div>
      <p class="error" id="err"></p>
      <button class="btn accent">Bắt đầu làm bài</button>
    </form>${aiNote()}`;
  el.querySelector("#cfg").onsubmit = async e => {
    e.preventDefault();
    const topics = [...el.querySelectorAll("input[name=t]:checked")].map(i => i.value);
    if (!topics.length) { el.querySelector("#err").textContent = "Chọn ít nhất một chủ đề."; return; }
    const n = Number(el.querySelector("#n").value), minutes = Number(el.querySelector("#m").value);
    const names = s.topics.filter(t => topics.includes(t.id)).map(t => t.name);
    const title = `Luyện đề ${s.name}: ${names.length > 1 ? names.length + " chủ đề" : names[0]}`;
    const btn = el.querySelector("#cfg button"); btn.disabled = true; btn.textContent = "Đang rút câu hỏi…";
    let r;
    try { r = await call("startPaper", { kind: "practice", subject: subjectId, topics, n, minutes, title }); }
    catch (ex) { el.querySelector("#err").textContent = "Chưa tạo được bài: " + ex.message; btn.disabled = false; btn.textContent = "Bắt đầu làm bài"; return; }
    if (!r.total) { el.querySelector("#err").textContent = "Ngân hàng câu hỏi của chủ đề này chưa có câu nào."; btn.disabled = false; btn.textContent = "Bắt đầu làm bài"; return; }
    runAttempt(el, ctx, {
      paperId: r.paperId, title, parts: r.parts, minutes,
      note: r.total < n ? `Ngân hàng hiện có ${r.total} câu phù hợp, bài này gồm ${r.total} câu.` : ""
    });
  };
}
