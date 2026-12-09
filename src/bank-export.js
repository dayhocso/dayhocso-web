// Xuất ngân hàng câu hỏi theo định dạng chuẩn (Công văn 8709, Phụ lục IV mục 2):
// - Excel theo tệp mẫu Bổ sung câu hỏi (nhập lại được), - JSON của dayhocso, - Moodle XML (nhập vào Moodle/LMS).
// Hàm thuần (kiểm thử bằng Node: node tools/test-xuat-ngan-hang.mjs).
import { COLS, MUC_DO, DANG } from "./question-rules.js";

const L = "ABCD";
const plain = s => String(s ?? "");

export function toRows(items, subjectName = "", topicName = id => id, groupName = () => "Ôn tập") {
  return items.filter(q => ["mcq", "true_false", "short_answer"].includes(q.dang)).map((q, i) => {
    const r = Object.fromEntries(COLS.map(c => [c, ""]));
    r["STT"] = i + 1; r["Môn"] = subjectName; r["Lớp"] = groupName(q); r["Chủ đề"] = topicName(q.chu_de);
    r["Mức độ"] = MUC_DO[q.muc_do] || ""; r["Dạng"] = DANG[q.dang]; r["Đề bài"] = plain(q.de); r["Lời giải"] = plain(q.loi_giai);
    if (q.dang === "mcq") { ["A / ý a", "B / ý b", "C / ý c", "D / ý d"].forEach((k, j) => { r[k] = plain((q.lua_chon || [])[j]); }); r["Đáp án"] = L[Number(q.dap_an)] || ""; }
    if (q.dang === "true_false") { ["A / ý a", "B / ý b", "C / ý c", "D / ý d"].forEach((k, j) => { r[k] = plain(((q.y || [])[j] || {}).nd); }); r["Đáp án"] = (q.y || []).map(y => (y.dung ? "Đ" : "S")).join(""); }
    if (q.dang === "short_answer") { r["Đáp án"] = [].concat(q.dap_an).join("; ").replace(/\./g, ","); r["Sai số"] = q.sai_so || ""; }
    r["Phần đề (Tiếng Anh)"] = q.phan || ""; r["Yêu cầu cần đạt"] = q.yccd || ""; r["Không trộn phương án"] = q.khong_tron ? "x" : ""; r["Ghi chú"] = q.id;
    return r;
  });
}

const xml = s => plain(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
// Hình nhúng (data:image/...) → tệp đính kèm của Moodle (@@PLUGINFILE@@).
function moodleFile(src, name) {
  const m = /^data:image\/(png|jpeg|webp|gif|svg\+xml)(;base64)?,(.*)$/s.exec(String(src || ""));
  if (!m) return null;
  const ext = m[1] === "svg+xml" ? "svg" : m[1] === "jpeg" ? "jpg" : m[1];
  const b64 = m[2] ? m[3] : (typeof btoa === "function" ? btoa(unescape(encodeURIComponent(decodeURIComponent(m[3])))) : Buffer.from(decodeURIComponent(m[3]), "utf8").toString("base64"));
  return { name: `${name}.${ext}`, b64 };
}
const html = (s, imgs = []) => {
  const files = imgs.filter(Boolean);
  return `<text><![CDATA[<p>${plain(s).replace(/]]>/g, "]] >").replace(/\n/g, "<br>")}</p>${files.map(f => `<p><img src="@@PLUGINFILE@@/${f.name}" alt="Hình vẽ"></p>`).join("")}]]></text>`
    + files.map(f => `<file name="${f.name}" path="/" encoding="base64">${f.b64}</file>`).join("");
};
const tex = s => plain(s).replace(/\$\$([^$]+)\$\$/g, "\\[$1\\]").replace(/\$([^$]+)\$/g, "\\($1\\)");

// Moodle XML: mcq → multichoice; Đúng/Sai 4 ý → 4 câu truefalse cùng phần dẫn; trả lời ngắn → numerical (số) hoặc shortanswer.
export function toMoodleXML(items, categoryName = "dayhocso") {
  const out = [`<?xml version="1.0" encoding="UTF-8"?>`, `<quiz>`, `<question type="category"><category><text>$course$/top/${xml(categoryName)}</text></category></question>`];
  const name = (q, suf = "") => `<name><text>${xml(q.id + suf)}</text></name>`;
  const fb = q => q.loi_giai ? `<generalfeedback format="html">${html(tex(q.loi_giai), [moodleFile(q.hinh_lg, q.id + "-loigiai")])}</generalfeedback>` : "";
  const fig = q => [moodleFile(q.hinh, q.id + "-de")];
  const stem = q => (q.doan_van ? tex(q.doan_van) + "\n\n" : "") + tex(q.de || "");
  for (const q of items) {
    if (q.dang === "mcq") {
      out.push(`<question type="multichoice">${name(q)}<questiontext format="html">${html(stem(q), fig(q))}</questiontext>${fb(q)}
<defaultgrade>1</defaultgrade><single>true</single><shuffleanswers>${q.khong_tron ? 0 : 1}</shuffleanswers><answernumbering>ABCD</answernumbering>
${(q.lua_chon || []).map((o, i) => `<answer fraction="${i === Number(q.dap_an) ? 100 : 0}" format="html">${html(tex(o), [moodleFile((q.hinh_pa || [])[i], q.id + "-pa" + "abcd"[i])])}</answer>`).join("\n")}</question>`);
    } else if (q.dang === "true_false") {
      (q.y || []).forEach((y, i) => out.push(`<question type="truefalse">${name(q, "-" + "abcd"[i])}<questiontext format="html">${html(tex(q.de || "") + "\n\n" + "abcd"[i] + ") " + tex(y.nd), fig(q))}</questiontext>${fb(q)}
<defaultgrade>1</defaultgrade><answer fraction="${y.dung ? 100 : 0}"><text>true</text></answer><answer fraction="${y.dung ? 0 : 100}"><text>false</text></answer></question>`));
    } else if (q.dang === "short_answer") {
      const ans = [].concat(q.dap_an).map(String);
      const numeric = ans.every(a => a !== "" && !Number.isNaN(Number(a.replace(",", "."))));
      out.push(numeric
        ? `<question type="numerical">${name(q)}<questiontext format="html">${html(stem(q), fig(q))}</questiontext>${fb(q)}<defaultgrade>1</defaultgrade>
${ans.map(a => `<answer fraction="100"><text>${xml(a.replace(",", "."))}</text><tolerance>${Number(q.sai_so || 0)}</tolerance></answer>`).join("\n")}</question>`
        : `<question type="shortanswer">${name(q)}<questiontext format="html">${html(stem(q), fig(q))}</questiontext>${fb(q)}<defaultgrade>1</defaultgrade><usecase>0</usecase>
${ans.map(a => `<answer fraction="100"><text>${xml(a)}</text></answer>`).join("\n")}</question>`);
    }
  }
  out.push(`</quiz>`);
  return out.join("\n");
}

export function download(name, text, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
