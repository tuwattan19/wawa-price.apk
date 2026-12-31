// Screens: home -> photo with boxes -> table -> one item. Back walks the same path in reverse.
import { lens, mercari, yahoo, shopPrice, inYen, rested, silent, sheet, photo, large } from "./sources.js";
import { lookup, siteRank, isYen, shopPage, pickLine, judge, seen, mine, closest, shopOf, special, signals, clash, without, sorts, otherSorts, pin, twins, story, storyQuery, storyless, EMPTY, otherHue } from "./engine.js";
import { typeOf, hobbySearch, median } from "./match.js";

const COLORS = ["#1a73e8", "#1e8e3e", "#e8710a", "#a142f4", "#d93025", "#00838f", "#c2185b", "#6d4c41", "#3949ab", "#7c8500", "#ad1457", "#00695c"];
const color = (i) => i < COLORS.length ? COLORS[i] : `hsl(${(i * 137.5) % 360} 70% 38%)`;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const web = (u) => (/^https?:\/\//i.test(u || "") ? esc(u) : "#");
const store = (k, d) => localStorage.getItem(k) ?? d;
const S = { get key() { return store("serpKey", ""); }, get rate() { return Number(store("rate", 0.23)) || 0.23; }, get sheet() { return store("sheet", ""); }, get name() { return store("phone", ""); }, get hot() { return Number(store("hot", HOT)) || HOT; } };
const HOT = 2000; // the first versions wrote their own 3,000 whenever the settings were saved: that one is not a choice, any other number is
if (!localStorage.getItem("hot2")) { if (localStorage.getItem("hot") === "3000") localStorage.removeItem("hot"); localStorage.setItem("hot2", "1"); }
const yen = (n) => `¥${Math.round(n).toLocaleString("en-US")}`, thb = (n) => `฿${Math.round(n * S.rate).toLocaleString("en-US")}`;

let env, root, img = null, boxes = [], spare = [], codes = [], sel = -1, rows = [], sort = { by: "price", dir: -1 }, screen = "home", open = -1, quota = null, scanId = 0, scanning = false, note = "", shot = "", detecting = false, cut = false, scanT = 0, wipe = false;

// ---------- background workers: one finds items, the others compare pictures
function pool(n) {
  const make = () => { const w = new Worker(env.urls["worker.js"], { type: "module" }), wait = new Map(); let id = 0; w.onmessage = (e) => { const p = wait.get(e.data.id); wait.delete(e.data.id); if (p) e.data.err ? p[1](new Error(e.data.err)) : p[0](e.data.ok); }; w.onerror = (e) => { for (const p of wait.values()) p[1](new Error(e.message || "worker")); wait.clear(); };
    const call = (op, data = {}, tr = []) => new Promise((ok, no) => { wait.set(++id, [ok, no]); w.postMessage({ id, op, ...data }, tr); }); call("init", { base: env.base }).catch(() => {}); return { call, get busy() { return wait.size; } }; };
  const all = Array.from({ length: n }, make);
  return { all, one: () => all.reduce((a, b) => (b.busy < a.busy ? b : a)) };
}
let W; const workers = () => (W ||= pool(Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 2))));
const cmp = { ref: (key, blob) => Promise.all(workers().all.map((w) => w.call("ref", { key, blob }))), same: (key, blob) => workers().one().call("same", { key, blob }), closer: (key, blob) => workers().one().call("closer", { key, blob }), drop: (key) => workers().all.forEach((w) => w.call("drop", { key }).catch(() => {})) };

// ---------- pictures
const crop = (b, side, q = 0.88) => new Promise((ok, no) => {
  const s = Math.min(1, side / Math.max(b.w, b.h)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(b.w * s)); c.height = Math.max(1, Math.round(b.h * s));
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height); c.toBlob((o) => (o ? ok(o) : no(new Error("crop"))), "image/jpeg", q);
});
const jpeg = async (blob, side) => { const b = await createImageBitmap(blob), k = Math.min(1, side / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); b.close(); return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.88)); };
const dataUrl = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });

/** Barcodes are read off the full photo: their bars are too thin in the shrunk one. A photo without any is the usual case. */
async function readCodes(full) {
  const s = Math.min(1, 3200 / Math.max(full.width, full.height)), bmp = await createImageBitmap(full, { resizeWidth: Math.round(full.width * s), resizeHeight: Math.round(full.height * s), resizeQuality: "high" });
  return workers().all.at(-1).call("codes", { bmp }, [bmp]);
}
/** The one product barcode inside this box. Books carry a second one for the price; two different ones are two things in one box. */
const janOf = (b) => { const l = codes.filter((c) => !/^19[12]/.test(c.code) && c.x > b.x && c.x < b.x + b.w && c.y > b.y && c.y < b.y + b.h); return new Set(l.map((c) => c.code)).size === 1 ? l[0].code : ""; };
/** Two looks at two sizes, each in its own worker: small things need the fine one, large ones the coarse one. */
async function findItems() {
  const w = workers().all, look = async (n, size) => { const bmp = await createImageBitmap(img); return w[n].call("look", { bmp, size }, [bmp]); };
  const [a, b] = await Promise.all([look(1, 384).catch(() => look(0, 384)), look(0, 640)]), bmp = await createImageBitmap(img);
  return w[0].call("choose", { bmp, all: [...a, ...b] }, [bmp]);
}
async function openPhoto(file) {
  if (!file) return; const me = ++scanId; note = ""; sel = -1; boxes = []; spare = []; codes = []; rows = []; let looking, reading = [];
  if (shot) URL.revokeObjectURL(shot); shot = URL.createObjectURL(file); img = null; detecting = true; go("photo"); // the photo itself is on screen at once; making it ready takes a phone a second or more
  try {
    // shrink once: phone photos are 12+ megapixels, and 2000 px keeps every item sharp enough for Lens
    const full = await createImageBitmap(file, { imageOrientation: "from-image" }), s = Math.min(1, 2000 / Math.max(full.width, full.height)), c = document.createElement("canvas");
    c.width = Math.round(full.width * s); c.height = Math.round(full.height * s); const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(full, 0, 0, c.width, c.height); if (me !== scanId) return full.close(); c.url = shot; reading = readCodes(full).catch(() => []); reading.then(() => full.close()); img = c; looking = findItems(); looking.catch(() => {}); // starts while the picture for the screen is still being made
  } catch { if (me !== scanId) return; detecting = false; shot = ""; note = "เปิดรูปนี้ไม่ได้ ลองรูปอื่น (PHOTO)"; return go("home"); }
  draw(); known.sync(true); // what another phone put in the table a moment ago counts too
  try {
    const found = await Promise.race([looking, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 60000))]);
    if (me !== scanId) return; const mine = boxes; // boxes drawn by hand while waiting stay
    const px = ([a, b, c2, d]) => ({ x: a * img.width, y: b * img.height, w: (c2 - a) * img.width, h: (d - b) * img.height }); boxes = [...found.items.map(px), ...mine]; spare = found.spare.map(px);
    const read = await Promise.race([reading, new Promise((r) => setTimeout(r, 15000, []))]); if (me !== scanId) return;
    codes = read.map((c) => ({ code: c.code, x: c.x * img.width, y: c.y * img.height, w: c.w * img.width }));
    // a close-up of the barcode side may show nothing that looks like a thing
    for (const c of codes) if (!boxes.some((b) => c.x > b.x && c.x < b.x + b.w && c.y > b.y && c.y < b.y + b.h)) { const w = Math.min(img.width, c.w * 1.8), x = Math.max(0, Math.min(img.width - w, c.x - w / 2)), h = Math.min(img.height, w), y = Math.max(0, Math.min(img.height - h, c.y - h / 2)); boxes.push({ x, y, w, h }); }
    if (!boxes.length) note = "ไม่เห็นสิ่งของชัดๆ ลากนิ้วบนรูปเพื่อตีกรอบเอง";
  } catch (e) { if (me !== scanId) return; note = `หากรอบเองไม่สำเร็จ ลากนิ้วบนรูปเพื่อตีกรอบ (BOX ${String(e.message).slice(0, 40)})`; }
  detecting = false; if (screen === "photo") draw();
}

// ---------- search
async function searchAll() {
  if (!S.key) { note = "ใส่ SerpApi key ก่อน (ครั้งเดียวพอ)"; return go("settings"); }
  scanT = Date.now(); const me = ++scanId, list = boxes.length ? boxes : [{ x: 0, y: 0, w: img.width, h: img.height }]; sel = -1; note = ""; open = -1; sort = { by: "price", dir: -1 }; scanning = true; fromPast = false; fromTodo = "";
  rows = list.map((b, i) => ({ i, b, jan: janOf(b), state: "รอคิว…", done: false, r: null, thumb: "" })); go("table");
  await Promise.all(rows.map(async (row) => { row.thumb = await dataUrl(await crop(row.b, 240, 0.8)); row.mini = await dataUrl(await crop(row.b, 160, 0.7)); }));
  draw(); if (rows.some((r) => !r.done)) await lanes(rows, 5, (row) => one(row, me));
  // one listing that Lens named and the site refused twice (page) is only reported: going round again took three times as long and brought nothing
  // a slow line drops a page now and then: ask once more for what is missing (what did arrive is remembered, and Lens is not asked again)
  for (let k = 0; k < 2 && me === scanId; k++) {
    const miss = rows.filter((r) => (r.keep || r.r?.via === "jan") && r.r?.errs?.some((e) => !e.page)); if (!miss.length || (k && miss.every((r) => r.r.errs.every((e) => silent(e.site))))) break;
    await new Promise((r) => setTimeout(r, k ? 8000 : 1500)); rested(); miss.forEach((r) => { r.done = false; r.again = true; r.state = "ขอข้อมูลที่ยังขาด…"; }); draw(); await lanes(miss, 2, (row) => one(row, me));
  }
  if (me !== scanId) return; scanning = false; draw(); save(); refreshQuota();
}
/** What makers, news and official shops say about it: one search of the monthly allowance, so only when the owner asks for it. */
async function tell(row, me) {
  const r = row.r; if (!r || r.status === undefined || (row.story && row.story.no !== "err" && !row.story.at)) return; if (storyless(r)) { row.story = { no: "wide" }; return draw(); }
  const t = (row.story = { no: "wait" }); draw(); let got; try { got = story(r, await lens.web(storyQuery(r), S.key)); if (quota) quota.left = Math.max(0, quota.left - 1); learn(r, got); } catch (e) { got = { no: "err", msg: e.message }; }
  if (me === scanId && row.story === t) { row.story = got; draw(); }
}
async function lanes(list, n, fn) { let at = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (at < list.length) await fn(list[at++]); })); }
async function one(row, me, query = "") {
  const live = () => me === scanId; if (!live()) return;
  try {
    const [blob, small] = await Promise.all([crop(row.b, 1000), crop(row.b, 400, 0.85)]); row.big ||= await dataUrl(small);
    if (!query && !row.keep && !row.fresh) {
      let k = null; try { row.sig ||= await workers().one().call("sign", { blob: small }); k = await known.find(row.sig, small); } catch { /* searched as usual */ } if (!live()) return;
      if (k) { Object.assign(row, { oid: k.id, loose: k.loose, old: k.t, oldPic: k.pic, by: k.by, set: k.own, r: k.r, pin: k.pin, packs: k.packs, memo: k.memo, none: k.none, kind: k.kind, no: k.no, story: k.story, done: true }); return draw(); }
    }
    if (!query && !row.keep && !row.jan && !row.fresh) { const k = await picks.find(small); if (!live()) return; if (k) Object.assign(row, { keep: k.lens, mem: k.id, memT: k.t, pin: k.pin, packs: k.packs, memo: k.memo }); }
    const r = await lookup({ blob, small, key: S.key, cmp, query, jan: row.jan, deep: rows.length < 5, matches: row.keep, onStep: (t) => { if (live()) { row.state = t; draw(); } }, onPart: (p) => { if (live() && !row.again) { row.r = { ...p, lens: query ? row.keep || [] : p.lens }; draw(); } } });
    if (!live()) return; if (query) r.lens = row.keep || []; if (row.fresh && row.pin?.length) row.pin = row.pin.filter((u) => r.list.some((i) => i.url === u) || r.lens.some((m) => m.link === u)); // a pick made before holds for as long as its page still turns up
    row.r = pinned(row, trimmed(row, r)); if (r.via && r.via !== "jan") row.keep = r.lens;
  } catch (e) { if (!live()) return; row.r = { status: "none", title: "", list: [], lens: [], errs: [{ message: `ค้นไม่สำเร็จ (APP ${String(e.message).slice(0, 60)})` }] }; }
  row.done = true; if (!row.story) row.story = recall(row.r); draw(); fill(row, live); if (row.pin?.length) { if (row.fresh) for (const u of row.pin) priced(row, u); gather(row); }
}
/** The pages with the closest pictures are what the owner judges by, so their prices are read without waiting for a tap. */
async function fill(row, live) {
  const r = row.r; if (mine(r) || row.old) return; const l = r.lens.filter((m, n) => (m.same || n < 6) && shopPage(m) && !isYen(m) && !m.ask);
  await Promise.all(l.map((m) => ask(m).then(() => { if (live() && row.r === r) draw(); }, () => {}))); if (l.length && live() && row.r === r && rows.every((x) => x.done)) save();
}
const refreshQuota = () => S.key && lens.quota(S.key).then((q) => { quota = q; draw(); }, () => {});

const load = (k) => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
/** Month and year a sale ended: an old price must not pass for today's. Rakuma and most shops do not say. */
const when = (i) => (i.sold && i.at ? new Date(i.at).toLocaleDateString("th-TH-u-ca-gregory", { month: "short", year: "numeric" }) : "");
const dmy = (t) => new Date(t).toLocaleDateString("th-TH-u-ca-gregory", { day: "numeric", month: "short", year: "numeric" });

// ---------- the same thing seen before: known by listings whose picture matched, never by a similar name alone
const faces = (r) => (r.list || []).filter((i) => i.sure && !i.lot && !i.other).slice(0, 15).map((i) => i.url);
const alike = (a, b) => { const n = a.filter((u) => b.includes(u)).length; return n > 0 && n >= Math.min(2, a.length, b.length); }; // a scarce item may have one listing in all
/** What a story search found is remembered, so the same item photographed again costs nothing. */
function learn(r, t) { const q = storyQuery(r); put("tales", [{ at: Date.now(), q, who: faces(r), t }, ...load("tales").filter((x) => x.q !== q)].slice(0, 200)); }
function recall(r) { if (!r.query || storyless(r)) return null; const q = storyQuery(r), who = faces(r), l = load("tales"), x = l.find((x) => x.q === q) || l.find((x) => alike(x.who, who)); return x ? { ...x.t, at: x.at } : null; }

// ---------- the owner's table: only what is ticked, kept on the phone and passed on to the owner's own Google Sheet
// real prices from the web come first and the owner decides (26 Dec 2026); the middle price worked out by the app stands at the back. MID = its first form, two columns, hidden in a sheet that has them
const HEAD = ["รูป", "วันที่", "ของแบบไหน", "ระดับ", "เก็บเพราะอะไร", "ช่วงราคา ¥", "ขายแล้ว กี่ชิ้น", "ยังขายอยู่ ถูกสุด ¥", "ยังขายอยู่ กี่ชิ้น", "หลักฐาน", "ส่องซ้ำไหม", "ราคาที่ตั้งขายจริง", "ประกาศ 1", "ประกาศ 2", "ประกาศ 3", "สภาพตามประกาศ", "ประวัติ", "ส่องใน Mercari", "ส่องใน Yahoo", "ชื่อสินค้า", "ราคากลาง ¥ (฿)", "ลิงก์สำหรับมือถือ", "รหัส"], MID = ["ราคากลาง ¥", "ราคากลาง ฿"], OWN = ["ราคาที่ตั้งขายจริง"], BLANK = { "ราคาที่ตั้งขายจริง": "ยังไม่ตั้งราคา" };
// how the sheet looks is sent along, so it can change without the owner touching the script; plain on purpose, no colours
const LOOKS = 2, LOOK = { headFill: "#eeeeee", freeze: 1, rowHeight: 100, hide: MID, width: { "รูป": 110, "วันที่": 62, "ของแบบไหน": 110, "ระดับ": 130, "เก็บเพราะอะไร": 280, "ช่วงราคา ¥": 100, "ขายแล้ว กี่ชิ้น": 110, "ยังขายอยู่ ถูกสุด ¥": 85, "ยังขายอยู่ กี่ชิ้น": 70, "หลักฐาน": 100, "ส่องซ้ำไหม": 90, "ราคาที่ตั้งขายจริง": 110, "ประกาศ 1": 150, "ประกาศ 2": 150, "ประกาศ 3": 150, "สภาพตามประกาศ": 150, "ประวัติ": 160, "ชื่อสินค้า": 260, "ราคากลาง ¥ (฿)": 90, "ลิงก์สำหรับมือถือ": 180 }, format: { "ราคาที่ตั้งขายจริง": "#,##0" }, bold: ["ระดับ"], align: { "วันที่": "center", "ระดับ": "center", "ยังขายอยู่ กี่ชิ้น": "center" } };
const dayId = (t) => "day-" + new Date(t).toLocaleDateString("sv-SE"), band = (t) => ({ id: dayId(t), band: "ส่องวันที่ " + dmy(t), fill: "#dddddd", cells: { "วันที่": "ส่องวันที่ " + dmy(t) } }); // cells: for a sheet still on the first script
let kept = load("kept"), gone = load("gone"), sending = false, sendErr = "", full = false, later;
const idOf = (row, t = scanT) => row.oid || `${t.toString(36)}-${row.i + 1}`, timeOf = (row, t = scanT) => row.old || t; // oid = its row in the table: the same thing keeps one row for good (31 Dec 2026)
const before = (row, t = scanT) => { const r = row.r || {}, who = faces(r); return kept.find((k) => k.id !== idOf(row, t) && k.t !== t && (alike(k.who, who) || (k.q && k.q === r.query && mine(r) && !storyless(r)))); };
/** Only what is certain goes into the table by itself (31 Dec 2026): a picture that matched, or the owner's own pick. Without one the owner says which it is, or that none is. What was looked up but not settled is remembered apart, so a second look costs nothing. */
const certain = (row) => mine(row.r) && !row.r.recolor && (row.r.status !== "est" || row.r.from === "line" || asks(row).length > 0), failed = (row) => !!row.r.errs?.length && !row.r.lens.length && !mine(row.r), byApp = (row) => row.done && !row.old && (certain(row) || !!row.none), ticked = (row) => row.tick ?? byApp(row);
/** The kinds the owner still has to choose from. */
const asks = (row) => (!row.kind && !row.pin?.length && row.r?.base ? sorts(row.r) : []);
/** The level as the table keeps it: an unsettled item always says which way it points, or that nothing tells. */
function levelOf(row) {
  const r = row.r, j = judge(r, S.hot);
  return j.k === "high" ? LEVEL.high : j.k === "low" && !special(r, S.hot, row.story).length ? LEVEL.low : LEVEL[leanOf(r, j)];
}
/** What the level rests on, in a word or two. */
const baseOf = (r) => r.from === "pin" ? (r.price ? (r.pack ? "เลือกเอง ขายรวม" : "เลือกเอง") : "") : !mine(r) ? (kin(r).length ? "ชุดเดียวกัน" : "") : r.status === "real" || r.status === "sale" || r.from === "photo" ? (r.recolor ? "ตัวคนละสี" : "ตัวตรง") : "";
/** The owner's own words for it (26 Dec 2026), the same on every screen and in the table. */
const LEVEL = { high: "แพง", low: "ถูก", dear: "ต้องดูเอง เอียงไปทางแพง", cheap: "ต้องดูเอง เอียงไปทางถูก", none: "ต้องดูเอง ข้อมูลไม่พอ" };
/** Which way an unsettled item points; only listings of the very item may say so, or else pieces of its own set. */
const kin = (r) => (r.list || []).filter((i) => i.kin && i.price);
const leanOf = (r, j) => !mine(r) ? (kin(r).length && r.from !== "pin" ? (median(kin(r)) >= S.hot ? "dear" : "cheap") : "none") : j.by === "lack" || !j.lean ? "none" : { up: "dear", down: "cheap", low: "cheap" }[j.k] || { high: "dear", low: "cheap" }[j.lean] || (r.price >= S.hot ? "dear" : "cheap");
/** What kind of thing it is, in Thai: whoever reads the table later may not know the Japanese name. */
const THING = { 色紙: "กระดาษแข็งลายภาพ", タペストリー: "ผ้าแขวน", 缶バッジ: "เข็มกลัด", コースター: "ที่รองแก้ว", アクリル: "อะคริลิก", ポストカード: "โปสการ์ด", ブロマイド: "ภาพถ่าย", クリアファイル: "แฟ้มใส", ぬいぐるみ: "ตุ๊กตาผ้า", フィギュア: "ฟิกเกอร์", 同人誌: "โดจินชิ", キーホルダー: "พวงกุญแจ", タオル: "ผ้าขนหนู", 抱き枕: "หมอนข้าง", カード: "การ์ด", CD: "แผ่น CD หรือ DVD", Tシャツ: "เสื้อ" };
/** Product lines the owner knows by brand: [words in the name, what it is, line, maker]. The first that fits wins. */
const MADE = [[/超像可動/, "ฟิกเกอร์จุดขยับ", "Super Action Statue", "Medicos"], [/s\.?\s?h\.?\s?figuarts|フィギュアーツ|真骨彫/i, "ฟิกเกอร์จุดขยับ", "S.H.Figuarts", "Bandai"], [/figma/i, "ฟิกเกอร์จุดขยับ", "figma", "Max Factory"], [/mafex/i, "ฟิกเกอร์จุดขยับ", "MAFEX", "Medicom Toy"], [/リボルテック|revoltech/i, "ฟิกเกอร์จุดขยับ", "Revoltech", "Kaiyodo"], [/robot魂|ロボット魂/i, "หุ่นจุดขยับ", "Robot Spirits", "Bandai"], [/metal\s?build/i, "หุ่นจุดขยับ", "Metal Build", "Bandai"], [/play\s?arts|プレイアーツ/i, "ฟิกเกอร์จุดขยับ", "Play Arts", "Square Enix"], [/超合金/, "หุ่นโลหะ", "Chogokin", ""],
  [/moderoid/i, "โมเดลต้องประกอบเอง", "MODEROID", "Good Smile"], [/ガンプラ/, "โมเดลต้องประกอบเอง", "Gunpla", "Bandai"], [/ガレージキット/, "โมเดลต้องประกอบเอง", "Garage Kit", ""], [/プラモ/, "โมเดลต้องประกอบเอง", "", ""], [/ねんどろ|nendoroid/i, "ฟิกเกอร์ตัวเล็กหัวโต", "Nendoroid", "Good Smile"], [/pop\s?up\s?parade/i, "ฟิกเกอร์ตั้งโชว์", "Pop Up Parade", "Good Smile"], [/p\.o\.p|portrait\.?\s?of/i, "ฟิกเกอร์ตั้งโชว์", "P.O.P", "MegaHouse"], [/ワンコイングランデ/, "ฟิกเกอร์ขนาดเล็ก", "One Coin Grande", "Kotobukiya"],
  [/luminasta|ルミナスタ/i, "ฟิกเกอร์จากตู้คีบ", "Luminasta", "Sega"], [/grandista|グランディスタ/i, "ฟิกเกอร์จากตู้คีบ", "Grandista", "Banpresto"], [/q\s?posket/i, "ฟิกเกอร์จากตู้คีบ", "Q posket", "Banpresto"], [/espresto/i, "ฟิกเกอร์จากตู้คีบ", "Espresto", "Banpresto"], [/bicute/i, "ฟิกเกอร์จากตู้คีบ", "BiCute", "FuRyu"], [/ぬーどるストッパー/, "ฟิกเกอร์จากตู้คีบ", "Noodle Stopper", "FuRyu"], [/coreful/i, "ฟิกเกอร์จากตู้คีบ", "Coreful", "Taito"], [/ワールドコレクタブル|ワーコレ/, "ฟิกเกอร์ขนาดเล็ก", "World Collectable", "Banpresto"]];
