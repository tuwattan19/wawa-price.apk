// One crop in, one table row out. Picture search says what it is; listing photos are then compared with the crop,
// so a price is called "real" only when the sold listing shows the same item.
import { mercari, yahoo, lens, photo, gone } from "./sources.js";
import { keyword, isLot, isDeal, median, itemType, typeOf, textMatch } from "./match.js";

/** Measured on 16 real items against 1,500 listing photos: unrelated items share at most 5 points; a sister item with the
 *  same frame or logo but another character shares more, yet only in one corner (cover); a set photo shows the item small (area). */
export const isSame = (i) => i.pts >= 8 && (i.cover >= 0.44 || i.pts >= 28);
/** Sure enough to open for the user as this very item: another picture of the same character in the same outfit reaches 0.50. */
const exact = (i) => isSame(i) && i.cover >= 0.53;
const maybe = (i) => i.pts >= 8 && i.cover >= 0.37 && !isSame(i);
const alone = (i) => i.area >= 0.28;

const JP2 = [[/mercari|メルカリ/i, 0], [/yahoo|ヤフオク|フリマ/i, 1], [/suruga|駿河屋/i, 2], [/ラクマ|fril|rakuma|らしんばん|lashinbang|mandarake|まんだらけ|ハードオフ|オフモール|netmall|ブックオフ|bookoff|オークフリー|aucfree|セカスト|2ndstreet|とらのあな|toranoana|melonbooks|k-books|jungle|amiami|あみあみ/i, 3], [/ebay/i, 9], [/facebook|instagram|pinterest|twitter|x\.com|youtube|tiktok|reddit/i, 8]];
/** Order of the other sites: Mercari, Yahoo, Suruga-ya, Japanese second-hand shops, other Japanese sites, the rest, eBay last. */
export const siteRank = (m) => { const s = `${m.site} ${m.link}`; for (const [re, r] of JP2) if (re.test(s)) return r; return /\.jp\b|[\u3040-\u30ff]/.test(s + m.title) ? 4 : 6; };
export const isYen = (m) => m.price > 0 && /[¥￥円]|JPY/i.test(m.cur + m.priceText);

/**
 * job.matches = an earlier Lens answer to reuse, so a retry costs no quota.
 * job = {blob (crop), small (≤400px crop), key (SerpApi), cmp:{ref,same,drop}, onStep(text)}
 * shops = one listing per site whose picture shows this very item (alone or in a set); a site without one is left out.
 * Returns {title, query, shops, status:"real"|"est"|"none", sold, soldN, typical, sale, saleSure, list, lens, errs, via}
 */
export async function lookup(job) {
  const errs = [], fail = (e) => { if (!errs.some((x) => x.message === e.message)) errs.push({ message: e.message || String(e), detail: e.detail || "" }); };
  const ref = "r" + Math.random(), step = job.onStep || (() => {});
  let matches = [], kw = null, via = "lens"; const pool = new Map();
  const add = (list, w) => list.forEach((i, n) => { const k = i.src + i.id, s = w - n * 0.01, o = pool.get(k); if (!o) pool.set(k, { ...i, w: s, pts: -1 }); else o.w = Math.max(o.w, s) + 0.2; });
  await job.cmp.ref(ref, job.small);
  try {
    if (job.query) kw = { title: job.query, words: job.query.split(/\s+/), query: job.query, type: null };
    else {
      step("กำลังดูว่าคืออะไร…");
      if (job.matches) matches = job.matches; else try { matches = await lens.search(job.blob, job.key); } catch (e) { fail(e); via = ""; }
      kw = keyword(matches);
    }
    step("กำลังหาราคา…");
    const jobs = [];
    const run = (p, w) => jobs.push(p.then((l) => add(l, w), fail));
    // listings Lens itself recognised are the strongest candidates
    const ids = [...new Set(matches.map((m) => m.link.match(/jp\.mercari\.com\/(?:en\/)?item\/(m\d+)/)?.[1]).filter(Boolean))].slice(0, 8);
    jobs.push(...ids.map((id) => mercari.get(id).then((i) => i && add([i], 6))));
    // picture search on Mercari: catches the item even when the words are wrong or Lens is down
    run(mercari.byImage(job.small), kw ? 0.6 : 3);
    if (kw) {
      const [q1, ...rest] = queries(kw);
      run(mercari.search(q1, "sold"), 4); run(mercari.search(q1, "sale"), 3.5); run(yahoo.search(q1, "sold"), 4); run(yahoo.search(q1, "sale"), 3.2);
      rest.forEach((q, i) => { run(mercari.search(q, "sold"), 3 - i * 0.5); if (i < 2) run(mercari.search(q, "sale", 40), 2.4 - i * 0.5); if (i < 2) run(yahoo.search(q, "sold"), 2.6 - i * 0.5); });
    }
    await Promise.all(jobs);
    step("กำลังเทียบรูป…");
    const words = kw?.words || [];
    const ranked = [...pool.values()].filter((i) => i.thumb).map((i) => ({ i, r: i.w + 3 * rare(i.name, words) - (isLot(i.name) ? 0.8 : 0) })).sort((a, b) => b.r - a.r);
    const all = [...ranked.filter((x) => x.i.sold).slice(0, 42), ...ranked.filter((x) => !x.i.sold).slice(0, 24)].sort((a, b) => b.r - a.r);
    const done = () => ({ ...verdict([...pool.values()], kw, matches), query: kw?.query || "", lens: matches, errs, via });
    if (job.onPart) job.onPart(done());
    // shops Lens found: their picture must pass the same check before they get a button
    all.push(...matches.filter((m) => m.thumb && shopOf(m) && shopOf(m) !== "Mercari" && ![...pool.values()].some((i) => i.url === m.link)).slice(0, 12).map((i) => ({ i })));
    let at = 0; const lane = async () => { while (at < all.length) { const { i } = all[at++], b = await photo(i.thumb); if (b) { try { const c = await job.cmp.same(ref, b); if (c) Object.assign(i, { pts: c.n, cover: c.cover, area: c.area }); } catch { i.pts = -1; } } if (job.onPart && at % 12 === 0) job.onPart(done()); } };
    await Promise.all(Array.from({ length: 6 }, lane));
  } finally { job.cmp.drop(ref); }
  const v = verdict([...pool.values()], kw, matches), shops = [];
  await Promise.all(Object.values(sellers([...pool.values()], matches, kw, v.type)).map(async (l) => { for (const s of l.slice(0, 3)) if (!s.check || !(await gone(s.url))) return shops.push(s); }));
  return { ...v, shops: shops.sort((a, b) => a.rank - b.rank), query: kw?.query || "", lens: matches, errs, via };
}

