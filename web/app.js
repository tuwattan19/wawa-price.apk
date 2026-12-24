// Screens: home -> photo with boxes -> table -> one item. Back walks the same path in reverse.
import { lens, mercari, yahoo } from "./sources.js";
import { lookup, siteRank, isYen } from "./engine.js";

const COLORS = ["#1a73e8", "#1e8e3e", "#e8710a", "#a142f4", "#d93025", "#00838f", "#c2185b", "#6d4c41", "#3949ab", "#7c8500", "#ad1457", "#00695c"];
const color = (i) => i < COLORS.length ? COLORS[i] : `hsl(${(i * 137.5) % 360} 70% 38%)`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const web = (u) => (/^https?:\/\//i.test(u || "") ? esc(u) : "#");
const store = (k, d) => localStorage.getItem(k) ?? d;
const S = { get key() { return store("serpKey", ""); }, get rate() { return Number(store("rate", 0.23)) || 0.23; }, get hot() { return Number(store("hot", 3000)) || 3000; } };
const yen = (n) => `¥${Math.round(n).toLocaleString("en-US")}`, thb = (n) => `฿${Math.round(n * S.rate).toLocaleString("en-US")}`;

let env, root, img = null, boxes = [], spare = [], sel = -1, rows = [], sort = { by: "price", dir: -1 }, screen = "home", open = -1, quota = null, scanId = 0, note = "", detecting = false;

// ---------- background workers: one finds items, the others compare pictures
function pool(n) {
  const make = () => { const w = new Worker(env.urls["worker.js"], { type: "module" }), wait = new Map(); let id = 0; w.onmessage = (e) => { const p = wait.get(e.data.id); wait.delete(e.data.id); if (p) e.data.err ? p[1](new Error(e.data.err)) : p[0](e.data.ok); }; w.onerror = (e) => { for (const p of wait.values()) p[1](new Error(e.message || "worker")); wait.clear(); };
    const call = (op, data = {}, tr = []) => new Promise((ok, no) => { wait.set(++id, [ok, no]); w.postMessage({ id, op, ...data }, tr); }); call("init", { base: env.base }).catch(() => {}); return { call, get busy() { return wait.size; } }; };
  const all = Array.from({ length: n }, make);
  return { all, one: () => all.reduce((a, b) => (b.busy < a.busy ? b : a)) };
}
let W; const workers = () => (W ||= pool(Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2))));
const cmp = { ref: (key, blob) => Promise.all(workers().all.map((w) => w.call("ref", { key, blob }))), same: (key, blob) => workers().one().call("same", { key, blob }), drop: (key) => workers().all.forEach((w) => w.call("drop", { key }).catch(() => {})) };

// ---------- pictures
const crop = (b, side, q = 0.88) => new Promise((ok, no) => {
  const s = Math.min(1, side / Math.max(b.w, b.h)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(b.w * s)); c.height = Math.max(1, Math.round(b.h * s));
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height); c.toBlob((o) => (o ? ok(o) : no(new Error("crop"))), "image/jpeg", q);
});
const dataUrl = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });

async function openPhoto(file) {
  if (!file) return; const me = ++scanId; note = ""; sel = -1; boxes = []; spare = []; rows = [];
  try {
    // shrink once: phone photos are 12+ megapixels, and 2000 px keeps every item sharp enough for Lens
    const full = await createImageBitmap(file, { imageOrientation: "from-image" }), s = Math.min(1, 2000 / Math.max(full.width, full.height)), c = document.createElement("canvas");
    c.width = Math.round(full.width * s); c.height = Math.round(full.height * s); const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(full, 0, 0, c.width, c.height); full.close(); img = c;
    img.url = URL.createObjectURL(await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85)));
  } catch { note = "เปิดรูปนี้ไม่ได้ ลองรูปอื่น (PHOTO)"; return go("home"); }
  detecting = true; go("photo");
  try {
    const bmp = await createImageBitmap(img), found = await Promise.race([workers().all[0].call("detect", { bmp }, [bmp]), new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 60000))]);
    if (me !== scanId) return; const mine = boxes; // boxes drawn by hand while waiting stay
    const px = ([a, b, c2, d]) => ({ x: a * img.width, y: b * img.height, w: (c2 - a) * img.width, h: (d - b) * img.height }); boxes = [...found.items.map(px), ...mine]; spare = found.spare.map(px);
    if (!boxes.length) note = "ไม่เห็นสิ่งของชัดๆ ลากนิ้วบนรูปเพื่อตีกรอบเอง";
  } catch (e) { if (me !== scanId) return; note = `หากรอบเองไม่สำเร็จ ลากนิ้วบนรูปเพื่อตีกรอบ (BOX ${String(e.message).slice(0, 40)})`; }
  detecting = false; if (screen === "photo") draw();
}

