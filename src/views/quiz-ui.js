import { esc, rich, renderMath } from "../util.js";
import { gradeQuestion } from "../grading.js";

const LETTERS = "ABCD";

// Vẽ các phần của bài làm. review = true thì hiện đáp án, lời giải, tô đúng/sai.
export function renderParts(container, parts, responses, { review = false, numbering = "global" } = {}) {
  let n = 0;
  container.innerHTML = parts.map(part => {
    const head = part.label ? `<h3 class="part-title">${esc(part.label)}</h3>` : "";
    const body = part.items.map(q => {
      n++;
      return renderQuestion(q, numbering === "global" ? n : n, responses[q.id], review);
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
      if (t.dataset.kind === "short") {
        responses[t.dataset.q] = t.value;
        container.dispatchEvent(new CustomEvent("answered"));
      }
    });
  }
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
        <span><b>${LETTERS[i]}.</b> ${rich(o)}</span></label>`;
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
  }
  let verdict = "";
  if (review && g) {
    if (q.dang === "true_false") verdict = `<span class="pill ${g.correct ? "good" : g.fraction > 0 ? "accent" : "bad"}">Đúng ${g.rightItems}/4 ý</span>`;
    else verdict = `<span class="pill ${g.correct ? "good" : "bad"}">${g.correct ? "Đúng" : "Sai"}</span>`;
  }
  return `<div class="q" id="q-${esc(q.id)}">
    <div class="stem"><span class="num">Câu ${num}.</span>${rich(q.de)} ${verdict}</div>
    ${body}
    ${review && q.loi_giai ? `<div class="explain"><b>Lời giải.</b> ${rich(q.loi_giai)}</div>` : ""}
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
