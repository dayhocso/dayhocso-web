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
{ const p = new Pool({ connectionString: url }); await p.query("DROP TABLE IF EXISTS docs, accounts, sessions, devices"); await p.end(); }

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
  await fs.doc("exams/e1/private/paper").set({ codes: { p1: "AB12" }, parts: [] });
  await denied(getDoc(doc(db, "exams", "e1", "private", "paper")));
  await denied(getDoc(doc(db, "papers", "p1")));
  await as("gv");
  assert.equal((await getDoc(doc(db, "exams/e1/private/paper"))).data().codes.p1, "AB12");
  await setDoc(doc(db, "exams/e1/private/paper"), { codes: { p1: "CD34" } }, { merge: true }); // giám thị được đổi mã phòng
  await denied(setDoc(doc(db, "exams/e1/private/paper"), { parts: [1] }, { merge: true })); // đề đã duyệt thì khóa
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
// ---------- Chống dùng chung tài khoản: phiên, thiết bị ----------
const api = async (route, body, token, ip) => {
  const r = await fetch(`${base}/api/${route}`, { method: "POST", headers: { ...(token ? { authorization: "Bearer " + token } : {}), "user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/140.0", ...(ip ? { "x-forwarded-for": "9.9.9.9, " + ip } : {}) }, body: JSON.stringify(body || {}) });
  return { status: r.status, ...(await r.json()) };
};
const vao = (u, deviceId, extra = {}) => api("auth/login", { email: u + "@hs.dayhocso.vn", password: "thu12345", deviceId, ...extra });
const con = async t => (await api("auth/me", {}, t)).user !== null;
const sql = (q, a) => server.store.pool.query(q, a);
const xoaPhien = u => sql("DELETE FROM sessions WHERE uid = $1", [u]).then(() => sql("DELETE FROM devices WHERE uid = $1", [u]));
await ok("học sinh: đăng nhập máy mới thì máy cũ thoát, kèm lí do; cùng máy đăng nhập lại không tính thêm", async () => {
  await xoaPhien("hs1");
  const a = await vao("hs1", "may-a"), b = await vao("hs1", "may-b");
  assert.ok(b.token); assert.equal(await con(b.token), true);
  const me = await api("auth/me", {}, a.token);
  assert.equal(me.user, null); assert.equal(me.ended, "replaced");
  const r = await api("db/get", { path: "users/hs1" }, a.token);
  assert.equal(r.status, 401); assert.equal(r.error.status, "auth/session-ended"); assert.equal(r.error.details.reason, "replaced");
  await vao("hs1", "may-b");
  assert.equal((await sql("SELECT count(*)::int n FROM devices WHERE uid = 'hs1'")).rows[0].n, 2);
});
await ok("hai máy đăng nhập cùng lúc vẫn chỉ còn 1 phiên; giáo viên được 2 phiên", async () => {
  await xoaPhien("hs1");
  const rs = await Promise.all(["m1", "m2", "m3"].map(d => vao("hs1", d)));
  assert.equal((await Promise.all(rs.map(r => con(r.token)))).filter(Boolean).length, 1);
  await xoaPhien("gv");
  const g = []; for (const d of ["g1", "g2", "g3"]) g.push((await vao("gv", d)).token);
  assert.deepEqual(await Promise.all(g.map(con)), [false, true, true]);
});
await ok("thiết bị thứ 4 bị chặn; tự gỡ 1 lần mỗi tháng; giáo viên gỡ được cho học sinh lớp mình", async () => {
  await xoaPhien("hs1");
  for (const d of ["m1", "m2", "m3"]) assert.ok((await vao("hs1", d)).token);
  let r = await vao("hs1", "m4");
  assert.equal(r.status, 403); assert.equal(r.error.status, "auth/device-limit"); assert.equal(r.error.details.devices.length, 3); assert.equal(r.error.details.canRemove, true);
  assert.equal((await api("auth/login", { email: "hs1@hs.dayhocso.vn", password: "sai", deviceId: "m4" })).error.status, "auth/invalid-credential", "sai mật khẩu thì không lộ danh sách thiết bị");
  r = await vao("hs1", "m4", { removeDevice: r.error.details.devices.at(-1).id });
  assert.ok(r.token);
  r = await vao("hs1", "m5");
  assert.equal(r.error.details.canRemove, false);
  assert.equal((await vao("hs1", "m5", { removeDevice: r.error.details.devices[0].id })).status, 403, "không tự gỡ lần hai trong tháng");
  const lopCu = (await fs.doc("users/gv").get()).data().className || "";
  await fs.doc("users/gv").update({ className: (await fs.doc("users/hs1").get()).data().className });
  await as("gv");
  let s = (await call("accountSecurity", { uids: ["hs1", "ht"] }));
  assert.deepEqual(Object.keys(s), ["hs1"], "giáo viên không xem được hiệu trưởng"); assert.equal(s.hs1.rejects, 3); assert.equal(s.hs1.reasons.length, 1);
  await call("removeDevice", { uid: "hs1", device: s.hs1.devices[0].id });
  assert.ok((await vao("hs1", "m5")).token);
  await assert.rejects(call("endSessions", { uid: "ht" }), e => e.code === "functions/permission-denied");
  await fs.doc("users/gv").update({ className: lopCu });
});
await ok("đăng xuất mọi máy khác; đổi mật khẩu thì máy khác thoát, máy này còn", async () => {
  await xoaPhien("gv");
  const a = (await vao("gv", "g1")).token, b = (await vao("gv", "g2")).token;
  await api("call/endSessions", { data: {} }, b);
  assert.deepEqual([await con(a), await con(b)], [false, true]);
  const c = (await vao("gv", "g1")).token;
  const r = await api("auth/password", { oldPassword: "thu12345", newPassword: "thu12345" }, b);
  assert.deepEqual([await con(b), await con(c), await con(r.token)], [false, false, true]);
  await api("auth/logout", {}, r.token);
  assert.equal(await con(r.token), false);
});
await ok("đang thi trên máy khác: không ai đăng nhập đẩy ra được; giám thị cho đổi máy thì vào được", async () => {
  await xoaPhien("hs1");
  const a = (await vao("hs1", "may-thi")).token;
  const ref = fs.doc("examSessions/thu__hs1");
  await ref.set({ uid: "hs1", examId: "thu", status: "doing", deviceId: "may-thi", deadline: V.Timestamp.fromMillis(Date.now() + 600000) });
  assert.equal((await vao("hs1", "may-la")).error.status, "auth/exam-in-progress");
  assert.equal(await con(a), true, "máy đang thi không bị thoát");
  assert.ok((await vao("hs1", "may-thi")).token, "đăng nhập lại trên chính máy thi");
  await ref.update({ status: "paused", allowTransfer: true });
  assert.ok((await vao("hs1", "may-moi")).token);
  await ref.update({ status: "doing", allowTransfer: false, deviceId: "may-moi" });
  await sql("UPDATE sessions SET last_seen = now() - interval '5 minutes' WHERE uid = 'hs1'");
  assert.ok((await vao("hs1", "may-thi")).token, "máy thi đã mất liên lạc thì không chặn");
  await ref.delete();
});
await ok("mạng của trường: thiết bị không tính vào giới hạn; không tin X-Forwarded-For do máy khách khai", async () => {
  await xoaPhien("hs1");
  for (let i = 0; i < 15; i++) {
    await fs.doc("users/lop" + i).set({ role: "student", schoolId: "thpt-thu", name: "x" });
    await sql("INSERT INTO sessions (sid, uid, device, ip) VALUES ($1,$2,'d','127.0.0.1')", ["lop" + i, "lop" + i]);
  }
  for (const d of ["m1", "m2", "m3", "m4", "m5"]) assert.ok((await vao("hs1", d)).token, d);
  for (let i = 0; i < 15; i++) await fs.doc("users/lop" + i).delete();
  await sql("DELETE FROM sessions WHERE uid LIKE 'lop%'");
  await xoaPhien("hs1"); await sql("UPDATE accounts SET device_removed_at = NULL");
  await sql("DELETE FROM docs WHERE coll = 'auditLogs' AND data->>'type' LIKE 'account.%'");
});
// ---------- Kì thi: quy trình 5 bước (tạo đề – duyệt đề – tổ chức thi – chấm thi – tổng hợp kết quả) ----------
const mcq = (id, dap) => ({ id, dang: "mcq", de: "Câu " + id, lua_chon: ["A1", "B1", "C1", "D1"], dap_an: dap, muc_do: "biet" });
const room = async id => (await getDoc(doc(db, "exams", id, "private", "data"))).data().codes.p1;
const newExam = async extra => (await call("createExam", { name: "Thi thử", subject: "toan", classes: ["12A1"], start: Date.now() - 60000, end: Date.now() + 3600000,
  durationMin: 30, source: "upload", questions: [mcq("q1", 0), mcq("q2", 1)], rooms: [{ name: "P1", proctors: ["gv"] }], ...extra })).id;
