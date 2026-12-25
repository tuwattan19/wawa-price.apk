// Every web site the app reads, one block per site. A site that changes is fixed here only; the others keep working.
// All listings come back in one shape: {src:"mercari"|"yahoo", id, name, price, sold, thumb, url}

/** Error that says which site failed and a short code, so one screenshot is enough to diagnose it. */
export class SiteError extends Error {
  constructor(site, code, detail = "") { super(code === "QUOTA" ? `โควตาค้นรูปของ ${site} เดือนนี้หมดแล้ว (QUOTA)` : code === "KEY" ? `SerpApi key ใช้ไม่ได้ ไปที่ตั้งค่าแล้ววาง key ใหม่ (KEY)` : `${site} ใช้ไม่ได้ชั่วคราว (${code})`); this.site = site; this.code = code; this.detail = String(detail).slice(0, 160); }
}
const slow = {}; // site -> {n: timeouts in a row, until}: after two, stop waiting for that site for a minute
async function http(site, url, opt = {}, ms = 20000) {
  if (slow[site]?.until > Date.now()) throw new SiteError(site, "TIMEOUT");
  let timer; const ctl = new AbortController();
  // the timeout also covers the body, and works even where the Android bridge ignores AbortController
  const late = new Promise((_, no) => { timer = setTimeout(() => { ctl.abort(); no(new SiteError(site, "TIMEOUT")); }, ms); });
  try {
    return await Promise.race([late, (async () => {
      const r = await fetch(url, { ...opt, signal: ctl.signal }); const text = await r.text();
      if (!r.ok) throw new SiteError(site, "HTTP " + r.status, text);
      delete slow[site]; return text;
    })()]);
  } catch (e) { if (e.code === "TIMEOUT") { const n = (slow[site]?.n || 0) + 1; slow[site] = { n, until: n > 1 ? Date.now() + 60000 : 0 }; } throw e instanceof SiteError ? e : new SiteError(site, "NET", e.message); }
  finally { clearTimeout(timer); }
}
const json = (site, t) => { try { return JSON.parse(t); } catch { throw new SiteError(site, "PARSE", t); } };
/** At most n calls of one site at a time: polite, and keeps a phone connection usable. */
function gate(n) { let free = n; const q = []; return async (fn) => { if (!free) await new Promise((r) => q.push(r)); else free--; try { return await fn(); } finally { const next = q.shift(); if (next) next(); else free++; } }; }
/** One quiet retry for a network hiccup; not for a refusal. */
async function twice(fn) { try { return await fn(); } catch (e) { if (!/NET|HTTP 5|HTTP 429/.test(e.code || "")) throw e; await new Promise((r) => setTimeout(r, 1200)); return fn(); } }

// ---------------------------------------------------------------- Mercari (api.mercari.jp, DPoP signed like the web site)
const M = "Mercari", mGate = gate(8);
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64s = (s) => b64u(new TextEncoder().encode(s));
let keyP;
const key = () => (keyP ||= (async () => {
  const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]), p = await crypto.subtle.exportKey("jwk", k.publicKey);
  return { priv: k.privateKey, jwk: { crv: p.crv, kty: p.kty, x: p.x, y: p.y }, uuid: crypto.randomUUID() };
})());
async function dpop(url, method) {
  const k = await key(), body = `${b64s(JSON.stringify({ typ: "dpop+jwt", alg: "ES256", jwk: k.jwk }))}.${b64s(JSON.stringify({ iat: Math.floor(Date.now() / 1000), jti: crypto.randomUUID(), htu: url, htm: method, uuid: k.uuid }))}`;
  return `${body}.${b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.priv, new TextEncoder().encode(body)))}`;
}
const mHead = async (url, method) => ({ "X-Platform": "web", "x-country-code": "JP", "accept-language": "ja", DPoP: await dpop(url, method) });
const mPost = (url, body) => mGate(() => twice(async () => json(M, await http(M, url, { method: "POST", headers: { "Content-Type": "application/json", ...(await mHead(url, "POST")) }, body: JSON.stringify(body) }))));
const cond = (keyword, status, sort, order) => ({
  keyword, excludeKeyword: "", sort, order, status, sizeId: [], categoryId: [], brandId: [], sellerId: [], priceMin: 0, priceMax: 0,
  itemConditionId: [], shippingPayerId: [], shippingFromArea: [], shippingMethod: [], colorId: [], hasCoupon: false, attributes: [], itemTypes: [], skuIds: [], shopIds: [], excludeShippingMethodIds: [],
});
const mItem = (i) => ({
  src: "mercari", id: i.id, name: i.name || "", price: Number(i.price), sold: /SOLD|TRADING/i.test(i.status || ""), thumb: (i.thumbnails || [])[0] || "",
  url: `https://jp.mercari.com/${i.itemType === "ITEM_TYPE_BEYOND" ? "shops/product" : "item"}/${i.id}`,
});
const mList = (j) => { if (!Array.isArray(j.items)) throw new SiteError(M, "PARSE", JSON.stringify(j)); return j.items.filter((i) => !i.isNoPrice && Number(i.price) > 0).map(mItem); };
const MST = { sold: ["STATUS_SOLD_OUT", "STATUS_TRADING"], sale: ["STATUS_ON_SALE"], all: [] };

