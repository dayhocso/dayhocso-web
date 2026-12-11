import { getBankSubjects, getBlueprints } from "../data.js";
import { esc } from "../util.js";

const STAFF_GRADE = ["admin", "principal", "teacher"];

// Thi thử / Tự đánh giá: thẻ từng môn; môn thi tự luận (Ngữ văn) có thêm ô Chấm bài cho giáo viên.
// Cuối trang là mục Thi tự luận (đề tự luận thầy cô giao, chấm theo hướng dẫn chấm).
export async function render(el, ctx) {
  const role = ctx?.profile?.role || "student";
  const grader = STAFF_GRADE.includes(role);
  const [subs, bp] = await Promise.all([getBankSubjects(), getBlueprints()]);
  const isEssay = s => (bp[s.id] && bp[s.id].kind === "essay_set") || s.id === "van";
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Thi thử / Tự đánh giá</h1>
      <p class="muted">Tự đánh giá để luyện theo chủ đề; thi thử để làm đề đủ cấu trúc, tính giờ như thi thật. Môn thi tự luận được giáo viên chấm theo hướng dẫn chấm.</p></div>
      <a class="btn ghost" href="#/ho-so">Xem hồ sơ năng lực</a></div>
    <div class="grid three">
      ${subs.map(s => {
        const b = bp[s.id];
        const essay = isEssay(s);
        return `<div class="card subject-card">
          <h3 class="name-badge test">${esc(s.name)}${essay ? ' <span class="pill accent" style="vertical-align:middle">Tự luận</span>' : ""}</h3>
          ${b ? `<p class="small muted" style="margin:0">Thi thử: ${b.minutes} phút. ${esc(b.note || "")}</p>` : ""}
          <div class="row" style="margin-top:auto">
            ${!essay ? `<a class="btn small ghost" href="#/tu-danh-gia/${s.id}">Tự đánh giá</a>` : ""}
            ${b ? `<a class="btn small accent" href="#/thi-thu/${s.id}">Thi thử</a>` : ""}
            ${essay && grader ? `<a class="btn small ghost" href="#/cham-van" title="Bài thi thử tự luận đang chờ chấm">Chấm bài</a>` : ""}
          </div>
        </div>`;
      }).join("")}
    </div>
    ${role !== "province" ? `<h2 style="margin:26px 0 10px">Thi tự luận</h2>
    <div class="card subject-card" style="max-width:720px">
      <p class="small muted" style="margin:0">${grader
        ? "Đề tự luận do thầy cô soạn kèm hướng dẫn chấm, giao cho trường hoặc lớp. Học sinh làm bài trên máy, bài nộp chờ chấm ở mục Chấm bài của từng đề."
        : "Đề tự luận thầy cô giao. Em làm bài trên máy; điểm và nhận xét của thầy cô hiện sau khi chấm."}</p>
      <div class="row" style="margin-top:10px">
        <a class="btn small accent" href="#/tu-luan">${grader ? "Danh sách đề & chấm bài" : "Xem đề được giao"}</a>
        ${grader ? `<a class="btn small ghost" href="#/tu-luan/de/moi">+ Tạo đề tự luận</a>` : ""}
      </div>
    </div>` : ""}`;
}
