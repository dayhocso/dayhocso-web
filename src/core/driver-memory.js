// Bộ dữ liệu trong bộ nhớ: cài đặt đúng "hợp đồng" của tầng dữ liệu (xem docs/tang-du-lieu.md)
// mà không cần Firebase. Dùng cho kiểm thử tự động (Node, trình duyệt) và làm khuôn
// cho bộ kết nối máy chủ trong nước sau này. Không lưu gì lâu dài; không kiểm quyền.
export const NAME = "memory";

// ---------- Thời điểm ----------
export class Timestamp {
  constructor(seconds, nanoseconds = 0) { this.seconds = seconds; this.nanoseconds = nanoseconds; }
  static fromMillis(ms) { return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); }
  static fromDate(d) { return Timestamp.fromMillis(d.getTime()); }
  static now() { return Timestamp.fromMillis(Date.now()); }
  toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
  toDate() { return new Date(this.toMillis()); }
  isEqual(o) { return o instanceof Timestamp && o.seconds === this.seconds && o.nanoseconds === this.nanoseconds; }
  valueOf() { return String(this.toMillis()).padStart(16, "0"); }
}
const SERVER_TS = Symbol("serverTimestamp");
export const serverTimestamp = () => SERVER_TS;

// ---------- Kho ----------
const store = new Map(); // "coll/id/sub/id" -> object
export const db = { name: "memory" };
export const app = { name: "memory" };

const clone = v => {
  if (v instanceof Timestamp) return new Timestamp(v.seconds, v.nanoseconds);
  if (v instanceof Date) return Timestamp.fromDate(v);
  if (Array.isArray(v)) return v.map(clone);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
  return v;
};
const resolve = (v, now) => {
  if (v === SERVER_TS) return now;
  if (v instanceof Timestamp || v instanceof Date) return clone(v);
  if (Array.isArray(v)) return v.map(x => resolve(x, now));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(x, now)]));
  return v;
};

let autoId = 0;
const newId = () => "m" + Date.now().toString(36) + (++autoId).toString(36) + Math.random().toString(36).slice(2, 6);

// ---------- Tham chiếu ----------
const join = parts => parts.flatMap(p => String(p).split("/")).filter(Boolean);
export function doc(base, ...parts) {
  let segs;
  if (base && base.type === "collection") segs = [...base.segs, ...(parts.length ? join(parts) : [newId()])];
  else segs = join(parts);
  if (segs.length % 2) throw new Error("Đường dẫn tài liệu phải có số đoạn chẵn: " + segs.join("/"));
  return { type: "document", segs, id: segs.at(-1), path: segs.join("/") };
}
export function collection(base, ...parts) {
  const segs = base && base.type === "document" ? [...base.segs, ...join(parts)] : join(parts);
  if (!(segs.length % 2)) throw new Error("Đường dẫn bộ sưu tập phải có số đoạn lẻ: " + segs.join("/"));
  return { type: "collection", segs, id: segs.at(-1), path: segs.join("/"), constraints: [] };
}

// ---------- Truy vấn ----------
export const where = (field, op, value) => ({ kind: "where", field, op, value });
export const orderBy = (field, dir = "asc") => ({ kind: "orderBy", field, dir });
export const limit = n => ({ kind: "limit", n });
export const startAfter = snap => ({ kind: "startAfter", snap });
export function query(ref, ...constraints) {
  return { ...ref, type: "query", constraints: [...(ref.constraints || []), ...constraints] };
}

const getField = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
const key = v => (v instanceof Timestamp ? v.toMillis() : v);
const same = (a, b) => (a instanceof Timestamp && b instanceof Timestamp ? a.isEqual(b) : key(a) === key(b));
function test(data, { field, op, value }) {
  const x = getField(data, field);
  switch (op) {
    case "==": return same(x, value);
    case "!=": return x !== undefined && !same(x, value);
    case "<": return x !== undefined && key(x) < key(value);
    case "<=": return x !== undefined && key(x) <= key(value);
    case ">": return x !== undefined && key(x) > key(value);
    case ">=": return x !== undefined && key(x) >= key(value);
    case "in": return value.some(v => same(x, v));
    case "not-in": return x !== undefined && !value.some(v => same(x, v));
    case "array-contains": return Array.isArray(x) && x.some(v => same(v, value));
    case "array-contains-any": return Array.isArray(x) && x.some(v => value.some(w => same(v, w)));
    default: throw new Error("Phép so sánh chưa hỗ trợ: " + op);
  }
}
const cmp = (a, b) => {
  const x = key(a), y = key(b);
  if (x === y) return 0;
  if (x === undefined) return -1;
  if (y === undefined) return 1;
  return x < y ? -1 : 1;
};

