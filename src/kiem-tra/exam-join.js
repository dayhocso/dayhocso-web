import { db, collection, query, where, getDocs, doc, updateDoc, serverTimestamp, onSnapshot, call } from "../core/backend.js";
import { esc, fmtDate, fmtClock, toast } from "../core/util.js";
import { renderParts } from "./quiz-ui.js";
import { attachTools } from "./sitting.js";
import { runChecks, renderChecks, deviceId, SPEC_LABEL } from "./device-check.js";
import { guard } from "../app.js";
import { inSEB } from "./seb.js";

// Ảnh webcam nhỏ (JPEG 240px) để xác minh danh tính; luồng camera giữ lại để chụp định kỳ.
let camStream = null;
async function snap() {
  if (!camStream) camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false });
  const v = document.createElement("video");
  v.srcObject = camStream; v.muted = true; v.playsInline = true;
  await v.play();
  await new Promise(r => setTimeout(r, 400));
  const c = document.createElement("canvas");
  c.width = 240; c.height = Math.round(240 * (v.videoHeight || 240) / (v.videoWidth || 320));
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  v.pause();
  return c.toDataURL("image/jpeg", 0.6);
}
function stopCam() { if (camStream) { camStream.getTracks().forEach(t => t.stop()); camStream = null; } }

