// Kiểm thử tệp cấu hình Safe Exam Browser (src/kiem-tra/seb.js): node tools/test-seb.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const S = await import("../src/kiem-tra/seb.js");
const h = await S.sha256Hex("abc123");
assert.equal(h, createHash("sha256").update("abc123").digest("hex"));
const x = S.sebConfig({ examName: "Thi thử <Toán> & Lí", quitPasswordHash: h });
assert.match(x, /^<\?xml/); assert.match(x, /<key>hashedQuitPassword<\/key><string>6ca13d52/);
assert.match(x, /<key>URLFilterEnable<\/key><true\/>/); assert.match(x, /<string>dayhocso.vn<\/string>/);
assert.match(x, /&lt;Toán&gt; &amp; Lí/); assert.match(x, /UltraViewer_Desktop.exe/); assert.match(x, /<key>allowedDisplaysMaxNumber<\/key><integer>1<\/integer>/);
assert.equal(S.inSEB("Mozilla/5.0 ... SEB/3.7.1"), true); assert.equal(S.inSEB("Mozilla/5.0 Chrome/131"), false);
console.log("✓ tệp .seb hợp lệ, mật khẩu thoát băm SHA-256, lọc địa chỉ, một màn hình, chặn phần mềm điều khiển từ xa\n1 kiểm thử đạt.");
