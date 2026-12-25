// One crop in, one table row out. Picture search says what it is; listing photos are then compared with the crop,
// so a price is called "real" only when the sold listing shows the same item.
import { mercari, yahoo, lens, photo, gone } from "./sources.js";
import { keyword, isLot, isDeal, isMixed, median, itemType, typeOf, lineOf, textMatch, kindVote, isVague } from "./match.js";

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
 * Returns {title, query, shops, status, price, low, high, soldN, sale, saleSure, saleN, list, lens, errs, via}
 * status "real" = sold with this picture, "sale" = only still for sale with this picture, "est" = no proof by picture, "none".
 * from = what the price rests on: "photo" (picture compared here), "look" (listings Lens calls the same thing), "listing" (similar titles), "site" (other shops).
 */
export async function lookup(job) {
  const errs = [], fail = (e) => { if (!errs.some((x) => x.message === e.message)) errs.push({ message: e.message || String(e), detail: e.detail || "", site: e.site || "" }); };
  const ref = "r" + Math.random(), step = job.onStep || (() => {});
  let matches = [], kw = null, via = "lens"; const pool = new Map();
  const add = (list, w) => list.forEach((i, n) => { const k = i.src + i.id, s = w - n * 0.01, o = pool.get(k); if (!o) pool.set(k, { ...i, w: s, pts: -1 }); else { o.w = Math.max(o.w, s) + 0.2; o.lens ??= i.lens; } });
  await job.cmp.ref(ref, job.small);
  const run = (p, w) => p.then((l) => add(l, w), fail), pics = run(mercari.byImage(job.small), 0.6); // needs no words, so it runs while Lens is thinking
  try {
    if (job.query) kw = { title: job.query, words: job.query.split(/\s+/), query: job.query, type: null };
    else {
      step("กำลังดูว่าคืออะไร…");
      if (job.matches) matches = job.matches; else try { matches = await lens.search(job.blob, job.key); } catch (e) { fail(e); via = ""; }
      // Lens cuts titles short and rarely knows the price: read the listings it points at
      const seen = new Set(), read = matches.map((m, n) => { const [, a, b] = m.link.match(/jp\.mercari\.com\/(?:en\/)?item\/(m\d+)|paypayfleamarket\.yahoo\.co\.jp\/item\/(\w+)/) || [], id = a || b; return !id || seen.has(id) || !seen.add(id) || seen.size > 14 ? null : { n, get: a ? mercari.get(a) : yahoo.get(b) }; }).filter(Boolean);
      matches = [...matches]; await Promise.all(read.map(async ({ n, get }) => { const i = await get; if (i) { matches[n] = { ...matches[n], title: i.name, price: i.price, cur: "¥", priceText: `¥${i.price}`, sold: i.sold }; add([{ ...i, lens: n }], 6); } }));
      kw = keyword(matches);
    }
    step("กำลังหาราคา…");
    const jobs = [pics], find = (p, w) => jobs.push(run(p, w));
    if (kw) {
      const [q1, ...rest] = queries(kw);
      find(mercari.search(q1, "sold"), 4); find(mercari.search(q1, "sale"), 3.5); find(yahoo.search(q1, "sold"), 4); find(yahoo.search(q1, "sale", 30), 3.2);
      if (itemType(matches.slice(0, 12).map((m) => m.title)) === "フィギュア" || kw.line) otherLines(kw, matches).forEach((l) => find(mercari.search(`${l} ${kw.words.filter((w) => !typeOf(w) && !lineOf(w)).slice(0, 2).join(" ")}`, "sold", 30), 0.5));
      rest.forEach((q, i) => { find(mercari.search(q, "sold"), 3 - i * 0.5); if (i < 2) find(mercari.search(q, "sale", 40), 2.4 - i * 0.5); if (i < 2) find(yahoo.search(q, "sold", 25), 2.6 - i * 0.5); });
    }
    await Promise.all(jobs);
    // shop pages on Mercari cannot be read one by one, but the search brings the same listing
    matches.slice(0, 20).forEach((m, n) => { const o = pool.get("mercari" + (m.link.match(/mercari\.com\/shops\/product\/(\w+)/)?.[1] || "-")); if (o) o.lens ??= n; });
    step("กำลังเทียบรูป…");
    const words = kw?.words || [];
    const ranked = [...pool.values()].filter((i) => i.thumb).map((i) => ({ i, r: i.w + 3 * rare(i.name, words) - (isLot(i.name) ? 0.8 : 0) })).sort((a, b) => b.r - a.r);
    const all = [...ranked.filter((x) => x.i.sold).slice(0, 42), ...ranked.filter((x) => !x.i.sold).slice(0, 30)].sort((a, b) => b.r - a.r);
    const done = () => ({ ...verdict([...pool.values()], kw, matches), query: kw?.query || "", lens: matches, errs, via });
    if (job.onPart) job.onPart(done());
    // shops Lens found: their picture must pass the same check before they get a button
    all.push(...matches.filter((m) => m.thumb && shopOf(m) && shopOf(m) !== "Mercari" && ![...pool.values()].some((i) => i.url === m.link)).slice(0, 12).map((i) => ({ i })));
    let at = 0; const lane = async () => { while (at < all.length) { const { i } = all[at++], b = await photo(i.thumb); if (b) { try { const c = await job.cmp.same(ref, b); if (c) Object.assign(i, { pts: c.n, cover: c.cover, area: c.area }); } catch { i.pts = -1; } } if (job.onPart && at % 12 === 0) job.onPart(done()); } };
    await Promise.all(Array.from({ length: 6 }, lane));
  } finally { job.cmp.drop(ref); }
  const v = verdict([...pool.values()], kw, matches), shops = [];
  await Promise.all(Object.values(sellers([...pool.values()], matches, kw, v.type, v.status === "real" ? v.price / 4 : 0)).map(async (l) => { for (const s of l.slice(0, 3)) if (!s.check || !(await gone(s.url))) return shops.push(s); }));
  return { ...v, shops: shops.sort((a, b) => a.rank - b.rank), query: kw?.query || "", lens: matches, errs, via };
}

