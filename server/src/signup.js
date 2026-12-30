// Tự đăng ký (xác thực email), quên mật khẩu, đăng nhập Google, nhóm người dùng Miễn phí.
//   users/{uid}.role = "free", loai = "student" | "teacher" – vai trò riêng nên mọi kiểm tra quyền của giáo viên, học sinh
//   ở functions/, policies.js đều tự từ chối; chỉ mở các quyền nêu ở đây.
//   Dưới 16 tuổi: vào học ngay các bài miễn phí; trước khi phụ huynh bấm đồng ý (choPhuHuynh = true) không lưu kết quả,
//   không luyện đề. Quá 30 ngày chưa có đồng ý thì xóa tài khoản.
"use strict";
const crypto = require("crypto");
const path = require("path");
const fsShim = require("./shims/firestore.js");
const { HttpsError } = require("./shims/index.js");
const { hashPassword } = require("./accounts.js");

const FREE = { practicePerDay: 3, mockPerSubject: 1 };
const RULES = { codeMin: 15, resendSec: 60, codesPerHour: 4, ipPerHour: 60, tries: 5, parentDays: 30 };
const CONSENT = "2026-12"; // phiên bản nội dung thông báo xử lí dữ liệu người dùng đã đồng ý
const SCHEMA = `
CREATE TABLE IF NOT EXISTS email_codes (
  email text NOT NULL, kind text NOT NULL, code_hash text NOT NULL, data jsonb NOT NULL DEFAULT '{}',
  tries int NOT NULL DEFAULT 0, sent_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (email, kind)
);
CREATE TABLE IF NOT EXISTS mail_log (at timestamptz NOT NULL DEFAULT now(), email_hash text, ip text);
CREATE INDEX IF NOT EXISTS mail_log_at_idx ON mail_log (at);
CREATE TABLE IF NOT EXISTS parent_consents (
  uid text PRIMARY KEY, token_hash text NOT NULL, parent_email text NOT NULL, version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz NOT NULL DEFAULT now(), agreed_at timestamptz, ip text
);
`;
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const token = () => crypto.randomBytes(24).toString("base64url");
const cleanEmail = e => String(e || "").trim().toLowerCase();
const goodEmail = e => e.length <= 120 && /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[a-z]{2,}$/.test(e) && !e.endsWith("@hs.dayhocso.vn");
const DISPOSABLE = /@(.+\.)?(mailinator|guerrillamail|10minutemail|tempmail|temp-mail|yopmail|trashmail|sharklasers|getnada|dispostable|maildrop|moakt|mohmal|emailondeck|throwawaymail|fakeinbox)\.[a-z.]+$/;
class SignupError extends Error { constructor(code, message, status = 400) { super(message); this.code = "auth/" + code; this.status = status; } }
const bad = (code, msg, status) => { throw new SignupError(code, msg, status); };

class Signup {
  constructor({ store, accounts, sessions, mailer, google, publicUrl, open, functionsDir, catalog, legal }) {
    Object.assign(this, { store, accounts, sessions, mailer, google, functionsDir, catalog, legal: String(legal || "") });
    this.publicUrl = String(publicUrl || "").replace(/\/+$/, "");
    this.canMail = mailer.enabled && !!this.publicUrl;
    this.open = !!open && this.canMail;
    this.googleOn = !!(google && google.clientId && google.clientSecret && this.publicUrl);
    this.tickets = new Map(); // mã dùng một lần sau khi Google xác nhận
  }
  async init() { await this.store.pool.query(SCHEMA); await this.cleanup(); }
  publicConfig() { return { register: this.open, reset: this.canMail, google: this.googleOn, legal: this.legal }; }
  sql(q, a) { return this.store.pool.query(q, a); }
  async cleanup() {
    await this.sql("DELETE FROM email_codes WHERE sent_at < now() - interval '1 day'");
    await this.sql("DELETE FROM mail_log WHERE at < now() - interval '2 days'");
    const late = await this.sql("SELECT uid FROM parent_consents WHERE agreed_at IS NULL AND created_at < now() - make_interval(days => $1)", [RULES.parentDays]);
    for (const r of late.rows) await this.erase(r.uid);
  }
  profile(uid) { return this.store.get(null, "users/" + uid).then(r => (r ? r.data : null)); }
  doc(p) { return fsShim.getFirestore().doc(p); }

