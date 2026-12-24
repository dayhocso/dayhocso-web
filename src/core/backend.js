// Tầng dữ liệu của dayhocso.vn: mọi trang giao diện chỉ dùng các tên xuất ra ở đây, không gọi thẳng Firebase.
// Hợp đồng (các hàm, đối tượng trả về) mô tả trong docs/tang-du-lieu.md.
// Bộ kết nối:
//   - driver-firebase.js: Firebase (bản thật, bản thử) – mặc định
//   - driver-memory.js: dữ liệu trong bộ nhớ, cho kiểm thử; chỉ bật trên bản thử/máy cá nhân bằng ?driver=memory
//   - driver-vn.js: máy chủ trong nước (server/), dùng trên các tên miền ở VN_HOSTS hoặc ?driver=vn trên bản thử
import { IS_DEV } from "./firebase-config.js";

// Tên miền chạy trên máy chủ trong nước. Ngày chuyển máy chủ: thêm "dayhocso.vn", "www.dayhocso.vn".
export const VN_HOSTS = [];
// Tên miền chạy trên Firebase. Tên miền, địa chỉ IP khác (máy chủ tự cài, ví dụ máy chủ thử ở Viettel IDC) dùng máy chủ trong nước.
const FIREBASE_HOSTS = ["dayhocso.vn", "www.dayhocso.vn", "dayhocso-3acef.web.app", "dayhocso-3acef.firebaseapp.com",
  "dayhocso-dev.web.app", "dayhocso-dev.firebaseapp.com", "localhost", "127.0.0.1", ""];
const chosen = (() => {
  const host = typeof location !== "undefined" ? location.hostname : "";
  if (VN_HOSTS.includes(host)) return "vn";
  if (!FIREBASE_HOSTS.includes(host) && !host.endsWith(".github.io")) return "vn";
  if (!IS_DEV) return "firebase";
  try { return new URLSearchParams(location.search).get("driver") || localStorage.getItem("dhs-driver") || "firebase"; }
  catch (e) { return "firebase"; }
})();
const drv = chosen === "memory" ? await import("./driver-memory.js")
  : chosen === "vn" ? await import("./driver-vn.js")
  : await import("./driver-firebase.js");

export const DRIVER = drv.NAME;
export const {
  app, auth, db,
  // dữ liệu
  doc, collection, query, where, orderBy, limit, startAfter,
  getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, writeBatch, onSnapshot,
  serverTimestamp, Timestamp,
  // đăng nhập
  onAuthStateChanged, updatePassword, loginGoogle, hasPendingGoogle, linkPendingGoogle, logout,
  // hàm máy chủ
  call
} = drv;
// Tự đăng ký, quên mật khẩu, Google: chỉ có trên máy chủ trong nước; nơi khác là null.
export const signup = drv.signup || null;
// Chỉ có ở bộ nhớ (kiểm thử): nạp dữ liệu mẫu từ window.__DHS_SEED hoặc tệp data/mau/du-lieu-thu.json.
export const memory = drv.NAME === "memory" ? drv : null;
if (memory) {
  let s = typeof window !== "undefined" && window.__DHS_SEED;
  if (!s) s = await fetch("data/mau/du-lieu-thu.json").then(r => r.json()).catch(() => null);
  if (s) memory.seed(s);
}

// ---------- Phần dùng chung, không phụ thuộc bộ kết nối ----------
// Tên đăng nhập không có "@" được đổi thành email nội bộ.
export const USER_DOMAIN = "hs.dayhocso.vn";
export function toEmail(username) {
  const u = String(username || "").trim().toLowerCase();
  return u.includes("@") ? u : `${u}@${USER_DOMAIN}`;
}
// opts.removeDevice: gỡ một thiết bị cũ khi đã đủ số thiết bị (chỉ máy chủ trong nước).
export function login(username, password, opts) { return drv.loginEmail(toEmail(username), password, opts); }
export const signedInWithGoogle = user => !!user && user.providerData.some(p => p.providerId === "google.com");

export async function changePassword(oldPw, newPw) {
  const user = auth.currentUser;
  await drv.reauthenticate(oldPw);
  await updatePassword(user, newPw);
  await updateDoc(doc(db, "users", user.uid), { mustChangePassword: false });
}

export async function getProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}

// Tài khoản chủ hệ thống tự tạo hồ sơ quản trị ở lần đăng nhập đầu tiên.
export const OWNER_EMAIL = "dayhocso.vn@gmail.com";
export async function bootstrapOwner(user) {
  await setDoc(doc(db, "users", user.uid), {
    username: user.email, name: "Quản trị dayhocso", role: "admin",
    provinceId: "", schoolId: "", className: "", mustChangePassword: false, createdAt: serverTimestamp()
  });
}
