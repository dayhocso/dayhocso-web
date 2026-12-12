// Khởi động máy chủ: node src/main.js (cấu hình qua biến môi trường hoặc tệp server/.env).
//   DATABASE_URL        postgres://dayhocso:matkhau@localhost:5432/dayhocso   (bắt buộc)
//   JWT_SECRET          chuỗi ngẫu nhiên ≥ 32 kí tự (bắt buộc khi chạy thật; đổi = mọi người phải đăng nhập lại)
//   PORT                cổng (mặc định 8080)
//   HOST                địa chỉ nghe (mặc định 127.0.0.1, sau Nginx)
//   STATIC_DIR          thư mục giao diện để máy chủ tự phục vụ (bỏ trống khi dùng Nginx)
//   TRUST_PROXY         1 nếu chạy sau Nginx (lấy IP thật từ X-Forwarded-For)
//   SESSION_HOURS       thời hạn phiên đăng nhập (mặc định 12)
//   FIREBASE_HASH_CONFIG  JSON tham số băm mật khẩu của Firebase {"signerKey","saltSeparator","rounds","memCost"}
"use strict";
const fs = require("fs");
const path = require("path");
const { createServer } = require("./app.js");

const envFile = path.join(__dirname, "..", ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
const env = process.env;
if (!env.DATABASE_URL) { console.error("Thiếu DATABASE_URL"); process.exit(1); }
if (env.NODE_ENV === "production" && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) { console.error("Thiếu JWT_SECRET (≥ 32 kí tự)"); process.exit(1); }

createServer({
  databaseUrl: env.DATABASE_URL,
  jwtSecret: env.JWT_SECRET,
  staticDir: env.STATIC_DIR ? path.resolve(env.STATIC_DIR) : null,
  trustProxy: env.TRUST_PROXY === "1",
  sessionHours: Number(env.SESSION_HOURS || 12),
  firebaseHashConfig: env.FIREBASE_HASH_CONFIG ? JSON.parse(env.FIREBASE_HASH_CONFIG) : null,
  functionsDir: env.FUNCTIONS_DIR ? path.resolve(env.FUNCTIONS_DIR) : undefined
}).then(server => {
  const port = Number(env.PORT || 8080), host = env.HOST || "127.0.0.1";
  server.listen(port, host, () => console.log(`dayhocso-server: http://${host}:${port} (${Object.keys(server.functions).length} hàm máy chủ)`));
  const stop = () => server.close(() => server.store.close().then(() => process.exit(0)));
  process.on("SIGTERM", stop); process.on("SIGINT", stop);
}).catch(e => { console.error(e); process.exit(1); });
