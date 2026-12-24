// Gửi thư qua Gmail (SMTP 465, mật khẩu ứng dụng). Gmail giới hạn số thư mỗi ngày nên có trần riêng.
"use strict";
class Mailer {
  // cfg: { user, pass, dailyMax } | { send(msg) } (kiểm thử)
  constructor(cfg) {
    this.cfg = cfg || null;
    this.enabled = !!(cfg && (cfg.send || (cfg.user && cfg.pass)));
    if (this.enabled && !cfg.send) {
      this.tx = require("nodemailer").createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: cfg.user, pass: cfg.pass }, pool: true, maxConnections: 2 });
    }
    this.dailyMax = (cfg && cfg.dailyMax) || 400;
  }
  async send(to, subject, lines) {
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const text = lines.map(l => (typeof l === "string" ? l : l.link ? `${l.label}: ${l.link}` : l.code)).join("\n\n") + "\n\nNền tảng Dạy học số (dhs)\nThư tự động.";
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#222;line-height:1.5"><h2 style="color:#980019;margin:0 0 12px">dhs · Nền tảng Dạy học số</h2>`
      + lines.map(l => typeof l === "string" ? `<p>${esc(l)}</p>` : l.link ? `<p><a href="${esc(l.link)}" style="background:#980019;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;display:inline-block">${esc(l.label)}</a></p>`
        : `<p style="font-size:28px;letter-spacing:6px;font-weight:bold;margin:16px 0">${esc(l.code)}</p>`).join("")
      + `<p style="color:#777;font-size:12px">Thư tự động.</p></div>`;
    const msg = { from: this.cfg.user ? { name: "Dạy học số", address: this.cfg.user } : "thu@localhost", to, subject, text, html };
    return this.cfg.send ? this.cfg.send(msg) : this.tx.sendMail(msg);
  }
}
module.exports = { Mailer };
