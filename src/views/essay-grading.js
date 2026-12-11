import { db, collection, query, where, getDocs, doc, updateDoc, serverTimestamp } from "../firebase.js";
import { getQuestions } from "../data.js";
import { esc, rich, fmtDate, toast, round2 } from "../util.js";

// Giáo viên chấm bài Ngữ văn theo hướng dẫn chấm của từng câu.
export async function render(el, ctx) {
  el.innerHTML = `<div class="page-head"><div><div class="crumbs">Kiểm tra – Đánh giá › <a href="#/thi">Thi thử / Tự đánh giá</a></div><h1>Chấm bài Ngữ văn</h1>
    <p class="muted">Bài thi thử tự luận đang chờ chấm.</p></div></div><div id="body"><div class="card muted">Đang tải…</div></div>`;
  const [snap, bank] = await Promise.all([
    getDocs(query(collection(db, "attempts"), where("schoolId", "==", ctx.profile.schoolId || "-"), where("subject", "==", "van"), where("pending", "==", true))),
    getQuestions("van")
  ]);
  let list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (ctx.profile.role === "teacher" && ctx.profile.className) list = list.filter(a => a.className === ctx.profile.className);
  const body = el.querySelector("#body");
  if (!list.length) { body.innerHTML = `<div class="card muted">Không có bài nào đang chờ chấm.</div>`; return; }
  body.innerHTML = `<div class="card"><div class="table-wrap"><table><thead><tr><th>Học sinh</th><th>Lớp</th><th>Nộp lúc</th><th></th></tr></thead><tbody>
    ${list.map(a => `<tr><td>${esc(a.name)}</td><td>${esc(a.className)}</td><td class="small">${fmtDate(a.submittedAt)}</td>
      <td><button class="btn small accent" data-id="${a.id}">Chấm bài</button></td></tr>`).join("")}</tbody></table></div></div>`;
  body.querySelectorAll("button[data-id]").forEach(b => b.onclick = () => grade(el, ctx, list.find(a => a.id === b.dataset.id), bank));
}

function grade(el, ctx, a, bank) {
  const de = bank.find(x => x.id === a.essaySetId);
  const ans = JSON.parse(a.responses || "{}");
  const body = el.querySelector("#body");
  body.innerHTML = `
    <div class="card" style="margin-bottom:14px"><b>${esc(a.name)}</b> · ${esc(a.className)} · nộp ${fmtDate(a.submittedAt)}
      <details style="margin-top:8px"><summary>Xem đoạn trích</summary><div style="margin-top:8px;font-style:italic">${rich(de.doan_trich)}</div></details></div>
    ${de.cau.map((c, i) => `<div class="q">
      <div class="stem"><span class="num">${i < 5 ? "Câu " + (i + 1) : "Viết " + (i - 4)}</span>${rich(c.hoi)}</div>
      <div style="white-space:pre-wrap;background:#F8FAFA;border-radius:10px;padding:10px;margin-bottom:10px">${esc(ans[c.id] || "(để trống)")}</div>
      <div class="explain"><b>Hướng dẫn chấm.</b> ${rich(c.huong_dan)}</div>
      <div class="row" style="margin-top:10px"><label style="margin:0">Điểm (tối đa ${c.diem}):</label>
        <input type="number" min="0" max="${c.diem}" step="0.25" data-c="${c.id}" style="width:110px" required></div></div>`).join("")}
    <div class="card"><label>Nhận xét chung</label><textarea id="cmt" rows="3"></textarea>
      <div class="row" style="margin-top:12px;justify-content:space-between"><b id="total">Tổng: 0 / 10</b>
      <div class="row"><a class="btn ghost" href="#/cham-van">Quay lại</a><button class="btn accent" id="save">Lưu điểm</button></div></div></div>`;
  const inputs = [...body.querySelectorAll("input[data-c]")];
  const sum = () => round2(inputs.reduce((s, i) => s + (Number(i.value) || 0), 0));
  inputs.forEach(i => i.oninput = () => { body.querySelector("#total").textContent = `Tổng: ${sum()} / 10`; });
  body.querySelector("#save").onclick = async () => {
    for (const i of inputs) {
      const c = de.cau.find(x => x.id === i.dataset.c);
      const v = Number(i.value);
      if (i.value === "" || v < 0 || v > c.diem) { i.focus(); toast(`Điểm câu chưa hợp lệ (0 – ${c.diem}).`); return; }
    }
    const detail = de.cau.map(c => ({ id: c.id, chu_de: c.phan === "viet" ? "nghi-luan" : "doc-hieu", dang: "essay",
      earned: Number(inputs.find(i => i.dataset.c === c.id).value), max: c.diem }));
    const total = sum();
    await updateDoc(doc(db, "attempts", a.id), {
      detail, earned: total, score10: total, pending: false,
      comment: body.querySelector("#cmt").value.trim(),
      gradedBy: ctx.profile.name, gradedAt: serverTimestamp()
    });
    toast(`Đã lưu điểm ${total} cho ${a.name}.`);
    location.hash = "#/cham-van";
    if (location.hash === "#/cham-van") render(el, ctx);
  };
}
