// Thẻ "Mức độ & đề xuất" của Ngân hàng câu hỏi: mức độ thực tế, câu nên loại, nên sửa, đổi mức độ, phần cần soạn thêm.
// Mọi thay đổi do người duyệt bấm từng câu; trang không tự đổi ngân hàng.
import { keHoach, QUY_UOC, VIEC, MUC } from "./bank-plan.js";
import { MUC_DO, DANG } from "./item-analysis.js";
import { GROUPS, groupOf } from "./question-rules.js";
import { getQuestion, review, setLevel } from "./question-bank.js";
import { call } from "../core/backend.js";
import { esc, toast, renderMath } from "../core/util.js";

const num = x => x === null || x === undefined ? "–" : Number(x).toFixed(2).replace(".", ",");
const pct = x => x === null || x === undefined ? "–" : Math.round(x * 100) + "%";
const TRANG = 100;
let Q = { ...QUY_UOC }, viec = "", dang = "", tim = "", trang = 1;

// Cấu trúc đề dùng để tính nhu cầu: chưa chọn lớp hoặc Ôn tập → đề thi tốt nghiệp; chọn lớp → kiểm tra định kì theo CV 7991.
function cauTruc(state, bps) {
  const own = bps[state.sub];
  if (!state.lop || state.lop === "on-tap") return own && own.cv ? null : own && own.kind !== "essay_set" ? { ten: "đề thi thử tốt nghiệp", bp: own } : null;
  if (own && own.cv) return { ten: `đề kiểm tra định kì ${groupOf(state.lop).short}`, bp: own, useShort: own.useShort !== false };
  const t = bps._cv7991_thpt, m = t && t.subjects && t.subjects[state.sub];
  return m ? { ten: `đề kiểm tra định kì ${groupOf(state.lop).short}`, bp: { rows: t.rows, rowsNoShort: t.rowsNoShort }, useShort: !!m.useShort } : null;
}