function docSnap(segs) {
  const path = segs.join("/");
  const has = store.has(path);
  const data = has ? clone(store.get(path)) : undefined;
  return {
    id: segs.at(-1),
    ref: { type: "document", segs, id: segs.at(-1), path },
    exists: () => has,
    data: () => (has ? clone(data) : undefined),
    get: f => (has ? clone(getField(data, f)) : undefined),
    metadata: { hasPendingWrites: false, fromCache: false }
  };
}
function runQuery(q) {
  const depth = q.segs.length;
  const prefix = q.segs.join("/") + "/";
  let snaps = [];
  for (const path of store.keys()) {
    if (!path.startsWith(prefix)) continue;
    const segs = path.split("/");
    if (segs.length !== depth + 1) continue;
    snaps.push(docSnap(segs));
  }
  const cons = q.constraints || [];
  for (const c of cons.filter(c => c.kind === "where")) snaps = snaps.filter(s => test(s.data(), c));
  const orders = cons.filter(c => c.kind === "orderBy");
  for (const o of orders) snaps = snaps.filter(s => getField(s.data(), o.field) !== undefined);
  snaps.sort((a, b) => {
    for (const o of orders) {
      const r = cmp(getField(a.data(), o.field), getField(b.data(), o.field));
      if (r) return o.dir === "desc" ? -r : r;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const after = cons.find(c => c.kind === "startAfter");
  if (after) {
    const i = snaps.findIndex(s => s.ref.path === after.snap.ref.path);
    if (i >= 0) snaps = snaps.slice(i + 1);
  }
  const lim = cons.find(c => c.kind === "limit");
  if (lim) snaps = snaps.slice(0, lim.n);
  return { docs: snaps, size: snaps.length, empty: !snaps.length, forEach: fn => snaps.forEach(fn), metadata: { fromCache: false } };
}

// ---------- Đọc, ghi ----------
const delay = () => new Promise(r => setTimeout(r, 0));
export async function getDoc(ref) { await delay(); return docSnap(ref.segs); }
export async function getDocs(q) { await delay(); return runQuery(q); }

function write(path, value) {
  if (value === undefined) store.delete(path); else store.set(path, value);
}
function setNested(obj, path, v) {
  const ks = path.split("."); let o = obj;
  for (const k of ks.slice(0, -1)) o = o[k] = o[k] && typeof o[k] === "object" ? o[k] : {};
  o[ks.at(-1)] = v;
}
function applySet(ref, data, opts = {}) {
  const now = Timestamp.now();
  const val = resolve(data, now);
  write(ref.path, opts.merge && store.has(ref.path) ? deepMerge(clone(store.get(ref.path)), val) : val);
}
function deepMerge(a, b) {
  for (const [k, v] of Object.entries(b)) {
    a[k] = v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Timestamp) && a[k] && typeof a[k] === "object" ? deepMerge(a[k], v) : v;
  }
  return a;
}
function applyUpdate(ref, data) {
  if (!store.has(ref.path)) { const e = new Error("Không có tài liệu: " + ref.path); e.code = "not-found"; throw e; }
  const cur = clone(store.get(ref.path));
  const now = Timestamp.now();
  for (const [k, v] of Object.entries(data)) setNested(cur, k, resolve(v, now));
  write(ref.path, cur);
}
export async function setDoc(ref, data, opts) { await delay(); applySet(ref, data, opts); notify(); }
export async function updateDoc(ref, data) { await delay(); applyUpdate(ref, data); notify(); }
export async function addDoc(collRef, data) { const ref = doc(collRef); await setDoc(ref, data); return ref; }
export async function deleteDoc(ref) { await delay(); write(ref.path, undefined); notify(); }
export function writeBatch() {
  const ops = [];
  return {
    set(ref, data, opts) { ops.push(() => applySet(ref, data, opts)); return this; },
    update(ref, data) { ops.push(() => applyUpdate(ref, data)); return this; },
    delete(ref) { ops.push(() => write(ref.path, undefined)); return this; },
    async commit() {
      await delay();
      const backup = new Map(store);
      try { ops.forEach(op => op()); } catch (e) { store.clear(); backup.forEach((v, k) => store.set(k, v)); throw e; }
      notify();
    }
  };
}

// ---------- Theo dõi thay đổi ----------
const listeners = new Set();
function notify() { for (const l of [...listeners]) l(); }
export function onSnapshot(ref, next, error) {
  const run = () => { try { next(ref.type === "document" ? docSnap(ref.segs) : runQuery(ref)); } catch (e) { if (error) error(e); } };
  listeners.add(run);
  setTimeout(run, 0);
  return () => listeners.delete(run);
}

// ---------- Đăng nhập ----------
const accounts = new Map(); // email -> { uid, email, password, providers }
const authListeners = new Set();
export const auth = { currentUser: null };
function makeUser(a) {
  return {
    uid: a.uid, email: a.email,
    providerData: (a.providers || ["password"]).map(providerId => ({ providerId })),
    metadata: { creationTime: a.createdAt || "", lastSignInTime: new Date().toUTCString() },
    delete: async () => { accounts.delete(a.email); await logout(); }
  };
}
function setUser(u) { auth.currentUser = u; for (const l of [...authListeners]) l(u); }
export function onAuthStateChanged(_auth, cb) {
  authListeners.add(cb);
  setTimeout(() => cb(auth.currentUser), 0);
  return () => authListeners.delete(cb);
}
export async function loginEmail(email, password) {
  await delay();
  const a = accounts.get(String(email).toLowerCase());
  if (!a || a.password !== password) { const e = new Error("Sai tên đăng nhập hoặc mật khẩu"); e.code = "auth/invalid-credential"; throw e; }
  const user = makeUser(a); setUser(user); return { user };
}
export async function logout() { await delay(); setUser(null); }
export async function loginGoogle() { const e = new Error("Bộ nhớ không hỗ trợ đăng nhập Google"); e.code = "auth/operation-not-supported-in-this-environment"; throw e; }
export const hasPendingGoogle = () => false;
export async function linkPendingGoogle() { return false; }
export async function reauthenticate(password) {
  const u = auth.currentUser; const a = u && accounts.get(u.email);
  if (!a || a.password !== password) { const e = new Error("Mật khẩu hiện tại không đúng"); e.code = "auth/wrong-password"; throw e; }
}
export async function updatePassword(user, pw) { const a = accounts.get(user.email); if (a) a.password = pw; }

// ---------- Hàm máy chủ ----------
// Kiểm thử đăng kí hàm giả lập: registerCall("joinExam", async (data, user) => ...).
const handlers = new Map();
export function registerCall(name, fn) { handlers.set(name, fn); }
export async function call(name, data) {
  await delay();
  const fn = handlers.get(name);
  if (!fn) throw new Error("Hàm máy chủ chưa có trong bộ nhớ: " + name);
  return fn(clone(data), auth.currentUser);
}

// ---------- Nạp dữ liệu mẫu, đặt lại ----------
// seed = { docs: { "users/u1": {...}, ... }, accounts: [{ uid, email, password, providers }], signIn: "email",
//          calls: { tenHam: ketQuaCoDinh } }
export function seed(s = {}) {
  for (const [name, result] of Object.entries(s.calls || {})) if (!handlers.has(name)) handlers.set(name, async () => clone(result));
  for (const [path, data] of Object.entries(s.docs || {})) store.set(path, reviveDates(data));
  for (const a of s.accounts || []) accounts.set(a.email.toLowerCase(), { ...a, email: a.email.toLowerCase() });
  if (s.signIn) { const a = accounts.get(s.signIn.toLowerCase()); if (a) setUser(makeUser(a)); }
  notify();
}
// Trong tệp JSON, thời điểm ghi dạng { "$ts": "2026-12-12T08:00:00Z" } hoặc { "$ts": 1797000000000 }.
function reviveDates(v) {
  if (Array.isArray(v)) return v.map(reviveDates);
  if (v && typeof v === "object") {
    if ("$ts" in v && Object.keys(v).length === 1) return Timestamp.fromMillis(typeof v.$ts === "number" ? v.$ts : Date.parse(v.$ts));
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, reviveDates(x)]));
  }
  return v;
}
export function reset() { store.clear(); accounts.clear(); handlers.clear(); listeners.clear(); auth.currentUser = null; }
export function dump() { return Object.fromEntries([...store.entries()].map(([k, v]) => [k, clone(v)])); }
