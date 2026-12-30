// Every web site the app reads, one block per site. A site that changes is fixed here only; the others keep working.
// All listings come back in one shape: {src:"mercari"|"yahoo", id, name, price, sold, thumb, url}

/** Error that says which site failed and a short code, so one screenshot is enough to diagnose it. */
export class SiteError extends Error {
  constructor(site, code, detail = "") { super(code === "QUOTA" ? `โควตาค้นรูปของ ${site} เดือนนี้หมดแล้ว (QUOTA)` : code === "KEY" ? `SerpApi key ใช้ไม่ได้ ไปที่ตั้งค่าแล้ววาง key ใหม่ (KEY)` : `${site} ใช้ไม่ได้ชั่วคราว (${code})`); this.site = site; this.code = code; this.detail = String(detail).slice(0, 160); }
}
const slow = {}; // site -> {n: timeouts in a row, until}: after four (a slow line loses one or two), stop waiting for that site for two minutes, or until the next round
/** Before asking a silent site again: it gets one more chance, and one more silence is enough to stop. */
export const rested = () => { for (const k in slow) slow[k] = { n: Math.min(3, slow[k].n), until: 0 }; };
/** Not one answer from this site, not even when asked again. */
export const silent = (site) => slow[site]?.n > 3;
let pages = 0; // price pages on their way
async function http(site, url, opt = {}, ms = 20000) {
  if (slow[site]?.until > Date.now()) throw new SiteError(site, "TIMEOUT");
  if (slow[site]?.n > 2) ms = Math.min(ms, 12000); // silent so far: a last look, not another long wait
  pages++; let timer; const ctl = new AbortController();
  // the timeout also covers the body, and works even where the Android bridge ignores AbortController
  const late = new Promise((_, no) => { timer = setTimeout(() => { ctl.abort(); no(new SiteError(site, "TIMEOUT")); }, ms); });
  try {
    return await Promise.race([late, (async () => {
      const r = await fetch(url, { ...opt, signal: ctl.signal }); const text = await r.text();
      if (!r.ok) throw new SiteError(site, "HTTP " + r.status, text);
      delete slow[site]; return text;
    })()]);
  } catch (e) { if (e.code === "TIMEOUT") { const n = (slow[site]?.n || 0) + 1; slow[site] = { n, until: n > 3 ? Date.now() + 120000 : 0 }; } throw e instanceof SiteError ? e : new SiteError(site, "NET", e.message); }
  finally { pages--; clearTimeout(timer); }
}
const json = (site, t) => { try { return JSON.parse(t); } catch { throw new SiteError(site, "PARSE", t); } };
/** At most n calls of one site at a time: polite, and keeps a phone connection usable. */
function gate(n) { const max = typeof n === "function" ? n : () => n, q = []; let busy = 0; const next = () => { while (q.length && busy < max()) { busy++; q.shift()(); } };
  return async (fn) => { await new Promise((r) => { q.push(r); next(); }); try { return await fn(); } finally { busy--; next(); } }; }
/** One quiet retry for a network hiccup; not for a refusal. */
async function twice(fn) { try { return await fn(); } catch (e) { if (!/NET|HTTP 5|HTTP 429/.test(e.code || "")) throw e; await new Promise((r) => setTimeout(r, 1200)); return fn(); } }

/** A listing that is gone gives null; a site that did not answer is said to have failed, or its price would be missing without a word. */
const lost = (e) => { if (/NET|TIMEOUT|HTTP 5|HTTP 429/.test(e.code || "")) throw e; return null; };

/** The same question asked again within ten minutes (cards of one series, a retry) is answered from memory; a failure is not kept. */
const kept = new Map();
function once(key, fn) {
  const now = Date.now(); for (const [k, v] of kept) if (now - v.t > 600000 || kept.size > 1500) kept.delete(k); else break;
  if (!kept.has(key)) { const p = fn(); kept.set(key, { t: now, p }); p.then((r) => { if (r === null) kept.delete(key); }, () => kept.delete(key)); }
  return kept.get(key).p;
}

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
  src: "mercari", id: i.id, name: i.name || "", price: Number(i.price), sold: /SOLD|TRADING/i.test(i.status || ""), at: Number(i.updated) * 1000 || 0, cond: Number(i.itemConditionId) || 0, thumb: (i.thumbnails || [])[0] || "",
  url: `https://jp.mercari.com/${i.itemType === "ITEM_TYPE_BEYOND" ? "shops/product" : "item"}/${i.id}`,
});
const mList = (j) => { if (!Array.isArray(j.items)) throw new SiteError(M, "PARSE", JSON.stringify(j)); return j.items.filter((i) => !i.isNoPrice && Number(i.price) > 0).map(mItem); };
const MST = { sold: ["STATUS_SOLD_OUT", "STATUS_TRADING"], sale: ["STATUS_ON_SALE"], all: [] };

