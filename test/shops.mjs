// Runs on GitHub (open internet): which shop pages state a price that pagePrice() can read. node test/shops.mjs
import fs from "fs"; import { pagePrice } from "../web/sources.js";
const L = JSON.parse(fs.readFileSync("test/shops.json")); fs.mkdirSync("shots", { recursive: true });
const UA = { "user-agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36", "accept-language": "ja" };
const get = (u) => fetch(u, { headers: UA, signal: AbortSignal.timeout(20000) });
const one = await get("https://ikebukuro002.stores.jp/").then((r) => r.text(), (e) => (console.log("stores", e.message), "")); console.log("stores", one.length, one.match(/\/items\/[^"\\]{0,40}/g)?.slice(0, 5)); for (const m of [...new Set(one.match(/\/items\/[0-9a-zA-Z]{12,}/g) || [])].slice(0, 3)) L.push("https://ikebukuro002.stores.jp" + m);
let at = 0; const R = []; await Promise.all(Array.from({ length: 8 }, async () => { while (at < L.length) { const n = at++, u = L[n], r = { u }; R[n] = r;
  try { const x = await get(u); r.st = x.status; const t = new TextDecoder(/shift|sjis/i.test(x.headers.get("content-type")) ? "shift_jis" : /euc/i.test(x.headers.get("content-type")) ? "euc-jp" : "utf8").decode(await x.arrayBuffer()); r.kb = Math.round(t.length / 1024); r.p = pagePrice(t, u); r.title = t.match(/<title[^>]*>([^<]*)/)?.[1]?.trim().slice(0, 60);
    if (!r.p) r.hint = [...t.replace(/<style[\s\S]*?<\/style>/g, "").matchAll(/.{0,90}(?:[¥￥]\s?[\d,]{3,}|[\d,]{3,}\s?円|"price"\s*:\s*"?\d+).{0,40}/g)].slice(0, 5).map((m) => m[0]); } catch (e) { r.st = String(e.message).slice(0, 40); } } }));
for (const r of R) for (const h of r.hint || []) console.log("  HINT", new URL(r.u).hostname, h.replace(/\s+/g, " ").slice(-200));
for (const r of R) console.log(r.st, r.kb, JSON.stringify(r.p), r.u.slice(0, 110), "|", r.title || ""); fs.writeFileSync("shots/shops.json", JSON.stringify(R, null, 1)); console.log("read", R.filter((r) => r.p).length, "of", R.length);
