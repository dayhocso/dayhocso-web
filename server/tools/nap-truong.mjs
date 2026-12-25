// Nạp danh mục trường từ tệp CSV (cột theo tiêu đề, như trang Quản trị › Danh mục trường).
//   DATABASE_URL=... node server/tools/nap-truong.mjs --bo [--ghi]              danh sách trường THPT 2026 của Bộ GDĐT (bản đăng trên Google Trang tính)
//   DATABASE_URL=... node server/tools/nap-truong.mjs --tep ds.csv [--cap thcs] [--ghi]
// Không có --ghi: chỉ đối chiếu.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url), here = dirname(fileURLToPath(import.meta.url));
const { Store } = require("../src/store.js");
const { Catalog, key } = require("../src/schools-catalog.js");
// Danh sách trường THPT năm 2026 (cập nhật 09/5/2026), Trường ĐH Công nghiệp Quảng Ninh đăng lại: tuyensinh.qui.edu.vn
const BO = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSwuZ48zegu7YaiU6dVnCa50v7PuRihrKhLrxk1TdWVxOTWes7D-luC5vI7ltwreQ/pub?output=csv";
const arg = k => { const i = process.argv.indexOf("--" + k); return i < 0 ? null : process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : true; };
if (!process.env.DATABASE_URL || !(arg("bo") || arg("tep"))) { console.error("Cần DATABASE_URL và --bo hoặc --tep <tệp.csv>"); process.exit(1); }
export function csv(t) {
  const rows = [[""]]; let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i], r = rows.at(-1);
    if (q) { if (c === '"' && t[i + 1] === '"') { r[r.length - 1] += '"'; i++; } else if (c === '"') q = false; else r[r.length - 1] += c; }
    else if (c === '"') q = true; else if (c === ",") r.push(""); else if (c === "\n") rows.push([""]); else if (c !== "\r") r[r.length - 1] += c;
  }
  return rows;
}
let text;
if (arg("bo")) { const r = await fetch(BO); if (!r.ok) { console.error("✗ Không tải được:", r.status); process.exit(1); } text = await r.text(); } else text = readFileSync(arg("tep"), "utf8");
const grid = csv(text.replace(/^\uFEFF/, "")), at = grid.findIndex(r => r.some(c => key(c) === "ten truong"));
if (at < 0) { console.error("✗ Không thấy dòng tiêu đề có cột Tên trường"); process.exit(1); }
const h = grid[at].map(key), col = (...n) => { const x = n.find(y => h.includes(y)); return x === undefined ? -1 : h.indexOf(x); };
const c = { tinh: col("ten tinh tp", "ten tinh", "tinh", "ma tinh tp"), maXa: col("ma xa phuong", "ma xa"), xa: col("ten xa phuong", "ten xa", "phuong xa"), ma: col("ma truong"), ten: col("ten truong"), cap: col("cap hoc", "cap") };
const rows = grid.slice(at + 1).map((r, i) => ({ dong: at + i + 2, ...Object.fromEntries(Object.entries(c).map(([k, j]) => [k, j < 0 ? "" : r[j] || ""])) }));
const store = new Store(process.env.DATABASE_URL); await store.init();
const cat = new Catalog({ store, dataDir: resolve(here, "../../data") }); await cat.init();
const r = await cat.load(rows, { source: arg("bo") ? "Bộ GDĐT, danh sách trường THPT 2026 (09/5/2026)" : String(arg("tep")).split("/").pop(), level: arg("bo") ? "thpt" : arg("cap") || "", dryRun: !arg("ghi") });
console.log(`${arg("ghi") ? "Đã nạp" : "Đối chiếu"}: ${r.tong} trường (${r.thpt} THPT, ${r.thcs} THCS), ${r.tinh} tỉnh; bỏ qua ${r.boQua}; ${r.soLoi} dòng lỗi.`);
r.loi.slice(0, 15).forEach(x => console.log(`  dòng ${x.dong}: ${x.ten} – ${x.loi}`));
await store.close();
