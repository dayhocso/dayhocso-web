import { db, doc, getDoc, updateDoc, collection, query, where, getDocs, onSnapshot, call } from "../core/backend.js";
import { stepper } from "./exam-flow.js";
import { esc, toast, fmtDate, fmtClock, downloadCSV } from "../core/util.js";
import { roomCode } from "./exams-manage.js";

// Phòng coi thi (Công văn 8709, Phụ lục IV mục 3a): mã phòng, phát đề đồng loạt, theo dõi trực tiếp,
// cộng giờ, tạm dừng / tiếp tục, đổi máy, đình chỉ, thu bài, cho thi lại, yêu cầu hỗ trợ, nhật ký kì thi.
const LABEL = { waiting: ["grey", "Chờ phát đề"], doing: ["accent", "Đang làm"], paused: ["grey", "Tạm dừng"], submitted: ["good", "Đã nộp"], locked: ["bad", "Bị khóa"], suspended: ["bad", "Đình chỉ"] };
const REASON = { timeout: "hết giờ", collected: "giám thị thu bài", locked: "vi phạm 5 lần", suspended: "đình chỉ" };
const LOG_LABEL = {
  "exam.join": "Vào phòng", "exam.submit": "Nộp bài", "exam.violation": "Vi phạm", "exam.help": "Cần hỗ trợ", "exam.proctor": "Giám thị",
  "exam.offline": "Mất mạng", "exam.online": "Có mạng lại", "exam.blur": "Cửa sổ mất tiêu điểm", "exam.copy": "Sao chép/dán/chuột phải bị chặn",
  "exam.key": "Phím bị chặn", "exam.screens": "Màn hình phụ", "exam.devicecheck": "Kiểm tra máy", "exam.create": "Tạo kì thi", "exam.open": "Mở kì thi", "exam.close": "Đóng kì thi"
};
const ACT = { pause: "Tạm dừng", resume: "Tiếp tục", transfer: "Cho đổi máy", extend: "Cộng giờ", suspend: "Đình chỉ", collect: "Thu bài", reset: "Cho thi lại", helpDone: "Đã hỗ trợ", release: "Phát đề", pauseRoom: "Tạm dừng cả phòng", resumeRoom: "Tiếp tục cả phòng" };

