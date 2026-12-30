// Thử chất lượng gợi ý của Trợ lí AI trước khi mở cho người dùng, và xuất nhật kí để rà soát.
//   node server/tools/thu-ai.mjs thu <tệp.csv> [số câu]   sinh gợi ý cho từng phương án sai × 3 nấc của các bài đang bật (có tốn phí)
//   node server/tools/thu-ai.mjs nhat-ki <tệp.csv>        xuất nhật kí 90 ngày (không có tên, mã tài khoản), lượt bị báo sai lên đầu
// Đọc ANTHROPIC_API_KEY, DATABASE_URL từ biến môi trường hoặc server/.env. Tệp CSV mở được bằng Excel, có cột để giáo viên chấm.
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url), here = dirname(fileURLToPath(import.meta.url));
const { Tutor, tutorConfig } = require("../src/tutor.js");
const env = { ...process.env }, file = join(here, "../.env");
if (existsSync(file)) for (const l of readFileSync(file, "utf8").split("\n")) { const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(l); if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2"); }
const [, , viec, ra, so] = process.argv;
if (!["thu", "nhat-ki"].includes(viec) || !ra) { console.error("Cách dùng: node server/tools/thu-ai.mjs thu|nhat-ki <tệp.csv> [số câu]"); process.exit(1); }
// Ô bắt đầu bằng = + - @ được thêm dấu nháy để Excel không hiểu là công thức.
const o = v => { let s = String(v ?? ""); if (/^[=+\-@\t]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
const ghi = rows => writeFileSync(ra, "\ufeff" + rows.map(r => r.map(o).join(",")).join("\r\n"));

if (viec === "thu") {
  const cfg = tutorConfig(env);
  if (!cfg) { console.error("Thiếu ANTHROPIC_API_KEY."); process.exit(1); }
  const dataDir = join(here, "../../data"), t = new Tutor({ store: null, dataDir, cfg });
  if (!t.enabled) process.exit(1);
  const cat = JSON.parse(readFileSync(join(dataDir, "catalog.json"), "utf8"));
  const ids = cat.groups.flatMap(g => g.subjects).flatMap(s => (s.topics || []).filter(x => t.c.topics.includes(`${s.id}/${x.id}`)).flatMap(x => x.lessons.map(l => l.id)));
  const viecs = ids.map(id => t.lesson(id)).filter(Boolean).flatMap(l => [...l.questions.values()].flatMap(q =>
    (q.options ? q.options.map((x, i) => (x.correct ? null : [String(i), x.text])).filter(Boolean) : q.solution === "Đúng" ? [["false", "Sai"]] : q.solution === "Sai" ? [["true", "Đúng"]] : [["", ""]])
      .flatMap(([r, chon]) => [1, 2, 3].map(nac => ({ l, q, r, chon, nac })))));
  const n = Math.min(Number(so) || 100, viecs.length), chon = Array.from({ length: n }, (_, i) => viecs[Math.floor(i * viecs.length / n)]);
  const rows = [["Bài", "Câu", "Đề", "Phương án em chọn", "Đáp án", "Nấc", "Gợi ý của AI", "Tự động chặn lộ đáp án", "Đúng kiến thức (Đ/S)", "Lộ đáp án (C/K)", "Nhận xét của giáo viên"]];
  let usd = 0, loi = 0;
  for (const [i, v] of chon.entries()) {
    try { const r = await t.hint(v.l, v.q, v.nac, v.r); usd += r.usd; rows.push([v.l.title, v.q.title, v.q.ask, v.chon, v.q.solution, v.nac, r.text, r.leak ? "Có" : "", "", "", ""]); }
    catch (e) { console.error(`\n${v.l.id} ${v.q.title}: ${e.message}`); if (++loi >= 5) { console.error("Dừng vì lỗi nhiều."); break; } }
    process.stdout.write(`\r${i + 1}/${n} · ${usd.toFixed(4)} USD`);
    ghi(rows);
  }
  console.log(`\nĐã ghi ${rows.length - 1} dòng vào ${ra}`);
} else {
  const { Pool } = require("pg"), p = new Pool({ connectionString: env.DATABASE_URL });
  const r = (await p.query("SELECT * FROM ai_logs ORDER BY report IS NULL, id DESC")).rows;
  ghi([["Lúc", "Bài", "Loại", "Nấc", "Học sinh hỏi / chọn", "AI trả lời", "Báo sai", "USD"], ...r.map(x => [x.created_at.toISOString(), x.lesson_id, x.kind, x.level, x.ask, x.answer, x.report, x.usd])]);
  await p.end();
  console.log(`Đã ghi ${r.length} dòng vào ${ra}`);
}
