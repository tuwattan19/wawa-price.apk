// Several things at once (LOAD=kbit/s-things) on a slow phone line (commit message with [load]): no site may drop out. A local server stands in for SerpApi.
import http from "http"; import fs from "fs"; import { execSync } from "child_process"; import { _android } from "playwright"; import { slowLine } from "./slowline.mjs";
const sh = (c) => execSync("adb " + c, { encoding: "utf8" }), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), [KBPS, COUNT] = (process.env.LOAD || "2500-10").split("-"); let titles = [], up = 0;
http.createServer((q, a) => { q.on("data", () => {}); q.on("end", () => {
  const J = (o) => { a.writeHead(200, { "content-type": "application/json" }); a.end(JSON.stringify(o)); };
  if (q.url.startsWith("/account")) return J({ total_searches_left: 200, searches_per_month: 250 });
  if (q.url.startsWith("/image")) return J({ image_id: "x" + up++ });
  if (q.url.includes("engine=google&")) return J({ organic_results: [{ title: "公式", link: "https://natalie.mu/1", source: "ナタリー", snippet: "数量限定" }] }); // the product story
  const t = titles[Number(q.url.match(/image_id=x(\d+)/)[1]) % titles.length]; return J({ visual_matches: [0, 1, 2].map(() => ({ title: t + " - メルカリ", link: "https://jp.mercari.com/", source: "メルカリ" })) });
}); }).listen(9000);
fs.mkdirSync("shots", { recursive: true });
const [dev] = await _android.devices(), PKG = "com.wawashop.pricecheck"; sh("shell settings put global hide_error_dialogs 1"); await sleep(20000); sh(`shell am start -n ${PKG}/.MainActivity`);
const p = await (await dev.webView({ pkg: PKG }, { timeout: 120000 })).page(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.waitForSelector("#k", { timeout: 60000 }); await p.evaluate(() => { document.querySelector("#k").value = "EMUKEY"; document.querySelector('[data-a="save"]').click(); }); await p.waitForSelector(".home");
titles = await p.evaluate(async (count) => {
  const src = await import("./sources.js"), L = []; for (const q of ["ジョジョ 複製原画", "NIKKE 缶バッジ", "プロセカ 缶バッジ", "呪術廻戦 アクリルスタンド", "ワンピース 缶バッジ"]) L.push(...(await src.mercari.search(q, "sold", 30)).filter((i) => i.thumb.includes("mercdn") && !/セット|まとめ|様/.test(i.name)).slice(0, 2)); L.splice(count);
  const c = document.createElement("canvas"); c.width = count > 3 ? 2000 : 1250; c.height = count > 3 ? 1000 : 500; const x = c.getContext("2d"); x.fillStyle = "#9a9a96"; x.fillRect(0, 0, c.width, c.height);
  for (let k = 0; k < L.length; k++) { const m = await createImageBitmap(await src.photo(L[k].thumb)), s = Math.min(300 / m.width, 300 / m.height); x.drawImage(m, 50 + (k % 5) * 390, 100 + (k / 5 | 0) * 450, m.width * s, m.height * s); }
  window.__f = new File([await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92))], "t.jpg", { type: "image/jpeg" }); return L.map((i) => i.name);
}, Number(COUNT)); console.log("items", titles.length);
await p.evaluate(() => { const o = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type !== "file") return o.call(this); const d = new DataTransfer(); d.items.add(window.__f); this.files = d.files; this.dispatchEvent(new Event("change")); }; document.querySelector('[data-a="pick"]').click(); });
for (let i = 0; i < 400 && !(await p.evaluate(() => !!document.querySelector("#edit") && !document.querySelector(".hint .wait"))); i++) await sleep(300);
console.log("boxes", await p.locator("#edit .box").count()); const line = slowLine(3128, Number(KBPS)); sh("shell settings put global http_proxy 10.0.2.2:3128"); await sleep(4000);
const t = Date.now(); await p.evaluate(() => document.querySelector('[data-a="search"]').click()); let last = "", first = 0;
for (;;) { const s = await p.evaluate(() => [document.querySelector(".bar b").textContent, [...document.querySelectorAll(".note")].map((n) => n.textContent).join(" / "), document.querySelectorAll("tr.item .yen").length, document.querySelector("table").querySelector("tr.item")?.offsetWidth, innerWidth]); if (s[2] && !first) first = Date.now() - t;
  const k = s[0] + " | " + s[1]; if (k !== last) { console.log(((Date.now() - t) / 1000).toFixed(1) + "s", k, "prices", s[2], "row", s[3], "/", s[4]); last = k; if (/เหลือ [4-7]/.test(k) && !fs.existsSync("shots/mid.png")) fs.writeFileSync("shots/mid.png", await dev.screenshot()); }
  if (/เสร็จแล้ว/.test(s[0]) || Date.now() - t > 700000) break; await sleep(400); }
fs.writeFileSync("shots/end.png", await dev.screenshot()); const rows = await p.locator("tr.item").allInnerTexts(); console.log(rows.map((r) => r.replace(/\s+/g, " ")).join("\n"));
const note = last.split(" | ")[1], bad = note || errors.length || !/เสร็จแล้ว/.test(last); console.log("line by site (KB):", line.hosts); console.log("line", KBPS, "kbit/s, received KB", line.kb, "first price", first, "all", Date.now() - t, errors.join()); console.log(bad ? "FAILED " + note : "ALL PASS"); process.exit(bad ? 1 : 0);
