// Cấu hình Firebase. Các giá trị này được phép công khai; quyền truy cập dữ liệu do Security Rules kiểm soát.
// - Bản thật: dayhocso.vn → dự án dayhocso-3acef
// - Bản thử: dayhocso-dev.web.app, máy cá nhân (localhost) → dự án dayhocso-dev
const PROD = {
  apiKey: "AIzaSyBWQ7howGHY-2ab9UPYBphasBZu748xL7M",
  authDomain: "dayhocso-3acef.firebaseapp.com",
  projectId: "dayhocso-3acef",
  storageBucket: "dayhocso-3acef.firebasestorage.app",
  messagingSenderId: "955842154282",
  appId: "1:955842154282:web:f532948c3e4871bc709853"
};
const DEV = {
  apiKey: "AIzaSyBkoQw9yog33JMcpBFia7pNuaOFRiJKhaw",
  authDomain: "dayhocso-dev.firebaseapp.com",
  projectId: "dayhocso-dev",
  storageBucket: "dayhocso-dev.firebasestorage.app",
  messagingSenderId: "716266095219",
  appId: "1:716266095219:web:852c3cc70748e6130a6006"
};
const host = typeof location !== "undefined" ? location.hostname : "";
export const IS_DEV = /^dayhocso-dev\.(web\.app|firebaseapp\.com)$/.test(host) || host === "localhost" || host === "127.0.0.1";
export const firebaseConfig = IS_DEV ? DEV : PROD;
