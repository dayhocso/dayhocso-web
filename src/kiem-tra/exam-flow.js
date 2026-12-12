import { db, doc, getDoc, call } from "../core/backend.js";
import { esc, toast, fmtDate } from "../core/util.js";
import { MUC_DO } from "../hoc-lieu/question-rules.js";

// Quy trình 5 bước của kì thi (thi thử, đánh giá định kì) – giao diện dùng chung cho trang Kì thi thử và Đánh giá định kì.
// Quy tắc chuyển bước do máy chủ kiểm tra (functions/exam-flow.js, hàm examFlow); ở đây chỉ để hiện đúng nút.

export const STEPS = [
  { n: 1, name: "Tạo đề", statuses: ["draft", "tra_lai"] },
  { n: 2, name: "Duyệt đề", statuses: ["cho_duyet"] },
  { n: 3, name: "Tổ chức thi", statuses: ["open"] },
  { n: 4, name: "Chấm thi", statuses: ["closed"] },
  { n: 5, name: "Tổng hợp kết quả", statuses: ["published"] }
];
export const STATUS = {
  draft: ["grey", "Nháp"], tra_lai: ["bad", "Bị trả lại"], cho_duyet: ["accent", "Chờ duyệt"],
  open: ["good", "Đã duyệt – tổ chức thi"], closed: ["accent", "Đã kết thúc – chấm thi"], published: ["good", "Đã công bố kết quả"]
};
const ACTION = { create: "Tạo đề", submit: "Gửi duyệt", approve: "Duyệt đề", reject: "Trả lại", close: "Kết thúc thi", reopen: "Mở lại", publish: "Công bố kết quả" };

export const stepOf = st => (STEPS.find(s => s.statuses.includes(st || "draft")) || STEPS[0]).n;
export const congBoOf = e => (e.congBo === "sau" ? "sau" : "ngay");
const isCreator = (me, e) => me.uid === e.createdBy;
export const canManage = (me, e) => me.role === "admin" || isCreator(me, e) || (me.role === "principal" && me.schoolId === e.schoolId);
export function canReview(me, e) {
  if (isCreator(me, e)) return false;
  if (me.role === "admin") return true;
  return !!me.schoolId && me.schoolId === e.schoolId && (me.role === "principal" || (me.role === "teacher" && me.canReviewExam === true));
}

// Thanh 5 bước.
export function stepper(e, compact) {
  const cur = stepOf(e.status);
  const back = e.status === "tra_lai";
  return `<div class="flow-steps${compact ? " compact" : ""}">${STEPS.map(s => {
    const cls = s.n < cur ? "done" : s.n === cur ? (back ? "back" : "cur") : "";
    return `<span class="fs ${cls}" title="${esc(s.name)}"><b>${s.n < cur ? "✓" : s.n}</b>${compact ? "" : `<em>${esc(s.name)}</em>`}</span>`;
  }).join('<i></i>')}</div>`;
}

// Các nút của bước hiện tại cho người đang xem.
function actions(e, me) {
  const st = e.status || "draft", m = canManage(me, e), out = [];
  const btn = (act, label, cls = "ghost") => `<button class="btn small ${cls}" data-flow="${act}" data-e="${e.id}">${label}</button>`;
  if (["draft", "tra_lai"].includes(st) && m) out.push(btn("submit", "Gửi duyệt", "accent"));
  if (st === "cho_duyet") {
    if (canReview(me, e)) out.push(`<button class="btn small accent" data-review="${e.id}">Duyệt đề…</button>`);
    else if (isCreator(me, e)) out.push(`<span class="small muted">Chờ hiệu trưởng hoặc giáo viên được giao duyệt</span>`);
  }
  if (st !== "cho_duyet" && canReview(me, e) && stepOf(st) >= 1) out.push(`<button class="btn small ghost" data-review="${e.id}">Xem đề</button>`);
  if (["cho_duyet", "draft", "tra_lai"].includes(st) && m && !canReview(me, e)) out.push(`<button class="btn small ghost" data-review="${e.id}">Xem đề</button>`);
  if (["open", "closed", "published"].includes(st)) out.push(`<a class="btn small ${st === "open" ? "accent" : "ghost"}" href="#/coi-thi/${e.id}">${st === "open" ? "Coi thi" : "Bài làm, điểm"}</a>`);
  if (st === "open" && m) out.push(btn("close", "Kết thúc thi"));
  if (st === "closed" && e.hasEssay) out.push(`<a class="btn small accent" href="#/cham-thi/${e.id}">Chấm tự luận</a>`);
  if (st === "closed" && m) out.push(btn("publish", "Công bố kết quả", e.hasEssay ? "ghost" : "accent"), btn("reopen", "Mở lại"));
  if (m || canReview(me, e)) out.push(`<button class="btn small ghost" data-word="${e.id}" title="Tải đề, đáp án, hướng dẫn chấm dạng Word">Xuất Word</button>`);
  return out.join("");
}

