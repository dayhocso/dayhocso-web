// Bộ kết nối Firebase cho tầng dữ liệu (xem docs/tang-du-lieu.md). Chỉ tệp này được nạp thư viện Firebase
// trong trình duyệt; giao diện dùng src/core/backend.js. Chuyển máy chủ = thay tệp này bằng bộ kết nối khác.
export const NAME = "firebase";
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

export async function loginEmail(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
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
export { onAuthStateChanged, updatePassword };
export async function reauthenticate(password) {
  const user = auth.currentUser;
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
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

export {
  doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, collection, query, where, getDocs,
  orderBy, limit, serverTimestamp, Timestamp, writeBatch, onSnapshot, startAfter
};