// ---------- search
async function searchAll() {
  if (!S.key) { note = "ใส่ SerpApi key ก่อน (ครั้งเดียวพอ)"; return go("settings"); }
  const me = ++scanId, list = boxes.length ? boxes : [{ x: 0, y: 0, w: img.width, h: img.height }]; sel = -1; note = ""; open = -1; sort = { by: "price", dir: -1 };
  rows = list.map((b, i) => ({ i, b, state: "รอคิว…", done: false, r: null, thumb: "" })); go("table");
  await Promise.all(rows.map(async (row) => { row.thumb = await dataUrl(await crop(row.b, 240, 0.8)); }));
  draw(); if (rows.some((r) => !r.done)) await lanes(rows, 3, (row) => one(row, me));
  if (me !== scanId) return; save(); refreshQuota();
}
async function lanes(list, n, fn) { let at = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (at < list.length) await fn(list[at++]); })); }
async function one(row, me, query = "") {
  const live = () => me === scanId; if (!live()) return;
  try {
    const [blob, small] = await Promise.all([crop(row.b, 1000), crop(row.b, 400, 0.85)]);
    const r = await lookup({ blob, small, key: S.key, cmp, query, matches: row.keep, onStep: (t) => { if (live()) { row.state = t; draw(); } }, onPart: (p) => { if (live()) { row.r = { ...p, lens: query ? row.keep || [] : p.lens }; draw(); } } });
    if (!live()) return; if (query) r.lens = row.keep || []; row.r = r; if (r.via) row.keep = r.lens;
  } catch (e) { if (!live()) return; row.r = { status: "none", title: "", list: [], lens: [], errs: [{ message: `ค้นไม่สำเร็จ (APP ${String(e.message).slice(0, 60)})` }] }; }
  row.done = true; draw();
}
const refreshQuota = () => S.key && lens.quota(S.key).then((q) => { quota = q; draw(); }, () => {});

// last table survives when Android closes the app behind an opened web page
const save = () => { try { localStorage.setItem("last", JSON.stringify({ t: Date.now(), ver: 1, rows: rows.map((r) => ({ i: r.i, done: true, thumb: r.thumb, b: r.b, r: { ...r.r, list: r.r.list.slice(0, 30), lens: r.r.lens.slice(0, 40) } })) })); } catch { localStorage.removeItem("last"); } };
function restore() { try { const l = JSON.parse(localStorage.getItem("last")); if (l?.ver === 1 && Date.now() - l.t < 30 * 60e3 && l.rows.length) { rows = l.rows; img = null; screen = "table"; return true; } } catch { /* a damaged copy is only a lost convenience */ } return false; }

// ---------- navigation
function go(s) { screen = s; draw(); if (s !== "table") scrollTo(0, 0); }
let tableY = 0;
/** true = handled inside the app, false = already at the first screen */
function back() {
  if (screen === "item") { screen = "table"; draw(); scrollTo(0, tableY); return true; }
  if (screen === "settings") { go(img ? "photo" : "home"); return true; }
  if (screen === "photo" && sel >= 0) { sel = -1; draw(); return true; }
  if (screen === "table" || screen === "photo") { scanId++; img = null; boxes = []; rows = []; note = ""; detecting = false; localStorage.removeItem("last"); go("home"); return true; }
  return false;
}

