// Kiểm thử tầng dữ liệu:
// 1) Ranh giới: chỉ src/core/driver-firebase.js được nạp thư viện Firebase; chỉ backend.js nạp bộ kết nối;
//    mọi tên mà giao diện nhập từ backend.js đều có trong hợp đồng.
// 2) Bộ nhớ (driver-memory.js) làm đúng hợp đồng mà giao diện đang dùng.
// Chạy: node tools/test-tang-du-lieu.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src");
let n = 0;
const ok = (name, fn) => Promise.resolve().then(fn).then(() => { n++; }, e => { console.error("✗ " + name); throw e; });

// ---------- 1. Ranh giới ----------
const walk = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(src).filter(f => f.endsWith(".js"));
const backendSrc = readFileSync(join(src, "core/backend.js"), "utf8");
const exported = new Set([...backendSrc.matchAll(/export (?:const|async function|function) (\w+)/g)].map(m => m[1]));
for (const m of backendSrc.matchAll(/export const \{([^}]*)\}\s*=\s*drv/g))
  m[1].replace(/\/\/.*$/gm, "").split(",").map(s => s.trim()).filter(Boolean).forEach(x => exported.add(x));

await ok("ranh giới", () => {
  for (const f of files) {
    const rel = relative(src, f).replace(/\\/g, "/");
    const t = readFileSync(f, "utf8");
    if (rel !== "core/driver-firebase.js")
      assert.ok(!/firebasejs|from ["']firebase\//.test(t), `${rel} nạp thẳng thư viện Firebase; hãy dùng core/backend.js`);
    if (rel !== "core/backend.js" && !/^core\/driver-/.test(rel))
      assert.ok(!/driver-(firebase|memory|vn)\.js/.test(t), `${rel} nạp thẳng bộ kết nối; hãy dùng core/backend.js`);
    for (const m of t.matchAll(/import\s*\{([^}]*)\}\s*from\s*["'][./]*(?:core\/)?backend\.js["']/g))
      for (const name of m[1].split(",").map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean))
        assert.ok(exported.has(name), `${rel} nhập "${name}" không có trong hợp đồng backend.js`);
  }
});

// ---------- 2. Hợp đồng trên bộ nhớ ----------
const M = await import("../src/core/driver-memory.js");
const { db, doc, collection, query, where, orderBy, limit, startAfter, getDoc, getDocs, setDoc, updateDoc,
  addDoc, deleteDoc, writeBatch, onSnapshot, serverTimestamp, Timestamp } = M;
const tick = () => new Promise(r => setTimeout(r, 5));

await ok("tài liệu: ghi, đọc, exists, id", async () => {
  M.reset();
  const ref = doc(db, "users", "u1");
  assert.equal(ref.id, "u1"); assert.equal(ref.path, "users/u1");
  assert.equal((await getDoc(ref)).exists(), false);
  await setDoc(ref, { name: "An", role: "student", schoolId: "s1", createdAt: serverTimestamp() });
  const s = await getDoc(ref);
  assert.ok(s.exists()); assert.equal(s.id, "u1"); assert.equal(s.data().name, "An");
  assert.ok(s.data().createdAt instanceof Timestamp, "serverTimestamp thành Timestamp");
  assert.equal(typeof s.data().createdAt.seconds, "number");
  assert.ok(Math.abs(s.data().createdAt.toMillis() - Date.now()) < 5000);
  assert.ok(s.data().createdAt.toDate() instanceof Date);
});

await ok("bản sao độc lập (sửa kết quả đọc không đổi kho)", async () => {
  const s = await getDoc(doc(db, "users", "u1"));
  const d = s.data(); d.name = "Khác";
  assert.equal((await getDoc(doc(db, "users", "u1"))).data().name, "An");
});

await ok("updateDoc, setDoc merge, khóa có dấu chấm", async () => {
  const ref = doc(db, "users", "u1");
  await updateDoc(ref, { mustChangePassword: false, "meta.lop": "12A1" });
  let d = (await getDoc(ref)).data();
  assert.equal(d.mustChangePassword, false); assert.equal(d.meta.lop, "12A1"); assert.equal(d.name, "An");
  await setDoc(ref, { meta: { to: 2 } }, { merge: true });
  d = (await getDoc(ref)).data();
  assert.equal(d.meta.lop, "12A1"); assert.equal(d.meta.to, 2);
  await setDoc(ref, { name: "Bình" });
  d = (await getDoc(ref)).data();
  assert.deepEqual(Object.keys(d), ["name"], "setDoc không merge thì ghi đè");
  await assert.rejects(updateDoc(doc(db, "users", "khong-co"), { a: 1 }));
});

await ok("truy vấn where ==, in; nhiều điều kiện; size, empty, forEach", async () => {
  M.reset();
  const users = collection(db, "users");
  await setDoc(doc(db, "users", "a"), { schoolId: "s1", role: "student", className: "12A1" });
  await setDoc(doc(db, "users", "b"), { schoolId: "s1", role: "teacher" });
  await setDoc(doc(db, "users", "c"), { schoolId: "s2", role: "student" });
  let r = await getDocs(query(users, where("schoolId", "==", "s1"), where("role", "==", "student")));
  assert.equal(r.size, 1); assert.equal(r.docs[0].id, "a");
  r = await getDocs(query(users, where("schoolId", "==", "s1"), where("role", "in", ["teacher", "student"])));
  assert.equal(r.size, 2);
  r = await getDocs(query(users, where("schoolId", "==", "khong")));
  assert.ok(r.empty); let k = 0; r.forEach(() => k++); assert.equal(k, 0);
  r = await getDocs(users); assert.equal(r.size, 3);
  // query lồng query (giao diện có ghép thêm điều kiện)
  r = await getDocs(query(query(users, where("schoolId", "==", "s1")), where("role", "==", "teacher")));
  assert.equal(r.size, 1);
});

await ok("orderBy, limit, startAfter (phân trang nhật ký)", async () => {
  M.reset();
  const logs = collection(db, "auditLogs");
  for (let i = 0; i < 7; i++) await setDoc(doc(db, "auditLogs", "l" + i), { schoolId: "s1", at: Timestamp.fromMillis(1e12 + i * 1000) });
  const p1 = await getDocs(query(logs, where("schoolId", "==", "s1"), orderBy("at", "desc"), limit(3)));
  assert.deepEqual(p1.docs.map(d => d.id), ["l6", "l5", "l4"]);
  const p2 = await getDocs(query(logs, where("schoolId", "==", "s1"), orderBy("at", "desc"), startAfter(p1.docs.at(-1)), limit(3)));
  assert.deepEqual(p2.docs.map(d => d.id), ["l3", "l2", "l1"]);
});

await ok("so sánh Timestamp trong where", async () => {
  const t = Timestamp.fromMillis(1e12 + 3000);
  const r = await getDocs(query(collection(db, "auditLogs"), where("at", "==", t)));
  assert.equal(r.size, 1); assert.equal(r.docs[0].id, "l3");
});

await ok("addDoc, deleteDoc, bộ sưu tập con", async () => {
  const ref = await addDoc(collection(db, "attempts"), { uid: "a", score: 7 });
  assert.ok(ref.id && (await getDoc(ref)).exists());
  await deleteDoc(ref);
  assert.equal((await getDoc(ref)).exists(), false);
  await setDoc(doc(db, "exams", "e1", "private", "paper"), { code: "AB12" });
  assert.equal((await getDoc(doc(db, "exams/e1/private/paper"))).data().code, "AB12");
  assert.equal((await getDocs(collection(db, "exams"))).size, 0, "tài liệu con không lẫn vào bộ sưu tập cha");
  assert.equal((await getDocs(collection(doc(db, "exams", "e1"), "private"))).size, 1);
});

await ok("writeBatch: ghi cả lô, lỗi thì không ghi gì", async () => {
  const b = writeBatch(db);
  b.set(doc(db, "questions", "q1"), { mon: "toan" });
  b.set(doc(db, "questions", "q2"), { mon: "toan" });
  await b.commit();
  assert.equal((await getDocs(collection(db, "questions"))).size, 2);
  const bad = writeBatch(db);
  bad.set(doc(db, "questions", "q3"), { mon: "van" });
  bad.update(doc(db, "questions", "khong-co"), { x: 1 });
  await assert.rejects(bad.commit());
  assert.equal((await getDocs(collection(db, "questions"))).size, 2);
});

await ok("onSnapshot tài liệu và truy vấn, hủy theo dõi", async () => {
  const seen = [];
  const stop = onSnapshot(query(collection(db, "examSessions"), where("examId", "==", "e1")), s => seen.push(s.size));
  const seenDoc = [];
  const stopDoc = onSnapshot(doc(db, "exams", "e1"), s => seenDoc.push(s.exists() ? s.data().status : null));
  await tick();
  await setDoc(doc(db, "examSessions", "x"), { examId: "e1" });
  await setDoc(doc(db, "exams", "e1"), { status: "open" });
  await tick();
  stop(); stopDoc();
  await setDoc(doc(db, "examSessions", "y"), { examId: "e1" });
  await tick();
  assert.equal(seen.at(-1), 1, "đã hủy thì không nhận thêm");
  assert.equal(seenDoc.at(-1), "open");
});

await ok("đăng nhập, đổi mật khẩu, nạp dữ liệu mẫu, hàm máy chủ giả lập", async () => {
  M.reset();
  M.seed({
    docs: { "users/u9": { name: "Cô Hà", role: "teacher", createdAt: { $ts: "2026-12-01T00:00:00Z" } } },
    accounts: [{ uid: "u9", email: "coha@hs.dayhocso.vn", password: "matkhau1" }]
  });
  assert.ok((await getDoc(doc(db, "users", "u9"))).data().createdAt instanceof Timestamp);
  const states = [];
  M.onAuthStateChanged(M.auth, u => states.push(u ? u.uid : null));
  await assert.rejects(M.loginEmail("coha@hs.dayhocso.vn", "sai"));
  await M.loginEmail("coha@hs.dayhocso.vn", "matkhau1");
  assert.equal(M.auth.currentUser.uid, "u9");
  assert.ok(M.auth.currentUser.providerData.some(p => p.providerId === "password"));
  await M.reauthenticate("matkhau1");
  await M.updatePassword(M.auth.currentUser, "moi12345");
  await M.logout(); await tick();
  await M.loginEmail("coha@hs.dayhocso.vn", "moi12345");
  assert.deepEqual(states.filter(x => x !== undefined).slice(-2), [null, "u9"]);
  M.registerCall("joinExam", async (data, user) => ({ ok: true, code: data.code, uid: user.uid }));
  assert.deepEqual(await M.call("joinExam", { code: "X1" }), { ok: true, code: "X1", uid: "u9" });
  await assert.rejects(M.call("khongCo", {}));
});

console.log(n + " kiểm thử đạt.");