export async function render(el, ctx, examId) {
  const p = ctx.profile;
  const examRef = doc(db, "exams", examId);
  const examSnap = await getDoc(examRef);
  if (!examSnap.exists()) { el.innerHTML = `<div class="card">Không tìm thấy kì thi.</div>`; return; }
  let exam = { id: examId, ...examSnap.data() };
  const privRef = doc(db, "exams", examId, "private", "data");
  const studentsSnap = await getDocs(query(collection(db, "users"), where("schoolId", "==", exam.schoolId), where("role", "==", "student")));
  const expected = studentsSnap.docs.map(d => ({ uid: d.id, ...d.data() })).filter(u => exam.classes.includes(u.className));
  const all = p.role === "principal" || p.role === "admin" || exam.createdBy === ctx.user.uid;
  const myRooms = all ? exam.rooms : exam.rooms.filter(r => (r.proctors || []).includes(ctx.user.uid));
  const roomName = id => (exam.rooms.find(r => r.id === id) || {}).name || id;

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">${(exam.loai || (exam.cv === "7991" ? "dinh-ki" : "thi-thu")) === "dinh-ki" ? `<a href="#/danh-gia-dinh-ki">Đánh giá định kì</a>` : `<a href="#/ki-thi">Kì thi thử</a>`} / ${["closed", "published"].includes(exam.status) ? "Bài làm, điểm" : "Coi thi"}</div>
      <h1>${esc(exam.name)}</h1>${stepper(exam)}<p class="muted">${esc(exam.subjectName || exam.subject)} · ${exam.durationMin} phút · ${fmtDate(exam.start)} → ${fmtDate(exam.end)} · Lớp ${esc(exam.classes.join(", "))}
      ${exam.variants ? ` · ${exam.variants} đề gốc` : ""}${exam.shuffleOptions !== false ? " · trộn phương án" : ""}${exam.releaseMode === "manual" ? " · giám thị phát đề" : ""}</p></div>
      <div class="row">${exam.hasEssay ? `<a class="btn accent small" href="#/cham-thi/${examId}">Chấm tự luận</a>` : ""}<button class="btn ghost small" id="csv">Xuất kết quả CSV</button><button class="btn ghost small" id="logBtn">Nhật ký kì thi</button>
        ${all ? `<button class="btn ghost small" id="sebBtn" title="Tệp cấu hình Safe Exam Browser cho kì thi">Tệp cấu hình SEB</button>` : ""}
        ${all ? `<button class="btn ghost small" id="wordBtn" title="Đề thi, đáp án và hướng dẫn chấm dạng Word để in hoặc chỉnh sửa">Xuất đề Word</button>` : ""}
        ${all ? `<button class="btn ghost small" id="arc" title="Đề gốc, đáp án, bài làm từng học sinh, thời gian từng câu, nhật ký, mã băm SHA-256">Xuất hồ sơ lưu trữ</button>` : ""}</div></div>
    <div class="grid three" style="margin-bottom:16px" id="rooms"></div>
    <div class="card" style="margin-bottom:16px" id="stats"></div>
    <div class="card" id="helpBox" hidden style="margin-bottom:16px;border-color:var(--bad)"></div>
    <div class="card"><h3>Thí sinh <span class="small muted">(cập nhật trực tiếp)</span></h3><div class="table-wrap"><table><thead><tr><th>Thí sinh</th><th>Phòng · mã đề</th><th>Trạng thái</th><th>Còn lại</th><th>Đồng bộ</th><th>Vi phạm</th><th>Điểm</th><th></th></tr></thead>
      <tbody id="list"><tr><td colspan="8" class="muted">Đang tải…</td></tr></tbody></table></div>
      <p class="small muted" style="margin-top:8px">Vi phạm (chuyển tab, ứng dụng khác, thoát toàn màn hình): lần 1 cảnh báo, từ lần 2 trừ 10% mỗi lần, lần 5 khóa bài và chấm phần đã làm.
        “Cho đổi máy”: tạm dừng bài, giữ thời gian còn lại; học sinh đăng nhập máy mới, nhập lại mã phòng để làm tiếp.</p></div>
    <div class="card" id="logCard" hidden style="margin-top:16px"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Nhật ký kì thi</h3>
      <div class="row"><button class="btn small ghost" id="logCsv">Xuất CSV</button><button class="btn small ghost" id="logReload">Làm mới</button></div></div>
      <div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>Thời gian</th><th>Người</th><th>Sự kiện</th><th>Chi tiết</th><th>IP</th></tr></thead><tbody id="logList"></tbody></table></div></div>`;

  const act = async (data, confirmMsg) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    try { const r = await call("proctorAction", { examId, ...data }); toast(`${ACT[data.action] || "Đã thực hiện"}${r && r.count !== undefined ? `: ${r.count} thí sinh` : ""}.`); }
    catch (e) { toast(e.message, 5000); }
  };

  async function drawRooms() {
    const priv = (await getDoc(privRef)).data() || { codes: {} };
    el.querySelector("#rooms").innerHTML = myRooms.map(r => {
      const rel = exam.releaseMode !== "manual" || (exam.releasedRooms || []).includes(r.id);
      return `<div class="card"><div class="small muted">${esc(r.name)}</div>
      <div style="font-size:1.8rem;font-weight:700;letter-spacing:.15em;color:var(--accent-dark)">${esc(priv.codes[r.id] || "—")}</div>
      <div class="row" style="gap:6px;margin-top:6px">
        ${exam.releaseMode === "manual" ? (rel ? `<span class="pill good">Đã phát đề</span>` : `<button class="btn small accent" data-rel="${r.id}">Phát đề cả phòng</button>`) : ""}
        <button class="btn small ghost" data-pr="${r.id}">Tạm dừng cả phòng</button><button class="btn small ghost" data-rr="${r.id}">Tiếp tục cả phòng</button>
        <button class="btn small ghost" data-code="${r.id}">Đổi mã phòng</button></div></div>`;
    }).join("");
    el.querySelectorAll("[data-code]").forEach(b => b.onclick = async () => {
      if (!confirm("Đổi mã phòng? Thí sinh chưa vào phòng sẽ phải dùng mã mới.")) return;
      await updateDoc(privRef, { [`codes.${b.dataset.code}`]: roomCode() });
      drawRooms();
    });
    el.querySelectorAll("[data-rel]").forEach(b => b.onclick = () => act({ action: "release", roomId: b.dataset.rel }, `Phát đề cho ${roomName(b.dataset.rel)}? Thời gian làm bài bắt đầu tính ngay.`));
    el.querySelectorAll("[data-pr]").forEach(b => b.onclick = () => act({ action: "pauseRoom", roomId: b.dataset.pr }, "Tạm dừng bài của mọi thí sinh đang làm trong phòng?"));
    el.querySelectorAll("[data-rr]").forEach(b => b.onclick = () => act({ action: "resumeRoom", roomId: b.dataset.rr }));
  }

  let sessions = [];
  const roomIds = new Set(myRooms.map(r => r.id));
  function draw() {
    const mine = sessions.filter(s => roomIds.has(s.roomId));
    const now = Date.now();
    el.querySelector("#list").innerHTML = mine.sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name, "vi")).map(s => {
      const st = LABEL[s.status] || ["grey", s.status];
      const age = s.savedAt ? (now - s.savedAt.toMillis()) / 1000 : null;
      const sync = s.status !== "doing" ? "" : age === null ? `<span class="small muted">chưa lưu</span>` : age < 45 ? `<span class="pill good">${Math.round(age)} giây</span>` : `<span class="pill bad" title="Có thể mất mạng; bài vẫn lưu trên máy học sinh">${fmtClock(age)} trước</span>`;
      const left = s.status === "doing" && s.deadline ? fmtClock((s.deadline.toMillis() - now) / 1000) : s.status === "paused" ? fmtClock((s.remainingMs || 0) / 1000) : "";
      const vk = s.violationKinds ? Object.entries(s.violationKinds).map(([k, v]) => `${k === "fullscreen" ? "toàn màn hình" : "chuyển tab"} ${v}`).join(", ") : "";
      const running = ["doing", "paused"].includes(s.status);
      return `<tr${s.helpAt ? ` style="background:var(--bad-soft)"` : ""}>
      <td><b>${esc(s.name)}</b><div class="small muted">${esc(s.className)} · ${esc(s.username || "")}</div>${s.device && s.device.cores ? `<div class="small muted">${s.device.cores} nhân${s.device.memGb ? ` · ${s.device.memGb >= 8 ? "≥8" : s.device.memGb} GB` : ""}${s.transfers ? ` · đã đổi máy ${s.transfers} lần` : ""}</div>` : ""}</td>
      <td class="small">${esc(roomName(s.roomId))}<div class="muted">Mã đề ${esc(s.maDe || "")}</div></td>
      <td><span class="pill ${st[0]}">${st[1]}</span>${s.allowTransfer ? `<div class="small muted">chờ đổi máy</div>` : ""}${s.endReason && REASON[s.endReason] ? `<div class="small muted">${REASON[s.endReason]}</div>` : ""}${s.suspendReason ? `<div class="small muted">${esc(s.suspendReason)}</div>` : ""}
        ${s.helpAt ? `<div><span class="pill bad">Cần hỗ trợ</span> <span class="small">${esc(s.helpMsg || "")}</span></div>` : ""}</td>
      <td class="small">${left}${s.extraMin ? ` (+${s.extraMin}')` : ""}</td>
      <td>${sync}</td>
      <td>${s.violations ? `<span class="pill ${s.violations >= 2 ? "bad" : "accent"}" title="${esc(vk)}">${s.violations}</span>` : "0"}</td>
      <td>${s.score10 == null && s.pending ? `<span class="pill grey" title="Trắc nghiệm: ${s.autoEarned ?? ""} điểm">Chờ chấm TL</span>` : ""}${s.score10 != null ? `<b>${s.score10}</b>${s.penaltyPct ? ` <span class="small muted">(−${s.penaltyPct}%)</span>` : ""}` : ""}</td>
      <td><div class="row" style="gap:4px">
        ${s.helpAt ? `<button class="btn small accent" data-a="helpDone" data-u="${s.uid}">Đã hỗ trợ</button>` : ""}
        ${s.status === "doing" ? `<button class="btn small ghost" data-a="extend" data-u="${s.uid}">+ giờ</button><button class="btn small ghost" data-a="pause" data-u="${s.uid}">Tạm dừng</button>` : ""}
        ${s.status === "paused" ? `<button class="btn small ghost" data-a="resume" data-u="${s.uid}">Tiếp tục</button>` : ""}
        ${running && !s.allowTransfer ? `<button class="btn small ghost" data-a="transfer" data-u="${s.uid}">Đổi máy</button>` : ""}
        ${running ? `<button class="btn small ghost" data-a="collect" data-u="${s.uid}">Thu bài</button><button class="btn small ghost" data-a="suspend" data-u="${s.uid}">Đình chỉ</button>` : ""}
        ${exam.identityPhoto ? `<button class="btn small ghost" data-a="photos" data-u="${s.uid}">Ảnh${s.photoAt ? "" : " (chưa có)"}</button>` : ""}
        <button class="btn small ghost" data-a="reset" data-u="${s.uid}">Cho thi lại</button></div></td></tr>`;
    }).join("") || `<tr><td colspan="8" class="muted">Chưa có thí sinh vào phòng.</td></tr>`;

    const helps = mine.filter(s => s.helpAt);
    const hb = el.querySelector("#helpBox");
    hb.hidden = !helps.length;
    hb.innerHTML = helps.length ? `<b>⚠ ${helps.length} thí sinh cần hỗ trợ:</b> ${helps.map(s => `${esc(s.name)} (${esc(roomName(s.roomId))}): ${esc(s.helpMsg || "")}`).join("; ")}` : "";

    const joined = new Set(sessions.map(s => s.uid));
    const fin = sessions.filter(s => ["submitted", "locked"].includes(s.status));
    const avg = fin.length ? (fin.reduce((a, s) => a + (s.score10 || 0), 0) / fin.length).toFixed(2) : "–";
    const count = st => sessions.filter(s => s.status === st).length;
    el.querySelector("#stats").innerHTML = `<div class="row" style="gap:28px">
      <div><div class="small muted">Dự kiến</div><b style="font-size:1.4rem">${expected.length}</b></div>
      <div><div class="small muted">Đã vào phòng</div><b style="font-size:1.4rem">${joined.size}</b></div>
      <div><div class="small muted">Đang làm</div><b style="font-size:1.4rem">${count("doing")}</b></div>
      <div><div class="small muted">Chờ / tạm dừng</div><b style="font-size:1.4rem">${count("waiting") + count("paused")}</b></div>
      <div><div class="small muted">Đã nộp</div><b style="font-size:1.4rem">${fin.length}</b></div>
      <div><div class="small muted">Điểm trung bình</div><b style="font-size:1.4rem">${avg}</b></div>
      <div class="small muted">Vắng: ${esc(expected.filter(u => !joined.has(u.uid)).map(u => u.name).slice(0, 12).join(", ")) || "không"}${expected.length - joined.size > 12 ? "…" : ""}</div></div>`;
  }

  el.querySelector("#list").onclick = async e => {
    const b = e.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a, uid = b.dataset.u, s = sessions.find(x => x.uid === uid) || {};
    if (a === "photos") {
      try {
        const r = await call("getExamPhotos", { examId, uid });
        const w = document.createElement("div");
        w.className = "exam-overlay";
        w.innerHTML = `<div class="card" style="max-width:760px"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Ảnh xác minh: ${esc(s.name)}</h3><button class="btn small ghost" data-close>Đóng</button></div>
          <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px">${r.photos.map(ph => `<figure style="margin:0"><img src="${ph.data}" width="180" alt="Ảnh lúc ${new Date(ph.at).toLocaleTimeString("vi-VN")}"><figcaption class="small muted">${ph.kind === "join" ? "Vào phòng" : "Định kỳ"} · ${new Date(ph.at).toLocaleTimeString("vi-VN")}</figcaption></figure>`).join("") || '<p class="muted">Chưa có ảnh.</p>'}</div></div>`;
        document.body.appendChild(w);
        w.onclick = e => { if (e.target === w || e.target.closest("[data-close]")) w.remove(); };
      } catch (e) { toast(e.message, 5000); }
      return;
    }
    if (a === "extend") {
      const m = prompt(`Cộng thêm bao nhiêu phút cho ${s.name}?`, "5");
      if (m === null) return;
      return act({ action: a, uid, minutes: Number(m) });
    }
    if (a === "suspend") {
      const reason = prompt(`Lý do đình chỉ bài thi của ${s.name}:`);
      if (!reason) return;
      return act({ action: a, uid, reason }, `Đình chỉ bài thi của ${s.name}? Bài thi không được chấm điểm.`);
    }
    const ask = { reset: "Xóa bài làm và cho thí sinh thi lại từ đầu?", collect: "Thu bài và chấm phần đã làm của thí sinh này?",
      transfer: `Cho ${s.name} đổi máy? Bài thi tạm dừng, giữ thời gian còn lại; học sinh đăng nhập máy mới và nhập lại mã phòng.` }[a];
    act({ action: a, uid }, ask);
  };

  // Theo dõi trực tiếp phiên thi và kì thi (phát đề, đổi trạng thái).
  // Kì thi công bố điểm sau: điểm đang giữ ở máy chủ (examResults), gộp vào bảng cho người coi, chấm thi.
  let raw = [], heldMap = {}, heldAt = 0;
  const merge = () => { sessions = raw.map(s => ({ ...s, ...(heldMap[s.uid] || {}) })); draw(); };
  const refreshHeld = async () => {
    if (exam.congBo !== "sau" || exam.status === "published" || Date.now() - heldAt < 20000) return;
    heldAt = Date.now();
    try { heldMap = (await call("examResults", { examId })).results || {}; merge(); } catch (e) { /* không có quyền xem điểm: bỏ qua */ }
  };
  const unsub1 = onSnapshot(query(collection(db, "examSessions"), where("examId", "==", examId), where("schoolId", "==", exam.schoolId)),
    snap => { raw = snap.docs.map(d => d.data()); merge(); if (raw.some(s => s.held && !heldMap[s.uid])) { heldAt = 0; refreshHeld(); } }, e => toast("Mất kết nối theo dõi: " + e.message, 5000));
  const unsub2 = onSnapshot(examRef, snap => { if (snap.exists()) { exam = { id: examId, ...snap.data() }; drawRooms(); } });
  const clock = setInterval(() => { if (location.hash.startsWith(`#/coi-thi/${examId}`)) { draw(); refreshHeld(); } else { clearInterval(clock); unsub1(); unsub2(); } }, 5000);

  let logs = [];
  async function loadLog() {
    el.querySelector("#logList").innerHTML = `<tr><td colspan="5" class="muted">Đang tải…</td></tr>`;
    try {
      logs = (await call("getExamLog", { examId })).logs || [];
      el.querySelector("#logList").innerHTML = logs.map(l => `<tr${l.ok === false ? ` style="color:var(--bad)"` : ""}>
        <td class="small">${new Date(l.at).toLocaleString("vi-VN")}</td><td class="small">${esc(l.name)}<div class="muted">${esc(l.className || l.role)}</div></td>
        <td class="small">${esc(LOG_LABEL[l.type] || l.type)}${l.data && l.data.action ? ": " + esc(ACT[l.data.action] || l.data.action) : ""}</td>
        <td class="small">${esc(logDetail(l))}</td><td class="small muted">${esc(l.ip || "")}</td></tr>`).join("") || `<tr><td colspan="5" class="muted">Chưa có sự kiện.</td></tr>`;
    } catch (e) { el.querySelector("#logList").innerHTML = `<tr><td colspan="5" class="error">${esc(e.message)}</td></tr>`; }
  }
  el.querySelector("#logBtn").onclick = () => { const c = el.querySelector("#logCard"); c.hidden = !c.hidden; if (!c.hidden) { loadLog(); c.scrollIntoView({ behavior: "smooth" }); } };
  el.querySelector("#logReload").onclick = loadLog;
  el.querySelector("#logCsv").onclick = () => downloadCSV(`nhat-ky-${exam.name}.csv`, [["Thời gian", "Người", "Tên đăng nhập", "Lớp/vai trò", "Sự kiện", "Kết quả", "Chi tiết", "IP", "Trình duyệt"],
    ...logs.map(l => [new Date(l.at).toLocaleString("vi-VN"), l.name, l.username, l.className || l.role, LOG_LABEL[l.type] || l.type, l.ok === false ? "bị từ chối" : "", logDetail(l), l.ip, l.ua])]);

  if (el.querySelector("#sebBtn")) el.querySelector("#sebBtn").onclick = async () => {
    const pw = prompt("Đặt mật khẩu thoát Safe Exam Browser (giám thị giữ, học sinh không biết):");
    if (!pw) return;
    const { sebConfig, sha256Hex } = await import("./seb.js");
    const text = sebConfig({ examName: exam.name, quitPasswordHash: await sha256Hex(pw) });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "application/seb" }));
    link.download = `dayhocso-${exam.name}.seb`.replace(/[\\/:*?"<>|]/g, "-");
    link.click();
    toast("Đã tải tệp .seb. Cài Safe Exam Browser trên máy thi (safeexambrowser.org), mở tệp này để vào trang thi.", 7000);
  };
  if (el.querySelector("#wordBtn")) el.querySelector("#wordBtn").onclick = async () => {
    const b = el.querySelector("#wordBtn"); b.disabled = true;
    try { const { openWordExport } = await import("./exam-word-dialog.js"); await openWordExport(exam); }
    catch (e) { toast("Không mở được chức năng xuất Word: " + e.message, 5000); }
    b.disabled = false;
  };
  if (el.querySelector("#arc")) el.querySelector("#arc").onclick = async () => {
    const b = el.querySelector("#arc"); b.disabled = true; b.textContent = "Đang xuất…";
    try { await exportArchive(exam); toast("Đã tải hồ sơ lưu trữ (.zip)."); }
    catch (e) { toast("Không xuất được: " + e.message, 6000); }
    b.disabled = false; b.textContent = "Xuất hồ sơ lưu trữ";
  };
  el.querySelector("#csv").onclick = () => downloadCSV(`ket-qua-${exam.name}.csv`, [["Họ tên", "Tên đăng nhập", "Lớp", "Phòng", "Mã đề", "Trạng thái", "Lý do kết thúc", "Vi phạm", "Trừ (%)", "Đổi máy", "Điểm"],
    ...expected.map(u => {
      const s = sessions.find(x => x.uid === u.uid);
      return [u.name, u.username, u.className, s ? roomName(s.roomId) : "", s ? s.maDe || "" : "", s ? (LABEL[s.status] || [0, s.status])[1] : "vắng", s ? REASON[s.endReason] || s.suspendReason || "" : "",
        s ? s.violations : "", s ? s.penaltyPct || 0 : "", s ? s.transfers || 0 : "", s && s.score10 != null ? s.score10 : ""];
    })]);
}