// Tham gia kì thi (Công văn 8709/BGDĐT-QLCL): kiểm tra máy → vào phòng bằng mã → chờ phát đề → làm bài.
// Bài làm lưu ngay trên máy và đồng bộ lên máy chủ; mất mạng vẫn làm tiếp, có mạng lại thì tự gửi.
export async function render(el, ctx) {
  const p = ctx.profile;
  const [examSnap, mySnap] = await Promise.all([
    // Kì thi đã duyệt (đang tổ chức), đã kết thúc hoặc đã công bố kết quả; nháp, chờ duyệt học sinh không thấy.
    getDocs(query(collection(db, "exams"), where("schoolId", "==", p.schoolId || "-"), where("status", "in", ["open", "closed", "published"]))),
    getDocs(query(collection(db, "examSessions"), where("uid", "==", ctx.user.uid)))
  ]);
  const mine = Object.fromEntries(mySnap.docs.map(d => [d.data().examId, d.data()]));
  const now = Date.now();
  const exams = examSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(e => (e.classes || []).includes(p.className)
      && (e.status === "open" ? e.end.toMillis() > now - 86400000 : !!mine[e.id] && e.end.toMillis() > now - 45 * 86400000))
    .sort((a, b) => a.start.toMillis() - b.start.toMillis());
  const active = s => s && ["doing", "paused", "waiting"].includes(s.status);

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá</div><h1>Tham gia kì thi</h1>
      <p class="muted">Kì thi do nhà trường tổ chức. Em cần mã phòng thi do thầy cô coi thi cung cấp.</p></div>
      <a class="btn ghost" href="#/kiem-tra-may">Kiểm tra máy, chuột, bàn phím</a></div>
    ${exams.length ? `<div class="grid two">${exams.map(e => {
      const s = mine[e.id];
      const live = e.status === "open" && now >= e.start.toMillis() && now <= e.end.toMillis();
      const state = s && !active(s) ? `<span class="pill good">${e.status === "published" ? "Đã công bố kết quả" : "Đã kết thúc"}${s.held ? " · chờ công bố điểm" : s.score10 != null ? ` · ${s.score10} điểm` : s.pending ? " · chờ chấm tự luận" : ""}</span>`
        : s ? `<span class="pill accent">${s.status === "waiting" ? "Đang chờ phát đề" : s.status === "paused" ? "Đang tạm dừng" : "Đang làm dở"}</span>`
        : live ? `<span class="pill good">Đang diễn ra</span>` : now < e.start.toMillis() ? `<span class="pill grey">Sắp diễn ra</span>` : `<span class="pill bad">Đã hết giờ</span>`;
      return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(e.name)}</h3>${state}</div>
        <p class="small muted" style="margin:6px 0 12px">${esc(e.subjectName || e.subject)} · ${e.durationMin} phút · ${e.questionCount || ""} câu<br>Mở từ ${fmtDate(e.start)} đến ${fmtDate(e.end)}
        <br>Kiểm tra máy: ${esc(SPEC_LABEL[e.minSpec || "basic"])}${e.requireFullscreen !== false ? " · làm bài toàn màn hình" : ""}${e.requireSEB ? " · làm trong Safe Exam Browser" : ""}${e.identityPhoto ? " · chụp ảnh xác minh danh tính" : ""}</p>
        ${e.requireSEB && !inSEB() ? `<p class="small error">Kì thi này phải làm trong ứng dụng thi Safe Exam Browser. Mở tệp cấu hình (.seb) do nhà trường cung cấp; ứng dụng tự mở trang này.</p>` : ""}
        ${(!s || active(s)) && (live || active(s)) ? `<form class="row" data-exam="${e.id}"><input name="code" placeholder="Mã phòng thi" required style="max-width:180px;text-transform:uppercase;letter-spacing:.1em" autocomplete="off">
          ${e.identityPhoto ? `<label class="chk small" style="flex-basis:100%;align-items:flex-start"><input type="checkbox" name="photoOk" style="margin-top:3px"> <span>Em đồng ý để hệ thống chụp ảnh qua webcam khi vào phòng và 5 phút một lần, chỉ để xác minh người dự thi; ảnh tự xóa sau 60 ngày.</span></label>` : ""}
          <button class="btn accent">${s ? "Vào làm tiếp" : "Vào thi"}</button></form><div data-err="${e.id}"></div>` : ""}</div>`;
    }).join("")}</div>`
    : `<div class="card muted">Hiện chưa có kì thi nào dành cho lớp ${esc(p.className || "")}.</div>`}`;

  el.querySelectorAll("form[data-exam]").forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const exam = exams.find(x => x.id === f.dataset.exam), err = el.querySelector(`[data-err="${exam.id}"]`);
    err.innerHTML = "";
    if (exam.identityPhoto && !f.photoOk.checked) { err.innerHTML = `<p class="error">Đánh dấu ô đồng ý chụp ảnh, hoặc báo giám thị nếu em không đồng ý.</p>`; return; }
    const fs = exam.requireFullscreen !== false;
    // Vào toàn màn hình ngay trong thao tác bấm của học sinh (trình duyệt chỉ cho phép khi có thao tác).
    if (fs && !document.fullscreenElement) await document.documentElement.requestFullscreen().catch(() => null);
    const btn = f.querySelector("button"); btn.disabled = true; btn.textContent = "Đang kiểm tra máy…";
    const chk = await runChecks({ spec: exam.minSpec || "basic", requireFullscreen: fs });
    call("logEvent", { type: "exam.devicecheck", data: { examId: exam.id, schoolId: exam.schoolId, ok: chk.ok, failed: chk.items.filter(i => !i.ok).map(i => i.key) } }).catch(() => null);
    if (!chk.ok) {
      err.innerHTML = `<p class="error">Máy chưa đạt yêu cầu để vào phòng thi. Báo giám thị để đổi máy.</p>${renderChecks(chk.items)}`;
      btn.disabled = false; btn.textContent = "Vào thi";
      if (document.fullscreenElement) document.exitFullscreen().catch(() => null);
      return;
    }
    let photo = "";
    if (exam.identityPhoto) {
      btn.textContent = "Đang chụp ảnh xác minh…";
      try { photo = await snap(); }
      catch (ex) { err.innerHTML = `<p class="error">Kì thi yêu cầu chụp ảnh xác minh danh tính. Cho phép trình duyệt dùng webcam rồi bấm Vào thi lại.</p>`; btn.disabled = false; btn.textContent = "Vào thi"; return; }
    }
    btn.textContent = "Đang vào phòng…";
    try {
      await enter(el, ctx, exam, f.code.value.trim().toUpperCase(), chk.summary, photo);
    } catch (ex) {
      err.innerHTML = `<p class="error">${esc(ex.message)}</p>`; btn.disabled = false; btn.textContent = "Vào thi";
      if (document.fullscreenElement) document.exitFullscreen().catch(() => null);
    }
  });
}

