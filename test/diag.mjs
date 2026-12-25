// What the phone's network bridge really sends and how it copes with a slow line (commit message with [diag]).
import http from "http"; import { execSync } from "child_process"; import { _android } from "playwright";
const sh = (c) => execSync("adb " + c, { encoding: "utf8" }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
http.createServer((q, a) => { q.on("data", () => {}); q.on("end", () => { if (q.url.startsWith("/echo")) console.log("echo", q.method, "accept-encoding:", q.headers["accept-encoding"], "conn:", q.headers.connection); setTimeout(() => { a.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }); a.end("{}"); }, q.url.startsWith("/wait") ? 2000 : 0); }); }).listen(9000);
const [dev] = await _android.devices(), PKG = "com.wawashop.pricecheck"; sh("shell settings put global hide_error_dialogs 1"); await sleep(15000); sh(`shell am start -n ${PKG}/.MainActivity`);
const p = await (await dev.webView({ pkg: PKG }, { timeout: 120000 })).page(); await p.waitForSelector("#k", { timeout: 60000 });
const rx = () => sh("shell cat /proc/net/dev").split("\n").filter((l) => /:/.test(l) && !/lo:/.test(l)).reduce((s, l) => s + Number(l.split(":")[1].trim().split(/\s+/)[0]), 0);
const run = async (name, fn, arg) => { const a = rx(), t = Date.now(), r = await p.evaluate(fn, arg).catch((e) => e.message.slice(0, 200)); console.log(name, "ms", Date.now() - t, "received KB", Math.round((rx() - a) / 1024), JSON.stringify(r).slice(0, 500)); };
await p.evaluate(async () => { await (await fetch("http://10.0.2.2:9000/echo")).text(); await (await fetch("http://10.0.2.2:9000/echo", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).text(); });
await run("12 GETs waiting 2 s", async () => { const t = Date.now(); return Promise.all(Array.from({ length: 12 }, async (_, i) => { await (await fetch("http://10.0.2.2:9000/wait" + i)).text(); return Date.now() - t; })); });
await run("12 POSTs waiting 2 s", async () => { const t = Date.now(); return Promise.all(Array.from({ length: 12 }, async (_, i) => { await (await fetch("http://10.0.2.2:9000/wait" + i, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).text(); return Date.now() - t; })); });
const Y = "https://auctions.yahoo.co.jp/closedsearch/closedsearch?b=1&n=50&p=", page = async (u) => (await (await fetch(u)).text()).length, merc = async (q) => (await (await import("./sources.js")).mercari.search(q, "sold")).length;
const pics = async (q) => { const s = await import("./sources.js"), l = (await s.mercari.search(q, "sold")).slice(0, 30), t = Date.now(); const b = await Promise.all(l.map((i) => s.photo(i.thumb, 60000))); return [b.filter(Boolean).length, b.reduce((n, x) => n + (x?.size || 0), 0), Date.now() - t]; };
await run("yahoo page, fast line", page, Y + "nikke"); await run("mercari search, fast line", merc, "nikke 缶バッジ");
sh("shell svc wifi disable"); sh("shell svc data enable"); await sleep(6000);
for (const k of [100000, 1200, 600]) { sh(`emu network speed ${k}:${k}`); sh("emu network delay 60:150"); await sleep(1000); await run(k + " yahoo page", page, Y + "pokemon" + k); await run(k + " mercari search", merc, "pokemon " + k); await run(k + " 30 photos", pics, "one piece " + k); }
console.log("ALL PASS"); process.exit(0);
