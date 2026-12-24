// Phiên đăng nhập và thiết bị: hạn chế một tài khoản dùng cho nhiều người.
//   Học sinh: 1 phiên hoạt động (đăng nhập máy mới → máy cũ tự thoát), tối đa 3 thiết bị (thiết bị 30 ngày không dùng thì bỏ).
//   Tài khoản miễn phí: 1 phiên, 2 thiết bị.
//   Giáo viên, quản lý: 2 phiên, không giới hạn thiết bị.
//   Mạng của trường (≥ 15 tài khoản cùng trường đăng nhập trong 7 ngày trên một IP): thiết bị ở đó không tính vào giới hạn.
//   Đang làm bài thi trên máy khác: không cho đăng nhập máy mới (giám thị bấm “Cho đổi máy” thì được), để không ai đẩy học sinh ra.
//   Không tự khóa tài khoản: chỉ đánh dấu “nghi dùng chung” để người quản lý xem.
"use strict";
const crypto = require("crypto");
const fsShim = require("./shims/firestore.js");
const { HttpsError } = require("./shims/index.js");

const LIMITS = { student: { sessions: 1, devices: 3 }, free: { sessions: 1, devices: 2 }, other: { sessions: 2, devices: Infinity },
  deviceDays: 30, removeDays: 30, sharedAccounts: 15, sharedDays: 7, examFreshSec: 120, flagSwitches: 6, flagRejects: 3 };
const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  sid        text PRIMARY KEY,
  uid        text NOT NULL,
  device     text NOT NULL,
  ip         text,
  ua         text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  end_reason text
);
CREATE INDEX IF NOT EXISTS sessions_uid_idx ON sessions (uid, created_at);
CREATE INDEX IF NOT EXISTS sessions_ip_idx ON sessions (ip, created_at);
CREATE TABLE IF NOT EXISTS devices (
  uid        text NOT NULL,
  device     text NOT NULL,
  ip         text,
  ua         text,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (uid, device)
);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS device_removed_at timestamptz;
`;
const shortId = d => crypto.createHash("sha256").update(d).digest("hex").slice(0, 12);
function deviceLabel(ua = "") {
  const os = /Windows/.test(ua) ? "Windows" : /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android"
    : /CrOS/.test(ua) ? "Chromebook" : /Mac OS X/.test(ua) ? "máy Mac" : /Linux/.test(ua) ? "Linux" : "Thiết bị khác";
  const br = /SEB\//.test(ua) ? "Safe Exam Browser" : /Edg\//.test(ua) ? "Edge" : /coc_coc/i.test(ua) ? "Cốc Cốc" : /OPR\//.test(ua) ? "Opera"
    : /Firefox\//.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${os} · ${br}` : os;
}
// Người gọi quản lý được tài khoản đích (như canManage(..., "reset") ở functions/shared.js).
function canManage(c, t) {
  if (!c || !t) return false;
  if (c.role === "admin") return true;
  if (c.role === "province") return !!c.provinceId && t.provinceId === c.provinceId && ["principal", "teacher", "student"].includes(t.role);
  if (c.role === "principal") return !!c.schoolId && t.schoolId === c.schoolId && ["teacher", "student"].includes(t.role);
  if (c.role === "teacher") return !!c.schoolId && t.role === "student" && t.schoolId === c.schoolId && !!c.className && t.className === c.className;
  return false;
}

class LoginRefused extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }

class Sessions {
  constructor(store, { sessionHours = 12 } = {}) { this.store = store; this.hours = sessionHours; this.seen = new Map(); this.queue = new Map(); }
  async init() { await this.store.pool.query(SCHEMA); await this.cleanup(); }
  // Dữ liệu thiết bị, địa chỉ mạng chỉ giữ 90 ngày.
  async cleanup() {
    await this.store.pool.query("DELETE FROM sessions WHERE created_at < now() - interval '90 days'");
    await this.store.pool.query("DELETE FROM devices WHERE last_seen < now() - interval '90 days'");
  }
  async profile(uid) { const r = await this.store.get(null, "users/" + uid); return r ? r.data : null; }
  limits(role) { return LIMITS[role === "student" || role === "free" ? role : "other"]; }
  clientInfo(req, ip, device) {
    const ua = String(req.headers["user-agent"] || "").slice(0, 200);
    const d = String(device || "").replace(/[^\w-]/g, "").slice(0, 64);
    return { ip, ua, device: d || "ua-" + shortId(ua + "|" + ip) };
  }

