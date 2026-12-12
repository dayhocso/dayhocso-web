// Xuất đề thi và đáp án – hướng dẫn chấm ra tệp Word (.docx) để in, lưu hồ sơ hoặc chỉnh sửa tiếp.
// - Công thức $...$ (LaTeX) đổi sang công thức Word (OMML) nên sửa được trong Word.
// - Mỗi đề gốc là một phần (section) riêng, chân trang "Trang x/y – Mã đề …".
// Hàm thuần (kiểm thử bằng Node: node tools/test-xuat-word.mjs); nén .docx bằng JSZip ở trình duyệt.

// ---------------- tiện ích XML ----------------
const xe = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
const f2 = x => String(Math.round(x * 100) / 100).replace(".", ",");
const pts = x => { const s = f2(x); return s.includes(",") ? s : s + ",0"; };

// ---------------- LaTeX → OMML (công thức Word) ----------------
const SYM = {
  cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", leqslant: "⩽", geqslant: "⩾", ne: "≠", neq: "≠",
  approx: "≈", equiv: "≡", sim: "∼", in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", cup: "∪", cap: "∩",
  emptyset: "∅", varnothing: "∅", infty: "∞", to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔",
  iff: "⇔", implies: "⇒", mapsto: "↦", angle: "∠", widehatangle: "∠", triangle: "△", perp: "⊥", parallel: "∥", circ: "∘", degree: "°",
  mid: "∣", vert: "|", lvert: "|", rvert: "|", Vert: "‖", ldots: "…", cdots: "⋯", dots: "…", prime: "′", forall: "∀", exists: "∃",
  neg: "¬", land: "∧", lor: "∨", wedge: "∧", vee: "∨", partial: "∂", nabla: "∇", sum: "∑", prod: "∏", int: "∫", lim: "lim",
  sin: "sin", cos: "cos", tan: "tan", cot: "cot", log: "log", ln: "ln", exp: "exp", max: "max", min: "min",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι",
  kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ", phi: "φ", varphi: "φ",
  chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  "{": "{", "}": "}", "%": "%", "$": "$", "#": "#", "&": "&", "_": "_", "|": "‖", ",": " ", ";": " ", ":": " ", "!": "", " ": " ",
  quad: " ", qquad: "  ", enspace: " ", thinspace: " ", lbrace: "{", rbrace: "}", langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋",
  backslash: "\\", setminus: "∖", star: "⋆", bullet: "•", hbar: "ℏ", ell: "ℓ", aleph: "ℵ", Re: "ℜ", Im: "ℑ", therefore: "∴", because: "∵",
  uparrow: "↑", downarrow: "↓", longrightarrow: "⟶", nearrow: "↗", searrow: "↘", ast: "∗", oplus: "⊕", otimes: "⊗", square: "□", blacksquare: "■"
};
const FUNC = new Set(["sin", "cos", "tan", "cot", "log", "ln", "exp", "max", "min", "lim"]);
const BB = { N: "ℕ", Z: "ℤ", Q: "ℚ", R: "ℝ", C: "ℂ", P: "ℙ" };
const ACC = { hat: "̂", widehat: "̂", vec: "⃗", overrightarrow: "⃗", bar: "̅", tilde: "̃", widetilde: "̃", dot: "̇", ddot: "̈" };
const TEXT_CMD = new Set(["text", "textrm", "mathrm", "textit", "textbf", "texttt", "mathbf", "mathit", "operatorname", "mbox", "textnormal"]);

const mr = (s, nor = false) => s === "" ? "" : `<m:r>${nor ? "<m:rPr><m:nor/></m:rPr>" : ""}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${xe(s)}</m:t></m:r>`;

