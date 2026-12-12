// Kho tài liệu trên PostgreSQL: mỗi tài liệu Firestore là một dòng (đường dẫn, bộ sưu tập, dữ liệu jsonb).
// Giữ nguyên mô hình dữ liệu của Firestore để chuyển dữ liệu 1-1 và chạy lại mã hiện có.
"use strict";
const { Pool } = require("pg");
const V = require("./values.js");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS docs (
  path        text PRIMARY KEY,
  coll        text NOT NULL,
  id          text NOT NULL,
  data        jsonb NOT NULL,
  create_time timestamptz NOT NULL DEFAULT now(),
  update_time timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS docs_coll_idx ON docs (coll);
CREATE INDEX IF NOT EXISTS docs_data_idx ON docs USING gin (data jsonb_path_ops);
CREATE TABLE IF NOT EXISTS accounts (
  uid             text PRIMARY KEY,
  email           text UNIQUE,
  display_name    text,
  password_hash   text,
  password_salt   text,
  password_algo   text,
  providers       jsonb NOT NULL DEFAULT '["password"]',
  disabled        boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_sign_in_at timestamptz,
  tokens_valid_after timestamptz NOT NULL DEFAULT now() - interval '1 minute'
);
`;

function split(path) {
  const segs = String(path).split("/").filter(Boolean);
  return segs;
}
function docParts(path) {
  const segs = split(path);
  if (!segs.length || segs.length % 2) throw new Error("Đường dẫn tài liệu không hợp lệ: " + path);
  return { path: segs.join("/"), coll: segs.slice(0, -1).join("/"), id: segs.at(-1) };
}

class Store {
  constructor(connectionString) {
    this.pool = new Pool({ connectionString, max: Number(process.env.DB_POOL || 10) });
  }
  async init() { await this.pool.query(SCHEMA); }
  async close() { await this.pool.end(); }

  // Chạy fn(client) trong một giao dịch SERIALIZABLE; tự chạy lại khi xung đột (tối đa 5 lần).
  async tx(fn) {
    for (let attempt = 0; ; attempt++) {
      const c = await this.pool.connect();
      try {
        await c.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
        const r = await fn(c);
        await c.query("COMMIT");
        return r;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        if ((e.code === "40001" || e.code === "40P01") && attempt < 5) { await new Promise(r => setTimeout(r, 20 * (attempt + 1))); continue; }
        throw e;
      } finally { c.release(); }
    }
  }
  q(c) { return c || this.pool; }

  async get(c, path, { lock = false } = {}) {
    const p = docParts(path);
    const r = await this.q(c).query(`SELECT path, id, data, create_time, update_time FROM docs WHERE path = $1${lock ? " FOR UPDATE" : ""}`, [p.path]);
    return r.rows[0] ? row(r.rows[0]) : null;
  }
  async getMany(c, paths) {
    if (!paths.length) return [];
    const ps = paths.map(p => docParts(p).path);
    const r = await this.q(c).query("SELECT path, id, data, create_time, update_time FROM docs WHERE path = ANY($1)", [ps]);
    const m = new Map(r.rows.map(x => [x.path, row(x)]));
    return ps.map(p => m.get(p) || null);
  }
  // data: giá trị JS đã giải sentinel.
  async put(c, path, data) {
    const p = docParts(path);
    await this.q(c).query(
      `INSERT INTO docs (path, coll, id, data) VALUES ($1, $2, $3, $4)
       ON CONFLICT (path) DO UPDATE SET data = EXCLUDED.data, update_time = now()`,
      [p.path, p.coll, p.id, JSON.stringify(V.toStored(data))]);
  }
  async del(c, path) { await this.q(c).query("DELETE FROM docs WHERE path = $1", [docParts(path).path]); }
  async listCollections(c, parentPath) {
    const prefix = parentPath ? docParts(parentPath).path + "/" : "";
    const r = await this.q(c).query(
      "SELECT DISTINCT coll FROM docs WHERE coll LIKE $1 ESCAPE '\\'", [like(prefix) + "%"]);
    const depth = split(prefix).length;
    return [...new Set(r.rows.map(x => split(x.coll)).filter(s => s.length === depth + 1).map(s => s.join("/")))];
  }

  // spec = { coll, where: [[field, op, value]], orderBy: [[field, dir]], limit, offset, after: { path } }
  async query(c, spec) {
    const args = [split(spec.coll).join("/")];
    const conds = ["coll = $1"];
    const arg = v => { args.push(v); return "$" + args.length; };
    const fp = f => arg("{" + String(f).split(".").map(s => '"' + s.replace(/"/g, '\\"') + '"').join(",") + "}");
    for (const [f, op, value] of spec.where || []) {
      if (f === "__name__") {
        if (op === "==") conds.push(`path = ${arg(spec.coll + "/" + value)}`);
        else if (op === "in") conds.push(`path = ANY(${arg(value.map(v => spec.coll + "/" + v))})`);
        else throw new Error("Phép so sánh __name__ chưa hỗ trợ: " + op);
        continue;
      }
      const sv = x => JSON.stringify(V.toStored(x));
      const nest = x => JSON.stringify(String(f).split(".").reduceRight((acc, k) => ({ [k]: acc }), V.toStored(x)));
      switch (op) {
        case "==": conds.push(`data @> ${arg(nest(value))}::jsonb`); break;
        case "in": conds.push("(" + (value.length ? value.map(v => `data @> ${arg(nest(v))}::jsonb`).join(" OR ") : "false") + ")"); break;
        case "array-contains": conds.push(`data @> ${arg(nest([value]))}::jsonb`); break;
        case "array-contains-any": conds.push("(" + (value.length ? value.map(v => `data @> ${arg(nest([v]))}::jsonb`).join(" OR ") : "false") + ")"); break;
        case "!=": conds.push(`(data #> ${fp(f)}::text[] IS NOT NULL AND data #> ${fp(f)}::text[] <> ${arg(sv(value))}::jsonb)`); break;
        case "not-in": conds.push(`(data #> ${fp(f)}::text[] IS NOT NULL AND NOT (data #> ${fp(f)}::text[] = ANY(${arg(value.map(sv))}::jsonb[])))`); break;
        case "<": case "<=": case ">": case ">=":
          conds.push(`data #> ${fp(f)}::text[] ${op} ${arg(sv(value))}::jsonb`); break;
        default: throw new Error("Phép so sánh chưa hỗ trợ: " + op);
      }
    }
    const order = (spec.orderBy || []).map(([f, dir]) => {
      const e = `data #> ${fp(f)}::text[]`;
      conds.push(`${e} IS NOT NULL`);
      return { e, dir: dir === "desc" ? "DESC" : "ASC" };
    });
    if (spec.after) {
      const cur = await this.get(c, spec.after.path);
      if (cur) {
        if (order.length === 1) {
          const o = order[0], cmp = o.dir === "DESC" ? "<" : ">";
          const v = JSON.stringify(V.toStored(V.getPath(cur.data, spec.orderBy[0][0])) ?? null);
          conds.push(`(${o.e}, path) ${cmp} (${arg(v)}::jsonb, ${arg(cur.path)})`);
        } else if (!order.length) conds.push(`path > ${arg(cur.path)}`);
      }
    }
    let sql = `SELECT path, id, data, create_time, update_time FROM docs WHERE ${conds.join(" AND ")}`;
    sql += " ORDER BY " + [...order.map(o => `${o.e} ${o.dir}`), "path " + (order[0]?.dir || "ASC")].join(", ");
    let rows = (await this.q(c).query(sql + (spec.limit && !(spec.after && order.length > 1) ? ` LIMIT ${Number(spec.limit) | 0}` : "") + (spec.offset ? ` OFFSET ${Number(spec.offset) | 0}` : ""), args)).rows.map(row);
    if (spec.after && order.length > 1) {
      const i = rows.findIndex(r => r.path === split(spec.after.path).join("/"));
      if (i >= 0) rows = rows.slice(i + 1);
      if (spec.limit) rows = rows.slice(0, spec.limit);
    }
    return rows;
  }
}

function row(r) {
  return { path: r.path, id: r.id, data: V.fromStored(r.data), createTime: r.create_time, updateTime: r.update_time };
}
const like = s => s.replace(/[\\%_]/g, m => "\\" + m);

module.exports = { Store, docParts, split, SCHEMA };