export const mercari = {
  search: (q, st, n = 60) => once(`m ${st} ${n} ${q}`, async () =>
    mList(await mPost("https://api.mercari.jp/v2/entities:search", {
      userId: "", config: { responseToggles: ["QUERY_SUGGESTION_WEB_1"] }, pageSize: n, pageToken: "", searchSessionId: crypto.randomUUID().replace(/-/g, ""),
      source: "BaseSerp", indexRouting: "INDEX_ROUTING_UNSPECIFIED", thumbnailTypes: [], searchCondition: cond(q, MST[st], "SORT_SCORE", "ORDER_DESC"),
      serviceFrom: "suruga", withItemBrand: true, withItemSize: false, withItemPromotions: true, withItemSizes: true, withShopname: false, useDynamicAttribute: true, withSuggestedItems: true,
      withOfferPricePromotion: true, withProductSuggest: true, withParentProducts: false, withProductArticles: true, withSearchConditionId: false, withAuction: true,
    }))),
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
      const d = json(M, await mGate(() => twice(async () => http(M, `${u}?id=${id}`, { headers: await mHead(u, "GET") }, 12000)))).data;
      return d?.price ? { ...mItem({ ...d, itemType: "" }), thumb: (d.thumbnails || [])[0] || "" } : null;
    } catch (e) { return lost(e); }
  },
};

// ---------------------------------------------------------------- Yahoo! Auctions (also lists Yahoo! Flea Market items)
const Y = "Yahoo Japan", yGate = gate(4);
/** Both sites use the same six grades, 1 = new and unused to 6 = bad all over; 0 = the seller did not say. */
const yCond = (c) => ({ NEW: 1, USED10: 2, USED20: 3, USED40: 4, USED60: 5, USED80: 6 }[String(c || "").toUpperCase()] || 0);
export const yahoo = {
  /** One Flea Market listing by id (the ones Lens links to), or null when it was removed. */
  async get(id) {
    try { const d = json(Y, await yGate(() => twice(() => http(Y, `https://paypayfleamarket.yahoo.co.jp/api/item/v2/items/${id}`, {}, 8000)))); return d.price > 0 ? { src: "yahoo", id: d.id, name: d.title || "", price: d.price, sold: d.status !== "OPEN", thumb: d.images?.[0]?.url || d.thumbnailImageUrl || "", url: `https://paypayfleamarket.yahoo.co.jp/item/${d.id}` } : null; } catch (e) { return lost(e); }
  },
  /** One auction by id, also one that ended long ago: a sale with its date, or {ended: true} when nobody bid. Null when the page is gone. */
  async page(id) {
    try {
      const t = await yGate(() => twice(() => http(Y, `https://auctions.yahoo.co.jp/jp/auction/${id}`, { headers: { "accept-language": "ja" } }, 8000))), p = json(Y, t.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)[1]).props, d = (p.initialState || p.pageProps.initialState).item.detail.item, at = Date.parse(d.endTime) || 0, over = at < Date.now();
      return { src: "yahoo", id: d.auctionId, name: d.title || "", price: Number(d.price) || 0, sold: over, ended: over && !d.bids, at, thumb: d.img?.[0]?.thumbnail || "", url: `https://auctions.yahoo.co.jp/jp/auction/${id}` };
    } catch (e) { return lost(e); }
  },
  search: (q, st, n = 50) => once(`y ${st} ${n} ${q}`, async () => {
    const url = st === "sold" ? `https://auctions.yahoo.co.jp/closedsearch/closedsearch?p=${encodeURIComponent(q)}&b=1&n=${n}` : `https://auctions.yahoo.co.jp/search/search?p=${encodeURIComponent(q)}&b=1&n=${n}`;
    let begun; const began = new Promise((r) => { begun = r; });
    const main = yGate(() => { begun(); return twice(() => http(Y, url, { headers: { "accept-language": "ja" } }, 30000)); }).then((t) => {
      const m = t.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/); if (!m) throw new SiteError(Y, "PARSE", t.slice(0, 160));
      const j = json(Y, m[1]), s = (j.props?.initialState || j.props?.pageProps?.initialState)?.search; if (!s) throw new SiteError(Y, "PARSE", "no search");
      return (s.items?.listing?.items || []).filter((i) => !i.isNoPrice).map((i) => ({
        src: "yahoo", id: i.auctionId, name: i.title || "", price: Number(i.price ?? i.currentPrice ?? i.buyNowPrice) || 0, sold: st === "sold", at: Date.parse(i.endTime) || 0, cond: yCond(i.itemCondition), thumb: i.imageUrl || "",
        url: i.isFleamarketItem ? `https://paypayfleamarket.yahoo.co.jp/item/${i.auctionId}` : `https://auctions.yahoo.co.jp/jp/auction/${i.auctionId}`,
      })).filter((i) => i.price > 0);
    });
    // no answer after 12 seconds, or a refusal: the Flea Market (two thirds of these listings) is asked at its own address, and whoever answers first counts
    try { return await Promise.race([main, began.then(() => new Promise((_, no) => setTimeout(() => no(new SiteError(Y, "TIMEOUT")), 12000)))]); }
    catch { return Promise.any([main, flea(q, st, n)]).catch(() => main); }
  }),
};
const F = "Yahoo Flea Market", fGate = gate(4);
const flea = async (q, st, n) => (json(F, await fGate(() => http(F, `https://paypayfleamarket.yahoo.co.jp/api/v1/search?query=${encodeURIComponent(q)}&results=${n}&sort=ranking&order=ASC&webp=false&itemStatus=${st === "sold" ? "sold" : "open"}`, {}, 20000))).items || [])
  .filter((i) => i.price > 0 && (i.itemStatus === "OPEN") !== (st === "sold")).map((i) => ({ src: "yahoo", id: i.id, name: i.title || "", price: Number(i.price), sold: st === "sold", at: Date.parse(i.endTime) || 0, cond: yCond(i.condition), thumb: (i.thumbnailImageUrl || "").replace("w=600&h=600", "w=300&h=300"), url: `https://paypayfleamarket.yahoo.co.jp/item/${i.id}` }));