/** The kind of goods and its line. While no listing matched, similar names prove nothing: they once made a coaster a badge. */
function thingOf(row, r = row.r) {
  if (row.kind) return THING[row.kind] || row.kind; const ask = asks(row); if (ask.length) return ask.map((k) => THING[k] || k).join(" หรือ ");
  const own = mine(r), n = `${r.title || ""} ${r.from === "pin" ? "" : r.query || ""}`.normalize("NFKC"), kind = (r.from !== "pin" && THING[r.type]) || THING[typeOf(n)], fig = !kind || kind === "ฟิกเกอร์", m = own && fig && MADE.find(([re]) => re.test(n));
  if (m) return [m[1], m[2] && `${m[2]}${m[3] ? ` (${m[3]})` : ""}`].filter(Boolean).join(" "); const t = own && fig && /可動/.test(n) ? "ฟิกเกอร์จุดขยับ" : kind === "ฟิกเกอร์" && own && /くじ/.test(n) ? "ฟิกเกอร์จากจับฉลาก Kuji" : kind;
  return own && t ? t : "ไม่แน่ใจ";
}
const plain = (s) => String(s ?? "").replace(/[\t\r]+/g, " ").replace(/^(?=[=+\-@])/, "'"); // a listing title must never run as a formula
/** Listings of the very item, one piece each: the only ones that count in the table. */
const itself = (r) => r.list.filter((i) => i.price && !i.lot && !i.other && (i.sure || i.look) && !(i.pack && !r.pack) && (!i.recolor || r.recolor));
const scanOf = (id) => parseInt(id, 36); // an id begins with the time of the scan that made it
function cellsOf(row, at = scanT) {
  const r = row.r, own = mine(r), j = judge(r, S.hot), sp = special(r, S.hot, row.story), t = row.story, q = encodeURIComponent(r.query || r.title || "");
  const all = own ? r.list.filter((i) => !i.lot && !i.other && (near(i) < 1 || i.used)).sort((a, b) => near(a) - near(b)) : [], best = all.filter((i) => near(i) === near(all[0])), off = (i) => Math.abs(i.price - (r.price || i.price));
  const past = best.some((i) => i.sold) ? best.filter((i) => i.sold) : all.filter((i) => i.used && i.sold), show = [...past.sort((a, b) => boxed(a) - boxed(b) || off(a) - off(b)).slice(0, 2), ...all.filter((i) => !i.sold && i.url === r.sale?.url)];
  const only = own ? itself(r) : [], went = only.filter((i) => i.sold).sort((a, b) => a.price - b.price), now = only.filter((i) => !i.sold), span = (p) => (p.length ? (p[0] < p[p.length - 1] ? `${yen(p[0])} ถึง ${yen(p[p.length - 1])}` : yen(p[0])) : ""), low = now.reduce((a, b) => (!a || b.price < a.price ? b : a), null), marks = {}; best.slice(0, 40).forEach((i) => stateOf(i).forEach(([w]) => (marks[w] = (marks[w] || 0) + 1)));
  // who took it and why comes first, then what the app saw at that moment; advice meant for the screen is left out
  const byHand = row.tick !== undefined || !!row.saw, again = before(row, at), odd = [...sp.map((x) => SPECIAL[x.k](x)[1]), r.errs?.length && j.by !== "lack" ? "ข้อมูลบางเว็บยังไม่ครบ" : ""].filter(Boolean);
  const reason = [!byHand ? (j.k === "high" ? "แอปเก็บให้ เพราะราคาสูง" : "แอปเก็บให้อัตโนมัติ") : row.saw ? "ส่องเองแล้วเจอราคาสูง" : "ส่องเองแล้วตัดสินใจเอามา", ...new Set([(byHand ? "ตอนส่องแอปบอกว่า " : "") + factOf(r), ...odd, row.pin?.length && row.memo && `โน้ต: ${plain(row.memo)}`, row.old ? `ราคาจากตารางที่ส่องไว้เมื่อ ${dmy(row.old)}` : again && `เคยเก็บของแบบเดียวกันไว้แล้วเมื่อ ${dmy(again.t)}`].filter(Boolean))].join("\n");
  const link = (i) => i && { u: i.url, t: `${i.sold ? "ขายแล้ว" : "ยังขายอยู่"} ${yen(i.price)}${when(i) ? ` ${when(i)}` : ""} ${SRC[i.src] || siteName({ site: i.site || "", link: i.url })}${i.pack ? " ขายรวมหลายชิ้น" : ""}${stateOf(i).map(([w]) => " " + w).join("")}` }, by = own ? show.map(link) : closest(r).map(({ m, set, pin }) => ({ u: m.link, t: `${pin ? "ตัวที่เลือกเอง" : "หน้าตาคล้าย"} ${[isYen(m) ? yen(m.price) : "", stateL(m), set ? "ขายรวมหลายชิ้น" : "", siteName(m)].filter(Boolean).join(" ")}` }));
  return { "วันที่": `${new Date(at).toLocaleDateString("th-TH-u-ca-gregory", { day: "numeric", month: "short" })}\n${new Date(at).toTimeString().slice(0, 5)}`, "ของแบบไหน": thingOf(row), "ระดับ": levelOf(row) + (baseOf(r) ? ` (${baseOf(r)})` : ""), "เก็บเพราะอะไร": reason, "หลักฐาน": !own ? "ไม่เจอตัวตรง" : { pin: "เลือกเองจากรูป", line: "เลือกรุ่นเอง", }[r.from] || (r.recolor ? "ลายตรง คนละสี" : "รูปตรง"),
    "ช่วงราคา ¥": span(only.map((i) => i.price).sort((a, b) => a - b)) + (r.pack ? " (ขายรวม)" : ""), "ขายแล้ว กี่ชิ้น": !own ? "" : !went.length ? "ไม่พบ" : `${went.length} ชิ้น\n${went.length > 3 ? span(went.map((i) => i.price)) : went.map((i) => yen(i.price) + (when(i) ? ` (${when(i)})` : "")).join("\n")}`, "ยังขายอยู่ กี่ชิ้น": own ? now.length : "", "ยังขายอยู่ ถูกสุด ¥": low ? { u: low.url, t: yen(low.price) } : own ? "ไม่พบ" : "", "ราคากลาง ¥ (฿)": own ? `${yen(r.price)} (${thb(r.price)})` : "", "ลิงก์สำหรับมือถือ": by[0]?.u || "", "สภาพตามประกาศ": Object.entries(marks).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", "), "ส่องซ้ำไหม": byHand ? "ส่องเองแล้ว" : odd.length || !/high|low/.test(j.k) ? "ควรส่องซ้ำ" : "ไม่จำเป็น",
    "ประวัติ": t?.no === "err" ? "ค้นไม่สำเร็จ" : storyless(r) && !t?.facts ? (r.query ? "ค้นไม่ได้ รู้แค่ชื่อกว้างๆ" : "ค้นไม่ได้ ไม่รู้ชื่อสินค้า") : !t || t.no ? "ไม่ได้ค้น" : `${t.pages?.length || t.facts?.length ? "พบ: " : ""}${[{ few: "ลิมิเต็ด มีจำนวนจำกัด", many: "ไม่ใช่ของจำนวนจำกัด", both: "มีส่วนที่จำกัด แต่ก็มีขายทั่วไป" }[t.side], ...(t.facts || []).map((f) => TELL[f.k])].filter(Boolean).join(", ") || `${t.pages?.length ? "ผู้ผลิตหรือร้านไม่ได้บอกว่ามีจำกัด" : "ไม่พบ"}${r.about?.includes("limited") ? " แต่ผู้ขายเขียนว่าเป็นลิมิเต็ด" : ""}`}`, "ชื่อสินค้า": plain(r.title || r.query).replace(/\n+/g, " ") || "ไม่รู้ว่าคืออะไร",
    "ส่องใน Mercari": q && { u: `https://jp.mercari.com/search?keyword=${q}`, t: "เปิด Mercari" }, "ส่องใน Yahoo": q && { u: `https://auctions.yahoo.co.jp/search/search?p=${q}`, t: "เปิด Yahoo" }, "ประกาศ 1": by[0] || "", "ประกาศ 2": by[1] || "", "ประกาศ 3": by[2] || "" };
}
/** The 14 columns of the sheet from script 4 on (31 Dec 2026). Prices and dates are real numbers with their own look, so any heading sorts them; what was not found counts as 0 and an unsettled thing stays empty, which every sort puts last. */
const mon = (i) => new Date(i.at).toLocaleDateString("th-TH-u-ca-gregory", { month: "short", year: "2-digit" }), money = (n, tail = "") => ({ n: Math.round(n), f: `"${yen(n)} (${thb(n)})${tail && ` ${tail}`}"` }), NONE = { n: 0, f: '"ไม่พบ"' };
/** Who says that this is the thing, so the owner knows which prices to trust more: the same words in the table and on the card. */
const sureOf = (row) => asks(row).length ? "ยังไม่ได้เลือกแบบ" : row.r.from === "pin" ? "คุณเลือกเอง" : certain(row) ? "แอปเจอเอง" : mine(row.r) && row.r.recolor ? "ลายตรง คนละสี" : row.none ? "ยังไม่ยืนยัน ดูแล้วไม่มีตัวไหนใช่" : "ยังไม่ยืนยัน";
/** What it really sold for, as the owner laid it out (31 Dec 2026): how many with the lowest and the highest, how many in each band of prices, then every sale from the newest to the oldest, so the way the price moves over the years shows. Seven lines at most, more would be cut off by the height of a row: what is left out is counted, with how far back it goes.
 *  l = [{price, at}], n = how many were sold in all, when not every price is known. */
