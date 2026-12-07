import { esc, rich, fmtDate, toast, round2, downloadCSV } from "../util.js";
import { hashParams } from "../app.js";
import { getExam, getGuide, listSubs, saveGrade, returnSub, SUB_STATUS, label } from "../essay.js";

// Chấm bài tự luận của một đề: danh sách bài nộp (lọc lớp, trạng thái), mở từng bài để chấm
// theo hướng dẫn chấm, nhập điểm từng câu, nhận xét; xuất bảng điểm.
export async function render(el, ctx, examId) {
  const p = { ...ctx.profile, uid: ctx.user.uid };
  const [exam, guide, all] = await Promise.all([getExam(examId), getGuide(examId).catch(() => ({ cau: {}, chung: "" })), listSubs(p, examId)]);
  if (!exam) { el.innerHTML = `<div class="card">Không tìm thấy đề.</div>`; return; }
  const open = hashParams().get("bai");
  const target = open && all.find(s => s.id === open);
  if (target) return grade(el, ctx, exam, guide, target, all);

  const subs = all.filter(s => s.status !== "draft");
  const doing = all.length - subs.length;
  const classes = [...new Set(subs.map(s => s.className).filter(Boolean))].sort();
  const myCls = p.role === "teacher" && classes.includes(p.className) ? p.className : "";
  el.innerHTML = `<div class="page-head"><div><div class="crumbs"><a href="#/tu-luan">Thi tự luận</a></div><h1>Chấm bài: ${esc(exam.title)}</h1>
      <p class="muted">${subs.length} bài đã nộp${doing ? `, ${doing} học sinh đang làm` : ""}. Thang điểm ${exam.maxScore}.</p></div>
      <div class="row"><select id="cls" style="width:auto"><option value="">Mọi lớp</option>${classes.map(c => `<option ${c === myCls ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <select id="st" style="width:auto"><option value="submitted">Chờ chấm</option><option value="graded">Đã chấm</option><option value="">Tất cả</option></select>
      <button class="btn ghost small" id="csv">Xuất bảng điểm</button></div></div>
    <div class="card" id="list"></div>`;
  const sel = el.querySelector("#cls"), st = el.querySelector("#st");
  const shown = () => subs.filter(s => (!sel.value || s.className === sel.value) && (!st.value || s.status === st.value))
    .sort((a, b) => (a.className || "").localeCompare(b.className || "", "vi") || (a.name || "").localeCompare(b.name || "", "vi"));
  const draw = () => {
    const xs = shown();
    el.querySelector("#list").innerHTML = xs.length ? `<div class="table-wrap"><table><thead><tr><th>Học sinh</th><th>Lớp</th><th>Nộp lúc</th><th>Trạng thái</th><th>Điểm</th><th></th></tr></thead><tbody>
      ${xs.map(s => `<tr><td><b>${esc(s.name)}</b><div class="small muted">${esc(s.username || "")}</div></td><td>${esc(s.className || "")}</td>
        <td class="small">${fmtDate(s.submittedAt)}</td><td><span class="pill ${SUB_STATUS[s.status][0]}">${SUB_STATUS[s.status][1]}</span></td>
        <td>${s.status === "graded" ? `<b>${s.total}</b> / ${s.max}<div class="small muted">${esc(s.gradedBy || "")}</div>` : "–"}</td>
        <td><a class="btn small ${s.status === "graded" ? "ghost" : "accent"}" href="#/tu-luan/cham/${examId}?bai=${encodeURIComponent(s.id)}">${s.status === "graded" ? "Xem, sửa điểm" : "Chấm bài"}</a></td></tr>`).join("")}
      </tbody></table></div>` : `<p class="muted">Không có bài nào${st.value === "submitted" ? " đang chờ chấm" : ""}.</p>`;
  };
  sel.onchange = draw; st.onchange = draw;
  if (!subs.some(s => s.status === "submitted")) st.value = "";
  draw();
  el.querySelector("#csv").onclick = () => downloadCSV(`diem-${exam.title}.csv`.replace(/[\\/:*?"<>|]/g, "-"), [
    ["Họ tên", "Tên đăng nhập", "Lớp", ...exam.cau.map((c, i) => label(i, exam.cau.length) + ` (${c.diem})`), "Tổng", "Nhận xét", "Người chấm"],
    ...shown().map(s => [s.name, s.username, s.className, ...exam.cau.map(c => s.scores?.[c.id] ?? ""), s.status === "graded" ? s.total : "", s.comment || "", s.gradedBy || ""])
  ]);
}

function grade(el, ctx, exam, guide, s, all) {
  const back = `#/tu-luan/cham/${exam.id}`;
  const queue = all.filter(x => x.status === "submitted" && x.id !== s.id);
  el.innerHTML = `<div class="page-head"><div><div class="crumbs"><a href="#/tu-luan">Thi tự luận</a> › <a href="${back}">${esc(exam.title)}</a></div>
      <h1>${esc(s.name)} <span class="small muted">${esc(s.className || "")}</span></h1>
      <p class="muted">Nộp ${fmtDate(s.submittedAt)}${s.status === "graded" ? ` · đã chấm bởi ${esc(s.gradedBy || "")} lúc ${fmtDate(s.gradedAt)}` : ""}</p></div></div>
    ${exam.intro ? `<details class="card" style="margin-bottom:12px"><summary>Ngữ liệu, yêu cầu chung của đề</summary><div style="margin-top:8px">${rich(exam.intro)}</div></details>` : ""}
    ${s.link ? `<div class="card" style="margin-bottom:12px">Bài viết tay học sinh nộp kèm: <a href="${/^https?:\/\//.test(s.link) ? esc(s.link) : "#"}" target="_blank" rel="noopener">${esc(s.link)}</a></div>` : ""}
    ${guide.chung ? `<div class="explain" style="margin-bottom:12px"><b>Lưu ý chung khi chấm.</b> ${rich(guide.chung)}</div>` : ""}
    ${exam.cau.map((c, i) => `<div class="q essay-grade">
      <div class="stem"><span class="num">${label(i, exam.cau.length)}</span>(${c.diem} điểm) ${rich(c.hoi)}</div>
      <div class="grade-cols">
        <div><div class="small muted">Bài làm của học sinh</div>
          <div class="answer">${esc(s.answers?.[c.id] || "(để trống)")}</div></div>
        <div><div class="small muted">Hướng dẫn chấm</div>
          <div class="explain" style="margin-top:0">${guide.cau?.[c.id] ? rich(guide.cau[c.id]) : '<span class="muted">Chưa có hướng dẫn chấm cho câu này.</span>'}</div></div>
      </div>
      <div class="row" style="margin-top:10px"><label style="margin:0">Điểm (0 – ${c.diem}):</label>
        <input type="number" min="0" max="${c.diem}" step="0.25" data-c="${esc(c.id)}" value="${s.scores?.[c.id] ?? ""}" style="width:110px">
        <input data-n="${esc(c.id)}" placeholder="Nhận xét câu này (không bắt buộc)" value="${esc(s.notes?.[c.id] || "")}" style="flex:1;min-width:200px"></div></div>`).join("")}
    <div class="card"><label>Nhận xét chung</label><textarea id="cmt" rows="3">${esc(s.comment || "")}</textarea>
      <div class="row" style="margin-top:12px;justify-content:space-between"><b id="total"></b>
      <div class="row"><a class="btn ghost" href="${back}">Quay lại</a>
        <button class="btn ghost" id="ret" title="Học sinh được sửa và nộp lại; điểm đã chấm bị xóa">Trả bài cho làm lại</button>
        <button class="btn accent" id="save">Lưu điểm${queue.length ? " và chấm bài tiếp" : ""}</button></div></div></div>`;
  const inputs = [...el.querySelectorAll("input[data-c]")];
  const sum = () => round2(inputs.reduce((t, i) => t + (Number(i.value) || 0), 0));
  const show = () => { el.querySelector("#total").textContent = `Tổng: ${sum()} / ${exam.maxScore}`; };
  inputs.forEach(i => i.oninput = show); show();
  el.querySelector("#ret").onclick = async () => {
    if (!confirm(`Trả bài cho ${s.name} làm lại? Điểm đã chấm (nếu có) sẽ bị xóa.`)) return;
    await returnSub(s.id);
    toast("Đã trả bài. Học sinh làm tiếp được khi đề còn mở.", 4000);
    location.hash = back;
  };
  el.querySelector("#save").onclick = async () => {
    const scores = {};
    for (const i of inputs) {
      const c = exam.cau.find(x => x.id === i.dataset.c);
      const v = Number(i.value);
      if (i.value === "" || !(v >= 0) || v > c.diem) { i.focus(); toast(`Điểm câu chưa hợp lệ (0 – ${c.diem}).`); return; }
      scores[c.id] = v;
    }
    const notes = Object.fromEntries([...el.querySelectorAll("input[data-n]")].map(i => [i.dataset.n, i.value.trim()]));
    const total = sum();
    try {
      await saveGrade(s.id, {
        scores, notes, total, max: exam.maxScore, status: "graded", comment: el.querySelector("#cmt").value.trim(),
        gradedBy: ctx.profile.name || "", gradedByUid: ctx.user.uid
      });
    } catch (x) { console.error(x); toast("Không lưu được điểm: " + x.message, 5000); return; }
    toast(`Đã lưu ${total} điểm cho ${s.name}.`);
    location.hash = queue.length ? `${back}?bai=${encodeURIComponent(queue[0].id)}` : back;
  };
}