  // ---------- thư ----------
  async mail(ip, to, subject, lines) {
    const h = sha(to);
    const c = (await this.sql(`SELECT count(*) FILTER (WHERE at > now() - interval '1 day')::int AS day,
      count(*) FILTER (WHERE at > now() - interval '1 hour' AND ip = $2)::int AS ip,
      count(*) FILTER (WHERE at > now() - interval '1 hour' AND email_hash = $1)::int AS email FROM mail_log`, [h, ip])).rows[0];
    if (c.email >= RULES.codesPerHour || c.ip >= RULES.ipPerHour) bad("too-many-requests", "Đã gửi quá nhiều thư. Thử lại sau 1 giờ.", 429);
    if (c.day >= this.mailer.dailyMax) bad("mail-quota", "Hôm nay hệ thống đã gửi hết số thư cho phép. Thử lại vào ngày mai.", 429);
    await this.sql("INSERT INTO mail_log (email_hash, ip) VALUES ($1,$2)", [h, ip]);
    try { await this.mailer.send(to, subject, lines); }
    catch (e) { console.error("mail", e.message); bad("mail-failed", "Chưa gửi được thư. Kiểm tra lại địa chỉ email rồi thử lại.", 502); }
  }
  async sendCode(ip, email, kind, data, subject, intro) {
    const old = (await this.sql("SELECT sent_at FROM email_codes WHERE email = $1 AND kind = $2", [email, kind])).rows[0];
    if (old && Date.now() - old.sent_at.getTime() < RULES.resendSec * 1000) bad("too-many-requests", "Vừa gửi mã. Chờ 1 phút rồi gửi lại.", 429);
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
    await this.mail(ip, email, subject, [intro, { code }, `Mã có hiệu lực ${RULES.codeMin} phút. Không đưa mã này cho người khác.`, "Nếu không phải bạn yêu cầu, hãy bỏ qua thư này."]);
    await this.sql(`INSERT INTO email_codes (email, kind, code_hash, data) VALUES ($1,$2,$3,$4)
      ON CONFLICT (email, kind) DO UPDATE SET code_hash = EXCLUDED.code_hash, data = EXCLUDED.data, tries = 0, sent_at = now()`, [email, kind, sha(email + "|" + code), JSON.stringify(data)]);
  }
  async useCode(email, kind, code) {
    // Tăng số lần thử trong cùng một câu lệnh để không dò được bằng nhiều yêu cầu song song.
    const r = (await this.sql(`UPDATE email_codes SET tries = tries + 1 WHERE email = $1 AND kind = $2 AND tries < $3
      AND sent_at > now() - make_interval(mins => $4) RETURNING code_hash, data`, [email, kind, RULES.tries, RULES.codeMin])).rows[0];
    if (!r) bad("code-expired", "Mã đã hết hạn hoặc nhập sai quá nhiều lần. Bấm gửi lại mã.");
    if (r.code_hash !== sha(email + "|" + String(code || "").trim())) bad("code-wrong", "Mã chưa đúng.");
    await this.sql("DELETE FROM email_codes WHERE email = $1 AND kind = $2", [email, kind]);
    return r.data;
  }

