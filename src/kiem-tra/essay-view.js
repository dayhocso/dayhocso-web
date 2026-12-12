import { esc, rich, fmtDate } from "../core/util.js";
import { getExam, getSub, SUB_STATUS, STAFF, label } from "./essay.js";

// Xem bài tự luận đã nộp: bài làm, điểm từng câu, nhận xét của giáo viên.
export async function render(el, ctx, id) {
  const s = await getSub(id).catch(() => null);
  if (!s) { el.innerHTML = `<div class="card">Không tìm thấy bài làm.</div>`; return; }
  const exam = await getExam(s.examId).catch(() => null);
  if (!exam) { el.innerHTML = `<div class="card">Đề của bài làm này không còn.</div>`; return; }
  const staff = STAFF.includes(ctx.profile.role);
  const graded = s.status === "graded";
  const st = SUB_STATUS[s.status];
  el.innerHTML = `<div class="page-head"><div><div class="crumbs"><a href="#/tu-luan">Thi tự luận</a></div><h1>${esc(exam.title)}</h1>
      <p class="muted">${esc(s.name)} · ${esc(s.className || "")} · nộp ${fmtDate(s.submittedAt)}</p></div>
      ${staff ? `<a class="btn accent" href="#/tu-luan/cham/${exam.id}?bai=${encodeURIComponent(s.id)}">Chấm bài này</a>` : ""}</div>
    <div class="card" style="margin-bottom:14px;display:flex;gap:20px;align-items:center;flex-wrap:wrap">
      ${graded ? `<div class="score-big">${s.total}<span style="font-size:1.2rem;color:var(--muted)"> / ${s.max}</span></div>` : `<span class="pill ${st[0]}">${st[1]}</span>`}
      <div>${graded ? `Giáo viên chấm: <b>${esc(s.gradedBy || "")}</b>, ${fmtDate(s.gradedAt)}` : "Bài đã nộp, đang chờ giáo viên chấm."}
        ${s.comment ? `<div style="margin-top:6px"><b>Nhận xét:</b> ${rich(s.comment)}</div>` : ""}</div></div>
    ${exam.intro ? `<details class="card" style="margin-bottom:12px"><summary>Ngữ liệu, yêu cầu chung của đề</summary><div style="margin-top:8px">${rich(exam.intro)}</div></details>` : ""}
    ${s.link ? `<div class="card" style="margin-bottom:12px">Bài viết tay nộp kèm: <a href="${/^https?:\/\//.test(s.link) ? esc(s.link) : "#"}" target="_blank" rel="noopener">${esc(s.link)}</a></div>` : ""}
    ${exam.cau.map((c, i) => `<div class="q"><div class="stem"><span class="num">${label(i, exam.cau.length)}</span>(${c.diem} điểm) ${rich(c.hoi)}</div>
      <div class="answer">${esc(s.answers?.[c.id] || "(để trống)")}</div>
      ${graded ? `<div class="explain"><b>Điểm: ${s.scores?.[c.id] ?? 0} / ${c.diem}.</b> ${s.notes?.[c.id] ? esc(s.notes[c.id]) : ""}</div>` : ""}</div>`).join("")}`;
}
