import { db, collection, query, where, getDocs } from "./backend.js";
import { findLesson } from "./data.js";
import { esc, fmtDate } from "./util.js";
import { canSee } from "../on-luyen/courses.js";

export async function render(el, ctx) {
  const p = ctx.profile;
  el.innerHTML = `
    <div class="page-head"><div><h1>Chào ${esc(p.name)}</h1><p class="muted">${p.role === "student" || p.loai === "student" ? "Hôm nay em muốn ôn luyện hay kiểm tra?" : "Hôm nay thầy cô muốn làm gì?"}</p></div></div>
    ${p.role === "free" ? `<div class="card" style="margin-bottom:16px"><b>Tài khoản miễn phí.</b> ${p.choPhuHuynh ? "Đang chờ phụ huynh xác nhận qua email để lưu kết quả và mở phần luyện đề." : "Học bài đầu mỗi chuyên đề, làm thử đề mỗi môn."} <a href="#/tai-khoan-mien-phi">Xem quyền, xin vào trường</a></div>` : ""}
    <div class="hub">
      <a href="#/hoc"><div class="tile learn"><div><span class="pill" style="background:rgba(255,255,255,.18);color:#fff">Bài giảng SCORM</span><h2 style="margin-top:10px">ÔN LUYỆN</h2><p>${esc(ctx.navGroups.length ? "Khóa học " + ctx.navGroups.map(g => g.name).join(", ") : "Khóa học theo nhóm THPT, THCS, bồi dưỡng năng lực")}; bài giảng có câu hỏi chặn sau mỗi đoạn; luyện đề chấm ngay.</p></div><div class="go">Vào ôn luyện →</div></div></a>
      <a href="#${p.role === "student" ? "/tham-gia-ki-thi" : ["principal", "teacher"].includes(p.role) ? "/ki-thi" : "/ho-so"}"><div class="tile test"><div><span class="pill" style="background:rgba(255,255,255,.22);color:#fff">Thi thử · Kì thi</span><h2 style="margin-top:10px">KIỂM TRA – ĐÁNH GIÁ</h2><p>Kì thi thử, đánh giá định kì do nhà trường, Sở tổ chức; kết quả vào hồ sơ năng lực.</p></div><div class="go">Vào kiểm tra →</div></div></a>
    </div>
    <div class="grid two">
      <div class="card"><h3>Tiếp tục học</h3><div id="cont" class="muted small">Đang tải…</div></div>
      <div class="card"><h3>Bài làm gần đây</h3><div id="recent" class="muted small">Đang tải…</div></div>
    </div>`;

  const uid = ctx.user.uid;
  const [prog, att] = await Promise.all([
    getDocs(query(collection(db, "progress"), where("uid", "==", uid))).catch(() => null),
    getDocs(query(collection(db, "attempts"), where("uid", "==", uid))).catch(() => null)
  ]);

  const cont = el.querySelector("#cont");
  const items = prog ? prog.docs.map(d => d.data()).sort((a, b) => (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0)).slice(0, 4) : [];
  if (!items.length) {
    cont.innerHTML = `Chưa học bài nào. <a href="#/hoc">Chọn môn để bắt đầu</a>.`;
  } else {
    const rows = await Promise.all(items.map(async it => {
      const done = it.status === "completed" || it.status === "passed";
      const f = await findLesson(it.lessonId).catch(() => null);
      if (!f || !canSee(ctx.profile, f.subject.id)) return "";
      return `<div class="lesson" style="padding:10px 0"><span class="status ${done ? "done" : "doing"}">${done ? "✓" : "…"}</span>
        <div class="grow"><a href="#/bai/${esc(it.lessonId)}">${esc(f.lesson.title)}</a><div class="small muted">${esc(f.subject.name)} · ${esc(f.topic.name)}</div></div></div>`;
    }));
    cont.innerHTML = rows.join("");
    cont.classList.remove("muted", "small");
  }

  const recent = el.querySelector("#recent");
  const list = att ? att.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.submittedAt?.seconds || 0) - (a.submittedAt?.seconds || 0)).slice(0, 5) : [];
  if (!list.length) {
    recent.innerHTML = `Chưa có bài làm. <a href="#/luyen-de">Luyện đề đầu tiên</a>.`;
  } else {
    recent.classList.remove("muted", "small");
    recent.innerHTML = `<table><tbody>${list.map(a => `
      <tr><td><a href="#/ket-qua/${a.id}">${esc(a.title)}</a><div class="small muted">${fmtDate(a.submittedAt)}</div></td>
      <td style="text-align:right">${a.pending ? '<span class="pill grey">Chờ chấm</span>' : `<b>${a.score10}</b>/10`}</td></tr>`).join("")}</tbody></table>`;
  }
}
