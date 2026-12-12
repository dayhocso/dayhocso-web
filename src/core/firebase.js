import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider,
  GoogleAuthProvider, signInWithPopup, linkWithCredential
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, collection, query, where,
  getDocs, orderBy, limit, serverTimestamp, Timestamp, writeBatch, onSnapshot, startAfter
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// Tên đăng nhập không có "@" được đổi thành email nội bộ.
export const USER_DOMAIN = "hs.dayhocso.vn";
export function toEmail(username) {
  const u = String(username || "").trim().toLowerCase();
  return u.includes("@") ? u : `${u}@${USER_DOMAIN}`;
}

export async function login(username, password) {
  return signInWithEmailAndPassword(auth, toEmail(username), password);
}
export function logout() { return signOut(auth); }

// Đăng nhập bằng Google: chỉ dùng được với tài khoản email đã được cấp trên dayhocso.
// Nếu email đó đang đăng nhập bằng mật khẩu, Firebase báo lỗi kèm chứng chỉ Google;
// giữ chứng chỉ lại để liên kết sau khi người dùng đăng nhập bằng mật khẩu một lần.
let pendingGoogle = null;
export async function loginGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    return await signInWithPopup(auth, provider);
  } catch (e) {
    if (e.code === "auth/account-exists-with-different-credential") {
      pendingGoogle = GoogleAuthProvider.credentialFromError(e);
      e.email = e.customData?.email || "";
    }
    throw e;
  }
}
export const hasPendingGoogle = () => !!pendingGoogle;
export async function linkPendingGoogle(user) {
  if (!pendingGoogle) return false;
  const cred = pendingGoogle; pendingGoogle = null;
  await linkWithCredential(user, cred);
  return true;
}
export const signedInWithGoogle = user => !!user && user.providerData.some(p => p.providerId === "google.com");
export { onAuthStateChanged, updatePassword };

export async function changePassword(oldPw, newPw) {
  const user = auth.currentUser;
  const cred = EmailAuthProvider.credential(user.email, oldPw);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPw);
  await updateDoc(doc(db, "users", user.uid), { mustChangePassword: false });
}

export async function getProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}

// Gọi chức năng máy chủ (Cloud Functions, vùng Singapore).
const functions = getFunctions(app, "asia-southeast1");
export async function call(name, data) {
  try {
    const res = await httpsCallable(functions, name)(data);
    return res.data;
  } catch (e) {
    throw new Error(e.message || "Lỗi máy chủ");
  }
}

// Tài khoản chủ hệ thống tự tạo hồ sơ quản trị ở lần đăng nhập đầu tiên.
export const OWNER_EMAIL = "dayhocso.vn@gmail.com";
export async function bootstrapOwner(user) {
  await setDoc(doc(db, "users", user.uid), {
    username: user.email, name: "Quản trị dayhocso", role: "admin",
    provinceId: "", schoolId: "", className: "", mustChangePassword: false, createdAt: serverTimestamp()
  });
}

export {
  doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, collection, query, where, getDocs,
  orderBy, limit, serverTimestamp, Timestamp, writeBatch, onSnapshot, startAfter
};