  // ---------- đăng ký ----------
  // Kiểm tra phần khai chung của đăng ký bằng email và bằng Google.
  async form(b, email) {
    const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (name.length < 2) bad("bad-form", "Nhập họ tên.");
    if (!["student", "teacher"].includes(b.loai)) bad("bad-form", "Chọn Học sinh hoặc Giáo viên.");
    if (b.dongY !== true) bad("bad-form", "Cần đồng ý với cách dữ liệu được sử dụng.");
    const under16 = b.loai === "student" && b.duoi16 !== false;
    const parentEmail = under16 ? cleanEmail(b.emailPhuHuynh) : "";
    if (under16 && (!goodEmail(parentEmail) || parentEmail === email)) bad("bad-form", "Nhập email của bố, mẹ hoặc người giám hộ (khác email của em).");
    const truong = await this.catalog.declare(b.truong);
    if (truong.error) bad("bad-form", truong.error);
    return { name, loai: b.loai, under16, parentEmail, truong };
  }
  checkOpen() { if (!this.open) bad("register-closed", "Chức năng tự đăng ký chưa mở.", 403); }
  async register(b, ip) {
    this.checkOpen();
    const email = cleanEmail(b.email);
    if (!goodEmail(email)) bad("bad-form", "Email không hợp lệ.");
    if (DISPOSABLE.test(email)) bad("bad-form", "Không dùng email tạm thời. Nhập email em đang dùng.");
    const f = await this.form(b, email), pw = String(b.password || "");
    if (pw.length < 8) bad("bad-form", "Mật khẩu cần ít nhất 8 ký tự.");
    // Email đã có tài khoản: trả lời giống hệt để không dò được ai đang dùng; người chủ hộp thư nhận được thông báo.
    if (await this.accounts.byEmail(email)) {
      await this.mail(ip, email, "Bạn đã có tài khoản dhs", ["Vừa có yêu cầu đăng ký tài khoản bằng email này, nhưng email đã có tài khoản.", { label: "Đăng nhập", link: this.publicUrl + "/" }, "Quên mật khẩu thì bấm “Quên mật khẩu” ở trang đăng nhập. Nếu không phải bạn yêu cầu, hãy bỏ qua thư này."]);
      return { sent: true };
    }
    await this.sendCode(ip, email, "register", { ...f, passwordHash: hashPassword(pw) }, "Mã xác thực đăng ký dhs", `Chào ${f.name}, đây là mã để hoàn tất đăng ký:`);
    return { sent: true };
  }
  async registerVerify(b, ip) {
    this.checkOpen();
    const email = cleanEmail(b.email);
    const d = await this.useCode(email, "register", b.code);
    return this.create(email, d, { passwordHash: d.passwordHash, providers: ["password"], ip });
  }
  async create(email, f, { passwordHash, providers, ip }) {
    if (await this.accounts.byEmail(email)) bad("email-already-exists", "Email này đã có tài khoản. Hãy đăng nhập.");
    const u = await this.accounts.createUser({ email, displayName: f.name });
    await this.sql("UPDATE accounts SET password_hash = $2, password_algo = $3, providers = $4 WHERE uid = $1", [u.uid, passwordHash || null, passwordHash ? "scrypt" : null, JSON.stringify(providers)]);
    const p = { username: email, name: f.name, role: "free", loai: f.loai, provinceId: "", schoolId: "", className: "", courseAccess: "all", mustChangePassword: false,
      canCreateExam: false, canReviewExam: false, disabled: false, tuDangKi: true, dongY: this.legal || CONSENT, dongYLuc: fsShim.FieldValue.serverTimestamp(), khaiTruong: f.truong, createdAt: fsShim.FieldValue.serverTimestamp(), ...(f.under16 ? { choPhuHuynh: true } : {}) };
    await this.doc("users/" + u.uid).set(p);
    await this.sessions.log(u.uid, p, { ip }, "account.register", true, { loai: f.loai, cach: providers[0] });
    if (f.under16) await this.askParent(u.uid, f.name, f.parentEmail, ip).catch(e => console.error("phụ huynh", e.message));
    return this.accounts.getUser(u.uid);
  }

