// Tài khoản đăng nhập (thay Firebase Authentication): bảng accounts, mật khẩu băm scrypt, phiên JWT (HS256).
// Nhận được mật khẩu đã băm xuất từ Firebase (thuật toán "scrypt của Firebase") để người dùng không phải đặt lại;
// lần đăng nhập đúng đầu tiên sẽ băm lại theo chuẩn của máy chủ này.
"use strict";
const crypto = require("crypto");

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${h.toString("base64")}`;
}
function verifyNative(password, stored) {
  const [alg, N, r, p, salt, hash] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const want = Buffer.from(hash, "base64");
  const got = crypto.scryptSync(String(password), Buffer.from(salt, "base64"), want.length, { N: +N, r: +r, p: +p, maxmem: 256 * 1024 * 1024 });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// Thuật toán băm mật khẩu của Firebase Authentication (scrypt + AES-256-CTR khóa ký).
// cfg lấy ở Firebase Console › Authentication › Users › menu ⋮ › Password hash parameters:
//   { signerKey, saltSeparator, rounds, memCost } (khóa dạng base64).
function firebaseScryptHash(password, saltB64, cfg) {
  const salt = Buffer.concat([Buffer.from(saltB64, "base64"), Buffer.from(cfg.saltSeparator, "base64")]);
  const N = 2 ** Number(cfg.memCost);
  const key = crypto.scryptSync(Buffer.from(String(password), "utf8"), salt, 32,
    { N, r: Number(cfg.rounds), p: 1, maxmem: 256 * N * Number(cfg.rounds) + 1024 * 1024 });
  const cipher = crypto.createCipheriv("aes-256-ctr", key, Buffer.alloc(16, 0));
  return Buffer.concat([cipher.update(Buffer.from(cfg.signerKey, "base64")), cipher.final()]).toString("base64");
}
function verifyFirebase(password, hashB64, saltB64, cfg) {
  if (!cfg || !cfg.signerKey) return false;
  const got = Buffer.from(firebaseScryptHash(password, saltB64, cfg), "base64");
  const want = Buffer.from(hashB64, "base64");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// ---------- JWT HS256 ----------
const b64u = b => Buffer.from(b).toString("base64url");
function signJwt(payload, secret, ttlSec = 12 * 3600) {
  const now = Math.floor(Date.now() / 1000);
  const body = { ...payload, iat: now, exp: now + ttlSec };
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const data = head + "." + b64u(JSON.stringify(body));
  return data + "." + crypto.createHmac("sha256", secret).update(data).digest("base64url");
}
function verifyJwt(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const sig = crypto.createHmac("sha256", secret).update(parts[0] + "." + parts[1]).digest();
  const given = Buffer.from(parts[2], "base64url");
  if (sig.length !== given.length || !crypto.timingSafeEqual(sig, given)) return null;
  const body = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  if (!body.exp || body.exp < Math.floor(Date.now() / 1000)) return null;
  return body;
}

class AuthError extends Error { constructor(code, message) { super(message); this.code = code; } }
const newUid = () => crypto.randomBytes(21).toString("base64url").replace(/[-_]/g, "").slice(0, 28).padEnd(28, "0");

class Accounts {
  constructor(store, { firebaseHashConfig } = {}) { this.store = store; this.fbcfg = firebaseHashConfig || null; }
  rowToUser(r) {
    if (!r) return null;
    return {
      uid: r.uid, email: r.email, displayName: r.display_name || undefined, disabled: r.disabled,
      providerData: (r.providers || []).map(providerId => ({ providerId, uid: r.email, email: r.email })),
      metadata: { creationTime: r.created_at ? new Date(r.created_at).toUTCString() : null,
        lastSignInTime: r.last_sign_in_at ? new Date(r.last_sign_in_at).toUTCString() : null },
      tokensValidAfterTime: r.tokens_valid_after ? new Date(r.tokens_valid_after).toUTCString() : null
    };
  }
  async byUid(uid) { return (await this.store.pool.query("SELECT * FROM accounts WHERE uid = $1", [uid])).rows[0] || null; }
  async byEmail(email) { return (await this.store.pool.query("SELECT * FROM accounts WHERE email = $1", [String(email).toLowerCase()])).rows[0] || null; }

  // Giống firebase-admin/auth: createUser, updateUser, deleteUser, getUser, getUserByEmail.
  async createUser({ uid, email, password, displayName, disabled = false } = {}) {
    uid = uid || newUid();
    email = email ? String(email).toLowerCase() : null;
    if (email && await this.byEmail(email)) throw new AuthError("auth/email-already-exists", "Email đã được dùng cho tài khoản khác.");
    if (await this.byUid(uid)) throw new AuthError("auth/uid-already-exists", "Mã tài khoản đã tồn tại.");
    if (password !== undefined && String(password).length < 6) throw new AuthError("auth/invalid-password", "Mật khẩu phải có ít nhất 6 kí tự.");
    await this.store.pool.query(
      "INSERT INTO accounts (uid, email, display_name, password_hash, password_algo, disabled) VALUES ($1,$2,$3,$4,$5,$6)",
      [uid, email, displayName || null, password !== undefined ? hashPassword(password) : null, password !== undefined ? "scrypt" : null, !!disabled]);
    return this.rowToUser(await this.byUid(uid));
  }
  async updateUser(uid, props = {}) {
    const r = await this.byUid(uid);
    if (!r) throw new AuthError("auth/user-not-found", "Không có tài khoản.");
    const sets = [], args = [uid];
    const set = (col, v) => { args.push(v); sets.push(`${col} = $${args.length}`); };
    if (props.email !== undefined) set("email", props.email ? String(props.email).toLowerCase() : null);
    if (props.displayName !== undefined) set("display_name", props.displayName);
    if (props.password !== undefined) {
      if (String(props.password).length < 6) throw new AuthError("auth/invalid-password", "Mật khẩu phải có ít nhất 6 kí tự.");
      set("password_hash", hashPassword(props.password)); set("password_algo", "scrypt"); set("password_salt", null);
      sets.push("tokens_valid_after = now()");
    }
    if (props.disabled !== undefined) { set("disabled", !!props.disabled); if (props.disabled) sets.push("tokens_valid_after = now()"); }
    if (sets.length) await this.store.pool.query(`UPDATE accounts SET ${sets.join(", ")} WHERE uid = $1`, args);
    if (this.sessions && (props.password !== undefined || props.disabled)) await this.sessions.end(uid, props.disabled ? "disabled" : "password");
    return this.rowToUser(await this.byUid(uid));
  }
  async deleteUser(uid) {
    if (this.sessions) for (const t of ["sessions", "devices"]) await this.store.pool.query(`DELETE FROM ${t} WHERE uid = $1`, [uid]);
    const r = await this.store.pool.query("DELETE FROM accounts WHERE uid = $1", [uid]);
    if (!r.rowCount) throw new AuthError("auth/user-not-found", "Không có tài khoản.");
  }
  async getUser(uid) { const r = await this.byUid(uid); if (!r) throw new AuthError("auth/user-not-found", "Không có tài khoản."); return this.rowToUser(r); }
  async getUserByEmail(email) { const r = await this.byEmail(email); if (!r) throw new AuthError("auth/user-not-found", "Không có tài khoản."); return this.rowToUser(r); }
  async revokeRefreshTokens(uid) { await this.store.pool.query("UPDATE accounts SET tokens_valid_after = now() WHERE uid = $1", [uid]); }

  // Đăng nhập bằng email + mật khẩu.
  async signIn(email, password) {
    const r = await this.byEmail(email);
    const bad = () => new AuthError("auth/invalid-credential", "Sai tên đăng nhập hoặc mật khẩu.");
    if (!r || !r.password_hash) throw bad();
    let ok = false;
    if (r.password_algo === "scrypt") ok = verifyNative(password, r.password_hash);
    else if (r.password_algo === "firebase-scrypt") {
      ok = verifyFirebase(password, r.password_hash, r.password_salt, this.fbcfg);
      if (ok) await this.store.pool.query("UPDATE accounts SET password_hash = $2, password_algo = 'scrypt', password_salt = NULL WHERE uid = $1", [r.uid, hashPassword(password)]);
    }
    if (!ok) throw bad();
    if (r.disabled) throw new AuthError("auth/user-disabled", "Tài khoản đã bị khóa.");
    await this.store.pool.query("UPDATE accounts SET last_sign_in_at = now() WHERE uid = $1", [r.uid]);
    return this.rowToUser(await this.byUid(r.uid));
  }
  async checkPassword(uid, password) {
    const r = await this.byUid(uid);
    if (!r) return false;
    if (r.password_algo === "scrypt") return verifyNative(password, r.password_hash);
    if (r.password_algo === "firebase-scrypt") return verifyFirebase(password, r.password_hash, r.password_salt, this.fbcfg);
    return false;
  }
  // Phiên còn hiệu lực: tài khoản tồn tại, không khóa, phiên tạo sau mốc thu hồi.
  async sessionUser(claims) {
    if (!claims || !claims.uid) return null;
    const r = await this.byUid(claims.uid);
    if (!r || r.disabled) return null;
    if (claims.iat * 1000 < new Date(r.tokens_valid_after).getTime() - 1000) return null;
    return { uid: r.uid, email: r.email, providers: r.providers || [], row: r };
  }

  // Nạp tệp xuất từ `firebase auth:export --format=json`: { users: [{ localId, email, passwordHash, salt, ... }] }.
  async importFirebaseUsers(exported) {
    let n = 0;
    for (const u of exported.users || []) {
      const providers = (u.providerUserInfo || []).map(p => p.providerId);
      if (u.passwordHash && !providers.includes("password")) providers.unshift("password");
      await this.store.pool.query(
        `INSERT INTO accounts (uid, email, display_name, password_hash, password_salt, password_algo, providers, disabled, created_at, last_sign_in_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8, to_timestamp($9::double precision / 1000), to_timestamp($10::double precision / 1000))
         ON CONFLICT (uid) DO UPDATE SET email = EXCLUDED.email, password_hash = EXCLUDED.password_hash, password_salt = EXCLUDED.password_salt,
           password_algo = EXCLUDED.password_algo, providers = EXCLUDED.providers, disabled = EXCLUDED.disabled`,
        [u.localId, u.email ? u.email.toLowerCase() : null, u.displayName || null, u.passwordHash || null, u.salt || null,
         u.passwordHash ? "firebase-scrypt" : null, JSON.stringify(providers.length ? providers : ["password"]), !!u.disabled,
         Number(u.createdAt) || Date.now(), u.lastSignedInAt ? Number(u.lastSignedInAt) : null]);
      n++;
    }
    return n;
  }
}

module.exports = { Accounts, AuthError, hashPassword, verifyNative, firebaseScryptHash, verifyFirebase, signJwt, verifyJwt };