// ---------------------------------------------------------------- Rakuma (fril.jp): the plain search page, one per item. Its filters are closed to programs, so sold and unsold come mixed.
const R = "Rakuma", rGate = gate(2), unHtml = (t) => t.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, k) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" }[k]));
export const rakuma = {
  /** An extra witness: when it is silent the answer stands on Mercari and Yahoo as before, so it never fails a search. */
  search: (q) => once(`r ${q}`, () => rGate(() => http(R, `https://fril.jp/s?query=${encodeURIComponent(q)}`, { headers: { "accept-language": "ja" } }, 12000)).then(rList)).catch(() => []),
};
export const rList = (t) => t.split('<div class="item-box">').slice(1).map((b) => {
  const at = (re) => unHtml(b.match(re)?.[1] || ""), url = at(/href="(https:\/\/item\.fril\.jp\/\w+)"/);
  return { src: "rakuma", id: url.split("/").pop(), name: at(/data-rat-item_name="([^"]*)"/), price: Number(at(/data-rat-price="(\d+)"/)), sold: /soldout_ribbon/.test(b), at: 0, cond: 0, thumb: at(/data-original="(https:\/\/img\.fril\.jp\/[^"]+)"/), url };
}).filter((i) => i.id && i.name && i.price > 0);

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
      // its default page now and then holds only a summary and no pictures at all, and leaves out most prices (26 Dec 2026)
      const j = await sa("/search.json?" + new URLSearchParams({ engine: "google_lens", type: "visual_matches", hl: "ja", country: "jp", image_id: id, api_key: apiKey }), {}, 60000);
      if (!j.visual_matches && j.error && !/no results|hasn't returned/i.test(j.error)) throw lErr(j.error);
      return (j.visual_matches || []).map((m) => ({ title: m.title || "", link: m.link || "", site: m.source || "", thumb: m.thumbnail || "", price: m.price?.extracted_value || 0, cur: m.price?.currency || "", priceText: m.price?.value || "" }));
    });
  },
  /** An ordinary web search, for what makers, news and shops say about an item. One search of the same monthly allowance. */
  web: (q, apiKey) => once("g " + q, async () => { const j = await lGate(() => sa("/search.json?" + new URLSearchParams({ engine: "google", google_domain: "google.co.jp", hl: "ja", gl: "jp", q, api_key: apiKey }), {}, 40000));
    if (!j.organic_results && j.error && !/no results|hasn't returned/i.test(j.error)) throw lErr(j.error); return (j.organic_results || []).map((o) => ({ title: o.title || "", text: o.snippet || "", link: o.link || "", site: o.source || "", date: o.date || "" })); }),
  async quota(apiKey) { const j = await sa("/account.json?" + new URLSearchParams({ api_key: apiKey }), {}, 15000); return { left: j.total_searches_left, month: j.searches_per_month }; },
};

/** Yen for one unit of other money, today's rate, or {} when it cannot be had: then the foreign price is shown as it is. */
const rates = () => once("rates", async () => { try { const j = await (await fetch("https://open.er-api.com/v6/latest/JPY")).json(), o = {}; for (const c in j.rates) o[c] = 1 / j.rates[c]; return o.USD ? o : null; } catch { return null; } }).then((r) => r || {});
export const inYen = async (price, cur) => { const r = cur === "JPY" ? 1 : (await rates())[cur]; return r ? Math.round(price * r) : 0; };
const sGate = gate(4);
/** What the page behind a Lens link asks: {price (yen), sold, from ("USD 12" when converted)} or {no: "block" | "none" | "net"}. */
export const shopPrice = (url) => once("p " + url, async () => {
  const [, a, b] = url.match(/jp\.mercari\.com\/(?:en\/)?item\/(m\d+)|paypayfleamarket\.yahoo\.co\.jp\/item\/(\w+)/) || [];
  if (a || b) { let i; try { i = await (a ? mercari.get(a) : yahoo.get(b)); } catch { return { no: "net" }; } return i ? { price: i.price, sold: i.sold } : { no: "none" }; }
  try {
    const t = await sGate(() => Promise.race([fetch(url, { headers: { "accept-language": "ja" } }).then(async (r) => (r.ok ? r.text() : r.status === 404 || r.status === 410 ? "" : null)), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 15000))]));
    if (t === null) return { no: "block" }; const p = pagePrice(t, url); if (!p) return { no: "none" };
    const y = await inYen(p.price, p.cur); return { price: y, sold: p.sold, from: p.cur === "JPY" ? "" : `${p.cur} ${p.price.toLocaleString("en-US")}` };
  } catch { return { no: "net" }; }
});