/** Name of the shop when the link is a page selling one thing there, else null (search pages, price archives, buy-back pages, news, social media). */
const SHOPS = [["Mercari", /jp\.mercari\.com\/(item|shops\/product)\//], ["Yahoo Japan", /auctions\.yahoo\.co\.jp\/(jp\/)?auction\/|paypayfleamarket\.yahoo\.co\.jp\/item\//], ["Suruga-ya", /suruga-ya\.(jp|com\/(en|ja))\/product\//], ["Rakuma", /(item\.)?fril\.jp\/|rakuma\.rakuten\.co\.jp\/item/], ["Lashinbang", /lashinbang\.com\/products?\//], ["Mandarake", /mandarake\.co\.jp\/.*item/], ["Hard Off", /netmall\.hardoff\.co\.jp\/product\//], ["Book Off", /bookoffonline\.co\.jp\/|shopping\.bookoff\.co\.jp\/used\//], ["Toranoana", /toranoana\.jp\/.*item\//], ["Melonbooks", /melonbooks\.co\.jp\/detail/], ["AmiAmi", /amiami\.(jp|com)\/.*detail/], ["Animate", /animate-onlineshop\.jp\/.*(pd|products?)\//], ["eBay", /ebay\.[a-z.]+\/itm\//]];
export const shopOf = (m) => SHOPS.find(([, re]) => re.test(m.url || m.link || ""))?.[0] || null;
/** {shop: [listings, best first]}. Same picture and same kind of goods; still for sale before sold, alone before in a set, then cheapest. */
export function sellers(items, matches, kw, type) {
  const kind = (n) => !type || !typeOf(n) || typeOf(n) === type, out = {};
  const put = (s) => (out[s.shop] ||= []).push({ ...s, rank: SHOPS.findIndex(([n]) => n === s.shop) });
  for (const i of items) if (exact(i) && kind(i.name) && shopOf(i)) put({ shop: shopOf(i), url: i.url, price: i.price, sold: i.sold, set: isLot(i.name) || !alone(i) });
  // a shop page can carry pictures of other goods, so its title has to agree too
  for (const m of matches) if (exact(m) && kind(m.title) && shopOf(m) && shopOf(m) !== "Mercari" && textMatch(m.title, kw?.words || []) >= 0.5) put({ shop: shopOf(m), url: m.link, price: isYen(m) ? m.price : 0, sold: null, set: isLot(m.title) || !alone(m), check: true });
  for (const k in out) out[k].sort((a, b) => (a.sold === true) - (b.sold === true) || a.set - b.set || a.price - b.price);
  return out;
}

// later words are the rarer ones (character, edition), so they count more
const rare = (name, words) => { let a = 0, b = 0; words.forEach((w, n) => { const k = 1 + n * 0.5; b += k; a += k * textMatch(name, [w]); }); return b ? a / b : 0; };

/** Search phrases from exact to loose. The picture check removes what the loose ones drag in. */
export function queries(kw) {
  const w = kw.words, plain = w.filter((x) => !typeOf(x)), out = [kw.query, plain.length > 1 ? plain.join(" ") : "", w.slice(0, 3).join(" "), w.length > 3 ? `${w[0]} ${w[w.length - 1]}` : w.slice(0, 2).join(" "), w.length > 4 ? `${w[0]} ${w[w.length - 2]}` : ""];
  return [...new Set(out.filter(Boolean))];
}

const RESERVED = /^[^\s]{0,14}様(?=[\s\u3000]|$)/; // "for buyer X": a price agreed with one person, often for several things
export function verdict(items, kw, matches) {
  const words = kw?.words || [], same = items.filter(isSame).sort((a, b) => b.pts - a.pts);
  const one = (i) => !isLot(i.name) && !isDeal(i.name);
  // the same artwork is often sold as a card, a tapestry and a badge: keep the kind of goods most sources name
  const type = itemType([...matches.slice(0, 12).map((m) => m.title), ...same.slice(0, 6).map((i) => i.name)]) || typeOf(kw?.title);
  const kind = (i) => { const t = typeOf(i.name); return !type || !t || t === type; };
  const single = same.filter((i) => one(i) && alone(i)); let ok = single.filter(kind); if (!ok.length) ok = single;
  const small = items.filter((i) => i.sold && one(i) && !RESERVED.test(i.name) && kind(i) && ((isSame(i) && !alone(i)) || (maybe(i) && alone(i)))); // right item but maybe a set photo, or a sister item
  // words only: take listings carrying every word; loosen to 3 of 4 words only when there are almost none
  const near = items.filter((i) => !isSame(i) && !(i.pts >= 8) && one(i) && !RESERVED.test(i.name) && kind(i) && words.length > 1).map((i) => ({ i, t: textMatch(i.name, words) })), full = near.filter((x) => x.t === 1);
  let text = (full.filter((x) => x.i.sold).length >= 3 ? full : near.filter((x) => x.t >= (words.length > 3 ? 0.75 : 1))).map((x) => x.i);
  // one or two similar listings can be ten times off: lean on the wider group (same series or character) instead
  if (text.filter((i) => i.sold).length < 3) { const wide = near.filter((x) => x.t >= 0.5).map((x) => x.i); if (wide.filter((i) => i.sold).length >= 3) text = wide; }
  if (type) { const t = text.filter((i) => typeOf(i.name) === type); if (t.filter((i) => i.sold).length >= 3) text = t; }
  // a similar title is no proof: drop spare parts, stickers and complete collections priced far from the usual level
  const level = (l, usual) => l.filter((i) => i.price >= usual * 0.3 && i.price <= usual * 4); const every = text; text = level(text, median(text.filter((i) => i.sold)) || median(text));
  const max = (l) => l.reduce((a, b) => (!a || b.price > a.price ? b : a), null), min = (l) => l.reduce((a, b) => (!a || b.price < a.price ? b : a), null);
  const sold = ok.filter((i) => i.sold), sale = ok.filter((i) => !i.sold), tSold = text.filter((i) => i.sold), tSale = text.filter((i) => !i.sold);
  // same picture sold as different goods at different prices: say so instead of picking one with confidence
  const kinds = {}; for (const i of single.filter((i) => i.sold)) { const t = typeOf(i.name); if (t) kinds[t] = Math.max(kinds[t] || 0, i.price); }
  const kv = Object.values(kinds), mixed = kv.length > 1 && Math.max(...kv) > 1.5 * Math.min(...kv);
  const mark = (l, sure) => l.map((i) => ({ ...i, sure }));
  const out = { type: ok.length && !ok.some(kind) ? null : type, list: [...mark(ok, true), ...mark([...same.filter((i) => !ok.includes(i)), ...small.filter((i) => !same.includes(i))], false), ...mark([...every].sort((a, b) => b.price - a.price).slice(0, 30), false)], sale: min(sale) || (ok.length ? null : min(tSale)), kinds: mixed ? kinds : null, saleSure: sale.length > 0, sold: null, soldN: 0, typical: null, price: null, status: "none" };
  if (sold.length) Object.assign(out, { status: mixed ? "est" : "real", from: "photo", sold: max(sold), price: median(sold), soldN: sold.length, typical: median(sold), low: min(sold).price, high: max(sold).price });
  else if (small.length) Object.assign(out, { status: "est", from: "photo", price: median(small), soldN: small.length, typical: median(small), low: min(small).price, high: max(small).price });
  else if (tSold.length) Object.assign(out, { status: "est", from: "listing", price: median(tSold), soldN: tSold.length, typical: median(tSold), low: min(tSold).price, high: max(tSold).price });
  else {
    let shop = matches.filter((m) => isYen(m) && siteRank(m) < 5).slice(0, 8); shop = level(shop, median(shop));
    if (shop.length) Object.assign(out, { status: "est", from: "site", price: median(shop), soldN: shop.length, typical: median(shop), low: min(shop).price, high: max(shop).price });
  }
  // same words, far dearer copy: this may be the rare one, and only the owner's eyes can tell
  const top = max(every.filter((i) => i.sold)); if (out.status === "est" && out.from === "listing" && top && top.price >= 5000 && top.price > out.high) out.rare = top.price;
  // name to show: a listing title proven by its picture, else the best picture-search title
  out.title = ok[0]?.name || kw?.title || same[0]?.name || "";
  return out;
}
