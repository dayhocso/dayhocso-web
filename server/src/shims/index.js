// Chạy nguyên mã functions/ (viết cho Cloud Functions + firebase-admin) trên máy chủ này:
// mọi lệnh require("firebase-admin/...") và require("firebase-functions/...") được chuyển sang các bản giả lập ở đây.
"use strict";
const Module = require("module");
const path = require("path");
const runtime = require("../runtime.js");
const fsShim = require("./firestore.js");

class HttpsError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; this.httpErrorCode = { status: STATUS[code] || 500 }; }
}
const STATUS = { "invalid-argument": 400, "failed-precondition": 400, "out-of-range": 400, unauthenticated: 401,
  "permission-denied": 403, "not-found": 404, "already-exists": 409, aborted: 409, "resource-exhausted": 429,
  cancelled: 499, "data-loss": 500, unknown: 500, internal: 500, "not-implemented": 501, unavailable: 503, "deadline-exceeded": 504 };

const modules = {
  "firebase-admin/app": { initializeApp: () => ({ name: "[DEFAULT]" }), getApp: () => ({ name: "[DEFAULT]" }), applicationDefault: () => ({}) },
  "firebase-admin/firestore": fsShim,
  "firebase-admin/auth": { getAuth: () => runtime.accounts },
  "firebase-functions/v2": { setGlobalOptions: () => {} },
  "firebase-functions": { setGlobalOptions: () => {}, logger: console },
  "firebase-functions/logger": console,
  "firebase-functions/v2/https": {
    HttpsError,
    onCall: (optsOrFn, maybeFn) => {
      const handler = typeof optsOrFn === "function" ? optsOrFn : maybeFn;
      const opts = typeof optsOrFn === "function" ? {} : optsOrFn;
      const f = req => handler(req);
      f.__callable = true; f.__opts = opts; f.run = handler;
      return f;
    },
    onRequest: () => { throw new Error("onRequest chưa hỗ trợ trên máy chủ này"); }
  }
};

let installed = false;
function install() {
  if (installed) return;
  installed = true;
  const orig = Module._load;
  Module._load = function (request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(modules, request)) return modules[request];
    if (request === "firebase-admin" || request.startsWith("firebase-admin/") || request.startsWith("firebase-functions"))
      throw new Error("Chưa có bản giả lập cho " + request + " (server/src/shims/index.js)");
    return orig.apply(this, arguments);
  };
}

// Nạp functions/index.js, trả về { tênHàm: handler(req) }.
function loadFunctions(functionsDir = path.resolve(__dirname, "../../../functions")) {
  install();
  const mod = require(path.join(functionsDir, "index.js"));
  const out = {};
  for (const [name, f] of Object.entries(mod)) if (f && f.__callable) out[name] = f.run;
  return out;
}

module.exports = { install, loadFunctions, HttpsError, STATUS };