/** Name of the shop when the link is a page selling one thing there, else null (search pages, price archives, buy-back pages, news, social media). */
const SHOPS = [["Mercari", /jp\.mercari\.com\/(item|shops\/product)\//], ["Yahoo Japan", /auctions\.yahoo\.co\.jp\/(jp\/)?auction\/|paypayfleamarket\.yahoo\.co\.jp\/item\//], ["Suruga-ya", /suruga-ya\.(jp|com\/(en|ja))\/product\//], ["Rakuma", /(item\.)?fril\.jp\/|rakuma\.rakuten\.co\.jp\/item/], ["Lashinbang", /lashinbang\.com\/products?\//], ["Mandarake", /mandarake\.co\.jp\/.*item/], ["Hard Off", /netmall\.hardoff\.co\.jp\/product\//], ["Book Off", /bookoffonline\.co\.jp\/|shopping\.bookoff\.co\.jp\/used\//], ["Toranoana", /toranoana\.jp\/.*item\//], ["Melonbooks", /melonbooks\.co\.jp\/detail/], ["AmiAmi", /amiami\.(jp|com)\/.*detail/], ["Animate", /animate-onlineshop\.jp\/.*(pd|products?)\//], ["eBay", /ebay\.[a-z.]+\/itm\//]];
export const shopOf = (m) => SHOPS.find(([, re]) => re.test(m.url || m.link || ""))?.[0] || null;
/** {shop: [listings, best first]}. Same picture and same kind of goods; still for sale before sold, alone before in a set, then cheapest. */
export function sellers(items, matches, kw, type, floor = 0) {
  const kind = (n) => !type || !typeOf(n) || typeOf(n) === type, out = {};
  const put = (s) => (out[s.shop] ||= []).push({ ...s, rank: SHOPS.findIndex(([n]) => n === s.shop) });
  for (const i of items) if (exact(i) && kind(i.name) && shopOf(i) && i.price >= floor) put({ shop: shopOf(i), url: i.url, price: i.price, sold: i.sold, set: isLot(i.name) || !alone(i) });
  // a shop page can carry pictures of other goods, so its title has to agree too
  for (const m of matches) if (exact(m) && kind(m.title) && shopOf(m) && shopOf(m) !== "Mercari" && textMatch(m.title, kw?.words || []) >= 0.5) put({ shop: shopOf(m), url: m.link, price: isYen(m) ? m.price : 0, sold: null, set: isLot(m.title) || !alone(m), check: true });
  for (const k in out) out[k].sort((a, b) => (a.sold === true) - (b.sold === true) || a.set - b.set || a.price - b.price);
  return out;
}

// later words are the rarer ones (character, edition), so they count more
const rare = (name, words) => { let a = 0, b = 0; words.forEach((w, n) => { const k = 1 + n * 0.5; b += k; a += k * textMatch(name, [w]); }); return b ? a / b : 0; };

/** Search phrases from exact to loose. The picture check removes what the loose ones drag in. */
export function queries(kw) {
  const w = kw.words, plain = w.filter((x) => !typeOf(x)), type = w.find(typeOf), line = kw.flat ? null : kw.line || lineOf(kw.title), own = line && lineOf(kw.query) !== line ? line + " " : "";
  const out = [own + kw.query, plain.length > 1 ? own + plain.join(" ") : "", type ? `${plain.slice(0, 2).join(" ")} ${type}` : "", w.slice(0, 3).join(" "), w.length > 3 ? `${w[0]} ${w[w.length - 1]}` : w.slice(0, 2).join(" "), w.length > 4 ? `${w[0]} ${w[w.length - 2]}` : ""];
  return [...new Set(out.map((q) => q.trim()).filter(Boolean))];
}
/** Other product lines Lens names for the same character: [line, ...], most often named first. */
const otherLines = (kw, matches) => { if (kw?.flat) return []; const n = {}, own = kw?.line || lineOf(kw?.title); matches.slice(0, 20).forEach((m) => { const l = lineOf(m.title); if (l && l !== own) n[l] = (n[l] || 0) + 1; }); return Object.keys(n).sort((a, b) => n[b] - n[a]).slice(0, 5); };
const part = (l, q) => { const s = l.map((i) => i.price).sort((a, b) => a - b); return s[Math.round((s.length - 1) * q)]; };

/** One entry per product line: [{line, price (usual sold, else cheapest on offer), n (sold), sale, thumb, low, high}], own line first. */
const linesOf = (l, names) => names.filter(Boolean).map((line) => {
  const a = l.filter((i) => lineOf(i.name) === line), s = a.filter((i) => i.sold), o = a.filter((i) => !i.sold).sort((x, y) => x.price - y.price); if (!a.length) return null;
  const use = s.length ? s : o.slice(0, 1), price = median(use), pic = [...a].sort((x, y) => (x.lens ?? 99) - (y.lens ?? 99) || Math.abs(x.price - price) - Math.abs(y.price - price))[0];
  return { line, price, n: s.length, sale: o.find((i) => i.price > price * 0.3)?.price || null, saleN: o.length, thumb: pic.thumb, q1: part(use, 0.25), q3: part(use, 0.75) };
}).filter(Boolean);
/** The owner sees the size of the thing in hand and says which line it is: the same answer, priced as that line. */
export function pickLine(r, name) {
  const l = r.lines.find((x) => x.line === name); if (!l) return r;
  const list = r.list.map((i) => { const ln = lineOf(i.name); return { ...i, look: i.look && ln === name, sure: false, other: ln === name ? undefined : ln || "?", used: i.sold && ln === name }; }), s = list.filter((i) => i.used), o = list.filter((i) => !i.sold && !i.other).sort((a, b) => a.price - b.price);
  return { ...r, ...{ status: "est", from: "line", why: "line", picked: name, price: l.price, soldN: s.length || l.n, low: s.length ? part(s, 0) : l.price, high: s.length ? part(s, 1) : l.price, q1: l.q1, q3: l.q3, unsure: false, choose: false, rare: null, kinds: null, saleSure: false, saleFrom: "name", sale: o.find((i) => i.price === l.sale) || null, saleN: { mercari: 0, yahoo: 0, look: 0, name: l.saleN }, list } };
}

/** Background words sellers put in the title -> facts about how the item was sold. The first that fits each group wins. */
const FACTS = [
  [["last", /ラストワン/], ["kuji", /一番くじ|みんなのくじ|くじ|[A-H]賞/], ["prize", /プライズ|アミューズメント|grandista|luminasta|ルミナスタ|coreful|bicute|q\s?posket|espresto/i], ["gacha", /ガシャポン|ガチャ|カプセルトイ/]],
  [["order", /受注生産|受注限定|完全受注|魂ウェブ|プレミアムバンダイ|プレバン/], ["event", /会場限定|イベント限定|ジャンプフェスタ|ジャンフェス|コミケ|コミックマーケット|animejapan|ライブ会場|アタックフェス|原画展|ジャンプ展/i], ["shop", /(店|店舗|センター|ローソン|セブン|ファミマ|ドンキ|アニメイト|ミュージアム|ストア|オンライン)限定/], ["collab", /コラボ/], ["limited", /限定/]],
  [["free", /非売品|配布/], ["bonus", /付録|特典/]], [["year", /周年|\d+th\s*anniversary/i]], [["random", /トレーディング|ランダム|ブラインド/]]];
/** titles of the item's own listings -> fact names. One seller's word is not enough: a quarter of the titles must agree, two at least,
 *  unless the price itself rests on that one listing. */
export const about = (names, base = []) => { const t = [...new Set(names.map((n) => (n || "").normalize("NFKC")))], need = Math.max(2, t.length / 4); return FACTS.map((g) => g.find(([, re]) => t.filter((n) => re.test(n)).length >= need || base.some((n) => re.test(n.normalize("NFKC"))))?.[0]).filter(Boolean); };

const RESERVED = /^[^\s]{0,14}様(?=[\s\u3000]|$)/; // "for buyer X": a price agreed with one person, often for several things
const JUNK = /ジャンク|難あり|訳あり|破損|欠品|欠け|空箱|箱のみ/;
export function verdict(items, kw, matches) {
  const whole = items.filter((i) => !JUNK.test(i.name)); if (whole.filter((i) => i.sold).length > 2) items = whole; // damaged copies sell for less
  const words = kw?.words || [], same = items.filter(isSame).sort((a, b) => b.pts - a.pts);
  const one = (i) => !isLot(i.name) && !isDeal(i.name), vague = isVague(words);
  // the same artwork is often sold as a card, a tapestry and a badge: keep the kind of goods most sources name
  const type = kindVote(matches) || itemType([...matches.slice(0, 12).map((m) => m.title), ...same.slice(0, 6).map((i) => i.name)]) || typeOf(kw?.title);
  const kind = (i) => { const t = typeOf(i.name); return !type || !t || t === type; };
  const single = same.filter((i) => one(i) && alone(i)); let ok = single.filter(kind); if (!ok.length) ok = single;
  const small = items.filter((i) => i.sold && one(i) && !RESERVED.test(i.name) && kind(i) && ((isSame(i) && !alone(i)) || (maybe(i) && alone(i)))); // right item but maybe a set photo, or a sister item
  // words only: take listings carrying every word; loosen to 3 of 4 words only when there are almost none
  const near = items.filter((i) => !isSame(i) && !(i.pts >= 8) && one(i) && !RESERVED.test(i.name) && kind(i) && words.length > 1).map((i) => ({ i, t: textMatch(i.name, words) })), full = near.filter((x) => x.t === 1);
  let text = (full.filter((x) => x.i.sold).length >= 3 ? full : near.filter((x) => x.t >= (words.length > 3 ? 0.75 : 1))).map((x) => x.i);
  // one or two similar listings can be ten times off: lean on the wider group (same series or character) instead
  if (text.filter((i) => i.sold).length < 3) { const wide = near.filter((x) => x.t >= 0.5).map((x) => x.i); if (wide.filter((i) => i.sold).length >= 3) text = wide; }
  const keep = (f, n) => { const t = text.filter(f); if (t.filter((i) => i.sold).length >= n) text = t; };
  if (type) keep((i) => typeOf(i.name) === type, 3);
  keep((i) => !isMixed(i.name), 3);
  // a figure of another product line is another product, however alike the title
  const line = kw?.flat ? null : lineOf(ok[0]?.name) || kw?.line || lineOf(kw?.title), lines = linesOf(near.filter((x) => x.t >= 0.5).map((x) => x.i), [line, ...otherLines(kw, matches)]);
  // listings Lens calls the same thing: for 3D goods the best evidence there is. A word most of them share (the character) must be there.
  let look = items.filter((i) => i.lens < 30 && !ok.includes(i) && one(i) && !isMixed(i.name) && !RESERVED.test(i.name) && kind(i) && (!type || typeOf(i.name)) && (!line || !lineOf(i.name) || lineOf(i.name) === line) && textMatch(i.name, words) >= 0.5);
  const must = words.filter((w) => look.length > 1 && look.filter((i) => textMatch(i.name, [w])).length >= 0.6 * look.length); look = look.filter((i) => textMatch(i.name, must) === 1);
  if (look.length > 2) { const m = median(look.some((i) => i.sold) ? look.filter((i) => i.sold) : look); look = look.filter((i) => i.price >= 0.3 * m && i.price <= 4 * m); } // an empty box or a parcel among them
  if (line) { const t = text.filter((i) => lineOf(i.name) === line); text = t.filter((i) => i.sold).length > 1 ? t : text.filter((i) => !lineOf(i.name) || lineOf(i.name) === line); }
  const named = matches.slice(0, 20), core = words.filter((w) => named.filter((m) => textMatch(m.title, [w])).length >= 0.4 * named.length);
  // nothing on offer under every word: the same line and character in another version still tells the level
  if (!text.some((i) => !i.sold)) text = text.concat(near.filter((x) => x.t >= 0.5 && !x.i.sold && textMatch(x.i.name, core) === 1 && (!line || lineOf(x.i.name) === line)).map((x) => x.i));
  // a similar title is no proof: drop spare parts, stickers and complete collections priced far from the usual level
  const level = (l, usual) => l.filter((i) => i.price >= usual * 0.3 && i.price <= usual * 4); const every = text; text = level(text, median(text.filter((i) => i.sold)) || median(text));
  const max = (l) => l.reduce((a, b) => (!a || b.price > a.price ? b : a), null), min = (l) => l.reduce((a, b) => (!a || b.price < a.price ? b : a), null);
  const usual0 = text.filter((i) => i.sold).length > 2 ? median(text.filter((i) => i.sold)) : null;
  if (usual0 && look.filter((i) => i.sold).length === 1) look = look.filter((i) => i.lens < 2 || (i.price < 5 * usual0 && i.price > usual0 / 5)); // one odd sale far down the picture search is another thing
  const lSold = look.filter((i) => i.sold), lSale = [...look, ...items.filter((i) => !look.includes(i) && isSame(i) && !alone(i) && one(i) && kind(i))].filter((i) => !i.sold && !(lSold.length && i.price < 0.25 * median(lSold))), sale = ok.filter((i) => !i.sold), tSold = text.filter((i) => i.sold), tSale = text.filter((i) => !i.sold);
  // one sale well down the picture search against five or more under the very same name: the group knows the level better
  if (lSold.length === 1 && lSold[0].lens >= 2 && tSold.filter((i) => textMatch(i.name, words) === 1).length > 4) { const [i] = lSold.splice(0); if (!tSold.includes(i)) tSold.push(i); }
  if (vague) lSold.length = lSale.length = tSold.length = tSale.length = 0; // "acrylic stand" fits a million things: only a matching picture may give a price
  // sold at many times what the same picture is offered for now: a parcel of them ("x80"), not one
  const sold = ok.filter((i) => i.sold && !(sale.length && i.price > 8 * median(sale)));
  // same picture sold as different goods at different prices: say so instead of picking one with confidence
  const kinds = {}; for (const i of single.filter((i) => i.sold)) { const t = typeOf(i.name); if (t) kinds[t] = Math.max(kinds[t] || 0, i.price); }
  const kv = Object.values(kinds), mixed = kv.length > 1 && Math.max(...kv) > 1.5 * Math.min(...kv);
  // sold copies the picture check nearly passed, or Lens names: a high asking price proves nothing against them
  const near2 = [...new Set([...lSold, ...small.filter((i) => textMatch(i.name, words) >= 0.5)])];
  const mark = (l, sure, used) => l.map((i) => ({ ...i, sure, used })), top = max(every.filter((i) => i.sold)), usual = tSold.length > 1 ? median(tSold) : null, by = (src) => sale.filter((i) => i.src === src).length;
  const fair = (l) => { const m = sold.length ? median(sold) : lSold.length ? median(lSold) : median(l), f = l.filter((i) => i.price > 0.25 * m); return min(f.length ? f : l); };
  const out = { type: ok.length && !ok.some(kind) ? null : type, sale: (sale.length && !(lSale.length && (sold.length || lSold.length) && min(sale).price > 3 * median(sold.length ? sold : lSold)) && fair(sale)) || (lSale.length && fair(lSale)) || min(tSale), saleSure: false, saleFrom: sale.length ? "photo" : lSale.length ? "look" : "name", saleN: { mercari: by("mercari"), yahoo: by("yahoo"), look: lSale.length, name: tSale.filter((i) => !look.includes(i)).length }, kinds: mixed ? kinds : null, lines: null, sold: null, soldN: 0, price: null, status: "none" };
  out.saleSure = !!out.sale && sale.includes(out.sale); if (!out.saleSure && out.sale && lSale.includes(out.sale)) out.saleFrom = "look";
  const say = (status, from, l, price = median(l)) => Object.assign(out, { status, from, price, soldN: l.length, low: min(l).price, high: max(l).price });
  if (sold.length) { say(mixed ? "est" : "real", "photo", sold); out.sold = max(sold); }
  else if (lSold.length > 1 || (lSold.length && !sale.length) || (sale.length && near2.length && median(near2) < min(sale).price)) {
    say("est", "look", near2.length > lSold.length ? near2 : lSold); out.q1 = out.low; out.q3 = out.high; out.unsure = out.soldN > 1 ? out.high > 2.5 * out.low : usual > 2 * out.price || usual < out.price / 2;
    if (out.unsure && out.soldN === 1) { out.q1 = Math.min(out.price, usual); out.q3 = Math.max(out.price, usual); }
  } else if (sale.length) say("sale", "photo", sale, min(sale).price); // the very item, on offer now, beats any guess from similar titles
  else if (small.length) say("est", "photo", small);
  else if (tSold.length) {
    say("est", "listing", tSold); out.q1 = part(tSold, 0.25); out.q3 = part(tSold, 0.75); 
    // few sales, prices all over the place, or another likely line at another price level: a range is all that can honestly be said
    out.unsure = tSold.length < 3 || out.q3 > 2.2 * out.q1 || lines.some((l) => l.line !== line && l.n > 1 && (l.price > 2 * out.price || l.price < out.price / 2));
    // same words, far dearer copy: this may be the rare one, and only the owner's eyes can tell
    if (top.price >= 5000 && top.price > out.high) out.rare = { price: top.price, url: top.url };
  } else if (!vague) {
    let shop = matches.filter((m) => isYen(m) && siteRank(m) < 5 && (!line || !lineOf(m.title) || lineOf(m.title) === line)).slice(0, 8); shop = level(shop, median(shop));
    if (shop.length) { say("est", "site", shop); out.unsure = true; out.q1 = out.low; out.q3 = out.high; }
  }
  if (!ok.length && lines.length > 1) out.lines = lines; out.line = line;
  // the picture fits several lines at far different prices: only the owner, who sees its size, can tell
  if (out.lines && kw?.lineSure === false && Math.max(...lines.map((l) => l.price)) > 1.6 * Math.min(...lines.map((l) => l.price))) { const p = [...lines.slice(0, 3).map((l) => l.price), out.price].filter(Boolean); out.choose = true; if (!(lSold.length > 1 && !out.unsure && lSold.every((i) => lineOf(i.name) === line))) Object.assign(out, { unsure: true, q1: Math.min(...p), q3: Math.max(...p) }); }
  const got = new Set(), once = (l) => l.filter((i) => !got.has(i) && got.add(i)), others = lines.filter((l) => l.line !== line).flatMap((l) => near.filter((x) => x.t >= 0.5 && lineOf(x.i.name) === l.line).map((x) => x.i).slice(0, 30));
  out.list = [...mark(once(ok), true), ...once(look).map((i) => ({ ...i, sure: false, look: true, used: out.from === "look" || (out.from === "listing" && tSold.includes(i)) })), ...mark(once([...same, ...small]), false), ...mark(once(tSold.sort((a, b) => b.price - a.price).slice(0, 60)), false, out.from === "listing"), ...mark(once(tSale.sort((a, b) => a.price - b.price).slice(0, 24)), false), ...(out.lines ? once(others).map((i) => ({ ...i, other: lineOf(i.name) })) : [])];
  out.unknown = vague && out.status === "none";
  // why this price turned up, for every price that does not come from the item's own picture
  const used = out.status === "real" ? sold : out.list.filter((i) => i.used), few = !used.length || used.filter((i) => textMatch(i.name, words) === 1).length < used.length / 2;
  out.why = { real: "same", sale: "same", none: "" }[out.status] ?? (out.from === "photo" ? (mixed ? "kinds" : small.some((i) => !isSame(i)) ? "sister" : "group") : out.from === "look" ? "look" : out.from === "site" ? "site" : few ? "part" : "name");
  out.about = vague ? [] : about([...ok, ...look, ...used, ...matches.slice(0, 12).map((m) => ({ name: m.title })).filter((m) => textMatch(m.name, words) >= 0.5)].map((i) => i.name), out.why === "look" || out.why === "same" ? used.slice(0, used.length < 3 ? 2 : 0).map((i) => i.name) : []);
  // name to show: a listing title proven by its picture, else the best picture-search title
  out.title = ok[0]?.name || look.filter((i) => i.lens < 3).sort((a, b) => a.lens - b.lens)[0]?.name || kw?.title || same[0]?.name || "";
  return out;
}
/** The question the app exists for: "high" = worth a closer look before pricing, "check" = the app cannot rule out that it is, "low" = ordinary. */
export function bucket(r, hot) {
  if (!r || r.status === "none") return "check";
  const v = r.unsure ? r.q1 : r.price; if (v >= hot) return "high";
  const proven = r.status === "real" || r.status === "sale";
  return (r.unsure && r.q3 >= hot) || (r.choose && r.lines.some((l) => l.price >= hot)) || (!proven && r.from !== "line" && (r.rare?.price >= hot * 1.5 || r.q3 >= hot || (r.saleFrom === "look" && r.sale.price >= hot))) || (r.kinds && Math.max(...Object.values(r.kinds)) >= hot) ? "check" : "low";
}
