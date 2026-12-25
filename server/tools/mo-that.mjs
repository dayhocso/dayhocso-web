// Mở chạy thật: tạo (hoặc đặt lại mật khẩu) tài khoản quản trị dayhocso.vn@gmail.com, khóa 6 tài khoản mẫu.
//   node server/tools/mo-that.mjs      (mật khẩu gõ ẩn tại bàn phím, không nhận qua dòng lệnh)
// Tài khoản mẫu chỉ bị khóa, không xóa: mở lại ở Quản trị › Tài khoản.
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
const require = createRequire(import.meta.url);
const { Store } = require("../src/store.js");
const { Accounts } = require("../src/accounts.js");
const EMAIL = "dayhocso.vn@gmail.com", MAU = ["qt", "so", "ht", "gv", "hs1", "hs2"];
if (!process.env.DATABASE_URL) { console.error("Thiếu DATABASE_URL"); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: new Writable({ write: (c, e, cb) => cb() }), terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const hoi = async q => { process.stdout.write(q); const r = await lines.next(); process.stdout.write("\n"); return r.done ? "" : r.value; };
console.log(`Đặt mật khẩu cho tài khoản quản trị ${EMAIL} (chữ gõ không hiện lên màn hình).`);
const p1 = await hoi("Mật khẩu mới (ít nhất 10 kí tự): ");
const p2 = await hoi("Gõ lại: ");
rl.close();
if (p1.length < 10) { console.error("✗ Mật khẩu ngắn hơn 10 kí tự. Chưa thay đổi gì."); process.exit(1); }
if (p1 !== p2) { console.error("✗ Hai lần gõ không giống nhau. Chưa thay đổi gì."); process.exit(1); }

const store = new Store(process.env.DATABASE_URL); await store.init();
const accounts = new Accounts(store);
let a = await accounts.byEmail(EMAIL);
if (a) await accounts.updateUser(a.uid, { password: p1, disabled: false });
else { await accounts.createUser({ email: EMAIL, password: p1, displayName: "Quản trị hệ thống" }); a = await accounts.byEmail(EMAIL); }
const co = await store.pool.query("SELECT 1 FROM docs WHERE path = $1", ["users/" + a.uid]);
if (!co.rowCount) await store.tx(c => store.put(c, "users/" + a.uid, { name: "Quản trị hệ thống", role: "admin", username: EMAIL, email: EMAIL,
  provinceId: "", schoolId: "", className: "", courseAccess: "all", mustChangePassword: false, createdAt: new Date() }));
const coPhien = (await store.pool.query("SELECT to_regclass('sessions') AS t")).rows[0].t;
if (coPhien) await store.pool.query("DELETE FROM sessions WHERE uid = ANY($1)", [[...MAU, a.uid]]);
let n = 0;
for (const uid of MAU) if (await accounts.byUid(uid)) { await accounts.updateUser(uid, { disabled: true }); n++; }
console.log(`Xong: ${EMAIL} là quản trị viên; đã khóa ${n} tài khoản mẫu.`);
await store.close();
