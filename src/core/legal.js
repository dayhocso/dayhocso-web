// Hai trang công khai: Chính sách bảo vệ dữ liệu cá nhân, Điều khoản sử dụng.
// Nội dung ở data/phap-ly/*.md; chỉ hiện liên kết khi máy chủ đặt LEGAL_VERSION (đã được luật sư rà soát).
import { esc } from "./util.js";
export const PAGES = { "/chinh-sach-du-lieu": ["Chính sách bảo vệ dữ liệu cá nhân", "chinh-sach-du-lieu"], "/dieu-khoan": ["Điều khoản sử dụng", "dieu-khoan"] };
export const links = cfg => (cfg && cfg.legal ? `<a href="#/dieu-khoan" target="_blank" rel="noopener">Điều khoản sử dụng</a> và <a href="#/chinh-sach-du-lieu" target="_blank" rel="noopener">Chính sách bảo vệ dữ liệu cá nhân</a>` : "");
const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
export function md(text) {
  const out = []; let list = "", table = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = ""; } if (table) { out.push("</tbody></table></div>"); table = null; } };
  for (const raw of String(text).split("\n")) {
    const l = raw.trim(); let m;
    if (!l) { close(); continue; }
    if ((m = /^(#{1,3})\s+(.*)/.exec(l))) { close(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
    if (l.startsWith("|")) {
      const c = l.replace(/^\||\|$/g, "").split("|").map(x => x.trim());
      if (c.every(x => /^:?-+:?$/.test(x))) continue;
      if (!table) { close(); table = true; out.push(`<div style="overflow-x:auto"><table class="tbl"><thead><tr>${c.map(x => `<th>${inline(x)}</th>`).join("")}</tr></thead><tbody>`); }
      else out.push(`<tr>${c.map(x => `<td>${inline(x)}</td>`).join("")}</tr>`);
      continue;
    }
    if ((m = /^(?:([-*])|\d+\.)\s+(.*)/.exec(l))) { const k = m[1] ? "ul" : "ol"; if (list !== k) { close(); out.push(`<${k}>`); list = k; } out.push(`<li>${inline(m[2])}</li>`); continue; }
    close(); out.push(`<p>${inline(l)}</p>`);
  }
  close(); return out.join("");
}
export async function render(root, path, cfg) {
  const [title, file] = PAGES[path];
  const text = cfg && cfg.legal ? await fetch(`data/phap-ly/${file}.md?v=${encodeURIComponent(cfg.legal)}`).then(r => (r.ok ? r.text() : "")).catch(() => "") : "";
  document.title = title + " – Dạy học số";
  root.innerHTML = `<div style="max-width:820px;margin:0 auto;padding:24px 16px"><p class="small"><a href="#/">← dayhocso.vn</a></p><div class="card">${text ? md(text) : `<h1>${esc(title)}</h1><p>Văn bản đang được hoàn thiện. Cần biết dữ liệu của bạn được dùng thế nào, liên hệ dayhocso.vn@gmail.com.</p>`}</div></div>`;
}