/** True only when the page says it no longer exists. A shop that blocks programs (Suruga-ya) still opens in the browser. */
export const gone = (url, ms = 6000) => once("g " + url, () => Promise.race([fetch(url).then((r) => r.status === 404 || r.status === 410, () => false), new Promise((r) => setTimeout(() => r(false), ms))]));

// Android fetches only a handful of addresses side by side: hundreds of photos in that queue made Yahoo's pages wait past their time limit
const pGate = gate(() => (pages ? 3 : 12));
/** A listing photo as a Blob, or null. */
export const photo = (url, ms = 9000) => once(url, () => pGate(async () => {
  try { return await Promise.race([fetch(url).then((r) => (r.ok ? r.blob() : null)), new Promise((r) => setTimeout(() => r(null), ms))]); } catch { return null; }
}));

/** The seller's own full-size pictures of a listing, first ones first: the small one of the search results is 240 px wide, too coarse for a badge on a table. */
export const large = (i) => /static\.mercdn\.net\/thumb\//.test(i.thumb) ? [1, 2].map((n) => `https://static.mercdn.net/item/detail/webp/photos/${i.id}_${n}.jpg`) : /[?&]w=300&h=300/.test(i.thumb) ? [i.thumb.replace("w=300&h=300", "w=900&h=900")] : /img\.fril\.jp\/img\/\d+\/m\//.test(i.thumb) ? [i.thumb.replace("/m/", "/l/")] : /auctions\.c\.yimg\.jp/.test(i.thumb) ? [i.thumb] : [];

