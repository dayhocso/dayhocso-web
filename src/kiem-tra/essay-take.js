import { esc, rich, toast, fmtClock, fmtDate } from "../core/util.js";
import { guard } from "../app.js";
import { getExam, getSub, startSub, saveDraft, submitSub, subId, deadlineOf, examOpen, label } from "./essay.js";

// Học sinh làm bài tự luận: gõ bài từng câu (tự lưu nháp), có thể kèm đường dẫn bài viết tay, rồi nộp.
export async function render(el, ctx, id) {
  const p = { ...ctx.profile, uid: ctx.user.uid };
  const exam = await getExam(id).catch(() => null);
  if (!exam || exam.status === "draft") { el.innerHTML = `<div class="card">Không tìm thấy đề hoặc đề chưa mở.</div>`; return; }
  let sub = await getSub(subId(id, p.uid)).catch(() => null);
  if (sub && sub.status !== "draft") { location.hash = "#/tu-luan/bai/" + sub.id; return; }
  if (!examOpen(exam)) { el.innerHTML = `<div class="card">Đề đã đóng, không nộp bài được nữa. <a href="#/tu-luan">Quay lại</a></div>`; return; }
  if (!sub) {
    const n = exam.cau.length;
    el.innerHTML = `<div class="page-head"><div><div class="crumbs"><a href="#/tu-luan">Thi tự luận</a></div><h1>${esc(exam.title)}</h1></div></div>
      <div class="card"><p>${esc(exam.subject || "")} · ${n} câu · ${exam.maxScore} điểm${exam.timeLimit ? ` · <b>${exam.timeLimit} phút</b> tính từ lúc bắt đầu` : ""}${exam.closeAt ? ` · hạn nộp ${fmtDate(exam.closeAt)}` : ""}.</p>
      <p class="muted small">Bài được tự lưu trong lúc làm. Nộp rồi thì không sửa được nữa.</p>
      <button class="btn accent" id="go">Bắt đầu làm bài</button></div>`;
    await new Promise(r => { el.querySelector("#go").onclick = r; });
    try { sub = await startSub(p, exam); } catch (x) { console.error(x); el.innerHTML = `<div class="card">Không bắt đầu được bài: ${esc(x.message)}</div>`; return; }
  }

  const ans = { ...(sub.answers || {}) };
  el.innerHTML = `<div class="exam-bar"><div><b>${esc(exam.title)}</b><div class="small muted">${esc(p.name)} · ${esc(p.className || "")}</div></div>
      <div class="row"><span class="small muted" id="saved"></span><span class="timer" id="timer"></span><button class="btn accent" id="submit">Nộp bài</button></div></div>
    ${exam.intro ? `<div class="card" style="margin-bottom:12px">${rich(exam.intro)}</div>` : ""}
    ${exam.cau.map((c, i) => `<div class="q"><div class="stem"><span class="num">${label(i, exam.cau.length)}</span>(${c.diem} điểm) ${rich(c.hoi)}</div>
      <textarea data-c="${esc(c.id)}" rows="10" placeholder="Viết bài làm ở đây…">${esc(ans[c.id] || "")}</textarea>
      <div class="small muted wc" data-w="${esc(c.id)}"></div></div>`).join("")}
    ${exam.allowLink !== false ? `<div class="q"><label>Đường dẫn bài viết tay (không bắt buộc)</label>
      <input id="link" type="url" placeholder="https://drive.google.com/…" value="${esc(sub.link || "")}">
      <p class="small muted" style="margin:6px 0 0">Chụp hoặc scan bài viết trên giấy, tải lên Google Drive, chia sẻ “Bất kỳ ai có đường liên kết”, rồi dán đường dẫn vào đây.</p></div>` : ""}`;
  guard.message = "Bài chưa nộp. Bài làm đã được lưu nháp, em có thể quay lại làm tiếp. Rời trang?";
  const linkEl = el.querySelector("#link");
  const words = s => (s.trim().match(/\S+/g) || []).length;
  el.querySelectorAll("textarea[data-c]").forEach(t => {
    const w = el.querySelector(`[data-w="${t.dataset.c}"]`);
    const upd = () => { w.textContent = words(t.value) + " chữ"; };
    upd();
    t.oninput = () => { ans[t.dataset.c] = t.value; upd(); dirty = true; };
  });
  if (linkEl) linkEl.oninput = () => { dirty = true; };
  let dirty = false, done = false;
  const savedEl = el.querySelector("#saved");
  const save = async () => {
    if (!dirty || done) return;
    dirty = false;
    try { await saveDraft(sub.id, ans, linkEl ? linkEl.value.trim() : ""); savedEl.textContent = "Đã lưu nháp " + new Date().toLocaleTimeString("vi-VN", { timeStyle: "short" }); }
    catch (x) { dirty = true; savedEl.textContent = "Chưa lưu được, kiểm tra mạng"; }
  };
  const autosave = setInterval(save, 20000);

  const deadline = deadlineOf(exam, sub);
  const timerEl = el.querySelector("#timer");
  let tick = null;
  const submit = async auto => {
    if (done) return;
    if (!auto) {
      const empty = exam.cau.filter(c => !(ans[c.id] || "").trim()).length;
      if (!confirm(empty ? `Còn ${empty} câu chưa làm. Vẫn nộp bài?` : "Nộp bài? Nộp rồi thì không sửa được.")) return;
    }
    done = true; clearInterval(autosave); clearInterval(tick);
    try {
      await submitSub(sub.id, ans, linkEl ? linkEl.value.trim() : "");
      guard.message = null;
      toast(auto ? "Hết giờ, bài đã được nộp." : "Đã nộp bài.", 4000);
      location.hash = "#/tu-luan/bai/" + sub.id;
    } catch (x) {
      console.error(x);
      done = false;
      toast("Không nộp được bài" + (deadline && Date.now() > deadline.getTime() ? ": đã quá giờ làm bài. Phần đã lưu nháp vẫn được giữ, báo thầy cô để được xử lí." : ". Kiểm tra mạng rồi bấm Nộp bài lại."), 7000);
    }
  };
  el.querySelector("#submit").onclick = () => submit(false);
  if (deadline) {
    const run = () => {
      const left = (deadline.getTime() - Date.now()) / 1000;
      timerEl.textContent = fmtClock(left);
      if (left <= 0) submit(true);
    };
    run(); tick = setInterval(run, 1000);
  }
  // Rời trang: dừng tự lưu (phần đã gõ được lưu lần cuối).
  const here = location.hash;
  const leave = () => {
    if (location.hash === here) return; // người dùng chọn ở lại trang
    window.removeEventListener("hashchange", leave);
    save(); clearInterval(autosave); clearInterval(tick);
  };
  window.addEventListener("hashchange", leave);
}
