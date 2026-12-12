// Giá trị đặc biệt dùng chung cho kho PostgreSQL, lớp giả lập firebase-admin và API.
// Trong cơ sở dữ liệu và trên đường truyền, giá trị đặc biệt ghi dạng JSON (giống tệp xuất từ Firebase):
//   thời điểm {"$ts":"2026-12-12T08:00:00.000Z"} · tham chiếu {"$ref":"users/abc"} · nhị phân {"$bytes":"base64"}
// Lệnh ghi đặc biệt (chỉ có khi ghi): {"$serverTimestamp":true} · {"$increment":n} · {"$arrayUnion":[...]}
//   · {"$arrayRemove":[...]} · {"$delete":true}
"use strict";

class Timestamp {
  constructor(seconds, nanoseconds = 0) {
    this._seconds = Math.floor(seconds);
    this._nanoseconds = nanoseconds;
  }
  get seconds() { return this._seconds; }
  get nanoseconds() { return this._nanoseconds; }
  static fromMillis(ms) { const s = Math.floor(ms / 1000); return new Timestamp(s, Math.round((ms - s * 1000) * 1e6)); }
  static fromDate(d) { return Timestamp.fromMillis(d.getTime()); }
  static now() { return Timestamp.fromMillis(Date.now()); }
  toMillis() { return this._seconds * 1000 + Math.floor(this._nanoseconds / 1e6); }
  toDate() { return new Date(this.toMillis()); }
  isEqual(o) { return o instanceof Timestamp && o.toMillis() === this.toMillis(); }
  valueOf() { return String(this.toMillis()).padStart(16, "0"); }
  toJSON() { return { $ts: this.toDate().toISOString() }; }
}

class DocRefValue { constructor(path) { this.path = path; } }

// Lệnh ghi đặc biệt (FieldValue)
class Sentinel { constructor(kind, value) { this.kind = kind; this.value = value; } }
const FieldValue = {
  serverTimestamp: () => new Sentinel("serverTimestamp"),
  increment: n => new Sentinel("increment", n),
  arrayUnion: (...v) => new Sentinel("arrayUnion", v),
  arrayRemove: (...v) => new Sentinel("arrayRemove", v),
  delete: () => new Sentinel("delete"),
};

const isPlain = v => v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Timestamp)
  && !(v instanceof Sentinel) && !(v instanceof DocRefValue) && !Buffer.isBuffer(v) && !(v instanceof Date);

// Giá trị JS → JSON để lưu (sentinel phải đã được giải trước).
function toStored(v) {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (v instanceof Timestamp) return { $ts: v.toDate().toISOString() };
  if (v instanceof Date) return { $ts: v.toISOString() };
  if (v instanceof DocRefValue || (v && v.constructor && v.constructor.name === "DocumentReference" && typeof v.path === "string")) return { $ref: v.path };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { $bytes: Buffer.from(v).toString("base64") };
  if (v instanceof Sentinel) throw new Error("Lệnh ghi đặc biệt chưa được giải: " + v.kind);
  if (Array.isArray(v)) return v.map(x => (x === undefined ? null : toStored(x)));
  if (typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = toStored(x);
    return o;
  }
  if (typeof v === "number" && !Number.isFinite(v)) return null;
  return v;
}

// JSON đã lưu → giá trị JS (Timestamp, tham chiếu, Buffer). makeRef(path) để dựng DocumentReference.
function fromStored(v, makeRef) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(x => fromStored(x, makeRef));
  const keys = Object.keys(v);
  if (keys.length === 1) {
    if (keys[0] === "$ts") return Timestamp.fromDate(new Date(v.$ts));
    if (keys[0] === "$ref") return makeRef ? makeRef(v.$ref) : new DocRefValue(v.$ref);
    if (keys[0] === "$bytes") return Buffer.from(v.$bytes, "base64");
  }
  const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = fromStored(x, makeRef);
  return o;
}

