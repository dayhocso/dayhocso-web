// Nạp thư mục đã xuất bằng tools/xuat-du-lieu.mjs vào một dự án Firestore khác (diễn tập chuyển dữ liệu,
// dựng bản thử có dữ liệu). Mặc định KHÔNG cho ghi vào bản thật dayhocso-3acef.
//   node tools/nap-du-lieu.mjs --project dayhocso-dev --in ~/xuat-dev            # chạy thử: chỉ kiểm tra, không ghi
//   node tools/nap-du-lieu.mjs --project dayhocso-dev --in ~/xuat-dev --ghi      # ghi thật
// Đối chiếu: so số tài liệu và SHA-256 của từng tệp với manifest.json trước khi ghi.
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../functions/package.json"));
const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean)
  .map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(" ") || true]));
const PROD = "dayhocso-3acef";
const project = args.project;
const dir = resolve(String(args.in || "").replace(/^~/, process.env.HOME));
if (!project || !args.in) { console.error("Cần --project và --in"); process.exit(1); }
if (project === PROD && !args["cho-phep-ban-that"]) { console.error("Không nạp vào bản thật. Thêm --cho-phep-ban-that nếu thật sự cần."); process.exit(1); }

const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
let total = 0;
for (const [name, c] of Object.entries(manifest.collections)) {
  const buf = readFileSync(join(dir, c.file));
  const sha = createHash("sha256").update(buf).digest("hex");
  const lines = buf.toString("utf8").split("\n").filter(Boolean).length;
  if (sha !== c.sha256 || lines !== c.docs) { console.error(`✗ ${name}: tệp không khớp manifest (băm hoặc số dòng)`); process.exit(1); }
  total += lines;
}
console.log(`Đối chiếu đạt: ${total} tài liệu từ ${manifest.project} (xuất lúc ${manifest.exportedAt}).`);
if (!args.ghi) { console.log("Chạy thử xong, chưa ghi gì. Thêm --ghi để nạp vào " + project + "."); process.exit(0); }

const { initializeApp, applicationDefault } = require("firebase-admin/app");
const { getFirestore, Timestamp, GeoPoint } = require("firebase-admin/firestore");
initializeApp({ credential: applicationDefault(), projectId: project });
const db = getFirestore();
const decode = v => {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(decode);
  const k = Object.keys(v);
  if (k.length === 1 && k[0] === "$ts") return Timestamp.fromDate(new Date(v.$ts));
  if (k.length === 1 && k[0] === "$ref") return db.doc(v.$ref);
  if (k.length === 1 && k[0] === "$geo") return new GeoPoint(v.$geo[0], v.$geo[1]);
  if (k.length === 1 && k[0] === "$bytes") return Buffer.from(v.$bytes, "base64");
  return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, decode(b)]));
};
const writer = db.bulkWriter();
let n = 0;
for (const f of readdirSync(dir).filter(f => f.endsWith(".jsonl"))) {
  for (const line of readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean)) {
    const { path, data } = JSON.parse(line);
    writer.set(db.doc(path), decode(data));
    if (++n % 500 === 0) process.stdout.write(`\r${n}/${total}`);
  }
}
await writer.close();
console.log(`\nĐã nạp ${n} tài liệu vào ${project}.`);