  async sharedIps(ips) {
    ips = [...new Set(ips.filter(Boolean))];
    if (!ips.length) return new Set();
    const r = await this.store.pool.query(
      `SELECT s.ip FROM sessions s JOIN docs d ON d.path = 'users/' || s.uid
       WHERE s.ip = ANY($1) AND s.created_at > now() - make_interval(days => $2) AND coalesce(d.data->>'schoolId','') <> ''
       GROUP BY s.ip, d.data->>'schoolId' HAVING count(DISTINCT s.uid) >= $3`, [ips, LIMITS.sharedDays, LIMITS.sharedAccounts]);
    return new Set(r.rows.map(x => x.ip));
  }
  async devicesOf(uid) {
    const { rows } = await this.store.pool.query(
      "SELECT * FROM devices WHERE uid = $1 AND last_seen > now() - make_interval(days => $2) ORDER BY last_seen DESC", [uid, LIMITS.deviceDays]);
    const shared = await this.sharedIps(rows.map(r => r.ip));
    return rows.map(r => ({ ...r, school: shared.has(r.ip) }));
  }
  view(d, current) {
    return { id: shortId(d.device), label: deviceLabel(d.ua), firstSeen: d.first_seen.toISOString(), lastSeen: d.last_seen.toISOString(),
      school: !!d.school, current: d.device === current };
  }
  async nextRemoveAt(uid) {
    const r = (await this.store.pool.query("SELECT device_removed_at FROM accounts WHERE uid = $1", [uid])).rows[0];
    const t = r && r.device_removed_at ? r.device_removed_at.getTime() + LIMITS.removeDays * 86400000 : 0;
    return t > Date.now() ? new Date(t).toISOString() : null;
  }
  async active(uid) {
    return (await this.store.pool.query("SELECT * FROM sessions WHERE uid = $1 AND ended_at IS NULL AND created_at > now() - make_interval(secs => $2) ORDER BY last_seen DESC",
      [uid, this.hours * 3600])).rows;
  }
  // Bài thi đang làm trên một máy khác còn hoạt động (chưa được giám thị cho đổi máy).
  async examElsewhere(uid, device, others) {
    const fresh = others.filter(s => s.device !== device && Date.now() - s.last_seen.getTime() < LIMITS.examFreshSec * 1000);
    if (!fresh.length) return false;
    const rows = await this.store.query(null, { coll: "examSessions", where: [["uid", "==", uid], ["status", "in", ["waiting", "doing", "paused"]]], orderBy: [], limit: 50 });
    const ms = t => (t && t.toMillis ? t.toMillis() : 0), now = Date.now();
    return rows.some(({ data: s }) => {
      if (s.allowTransfer || !s.deviceId || s.deviceId === device || !fresh.some(x => x.device === s.deviceId)) return false;
      return s.status === "doing" ? ms(s.deadline) > now : ms(s.joinedAt) > now - 6 * 3600000;
    });
  }

