// Starts the app and lets it repair itself without a new APK. The program files come from, in order:
//   1. a newer copy downloaded earlier from the owner's GitHub Pages (kept on the phone, checked by SHA-256),
//   2. the copy inside the APK, which always works as the last resort.
// A downloaded copy that fails to start twice is thrown away for good.
const HOME = "https://tuwattan19.github.io/wawa-price.apk/";
const FILES = ["feat.js", "worker.js", "match.js", "sources.js", "engine.js", "style.css", "app.js"]; // each one may import only those before it
const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
const text = async (u, ms = 10000) => { const r = await limit(fetch(u, { cache: "no-store" }), ms); if (!r.ok) throw new Error("HTTP " + r.status); return limit(r.text(), ms); };
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const base = new URL("./", location.href).href;

async function start(pack) {
  const urls = {};
  for (const f of FILES) {
    let t = pack.files[f]; if (typeof t !== "string") throw new Error("missing " + f);
    t = t.replace(/from "\.\/([\w.]+)"/g, (_, n) => `from "${urls[n]}"`);
    urls[f] = URL.createObjectURL(new Blob([t], { type: f.endsWith(".css") ? "text/css" : "text/javascript" }));
  }
  const app = await import(urls["app.js"]);
  await app.start({ base, urls, version: pack.v, ota: pack.ota });
  return app;
}
async function bundled() { const v = JSON.parse(await text("version.json")).v, files = {}; await Promise.all(FILES.map(async (f) => (files[f] = await text(f)))); return { v, files }; }

async function update(current) {
  if (location.href.startsWith(HOME)) return; // the web copy is always the newest already
  const m = JSON.parse(await text(HOME + "version.json?t=" + Date.now()));
  if (!(m.v > current) || (get("ota_bad") || []).includes(m.v)) return;
  const files = {};
  for (const f of FILES) { const t = await text(`${HOME}${f}?v=${m.v}`); if ((await sha(t)) !== m.sha[f]) throw new Error("bad " + f); files[f] = t; }
  if (!put("ota", { v: m.v, files, ota: true })) return;
  if (window.wawaIdle?.()) location.reload(); // nothing on screen yet: use it now, otherwise at the next start
}

(async () => {
  const own = await bundled(); let pack = own, ota = get("ota");
  if (ota && ota.v <= own.v) { localStorage.removeItem("ota"); ota = null; }
  if (ota) {
    const n = (get("ota_try") || 0) + 1; put("ota_try", n);
    if (n > 2) { put("ota_bad", [...(get("ota_bad") || []), ota.v].slice(-20)); localStorage.removeItem("ota"); localStorage.removeItem("ota_try"); } else pack = ota;
  }
  try { await start(pack); }
  catch (e) {
    console.error(e); if (pack === own) { document.getElementById("app").innerHTML = `<div style="padding:30vh 24px;text-align:center;font-size:20px">เปิดแอปไม่สำเร็จ (APP ${String(e.message).slice(0, 80)})<br>ปิดแอปแล้วเปิดใหม่ หรือแคปหน้านี้ส่งมา</div>`; }
    else { put("ota_bad", [...(get("ota_bad") || []), pack.v].slice(-20)); localStorage.removeItem("ota"); pack = own; await start(own); }
  }
  localStorage.removeItem("ota_try");
  update(pack.v).catch((e) => console.warn("update", e.message));
})();