// ---------------------------------------------------------------- any other shop Lens points at: the price its own page states
const num = (v) => { const n = Number(String(v ?? "").normalize("NFKC").replace(/[^\d.]/g, "")); return n > 0 && n < 1e8 ? n : 0; };
const plain = (s) => s.replace(/&quot;|&#34;/g, '"').replace(/&yen;|&#165;|&#xa5;|￥/gi, "¥").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&");
/** Price in the page's own product data -> {price, cur:"JPY"|"USD"|..., sold:true|false|null} or null. Never a number picked from loose text of several goods. */
export function pagePrice(html, url = "") {
  const out = (price, cur, stock) => { const n = num(price), c = String(cur || (/\.jp(\/|$)/.test(url) ? "JPY" : "")).toUpperCase(); return n && /^[A-Z]{3}$/.test(c) ? { price: n, cur: c, sold: /SoldOut|OutOfStock|Discontinued/i.test(stock || "") ? true : /InStock|LimitedAvailability|PreOrder/i.test(stock || "") ? false : null } : null; };
  // 1 structured data of the one product the page is about
  const goods = []; const walk = (o, d = 0) => { if (!o || typeof o !== "object" || d > 6) return; if (Array.isArray(o)) return o.forEach((x) => walk(x, d + 1)); if (/Product/.test(String(o["@type"])) && o.offers) goods.push(o); for (const k of ["@graph", "mainEntity", "hasVariant"]) walk(o[k], d + 1); };
  for (const [, t] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(t.replace(/[\u0000-\u001f]+/g, " ").trim())); } catch { /* broken data on the page: try the next way */ } }
  for (const g of goods.slice(0, 1)) for (const o of [g.offers].flat()) { const s = [o.priceSpecification].flat()[0], r = out(o.price ?? o.lowPrice ?? s?.price, o.priceCurrency || s?.priceCurrency, o.availability); if (r) return r; }
  // 2 meta tags made for sharing the product
  const attr = (tag, k) => plain(tag.match(new RegExp(`\\b${k}\\s*=\\s*"([^"]*)"|\\b${k}\\s*=\\s*'([^']*)'`, "i"))?.slice(1).find((x) => x != null) || "");
  const tags = html.match(/<[a-z][^>]*\b(?:property|name|itemprop)\s*=\s*["'](?:[a-z]+:)?(?:price|pricecurrency|availability|price:amount|price:currency)["'][^>]*>/gi) || [], get = (re) => { const t = tags.find((x) => re.test(x)); return t && (attr(t, "content") || attr(t, "href")); };
  const meta = out(get(/:price:amount|"product:price"/i), get(/price:currency|pricecurrency/i), get(/availability/i)); if (meta) return meta;
  // 3 microdata, also when the number is the element's text
  const at = html.search(/itemprop\s*=\s*["']price["']/i); if (at > 0) { const tag = html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1), r = out(attr(tag, "content") || html.slice(at + tag.length - (at - html.lastIndexOf("<", at)), at + 400).match(/^[^<\d]*([\d,，]+)/)?.[1], get(/pricecurrency/i), get(/availability/i)); if (r) return r; }
  // 4 the few big shops that only print it, each at a known place
  const own = OWN.find(([re]) => re.test(url)); if (own) { const m = plain(html).match(own[1]); if (m) return out(m[1], "JPY"); }
  // 5 one single tax-included price on the whole page can only be this one
  const all = new Set([...plain(html).normalize("NFKC").matchAll(/([\d,]{3,})\s*円\s*(?:<[^>]*>\s*)*\(\s*(?:税込|内税)/g)].map((m) => num(m[1]))); return all.size === 1 ? out([...all][0], "JPY") : null;
}
const OWN = [[/yodobashi\.com\/product/, /¥([\d,]+)<span class="fs10">（税込/], [/hobbystock\.jp\/item/, /productInfo__sellingPrice">\s*([\d,]+)円/], [/goodsmile\.info\/.*product/, /<dd>\s*([\d,]+)円\s*（税込）/], [/toys-zero\.com\/\?pid/, /class="price">\s*([\d,]+)円/], [/alter-web\.jp\/products/, /<td>\s*([\d,]+)円\+税/], [/amazon\.co\.jp\/.*dp\//, /id="corePrice[\s\S]{0,3000}?a-offscreen">\s*¥([\d,]+)/]];

// ---------------------------------------------------------------- the owner's own Google Sheet (script in sheet/Code.gs, set up once by the owner)
const G = "Google Sheets", tell = (t) => { let j; try { j = JSON.parse(t); } catch { throw new SiteError(G, "ACCESS", t); } if (!j.ok) throw new SiteError(G, "SCRIPT", j.msg); return j; };
export const sheet = {
  ok: (url) => /^https:\/\/script\.google\.com\/(a\/)?macros\/([\w.-]+\/)?s\/[\w-]+\/exec$/.test(url),
  ping: async (url) => tell(await http(G, url, {}, 25000)),
  /** Script 3 and later: the name of the sheet and the fingerprints from line `from` on. Older scripts answer as to a ping. */
  read: async (url, from) => tell(await http(G, `${url}?from=${from}`, {}, 40000)),
  /** What was found for one thing, or nothing when its line is gone from the table. */
  one: async (url, id) => tell(await http(G, `${url}?id=${encodeURIComponent(id)}`, {}, 9000)).one,
  send: async (url, data) => tell(await http(G, url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }, 40000)),
};