  // Mở phiên khi đã đúng mật khẩu. info = { ip, ua, device }. Trả về mã phiên; ném LoginRefused nếu không được vào.
  // Các lần đăng nhập cùng một tài khoản chạy lần lượt: hai máy vào cùng lúc vẫn chỉ còn đúng số phiên cho phép.
  open(uid, info, opts = {}) {
    const run = (this.queue.get(uid) || Promise.resolve()).catch(() => {}).then(() => this.openNow(uid, info, opts));
    this.queue.set(uid, run);
    const done = () => { if (this.queue.get(uid) === run) this.queue.delete(uid); };
    run.then(done, done);
    return run;
  }
  async openNow(uid, info, { removeDevice } = {}) {
    const p = await this.profile(uid), role = p ? p.role : "", lim = this.limits(role);
    // Đọc, xét trước; chỉ giữ kết nối cơ sở dữ liệu cho phần ghi (cả trường đăng nhập một lúc không chờ nhau).
    const live = await this.active(uid), steps = [];
    const c = { query: (...a) => steps.push(a) };
    if (role === "student" && await this.examElsewhere(uid, info.device, live)) {
      await this.log(uid, p, info, "account.examBlocked", false);
      throw new LoginRefused("auth/exam-in-progress", "Tài khoản đang làm bài thi trên một máy khác. Nếu cần đổi máy, báo giám thị bấm “Cho đổi máy”.");
    }
    if (lim.devices !== Infinity) {
      const all = await this.devicesOf(uid);
      const here = (await this.sharedIps([info.ip])).has(info.ip);
      const counted = all.filter(d => !d.school);
      if (!here && !counted.some(d => d.device === info.device) && counted.length >= lim.devices) {
        const next = await this.nextRemoveAt(uid);
        const pick = removeDevice && !next && counted.find(d => shortId(d.device) === String(removeDevice));
        if (!pick) {
          await this.log(uid, p, info, "account.deviceLimit", false);
          throw new LoginRefused("auth/device-limit", `Tài khoản đã dùng đủ ${lim.devices} thiết bị. ` + (next
            ? `Em đã tự gỡ một thiết bị trong tháng này; nhờ giáo viên gỡ giúp, hoặc chờ đến ${new Date(next).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.`
            : "Chọn một thiết bị không dùng nữa để gỡ (mỗi tháng được tự gỡ 1 thiết bị)."),
            { devices: counted.map(d => this.view(d)), canRemove: !next });
        }
        c.query("DELETE FROM devices WHERE uid = $1 AND device = $2", [uid, pick.device]);
        c.query("UPDATE sessions SET ended_at = now(), end_reason = 'removed' WHERE uid = $1 AND device = $2 AND ended_at IS NULL", [uid, pick.device]);
        c.query("UPDATE accounts SET device_removed_at = now() WHERE uid = $1", [uid]);
      }
    }
    c.query("UPDATE sessions SET ended_at = now(), end_reason = 'relogin' WHERE uid = $1 AND device = $2 AND ended_at IS NULL", [uid, info.device]);
    const drop = live.filter(s => s.device !== info.device).slice(lim.sessions - 1).map(s => s.sid);
    if (drop.length) c.query("UPDATE sessions SET ended_at = now(), end_reason = 'replaced' WHERE sid = ANY($1) AND ended_at IS NULL", [drop]);
    const sid = crypto.randomBytes(18).toString("base64url");
    c.query("INSERT INTO sessions (sid, uid, device, ip, ua) VALUES ($1,$2,$3,$4,$5)", [sid, uid, info.device, info.ip, info.ua]);
    c.query(`INSERT INTO devices (uid, device, ip, ua) VALUES ($1,$2,$3,$4)
      ON CONFLICT (uid, device) DO UPDATE SET ip = EXCLUDED.ip, ua = EXCLUDED.ua, last_seen = now()`, [uid, info.device, info.ip, info.ua]);
    const k = await this.store.pool.connect();
    try { await k.query("BEGIN"); for (const a of steps) await k.query(...a); await k.query("COMMIT"); }
    catch (e) { await k.query("ROLLBACK").catch(() => {}); throw e; }
    finally { k.release(); }
    return sid;
  }
  // null nếu phiên còn dùng được; ngược lại là lí do đã kết thúc.
  async check(uid, sid) {
    const r = sid ? (await this.store.pool.query("SELECT ended_at, end_reason FROM sessions WHERE sid = $1 AND uid = $2", [sid, uid])).rows[0] : null;
    if (!r) return "unknown";
    if (r.ended_at) return r.end_reason || "ended";
    const now = Date.now();
    if (now - (this.seen.get(sid) || 0) > 45000) {
      if (this.seen.size > 50000) this.seen.clear();
      this.seen.set(sid, now);
      await this.store.pool.query(`WITH s AS (UPDATE sessions SET last_seen = now() WHERE sid = $1 RETURNING uid, device)
        UPDATE devices d SET last_seen = now() FROM s WHERE d.uid = s.uid AND d.device = s.device`, [sid]);
    }
    return null;
  }
  // Phiên mới cho đúng máy của phiên cũ (sau khi đổi mật khẩu).
  async renew(oldSid) {
    const sid = crypto.randomBytes(18).toString("base64url");
    await this.store.pool.query("INSERT INTO sessions (sid, uid, device, ip, ua) SELECT $2, uid, device, ip, ua FROM sessions WHERE sid = $1", [oldSid, sid]);
    return sid;
  }
  async end(uid, reason, { sid, exceptSid, device } = {}) {
    await this.store.pool.query(`UPDATE sessions SET ended_at = now(), end_reason = $2 WHERE uid = $1 AND ended_at IS NULL
      AND ($3::text IS NULL OR sid = $3) AND ($4::text IS NULL OR sid <> $4) AND ($5::text IS NULL OR device = $5)`,
      [uid, reason, sid || null, exceptSid || null, device || null]);
  }
  async log(uid, p, info, type, ok, data = {}) {
    await fsShim.getFirestore().collection("auditLogs").add({ at: fsShim.FieldValue.serverTimestamp(), type, ok, uid, name: p ? p.name || "" : "",
      role: p ? p.role || "" : "", username: p ? p.username || "" : "", schoolId: p ? p.schoolId || "" : "", provinceId: p ? p.provinceId || "" : "",
      className: p ? p.className || "" : "", examId: null, data, ip: info.ip || "", ua: info.ua || "" }).catch(e => console.error("log", e));
  }

