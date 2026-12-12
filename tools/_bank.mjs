// Nạp mô-đun của web để dùng lại trong Node (data.js cần window và fetch).
import { readFileSync, existsSync } from "node:fs";
globalThis.window = globalThis.window || {};
window.DAYHOCSO_DATA_BASE = new URL("../data/", import.meta.url).href;
// Ngân hàng câu hỏi không còn nằm trong kho công khai: đặt bản sao ở bank-private/ (không đưa lên GitHub)
// hoặc chỉ đường dẫn bằng BANK_DIR. Tải bản sao: Quản trị → Ngân hàng câu hỏi → Tải ngân hàng (JSON).
const BANK_DIR = process.env.BANK_DIR ? new URL("file://" + process.env.BANK_DIR.replace(/\/?$/, "/")) : new URL("../bank-private/", import.meta.url);
globalThis.fetch = async url => {
  let u = new URL(url);
  const m = u.pathname.match(/\/questions\/([\w-]+\.json)$/);
  if (m && existsSync(new URL(m[1], BANK_DIR))) u = new URL(m[1], BANK_DIR);
  if (!existsSync(u)) return { ok: false, status: 404, json: async () => [] };
  return { ok: true, json: async () => JSON.parse(readFileSync(u)) };
};
const data = await import("../src/core/data.js");
const ia = await import("../src/hoc-lieu/item-analysis.js");
export const prepare = data.prepareBank;
export const { buildMock, buildPractice, getQuestions, pickForPart } = data;
export const { bankStructure, analyzeBank, analyzeItem, cronbachAlpha, scoreStats } = ia;
