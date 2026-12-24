import { prices, imageSearch } from "./mercari.js";
import { splitItems, cropToBlob, shrink } from "./split.js";
import { hostImage, lensSearch, pickKeyword, otherPrices, shorten, cleanTitle } from "./lens.js";

const $ = (id) => document.getElementById(id);
const S = { key: localStorage.getItem("serpKey") || "", rate: Number(localStorage.getItem("rate") || 0.23) };
$("serpKey").value = S.key; $("rate").value = S.rate;
$("btnSettings").onclick = () => ($("settings").hidden = !$("settings").hidden);
$("btnSaveSettings").onclick = () => {
  S.key = $("serpKey").value.trim(); S.rate = Number($("rate").value) || 0.23;
  localStorage.setItem("serpKey", S.key); localStorage.setItem("rate", S.rate); $("settings").hidden = true;
};
if (!S.key) $("settings").hidden = false;

const yen = (n) => `¥${Number(n).toLocaleString("ja-JP")}`;
const baht = (n) => `฿${Math.round(n * S.rate).toLocaleString("th-TH")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const status = (t) => ($("status").textContent = t);

// ---------- photo + boxes ----------
let img = null;      // HTMLImageElement of the current photo
let boxes = [];      // {x,y,w,h} in image pixels, + sel (selected) + done (already searched)
const wrap = $("previewWrap"), prev = $("preview");
const scale = () => ({ sx: prev.clientWidth / prev.naturalWidth, sy: prev.clientHeight / prev.naturalHeight });
const clamp = (b) => { b.x = Math.max(0, Math.min(b.x, img.naturalWidth - 20)); b.y = Math.max(0, Math.min(b.y, img.naturalHeight - 20)); b.w = Math.max(20, Math.min(b.w, img.naturalWidth - b.x)); b.h = Math.max(20, Math.min(b.h, img.naturalHeight - b.y)); return b; };

function drawBoxes() {
  const { sx, sy } = scale();
  document.querySelectorAll(".box").forEach((b) => b.remove());
  boxes.forEach((box, i) => {
    const d = document.createElement("div"); d.className = "box" + (box.sel ? " sel" : "") + (box.done ? " done" : ""); d.dataset.i = i;
    d.innerHTML = `<span class="n">${i + 1}</span><span class="x" data-act="del">✕</span><span class="rs" data-act="resize"></span>`;
    Object.assign(d.style, { left: box.x * sx + "px", top: box.y * sy + "px", width: box.w * sx + "px", height: box.h * sy + "px" });
    wrap.appendChild(d);
  });
  const sel = boxes.filter((b) => b.sel).length;
  $("btnGo").textContent = sel ? `🔍 ค้นหาชิ้นที่เลือก (${sel})` : `🔍 ค้นหาทุกชิ้น (${boxes.length || "ทั้งรูป"})`;
}
const hint = () => status(boxes.length ? "แตะกรอบ = เลือกชิ้นที่จะค้น • ลากกรอบ = ย้าย • ลากมุมขวาล่าง = ปรับขนาด • ✕ = ลบ • ลากบนรูปว่างๆ = วาดกรอบใหม่" : "ลากนิ้วบนรูปเพื่อตีกรอบรอบของแต่ละชิ้น");

// one pointer gesture: draw new / move / resize; a tap on a box toggles selection
let g = null;
const pt = (e) => { const r = prev.getBoundingClientRect(), { sx, sy } = scale(); return { x: Math.min(Math.max(e.clientX - r.left, 0), r.width) / sx, y: Math.min(Math.max(e.clientY - r.top, 0), r.height) / sy }; };
wrap.onpointerdown = (e) => {
  if (!img) return;
  const el = e.target.closest(".box"), act = e.target.dataset.act, p = pt(e);
  if (act === "del") { boxes.splice(Number(el.dataset.i), 1); drawBoxes(); return; }
  g = { p0: p, moved: false, box: el ? boxes[Number(el.dataset.i)] : null, act: act === "resize" ? "resize" : el ? "move" : "draw" };
  if (g.box) g.orig = { ...g.box }; else { g.box = { x: p.x, y: p.y, w: 0, h: 0 }; }
  wrap.setPointerCapture(e.pointerId);
};
wrap.onpointermove = (e) => {
  if (!g) return; const p = pt(e), dx = p.x - g.p0.x, dy = p.y - g.p0.y;
  if (Math.abs(dx) + Math.abs(dy) > 6 / scale().sx) g.moved = true;
  if (!g.moved) return;
  if (g.act === "move") { g.box.x = g.orig.x + dx; g.box.y = g.orig.y + dy; }
  else if (g.act === "resize") { g.box.w = g.orig.w + dx; g.box.h = g.orig.h + dy; }
  else { g.box.x = Math.min(g.p0.x, p.x); g.box.y = Math.min(g.p0.y, p.y); g.box.w = Math.abs(dx); g.box.h = Math.abs(dy); if (!boxes.includes(g.box)) boxes.push(g.box); }
  clamp(g.box); drawBoxes();
};
wrap.onpointerup = () => {
  if (!g) return;
  if (!g.moved) { if (g.act !== "draw") g.box.sel = !g.box.sel; }        // tap = select / unselect
  else if (g.act === "draw") { g.box.sel = true; }                       // new box starts selected
  if (g.act === "draw" && (g.box.w < 20 || g.box.h < 20)) boxes = boxes.filter((b) => b !== g.box);
  g = null; drawBoxes(); hint();
};
wrap.onpointercancel = () => { g = null; drawBoxes(); };

async function loadFile(f) {
  img = new Image(); img.src = URL.createObjectURL(f); await img.decode();
  prev.src = img.src; prev.hidden = false; await new Promise((r) => requestAnimationFrame(r));
  // auto boxes are only a proposal; drop anything that covers most of the photo
  boxes = $("noSplit").checked ? [] : splitItems(img).filter((b) => b.w * b.h < 0.6 * img.naturalWidth * img.naturalHeight);
  $("results").innerHTML = ""; drawBoxes(); hint();
  $("btnGo").disabled = false;
}
$("cam").onchange = (e) => e.target.files[0] && loadFile(e.target.files[0]);
$("pick").onchange = (e) => e.target.files[0] && loadFile(e.target.files[0]);
$("noSplit").onchange = () => { if (img) { boxes = []; drawBoxes(); hint(); } };

// ---------- search ----------
/** Mercari with keyword fallback: 6 -> 4 -> 3 words until >= 3 sold found */
async function priceWithFallback(kw) {
  let last = null;
  for (const n of [6, 4, 3]) {
    const k = shorten(kw, n);
    if (last && k === last.kw) continue;
    const r = await prices(k); last = { kw: k, ...r };
    if (r.nSold >= 3) break;
  }
  return last;
}

/** Identify one crop: Google Lens first (exact matches + other-site prices); Mercari's own image search as plan B. */
async function identify(blob, row, label) {
  try {
    status(`${label}: อัปโหลดรูปเพื่อค้น Google Lens…`);
    const url = await hostImage(blob);
    status(`${label}: Google Lens กำลังดู…`);
    const matches = await lensSearch(url, S.key);
    row.kw = pickKeyword(matches); row.other = otherPrices(matches); row.src = "Google Lens";
    if (row.kw) return;
    row.note = "Lens ไม่รู้จักรูปนี้";
  } catch (e) { row.note = e.message; }
  status(`${label}: ค้นด้วยภาพของ Mercari…`);
  const sim = await imageSearch(await shrink(blob, 400), "all");
  if (!sim.length) throw new Error((row.note ? row.note + " / " : "") + "Mercari ก็หาสินค้าคล้ายกันไม่เจอ");
  row.similar = sim.slice(0, 5); row.kw = cleanTitle(sim[0].name); row.src = "Mercari (สินค้าหน้าตาคล้าย)";
}

const rows = [];
$("btnGo").onclick = async () => {
  if (!S.key) { $("settings").hidden = false; status("ใส่ SerpApi key ก่อน"); return; }
  if (!img) return;
  $("btnGo").disabled = true;
  let todo = boxes.filter((b) => b.sel); if (!todo.length) todo = boxes.length ? boxes : [{ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }];
  for (let i = 0; i < todo.length; i++) {
    const b = todo[i], label = `ชิ้น ${i + 1}/${todo.length}`;
    const blob = await cropToBlob(img, b);
    const row = { thumb: URL.createObjectURL(blob), kw: "", other: [], m: null, err: "", note: "", src: "" };
    rows.unshift(row); render();
    try {
      await identify(blob, row, label);
      render(); status(`${label}: เช็กราคา Mercari จาก "${row.kw}"…`);
      row.m = await priceWithFallback(row.kw); row.kw = row.m.kw;
    } catch (e) { row.err = e.message; }
    b.done = true; b.sel = false; render();
  }
  drawBoxes(); status("เสร็จ ✓ แตะชิ้นถัดไปแล้วกดค้นหาได้เลย");
  $("btnGo").disabled = false;
};

function render() {
  $("results").innerHTML = rows.map((r, i) => {
    const m = r.m;
    let body;
    if (r.err) body = `<div class="none">หาไม่เจอ: ${esc(r.err)}</div>`;
    else if (!m) body = `<div class="mute">กำลังค้นหา…</div>`;
    else if (!m.nSold && !m.cheapest) body = `<div class="none">หาไม่เจอใน Mercari ด้วยคำนี้ ลองแก้คำค้นแล้วกดค้นใหม่</div>`;
    else body = `
      <div class="price sold">ขายแล้วสูงสุด ${m.soldMax ? `<a href="${m.soldMax.url}" target="_blank"><span class="yen">${yen(m.soldMax.price)}</span></a> <span class="thb">${baht(m.soldMax.price)}</span>` : `<span class="none">หาไม่เจอ</span>`}</div>
      <div class="mute">จากที่ขายไปล่าสุด ${m.nSold} ชิ้น</div>
      <div class="price sale">ถูกสุดที่ยังขายอยู่ ${m.cheapest ? `<a href="${m.cheapest.url}" target="_blank"><span class="yen">${yen(m.cheapest.price)}</span></a> <span class="thb">${baht(m.cheapest.price)}</span> <span class="mute">(ขายอยู่ ${m.onSaleCount} ชิ้น)</span>` : `<span class="none">ไม่มี</span>`}</div>`;
    const src = r.src ? `<div class="mute">ระบุจาก: ${esc(r.src)}${r.note ? ` • ${esc(r.note)}` : ""}</div>` : "";
    const other = r.other.length ? `<details><summary>ราคาที่เว็บอื่น (${r.other.length})</summary><ul class="other">${r.other.map((o) => `<li><a href="${esc(o.link)}" target="_blank">${esc(o.source)}</a> ${esc(o.price)} <span class="mute">${esc(o.title)}</span></li>`).join("")}</ul></details>` : "";
    const sim = r.similar?.length ? `<details><summary>สินค้าหน้าตาคล้ายบน Mercari (${r.similar.length})</summary><ul class="other">${r.similar.map((o) => `<li><a href="${esc(o.url)}" target="_blank">${yen(o.price)}</a> <span class="mute">${esc(o.name).slice(0, 50)}</span></li>`).join("")}</ul></details>` : "";
    return `<div class="card item" data-i="${i}"><img src="${r.thumb}"><div>
      <input class="kw" value="${esc(r.kw)}" placeholder="คำค้น (แก้แล้วกด Enter เพื่อค้นใหม่)">
      ${body}${src}${other}${sim}</div></div>`;
  }).join("");
  $("results").querySelectorAll(".kw").forEach((inp) => {
    inp.onkeydown = async (e) => {
      if (e.key !== "Enter") return;
      const r = rows[Number(inp.closest(".item").dataset.i)]; r.kw = inp.value.trim(); r.err = ""; r.m = null; render();
      try { r.m = await prices(r.kw); } catch (err) { r.err = err.message; }
      render();
    };
  });
}