// Chuyển một chuỗi LaTeX (không có dấu $) thành nội dung OMML.
export function latexToOmml(src) {
  const s = String(src || "");
  let i = 0;
  const peek = () => s[i];
  const skipWs = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  function readCmd() { // sau dấu "\"
    i++;
    if (i >= s.length) return "\\";
    if (/[A-Za-z]/.test(s[i])) { let n = ""; while (i < s.length && /[A-Za-z]/.test(s[i])) n += s[i++]; return n; }
    return s[i++];
  }
  function readRawGroup() { // nội dung thô trong {…}
    skipWs();
    if (peek() !== "{") { if (peek() === "\\") { const c = readCmd(); return "\\" + c; } return s[i++] || ""; }
    let d = 0, out = ""; i++;
    while (i < s.length) { const c = s[i++]; if (c === "\\") { out += c + (s[i++] || ""); continue; } if (c === "{") d++; if (c === "}") { if (d === 0) break; d--; } out += c; }
    return out;
  }
  const unescText = t => t.replace(/\\([$%#&_{}])/g, "$1").replace(/\\,|\\;|\\ |~/g, " ").replace(/\\[A-Za-z]+/g, m => SYM[m.slice(1)] ?? "");
  // Một nguyên tố: { t: "r", s, nor } (chữ thường) hoặc { t: "x", xml } (cấu trúc).
  function argAtoms() { skipWs(); if (peek() === "{") { i++; const a = seq("}"); return a; } return atom() ? [lastAtom] : []; }
  let lastAtom = null;
  const toXml = atoms => { // gộp các chữ liền nhau cùng kiểu
    let out = "", buf = "", nor = null;
    const flush = () => { if (buf) out += mr(buf, nor); buf = ""; };
    for (const a of atoms) {
      if (a.t === "r") { if (nor !== a.nor) { flush(); nor = a.nor; } buf += a.s; } else { flush(); out += a.xml; }
    }
    flush();
    return out;
  };
  const X = xml => ({ t: "x", xml });
  function atom() {
    skipWs();
    if (i >= s.length) return false;
    const c = s[i];
    if (c === "{") { i++; const a = seq("}"); lastAtom = a.length === 1 ? a[0] : X(toXml(a)); return true; }
    if (c === "\\") {
      const name = readCmd();
      if (["frac", "dfrac", "tfrac", "cfrac"].includes(name)) { const n = toXml(argAtoms()), d = toXml(argAtoms()); lastAtom = X(`<m:f><m:num>${n}</m:num><m:den>${d}</m:den></m:f>`); return true; }
      if (name === "binom") { const n = toXml(argAtoms()), d = toXml(argAtoms()); lastAtom = X(`<m:d><m:e><m:f><m:fPr><m:type m:val="noBar"/></m:fPr><m:num>${n}</m:num><m:den>${d}</m:den></m:f></m:e></m:d>`); return true; }
      if (name === "sqrt") {
        skipWs(); let deg = "";
        if (peek() === "[") { i++; let t = ""; while (i < s.length && s[i] !== "]") t += s[i++]; i++; deg = latexToOmml(t); }
        const e = toXml(argAtoms());
        lastAtom = X(`<m:rad><m:radPr>${deg ? "" : '<m:degHide m:val="1"/>'}</m:radPr><m:deg>${deg}</m:deg><m:e>${e}</m:e></m:rad>`); return true;
      }
      if (name === "overline") { lastAtom = X(`<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e>${toXml(argAtoms())}</m:e></m:bar>`); return true; }
      if (name === "underline") { lastAtom = X(`<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e>${toXml(argAtoms())}</m:e></m:bar>`); return true; }
      if (ACC[name]) { lastAtom = X(`<m:acc><m:accPr><m:chr m:val="${ACC[name]}"/></m:accPr><m:e>${toXml(argAtoms())}</m:e></m:acc>`); return true; }
      if (TEXT_CMD.has(name)) { lastAtom = { t: "r", s: unescText(readRawGroup()), nor: name !== "mathit" }; return true; }
      if (name === "mathbb" || name === "Bbb") { const g = readRawGroup(); lastAtom = { t: "r", s: [...g].map(ch => BB[ch] || ch).join(""), nor: false }; return true; }
      if (name === "mathcal" || name === "mathscr" || name === "boldsymbol" || name === "displaystyle" || name === "textstyle") {
        if (name === "displaystyle" || name === "textstyle") return atom();
        const a = argAtoms(); lastAtom = X(toXml(a)); return true;
      }
      if (name === "left" || name === "right" || name === "big" || name === "Big" || name === "bigl" || name === "bigr" || name === "Bigl" || name === "Bigr") {
        skipWs(); let d = s[i] === "\\" ? (SYM[readCmd()] ?? "") : s[i++];
        if (d === ".") d = "";
        lastAtom = { t: "r", s: d, nor: false }; return true;
      }
      if (name === "begin") { // môi trường (cases, array…): giữ dạng chữ, mỗi dòng cách nhau "; "
        const env = readRawGroup(); const end = s.indexOf("\\end{" + env + "}", i);
        let body = end < 0 ? s.slice(i) : s.slice(i, end); i = end < 0 ? s.length : end + 6 + env.length;
        if (env === "array") body = body.replace(/^\s*\{[^}]*\}/, "");
        const rows = body.split(/\\\\/).map(r => r.split("&").map(c => latexToOmml(c)).join(mr("  "))).filter(Boolean);
        const pre = env === "cases" ? "{" : env === "pmatrix" ? "(" : env === "bmatrix" ? "[" : "";
        const eq = `<m:eqArr>${rows.map(r => `<m:e>${r}</m:e>`).join("")}</m:eqArr>`;
        lastAtom = X(pre ? `<m:d><m:dPr><m:begChr m:val="${pre}"/><m:endChr m:val="${env === "pmatrix" ? ")" : env === "bmatrix" ? "]" : ""}"/></m:dPr><m:e>${eq}</m:e></m:d>` : eq);
        return true;
      }
      if (name === "\\") { lastAtom = { t: "r", s: " ", nor: false }; return true; }
      if (FUNC.has(name)) { lastAtom = { t: "r", s: name, nor: true }; return true; }
      lastAtom = { t: "r", s: SYM[name] ?? name, nor: false };
      return true;
    }
    if (c === "~") { i++; lastAtom = { t: "r", s: " ", nor: false }; return true; }
    i++;
    lastAtom = { t: "r", s: c === "-" ? "−" : c === "'" ? "′" : c, nor: false };
    return true;
  }
  function script() { // nội dung sau ^ hoặc _
    skipWs();
    if (s.startsWith("\\circ", i) && !/[A-Za-z]/.test(s[i + 5] || "")) { i += 5; return { deg: true }; }
    return { xml: toXml(argAtoms()) };
  }
  function seq(stop) {
    const out = [];
    while (i < s.length) {
      skipWs();
      if (i >= s.length) break;
      if (stop && s[i] === stop) { i++; break; }
      if (s[i] === "^" || s[i] === "_") {
        let base = out.pop() || { t: "r", s: "", nor: false };
        // Chỉ số áp cho kí tự cuối của chuỗi chữ.
        let sup = null, sub = null;
        while (s[i] === "^" || s[i] === "_") {
          const k = s[i++]; const sc = script();
          if (sc.deg) { if (k === "^") { out.push(base); base = { t: "r", s: "°", nor: false }; } continue; }
          if (k === "^") sup = sc.xml; else sub = sc.xml;
          skipWs();
        }
        const b = base.t === "r" ? mr(base.s, base.nor) : base.xml;
        if (sup !== null && sub !== null) out.push(X(`<m:sSubSup><m:e>${b}</m:e><m:sub>${sub}</m:sub><m:sup>${sup}</m:sup></m:sSubSup>`));
        else if (sup !== null) out.push(X(`<m:sSup><m:e>${b}</m:e><m:sup>${sup}</m:sup></m:sSup>`));
        else if (sub !== null) out.push(X(`<m:sSub><m:e>${b}</m:e><m:sub>${sub}</m:sub></m:sSub>`));
        else out.push(base);
        continue;
      }
      if (atom()) out.push(lastAtom); else break;
    }
    return out;
  }
  try { return toXml(seq(null)); } catch (e) { return mr(s); }
}

// ---------------- văn bản có công thức → các run của Word ----------------
// Tách $$…$$ và $…$ (bỏ qua \$); giữ <b>, <i>, <u> và xuống dòng.
export function splitMath(text) {
  const t = String(text ?? ""), out = [];
  let i = 0, buf = "";
  while (i < t.length) {
    if (t[i] === "\\" && t[i + 1] === "$") { buf += "$"; i += 2; continue; }
    if (t[i] === "$") {
      const dbl = t[i + 1] === "$", open = dbl ? 2 : 1;
      let j = i + open, found = -1;
      while (j < t.length) { if (t[j] === "\\") { j += 2; continue; } if (t[j] === "$" && (!dbl || t[j + 1] === "$")) { found = j; break; } j++; }
      if (found > 0) { if (buf) out.push({ text: buf }); buf = ""; out.push({ math: t.slice(i + open, found) }); i = found + open; continue; }
    }
    buf += t[i++];
  }
  if (buf) out.push({ text: buf });
  return out;
}

function textRuns(text, st = {}) {
  const parts = String(text).split(/(<\/?[bui]>)/i), out = [];
  const cur = { b: !!st.b, i: !!st.i, u: !!st.u };
  for (const p of parts) {
    const m = /^<(\/?)([bui])>$/i.exec(p);
    if (m) { cur[m[2].toLowerCase()] = !m[1]; continue; }
    if (!p) continue;
    const pr = `${cur.b ? "<w:b/>" : ""}${cur.i ? "<w:i/>" : ""}${cur.u ? '<w:u w:val="single"/>' : ""}${st.color ? `<w:color w:val="${st.color}"/>` : ""}${st.sz ? `<w:sz w:val="${st.sz}"/><w:szCs w:val="${st.sz}"/>` : ""}`;
    p.split("\n").forEach((line, k) => {
      if (k) out.push(`<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:br/></w:r>`);
      if (line) out.push(`<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${xe(line)}</w:t></w:r>`);
    });
  }
  return out.join("");
}

// Run của một đoạn văn có công thức.
export function rich(text, st = {}) {
  return splitMath(text).map(x => x.math !== undefined ? `<m:oMath>${latexToOmml(x.math)}</m:oMath>` : textRuns(x.text, st)).join("");
}

// Độ dài nhìn thấy (ước lượng) để chọn cách xếp phương án A–D.
export function visibleLen(text) {
  return splitMath(text).reduce((a, x) => a + (x.math !== undefined
    ? x.math.replace(/\\(d?frac|left|right|mathbb|text|mathrm)/g, "").replace(/\\[A-Za-z]+/g, "x").replace(/[{}^_\s]/g, "").length
    : x.text.replace(/<\/?[bui]>/g, "").length), 0);
}

// ---------------- khối Word ----------------
const run = (t, st = {}) => textRuns(t, st);
function para(content, o = {}) {
  const pPr = [
    o.style ? `<w:pStyle w:val="${o.style}"/>` : "",
    o.keepNext ? "<w:keepNext/>" : "",
    o.pageBreakBefore ? "<w:pageBreakBefore/>" : "",
    o.tabs ? `<w:tabs>${o.tabs.map(t => `<w:tab w:val="left" w:pos="${t}"/>`).join("")}</w:tabs>` : "",
    `<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 40}" w:line="${o.line ?? 264}" w:lineRule="auto"/>`,
    o.ind ? `<w:ind w:left="${o.ind.left || 0}" w:hanging="${o.ind.hanging || 0}"/>` : "",
    o.align ? `<w:jc w:val="${o.align}"/>` : "",
    o.sectPr || ""
  ].join("");
  return `<w:p><w:pPr>${pPr}</w:pPr>${content}</w:p>`;
}
const B = (t, st = {}) => run(t, { ...st, b: true });

function table(rows, widths, o = {}) {
  const border = o.noBorder ? "nil" : "single";
  const bd = ["top", "left", "bottom", "right", "insideH", "insideV"].map(k => `<w:${k} w:val="${border}" w:sz="4" w:space="0" w:color="000000"/>`).join("");
  const grid = widths.map(w => `<w:gridCol w:w="${w}"/>`).join("");
  const tr = rows.map((r, ri) => `<w:tr>${ri === 0 && o.header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${r.map((c, ci) => {
    const cell = typeof c === "string" ? { xml: c } : c;
    return `<w:tc><w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${cell.span ? `<w:gridSpan w:val="${cell.span}"/>` : ""}${cell.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.shade}"/>` : ""}${cell.box ? `<w:tcBorders>${["top", "left", "bottom", "right"].map(k => `<w:${k} w:val="single" w:sz="8" w:space="0" w:color="000000"/>`).join("")}</w:tcBorders>` : ""}<w:vAlign w:val="${cell.valign || "top"}"/></w:tcPr>${cell.xml || para("")}</w:tc>`;
  }).join("")}</w:tr>`).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${o.center ? '<w:jc w:val="center"/>' : ""}<w:tblBorders>${bd}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${tr}</w:tbl>`;
}