export const mercari = {
  async search(q, st, n = 60) {
    return mList(await mPost("https://api.mercari.jp/v2/entities:search", {
      userId: "", config: { responseToggles: ["QUERY_SUGGESTION_WEB_1"] }, pageSize: n, pageToken: "", searchSessionId: crypto.randomUUID().replace(/-/g, ""),
      source: "BaseSerp", indexRouting: "INDEX_ROUTING_UNSPECIFIED", thumbnailTypes: [], searchCondition: cond(q, MST[st], "SORT_SCORE", "ORDER_DESC"),
      serviceFrom: "suruga", withItemBrand: true, withItemSize: false, withItemPromotions: true, withItemSizes: true, withShopname: false, useDynamicAttribute: true, withSuggestedItems: true,
      withOfferPricePromotion: true, withProductSuggest: true, withParentProducts: false, withProductArticles: true, withSearchConditionId: false, withAuction: true,
    }));
  },
  /** Mercari's own picture search. Looser than Lens; the caller must verify the pictures. */
  async byImage(blob, st = "all") {
    const u8 = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192));
    return mList(await mPost("https://api.mercari.jp/v2/entities:imageSearch", {
      searchSessionId: crypto.randomUUID().replace(/-/g, ""), pageSize: 60, pageToken: "", config: { responseToggles: ["WITH_FILTERING", "WITH_CATEGORY_FACETS_SUGGEST"] },
      imageSearchCondition: { photoBinary: btoa(s), searchCondition: cond("", MST[st], "SORT_SIMILARITY", "ORDER_DESC") },
    }));
  },
  /** One listing by id (the ones Lens links to), or null when it was removed. */
  async get(id) {
    const u = "https://api.mercari.jp/items/get";
    try {
      const d = json(M, await mGate(async () => http(M, `${u}?id=${id}`, { headers: await mHead(u, "GET") }, 12000))).data;
      return d?.price ? { ...mItem({ ...d, itemType: "" }), thumb: (d.thumbnails || [])[0] || "" } : null;
    } catch { return null; }
  },
};

