// Dọn trường thử nghiệm trước khi mở cho người dùng thật: xóa trường, tài khoản thuộc trường, kết quả học, kì thi của trường.
//   node server/tools/don-truong.mjs        liệt kê, rồi hỏi: XOA = xóa hết; GIU 2,3 = xóa hết trừ số 2 và 3; phím khác = không xóa
//   Chạy qua "chuyen-may-chu.sh don-truong" để có bản sao lưu trước khi xóa.
// Không đụng tới: tài khoản Quản trị, cấp Sở, tài khoản miễn phí, bài giảng, ngân hàng câu hỏi, danh mục trường, nhật ký hệ thống.
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
const require = createRequire(import.meta.url);
const { Store } = require("../src/store.js");
if (!process.env.DATABASE_URL) { console.error("Thiếu DATABASE_URL"); process.exit(1); }
const store = new Store(process.env.DATABASE_URL); await store.init();
const q = async (s, a, c = store.pool) => (await c.query(s, a)).rows;
const ds = await q(`SELECT s.id, s.data->>'name' ten, s.data->>'provinceId' tinh,
    (SELECT count(*)::int FROM docs u WHERE u.coll = 'users' AND u.data->>'schoolId' = s.id) tk,
    (SELECT string_agg(u.data->>'username', ', ' ORDER BY u.data->>'username') FROM (SELECT * FROM docs u WHERE u.coll = 'users' AND u.data->>'schoolId' = s.id LIMIT 8) u) ai,
    (SELECT count(*)::int FROM docs e WHERE e.coll = 'exams' AND e.data->>'schoolId' = s.id) kt
  FROM docs s WHERE s.coll = 'schools' ORDER BY 3, 2`);
if (!ds.length) { console.log("Không có trường nào trong hệ thống."); await store.close(); process.exit(0); }
console.log(`Hệ thống có ${ds.length} trường:`);
ds.forEach((x, i) => console.log(`  ${i + 1}. ${x.ten} (${x.tinh}): ${x.tk} tài khoản${x.ai ? " [" + x.ai + (x.tk > 8 ? ", …" : "") + "]" : ""}, ${x.kt} kì thi`));
console.log("Gõ XOA để xóa hết, GIU 2,3 để giữ lại số 2 và 3, phím khác để thôi. Xóa rồi không hoàn tác được trên trang.");
const rl = createInterface({ input: process.stdin }); process.stdout.write("> ");
const tl = String((await rl[Symbol.asyncIterator]().next()).value || "").trim().toUpperCase(); rl.close();
const g = /^GIU\s+(\d+(?:[\s,]+\d+)*)$/.exec(tl), giu = g ? g[1].split(/[\s,]+/).map(Number) : [];
if (!(tl === "XOA" || g) || giu.some(n => n < 1 || n > ds.length)) { console.log("Không xóa gì."); await store.close(); process.exit(0); }
const xoa = ds.filter((_, i) => !giu.includes(i + 1)), ids = xoa.map(x => x.id);
const kq = await store.tx(async c => {
  const u = await q("SELECT id, data->>'role' vai FROM docs WHERE coll = 'users' AND data->>'schoolId' = ANY($1)", [ids], c);
  if (u.some(x => x.vai === "admin")) throw new Error("Có tài khoản Quản trị nằm trong trường sắp xóa. Chưa xóa gì.");
  const uid = u.map(x => x.id);
  for (const t of ["sessions", "devices", "parent_consents"]) if ((await q("SELECT to_regclass($1) t", [t], c))[0].t) await c.query(`DELETE FROM ${t} WHERE uid = ANY($1)`, [uid]);
  await c.query("DELETE FROM accounts WHERE uid = ANY($1)", [uid]);
  // Tài liệu của trường hoặc của tài khoản trong trường, kèm mọi tài liệu con (ví dụ ảnh, đáp án của kì thi).
  const goc = (await q(`SELECT path FROM docs WHERE coll <> 'auditLogs' AND ((coll = 'schools' AND id = ANY($1)) OR (coll = 'users' AND id = ANY($2)) OR data->>'schoolId' = ANY($1)
    OR (coll IN ('progress', 'attempts', 'papers', 'joinRequests', 'examSessions') AND data->>'uid' = ANY($2)))`, [ids, uid], c)).map(x => x.path);
  const thi = (await q("SELECT id FROM docs WHERE path = ANY($1) AND coll = 'exams'", [goc], c)).map(x => x.id);
  const r = await c.query(`DELETE FROM docs WHERE coll <> 'auditLogs' AND (path = ANY($1) OR EXISTS (SELECT 1 FROM unnest($1::text[]) p WHERE starts_with(docs.path, p || '/')) OR data->>'examId' = ANY($2))`, [goc, thi]);
  // Trả hạn mức đã cấp cho Sở.
  for (const tinh of new Set(xoa.map(x => x.tinh))) await c.query(`UPDATE docs SET data = jsonb_set(data, '{allocated}', to_jsonb((SELECT coalesce(sum(coalesce((s.data->>'quota')::numeric, 200)), 0) FROM docs s WHERE s.coll = 'schools' AND s.data->>'provinceId' = $1))), update_time = now()
    WHERE path = 'provinces/' || $1`, [tinh]);
  return { tk: uid.length, thi: thi.length, tl: r.rowCount };
});
console.log(`Đã xóa ${xoa.length} trường, ${kq.tk} tài khoản, ${kq.thi} kì thi (${kq.tl} bản ghi). Còn ${ds.length - xoa.length} trường.`);
await store.close();