export function planView(body, state, { bps, uid, perm, detailHtml, reload }) {
  if (state.sub === "van") { body.innerHTML = `<div class="card"><p>Ngữ văn THPT dùng đề tự luận do giáo viên chấm nên chưa có đề xuất tự động. Xem điểm trung bình từng câu ở thẻ Phân tích câu hỏi.</p></div>`; return; }
  const ct = cauTruc(state, bps);
  // Nhu cầu đề thi thử chỉ tính câu dùng được cho thi thử.
  const ontap = ct && !ct.bp.rows;
  const bank = ontap && !state.lop ? state.bank.filter(q => !["lop-10", "lop-11"].includes(q.nhom)) : state.bank;
  const topics = (state.lop ? (state.subject.groups || {})[state.lop] : ontap ? [...((state.subject.groups || {})["on-tap"] || []), ...((state.subject.groups || {})["lop-12"] || [])] : state.subject.topics) || [];
  const kh = keHoach(bank, state.analysis.items, { topics, bp: ct && ct.bp, useShort: !ct || ct.useShort !== false, Q });
  // Đề xuất từng câu lấy trên mọi câu đang lọc (kể cả lớp 10, 11).
  const all = bank === state.bank ? kh : keHoach(state.bank, state.analysis.items, { Q });
  const ten = new Map([...(state.subject.topics || []), ...topics].map(t => [t.id, t.name]));
  const tenCD = id => ten.get(id) || id || "–";
  const lechN = all.du - all.khop;
  const phamVi = state.lop ? groupOf(state.lop).name : ontap ? "Ôn tập và lớp 12" : "mọi lớp";

  const o = (k, v, step, title) => `<label class="small" title="${title}">${k} <input data-q="${v}" type="number" step="${step}" min="0" value="${v === "biet" || v === "vanDung" ? Math.round(Q[v] * 100) : Q[v]}" style="width:72px"></label>`;
  body.innerHTML = `
    <div class="grid four qa-stats">
      ${[["Câu đủ dữ liệu", `${all.du}<span class="small muted"> / ${all.list.length}</span>`, ""], ["Nên loại bỏ", all.dem.loai, "var(--bad)"], ["Nên sửa, kiểm tra đáp án", all.dem.sua + all.dem["kiem-dap-an"], "var(--accent-dark)"], ["Cần soạn thêm theo chủ đề", kh.thieuChuDe, "var(--aqua-dark)"]]
        .map(([t, v, c]) => `<div class="card"><div class="small muted">${t}</div><div class="qa-big" ${c ? `style="color:${c}"` : ""}>${v}</div></div>`).join("")}
    </div>
    ${all.du ? "" : `<p class="small" style="background:var(--accent-soft);padding:10px 12px;border-radius:10px;margin-top:16px">Chưa câu nào có đủ ${Q.minN} học sinh làm trong phạm vi đang chọn. Hiện chỉ dùng được phần câu trùng nhau và phần cần soạn thêm; các đề xuất khác sẽ hiện khi có bài làm.</p>`}
    <div class="grid two" style="margin-top:16px">
      <div class="card"><h3>Mức độ đang gắn và mức độ theo kết quả</h3>
        <div class="table-wrap"><table class="qa-mini"><thead><tr><th>Đang gắn</th>${MUC.map(m => `<th class="c">Kết quả: ${MUC_DO[m]}</th>`).join("")}</tr></thead><tbody>
        ${MUC.map(a => `<tr><td>${MUC_DO[a]}</td>${MUC.map(b => `<td class="c" ${a === b ? 'style="background:var(--good-soft)"' : all.maTran[a][b] ? 'style="background:var(--accent-soft)"' : ""}><b>${all.maTran[a][b]}</b></td>`).join("")}</tr>`).join("")}</tbody></table></div>
        <p class="small muted">${all.du ? `Khớp ${all.khop}/${all.du} câu, lệch ${lechN} câu; ${all.list.filter(x => x.lech).length} câu lệch rõ (vượt sai số mẫu).` : "Chưa có câu đủ dữ liệu."} Mức độ là yêu cầu tư duy, tỉ lệ đúng chỉ là dấu hiệu: cần đối chiếu yêu cầu cần đạt trước khi đổi.</p></div>
      <div class="card"><h3>Ngưỡng đánh giá</h3>
        <div class="row" style="gap:10px 16px">${o("Nhận biết từ (%)", "biet", 5, "Tỉ lệ đạt từ mức này trở lên ứng với Nhận biết")}${o("Vận dụng dưới (%)", "vanDung", 5, "Tỉ lệ đạt dưới mức này ứng với Vận dụng")}
        ${o("Lượt tối thiểu để sửa", "minN", 10, "Số học sinh tối thiểu để đề xuất sửa, đổi mức độ")}${o("Lượt tối thiểu để loại", "minLoai", 10, "Số học sinh tối thiểu để đề xuất loại bỏ")}
        ${o("Số câu mỗi chủ đề", "moiChuDe", 5, "Số câu dùng được nên có ở mỗi chủ đề, chia 4–3–3")}${o("Gấp mấy lần một đề", "heSo", 1, "Ngân hàng nên gấp mấy lần số câu của một đề")}</div>
        <p class="error small" data-qerr></p>
        <p class="small muted">Các ngưỡng là quy ước của nền tảng, không phải quy định của Bộ; đổi ở đây chỉ có tác dụng trên trang này.</p>
        <button class="btn small" data-xuat>Xuất kế hoạch (Excel)</button></div>
    </div>
    <div class="card" style="margin-top:16px"><h3>Loại bỏ, chỉnh sửa</h3>
      <div class="row" style="margin-bottom:10px">
        <select data-viec style="width:auto"><option value="">Mọi câu cần xử lí</option>${Object.entries(VIEC).map(([k, v]) => `<option value="${k}" ${viec === k ? "selected" : ""}>${v.label} (${all.dem[k]})</option>`).join("")}</select>
        <select data-dang style="width:auto"><option value="">Mọi dạng câu</option>${["mcq", "true_false", "short_answer", "essay"].map(k => `<option value="${k}" ${dang === k ? "selected" : ""}>${DANG[k]}</option>`).join("")}</select>
        <input data-tim placeholder="Tìm mã câu" value="${esc(tim)}" style="width:160px"></div>
      <div data-ds></div></div>
    <div class="card" style="margin-top:16px"><h3>Bổ sung theo chủ đề <span class="small muted">(${esc(phamVi)})</span></h3>
      <p class="small muted">Mỗi ô: số câu dùng được / số câu cần. Đã trừ câu nên loại và câu nghi sai đáp án; không tính câu tự luận.</p>
      <div class="table-wrap"><table class="qa-mini"><thead><tr><th>Chủ đề</th>${MUC.map(m => `<th class="c">${MUC_DO[m]}</th>`).join("")}<th class="c">Cần thêm</th></tr></thead><tbody>
      ${kh.chuDe.map(t => `<tr><td>${esc(t.name)}</td>${t.o.map(x => `<td class="c">${x.thieu ? `<span class="pill bad">${x.dung}/${x.can}</span>` : `${x.dung}/${x.can}`}</td>`).join("")}<td class="c"><b>${t.thieu || "–"}</b></td></tr>`).join("") || `<tr><td colspan="5" class="muted">Chưa có chủ đề.</td></tr>`}</tbody></table></div></div>
    <div class="card" style="margin-top:16px"><h3>Bổ sung theo cấu trúc đề</h3>
      ${ct ? `<p class="small muted">Nhu cầu để có ngân hàng gấp ${Q.heSo} lần ${esc(ct.ten)}. Phần này và phần theo chủ đề bù cho nhau, không cộng lại.</p>
      <div class="table-wrap"><table class="qa-mini"><thead><tr><th>Phần</th><th>Mức độ</th><th class="c">Cần</th><th class="c">Đang có</th><th class="c">Dùng được</th><th class="c">Cần thêm</th></tr></thead><tbody>
      ${kh.de.map(r => `<tr><td>${esc(r.label || DANG[r.dang] || r.dang)}</td><td>${MUC_DO[r.muc_do] || "Mọi mức"}</td><td class="c">${r.can}</td><td class="c">${r.co}</td><td class="c">${r.dung}</td><td class="c">${r.thieu ? `<span class="pill bad">${r.thieu}</span>` : "–"}</td></tr>`).join("")}</tbody></table></div>`
      : `<p class="small muted">Chọn một lớp ở đầu trang để tính theo đề kiểm tra định kì (môn này chưa có cấu trúc đề thi thử).</p>`}</div>`;

  const $ = s => body.querySelector(s);
  const redraw = () => { planView(body, state, { bps, uid, perm, detailHtml, reload }); renderMath(body); };
  const thuTu = Object.keys(VIEC);
  const loc = () => all.list.filter(x => (viec ? x.viec === viec : !["giu", "chua-du"].includes(x.viec)) && (!dang || x.dang === dang) && (!tim || x.id.toLowerCase().includes(tim.trim().toLowerCase())))
    .sort((a, b) => thuTu.indexOf(a.viec === "kiem-dap-an" ? "loai" : a.viec) - thuTu.indexOf(b.viec === "kiem-dap-an" ? "loai" : b.viec) || b.n - a.n);

  function danhSach() {
    const xs = loc(), box = $("[data-ds]"), cuoi = Math.max(1, Math.ceil(xs.length / TRANG));
    trang = Math.min(trang, cuoi);
    box.innerHTML = xs.length ? `<div class="table-wrap"><table class="qa-table"><thead><tr><th>Mã câu</th><th>Chủ đề</th><th>Đang gắn</th><th>Theo kết quả</th><th class="c">Lượt</th><th class="c" title="Tỉ lệ đạt và khoảng tin cậy 95%">Tỉ lệ đạt</th><th class="c">D</th><th>Đề xuất</th><th>Lí do</th></tr></thead><tbody>
      ${xs.slice((trang - 1) * TRANG, trang * TRANG).map(x => `<tr class="qa-row" data-id="${esc(x.id)}"><td><b>${esc(x.id)}</b><div class="small muted">${DANG[x.dang] || ""}</div></td><td class="small">${esc(tenCD(x.chu_de))}</td>
        <td class="small">${MUC_DO[x.muc_do] || "–"}</td><td class="small">${MUC_DO[x.muc] || "–"}</td><td class="c">${x.n}</td>
        <td class="c">${pct(x.p)}${x.ci ? `<div class="small muted">${pct(x.ci[0])}–${pct(x.ci[1])}</div>` : ""}</td><td class="c">${num(x.D)}</td>
        <td><span class="pill ${VIEC[x.viec].cls}">${VIEC[x.viec].label}</span>${x.soBo ? `<div class="small muted">sơ bộ, dưới ${Q.minLoai} lượt</div>` : ""}</td><td class="small">${esc(x.ly.join(" "))}</td></tr>
        <tr class="qa-detail" data-for="${esc(x.id)}" hidden><td colspan="9"></td></tr>`).join("")}</tbody></table></div>
      ${cuoi > 1 ? `<div class="row" style="margin-top:10px"><button class="btn small ghost" data-tr="-1" ${trang === 1 ? "disabled" : ""}>← Trước</button><span class="small">Trang ${trang}/${cuoi} · ${xs.length} câu</span><button class="btn small ghost" data-tr="1" ${trang === cuoi ? "disabled" : ""}>Sau →</button></div>` : ""}`
      : `<p class="muted">Không có câu nào.</p>`;
    box.querySelectorAll("[data-tr]").forEach(b => b.onclick = () => { trang += Number(b.dataset.tr); danhSach(); });
    box.querySelectorAll(".qa-row").forEach(tr => tr.onclick = () => {
      const d = box.querySelector(`.qa-detail[data-for="${CSS.escape(tr.dataset.id)}"]`);
      d.hidden = !d.hidden;
      if (d.hidden || d.dataset.ready) return;
      d.dataset.ready = "1";
      const x = xs.find(y => y.id === tr.dataset.id), xuLi = !["giu", "chua-du"].includes(x.viec);
      d.firstElementChild.innerHTML = `${x.lam.length ? `<div class="qa-box" style="padding-bottom:0"><b>Nên làm</b><ul class="qa-flags">${x.lam.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}${detailHtml(x.id)}
        ${xuLi ? `<div class="row" data-nut>
          <input data-lydo style="width:min(420px,100%)" value="${esc(x.ly.join(" "))}" aria-label="Lí do rút câu">
          <button class="btn small accent" data-rut>Rút khỏi ngân hàng để sửa</button>
          ${x.muc && x.muc !== x.muc_do && x.viec !== "loai" && x.viec !== "kiem-dap-an" ? `<button class="btn small ghost" data-muc="${x.muc}">Đổi sang ${MUC_DO[x.muc]}</button>` : ""}</div>` : ""}`;
      renderMath(d);
      const lam2 = (b, fn) => { if (!b) return; b.onclick = async () => {
        if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.dataset.chu = b.textContent; b.textContent = "Bấm lần nữa để xác nhận"; return; }
        b.disabled = true;
        try {
          const g = await getQuestion(x.id);
          if (!g) throw new Error("câu này nằm trong tệp đề gốc, chưa sửa được trên web. Xuất Excel để xử lí khi nạp lại tệp.");
          if (!perm.canReview(g.mon, g.createdBy, uid)) throw new Error("người duyệt không tự duyệt câu mình soạn; nhờ người duyệt khác.");
          await fn(g); await reload();
        } catch (e) { b.disabled = false; b.dataset.sure = ""; b.textContent = b.dataset.chu; toast("Chưa thực hiện được: " + e.message, 7000); }
      }; };
      lam2(d.querySelector("[data-rut]"), async g => {
        const ly = d.querySelector("[data-lydo]").value.trim() || x.ly.join(" ");
        await review(x.id, false, ly, uid);
        call("logEvent", { type: "bank.review", data: { id: x.id, mon: g.mon, action: "return", reason: ly, tuDeXuat: x.viec } }).catch(() => null);
        toast(`Đã rút ${x.id}. Câu nằm ở Bổ sung câu hỏi → Danh sách, trạng thái Cần sửa.`, 5000);
      });
      const bm = d.querySelector("[data-muc]");
      lam2(bm, async g => {
        await setLevel(x.id, bm.dataset.muc);
        call("logEvent", { type: "bank.edit", data: { id: x.id, mon: g.mon, action: "level", tu: x.muc_do, den: bm.dataset.muc } }).catch(() => null);
        toast(`Đã đổi ${x.id} sang ${MUC_DO[bm.dataset.muc]}.`);
      });
    });
  }
  danhSach();
  $("[data-viec]").onchange = e => { viec = e.target.value; trang = 1; danhSach(); };
  $("[data-dang]").onchange = e => { dang = e.target.value; trang = 1; danhSach(); };
  $("[data-tim]").oninput = e => { tim = e.target.value; trang = 1; danhSach(); };
  body.querySelectorAll("[data-q]").forEach(i => i.onchange = () => {
    const k = i.dataset.q, v = Number(i.value), n = { ...Q, [k]: k === "biet" || k === "vanDung" ? v / 100 : Math.round(v) };
    const loi = !(v > 0) ? "Nhập số lớn hơn 0." : !(n.vanDung < n.biet && n.biet < 1) ? "Ngưỡng Vận dụng phải nhỏ hơn ngưỡng Nhận biết, và Nhận biết dưới 100%." : n.minN < 10 ? "Cần ít nhất 10 lượt." : n.minLoai < n.minN ? "Số lượt để loại không được ít hơn số lượt để sửa." : "";
    if (loi) { $("[data-qerr]").textContent = loi; return; }
    Q = n; redraw();
  });
  $("[data-xuat]").onclick = async e => {
    const b = e.target; b.disabled = true;
    try {
      const X = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs"), wb = X.utils.book_new();
      for (const [name, rows] of Object.entries(bangXuat(all, kh, tenCD))) X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), name);
      X.writeFile(wb, `ke-hoach-ngan-hang-${state.sub}${state.lop ? "-" + state.lop : ""}-${new Date().toISOString().slice(0, 10)}.xlsx`);
      call("logEvent", { type: "bank.export", data: { subject: state.sub, format: "ke-hoach", count: all.list.length } }).catch(() => null);
    } catch (er) { toast("Không xuất được: " + er.message, 5000); }
    b.disabled = false;
  };
}

// Ba trang của tệp Excel: câu cần xử lí, soạn thêm theo chủ đề, soạn thêm theo cấu trúc đề.
export function bangXuat(all, kh, tenCD = id => id) {
  const lop = id => (GROUPS.find(g => g.id === id) || GROUPS[0]).short;
  return {
    "Câu cần xử lí": [["Mã câu", "Lớp", "Chủ đề", "Dạng", "Mức đang gắn", "Mức theo kết quả", "Số lượt", "Tỉ lệ đạt", "Độ phân biệt D", "Đề xuất", "Lí do", "Nên làm", "Quyết định của người duyệt"],
      ...all.list.filter(x => !["giu", "chua-du"].includes(x.viec)).map(x => [x.id, lop(x.nhom), tenCD(x.chu_de), DANG[x.dang] || x.dang, MUC_DO[x.muc_do] || "", MUC_DO[x.muc] || "", x.n, x.p, x.D, VIEC[x.viec].label + (x.soBo ? " (sơ bộ)" : ""), x.ly.join(" "), x.lam.join(" "), ""])],
    "Soạn thêm theo chủ đề": [["Chủ đề", "Mức độ", "Cần", "Dùng được", "Soạn thêm"], ...kh.chuDe.flatMap(t => t.o.filter(o => o.thieu).map(o => [t.name, MUC_DO[o.muc_do], o.can, o.dung, o.thieu]))],
    "Soạn thêm theo đề": [["Phần", "Mức độ", "Cần", "Đang có", "Dùng được", "Soạn thêm"], ...kh.de.map(r => [r.label || DANG[r.dang] || r.dang, MUC_DO[r.muc_do] || "Mọi mức", r.can, r.co, r.dung, r.thieu])]
  };
}
