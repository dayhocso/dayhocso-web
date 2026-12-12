// Giả lập phần firebase-admin/firestore mà functions/ dùng, chạy trên kho PostgreSQL (store.js).
// Hỗ trợ: collection, doc, where, orderBy, limit, offset, startAfter, select, get, getAll, set (merge), update,
// create, delete, batch, runTransaction, FieldValue, Timestamp.
"use strict";
const crypto = require("crypto");
const V = require("../values.js");
const runtime = require("../runtime.js");

const autoId = () => {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const b = crypto.randomBytes(20);
  return Array.from(b, x => A[x % A.length]).join("");
};
const segs = p => String(p).split("/").filter(Boolean);

class DocumentSnapshot {
  constructor(ref, rowOrNull, selectFields) {
    this.ref = ref; this.id = ref.id;
    this.exists = !!rowOrNull;
    let data = rowOrNull ? rowOrNull.data : undefined;
    if (data && selectFields) data = Object.fromEntries(selectFields.filter(f => f in data).map(f => [f, data[f]]));
    this._data = data;
    this.createTime = rowOrNull ? Timestamp.fromDate(new Date(rowOrNull.createTime)) : undefined;
    this.updateTime = rowOrNull ? Timestamp.fromDate(new Date(rowOrNull.updateTime)) : undefined;
    this.readTime = Timestamp.now();
  }
  data() { return this._data === undefined ? undefined : V.clone(withRefs(this._data, this.ref.firestore)); }
  get(field) { const d = this.data(); return d === undefined ? undefined : V.getPath(d, field); }
}
class QuerySnapshot {
  constructor(query, docs) { this.query = query; this.docs = docs; this.size = docs.length; this.empty = !docs.length; this.readTime = Timestamp.now(); }
  forEach(fn, thisArg) { this.docs.forEach(fn, thisArg); }
  docChanges() { return this.docs.map((doc, newIndex) => ({ type: "added", doc, oldIndex: -1, newIndex })); }
}
// Giá trị tham chiếu lưu trong dữ liệu → DocumentReference
function withRefs(v, fs) {
  if (v instanceof V.DocRefValue) return fs.doc(v.path);
  if (Array.isArray(v)) return v.map(x => withRefs(x, fs));
  if (V.isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withRefs(x, fs)]));
  return v;
}

class Query {
  constructor(fs, path, spec = {}) { this.firestore = fs; this._path = segs(path).join("/"); this._spec = { where: [], orderBy: [], ...spec }; }
  _with(extra) { return new Query(this.firestore, this._path, { ...this._spec, ...extra }); }
  where(field, op, value) {
    const f = field && field._documentId ? "__name__" : String(field);
    return this._with({ where: [...this._spec.where, [f, op, value]] });
  }
  orderBy(field, dir = "asc") { return this._with({ orderBy: [...this._spec.orderBy, [String(field), dir]] }); }
  limit(n) { return this._with({ limit: n }); }
  offset(n) { return this._with({ offset: n }); }
  startAfter(snap) {
    if (!snap || !snap.ref) throw new Error("startAfter chỉ hỗ trợ DocumentSnapshot");
    return this._with({ after: { path: snap.ref.path } });
  }
  select(...fields) { return this._with({ select: fields }); }
  async get() { return this._run(null); }
  async _run(client) {
    const rows = await runtime.store.query(client, { coll: this._path, ...this._spec });
    return new QuerySnapshot(this, rows.map(r => new DocumentSnapshot(this.firestore.doc(r.path), r, this._spec.select)));
  }
  count() { const q = this; return { async get() { const s = await q.get(); return { data: () => ({ count: s.size }) }; } }; }
}

class CollectionReference extends Query {
  constructor(fs, path) {
    super(fs, path);
    const s = segs(path);
    if (!s.length || !(s.length % 2)) throw new Error("Đường dẫn bộ sưu tập không hợp lệ: " + path);
    this.id = s.at(-1); this.path = s.join("/");
    this.parent = s.length > 1 ? new DocumentReference(fs, s.slice(0, -1).join("/")) : null;
  }
  doc(id) { return new DocumentReference(this.firestore, this.path + "/" + (id === undefined ? autoId() : id)); }
  async add(data) { const ref = this.doc(); await ref.set(data); return ref; }
  async listDocuments() { const s = await this.get(); return s.docs.map(d => d.ref); }
}