function logDetail(l) {
  const d = l.data || {};
  const parts = [];
  if (d.error) parts.push("Lỗi: " + d.error);
  if (d.kind) parts.push(d.kind === "fullscreen" ? "thoát toàn màn hình" : "chuyển tab/ứng dụng");
  if (d.count) parts.push("lần " + d.count);
  if (d.targetName) parts.push("thí sinh " + d.targetName);
  if (d.minutes) parts.push("+" + d.minutes + " phút");
  if (d.reason) parts.push("lý do: " + d.reason);
  if (d.message) parts.push(d.message);
  if (d.transferred) parts.push("đổi sang máy mới");
  if (d.late) parts.push("nộp muộn");
  if (d.key) parts.push(d.key);
  if (d.action && !["pause", "resume"].includes(d.action) && l.type === "exam.copy") parts.push(d.action);
  if (d.failed && d.failed.length) parts.push("không đạt: " + d.failed.join(", "));
  if (d.device && d.device.cores) parts.push(`${d.device.cores} nhân, ${d.device.screen || ""}`);
  if (d.refused) parts.push(d.refused);
  return parts.join(" · ");
}

// Hồ sơ lưu trữ một kì thi (.zip): hoso.json (đầy đủ, máy đọc được), các bảng CSV để xem, MA-BAM.txt để hậu kiểm.
async function exportArchive(exam) {
  const r = await call("exportExamArchive", { examId: exam.id });
  const a = JSON.parse(r.json);
  const JSZip = (await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm")).default;
  const zip = new JSZip();
  const csv = rows => "\ufeff" + rows.map(x => x.map(v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");
  const t = ms => ms ? new Date(ms).toLocaleString("vi-VN") : "";
  zip.file("hoso.json", r.json);
  const qs = a.papers.flatMap((p, v) => p.flatMap(part => part.items.map(q => [v + 1, part.label || part.dang, q.id, q.dang, q.chu_de || "", q.muc_do || "", q.de || "",
    (q.lua_chon || (q.y || []).map(y => y.nd)).join(" | "), q.dang === "true_false" ? (q.y || []).map(y => y.dung ? "Đ" : "S").join("") : q.dang === "mcq" ? "ABCD"[q.dap_an] : [].concat(q.dap_an).join("; ")])));
  zip.file("de-goc-va-dap-an.csv", csv([["Đề gốc", "Phần", "Mã câu", "Dạng", "Chủ đề", "Mức độ", "Đề bài", "Phương án / ý", "Đáp án"], ...qs]));
  zip.file("ket-qua.csv", csv([["Họ tên", "Tên đăng nhập", "Lớp", "Phòng", "Mã đề", "Đề gốc", "Trạng thái", "Lý do kết thúc", "Vi phạm", "Trừ (%)", "Đổi máy", "Cộng giờ (phút)", "Điểm chưa trừ", "Điểm", "Bắt đầu", "Nộp"],
    ...a.students.map(s => [s.name, s.username, s.className, s.roomId, s.maDe, s.variant, s.status, s.endReason || s.suspendReason, s.violations, s.penaltyPct, s.transfers, s.extraMin, s.rawScore10, s.score10, t(s.startedAt), t(s.submittedAt)])]));
  zip.file("bai-lam-tung-cau.csv", csv([["Họ tên", "Tên đăng nhập", "Mã đề", "Thứ tự trong đề", "Mã câu", "Trả lời (theo đề của học sinh)", "Trả lời (theo phương án gốc)", "Điểm câu", "Thời gian (giây)"],
    ...a.students.flatMap(s => { let k = 0; return s.order.flat().map(o => { k++; const d = (s.detail || []).find(x => x.id === o.id) || {};
      return [s.name, s.username, s.maDe, k, o.id, JSON.stringify(s.responses[o.id] ?? ""), JSON.stringify(s.responsesOriginal[o.id] ?? ""), d.earned ?? "", s.timing[o.id] || ""]; }); })]));
  zip.file("nhat-ky.csv", csv([["Thời gian", "Người", "Tên đăng nhập", "Sự kiện", "Kết quả", "Dữ liệu", "IP", "Trình duyệt"],
    ...a.logs.map(l => [t(l.at), l.name, l.username, l.type, l.ok === false ? "bị từ chối" : "", JSON.stringify(l.data || {}), l.ip, l.ua])]));
  zip.file("MA-BAM.txt", `Hồ sơ lưu trữ kì thi: ${a.exam.name}\nXuất lúc: ${a.createdAt} bởi ${a.createdBy.name}\n\nMã băm SHA-256 của tệp hoso.json:\n${r.hash}\n\n`
    + `Mã băm này được lưu trên hệ thống dayhocso.vn (bộ sưu tập archives). Để hậu kiểm, tính lại SHA-256 của hoso.json\n(ví dụ: certutil -hashfile hoso.json SHA256 trên Windows, sha256sum hoso.json trên Linux/macOS) và so với mã trên.\n`);
  const blob = await zip.generateAsync({ type: "blob" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `ho-so-${a.exam.name}-${a.createdAt.slice(0, 10)}.zip`.replace(/[\\/:*?"<>|]/g, "-");
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
}
