// Danh mục trường để người dùng tự khai khi đăng ký: Tỉnh → THPT; Tỉnh → Phường/Xã → THCS.
//   Khác với bộ sưu tập "schools" (trường đã ký, có hạn mức tài khoản): chọn trường ở đây không cho thêm quyền nào.
//   Nạp từ tệp Excel của Bộ/Sở ở trang Quản trị › Danh mục trường, hoặc server/tools/nap-truong.mjs.
//   users/{uid}.khaiTruong = { cap, tinh, xa, xaTen, ma, ten, tuNhap }
"use strict";
const fs = require("fs");
const path = require("path");
const { HttpsError } = require("./shims/index.js");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS school_catalog (
  province text NOT NULL, level text NOT NULL, ward text NOT NULL, code text NOT NULL DEFAULT '', name text NOT NULL,
  source text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (province, level, ward, name)
);`;
const LEVELS = ["thpt", "thcs"];
const clean = s => String(s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
const key = s => clean(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
const bareProv = s => key(s).replace(/^(thanh pho|tinh|tp)\s+/, "");
const bareWard = s => key(s).replace(/^(phuong|xa|dac khu)\s+/, "");
// Trường đã đổi tên, giải thể còn giữ mã cho thí sinh cũ; trường nghề, đại học: không đưa vào danh sách chọn.
const SKIP = /\(\s*(trước|cũ|đến|từ)(?=\s|\))|trước (năm|ngày|\d)|^(trường |phân hiệu .*)?(cđ|cđn|cao đẳng|tc|tcn|trung cấp|đh|đại học|học viện|quân nhân|(trường )?học ở nước ngoài)(?=[\s,-]|$)|khu vực \d/iu;
const HAS_THCS = /THCS|trung học cơ sở|\bcấp 2\b|\bPTCS\b|phổ thông cơ sở/iu;
const HAS_THPT = /THPT|trung học phổ thông|\bcấp 3\b|GDTX|GDNN|giáo dục thường xuyên/iu;

class Catalog {
  constructor({ store, dataDir }) {
    this.store = store;
    const w = JSON.parse(fs.readFileSync(path.join(dataDir, "xa-phuong.json"), "utf8"));
    this.wards = w.xa; this.provCode = w.ma;
    this.byProv = new Map(Object.entries(w.ma).flatMap(([id, ma]) => [[ma, id], [id, id], [bareProv(id.replace(/-/g, " ")), id]]));
    this.byProv.set("thua thien hue", "hue"); this.byProv.set("hcm", "ho-chi-minh");
  }
  init() { return this.store.pool.query(SCHEMA); }
  sql(q, a) { return this.store.pool.query(q, a); }
  provinceOf(x) { const s = clean(x); return this.byProv.get(s) || this.byProv.get(s.padStart(2, "0")) || this.byProv.get(bareProv(s)) || null; }
  ward(prov, code) { return (this.wards[prov] || []).find(w => w[0] === code) || null; }
  // Theo mã 5 số; không có mã thì theo tên trong tỉnh (trùng tên thì phải ghi rõ Phường/Xã).
  wardOf(prov, code, name) {
    const c = clean(code).replace(/\D/g, "").slice(0, 5).padStart(5, "0"), byCode = this.ward(prov, c);
    if (byCode) return byCode;
    const list = this.wards[prov] || [], full = list.filter(w => key(w[1]) === key(name));
    if (full.length === 1) return full[0];
    const b = name ? list.filter(w => bareWard(w[1]) === bareWard(name)) : [];
    return b.length === 1 ? b[0] : null;
  }
  async names(tinh, cap) { return (await this.sql("SELECT name FROM school_catalog WHERE province = $1 AND level = $2", [tinh, cap])).rows.map(x => x.name); }
  // Trường đang dùng dhs (bộ sưu tập "schools") trong tỉnh; tên không ghi cấp thì xếp vào THPT.
  async active(tinh, cap) {
    const r = await this.sql("SELECT data->>'name' AS ten FROM docs WHERE coll = 'schools' AND data->>'provinceId' = $1", [tinh]);
    return [...new Set(r.rows.map(x => clean(x.ten)))].filter(t => t && (cap === "thcs" ? HAS_THCS.test(t) : HAS_THPT.test(t) || !HAS_THCS.test(t)));
  }
  // Danh sách cho ô chọn (công khai, không cần đăng nhập).
  async list({ tinh, cap, xa }) {
    if (!this.wards[tinh] || !LEVELS.includes(cap)) return [];
    if (cap === "thcs" && !this.ward(tinh, xa)) return [];
    const r = await this.sql(`SELECT code, name, ward FROM school_catalog WHERE province = $1 AND level = $2 ${cap === "thcs" ? "AND ward = $3" : ""} LIMIT 2000`, cap === "thcs" ? [tinh, cap, xa] : [tinh, cap]);
    const co = new Set((cap === "thcs" ? await this.names(tinh, cap) : r.rows.map(x => x.name)).map(key));
    const them = (await this.active(tinh, cap)).filter(x => !co.has(key(x))).map(ten => ({ ten, xa: xa || "" }));
    return r.rows.map(x => ({ ten: x.name, xa: x.ward })).concat(them).sort((a, b) => a.ten.localeCompare(b.ten, "vi", { numeric: true }));
  }
  // Kiểm tra trường người đăng ký khai. Trả về phần lưu vào hồ sơ; lỗi thì trả { error }.
  async declare(t) {
    t = t || {};
    const cap = t.cap, tinh = t.tinh;
    if (!LEVELS.includes(cap)) return { error: "Chọn cấp học THCS hoặc THPT." };
    if (!this.wards[tinh]) return { error: "Chọn tỉnh/thành phố." };
    let w = t.xa ? this.ward(tinh, String(t.xa)) : null;
    if (cap === "thcs" && !w) return { error: "Chọn phường/xã của trường." };
    const ten = clean(t.ten).slice(0, 120);
    if (ten.length < 3) return { error: "Chọn trường, hoặc nhập tên trường nếu không có trong danh sách." };
    if (t.tuNhap) return { cap, tinh, xa: w ? w[0] : "", xaTen: w ? w[1] : "", ma: "", ten, tuNhap: true };
    const r = (await this.sql("SELECT * FROM school_catalog WHERE province = $1 AND level = $2 AND name = $3 AND ($4 = '' OR ward = $4) LIMIT 1", [tinh, cap, ten, String(t.xa || "")])).rows[0];
    if (!r && (await this.active(tinh, cap)).includes(ten)) return { cap, tinh, xa: w ? w[0] : "", xaTen: w ? w[1] : "", ma: "", ten };
    if (!r) return { error: "Trường không có trong danh mục. Chọn lại trường." };
    w = this.ward(tinh, r.ward);
    return { cap, tinh, xa: r.ward, xaTen: w ? w[1] : "", ma: r.code, ten: r.name };
  }
  // rows: [{ tinh, maXa, xa, ma, ten, cap }]; thay toàn bộ (tỉnh, cấp) có trong tệp. dryRun: chỉ đối chiếu.
  async load(rows, { source = "", level = "", dryRun = false } = {}) {
    const out = new Map(), errors = [], skipped = [];
    rows.forEach((r, i) => {
      const ten = clean(r.ten).slice(0, 120), dong = r.dong || i + 1;
      if (!ten) return;
      if (SKIP.test(ten)) { skipped.push(ten); return; }
      const prov = this.provinceOf(r.tinh);
      if (!prov) { errors.push({ dong, ten, loi: `Không nhận ra tỉnh “${clean(r.tinh)}”` }); return; }
      const w = this.wardOf(prov, r.maXa, r.xa);
      if (!w) { errors.push({ dong, ten, loi: `Không nhận ra phường/xã “${clean(r.xa || r.maXa)}”` }); return; }
      const c = key(r.cap), lv = new Set();
      if (/thpt|cap 3|pho thong trung hoc|trung hoc pho thong/.test(c)) lv.add("thpt");
      if (/thcs|cap 2|trung hoc co so/.test(c)) lv.add("thcs");
      if (!lv.size && LEVELS.includes(level)) lv.add(level);
      if (!lv.size && HAS_THPT.test(ten)) lv.add("thpt");
      if (HAS_THCS.test(ten)) lv.add("thcs");
      if (!lv.size) { errors.push({ dong, ten, loi: "Không rõ cấp học: thêm cột Cấp học hoặc chọn cấp cho cả tệp" }); return; }
      for (const l of lv) out.set([prov, l, w[0], ten].join("|"), { prov, l, w: w[0], ma: clean(r.ma), ten, chinh: !(l === "thcs" && lv.has("thpt")) });
    });
    const items = [...out.values()];
    // Trường liên cấp trong tệp THPT chỉ bổ sung vào cấp THCS, không xóa danh sách THCS đang có.
    const scopes = [...new Set(items.filter(x => x.chinh).map(x => x.prov + "|" + x.l))];
    const count = {}; for (const x of items) count[x.l] = (count[x.l] || 0) + 1;
    if (!dryRun && items.length) await this.store.tx(async c => {
      for (const s of scopes) { const [p, l] = s.split("|"); await c.query("DELETE FROM school_catalog WHERE province = $1 AND level = $2 AND NOT ($2 = 'thcs' AND name ~* 'THPT')", [p, l]); }
      for (let i = 0; i < items.length; i += 500) {
        const b = items.slice(i, i + 500), f = k => b.map(x => x[k]);
        await c.query(`INSERT INTO school_catalog (province, level, ward, code, name, source) SELECT a, b, c, d, e, $6 FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) AS t(a, b, c, d, e)
          ON CONFLICT (province, level, ward, name) DO UPDATE SET code = EXCLUDED.code, source = EXCLUDED.source, updated_at = now()`, [f("prov"), f("l"), f("w"), f("ma"), f("ten"), clean(source).slice(0, 200)]);
      }
    });
    return { tong: items.length, thpt: count.thpt || 0, thcs: count.thcs || 0, tinh: new Set(items.map(x => x.prov)).size, boQua: skipped.length, soLoi: errors.length, loi: errors.slice(0, 50) };
  }
  handlers() {
    const admin = async s => { const r = await this.store.get(null, "users/" + s.uid); if (!r || r.data.role !== "admin") throw new HttpsError("permission-denied", "Chỉ Quản trị hệ thống."); };
    return {
      catalogStatus: async s => {
        await admin(s);
        const n = await this.sql("SELECT province, level, count(*)::int n, count(DISTINCT ward)::int xa, max(updated_at) luc, max(source) nguon FROM school_catalog GROUP BY 1, 2");
        const t = await this.sql(`SELECT data->'khaiTruong'->>'tinh' tinh, data->'khaiTruong'->>'cap' cap, data->'khaiTruong'->>'xa' xa, data->'khaiTruong'->>'xaTen' "xaTen", data->'khaiTruong'->>'ten' ten, count(*)::int n
          FROM docs WHERE coll = 'users' AND data->'khaiTruong'->>'tuNhap' = 'true' GROUP BY 1, 2, 3, 4, 5 ORDER BY 6 DESC LIMIT 100`);
        return { muc: n.rows.map(x => ({ tinh: x.province, cap: x.level, n: x.n, xa: x.xa, luc: x.luc.toISOString(), nguon: x.nguon })), tongXa: Object.fromEntries(Object.entries(this.wards).map(([k, v]) => [k, v.length])), tuNhap: t.rows };
      },
      catalogImport: async (s, d) => {
        await admin(s);
        if (!Array.isArray(d.rows) || !d.rows.length || d.rows.length > 20000) throw new HttpsError("invalid-argument", "Tệp trống hoặc quá 20.000 dòng.");
        return this.load(d.rows, { source: d.source, level: d.level, dryRun: d.dryRun !== false });
      },
      // Nhận tên trường người dùng tự nhập vào danh mục (có thể sửa tên), gắn lại cho các tài khoản đã khai tên đó.
      catalogAdopt: async (s, d) => {
        await admin(s);
        const w = this.wardOf(d.tinh, d.xa, d.xaTen), ten = clean(d.ten).slice(0, 120);
        if (!w || !LEVELS.includes(d.cap) || ten.length < 3) throw new HttpsError("invalid-argument", "Cần chọn phường/xã và tên trường.");
        await this.sql("INSERT INTO school_catalog (province, level, ward, name, source) VALUES ($1,$2,$3,$4,'Người dùng khai') ON CONFLICT DO NOTHING", [d.tinh, d.cap, w[0], ten]);
        await this.sql(`UPDATE docs SET data = jsonb_set(data, '{khaiTruong}', $1::jsonb) WHERE coll = 'users' AND data->'khaiTruong'->>'tuNhap' = 'true'
          AND data->'khaiTruong'->>'tinh' = $2 AND data->'khaiTruong'->>'cap' = $3 AND data->'khaiTruong'->>'xa' = $4 AND data->'khaiTruong'->>'ten' = $5`,
          [JSON.stringify({ cap: d.cap, tinh: d.tinh, xa: w[0], xaTen: w[1], ma: "", ten }), d.tinh, d.cap, String(d.xaCu ?? d.xa ?? ""), String(d.tenCu || d.ten)]);
        return { ok: true };
      }
    };
  }
}
module.exports = { Catalog, clean, key };
