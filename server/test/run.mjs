// Kiểm thử máy chủ trong nước (cần PostgreSQL trống):
//   TEST_DATABASE_URL=postgres://postgres@localhost:5432/dhs_test node server/test/run.mjs
// Dựng máy chủ trên cổng ngẫu nhiên, nạp dữ liệu mẫu data/mau/du-lieu-thu.json, rồi kiểm tra qua đúng bộ kết nối
// trình duyệt src/core/driver-vn.js: hợp đồng tầng dữ liệu, phân quyền (chuyển từ firestore.rules), hàm máy chủ, đăng nhập.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const require = createRequire(import.meta.url);
const url = process.env.TEST_DATABASE_URL;
if (!url) { console.log("Bỏ qua: chưa đặt TEST_DATABASE_URL."); process.exit(0); }

const { Pool } = require("pg");
{ const p = new Pool({ connectionString: url }); await p.query("DROP TABLE IF EXISTS docs, accounts"); await p.end(); }

const { createServer } = require("../src/app.js");
const V = require("../src/values.js");
const { getFirestore } = require("../src/shims/firestore.js");
const server = await createServer({ databaseUrl: url, jwtSecret: "kiem-thu-".padEnd(40, "x"), staticDir: repo, sessionHours: 1 });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
globalThis.window = { DHS_API: base + "/api" };

// Dữ liệu mẫu: tài liệu (qua lớp giả lập admin) + tài khoản.
const seed = JSON.parse(readFileSync(join(repo, "data/mau/du-lieu-thu.json"), "utf8"));
const fs = getFirestore();
for (const [path, data] of Object.entries(seed.docs)) await fs.doc(path).set(V.fromStored(data));
for (const a of seed.accounts) await server.accounts.createUser({ uid: a.uid, email: a.email, password: a.password });

const D = await import(join(repo, "src/core/driver-vn.js"));
const { db, doc, collection, query, where, orderBy, limit, startAfter, getDoc, getDocs, setDoc, updateDoc, addDoc,
  deleteDoc, writeBatch, onSnapshot, serverTimestamp, Timestamp, call } = D;
let n = 0;
const ok = async (name, fn) => { try { await fn(); n++; } catch (e) { console.error("✗ " + name); throw e; } };
const as = async u => { await D.logout(); await D.loginEmail(u + "@hs.dayhocso.vn", "thu12345"); };
const denied = p => assert.rejects(p, e => e.code === "permission-denied" || e.code === "functions/permission-denied", "phải bị từ chối");
const tick = ms => new Promise(r => setTimeout(r, ms));

// ---------- Đăng nhập ----------
await ok("đăng nhập sai, đúng, phiên", async () => {
  await assert.rejects(D.loginEmail("qt@hs.dayhocso.vn", "sai"), e => e.code === "auth/invalid-credential");
  await D.loginEmail("qt@hs.dayhocso.vn", "thu12345");
  assert.equal(D.auth.currentUser.uid, "qt");
  const r = await fetch(base + "/api/db/get", { method: "POST", body: JSON.stringify({ path: "users/qt" }) });
  assert.equal(r.status, 401, "không có phiên thì không đọc được");
});

