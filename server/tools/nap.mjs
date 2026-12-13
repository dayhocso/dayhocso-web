// Nạp dữ liệu vào PostgreSQL của máy chủ trong nước.
//   Dữ liệu xuất từ Firebase (tools/xuat-du-lieu.mjs + firebase auth:export):
//     DATABASE_URL=... node server/tools/nap.mjs --xuat ~/xuat-that [--auth ~/xuat-that/auth.json] [--ghi]
//   Dữ liệu mẫu để chạy thử (data/mau/du-lieu-thu.json, tài khoản mật khẩu thu12345):
//     DATABASE_URL=... node server/tools/nap.mjs --mau --ghi [--mat-khau <mật khẩu riêng cho các tài khoản mẫu>]
// Không có --ghi: chỉ đối chiếu (băm SHA-256, số tài liệu) và báo cáo, không ghi gì.
// Sau khi ghi: đếm lại trong cơ sở dữ liệu và so với manifest.json; lệch là dừng với mã lỗi 1.
import { createRequire } from "node:module";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean)
  .map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(" ") || true]));
const home = p => resolve(String(p).replace(/^~/, process.env.HOME));
if (!process.env.DATABASE_URL) { console.error("Thiếu DATABASE_URL"); process.exit(1); }

const { Store } = require("../src/store.js");
const { Accounts } = require("../src/accounts.js");
const V = require("../src/values.js");
const store = new Store(process.env.DATABASE_URL);
await store.init();
const accounts = new Accounts(store);

let docs = [], authUsers = null, manifest = null;
if (args.mau) {
  const seed = JSON.parse(readFileSync(resolve(here, "../../data/mau/du-lieu-thu.json"), "utf8"));
  docs = Object.entries(seed.docs).map(([path, data]) => ({ path, data }));
  authUsers = seed.accounts;
  // Máy chủ mở ra Internet: đặt mật khẩu riêng cho tài khoản mẫu thay cho thu12345.
  if (typeof args["mat-khau"] === "string") authUsers = authUsers.map(a => ({ ...a, password: args["mat-khau"] }));
} else if (args.xuat) {
  const dir = home(args.xuat);
  manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  for (const [name, c] of Object.entries(manifest.collections)) {
    const buf = readFileSync(join(dir, c.file));
    const sha = createHash("sha256").update(buf).digest("hex");
    const lines = buf.toString("utf8").split("\n").filter(Boolean);
    if (sha !== c.sha256 || lines.length !== c.docs) { console.error(`✗ ${name}: tệp không khớp manifest`); process.exit(1); }
    for (const l of lines) docs.push(JSON.parse(l));
  }
  const authFile = args.auth ? home(args.auth) : join(dir, "auth.json");
  if (existsSync(authFile)) authUsers = JSON.parse(readFileSync(authFile, "utf8"));
} else { console.error("Cần --xuat <thư mục> hoặc --mau"); process.exit(1); }

const nAuth = Array.isArray(authUsers) ? authUsers.length : (authUsers?.users || []).length;
console.log(`Đối chiếu đạt: ${docs.length} tài liệu, ${nAuth} tài khoản.`);
if (!args.ghi) { console.log("Chạy thử xong, chưa ghi gì. Thêm --ghi để nạp."); await store.close(); process.exit(0); }

// Ghi theo lô 500 tài liệu, mỗi lô một giao dịch.
for (let i = 0; i < docs.length; i += 500) {
  await store.tx(async c => { for (const d of docs.slice(i, i + 500)) await store.put(c, d.path, V.fromStored(d.data)); });
  process.stdout.write(`\r${Math.min(i + 500, docs.length)}/${docs.length} tài liệu`);
}
console.log("");
if (Array.isArray(authUsers)) {
  for (const a of authUsers) { try { await accounts.createUser({ uid: a.uid, email: a.email, password: a.password }); } catch (e) { if (!/exists/.test(e.code)) throw e; } }
} else if (authUsers) console.log("Tài khoản Firebase:", await accounts.importFirebaseUsers(authUsers));

// Đối chiếu sau khi ghi.
if (manifest) {
  let bad = 0;
  for (const [name, c] of Object.entries(manifest.collections)) {
    const pattern = "^" + name.split("__").map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("/[^/]+/") + "$";
    const r = await store.pool.query("SELECT count(*)::int AS n FROM docs WHERE coll ~ $1", [pattern]);
    if (r.rows[0].n !== c.docs) { bad++; console.error(`✗ ${name}: cơ sở dữ liệu có ${r.rows[0].n}, tệp xuất có ${c.docs}`); }
  }
  if (bad) { await store.close(); process.exit(1); }
  console.log("Đối chiếu sau khi nạp: khớp số tài liệu của từng bộ sưu tập.");
}
await store.close();
