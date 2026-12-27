import { db, doc, getDoc, call } from "../core/backend.js";
import { getSubject } from "../core/data.js";
import { esc, rich, fmtDate, fmtClock, renderMath } from "../core/util.js";
import { topicProfile } from "../kiem-tra/grading.js";
import { renderParts } from "../kiem-tra/quiz-ui.js";
import { aiNote } from "./ai-note.js";

export async function render(el, ctx, attemptId) {
  const snap = await getDoc(doc(db, "attempts", attemptId));
  if (!snap.exists()) { el.innerHTML = `<div class="card">Không tìm thấy bài làm.</div>`; return; }
  const a = snap.data();
  // Câu hỏi của bài này (kèm đáp án, lời giải) do máy chủ trả về; không tải cả ngân hàng.
  const [s, rv] = await Promise.all([getSubject(a.subject), a.hideAnswers ? Promise.resolve({ questions: [] }) : call("reviewAttempt", { attemptId }).catch(() => ({ questions: [] }))]);
  const bank = rv.essay ? [rv.essay] : rv.questions || [];
  const responses = JSON.parse(a.responses || "{}");
  const topicName = id => (s.topics.find(t => t.id === id) || {}).name || id;

  const head = `
    <div class="page-head"><div><div class="crumbs"><a href="#/luyen-de">Luyện đề</a> / Kết quả</div>
      <h1>${esc(a.title)}</h1><p class="muted">${esc(a.name)} · Nộp lúc ${fmtDate(a.submittedAt)} · Làm trong ${fmtClock(a.durationSec || 0)}</p></div>
      <div class="row"><a class="btn ghost" href="#/luyen-de">Làm bài khác</a></div></div>`;

  if (a.essaySetId) {
    const de = bank.find(x => x.id === a.essaySetId) || { cau: [] };
    el.innerHTML = head + `
      <div class="card" style="margin-bottom:16px">${a.pending
        ? `<span class="pill grey">Chờ giáo viên chấm</span><p class="muted" style="margin-top:8px">Bài tự luận được giáo viên chấm theo hướng dẫn. Quay lại trang này để xem điểm và nhận xét.</p>`
        : `<div class="row"><span class="score-big">${a.score10}</span><span class="muted">/ 10 điểm</span></div>${a.comment ? `<p style="margin-top:10px"><b>Nhận xét của giáo viên:</b> ${rich(a.comment)}</p>` : ""}`}</div>
      ${de.cau.map((c, i) => {
        const d = (a.detail || []).find(x => x.id === c.id) || {};
        return `<div class="q"><div class="stem"><span class="num">Câu ${i < 5 ? i + 1 : "viết " + (i - 4)}</span>${rich(c.hoi)}
          ${d.earned !== null && d.earned !== undefined ? `<span class="pill good">${d.earned}/${c.diem} điểm</span>` : ""}</div>
          <div style="white-space:pre-wrap;background:#F8FAFA;border-radius:10px;padding:10px">${esc(responses[c.id] || "(để trống)")}</div></div>`;
      }).join("")}`;
    return;
  }

  if (a.hideAnswers) {
    el.innerHTML = head + `<div class="card"><div class="small muted">Điểm kì thi${a.penaltyPct ? ` (đã trừ ${a.penaltyPct}% do chuyển tab)` : ""}</div>
      <div class="row" style="margin:6px 0"><span class="score-big">${a.score10}</span><span class="muted">/ 10</span></div>
      <p class="small muted">Đáp án và lời giải kì thi do nhà trường công bố.</p></div>`;
    return;
  }
  const byId = Object.fromEntries(bank.map(q => [q.id, q]));
  const parts = (a.parts || []).map(p => ({ ...p, items: p.ids.map(id => byId[id]).filter(Boolean) }));
  const prof = topicProfile([a]);
  const right = (a.detail || []).filter(d => d.correct).length;

  el.innerHTML = head + `
    <div class="grid two" style="margin-bottom:18px">
      <div class="card"><div class="small muted">Điểm quy về thang 10</div>
        <div class="row" style="margin:6px 0 4px"><span class="score-big">${String(a.score10).replace(".", ",")}</span><span class="muted">/ 10</span></div>
        <p class="small muted" style="margin:0">${String(a.earned).replace(".", ",")} / ${String(a.max).replace(".", ",")} điểm · ${right}/${(a.detail || []).length} câu đúng hoàn toàn</p></div>
      <div class="card"><h3>Theo chủ đề</h3>
        ${prof.map(p => `<div class="bar-row"><span class="small">${esc(topicName(p.topic))}</span>
          <div class="progress ${p.ratio < .5 ? "accent" : ""}"><i style="width:${Math.round(p.ratio * 100)}%"></i></div>
          <b class="small">${Math.round(p.ratio * 100)}%</b></div>`).join("")}
        ${prof.filter(p => p.ratio < .6).map(p => `<p class="small" style="margin:8px 0 0">Nên học lại: <a href="#/hoc/${a.subject}">${esc(topicName(p.topic))}</a></p>`).join("")}
      </div>
    </div>
    <h2>Xem lại bài làm</h2>
    <div id="review"></div>${aiNote()}`;
  renderParts(el.querySelector("#review"), parts, responses, { review: true });
  renderMath(el);
}
