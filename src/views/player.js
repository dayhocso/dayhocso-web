import { db, doc, setDoc, collection, query, where, getDocs, serverTimestamp } from "../firebase.js";
import { findLesson, lessonUrl } from "../data.js";
import { esc, toast } from "../util.js";

// Trình phát SCORM 1.2 tối giản: cung cấp window.API cho gói bài giảng trong iframe
// và lưu dữ liệu cmi vào Firestore (progress/{uid}__{lessonId}).
export async function render(el, ctx, lessonId) {
  const found = await findLesson(lessonId);
  if (!found) { el.innerHTML = `<div class="card">Không tìm thấy bài giảng.</div>`; return; }
  const { subject, topic, lesson } = found;
  const uid = ctx.user.uid;
  const docId = `${uid}__${lessonId}`;

  const snap = await getDocs(query(collection(db, "progress"), where("uid", "==", uid), where("lessonId", "==", lessonId))).catch(() => null);
  const saved = snap && !snap.empty ? snap.docs[0].data() : null;

  const cmi = {
    "cmi.core.student_id": ctx.profile.username || uid,
    "cmi.core.student_name": ctx.profile.name || "",
    "cmi.core.lesson_status": saved?.status || "not attempted",
    "cmi.core.lesson_location": saved?.location || "",
    "cmi.core.entry": saved ? "resume" : "ab-initio",
    "cmi.core.score.raw": saved?.score ?? "",
    "cmi.core.score.min": "0",
    "cmi.core.score.max": "100",
    "cmi.core.total_time": saved?.totalTime || "0000:00:00",
    "cmi.core.session_time": "",
    "cmi.core.lesson_mode": "normal",
    "cmi.core.credit": "credit",
    "cmi.core.exit": "",
    "cmi.suspend_data": saved?.suspend || "",
    "cmi.launch_data": "",
    "cmi.comments": ""
  };

  let dirty = false, lastErr = "0", finished = false;
  const statusEl = () => el.querySelector("#scormStatus");

  async function commit() {
    if (!dirty) return true;
    dirty = false;
    const doneStates = ["completed", "passed"];
    // Đã hoàn thành rồi thì học lại không làm tụt trạng thái.
    const status = doneStates.includes(saved?.status) && !doneStates.includes(cmi["cmi.core.lesson_status"])
      ? saved.status : cmi["cmi.core.lesson_status"];
    try {
      await setDoc(doc(db, "progress", docId), {
        uid, lessonId, subject: subject.id, topic: topic.id,
        className: ctx.profile.className || "", name: ctx.profile.name || "",
        schoolId: ctx.profile.schoolId || "", provinceId: ctx.profile.provinceId || "",
        status, score: cmi["cmi.core.score.raw"], location: cmi["cmi.core.lesson_location"],
        suspend: cmi["cmi.suspend_data"].slice(0, 4000),
        totalTime: addTime(saved?.totalTime, cmi["cmi.core.session_time"]),
        updatedAt: serverTimestamp()
      });
      showStatus(status);
      return true;
    } catch (e) {
      console.error(e); dirty = true; toast("Chưa lưu được tiến độ, sẽ thử lại."); return false;
    }
  }

  window.API = {
    LMSInitialize: () => { lastErr = "0"; return "true"; },
    LMSFinish: () => { commit(); finished = true; return "true"; },
    LMSGetValue: k => { lastErr = k in cmi ? "0" : "401"; return k in cmi ? String(cmi[k]) : ""; },
    LMSSetValue: (k, v) => {
      if (k.startsWith("cmi.interactions") || k.startsWith("cmi.objectives")) return "true";
      cmi[k] = String(v); dirty = true; lastErr = "0";
      if (k === "cmi.core.lesson_status") commit();
      return "true";
    },
    LMSCommit: () => { commit(); return "true"; },
    LMSGetLastError: () => lastErr,
    LMSGetErrorString: c => ({ "0": "No error", "401": "Not implemented" }[c] || "Error"),
    LMSGetDiagnostic: c => c || lastErr
  };

  el.innerHTML = `
    <div class="player">
      <div class="page-head" style="margin:0">
        <div><div class="crumbs"><a href="#/hoc">Ôn luyện</a> / <a href="#/hoc/${subject.id}">${esc(subject.name)}</a> / ${esc(topic.name)}</div>
          <h2 style="margin:0">${esc(lesson.title)}</h2></div>
        <div class="row"><span id="scormStatus"></span>
          ${subject.bank ? `<a class="btn small accent" href="#/tu-danh-gia/${subject.bank}?chu_de=${encodeURIComponent(topic.id)}">Tự đánh giá chuyên đề</a>` : ""}
          <a class="btn small ghost" href="#/hoc/${subject.id}">Thoát</a></div>
      </div>
      <iframe id="frame" title="${esc(lesson.title)}" src="${lessonUrl(lesson)}" allow="fullscreen; autoplay"></iframe>
    </div>`;
  showStatus(cmi["cmi.core.lesson_status"]);

  function showStatus(s) {
    const map = { completed: ["good", "Đã hoàn thành"], passed: ["good", "Đã hoàn thành"], incomplete: ["accent", "Đang học"], failed: ["bad", "Chưa đạt"], "not attempted": ["grey", "Chưa học"], browsed: ["grey", "Xem thử"] };
    const [c, t] = map[s] || ["grey", s];
    const e = statusEl(); if (e) e.innerHTML = `<span class="pill ${c}">${t}</span>`;
  }

  // Lưu định kỳ và khi rời trang.
  const timer = setInterval(commit, 30000);
  const onHide = () => { if (document.visibilityState === "hidden") commit(); };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("hashchange", function stop() {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("hashchange", stop);
    if (!finished) commit();
  });
}

// Cộng thời lượng SCORM 1.2 dạng HHHH:MM:SS(.SS).
export function addTime(total, session) {
  const sec = t => {
    if (!t) return 0;
    const [h, m, s] = String(t).split(":").map(Number);
    return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
  };
  const all = Math.round(sec(total) + sec(session));
  const h = Math.floor(all / 3600), m = Math.floor((all % 3600) / 60), s = all % 60;
  return `${String(h).padStart(4, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
