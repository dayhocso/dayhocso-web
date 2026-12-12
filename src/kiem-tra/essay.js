// Hệ thống đề thi tự luận và chấm bài (riêng với kì thi trắc nghiệm, thi thử Ngữ văn).
//
// essayExams/{id}          đề thi: title, subject, intro (ngữ liệu/yêu cầu chung), cau [{id, hoi, diem}], maxScore,
//                          timeLimit (phút, 0 = không giới hạn), closeAt (hạn nộp, có thể trống), allowLink,
//                          status draft|open|closed, schoolId ("*" = mọi trường, chỉ Quản trị đặt), provinceId,
//                          classNames [] (trống = mọi lớp), createdBy, createdByName, createdAt, updatedAt
// essayExams/{id}/private/guide   hướng dẫn chấm, chỉ giáo viên, cán bộ trường, Quản trị đọc được:
//                          { cau: {mã câu: hướng dẫn}, chung: lưu ý chung }
// essaySubs/{examId}__{uid}  bài làm: examId, examTitle, uid, name, username, className, schoolId, provinceId,
//                          answers {mã câu: bài viết}, link (bài viết tay chụp/scan trên Drive), status draft|submitted|graded,
//                          startedAt, savedAt, submittedAt, scores {mã câu: điểm}, notes {mã câu: nhận xét},
//                          total, max, comment, gradedBy, gradedByUid, gradedAt
import {
  db, collection, query, where, getDocs, getDoc, doc, setDoc, updateDoc, deleteDoc, serverTimestamp
} from "../core/firebase.js";

export const STAFF = ["admin", "principal", "teacher"];
export const EXAM_STATUS = { draft: ["grey", "Nháp"], open: ["good", "Đang mở"], closed: ["bad", "Đã đóng"] };
export const SUB_STATUS = { draft: ["grey", "Đang làm"], submitted: ["accent", "Chờ chấm"], graded: ["good", "Đã chấm"] };

const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
const byNewest = (a, b) => (b.updatedAt?.seconds || b.createdAt?.seconds || 0) - (a.updatedAt?.seconds || a.createdAt?.seconds || 0);
export const subId = (examId, uid) => `${examId}__${uid}`;
export const newId = () => "tl-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Đề mà người dùng thấy: Quản trị thấy mọi đề; cán bộ trường thấy đề của trường và đề chung;
// học sinh thấy đề đang mở/đã đóng của trường mình (hoặc đề chung) giao cho lớp mình.
export async function listExams(profile) {
  const ref = collection(db, "essayExams");
  if (profile.role === "admin") return rows(await getDocs(ref)).sort(byNewest);
  const sid = profile.schoolId || "-";
  const extra = profile.role === "student" ? [where("status", "in", ["open", "closed"])] : [];
  const [a, b] = await Promise.all([
    getDocs(query(ref, where("schoolId", "==", sid), ...extra)),
    getDocs(query(ref, where("schoolId", "==", "*"), ...extra))
  ]);
  let list = [...rows(a), ...rows(b)];
  if (profile.role === "student") list = list.filter(e => !(e.classNames || []).length || e.classNames.includes(profile.className));
  return list.sort(byNewest);
}

export async function getExam(id) {
  const s = await getDoc(doc(db, "essayExams", id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export async function getGuide(id) {
  const s = await getDoc(doc(db, "essayExams", id, "private", "guide"));
  return s.exists() ? s.data() : { cau: {}, chung: "" };
}
export async function saveExam(id, data, guide, isNew) {
  const payload = { ...data, updatedAt: serverTimestamp() };
  if (isNew) payload.createdAt = serverTimestamp();
  await setDoc(doc(db, "essayExams", id), payload, { merge: !isNew });
  await setDoc(doc(db, "essayExams", id, "private", "guide"), guide);
}
export async function deleteExam(id) {
  await deleteDoc(doc(db, "essayExams", id, "private", "guide")).catch(() => {});
  await deleteDoc(doc(db, "essayExams", id));
}
export const setExamStatus = (id, status) => updateDoc(doc(db, "essayExams", id), { status, updatedAt: serverTimestamp() });

// Bài làm của một đề trong phạm vi người chấm (Quản trị: mọi trường; cán bộ trường: trường mình).
export async function listSubs(profile, examId) {
  const ref = collection(db, "essaySubs");
  const w = [where("examId", "==", examId)];
  if (profile.role !== "admin") w.push(where("schoolId", "==", profile.schoolId || "-"));
  return rows(await getDocs(query(ref, ...w)));
}
// Mọi bài làm trong phạm vi (đếm số bài chờ chấm theo đề).
export async function listScopeSubs(profile) {
  const ref = collection(db, "essaySubs");
  return rows(await getDocs(profile.role === "admin" ? ref : query(ref, where("schoolId", "==", profile.schoolId || "-"))));
}
export async function mySubs(uid) {
  return rows(await getDocs(query(collection(db, "essaySubs"), where("uid", "==", uid))));
}
export async function getSub(id) {
  const s = await getDoc(doc(db, "essaySubs", id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

// Học sinh mở đề lần đầu: tạo bài làm (giờ bắt đầu do máy chủ ghi, dùng để tính giờ làm bài).
export async function startSub(profile, exam) {
  const id = subId(exam.id, profile.uid);
  await setDoc(doc(db, "essaySubs", id), {
    examId: exam.id, examTitle: exam.title, uid: profile.uid, name: profile.name || "", username: profile.username || "",
    className: profile.className || "", schoolId: profile.schoolId || "", provinceId: profile.provinceId || "",
    answers: {}, link: "", status: "draft", startedAt: serverTimestamp(), savedAt: serverTimestamp()
  });
  return getSub(id);
}
export function saveDraft(id, answers, link) {
  return updateDoc(doc(db, "essaySubs", id), { answers, link, savedAt: serverTimestamp() });
}
export function submitSub(id, answers, link) {
  return updateDoc(doc(db, "essaySubs", id), { answers, link, status: "submitted", savedAt: serverTimestamp(), submittedAt: serverTimestamp() });
}
export function saveGrade(id, g) {
  return updateDoc(doc(db, "essaySubs", id), { ...g, gradedAt: serverTimestamp() });
}
// Trả bài cho học sinh làm lại (xóa điểm đã chấm).
export function returnSub(id) {
  return updateDoc(doc(db, "essaySubs", id), {
    status: "draft", scores: {}, notes: {}, total: null, comment: "", gradedBy: "", gradedByUid: "", gradedAt: null
  });
}

// Hạn giờ làm bài của một bài (Date) hoặc null nếu không giới hạn.
export function deadlineOf(exam, sub) {
  const ends = [];
  if (exam.closeAt) ends.push(exam.closeAt.toDate ? exam.closeAt.toDate() : new Date(exam.closeAt));
  if (exam.timeLimit > 0 && sub?.startedAt?.toDate) ends.push(new Date(sub.startedAt.toDate().getTime() + exam.timeLimit * 60000));
  return ends.length ? new Date(Math.min(...ends.map(d => d.getTime()))) : null;
}
export const examOpen = exam => exam.status === "open" && (!exam.closeAt || (exam.closeAt.toDate ? exam.closeAt.toDate() : new Date(exam.closeAt)) > new Date());
export const label = (i, n) => n > 1 ? `Câu ${i + 1}` : "Bài làm";