// ---------- drawing the screens
const quotaText = () => (quota ? `ค้นได้อีก ${quota.left} ชิ้นในเดือนนี้` : "");
const boxHtml = (list, k, edit) => list.map((b, i) => `<div class="box${edit && i === sel ? " sel" : ""}" data-i="${i}" role="button" aria-label="ชิ้นที่ ${i + 1}" style="--c:${color(i)};left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px"><span class="n">${i + 1}</span>${edit ? ["nw", "ne", "sw", "se"].map((h) => `<span class="h ${h}" data-h="${h}"></span>`).join("") : ""}</div>`).join("");
const VIEW = {
  home: () => `<div class="screen"><div class="bar"><b></b><button class="icon" data-a="settings">ตั้งค่า</button></div>${note ? `<div class="note">${esc(note)}</div>` : ""}
    <div class="home"><div class="grow"><h1>ถ่ายของหลายชิ้น<br>แล้วดูราคาทีเดียว</h1><p>วางของให้เห็นเต็มชิ้น ไม่ทับกัน<br>แอปข้ามไม้บรรทัดกับป้ายชื่อให้เอง</p></div>
    <button class="big" data-a="cam">ถ่ายรูป</button><button class="big alt" data-a="pick">เลือกรูปในเครื่อง</button><div class="quota">${quotaText() || "&nbsp;"}</div></div></div>`,
  photo: () => {
    const k = fit(innerWidth - 12, innerHeight - 330), n = boxes.length;
    return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>${detecting ? "กำลังหาชิ้นของ…" : `เจอ ${n} ชิ้น`}</b></div>${note ? `<div class="note">${esc(note)}</div>` : ""}
    <div class="stage"><div class="photo" id="edit" style="width:${img.width * k}px;height:${img.height * k}px"><img src="${img.url}" alt="" draggable="false" width="${img.width * k}" height="${img.height * k}">${spare.map((b, i) => ({ b, i })).sort((p, q) => q.b.w * q.b.h - p.b.w * p.b.h).map(({ b, i }) => `<div class="ghost" data-g="${i}" style="left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px"></div>`).join("")}${boxHtml(boxes, k, true)}</div></div>
    <div class="foot"><div class="hint">${detecting ? `<span class="wait">รอสักครู่</span>` : sel >= 0 ? "ลากกรอบเพื่อย้าย ลากมุมเพื่อปรับขนาด" : spare.length ? "แตะกรอบเพื่อแก้ ชิ้นไหนไม่มีกรอบ แตะที่ของได้เลย" : "แตะกรอบเพื่อแก้ ลากที่ว่างเพื่อเพิ่มกรอบ"}</div>
    <div class="row"><button class="icon" data-a="add">+ เพิ่มกรอบ</button><button class="icon" data-a="del" ${sel < 0 ? "disabled style='opacity:.4'" : ""}>ลบกรอบ${sel >= 0 ? " " + (sel + 1) : ""}</button></div>
    <button class="big" data-a="search" ${detecting ? "disabled" : ""}>${n ? `ค้นหาทั้ง ${n} ชิ้น` : "ค้นหาทั้งรูป"}</button>${quota ? `<div class="quota">ใช้โควตา ${n || 1} จากที่เหลือ ${quota.left}</div>` : ""}</div></div>`;
  },
  table: () => {
    const left = rows.filter((r) => !r.done).length, k = img ? fit(innerWidth - 20, innerHeight * 0.26) : 0, errs = [...new Set(rows.flatMap((r) => (r.r?.errs || []).map((e) => e.message)))];
    const head = (by, t) => `<th class="${sort.by === by ? "on" : ""}" aria-sort="${sort.by === by ? (sort.dir < 0 ? "descending" : "ascending") : "none"}"><button data-sort="${by}">${t} ${sort.by === by ? (sort.dir < 0 ? "▼" : "▲") : "↕"}</button></th>`;
    return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ ถ่ายใหม่</button><b>${left ? `ค้นอยู่ เหลือ ${left} ชิ้น` : `เสร็จแล้ว ${rows.length} ชิ้น`}</b></div>
    ${errs.map((e) => `<div class="note">${esc(e)}</div>`).join("")}${errs.length && !left && img ? `<div style="padding:0 10px 8px"><button class="icon" data-a="retry" style="width:100%">ลองใหม่เฉพาะชิ้นที่ยังไม่ครบ</button></div>` : ""}
    ${img ? `<div class="mini"><div class="photo" style="width:${img.width * k}px;height:${img.height * k}px"><img src="${img.url}" alt="" width="${img.width * k}" height="${img.height * k}">${boxHtml(rows.map((r) => r.b), k)}</div></div>` : ""}
    <table><thead><tr>${head("name", "ของ")}${head("price", "ขายได้")}${head("sale", "ยังขายอยู่")}</tr></thead><tbody>${sorted().map(rowHtml).join("")}</tbody></table><div class="quota" style="padding:14px">แตะแถวเพื่อดูรายละเอียด<br>${quotaText()}</div></div>`;
  },
  item: () => itemHtml(rows[open]),
  settings: () => `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>ตั้งค่า</b></div>${note ? `<div class="note">${esc(note)}</div>` : ""}<div class="set">
    <label for="k">SerpApi key</label><small>${S.key ? `ใส่ไว้แล้ว (ลงท้าย ${esc(S.key.slice(-4))}) วางอันใหม่เมื่ออยากเปลี่ยนเท่านั้น` : "ใช้ค้นด้วยรูป ฟรี 250 ชิ้นต่อเดือน เก็บในเครื่องนี้เท่านั้น"}</small><input class="field" id="k" type="password" autocomplete="off" placeholder="วาง key ที่นี่">
    <label for="r">1 เยน = กี่บาท</label><input class="field" id="r" type="number" inputmode="decimal" step="0.001" value="${S.rate}">
    <label for="h">ไฮไลต์ชิ้นที่ขายได้ตั้งแต่กี่เยน</label><small>ตอนนี้เท่ากับ ${thb(S.hot)}</small><input class="field" id="h" type="number" inputmode="numeric" step="100" value="${S.hot}">
    <button class="big" data-a="save">บันทึก</button>
    <details><summary>ตรวจระบบ</summary><button class="icon" data-a="check" style="width:100%">ตรวจทุกเว็บตอนนี้</button><div id="chk" style="padding:10px 0"></div><small>รุ่น ${env.version}${env.ota ? " (แก้ผ่านเน็ตแล้ว)" : ""}</small></details></div></div>`,
};
const fit = (w, h) => Math.min(w / img.width, Math.max(160, h) / img.height);