function soldText(l, n = l.length) {
  const wide = (t) => [...t].reduce((w, c) => w + (/\p{M}/u.test(c) ? 0 : /[.,() ]/.test(c) ? 3.5 : 6.7), 0), pack = (a) => a.reduce((o, x) => { const two = o.length ? `${o[o.length - 1]}, ${x}` : ""; if (two && !two.slice(o[o.length - 1].length + 2).includes(", ") && !o[o.length - 1].includes(", ") && wide(two) < 180) o[o.length - 1] = two; else o.push(x); return o; }, []);
  const all = [...l].sort((a, b) => (b.at || 0) - (a.at || 0)), day = (x) => (x.at ? mon(x) : "ไม่ทราบวันที่"), p = all.map((x) => x.price), low = Math.min(...p), top = Math.max(...p), num = (v) => v.toLocaleString("en-US");
  const head = `${n} ชิ้น${top > low ? ` ต่ำสุด ${yen(low)} สูงสุด ${yen(top)}` : ""}`, edge = [0, 500, 1000, 2000, 3000, 5000, 10000, 20000, 30000, 50000, 100000, Infinity];
  let band = n > 3 && n === l.length ? edge.slice(1).map((to, k) => ({ from: Math.max(edge[k] + 1, low), to: Math.min(to, top), c: p.filter((v) => v > edge[k] && v <= to).length })).filter((b) => b.c) : [];
  while (band.length > 3) { const k = band.slice(1).reduce((m, b, x) => (b.c + band[x].c < band[m].c + band[m + 1].c ? x : m), 0); band.splice(k, 2, { from: band[k].from, to: band[k + 1].to, c: band[k].c + band[k + 1].c }); } // the two that hold the fewest become one
  const top2 = [head, ...pack(band.length > 1 ? band.map((b) => `¥${num(b.from)}${b.to > b.from ? `-${num(b.to)}` : ""} ${b.c} ชิ้น`) : [])], room = 6 - top2.length, full = all.map((x) => `${yen(x.price)} (${thb(x.price)}) ${day(x)}`), brief = all.map((x) => `${yen(x.price)} ${day(x)}`);
  let k = all.length, list = full; if (k > room) for (list = pack(brief); list.length > room; list = pack(brief.slice(0, k))) k--;
  const out = all.slice(k), old = out.filter((x) => x.at).pop(), more = n > l.length ? ` อีก ${n - l.length} ชิ้นไม่ได้เก็บราคาไว้` : out.length ? ` อีก ${out.length} ชิ้น${old ? `ถึง ${mon(old)}` : "ไม่ทราบวันที่"}` : "";
  return [...top2, ...(n > 1 ? [`ใหม่ไปเก่า${more}`] : []), ...list].join("\n");
}
/** One line of what the sales say, under the level: the narrowest range that holds most of them, with the count, so it can be checked against the list. What is on sale has its own column: here too it made the cell too full. */
function mostly(l) {
  if (l.length < 4) return "ข้อมูลน้อย";
  const p = l.map((x) => x.price).sort((a, b) => a - b), n = Math.ceil(p.length * 0.6); let at = 0; for (let k = 1; k + n <= p.length; k++) if (p[k + n - 1] - p[k] < p[at + n - 1] - p[at]) at = k;
  const low = p[at], top = p[at + n - 1], c = p.filter((v) => v >= low && v <= top).length; return `ขาย ${c} ใน ${p.length} ชิ้น\n${yen(low)}${top > low ? `-${top.toLocaleString("en-US")}` : ""}`;
}
/** The cheapest one on sale, with how many are on sale now. A number wider than its column may not show at all, so a long one goes without the brackets. */
const cheapest = (low, n) => ({ n: Math.round(low), f: `"${low < 10000 ? `${yen(low)} (${thb(low)}) ${n} ชิ้น` : low < 100000 ? `${yen(low)} ${thb(low)} ${n} ชิ้น` : `${yen(low)} ${n} ชิ้น`}"` });
function rowOf(row, at) {
  const r = row.r, ask = asks(row).length > 0, own = mine(r) && !ask, c = cellsOf(row, at), only = own ? itself(r) : [], went = only.filter((i) => i.sold).sort((a, b) => b.price - a.price), now = only.filter((i) => !i.sold).map((i) => i.price), last = went.filter((i) => i.at).sort((a, b) => b.at - a.at)[0] || (went.length === 1 ? went[0] : null), cell = (l, v) => (l ? v() : own ? NONE : "");
  return { "วันที่": { t: at, f: `"${new Date(at).toLocaleDateString("th-TH-u-ca-gregory", { day: "numeric", month: "short", year: "2-digit" })}"` }, "ของแบบไหน": c["ของแบบไหน"], "ระดับ": ask ? LEVEL.none : levelOf(row) + (own ? `\n${mostly(went)}` : ""), "ขายแล้ว แพงสุด": cell(went.length, () => money(went[0].price)), "ขายล่าสุด": went.length && !last ? "" : cell(last, () => money(last.price, last.at ? mon(last) : "")),
    "ขายแล้ว กี่ชิ้น": cell(went.length, () => soldText(went)), "ยังขายอยู่ ถูกสุด": cell(now.length, () => cheapest(Math.min(...now), now.length)), "ยังขายอยู่ แพงสุด": cell(now.length, () => money(Math.max(...now))),
    "ยืนยันแล้วหรือยัง": sureOf(row), "ชื่อสินค้า": c["ชื่อสินค้า"], "ลิงก์สำหรับมือถือ": c["ลิงก์สำหรับมือถือ"], "ส่องจากเครื่องไหน": plain((row.old ? row.by : S.name) || ""),
    ...Object.fromEntries(["เก็บเพราะอะไร", "ช่วงราคา ¥", "ยังขายอยู่ กี่ชิ้น", "หลักฐาน", "ส่องซ้ำไหม", "ประกาศ 1", "ประกาศ 2", "ประกาศ 3", "สภาพตามประกาศ", "ประวัติ", "ราคากลาง ¥ (฿)", "ส่องใน Mercari", "ส่องใน Yahoo"].map((h) => [h, c[h]])) };
}
const lineFor = (row, id, t, cells) => ({ id, now: rowOf(row, t), scan: scanOf(id), t, pic: row.mini || row.thumb, who: faces(row.r), q: row.r.query, price: (mine(row.r) && row.r.price) || null, cells, sent: false });
/** Brings the table in line with the ticks. Called whenever a result settles or a tick changes. */
function keep(list = rows, base = scanT) {
  for (const row of list) {
    if (!row.done || !row.r) continue; const id = idOf(row, base), t = timeOf(row, base), at = kept.findIndex((k) => k.id === id); if (at >= 0 && kept[at].t > t) continue; // looked at again since: this older answer does not cover the newer one
    if (row.old && row.tick === undefined) continue; // shown from the table, nothing changed
    if (!ticked(row)) {
      if (!row.oid || row.loose) { if (at >= 0) { kept.splice(at, 1); gone.push(id); known.forget(id); } if (!failed(row)) known.put(row, id, t, true).catch(() => {}); continue; }
      if (at < 0 || kept[at].t !== t) continue; // it has a row already: that stays as it was until the owner says what the new answer is. Only an answer of this very scan, now called wrong, is taken back
    }
    const cells = cellsOf(row, t), old = kept[at], line = lineFor(row, id, t, cells), same = old && old.t === t && JSON.stringify([old.cells, old.now]) === JSON.stringify([cells, line.now]);
    if (!same) { if (at >= 0) kept[at] = line; else kept.push(line); gone = gone.filter((g) => g !== id); }
    known.put(row, id, t).catch(() => {});
  }
  store2();
}
function store2() {
  while (kept.length > 300 && S.sheet && kept[0].sent) kept.shift(); // already safe in the sheet
  if (!S.sheet) gone = []; // never sent, so nothing to take back
  full = !put("kept", kept); put("gone", gone); send();
}
const forSheet = (k, now) => ({ id: k.id, t: k.t, only: k.only || undefined, pic: k.pic, cells: Object.fromEntries(Object.entries(now ? k.now : k.cells).map(([h, v]) => [h, v?.u ? `=HYPERLINK("${v.u.replace(/"/g, "%22")}","${v.t.replace(/"/g, "")}")` : typeof v === "number" || v?.f ? v : plain(v)])) });
/** Lines put away by an earlier build have no new cells yet: made from the result this phone still holds. Where it is gone, the script turns the old words into the new cells. */
async function renew() {
  const C = "ขายแล้ว กี่ชิ้น", LOW = "ยังขายอยู่ ถูกสุด", num = (v) => Number(v.replace(/\D/g, "")), dated = (w) => { for (let m = 0; w && m < 360; m++) { const at = new Date(new Date().getFullYear(), new Date().getMonth() - m, 1).getTime(); if (mon({ at }) === w) return at; } return 0; };
  for (const k of kept) try {
    const x = known.own.get(k.id), d = x && (await unsqueeze(x.data)), now = d?.r?.list && rowOf({ i: 0, old: k.t, by: d.by || "", ...d }, k.t); if (!k.now) { if (now) k.now = now; continue; }
    const W = "ยืนยันแล้วหรือยัง"; k.now[W] = now?.[W] || (k.now[W] === "ตรงตัว" ? "แอปเจอเอง" : k.now[W]);
    if (k.now[LOW]?.n > 0 && k.cells["ยังขายอยู่ กี่ชิ้น"] > 0) k.now[LOW] = cheapest(k.now[LOW].n, k.cells["ยังขายอยู่ กี่ชิ้น"]);
    const n = parseInt(k.now[C]); if (!(n > 0)) continue; if (parseInt(now?.[C]) === n) { k.now[C] = now[C]; k.now["ระดับ"] = now["ระดับ"]; continue; }
    // not all of it is kept: what the cell says already, the latest sale from its own column, and the lowest from the older cell
    const read = (t) => [...String(t || "").matchAll(/^"?¥([\d,]+) \([^)]*\) ?([^"\n]*)"?$/gm)].map((m) => ({ price: num(m[1]), at: dated(m[2]) })), l = read(k.now[C]), low = Math.min(...(k.cells[C].match(/¥[\d,]+/g) || []).map(num)), add = (x) => { if (l.length < n && !l.some((y) => y.price === x.price)) l.push(x); };
    if (!l.length) continue; read(k.now["ขายล่าสุด"]?.f).forEach(add); if (low < Infinity) add({ price: low, at: 0 }); k.now[C] = soldText(l, n);
  } catch { /* the old words stay */ }
  kept.forEach((k) => { if (k.now) { k.only = k.sent; k.sent = false; } }); // only = a row the owner has deleted by hand meanwhile does not come back
}
/** No signal in the warehouse is normal: whatever could not be sent stays marked and goes with the next try. */
async function send() {
  const now = sheetIs().ver >= 4, mark = () => `5 ${S.sheet.slice(-12)}`; if (sending || !S.sheet || (!gone.length && kept.every((k) => k.sent) && !(now && localStorage.getItem("looks") !== mark()))) return; sending = true; const url = S.sheet;
  try {
    if (now && localStorage.getItem("looks") !== mark()) { await known.loaded; await renew(); await sheet.send(url, { v: 4, rate: S.rate, rows: [] }); localStorage.setItem("looks", mark()); put("kept", kept); } // the new script has just been pasted, or a new build words a cell differently (raise the number in mark): laid out and written anew, once
    while (S.sheet === url && (gone.length || kept.some((k) => !k.sent))) {
      const part = kept.filter((k) => !k.sent).slice(0, 8), was = part.map((k) => JSON.stringify([k.t, k.cells])), del = [...gone], done = () => { gone = gone.filter((g) => !del.includes(g)); part.forEach((k, n) => { const x = kept.find((y) => y.id === k.id); if (!x) gone.push(k.id); else if (JSON.stringify([x.t, x.cells]) === was[n]) { x.sent = true; delete x.only; } }); put("kept", kept); put("gone", gone); sendErr = ""; };
      if (now) { const a = part.filter((k) => k.now), b = part.filter((k) => !k.now); if (a.length || del.length) await sheet.send(url, { v: 4, rate: S.rate, rows: a.map((k) => forSheet(k, true)), del }); if (b.length) await sheet.send(url, { rate: S.rate, rows: b.map((k) => forSheet(k)) }); done(); continue; }
      const rows = part.flatMap((k, n) => (n && dayId(part[n - 1].t) === dayId(k.t) ? [forSheet(k)] : [band(k.t), forSheet(k)])); // a dividing line opens each day
      const fresh = localStorage.getItem("looks") !== `${LOOKS} ${url.slice(-12)}`; // a new layout is laid over the sheet once; afterwards widths the owner changed stay
      await sheet.send(url, { head: fresh ? [...HEAD.slice(0, 5), ...MID, ...HEAD.slice(5)] : HEAD, old: MID, own: OWN, blank: BLANK, look: { ...LOOK, again: fresh }, rows, del }); if (fresh) localStorage.setItem("looks", `${LOOKS} ${url.slice(-12)}`);
      done();
    }
    setTimeout(() => known.sync(true), 1500);
  } catch (e) { sendErr = e.code === "ACCESS" ? "ชีตไม่ให้แอปเข้า ตอน Deploy ต้องเลือก Who has access เป็น Anyone" : e.code === "SCRIPT" ? `ชีตตอบว่าทำไม่ได้: ${e.detail}` : "ยังส่งไม่ได้ เน็ตอาจไม่มี แอปจะส่งให้เองทีหลัง"; if (!e.code || !/ACCESS|SCRIPT/.test(e.code)) { clearTimeout(later); later = setTimeout(send, 60e3); } } // a weak line often never reports itself as gone
  sending = false; if (screen !== "photo") draw();
}
const sheetState = () => { const n = kept.filter((k) => !k.sent).length; return !S.sheet ? "ยังไม่ได้ต่อกับ Google Sheets เก็บไว้ในมือถือก่อน" : sendErr ? sendErr : sending ? "กำลังส่งเข้า Google Sheets…" : n ? `รอส่งเข้า Google Sheets ${n} ชิ้น` : "อยู่ใน Google Sheets ครบแล้ว"; };
const sawHtml = (row) => (ticked(row) && judge(row.r, S.hot).k !== "high" ? `<button class="saw${row.saw ? " on" : ""}" data-saw="${row.i}" role="checkbox" aria-checked="${!!row.saw}">${row.saw ? "☑" : "☐"} เจอราคาสูง</button>` : "");
async function copyTable() {
  const head = HEAD.filter((h) => h !== "รูป"), text = [head, ...kept.map((k) => head.map((h) => (h === "รหัส" ? k.id : k.cells[h]?.u || plain(k.cells[h]).replace(/\n+/g, " / "))))].map((l) => l.join("\t")).join("\n");
  try { await navigator.clipboard.writeText(text); return true; } catch { const t = document.createElement("textarea"); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok; }
}

