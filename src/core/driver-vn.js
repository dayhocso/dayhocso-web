// Bộ kết nối tới máy chủ dayhocso trên hạ tầng trong nước (server/ trong kho mã): cùng hợp đồng với
// driver-firebase.js (xem docs/tang-du-lieu.md), giao tiếp qua /api. Theo dõi thay đổi (onSnapshot) bằng hỏi lại định kì.
import { deviceId } from "./device-id.js";
export const NAME = "vn";
const API = (typeof window !== "undefined" && window.DHS_API) || "/api";
const POLL_MS = 4000;
const TOKEN_KEY = "dhs-token";

// ---------- Thời điểm ----------
export class Timestamp {
  constructor(seconds, nanoseconds = 0) { this.seconds = seconds; this.nanoseconds = nanoseconds; }
  static fromMillis(ms) { const s = Math.floor(ms / 1000); return new Timestamp(s, Math.round((ms - s * 1000) * 1e6)); }
  static fromDate(d) { return Timestamp.fromMillis(d.getTime()); }
  static now() { return Timestamp.fromMillis(Date.now()); }
  toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
  toDate() { return new Date(this.toMillis()); }
  isEqual(o) { return o instanceof Timestamp && o.toMillis() === this.toMillis(); }
  valueOf() { return String(this.toMillis()).padStart(16, "0"); }
}
const SERVER_TS = { __serverTimestamp: true };
export const serverTimestamp = () => SERVER_TS;

// Giá trị JS → JSON gửi đi; JSON nhận về → giá trị JS.
function enc(v) {
  if (v === SERVER_TS) return { $serverTimestamp: true };
  if (v instanceof Timestamp) return { $ts: v.toDate().toISOString() };
  if (v instanceof Date) return { $ts: v.toISOString() };
  if (v && v.type === "document" && v.path) return { $ref: v.path };
  if (Array.isArray(v)) return v.map(enc);
  if (v && typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = enc(x); return o; }
  return v;
}
function dec(v) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(dec);
  const ks = Object.keys(v);
  if (ks.length === 1 && ks[0] === "$ts") return Timestamp.fromDate(new Date(v.$ts));
  if (ks.length === 1 && ks[0] === "$ref") return doc(db, v.$ref);
  if (ks.length === 1 && ks[0] === "$bytes") return Uint8Array.from(atob(v.$bytes), c => c.charCodeAt(0));
  const o = {}; for (const [k, x] of Object.entries(v)) o[k] = dec(x); return o;
}