const priceOf = (r) => r.r?.price ?? null;
function sorted() {
  const v = { price: priceOf, sale: (r) => r.r?.sale?.price ?? null, name: (r) => r.r?.title || null }[sort.by];
  return [...rows].sort((a, b) => { const x = v(a), y = v(b); if (x === null || y === null) return x === y ? a.i - b.i : x === null ? 1 : -1; return (typeof x === "string" ? x.localeCompare(y, "ja") : x - y) * sort.dir || a.i - b.i; });
}
const LABEL = { real: ["real", "ราคาขายได้จริง"], est: ["est", "ราคาคาดการณ์"] };
function priceHtml(r, full = false) {
  if (r.status === "none") return `<div class="none">${r.errs?.length ? "ค้นไม่ได้" : "ไม่พบราคา"}</div>`;
  const [cls, name] = LABEL[r.status];
  const wide = full ? "" : r.high > r.low * 1.3 ? (r.status === "real" ? ` สูงสุด ${yen(r.high)} (${thb(r.high)})` : ` ${yen(r.low)} ถึง ${yen(r.high)}`) : "";
  const sub = r.kinds ? "มีหลายแบบ แตะดู" : (r.status === "real" ? `ขายแล้ว ${r.soldN} ชิ้น` : r.from === "site" ? "จากเว็บอื่น" : `ของคล้ายกัน ${r.soldN} ชิ้น`) + wide;
  return `<div class="yen ${cls}">${r.status === "est" ? "≈" : ""}${yen(r.price)}</div><div class="thb">${thb(r.price)}</div><div class="tag ${cls}">${name}</div><div class="sub">${sub}</div>${r.rare ? `<div class="sub rare">เคยมีตัวแพงถึง ${yen(r.rare)} แตะเทียบรูป</div>` : ""}`;
}
const saleHtml = (r) => r.sale ? `<div class="yen">${r.saleSure ? "" : "≈"}${yen(r.sale.price)}</div><div class="thb">${thb(r.sale.price)}</div><div class="sub">${r.sale.src === "yahoo" ? "Yahoo" : "Mercari"}</div>` : `<div class="none">ไม่มี</div>`;
function rowHtml(row) {
  const r = row.r, c = color(row.i), busy = row.done ? "" : `<div class="wait">${esc(r ? "เทียบรูป…" : row.state)}</div>`;
  return `<tr class="item${r && r.price >= S.hot && (r.status === "real" || r.soldN > 2) ? " hot" : ""}" data-row="${row.i}" tabindex="0"><td><div class="who"><div class="pic" style="--c:${c}">${row.thumb ? `<img src="${row.thumb}" alt="">` : ""}<i>${row.i + 1}</i></div><div class="name">${r ? esc(r.title || (row.done ? "ไม่รู้ว่าคืออะไร" : "")) : ""}</div></div></td>
    <td class="num">${r ? (r.status === "none" && !row.done ? "" : priceHtml(r)) : ""}${busy}</td><td class="num sale">${r && (row.done || r.sale) ? saleHtml(r) : ""}</td></tr>`;
}
// shop names in Latin letters; anything not listed shows its web address
const NAMES = [[/fleamarket|フリマ/i, "Yahoo Flea Market"], [/mercari|メルカリ/i, "Mercari"], [/yahoo|ヤフオク/i, "Yahoo Japan"], [/suruga|駿河屋/i, "Suruga-ya"], [/fril|rakuma|ラクマ/i, "Rakuma"], [/lashinbang|らしんばん/i, "Lashinbang"], [/mandarake|まんだらけ/i, "Mandarake"], [/hardoff|netmall|ハードオフ|オフモール/i, "Hard Off"], [/bookoff|ブックオフ/i, "Book Off"], [/aucfree|オークフリー/i, "Aucfree"], [/amiami|あみあみ/i, "AmiAmi"], [/animate|アニメイト/i, "Animate"], [/amazon/i, "Amazon"], [/ebay/i, "eBay"], [/toranoana|とらのあな/i, "Toranoana"], [/melonbooks/i, "Melonbooks"]];
const siteName = (m) => { const s = `${m.site} ${m.link}`; for (const [re, n] of NAMES) if (re.test(s)) return n; if (!/[^\x00-\x7f]/.test(m.site) && m.site) return m.site; try { return new URL(m.link).hostname.replace(/^www\./, ""); } catch { return m.site; } };
const SRC = { mercari: "Mercari", yahoo: "Yahoo Japan" };
const li = (i) => `<a class="li" href="${web(i.url)}" target="_blank" rel="noreferrer noopener">${i.thumb ? `<img src="${web(i.thumb)}" loading="lazy" alt="">` : `<div class="ph"></div>`}<div class="t"><span>${esc(i.name)}</span><small>${SRC[i.src]}</small></div><div class="p">${yen(i.price)}<small>${thb(i.price)}</small></div></a>`;
const sec = (title, sub, list) => list.length ? `<h2>${title} <small>${sub}</small></h2><div class="list">${list.slice(0, 12).map(li).join("")}</div>` : "";
function itemHtml(row) {
  const r = row.r || { status: "none", list: [], lens: [], errs: [], title: "" }, L = r.list, q = r.query || r.title, byPrice = (a, b) => b.price - a.price;
  const range = r.high > r.low ? `ช่วง ${yen(r.low)} ถึง ${yen(r.high)} (${thb(r.low)} ถึง ${thb(r.high)})` : "";
  const lensList = [...r.lens].map((m, n) => ({ m, n })).sort((a, b) => siteRank(a.m) - siteRank(b.m) || a.n - b.n);
  return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ ตาราง</button><b>ชิ้นที่ ${row.i + 1}</b></div>
    <div class="hero"><div class="pic" style="--c:${color(row.i)}">${row.thumb ? `<img src="${row.thumb}" alt="">` : ""}</div><div>${row.done ? priceHtml(r, true) : `<div class="wait">${esc(row.state)}</div>`}${range ? `<div class="sub">${range}</div>` : ""}<div class="sub green">ถูกสุดที่ยังขาย: ${r.sale ? `${r.saleSure ? "" : "≈"}${yen(r.sale.price)} (${thb(r.sale.price)})` : "ไม่มี"}</div></div></div>
    <div class="jp">${esc(r.title || "ไม่รู้ว่าคืออะไร")}</div>
    ${r.kinds ? `<div class="note ok">ลายเดียวกันมีขายหลายแบบ: ${Object.entries(r.kinds).map(([k, v]) => `${esc(k)} ${yen(v)}`).join(", ")}</div>` : ""}
    ${r.errs.map((e) => `<div class="note">${esc(e.message)}</div>`).join("")}
    ${r.shops?.length ? `<h2>เปิดดูประกาศของชิ้นนี้ <small>รูปตรงกัน</small></h2><div class="go">${r.shops.map((s) => `<a href="${web(s.url)}" target="_blank" rel="noreferrer noopener">${s.shop}<small>${[s.price ? yen(s.price) : "", s.sold === true ? "ขายแล้ว" : s.sold === false ? "ยังขายอยู่" : "", s.set ? "ขายเป็นชุด" : ""].filter(Boolean).join(" ")}</small></a>`).join("")}</div>` : ""}
    ${sec("ขายได้จริง", "รูปตรงกับของชิ้นนี้", L.filter((i) => i.sure && i.sold).sort(byPrice))}
    ${sec("ยังขายอยู่", "รูปตรงกับของชิ้นนี้", L.filter((i) => i.sure && !i.sold).sort((a, b) => a.price - b.price))}
    ${sec("ขายเป็นชุดหรือแบบอื่น", "มีของชิ้นนี้อยู่ในรูป", L.filter((i) => !i.sure && i.pts >= 8).sort(byPrice))}
    ${lensList.length ? `<h2>Google Lens เจอที่เว็บเหล่านี้ <small>${lensList.length} แห่ง</small></h2><div class="list">${lensList.map(({ m }) => `<a class="li" href="${web(m.link)}" target="_blank" rel="noreferrer noopener">${m.thumb ? `<img src="${web(m.thumb)}" loading="lazy" alt="">` : `<div class="ph"></div>`}<div class="t"><span>${esc(m.title)}</span><small>${esc(siteName(m))}</small></div><div class="p">${isYen(m) ? `${yen(m.price)}<small>${thb(m.price)}</small>` : m.priceText ? esc(m.priceText.replace("*", "")) : ""}</div></a>`).join("")}</div>` : ""}
    ${sec("ชื่อคล้ายกัน ขายแล้ว", "รูปไม่ตรง ใช้ดูคร่าวๆ", L.filter((i) => !i.sure && !(i.pts >= 8) && i.sold))}
    ${row.done && img ? `<details><summary>แก้คำค้นเอง (ไม่จำเป็น ไม่เสียโควตา)</summary><input class="field" id="q" value="${esc(q)}"><button class="icon" data-a="again" style="width:100%">ค้นใหม่ด้วยคำนี้</button></details>` : `<div style="height:40px"></div>`}</div>`;
}
let queued = false, held = false;
function draw() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (held || (screen === "item" && document.activeElement?.id === "q")) return; const y = scrollY, d = root.querySelector("details")?.open; if (screen === "photo" && !img) screen = "home"; root.innerHTML = VIEW[screen](); if (d && root.querySelector("details")) root.querySelector("details").open = true; if (screen === "table" || screen === "item") scrollTo(0, y); }); }

// ---------- touching the boxes
let g = null;
function gestures() {
  const at = (e) => { const r = root.querySelector("#edit").getBoundingClientRect(), k = r.width / img.width; return { x: Math.min(Math.max((e.clientX - r.left) / k, 0), img.width), y: Math.min(Math.max((e.clientY - r.top) / k, 0), img.height), k }; };
  const place = () => { const el = root.querySelector(`#edit .box[data-i="${g.i}"]`), b = boxes[g.i], k = g.k; if (el) Object.assign(el.style, { left: b.x * k + "px", top: b.y * k + "px", width: b.w * k + "px", height: b.h * k + "px" }); };
  root.addEventListener("pointerdown", (e) => {
    const ed = e.target.closest("#edit"); if (!ed || g || !img) return; const p = at(e), el = e.target.closest(".box"), i = el ? Number(el.dataset.i) : -1;
    g = { id: e.pointerId, p, k: p.k, moved: false, i, h: e.target.dataset.h || "", ghost: e.target.dataset.g, act: i < 0 ? "new" : e.target.dataset.h ? "size" : i === sel ? "move" : "tap", o: i >= 0 ? { ...boxes[i] } : null };
    held = true; try { ed.setPointerCapture(e.pointerId); } catch { /* finger already lifted */ }
  });
  root.addEventListener("pointermove", (e) => {
    if (!g || e.pointerId !== g.id) return; const p = at(e), dx = p.x - g.p.x, dy = p.y - g.p.y, o = g.o, min = 24 / g.k;
    if (!g.moved) { if (Math.hypot(dx, dy) * g.k < 9) return; g.moved = true; if (g.act === "tap") { g.act = "move"; sel = g.i; mark(); } if (g.act === "new") { boxes.push({ x: g.p.x, y: g.p.y, w: 1, h: 1 }); g.i = sel = boxes.length - 1; held = false; root.innerHTML = VIEW.photo(); held = true; try { root.querySelector("#edit").setPointerCapture(g.id); } catch { /* same */ } } }
    const b = boxes[g.i];
    if (g.act === "move") { b.x = Math.min(Math.max(o.x + dx, 0), img.width - o.w); b.y = Math.min(Math.max(o.y + dy, 0), img.height - o.h); }
    else if (g.act === "new") { b.x = Math.min(g.p.x, p.x); b.y = Math.min(g.p.y, p.y); b.w = Math.abs(dx); b.h = Math.abs(dy); }
    else { let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h; if (g.h.includes("w")) x0 = Math.min(Math.max(0, x0 + dx), x1 - min); else x1 = Math.max(Math.min(img.width, x1 + dx), x0 + min); if (g.h.includes("n")) y0 = Math.min(Math.max(0, y0 + dy), y1 - min); else y1 = Math.max(Math.min(img.height, y1 + dy), y0 + min); Object.assign(b, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); }
    place();
  });
  const mark = () => root.querySelectorAll("#edit .box").forEach((b, n) => b.classList.toggle("sel", n === sel));
  const end = (e) => {
    if (!g || e.pointerId !== g.id) return; const d = g; g = null; held = false;
    if (!d.moved && d.ghost !== undefined && sel < 0) { boxes.push(spare.splice(Number(d.ghost), 1)[0]); sel = -1; }
    else if (!d.moved) sel = d.i >= 0 && d.i !== sel ? d.i : d.h ? sel : -1;
    else if (d.act === "new" && (boxes[d.i].w * d.k < 24 || boxes[d.i].h * d.k < 24)) { boxes.splice(d.i, 1); sel = -1; }
    else note = ""; draw();
  };
  root.addEventListener("pointerup", end); root.addEventListener("pointercancel", end);
}