class DocumentReference {
  constructor(fs, path) {
    const s = segs(path);
    if (!s.length || s.length % 2) throw new Error("Đường dẫn tài liệu không hợp lệ: " + path);
    this.firestore = fs; this.path = s.join("/"); this.id = s.at(-1);
  }
  get parent() { return new CollectionReference(this.firestore, segs(this.path).slice(0, -1).join("/")); }
  collection(name) { return new CollectionReference(this.firestore, this.path + "/" + name); }
  isEqual(o) { return o instanceof DocumentReference && o.path === this.path; }
  async get() { return new DocumentSnapshot(this, await runtime.store.get(null, this.path)); }
  async set(data, opts) { await runtime.store.tx(c => applyWrite(c, { type: "set", ref: this, data, opts }, Timestamp.now())); return writeResult(); }
  async update(data, ...more) {
    if (typeof data === "string") { const o = { [data]: more[0] }; for (let i = 1; i + 1 < more.length; i += 2) o[more[i]] = more[i + 1]; data = o; }
    await runtime.store.tx(c => applyWrite(c, { type: "update", ref: this, data }, Timestamp.now())); return writeResult();
  }
  async create(data) { await runtime.store.tx(c => applyWrite(c, { type: "create", ref: this, data }, Timestamp.now())); return writeResult(); }
  async delete() { await runtime.store.tx(c => applyWrite(c, { type: "delete", ref: this }, Timestamp.now())); return writeResult(); }
  async listCollections() { return (await runtime.store.listCollections(null, this.path)).map(p => new CollectionReference(this.firestore, p)); }
}
const writeResult = () => ({ writeTime: Timestamp.now() });

function fsError(code, message) { const e = new Error(message); e.code = code; return e; }

// Một lệnh ghi trong giao dịch: đọc bản hiện tại (khóa dòng), tính dữ liệu mới, ghi.
async function applyWrite(client, w, now) {
  const store = runtime.store;
  const cur = await store.get(client, w.ref.path, { lock: true });
  let next;
  switch (w.type) {
    case "create":
      if (cur) throw fsError(6, "ALREADY_EXISTS: " + w.ref.path);
      next = V.resolveAll(w.data, undefined, now); break;
    case "set":
      next = w.opts && (w.opts.merge || w.opts.mergeFields) ? V.mergeDeep(cur ? cur.data : {}, w.data, now) : V.resolveAll(w.data, cur ? cur.data : undefined, now);
      break;
    case "update":
      if (!cur) throw fsError(5, "NOT_FOUND: No document to update: " + w.ref.path);
      next = V.applyUpdate(cur.data, w.data, now); break;
    case "delete":
      if (cur) await store.del(client, w.ref.path);
      return { before: cur ? cur.data : null, after: null };
    default: throw new Error(w.type);
  }
  await store.put(client, w.ref.path, next);
  return { before: cur ? cur.data : null, after: next };
}

class WriteBatch {
  constructor() { this._ops = []; }
  set(ref, data, opts) { this._ops.push({ type: "set", ref, data, opts }); return this; }
  update(ref, data) { this._ops.push({ type: "update", ref, data }); return this; }
  create(ref, data) { this._ops.push({ type: "create", ref, data }); return this; }
  delete(ref) { this._ops.push({ type: "delete", ref }); return this; }
  async commit() {
    const now = Timestamp.now(), ops = this._ops;
    await runtime.store.tx(async c => { for (const w of ops) await applyWrite(c, w, now); });
    return ops.map(writeResult);
  }
}

class Transaction {
  constructor(client) { this._c = client; this._ops = []; }
  async get(refOrQuery) {
    if (refOrQuery instanceof DocumentReference) return new DocumentSnapshot(refOrQuery, await runtime.store.get(this._c, refOrQuery.path, { lock: true }));
    return refOrQuery._run(this._c);
  }
  async getAll(...refs) { return Promise.all(refs.map(r => this.get(r))); }
  set(ref, data, opts) { this._ops.push({ type: "set", ref, data, opts }); return this; }
  update(ref, data) { this._ops.push({ type: "update", ref, data }); return this; }
  create(ref, data) { this._ops.push({ type: "create", ref, data }); return this; }
  delete(ref) { this._ops.push({ type: "delete", ref }); return this; }
}

class Firestore {
  collection(path) { return new CollectionReference(this, path); }
  doc(path) { return new DocumentReference(this, path); }
  async getAll(...refs) {
    if (refs.length && !(refs.at(-1) instanceof DocumentReference)) refs = refs.slice(0, -1);
    const rows = await runtime.store.getMany(null, refs.map(r => r.path));
    return refs.map((r, i) => new DocumentSnapshot(r, rows[i]));
  }
  batch() { return new WriteBatch(); }
  bulkWriter() {
    const b = new WriteBatch();
    return { set: (r, d, o) => b.set(r, d, o), update: (r, d) => b.update(r, d), create: (r, d) => b.create(r, d), delete: r => b.delete(r), close: () => b.commit(), flush: () => b.commit() };
  }
  async runTransaction(fn) {
    return runtime.store.tx(async c => {
      const t = new Transaction(c);
      const r = await fn(t);
      const now = Timestamp.now();
      for (const w of t._ops) await applyWrite(c, w, now);
      return r;
    });
  }
  async listCollections() { return (await runtime.store.listCollections(null, "")).map(p => new CollectionReference(this, p)); }
  settings() {}
}

const Timestamp = V.Timestamp;
const FieldPath = { documentId: () => ({ _documentId: true }) };
let instance = null;
const getFirestore = () => (instance ||= new Firestore());

module.exports = { getFirestore, Firestore, FieldValue: V.FieldValue, Timestamp, FieldPath, DocumentReference, CollectionReference, Query, applyWrite };