// ---------- Gọi máy chủ ----------
let token = null;
try { token = localStorage.getItem(TOKEN_KEY); } catch (e) { /* không có localStorage */ }
function setToken(t) { token = t; try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* bỏ qua */ } }
// Phiên bị kết thúc từ nơi khác: về trang đăng nhập, kèm lí do.
const ENDED = {
  replaced: "Tài khoản vừa đăng nhập trên máy khác nên máy này đã thoát. Nếu không phải em, hãy đăng nhập lại và đổi mật khẩu ngay.",
  signed_out: "Phiên đăng nhập trên máy này đã được đăng xuất từ xa.",
  removed: "Thiết bị này đã bị gỡ khỏi tài khoản.",
  password: "Mật khẩu vừa được thay đổi. Đăng nhập lại bằng mật khẩu mới.",
  disabled: "Tài khoản đã bị khóa."
};
function kicked(reason) {
  if (!token) return;
  setToken(null);
  try { sessionStorage.removeItem("dhs-login"); if (ENDED[reason]) sessionStorage.setItem("dhs-notice", ENDED[reason]); } catch (e) { /* bỏ qua */ }
  setUser(null);
}
async function post(route, body) {
  let r;
  const sent = token;
  try {
    r = await fetch(`${API}/${route}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body || {}) });
  } catch (e) { const er = new Error("Không có kết nối mạng."); er.code = "auth/network-request-failed"; throw er; }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const er = new Error((j.error && j.error.message) || `Lỗi máy chủ (${r.status})`);
    er.code = (j.error && j.error.status) || "internal";
    er.details = j.error && j.error.details;
    if (r.status === 401 && !route.startsWith("auth/") && sent === token) kicked(er.details && er.details.reason);
    throw er;
  }
  return j;
}

// ---------- Tham chiếu, truy vấn ----------
export const db = { name: "vn" };
export const app = { name: "vn" };
const join = parts => parts.flatMap(p => String(p).split("/")).filter(Boolean);
const autoId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), b => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[b % 62]).join("");
export function doc(base, ...parts) {
  const segs = base && base.type === "collection" ? [...base.segs, ...(parts.length ? join(parts) : [autoId()])] : join(parts);
  if (segs.length % 2) throw new Error("Đường dẫn tài liệu phải có số đoạn chẵn: " + segs.join("/"));
  return { type: "document", segs, id: segs.at(-1), path: segs.join("/") };
}
export function collection(base, ...parts) {
  const segs = base && base.type === "document" ? [...base.segs, ...join(parts)] : join(parts);
  if (!(segs.length % 2)) throw new Error("Đường dẫn bộ sưu tập phải có số đoạn lẻ: " + segs.join("/"));
  return { type: "collection", segs, id: segs.at(-1), path: segs.join("/"), constraints: [] };
}
export const where = (field, op, value) => ({ kind: "where", field, op, value });
export const orderBy = (field, dir = "asc") => ({ kind: "orderBy", field, dir });
export const limit = n => ({ kind: "limit", n });
export const startAfter = snap => ({ kind: "startAfter", snap });
export function query(ref, ...constraints) { return { ...ref, type: "query", constraints: [...(ref.constraints || []), ...constraints] }; }

function docSnap(ref, j) {
  const data = j && j.exists !== false && j.data ? dec(j.data) : undefined;
  return {
    id: ref.id, ref, exists: () => data !== undefined,
    data: () => (data === undefined ? undefined : dec(enc(data))),
    get: f => (data === undefined ? undefined : f.split(".").reduce((o, k) => (o == null ? undefined : o[k]), data)),
    metadata: { hasPendingWrites: false, fromCache: false }
  };
}
const querySpec = q => {
  const c = q.constraints || [];
  const after = c.find(x => x.kind === "startAfter");
  const lim = c.find(x => x.kind === "limit");
  return {
    coll: q.path,
    where: c.filter(x => x.kind === "where").map(x => [x.field, x.op, enc(x.value)]),
    orderBy: c.filter(x => x.kind === "orderBy").map(x => [x.field, x.dir]),
    limit: lim ? lim.n : undefined,
    after: after ? after.snap.ref.path : undefined
  };
};
function querySnap(j) {
  const docs = (j.docs || []).map(d => docSnap(doc(db, d.path), { exists: true, data: d.data }));
  return { docs, size: docs.length, empty: !docs.length, forEach: fn => docs.forEach(fn), metadata: { fromCache: false } };
}

export async function getDoc(ref) { return docSnap(ref, await post("db/get", { path: ref.path })); }
export async function getDocs(q) { return querySnap(await post("db/query", querySpec(q))); }
async function write(ops) { await post("db/write", { ops }); pollSoon(); }
export async function setDoc(ref, data, opts = {}) { await write([{ op: "set", path: ref.path, data: enc(data), merge: !!opts.merge }]); }
export async function updateDoc(ref, data) { await write([{ op: "update", path: ref.path, data: enc(data) }]); }
export async function addDoc(collRef, data) { const ref = doc(collRef); await write([{ op: "set", path: ref.path, data: enc(data) }]); return ref; }
export async function deleteDoc(ref) { await write([{ op: "delete", path: ref.path }]); }
export function writeBatch() {
  const ops = [];
  return {
    set(ref, data, opts = {}) { ops.push({ op: "set", path: ref.path, data: enc(data), merge: !!opts.merge }); return this; },
    update(ref, data) { ops.push({ op: "update", path: ref.path, data: enc(data) }); return this; },
    delete(ref) { ops.push({ op: "delete", path: ref.path }); return this; },
    commit() { return ops.length ? write(ops.splice(0)) : Promise.resolve(); }
  };
}

// ---------- Theo dõi thay đổi: hỏi lại định kì ----------
const watchers = new Set();
let pollTimer = null;
function pollSoon() { for (const w of watchers) w.kick(); }
export function onSnapshot(ref, next, error) {
  let last = null, stopped = false, busy = false;
  const run = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      const j = ref.type === "document" ? await post("db/get", { path: ref.path }) : await post("db/query", querySpec(ref));
      const key = JSON.stringify(j);
      if (key !== last) { last = key; next(ref.type === "document" ? docSnap(ref, j) : querySnap(j)); }
    } catch (e) { if (error) error(e); }
    finally { busy = false; }
  };
  const w = { kick: () => setTimeout(run, 50) };
  watchers.add(w);
  run();
  const t = setInterval(run, POLL_MS);
  return () => { stopped = true; clearInterval(t); watchers.delete(w); };
}

// ---------- Đăng nhập ----------
export const auth = { currentUser: null };
const authListeners = new Set();
let ready = false;
function makeUser(u) {
  return u && { uid: u.uid, email: u.email, providerData: u.providerData || [{ providerId: "password" }],
    metadata: u.metadata || {},
    delete: async () => { const e = new Error("Xóa tài khoản do quản trị thực hiện."); e.code = "auth/operation-not-allowed"; throw e; } };
}
function setUser(u) { auth.currentUser = u; for (const l of [...authListeners]) l(u); }
const restored = (async () => {
  if (!token) return;
  try { const j = await post("auth/me"); auth.currentUser = makeUser(j.user); if (!j.user) kicked(j.ended); }
  catch (e) { if (e.code === "unauthenticated") setToken(null); }
})().finally(() => { ready = true; });
export function onAuthStateChanged(_auth, cb) {
  authListeners.add(cb);
  restored.then(() => cb(auth.currentUser));
  return () => authListeners.delete(cb);
}
// Hỏi lại phiên mỗi phút và khi quay lại trang: máy bị thay thế thoát ngay cả khi đang xem bài.
async function heartbeat() {
  if (!token || !auth.currentUser) return;
  const sent = token;
  try { const j = await post("auth/me"); if (!j.user && sent === token) kicked(j.ended); } catch (e) { /* mất mạng: thử lại lần sau */ }
}
if (typeof document !== "undefined") {
  setInterval(heartbeat, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) heartbeat(); });
}
export async function loginEmail(email, password, { removeDevice } = {}) {
  const j = await post("auth/login", { email, password, deviceId: deviceId(), removeDevice });
  setToken(j.token);
  const user = makeUser(j.user);
  setUser(user);
  return { user };
}
export async function logout() { if (token) await post("auth/logout").catch(() => null); setToken(null); setUser(null); }
let pendingOld = null;
export async function reauthenticate(password) { pendingOld = password; }
export async function updatePassword(_user, newPassword) {
  const j = await post("auth/password", { oldPassword: pendingOld, newPassword });
  pendingOld = null;
  setToken(j.token);
}
const noGoogle = () => { const e = new Error("Máy chủ này chưa hỗ trợ đăng nhập bằng Google; dùng tên đăng nhập và mật khẩu."); e.code = "auth/operation-not-allowed"; return e; };
export async function loginGoogle() { throw noGoogle(); }
export const hasPendingGoogle = () => false;
export async function linkPendingGoogle() { return false; }

// ---------- Tự đăng ký, quên mật khẩu, Google (server/src/signup.js) ----------
const enter = j => { if (j.token) { setToken(j.token); setUser(makeUser(j.user)); } return j; };
export const signup = {
  schools: q => fetch(`${API}/truong?${new URLSearchParams(q)}`).then(r => { if (!r.ok) throw new Error("Chưa tải được danh sách trường."); return r.json(); }),
  config: () => fetch(`${API}/config`).then(r => r.json()).catch(() => ({})),
  register: d => post("auth/register", d),
  verify: d => post("auth/register/verify", { ...d, deviceId: deviceId() }).then(enter),
  reset: d => post("auth/reset", d),
  resetVerify: d => post("auth/reset/verify", d),
  parent: d => post("auth/parent", d),
  googleUrl: API + "/auth/google/start",
  google: d => post("auth/google/finish", { ...d, deviceId: deviceId() }).then(enter)
};

// ---------- Hàm máy chủ ----------
export async function call(name, data) {
  try { return dec((await post("call/" + name, { data: enc(data === undefined ? null : data) })).result); }
  catch (e) { if (e.code && !String(e.code).startsWith("functions/") && !String(e.code).startsWith("auth/")) e.code = "functions/" + e.code; throw e; }
}
export const isReady = () => ready;
