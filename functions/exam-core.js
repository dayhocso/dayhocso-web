// Lõi kì thi trên máy tính (hàm thuần, kiểm thử bằng Node: node tools/test-ki-thi.mjs).
// Theo Công văn 8709/BGDĐT-QLCL (03/12/2026), Phụ lục IV:
// - trộn câu hỏi và phương án, mỗi học sinh một mã đề, rút từ một hoặc nhiều đề gốc;
// - đổi máy giữ nguyên bài làm và thời gian còn lại; tạm dừng, đình chỉ, phát đề đồng loạt;
// - ghi nhận thời gian làm từng câu.

function seedOf(str) {
  let x = 2166136261 >>> 0;
  for (const ch of String(str)) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; }
  return x >>> 0;
}

function rng(seed) {
  let x = seedOf(seed) || 1;
  return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
}

function shuffled(arr, seed) {
  const a = arr.slice(), r = rng(seed);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Câu cùng đoạn văn (nhom) đứng liền nhau thành một khối; trộn theo khối để không tách đoạn văn.
// nhom "on-tap", "lop-9"… chỉ là lớp (không phải đoạn văn) nên mỗi câu là một khối riêng.
const LOP = /^(on-tap|lop-\d+)$/;
function blocks(items) {
  const out = [];
  for (const q of items) {
    const last = out[out.length - 1];
    if (q.nhom && !LOP.test(q.nhom) && last && last[0].nhom === q.nhom) last.push(q); else out.push([q]);
  }
  return out;
}

// Phương án nhắc tới phương án khác ("Cả A và B", "All of the above"…) thì giữ nguyên thứ tự.
const REF_OPT = /(\b(cả|both|neither|either)\b.*\b[A-D]\b)|(\b[A-D]\b\s*(và|,|and|or|hoặc)\s*\b[A-D]\b)|tất cả|cả (hai|ba|bốn)|đều (đúng|sai)|all of the above|none of the above/i;
function optionShufflable(q) {
  return q.dang === "mcq" && !q.khong_tron && Array.isArray(q.lua_chon) && q.lua_chon.length > 1
    && !q.lua_chon.some(o => REF_OPT.test(String(o)));
}

// Đề gốc của kì thi: priv.papers (nhiều đề gốc) hoặc priv.parts (một đề, kì thi cũ).
function basePapers(priv) {
  return Array.isArray(priv.papers) && priv.papers.length ? priv.papers : [priv.parts || []];
}

function variantOf(priv, uid) {
  return seedOf("de:" + uid) % basePapers(priv).length;
}

// Mã đề 4 chữ số: chữ số đầu là đề gốc, ba chữ số sau từ hoán vị riêng của học sinh.
function maDe(priv, uid, examId = "") {
  const v = variantOf(priv, uid);
  return String(v + 1) + String(seedOf("ma:" + examId + uid) % 1000).padStart(3, "0");
}

// Đề của một học sinh (còn đáp án, dùng trên máy chủ). opts.shuffleOptions mặc định bật.
// Mỗi câu nhận thêm perm: perm[i] = chỉ số phương án gốc đang hiện ở vị trí i.
function paperFor(priv, uid, opts = {}) {
  const shuffleOptions = opts.shuffleOptions !== false;
  const base = basePapers(priv)[variantOf(priv, uid)];
  return base.map((p, k) => {
    const items = shuffled(blocks(p.items || []), uid + ":" + k).flat().map(q => {
      if (!shuffleOptions || !optionShufflable(q)) return q;
      const perm = shuffled(q.lua_chon.map((_, i) => i), uid + ":" + q.id);
      const out = { ...q, lua_chon: perm.map(i => q.lua_chon[i]), dap_an: perm.indexOf(Number(q.dap_an)), perm };
      if (Array.isArray(q.hinh_pa)) out.hinh_pa = perm.map(i => q.hinh_pa[i] || "");
      return out;
    });
    return { ...p, items };
  });
}

// Bài làm theo vị trí hiển thị → theo phương án gốc (để phân tích câu hỏi, đáp án nhiễu).
function toOriginal(parts, responses) {
  const out = { ...responses };
  for (const p of parts) for (const q of p.items) {
    if (q.perm && out[q.id] !== undefined && out[q.id] !== null && out[q.id] !== "") {
      const i = Number(out[q.id]);
      if (Number.isInteger(i) && q.perm[i] !== undefined) out[q.id] = q.perm[i];
    }
  }
  return out;
}

// Bỏ đáp án, lời giải, hoán vị trước khi gửi đề cho học sinh.
function strip(q) {
  const { dap_an, loi_giai, hinh_lg, sai_so, perm, ...rest } = q;
  if (rest.y) rest.y = rest.y.map(({ nd }) => ({ nd }));
  return rest;
}

function penaltyPct(v) { return v >= 2 ? Math.min(100, (v - 1) * 10) : 0; }

// Hạn nộp còn nhận bài: hết giờ + thời gian ân hạn khi mất mạng (mặc định 2 phút, tối đa 30).
function graceMs(exam) {
  const g = Number(exam && exam.graceMin);
  return (Number.isFinite(g) ? Math.max(1, Math.min(30, g)) : 2) * 60000;
}

// Phòng đã được phát đề chưa: phát tự động theo giờ, hoặc giám thị bấm "Phát đề".
function released(exam, roomId) {
  return exam.releaseMode !== "manual" || (exam.releasedRooms || []).includes(roomId);
}

// Thời gian làm từng câu (giây), gộp an toàn từ máy học sinh: chỉ số nguyên không âm, tổng không vượt thời gian làm bài.
function cleanTiming(raw, ids, maxSec) {
  let t = {};
  try { t = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {}); } catch (e) { t = {}; }
  const ok = new Set(ids), out = {};
  let sum = 0;
  for (const [k, v] of Object.entries(t)) {
    const s = Math.max(0, Math.floor(Number(v) || 0));
    if (!ok.has(k) || !s) continue;
    out[k] = s; sum += s;
  }
  if (maxSec && sum > maxSec) { const f = maxSec / sum; for (const k in out) out[k] = Math.floor(out[k] * f); }
  return out;
}