  // ---------- phụ huynh đồng ý (học sinh dưới 16 tuổi) ----------
  async askParent(uid, name, email, ip) {
    const t = token();
    await this.sql(`INSERT INTO parent_consents (uid, token_hash, parent_email, version) VALUES ($1,$2,$3,$4)
      ON CONFLICT (uid) DO UPDATE SET token_hash = EXCLUDED.token_hash, parent_email = EXCLUDED.parent_email, sent_at = now()`, [uid, sha(t), email, this.legal || CONSENT]);
    await this.mail(ip, email, "Xin phụ huynh xác nhận tài khoản học của con", [
      `Kính gửi Quý phụ huynh, em ${name} vừa đăng ký tài khoản miễn phí trên Nền tảng Dạy học số và khai chưa đủ 16 tuổi, nên cần phụ huynh đồng ý.`,
      "Em đã xem được một số bài học. Hệ thống chỉ lưu kết quả học và mở phần luyện đề sau khi phụ huynh đồng ý.",
      { label: "Xem và trả lời", link: `${this.publicUrl}/#/phu-huynh?ma=${t}` },
      `Nếu không đồng ý, phụ huynh bấm liên kết trên và chọn “Không đồng ý”; tài khoản sẽ bị xóa ngay. Sau ${RULES.parentDays} ngày không có trả lời, tài khoản tự xóa.`]);
  }
  async parent(b, ip) {
    const r = (await this.sql("SELECT * FROM parent_consents WHERE token_hash = $1", [sha(b.ma || "")])).rows[0];
    const p = r && await this.profile(r.uid);
    if (!p) bad("bad-link", "Liên kết không còn hiệu lực.", 404);
    if (b.traLoi === "dong-y") {
      await this.sql("UPDATE parent_consents SET agreed_at = coalesce(agreed_at, now()), ip = $2 WHERE uid = $1", [r.uid, ip]);
      await this.doc("users/" + r.uid).update({ choPhuHuynh: fsShim.FieldValue.delete() });
      return { name: p.name, agreed: true };
    }
    // Từ chối, hoặc rút lại đồng ý sau này bằng chính liên kết đó. Đã vào trường thì trường quản lí tài khoản.
    if (b.traLoi === "khong") {
      if (p.role !== "free") bad("bad-link", "Tài khoản của em đã thuộc một trường. Liên hệ nhà trường để xóa.");
      await this.erase(r.uid);
      return { name: p.name, deleted: true };
    }
    return { name: p.name, email: p.username, agreed: !!r.agreed_at };
  }
  // Xóa hẳn tài khoản miễn phí và mọi dữ liệu học tập.
  async erase(uid) {
    const p = await this.profile(uid);
    if (p && p.role !== "free") return;
    await this.sql("DELETE FROM docs WHERE coll = ANY($1) AND data->>'uid' = $2", [["progress", "attempts", "papers", "joinRequests", "auditLogs"], uid]);
    await this.sql("DELETE FROM docs WHERE path = $1", ["users/" + uid]);
    await this.sql("DELETE FROM parent_consents WHERE uid = $1", [uid]);
    await this.sql("DELETE FROM ai_logs WHERE uid = $1", [uid]);
    await this.accounts.deleteUser(uid).catch(e => { if (e.code !== "auth/user-not-found") throw e; });
  }

  // ---------- quên mật khẩu ----------
  async resetRequest(b, ip) {
    if (!this.canMail) bad("reset-closed", "Chưa mở đặt lại mật khẩu qua email. Liên hệ nhà trường.", 403);
    const email = cleanEmail(b.email);
    if (!goodEmail(email)) bad("bad-form", "Nhập email của tài khoản. Tài khoản do trường cấp không có email thì nhờ giáo viên đặt lại.");
    const a = await this.accounts.byEmail(email);
    if (a && !a.disabled) await this.sendCode(ip, email, "reset", {}, "Mã đặt lại mật khẩu dhs", "Đây là mã để đặt lại mật khẩu:");
    return { sent: true };
  }
  async resetVerify(b, ip) {
    const email = cleanEmail(b.email), pw = String(b.password || "");
    if (pw.length < 8) bad("bad-form", "Mật khẩu cần ít nhất 8 ký tự.");
    await this.useCode(email, "reset", b.code);
    const a = await this.accounts.byEmail(email);
    if (!a || a.disabled) bad("code-expired", "Không đặt lại được mật khẩu.");
    await this.accounts.updateUser(a.uid, { password: pw });
    await this.sql(`UPDATE accounts SET providers = providers || '["password"]'::jsonb WHERE uid = $1 AND NOT providers ? 'password'`, [a.uid]);
    const p = await this.profile(a.uid);
    if (p) await this.doc("users/" + a.uid).update({ mustChangePassword: false });
    await this.sessions.log(a.uid, p, { ip }, "account.resetByEmail", true);
    return { ok: true };
  }