async function enter(el, ctx, exam, code, device, photo = "") {
  const data = await call("joinExam", { examId: exam.id, code, deviceId: deviceId(), device, photo, ...(exam.identityPhoto ? { photoConsent: true } : {}) });
  if (data.waiting || data.paused) return hold(el, ctx, exam, code, device, data);
  sit(el, ctx, exam, data, { code, device });
}

// Chờ giám thị phát đề, hoặc bài đang tạm dừng: theo dõi phiên thi, có thay đổi là vào lại ngay (dưới 5 giây).
function hold(el, ctx, exam, code, device, data) {
  el.innerHTML = `<div class="card" style="max-width:620px;margin:40px auto;text-align:center">
    <h2>${data.waiting ? "Đã vào phòng thi" : "Bài thi đang tạm dừng"}</h2>
    <p>${esc(exam.name)} · Mã đề <b>${esc(data.maDe || "")}</b></p>
    <p class="muted">${data.waiting ? "Chờ giám thị phát đề. Đề sẽ hiện tự động, em không cần tải lại trang." : "Giám thị đang tạm dừng bài thi của em. Thời gian còn lại được giữ nguyên."}</p>
    <div class="spinner" aria-hidden="true"></div></div>`;
  const ref = doc(db, "examSessions", `${exam.id}__${ctx.user.uid}`);
  let busy = false;
  const stop = onSnapshot(ref, async snap => {
    const s = snap.data();
    if (!s || busy) return;
    if (s.status === "doing" || (s.status === "paused" && s.allowTransfer && s.deviceId !== deviceId())) {
      busy = true; stop();
      try { await enter(el, ctx, exam, code, device); } catch (e) { el.innerHTML = `<div class="card"><p class="error">${esc(e.message)}</p><a class="btn ghost" href="#/tham-gia-ki-thi">Quay lại</a></div>`; }
    } else if (!["waiting", "paused"].includes(s.status)) {
      stop(); el.innerHTML = `<div class="card"><h2>Bài thi đã kết thúc</h2><a class="btn ghost" href="#/tham-gia-ki-thi">Về danh sách kì thi</a></div>`;
    }
  });
  window.addEventListener("hashchange", function h() { stop(); window.removeEventListener("hashchange", h); });
}