const DO = {
  cam: () => pickFile(true), pick: () => pickFile(false), back, settings: () => { note = ""; go("settings"); }, search: searchAll,
  add: () => { const s = 0.3 * Math.min(img.width, img.height); boxes.push({ x: (img.width - s) / 2, y: (img.height - s) / 2, w: s, h: s }); sel = boxes.length - 1; note = ""; draw(); },
  del: () => { if (sel >= 0) { boxes.splice(sel, 1); sel = -1; draw(); } },
  save: () => { const v = (id) => root.querySelector(id).value.trim(); if (v("#k")) localStorage.setItem("serpKey", v("#k").replace(/\s/g, "")); if (Number(v("#r")) > 0) localStorage.setItem("rate", v("#r")); if (Number(v("#h")) > 0) localStorage.setItem("hot", v("#h")); note = ""; quota = null; refreshQuota(); back(); },
  again: () => { const row = rows[open], q = root.querySelector("#q").value.trim(); if (!q) return; document.activeElement?.blur(); row.done = false; row.r = null; row.state = "กำลังหาราคา…"; draw(); one(row, scanId, q).then(save); },
  retry: async () => { const me = scanId, again = rows.filter((r) => r.r?.errs?.length); again.forEach((r) => { r.done = false; r.r = null; r.state = "รอคิว…"; }); draw(); await lanes(again, 3, (r) => one(r, me)); if (me === scanId) { save(); refreshQuota(); } },
  check: async () => {
    const out = root.querySelector("#chk"), T = [["Mercari", () => mercari.search("フィギュア", "sold", 5).then((l) => l.length)], ["Yahoo Japan", () => yahoo.search("フィギュア", "sold", 5).then((l) => l.length)], ["Google Lens", () => (S.key ? lens.quota(S.key).then((q) => q.left >= 0) : Promise.reject(new Error("ยังไม่ได้ใส่ key")))]];
    out.innerHTML = T.map(([n], i) => `<div id="t${i}" class="wait">${n}</div>`).join(""); await Promise.all(T.map(async ([n, f], i) => { let t; try { t = (await f()) ? `✓ ${n} ใช้ได้` : `✕ ${n} ไม่มีข้อมูลกลับมา (EMPTY)`; } catch (e) { t = `✕ ${e.message}`; } const el = root.querySelector("#t" + i); if (el) { el.className = ""; el.textContent = t; } }));
  },
};
function pickFile(cam) { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; if (cam) i.setAttribute("capture", "environment"); i.style.display = "none"; i.id = cam ? "fcam" : "fpick"; document.getElementById(i.id)?.remove(); document.body.append(i); i.onchange = () => { openPhoto(i.files[0]); i.remove(); }; i.click(); }

