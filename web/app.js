import { prices } from "./mercari.js";
import { splitItems, cropToBlob } from "./split.js";
import { hostImage, lensSearch, pickKeyword, otherPrices, shorten } from "./lens.js";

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

let images = []; // HTMLImageElement[]
let boxes = [];  // boxes on images[0], in image pixels; user can add (drag) or remove (tap)
const wrap = $("previewWrap"), prev = $("preview");
const scale = () => ({ sx: prev.clientWidth / prev.naturalWidth, sy: prev.clientHeight / prev.naturalHeight });
function drawBoxes() {
  const { sx, sy } = scale();
  document.querySelectorAll(".box").forEach((b) => b.remove());
  boxes.forEach((box, i) => {
    const d = document.createElement("div"); d.className = "box"; d.textContent = i + 1;
    Object.assign(d.style, { left: box.x * sx + "px", top: box.y * sy + "px", width: box.w * sx + "px", height: box.h * sy + "px" });
    d.onclick = (e) => { e.stopPropagation(); boxes.splice(i, 1); drawBoxes(); hint(); };
    wrap.appendChild(d);
  });
}
const hint = () => status(boxes.length ? `${boxes.length} ชิ้น (ลากนิ้วบนรูปเพื่อเพิ่มกรอบ แตะกรอบเพื่อลบ)` : "ลากนิ้วบนรูปเพื่อตีกรอบรอบของแต่ละชิ้น");
// drag on the photo = new box
let drag = null;
const pt = (e) => { const r = prev.getBoundingClientRect(), { sx, sy } = scale(); return { x: Math.min(Math.max(e.clientX - r.left, 0), r.width) / sx, y: Math.min(Math.max(e.clientY - r.top, 0), r.height) / sy }; };
wrap.onpointerdown = (e) => { if (prev.hidden || e.target.classList.contains("box")) return; drag = { a: pt(e), el: document.createElement("div") }; drag.el.className = "box new"; wrap.appendChild(drag.el); wrap.setPointerCapture(e.pointerId); };
wrap.onpointermove = (e) => { if (!drag) return; const b = pt(e), { sx, sy } = scale(); const x = Math.min(drag.a.x, b.x), y = Math.min(drag.a.y, b.y); Object.assign(drag.el.style, { left: x * sx + "px", top: y * sy + "px", width: Math.abs(b.x - drag.a.x) * sx + "px", height: Math.abs(b.y - drag.a.y) * sy + "px" }); };
wrap.onpointerup = (e) => { if (!drag) return; const b = pt(e); const box = { x: Math.min(drag.a.x, b.x), y: Math.min(drag.a.y, b.y), w: Math.abs(b.x - drag.a.x), h: Math.abs(b.y - drag.a.y) }; drag.el.remove(); drag = null; if (box.w > 20 && box.h > 20) boxes.push(box); drawBoxes(); hint(); };
wrap.onpointercancel = () => { if (drag) drag.el.remove(); drag = null; };
const status = (t) => ($("status").textContent = t);

async function loadFiles(files) {
  images = [];
  for (const f of files) {
    const img = new Image(); img.src = URL.createObjectURL(f);
    await img.decode(); images.push(img);
  }
  prev.src = images[0].src; prev.hidden = false; await new Promise((r) => requestAnimationFrame(r));
  boxes = $("noSplit").checked ? [] : splitItems(images[0]);
  drawBoxes(); hint();
  $("btnGo").disabled = !images.length;
}
$("cam").onchange = (e) => loadFiles(e.target.files);
$("pick").onchange = (e) => loadFiles(e.target.files);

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

