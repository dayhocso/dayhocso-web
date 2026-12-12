import { db, doc, getDoc } from "../core/firebase.js";
import { esc, toast } from "../core/util.js";
import { provinceName } from "../core/provinces.js";
import { buildDocx, imageSources } from "./exam-word.js";
import { modal } from "../on-luyen/course-ui.js";

// Hộp thoại xuất đề thi / đáp án ra Word cho một kì thi đã tạo (hiệu trưởng, người tạo kì thi, Quản trị).
// Đọc đề gốc ở exams/{id}/private/data (cán bộ của trường được đọc), dựng .docx ngay trên máy.
const KEY = "dhs.wordHeader";

export async function openWordExport(exam) {
  const privSnap = await getDoc(doc(db, "exams", exam.id, "private", "data"));
  if (!privSnap.exists()) { toast("Không đọc được đề của kì thi.", 5000); return; }
  const priv = privSnap.data();
  const papers = Array.isArray(priv.papers) && priv.papers.length ? priv.papers : [priv.parts || []];
  return openWordDialog(exam, papers);
}

// Hộp thoại xuất Word cho một bộ đề đã có sẵn (đề kì thi, hoặc đề kiểm tra định kì vừa rút từ ngân hàng).
// exam: { name, subjectName, durationMin, provinceId, schoolId }; papers: các đề gốc, mỗi đề là danh sách phần.
export async function openWordDialog(exam, papers) {
  let school = null;
  if (exam.schoolId) try { const s = await getDoc(doc(db, "schools", exam.schoolId)); school = s.exists() ? s.data() : null; } catch (e) { /* bỏ qua */ }
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { /* bỏ qua */ }
  const line1 = saved.line1 ?? (exam.provinceId ? "SỞ GIÁO DỤC VÀ ĐÀO TẠO " + provinceName(exam.provinceId).toUpperCase().replace(/^(TỈNH|THÀNH PHỐ)\s+/, "") : "");
  const line2 = saved.line2 ?? (school && school.name ? school.name.toUpperCase() : "");
  const count = papers.map(p => p.reduce((a, x) => a + (x.items || []).length, 0));

  const { box, close } = modal("Xuất đề thi ra Word", `
    <p class="small muted" style="margin-top:0">Tệp Word gồm phần đầu đề, các phần câu hỏi theo cấu trúc đề, chân trang “Trang x/y – Mã đề”.
      Công thức được chuyển sang công thức của Word nên sửa được. Mỗi đề gốc in ra một mã đề (thứ tự câu và phương án như đề gốc).</p>
    <div class="grid two">
      <div class="field"><label>Dòng 1 (cơ quan chủ quản)</label><input data-l1 value="${esc(line1)}" placeholder="SỞ GIÁO DỤC VÀ ĐÀO TẠO …"></div>
      <div class="field"><label>Dòng 2 (tên trường, in đậm)</label><input data-l2 value="${esc(line2)}" placeholder="TRƯỜNG THPT …"></div>
      <div class="field"><label>Tên kì thi trên đề</label><input data-title value="${esc(exam.name)}"></div>
      <div class="field"><label>Môn</label><input data-sub value="${esc(exam.subjectName || exam.subject)}"></div>
    </div>
    <label class="opt" style="margin:0 0 6px"><input type="checkbox" data-off ${saved.official === false ? "" : "checked"}> <span>Ghi “ĐỀ CHÍNH THỨC” dưới tên trường</span></label>
    <label class="opt" style="margin:0 0 10px"><input type="checkbox" data-sol ${saved.solutions ? "checked" : ""}> <span>Đáp án kèm lời giải tham khảo (phần trắc nghiệm, trả lời ngắn)</span></label>
    <div class="field"><label>Đề gốc và mã đề</label>
      ${papers.map((p, i) => `<div class="row" style="gap:8px;margin-bottom:6px"><label class="opt" style="margin:0"><input type="checkbox" data-v="${i}" checked> <span>Đề gốc ${i + 1} (${count[i]} câu)</span></label>
        <span class="small muted">mã đề</span><input data-code="${i}" value="${101 + i}" style="width:80px" maxlength="6"></div>`).join("")}</div>`,
    { okText: "Tải đề thi (.docx)", wide: true });
  const keyBtn = document.createElement("button");
  keyBtn.type = "button"; keyBtn.className = "btn ghost"; keyBtn.textContent = "Tải đáp án, hướng dẫn chấm (.docx)";
  box.ok.before(keyBtn);

  const go = async (kind, btn) => {
    const variants = [...box.querySelectorAll("[data-v]:checked")].map(x => Number(x.dataset.v));
    if (!variants.length) { box.error("Chọn ít nhất một đề gốc."); return; }
    const codes = papers.map((_, i) => (box.querySelector(`[data-code="${i}"]`).value || String(101 + i)).trim());
    const info = { line1: box.querySelector("[data-l1]").value.trim(), line2: box.querySelector("[data-l2]").value.trim(), official: box.querySelector("[data-off]").checked, codes };
    const solutions = box.querySelector("[data-sol]").checked;
    try { localStorage.setItem(KEY, JSON.stringify({ line1: info.line1, line2: info.line2, official: info.official, solutions })); } catch (e) { /* bỏ qua */ }
    const old = btn.textContent; btn.disabled = true; btn.textContent = "Đang tạo tệp…"; box.error("");
    try {
      const ex = { name: box.querySelector("[data-title]").value.trim() || exam.name, subjectName: box.querySelector("[data-sub]").value.trim(), durationMin: exam.durationMin };
      const images = await prepareImages(imageSources(variants.map(i => papers[i])));
      const files = buildDocx(ex, papers, info, kind, images, { variants, solutions });
      const JSZip = (await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm")).default;
      const zip = new JSZip();
      for (const f of files) zip.file(f.name, f.data, f.base64 ? { base64: true } : {});
      const blob = await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", compression: "DEFLATE" });
      const name = `${kind === "dapan" ? "Dap an - " : "De thi - "}${ex.name} - ma ${variants.map(i => codes[i]).join("-")}.docx`.replace(/[\\/:*?"<>|]/g, "-");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      toast(kind === "dapan" ? "Đã tải đáp án và hướng dẫn chấm." : "Đã tải đề thi.");
    } catch (e) { box.error("Không tạo được tệp Word: " + (e.message || e)); }
    btn.disabled = false; btn.textContent = old;
  };
  box.ok.onclick = () => go("de", box.ok);
  keyBtn.onclick = () => go("dapan", keyBtn);
  return close;
}

// Hình trong đề (data:image/…): ảnh PNG/JPEG giữ nguyên; SVG, WebP, GIF vẽ lại thành PNG (độ nét gấp đôi).
async function prepareImages(srcs) {
  const out = {};
  await Promise.all(srcs.map(src => new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.naturalWidth || 400, h = img.naturalHeight || 300;
        if (w > 1200) { h = Math.round(h * 1200 / w); w = 1200; }
        const m = /^data:image\/(png|jpeg);base64,(.*)$/s.exec(src);
        if (m) { out[src] = { b64: m[2], ext: m[1], w, h }; return resolve(); }
        const k = 2, c = document.createElement("canvas");
        c.width = w * k; c.height = h * k;
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        out[src] = { b64: c.toDataURL("image/png").split(",")[1], ext: "png", w, h };
      } catch (e) { /* bỏ qua hình lỗi: tệp ghi [Hình vẽ] */ }
      resolve();
    };
    img.onerror = () => resolve();
    img.src = src;
  })));
  return out;
}
