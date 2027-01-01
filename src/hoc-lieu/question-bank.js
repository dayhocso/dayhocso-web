import { db, doc, getDoc, setDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp, writeBatch } from "../core/backend.js";
import { toBankItem, newCode, bankPerm } from "./question-rules.js";
export * from "./question-rules.js";

// Câu hỏi bổ sung trên web, lưu ở Firestore:
//   questions/{id} = câu dạng ngân hàng (xem question-rules.js toBankItem) + ghi_chu (nguồn, ghi chú của người soạn),
//                    trang_thai: cho_duyet | da_duyet | tu_choi, ly_do,
//                    createdBy, createdByName, schoolId, provinceId, createdAt, updatedAt, reviewedBy, reviewedAt
// Câu đã duyệt được gộp vào ngân hàng (data/questions/<mon>.json) khi dựng đề, tự đánh giá và phân tích chất lượng.

export const STATUS = {
  cho_duyet: { label: "Chờ duyệt", cls: "accent" },
  da_duyet: { label: "Đã duyệt", cls: "good" },
  tu_choi: { label: "Cần sửa", cls: "bad" }
};

const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
const isAdmin = p => p.role === "admin";

// Mã câu: TOAN12-BS-XXXXX (BS = bổ sung), không trùng mã của ngân hàng có sẵn.
export function makeCode(mon, lop) {
  const buf = new Uint32Array(5);
  crypto.getRandomValues(buf);
  let i = 0;
  return newCode(mon, lop, () => buf[i++] / 2 ** 32);
}

// Câu đã duyệt của một môn (gộp vào ngân hàng).
export async function approvedQuestions(mon) {
  const snap = await getDocs(query(collection(db, "questions"), where("mon", "==", mon), where("trang_thai", "==", "da_duyet")));
  return rows(snap).map(toBankItem);
}

// Danh sách câu bổ sung: Quản trị thấy mọi câu; người duyệt thấy câu các môn được giao; người soạn thấy câu mình gửi.
export async function listQuestions(profile, uid) {
  const ref = collection(db, "questions");
  const perm = bankPerm(profile);
  let list;
  if (isAdmin(profile)) list = rows(await getDocs(ref));
  else {
    const mine = rows(await getDocs(query(ref, where("createdBy", "==", uid))));
    let others = [];
    if (perm.role === "reviewer" && perm.subjects.length) {
      const subs = perm.subjects.includes("*") ? null : perm.subjects.slice(0, 30);
      others = rows(await getDocs(subs ? query(ref, where("mon", "in", subs)) : ref));
    }
    const seen = new Set(mine.map(x => x.id));
    list = mine.concat(others.filter(x => !seen.has(x.id)));
  }
  const t = x => (x && x.toMillis ? x.toMillis() : 0);
  return list.sort((a, b) => t(b.updatedAt || b.createdAt) - t(a.updatedAt || a.createdAt));
}

export async function getQuestion(id) {
  const s = await getDoc(doc(db, "questions", id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

// Bản ghi của một câu. Câu mới luôn chờ duyệt, kể cả khi Quản trị tải lên; Quản trị sửa câu đã duyệt thì câu vẫn ở trong ngân hàng.
function record(q, ctx, existing) {
  const p = ctx.profile, uid = ctx.user.uid;
  const payload = { ...toBankItem(q), ghi_chu: String(q.ghi_chu || "").trim(), updatedAt: serverTimestamp() };
  const giu = isAdmin(p) && !!existing && existing.trang_thai === "da_duyet";
  payload.trang_thai = giu ? "da_duyet" : "cho_duyet";
  payload.ly_do = "";
  const luc = existing && (doiNoiDung(toBankItem(existing), payload) ? Date.now() : existing.noi_dung_luc);
  if (luc) payload.noi_dung_luc = luc;
  if (giu) { payload.reviewedBy = uid; payload.reviewedAt = serverTimestamp(); }
  const keep = existing || { createdBy: uid, createdByName: p.name || "", createdAt: serverTimestamp(), schoolId: p.schoolId || "", provinceId: p.provinceId || "" };
  for (const k of ["createdBy", "createdByName", "createdAt", "schoolId", "provinceId"]) payload[k] = keep[k] ?? "";
  for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
  return payload;
}

// Phần nội dung làm thay đổi độ khó của câu. Sửa một trong các trường này thì số liệu bài làm cũ không còn đúng.
const NOI_DUNG = ["dang", "de", "lua_chon", "dap_an", "y", "sai_so", "hinh", "hinh_pa"];
export const doiNoiDung = (a, b) => NOI_DUNG.some(k => JSON.stringify(a[k] ?? "") !== JSON.stringify(b[k] ?? ""));

// Ghi đè cả bản ghi (không gộp) để khi đổi dạng câu, trường của dạng cũ không còn sót lại.
export async function saveQuestion(q, ctx, existing) {
  await setDoc(doc(db, "questions", q.id), record(q, ctx, existing));
}

// Lưu nhiều câu (tải lên từ Excel), mỗi lô tối đa 400 bản ghi. onProgress(số câu đã lưu).
export async function saveMany(list, ctx, onProgress) {
  let done = 0;
  for (let i = 0; i < list.length; i += 400) {
    const b = writeBatch(db);
    for (const q of list.slice(i, i + 400)) b.set(doc(db, "questions", q.id), record(q, ctx, null));
    await b.commit();
    done += Math.min(400, list.length - i);
    if (onProgress) onProgress(done);
  }
  return done;
}

export async function review(id, ok, reason, uid) {
  await setDoc(doc(db, "questions", id), {
    trang_thai: ok ? "da_duyet" : "tu_choi", ly_do: ok ? "" : String(reason || "").trim(),
    reviewedBy: uid, reviewedAt: serverTimestamp()
  }, { merge: true });
}

// Đổi mức độ của câu theo đề xuất; giữ nguyên trạng thái duyệt.
export async function setLevel(id, muc_do) {
  await setDoc(doc(db, "questions", id), { muc_do, updatedAt: serverTimestamp() }, { merge: true });
}

export const removeQuestion = id => deleteDoc(doc(db, "questions", id));
