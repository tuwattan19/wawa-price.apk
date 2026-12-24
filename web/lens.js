// Google Lens via SerpApi + keyword/price extraction from the matches.
const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
const SITE_TAIL = /\s*[|｜\-–]\s*(メルカリ|Mercari|Yahoo|ヤフオク|楽天|Amazon|駿河屋|ラクマ|アニメイト).*$/i;
const NOISE = /【.*?】|\(.*?\)|（.*?）|送料無料|中古|新品|未使用|様/g;

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} ช้าเกิน ${ms / 1000} วิ`)), ms))]);

/** Multipart body built by hand (ArrayBuffer): works through CapacitorHttp, which mangles FormData+Blob. */
async function multipart(fields, fileField, blob, filename) {
  const B = "----wawa" + Math.random().toString(16).slice(2); const enc = new TextEncoder(); const parts = [];
  for (const [k, v] of Object.entries(fields)) parts.push(enc.encode(`--${B}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(enc.encode(`--${B}\r\nContent-Disposition: form-data; name="${fileField}"; filename="${filename}"\r\nContent-Type: image/jpeg\r\n\r\n`));
  parts.push(new Uint8Array(await blob.arrayBuffer())); parts.push(enc.encode(`\r\n--${B}--\r\n`));
  const len = parts.reduce((n, p) => n + p.byteLength, 0), out = new Uint8Array(len); let o = 0;
  for (const p of parts) { out.set(new Uint8Array(p.buffer ? p : p), o); o += p.byteLength; }
  return { body: out.buffer, type: `multipart/form-data; boundary=${B}` };
}

// Free anonymous image hosts, tried in order. Google Lens needs a public URL.
const HOSTS = [
  { name: "catbox", url: "https://catbox.moe/user/api.php", fields: { reqtype: "fileupload" }, file: "fileToUpload", parse: (t) => t.trim().startsWith("http") && t.trim() },
  { name: "litterbox", url: "https://litterbox.catbox.moe/resources/internals/api.php", fields: { reqtype: "fileupload", time: "1h" }, file: "fileToUpload", parse: (t) => t.trim().startsWith("http") && t.trim() },
  { name: "tmpfiles", url: "https://tmpfiles.org/api/v1/upload", fields: {}, file: "file", parse: (t) => { const u = JSON.parse(t)?.data?.url; return u && u.replace("tmpfiles.org/", "tmpfiles.org/dl/").replace(/^http:/, "https:"); } },
];
export async function hostImage(blob) {
  const errs = [];
  for (const h of HOSTS) {
    try {
      const { body, type } = await multipart(h.fields, h.file, blob, "item.jpg");
      const r = await withTimeout(fetch(h.url, { method: "POST", headers: { "Content-Type": type }, body }), 20000, h.name);
      const t = await r.text(); const u = r.ok && h.parse(t);
      if (u) return u;
      errs.push(`${h.name}: ${r.status} ${t.slice(0, 60)}`);
    } catch (e) { errs.push(`${h.name}: ${e.message}`); }
  }
  throw new Error("อัปโหลดรูปไม่สำเร็จ (" + errs.join(" / ") + ")");
}

export async function lensSearch(url, key) {
  const q = new URLSearchParams({ engine: "google_lens", url, api_key: key, hl: "ja", country: "jp" });
  const r = await withTimeout(fetch("https://serpapi.com/search.json?" + q), 40000, "Google Lens");
  const j = await r.json();
  if (j.error) throw new Error("SerpApi: " + j.error);
  return j.visual_matches || [];
}

export const cleanTitle = (t) => (t || "").replace(/<.*?>/g, "").replace(SITE_TAIL, "").replace(NOISE, " ").split(/\s+/).filter(Boolean).join(" ");

/** Keyword for Mercari: a Japanese Mercari title first, else any Japanese title, else first title. */
export function pickKeyword(matches) {
  const titles = matches.map((m) => cleanTitle(m.title));
  const merc = titles.filter((t, i) => /mercari/i.test((matches[i].link || "") + (matches[i].source || "")) && JP.test(t));
  const jp = merc.length ? merc : titles.filter((t) => JP.test(t) && t.length >= 4);
  return jp[0] || titles[0] || "";
}

export function otherPrices(matches, n = 5) {
  const out = [];
  for (const m of matches) {
    const p = m.price?.extracted_value || m.price?.value;
    if (p) out.push({ source: m.source || "", price: String(p), link: m.link || "", title: cleanTitle(m.title).slice(0, 40) });
    if (out.length >= n) break;
  }
  return out;
}

export const shorten = (kw, n) => kw.split(/\s+/).slice(0, n).join(" ");
