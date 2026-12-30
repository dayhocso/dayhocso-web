// Thời hạn lưu dữ liệu, tải dữ liệu của mình. Con số khớp với Chính sách bảo vệ dữ liệu cá nhân (mục 6): đổi ở đây thì sửa chính sách.
"use strict";
const { HttpsError } = require("./shims/index.js");
const V = require("./values.js");

const KEEP = { logMonths: 12, photoDays: 30, idleMonths: 12, idleNoticeDays: 30, examMonths: 24 };
const fmt = d => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }).format(d);

class Retention {
  constructor({ store, signup, mailer, publicUrl }) { Object.assign(this, { store, signup, mailer, publicUrl: String(publicUrl || "").replace(/\/+$/, "") }); }
  sql(q, a) { return this.store.pool.query(q, a); }
  async run() {
    const r = {};
    r.nhatKi = (await this.sql("DELETE FROM docs WHERE coll = 'auditLogs' AND create_time < now() - make_interval(months => $1)", [KEEP.logMonths])).rowCount;
    r.anh = (await this.sql("DELETE FROM docs WHERE coll ~ '^examSessions/[^/]+/photos$' AND create_time < now() - make_interval(days => $1)", [KEEP.photoDays])).rowCount;
    // Bài thi của tài khoản đã xóa: hết thời hạn lưu thì xóa nốt.
    r.baiThi = (await this.sql(`DELETE FROM docs d WHERE d.coll IN ('examSessions', 'examResults', 'essaySubs') AND d.create_time < now() - make_interval(months => $1)
      AND NOT EXISTS (SELECT 1 FROM docs u WHERE u.path = 'users/' || (d.data->>'uid'))`, [KEEP.examMonths])).rowCount;
    // Tài khoản miễn phí bỏ không: báo trước qua email rồi xóa. Đăng nhập lại thì thôi.
    const idle = await this.sql(`SELECT a.uid, a.email, d.data->>'name' AS name, d.data->>'sapXoa' AS bao FROM accounts a JOIN docs d ON d.path = 'users/' || a.uid
      WHERE d.data->>'role' = 'free' AND coalesce(a.last_sign_in_at, a.created_at) < now() - make_interval(months => $1) + make_interval(days => $2) LIMIT 50`, [KEEP.idleMonths, KEEP.idleNoticeDays]);
    r.boKhong = 0;
    for (const u of idle.rows) {
      const due = u.bao && new Date(u.bao);
      if (due && due < new Date()) { await this.signup.erase(u.uid); r.boKhong++; }
      else if (!due && this.mailer.enabled) {
        const at = new Date(Date.now() + KEEP.idleNoticeDays * 864e5);
        try { await this.mailer.send(u.email, "Tài khoản dhs của bạn sắp bị xóa", [`Chào ${u.name || "bạn"}, tài khoản miễn phí của bạn đã lâu không dùng.`, `Tài khoản và kết quả học sẽ bị xóa sau ngày ${fmt(at)}. Muốn giữ lại, bạn chỉ cần đăng nhập một lần trước ngày đó.`, { label: "Đăng nhập", link: this.publicUrl + "/" }]); }
        catch (e) { console.error("báo xóa", e.message); continue; }
        await this.sql("UPDATE docs SET data = jsonb_set(data, '{sapXoa}', to_jsonb($2::text)) WHERE path = $1", ["users/" + u.uid, at.toISOString()]);
      }
    }
    await this.sql(`UPDATE docs d SET data = d.data - 'sapXoa' FROM accounts a WHERE d.path = 'users/' || a.uid AND d.data ? 'sapXoa' AND a.last_sign_in_at > now() - make_interval(months => $1) + make_interval(days => $2)`, [KEEP.idleMonths, KEEP.idleNoticeDays]);
    return r;
  }
  handlers() {
    return {
      // Bản sao dữ liệu của người đang đăng nhập (JSON). Không kèm đáp án đề, điểm chưa công bố.
      exportMe: async s => {
        const p = await this.store.get(null, "users/" + s.uid);
        if (!p) throw new HttpsError("not-found", "Không có hồ sơ.");
        const plain = x => (x && typeof x.toDate === "function" ? x.toDate().toISOString() : Array.isArray(x) ? x.map(plain) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])) : x);
        const of = async coll => (await this.sql("SELECT data FROM docs WHERE coll = $1 AND data->>'uid' = $2 ORDER BY create_time LIMIT 5000", [coll, s.uid])).rows.map(r => plain(V.fromStored(r.data)));
        const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
        const rows = async q => (await this.sql(q, [s.uid])).rows;
        return {
          xuatLuc: new Date().toISOString(), hoSo: plain(p.data), tienDoHoc: await of("progress"), ketQua: await of("attempts"),
          baiThi: (await of("examSessions")).map(x => pick(x, ["examId", "maDe", "roomId", "status", "joinedAt", "startedAt", "submittedAt", "violations", "device", "photoConsentAt", "responses"])),
          baiTuLuan: await of("essaySubs"), yeuCauVaoTruong: await of("joinRequests"),
          nhatKi: (await of("auditLogs")).map(x => pick(x, ["at", "type", "ip", "ua", "ok"])),
          phienDangNhap: await rows("SELECT created_at, last_seen, ended_at, ip, ua FROM sessions WHERE uid = $1 ORDER BY created_at DESC"),
          thietBi: await rows("SELECT first_seen, last_seen, ip, ua FROM devices WHERE uid = $1"),
          troLiAi: await rows("SELECT created_at, lesson_id, kind, ask, answer, report FROM ai_logs WHERE uid = $1 ORDER BY id DESC"),
          phuHuynhDongY: await rows("SELECT parent_email, version, sent_at, agreed_at FROM parent_consents WHERE uid = $1")
        };
      }
    };
  }
}
module.exports = { Retention, KEEP };
