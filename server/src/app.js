// Máy chủ HTTP của dayhocso.vn trên hạ tầng trong nước.
//   /api/auth/*   đăng nhập, phiên, đổi mật khẩu (thay Firebase Authentication)
//   /api/db/*     đọc, truy vấn, ghi tài liệu theo phân quyền ở policies.js (thay Firestore phía trình duyệt)
//   /api/call/:fn hàm máy chủ trong functions/ (thay Cloud Functions, cùng giao thức {data} → {result})
//   còn lại       tệp tĩnh của giao diện (khi bật STATIC_DIR; trên máy thật Nginx phục vụ)
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const V = require("./values.js");
const runtime = require("./runtime.js");
const { Store } = require("./store.js");
const { Accounts, AuthError, signJwt, verifyJwt } = require("./accounts.js");
const { loadFunctions, HttpsError, STATUS } = require("./shims/index.js");
const fsShim = require("./shims/firestore.js");
const P = require("./policies.js");
const { Sessions, LoginRefused } = require("./sessions.js");
const { Mailer } = require("./mail.js");
const { Catalog } = require("./schools-catalog.js");
const { Retention } = require("./retention.js");
const { Signup, SignupError } = require("./signup.js");
const { Tutor } = require("./tutor.js");

const MAX_BODY = 25 * 1024 * 1024;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp", ".woff2": "font/woff2",
  ".zip": "application/zip", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".mp4": "video/mp4",
  ".xml": "application/xml", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf" };

class ApiError extends Error { constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; } }

