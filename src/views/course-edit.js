import {
  getCourse, saveCourse, removeCourse, newId, parseYouTube, fmtTime, parseTime,
  groupsAndSubjects, driveFolder, buildScormZip, downloadBlob, slug
} from "../courses.js";
import { esc, toast } from "../util.js";
import { go, guard } from "../app.js";

const LETTERS = "ABCDEFGH";

// Soạn khóa học (chỉ Quản trị hệ thống): thông tin khóa, danh sách bài, video YouTube và câu hỏi giữa video.
export async function render(el, ctx, courseId) {
  const isNew = courseId === "moi";
  const groups = await groupsAndSubjects();
  let course;
  if (isNew) {
    course = { id: newId("kh"), title: "", description: "", group: "on-tap", subjectId: "", subjectName: "", status: "draft", lessons: [] };
  } else {
    course = await getCourse(courseId).catch(() => null);
    if (!course) { el.innerHTML = `<div class="card">Không tìm thấy khóa học.</div>`; return; }
    course.lessons = course.lessons || [];
  }
  let created = !isNew;
  let sel = course.lessons[0]?.id || null;
  let dirty = false;
  const markDirty = () => {
    dirty = true;
    guard.message = "Khóa học có thay đổi chưa lưu. Rời trang?";
    const b = el.querySelector("#saveBtn"); if (b) b.textContent = "Lưu thay đổi •";
  };
  const lesson = () => course.lessons.find(l => l.id === sel);

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs"><a href="#/khoa-hoc">Khóa học video</a> / Soạn khóa học</div>
      <h1 id="hTitle"></h1></div>
      <div class="row">
        <button class="btn ghost small" id="zipBtn" title="Gói SCORM 1.2 cả khóa, nhập được vào Moodle">Tải gói SCORM</button>
        <a class="btn ghost small" id="viewBtn" href="#/khoa-hoc/${course.id}">Xem như học sinh</a>
        <button class="btn" id="saveBtn">Lưu khóa học</button>
      </div></div>

    <div class="card" style="margin-bottom:16px">
      <div class="grid two">
        <div class="field"><label>Tên khóa học *</label><input id="cTitle" maxlength="160" placeholder="Ví dụ: Ôn tập Hàm số – Toán 12"></div>
        <div class="row" style="align-items:flex-end">
          <div class="field grow"><label>Nhóm</label><select id="cGroup">${groups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></div>
          <div class="field grow"><label>Môn</label><select id="cSubject"></select></div>
          <div class="field"><label>Trạng thái</label><select id="cStatus"><option value="draft">Bản nháp</option><option value="published">Xuất bản</option></select></div>
        </div>
      </div>
      <div class="field" style="margin:0"><label>Giới thiệu</label><textarea id="cDesc" rows="2" placeholder="Mục tiêu, đối tượng, cách học…"></textarea></div>
      <p class="small muted" id="driveLine" style="margin:8px 0 0"></p>
    </div>

    <div class="ce-grid">
      <aside class="card ce-lessons">
        <div class="row" style="justify-content:space-between"><h3 style="margin:0">Bài giảng</h3>
          <button class="btn small accent" id="addLesson">+ Thêm bài</button></div>
        <div id="lessonList"></div>
      </aside>
      <section class="card" id="lessonPane"></section>
    </div>
    <div class="row" style="justify-content:space-between;margin-top:20px">
      ${created ? `<button class="btn ghost small danger" id="delCourse">Xóa khóa học</button>` : "<span></span>"}
      <span class="small muted">Mốc câu hỏi tính theo giây của video; học sinh phải trả lời đúng mới xem tiếp và không tua vượt được.</span>
    </div>`;

  // ---------- thông tin khóa ----------
  const $ = s => el.querySelector(s);
  const fillSubjects = () => {
    const g = groups.find(x => x.id === $("#cGroup").value) || groups[0];
    $("#cSubject").innerHTML = `<option value="">– Chọn môn –</option>` + g.subjects.map(s => `<option value="${s.id}" ${s.id === course.subjectId ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  };
  const showDrive = async () => {
    const f = course.subjectId ? await driveFolder(course.group, course.subjectId) : null;
    $("#driveLine").innerHTML = f ? `Thư mục nội dung trên Drive: <a href="${f.url}" target="_blank" rel="noopener">${esc(f.name)} / ${esc((groups.find(g => g.id === course.group) || {}).name || "")}</a> — lưu video gốc, kịch bản, gói SCORM xuất ra tại đây.` : "";
  };
  const headTitle = () => { $("#hTitle").textContent = course.title || (isNew ? "Khóa học mới" : "Khóa học"); };
  $("#cTitle").value = course.title;
  $("#cDesc").value = course.description || "";
  $("#cGroup").value = course.group || "on-tap";
  $("#cStatus").value = course.status || "draft";
  fillSubjects(); showDrive(); headTitle();
  $("#cTitle").oninput = e => { course.title = e.target.value; headTitle(); markDirty(); };
  $("#cDesc").oninput = e => { course.description = e.target.value; markDirty(); };
  $("#cStatus").onchange = e => { course.status = e.target.value; markDirty(); };
  $("#cGroup").onchange = e => { course.group = e.target.value; course.subjectId = ""; course.subjectName = ""; fillSubjects(); showDrive(); markDirty(); };
  $("#cSubject").onchange = e => {
    course.subjectId = e.target.value;
    course.subjectName = e.target.value ? e.target.selectedOptions[0].textContent : "";
    showDrive(); markDirty();
  };

  // ---------- danh sách bài ----------
  function drawList() {
    const box = $("#lessonList");
    if (!course.lessons.length) { box.innerHTML = `<p class="small muted" style="margin-top:12px">Chưa có bài. Bấm “Thêm bài” rồi dán link YouTube.</p>`; return; }
    box.innerHTML = course.lessons.map((l, i) => `
      <div class="ce-item ${l.id === sel ? "active" : ""}" data-id="${l.id}">
        <button class="ce-pick" data-id="${l.id}"><span class="n">${i + 1}</span>
          <span class="t">${esc(l.title || "(chưa đặt tên)")}<small>${(l.questions || []).length} câu hỏi${l.duration ? " · " + fmtTime(l.duration) : ""}${l.youtube ? "" : " · chưa có video"}</small></span></button>
        <span class="ce-tools">
          <button title="Lên" data-mv="-1" data-id="${l.id}" ${i ? "" : "disabled"}>↑</button>
          <button title="Xuống" data-mv="1" data-id="${l.id}" ${i < course.lessons.length - 1 ? "" : "disabled"}>↓</button>
        </span>
      </div>`).join("");
    box.querySelectorAll(".ce-pick").forEach(b => b.onclick = () => { sel = b.dataset.id; drawList(); drawLesson(); });
    box.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => {
      const i = course.lessons.findIndex(l => l.id === b.dataset.id), j = i + Number(b.dataset.mv);
      [course.lessons[i], course.lessons[j]] = [course.lessons[j], course.lessons[i]];
      markDirty(); drawList();
    });
  }
  $("#addLesson").onclick = () => {
    const l = { id: newId("b"), title: `Bài ${course.lessons.length + 1}`, youtube: "", duration: 0, minWatch: 90, questions: [] };
    course.lessons.push(l); sel = l.id; markDirty(); drawList(); drawLesson();
    setTimeout(() => $("#lYt")?.focus(), 50);
  };

  // ---------- trình phát YouTube xem trước ----------
  let yt = null, tick = null;
  const curTime = () => (yt && yt.getCurrentTime ? yt.getCurrentTime() : 0);
  function mountPlayer(l) {
    if (yt) { try { yt.destroy(); } catch (e) { /* bỏ qua */ } yt = null; }
    const host = $("#ytHost");
    if (!host) return;
    if (!l.youtube) { host.innerHTML = `<div class="ce-empty">Dán link YouTube ở trên để xem trước video và chèn câu hỏi.</div>`; return; }
    host.innerHTML = `<div id="ytEdit"></div>`;
    loadYT().then(() => {
      if (!$("#ytEdit")) return;
      yt = new window.YT.Player("ytEdit", {
        videoId: l.youtube,
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: () => {
            const d = Math.round(yt.getDuration() || 0);
            if (d && d !== l.duration) { l.duration = d; markDirty(); drawList(); drawQuestions(); }
          },
          onError: () => { host.insertAdjacentHTML("beforeend", `<div class="ce-empty bad">Không phát được video này (riêng tư, đã xóa hoặc chặn nhúng). Học sinh cũng sẽ không xem được.</div>`); }
        }
      });
    }).catch(() => { host.innerHTML = `<div class="ce-empty bad">Không tải được trình phát YouTube.</div>`; });
  }
  clearInterval(tick);
  tick = setInterval(() => {
    const t = $("#tNow");
    if (!t) return;
    t.textContent = fmtTime(curTime());
  }, 400);
  window.addEventListener("hashchange", function stop() { clearInterval(tick); window.removeEventListener("hashchange", stop); }, { once: true });

  // ---------- soạn một bài ----------
  function drawLesson() {
    const pane = $("#lessonPane");
    const l = lesson();
    if (!l) { pane.innerHTML = `<p class="muted">Chọn hoặc thêm một bài giảng để soạn.</p>`; return; }
    pane.innerHTML = `
      <div class="grid two">
        <div class="field"><label>Tên bài giảng *</label><input id="lTitle" maxlength="160"></div>
        <div class="field"><label>Link video YouTube *</label>
          <div class="row" style="flex-wrap:nowrap"><input id="lYt" placeholder="https://www.youtube.com/watch?v=…  hoặc  https://youtu.be/…"><button class="btn small" id="lLoad">Nạp</button></div></div>
      </div>
      <div class="ce-video"><div id="ytHost"></div></div>
      <div class="row ce-bar">
        <span>Vị trí: <b id="tNow">00:00</b>${l.duration ? ` / ${fmtTime(l.duration)}` : ""}</span>
        <button class="btn accent small" id="addQ" ${l.youtube ? "" : "disabled"}>+ Chèn câu hỏi tại vị trí này</button>
        <label class="row small" style="gap:6px;margin:0;font-weight:500">Hoàn thành khi xem ≥ <input id="lMin" type="number" min="10" max="100" step="5" style="width:70px"> %</label>
        <span class="grow"></span>
        <button class="btn ghost small danger" id="delLesson">Xóa bài</button>
      </div>
      <h3 style="margin:18px 0 8px">Câu hỏi giữa video <span class="small muted" id="qCount"></span></h3>
      <div id="qList"></div>`;
    $("#lTitle").value = l.title || "";
    $("#lYt").value = l.youtube ? `https://youtu.be/${l.youtube}` : "";
    $("#lMin").value = l.minWatch || 90;
    $("#lTitle").oninput = e => { l.title = e.target.value; markDirty(); drawList(); };
    $("#lMin").onchange = e => { l.minWatch = Math.min(100, Math.max(10, Number(e.target.value) || 90)); e.target.value = l.minWatch; markDirty(); };
    const loadVideo = () => {
      const id = parseYouTube($("#lYt").value);
      if (!id) { toast("Link YouTube chưa đúng. Ví dụ: https://youtu.be/abcdefghijk"); return; }
      if (id !== l.youtube) { l.youtube = id; l.duration = 0; markDirty(); drawList(); }
      $("#addQ").disabled = false;
      mountPlayer(l);
    };
    $("#lLoad").onclick = loadVideo;
    $("#lYt").onkeydown = e => { if (e.key === "Enter") loadVideo(); };
    $("#lYt").onpaste = () => setTimeout(loadVideo, 0);
    $("#addQ").onclick = () => {
      if (yt && yt.pauseVideo) yt.pauseVideo();
      const at = Math.floor(curTime());
      const q = { id: newId("q"), at, text: "", options: ["", "", "", ""], answer: 0, explain: "" };
      l.questions = l.questions || [];
      l.questions.push(q);
      markDirty(); drawList(); drawQuestions(q.id);
    };
    $("#delLesson").onclick = () => {
      if (!confirm(`Xóa bài “${l.title}” cùng ${(l.questions || []).length} câu hỏi?`)) return;
      course.lessons = course.lessons.filter(x => x !== l);
      sel = course.lessons[0]?.id || null;
      markDirty(); drawList(); drawLesson();
    };
    mountPlayer(l);
    drawQuestions();
  }

  function drawQuestions(focusId) {
    const l = lesson();
    const box = $("#qList");
    if (!l || !box) return;
    l.questions = (l.questions || []).sort((a, b) => a.at - b.at);
    $("#qCount").textContent = l.questions.length ? `(${l.questions.length})` : "";
    if (!l.questions.length) {
      box.innerHTML = `<p class="small muted">Phát video, dừng ở chỗ cần hỏi rồi bấm “Chèn câu hỏi tại vị trí này”.</p>`;
      return;
    }
    box.innerHTML = l.questions.map((q, i) => `
      <div class="q ce-q" data-q="${q.id}">
        <div class="row" style="justify-content:space-between">
          <div class="row" style="gap:8px"><span class="pill accent">Câu ${i + 1}</span>
            <label class="small" style="margin:0">Mốc</label><input class="qAt" value="${fmtTime(q.at)}" style="width:86px" title="phút:giây">
            <button class="btn ghost small qNow" title="Đặt mốc bằng vị trí đang phát">⟲ Vị trí hiện tại</button>
            <button class="btn ghost small qSeek" title="Tua video đến trước mốc 3 giây">▶ Xem</button>
            ${l.duration && q.at > l.duration ? `<span class="pill bad">Quá độ dài video</span>` : ""}</div>
          <button class="btn ghost small danger qDel">Xóa</button>
        </div>
        <div class="field" style="margin:10px 0 8px"><textarea class="qText" rows="2" placeholder="Nội dung câu hỏi (công thức viết trong $...$)">${esc(q.text)}</textarea></div>
        <div class="ce-opts">${q.options.map((o, k) => `
          <label class="ce-opt ${Number(q.answer) === k ? "right" : ""}">
            <input type="radio" name="ans-${q.id}" value="${k}" ${Number(q.answer) === k ? "checked" : ""} title="Đáp án đúng">
            <b>${LETTERS[k]}.</b><input class="qOpt" data-k="${k}" value="${esc(o)}" placeholder="Phương án ${LETTERS[k]}">
            ${q.options.length > 2 ? `<button class="qOptDel" data-k="${k}" title="Bỏ phương án">✕</button>` : ""}
          </label>`).join("")}
        </div>
        <div class="row" style="margin:6px 0 8px">${q.options.length < 6 ? `<button class="btn ghost small qOptAdd">+ Phương án</button>` : ""}<span class="small muted">Chọn nút tròn ở phương án đúng.</span></div>
        <input class="qExp" value="${esc(q.explain || "")}" placeholder="Giải thích hiện sau khi trả lời đúng (không bắt buộc)">
      </div>`).join("");

    box.querySelectorAll(".ce-q").forEach(card => {
      const q = l.questions.find(x => x.id === card.dataset.q);
      const at = card.querySelector(".qAt");
      at.onchange = () => {
        const t = parseTime(at.value);
        if (isNaN(t)) { toast("Mốc thời gian dạng phút:giây, ví dụ 02:15"); at.value = fmtTime(q.at); return; }
        q.at = Math.round(t); markDirty(); drawQuestions(q.id);
      };
      card.querySelector(".qNow").onclick = () => { q.at = Math.floor(curTime()); markDirty(); drawQuestions(q.id); };
      card.querySelector(".qSeek").onclick = () => { if (yt && yt.seekTo) { yt.seekTo(Math.max(0, q.at - 3), true); yt.playVideo(); } };
      card.querySelector(".qDel").onclick = () => {
        if (!confirm(`Xóa câu ${l.questions.indexOf(q) + 1}?`)) return;
        l.questions = l.questions.filter(x => x !== q); markDirty(); drawList(); drawQuestions();
      };
      card.querySelector(".qText").oninput = e => { q.text = e.target.value; markDirty(); };
      card.querySelector(".qExp").oninput = e => { q.explain = e.target.value; markDirty(); };
      card.querySelectorAll(".qOpt").forEach(inp => inp.oninput = () => { q.options[Number(inp.dataset.k)] = inp.value; markDirty(); });
      card.querySelectorAll(`input[type=radio]`).forEach(r => r.onchange = () => {
        q.answer = Number(r.value); markDirty();
        card.querySelectorAll(".ce-opt").forEach((lb, k) => lb.classList.toggle("right", k === q.answer));
      });
      card.querySelectorAll(".qOptDel").forEach(b => b.onclick = e => {
        e.preventDefault();
        const k = Number(b.dataset.k);
        q.options.splice(k, 1);
        if (q.answer === k) q.answer = 0; else if (q.answer > k) q.answer--;
        markDirty(); drawQuestions(q.id);
      });
      const add = card.querySelector(".qOptAdd");
      if (add) add.onclick = () => { q.options.push(""); markDirty(); drawQuestions(q.id); };
    });
    if (focusId) {
      const c = box.querySelector(`[data-q="${focusId}"]`);
      if (c) { c.scrollIntoView({ block: "nearest", behavior: "smooth" }); const t = c.querySelector(".qText"); if (t && !t.value) t.focus(); }
    }
  }

  // ---------- kiểm tra, lưu ----------
  function problems() {
    const out = [];
    if (!course.title.trim()) out.push("Chưa nhập tên khóa học.");
    if (!course.subjectId) out.push("Chưa chọn môn.");
    if (course.status === "published" && !course.lessons.length) out.push("Khóa học xuất bản cần ít nhất 1 bài giảng.");
    course.lessons.forEach((l, i) => {
      const n = `Bài ${i + 1}`;
      if (!String(l.title || "").trim()) out.push(`${n}: chưa có tên.`);
      if (!l.youtube) out.push(`${n}: chưa có video YouTube.`);
      (l.questions || []).forEach((q, j) => {
        const m = `${n}, câu ${j + 1} (${fmtTime(q.at)})`;
        if (!String(q.text || "").trim()) out.push(`${m}: chưa có nội dung câu hỏi.`);
        if (q.options.filter(o => String(o).trim()).length < 2) out.push(`${m}: cần ít nhất 2 phương án.`);
        else if (q.options.some(o => !String(o).trim())) out.push(`${m}: có phương án để trống (xóa hoặc điền).`);
        if (!String(q.options[q.answer] || "").trim()) out.push(`${m}: phương án đúng đang trống.`);
        if (l.duration && q.at > l.duration) out.push(`${m}: mốc vượt quá độ dài video.`);
      });
    });
    return out;
  }

  $("#saveBtn").onclick = async () => {
    const errs = problems();
    if (errs.length) {
      alert("Chưa lưu được, cần sửa:\n\n• " + errs.slice(0, 12).join("\n• ") + (errs.length > 12 ? `\n… và ${errs.length - 12} lỗi khác` : ""));
      return;
    }
    const btn = $("#saveBtn");
    btn.disabled = true; btn.textContent = "Đang lưu…";
    try {
      const data = {
        title: course.title.trim(), description: (course.description || "").trim(),
        group: course.group, subjectId: course.subjectId, subjectName: course.subjectName, status: course.status,
        lessons: course.lessons.map(l => ({
          id: l.id, title: l.title.trim(), youtube: l.youtube, duration: l.duration || 0, minWatch: l.minWatch || 90,
          questions: (l.questions || []).map(q => ({ id: q.id, at: q.at, text: q.text.trim(), options: q.options.map(o => String(o).trim()), answer: Number(q.answer), explain: (q.explain || "").trim() }))
        }))
      };
      await saveCourse(course.id, data, ctx.user.uid, !created);
      dirty = false; guard.message = null;
      toast(course.status === "published" ? "Đã lưu và xuất bản khóa học." : "Đã lưu bản nháp.");
      if (!created) { created = true; go("/quan-tri/khoa-hoc/" + course.id); return; }
      btn.textContent = "Lưu khóa học";
    } catch (e) {
      console.error(e);
      toast("Không lưu được: " + e.message, 5000);
      btn.textContent = dirty ? "Lưu thay đổi •" : "Lưu khóa học";
    } finally { btn.disabled = false; }
  };

  $("#zipBtn").onclick = async () => {
    const errs = problems().filter(x => !x.startsWith("Khóa học xuất bản"));
    if (!course.lessons.length) { toast("Khóa học chưa có bài giảng."); return; }
    if (errs.length) { alert("Gói SCORM cần nội dung đầy đủ:\n\n• " + errs.slice(0, 10).join("\n• ")); return; }
    const b = $("#zipBtn"); b.disabled = true; b.textContent = "Đang đóng gói…";
    try {
      const blob = await buildScormZip(course, course.lessons);
      downloadBlob(blob, `scorm-${slug(course.title)}.zip`);
      const f = await driveFolder(course.group, course.subjectId);
      toast(f ? `Đã tải gói SCORM. Có thể lưu vào thư mục ${f.name} trên Drive.` : "Đã tải gói SCORM 1.2.", 4500);
    } catch (e) { toast(e.message, 5000); }
    finally { b.disabled = false; b.textContent = "Tải gói SCORM"; }
  };

  $("#viewBtn").onclick = e => {
    if (!created) { e.preventDefault(); toast("Lưu khóa học trước khi xem như học sinh."); }
  };

  const del = $("#delCourse");
  if (del) del.onclick = async () => {
    if (prompt(`Xóa hẳn khóa học “${course.title}”? Tiến độ học sinh đã ghi vẫn giữ trong báo cáo.\nGõ XOA để xác nhận.`) !== "XOA") return;
    try { await removeCourse(course.id); guard.message = null; toast("Đã xóa khóa học."); go("/khoa-hoc"); }
    catch (e) { toast("Không xóa được: " + e.message); }
  };

  drawList();
  drawLesson();
}

// Nạp YouTube IFrame API một lần cho trang.
let ytPromise;
function loadYT() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  ytPromise = ytPromise || new Promise((ok, fail) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev && prev(); ok(); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { ytPromise = null; fail(new Error("yt")); };
    document.head.appendChild(s);
  });
  return ytPromise;
}
