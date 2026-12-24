import { db, doc, getDoc, setDoc, serverTimestamp } from "../core/backend.js";
import { toast } from "../core/util.js";

// Phiên SCORM 1.2 dùng chung: cung cấp window.API cho gói bài giảng trong iframe
// và lưu dữ liệu cmi vào Firestore (progress/{uid}__{lessonKey}).
// opts: { lessonKey, meta: trường ghi kèm tiến độ, onStatus(status) }
export async function startScorm(ctx, opts) {
  const uid = ctx.user.uid;
  const { lessonKey } = opts;
  const docId = `${uid}__${lessonKey}`;
  const snap = await getDoc(doc(db, "progress", docId)).catch(() => null);
  const saved = snap && snap.exists() ? snap.data() : null;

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
    "cmi.comments": "",
    "cmi.interactions._count": "0"
  };

  let dirty = false, lastErr = "0", finished = false, best = saved?.status;
  const doneStates = ["completed", "passed"];

  async function commit() {
    if (!dirty) return true;
    if (ctx.profile.choPhuHuynh) { dirty = false; return true; } // chưa có đồng ý của phụ huynh: không lưu kết quả
    dirty = false;
    // Đã hoàn thành rồi thì học lại không làm tụt trạng thái.
    const status = doneStates.includes(best) && !doneStates.includes(cmi["cmi.core.lesson_status"])
      ? best : cmi["cmi.core.lesson_status"];
    best = status;
    try {
      await setDoc(doc(db, "progress", docId), {
        uid, lessonId: lessonKey, ...opts.meta,
        className: ctx.profile.className || "", name: ctx.profile.name || "",
        schoolId: ctx.profile.schoolId || "", provinceId: ctx.profile.provinceId || "",
        status, score: cmi["cmi.core.score.raw"], location: cmi["cmi.core.lesson_location"],
        suspend: cmi["cmi.suspend_data"].slice(0, 4000),
        totalTime: addTime(saved?.totalTime, cmi["cmi.core.session_time"]),
        updatedAt: serverTimestamp()
      });
      opts.onStatus && opts.onStatus(status);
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
      lastErr = "0";
      // Chi tiết từng lần trả lời không lưu trên dayhocso (đã có điểm, trạng thái câu hỏi trong suspend_data).
      if (k.startsWith("cmi.interactions") || k.startsWith("cmi.objectives")) return "true";
      cmi[k] = String(v); dirty = true;
      if (k === "cmi.core.lesson_status") commit();
      return "true";
    },
    LMSCommit: () => { commit(); return "true"; },
    LMSGetLastError: () => lastErr,
    LMSGetErrorString: c => ({ "0": "No error", "401": "Not implemented" }[c] || "Error"),
    LMSGetDiagnostic: c => c || lastErr
  };
  opts.onStatus && opts.onStatus(cmi["cmi.core.lesson_status"]);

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
  return { saved };
}

export function statusPill(s) {
  const map = { completed: ["good", "Đã hoàn thành"], passed: ["good", "Đã hoàn thành"], incomplete: ["accent", "Đang học"], failed: ["bad", "Chưa đạt"], "not attempted": ["grey", "Chưa học"], browsed: ["grey", "Xem thử"] };
  const [c, t] = map[s] || ["grey", s];
  return `<span class="pill ${c}">${t}</span>`;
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
