import { call } from "../core/backend.js";
import { esc, downloadCSV } from "../core/util.js";

// Số liệu và đề cương báo cáo kết quả kiểm tra, đánh giá định kỳ trên máy tính (mẫu kèm Công văn 8709/BGDĐT-QLCL).
// Sở GDĐT tổng hợp, báo cáo Bộ (qua Cục Quản lý chất lượng) trước ngày 30/4/2027.
export async function render(el, ctx) {
  const p = ctx.profile;
  const y = new Date().getMonth() >= 7 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  el.innerHTML = `
    <div class="page-head"><div><div class="crumbs">Quản trị</div><h1>Báo cáo kiểm tra, đánh giá trên máy tính</h1>
      <p class="muted">Số liệu theo đề cương báo cáo kèm Công văn 8709/BGDĐT-QLCL (03/12/2026). Sở GDĐT báo cáo Bộ trước ngày 30/4/2027.
      Phạm vi: ${p.role === "admin" ? "toàn hệ thống" : p.role === "province" ? "các trường trong tỉnh/thành" : "trường"}.</p></div></div>
    <div class="card" style="margin-bottom:14px"><div class="row">
      <label style="margin:0">Từ ngày <input id="from" type="date" value="${y}-09-01" style="width:auto"></label>
      <label style="margin:0">Đến ngày <input id="to" type="date" value="${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)}" style="width:auto"></label>
      <button class="btn accent" id="go">Tổng hợp</button>
      <button class="btn ghost" id="doc" disabled>Tải đề cương báo cáo (Word)</button>
      <button class="btn ghost" id="csv" disabled>Xuất số liệu CSV</button></div></div>
    <div id="out"></div>`;
  let data = null;
  const $ = s => el.querySelector(s);
  $("#go").onclick = async () => {
    $("#out").innerHTML = `<div class="card muted">Đang tổng hợp…</div>`;
    try {
      data = await call("report8709", { from: new Date($("#from").value + "T00:00:00").getTime(), to: new Date($("#to").value + "T23:59:59").getTime() });
      draw(); $("#doc").disabled = false; $("#csv").disabled = false;
    } catch (e) { $("#out").innerHTML = `<div class="card error">${esc(e.message)}</div>`; }
  };
  const sum = k => data.rows.reduce((a, r) => a + (r[k] || 0), 0);
  function totals() {
    const schools = new Set(data.rows.map(r => r.schoolId));
    const subj = [...new Set(data.rows.map(r => r.subject))];
    const scored = data.rows.filter(r => r.avg !== null);
    const avg = scored.length ? (scored.reduce((a, r) => a + r.avg * r.submitted, 0) / Math.max(1, scored.reduce((a, r) => a + r.submitted, 0))).toFixed(2) : "–";
    return { exams: data.rows.length, schools: schools.size, subj, joined: sum("joined"), submitted: sum("submitted"), avg,
      help: sum("help"), offline: sum("offline"), transfers: sum("transfers"), locked: sum("locked"), suspended: sum("suspended"), violations: sum("violations"), deviceFail: sum("deviceFail"), paused: sum("paused") };
  }
  function draw() {
    const t = totals();
    $("#out").innerHTML = `
      <div class="card" style="margin-bottom:14px"><h3>I.3. Kết quả triển khai kiểm tra, đánh giá định kỳ trên máy tính</h3>
        <div class="row" style="gap:28px;flex-wrap:wrap">
          ${[["Cơ sở giáo dục", t.schools], ["Kì thi", t.exams], ["Lượt dự thi", t.joined], ["Bài đã nộp", t.submitted], ["Điểm trung bình", t.avg]].map(([k, v]) => `<div><div class="small muted">${k}</div><b style="font-size:1.4rem">${v}</b></div>`).join("")}</div>
        <p class="small" style="margin-top:10px">Môn: ${esc(t.subj.join(", ") || "–")}.</p>
        <h4>Sự cố, tình huống bất thường</h4>
        <p class="small">Yêu cầu hỗ trợ kỹ thuật: <b>${t.help}</b> · Mất kết nối mạng khi làm bài: <b>${t.offline}</b> lần · Đổi máy: <b>${t.transfers}</b> · Tạm dừng bài thi: <b>${t.paused}</b> lần ·
          Máy không đạt kiểm tra cấu hình: <b>${t.deviceFail}</b> lượt · Vi phạm (rời trang, thoát toàn màn hình): <b>${t.violations}</b> · Bài bị khóa: <b>${t.locked}</b> · Đình chỉ: <b>${t.suspended}</b></p></div>
      <div class="card"><h3>Chi tiết từng kì thi</h3><div class="table-wrap"><table><thead><tr><th>Trường</th><th>Kì thi</th><th>Môn</th><th>Ngày</th><th>Đề gốc</th><th>Dự thi</th><th>Nộp</th><th>Điểm TB</th><th>Hỗ trợ</th><th>Mất mạng</th><th>Đổi máy</th><th>Vi phạm</th><th>Khóa/đình chỉ</th></tr></thead><tbody>
        ${data.rows.sort((a, b) => a.school.localeCompare(b.school, "vi") || a.start - b.start).map(r => `<tr><td class="small">${esc(r.school)}</td><td>${esc(r.name)}</td><td class="small">${esc(r.subject)}</td>
          <td class="small">${new Date(r.start).toLocaleDateString("vi-VN")}</td><td>${r.variants}</td><td>${r.joined}</td><td>${r.submitted}</td><td>${r.avg ?? "–"}</td>
          <td>${r.help}</td><td>${r.offline}</td><td>${r.transfers}</td><td>${r.violations}</td><td>${r.locked + r.suspended}</td></tr>`).join("") || `<tr><td colspan="13" class="muted">Không có kì thi trong khoảng thời gian này.</td></tr>`}
      </tbody></table></div></div>`;
  }
  $("#csv").onclick = () => downloadCSV("so-lieu-kiem-tra-tren-may-tinh.csv", [["Trường", "Kì thi", "Môn", "Ngày", "Thời gian (phút)", "Số đề gốc", "Số lớp", "Dự thi", "Nộp bài", "Điểm TB", "Yêu cầu hỗ trợ", "Mất mạng", "Đổi máy", "Tạm dừng", "Máy không đạt", "Vi phạm", "Bị khóa", "Đình chỉ"],
    ...data.rows.map(r => [r.school, r.name, r.subject, new Date(r.start).toLocaleDateString("vi-VN"), r.durationMin, r.variants, r.classes, r.joined, r.submitted, r.avg ?? "", r.help, r.offline, r.transfers, r.paused, r.deviceFail, r.violations, r.locked, r.suspended])]);
  // Đề cương báo cáo theo mẫu, điền sẵn số liệu mục I.3; các mục khác để đơn vị viết.
  $("#doc").onclick = () => {
    const t = totals();
    const unit = esc(p.role === "province" ? "SỞ GIÁO DỤC VÀ ĐÀO TẠO ……" : p.role === "principal" ? "TRƯỜNG ……" : "TÊN CƠ QUAN, ĐƠN VỊ");
    const html = `<html><head><meta charset="utf-8"><style>body{font-family:"Times New Roman";font-size:14pt;line-height:1.4}h3{font-size:14pt}table{border-collapse:collapse}td,th{border:1px solid #000;padding:3px 5px;font-size:12pt}.c{text-align:center}</style></head><body>
      <table style="border:none;width:100%"><tr><td style="border:none" class="c"><b>${unit}</b><br>Số: …/BC-…</td>
      <td style="border:none" class="c"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><br><i>……, ngày … tháng … năm 2027</i></td></tr></table>
      <p class="c"><b>BÁO CÁO</b><br><b>Kết quả triển khai thực hiện tổ chức kiểm tra, đánh giá định kỳ trên máy tính đối với học sinh trung học cơ sở và trung học phổ thông</b></p>
      <h3>I. KẾT QUẢ THỰC HIỆN</h3>
      <p><b>1. Công tác chỉ đạo điều hành</b></p><p>……</p>
      <p><b>2. Công tác triển khai kiểm tra, đánh giá định kỳ trên máy tính tại các cơ sở giáo dục</b></p>
      <p>Mô hình triển khai: kết nối trực tiếp từ trung tâm đến từng máy thí sinh (Phương án 1, Phụ lục II) trên hệ thống dayhocso.vn; kiểm tra cấu hình máy trước khi vào phòng thi; ……</p>
      <p><b>3. Kết quả triển khai kiểm tra đánh giá định kỳ trên máy tính</b> (từ ${esc($("#from").value)} đến ${esc($("#to").value)})</p>
      <p>- Số cơ sở giáo dục tổ chức: ${t.schools}; số kì thi: ${t.exams}; môn: ${esc(t.subj.join(", ") || "…")}.</p>
      <p>- Số lượt học sinh dự thi: ${t.joined}; số bài đã nộp: ${t.submitted}; điểm trung bình: ${t.avg}.</p>
      <p>- Sự cố, tình huống bất thường: yêu cầu hỗ trợ kỹ thuật ${t.help}; mất kết nối mạng khi làm bài ${t.offline} lần (bài làm được lưu trên máy và đồng bộ lại); đổi máy ${t.transfers}; tạm dừng ${t.paused} lần; máy không đạt kiểm tra cấu hình ${t.deviceFail} lượt; vi phạm quy chế ${t.violations}; bài bị khóa ${t.locked}; đình chỉ ${t.suspended}.</p>
      <table><tr><th>Trường</th><th>Kì thi</th><th>Môn</th><th>Ngày</th><th>Dự thi</th><th>Nộp</th><th>Điểm TB</th><th>Sự cố</th></tr>
      ${data.rows.map(r => `<tr><td>${esc(r.school)}</td><td>${esc(r.name)}</td><td>${esc(r.subject)}</td><td>${new Date(r.start).toLocaleDateString("vi-VN")}</td><td>${r.joined}</td><td>${r.submitted}</td><td>${r.avg ?? ""}</td><td>${r.help + r.offline + r.transfers}</td></tr>`).join("")}</table>
      <h3>II. ĐÁNH GIÁ CHUNG</h3><p><b>1. Ưu điểm</b></p><p>……</p><p><b>2. Hạn chế, tồn tại</b></p><p>……</p><p><b>3. Nguyên nhân</b></p><p>……</p>
      <h3>III. ĐỊNH HƯỚNG, LỘ TRÌNH TRIỂN KHAI MỞ RỘNG KIỂM TRA, ĐÁNH GIÁ ĐỊNH KỲ TRÊN MÁY TÍNH TRONG NĂM HỌC TIẾP THEO TẠI ĐƠN VỊ</h3><p>……</p>
      <h3>IV. KIẾN NGHỊ, ĐỀ XUẤT (nếu có)</h3><p>……</p>
      <table style="border:none;width:100%"><tr><td style="border:none"><i><b>Nơi nhận:</b></i><br>- …</td><td style="border:none" class="c"><b>THỦ TRƯỞNG CƠ QUAN, ĐƠN VỊ</b><br><i>(ký tên và đóng dấu)</i></td></tr></table>
      </body></html>`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + html], { type: "application/msword" }));
    a.download = "bao-cao-kiem-tra-danh-gia-tren-may-tinh.doc";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
}