// ---------------------------------------------------------------- Yahoo! Auctions (also lists Yahoo! Flea Market items)
const Y = "Yahoo Japan", yGate = gate(4);
export const yahoo = {
  /** One Flea Market listing by id (the ones Lens links to), or null when it was removed. */
  async get(id) {
    try { const d = json(Y, await yGate(() => http(Y, `https://paypayfleamarket.yahoo.co.jp/api/item/v2/items/${id}`, {}, 8000))); return d.price > 0 ? { src: "yahoo", id: d.id, name: d.title || "", price: d.price, sold: d.status !== "OPEN", thumb: d.images?.[0]?.url || d.thumbnailImageUrl || "", url: `https://paypayfleamarket.yahoo.co.jp/item/${d.id}` } : null; } catch { return null; }
  },
  async search(q, st, n = 50) {
    const url = st === "sold" ? `https://auctions.yahoo.co.jp/closedsearch/closedsearch?p=${encodeURIComponent(q)}&b=1&n=${n}` : `https://auctions.yahoo.co.jp/search/search?p=${encodeURIComponent(q)}&b=1&n=${n}`;
    const t = await yGate(() => twice(() => http(Y, url, { headers: { "accept-language": "ja" } }, 15000)));
    const m = t.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/); if (!m) throw new SiteError(Y, "PARSE", t.slice(0, 160));
    const j = json(Y, m[1]), s = (j.props?.initialState || j.props?.pageProps?.initialState)?.search; if (!s) throw new SiteError(Y, "PARSE", "no search");
    return (s.items?.listing?.items || []).filter((i) => !i.isNoPrice).map((i) => ({
      src: "yahoo", id: i.auctionId, name: i.title || "", price: Number(i.price ?? i.currentPrice ?? i.buyNowPrice) || 0, sold: st === "sold", thumb: i.imageUrl || "",
      url: i.isFleamarketItem ? `https://paypayfleamarket.yahoo.co.jp/item/${i.auctionId}` : `https://auctions.yahoo.co.jp/jp/auction/${i.auctionId}`,
    })).filter((i) => i.price > 0);
  },
};

// ---------------------------------------------------------------- Google Lens through SerpApi (250 free searches a month)
const L = "Google Lens", lGate = gate(5), SA = "https://serpapi.com";
const lErr = (msg) => new SiteError(L, /run out|exceed|limit/i.test(msg) ? "QUOTA" : /api.?key|unauthor/i.test(msg) ? "KEY" : "API", msg);
const sa = async (path, opt, ms) => {
  let j; try { j = json(L, await http(L, SA + path, opt, ms)); }
  catch (e) { if (e.code === "HTTP 401") throw new SiteError(L, "KEY"); if (e.code === "HTTP 429") throw new SiteError(L, "QUOTA"); throw e; }
  return j;
};
export const lens = {
  async search(blob, apiKey) {
    return lGate(async () => {
      // the Android bridge only sends a picture intact when it is a File inside FormData, with no hand-set Content-Type
      const up = await twice(() => { const f = new FormData(); f.append("api_key", apiKey); f.append("image", new File([blob], "item.jpg", { type: "image/jpeg" })); return sa("/image", { method: "POST", body: f }, 30000); });
      const id = up.image_id || up.id; if (!id) throw up.error ? lErr(up.error) : new SiteError(L, "UPLOAD", JSON.stringify(up));
      const j = await sa("/search.json?" + new URLSearchParams({ engine: "google_lens", hl: "ja", country: "jp", image_id: id, api_key: apiKey }), {}, 60000);
      if (!j.visual_matches && j.error && !/no results|hasn't returned/i.test(j.error)) throw lErr(j.error);
      return (j.visual_matches || []).map((m) => ({ title: m.title || "", link: m.link || "", site: m.source || "", thumb: m.thumbnail || "", price: m.price?.extracted_value || 0, cur: m.price?.currency || "", priceText: m.price?.value || "" }));
    });
  },
  async quota(apiKey) { const j = await sa("/account.json?" + new URLSearchParams({ api_key: apiKey }), {}, 15000); return { left: j.total_searches_left, month: j.searches_per_month }; },
};

/** True only when the page says it no longer exists. A shop that blocks programs (Suruga-ya) still opens in the browser. */
export const gone = (url, ms = 6000) => Promise.race([fetch(url).then((r) => r.status === 404 || r.status === 410, () => false), new Promise((r) => setTimeout(() => r(false), ms))]);

/** A listing photo as a Blob, or null. */
export async function photo(url, ms = 9000) {
  try { return await Promise.race([fetch(url).then((r) => (r.ok ? r.blob() : null)), new Promise((r) => setTimeout(() => r(null), ms))]); } catch { return null; }
}