// last table survives when Android closes the app behind an opened web page
const packed = (full, big) => rows.map((r) => ({ i: r.i, done: true, thumb: r.thumb, mini: r.mini, tick: r.tick, saw: r.saw, b: r.b, no: r.no, pin: r.pin, twins: full ? r.twins : undefined, packs: r.packs, memo: r.memo, mem: r.mem, memT: r.memT, none: r.none, kind: r.kind, oid: r.oid, loose: r.loose, by: r.by, old: r.old, oldPic: r.oldPic, set: r.set, big: big ? r.big : undefined, story: r.story?.no === "wait" ? null : r.story, r: { ...r.r, list: r.r.list.slice(0, 150), lens: r.r.lens.slice(0, 40), base: full ? r.r.base : undefined } }));
const save = (full = true) => { if (fromTodo) return keep(); if (full) { keep(); if (rows.length && !scanning && rows.every((r) => r.done)) past.put({ id: scanT, rows: packed(true, true) }); } try { localStorage.setItem("last", JSON.stringify({ t: Date.now(), ver: 3, scanT, rows: packed(full) })); } catch { if (full) save(false); else localStorage.removeItem("last"); } };
// ---------- finished searches stay on the phone: looking again must not cost another search of the monthly allowance
const phoneLens = () => window.Capacitor?.isPluginAvailable?.("PhoneLens") ? window.Capacitor.Plugins.PhoneLens : null; // only in the APK of build 24 and later
const shelf = (name) => { let db; const open = () => (db ||= new Promise((ok, no) => { const q = indexedDB.open(name, 1); q.onupgradeneeded = () => q.result.createObjectStore("scans", { keyPath: "id" }); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); })); return async (mode, fn) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction("scans", mode), q = fn(t.objectStore("scans")); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); }; };
/** Things the owner pointed at ("this is the one"), with their own photo and what Google Lens said then: the same thing in a later photo needs no search of the monthly allowance. */
const KNOWN = 60, picks = {
  list: [], run: shelf("wawa-known"),
  async load() { try { this.list = ((await this.run("readonly", (s) => s.getAll())) || []).sort((a, b) => b.t - a.t); } catch { /* nothing remembered */ } },
  /** After every change of the owner's pick: kept while something is picked, forgotten when nothing is. */
  async keep(row) {
    const id = row.mem || idOf(row), r = row.r; this.list = this.list.filter((x) => x.id !== id);
    if (!row.pin?.length || !row.big) { try { await this.run("readwrite", (s) => { s.delete(id); }); } catch { /* nothing to forget */ } return; }
    const clean = ({ pts, cover, area, hue, same, ...m }) => m, lens = (row.keep?.length ? row.keep : r.lens).slice(0, 40).map(clean), l = r.list.filter((i) => i.pin && !lens.some((m) => m.link === i.url)).map((i) => ({ title: i.name, link: i.url, site: SRC[i.src] || i.site || "", thumb: i.thumb, price: i.price, cur: "¥", priceText: yen(i.price), sold: i.sold, at: i.at }));
    const x = { id, t: Date.now(), big: row.big, pin: row.pin, packs: row.packs, memo: row.memo, lens: [...l, ...lens] }; this.list.unshift(x); const old = this.list.splice(KNOWN); try { await this.run("readwrite", (s) => { s.put(x); old.forEach((y) => s.delete(y.id)); }); } catch { /* full or not there */ }
  },
  /** The remembered thing this crop shows, if any. Stricter than the check for a listing: a wrong hit would hide a new thing behind an old price. */
  async find(small) {
    if (!this.list.length) return null; const ref = "k" + Math.random(); let best = null;
    try { await cmp.ref(ref, small); await lanes(this.list, 4, async (x) => { const c = await cmp.same(ref, await (await fetch(x.big)).blob()).catch(() => null); if (c && c.n >= 14 && c.cover >= 0.5 && !otherHue(c) && c.n > (best?.n || 0)) best = { x, n: c.n }; }); } catch { /* searched as usual */ } finally { cmp.drop(ref); }
    return best?.x || null;
  },
};
// ---------- the table is looked through before a search is paid for (27 Dec 2026): a clear picture match shows what the table says, as it stood then, and asks no site for today's price
const b64 = (u) => { let t = ""; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(t); }, un64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const flow = (data, by) => new Response(new Blob([data]).stream().pipeThrough(by)), squeeze = async (o) => window.CompressionStream ? "g" + b64(new Uint8Array(await flow(JSON.stringify(o), new CompressionStream("gzip")).arrayBuffer())) : "j" + JSON.stringify(o);
const unsqueeze = async (t) => JSON.parse(t[0] === "g" ? await flow(un64(t.slice(1)), new DecompressionStream("gzip")).text() : t.slice(1));
/** A result cut down to what its answer rests on. When fewer listings would change the answer, all of them stay. */
function slim(r, ask) {
  if (ask) { const list = [...r.list].sort((a, b) => b.sure - a.sure || b.pts - a.pts).slice(0, 60), lens = r.lens.slice(0, 12); return { ...r, list, lens, base: { items: list, kw: r.base.kw, matches: lens, shops: r.shops } }; } // the kind of goods is still to be chosen, which works the answer out again
  const own = (i) => near(i) < 1 || i.used || i.pin || i.pack, k = JSON.stringify(judge(r, S.hot)), list = [...r.list].sort((a, b) => own(b) - own(a)).slice(0, Math.max(24, r.list.filter(own).length)), few = { ...r, base: undefined, list, lens: r.lens.slice(0, 12), errs: [] };
  return JSON.stringify(judge(few, S.hot)) === k ? few : { ...few, list: r.list.slice(0, 150), errs: r.errs };
}
const sheetTag = () => S.sheet.slice(-12), sheetIs = () => { try { const x = JSON.parse(localStorage.getItem("sheetIs")); return x?.tag === sheetTag() ? x : {}; } catch { return {}; } };
const known = {
  own: new Map(), run: shelf("wawa-mine"), net: shelf("wawa-table"), n: 0, at: 0, busy: null, // own = things kept on this phone, whole; net = fingerprints of everything in the sheet, in pages
  shelve(l) { const w = workers().all; w.forEach((x, k) => { const add = l.filter(([id]) => parseInt(id, 36) % w.length === k); if (add.length) x.call("shelve", { add }).catch(() => {}); }); },
  forget(id) { this.own.delete(id); this.run("readwrite", (s) => { s.delete(id); }).catch(() => {}); if (W) W.all.forEach((w) => w.call("shelve", { drop: [id] }).catch(() => {})); },
  async load() {
    try { const pages = ((await this.net("readonly", (s) => s.getAll())) || []).filter((p) => p.tag === sheetTag()); for (const p of pages) { this.shelve(p.rows); this.n += p.rows.length; } } catch { /* read again from the sheet */ }
    try { for (const x of (await this.run("readonly", (s) => s.getAll())) || []) if (!this.own.has(x.id)) { this.own.set(x.id, x); this.shelve([[x.id, x.sig]]); } } catch { /* nothing kept yet */ }
  },
  /** One ticked thing with its picture and answer, for this phone and for the sheet. */
  async put(row, id, t, loose = false) {
    const late = !!fromTodo || !rows.includes(row); // settled away from its scan, whose own copy does not know it
    const mark = JSON.stringify([t, loose, row.none, row.kind, row.pin, row.packs, row.memo, row.no, row.r.price, row.r.status, row.r.picked, row.r.list.length, row.r.list.filter((i) => i.sure).length, !!row.story?.facts]), had = this.own.get(id); if (had?.mark === mark || !row.big) return;
    const big = await (await fetch(row.big)).blob(), bmp = await createImageBitmap(big), small = (side) => { const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(bmp, 0, 0, c.width, c.height); return c.toDataURL("image/webp", 0.6); }, pic = small(160);
    const miss = row.none ? small(320) : undefined, pack = (miss) => squeeze({ t, by: row.old ? row.by : S.name, r: slim(row.r, asks(row).length > 0), pin: row.pin, packs: row.packs, memo: row.memo, none: row.none, kind: row.kind, no: row.no, story: row.story?.no ? null : row.story, miss }); // looked at, none was right: the picture stays with what the app offered, to learn from
    const x = { id, mark, late: late || had?.late, sig: had?.sig || row.sig || (await workers().one().call("sign", { blob: big })), pic, loose, data: await pack(miss), up: "" };
    bmp.close(); if (miss && x.data.length > 49000) x.data = await pack();
    if (x.data.length > 49000 || (!loose && !kept.some((q) => q.id === id))) return; // more than one cell of the sheet holds, or no longer ticked
    this.own.set(id, x); this.shelve([[id, x.sig]]); await this.run("readwrite", (s) => { s.put(x); }); if (screen === "home") draw();
  },
  /** Things ticked before this build: their pictures are still among the past scans. */
  async old() {
    for (const k of kept) if (!this.own.has(k.id) && k.t === k.scan) try { const x = await past.run("readonly", (s) => s.get(k.scan)), row = x?.rows.find((r) => `${x.id.toString(36)}-${r.i + 1}` === k.id); if (row?.r) await this.put(row, k.id, k.scan); } catch { /* that one is searched as usual */ }
  },
  /** New lines of the sheet come to the phone, new things of the phone go to the sheet. With the first scripts, which cannot be read, nothing happens. */
  sync(now) {
    if (this.busy || !S.sheet || (!now && Date.now() - this.at < 60e3)) return this.busy;
    return (this.busy = (async () => {
      const url = S.sheet, tag = sheetTag();
      try {
        await this.loaded; if (localStorage.getItem("tableOf") !== tag) await this.clear(tag);
        for (;;) {
          const a = await sheet.read(url, this.n); if (S.sheet !== url) return; localStorage.setItem("sheetIs", JSON.stringify({ tag, name: a.name, ver: a.ver })); if (a.ver >= 4) send(); if (!Array.isArray(a.rows)) return;
          if (a.total < this.n) { await this.clear(tag); continue; } // another table, or it was emptied
          if (a.rows.length) { const rows = a.rows.map(([id, s]) => { try { return [String(id), un64(s)]; } catch { return ["-", new Uint8Array()]; } }), from = this.n; await this.net("readwrite", (s) => { s.put({ id: from, tag, rows }); }); this.shelve(rows); this.n += rows.length; }
          if (!a.rows.length || this.n >= a.total) break;
        }
        for (;;) {
          const part = [...this.own.values()].filter((x) => x.up !== tag && (x.loose ? sheetIs().ver >= 4 : kept.some((k) => k.id === x.id && k.sent))).slice(0, 8); if (!part.length || S.sheet !== url) break;
          await sheet.send(url, { store: part.map((x) => ({ id: x.id, sig: b64(x.sig), pic: x.pic, data: x.data, loose: x.loose ? 1 : undefined })) });
          for (const x of part) if (this.own.get(x.id) === x) { x.up = tag; await this.run("readwrite", (s) => { s.put(x); }); }
        }
        const done = [...this.own.values()].filter((x) => x.up === tag || x.loose).sort((a, b) => parseInt(a.id, 36) - parseInt(b.id, 36)); for (const x of done.slice(0, Math.max(0, done.length - 300))) { this.own.delete(x.id); await this.run("readwrite", (s) => { s.delete(x.id); }); } // safe in the sheet
      } catch { /* no line, or the sheet is busy: tried again later */ } finally { this.busy = null; this.at = Date.now(); if (screen === "settings") draw(); }
    })());
  },
  async clear(tag) { this.n = 0; localStorage.setItem("tableOf", tag); await this.net("readwrite", (s) => { s.clear(); }); await Promise.all(workers().all.map((w) => w.call("shelve", { clear: true }))); this.shelve([...this.own.values()].map((x) => [x.id, x.sig])); },
  /** The thing in the table that this crop shows beyond doubt, the newest if there are several. */
  async find(sig, small) {
    await Promise.race([Promise.all([this.loaded, this.busy]), new Promise((r) => setTimeout(r, 2500))]); if (!this.own.size && !this.n) return null;
    const hits = (await Promise.all(workers().all.map((w) => w.call("seek", { s: sig })))).flat(), top = Math.max(0, ...hits.map((h) => h.n)), when = (h) => parseInt(h.id, 36);
    for (const h of hits.filter((h) => h.n >= 0.6 * top).sort((a, b) => when(b) - when(a)).slice(0, 3)) {
      let x = this.own.get(h.id); if (S.sheet && sheetIs().ver >= 3 && (!x || x.up === sheetTag())) try { const y = await sheet.one(S.sheet, h.id); if (!y) { this.forget(h.id); continue; } x = y; } catch { /* the phone's own copy, if there is one */ }
      if (!x || !/^data:image\//.test(x.pic)) continue; const tint = await workers().one().call("shade", { blob: small, pic: await (await fetch(x.pic)).blob(), M: h.M }); if (otherHue({ tint })) continue;
      const d = await unsqueeze(x.data); if (Array.isArray(d?.r?.list) && Array.isArray(d.r.lens) && d.t) return { ...d, id: h.id, loose: !!x.loose, pic: x.pic, own: Number(x.own) || 0 };
    }
    return null;
  },
};
/** Said on the card and on the item's page: this comes from the table, it is old, and searching anew is up to the owner. */
const oldHtml = (row) => row.old ? `<div class="old"><img src="${esc(row.oldPic || "")}" alt="รูปที่เคยส่อง"><div><b>${row.loose ? "เคยส่องแล้ว" : "มีในตารางแล้ว ส่อง"}เมื่อ ${dmy(row.old)}</b>${row.loose && !row.pin?.length ? "ตอนนั้นยังไม่ได้เลือกว่าเป็นตัวไหน" : "ราคาข้างล่างเป็นราคาวันนั้น"}${row.by ? ` (${esc(row.by)})` : ""}${row.set ? `<br>ราคาเปิดที่เคยตั้ง ฿${row.set.toLocaleString("en-US")}` : ""}</div></div>` : "";
const PAST = 30, past = {
  list: [], run: shelf("wawa"), // [{id, n, pics, top}], newest first: enough for the screen, the rest is read when one is opened
  brief: (x) => { const p = x.rows.filter((r) => mine(r.r)).map((r) => r.r.price); return { id: x.id, n: x.rows.length, pics: x.rows.slice(0, 4).map((r) => r.mini || r.thumb), top: p.length ? Math.max(...p) : 0 }; },
  async load() { try { this.list = ((await this.run("readonly", (s) => s.getAll())) || []).sort((a, b) => b.id - a.id).map(this.brief); if (screen === "home") draw(); } catch { /* no storage: the app works without the past */ } },
  async put(x) { this.list = [this.brief(x), ...this.list.filter((y) => y.id !== x.id)].sort((a, b) => b.id - a.id); const old = this.list.splice(PAST); try { await this.run("readwrite", (s) => { s.put(x); old.forEach((y) => s.delete(y.id)); }); } catch { /* full or not there */ } },
  async show(id) { let x; try { x = await this.run("readonly", (s) => s.get(id)); } catch { /* told below */ } if (!x) { note = "เปิดผลเก่าไม่ได้"; return draw(); }
    for (const r of x.rows) { const k = !r.old && known.own.get(idOf(r, x.id)); if (k?.late) try { const { pin, packs, memo, none, kind, no, r: now } = await unsqueeze(k.data); Object.assign(r, { pin: pin || [], packs: packs || {}, memo, none, kind, no: no || [], r: now, twins: null, tick: undefined }, k.loose ? {} : { tick: true }); } catch { /* as it was */ } } // settled later, from the list at home
    scanId++; scanning = false; img = null; boxes = []; scanT = x.id; rows = x.rows; rows.forEach((r) => { if (r.old) return; if (!kept.some((k) => k.id === idOf(r))) r.tick = false; else if (r.tick === false) delete r.tick; }); sort = { by: "price", dir: -1 }; note = ""; fromPast = true; fromTodo = ""; go("table"); rows.forEach((r) => fill(r, () => rows.includes(r))); },
  /** Scans from before everything was kept (30 Dec 2026): what they matched exactly goes to the table once, without a search. A dear one with its tick off was taken out by hand (the app ticked those by itself) and stays out. */
  async late() {
    if (localStorage.getItem("late")) return; await known.sync(true); let all; try { all = await this.run("readonly", (s) => s.getAll()); } catch { return; }
    for (const x of (all || []).filter((x) => x.id < ALLKEPT).sort((a, b) => a.id - b.id)) {
      let seen = false;
      for (const row of x.rows) {
        const id = idOf(row, x.id); if (!row.r || row.old || !row.big || kept.some((k) => k.id === id) || baseOf(row.r) !== "ตัวตรง" || (row.tick === false && judge(row.r, S.hot).k === "high")) continue;
        const small = await (await fetch(row.big)).blob(); let hit = null; try { row.sig = await workers().one().call("sign", { blob: small }); hit = await known.find(row.sig, small); } catch { /* put in as a new one */ }
        if (rows.length || screen === "photo") return; // the owner is at work: the rest at the next start
        if (hit) { row.oid = hit.id; row.old = hit.t; row.oldPic = hit.pic; row.set = hit.own; seen = true; continue; }
        kept.push(lineFor(row, id, x.id, cellsOf(row, x.id))); store2(); await known.put(row, id, x.id).catch(() => {});
      }
      if (seen) await this.run("readwrite", (s) => { s.put(x); }).catch(() => {});
    }
    localStorage.setItem("late", "1"); if (screen === "home") draw();
  },
};
const ALLKEPT = Date.UTC(2026, 11, 27, 13, 17); // build 28
let fromPast = false, fromTodo = ""; // fromTodo = "open" or "none" while things of several scans are gone through together
/** What this phone scanned and nobody has settled yet, newest first: open = not picked, none = looked at and none was right. */
const todo = (k) => { const ask = new Set(kept.filter((x) => x.now?.["ยืนยันแล้วหรือยัง"] === "ยังไม่ได้เลือกแบบ").map((x) => x.id)); return [...known.own.values()].filter((x) => (x.loose || ask.has(x.id) ? "open" : JSON.parse(x.mark)[2] === true ? "none" : "") === k).sort((a, b) => parseInt(b.id, 36) - parseInt(a.id, 36)); };
const TODO = 30; // at a time, or the pictures take too long
/** At home: one after another, from what was found at the time, without a search. */
async function openTodo(k) {
  const l = []; for (const x of todo(k).slice(0, TODO)) try {
    const d = await unsqueeze(x.data), scan = await past.run("readonly", (s) => s.get(scanOf(x.id))).catch(() => null), was = scan?.rows.find((r) => !r.old && `${scan.id.toString(36)}-${r.i + 1}` === x.id), big = was?.big || d.miss || x.pic;
    l.push({ i: l.length, oid: x.id, loose: !!x.loose, old: d.t, oldPic: x.pic, by: d.by, big, thumb: big, mini: was?.mini || x.pic, r: d.r, pin: d.pin || [], packs: d.packs || {}, memo: d.memo || "", none: d.none, kind: d.kind, no: d.no || [], story: d.story, done: true });
  } catch { /* a damaged one is left out */ }
  scanId++; scanning = false; img = null; boxes = []; rows = l; note = ""; open = -1; fromPast = false; fromTodo = k; localStorage.removeItem("last"); go("table"); scrollTo(0, 0);
}
function restore() { try { const l = JSON.parse(localStorage.getItem("last")); if (l?.ver === 3 && Date.now() - l.t < 30 * 60e3 && l.rows.length) { rows = l.rows; scanT = l.scanT || l.t; img = null; screen = "table"; return true; } } catch { /* a damaged copy is only a lost convenience */ } return false; }

// ---------- navigation
function go(s) { screen = s; draw(); if (s !== "table") scrollTo(0, 0); }
let tableY = 0;
/** true = handled inside the app, false = already at the first screen */
function back() {
  if (screen === "item" && cut) { cut = false; draw(); return true; }
  if (screen === "item") { screen = "table"; draw(); scrollTo(0, tableY); return true; }
  if (screen === "settings") { go(img ? "photo" : "home"); return true; }
  if (screen === "kept") { wipe = false; note = ""; go(rows.length ? "table" : "home"); return true; }
  if (screen === "photo" && sel >= 0) { sel = -1; draw(); return true; }
  if (screen === "past") { go("home"); return true; }
  if (screen === "table" && fromTodo) { keep(); rows = []; const k = fromTodo; fromTodo = ""; if (k === "none") openTodo("open"); else go("home"); return true; }
  if (screen === "table" && fromPast) { rows = []; fromPast = false; localStorage.removeItem("last"); go("past"); return true; }
  if (screen === "table" || screen === "photo") { scanId++; scanning = false; if (rows.length) keep(); img = null; boxes = []; codes = []; rows = []; note = ""; detecting = false; localStorage.removeItem("last"); go("home"); return true; }
  return false;
}

// ---------- drawing the screens
/** The searches left this month, in the corner of every screen. */
const leftHtml = () => (quota ? `<span class="q" aria-label="โควตาเหลือ ${quota.left}"><small>โควตาเหลือ</small>${quota.left}</span>` : "");
const keptBtn = () => `<button class="icon kept" data-a="kept" style="width:100%">ตารางที่เก็บไว้ (${kept.length})</button>`;
const quotaText = () => (quota ? `ค้นได้อีก ${quota.left} ชิ้นในเดือนนี้` : "");
const boxHtml = (list, k, edit) => list.map((b, i) => `<div class="box${edit && i === sel ? " sel" : ""}" data-i="${i}" role="button" aria-label="ชิ้นที่ ${i + 1}" style="--c:${color(i)};left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px"><span class="n">${i + 1}</span>${edit && janOf(b) ? `<span class="jan">เจอบาร์โค้ด</span>` : ""}${edit ? ["nw", "ne", "sw", "se"].map((h) => `<span class="h ${h}" data-h="${h}"></span>`).join("") : ""}</div>`).join("");
const VIEW = {
  home: () => `<div class="screen"><div class="bar">${leftHtml()}<b></b><button class="icon" data-a="settings">ตั้งค่า</button></div>${note ? `<div class="note">${esc(note)}</div>` : ""}
    <div class="home"><div class="grow"><h1>ถ่ายของหลายชิ้น<br>แล้วดูราคาทีเดียว</h1><p>วางของให้เห็นเต็มชิ้น ไม่ทับกัน<br>แอปข้ามไม้บรรทัดกับป้ายชื่อให้เอง</p><p><b>มีกล่องหรือซอง?</b> ถ่ายด้านที่มีบาร์โค้ด ผลจะตรงกว่า</p></div>
    <button class="big" data-a="cam">ถ่ายรูป</button><button class="big alt" data-a="pick">เลือกรูปในเครื่อง</button>${past.list.length ? `<button class="big alt" data-a="past">ผลที่ส่องไว้แล้ว <small>30 ครั้งล่าสุดของเครื่องนี้</small></button>` : ""}${todo("open").length || todo("none").length ? `<button class="big alt" data-a="todo">ยังไม่ได้เลือก ${todo("open").length} ชิ้น <small>เลือกต่อได้ ไม่เสียโควตา</small></button>` : ""}${sendErr || full ? keptBtn() : ""}${S.sheet && !S.name ? `<button class="icon" data-a="settings" style="width:100%">ตั้งชื่อเครื่องนี้ ตารางจะได้บอกว่าใครส่อง</button>` : ""}<div class="quota">${quotaText() || "&nbsp;"}</div></div></div>`,
  photo: () => {
    if (!img) return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>กำลังหาชิ้นของ…</b>${leftHtml()}</div><div class="stage"><img src="${shot}" alt="รูปที่ถ่าย" style="max-width:100%;max-height:${innerHeight - 330}px;display:block;margin:auto"></div><div class="foot"><div class="hint"><span class="wait">รอสักครู่</span></div></div></div>`;
    const k = fit(innerWidth - 12, innerHeight - 330), n = boxes.length;
    return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>${detecting ? "กำลังหาชิ้นของ…" : `เจอ ${n} ชิ้น`}</b>${leftHtml()}</div>${note ? `<div class="note">${esc(note)}</div>` : ""}
    <div class="stage"><div class="photo" id="edit" style="width:${img.width * k}px;height:${img.height * k}px"><img src="${img.url}" alt="" draggable="false" width="${img.width * k}" height="${img.height * k}">${spare.map((b, i) => ({ b, i })).sort((p, q) => q.b.w * q.b.h - p.b.w * p.b.h).map(({ b, i }) => `<div class="ghost" data-g="${i}" style="left:${b.x * k}px;top:${b.y * k}px;width:${b.w * k}px;height:${b.h * k}px"></div>`).join("")}${boxHtml(boxes, k, true)}</div></div>
    <div class="foot"><div class="hint">${detecting ? `<span class="wait">รอสักครู่</span>` : sel >= 0 ? "ลากกรอบเพื่อย้าย ลากมุมเพื่อปรับขนาด" : spare.length ? "แตะกรอบเพื่อแก้ ชิ้นไหนไม่มีกรอบ แตะที่ของได้เลย" : "แตะกรอบเพื่อแก้ ลากที่ว่างเพื่อเพิ่มกรอบ"}</div>
    <div class="row"><button class="icon" data-a="add">+ เพิ่มกรอบ</button><button class="icon" data-a="del" ${sel < 0 ? "disabled style='opacity:.4'" : ""}>ลบกรอบ${sel >= 0 ? " " + (sel + 1) : ""}</button><button class="icon" data-a="solo" ${sel < 0 || boxes.length < 2 ? "disabled style='opacity:.4'" : ""}>เอาแค่<br>กรอบ${sel >= 0 ? " " + (sel + 1) : "เดียว"}</button></div>
    <button class="big" data-a="search" ${detecting ? "disabled" : ""}>${n ? `ค้นหาทั้ง ${n} ชิ้น` : "ค้นหาทั้งรูป"}</button>${quota ? `<div class="quota">ใช้โควตาไม่เกิน ${n || 1} จากที่เหลือ ${quota.left}<br>ค้นราคาอย่างเดียว ประวัติเลือกกดทีหลังได้</div>` : ""}</div></div>`;
  },
  table: () => {
    if (fromTodo) { const more = todo(fromTodo).length - rows.length, n = todo("none").length; return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>${fromTodo === "none" ? "ไม่มีตัวไหนใช่" : "ยังไม่ได้เลือก"} ${rows.length} ชิ้น</b>${leftHtml()}</div><div class="tip">${fromTodo === "none" ? "ชิ้นที่คุณดูแล้วว่าแอปหาไม่ตรง เก็บรูปกับตัวที่แอปเสนอไว้ใช้แก้แอป" : "ชิ้นที่ส่องด้วยเครื่องนี้แล้วยังไม่ได้เลือก เลือกแล้วลงตารางเลย ไม่เสียโควตา"}</div>
    <table class="cards"><tbody>${rows.map(rowHtml).join("")}</tbody></table>${more > 0 ? `<div class="quota">ยังมีอีก ${more} ชิ้น กลับแล้วเข้ามาใหม่เพื่อดูต่อ</div>` : ""}${fromTodo === "open" && n ? `<div style="padding:16px 10px"><button class="icon" data-a="misses" style="width:100%">ดูชิ้นที่ตอบว่าไม่มีตัวไหนใช่ (${n})</button></div>` : ""}<div style="height:24px"></div></div>`; }
    const left = rows.filter((r) => !r.done).length, k = img ? fit(innerWidth - 20, innerHeight * 0.26) : 0, errs = [...new Set(rows.flatMap((r) => (r.old ? [] : r.r?.errs || []).map((e) => e.message)))];
    const by = (k, t) => `<button data-sort="${k}" aria-pressed="${sort.by === k}" class="${sort.by === k ? "on" : ""}">${t}${sort.by === k ? (sort.dir < 0 ? " ▼" : " ▲") : ""}</button>`;
    return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ ${fromPast ? "กลับ" : "ถ่ายใหม่"}</button><b>${left ? `ค้นอยู่ เหลือ ${left} ชิ้น` : scanning ? "กำลังตรวจให้ครบ…" : `เสร็จแล้ว ${rows.length} ชิ้น`}</b>${leftHtml()}</div>
    ${errs.length && (left || scanning) ? `<div class="note ok">เน็ตหรือเว็บตอบช้า เดี๋ยวแอปลองใหม่ให้เองตอนท้าย</div>` : errs.map((e) => `<div class="note">${esc(e)}</div>`).join("")}${errs.length && !left && !scanning && img ? `<div style="padding:0 10px 8px"><button class="icon" data-a="retry" style="width:100%">ลองใหม่เฉพาะชิ้นที่ยังไม่ครบ</button></div>` : ""}
    ${img && rows.length > 3 ? `<div class="mini"><div class="photo" style="width:${img.width * k}px;height:${img.height * k}px"><img src="${img.url}" alt="" width="${img.width * k}" height="${img.height * k}">${boxHtml(rows.map((r) => r.b), k)}</div></div>` : ""}
    ${rows.length > 2 ? `<div class="sort"><span>เรียง</span>${by("price", "ราคา")}${by("sale", "ยังขายอยู่")}${by("count", "จำนวน")}</div>` : ""}<table class="cards"><tbody>${sorted().map(rowHtml).join("")}</tbody></table><div style="height:24px"></div></div>`;
  },
  past: () => `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>ผลที่ส่องไว้แล้ว</b>${leftHtml()}</div>${note ? `<div class="note">${esc(note)}</div>` : ""}<div class="tip">${PAST} ครั้งล่าสุดที่ส่องด้วยเครื่องนี้ แตะเพื่อดูผลเต็ม ไม่เสียโควตา</div>
    <div class="list">${past.list.map((x) => `<button class="scan" data-past="${x.id}"><b>${new Date(x.id).toLocaleString("th-TH-u-ca-gregory", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</b><small>${x.n} ชิ้น${x.top ? ` แพงสุด ${yen(x.top)}` : ""}</small><span>${x.pics.map((p) => `<img src="${esc(p || "")}" alt="">`).join("")}</span></button>`).join("")}</div></div>`,
  item: () => itemHtml(rows[open]),
  kept: () => `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>เก็บไว้ ${kept.length} ชิ้น</b>${leftHtml()}</div>${note ? `<div class="note ok">${esc(note)}</div>` : ""}${full ? `<div class="note">ที่เก็บในมือถือเต็ม ส่งเข้า Google Sheets แล้วล้างรายการก่อน</div>` : ""}
    <div class="note ${sendErr ? "" : "ok"}">${esc(sheetState())}</div><div class="keptgo">${S.sheet ? (kept.some((k) => !k.sent) || gone.length ? `<button class="icon" data-a="send">ส่งเข้า Google Sheets ตอนนี้</button>` : "") : `<button class="icon" data-a="settings">ต่อกับ Google Sheets</button>`}${kept.length ? `<button class="icon" data-a="copy">คัดลอกตารางไปวางเอง</button>` : ""}</div>
    ${kept.length ? `<div class="list">${[...kept].reverse().map((k, n, l) => `${dmy(k.t) !== (n ? dmy(l[n - 1].t) : "") ? `<div class="when">${dmy(k.t)}</div>` : ""}<div class="li"><img src="${esc(k.pic || "")}" alt=""><div class="t"><span>${esc(k.cells["ระดับ"])}${k.cells["ต้องส่องซ้ำ"] ? " (ต้องส่องซ้ำ)" : ""}</span><small>${S.sheet ? (k.sent ? "อยู่ในชีตแล้ว" : "รอส่ง") : ""}</small></div><div class="p">${k.price ? `${yen(k.price)}<small>${thb(k.price)}</small>` : "ไม่เจอราคา"}</div><button class="icon" data-drop="${esc(k.id)}" aria-label="เอาออกจากตาราง">✕</button></div>`).join("")}</div><div style="padding:16px 10px 40px"><button class="icon" data-a="wipe" style="width:100%">${wipe ? "กดอีกครั้งเพื่อล้าง (แถวในชีตไม่หาย)" : "ล้างรายการในมือถือ"}</button></div>` : `<div class="quota" style="padding:20px">ยังไม่มีชิ้นที่เก็บ<br>ส่องแล้วแอปจะเก็บมาไว้ที่นี่ให้เอง</div>`}</div>`,
  settings: () => `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ กลับ</button><b>ตั้งค่า</b>${leftHtml()}</div>${note ? `<div class="note">${esc(note)}</div>` : ""}<div class="set">
    <label for="k">SerpApi key</label><small>${S.key ? `ใส่ไว้แล้ว (ลงท้าย ${esc(S.key.slice(-4))}) วางอันใหม่เมื่ออยากเปลี่ยนเท่านั้น` : "ใช้ค้นด้วยรูป ฟรี 250 ชิ้นต่อเดือน เก็บในเครื่องนี้เท่านั้น"}</small><input class="field" id="k" type="password" autocomplete="off" placeholder="วาง key ที่นี่">
    <label for="r">1 เยน = กี่บาท</label><input class="field" id="r" type="number" inputmode="decimal" step="0.001" value="${S.rate}">
    <label for="h">ไฮไลต์ชิ้นที่ขายได้ตั้งแต่กี่เยน</label><small>ตอนนี้เท่ากับ ${thb(S.hot)}</small><input class="field" id="h" type="number" inputmode="numeric" step="100" value="${S.hot}">
    <label for="g">ลิงก์ Google Sheets</label><small>${S.sheet ? `${sheetIs().name ? `ต่ออยู่กับชีตชื่อ <b class="sheet">${esc(sheetIs().name)}</b>${known.n ? ` มีของที่เคยส่อง ${known.n.toLocaleString("en-US")} ชิ้นให้เทียบ` : ""}` : `ต่อไว้แล้ว ลิงก์ลงท้ายด้วย <b class="sheet">…${esc(S.sheet.slice(-11, -5))}/exec</b> ชื่อชีตจะขึ้นเมื่อวางโค้ดชีตรุ่นใหม่แล้ว`} วางลิงก์ใหม่เมื่ออยากเปลี่ยนเท่านั้น` : "ลิงก์ที่ลงท้ายด้วย /exec จากตอนตั้งค่าชีต ไม่ใส่ก็ใช้แอปได้"}</small><input class="field" id="g" type="url" autocomplete="off" placeholder="วางลิงก์ที่นี่">
    <label for="n">ชื่อเครื่องนี้</label><small>ไปอยู่ในช่อง "ส่องจากเครื่องไหน" ของตาราง ใส่ครั้งเดียวพอ</small><input class="field" id="n" maxlength="30" autocomplete="off" placeholder="เช่น เครื่องพี่" value="${esc(S.name)}">
    <button class="big" data-a="save">บันทึก</button>${kept.length ? keptBtn() : ""}
    <details><summary>ตรวจระบบ</summary><button class="icon" data-a="check" style="width:100%">ตรวจทุกเว็บตอนนี้</button><div id="chk" style="padding:10px 0"></div><small>รุ่น ${env.version}${env.ota ? " (แก้ผ่านเน็ตแล้ว)" : ""}</small></details></div></div>`,
};
const fit = (w, h) => Math.min(w / img.width, Math.max(160, h) / img.height);

// an uncertain price ranks by its low end, so a wrong guess never sits above a proven price
const priceOf = (r) => (!mine(r.r) ? null : r.r.unsure ? r.r.q1 : r.r.price) ?? null;
function sorted() {
  if (fromTodo || (scanning && !sort.tap)) return rows; // nothing changes place while results are still coming in
  const v = { price: (r) => priceOf(r), sale: (r) => (mine(r.r) && r.r.saleFrom !== "name" && r.r.sale?.price) || null, count: (r) => (mine(r.r) ? onSale(r.r) : null) }[sort.by], need = (r) => (r.done ? ["k-high", "k-up", "k-none", "k-down", "k-low"].indexOf(lvClass(r)) : 9);
  return [...rows].sort((a, b) => { const x = v(a), y = v(b), z = sort.tap ? 0 : need(a) - need(b); if (z) return z; if (x === null || y === null) return x === y ? a.i - b.i : x === null ? 1 : -1; return (x - y) * sort.dir || a.i - b.i; }); // until a heading is tapped, what needs the owner's eye comes first
}
const LABEL = { real: ["real", "ราคาขายได้จริง"], est: ["est", "ราคาคาดการณ์"], sale: ["green", "ราคาที่ยังขายอยู่"] };
/** Product lines in letters the owner can read. */
const LINE = (l) => ({ "ねんどろいどぷち": "Nendoroid Petit", "ねんどろいど": "Nendoroid", "一番くじ": "Kuji", "プライズ": "Prize", "ガシャポン": "Gashapon", "リボルテック": "Revoltech", "超合金": "Chogokin", "ROBOT魂": "Robot Spirits" }[l] || l);
/** Why the app shows this price: [a few words for the table, a sentence for the item's own page]. */
const WHY = {
  pin: ["คุณเลือกเอง", "คุณติ๊กเองว่าประกาศนี้คือชิ้นเดียวกัน"],
  same: ["รูปตรง", "รูปในประกาศตรงกับของชิ้นนี้"],
  look: ["หน้าตาคล้ายกัน", "Google Lens ชี้ว่าของในประกาศคล้ายชิ้นนี้ แต่แอปเทียบรูปแล้วยังยืนยันไม่ได้ว่าเป็นอันเดียวกัน"],
  group: ["อยู่ในรูปรวม", "เจอชิ้นนี้ในรูปประกาศที่มีของหลายชิ้น ราคาอาจรวมชิ้นอื่นด้วย"],
  kinds: ["ลายเดียวกัน", "ลายเดียวกันนี้ทำขายเป็นของหลายแบบ ราคาจึงต่างกัน"],
  recolor: ["ราคาของตัวคนละสี", "ราคานี้เป็นของตัวคนละสี ลายเดียวกัน แอปยังไม่เจอตัวที่สีตรงกับชิ้นนี้"],
  line: ["", "คุณเลือกรุ่นนี้เอง ราคาจึงมาจากประกาศของรุ่นนี้"],
  shop: ["ร้านอื่น รูปตรง", "ร้านอื่นตั้งราคานี้ให้ของที่รูปตรงกับชิ้นนี้ แต่อาจเป็นราคาตอนวางขายใหม่ ไม่ใช่ราคาที่ขายต่อได้"], };
const FACT = { last: "รางวัลพิเศษสำหรับคนที่จับฉลากใบสุดท้าย", kuji: "ของรางวัลจากการจับฉลาก (Kuji)", prize: "ของรางวัลจากตู้คีบ", gacha: "มาจากตู้กาชาปอง", order: "ผลิตตามยอดสั่งจองเท่านั้น", event: "ขายเฉพาะในงานอีเวนต์", shop: "ขายเฉพาะบางร้าน", collab: "สินค้าคอลแลบ มีขายแค่ช่วงหนึ่ง", limited: "ของลิมิเต็ด", free: "ของแจก ไม่มีวางขายทั่วไป", bonus: "ของแถมจากสินค้าอื่น", year: "ของที่ระลึกครบรอบ", random: "ขายแบบสุ่มลาย ลายที่คนชอบมักแพงกว่า" };
/** A short background and what the market looks like now, only from words and numbers in the listings themselves. */
function aboutHtml(r) {
  if (r.unknown) return `<div class="about">Google Lens เจอแต่ของคนละอย่าง จึงไม่เดาราคาให้ ลองถ่ายด้านหน้าให้ชัด ไม่มีแสงสะท้อน แล้วค้นใหม่</div>`;
  if (!mine(r) || r.from === "pin") return "";
  const j = judge(r, S.hot), lo = r.q1 ?? r.low, hi = r.q3 ?? r.high, out = [];
  if (r.via === "jan" && r.why !== "same") out.unshift("รู้ว่าเป็นอะไรจากบาร์โค้ดบนกล่อง");
  if (r.status !== "sale") {
    if (r.sale && r.saleFrom !== "name" && r.sale.price < 0.8 * (r.unsure ? r.q1 : r.price)) out.push(`ตอนนี้มีคนขายถูกกว่าราคาที่เคยขายได้`);
    if (r.soldN === 1 && j.by !== "once") out.push(`ราคานี้มาจากการขายแค่ครั้งเดียว${r.again ? " (ค้นซ้ำแล้ว)" : ""}`);
    if (r.parcel) out.push(`ชุดที่มีชิ้นนี้อยู่ขายได้ราว ${yen(r.parcel)} ชิ้นนี้อาจเป็นตัวที่ดึงราคา`);
    if (r.last) out.push(`ขายล่าสุดราว ${new Date(r.last).toLocaleDateString("th-TH-u-ca-gregory", { month: "short", year: "numeric" })}`);
    if (r.soldN > 1 && hi > 2.5 * lo) out.push("แต่ละครั้งขายได้ราคาต่างกันมาก");
  }
  if (r.past) out.push(`เคยมีขายได้ ${yen(r.past.price)} แต่ตอนนี้มีคนขายอยู่ราว ${yen(r.sale?.price || r.price)} อาจเป็นคนละรุ่นหรือขายรวม ${ext(r.past.url, "ดูประกาศนั้น")}`);
  if (r.why === "group" || (r.status === "none" && lots(r).length)) out.push("เจอแต่ประกาศที่ขายรวมหลายชิ้น");
  const why = r.why && WHY[r.why] ? `<b>เจอราคานี้เพราะ</b> ${r.via === "jan" && r.why === "same" ? "เลขบาร์โค้ดบนกล่องตรงกับที่ผู้ขายเขียนไว้ในประกาศ" : WHY[r.why][1]}` : "", facts = out.filter(Boolean);
  return `<div class="about">${why}${facts.length ? `<ul>${facts.map((f) => `<li>${f}</li>`).join("")}</ul>` : ""}</div>`;
}
/** What is known of a Lens page: sold (with the month when that was long ago), on sale, a shop's own price, or over without a buyer. */
const stateL = (m) => m.ask?.no === "ended" ? "ปิดไปแล้ว ไม่มีคนซื้อ" : m.sold === true ? `ขายแล้ว${when(m) ? ` ${when(m)}` : ""}` : m.sold === false ? "ยังขายอยู่" : isYen(m) ? "ราคาร้าน" : "";
/** The pages with the closest pictures, side by side: the owner tells at a glance whether it is the same thing, and what it goes for. */
const nearHtml = (row, l = closest(row.r)) => l.map(({ m, set, pin }, k) => `<div class="near${m.sold === true ? " real" : m.sold === false ? " green" : ""}${pin ? " on" : ""}"><a href="${web(m.link)}" target="_blank" rel="noreferrer noopener" aria-label="${esc(m.title)}"><span class="ph">${m.thumb ? `<img src="${web(m.thumb)}" alt="">` : ""}${m.same ? `<i>รูปตรง</i>` : !k && !pin ? `<i class="top">ใกล้ที่สุด</i>` : ""}</span><b>${isYen(m) ? yen(m.price) : m.ask || !shopPage(m) ? "แตะดู" : "…"}</b>${isYen(m) ? `<small class="b">${thb(m.price)}</small>` : ""}<small class="at">${esc(siteName(m).replace("Yahoo Japan", "Yahoo"))}</small><small>${stateL(m)}</small>${set ? `<small class="pack">ขายรวม</small>` : ""}</a>${row.done ? pinHtml(row, m.link, m.title) + (pin ? packHtml(row, m.link) : "") : ""}</div>`).join("");
const packHtml = (row, url) => { const set = !!row.r.list.find((i) => i.url === url)?.pack; return `<button class="pin pk${set ? " on" : ""}" data-pack="${esc(url)}" data-of="${row.i}" role="checkbox" aria-checked="${set}">${set ? "☑" : "☐"} ขายพ่วงชิ้นอื่น</button>`; };
const pinHtml = (row, url, name, words = "ตัวนี้แหละ") => { const on = !!row.pin?.includes(url); return `<button class="pin${on ? " on" : ""}" data-pin="${esc(url)}" data-of="${row.i}" role="checkbox" aria-checked="${on}" aria-label="ตัวนี้แหละ ${esc(name)}">${on ? "☑" : "☐"} ${words}</button>`; };
/** Nothing with this very picture was found: the closest pages stand at the top of the item's page. A price that rests on Google Lens alone gets them too, to be checked by eye. */
function nextHtml(row) {
  const r = row.r, l = nearHtml(row); if (!l || (mine(r) && !row.pin?.length)) return "";
  return `<div class="next"><b>${row.pin?.length ? "ตัวที่คุณติ๊กไว้ และตัวที่หน้าตาใกล้เคียง" : "หน้าตาใกล้ที่สุดที่ Google Lens เจอ"}</b><p>${row.pin?.length ? "ติ๊กเพิ่มหรือเอาออกได้ ถ้าในประกาศมีของชิ้นอื่นรวมอยู่ด้วย ให้ติ๊ก \"ขายพ่วงชิ้นอื่น\"" : `${mine(r) ? "เทียบรูปกับของในมือก่อนเชื่อราคา" : "ยังไม่ยืนยันว่าเป็นชิ้นเดียวกัน"} ถ้าเหมือนของในมือ ติ๊ก "ตัวนี้แหละ" ราคาจะขึ้นให้ทันที`}</p><div class="nears">${l}</div>${row.pin?.length ? `<label class="memo">โน้ตของคุณ ไม่ใส่ก็ได้ จะไปอยู่ในตารางด้วย<input id="memo" maxlength="120" placeholder="เช่น ขายคู่กับ Nami" value="${esc(row.memo || "")}"></label>` : ""}</div>`;
}
/** Price of a page Lens found, in yen; when there is none, the reason instead of an empty space. */
const lensPrice = (m) => { const a = m.ask; return isYen(m) ? `${yen(m.price)}<small>${thb(m.price)}</small>${a?.from ? `<small>แปลงจาก ${esc(a.from)}</small>` : ""}` : a?.from ? `${esc(a.from)}` : !shopPage(m) ? `<small>ไม่ใช่หน้าขาย</small>` : !a ? `<small>กำลังดูราคา…</small>` : `<small>${{ block: "เว็บไม่ให้แอป<br>ดูราคา แตะดูเอง", net: "โหลดไม่สำเร็จ<br>แตะดูเอง", ended: "ปิดไปแล้ว<br>ไม่มีคนซื้อ" }[a.no] || "ไม่มีราคาบอก"}</small>`; };
const lensRow = (row, m, n) => `<div class="lp"><a class="li" href="${web(m.link)}" target="_blank" rel="noreferrer noopener">${m.thumb ? `<img src="${web(m.thumb)}" loading="lazy" alt="">` : `<div class="ph"></div>`}<div class="t"><span>${esc(m.title)}</span><small>${esc(siteName(m))}${m.same ? ` <b class="same">รูปตรง</b>` : ""}${stateL(m) && isYen(m) ? ` ${stateL(m)}` : ""}</small></div><div class="p${m.sold === true ? " real" : m.sold === false ? " green" : ""}" data-p="${n}">${lensPrice(m)}</div></a>${pinHtml(row, m.link, m.title)}</div>`;
/** Shop pages are read only once their row comes into view, so a long list costs nothing until someone looks at it. */
let eye; function watchPrices() {
  eye?.disconnect(); if (screen !== "item" || !rows[open]?.done) return; const L = rows[open].r.lens;
  eye = new IntersectionObserver((es) => es.forEach((e) => { if (!e.isIntersecting) return; eye.unobserve(e.target); const m = L[e.target.dataset.p]; if (!m || isYen(m) || m.ask || !shopPage(m)) return;
    ask(m).then(() => { root.querySelectorAll(`[data-p="${e.target.dataset.p}"]`).forEach((el) => { if (rows[open]?.r.lens === L) { el.innerHTML = lensPrice(m); el.classList.toggle("real", m.sold === true); el.classList.toggle("green", m.sold === false); } }); if (rows.every((r) => r.done)) save(); }); }), { rootMargin: "300px" });
  root.querySelectorAll("[data-p]").forEach((el) => eye.observe(el));
}
async function ask(m) {
  let a = m.price > 0 && CUR[m.cur] ? { price: await inYen(m.price, CUR[m.cur]), from: `${CUR[m.cur]} ${m.price.toLocaleString("en-US")}` } : await shopPrice(m.link);
  m.ask = a; if (a.price) Object.assign(m, { price: a.price, cur: "¥", priceText: "", sold: m.sold ?? a.sold });
}
const CUR = { "$": "USD", "US$": "USD", USD: "USD", "€": "EUR", EUR: "EUR", "£": "GBP", GBP: "GBP", "₩": "KRW", KRW: "KRW", "฿": "THB", THB: "THB", "HK$": "HKD", "NT$": "TWD", "S$": "SGD", "A$": "AUD", "C$": "CAD", "CA$": "CAD" };
const ext = (url, html, cls = "") => `<a class="src ${cls}" href="${web(url)}" target="_blank" rel="noreferrer noopener">${html}</a>`;
const onSale = (r) => r.saleN ? r.saleN.mercari + r.saleN.yahoo + (r.saleN.rakuma || 0) + r.saleN.look : 0;
/** Price on the item's own page. Everything an estimate rests on can be tapped. */
function priceHtml(r) {
  if (!mine(r)) return `<div class="none">${r.errs?.length && !r.price ? "ค้นไม่ได้" : r.unknown ? "ดูไม่ออกว่าคืออะไร" : "ไม่เจอตัวตรง"}</div>${r.unknown ? `<div class="sub">ลองถ่ายด้านหน้าให้ชัด ไม่มีแสงสะท้อน แล้วค้นใหม่</div>` : ""}`;
  const [cls, name] = LABEL[r.status], src = (t, to) => `<button class="src" data-src="${to}">${t}</button>`;
  const top = r.unsure ? `<div class="yen ${cls} range">${yen(r.q1)}${r.q3 > r.q1 ? `<br>ถึง ${yen(r.q3)}` : ""}</div><div class="thb">${thb(r.q1)}${r.q3 > r.q1 ? ` ถึง<br>${thb(r.q3)}` : ""}</div><div class="tag ${cls}">${name}</div>`
    : `<div class="yen ${cls}">${r.status === "est" ? "≈" : ""}${yen(r.price)}</div><div class="thb">${thb(r.price)}</div><div class="tag ${cls}">${name}</div>`;
  const what = r.why === "line" ? LINE(r.picked) : WHY[r.why]?.[0] || "";
  const sub = r.kinds ? src("มีหลายแบบ แตะดู", "#sold") : r.from === "pin" ? `<div class="mine">คุณเลือกเอง${r.pack ? " ราคาขายรวมหลายชิ้น" : ""}</div>` : r.status === "sale" ? src("รูปตรงกับชิ้นนี้", "#sale") : src(r.status === "real" ? "ดูที่ขายแล้ว" : what || "ดูประกาศ", "#sold");
  const lack = [...new Set((r.errs || []).map((e) => e.site).filter(Boolean))];
  return `${top}${lack.length ? `<div class="sub lack">ยังขาดข้อมูล ${esc(lack.join(", "))}</div>` : ""}${r.choose ? src("เลือกรุ่น", "#lines") : ""}<div class="sub">${sub}</div>`;
}
/** Why the app will not call it dear or cheap: [a few words for the table, a sentence for the item's own page]. */
const CHECK = { once: ["ขายได้แค่ครั้งเดียว", "เจอว่าขายได้แค่ครั้งเดียว ยังยืนยันราคาไม่ได้"], pack: ["ราคาขายรวมหลายชิ้น", "ประกาศที่คุณเลือกขายรวมหลายชิ้น ราคานี้จึงไม่ใช่ราคาของชิ้นเดียว"], offer: ["มีแต่คนตั้งขาย", "มีคนตั้งขายราคานี้ แต่ยังไม่พบว่าขายได้จริง"], cheaper: ["ตอนนี้มีถูกกว่า", "เคยขายได้แพง แต่ตอนนี้มีคนขายถูกกว่ามาก"], mixed: ["มีทั้งถูกและแพง", "แต่ละครั้งขายได้ทั้งถูกและแพง"], parcel: ["ขายเป็นชุดได้แพง", "ขายเดี่ยวถูก แต่ชุดที่มีชิ้นนี้ขายได้แพง"], lack: ["ข้อมูลยังไม่ครบ", "บางเว็บยังไม่ตอบ ราคานี้จึงยังไม่ครบ กดลองใหม่ได้ที่หน้าตาราง"], kinds: ["", "ลายเดียวกันมีขายหลายแบบ ราคาต่างกันมาก"], lines: ["", "ต้องเลือกก่อนว่าเป็นรุ่นไหน ราคาต่างกันมาก"] };
/** The listing to hold next to the item: the owner's pick, else the one whose picture fits best, sold before on sale and bare before boxed. */
const bestOf = (r) => { const l = r.list.filter((i) => i.thumb && (i.pin || (!i.lot && !i.other && (i.sure || i.look)))); return l.sort((a, b) => !!b.pin - !!a.pin || !!b.sure - !!a.sure || !!b.sold - !!a.sold || boxed(a) - boxed(b) || (b.pts || 0) - (a.pts || 0))[0]; };
/** One card per item: the level, the owner's picture next to the one found, two prices, one tick. Reasons and lists are on the item's own page. */
function rowHtml(row) {
  const r = row.r, own = mine(r), j = row.done ? judge(r, S.hot) : null, sp = j ? special(r, S.hot, row.story) : [], sure = own, l = r && !sure ? closest(r) : [], b = sure && bestOf(r), c = `--c:${color(row.i)}`;
  const level = !row.done ? `<div class="lv"><i>${row.i + 1}</i><span class="wait">${own ? "กำลังตรวจราคา" : esc(row.state)}</span></div>` : r.errs?.length && !r.lens.length && !own ? `<div class="lv k-none"><i>${row.i + 1}</i>ค้นไม่ได้</div>` : asks(row).length ? `<div class="lv k-none"><i>${row.i + 1}</i><b>ลายนี้มีขายหลายแบบ</b>${row.old ? "<small>จากตาราง</small>" : ""}</div>` : `<div class="lv ${lvClass(row)}"><i>${row.i + 1}</i><b>${levelOf(row)}</b>${baseOf(r) || row.old ? `<small>${[baseOf(r), row.old ? "จากตาราง" : ""].filter(Boolean).join(" ")}</small>` : ""}</div>`;
  const shot = (url, pic, cap, cls = "") => `<a class="ph ${cls}" href="${web(url)}" target="_blank" rel="noreferrer noopener">${pic ? `<img src="${web(pic)}" alt="">` : ""}<em>${cap}</em></a>`, first = l[0], one = (x) => `<div class="near${x.m.sold === true ? " real" : x.m.sold === false ? " green" : ""}${x.pin ? " on" : ""}"><a href="${web(x.m.link)}" target="_blank" rel="noreferrer noopener" aria-label="${esc(x.m.title)}"><span class="ph">${x.m.thumb ? `<img src="${web(x.m.thumb)}" alt="">` : ""}</span><b>${isYen(x.m) ? yen(x.m.price) : "แตะดู"}</b><small>${stateL(x.m)}</small>${x.set ? `<small class="pack">ขายรวม</small>` : ""}</a>${row.done ? pinHtml(row, x.m.link, x.m.title) : ""}</div>`;
  const found = b ? shot(b.url, b.thumb, b.pin ? (b.pack ? "คุณเลือก (ขายพ่วง)" : "คุณเลือกตัวนี้") : r.recolor ? "ลายตรง คนละสี" : "ตัวที่เจอ รูปตรง", "yes") : first ? shot(first.m.link, first.m.thumb, "คล้ายที่สุด ยังไม่ยืนยัน", "maybe") : `<div class="ph no">${row.done ? "ไม่เจอรูปที่คล้าย" : ""}</div>`;
  const price = own ? pricesHtml(r) : first ? `<div class="sayp">${isYen(first.m) ? `ตัวที่คล้าย <b class="${first.m.sold === true ? "real" : first.m.sold === false ? "green" : ""}">${yen(first.m.price)}</b> ${thb(first.m.price)}` : "ตัวที่คล้าย ไม่มีราคาบอก แตะรูปเพื่อดู"} <span>${[stateL(first.m), first.set ? "ขายรวมหลายชิ้น" : ""].filter(Boolean).join(" ")}</span></div>` : "";
  const why = [sp.length ? `<span class="chip star">★ ควรดูเป็นพิเศษ</span> ${SPECIAL[sp[0].k](sp[0])[0]}` : own && j ? (j.k === "check" ? CHECK[j.by]?.[0] : "") : "", own && r.last && Date.now() - r.last > 365 * 864e5 ? "ราคาเก่า ขายล่าสุดเกิน 1 ปีแล้ว" : "", r && [...new Set((r.errs || []).map((e) => e.site).filter(Boolean))].map((x) => `ยังขาดข้อมูล ${esc(x)}`).join(" ")].filter(Boolean);
  const ask = row.done ? asks(row) : [], open = row.done && !row.pin?.length && !row.none && !certain(row) && !failed(row), this1 = first ? [first.m.link, first.m.title] : b ? [b.url, b.name] : null, rest = first ? l.slice(1) : closest(r).filter((x) => x.m.link !== b?.url).slice(0, 3);
  const pick = open ? `${this1 ? pinHtml(row, ...this1, `ใช่ตัวนี้แหละ`) : ""}${rest.length ? `<p>${this1 ? "ไม่ใช่? ลองดูตัวอื่นที่คล้าย" : "ตัวไหนเหมือนของในมือ"} แตะรูปเพื่อเข้าไปดูก่อนได้</p><div class="nears">${rest.map(one).join("")}</div>` : ""}<div class="acts"><button class="nope" data-none="${row.i}">ไม่มีตัวไหนใช่<small>เก็บไว้ก่อน แบบยังไม่ยืนยัน</small></button>${lensBtn(row)}</div>` : row.done && row.pin?.length ? row.pin.slice(0, 1).map((u) => `<div class="two">${pinHtml(row, u, "")}${packHtml(row, u)}</div>`).join("") : "";
  return `<tr class="item${row.done ? "" : " soft"}${row.done && j.k === "high" ? " hot" : ""}" data-row="${row.i}" tabindex="0" aria-label="ชิ้นที่ ${row.i + 1}"><td style="${c}">${level}
    ${row.old ? oldHtml(row) : ""}${ask.length ? `<div class="kinds"><p>ของในมือเป็นแบบไหน</p><div>${ask.map((k) => `<button data-kind="${esc(k)}" data-of="${row.i}">${THING[k] || esc(k)}</button>`).join("")}</div></div>` : ""}<div class="duo"><div class="pic">${row.big || row.thumb ? `<img src="${row.big || row.thumb}" alt="">` : ""}<em>ของคุณ</em></div>${found}</div>
    ${ask.length ? `<div class="sub">เลือกแบบก่อน แล้วราคาจะขึ้นตรงนี้</div>` : price}${why.length && !ask.length ? `<div class="sub why">${why.join("<br>")}</div>` : ""}${row.memT ? `<div class="sub">เคยเลือกตัวนี้ไว้ รอบนี้ไม่ใช้โควตา</div>` : ""}${pick}
    ${row.done ? `${row.old && !fromTodo ? againHtml(row) : savedHtml(row)}${row.old && img ? "" : `<div><button class="more">ดูเพิ่ม ›</button></div>`}` : ""}</td></tr>`;
}
/** Where the thing stands in the table, and the way out when the app took the wrong one for it. */
function savedHtml(row) {
  const on = ticked(row) || (fromTodo && row.tick === undefined && !row.loose), fix = certain(row) && !row.pin?.length && row.r.base ? `<button data-wrong="${row.i}">ไม่ใช่ตัวนี้</button>` : row.none ? `<button data-none="${row.i}">เลือกใหม่</button>` : "";
  return on ? `<div class="saved"><b>✓ ลงตารางแล้ว (${sureOf(row)})</b>${fix}</div>${row.busy ? `<div class="sub wait">กำลังหาราคาขายของตัวที่คุณเลือก…</div>` : ""}` : certain(row) || row.pin?.length ? `<div class="saved off"><button data-tick="${row.i}">เก็บลงตาราง</button>${fix}</div>` : failed(row) ? "" : `<div class="saved off"><span>ยังไม่ลงตาราง จนกว่าจะเลือก</span></div>`;
}
/** In the table already: the old answer is free, today's price costs one search, and only once the owner has chosen it. */
const againHtml = (row) => img ? `<div class="pick2"><button class="more">ดูข้อมูลเก่า<small>ไม่เสียโควตา</small></button><button class="fresh" data-anew="${row.i}">ส่องใหม่ ดูราคาวันนี้<small>ใช้ 1 โควตา${quota ? ` เหลือ ${quota.left}` : ""}</small></button></div><div class="acts"><button class="nope" data-anew="${row.i}" data-other="1">ไม่ใช่ชิ้นเดียวกัน ส่องเป็นชิ้นใหม่<small>ใช้ 1 โควตา</small></button></div>` : "";
/** A miss need not cost another search: the Google app on the phone looks at the same picture for nothing. */
const lensBtn = (row) => (phoneLens() && row.thumb ? `<button class="nope" data-lens="${row.i}">ส่องเองใน Google Lens<small>เปิดแอป Google ให้ ไม่เสียโควตา</small></button>` : "");
/** Colour of the level: the same five words get the same colours everywhere. */
const lvClass = (row) => ({ [LEVEL.high]: "k-high", [LEVEL.low]: "k-low", [LEVEL.dear]: "k-up", [LEVEL.cheap]: "k-down" })[levelOf(row)] || "k-none";
/** Two boxes that open their lists: what it sold for, and the cheapest one on sale now. */
function pricesHtml(r) {
  const est = r.status === "est", sold = r.status === "sale" ? `<div class="none">ไม่พบ</div>` : `<div class="yen ${LABEL[r.status][0]}">${est ? "≈" : ""}${r.unsure ? `${yen(r.q1)}${r.q3 > r.q1 ? `<br>ถึง ${yen(r.q3)}` : ""}` : yen(r.price)}</div><div class="thb">${thb(r.unsure ? r.q1 : r.price)}</div>`, n = onSale(r), sale = r.sale && r.saleFrom !== "name";
  return `<div class="pp"><button data-src="#sold"><small class="tag ${est ? "est" : r.status === "sale" ? "" : "real"}">${est ? "ราคาคาดการณ์" : "ขายไปแล้ว"}</small>${sold}${r.status === "real" && r.last ? `<small>ล่าสุด ${when({ sold: true, at: r.last })}</small>` : r.choose ? `<small>แตะเลือกรุ่นก่อน</small>` : ""}</button><button class="sale" data-src="#sale"><small class="tag green">ยังขายอยู่ ถูกสุด</small>${sale ? `<div class="yen">${yen(r.sale.price)}</div><div class="thb">${thb(r.sale.price)}</div>${n ? `<small>มีขาย <span class="cnt">${n}</span> ชิ้น</small>` : ""}` : `<div class="none">ไม่มีขาย</div>`}</button></div>`;
}
// shop names in Latin letters; anything not listed shows its web address
const NAMES = [[/fleamarket|フリマ/i, "Yahoo Flea Market"], [/mercari|メルカリ/i, "Mercari"], [/yahoo|ヤフオク/i, "Yahoo Japan"], [/suruga|駿河屋/i, "Suruga-ya"], [/fril|rakuma|ラクマ/i, "Rakuma"], [/lashinbang|らしんばん/i, "Lashinbang"], [/mandarake|まんだらけ/i, "Mandarake"], [/hardoff|netmall|ハードオフ|オフモール/i, "Hard Off"], [/bookoff|ブックオフ/i, "Book Off"], [/aucfree|オークフリー/i, "Aucfree"], [/amiami|あみあみ/i, "AmiAmi"], [/animate|アニメイト/i, "Animate"], [/amazon/i, "Amazon"], [/ebay/i, "eBay"], [/toranoana|とらのあな/i, "Toranoana"], [/melonbooks/i, "Melonbooks"]];
const siteName = (m) => { const s = `${m.site} ${m.link}`; for (const [re, n] of NAMES) if (re.test(s)) return n; if (!/[^\x00-\x7f]/.test(m.site) && m.site) return m.site; try { return new URL(m.link).hostname.replace(/^www\./, ""); } catch { return m.site; } };
const SRC = { mercari: "Mercari", yahoo: "Yahoo Japan", rakuma: "Rakuma" };
/** Listings the way Mercari shows them: picture and price, red = sold, green = still on offer. A tap opens the post. */
const cell = (i) => `${cut ? "" : `<div class="cw">`}<${cut ? `button data-no="${esc(i.url)}" aria-label="ตัดออก ${esc(i.name)}"` : `a href="${web(i.url)}" target="_blank" rel="noreferrer noopener" title="${esc(i.name)}"`} class="cell ${i.sold ? "real" : "green"}"><span class="ph">${i.thumb ? `<img src="${web(i.thumb)}" loading="lazy" alt="${esc(i.name)}">` : ""}</span><b>${yen(i.price)}</b><small>${thb(i.price)} ${i.src === "yahoo" ? "Yahoo" : esc(SRC[i.src] || siteName({ site: i.site || "", link: i.url }))}</small>${when(i) ? `<small class="st">ขาย ${when(i)}</small>` : ""}${stateOf(i).map(([w, bad]) => `<small class="st${bad ? " bad" : ""}">${w}</small>`).join("")}${i.lot ? `<i>${i.pcs ? `รวม ${i.pcs} ชิ้น` : "ขายรวม"}${i.pts >= 8 ? "" : " ชื่อตรง"}</i>` : i.pin ? `<i>คุณเลือก</i>` : i.sure ? `<i>รูปตรง</i>` : i.look ? `<i>${i.pts >= 8 ? "เหมือนกัน" : "คล้ายกัน"}</i>` : i.alike ? `<i>คล้าย อาจคนละแบบ</i>` : i.recolor ? `<i>คนละสี</i>` : i.pts >= 8 ? `<i>เป็นชุดหรือแบบอื่น</i>` : ""}${cut ? `<em>ไม่ใช่ชิ้นนี้ ✕</em>` : ""}</${cut ? "button" : "a"}>${cut ? "" : `${rows[open]?.done ? pinHtml(rows[open], i.url, i.name) : ""}</div>`}`;
/** The state of a copy as its seller gave it: shown, never counted. Nothing said, nothing shown. */
const GRADE = ["", "ของใหม่", "เกือบใหม่", "ไม่มีตำหนิชัด", "มีตำหนินิดหน่อย", "มีตำหนิ", "สภาพแย่มาก"];
const SAYS = [[/ジャンク/, "ขายเป็นของเสีย", 1], [/難あり|難有|訳あり|訳有|破損|傷あり|キズあり|欠けあり|割れあり/, "บอกว่ามีตำหนิ", 1], [/欠品(?!な|無|は?あり?ません)/, "ชิ้นส่วนไม่ครบ", 1], [EMPTY, "กล่องเปล่า", 1], [/未開封/, "ยังไม่แกะ"], [/箱(なし|無し?|欠)|本体のみ/, "ไม่มีกล่อง", 1], [/箱(付|つき|あり|有)|元箱|(?<![\d一])箱入り/, "มีกล่อง"]];
/** The owner mostly shoots the bare thing, so among listings of the very same item those without a box come first, then those that say nothing. */
const boxed = (i) => { const s = stateOf(i).map(([w]) => w); return s.includes("ไม่มีกล่อง") ? 0 : s.includes("มีกล่อง") || s.includes("ยังไม่แกะ") ? 2 : 1; };
function bareHtml(r) {
  const l = mine(r) ? r.list.filter((i) => i.price && !i.lot && !i.other && !i.pack && (i.sure || i.look)) : [], b = l.filter((i) => !boxed(i)).sort((a, b) => b.sold - a.sold || (b.at || 0) - (a.at || 0))[0]; if (!b || !l.some(boxed)) return "";
  return `<a class="note ok bare" href="${web(b.url)}" target="_blank" rel="noreferrer noopener">ถ้าของในมือไม่มีกล่อง ให้ดูประกาศนี้ก่อน: ไม่มีกล่องเหมือนกัน ${b.sold ? "ขายไป" : "ตั้งขาย"} ${yen(b.price)} (${thb(b.price)})${when(b) ? ` ${when(b)}` : ""}</a>`;
}
function stateOf(i) { const n = (i.name || "").normalize("NFKC"), l = SAYS.filter(([re]) => re.test(n)).map(([, w, bad]) => [w, bad]); return [...(i.cond ? [[GRADE[i.cond], i.cond > 4]] : []), ...l.filter(([w]) => !(w === "บอกว่ามีตำหนิ" && i.cond > 4))]; }
const near = (i) => (i.sure || i.look ? 0 : i.pts >= 8 ? 1 : i.alike ? 1.5 : 2);
const lots = (r) => r.list.filter((i) => i.lot);
/** Another design in the very same frame or layout: the owner takes such a piece as a yardstick (26 Dec 2026), never as this item's price. */
const kinHtml = (r) => { const l = kin(r).sort((a, b) => b.sold - a.sold || b.pts - a.pts).slice(0, 8); return l.length ? `<h2 id="kin">น่าจะชุดเดียวกัน คนละลาย <small>ใช้เทียบราคาได้ แต่ไม่ใช่ราคาของชิ้นนี้</small></h2><div class="grid">${l.map(cell).join("")}</div>` : ""; };
function grid(id, title, list, count, n = 45) {
  if (!list.length) return ""; const a = list.filter((i) => near(i) < 1), b = list.filter((i) => near(i) > 0).sort((x, y) => near(x) - near(y)), p = (a.length ? a : b).map((i) => i.price).sort((x, y) => x - y), lo = p[Math.floor((p.length - 1) * 0.25)], hi = p[Math.ceil((p.length - 1) * 0.75)];
  return `<h2 id="${id}">${title}${count ? ` ${count} ชิ้น` : ""} <small>${a.some((i) => i.sure || i.pts >= 8) ? a.some((i) => i.pin) ? "ที่คุณเลือก" : "แบบเดียวกัน" : a.length ? "หน้าตาคล้ายกัน" : "ชื่อคล้ายกัน"}${p.length > 2 ? "ส่วนใหญ่" : ""} ${yen(lo)}${hi > lo ? ` ถึง ${yen(hi)}` : ""}</small></h2>${a.length ? `<div class="grid">${a.map(cell).join("")}</div>` : ""}${b.length ? `${a.length ? `<h3>ชื่อคล้ายกัน อาจไม่ใช่ชิ้นนี้</h3>` : ""}<div class="grid">${b.slice(0, n).map(cell).join("")}</div>` : ""}`;
}
/** Where the answer comes from, in counts, so the owner can weigh it. */
function noteHtml(r) {
  const s = seen(r, S.hot), at = (x) => x.down && !x.n ? `${x.name} ยังไม่ตอบ` : !x.n ? `${x.name} ไม่เจอ` : `${x.name} เจอ${x.n < 2 ? "แค่" : ""} ${x.n} รายการ (${[x.sold && `ขายแล้ว ${x.sold}`, x.sale && `ยังขายอยู่ ${x.sale}`].filter(Boolean).join(" ")})`, more = (x) => (x.down && x.n ? " อาจยังไม่ครบ" : "");
  return !s.exact || r.from === "pin" ? "" : `<span class="from">ค้นหาชิ้นนี้<br>${s.sites.map((x) => at(x) + more(x)).join("<br>")}${s.n > 1 ? `<br>${!s.dear ? `ทุกรายการต่ำกว่า ${yen(S.hot)}` : s.dear === s.n ? `ทุกรายการ ${yen(S.hot)} ขึ้นไป` : `ราคา ${yen(S.hot)} ขึ้นไป ${s.dear} รายการ ต่ำกว่านั้น ${s.n - s.dear} รายการ`}` : ""}</span>`;
}
/** What was found, as a plain fact. */
function factOf(r) {
  if (!mine(r)) { const p = closest(r).filter(({ m }) => isYen(m)).map(({ m }) => m.price).sort((a, b) => a - b), n = p.length; return `ไม่เจอประกาศที่รูปตรงกับชิ้นนี้${n ? ` ของที่หน้าตาใกล้ที่สุดใน Google Lens ราคา ${yen(p[0])}${n > 1 ? ` ถึง ${yen(p[n - 1])}` : ""} ต้องเทียบรูปเอง` : closest(r).length ? " มีหน้าเว็บที่หน้าตาใกล้ที่สุดให้เทียบรูปเอง" : ""}`; }
  if (r.from === "pin") { const n = r.list.filter((i) => i.pin && i.price).length; return `คุณเลือกเองว่า${n > 1 ? ` ${n} ประกาศนี้` : "ประกาศนี้"}คือชิ้นเดียวกัน ${r.status === "sale" ? "ตอนนี้ตั้งขายที่" : "ขายไปที่"} ${yen(r.price)}${r.pack ? " เป็นราคาขายรวมหลายชิ้น" : ""}`; }
  const j = judge(r, S.hot), miss = seen(r, S.hot).exact ? "ยังไม่เจอรูปที่ตรงกันซึ่งขายไปแล้ว" : "ยังไม่เจอรูปที่ตรง", c = CHECK[j.by]?.[1];
  return { high: `ชิ้นเดียวกันที่เคยขายได้ ราคาสูงทุกครั้ง${onSale(r) ? " ที่ขายอยู่ตอนนี้ส่วนใหญ่ก็แพง" : ""}`, up: c || `ราคาที่เจออยู่ในกลุ่มแพง แต่${miss}`, down: c || `ราคาที่เจอส่วนใหญ่ถูก แต่${miss}`,
    check: j.by === "lack" ? "บางเว็บยังไม่ตอบ ราคานี้จึงยังไม่ครบ" : c || `${miss} ราคานี้มาจากของที่ใกล้เคียง`, low: j.by === "now" ? "ตอนนี้มีคนขายชิ้นเดียวกันราคาถูกอย่างน้อย 2 รายการ แม้เคยขายได้แพงหรือมีคนตั้งแพงอยู่" : r.status === "sale" ? "ตอนนี้มีคนขายของที่รูปตรงกันในราคานี้" : "ส่วนใหญ่ขายกันราคานี้" }[j.k];
}
/** The answer in words: [the level, why]. */
function verdictOf(r, flag) {
  const j = judge(r, S.hot), f = factOf(r); const t = LEVEL[leanOf(r, j)]; return { high: [LEVEL.high, f], up: [t, `${f} เปิดเทียบรูปก่อนตัดสินใจ`], down: [t, `${f} ถ้าดูแล้วเหมือนของพิเศษหรือรุ่นหายาก ให้เปิดดูก่อน`], check: [t, j.by === "lack" ? CHECK.lack[1] : f], low: [flag ? "ต้องดูเอง ราคาถูก แต่ควรดูก่อน" : LEVEL.low, f] }[j.k];
}
function kindHtml(row, flag) {
  const r = row.r, cls = lvClass(row);
  if (!mine(r)) return `<div class="kind ${cls}"><b>${LEVEL[leanOf(r)]}${baseOf(r) ? ` <small>(${baseOf(r)})</small>` : ""}</b><span>${r.from === "pin" ? "หน้าที่คุณเลือกไม่มีราคาบอก แตะดูเอง" : "ไม่เจอประกาศที่รูปตรงกับชิ้นนี้"}</span></div>`;
  const t = verdictOf(r, flag); return `<div class="kind ${cls}"><b>${t[0]}${baseOf(r) ? ` <small>(${baseOf(r)})</small>` : ""}</b><span>${t[1]}</span>${noteHtml(r)}</div>`;
}
/** Why an item deserves a look whatever its price says: [a few words for the table, a sentence]. */
const SPECIAL = {
  never: () => ["ไม่เคยเจอลงขาย", "รู้ชื่อแล้ว แต่ไม่เคยเจอใครลงขายใน Mercari และ Yahoo อาจเป็นของหายาก"],
  only: (x) => ["เจอขายแค่ชิ้นเดียว", `เท่าที่ค้นเจอ ชิ้นที่ตรงกันเคยมีลงขายแค่ชิ้นเดียว${x.sold ? " และขายไปแล้ว" : ""} ยังไม่มีราคาอื่นให้เทียบ`], gone: (x) => [`มีแค่ ${x.n} ชิ้น ขายหมดแล้ว`, `เท่าที่ค้นเจอ ชิ้นที่ตรงกันเคยมีลงขายแค่ ${x.n} ชิ้น และขายไปหมดแล้ว`],
  split: (x) => ["มี 2 ชิ้น ราคาห่างกันมาก", `มีแค่ 2 ชิ้น ชิ้นหนึ่ง ${yen(x.lo)} อีกชิ้น ${yen(x.hi)}`], ask: (x) => ["คนขายตอนนี้ตั้งแพงกว่า", `ราคาที่เคยขายดูถูก แต่คนที่ขายอยู่ตอนนี้ตั้งไว้แพงกว่า ราคากลางราว ${yen(x.price)}`], top: (x) => ["ชื่อคล้ายเคยขายได้แพง", `ของชื่อคล้ายกันส่วนใหญ่ขายถูก แต่เคยมีชิ้นที่ขายได้ ${yen(x.price)} ยังไม่รู้ว่าชิ้นนี้เป็นแบบไหน`], story: () => ["ประวัติบอกว่าลิมิเต็ด", "ข้อมูลจากผู้ผลิตหรือข่าวบอกว่าเป็นของจำนวนจำกัด ดูช่องประวัติด้านล่าง"],
  word: (x) => { const t = { free: "ของแจกหรือไม่มีขายทั่วไป", event: "ของขายเฉพาะงาน", limited: "ของลิมิเต็ด", year: "ของครบรอบ" }[x.w]; return [`ชื่อบอกว่าเป็น${t}`, `ในชื่อสินค้ามีคำที่บอกว่าเป็น${t}`]; } };
const specialHtml = (l, row) => (l.length ? `<div class="special"><b>★ ควรดูเป็นพิเศษ</b><ul>${l.map((x) => `<li>${SPECIAL[x.k](x)[1]}</li>`).join("")}</ul>${row.r.query && S.key && !storyless(row.r) && (!row.story || row.story.no === "err") ? `<p>ถ้าอยากรู้ว่าเป็นของลิมิเต็ดไหม กด "ค้นประวัติชิ้นนี้" ด้านล่างได้</p>` : ""}</div>` : "");
/** The owner's own four signs side by side; the owner decides, the app only says which way each one points. */
function signalsHtml(r, t) {
  if (!mine(r) || r.from === "pin" || !seen(r, S.hot).exact) return ""; const s = signals(r, S.hot, t), [a, b, c, d] = s, by = (x) => (x.exact ? "" : "<small>ชื่อคล้าย ไม่ใช่รูปตรง</small>");
  const tile = (x, name, big, sub) => `<div class="sig ${x.to > 0 ? "up" : x.to < 0 ? "dn" : ""}"><span>${name}</span><b>${big}</b>${sub}<em>${x.to > 0 ? "▲ ไปทางแพง" : x.to < 0 ? "▼ ไปทางถูก" : x === a && x.exact && x.n < 3 ? "มีน้อย" : "ยังบอกไม่ได้"}</em></div>`;
  return `<div class="sigs">${tile(a, "ขายอยู่ตอนนี้", a.n ? `${a.n} ชิ้น` : "ไม่มีเลย", by(a))}${tile(b, "เคยขายได้", b.price === null ? "ไม่เจอ" : yen(b.price), b.price === null ? "" : `<small>${thb(b.price)} จาก ${b.n} ครั้ง${b.mixed ? "<br>มีทั้งถูกและแพง" : ""}</small>`)}${tile(c, "ซื้อตอนนี้ ถูกสุด", c.price === null ? "ไม่มีให้ซื้อ" : yen(c.price), c.price === null ? "" : `<small>${thb(c.price)}</small>${by(c)}`)}${tile(d, "ประวัติ", { few: "ลิมิเต็ด", many: "ไม่จำกัด", both: "มีจำกัดบางส่วน" }[d.side] || (t?.no === "wait" ? "กำลังค้น…" : !t || t.no === "err" ? "ยังไม่ได้ค้น" : t.pages?.length ? "เจอ แต่ไม่ชัด" : "ไม่พบ"), d.side ? "<small>จากผู้ผลิตหรือข่าว</small>" : "")}</div>${clash(s) ? `<div class="clash">สัญญาณไม่ตรงกัน มีทั้งข้อที่ไปทางแพงและทางถูก ดูทีละข้อก่อนตัดสินใจ</div>` : ""}`;
}
const TELL = { lottery: "ต้องลงชื่อจับสลากก่อนถึงซื้อได้", number: "ทำออกมาจำนวนจำกัด", order: "ผลิตตามยอดสั่งจองเท่านั้น", event: "ขายหรือแจกเฉพาะในงาน", only: "ขายเฉพาะบางร้านหรือบางช่องทาง", bonus: "ของแถม แยกซื้อไม่ได้", last: "รางวัลพิเศษของคนที่จับฉลากใบสุดท้าย", anniv: "ทำขึ้นในโอกาสครบรอบหรือวันเกิด", drawn: "ใช้ภาพที่วาดขึ้นใหม่", collab: "สินค้าคอลแลบ", kuji: "ของรางวัลจากการจับฉลาก (Kuji)", prize: "ของรางวัลจากตู้คีบ", gacha: "มาจากตู้กาชาปอง", again: "เคยผลิตซ้ำหรือวางขายอีกรอบ", shops: "วางขายตามร้านทั่วไป", ended: "ปิดการขายไปแล้ว" };
/** Where the item comes from and whether few were made. Every line links to the page that says so. */
function storyHtml(row) {
  const r = row.r, t = row.story, ask = r.query && S.key ? `<button class="icon" data-a="story" style="width:100%">ค้นประวัติชิ้นนี้ (ใช้โควตา 1 ครั้ง)</button>` : "", sellers = (r.about || []).map((k) => FACT[k]), said = sellers.length ? `<p class="said">ผู้ขายเขียนไว้ว่าเป็น: ${sellers.join(", ")} <small>(คำของผู้ขาย ยังไม่ยืนยัน)</small></p>` : "";
  const from = (p) => ext(p.link, esc(siteName(p)), "in"), day = t?.day ? `<li>วางขายราว ${new Date(t.day + "-15").toLocaleDateString("th-TH-u-ca-gregory", { month: "short", year: "numeric" })}</li>` : "";
  const body = t?.no === "wide" || (!t && storyless(r)) ? `<p>รู้แค่ชื่อกว้างๆ ถ้าค้นจะได้ประวัติของสินค้าอื่น จึงไม่ค้นให้</p>` : !t ? `<p>ยังไม่ได้ค้น</p>${ask}` : t.no === "wait" ? `<div class="wait">กำลังหาจากเว็บผู้ผลิตและข่าว…</div>` : t.no === "err" ? `<p>ค้นประวัติไม่สำเร็จ ${esc(t.msg)}</p>${ask}`
    : `${{ few: `<mark class="few">ลิมิเต็ด มีจำนวนจำกัด</mark>`, many: `<mark class="many">ไม่ใช่ของจำนวนจำกัด เท่าที่เจอ</mark>`, both: `<mark class="few">มีส่วนที่จำกัด แต่ก็มีขายทั่วไปด้วย</mark>` }[t.side] || ""}${t.facts.length || day ? `<ul>${t.facts.map((f) => `<li>${f.w > 0 ? `<b>${TELL[f.k]}</b>` : TELL[f.k]} ${from(t.pages[f.n[0]] || t.pages[0])}</li>`).join("")}${day}</ul>` : ""}${!t.pages.length ? `<p><b>ไม่พบ</b>ข้อมูลจากผู้ผลิต ข่าว หรือร้านทางการ ไม่ได้แปลว่าเป็นของธรรมดา</p>` : !t.side ? `<p><b>พบ</b>หน้าข้อมูลของสินค้านี้ แต่ไม่ได้บอกว่าจำนวนจำกัดหรือไม่ อ่านต่อที่ ${t.pages.slice(0, 2).map(from).join(" ")}</p>` : ""}`;
  return `<h2 id="story">ประวัติสินค้า <small>จากผู้ผลิต ข่าว ร้านทางการ</small></h2><div class="about story">${body}${said}${t?.at ? `<p><small>จำจากที่ค้นไว้เมื่อ ${dmy(t.at)} ไม่เสียโควตา</small></p>${ask.replace("ค้นประวัติชิ้นนี้", "ค้นใหม่อีกครั้ง")}` : ""}</div>`;
}
/** The same shop boxes in the same place for every item: the very listing where the picture matched (outlined), else that shop's search with the name filled in.
 *  Suruga-ya and 1999.co.jp block programs, so theirs carry a price only when Google Lens brought it along. */
function sitesHtml(r) {
  const q = encodeURIComponent(r.query || r.title || ""), own = Object.fromEntries((r.shops || []).map((s) => [s.shop, s])), box = (u, n, t, on) => `<a href="${web(u)}" target="_blank" rel="noreferrer noopener"${on ? ' class="own"' : ""}>${n}<small>${t}</small></a>`;
  const found = (s) => box(s.url, s.shop, ["รูปตรง", s.price ? yen(s.price) : "", s.sold === true ? "ขายแล้ว" : s.sold === false ? "ยังขายอยู่" : "", s.set ? "ขายเป็นชุด" : ""].filter(Boolean).join(" "), true), h = hobbySearch(r);
  const near = r.lens.find((m) => shopOf(m) === "Suruga-ya" && isYen(m)), always = [["Mercari", "https://jp.mercari.com/search?keyword="], ["Yahoo Japan", "https://auctions.yahoo.co.jp/search/search?p="], ["Suruga-ya", "https://www.suruga-ya.jp/search?category=&search_word="], ["Rakuma", "https://fril.jp/s?query="]];
  const l = [...always.map(([n, u]) => (own[n] ? found(own[n]) : n === "Suruga-ya" && near ? box(near.link, n, `ของคล้าย ${yen(near.price)}`) : q ? box(u + q, n, "ค้นด้วยชื่อ") : "")), h ? box(h.url, "1999.co.jp", h.own ? `หน้าของชิ้นนี้ ${h.price ? yen(h.price) : "ดูราคาเปิดตัว"}` : "ดูราคาเปิดตัว ค้นด้วยชื่อ", h.own) : "", ...(r.shops || []).filter((s) => !always.some(([n]) => n === s.shop)).map(found)].join("");
  return l && `<h2>เปิดดูในเว็บ</h2><div class="go sites">${l}</div>`;
}
/** Strike out listings that are something else: the price is worked out again at once, without a new search. */
const cutHtml = (row) => !row.r.base || !row.r.list.length ? "" : cut ? `<div class="cutbar"><span>แตะรูปที่ไม่ใช่ชิ้นนี้${row.no?.length ? ` ตัดไป ${row.no.length}` : ""}</span>${row.no?.length ? `<button class="icon" data-a="uncut">เอากลับ</button>` : ""}<button class="icon done" data-a="cut">เสร็จแล้ว</button></div>`
  : `<div class="cutask"><button class="icon" data-a="cut">มีรูปที่ไม่ใช่ชิ้นนี้? ตัดออก${row.no?.length ? ` (ตัดไปแล้ว ${row.no.length})` : ""}</button></div>`;
function holdHtml(row) {
  const b = before(row); return `<div class="hold${ticked(row) ? " on" : ""}">${row.old && !fromTodo ? againHtml(row).replace(/<button class="more">.*?<\/button>/, "") : savedHtml(row)}${row.done && !row.old && !row.pin?.length && !row.none && !certain(row) && !failed(row) ? `<button class="nope" data-none="${row.i}">ไม่มีตัวไหนใช่<small>เก็บไว้ก่อน แบบยังไม่ยืนยัน</small></button>` : ""}${sawHtml(row)}${b ? `<small>เคยเก็บชิ้นนี้ไว้เมื่อ ${dmy(b.t)}</small>` : ""}</div>`;
}
function itemHtml(row) {
  const r = row.r || { status: "none", list: [], lens: [], errs: [], title: "" }, L = r.list, own = mine(r), sp = row.done ? special(r, S.hot, row.story) : [], q = r.query || r.title, one = L.filter((i) => !i.other && !i.lot && !i.kin), lot = L.filter((i) => i.lot).sort((a, b) => (b.pts >= 8) - (a.pts >= 8) || b.price - a.price), sold = one.filter((i) => i.sold).sort((a, b) => b.price - a.price), sale = one.filter((i) => !i.sold).sort((a, b) => a.price - b.price);
  const range = own && !r.unsure && r.status !== "sale" && r.high > r.low ? `ต่ำสุด ${yen(r.low)} (${thb(r.low)})<br>สูงสุด ${yen(r.high)} (${thb(r.high)})` : "";
  const lensList = [...r.lens].map((m, n) => ({ m, n })).sort((a, b) => siteRank(a.m) - siteRank(b.m) || a.n - b.n);
  return `<div class="screen"><div class="bar"><button class="icon" data-a="back">‹ ตาราง</button><b>ชิ้นที่ ${row.i + 1}</b>${leftHtml()}</div>${note ? `<div class="note">${esc(note)}</div>` : ""}
    ${row.memT ? `<div class="note ok">เคยเลือกตัวนี้ไว้เมื่อ ${dmy(row.memT)} รอบนี้ไม่ใช้โควตา ราคาอัปเดตใหม่แล้ว${row.done && img ? `<button class="icon" data-a="anew">ไม่ใช่ตัวเดิม ค้นใหม่ (ใช้ 1 โควตา)</button>` : ""}</div>` : ""}${oldHtml(row)}${row.done ? specialHtml(sp, row) + kindHtml(row, sp.length > 0) : ""}<div class="hero"><div class="pic" style="--c:${color(row.i)}">${row.thumb ? `<img src="${row.thumb}" alt="">` : ""}</div><div>${row.done ? priceHtml(r) : `<div class="wait">${esc(row.state)}</div>`}${range ? `<div class="sub">${range}</div>` : ""}</div></div>
    ${row.done ? bareHtml(r) + nextHtml(row) + kinHtml(r) + holdHtml(row) + (phoneLens() && row.thumb ? `<div class="hold"><button data-a="lens">ส่องชิ้นนี้ใน Google Lens บนมือถือ<small>เปิดแอป Google ให้ ไม่เสียโควตา</small></button></div>` : "") + sitesHtml(r) + signalsHtml(r, row.story) + storyHtml(row) + aboutHtml(r) : ""}${own || !L.length ? "" : `<h2>ชื่อคล้าย แต่เป็นคนละชิ้น <small>ไว้ไล่ดูเอง ราคาในส่วนนี้ไม่ใช่ของชิ้นนี้</small></h2>`}<div class="jp">${esc(r.title || "ไม่รู้ว่าคืออะไร")}</div>
    ${r.kinds ? `<div class="note ok">ลายเดียวกันมีขายหลายแบบ: ${Object.entries(r.kinds).map(([k, v]) => `${esc(k)} ${yen(v)}`).join(", ")}</div>` : ""}
    ${r.lines && row.done ? `<h2 id="lines">ของในมือคือรุ่นไหน <small>แตะเลือก ราคาจะเปลี่ยนตาม</small></h2><div class="grid lines">${r.lines.map((l) => `<button class="cell${l.line === (r.picked || (r.choose ? "" : r.line)) ? " on" : ""}" data-line="${esc(l.line)}"><span class="ph"><img src="${web(l.thumb)}" loading="lazy" alt=""></span><b>≈${yen(l.price)}</b><small>${esc(LINE(l.line))}</small></button>`).join("")}</div>` : ""}
    ${r.errs.map((e) => `<div class="note">${esc(e.message)}</div>`).join("")}
    ${sold.length || sale.length ? `<div class="go">${sold.length ? `<button data-src="#sold" class="real">ดูที่ขายแล้ว${own ? "" : " ชื่อคล้าย"}</button>` : ""}${sale.length ? `<button data-src="#sale" class="green">ยังขายอยู่${own && onSale(r) ? ` ${onSale(r)} ชิ้น` : " ชื่อคล้าย"}</button>` : ""}</div>` : ""}
    ${row.done ? cutHtml(row) : ""}
    ${grid("sold", "ขายแล้ว", sold)}${grid("sale", "ยังขายอยู่", sale, own && onSale(r))}${lot.length ? `<h2 id="lots">ขายรวมหลายชิ้น <small>ราคาทั้งชุด ไม่ใช่ราคาของชิ้นเดียว</small></h2><div class="grid">${lot.slice(0, 24).map(cell).join("")}</div>` : ""}
    ${lensList.length ? `<h2 id="lens">Google Lens เจอที่เว็บเหล่านี้ <small>${lensList.length} แห่ง</small></h2><div class="list">${lensList.map(({ m, n }) => lensRow(row, m, n)).join("")}</div>` : ""}
    ${row.done && img ? `<details><summary>แก้คำค้นเอง (ไม่จำเป็น ไม่เสียโควตา)</summary><input class="field" id="q" value="${esc(q)}"><button class="icon" data-a="again" style="width:100%">ค้นใหม่ด้วยคำนี้</button></details>` : `<div style="height:40px"></div>`}</div>`;
}
let queued = false, held = false, jump = "";
function draw() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (held || (screen === "item" && ["q", "memo"].includes(document.activeElement?.id)) || (["settings"].includes(screen) && root.querySelector(".set") && document.activeElement?.tagName === "INPUT")) return; const y = scrollY, keep = screen === "table" && y > 0 && [...root.querySelectorAll("tr.item")].find((e) => e.getBoundingClientRect().bottom > 130), at = keep && keep.getBoundingClientRect().top, d = root.querySelector("details")?.open; if (screen === "photo" && !img && !detecting) screen = "home"; root.innerHTML = VIEW[screen](); if (d && root.querySelector("details")) root.querySelector("details").open = true; if (screen === "table" || screen === "item") scrollTo(0, y); if (keep && screen === "table") { const el = root.querySelector(`[data-row="${keep.dataset.row}"]`); if (el) scrollBy(0, el.getBoundingClientRect().top - at); } if (jump && screen === "item") { const el = root.querySelector(jump); jump = ""; el?.scrollIntoView(); } watchPrices(); }); }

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
  cam: () => pickFile(true), pick: () => pickFile(false), back, settings: () => { note = ""; go("settings"); known.sync(true); }, search: searchAll,
  lens: async () => { const row = rows[open]; try { const jpg = img && row.b ? await dataUrl(await crop(row.b, 1000)) : row.big || row.thumb; await phoneLens().open({ jpg: jpg.split(",")[1] }); } catch { note = "เปิด Google Lens ไม่ได้ มือถือเครื่องนี้อาจไม่มีแอป Google"; go("item"); } },
  todo: () => openTodo("open"), misses: () => openTodo("none"), past: () => { note = ""; go("past"); }, kept: () => { note = ""; go("kept"); }, send: () => { sendErr = ""; send(); draw(); }, copy: async () => { note = (await copyTable()) ? `คัดลอก ${kept.length} ชิ้นแล้ว เปิด Google Sheets แตะช่องแรก แล้วกดวาง` : "คัดลอกไม่สำเร็จ ลองอีกครั้ง"; draw(); scrollTo(0, 0); },
  wipe: () => { if (!wipe) { wipe = true; return draw(); } wipe = false; kept = kept.filter((k) => (rows.length && k.t === scanT) || (S.sheet && !k.sent)); store2(); draw(); },
  add: () => { const s = 0.3 * Math.min(img.width, img.height); boxes.push({ x: (img.width - s) / 2, y: (img.height - s) / 2, w: s, h: s }); sel = boxes.length - 1; note = ""; draw(); },
  solo: () => { if (sel >= 0) { boxes = [boxes[sel]]; sel = 0; draw(); } },
  del: () => { if (sel >= 0) { boxes.splice(sel, 1); sel = -1; draw(); } },
  save: () => { const v = (id) => root.querySelector(id).value.trim(); if (v("#k")) localStorage.setItem("serpKey", v("#k").replace(/\s/g, "")); if (Number(v("#r")) > 0) localStorage.setItem("rate", v("#r")); if (Number(v("#h")) === HOT) localStorage.removeItem("hot"); else if (Number(v("#h")) > 0) localStorage.setItem("hot", v("#h")); localStorage.setItem("phone", v("#n").slice(0, 30)); const g = v("#g"); if (g && !sheet.ok(g)) { note = "ลิงก์ Google Sheets ไม่ถูก ต้องขึ้นต้นด้วย https://script.google.com และลงท้ายด้วย /exec"; document.activeElement?.blur(); return draw(); } if (g && g !== S.sheet) { localStorage.setItem("sheet", g); kept.forEach((k) => (k.sent = false)); gone = []; sendErr = ""; store2(); known.sync(true); } note = ""; quota = null; refreshQuota(); back(); },
  /** Today's price for something in the table: its own row takes the new price, day and phone. other = it is not that thing after all, so it gets a row of its own. */
  anew: (other) => { const row = rows[open], keepIt = row.old && other !== true; Object.assign(row, { fresh: true, twins: null, oid: keepIt ? row.oid : "", loose: keepIt && row.loose, old: 0, oldPic: "", by: "", keep: null, mem: undefined, memT: 0, story: null, done: false, r: null, raw: null, none: false, tick: undefined, state: "กำลังดูว่าคืออะไร…", ...(keepIt ? {} : { pin: [], packs: {}, memo: "", no: [], kind: "", set: 0 }) }); draw(); one(row, scanId).then(() => { save(); refreshQuota(); }); },
  again: () => { const row = rows[open], q = root.querySelector("#q").value.trim(); if (!q) return; document.activeElement?.blur(); row.done = false; row.r = null; row.no = []; row.pin = []; row.story = null; row.state = "กำลังหาราคา…"; draw(); one(row, scanId, q).then(save); },
  story: () => { const row = rows[open]; tell(row, scanId).then(() => { save(); refreshQuota(); }); }, cut: () => { cut = !cut; draw(); }, uncut: () => strike([]),
  retry: async () => { rested(); scanning = true; const me = scanId, again = rows.filter((r) => !r.old && r.r?.errs?.length); again.forEach((r) => { r.done = false; r.r = null; r.state = "รอคิว…"; }); draw(); await lanes(again, 5, (r) => one(r, me)); if (me === scanId) { scanning = false; draw(); save(); refreshQuota(); } },
  check: async () => {
    const out = root.querySelector("#chk"), T = [["Mercari", () => mercari.search("フィギュア", "sold", 5).then((l) => l.length)], ["Yahoo Japan", () => yahoo.search("フィギュア", "sold", 5).then((l) => l.length)], ...(S.sheet ? [["Google Sheets", () => sheet.ping(S.sheet)]] : []), ["Google Lens", () => (S.key ? lens.quota(S.key).then((q) => q.left >= 0) : Promise.reject(new Error("ยังไม่ได้ใส่ key")))]];
    out.innerHTML = T.map(([n], i) => `<div id="t${i}" class="wait">${n}</div>`).join(""); await Promise.all(T.map(async ([n, f], i) => { let t; try { const got = await f(); t = got ? `✓ ${n} ใช้ได้${got.name ? ` (${got.name})` : ""}` : `✕ ${n} ไม่มีข้อมูลกลับมา (EMPTY)`; } catch (e) { t = `✕ ${e.message}`; } const el = root.querySelector("#t" + i); if (el) { el.className = ""; el.textContent = t; } }));
  },
};
const pinned = (row, r) => { if (!row.pin?.length) return r; row.raw = r; const no = new Set(row.no || []); return pin(r, row.pin, row.packs, row.pin.flatMap((u) => row.twins?.[u] || []).filter((i, n, l) => !no.has(i.url) && l.findIndex((x) => x.url === i.url) === n)); };
/** The picked listing becomes what everything is held against: its sales and what is on sale now are gathered by its name and picture, and the row in the table follows. */
async function gather(row) {
  const base = scanT, live = () => rows.includes(row), todo = (row.pin || []).filter((u) => !row.twins?.[u] && !row.r.list.find((i) => i.url === u)?.pack); if (!todo.length || row.busy) return;
  row.busy = true; draw();
  for (const u of todo) try {
    const m = (row.raw || row.r).lens.find((x) => x.link === u), i = row.r.list.find((x) => x.url === u); let pic = null; for (const p of [...(i ? large({ ...i, id: /m\d{6,}/.exec(u)?.[0] || i.id }).slice(0, 1) : []), i?.thumb || m?.thumb]) if (p && !pic) pic = await photo(p);
    if (!pic) continue; const got = await twins({ title: i?.name || m.title, link: u, thumb: i?.thumb || m.thumb, site: i?.site || m?.site || SRC[i?.src] || "", price: i?.price || 0, cur: "¥", priceText: "", sold: i?.sold, at: i?.at }, { blob: await jpeg(pic, 1000), small: await jpeg(pic, 400), cmp });
    if (got.list.length || !got.errs.length) row.twins = { ...row.twins, [u]: got.list };
  } catch { /* the picked listing's own price stands */ }
  row.busy = false; if (row.pin?.length && row.r && row.done) row.r = pinned(row, unpinned(row)); if (live()) { draw(); save(); } else if (row.r && row.done) keep([row], base); if (live() && (row.pin || []).some((u) => !todo.includes(u) && !row.twins?.[u])) gather(row); // another one was picked meanwhile
}
/** The answer before anything was pointed at; a scan opened again rebuilds it from its listings. */
const unpinned = (row) => !row.pin?.length ? row.r : row.raw || trimmed(row, row.r);
/** The answer without what the owner struck out and without other kinds of goods. */
const trimmed = (row, r) => { const out = [...(row.no || []), ...(row.kind ? otherSorts(r, row.kind) : [])]; return r.base && (out.length || row.r === r) ? without(r, out) : r; };
function strike(l) { const row = rows[open]; row.no = l; row.r = pinned(row, trimmed(row, row.r)); draw(); save(); }
/** "Not this one": every listing the app took for it is struck out, until none is left that it would call the same thing. The owner then picks from the look-alikes. */
function wrong(row) {
  row.none = false; row.tick = row.old ? false : undefined; row.pin = []; row.raw = null; if (row.r.base) row.r = trimmed(row, row.r);
  for (let k = 0; k < 6 && mine(row.r) && row.r.base; k++) { const l = [...row.r.list.filter((i) => i.sure || i.look || i.used || i.pts >= 8).map((i) => i.url), ...row.r.lens.filter((m) => m.same).map((m) => m.link)], n = new Set([...(row.no || []), ...l]); if (n.size === (row.no || []).length) break; row.no = [...n]; row.r = trimmed(row, row.r); }
  if (mine(row.r)) row.r = { ...row.r, status: "none", from: "", why: "", price: null, sale: null, sold: null, recolor: false, kinds: null, lines: null, list: row.r.list.map((i) => ({ ...i, sure: false, look: false, used: false })) }; // a price that rests on something else than listings
  draw(); save(); fill(row, () => rows.includes(row));
}
/** None of the look-alikes is it: kept as unsettled, so it is not forgotten. A second tap opens the choice again. */
function noneOf(row) { row.none = !row.none; row.tick = row.none ? true : row.oid && !row.loose ? undefined : false; draw(); save(); }
/** The same drawing is sold as several kinds of goods; the owner knows which one is in hand. */
function choose(row, kind) { row.kind = kind; row.r = trimmed(row, row.r); if (row.old) row.tick = true; draw(); save(); }
/** "This is the one": the listing or page the owner points at gives this item's price and link from now on, here and in the table, and puts the item there (30 Dec 2026). A second tap takes the choice back, the item stays. */
function point(row, url) {
  const was = row.pin || [], bare = unpinned(row); row.pin = was.includes(url) ? was.filter((u) => u !== url) : [...was, url]; row.r = pinned(row, bare); row.none = false; row.tick = row.pin.length || (row.oid && !row.loose) ? true : row.old ? false : undefined; draw(); save(); picks.keep(row);
  priced(row, url); gather(row);
}
/** A page the owner picked says its price only when it is read. */
function priced(row, url) {
  const m = (row.raw || row.r).lens.find((x) => x.link === url); if (m && row.pin.includes(url) && !isYen(m) && !m.ask && shopPage(m)) ask(m).then(() => { if (row.pin?.includes(url) && rows.includes(row)) { row.r = pinned(row, row.raw || row.r); draw(); save(); picks.keep(row); } }, () => {});
}
function pickFile(cam) { const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; if (cam) i.setAttribute("capture", "environment"); i.style.display = "none"; i.id = cam ? "fcam" : "fpick"; document.getElementById(i.id)?.remove(); document.body.append(i); i.onchange = () => { openPhoto(i.files[0]); i.remove(); }; i.click(); }

