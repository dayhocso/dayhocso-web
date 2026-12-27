import { getBankSubjects, getBlueprints } from "../core/data.js";
import { esc } from "../core/util.js";
import { aiNote } from "./ai-note.js";

const STAFF_GRADE = ["admin", "principal", "teacher"];

// Luyện đề (khối ÔN LUYỆN, trước là Thi thử / Tự đánh giá): thẻ từng môn, học sinh tự rút đề theo chủ đề
// hoặc làm đề đủ cấu trúc, chấm ngay. Đề tự luận thầy cô giao và Chấm bài nằm ở khối KIỂM TRA – ĐÁNH GIÁ.
export async function render(el, ctx) {
  const role = ctx?.profile?.role || "student";
  const grader = STAFF_GRADE.includes(role);
  const [subs, bp] = await Promise.all([getBankSubjects(), getBlueprints()]);
  const isEssay = s => (bp[s.id] && bp[s.id].kind === "essay_set") || s.id === "van";
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Ôn luyện</div><h1>Luyện đề</h1>
      <p class="muted">Luyện theo chủ đề, hoặc làm đề đủ cấu trúc, tính giờ như thi thật. Chấm ngay, kết quả ghi vào hồ sơ năng lực. Bài tự luận được giáo viên chấm theo hướng dẫn chấm.</p></div>
      <a class="btn ghost" href="#/ho-so">Xem hồ sơ năng lực</a></div>
    <div class="grid three">
      ${subs.map(s => {
        const b = bp[s.id];
        const essay = isEssay(s);
        return `<div class="card subject-card">
          <h3 class="name-badge test">${esc(s.name)}${essay ? ' <span class="pill accent" style="vertical-align:middle">Tự luận</span>' : ""}</h3>
          ${b ? `<p class="small muted" style="margin:0">Thi thử: ${b.minutes} phút. ${esc(b.note || "")}</p>` : ""}
          <div class="row" style="margin-top:auto">
            ${!essay ? `<a class="btn small ghost" href="#/tu-danh-gia/${s.id}">Luyện theo chủ đề</a>` : ""}
            ${b ? `<a class="btn small accent" href="#/thi-thu/${s.id}">Làm đề đủ cấu trúc</a>` : ""}
            ${essay && grader ? `<a class="btn small ghost" href="#/cham-bai" title="Bài thi thử tự luận đang chờ chấm">Chấm bài</a>` : ""}
          </div>
        </div>`;
      }).join("")}
    </div>
    ${aiNote()}`;
}
