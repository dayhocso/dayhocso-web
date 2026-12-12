import { esc, rich, renderMath, fig } from "../core/util.js";
import { gradeQuestion } from "./grading.js";

const LETTERS = "ABCD";

// Vẽ các phần của bài làm. review = true thì hiện đáp án, lời giải, tô đúng/sai.
export function renderParts(container, parts, responses, { review = false, numbering = "global" } = {}) {
  let n = 0;
  container.innerHTML = parts.map(part => {
    const head = part.label ? `<h3 class="part-title">${esc(part.label)}</h3>` : "";
    const body = part.items.map((q, idx) => {
      n++;
      let pre = "";
      // Câu đầu của một nhóm có đoạn văn chung: in đoạn văn, đánh số chỗ trống theo số câu trong đề.
      if (q.doan_van && (idx === 0 || part.items[idx - 1].nhom !== q.nhom)) {
        const nums = {};
        for (let j = idx, k = n; j < part.items.length && part.items[j].nhom === q.nhom; j++, k++) nums[part.items[j].so] = k;
        pre = renderPassage(q, nums);
      }
      return pre + renderQuestion(q, n, responses[q.id], review);
    }).join("");
    return head + body;
  }).join("");
  renderMath(container);
  if (!review) {
    container.addEventListener("change", e => {
      const t = e.target;
      const qid = t.dataset.q;
      if (!qid) return;
      if (t.dataset.kind === "mcq") responses[qid] = Number(t.value);
      if (t.dataset.kind === "tf") {
        const arr = Array.isArray(responses[qid]) ? responses[qid] : [null, null, null, null];
        arr[Number(t.dataset.i)] = t.value === "1";
        responses[qid] = arr;
      }
      container.dispatchEvent(new CustomEvent("answered"));
    });
    container.addEventListener("input", e => {
      const t = e.target;
      if (t.dataset.kind === "short" || t.dataset.kind === "essay") {
        responses[t.dataset.q] = t.value;
        container.dispatchEvent(new CustomEvent("answered"));
      }
    });
  }
}

function renderPassage(q, nums) {
  const text = rich(q.doan_van).replace(/\{(\d+)\}/g, (m, d) => nums[d] ? `<b class="blank">(${nums[d]})</b>&nbsp;________` : "________");
  return `<div class="passage">${q.huong_dan ? `<p class="small muted" style="margin:0 0 8px"><i>${esc(q.huong_dan)}</i></p>` : ""}<div>${text}</div></div>`;
}