export async function start(e) {
  env = e; root = document.getElementById("app");
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = env.urls["style.css"]; await new Promise((r) => { css.onload = css.onerror = r; document.head.append(css); });
  root.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-a]"), s = ev.target.closest("[data-sort]"), r = ev.target.closest("[data-row]") || (screen === "table" && ev.target.closest(".box"));
    if (a) return a.disabled ? null : DO[a.dataset.a](); if (s) { const by = s.dataset.sort; sort = sort.by === by ? { by, dir: -sort.dir } : { by, dir: by === "price" ? -1 : 1 }; return draw(); }
    if (r) { tableY = scrollY; open = Number(r.dataset.row ?? r.dataset.i); go("item"); }
  });
  root.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.matches("[data-row]")) ev.target.click(); });
  root.addEventListener("error", (ev) => { if (ev.target.tagName === "IMG") ev.target.style.visibility = "hidden"; }, true);
  gestures(); addEventListener("resize", () => { if (!g) draw(); });
  window.wawaBack = back; window.wawaIdle = () => screen === "home" && !document.getElementById("fcam") && !document.getElementById("fpick");
  if (!restore()) screen = S.key ? "home" : "settings"; root.innerHTML = VIEW[screen]();
  refreshQuota(); setTimeout(() => workers().all[0].call("load").catch(() => {}), 300); // model ready before the first photo
}