function sit(el, ctx, exam, data, join) {
  const key = `dhs-exam:${exam.id}:${ctx.user.uid}`;
  const myDevice = deviceId();
  const local = (() => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; } })();
  // Bài trên máy mới hơn bản trên máy chủ (mất mạng trước đó) thì dùng bản trên máy.
  const useLocal = local && local.at > (data.savedAt || 0);
  const responses = useLocal ? local.responses : JSON.parse(data.responses || "{}");
  const timing0 = useLocal ? local.timing || {} : JSON.parse(data.timing || "{}");
  const offset = (data.serverNow || Date.now()) - Date.now();
  const nowS = () => Date.now() + offset;
  let deadline = data.deadline, violations = data.violations || 0, done = false, paused = false;
  const fs = exam.requireFullscreen !== false;

  el.innerHTML = `
    <div class="exam-bar"><div><b>${esc(exam.name)}</b><div class="small muted"><span id="answered"></span> · Mã đề <b>${esc(data.maDe || "")}</b></div></div>
      <div class="row"><span class="small" id="net"></span><span class="small" id="viol"></span><button class="btn small ghost" id="help">Cần hỗ trợ</button>
        <span class="timer" id="timer"></span><button class="btn accent" id="submit">Nộp bài</button></div></div>
    <div class="card" style="margin-bottom:14px;background:var(--accent-soft)">Không rời khỏi trang làm bài${fs ? ", không thoát toàn màn hình" : ""}. Mỗi lần chuyển sang tab hoặc ứng dụng khác đều bị ghi lại: lần 1 cảnh báo, từ lần 2 trừ 10% điểm mỗi lần, lần 5 bài bị khóa. Bài làm được lưu tự động, kể cả khi mất mạng.</div>
    <div id="paper"></div>
    <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn accent" id="submit2">Nộp bài</button></div>
    <div class="exam-overlay" id="ov" hidden><div class="card" id="ovBox"></div></div>`;
  const paper = el.querySelector("#paper");
  renderParts(paper, data.parts, responses);
  const tools = attachTools({ bar: el.querySelector(".exam-bar"), paper, parts: data.parts, responses,
    state: { flags: useLocal ? local.flags || {} : {}, notes: useLocal ? local.notes || {} : {}, timing: timing0 }, onChange: () => { persist(); upd(); }, isPaused: () => paused || done });
  const sessRef = doc(db, "examSessions", `${exam.id}__${ctx.user.uid}`);
  const $ = s => el.querySelector(s);
  const upd = () => { const c = tools.count(); $("#answered").textContent = `Đã làm ${c.done}/${c.total} câu${tools.flaggedCount() ? ` · ${tools.flaggedCount()} câu đánh dấu` : ""}`; };
  const showViol = () => { $("#viol").innerHTML = violations ? `<span class="pill ${violations >= 2 ? "bad" : "accent"}">Vi phạm: ${violations}/5</span>` : ""; };
  paper.addEventListener("answered", () => { upd(); persist(); scheduleSave(); }); upd(); showViol();
  guard.message = "Em đang trong phòng thi. Rời trang vẫn được tính giờ; bài đã làm được lưu tạm. Vẫn rời trang?";

  // ---- lưu bài: trên máy ngay lập tức, lên máy chủ sau 2 giây và mỗi 15 giây ----
  let lastServer = data.savedAt || 0, pending = useLocal, saveTimer = null;
  function persist() {
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), responses, ...tools.state })); } catch (e) { /* bộ nhớ đầy */ }
    pending = true; netShow();
  }
  function netShow() {
    const off = !navigator.onLine;
    $("#net").innerHTML = off ? `<span class="pill bad" title="Bài làm vẫn được lưu trên máy này">Mất mạng · đang lưu trên máy</span>`
      : pending ? `<span class="pill grey">Đang đồng bộ…</span>`
      : lastServer ? `<span class="pill good" title="Đã lưu lên máy chủ">Đã lưu ${new Date(lastServer).toLocaleTimeString("vi-VN")}</span>` : "";
  }
  const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  async function save() {
    if (!pending || done || paused) return;
    pending = false;
    try {
      await withTimeout(updateDoc(sessRef, { responses: JSON.stringify(responses), timing: JSON.stringify(tools.state.timing), savedAt: serverTimestamp() }), 8000);
      lastServer = Date.now();
    } catch (e) { pending = true; }
    netShow();
  }
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 2000); }
  const saver = setInterval(() => { if (!pending) pending = true; save(); }, 15000);
  const onOnline = () => { netShow(); call("logEvent", { type: "exam.online", data: { examId: exam.id, schoolId: exam.schoolId } }).catch(() => null); save(); flushViolations(); if (wantSubmit) submit(true); };
  const onOffline = () => { netShow(); queueLog("exam.offline", {}); };
  window.addEventListener("online", onOnline); window.addEventListener("offline", onOffline);
  netShow();

  // ---- nhật ký, vi phạm (giữ lại khi mất mạng, gửi khi có mạng) ----
  const logQueue = [];
  const lastLog = {};
  function queueLog(type, extra, throttleMs = 0) {
    if (throttleMs && Date.now() - (lastLog[type] || 0) < throttleMs) return;
    lastLog[type] = Date.now();
    const ev = { type, data: { examId: exam.id, schoolId: exam.schoolId, ...extra, clientAt: Date.now() } };
    call("logEvent", ev).catch(() => logQueue.push(ev));
  }
  const vQueue = [];
  let lastViol = 0;
  async function violation(kind) {
    if (done || paused || Date.now() - lastViol < 1500) return;
    lastViol = Date.now();
    try {
      const r = await call("reportViolation", { examId: exam.id, kind, responses: JSON.stringify(responses) });
      violations = r.violations ?? violations; showViol();
      if (r.locked) { finishView("locked"); return; }
      notice(violations === 1 ? "Cảnh báo: em vừa rời trang làm bài. Từ lần sau mỗi lần rời trang bị trừ 10% điểm."
        : `Em đã vi phạm ${violations} lần, bị trừ ${r.penaltyPct}% điểm. Đến lần 5 bài sẽ bị khóa.`);
    } catch (e) { vQueue.push(kind); }
  }
  async function flushViolations() {
    while (logQueue.length) { const ev = logQueue.shift(); call("logEvent", ev).catch(() => null); }
    while (vQueue.length) { const k = vQueue.shift(); lastViol = 0; await violation(k); }
  }

  const onHide = () => { if (document.visibilityState === "hidden") violation("tab"); };
  document.addEventListener("visibilitychange", onHide);
  // Cửa sổ mất tiêu điểm quá 3 giây (mở ứng dụng khác đè lên trang thi) cũng tính là rời trang.
  let blurT = null;
  const onBlur = () => { if (done || paused) return; queueLog("exam.blur", {}, 10000); blurT = setTimeout(() => { if (!document.hasFocus()) violation("tab"); }, 3000); };
  const onFocus = () => clearTimeout(blurT);
  window.addEventListener("blur", onBlur); window.addEventListener("focus", onFocus);
  const onFs = () => {
    if (!fs || done || paused) return;
    if (!document.fullscreenElement) { violation("fullscreen"); overlay(`<h3>Em đã thoát chế độ toàn màn hình</h3><p>Bấm nút dưới để quay lại làm bài.</p><button class="btn accent" id="refs">Quay lại toàn màn hình</button>`, true); }
    else hideOverlay();
  };
  document.addEventListener("fullscreenchange", onFs);
  // Chặn sao chép, dán, chuột phải, phím tắt in, lưu, công cụ nhà phát triển.
  const block = e => { if (done) return; e.preventDefault(); queueLog("exam.copy", { action: e.type }, 30000); };
  ["copy", "cut", "paste", "contextmenu", "dragstart"].forEach(t => document.addEventListener(t, block));
  const onKey = e => {
    if (done) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    const bad = k === "f12" || k === "printscreen" || (mod && ["c", "v", "x", "p", "s", "u"].includes(k)) || (mod && e.shiftKey && ["i", "j", "c"].includes(k));
    if (bad) { e.preventDefault(); queueLog("exam.key", { key: (mod ? "Ctrl+" : "") + (e.shiftKey ? "Shift+" : "") + e.key }, 10000); }
  };
  document.addEventListener("keydown", onKey, true);
  // Nối thêm màn hình khi đang thi.
  const onScreen = () => { if (screen.isExtended) { queueLog("exam.screens", { extended: true }); notice("Phát hiện màn hình phụ. Tháo màn hình phụ; giám thị đã được thông báo."); } };
  if (screen.addEventListener) screen.addEventListener("change", onScreen);

  // ---- ảnh xác minh định kỳ (5 phút một lần) ----
  const photoT = exam.identityPhoto ? setInterval(async () => {
    if (done || paused) return;
    try { await call("examPhoto", { examId: exam.id, photo: await snap() }); } catch (e) { /* mất mạng, camera bận */ }
  }, 300000) : null;

  // ---- cần hỗ trợ ----
  let helpOn = false;
  $("#help").onclick = async () => {
    if (helpOn) { await call("examHelp", { examId: exam.id, cancel: true }).catch(() => null); helpOn = false; $("#help").textContent = "Cần hỗ trợ"; return; }
    overlay(`<h3>Báo giám thị cần hỗ trợ kỹ thuật</h3><textarea id="hm" rows="3" placeholder="Ví dụ: chuột không bấm được, máy chậm…"></textarea>
      <div class="row" style="margin-top:10px;justify-content:flex-end"><button class="btn ghost" id="hc">Hủy</button><button class="btn accent" id="hs">Gửi</button></div>`);
    $("#hc").onclick = hideOverlay;
    $("#hs").onclick = async () => {
      const message = $("#hm").value;
      hideOverlay();
      try { await call("examHelp", { examId: exam.id, message }); helpOn = true; $("#help").textContent = "Đã báo hỗ trợ (hủy)"; toast("Đã báo giám thị."); }
      catch (e) { toast("Chưa gửi được: " + e.message, 5000); }
    };
  };

  // ---- hộp thông báo trong trang (không dùng alert để không làm mất tiêu điểm cửa sổ) ----
  function overlay(html, refs) {
    $("#ovBox").innerHTML = html; $("#ov").hidden = false;
    if (refs) $("#refs").onclick = () => document.documentElement.requestFullscreen().catch(() => null);
  }
  function hideOverlay() { $("#ov").hidden = true; }
  function notice(msg) { overlay(`<p>${esc(msg)}</p><div class="row" style="justify-content:flex-end"><button class="btn accent" id="ok">Đã hiểu</button></div>`); $("#ok").onclick = hideOverlay; }

  // ---- đồng hồ, theo dõi phiên thi (giám thị cộng giờ, tạm dừng, đổi máy, thu bài, đình chỉ) ----
  const timerEl = $("#timer");
  const tick = setInterval(() => {
    if (paused || done) return;
    const left = (deadline - nowS()) / 1000;
    timerEl.textContent = fmtClock(left);
    timerEl.classList.toggle("warn", left < 300);
    if (left <= 0) submit(true);
  }, 1000);
  const unsub = onSnapshot(sessRef, snap => {
    const s = snap.data();
    if (!s || done) return;
    if (s.deviceId && s.deviceId !== myDevice) { stopAll(); finishView("moved"); return; }
    if (s.deadline) deadline = s.deadline.toMillis();
    if (s.status === "paused" && !paused) {
      paused = true; save();
      overlay(`<h3>Bài thi đang tạm dừng</h3><p>${s.allowTransfer ? "Giám thị đã cho phép đổi máy. Đăng nhập trên máy mới và nhập lại mã phòng để làm tiếp; thời gian còn lại được giữ nguyên." : "Giám thị tạm dừng bài thi. Thời gian còn lại được giữ nguyên."}</p>
        <p class="small muted">Còn lại ${fmtClock((s.remainingMs || 0) / 1000)}</p>`);
    } else if (s.status === "doing" && paused) { paused = false; hideOverlay(); }
    if (!s.helpAt && helpOn) { helpOn = false; $("#help").textContent = "Cần hỗ trợ"; toast("Giám thị đã xử lý yêu cầu hỗ trợ."); }
    if (["submitted", "locked", "suspended"].includes(s.status)) { stopAll(); finishView(s.status === "suspended" ? "suspended" : s.endReason === "collected" ? "collected" : s.status === "locked" ? "locked" : "done", s); }
  }, () => { /* mất mạng: tiếp tục làm bài */ });

  function stopAll() {
    done = true;
    clearInterval(photoT); stopCam();
    clearInterval(tick); clearInterval(saver); clearTimeout(saveTimer); clearTimeout(blurT); unsub(); tools.destroy();
    document.removeEventListener("visibilitychange", onHide); document.removeEventListener("fullscreenchange", onFs);
    window.removeEventListener("blur", onBlur); window.removeEventListener("focus", onFocus);
    window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline);
    ["copy", "cut", "paste", "contextmenu", "dragstart"].forEach(t => document.removeEventListener(t, block));
    document.removeEventListener("keydown", onKey, true);
    if (screen.removeEventListener) screen.removeEventListener("change", onScreen);
    guard.message = null;
  }
  window.addEventListener("hashchange", function h() { if (!done) stopAll(); window.removeEventListener("hashchange", h); });

  // ---- nộp bài: tự thử lại khi mất mạng ----
  let wantSubmit = false, retry = null;
  async function submit(auto) {
    if (done) return;
    const c = tools.count();
    if (!auto && !wantSubmit) {
      const fl = tools.flaggedCount();
      overlay(`<h3>Nộp bài?</h3><p>Em đã làm ${c.done}/${c.total} câu${fl ? `, còn ${fl} câu đánh dấu xem lại` : ""}.</p>
        <div class="row" style="justify-content:flex-end"><button class="btn ghost" id="no">Làm tiếp</button><button class="btn accent" id="yes">Nộp bài</button></div>`);
      $("#no").onclick = hideOverlay;
      $("#yes").onclick = () => { hideOverlay(); wantSubmit = true; submit(true); };
      return;
    }
    wantSubmit = true;
    el.querySelectorAll("#submit,#submit2").forEach(b => { b.disabled = true; b.textContent = "Đang nộp…"; });
    persist();
    try {
      const r = await call("submitExam", { examId: exam.id, responses: JSON.stringify(responses), timing: JSON.stringify(tools.state.timing) });
      stopAll();
      try { localStorage.removeItem(key); } catch (e) { /* bỏ qua */ }
      finishView("done", r);
    } catch (e) {
      const off = !navigator.onLine || /network|unavailable|internal|deadline/i.test(e.message);
      if (off) {
        overlay(`<h3>Chưa gửi được bài do mất mạng</h3><p>Bài làm đã được lưu trên máy này. Hệ thống tự nộp khi có mạng lại. <b>Không đóng trang.</b></p>`);
        clearTimeout(retry); retry = setTimeout(() => submit(true), 5000);
      } else {
        wantSubmit = false;
        el.querySelectorAll("#submit,#submit2").forEach(b => { b.disabled = false; b.textContent = "Nộp lại"; });
        notice("Chưa nộp được bài: " + e.message);
      }
    }
  }
  $("#submit").onclick = () => submit(false);
  $("#submit2").onclick = () => submit(false);

  function finishView(kind, r) {
    if (!done) stopAll();
    clearTimeout(retry);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => null);
    const title = { locked: "Bài thi đã bị khóa", moved: "Bài thi đã chuyển sang máy khác", suspended: "Bài thi bị đình chỉ", collected: "Giám thị đã thu bài" }[kind] || "Đã nộp bài";
    el.innerHTML = `<div class="card" style="max-width:560px">
      <h2>${title}</h2>
      ${kind === "locked" ? `<p>Em đã vi phạm quy chế 5 lần. Hệ thống đã chấm phần bài đã làm.</p>` : ""}
      ${kind === "moved" ? `<p>Bài thi của em đang được làm tiếp trên máy khác theo cho phép của giám thị.</p>` : ""}
      ${kind === "suspended" ? `<p>Lý do: ${esc((r && r.suspendReason) || "")}</p>` : ""}
      ${r && r.score10 != null && kind !== "moved" ? `<div class="row" style="margin:10px 0"><span class="score-big">${r.score10}</span><span class="muted">/ 10 điểm</span></div>
        ${r.penaltyPct ? `<p class="small muted">Đã trừ ${r.penaltyPct}% do vi phạm.</p>` : ""}` : ""}
      ${r && r.held && kind !== "moved" ? `<p>Bài thi đã được ghi nhận. Điểm sẽ có khi nhà trường công bố kết quả kì thi.</p>` : ""}
      ${r && r.pending && !r.held && kind !== "moved" ? `<p>Phần trắc nghiệm đã được chấm (${String(r.autoEarned ?? "").replace(".", ",")} điểm). Phần tự luận do thầy cô chấm; điểm bài thi sẽ có sau khi chấm xong.</p>` : ""}
      <p class="small muted">Đáp án và lời giải của kì thi do nhà trường công bố sau.</p>
      <a class="btn ghost" href="#/tham-gia-ki-thi">Về danh sách kì thi</a></div>`;
  }
}
