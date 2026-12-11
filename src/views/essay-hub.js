import { esc, fmtDate, toast } from "../util.js";
import {
  listExams, listScopeSubs, mySubs, subId, EXAM_STATUS, SUB_STATUS, examOpen, setExamStatus, deleteExam, STAFF
} from "../essay.js";

export const canEdit = (p, e) => p.role === "admin"
  || (e.schoolId === p.schoolId && (p.role === "principal" || e.createdBy === p.uid));

// Thi tự luận: học sinh xem đề được giao, làm bài, xem điểm; giáo viên, cán bộ trường, Quản trị
// soạn đề kèm hướng dẫn chấm và vào chấm bài đã nộp.
export async function render(el, ctx) {
  const p = { ...ctx.profile, uid: ctx.user.uid };
  if (!STAFF.includes(p.role)) return student(el, p);
  el.innerHTML = `<div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá › <a href="#/thi">Thi thử / Tự đánh giá</a></div><h1>Thi tự luận</h1>
      <p class="muted">Soạn đề tự luận kèm hướng dẫn chấm (học sinh không xem được hướng dẫn chấm). Học sinh nộp bài, bài nộp hiện ở mục Chấm bài của đề.</p></div>
      <a class="btn accent" href="#/tu-luan/de/moi">+ Tạo đề tự luận</a></div>
    <div id="body" class="card"><p class="muted">Đang tải…</p></div>`;
  const [exams, subs] = await Promise.all([listExams(p), listScopeSubs(p)]);
  const body = el.querySelector("#body");
  if (!exams.length) { body.innerHTML = `<p class="muted">Chưa có đề tự luận. Bấm “Tạo đề tự luận” để soạn đề đầu tiên.</p>`; return; }
  const count = (id, st) => subs.filter(s => s.examId === id && (!st || s.status === st)).length;
  body.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Đề</th><th>Phạm vi</th><th>Hạn nộp</th><th>Trạng thái</th><th>Bài nộp</th><th></th></tr></thead><tbody>
    ${exams.map(e => {
      const sent = count(e.id, "submitted") + count(e.id, "graded"), wait = count(e.id, "submitted");
      return `<tr><td><b>${esc(e.title)}</b><div class="small muted">${esc(e.subject || "")} · ${(e.cau || []).length} câu · ${e.maxScore ?? 10} điểm${e.timeLimit ? ` · ${e.timeLimit} phút` : ""}</div>
        <div class="small muted">${esc(e.createdByName || "")}</div></td>
      <td class="small">${e.schoolId === "*" ? "Mọi trường" : "Trường"}${(e.classNames || []).length ? " · " + esc(e.classNames.join(", ")) : " · mọi lớp"}</td>
      <td class="small">${e.closeAt ? fmtDate(e.closeAt) : "Không đặt"}</td>
      <td><span class="pill ${EXAM_STATUS[e.status][0]}">${EXAM_STATUS[e.status][1]}</span></td>
      <td class="small">${sent} bài${wait ? ` <span class="pill accent">${wait} chờ chấm</span>` : ""}</td>
      <td><div class="row" style="gap:6px">
        <a class="btn small accent" href="#/tu-luan/cham/${e.id}">Chấm bài</a>
        ${canEdit(p, e) ? `<a class="btn small ghost" href="#/tu-luan/de/${e.id}">Sửa đề</a>
          ${e.status !== "open" ? `<button class="btn small ghost" data-st="open" data-id="${e.id}">Mở đề</button>` : `<button class="btn small ghost" data-st="closed" data-id="${e.id}">Đóng đề</button>`}
          ${sent ? "" : `<button class="btn small ghost" data-del="${e.id}">Xóa</button>`}` : ""}
      </div></td></tr>`;
    }).join("")}</tbody></table></div>`;
  body.querySelectorAll("[data-st]").forEach(b => b.onclick = async () => {
    await setExamStatus(b.dataset.id, b.dataset.st);
    toast(b.dataset.st === "open" ? "Đã mở đề, học sinh được giao thấy đề này." : "Đã đóng đề, học sinh không nộp thêm được.");
    render(el, ctx);
  });
  body.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    const e = exams.find(x => x.id === b.dataset.del);
    if (!confirm(`Xóa đề “${e.title}”? Thao tác này không hoàn tác được.`)) return;
    await deleteExam(e.id);
    toast("Đã xóa đề.");
    render(el, ctx);
  });
}

async function student(el, p) {
  el.innerHTML = `<div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá › <a href="#/thi">Thi thử / Tự đánh giá</a></div><h1>Thi tự luận</h1>
    <p class="muted">Đề tự luận thầy cô giao. Bài nộp xong được giáo viên chấm theo hướng dẫn chấm; điểm và nhận xét hiện ở đây.</p></div></div>
    <div id="body" class="card"><p class="muted">Đang tải…</p></div>`;
  const [exams, subs] = await Promise.all([listExams(p), mySubs(p.uid)]);
  const body = el.querySelector("#body");
  if (!exams.length) { body.innerHTML = `<p class="muted">Chưa có đề tự luận nào được giao.</p>`; return; }
  body.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Đề</th><th>Hạn nộp</th><th>Bài của em</th><th></th></tr></thead><tbody>
    ${exams.map(e => {
      const s = subs.find(x => x.id === subId(e.id, p.uid));
      const open = examOpen(e);
      const st = s ? SUB_STATUS[s.status] : null;
      const act = s && s.status !== "draft" ? `<a class="btn small ghost" href="#/tu-luan/bai/${s.id}">Xem bài</a>`
        : open ? `<a class="btn small accent" href="#/tu-luan/lam/${e.id}">${s ? "Làm tiếp" : "Làm bài"}</a>` : "";
      return `<tr><td><b>${esc(e.title)}</b><div class="small muted">${esc(e.subject || "")} · ${(e.cau || []).length} câu${e.timeLimit ? ` · ${e.timeLimit} phút` : ""}</div></td>
        <td class="small">${e.closeAt ? fmtDate(e.closeAt) : "–"}${!open ? ' <span class="pill grey">Đã đóng</span>' : ""}</td>
        <td>${st ? `<span class="pill ${st[0]}">${st[1]}</span>` : '<span class="small muted">Chưa làm</span>'}
          ${s?.status === "graded" ? ` <b>${s.total} / ${s.max}</b>` : ""}</td>
        <td>${act}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}