  // ---------- Google (OAuth 2.0, mã ủy quyền + PKCE) ----------
  googleStart() {
    if (!this.googleOn) bad("operation-not-allowed", "Chưa bật đăng nhập Google.", 403);
    const state = token(), verifier = token() + token(), nonce = token();
    this.keep("s:" + state, { verifier, nonce });
    const q = new URLSearchParams({ client_id: this.google.clientId, redirect_uri: this.publicUrl + "/api/auth/google/callback", response_type: "code", scope: "openid email profile",
      state, nonce, code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", prompt: "select_account" });
    return { url: (this.google.authUrl || "https://accounts.google.com/o/oauth2/v2/auth") + "?" + q, cookie: state };
  }
  keep(k, v) {
    const now = Date.now();
    for (const [x, y] of this.tickets) if (y.until < now) this.tickets.delete(x);
    if (this.tickets.size > 20000) bad("too-many-requests", "Hệ thống đang bận, thử lại sau.", 429);
    this.tickets.set(k, { ...v, until: now + 10 * 60000 });
  }
  take(k, { peek } = {}) { const v = this.tickets.get(k); if (!v || v.until < Date.now()) return null; if (!peek) this.tickets.delete(k); return v; }
  // Trả về mã dùng một lần để trang đăng nhập đổi lấy phiên. Cookie giữ mã trạng thái: chỉ đúng trình duyệt đã bấm nút mới dùng được.
  async googleCallback(q, cookie) {
    const state = q.get("state") || "", s = state && state === cookie ? this.take("s:" + state) : null;
    if (!s || !q.get("code")) return null;
    const r = await fetch(this.google.tokenUrl || "https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({ code: q.get("code"), client_id: this.google.clientId, client_secret: this.google.clientSecret, redirect_uri: this.publicUrl + "/api/auth/google/callback", grant_type: "authorization_code", code_verifier: s.verifier }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.id_token) { console.error("google", r.status, j.error); return null; }
    // id_token nhận trực tiếp từ Google qua HTTPS nên không cần kiểm tra chữ ký; vẫn đối chiếu nơi cấp, nơi nhận, hạn, nonce.
    const c = JSON.parse(Buffer.from(j.id_token.split(".")[1], "base64url").toString("utf8"));
    if (!["https://accounts.google.com", "accounts.google.com"].includes(c.iss) || c.aud !== this.google.clientId || c.nonce !== s.nonce || c.exp * 1000 < Date.now() || c.email_verified !== true) return null;
    const t = token();
    this.keep("g:" + t, { email: cleanEmail(c.email), name: String(c.name || "").slice(0, 80), trusted: /@(gmail|googlemail)\.com$/.test(cleanEmail(c.email)) || !!c.hd, browser: state });
    return t;
  }
  // Đổi mã lấy tài khoản: { user } hoặc { needRegister, email, name }. Mã giữ lại tới khi vào được (chọn thiết bị cần gỡ, điền đăng ký).
  async googleLogin(b, cookie, ip) {
    const k = "g:" + String(b.ve || ""), g = this.take(k, { peek: true });
    if (!g || g.browser !== cookie) bad("ticket-expired", "Phiên đăng nhập Google đã hết hạn. Bấm lại “Đăng nhập bằng Google”.");
    const a = await this.accounts.byEmail(g.email);
    if (a) {
      if (a.disabled) bad("user-disabled", "Tài khoản đã bị khóa.", 403);
      const linked = (a.providers || []).includes("google.com");
      if (!linked) {
        // Hộp thư do Google quản lí (Gmail, Google Workspace) thì chủ hộp thư chính là chủ tài khoản; email khác phải dùng mật khẩu.
        if (!g.trusted) bad("google-not-linked", `Email ${g.email} đang đăng nhập bằng mật khẩu. Hãy nhập mật khẩu.`);
        await this.sql(`UPDATE accounts SET providers = providers || '["google.com"]'::jsonb WHERE uid = $1`, [a.uid]);
      }
      return { user: await this.accounts.getUser(a.uid), done: () => this.tickets.delete(k) };
    }
    if (!this.open) bad("not-granted", `Email ${g.email} chưa được cấp tài khoản. Liên hệ nhà trường hoặc quản trị viên.`, 403);
    if (!b.dangKy) return { needRegister: true, email: g.email, name: g.name };
    const user = await this.create(g.email, await this.form(b.dangKy, g.email), { providers: ["google.com"], ip });
    return { user, done: () => this.tickets.delete(k) };
  }

  // ---------- giới hạn của nhóm Miễn phí: chạy trước hàm máy chủ ----------
  async before(name, session, data) {
    if (!session) return;
    if (name !== "startPaper") return;
    const p = await this.profile(session.uid);
    if (!p || p.role !== "free") return;
    if (p.choPhuHuynh) throw new HttpsError("failed-precondition", "Phần luyện đề mở sau khi phụ huynh xác nhận qua email.");
    const count = async (w, a) => (await this.sql(`SELECT count(*)::int n FROM docs WHERE coll = 'papers' AND data->>'uid' = $1 AND ${w}`, [session.uid, ...a])).rows[0].n;
    if (data && data.kind === "mock") {
      if (await count("data->>'kind' = 'mock' AND data->>'subject' = $2", [String(data.subject || "")]) >= FREE.mockPerSubject)
        throw new HttpsError("resource-exhausted", `Gói Miễn phí có ${FREE.mockPerSubject} đề thi thử mỗi môn. Nâng cấp gói để làm thêm.`);
    } else if (await count("data->>'kind' = 'practice' AND create_time > date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'", []) >= FREE.practicePerDay)
      throw new HttpsError("resource-exhausted", `Gói Miễn phí luyện ${FREE.practicePerDay} lượt mỗi ngày. Mai em luyện tiếp, hoặc nâng cấp gói.`);
  }

  // ---------- vào trường, tự xóa tài khoản ----------
  shared() { return require(path.join(this.functionsDir, "shared.js")); }
  handlers() {
    const me = async s => ({ uid: s.uid, ...(await this.profile(s.uid)) });
    const mustFree = p => { if (p.role !== "free") throw new HttpsError("permission-denied", "Chỉ dành cho tài khoản miễn phí."); return p; };
    // Ai được duyệt yêu cầu vào trường r: hiệu trưởng trường đó, Sở, Quản trị.
    const canDecide = (c, r) => c.role === "admin" || (c.role === "province" && !!c.provinceId && c.provinceId === r.provinceId) || (c.role === "principal" && !!c.schoolId && c.schoolId === r.schoolId);
    return {
      freeStatus: async s => {
        const p = mustFree(await me(s));
        const j = await this.store.get(null, "joinRequests/" + s.uid);
        const pc = p.choPhuHuynh ? (await this.sql("SELECT parent_email FROM parent_consents WHERE uid = $1", [s.uid])).rows[0] : null;
        return { choPhuHuynh: !!p.choPhuHuynh, emailPhuHuynh: pc ? pc.parent_email.replace(/^(.).*(@.*)$/, "$1***$2") : "", limits: FREE,
          join: j ? { schoolName: j.data.schoolName, className: j.data.className, status: j.data.status, note: j.data.note || "" } : null };
      },
      resendParent: async (s, d, info) => {
        const p = mustFree(await me(s));
        if (!p.choPhuHuynh) throw new HttpsError("failed-precondition", "Phụ huynh đã xác nhận.");
        const r = (await this.sql("SELECT * FROM parent_consents WHERE uid = $1", [s.uid])).rows[0];
        const email = d.email ? cleanEmail(d.email) : r && r.parent_email;
        if (!goodEmail(email || "") || email === p.username) throw new HttpsError("invalid-argument", "Email phụ huynh không hợp lệ.");
        if (r && Date.now() - r.sent_at.getTime() < RULES.resendSec * 1000) throw new HttpsError("resource-exhausted", "Vừa gửi thư. Chờ 1 phút rồi gửi lại.");
        try { await this.askParent(s.uid, p.name, email, info.ip); } catch (e) { throw new HttpsError("unavailable", e.message); }
        return { ok: true };
      },
      requestJoin: async (s, d) => {
        const p = mustFree(await me(s));
        const sc = await this.store.get(null, "schools/" + String(d.schoolId || "-").replace(/\//g, ""));
        const className = String(d.className || "").trim().replace(/\s+/g, " ").slice(0, 20);
        if (!sc) throw new HttpsError("not-found", "Chọn trường trong danh sách.");
        if (!className) throw new HttpsError("invalid-argument", "Nhập lớp.");
        await this.doc("joinRequests/" + s.uid).set({ uid: s.uid, name: p.name, username: p.username, loai: p.loai, schoolId: sc.id, schoolName: sc.data.name, provinceId: sc.data.provinceId, className, status: "cho", at: fsShim.FieldValue.serverTimestamp() });
        return { ok: true };
      },
      listJoin: async s => {
        const c = await me(s);
        const f = c.role === "admin" ? [] : c.role === "province" ? [["provinceId", "==", c.provinceId]] : c.role === "principal" ? [["schoolId", "==", c.schoolId]] : null;
        if (!f) return [];
        const rows = await this.store.query(null, { coll: "joinRequests", where: [["status", "==", "cho"], ...f], orderBy: [], limit: 200 });
        return rows.map(({ data: r }) => ({ uid: r.uid, name: r.name, username: r.username, loai: r.loai, schoolName: r.schoolName, className: r.className }));
      },
      decideJoin: async (s, d, info) => {
        const c = await me(s), q = await this.store.get(null, "joinRequests/" + String(d.uid || "-").replace(/\//g, ""));
        if (!q || q.data.status !== "cho" || !canDecide(c, q.data)) throw new HttpsError("permission-denied", "Không có yêu cầu này hoặc không có quyền duyệt.");
        const r = q.data, ref = this.doc("joinRequests/" + r.uid);
        if (!d.accept) {
          await ref.update({ status: "tu_choi", note: String(d.note || "").slice(0, 200) });
          await this.sessions.log(s.uid, c, info, "account.joinReject", true, { target: r.uid, username: r.username });
          return { ok: true };
        }
        const { db, Q, classUsage, DEFAULT_SCHOOL_QUOTA } = this.shared();
        const used = await classUsage(r.schoolId);
        await db.runTransaction(async tx => {
          const sref = db.doc("schools/" + r.schoolId), uref = db.doc("users/" + r.uid);
          const sc = await tx.get(sref), u = await tx.get(uref);
          if (!sc.exists || !u.exists || u.data().role !== "free") throw new HttpsError("failed-precondition", "Tài khoản hoặc trường không còn phù hợp.");
          const x = sc.data(), row = { role: r.loai, className: r.className };
          const e = Q.classAdmit({ quotas: x.classQuota || {}, classUsed: used, rows: [row] })[0];
          if (e) throw new HttpsError("failed-precondition", e);
          const quota = x.quota ?? DEFAULT_SCHOOL_QUOTA, n = x.used || 0;
          if (n + 1 > quota) throw new HttpsError("failed-precondition", `Vượt hạn mức của trường: đã dùng ${n}/${quota}.`);
          tx.update(sref, { used: n + 1 });
          tx.update(uref, { role: r.loai, provinceId: x.provinceId, schoolId: r.schoolId, className: r.className, choPhuHuynh: fsShim.FieldValue.delete(), joinedAt: fsShim.FieldValue.serverTimestamp(), joinedBy: s.uid });
        });
        await ref.update({ status: "da_duyet" });
        await this.sessions.log(s.uid, c, info, "account.joinAccept", true, { target: r.uid, username: r.username, role: r.loai, className: r.className });
        return { ok: true };
      },
      deleteMe: async s => { mustFree(await me(s)); await this.erase(s.uid); return { ok: true }; }
    };
  }
}
module.exports = { Signup, SignupError, FREE };
