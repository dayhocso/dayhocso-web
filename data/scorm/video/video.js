/* Bài giảng video YouTube chuẩn SCORM 1.2 của dayhocso.
   Nội dung: window.LESSON = {
     id, title, subject, youtube: "<mã video>", duration (giây), minWatch (% cần xem, mặc định 90),
     questions: [{ id, at (giây), text, options: [...], answer: chỉ số đúng, explain }]
   }
   - Đến mốc câu hỏi: video dừng, học sinh phải trả lời đúng mới xem tiếp.
   - Không cho tua vượt phần chưa xem (được tua lại).
   - Hoàn thành khi xem đủ minWatch% và vượt qua mọi câu hỏi; điểm = tỉ lệ câu đúng ngay lần đầu. */
(function () {
  "use strict";
  var L = window.LESSON;
  var root = document.getElementById("lesson");
  if (!L || !L.youtube) { root.innerHTML = "<p style='padding:24px'>Không tìm thấy nội dung bài giảng.</p>"; return; }
  var Q = (L.questions || []).slice().sort(function (a, b) { return a.at - b.at; });
  var minWatch = Number(L.minWatch) || 90;

  // ---------- SCORM 1.2 ----------
  var api = findAPI(window);
  function findAPI(win) {
    for (var n = 0; win && n < 10; n++) {
      try { if (win.API) return win.API; } catch (e) { break; }
      if (win.parent === win) break;
      win = win.parent;
    }
    try { if (window.opener && window.opener.API) return window.opener.API; } catch (e) { /* bỏ qua */ }
    return null;
  }
  function get(k) { return api ? api.LMSGetValue(k) : ""; }
  function set(k, v) { if (api) api.LMSSetValue(k, String(v)); }
  function commit() { if (api) api.LMSCommit(""); }
  if (api) api.LMSInitialize("");

  var state = { max: 0, passed: {}, first: {} };
  try {
    var sd = JSON.parse(get("cmi.suspend_data") || "{}");
    state.max = Number(sd.m) || 0; state.passed = sd.p || {}; state.first = sd.f || {};
  } catch (e) { /* dữ liệu cũ hỏng: học lại từ đầu */ }
  var resumeAt = Number(get("cmi.core.lesson_location")) || 0;
  var interN = Number(get("cmi.interactions._count")) || 0;
  var started = Date.now();

  function pad(n, w) { n = String(n); while (n.length < w) n = "0" + n; return n; }
  function sessionTime() {
    var s = Math.round((Date.now() - started) / 1000);
    return pad(Math.floor(s / 3600), 4) + ":" + pad(Math.floor(s % 3600 / 60), 2) + ":" + pad(s % 60, 2);
  }
  function clock(s) { s = Math.max(0, Math.floor(s)); return pad(Math.floor(s / 60), 2) + ":" + pad(s % 60, 2); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function math(node) {
    if (window.renderMathInElement) window.renderMathInElement(node, { delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }], throwOnError: false });
  }

  var duration = Number(L.duration) || 0;
  function watchedPct() { return duration ? Math.min(100, Math.round(state.max / duration * 100)) : 0; }
  function allPassed() { return Q.every(function (q) { return state.passed[q.id]; }); }
  function score() {
    if (!Q.length) return 100;
    return Math.round(Q.filter(function (q) { return state.first[q.id] === true; }).length / Q.length * 100);
  }
  function isDone() { return watchedPct() >= minWatch && allPassed(); }

  var lastSaved = "";
  function save(force) {
    var t = player && player.getCurrentTime ? Math.floor(player.getCurrentTime()) : resumeAt;
    var sd = JSON.stringify({ m: Math.floor(state.max), p: state.passed, f: state.first });
    var key = sd + "|" + t;
    if (!force && key === lastSaved) return;
    lastSaved = key;
    set("cmi.core.lesson_location", t);
    set("cmi.suspend_data", sd);
    set("cmi.core.session_time", sessionTime());
    if (Q.some(function (q) { return state.first[q.id] !== undefined; })) set("cmi.core.score.raw", score());
    var cur = get("cmi.core.lesson_status");
    if (isDone()) set("cmi.core.lesson_status", "completed");
    else if (cur !== "completed" && cur !== "passed") set("cmi.core.lesson_status", "incomplete");
    commit();
    paint();
  }

  // ---------- giao diện ----------
  document.title = L.title;
  root.innerHTML =
    "<header class='lh'><span class='tag'>" + esc(L.subject || "Bài giảng video") + "</span><h1>" + esc(L.title) + "</h1></header>" +
    "<div class='screen'><div id='yt'></div><div class='overlay hidden' id='ov'></div></div>" +
    "<div class='bar' id='bar'><i></i>" + Q.map(function (q) { return "<span class='mk' data-q='" + esc(q.id) + "' title='Câu hỏi lúc " + clock(q.at) + "'></span>"; }).join("") + "</div>" +
    "<div class='meta'><span id='mWatch'></span><span id='mQ'></span><span id='mNote'></span></div>" +
    "<div id='doneBox'></div>";
  var ov = document.getElementById("ov");

  function paint() {
    var pct = watchedPct();
    document.querySelector("#bar i").style.width = pct + "%";
    Array.prototype.forEach.call(document.querySelectorAll(".mk"), function (m) {
      var q = Q.filter(function (x) { return x.id === m.getAttribute("data-q"); })[0];
      if (duration && q) m.style.left = Math.min(100, q.at / duration * 100) + "%";
      m.classList.toggle("done", !!(q && state.passed[q.id]));
    });
    document.getElementById("mWatch").textContent = "Đã xem " + pct + "% (cần " + minWatch + "%)";
    var np = Q.filter(function (q) { return state.passed[q.id]; }).length;
    document.getElementById("mQ").textContent = Q.length ? "Câu hỏi: " + np + "/" + Q.length : "";
    document.getElementById("doneBox").innerHTML = isDone()
      ? "<div class='done-box'>✓ Em đã hoàn thành bài giảng" + (Q.length ? " · trả lời đúng ngay lần đầu " + score() + "%" : "") + ".</div>" : "";
  }
  var noteTimer;
  function note(msg) {
    var n = document.getElementById("mNote");
    n.textContent = msg; clearTimeout(noteTimer);
    noteTimer = setTimeout(function () { n.textContent = ""; }, 3500);
  }

  // ---------- câu hỏi giữa video ----------
  var asking = null;
  function nextQuestion(t) {
    for (var i = 0; i < Q.length; i++) if (!state.passed[Q[i].id] && Q[i].at <= t + 0.3) return Q[i];
    return null;
  }
  function firstOpenAt() {
    for (var i = 0; i < Q.length; i++) if (!state.passed[Q[i].id]) return Q[i].at;
    return Infinity;
  }
  function ask(q) {
    asking = q;
    player.pauseVideo();
    player.seekTo(q.at, true);
    if (state.max > q.at) state.max = q.at;
    var n = Q.indexOf(q) + 1;
    ov.innerHTML = "<div class='qcard'><p class='qlabel'>Câu hỏi " + n + "/" + Q.length + " · " + clock(q.at) + "</p>" +
      "<div class='qtext'>" + esc(q.text).replace(/\n/g, "<br>") + "</div>" +
      q.options.map(function (o, i) { return "<button class='opt' data-i='" + i + "'><b>" + "ABCDEFGH"[i] + ".</b><span>" + esc(o) + "</span></button>"; }).join("") +
      "<div id='fb'></div><div class='acts' id='acts'></div></div>";
    ov.classList.remove("hidden");
    math(ov);
    Array.prototype.forEach.call(ov.querySelectorAll(".opt"), function (b) {
      b.onclick = function () { answer(q, Number(b.getAttribute("data-i")), b); };
    });
  }
  function record(q, i, ok) {
    var p = "cmi.interactions." + interN + ".";
    set(p + "id", q.id); set(p + "type", "choice");
    set(p + "student_response", "ABCDEFGH"[i]); set(p + "correct_responses.0.pattern", "ABCDEFGH"[q.answer]);
    set(p + "result", ok ? "correct" : "wrong"); set(p + "latency", "0000:00:00");
    interN++;
  }
  function answer(q, i, btn) {
    var ok = i === Number(q.answer);
    if (state.first[q.id] === undefined) state.first[q.id] = ok;
    record(q, i, ok);
    var fb = document.getElementById("fb"), acts = document.getElementById("acts");
    if (ok) {
      btn.classList.add("correct");
      Array.prototype.forEach.call(ov.querySelectorAll(".opt"), function (b) { b.disabled = true; });
      state.passed[q.id] = true;
      if (state.max < q.at) state.max = q.at;
      fb.innerHTML = "<div class='fb ok'><b>Chính xác!</b>" + (q.explain ? " " + esc(q.explain) : "") + "</div>";
      acts.innerHTML = "<button class='btn' id='goOn'>Tiếp tục xem ▶</button>";
      document.getElementById("goOn").onclick = function () { asking = null; lastT = q.at; lastW = Date.now(); ov.classList.add("hidden"); player.playVideo(); };
      save(true);
    } else {
      btn.classList.add("wrong"); btn.disabled = true;
      fb.innerHTML = "<div class='fb no'><b>Chưa đúng.</b> Em hãy chọn lại, hoặc xem lại đoạn video trước câu hỏi.</div>";
      var prev = 0;
      Q.forEach(function (x) { if (x.at < q.at) prev = x.at; });
      acts.innerHTML = "<button class='btn ghost' id='rewatch'>↺ Xem lại đoạn trước (" + clock(prev) + ")</button>";
      document.getElementById("rewatch").onclick = function () {
        asking = null; lastT = prev; lastW = Date.now(); ov.classList.add("hidden"); player.seekTo(prev, true); player.playVideo();
      };
      save(true);
    }
    math(fb);
  }

  // ---------- trình phát YouTube ----------
  var player = null;
  window.onYouTubeIframeAPIReady = function () {
    player = new YT.Player("yt", {
      videoId: L.youtube,
      playerVars: { rel: 0, modestbranding: 1, playsinline: 1, disablekb: 1, start: Math.floor(Math.min(resumeAt, state.max)) },
      events: {
        onReady: function () {
          var d = player.getDuration();
          if (d) duration = d;
          paint();
        },
        onStateChange: function (e) {
          if (e.data === 0) { // hết video
            var open = firstOpenAt();
            if (open !== Infinity) { ask(nextQuestion(open)); return; }
            state.max = duration; save(true);
          }
          if (e.data === 2) save();
        },
        onError: function () {
          ov.innerHTML = "<div class='err'>Không phát được video (video có thể đã bị xóa, để riêng tư hoặc chặn nhúng).</div>";
          ov.classList.remove("hidden");
        }
      }
    });
  };
  var tag = document.createElement("script");
  tag.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);

  // Theo dõi vị trí phát: chặn tua vượt, dừng ở mốc câu hỏi, ghi phần đã xem.
  // Một bước nhảy lớn hơn thời gian thực đã trôi (nhân tốc độ phát) là tua.
  var lastT = null, lastW = 0;
  setInterval(function () {
    if (!player || !player.getCurrentTime || asking) { lastT = null; return; }
    var t = player.getCurrentTime(), now = Date.now();
    var rate = player.getPlaybackRate ? player.getPlaybackRate() || 1 : 1;
    var natural = lastT !== null && t >= lastT && t - lastT <= (now - lastW) / 1000 * rate + 1.5;
    var limit = Math.min(state.max, firstOpenAt());
    if (t > limit + 1 && !natural) {
      player.seekTo(limit, true);
      note("Không tua vượt phần chưa xem.");
      lastT = limit; lastW = now;
      return;
    }
    lastT = t; lastW = now;
    var q = nextQuestion(t);
    if (q) { ask(q); return; }
    if (player.getPlayerState && player.getPlayerState() === 1) state.max = Math.max(state.max, Math.min(t, firstOpenAt()));
  }, 250);
  setInterval(save, 15000);
  setInterval(paint, 1000);
  window.addEventListener("pagehide", function () { save(true); if (api) api.LMSFinish(""); });
  paint();
})();