// Chuyển trạng thái bài thi theo thao tác của giám thị. Trả về các trường cần ghi (hoặc lỗi).
// s: phiên thi { status, deadlineMs, remainingMs }, now: mili giây.
function proctorTransition(s, action, now, extra = {}) {
  const st = s.status;
  if (action === "pause") {
    if (st !== "doing") return { error: "Chỉ tạm dừng được bài đang làm." };
    return { set: { status: "paused", remainingMs: Math.max(0, s.deadlineMs - now), pausedAt: now } };
  }
  if (action === "resume") {
    if (st !== "paused") return { error: "Bài thi không ở trạng thái tạm dừng." };
    return { set: { status: "doing", deadlineMs: now + (s.remainingMs || 0), allowTransfer: false } };
  }
  if (action === "transfer") {
    if (st !== "doing" && st !== "paused") return { error: "Chỉ đổi máy cho bài đang làm." };
    const remainingMs = st === "doing" ? Math.max(0, s.deadlineMs - now) : (s.remainingMs || 0);
    return { set: { status: "paused", remainingMs, pausedAt: now, allowTransfer: true } };
  }
  if (action === "extend") {
    const m = Math.max(1, Math.min(60, Number(extra.minutes) || 5));
    if (st === "doing") return { set: { deadlineMs: s.deadlineMs + m * 60000 }, minutes: m };
    if (st === "paused") return { set: { remainingMs: (s.remainingMs || 0) + m * 60000 }, minutes: m };
    return { error: "Chỉ cộng giờ cho bài đang làm." };
  }
  if (action === "suspend") {
    if (!["doing", "paused", "waiting"].includes(st)) return { error: "Bài thi đã kết thúc." };
    const reason = String(extra.reason || "").trim();
    if (reason.length < 3) return { error: "Cần ghi lý do đình chỉ." };
    return { set: { status: "suspended", suspendReason: reason.slice(0, 500) }, finish: "suspended" };
  }
  return { error: "Thao tác không hợp lệ." };
}

// Học sinh vào phòng từ một máy: quyết định được vào hay không, và trạng thái mới.
function joinDecision(s, deviceId, now, durationMs, roomReleased) {
  if (!s) return roomReleased ? { create: "doing" } : { create: "waiting" };
  if (s.status === "waiting") return roomReleased ? { set: { status: "doing", deadlineMs: now + durationMs, deviceId } } : { waiting: true };
  if (s.status === "doing") {
    if (s.deviceId && deviceId && s.deviceId !== deviceId) return { error: "Bài thi của em đang mở trên một máy khác. Báo giám thị nếu cần đổi máy." };
    return { set: s.deviceId ? {} : { deviceId } };
  }
  if (s.status === "paused") {
    if (s.allowTransfer && deviceId && deviceId !== s.deviceId) {
      return { set: { status: "doing", deadlineMs: now + (s.remainingMs || 0), deviceId, allowTransfer: false, transfers: (s.transfers || 0) + 1 }, transferred: true };
    }
    if (s.deviceId && deviceId && s.deviceId !== deviceId) return { error: "Bài thi đang tạm dừng trên máy khác. Chờ giám thị cho đổi máy." };
    return { paused: true };
  }
  return { error: "Em đã kết thúc bài thi này." };
}

module.exports = {
  seedOf, shuffled, blocks, optionShufflable, basePapers, variantOf, maDe, paperFor, toOriginal, strip,
  penaltyPct, graceMs, released, cleanTiming, proctorTransition, joinDecision
};