$("btnGo").onclick = async () => {
  if (!S.key) { $("settings").hidden = false; status("ใส่ SerpApi key ก่อน"); return; }
  $("btnGo").disabled = true; $("results").innerHTML = "";
  const rows = [];
  try {
    // 1) split
    const crops = [];
    for (const img of images) {
      let bs = img === images[0] ? boxes : ($("noSplit").checked ? [] : splitItems(img));
      if (!bs.length) bs = [{ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }]; // no box = whole photo
      for (const b of bs) crops.push({ img, box: b, blob: await cropToBlob(img, b) });
    }
    status(`แยกได้ ${crops.length} ชิ้น`);
    // 2) per item: upload -> lens -> mercari
    for (let i = 0; i < crops.length; i++) {
      const c = crops[i]; const row = { thumb: URL.createObjectURL(c.blob), kw: "", other: [], m: null, err: "" };
      rows.push(row); render(rows);
      try {
        status(`ชิ้น ${i + 1}/${crops.length}: ค้นหาด้วยภาพ…`);
        const url = await hostImage(c.blob);
        const matches = await lensSearch(url, S.key);
        row.kw = pickKeyword(matches); row.other = otherPrices(matches);
        if (!row.kw) { row.err = "หาไม่เจอ (Lens ไม่รู้จักรูปนี้)"; render(rows); continue; }
        status(`ชิ้น ${i + 1}/${crops.length}: เช็กราคา Mercari…`);
        row.m = await priceWithFallback(row.kw); row.kw = row.m.kw;
      } catch (e) { row.err = e.message; }
      render(rows);
    }
    status("เสร็จ");
  } catch (e) { status("ผิดพลาด: " + e.message); }
  $("btnGo").disabled = false;
};


function render(rows) {
  const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => (b.r.m?.soldMax?.price || 0) - (a.r.m?.soldMax?.price || 0));
  $("results").innerHTML = sorted.map(({ r, i }) => {
    const m = r.m;
    let body;
    if (r.err) body = `<div class="none">${esc(r.err)}</div>`;
    else if (!m) body = `<div class="mute">กำลังค้นหา…</div>`;
    else if (!m.nSold && !m.cheapest) body = `<div class="none">หาไม่เจอใน Mercari ด้วยคำนี้ ลองแก้คำค้นแล้วกดค้นใหม่</div>`;
    else body = `
      <div class="price sold">ขายแล้วสูงสุด ${m.soldMax ? `<a href="${m.soldMax.url}" target="_blank"><span class="yen">${yen(m.soldMax.price)}</span></a> <span class="thb">${baht(m.soldMax.price)}</span>` : `<span class="none">หาไม่เจอ</span>`}</div>
      <div class="mute">จากที่ขายไปล่าสุด ${m.nSold} ชิ้น</div>
      <div class="price sale">ถูกสุดที่ยังขายอยู่ ${m.cheapest ? `<a href="${m.cheapest.url}" target="_blank"><span class="yen">${yen(m.cheapest.price)}</span></a> <span class="thb">${baht(m.cheapest.price)}</span> <span class="mute">(ขายอยู่ ${m.onSaleCount} ชิ้น)</span>` : `<span class="none">ไม่มี</span>`}</div>`;
    const other = r.other.length ? `<details><summary>ราคาที่เว็บอื่น (${r.other.length})</summary><ul class="other">${r.other.map((o) => `<li><a href="${esc(o.link)}" target="_blank">${esc(o.source)}</a> ${esc(o.price)} <span class="mute">${esc(o.title)}</span></li>`).join("")}</ul></details>` : "";
    return `<div class="card item" data-i="${i}"><img src="${r.thumb}"><div>
      <input class="kw" value="${esc(r.kw)}" placeholder="คำค้น (แก้แล้วกด Enter เพื่อค้นใหม่)">
      ${body}${other}</div></div>`;
  }).join("");
  $("results").querySelectorAll(".kw").forEach((inp) => {
    inp.onkeydown = async (e) => {
      if (e.key !== "Enter") return;
      const r = rows[Number(inp.closest(".item").dataset.i)]; r.kw = inp.value.trim(); r.err = ""; r.m = null; render(rows);
      try { r.m = await prices(r.kw); } catch (err) { r.err = err.message; }
      render(rows);
    };
  });
}