async function createServer(cfg) {
  const store = new Store(cfg.databaseUrl);
  await store.init();
  const accounts = new Accounts(store, { firebaseHashConfig: cfg.firebaseHashConfig });
  const sessions = new Sessions(store, { sessionHours: cfg.sessionHours });
  await sessions.init();
  const functionsDir = cfg.functionsDir || path.resolve(__dirname, "../../functions");
  const dataDir = cfg.dataDir || path.resolve(__dirname, "../../data");
  const catalog = new Catalog({ store, dataDir });
  await catalog.init();
  const signup = new Signup({ store, accounts, sessions, mailer: new Mailer(cfg.mail), google: cfg.google, publicUrl: cfg.publicUrl, open: cfg.openRegister, functionsDir, catalog, legal: cfg.legalVersion });
  await signup.init();
  const retention = new Retention({ store, signup, mailer: signup.mailer, publicUrl: cfg.publicUrl });
  const tutor = new Tutor({ store, dataDir, cfg: cfg.ai });
  await tutor.init();
  setInterval(() => Promise.all([sessions.cleanup(), signup.cleanup(), tutor.cleanup(), retention.run()]).catch(e => console.error("cleanup", e)), 24 * 3600 * 1000).unref();
  accounts.sessions = sessions;
  const own = { ...sessions.handlers(), ...signup.handlers(), ...catalog.handlers(), ...retention.handlers(), ...tutor.handlers() };
  runtime.store = store; runtime.accounts = accounts; runtime.config = cfg;
  // Hàm máy chủ đọc cấu trúc đề, ngân hàng tệp tại chỗ (functions/bank.js) thay vì tải từ dayhocso.vn.
  if (!process.env.DHS_DATA_DIR) process.env.DHS_DATA_DIR = cfg.dataDir || path.resolve(__dirname, "../../data");
  const functions = loadFunctions(cfg.functionsDir);
  const BANK = require(path.join(cfg.functionsDir || path.resolve(__dirname, "../../functions"), "bank.js"));
  const secret = cfg.jwtSecret || crypto.randomBytes(32).toString("hex");
  const db = fsShim.getFirestore();
  const loginTries = new Map(); // ip -> [thời điểm]

  const getDocData = async p => { const r = await store.get(null, p); return r ? r.data : null; };
  const send = (res, status, obj, headers = {}) => {
    const body = JSON.stringify(obj);
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
    res.end(body);
  };
  const readBody = req => new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on("data", c => { n += c.length; if (n > MAX_BODY) { reject(new ApiError(413, "too-large", "Dữ liệu gửi lên quá lớn.")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch (e) { reject(new ApiError(400, "invalid-argument", "JSON không hợp lệ.")); } });
    req.on("error", reject);
  });
  // Nginx nối địa chỉ thật vào cuối X-Forwarded-For; phần đứng trước do máy khách tự khai, không tin.
  const clientIp = req => (cfg.trustProxy && req.headers["x-forwarded-for"] ? String(req.headers["x-forwarded-for"]).split(",").at(-1).trim() : req.socket.remoteAddress);
  async function sessionOf(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
    if (!m) return null;
    const claims = verifyJwt(m[1], secret);
    if (!claims) return null;
    const ended = await sessions.check(claims.uid, claims.sid);
    if (ended) { req.sessionEnded = ended; return null; }
    const u = await accounts.sessionUser(claims);
    return u && { ...u, sid: claims.sid };
  }
  const tokenFor = (u, sid) => signJwt({ uid: u.uid, email: u.email, sid }, secret, cfg.sessionHours * 3600);
  const cookieOf = (req, name) => (String(req.headers.cookie || "").split(/;\s*/).find(x => x.startsWith(name + "=")) || "").slice(name.length + 1);
  const userView = u => ({ uid: u.uid, email: u.email, providerData: u.providerData, metadata: u.metadata });
  const docOut = r => ({ id: r.id, path: r.path, data: V.toStored(r.data) });

  async function api(req, res, url) {
    const route = url.pathname.replace(/^\/api\//, "");
    if (req.method === "GET" && route === "health") {
      await store.pool.query("SELECT 1");
      return send(res, 200, { ok: true, functions: Object.keys(functions).length, time: new Date().toISOString() });
    }
    if (req.method === "GET" && route === "truong") return send(res, 200, await catalog.list(Object.fromEntries(url.searchParams)), { "cache-control": "public, max-age=600" });
    if (req.method === "GET" && route === "config") return send(res, 200, signup.publicConfig());
    // Google: chuyển sang trang đăng nhập của Google rồi quay lại trang đăng nhập với mã dùng một lần (nằm sau dấu #, không vào nhật kí máy chủ).
    const secure = String(cfg.publicUrl || "").startsWith("https:") ? "; Secure" : "";
    if (req.method === "GET" && route === "auth/google/start") {
      const g = signup.googleStart();
      res.writeHead(302, { location: g.url, "cache-control": "no-store", "set-cookie": `dhs_g=${g.cookie}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=600${secure}` });
      return res.end();
    }
    if (req.method === "GET" && route === "auth/google/callback") {
      const ve = await signup.googleCallback(url.searchParams, cookieOf(req, "dhs_g")).catch(e => { console.error("google", e.message); return null; });
      res.writeHead(302, { location: "/#/google?" + (ve ? "ve=" + ve : "loi=1"), "cache-control": "no-store" });
      return res.end();
    }
    if (req.method !== "POST") throw new ApiError(405, "method-not-allowed", "Chỉ nhận POST.");
    const body = await readBody(req);
    const session = await sessionOf(req);
    if (req.sessionEnded && !route.startsWith("auth/")) throw new ApiError(401, "auth/session-ended", "Phiên đăng nhập đã kết thúc.", { reason: req.sessionEnded });

    // ----- Đăng nhập -----
    if (route === "auth/login") {
      const ip = clientIp(req), now = Date.now();
      // Cả trường thường đi chung một IP: đếm lần sai theo từng tài khoản (10/phút), IP chỉ chặn khi quá 300/phút.
      const key = ip + "|" + String(body.email || "").toLowerCase();
      const recent = k => (loginTries.get(k) || []).filter(t => now - t < 60000);
      const tries = recent(key), ipTries = recent(ip);
      if (loginTries.size > 20000) loginTries.clear();
      if (tries.length >= 10 || ipTries.length >= 300) throw new ApiError(429, "auth/too-many-requests", "Đăng nhập sai quá nhiều lần, thử lại sau 1 phút.");
      try {
        const u = await accounts.signIn(String(body.email || ""), String(body.password || ""));
        loginTries.delete(key);
        const sid = await sessions.open(u.uid, sessions.clientInfo(req, ip, body.deviceId), { removeDevice: body.removeDevice });
        return send(res, 200, { token: tokenFor(u, sid), user: userView(u) });
      } catch (e) {
        if (e instanceof LoginRefused) throw new ApiError(403, e.code, e.message, e.details);
        tries.push(now); loginTries.set(key, tries); ipTries.push(now); loginTries.set(ip, ipTries);
        if (e instanceof AuthError) throw new ApiError(400, e.code, e.message);
        throw e;
      }
    }
    // ----- Tự đăng ký, quên mật khẩu, Google (signup.js) -----
    const openSession = async (u, removeDevice) => {
      const sid = await sessions.open(u.uid, sessions.clientInfo(req, clientIp(req), body.deviceId), { removeDevice });
      await store.pool.query("UPDATE accounts SET last_sign_in_at = now() WHERE uid = $1", [u.uid]);
      return { token: tokenFor(u, sid), user: userView(await accounts.getUser(u.uid)) };
    };
    const flow = { "auth/register": () => signup.register(body, clientIp(req)),
      "auth/register/verify": async () => openSession(await signup.registerVerify(body, clientIp(req))),
      "auth/reset": () => signup.resetRequest(body, clientIp(req)), "auth/reset/verify": () => signup.resetVerify(body, clientIp(req)),
      "auth/parent": () => signup.parent(body, clientIp(req)),
      "auth/google/finish": async () => {
        const r = await signup.googleLogin(body, cookieOf(req, "dhs_g"), clientIp(req));
        if (r.needRegister) return r;
        const out = await openSession(r.user, body.removeDevice);
        r.done();
        return out;
      } }[route];
    if (flow) {
      try { return send(res, 200, await flow()); }
      catch (e) {
        if (e instanceof LoginRefused) throw new ApiError(403, e.code, e.message, e.details);
        if (e instanceof SignupError) throw new ApiError(e.status, e.code, e.message);
        throw e;
      }
    }
    if (route === "auth/me") {
      if (!session) return send(res, 200, { user: null, ended: req.sessionEnded });
      return send(res, 200, { user: userView(await accounts.getUser(session.uid)) });
    }
    if (route === "auth/logout") {
      if (session) await sessions.end(session.uid, "logout", { sid: session.sid });
      return send(res, 200, { ok: true });
    }
    if (route === "auth/password") {
      if (!session) throw new ApiError(401, "unauthenticated", "Chưa đăng nhập.");
      if (!(await accounts.checkPassword(session.uid, String(body.oldPassword || "")))) throw new ApiError(400, "auth/wrong-password", "Mật khẩu hiện tại không đúng.");
      try { await accounts.updateUser(session.uid, { password: String(body.newPassword || "") }); }
      catch (e) { if (e instanceof AuthError) throw new ApiError(400, e.code, e.message); throw e; }
      // Đổi mật khẩu: mọi máy khác thoát, máy này nhận phiên mới.
      return send(res, 200, { token: tokenFor(session, await sessions.renew(session.sid)) });
    }

    // ----- Dữ liệu -----
    if (route.startsWith("db/")) {
      if (!session) throw new ApiError(401, "unauthenticated", "Chưa đăng nhập.");
      const ctx = P.makeCtx(session, getDocData);
      if (route === "db/get") {
        const r = await store.get(null, String(body.path));
        if (!(await P.canRead(ctx, body.path, r ? r.data : null))) throw new ApiError(403, "permission-denied", "Không có quyền đọc " + body.path);
        return send(res, 200, r ? { exists: true, ...docOut(r) } : { exists: false, id: String(body.path).split("/").pop(), path: body.path });
      }
      if (route === "db/query") {
        const spec = { coll: String(body.coll), where: (body.where || []).map(([f, op, v]) => [f, op, V.fromWire(v)]),
          orderBy: body.orderBy || [], after: body.after ? { path: String(body.after) } : undefined };
        const want = body.limit ? Number(body.limit) : Infinity;
        const out = [];
        let after = spec.after;
        for (let page = 0; out.length < want && page < 50; page++) {
          const rows = await store.query(null, { ...spec, after, limit: 500 });
          for (const r of rows) {
            if (await P.canRead(ctx, r.path, r.data)) out.push(docOut(r));
            if (out.length >= want) break;
          }
          if (rows.length < 500) break;
          after = { path: rows.at(-1).path };
          if ((spec.orderBy || []).length > 1) break;
        }
        return send(res, 200, { docs: out });
      }
      if (route === "db/write") {
        const ops = Array.isArray(body.ops) ? body.ops : [];
        if (!ops.length || ops.length > 500) throw new ApiError(400, "invalid-argument", "Cần 1–500 lệnh ghi.");
        const now = V.Timestamp.now();
        const wctx = P.makeCtx(session, getDocData, now);
        await store.tx(async c => {
          for (const o of ops) {
            const ref = db.doc(String(o.path));
            const cur = await store.get(c, ref.path, { lock: true });
            const type = o.op === "set" ? "set" : o.op === "update" ? "update" : o.op === "delete" ? "delete" : o.op === "create" ? "create" : null;
            if (!type) throw new ApiError(400, "invalid-argument", "Lệnh ghi không hợp lệ: " + o.op);
            let after = null;
            const data = o.data !== undefined ? V.fromWire(o.data) : undefined;
            if (type === "update" && !cur) throw new ApiError(404, "not-found", "Không có tài liệu: " + ref.path);
            if (type === "create" && cur) throw new ApiError(409, "already-exists", "Tài liệu đã có: " + ref.path);
            if (type === "set" || type === "create") after = o.merge ? V.mergeDeep(cur ? cur.data : {}, data, now) : V.resolveAll(data, cur ? cur.data : undefined, now);
            if (type === "update") after = V.applyUpdate(cur.data, data, now);
            const kind = type === "delete" ? "delete" : cur ? "update" : "create";
            if (!(await P.canWrite(wctx, kind, ref.path, cur ? cur.data : null, after))) throw new ApiError(403, "permission-denied", "Không có quyền ghi " + ref.path);
            if (type === "delete") { if (cur) await store.del(c, ref.path); }
            else await store.put(c, ref.path, after);
          }
        });
        // Duyệt, rút, sửa câu hỏi có tác dụng ngay, không chờ bộ nhớ đệm ngân hàng (5 phút).
        if (ops.some(o => String(o.path).startsWith("questions/"))) BANK.forgetBank();
        return send(res, 200, { ok: true });
      }
      throw new ApiError(404, "not-found", "Không có " + route);
    }

    // ----- Hàm máy chủ -----
    if (route.startsWith("call/")) {
      const name = route.slice(5);
      if (Object.hasOwn(own, name)) {
        if (!session) throw new ApiError(401, "unauthenticated", "Chưa đăng nhập.");
        try { return send(res, 200, { result: await own[name](session, V.fromWire(body.data ?? {}) || {}, { ip: clientIp(req), ua: String(req.headers["user-agent"] || "").slice(0, 200) }) }); }
        catch (e) { if (e instanceof HttpsError) return send(res, STATUS[e.code] || 500, { error: { status: e.code, message: e.message } }); throw e; }
      }
      const fn = functions[name];
      if (!fn) throw new ApiError(404, "not-found", "Không có hàm " + name);
      const request = { data: V.fromWire(body.data ?? null), auth: session ? { uid: session.uid, token: { email: session.email, uid: session.uid } } : null,
        rawRequest: { ip: clientIp(req), headers: { ...req.headers, "x-forwarded-for": clientIp(req) } }, acceptsStreaming: false };
      try {
        await signup.before(name, session, request.data);
        const result = await fn(request);
        return send(res, 200, { result: V.toStored(result === undefined ? null : result) });
      } catch (e) {
        if (e instanceof HttpsError) return send(res, STATUS[e.code] || 500, { error: { status: e.code, message: e.message, details: e.details } });
        throw e;
      }
    }
    throw new ApiError(404, "not-found", "Không có " + route);
  }

  function serveStatic(req, res, url) {
    if (!cfg.staticDir) { res.writeHead(404); return res.end(); }
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(cfg.staticDir, path.normalize(p).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(path.resolve(cfg.staticDir)) || /(^|[/\\])(\.|(functions|server|tools|docs|bank-private|firebase|node_modules)([/\\]|$))/.test(path.relative(cfg.staticDir, file))) { res.writeHead(404); return res.end(); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }); return res.end("Không tìm thấy"); }
      res.writeHead(200, { "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache", "content-length": st.size });
      fs.createReadStream(file).pipe(res);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (!url.pathname.startsWith("/api/")) return serveStatic(req, res, url);
    try { await api(req, res, url); }
    catch (e) {
      if (e instanceof ApiError) return send(res, e.status, { error: { status: e.code, message: e.message, details: e.details } });
      console.error(new Date().toISOString(), url.pathname, e);
      send(res, 500, { error: { status: "internal", message: "Lỗi máy chủ." } });
    }
  });
  server.store = store; server.sessions = sessions; server.signup = signup; server.accounts = accounts; server.functions = functions;
  return server;
}

module.exports = { createServer };