// ---------- Hợp đồng tầng dữ liệu (như tools/test-tang-du-lieu.mjs) ----------
await ok("đọc, ghi, serverTimestamp, Timestamp", async () => {
  await as("qt");
  const ref = doc(db, "courseGroups", "thpt");
  await setDoc(ref, { name: "THPT", createdAt: serverTimestamp(), at: Timestamp.fromMillis(1e12) });
  const s = await getDoc(ref);
  assert.ok(s.exists()); assert.equal(s.data().name, "THPT");
  assert.ok(s.data().createdAt instanceof Timestamp && Math.abs(s.data().createdAt.toMillis() - Date.now()) < 10000);
  assert.equal(s.data().at.toMillis(), 1e12);
  await updateDoc(ref, { name: "THPT – Ôn thi" });
  await setDoc(ref, { order: 1 }, { merge: true });
  const d = (await getDoc(ref)).data();
  assert.equal(d.name, "THPT – Ôn thi"); assert.equal(d.order, 1);
  assert.equal((await getDoc(doc(db, "courseGroups", "khong-co"))).exists(), false);
  await assert.rejects(updateDoc(doc(db, "courseGroups", "khong-co"), { name: "x" }), e => e.code === "not-found");
});
await ok("truy vấn ==, in, orderBy, limit, startAfter", async () => {
  for (let i = 0; i < 6; i++) await fs.doc("auditLogs/x" + i).set({ schoolId: "thpt-thu", provinceId: "ha-noi", type: i % 2 ? "login" : "logout", at: V.Timestamp.fromMillis(2e12 + i * 1000) });
  const logs = collection(db, "auditLogs");
  const p1 = await getDocs(query(logs, where("schoolId", "==", "thpt-thu"), orderBy("at", "desc"), limit(3)));
  assert.deepEqual(p1.docs.map(d => d.id), ["x5", "x4", "x3"]);
  const p2 = await getDocs(query(logs, where("schoolId", "==", "thpt-thu"), orderBy("at", "desc"), startAfter(p1.docs.at(-1)), limit(3)));
  assert.deepEqual(p2.docs.map(d => d.id), ["x2", "x1", "x0"]);
  const r = await getDocs(query(collection(db, "users"), where("role", "in", ["principal", "teacher"])));
  assert.deepEqual(r.docs.map(d => d.id).sort(), ["gv", "ht"]);
});
await ok("addDoc, deleteDoc, writeBatch nguyên khối", async () => {
  const ref = await addDoc(collection(db, "topics"), { name: "Hàm số" });
  assert.ok((await getDoc(ref)).exists());
  await deleteDoc(ref);
  assert.equal((await getDoc(ref)).exists(), false);
  const b = writeBatch(db);
  b.set(doc(db, "topics", "t1"), { name: "Đạo hàm" });
  b.set(doc(db, "topics", "t2"), { name: "" }); // sai quy tắc: tên rỗng → cả lô bị từ chối
  await denied(b.commit());
  assert.equal((await getDoc(doc(db, "topics", "t1"))).exists(), false, "lô bị từ chối thì không ghi gì");
});
await ok("onSnapshot (hỏi lại định kì)", async () => {
  const seen = [];
  const stop = onSnapshot(doc(db, "courseGroups", "thcs"), s => seen.push(s.exists() ? s.data().name : null));
  await tick(300);
  await setDoc(doc(db, "courseGroups", "thcs"), { name: "THCS" });
  await tick(500);
  stop();
  assert.deepEqual(seen, [null, "THCS"]);
});

