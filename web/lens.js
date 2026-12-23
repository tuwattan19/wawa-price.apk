// Google Lens via SerpApi + keyword/price extraction from the matches.
const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
const SITE_TAIL = /\s*[|｜\-–]\s*(メルカリ|Mercari|Yahoo|ヤフオク|楽天|Amazon|駿河屋|ラクマ|アニメイト).*$/i;
const NOISE = /【.*?】|\(.*?\)|（.*?）|送料無料|中古|新品|未使用|様/g;

export async function hostImage(blob) {
  // Google Lens needs a public image URL. catbox.moe: free, no account.
  const fd = new FormData(); fd.append("reqtype", "fileupload"); fd.append("fileToUpload", blob, "item.jpg");
  const r = await fetch("https://catbox.moe/user/api.php", { method: "POST", body: fd });
  const t = (await r.text()).trim();
  if (!r.ok || !t.startsWith("http")) throw new Error("อัปโหลดรูปไม่สำเร็จ: " + t.slice(0, 100));
  return t;
}

export async function lensSearch(url, key) {
  const q = new URLSearchParams({ engine: "google_lens", url, api_key: key, hl: "ja", country: "jp" });
  const r = await fetch("https://serpapi.com/search.json?" + q);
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