// Kì thi người dùng đọc được: Quản trị mọi trường, Sở các trường trong tỉnh, cán bộ trường mình.
export function examsQuery(me, { db, collection, query, where }) {
  const c = collection(db, "exams");
  if (me.role === "admin") return c;
  if (me.role === "province") return query(c, where("provinceId", "==", me.provinceId || "-"));
  return query(c, where("schoolId", "==", me.schoolId || "-"));
}

export function visibleTo(me, e) {
  if (me.role === "province") return true;
  return me.role === "admin" || me.role === "principal" || e.createdBy === me.uid
    || (e.proctorUids || []).includes(me.uid) || (e.rooms || []).some(r => (r.proctors || []).includes(me.uid))
    || (e.graders || []).includes(me.uid) || (canReview(me, e) && e.status === "cho_duyet");
}

// Bảng kì thi kèm bộ lọc theo bước. opts: { title, empty, extra(e) }
export function flowTable(exams, me, opts = {}) {
  const counts = STEPS.map(s => exams.filter(e => stepOf(e.status) === s.n).length);
  const review = exams.filter(e => e.status === "cho_duyet" && canReview(me, e)).length;
  return `<div class="card flow-card"><div class="row" style="justify-content:space-between;align-items:baseline"><h3 style="margin:0">${esc(opts.title || "Kì thi")}</h3>
      ${review ? `<span class="pill accent">${review} đề chờ thầy cô duyệt</span>` : ""}</div>
    <div class="flow-tabs" role="tablist"><button class="on" data-step="0">Tất cả <span>${exams.length}</span></button>${STEPS.map((s, i) =>
      `<button data-step="${s.n}">${s.n}. ${esc(s.name)} <span>${counts[i]}</span></button>`).join("")}</div>
    <div class="table-wrap"><table>
    <thead><tr><th>Kì thi</th><th>Quy trình</th><th>Thời gian, lớp</th><th></th></tr></thead>
    <tbody>${exams.map(e => {
      const s = STATUS[e.status || "draft"] || STATUS.draft;
      const last = (e.flow || []).slice(-1)[0];
      return `<tr data-row-step="${stepOf(e.status)}"><td><b>${esc(e.name)}</b><div class="small muted">${esc(e.subjectName || e.subject)} · ${e.durationMin} phút · ${e.variants || 1} đề gốc${opts.extra ? opts.extra(e) : ""}</div>
          <div class="small muted">Người ra đề: ${esc(e.createdByName || "")}${e.reviewedByName && stepOf(e.status) > 2 ? ` · duyệt: ${esc(e.reviewedByName)}` : ""}</div>
          ${e.status === "tra_lai" && e.reviewNote ? `<div class="small" style="color:var(--bad)">Lí do trả lại: ${esc(e.reviewNote)}</div>` : ""}</td>
        <td>${stepper(e, true)}<span class="pill ${s[0]}">${s[1]}</span>${congBoOf(e) === "sau" && stepOf(e.status) < 5 ? `<div class="small muted">Điểm công bố ở bước 5</div>` : ""}
          ${last ? `<div class="small muted" title="${esc((e.flow || []).map(x => `${new Date(x.at).toLocaleString("vi-VN")}: ${ACTION[x.action] || x.action} – ${x.byName || ""}${x.note ? ` (${x.note})` : ""}`).join("\n"))}">${esc(ACTION[last.action] || last.action)} · ${new Date(last.at).toLocaleDateString("vi-VN")}</div>` : ""}</td>
        <td class="small">${fmtDate(e.start)} → ${fmtDate(e.end)}<div class="muted">${esc((e.classes || []).join(", "))}</div></td>
        <td><div class="row" style="gap:6px">${actions(e, me)}</div></td></tr>`;
    }).join("") || `<tr><td colspan="4" class="muted">${esc(opts.empty || "Chưa có kì thi.")}</td></tr>`}</tbody></table></div></div>`;
}