// ---------- Phân quyền ----------
await ok("users: mỗi cấp chỉ thấy cấp dưới trong đơn vị", async () => {
  await as("hs1");
  assert.equal((await getDoc(doc(db, "users", "hs1"))).data().name, "Học sinh Một");
  await denied(getDoc(doc(db, "users", "hs2")));
  const list = await getDocs(collection(db, "users"));
  assert.deepEqual(list.docs.map(d => d.id), ["hs1"], "học sinh truy vấn chỉ thấy chính mình");
  await as("gv");
  assert.ok((await getDoc(doc(db, "users", "hs2"))).exists());
  await denied(getDoc(doc(db, "users", "ht")));
  await as("so");
  assert.deepEqual((await getDocs(collection(db, "users"))).docs.map(d => d.id).sort(), ["gv", "hs1", "hs2", "ht", "so"]);
});
await ok("users: ai được sửa trường nào", async () => {
  await as("hs1");
  await updateDoc(doc(db, "users", "hs1"), { mustChangePassword: false });
  await denied(updateDoc(doc(db, "users", "hs1"), { role: "admin" }));
  await as("ht");
  await updateDoc(doc(db, "users", "hs2"), { className: "12A2" });
  await denied(updateDoc(doc(db, "users", "hs2"), { role: "teacher" }));
  await denied(updateDoc(doc(db, "users", "so"), { name: "x" }));
  await denied(deleteDoc(doc(db, "users", "hs2")));
});
await ok("điểm do máy chủ ghi; kì thi, đề kín", async () => {
  await as("hs1");
  await denied(setDoc(doc(db, "attempts", "gia"), { uid: "hs1", score10: 10 }));
  assert.ok((await getDoc(doc(db, "attempts", "a1"))).exists());
  assert.ok((await getDoc(doc(db, "exams", "e1"))).exists(), "học sinh cùng trường thấy kì thi");
  await fs.doc("exams/e1/private/paper").set({ code: "AB12" });
  await denied(getDoc(doc(db, "exams", "e1", "private", "paper")));
  await denied(getDoc(doc(db, "papers", "p1")));
  await as("gv");
  assert.equal((await getDoc(doc(db, "exams/e1/private/paper"))).data().code, "AB12");
  await setDoc(doc(db, "exams/e1/private/paper"), { code: "CD34" }, { merge: true }); // giám thị được đổi mã phòng
  await denied(setDoc(doc(db, "exams", "e2"), { schoolId: "thpt-thu", createdBy: "ht" }));
  await setDoc(doc(db, "exams", "e2"), { schoolId: "thpt-thu", createdBy: "gv", name: "Thi thử" });
  await as("hs1");
  await denied(setDoc(doc(db, "exams", "e3"), { schoolId: "thpt-thu", createdBy: "hs1" }));
});
await ok("ngân hàng câu hỏi: người soạn, người duyệt (CV 8709)", async () => {
  const q = (id, extra) => ({ id, mon: "toan", chu_de: "Hàm số", lop: 12, dang: "mcq", muc_do: "nhan_biet", de: "1+1=?", loi_giai: "2", ...extra });
  await fs.doc("users/hs2").update({ bankRole: "editor", bankSubjects: ["toan"] });
  await as("hs2");
  await setDoc(doc(db, "questions", "q1"), q("q1", { createdBy: "hs2", trang_thai: "cho_duyet" }));
  await denied(setDoc(doc(db, "questions", "q2"), q("q2", { createdBy: "hs2", trang_thai: "da_duyet" })));
  await denied(setDoc(doc(db, "questions", "q3"), q("q3", { mon: "van", createdBy: "hs2", trang_thai: "cho_duyet" })));
  await as("gv"); // người duyệt môn Toán
  await updateDoc(doc(db, "questions", "q1"), { trang_thai: "da_duyet" });
  await setDoc(doc(db, "questions", "q4"), q("q4", { createdBy: "gv", trang_thai: "cho_duyet" }));
  await denied(updateDoc(doc(db, "questions", "q4"), { trang_thai: "da_duyet" })); // không tự duyệt câu mình soạn
  await as("hs2");
  await denied(deleteDoc(doc(db, "questions", "q1"))); // đã duyệt thì người soạn không xóa được
});
await ok("bài tự luận: bắt đầu, nộp, chấm, hết giờ", async () => {
  await fs.doc("essayExams/ev1").set({ title: "Nghị luận", cau: [{ n: 1 }], status: "open", schoolId: "thpt-thu", classNames: ["12A1"], createdBy: "gv", timeLimit: 0 });
  await as("hs1");
  const sub = { examId: "ev1", examTitle: "Nghị luận", uid: "hs1", name: "Học sinh Một", username: "hs1", className: "12A1",
    schoolId: "thpt-thu", provinceId: "ha-noi", answers: {}, status: "draft", startedAt: serverTimestamp() };
  await denied(setDoc(doc(db, "essaySubs", "ev1__hs2"), { ...sub, uid: "hs2" }));
  await setDoc(doc(db, "essaySubs", "ev1__hs1"), sub);
  await updateDoc(doc(db, "essaySubs", "ev1__hs1"), { answers: { 1: "Bài làm" }, status: "submitted", submittedAt: serverTimestamp() });
  await denied(updateDoc(doc(db, "essaySubs", "ev1__hs1"), { answers: { 1: "Sửa sau khi nộp" } }));
  await as("gv");
  await updateDoc(doc(db, "essaySubs", "ev1__hs1"), { scores: { 1: 8 }, total: 8, max: 10, status: "graded", gradedBy: "Giáo viên thử", gradedByUid: "gv", gradedAt: serverTimestamp() });
  await denied(updateDoc(doc(db, "essaySubs", "ev1__hs1"), { answers: { 1: "giáo viên sửa bài" } }));
  await fs.doc("essayExams/ev2").set({ title: "Đã đóng", cau: [{ n: 1 }], status: "open", schoolId: "thpt-thu", classNames: [], createdBy: "gv", closeAt: V.Timestamp.fromMillis(Date.now() - 1000) });
  await as("hs1");
  await denied(setDoc(doc(db, "essaySubs", "ev2__hs1"), { ...sub, examId: "ev2" }));
});