  // ---------- Gọi từ giao diện qua call(tên, dữ liệu); s = { uid, sid, device }, info = { ip, ua } ----------
  async targetFor(s, uid) {
    const [c, t] = await Promise.all([this.profile(s.uid), this.profile(String(uid || ""))]);
    if (!t || uid === s.uid || !canManage(c, t)) throw new HttpsError("permission-denied", "Không có quyền quản lý tài khoản này.");
    return { c, t };
  }
  handlers() {
    return {
      mySecurity: async s => {
        const p = await this.profile(s.uid), lim = this.limits(p && p.role), cur = (await this.active(s.uid)).find(x => x.sid === s.sid);
        const ds = await this.devicesOf(s.uid);
        return { devices: ds.map(d => this.view(d, cur && cur.device)), maxDevices: lim.devices === Infinity ? 0 : lim.devices, maxSessions: lim.sessions,
          sessions: (await this.active(s.uid)).length, nextRemoveAt: lim.devices === Infinity ? null : await this.nextRemoveAt(s.uid) };
      },
      // Đăng xuất: không có uid → mọi máy khác của chính mình; có uid → mọi máy của tài khoản cấp dưới.
      endSessions: async (s, d, info) => {
        if (d.uid && d.uid !== s.uid) {
          const { c, t } = await this.targetFor(s, d.uid);
          await this.end(d.uid, "signed_out");
          await this.log(s.uid, c, info, "account.signOutAll", true, { target: d.uid, username: t.username || "" });
          return { ok: true };
        }
        const live = await this.active(s.uid), cur = live.find(x => x.sid === s.sid);
        if (await this.examElsewhere(s.uid, cur ? cur.device : "", live)) throw new HttpsError("failed-precondition", "Tài khoản đang làm bài thi trên máy khác, chưa đăng xuất được.");
        await this.end(s.uid, "signed_out", { exceptSid: s.sid });
        return { ok: true };
      },
      removeDevice: async (s, d, info) => {
        const uid = d.uid && d.uid !== s.uid ? String(d.uid) : s.uid, own = uid === s.uid;
        const m = own ? null : await this.targetFor(s, uid);
        const dev = (await this.devicesOf(uid)).find(x => shortId(x.device) === String(d.device || ""));
        if (!dev) throw new HttpsError("not-found", "Không có thiết bị này.");
        if (own) {
          const live = await this.active(uid), cur = live.find(x => x.sid === s.sid);
          if (cur && cur.device === dev.device) throw new HttpsError("failed-precondition", "Đây là máy đang dùng, không gỡ được.");
          const p = await this.profile(uid);
          if (this.limits(p && p.role).devices !== Infinity && !dev.school) {
            if (await this.nextRemoveAt(uid)) throw new HttpsError("failed-precondition", "Mỗi tháng chỉ tự gỡ được 1 thiết bị. Nhờ giáo viên gỡ giúp nếu cần.");
            if (await this.examElsewhere(uid, cur ? cur.device : "", live)) throw new HttpsError("failed-precondition", "Tài khoản đang làm bài thi trên máy khác.");
            await this.store.pool.query("UPDATE accounts SET device_removed_at = now() WHERE uid = $1", [uid]);
          }
        }
        await this.store.pool.query("DELETE FROM devices WHERE uid = $1 AND device = $2", [uid, dev.device]);
        await this.end(uid, "removed", { device: dev.device });
        if (m) await this.log(s.uid, m.c, info, "account.removeDevice", true, { target: uid, username: m.t.username || "", device: deviceLabel(dev.ua) });
        return { ok: true };
      },
      // Tình trạng của các tài khoản cấp dưới, kèm dấu hiệu nghi dùng chung. { uids: [...] } → { [uid]: {...} }
      accountSecurity: async (s, d) => {
        const c = await this.profile(s.uid), out = {};
        const uids = [...new Set((Array.isArray(d.uids) ? d.uids : []).map(String))].slice(0, 1000);
        const prof = await this.store.pool.query("SELECT id, data FROM docs WHERE path = ANY($1)", [uids.map(u => "users/" + u)]);
        const ok = prof.rows.filter(r => r.id !== s.uid && canManage(c, r.data)).map(r => r.id);
        if (!ok.length) return out;
        const [sw, dv, rj] = await Promise.all([
          this.store.pool.query("SELECT uid, ip FROM sessions WHERE uid = ANY($1) AND end_reason = 'replaced' AND ended_at > now() - interval '24 hours'", [ok]),
          this.store.pool.query("SELECT * FROM devices WHERE uid = ANY($1) AND last_seen > now() - make_interval(days => $2) ORDER BY last_seen DESC", [ok, LIMITS.deviceDays]),
          this.store.pool.query(`SELECT data->>'uid' AS uid, count(*)::int AS n FROM docs WHERE coll = 'auditLogs' AND data @> '{"type":"account.deviceLimit"}'
            AND data->>'uid' = ANY($1) AND create_time > now() - interval '7 days' GROUP BY 1`, [ok])]);
        const shared = await this.sharedIps([...sw.rows, ...dv.rows].map(r => r.ip));
        for (const u of ok) out[u] = { devices: [], switches: 0, rejects: 0, reasons: [] };
        for (const r of sw.rows) if (!shared.has(r.ip)) out[r.uid].switches++;
        for (const r of dv.rows) out[r.uid].devices.push(this.view({ ...r, school: shared.has(r.ip) }));
        for (const r of rj.rows) out[r.uid].rejects = r.n;
        for (const o of Object.values(out)) {
          if (o.switches >= LIMITS.flagSwitches) o.reasons.push(`đổi máy ${o.switches} lần trong 24 giờ`);
          if (o.rejects >= LIMITS.flagRejects) o.reasons.push(`${o.rejects} lần bị chặn vì quá số thiết bị trong 7 ngày`);
        }
        return out;
      }
    };
  }
}
module.exports = { Sessions, LoginRefused, LIMITS, deviceLabel };
