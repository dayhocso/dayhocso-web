import { db, doc, getDoc, setDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp } from "./firebase.js";

// Câu hỏi bổ sung trên web, lưu ở Firestore:
//   questions/{id} = { id, mon, lop, chu_de, muc_do, dang, de, lua_chon, dap_an, y, sai_so, phan, loi_giai, ghi_chu (nguồn, ghi chú của người soạn),
//                      trang_thai: cho_duyet | da_duyet | tu_choi, ly_do,
//                      createdBy, createdByName, schoolId, provinceId, createdAt, updatedAt, reviewedBy, reviewedAt }
// Câu đã duyệt được gộp vào ngân hàng (data/questions/<mon>.json) khi dựng đề, tự đánh giá và phân tích chất lượng.

export const STATUS = {
  cho_duyet: { label: "Chờ duyệt", cls: "accent" },
  da_duyet: { label: "Đã duyệt", cls: "good" },
  tu_choi: { label: "Cần sửa", cls: "bad" }
};
// Môn soạn được trên web (Ngữ văn là bộ đề tự luận, chưa soạn trên web).
export const EDITABLE_SUBJECTS = ["toan", "anh"];
// Phần đề thi thử Tiếng Anh nhận câu đơn lẻ (không có đoạn văn).
export const ANH_PHAN = { "": "Không – chỉ dùng cho Tự đánh giá", "sap-xep": "Câu 13–17. Sắp xếp câu" };

const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
const isAdmin = p => p.role === "admin";

// Mã câu: TOAN12-BS-xxxxx (BS = bổ sung), không trùng mã của ngân hàng có sẵn.
export function newCode(mon, lop) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const buf = new Uint32Array(5);
  crypto.getRandomValues(buf);
  return `${mon.toUpperCase()}${lop}-BS-${Array.from(buf, n => chars[n % chars.length]).join("")}`;
}

// Kiểm tra như tools/kiem-tra-ngan-hang.mjs. Trả về danh sách lỗi (rỗng là hợp lệ).
export function validate(q) {
  const e = [];
  if (!q.chu_de) e.push("Chưa chọn chủ đề.");
  if (!["nhan_biet", "thong_hieu", "van_dung"].includes(q.muc_do)) e.push("Chưa chọn mức độ.");
  if (!String(q.de || "").trim()) e.push("Chưa nhập đề bài.");
  if (q.dang === "mcq") {
    const o = (q.lua_chon || []).map(x => String(x || "").trim());
    if (o.length !== 4 || o.some(x => !x)) e.push("Cần đủ 4 phương án A, B, C, D.");
    else if (new Set(o).size !== 4) e.push("Có phương án trùng nhau.");
    if (!(q.dap_an >= 0 && q.dap_an <= 3)) e.push("Chưa chọn đáp án đúng.");
  } else if (q.dang === "true_false") {
    if (!Array.isArray(q.y) || q.y.length !== 4 || q.y.some(y => !String(y.nd || "").trim())) e.push("Cần đủ 4 ý a, b, c, d.");
    if ((q.y || []).some(y => typeof y.dung !== "boolean")) e.push("Mỗi ý cần chọn Đúng hoặc Sai.");
  } else if (q.dang === "short_answer") {
    const a = [].concat(q.dap_an || []).filter(x => String(x).trim());
    if (!a.length) e.push("Chưa nhập đáp số.");
    // Phiếu trả lời từ năm 2025: 4 ô, tính cả dấu "-" và dấu phẩy.
    for (const x of a) if (String(x).replace(".", ",").length > 4) e.push(`Đáp số "${x}" dài hơn 4 kí tự của phiếu trả lời.`);
    if (q.sai_so !== undefined && q.sai_so !== "" && !(Number(q.sai_so) >= 0)) e.push("Sai số phải là số không âm.");
  } else e.push("Chưa chọn dạng câu hỏi.");
  if (!String(q.loi_giai || "").trim()) e.push("Chưa nhập lời giải.");
  return e;
}

// So khớp đề để cảnh báo câu trùng với ngân hàng.
export const normStem = s => String(s || "").toLowerCase().replace(/\s+/g, " ").replace(/[$\\{}]/g, "").trim();

// Câu hỏi dạng ngân hàng (bỏ các trường quản lí).
export function toBankItem(q) {
  const out = { id: q.id, mon: q.mon, lop: q.lop, chu_de: q.chu_de, muc_do: q.muc_do, dang: q.dang, de: q.de };
  if (q.dang === "mcq") { out.lua_chon = q.lua_chon; out.dap_an = q.dap_an; }
  if (q.dang === "true_false") out.y = q.y;
  if (q.dang === "short_answer") { out.dap_an = q.dap_an; if (q.sai_so) out.sai_so = Number(q.sai_so); }
  if (q.phan) out.phan = q.phan;
  out.loi_giai = q.loi_giai;
  out.nguon = "bo-sung";
  return out;
}

// Câu đã duyệt của một môn (gộp vào ngân hàng).
export async function approvedQuestions(mon) {
  const snap = await getDocs(query(collection(db, "questions"), where("mon", "==", mon), where("trang_thai", "==", "da_duyet")));
  return rows(snap).map(toBankItem);
}

// Danh sách cho trang Bổ sung câu hỏi: Quản trị thấy mọi câu, người khác thấy câu mình gửi.
export async function listQuestions(profile, uid) {
  const ref = collection(db, "questions");
  const list = rows(await getDocs(isAdmin(profile) ? ref : query(ref, where("createdBy", "==", uid))));
  const t = x => (x && x.toMillis ? x.toMillis() : 0);
  return list.sort((a, b) => t(b.updatedAt || b.createdAt) - t(a.updatedAt || a.createdAt));
}

export async function getQuestion(id) {
  const s = await getDoc(doc(db, "questions", id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

// Lưu câu: Quản trị lưu thẳng vào ngân hàng (đã duyệt); người khác gửi chờ duyệt.
// Ghi đè cả bản ghi (không gộp) để khi đổi dạng câu, trường của dạng cũ không còn sót lại.
export async function saveQuestion(q, ctx, existing) {
  const p = ctx.profile, uid = ctx.user.uid;
  const payload = { ...toBankItem(q), ghi_chu: String(q.ghi_chu || "").trim(), updatedAt: serverTimestamp() };
  payload.trang_thai = isAdmin(p) ? "da_duyet" : "cho_duyet";
  payload.ly_do = "";
  if (isAdmin(p)) { payload.reviewedBy = uid; payload.reviewedAt = serverTimestamp(); }
  const keep = existing || { createdBy: uid, createdByName: p.name || "", createdAt: serverTimestamp(), schoolId: p.schoolId || "", provinceId: p.provinceId || "" };
  for (const k of ["createdBy", "createdByName", "createdAt", "schoolId", "provinceId"]) payload[k] = keep[k] ?? "";
  for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k];
  await setDoc(doc(db, "questions", q.id), payload);
}

export async function review(id, ok, reason, uid) {
  await setDoc(doc(db, "questions", id), {
    trang_thai: ok ? "da_duyet" : "tu_choi", ly_do: ok ? "" : String(reason || "").trim(),
    reviewedBy: uid, reviewedAt: serverTimestamp()
  }, { merge: true });
}

export const removeQuestion = id => deleteDoc(doc(db, "questions", id));
