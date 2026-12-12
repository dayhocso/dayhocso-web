import { getCatalog } from "../core/data.js";
import {
  LESSON_TYPES, AUTHORABLE, getDbLesson, saveLesson, removeLesson, listDbTopics, newId, parseYouTube, embedUrl,
  fmtTime, parseTime, driveFolder, buildScormZip, downloadBlob, slug
} from "../on-luyen/lessons.js";
import { esc, toast } from "../core/util.js";
import { getAllCourses, getCourseGroups } from "../on-luyen/courses.js";
import { go, guard, hashParams } from "../app.js";

const LETTERS = "ABCDEFGH";

// Soạn một bài học (chỉ Quản trị hệ thống). Bài gắn vào nhóm → môn → chuyên đề của mục Ôn luyện.
// Định dạng: Video SCORM (YouTube + câu hỏi giữa video) hoặc Tài liệu (Drive, Docs, PDF).
export async function render(el, ctx, lessonId) {
  const isNew = lessonId === "moi";
  const catalog = await getCatalog();
  // Nhóm chọn được: các nhóm môn có sẵn (THPT · Ôn tập, Lớp 10…) và các nhóm có khóa học thêm trên web.
  const [allCourses, courseGroups] = await Promise.all([getAllCourses(), getCourseGroups()]);
  const extra = courseGroups.map(g => ({
    id: g.id, name: g.name,
    subjects: allCourses.filter(c => !c.builtin && c.groupId === g.id).map(c => ({ id: c.id, name: c.name + (c.section ? " – " + c.section : ""), topics: [] }))
  })).filter(g => g.subjects.length);
  const cat = { groups: [...catalog.groups.map(g => ({ ...g, name: "THPT · " + g.name })), ...extra] };
  const subjects = cat.groups.flatMap(g => g.subjects.map(s => ({ ...s, group: g })));
  let L;
  if (isNew) {
    const hp = hashParams();
    const type = AUTHORABLE.includes(hp.get("loai")) ? hp.get("loai") : "video";
    const subj = subjects.find(s => s.id === hp.get("mon"));
    L = {
      id: newId("b"), type, title: "", status: "draft", order: Date.now(),
      group: subj?.group.id || "on-tap", subjectId: subj?.id || "", topicId: hp.get("chu_de") || "",
      youtube: "", duration: 0, minWatch: 90, questions: [], url: "", minutes: 0
    };
  } else {
    L = await getDbLesson(lessonId).catch(() => null);
    if (!L) { el.innerHTML = `<div class="card">Không tìm thấy bài học.</div>`; return; }
    L.questions = L.questions || [];
  }
  let created = !isNew;
  const subjOf = () => subjects.find(s => s.id === L.subjectId);
  const markDirty = () => {
    guard.message = "Bài học có thay đổi chưa lưu. Rời trang?";
    const b = el.querySelector("#saveBtn"); if (b) b.textContent = "Lưu thay đổi •";
  };
  const back = () => L.subjectId ? `#/hoc/${L.subjectId}` : "#/hoc";

  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs" id="crumbs"></div><h1 id="hTitle"></h1></div>
      <div class="row">
        <button class="btn ghost small hidden" id="zipBtn" title="Gói SCORM 1.2 của bài, nhập được vào Moodle">Tải gói SCORM</button>
        <a class="btn ghost small" id="viewBtn" href="#/bai/${L.id}">Xem như học sinh</a>
        <button class="btn" id="saveBtn">Lưu bài học</button>
      </div></div>

    <div class="card" style="margin-bottom:16px">
      <div class="field"><label>Định dạng bài học</label>
        <div class="fmt-pick">${AUTHORABLE.map(t => `<label class="fmt-opt"><input type="radio" name="ltype" value="${t}" ${L.type === t ? "checked" : ""} ${created ? "disabled" : ""}>
          <b>${LESSON_TYPES[t].icon} ${LESSON_TYPES[t].label}</b><span class="small muted">${LESSON_TYPES[t].hint}</span></label>`).join("")}</div></div>
      <div class="grid two">
        <div class="field"><label>Tên bài học *</label><input id="lTitle" maxlength="160" placeholder="Ví dụ: Tính đơn điệu của hàm số"></div>
        <div class="row" style="align-items:flex-end">
          <div class="field grow"><label>Nhóm</label><select id="lGroup">${cat.groups.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select></div>
          <div class="field grow"><label>Môn *</label><select id="lSubject"></select></div>
        </div>
        <div class="field"><label>Chuyên đề *</label><select id="lTopic"></select></div>
        <div class="field"><label>Trạng thái</label><select id="lStatus"><option value="draft">Bản nháp (chỉ Quản trị thấy)</option><option value="published">Xuất bản cho học sinh</option></select></div>
      </div>
      <p class="small muted" id="driveLine" style="margin:0"></p>
    </div>
    <section class="card" id="body"></section>
    <div class="row" style="justify-content:space-between;margin-top:20px">
      ${created ? `<button class="btn ghost small danger" id="delLesson">Xóa bài học</button>` : "<span></span>"}
      <a class="small" id="backLink" href="${back()}">← Về trang môn</a>
    </div>`;
  const $ = s => el.querySelector(s);

  // ---------- vị trí bài trong mục Ôn luyện ----------
  async function fillTopics() {
    const s = subjOf();
    const dbT = s ? await listDbTopics(s.id).catch(() => []) : [];
    const all = s ? [...s.topics.map(t => ({ id: t.id, name: t.name })), ...dbT.map(t => ({ id: t.id, name: t.name }))] : [];
    if (L.topicId && !all.some(t => t.id === L.topicId)) L.topicId = "";
    $("#lTopic").innerHTML = `<option value="">${s ? (all.length ? "– Chọn chuyên đề –" : "Môn chưa có chuyên đề: thêm ở trang môn") : "Chọn môn trước"}</option>` +
      all.map(t => `<option value="${t.id}" ${t.id === L.topicId ? "selected" : ""}>${esc(t.name)}</option>`).join("");
  }
  function fillSubjects() {
    const g = cat.groups.find(x => x.id === $("#lGroup").value) || cat.groups[0];
    $("#lSubject").innerHTML = `<option value="">– Chọn môn –</option>` + g.subjects.map(s => `<option value="${s.id}" ${s.id === L.subjectId ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  }
  async function showDrive() {
    const f = L.subjectId ? await driveFolder(L.group, L.subjectId) : null;
    $("#driveLine").innerHTML = f ? `Thư mục nội dung trên Drive: <a href="${f.url}" target="_blank" rel="noopener">${esc(f.name)} / ${esc((cat.groups.find(g => g.id === L.group) || {}).name || "")}</a> — lưu tài liệu, video gốc, kịch bản, gói SCORM tại đây.` : "";
  }
  function head() {
    const s = subjOf();
    $("#hTitle").textContent = L.title || (created ? "Bài học" : "Bài học mới");
    $("#crumbs").innerHTML = s ? `<a href="#/hoc?nhom=${s.group.id}">${esc(s.group.name)}</a> / <a href="#/hoc/${s.id}">${esc(s.name)}</a> / Soạn bài học` : `<a href="#/hoc">Ôn luyện</a> / Soạn bài học`;
    $("#backLink").href = back();
    $("#zipBtn").classList.toggle("hidden", L.type !== "video");
  }
  $("#lTitle").value = L.title;
  $("#lGroup").value = L.group;
  $("#lStatus").value = L.status;
  fillSubjects(); await fillTopics(); showDrive(); head();
  $("#lTitle").oninput = e => { L.title = e.target.value; head(); markDirty(); };
  $("#lStatus").onchange = e => { L.status = e.target.value; markDirty(); };
  $("#lGroup").onchange = async e => { L.group = e.target.value; L.subjectId = ""; L.topicId = ""; fillSubjects(); await fillTopics(); showDrive(); head(); markDirty(); };
  $("#lSubject").onchange = async e => { L.subjectId = e.target.value; L.topicId = ""; await fillTopics(); showDrive(); head(); markDirty(); };
  $("#lTopic").onchange = e => { L.topicId = e.target.value; markDirty(); };
  el.querySelectorAll("input[name=ltype]").forEach(r => r.onchange = () => { L.type = r.value; head(); drawBody(); markDirty(); });

  // ---------- nội dung theo định dạng ----------
  let yt = null;
  const curTime = () => (yt && yt.getCurrentTime ? yt.getCurrentTime() : 0);
  const tick = setInterval(() => { const t = $("#tNow"); if (t) t.textContent = fmtTime(curTime()); }, 400);
  window.addEventListener("hashchange", () => { clearInterval(tick); if (yt) try { yt.destroy(); } catch (e) { /* bỏ qua */ } }, { once: true });

  function drawBody() {
    if (yt) { try { yt.destroy(); } catch (e) { /* bỏ qua */ } yt = null; }
    if (L.type === "doc") return drawDoc();
    drawVideo();
  }

  function drawDoc() {
    $("#body").innerHTML = `
      <div class="grid two">
        <div class="field"><label>Đường dẫn tài liệu *</label>
          <input id="dUrl" placeholder="Link chia sẻ Google Drive, Google Docs/Slides, hoặc link PDF (https://…)"></div>
        <div class="field"><label>Thời lượng dự kiến (phút)</label><input id="dMin" type="number" min="0" max="300" style="max-width:140px"></div>
      </div>
      <p class="small muted" style="margin-top:0">Tệp trên Drive cần chia sẻ “Bất kỳ ai có đường liên kết đều xem được” để học sinh mở được. Học sinh bấm “Đã học xong” để hoàn thành bài.</p>
      <div class="doc-prev" id="dPrev"></div>`;
    $("#dUrl").value = L.url || "";
    $("#dMin").value = L.minutes || "";
    const prev = () => {
      const u = embedUrl(L.url);
      $("#dPrev").innerHTML = u ? `<iframe src="${esc(u)}" title="Xem trước tài liệu" allow="fullscreen"></iframe>` : `<div class="ce-empty">Dán đường dẫn tài liệu để xem trước.</div>`;
    };
    $("#dUrl").onchange = e => { L.url = e.target.value.trim(); prev(); markDirty(); };
    $("#dMin").oninput = e => { L.minutes = Math.max(0, Number(e.target.value) || 0); markDirty(); };
    prev();
  }

  function drawVideo() {
    $("#body").innerHTML = `
      <div class="field"><label>Link video YouTube *</label>
        <div class="row" style="flex-wrap:nowrap"><input id="lYt" placeholder="https://www.youtube.com/watch?v=…  hoặc  https://youtu.be/…"><button class="btn small" id="lLoad">Nạp</button></div></div>
      <div class="ce-video"><div id="ytHost"></div></div>
      <div class="row ce-bar">
        <span>Vị trí: <b id="tNow">00:00</b><span id="tDur"></span></span>
        <button class="btn accent small" id="addQ" ${L.youtube ? "" : "disabled"}>+ Chèn câu hỏi tại vị trí này</button>
        <label class="row small" style="gap:6px;margin:0;font-weight:500">Hoàn thành khi xem ≥ <input id="lMin" type="number" min="10" max="100" step="5" style="width:70px"> %</label>
      </div>
      <h3 style="margin:18px 0 8px">Câu hỏi giữa video <span class="small muted" id="qCount"></span></h3>
      <div id="qList"></div>
      <p class="small muted">Học sinh phải trả lời đúng mới xem tiếp, không tua vượt được phần chưa xem; điểm là tỉ lệ câu đúng ngay lần đầu.</p>`;
    $("#lYt").value = L.youtube ? `https://youtu.be/${L.youtube}` : "";
    $("#lMin").value = L.minWatch || 90;
    $("#lMin").onchange = e => { L.minWatch = Math.min(100, Math.max(10, Number(e.target.value) || 90)); e.target.value = L.minWatch; markDirty(); };
    const loadVideo = () => {
      const id = parseYouTube($("#lYt").value);
      if (!id) { toast("Link YouTube chưa đúng. Ví dụ: https://youtu.be/abcdefghijk"); return; }
      if (id !== L.youtube) { L.youtube = id; L.duration = 0; markDirty(); }
      $("#addQ").disabled = false;
      mountPlayer();
    };
    $("#lLoad").onclick = loadVideo;
    $("#lYt").onkeydown = e => { if (e.key === "Enter") loadVideo(); };
    $("#lYt").onpaste = () => setTimeout(loadVideo, 0);
    $("#addQ").onclick = () => {
      if (yt && yt.pauseVideo) yt.pauseVideo();
      const q = { id: newId("q"), at: Math.floor(curTime()), text: "", options: ["", "", "", ""], answer: 0, explain: "" };
      L.questions.push(q);
      markDirty(); drawQuestions(q.id);
    };
    mountPlayer();
    drawQuestions();
  }

  function showDur() { const d = $("#tDur"); if (d) d.textContent = L.duration ? ` / ${fmtTime(L.duration)}` : ""; }
  function mountPlayer() {
    if (yt) { try { yt.destroy(); } catch (e) { /* bỏ qua */ } yt = null; }
    const host = $("#ytHost");
    if (!host) return;
    showDur();
    if (!L.youtube) { host.innerHTML = `<div class="ce-empty">Dán link YouTube ở trên để xem trước video và chèn câu hỏi.</div>`; return; }
    host.innerHTML = `<div id="ytEdit"></div>`;
    loadYT().then(() => {
      if (!$("#ytEdit")) return;
      yt = new window.YT.Player("ytEdit", {
        videoId: L.youtube,
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: () => {
            const d = Math.round(yt.getDuration() || 0);
            if (d && d !== L.duration) { L.duration = d; markDirty(); drawQuestions(); }
            showDur();
          },
          onError: () => { host.insertAdjacentHTML("beforeend", `<div class="ce-empty bad">Không phát được video này (riêng tư, đã xóa hoặc chặn nhúng). Học sinh cũng sẽ không xem được.</div>`); }
        }
      });
    }).catch(() => { host.innerHTML = `<div class="ce-empty bad">Không tải được trình phát YouTube.</div>`; });
  }

  function drawQuestions(focusId) {
    const box = $("#qList");
    if (!box) return;
    L.questions.sort((a, b) => a.at - b.at);
    $("#qCount").textContent = L.questions.length ? `(${L.questions.length})` : "";
    if (!L.questions.length) {
      box.innerHTML = `<p class="small muted">Phát video, dừng ở chỗ cần hỏi rồi bấm “Chèn câu hỏi tại vị trí này”.</p>`;
      return;
    }
    box.innerHTML = L.questions.map((q, i) => `
      <div class="q ce-q" data-q="${q.id}">
        <div class="row" style="justify-content:space-between">
          <div class="row" style="gap:8px"><span class="pill accent">Câu ${i + 1}</span>
            <label class="small" style="margin:0">Mốc</label><input class="qAt" value="${fmtTime(q.at)}" style="width:86px" title="phút:giây">
            <button class="btn ghost small qNow" title="Đặt mốc bằng vị trí đang phát">⟲ Vị trí hiện tại</button>
            <button class="btn ghost small qSeek" title="Tua video đến trước mốc 3 giây">▶ Xem</button>
            ${L.duration && q.at > L.duration ? `<span class="pill bad">Quá độ dài video</span>` : ""}</div>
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
      const q = L.questions.find(x => x.id === card.dataset.q);
      const at = card.querySelector(".qAt");
      at.onchange = () => {
        const t = parseTime(at.value);
        if (isNaN(t)) { toast("Mốc thời gian dạng phút:giây, ví dụ 02:15"); at.value = fmtTime(q.at); return; }
        q.at = Math.round(t); markDirty(); drawQuestions(q.id);
      };
      card.querySelector(".qNow").onclick = () => { q.at = Math.floor(curTime()); markDirty(); drawQuestions(q.id); };
      card.querySelector(".qSeek").onclick = () => { if (yt && yt.seekTo) { yt.seekTo(Math.max(0, q.at - 3), true); yt.playVideo(); } };
      card.querySelector(".qDel").onclick = () => {
        if (!confirm(`Xóa câu ${L.questions.indexOf(q) + 1}?`)) return;
        L.questions = L.questions.filter(x => x !== q); markDirty(); drawQuestions();
      };
      card.querySelector(".qText").oninput = e => { q.text = e.target.value; markDirty(); };
      card.querySelector(".qExp").oninput = e => { q.explain = e.target.value; markDirty(); };
      card.querySelectorAll(".qOpt").forEach(inp => inp.oninput = () => { q.options[Number(inp.dataset.k)] = inp.value; markDirty(); });
      card.querySelectorAll("input[type=radio]").forEach(r => r.onchange = () => {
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
    if (!L.title.trim()) out.push("Chưa nhập tên bài học.");
    if (!L.subjectId) out.push("Chưa chọn môn.");
    if (!L.topicId) out.push("Chưa chọn chuyên đề.");
    if (L.type === "doc") {
      if (!embedUrl(L.url)) out.push("Đường dẫn tài liệu cần bắt đầu bằng https://");
    } else {
      if (!L.youtube) out.push("Chưa có video YouTube.");
      L.questions.forEach((q, j) => {
        const m = `Câu ${j + 1} (${fmtTime(q.at)})`;
        if (!String(q.text || "").trim()) out.push(`${m}: chưa có nội dung câu hỏi.`);
        if (q.options.filter(o => String(o).trim()).length < 2) out.push(`${m}: cần ít nhất 2 phương án.`);
        else if (q.options.some(o => !String(o).trim())) out.push(`${m}: có phương án để trống (xóa hoặc điền).`);
        if (!String(q.options[q.answer] || "").trim()) out.push(`${m}: phương án đúng đang trống.`);
        if (L.duration && q.at > L.duration) out.push(`${m}: mốc vượt quá độ dài video.`);
      });
    }
    return out;
  }
  function payload() {
    const base = {
      type: L.type, title: L.title.trim(), group: L.group, subjectId: L.subjectId, topicId: L.topicId,
      status: L.status, order: L.order || Date.now()
    };
    if (L.type === "doc") return { ...base, url: L.url.trim(), minutes: L.minutes || 0 };
    return {
      ...base, youtube: L.youtube, duration: L.duration || 0, minWatch: L.minWatch || 90,
      minutes: L.duration ? Math.max(1, Math.round(L.duration / 60)) : 0,
      questions: L.questions.map(q => ({ id: q.id, at: q.at, text: q.text.trim(), options: q.options.map(o => String(o).trim()), answer: Number(q.answer), explain: (q.explain || "").trim() }))
    };
  }

  $("#saveBtn").onclick = async () => {
    const errs = problems();
    if (errs.length) { alert("Chưa lưu được, cần sửa:\n\n• " + errs.slice(0, 12).join("\n• ") + (errs.length > 12 ? `\n… và ${errs.length - 12} lỗi khác` : "")); return; }
    const btn = $("#saveBtn");
    btn.disabled = true; btn.textContent = "Đang lưu…";
    try {
      await saveLesson(L.id, payload(), ctx.user.uid, !created);
      guard.message = null;
      toast(L.status === "published" ? "Đã lưu và xuất bản bài học." : "Đã lưu bản nháp.");
      if (!created) { created = true; go("/quan-tri/bai-hoc/" + L.id); return; }
      btn.textContent = "Lưu bài học";
    } catch (e) {
      console.error(e);
      toast("Không lưu được: " + e.message, 5000);
      btn.textContent = "Lưu thay đổi •";
    } finally { btn.disabled = false; }
  };

  $("#zipBtn").onclick = async () => {
    const errs = problems().filter(x => !x.startsWith("Chưa chọn"));
    if (errs.length) { alert("Gói SCORM cần nội dung đầy đủ:\n\n• " + errs.slice(0, 10).join("\n• ")); return; }
    const b = $("#zipBtn"); b.disabled = true; b.textContent = "Đang đóng gói…";
    try {
      const blob = await buildScormZip(L.title, [L], subjOf()?.name || "");
      downloadBlob(blob, `scorm-${slug(L.title)}.zip`);
      const f = await driveFolder(L.group, L.subjectId);
      toast(f ? `Đã tải gói SCORM. Có thể lưu vào thư mục ${f.name} trên Drive.` : "Đã tải gói SCORM 1.2.", 4500);
    } catch (e) { toast(e.message, 5000); }
    finally { b.disabled = false; b.textContent = "Tải gói SCORM"; }
  };

  $("#viewBtn").onclick = e => { if (!created) { e.preventDefault(); toast("Lưu bài học trước khi xem như học sinh."); } };

  const del = $("#delLesson");
  if (del) del.onclick = async () => {
    if (!confirm(`Xóa hẳn bài “${L.title}”? Tiến độ học sinh đã ghi vẫn giữ trong báo cáo.`)) return;
    try { await removeLesson(L.id); guard.message = null; toast("Đã xóa bài học."); location.hash = back(); }
    catch (e) { toast("Không xóa được: " + e.message); }
  };

  drawBody();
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