export async function start(e) {
  env = e; root = document.getElementById("app");
  const css = document.createElement("link"); css.rel = "stylesheet"; css.href = env.urls["style.css"]; await new Promise((r) => { css.onload = css.onerror = r; document.head.append(css); });
  root.addEventListener("input", (ev) => { if (ev.target.id === "memo") rows[open].memo = ev.target.value.trim(); }); root.addEventListener("change", (ev) => { if (ev.target.id === "memo") { save(); picks.keep(rows[open]); } });
  root.addEventListener("click", (ev) => {
    const no = ev.target.closest("[data-no]"); if (no) return strike([...new Set([...(rows[open].no || []), no.dataset.no])]);
    const old = ev.target.closest("[data-past]"); if (old) return past.show(Number(old.dataset.past));
    const pn = ev.target.closest("[data-pin]"); if (pn) return point(rows[pn.dataset.of ?? open], pn.dataset.pin);
    const pk = ev.target.closest("[data-pack]"); if (pk) { const row = rows[pk.dataset.of], u = pk.dataset.pack; row.packs = { ...row.packs, [u]: pk.getAttribute("aria-checked") !== "true" }; row.r = pinned(row, unpinned(row)); draw(); picks.keep(row); return save(); }
    const an = ev.target.closest("[data-anew]"); if (an) { open = Number(an.dataset.anew); return DO.anew(an.dataset.other === "1"); }
    const wr = ev.target.closest("[data-wrong]"), nn = ev.target.closest("[data-none]"), kd = ev.target.closest("[data-kind]"), gl = ev.target.closest("[data-lens]"); if (wr) return wrong(rows[wr.dataset.wrong]); if (nn) return noneOf(rows[nn.dataset.none]); if (kd) return choose(rows[kd.dataset.of], kd.dataset.kind); if (gl) { open = Number(gl.dataset.lens); return DO.lens(); }
    const tk = ev.target.closest("[data-tick]"), dr = ev.target.closest("[data-drop]"); if (tk) { const row = rows[tk.dataset.tick]; row.tick = !ticked(row); row.saw = false; if (row.tick && byApp(row)) delete row.tick; save(); return draw(); }
    const sw = ev.target.closest("[data-saw]"); if (sw) { const row = rows[sw.dataset.saw]; row.saw = !row.saw; save(); return draw(); }
    if (dr) { const id = dr.dataset.drop, row = rows.find((r) => idOf(r) === id); if (row) row.tick = false; kept = kept.filter((k) => k.id !== id); gone.push(id); known.forget(id); store2(); if (row) save(); return draw(); }
    if (ev.target.closest("a")) return; // opens a post, not the row under it
    const ln = ev.target.closest("[data-line]"), to = ev.target.closest("[data-src]"); if (ln) { rows[open].r = pickLine(rows[open].r, ln.dataset.line); draw(); save(); return scrollTo(0, 0); }
    if (to) jump = to.dataset.src; if (to && screen === "item") return draw();
    const a = ev.target.closest("[data-a]"), s = ev.target.closest("[data-sort]"), r = ev.target.closest("[data-row]") || (screen === "table" && ev.target.closest(".box"));
    if (a) return a.disabled ? null : DO[a.dataset.a](); if (s) { const by = s.dataset.sort; sort = sort.by === by ? { by, dir: -sort.dir } : { by, dir: by === "price" ? -1 : 1 }; sort.tap = true; return draw(); }
    if (r) { tableY = scrollY; open = Number(r.dataset.row ?? r.dataset.i); cut = false; go("item"); }
  });
  root.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.matches("[data-row]")) ev.target.click(); });
  root.addEventListener("error", (ev) => { if (ev.target.tagName === "IMG") ev.target.style.visibility = "hidden"; }, true);
  gestures(); addEventListener("resize", () => { if (!g) draw(); });
  known.loaded = known.load(); // before the first send, which words the table anew from what is kept
  addEventListener("online", send); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") send(); else if (scanning) keep(); }); send(); // closed half way: what is done is in the table
  window.wawaBack = back; window.wawaIdle = () => screen === "home" && !document.getElementById("fcam") && !document.getElementById("fpick");
  // an app left open for days still gets its fixes: coming back to the empty first screen starts it afresh, and that looks for a newer copy
  const born = Date.now(); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - born > 10 * 60e3 && window.wawaIdle()) location.reload(); });
  if (!restore()) screen = S.key ? "home" : "settings"; root.innerHTML = VIEW[screen]();
  past.load(); picks.load(); refreshQuota(); known.loaded.then(() => known.old()).then(() => past.late()).then(() => known.sync(true)).then(() => { if (screen === "home") draw(); }); setTimeout(() => [640, 384].forEach((size, n) => workers().all[n].call("load", { size }).catch(() => {})), 300); // model ready before the first photo
}