let e1;
await ok("tạo đề → chờ duyệt; không tự duyệt; đề bị khóa; học sinh chưa vào được", async () => {
  await as("gv");
  e1 = await newExam({});
  const e = (await getDoc(doc(db, "exams", e1))).data();
  assert.equal(e.status, "cho_duyet"); assert.equal(e.loai, "thi-thu"); assert.equal(e.congBo, "ngay");
  await assert.rejects(call("examFlow", { examId: e1, action: "approve" }), e => e.code === "functions/permission-denied");
  await denied(updateDoc(doc(db, "exams", e1), { status: "open" }));
  await denied(updateDoc(doc(db, "exams", e1, "private", "data"), { parts: [] }));
  await updateDoc(doc(db, "exams", e1, "private", "data"), { "codes.p1": "ABCDEF" }); // đổi mã phòng vẫn được
  await as("hs1");
  await assert.rejects(call("joinExam", { examId: e1, code: "ABCDEF", deviceId: "m1" }), e => e.code === "functions/failed-precondition");
});
await ok("trả lại cần lí do; sửa, gửi lại; hiệu trưởng duyệt; học sinh thi, thấy điểm ngay", async () => {
  await as("ht");
  await assert.rejects(call("examFlow", { examId: e1, action: "reject" }), e => e.code === "functions/failed-precondition");
  await call("examFlow", { examId: e1, action: "reject", note: "Câu 2 thiếu hình." });
  assert.equal((await getDoc(doc(db, "exams", e1))).data().status, "tra_lai");
  await as("gv");
  await updateDoc(doc(db, "exams", e1, "private", "data"), { note: "đã sửa" }); // đề bị trả lại thì sửa được
  await call("examFlow", { examId: e1, action: "submit" });
  await as("ht");
  await call("examFlow", { examId: e1, action: "approve", note: "Đạt." });
  const e = (await getDoc(doc(db, "exams", e1))).data();
  assert.equal(e.status, "open"); assert.equal(e.reviewedBy, "ht");
  assert.deepEqual(e.flow.map(x => x.action), ["create", "reject", "submit", "approve"]);
  await as("hs1");
  const j = await call("joinExam", { examId: e1, code: "ABCDEF", deviceId: "m1" });
  assert.equal(j.status, "doing");
  const r = await call("submitExam", { examId: e1, responses: "{}" });
  assert.equal(typeof r.score10, "number", "thi thử trắc nghiệm: điểm có ngay");
  await as("gv");
  await assert.rejects(call("examFlow", { examId: e1, action: "publish" }), e => e.code === "functions/failed-precondition"); // chưa kết thúc thi
  await call("examFlow", { examId: e1, action: "close" });
  await call("examFlow", { examId: e1, action: "publish" });
  assert.equal((await getDoc(doc(db, "exams", e1))).data().status, "published");
});
await ok("đề định kì nhiều dạng thức: điểm giữ đến khi chấm tự luận và công bố", async () => {
  await as("gv");
  const id = (await call("createExam", { name: "Kiểm tra giữa kì I", subject: "toan-cs", cv: "7991", classes: ["12A1"], start: Date.now() - 60000, end: Date.now() + 3600000,
    durationMin: 45, source: "upload", rooms: [{ name: "P1", proctors: ["gv"] }],
    questions: [mcq("m1", 0), { id: "tl1", dang: "essay", de: "Giải phương trình.", diem: 3, loi_giai: "x = 2: 3 điểm." }] })).id;
  let e = (await getDoc(doc(db, "exams", id))).data();
  assert.equal(e.loai, "dinh-ki"); assert.equal(e.congBo, "sau"); assert.equal(e.hasEssay, true);
  await as("ht");
  await call("examFlow", { examId: id, action: "approve" });
  await as("hs1");
  await call("joinExam", { examId: id, code: await (async () => { await as("gv"); const c = await room(id); await as("hs1"); return c; })(), deviceId: "m1" });
  const r = await call("submitExam", { examId: id, responses: JSON.stringify({ m1: 0, tl1: "x = 2" }) });
  assert.equal(r.held, true); assert.equal(r.score10, undefined, "chưa công bố: học sinh chưa thấy điểm");
  const s = (await getDoc(doc(db, "examSessions", `${id}__hs1`))).data();
  assert.equal(s.score10, undefined); assert.equal(s.held, true);
  await denied(getDoc(doc(db, "attempts", `exam__${id}__hs1`))); // chưa có bài làm công bố (như Firestore: tài liệu không có thì bị từ chối)
  await denied(getDoc(doc(db, "examResults", `exam__${id}__hs1`)));
  await as("gv");
  const held = await call("examResults", { examId: id });
  assert.equal(held.held, true); assert.equal(held.results.hs1.pending, true);
  await call("examFlow", { examId: id, action: "close" });
  await assert.rejects(call("examFlow", { examId: id, action: "publish" }), e => /chưa chấm/.test(e.message));
  const g = await call("gradeExamEssay", { examId: id, uid: "hs1", scores: { tl1: 2.5 } });
  assert.ok(g.score10 > 0);
  await call("examFlow", { examId: id, action: "publish" });
  await assert.rejects(call("gradeExamEssay", { examId: id, uid: "hs1", scores: { tl1: 3 } }), e => e.code === "functions/failed-precondition");
  await as("hs1");
  const a = (await getDoc(doc(db, "attempts", `exam__${id}__hs1`))).data();
  assert.equal(a.score10, g.score10); assert.equal(a.pending, false);
  const s2 = (await getDoc(doc(db, "examSessions", `${id}__hs1`))).data();
  assert.equal(s2.score10, g.score10); assert.equal(s2.held, false);
  await as("qt");
  assert.equal((await getDocs(query(collection(db, "examResults"), where("examId", "==", id)))).size, 0);
});
await ok("giáo viên được giao duyệt đề duyệt được đề của người khác", async () => {
  await as("ht");
  await updateDoc(doc(db, "users", "gv"), { canReviewExam: true });
  const id = await newExam({ status: "draft" });
  assert.equal((await getDoc(doc(db, "exams", id))).data().status, "draft");
  await call("examFlow", { examId: id, action: "submit" });
  await as("gv");
  await call("examFlow", { examId: id, action: "approve" });
  assert.equal((await getDoc(doc(db, "exams", id))).data().status, "open");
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
