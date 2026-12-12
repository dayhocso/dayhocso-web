// Biểu đồ mạng nhện (radar) bằng SVG, không cần thư viện.
// radarSVG({ axes: ["Chủ đề A", …], series: [{ name, values: [0..1, …], color, fill }] })
// Cần ít nhất 3 trục; giá trị null được vẽ là 0 và ghi "–" ở nhãn.
import { esc } from "./util.js";

export const RADAR_COLORS = ["#980017", "#FF7F24", "#23777B", "#5B4BB7"];

function wrap(s, max = 17) {
  const words = String(s).split(/\s+/), lines = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].slice(0, max - 1) + "…"; }
  return lines;
}

export function radarSVG({ axes, series, size = 580, rings = 5, showValues = true, font = 11.5 }) {
  const n = axes.length;
  if (n < 3) return "";
  const W = size, H = size * 0.74, cx = W / 2, cy = H / 2 + 4, m = font / 11.5, R = Math.min(W / 2 - 130 * m, H / 2 - 52 * m);
  const ang = i => -Math.PI / 2 + (2 * Math.PI * i) / n;
  const pt = (i, r) => [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
  const poly = vals => vals.map((v, i) => pt(i, R * Math.max(0, Math.min(1, v || 0))).map(x => x.toFixed(1)).join(",")).join(" ");
  let g = "";
  for (let k = 1; k <= rings; k++) {
    const r = (R * k) / rings;
    g += `<polygon points="${axes.map((_, i) => pt(i, r).map(x => x.toFixed(1)).join(",")).join(" ")}" fill="${k % 2 ? "#FAF7F7" : "#fff"}" stroke="#E7E2E2" stroke-width="1"/>`;
  }
  // Mốc 60% (ngưỡng gợi ý học lại).
  g += `<polygon points="${axes.map((_, i) => pt(i, R * 0.6).map(x => x.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="#B54D00" stroke-dasharray="4 4" stroke-width="1" opacity=".55"/>`;
  axes.forEach((_, i) => { const [x, y] = pt(i, R); g += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#E7E2E2"/>`; });
  for (let k = 1; k <= rings; k++) {
    const r = (R * k) / rings;
    g += `<text x="${cx + 3}" y="${(cy - r + 11).toFixed(1)}" font-size="${(9 * m).toFixed(1)}" fill="#8A9094">${Math.round((100 * k) / rings)}%</text>`;
  }
  series.forEach((s, si) => {
    const c = s.color || RADAR_COLORS[si % RADAR_COLORS.length];
    g += `<polygon points="${poly(s.values)}" fill="${c}" fill-opacity="${s.fill ?? (si ? 0.12 : 0.22)}" stroke="${c}" stroke-width="2" ${s.dashed ? 'stroke-dasharray="6 4"' : ""}><title>${esc(s.name || "")}</title></polygon>`;
    s.values.forEach((v, i) => {
      const [x, y] = pt(i, R * Math.max(0, Math.min(1, v || 0)));
      g += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(3.5 * m).toFixed(1)}" fill="${c}"><title>${esc(axes[i])}: ${v == null ? "chưa có dữ liệu" : Math.round(v * 100) + "%"}${s.name ? " (" + esc(s.name) + ")" : ""}</title></circle>`;
    });
  });
  axes.forEach((a, i) => {
    const [x, y] = pt(i, R + 16 * m);
    const cos = Math.cos(ang(i));
    const anchor = Math.abs(cos) < 0.25 ? "middle" : cos > 0 ? "start" : "end";
    const lines = wrap(a, 17), lh = Math.round(13 * m);
    const v = showValues && series[0] ? series[0].values[i] : undefined;
    const dy = Math.sin(ang(i)) < -0.5 ? -(lines.length - 1) * lh - (v !== undefined ? lh : 0) : Math.sin(ang(i)) > 0.5 ? 6 * m : -((lines.length - 1) * lh / 2);
    g += `<text x="${x.toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" font-size="${font}" fill="#1F2428"><title>${esc(a)}</title>${lines.map((l, k) => `<tspan x="${x.toFixed(1)}" dy="${k ? lh : 0}">${esc(l)}</tspan>`).join("")}${v !== undefined ? `<tspan x="${x.toFixed(1)}" dy="${lh}" font-weight="700" fill="${v != null && v < 0.6 ? "#B54D00" : "#23777B"}">${v == null ? "–" : Math.round(v * 100) + "%"}</tspan>` : ""}</text>`;
  });
  const legend = series.length > 1 ? `<div class="radar-legend">${series.map((s, si) => `<span><i style="background:${s.color || RADAR_COLORS[si % RADAR_COLORS.length]}"></i>${esc(s.name)}</span>`).join("")}
    <span><i style="background:none;border:1px dashed #B54D00"></i>Mốc 60%</span></div>` : "";
  return `<svg class="radar" viewBox="0 0 ${W} ${H.toFixed(0)}" role="img" aria-label="Biểu đồ mạng nhện ${esc(series.map(s => s.name).join(", "))}">${g}</svg>${legend}`;
}