// Gắn sự kiện cho bảng: lọc bước, chuyển bước, xem và duyệt đề, xuất Word.
export function bindFlow(root, exams, me, rerender) {
  root.querySelectorAll(".flow-tabs button").forEach(b => b.onclick = () => {
    root.querySelectorAll(".flow-tabs button").forEach(x => x.classList.toggle("on", x === b));
    root.querySelectorAll("[data-row-step]").forEach(tr => { tr.style.display = b.dataset.step === "0" || tr.dataset.rowStep === b.dataset.step ? "" : "none"; });
  });
  const ask = { submit: "Gửi đề sang bước Duyệt đề? Sau khi gửi, đề bị khóa, không sửa được.",
    close: "Kết thúc kì thi? Học sinh không vào phòng được nữa; kì thi sang bước Chấm thi.",
    reopen: "Mở lại kì thi cho học sinh vào phòng?",
    publish: "Công bố kết quả? Học sinh sẽ thấy điểm; điểm không chấm lại được sau khi công bố." };
  root.querySelectorAll("[data-flow]").forEach(b => b.onclick = async () => {
    if (ask[b.dataset.flow] && !confirm(ask[b.dataset.flow])) return;
    await go(b.dataset.e, b.dataset.flow, "", b);
  });
  async function go(examId, action, note, b) {
    if (b) b.disabled = true;
    try {
      await call("examFlow", { examId, action, note });
      toast({ submit: "Đã gửi duyệt.", approve: "Đã duyệt đề. Kì thi sang bước Tổ chức thi.", reject: "Đã trả lại đề cho người ra đề.",
        close: "Đã kết thúc thi.", reopen: "Đã mở lại kì thi.", publish: "Đã công bố kết quả." }[action] || "Đã cập nhật.");
      rerender();
      return true;
    } catch (ex) { toast(ex.message || String(ex), 6000); if (b) b.disabled = false; return false; }
  }
  root.querySelectorAll("[data-word]").forEach(b => b.onclick = async () => {
    const e = exams.find(x => x.id === b.dataset.word);
    b.disabled = true;
    try { const { openWordExport } = await import("./exam-word-dialog.js"); await openWordExport(e); }
    catch (ex) { toast("Không mở được chức năng xuất Word: " + ex.message, 5000); }
    b.disabled = false;
  });
  root.querySelectorAll("[data-review]").forEach(b => b.onclick = () => openReview(exams.find(x => x.id === b.dataset.review), me, go));
}

const DANG_LABEL = { mcq: "Trắc nghiệm nhiều phương án", true_false: "Đúng/Sai", short_answer: "Trả lời ngắn", essay: "Tự luận" };

