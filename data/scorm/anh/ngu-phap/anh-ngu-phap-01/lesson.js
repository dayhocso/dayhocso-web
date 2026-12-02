/* Trình chiếu bài giảng SCORM 1.2 của dayhocso.
   Nội dung lấy từ window.LESSON = { title, slides: [...] }.
   slide nội dung: { type: "content", title, html }
   slide câu hỏi chặn: { type: "quiz", question, options: [...], answer: index, explain }
   Học sinh phải trả lời đúng câu hỏi chặn mới đi tiếp; điểm = tỉ lệ câu đúng ngay lần đầu.
   Hoàn thành khi xem đến trang cuối và vượt qua mọi câu hỏi chặn. */
(function () {
  "use strict";
  var L = window.LESSON;
  var api = findAPI(window);
  var state = { i: 0, passed: {}, firstTry: {} };

  function findAPI(win) {
    var n = 0;
    while (win && n < 10) {
      if (win.API) return win.API;
      if (win.parent === win) break;
      win = win.parent; n++;
    }
    if (window.opener && window.opener.API) return window.opener.API;
    return null;
  }
  function get(k) { return api ? api.LMSGetValue(k) : ""; }
  function set(k, v) { if (api) api.LMSSetValue(k, String(v)); }
  function commit() { if (api) api.LMSCommit(""); }

  var started = Date.now();
  function sessionTime() {
    var s = Math.round((Date.now() - started) / 1000);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return pad(h, 4) + ":" + pad(m, 2) + ":" + pad(sec, 2);
  }
  function pad(n, w) { n = String(n); while (n.length < w) n = "0" + n; return n; }

  function quizIndexes() {
    var a = [];
    L.slides.forEach(function (s, i) { if (s.type === "quiz") a.push(i); });
    return a;
  }
  function score() {
    var q = quizIndexes();
    if (!q.length) return 100;
    var ok = q.filter(function (i) { return state.firstTry[i] === true; }).length;
    return Math.round(ok / q.length * 100);
  }
  function allPassed() {
    return quizIndexes().every(function (i) { return state.passed[i]; });
  }
  function save() {
    set("cmi.core.lesson_location", state.i);
    set("cmi.suspend_data", JSON.stringify({ p: state.passed, f: state.firstTry }));
    set("cmi.core.session_time", sessionTime());
    if (quizIndexes().some(function (i) { return state.firstTry[i] !== undefined; })) {
      set("cmi.core.score.raw", score());
    }
    var done = state.i === L.slides.length - 1 && allPassed();
    var cur = get("cmi.core.lesson_status");
    if (done) set("cmi.core.lesson_status", "completed");
    else if (cur !== "completed" && cur !== "passed") set("cmi.core.lesson_status", "incomplete");
    commit();
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function math(node) {
    if (window.renderMathInElement) {
      window.renderMathInElement(node, { delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }], throwOnError: false });
    }
  }

  var stage, bar, prev, next, counter;
  function build() {
    document.title = L.title;
    var app = document.getElementById("lesson");
    var head = el("header", "lh", "<span class='tag'>" + (L.subject || "Bài giảng") + "</span><h1>" + L.title + "</h1>");
    bar = el("div", "bar", "<i></i>");
    stage = el("main", "stage");
    var foot = el("footer", "nav");
    prev = el("button", "btn ghost", "← Trước");
    next = el("button", "btn", "Tiếp →");
    counter = el("span", "count");
    prev.onclick = function () { go(state.i - 1); };
    next.onclick = function () { go(state.i + 1); };
    foot.appendChild(prev); foot.appendChild(counter); foot.appendChild(next);
    app.appendChild(head); app.appendChild(bar); app.appendChild(stage); app.appendChild(foot);
    document.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" && !next.disabled) go(state.i + 1);
      if (e.key === "ArrowLeft" && !prev.disabled) go(state.i - 1);
    });
  }

  function go(i) {
    if (i < 0 || i >= L.slides.length) return;
    // Không cho vượt qua câu hỏi chặn chưa trả lời đúng.
    for (var k = state.i; k < i; k++) {
      if (L.slides[k].type === "quiz" && !state.passed[k]) { i = k; break; }
    }
    state.i = i;
    show();
    save();
  }

  function show() {
    var s = L.slides[state.i];
    stage.innerHTML = "";
    var box = el("section", "slide " + s.type);
    if (s.type === "quiz") {
      box.appendChild(el("p", "qlabel", "Câu hỏi chặn – trả lời đúng để học tiếp"));
      box.appendChild(el("h2", "", s.question));
      var list = el("div", "opts");
      var fb = el("div", "fb");
      s.options.forEach(function (o, k) {
        var b = el("button", "opt", "<b>" + "ABCD"[k] + ".</b> " + o);
        if (state.passed[state.i] && k === s.answer) b.classList.add("right");
        b.onclick = function () {
          if (state.passed[state.i]) return;
          var ok = k === s.answer;
          if (state.firstTry[state.i] === undefined) state.firstTry[state.i] = ok;
          if (ok) {
            state.passed[state.i] = true;
            b.classList.add("right");
            fb.className = "fb good";
            fb.innerHTML = "<b>Chính xác.</b> " + (s.explain || "");
          } else {
            b.classList.add("wrong");
            fb.className = "fb bad";
            fb.innerHTML = "<b>Chưa đúng.</b> Xem lại nội dung vừa học và chọn lại.";
          }
          math(fb);
          updateNav();
          save();
        };
        list.appendChild(b);
      });
      box.appendChild(list);
      if (state.passed[state.i]) { fb.className = "fb good"; fb.innerHTML = "<b>Đã trả lời đúng.</b> " + (s.explain || ""); }
      box.appendChild(fb);
    } else {
      if (s.title) box.appendChild(el("h2", "", s.title));
      box.appendChild(el("div", "body", s.html));
    }
    stage.appendChild(box);
    math(box);
    updateNav();
    stage.scrollTop = 0;
  }

  function updateNav() {
    var s = L.slides[state.i];
    prev.disabled = state.i === 0;
    var last = state.i === L.slides.length - 1;
    next.disabled = last || (s.type === "quiz" && !state.passed[state.i]);
    counter.textContent = (state.i + 1) + " / " + L.slides.length;
    bar.firstChild.style.width = ((state.i + 1) / L.slides.length * 100) + "%";
    if (last && allPassed()) counter.textContent += " · Đã hoàn thành bài";
  }

  function restore() {
    try {
      var d = JSON.parse(get("cmi.suspend_data") || "{}");
      state.passed = d.p || {};
      state.firstTry = d.f || {};
    } catch (e) { /* dữ liệu cũ hỏng thì học lại từ đầu */ }
    var loc = parseInt(get("cmi.core.lesson_location"), 10);
    if (!isNaN(loc) && loc >= 0 && loc < L.slides.length) state.i = loc;
  }

  window.addEventListener("load", function () {
    if (api) api.LMSInitialize("");
    restore();
    build();
    show();
    save();
  });
  window.addEventListener("beforeunload", function () {
    if (api) { save(); api.LMSFinish(""); }
  });
})();
