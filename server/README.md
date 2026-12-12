# dayhocso-server

Máy chủ dayhocso.vn cho hạ tầng trong nước (Node.js 22 + PostgreSQL 16), thay Firebase. Hướng dẫn đầy đủ: [docs/may-chu-trong-nuoc.md](../docs/may-chu-trong-nuoc.md).

- `src/app.js` – HTTP: `/api/auth`, `/api/db`, `/api/call/<hàm>`, tệp tĩnh
- `src/store.js` – kho tài liệu trên PostgreSQL
- `src/policies.js` – phân quyền (chuyển từ `firebase/firestore.rules`)
- `src/accounts.js` – tài khoản, mật khẩu, phiên
- `src/shims/` – chạy nguyên `functions/` không cần firebase-admin
- `tools/nap.mjs` – nạp dữ liệu xuất từ Firebase hoặc dữ liệu mẫu
- `test/run.mjs` – kiểm thử đầu-cuối (cần `TEST_DATABASE_URL`)
- `deploy/` – systemd, Nginx, sao lưu