// Cửa sổ xem đề (bước 2): đề gốc kèm đáp án, cấu trúc điểm; người duyệt bấm Duyệt hoặc Trả lại (ghi lí do).
async function openReview(e, me, go) {
  const dlg = document.createElement("div");
  dlg.className = "modal-back";
  dlg.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true">
    <div class="modal-head"><h3>${esc(e.name)}</h3><button type="button" class="modal-x" data-x aria-label="Đóng">×</button></div>
    <div class="modal-body">${stepper(e)}<div id="rv" class="muted">Đang tải đề…</div></div></div>`;
  document.body.appendChild(dlg);
  const close = () => dlg.remove();
  dlg.querySelector("[data-x]").onclick = close;
  dlg.onclick = ev => { if (ev.target === dlg) close(); };
  let papers = [];
  try {
    const snap = await getDoc(doc(db, "exams", e.id, "private", "data"));
    const d = snap.exists() ? snap.data() : {};
    papers = d.papers || (d.parts ? [d.parts] : []);
  } catch (ex) { dlg.querySelector("#rv").textContent = "Không đọc được đề: " + ex.message; return; }
  const review = e.status === "cho_duyet" && canReview(me, e);
  const fmtAns = q => {
    if (q.dang === "mcq") return "Đáp án: " + ("ABCD"[Number(q.dap_an)] || esc(String(q.dap_an ?? "")));
    if (q.dang === "true_false") return "Đáp án: " + (q.y || []).map((y, i) => `${"abcd"[i] || i + 1}) ${y.dung ? "Đ" : "S"}`).join(", ");
    if (q.dang === "short_answer") return "Đáp án: " + esc([].concat(q.dap_an ?? "").join("; "));
    return q.loi_giai ? "Hướng dẫn chấm: " + esc(String(q.loi_giai).slice(0, 600)) : "<span style='color:var(--bad)'>Chưa có hướng dẫn chấm</span>";
  };
  const parts = papers[0] || [];
  const total = parts.reduce((a, p) => a + p.items.length, 0);
  dlg.querySelector("#rv").outerHTML = `<div>
    <p class="small muted">Môn ${esc(e.subjectName || e.subject)} · ${e.durationMin} phút · ${papers.length} đề gốc · ${total} câu mỗi đề ·
      ${congBoOf(e) === "sau" ? "điểm công bố sau khi chấm (bước 5)" : "học sinh thấy điểm ngay khi nộp"} · người ra đề ${esc(e.createdByName || "")}</p>
    ${papers.length > 1 ? `<div class="flow-tabs">${papers.map((_, i) => `<button data-pv="${i}" class="${i ? "" : "on"}">Đề gốc ${i + 1}</button>`).join("")}</div>` : ""}
    <div id="pv"></div>
    ${review ? `<div class="card" style="margin-top:12px;background:var(--soft,#faf6ef)"><div class="field"><label>Nhận xét (bắt buộc khi trả lại)</label>
      <textarea id="note" rows="2" placeholder="Ví dụ: câu 12 có hai đáp án đúng; phần tự luận cần thêm hướng dẫn chấm."></textarea></div>
      <div class="row"><button class="btn accent" data-ok>Duyệt đề</button><button class="btn ghost" data-no>Trả lại người ra đề</button></div></div>` : ""}
    ${(e.flow || []).length ? `<details style="margin-top:12px"><summary class="small">Lịch sử quy trình (${e.flow.length})</summary><ul class="small">${e.flow.map(x =>
      `<li>${new Date(x.at).toLocaleString("vi-VN")} – ${esc(ACTION[x.action] || x.action)} – ${esc(x.byName || "")}${x.note ? `: ${esc(x.note)}` : ""}</li>`).join("")}</ul></details>` : ""}</div>`;
  const show = i => {
    let n = 0;
    dlg.querySelector("#pv").innerHTML = (papers[i] || []).map(p => `<h4 style="margin:14px 0 6px">${esc(p.label || DANG_LABEL[p.dang] || p.dang)} <span class="small muted">(${p.items.length} câu${p.points ? ` · ${String(p.points).replace(".", ",")} điểm` : ""})</span></h4>
      <ol start="${n + 1}" class="rv-list">${p.items.map(q => { n++; return `<li><div>${esc(q.de || "")}</div>
        ${Array.isArray(q.lua_chon) ? `<div class="small">${q.lua_chon.map((o, k) => `${"ABCD"[k] || k + 1}. ${esc(String(o))}`).join(" &nbsp; ")}</div>` : ""}
        ${q.dang === "true_false" ? `<div class="small">${(q.y || []).map((y, k) => `${"abcd"[k] || k + 1}) ${esc(String(y.nd || ""))}`).join("<br>")}</div>` : ""}
        <div class="small muted">${fmtAns(q)}${q.muc_do ? ` · ${esc(MUC_DO[q.muc_do] || q.muc_do)}` : ""}${q.chu_de ? ` · ${esc(q.chu_de)}` : ""}</div></li>`; }).join("")}</ol>`).join("") || `<p class="muted">Đề trống.</p>`;
  };
  show(0);
  dlg.querySelectorAll("[data-pv]").forEach(b => b.onclick = () => { dlg.querySelectorAll("[data-pv]").forEach(x => x.classList.toggle("on", x === b)); show(Number(b.dataset.pv)); });
  if (review) {
    const note = () => dlg.querySelector("#note").value.trim();
    dlg.querySelector("[data-ok]").onclick = async ev => { if (await go(e.id, "approve", note(), ev.target)) close(); };
    dlg.querySelector("[data-no]").onclick = async ev => {
      if (!note()) { toast("Ghi lí do trả lại để người ra đề sửa."); dlg.querySelector("#note").focus(); return; }
      if (await go(e.id, "reject", note(), ev.target)) close();
    };
  }
}
