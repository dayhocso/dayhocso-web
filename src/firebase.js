import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  createUserWithEmailAndPassword, updatePassword, reauthenticateWithCredential, EmailAuthProvider
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, addDoc, collection, query, where,
  getDocs, orderBy, limit, serverTimestamp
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
export { onAuthStateChanged };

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

// Tạo tài khoản bằng một phiên Firebase phụ, để quản trị viên không bị đăng xuất.
export async function createAccount({ username, password, name, role, className, school }) {
  const temp = initializeApp(firebaseConfig, "creator-" + Date.now() + Math.random());
  try {
    const tempAuth = getAuth(temp);
    const cred = await createUserWithEmailAndPassword(tempAuth, toEmail(username), password);
    await setDoc(doc(db, "users", cred.user.uid), {
      username: String(username).trim().toLowerCase(),
      name, role, className: className || "", school: school || "",
      mustChangePassword: true,
      createdAt: serverTimestamp()
    });
    await signOut(tempAuth);
    return cred.user.uid;
  } finally {
    await deleteApp(temp);
  }
}

// Tài khoản chủ hệ thống tự tạo hồ sơ quản trị ở lần đăng nhập đầu tiên.
export const OWNER_EMAIL = "dayhocso.vn@gmail.com";
export async function bootstrapOwner(user) {
  await setDoc(doc(db, "users", user.uid), {
    username: user.email, name: "Quản trị dayhocso", role: "admin",
    className: "", school: "", mustChangePassword: false, createdAt: serverTimestamp()
  });
}

export {
  doc, getDoc, setDoc, updateDoc, addDoc, collection, query, where, getDocs,
  orderBy, limit, serverTimestamp
};