// ---------- Hàm máy chủ (functions/ chạy nguyên trên PostgreSQL) ----------
await ok("createUsers: hạn mức lớp, trường; đăng nhập tài khoản mới; nhật kí", async () => {
  await as("ht");
  const r = await call("createUsers", { users: [{ username: "hs3", name: "Học sinh Ba", role: "student", className: "12A1" },
    { username: "gv", name: "Trùng", role: "student", className: "12A1" }] });
  assert.equal(r.results[0].ok, true, JSON.stringify(r.results[0]));
  assert.equal(r.results[1].ok, false);
  await as("qt");
  const school = (await getDoc(doc(db, "schools", "thpt-thu"))).data();
  assert.equal(school.used, 1, "đã trừ hạn mức 1 tài khoản (hoàn lại tài khoản lỗi)");
  await D.logout();
  await D.loginEmail("hs3@hs.dayhocso.vn", "dayhocso@123");
  const me = (await getDoc(doc(db, "users", D.auth.currentUser.uid))).data();
  assert.equal(me.role, "student"); assert.equal(me.mustChangePassword, true);
  await as("ht");
  const logs = await getDocs(query(collection(db, "auditLogs"), where("type", "==", "user.create")));
  assert.ok(logs.size >= 1, "có nhật kí tạo tài khoản");
});
await ok("hàm máy chủ: lỗi quyền trả đúng mã; khóa tài khoản chặn đăng nhập", async () => {
  await as("hs1");
  const r = await call("createUsers", { users: [{ username: "x", name: "x", role: "student" }] });
  assert.equal(r.results[0].ok, false, "học sinh không tạo được tài khoản");
  await assert.rejects(call("setUserDisabled", { uid: "hs2", disabled: true }), e => e.code === "functions/permission-denied");
  await as("ht");
  const hs3 = (await getDocs(query(collection(db, "users"), where("username", "==", "hs3")))).docs[0];
  await call("setUserDisabled", { uid: hs3.id, disabled: true });
  await D.logout();
  await assert.rejects(D.loginEmail("hs3@hs.dayhocso.vn", "dayhocso@123"), e => e.code === "auth/user-disabled");
  await as("hs1");
  await call("logEvent", { type: "page.error", data: { msg: "thử" } });
});
await ok("đổi mật khẩu, phiên cũ hết hiệu lực", async () => {
  await as("hs2");
  await D.reauthenticate("thu12345");
  await D.updatePassword(D.auth.currentUser, "moi-12345");
  await D.logout();
  await assert.rejects(D.loginEmail("hs2@hs.dayhocso.vn", "thu12345"));
  await D.loginEmail("hs2@hs.dayhocso.vn", "moi-12345");
});
await ok("nạp tài khoản xuất từ Firebase (băm scrypt của Firebase), băm lại khi đăng nhập", async () => {
  const A = require("../src/accounts.js");
  const cfg = { signerKey: Buffer.from("k".repeat(64)).toString("base64"), saltSeparator: "Bw==", rounds: 8, memCost: 14 };
  server.accounts.fbcfg = cfg;
  const salt = Buffer.from("muoi-ngau-nhien").toString("base64");
  await server.accounts.importFirebaseUsers({ users: [{ localId: "fb1", email: "cu@hs.dayhocso.vn", passwordHash: A.firebaseScryptHash("matkhaucu", salt, cfg), salt, createdAt: "1700000000000" }] });
  await assert.rejects(D.loginEmail("cu@hs.dayhocso.vn", "sai-roi"));
  await D.loginEmail("cu@hs.dayhocso.vn", "matkhaucu");
  assert.equal((await server.accounts.byUid("fb1")).password_algo, "scrypt");
  await D.logout();
  await D.loginEmail("cu@hs.dayhocso.vn", "matkhaucu");
});
await ok("tệp tĩnh: phục vụ giao diện, chặn thư mục máy chủ", async () => {
  assert.equal((await fetch(base + "/index.html")).status, 200);
  assert.equal((await fetch(base + "/server/src/accounts.js")).status, 404);
  assert.equal((await fetch(base + "/functions/shared.js")).status, 404);
  assert.equal((await fetch(base + "/api/health")).status, 200);
});

console.log(n + " kiểm thử máy chủ đạt.");
await new Promise(r => server.close(r));
await server.store.close();
process.exit(0);
