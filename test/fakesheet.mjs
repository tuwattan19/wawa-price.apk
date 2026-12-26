// A stand-in for the few Google Sheets calls sheet/Code.gs makes; an unknown call throws, as it would there.
import fs from "fs"; import vm from "vm";
export function fake() {
  const g = [], look = { hidden: [], width: {}, height: {}, fill: {} };
  const cell = (y, x, h = 1, w = 1) => { const o = { getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => g[y - 1 + i]?.[x - 1 + j] ?? "")), setValue: (v) => { while (g.length < y) g.push([]); g[y - 1][x - 1] = v; return o; }, setBackground: (c) => { look.fill[`${y},${x}`] = c; return o; } }; for (const f of ["setFontWeight", "setWrap", "setVerticalAlignment", "setHorizontalAlignment", "setFontSize", "setNumberFormat"]) o[f] = () => o; return o; };
  let made = false; const sheet = { getLastColumn: () => Math.max(0, ...g.map((r) => r.length)), getLastRow: () => g.length, getMaxColumns: () => 26, getMaxRows: () => 1000, getRange: cell, setFrozenRows() {}, setFrozenColumns() {}, setRowHeight: (y, v) => (look.height[y] = v), setColumnWidth: (x, v) => (look.width[x] = v), hideColumns: (x) => look.hidden.push(x), deleteRow: (y) => g.splice(y - 1, 1) };
  const c = vm.createContext({ LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => (made ? sheet : null), insertSheet: () => ((made = true), sheet) }), newCellImage: () => ({ setSourceUrl: (u) => ({ build: () => "IMG" + u }) }) }, ContentService: { MimeType: {}, createTextOutput: (t) => ({ setMimeType: () => t }) } });
  vm.runInContext(fs.readFileSync(new URL("../sheet/Code.gs", import.meta.url), "utf8"), c);
  return { g, look, get: () => c.doGet(), post: (text) => c.doPost({ postData: { contents: text } }) };
}
