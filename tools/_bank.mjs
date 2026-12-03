// Nạp mô-đun của web để dùng lại trong Node (data.js cần window và fetch).
import { readFileSync } from "node:fs";
globalThis.window = globalThis.window || {};
window.DAYHOCSO_DATA_BASE = new URL("../data/", import.meta.url).href;
globalThis.fetch = async url => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(url))) });
const data = await import("../src/data.js");
const ia = await import("../src/item-analysis.js");
export const prepare = data.prepareBank;
export const { buildMock, buildPractice, getQuestions, pickForPart } = data;
export const { bankStructure, analyzeBank, analyzeItem, cronbachAlpha, scoreStats } = ia;
