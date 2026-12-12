// Xuất toàn bộ Firestore của một dự án ra thư mục JSON (mỗi bộ sưu tập một tệp .jsonl), kèm bảng kiểm đếm
// và mã băm SHA-256 để đối chiếu khi chuyển sang máy chủ trong nước.
//
// Chạy trong Cloud Shell (đã đăng nhập tài khoản dayhocso.vn@gmail.com), từ thư mục kho:
//   npm ci --prefix functions
//   node tools/xuat-du-lieu.mjs --project dayhocso-dev --out ~/xuat-dev
//   node tools/xuat-du-lieu.mjs --project dayhocso-3acef --out ~/xuat-that      # bản thật: chỉ ĐỌC
// Tài khoản đăng nhập (giữ mật khẩu đã băm) xuất riêng bằng:
//   npx -y firebase-tools@14 auth:export ~/xuat-that/auth.json --format=json --project dayhocso-3acef
//
// Định dạng giá trị đặc biệt (giống tệp dữ liệu mẫu của bộ kết nối bộ nhớ):
//   thời điểm {"$ts":"2026-12-12T08:00:00.000Z"} · tham chiếu {"$ref":"users/abc"} · nhị phân {"$bytes":"base64"}
//   tọa độ {"$geo":[vĩ độ, kinh độ]}
// Mỗi dòng .jsonl: {"path":"users/abc","data":{...}}. Bộ sưu tập con ghi vào tệp riêng, tên nối bằng "__"
// (ví dụ exams__private.jsonl).
import { createRequire } from "node:module";
import { mkdirSync, createWriteStream, writeFileSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "../functions/package.json"));
const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean)
  .map(s => s.trim().split(/\s+/)).map(([k, ...v]) => [k, v.join(" ") || true]));
const project = args.project;
const out = resolve(String(args.out || `xuat-${project}-${new Date().toISOString().slice(0, 10)}`).replace(/^~/, process.env.HOME));
if (!project) { console.error("Thiếu --project (ví dụ --project dayhocso-dev)"); process.exit(1); }

const { initializeApp, applicationDefault } = require("firebase-admin/app");
const { getFirestore, Timestamp, DocumentReference, GeoPoint } = require("firebase-admin/firestore");
initializeApp({ credential: applicationDefault(), projectId: project });
const db = getFirestore();

export function encode(v) {
  if (v === null || v === undefined) return v ?? null;
  if (v instanceof Timestamp) return { $ts: v.toDate().toISOString() };
  if (v instanceof DocumentReference) return { $ref: v.path };
  if (v instanceof GeoPoint) return { $geo: [v.latitude, v.longitude] };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { $bytes: Buffer.from(v).toString("base64") };
  if (Array.isArray(v)) return v.map(encode);
  if (typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
  return v;
}

mkdirSync(out, { recursive: true });
const manifest = { project, exportedAt: new Date().toISOString(), collections: {} };
const streams = new Map();
function streamFor(name) {
  if (!streams.has(name)) {
    const file = join(out, name + ".jsonl");
    streams.set(name, { file, s: createWriteStream(file), n: 0 });
  }
  return streams.get(name);
}
// Tên tệp theo khuôn đường dẫn: users/abc/x/y -> users__x
const groupName = ref => ref.path.split("/").filter((_, i) => i % 2 === 0).join("__");

async function dumpCollection(col) {
  let last = null;
  for (;;) {
    let q = col.orderBy("__name__").limit(500);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    for (const d of snap.docs) {
      const st = streamFor(groupName(col));
      st.s.write(JSON.stringify({ path: d.ref.path, data: encode(d.data()) }) + "\n");
      st.n++;
      for (const sub of await d.ref.listCollections()) await dumpCollection(sub);
    }
    last = snap.docs.at(-1);
    process.stdout.write(`\r${col.path}: ${streamFor(groupName(col)).n} tài liệu   `);
  }
  // Tài liệu "ma" (không có dữ liệu nhưng có bộ sưu tập con) không được liệt kê ở trên.
}

for (const col of await db.listCollections()) {
  await dumpCollection(col);
  process.stdout.write("\n");
}
for (const [name, st] of streams) {
  await new Promise(r => st.s.end(r));
  const sha256 = createHash("sha256").update(readFileSync(st.file)).digest("hex");
  manifest.collections[name] = { docs: st.n, file: name + ".jsonl", sha256 };
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(`\nĐã xuất ${Object.values(manifest.collections).reduce((t, c) => t + c.docs, 0)} tài liệu, ${streams.size} tệp vào ${out}`);
console.table(Object.fromEntries(Object.entries(manifest.collections).map(([k, v]) => [k, v.docs])));