// JSON trên đường truyền (từ trình duyệt) → giá trị JS kèm Sentinel.
function fromWire(v) {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(fromWire);
  const keys = Object.keys(v);
  if (keys.length === 1) {
    const k = keys[0];
    if (k === "$serverTimestamp") return FieldValue.serverTimestamp();
    if (k === "$increment") return FieldValue.increment(Number(v.$increment) || 0);
    if (k === "$arrayUnion") return FieldValue.arrayUnion(...fromWire(v.$arrayUnion || []));
    if (k === "$arrayRemove") return FieldValue.arrayRemove(...fromWire(v.$arrayRemove || []));
    if (k === "$delete") return FieldValue.delete();
    if (k === "$ts" || k === "$ref" || k === "$bytes") return fromStored(v);
  }
  const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = fromWire(x);
  return o;
}

const deepEqual = (a, b) => JSON.stringify(canon(toStoredLoose(a))) === JSON.stringify(canon(toStoredLoose(b)));
function toStoredLoose(v) { try { return toStored(v); } catch (e) { return String(v); } }
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])]));
  return v;
}

function clone(v) {
  if (v instanceof Timestamp) return new Timestamp(v.seconds, v.nanoseconds);
  if (Array.isArray(v)) return v.map(clone);
  if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
  return v;
}

// Áp sentinel vào giá trị cũ.
function resolveSentinel(s, old, now) {
  switch (s.kind) {
    case "serverTimestamp": return now;
    case "increment": return (typeof old === "number" ? old : 0) + s.value;
    case "arrayUnion": {
      const arr = Array.isArray(old) ? old.slice() : [];
      for (const x of s.value) if (!arr.some(y => deepEqual(x, y))) arr.push(x);
      return arr;
    }
    case "arrayRemove": return (Array.isArray(old) ? old : []).filter(y => !s.value.some(x => deepEqual(x, y)));
    default: throw new Error("Sentinel " + s.kind);
  }
}

// Ghi đè có sentinel ở mọi độ sâu (dùng cho set không merge): giải sentinel, bỏ $delete.
function resolveAll(v, oldV, now) {
  if (v instanceof Sentinel) return v.kind === "delete" ? undefined : resolveSentinel(v, oldV, now);
  if (Array.isArray(v)) return v.map(x => resolveAll(x, undefined, now));
  if (isPlain(v)) {
    const o = {};
    for (const [k, x] of Object.entries(v)) {
      const r = resolveAll(x, oldV && typeof oldV === "object" ? oldV[k] : undefined, now);
      if (r !== undefined) o[k] = r;
    }
    return o;
  }
  return v;
}

// set(..., {merge:true}): trộn sâu các map.
function mergeDeep(base, patch, now) {
  const out = isPlain(base) ? clone(base) : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v instanceof Sentinel) {
      if (v.kind === "delete") delete out[k]; else out[k] = resolveSentinel(v, out[k], now);
    } else if (isPlain(v)) out[k] = mergeDeep(out[k], v, now);
    else if (v !== undefined) out[k] = resolveAll(v, undefined, now);
  }
  return out;
}

// update(): khóa có dấu chấm là trường lồng; map giá trị thay thế cả map.
function applyUpdate(base, patch, now) {
  const out = clone(base || {});
  for (const [path, v] of Object.entries(patch)) {
    const ks = path.split(".");
    let o = out;
    for (const k of ks.slice(0, -1)) { if (!isPlain(o[k])) o[k] = {}; o = o[k]; }
    const last = ks.at(-1);
    if (v instanceof Sentinel) {
      if (v.kind === "delete") delete o[last]; else o[last] = resolveSentinel(v, o[last], now);
    } else if (v !== undefined) o[last] = resolveAll(v, o[last], now);
  }
  return out;
}

const getPath = (obj, path) => String(path).split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);

module.exports = {
  Timestamp, DocRefValue, Sentinel, FieldValue, isPlain, toStored, fromStored, fromWire,
  deepEqual, clone, resolveAll, mergeDeep, applyUpdate, getPath
};