function renderQuestion(q, num, resp, review) {
  const g = review ? gradeQuestion(q, resp) : null;
  let body = "";
  if (q.dang === "mcq") {
    body = `<div class="opts">${q.lua_chon.map((o, i) => {
      let cls = "";
      if (review) {
        if (i === Number(q.dap_an)) cls = "correct";
        else if (resp === i) cls = "wrong";
      }
      return `<label class="opt ${cls}"><input type="radio" name="${q.id}" value="${i}" data-q="${q.id}" data-kind="mcq" ${resp === i ? "checked" : ""} ${review ? "disabled" : ""}>
        <span><b>${LETTERS[i]}.</b> ${rich(o)}${fig((q.hinh_pa || [])[i], "opt-fig")}</span></label>`;
    }).join("")}</div>`;
  } else if (q.dang === "true_false") {
    const r = Array.isArray(resp) ? resp : [];
    body = `<table class="tf"><thead><tr><th>Mệnh đề</th><th class="c">Đúng</th><th class="c">Sai</th></tr></thead><tbody>
      ${q.y.map((it, i) => {
        let cls = "";
        if (review) cls = r[i] === undefined || r[i] === null ? "" : (Boolean(r[i]) === Boolean(it.dung) ? "correct" : "wrong");
        return `<tr class="${cls}"><td><b>${"abcd"[i]})</b> ${rich(it.nd)}${review ? ` <span class="pill ${it.dung ? "good" : "bad"}">${it.dung ? "Đúng" : "Sai"}</span>` : ""}</td>
          <td class="c"><input type="radio" name="${q.id}_${i}" value="1" data-q="${q.id}" data-kind="tf" data-i="${i}" ${r[i] === true ? "checked" : ""} ${review ? "disabled" : ""} aria-label="Đúng"></td>
          <td class="c"><input type="radio" name="${q.id}_${i}" value="0" data-q="${q.id}" data-kind="tf" data-i="${i}" ${r[i] === false ? "checked" : ""} ${review ? "disabled" : ""} aria-label="Sai"></td></tr>`;
      }).join("")}</tbody></table>`;
  } else if (q.dang === "short_answer") {
    body = `<div class="short"><label class="small muted">Đáp số</label>
      <input data-q="${q.id}" data-kind="short" value="${esc(resp ?? "")}" ${review ? "disabled" : ""} inputmode="decimal" autocomplete="off" placeholder="Nhập đáp số">
      ${review ? `<div class="small" style="margin-top:6px">Đáp án: <b>${esc([].concat(q.dap_an).join(" hoặc ").replace(/\./g, ","))}</b></div>` : ""}</div>`;
  } else if (q.dang === "essay") {
    // Tự luận làm trên máy: học sinh gõ bài làm; khi xem lại hiện bài làm, hướng dẫn chấm (nếu được xem) và điểm.
    const mx = Number(q.diem) || 1;
    body = `<div class="essay-ans"><label class="small muted">Bài làm (${String(mx).replace(".", ",")} điểm). Viết công thức có thể gõ dạng thường, ví dụ x^2, sqrt(3).</label>
      <textarea data-q="${q.id}" data-kind="essay" rows="8" ${review ? "disabled" : ""} placeholder="Trình bày bài làm">${esc(resp ?? "")}</textarea></div>`;
  }
  if (q.dang === "essay" && review) {
    body = `<div class="essay-ans"><div class="small muted">Bài làm:</div><div class="passage" style="white-space:pre-wrap">${esc(resp ?? "") || '<span class="muted">(Bỏ trống)</span>'}</div></div>`;
  }
  let verdict = "";
  if (review && g) {
    if (q.dang === "essay") verdict = q.earned != null ? `<span class="pill accent">${String(q.earned).replace(".", ",")}/${String(Number(q.diem) || 1).replace(".", ",")} điểm</span>` : `<span class="pill grey">Chờ chấm</span>`;
    else if (q.dang === "true_false") verdict = `<span class="pill ${g.correct ? "good" : g.fraction > 0 ? "accent" : "bad"}">Đúng ${g.rightItems}/4 ý</span>`;
    else verdict = `<span class="pill ${g.correct ? "good" : "bad"}">${g.correct ? "Đúng" : "Sai"}</span>`;
  }
  return `<div class="q" id="q-${esc(q.id)}">
    <div class="stem"><span class="num">Câu ${num}.</span>${q.de ? rich(q.de) : q.nhom ? `<span class="muted">Chọn phương án điền vào chỗ trống (${num}).</span>` : ""} ${verdict}</div>
    ${fig(q.hinh)}
    ${body}
    ${review && q.loi_giai ? `<div class="explain"><b>${q.dang === "essay" ? "Hướng dẫn chấm." : "Lời giải."}</b> ${rich(q.loi_giai)}${fig(q.hinh_lg)}</div>` : ""}
  </div>`;
}

export function countAnswered(parts, responses) {
  let done = 0, total = 0;
  for (const p of parts) for (const q of p.items) {
    total++;
    const r = responses[q.id];
    if (q.dang === "true_false") { if (Array.isArray(r) && r.every(x => x !== null && x !== undefined)) done++; }
    else if (r !== undefined && r !== null && r !== "") done++;
  }
  return { done, total };
}