// ---------------- hình ảnh ----------------
// images: Map/obj src → { b64, ext: "png"|"jpeg", w, h } (chuẩn bị sẵn ở trình duyệt; SVG đã đổi sang PNG).
function makeMedia(images) {
  const list = [], bySrc = new Map();
  let n = 0;
  return {
    list,
    xml(src, maxCm = 12) {
      const im = src && (images instanceof Map ? images.get(src) : images && images[src]);
      if (!im) return src ? run("[Hình vẽ]", { i: true }) : "";
      let rec = bySrc.get(src);
      if (!rec) { n++; rec = { id: "rIdImg" + n, name: `media/image${n}.${im.ext === "jpeg" ? "jpeg" : "png"}`, ...im, n }; bySrc.set(src, rec); list.push(rec); }
      const maxW = maxCm * 360000, k = 9525;
      let cx = (im.w || 300) * k, cy = (im.h || 200) * k;
      if (cx > maxW) { cy = Math.round(cy * maxW / cx); cx = maxW; }
      const pid = 1000 + list.length * 10 + Math.floor(Math.random() * 9);
      return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${pid}" name="Hinh ${rec.n}"/>`
        + `<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>`
        + `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`
        + `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${pid}" name="image${rec.n}"/><pic:cNvPicPr/></pic:nvPicPr>`
        + `<pic:blipFill><a:blip r:embed="${rec.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
        + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    }
  };
}

// ---------------- nội dung đề ----------------
const L = "ABCD";
const W = 9638; // chiều rộng vùng chữ (twip) với lề 2 cm trên khổ A4
const DANG_NOTE = {
  mcq: n => `Thí sinh trả lời từ câu 1 đến câu ${n}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.`,
  true_false: n => `Thí sinh trả lời từ câu 1 đến câu ${n}. Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai.`,
  short_answer: n => `Thí sinh trả lời từ câu 1 đến câu ${n}.`,
  essay: n => `Thí sinh trình bày bài làm các câu từ câu 1 đến câu ${n}.`
};
const DEFAULT_LABEL = { mcq: "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn", true_false: "PHẦN II. Câu trắc nghiệm Đúng/Sai", short_answer: "PHẦN III. Câu trắc nghiệm trả lời ngắn", essay: "PHẦN IV. Tự luận" };

export function partPoints(p) {
  const n = (p.items || []).length;
  if (p.dang === "mcq" || p.dang === "short_answer") return n * (Number(p.points) || 0);
  if (p.dang === "true_false") return n * (Number(p.pointsPerQuestion) || 1);
  if (p.dang === "essay") return (p.items || []).reduce((a, q) => a + (Number(q.diem) || Number(p.points) || 1), 0);
  return 0;
}

function headerBlock(info, maDe, title) {
  const isKey = maDe === null;
  const left = [para(run(info.line1 || ""), { align: "center", after: 0 }), para(B(info.line2 || ""), { align: "center", after: 0 }),
    para(B(info.official && !isKey ? "ĐỀ CHÍNH THỨC" : ""), { align: "center", before: 120, after: 0 })].join("");
  const right = [para(B((title || info.title || "").toUpperCase()), { align: "center", after: 0 }),
    info.subject ? para(B("Môn: " + info.subject), { align: "center", after: 0 }) : "",
    info.minutes && !isKey ? para(run(`Thời gian làm bài: ${info.minutes} phút, không kể thời gian phát đề`, { i: true }), { align: "center", after: 0 }) : ""].join("");
  const head = table([[{ xml: left }, { xml: right }]], [4300, W - 4300], { noBorder: true });
  if (isKey) return head + para("", { after: 0 });
  const who = table([[{ xml: para(run("Họ, tên thí sinh: ………………………………………………………") , { after: 60 }) + para(run("Số báo danh: …………………………………………………………")) },
    { xml: para(B(`Mã đề thi ${maDe}`), { align: "center", after: 0 }), box: true, valign: "center" }]], [W - 2200, 2200], { noBorder: true });
  return head + para("", { after: 0 }) + who + para("", { after: 0 });
}

function optionsBlock(q, media) {
  const opts = (q.lua_chon || []).map((o, k) => ({ k, o, img: (q.hinh_pa || [])[k] }));
  const hasImg = opts.some(x => x.img);
  if (hasImg) { // phương án có hình: bảng 2 cột không viền, mỗi ô "A. …" và hình bên dưới
    const rows = [];
    for (let r = 0; r < opts.length; r += 2) rows.push([0, 1].map(j => { const x = opts[r + j];
      return { xml: x ? para(B(L[x.k] + ". ") + rich(x.o), { after: 20, keepNext: true }) + (x.img ? para(media.xml(x.img, 7), { after: 60 }) : "") : para("") }; }));
    return table(rows, [Math.floor(W / 2), W - Math.floor(W / 2)], { noBorder: true });
  }
  const len = Math.max(...opts.map(x => visibleLen(x.o)), 0);
  const per = hasImg ? 1 : len <= 18 ? 4 : len <= 40 ? 2 : 1;
  const step = Math.floor((W - 284) / per);
  const tabs = Array.from({ length: per }, (_, j) => 284 + j * step);
  const out = [];
  for (let r = 0; r < opts.length; r += per) {
    const cells = opts.slice(r, r + per).map(x => `<w:r><w:tab/></w:r>${B(L[x.k] + ". ")}${rich(x.o)}${x.img ? media.xml(x.img, 6) : ""}`).join("");
    out.push(para(cells, { tabs, after: 20 }));
  }
  return out.join("");
}

function questionXml(q, num, dang, media) {
  const mark = dang === "essay" ? ` (${pts1(q)} điểm)` : "";
  let x = para(B(`Câu ${num}.${mark} `) + rich(q.de || ""), { keepNext: true, after: 20 });
  if (q.hinh) x += para(media.xml(q.hinh), { align: "center", keepNext: true });
  if (dang === "mcq") x += optionsBlock(q, media);
  if (dang === "true_false") x += (q.y || []).map((y, k) => para(B("abcd"[k] + ") ") + rich(y.nd), { ind: { left: 567, hanging: 283 }, after: 20 })).join("");
  return x;
}
const pts1 = q => pts(Number(q.diem) || 1);

// Một đề gốc → phần thân văn bản (chưa có sectPr).
function paperBody(parts, info, maDe, media) {
  let x = headerBlock(info, maDe);
  for (const p of parts) {
    const items = p.items || [];
    if (!items.length) continue;
    const total = partPoints(p);
    const label = p.label || DEFAULT_LABEL[p.dang] || "";
    x += para(B(label) + (total ? run(` (${pts(total)} điểm)`, { b: true }) : ""), { before: 120, keepNext: true });
    if (DANG_NOTE[p.dang]) x += para(run(DANG_NOTE[p.dang](items.length), { i: true }), { keepNext: true });
    let lastPassage = "";
    items.forEach((q, k) => {
      if (q.doan_van && q.doan_van !== lastPassage) {
        let end = k; while (end + 1 < items.length && items[end + 1].doan_van === q.doan_van) end++;
        x += para(B(end > k ? `Đọc đoạn văn sau và trả lời các câu hỏi từ câu ${k + 1} đến câu ${end + 1}.` : `Đọc đoạn văn sau và trả lời câu ${k + 1}.`), { keepNext: true, before: 60 });
        x += String(q.doan_van).split(/\n+/).map(l => para(rich(l), { ind: { left: 284 }, align: "both" })).join("");
        lastPassage = q.doan_van;
      }
      x += questionXml(q, k + 1, p.dang, media);
    });
  }
  x += para(B("------ HẾT ------"), { align: "center", before: 200 });
  x += para(run("Thí sinh không được sử dụng tài liệu. Cán bộ coi thi không giải thích gì thêm.", { i: true }), { align: "center" });
  return x;
}

// ---------------- đáp án – hướng dẫn chấm ----------------
function tfRule(p) {
  const k = Number(p.pointsPerQuestion) || 1;
  const s = [0.1, 0.25, 0.5, 1].map(x => pts(x * k));
  return `Điểm tối đa của 01 câu hỏi là ${pts(k)} điểm. Thí sinh chỉ lựa chọn chính xác 01 ý trong 01 câu hỏi được ${s[0]} điểm; 02 ý được ${s[1]} điểm; 03 ý được ${s[2]} điểm; cả 04 ý được ${s[3]} điểm.`;
}
const solLines = t => String(t || "").split("\n").filter(l => l.trim());

function keyBody(parts, info, maDe, media, opts = {}) {
  let x = headerBlock(info, null, "ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM");
  x += para(B(`${info.title ? info.title + " – " : ""}Mã đề ${maDe}`), { align: "center", before: 60, after: 120 });
  for (const p of parts) {
    const items = p.items || [];
    if (!items.length) continue;
    const total = partPoints(p);
    x += para(B(p.label || DEFAULT_LABEL[p.dang] || "") + (total ? run(` (${pts(total)} điểm)`, { b: true }) : ""), { before: 160, keepNext: true });
    const cellP = (t, o = {}) => para(o.b ? B(t) : run(t), { align: "center", after: 0, ...o });
    if (p.dang === "mcq" || (p.dang === "short_answer" && !opts.solutions)) {
      const ans = q => p.dang === "mcq" ? (L[Number(q.dap_an)] || "") : [].concat(q.dap_an ?? "").join("; ").replace(/\./g, ",");
      const per = p.dang === "mcq" ? 10 : 6, cw = Math.floor((W - 1100) / per);
      const rows = [];
      for (let r = 0; r < items.length; r += per) {
        const chunk = items.slice(r, r + per);
        rows.push([{ xml: cellP("Câu", { b: true }), shade: "EDEDED" }, ...Array.from({ length: per }, (_, j) => ({ xml: cellP(chunk[j] ? String(r + j + 1) : "", { b: true }), shade: "EDEDED" }))]);
        rows.push([{ xml: cellP("Đáp án", { b: true }) }, ...Array.from({ length: per }, (_, j) => ({ xml: chunk[j] ? para(rich(ans(chunk[j])), { align: "center", after: 0 }) : cellP("") }))]);
      }
      x += table(rows, [1100, ...Array(per).fill(cw)]);
      x += para(run(p.dang === "mcq" ? `Mỗi câu trả lời đúng được ${pts(Number(p.points) || 0)} điểm.` : `Mỗi câu trả lời đúng được ${pts(Number(p.points) || 0)} điểm.`, { i: true }), { before: 60 });
    }
    if (p.dang === "true_false") {
      const head = [{ xml: cellP("Câu", { b: true }), shade: "EDEDED" }, ...["a)", "b)", "c)", "d)"].map(t => ({ xml: cellP(t, { b: true }), shade: "EDEDED" }))];
      const rows = items.map((q, k) => [{ xml: cellP(String(k + 1), { b: true }) }, ...[0, 1, 2, 3].map(j => ({ xml: cellP(((q.y || [])[j] || {}).dung ? "Đúng" : (q.y || [])[j] ? "Sai" : "") }))]);
      const cw = Math.floor((W - 1100) / 4);
      x += table([head, ...rows], [1100, cw, cw, cw, cw], { header: true });
      x += para(run(tfRule(p), { i: true }), { before: 60, align: "both" });
    }
    if (p.dang === "short_answer" && opts.solutions) {
      const rows = [[{ xml: cellP("Câu", { b: true }), shade: "EDEDED" }, { xml: cellP("Đáp án", { b: true }), shade: "EDEDED" }, { xml: cellP("Lời giải", { b: true }), shade: "EDEDED" }],
        ...items.map((q, k) => [{ xml: cellP(String(k + 1), { b: true }) }, { xml: para(rich([].concat(q.dap_an ?? "").join("; ").replace(/\./g, ",")), { align: "center", after: 0 }) },
          { xml: (solLines(q.loi_giai).map(l => para(rich(l), { after: 0 })).join("") || para("")) + (q.hinh_lg ? para(media.xml(q.hinh_lg, 8)) : "") }])];
      x += table(rows, [900, 1700, W - 2600], { header: true });
      x += para(run(`Mỗi câu trả lời đúng được ${pts(Number(p.points) || 0)} điểm.`, { i: true }), { before: 60 });
    }
    if (p.dang === "essay") {
      const rows = [[{ xml: cellP("Câu", { b: true }), shade: "EDEDED" }, { xml: cellP("Nội dung – hướng dẫn chấm", { b: true }), shade: "EDEDED" }, { xml: cellP("Điểm", { b: true }), shade: "EDEDED" }],
        ...items.map((q, k) => {
          const lines = solLines(q.loi_giai);
          const body = lines.map(l => para(rich(l.replace(/\s*\((\d+(?:[,.]\d+)?)\s*điểm\)\.?\s*$/, "")), { after: 20, align: "both" })).join("") || para(run("(Giáo viên bổ sung hướng dẫn chấm)", { i: true }));
          const marks = lines.map(l => { const m = /\((\d+(?:[,.]\d+)?)\s*điểm\)\.?\s*$/.exec(l); return para(run(m ? m[1].replace(".", ",") : ""), { align: "center", after: 20 }); }).join("");
          const anyMark = lines.some(l => /\(\d+(?:[,.]\d+)?\s*điểm\)\.?\s*$/.test(l));
          return [{ xml: cellP(`${k + 1}\n(${pts1(q)} đ)`, { b: true }) }, { xml: body + (q.hinh_lg ? para(media.xml(q.hinh_lg, 8)) : "") }, { xml: anyMark ? marks : cellP(pts1(q)) }];
        })];
      x += table(rows, [1100, W - 2100, 1000], { header: true });
    }
    if (opts.solutions && (p.dang === "mcq" || p.dang === "true_false")) {
      const withSol = items.map((q, k) => [k, q]).filter(([, q]) => q.loi_giai || q.hinh_lg);
      if (withSol.length) {
        x += para(B("Lời giải tham khảo"), { before: 80, keepNext: true });
        x += withSol.map(([k, q]) => para(B(`Câu ${k + 1}. `) + rich(solLines(q.loi_giai).join("\n")), { after: 20, align: "both" }) + (q.hinh_lg ? para(media.xml(q.hinh_lg, 8)) : "")).join("");
      }
    }
  }
  return x;
}

// ---------------- đóng gói ----------------
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;

function footerXml(label) {
  const sz = `<w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>`;
  const fld = code => `<w:r>${sz}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${sz}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${sz}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${sz}<w:t>1</w:t></w:r><w:r>${sz}<w:fldChar w:fldCharType="end"/></w:r>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>`
    + `<w:r>${sz}<w:t xml:space="preserve">Trang </w:t></w:r>${fld("PAGE")}<w:r>${sz}<w:t>/</w:t></w:r>${fld("SECTIONPAGES")}`
    + (label ? `<w:r>${sz}<w:t xml:space="preserve"> – ${xe(label)}</w:t></w:r>` : "") + `</w:p></w:ftr>`;
}

const sect = (footerId, last) => `<w:sectPr><w:footerReference w:type="default" r:id="${footerId}"/><w:pgSz w:w="11906" w:h="16838"/>`
  + `<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/><w:pgNumType w:start="1"/>${last ? "" : '<w:type w:val="nextPage"/>'}</w:sectPr>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">`
  + `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault>`
  + `<w:pPrDefault><w:pPr><w:spacing w:after="40" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  + `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`
  + `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;

// exam: { name, subjectName, durationMin }, papers: [[part…]…] (đề gốc), info: { line1, line2, official, codes? }.
// kind: "de" (đề thi) | "dapan" (đáp án – hướng dẫn chấm). opts.variants: chỉ số đề gốc cần xuất (mặc định tất cả). opts.solutions: kèm lời giải.
// Trả về danh sách tệp { name, data, base64? } để nén thành .docx.
export function buildDocx(exam, papers, info = {}, kind = "de", images = null, opts = {}) {
  const media = makeMedia(images);
  const idx = (opts.variants && opts.variants.length ? opts.variants : papers.map((_, i) => i)).filter(i => papers[i]);
  const inf = { title: exam.name || "", subject: exam.subjectName || exam.subject || "", minutes: exam.durationMin, ...info };
  const code = i => String((info.codes && info.codes[i]) || 101 + i);
  const footers = [];
  const body = idx.map((v, n) => {
    const fid = "rIdFtr" + (n + 1);
    footers.push({ id: fid, name: `footer${n + 1}.xml`, xml: footerXml(`Mã đề ${code(v)}`) });
    const content = kind === "dapan" ? keyBody(papers[v], inf, code(v), media, opts) : paperBody(papers[v], inf, code(v), media);
    // Phần giữa: sectPr nằm trong đoạn cuối của phần; phần cuối: sectPr ở cấp <w:body>.
    return content + (n === idx.length - 1 ? sect(fid, true) : para("", { sectPr: sect(fid, false) }));
  }).join("");
  const bodyXml = body;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${bodyXml}</w:body></w:document>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
    + footers.map(f => `<Relationship Id="${f.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="${f.name}"/>`).join("")
    + media.list.map(m => `<Relationship Id="${m.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.name}"/>`).join("")
    + `</Relationships>`;
  const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + `<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>`
    + `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>`
    + `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>`
    + footers.map(f => `<Override PartName="/word/${f.name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>`).join("")
    + `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`
    + `<dc:title>${xe((kind === "dapan" ? "Đáp án – " : "") + (exam.name || "Đề thi"))}</dc:title><dc:creator>dayhocso.vn</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`;
  return [
    { name: "[Content_Types].xml", data: ct },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
    { name: "docProps/core.xml", data: core },
    { name: "word/document.xml", data: doc },
    { name: "word/styles.xml", data: STYLES },
    { name: "word/_rels/document.xml.rels", data: rels },
    ...footers.map(f => ({ name: "word/" + f.name, data: f.xml })),
    ...media.list.map(m => ({ name: "word/" + m.name, data: m.b64, base64: true }))
  ];
}

// Các nguồn hình cần chuẩn bị trước khi dựng tệp.
export function imageSources(papers) {
  const set = new Set();
  for (const parts of papers) for (const p of parts) for (const q of p.items || []) {
    [q.hinh, q.hinh_lg, ...(q.hinh_pa || [])].forEach(s => { if (typeof s === "string" && s.startsWith("data:image/")) set.add(s); });
  }
  return [...set];
}
