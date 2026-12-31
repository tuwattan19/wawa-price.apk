// One crop in, one table row out. Picture search says what it is; listing photos are then compared with the crop,
// so a price is called "real" only when the sold listing shows the same item.
import { mercari, yahoo, rakuma, lens, photo, large, gone, shopPrice } from "./sources.js";
import { norm, keyword, isLot, isDeal, isMixed, median, itemType, typeOf, lineOf, textMatch, kindVote, isVague, isType } from "./match.js";

/** Measured on 16 real items against 1,500 listing photos: unrelated items share at most 5 points; a sister item with the
 *  same frame or logo but another character shares more, yet only in one corner (cover); a set photo shows the item small (area). */
export const isSame = (i) => i.pts >= 8 && (i.cover >= 0.44 || i.pts >= 28);
/** Sure enough to open for the user as this very item: another picture of the same character in the same outfit reaches 0.50. */
const exact = (i) => isSame(i) && i.cover >= 0.53;
const maybe = (i) => i.pts >= 8 && i.cover >= 0.37 && !isSame(i);
const alone = (i) => i.area >= 0.28;
/** The same drawing printed in another colour. A strong cast alone is the lamp: it runs from yellow to blue, so green lies midway between the
 *  other two (off stays small). 132 photos of the same goods in all sorts of light: 9 taken for another colour, 23 before this was looked at. */
export const otherHue = (c) => !!c.tint && (c.tint.left > 14 || (c.tint.gain > 2.4 && c.tint.off > Math.max(0.25, 0.22 * Math.log(c.tint.gain))));
/** Goods with a flat print. When Lens calls two of them alike and the picture check finds nothing in common, they were another drawing 10 times in 12
 *  (the owner's own items); figures and plush look different from every side, so there Lens keeps its say. */
const FLAT = /色紙|タペストリー|缶バッジ|コースター|アクリル|ポストカード|ブロマイド|クリアファイル|キーホルダー|カード|タオル/;
const differs = (i, type) => FLAT.test(type || typeOf(i.name) || "") && i.pts >= 0 && i.pts < 8;
/** "with the bonus": the title sells the disc or book the bonus came with, not the bonus alone. */
const WITH = /(特典|ポストカード|カード|色紙|ブロマイド)(全部|すべて|全て)?(付|つ)(き|い)/;
const HUES = [/赤|レッド|\bred\b/i, /青|ブルー|\bblue\b/i, /緑|グリーン|\bgreen\b/i, /黄|イエロー|yellow/i, /ピンク|桃色|pink/i, /紫|パープル|purple/i, /黒|ブラック|black/i, /白|ホワイト|white/i, /金色|ゴールド|gold/i, /銀色|シルバー|silver/i, /オレンジ|orange/i], hueOf = (t) => HUES.map((re, n) => (re.test(t) ? n : -1)).filter((n) => n >= 0);
/** The agreed name says one colour and this listing says only another. */
const hueClash = (name, words) => { const a = hueOf(words.join(" ")), b = hueOf(name); return a.length > 0 && b.length > 0 && !a.some((x) => b.includes(x)); };

const JP2 = [[/mercari|メルカリ/i, 0], [/yahoo|ヤフオク|フリマ/i, 1], [/suruga|駿河屋/i, 2], [/ラクマ|fril|rakuma|らしんばん|lashinbang|mandarake|まんだらけ|ハードオフ|オフモール|netmall|ブックオフ|bookoff|オークフリー|aucfree|セカスト|2ndstreet|とらのあな|toranoana|melonbooks|k-books|jungle|amiami|あみあみ/i, 3], [/ebay/i, 9], [/facebook|instagram|pinterest|twitter|x\.com|youtube|tiktok|reddit/i, 8]];
/** Order of the other sites: Mercari, Yahoo, Suruga-ya, Japanese second-hand shops, other Japanese sites, the rest, eBay last. */
export const siteRank = (m) => { const s = `${m.site} ${m.link}`; for (const [re, r] of JP2) if (re.test(s)) return r; return /\.jp\b|[\u3040-\u30ff]/.test(s + m.title) ? 4 : 6; };
export const isYen = (m) => m.price > 0 && /[¥￥円]|JPY/i.test(m.cur + m.priceText);

/**
 * job.matches = an earlier Lens answer to reuse, so a retry costs no quota.
 * job.deep = few things in the photo: compare more pictures for each.
 * job.jan = barcode read off the box: when sellers wrote it down, their listings say what it is and Lens is not asked.
 * job = {blob (crop), small (≤400px crop), key (SerpApi), cmp:{ref,same,drop}, onStep(text)}
 * shops = one listing per site whose picture shows this very item (alone or in a set); a site without one is left out.
 * Returns {title, query, shops, status, price, low, high, soldN, sale, saleSure, saleN, list, lens, errs, via}
 * status "real" = sold with this picture, "sale" = only still for sale with this picture, "est" = no proof by picture, "none".
 * from = what the price rests on: "photo" (picture compared here), "look" (listings Lens calls the same thing), "listing" (similar titles), "site" (other shops).
 */
export async function lookup(job) {
  const errs = [], fail = (e, page = false) => { const had = errs.find((x) => x.message === e.message); if (had) had.page &&= page; else errs.push({ message: e.message || String(e), detail: e.detail || "", site: e.site || "", page }); };
  const ref = "r" + Math.random(), step = job.onStep || (() => {}), tried = new Map();
  /** One listing picture held against the item; asked twice, it answers from the first time. */
  const check = (i) => { if (!tried.has(i)) tried.set(i, (async () => {
    const m = matches[i.lens]; if (m?.same) return void Object.assign(i, { pts: m.pts, cover: m.cover, area: m.area, hue: m.hue }); // Lens showed this listing with a picture that is the item; its own first picture may be the box
    const b = await photo(i.thumb); if (b) try { const c = await job.cmp.same(ref, b); if (c) Object.assign(i, { pts: c.n, cover: c.cover, area: c.area, hue: otherHue(c) }); } catch { i.pts = -1; }
  })()); return tried.get(i); };
  let matches = [], kw = null, via = "lens", again = false; const pool = new Map();
  const add = (list, w) => list.forEach((i, n) => { const k = i.src + i.id, s = w - n * 0.01, o = pool.get(k); if (!o) pool.set(k, { pts: -1, ...i, w: s }); else { o.w = Math.max(o.w, s) + 0.2; o.lens ??= i.lens; } });
  let bar = null, shot = job.small;
  if (job.jan && !job.query) {
    step("กำลังค้นจากบาร์โค้ด…");
    try { bar = barcodeHits((await Promise.all(["sold", "sale"].map((st) => mercari.search(job.jan, st)))).flat()); } catch { /* the picture is searched instead */ }
    // the photo shows the barcode side: compare the others with a listing's front picture
    if (bar) { via = "jan"; add(bar.own, 8); for (const i of bar.own.filter((x) => x.thumb && !isLot(x.name)).slice(0, 3)) { const b = await photo(i.thumb.replace("/thumb/item/webp/", "/thumb/item/jpeg/")); if (b && b.size < 400000 && !/webp/.test(b.type)) { shot = b; break; } } }
  }
  await job.cmp.ref(ref, shot);
  const run = (p, w) => p.then((l) => add(l, w), fail), pics = bar && shot === job.small ? null : run(mercari.byImage(shot), 0.6); // needs no words, so it runs while Lens is thinking
  try {
    if (job.query) kw = { title: job.query, words: job.query.split(/\s+/), query: job.query, type: null };
    else if (bar) kw = keyword(matches = bar.matches);
    else {
      step("กำลังดูว่าคืออะไร…");
      if (job.matches) matches = job.matches; else try { matches = await lens.search(job.blob, job.key); } catch (e) { fail(e); via = ""; }
      // Lens cuts titles short and rarely knows the price: read the listings it points at
      const seen = new Set(), read = matches.map((m, n) => { const [, a, b, c] = m.link.match(/jp\.mercari\.com\/(?:en\/)?item\/(m\d+)|paypayfleamarket\.yahoo\.co\.jp\/item\/(\w+)|auctions\.yahoo\.co\.jp\/(?:jp\/)?auction\/(\w+)/) || [], id = a || b || c; return !id || seen.has(id) || !seen.add(id) || seen.size > 14 ? null : { n, get: a ? mercari.get(a) : b ? yahoo.get(b) : yahoo.page(c) }; }).filter(Boolean);
      matches = [...matches];
      // the small pictures Lens sends along: those that are this very item say best what it is called and what kind of goods it is
      const look = async (n) => { const b = matches[n].pts === undefined && matches[n].thumb && (await photo(matches[n].thumb, 6000)); if (b) try { const c = await job.cmp.same(ref, b); if (c) return { n, c }; } catch { /* no picture check for this one */ } };
      const seenPics = Promise.all(matches.slice(0, 24).map((_, n) => look(n)));
      await Promise.all(read.map(async ({ n, get }) => { const i = await get.catch((e) => { if (n < 5) fail(e, true); }); if (i?.ended) matches[n] = { ...matches[n], title: i.name, price: 0, ask: { no: "ended" } }; else if (i) { matches[n] = { ...matches[n], title: i.name, price: i.price, cur: "¥", priceText: `¥${i.price}`, sold: i.sold, at: i.at }; add([{ ...i, lens: n }], 6); } }));
      for (const x of await seenPics) if (x) matches[x.n] = { ...matches[x.n], pts: x.c.n, cover: x.c.cover, area: x.c.area, hue: otherHue(x.c), same: isSame({ pts: x.c.n, cover: x.c.cover }) };
      kw = keyword(matches);
    }
    if (job.onPart && !bar) job.onPart({ status: "none", title: "", query: kw?.query || "", list: [], lens: matches, errs, via, shops: [] }); // the closest pictures are the first thing worth seeing
    step("กำลังหาราคา…");
    const fresh = [], jobs = [pics]; let narrow = null; const find = (p, w) => jobs.push(run(p, w));
    if (kw) {
      const [q1, ...rest] = queries(kw);
      find(mercari.search(q1, "sold"), 4); find(mercari.search(q1, "sale"), 3.5); find(yahoo.search(q1, "sold"), 4); find(yahoo.search(q1, "sale", 30), 3.2); find(rakuma.search(q1).then((l) => l.filter((i) => textMatch(i.name, kw.words) >= 0.5)), 3); // finding nothing, it shows unrelated goods
      if (itemType(matches.slice(0, 12).map((m) => m.title)) === "フィギュア" || kw.line) otherLines(kw, matches).forEach((l) => find(mercari.search(`${l} ${kw.words.filter((w) => !typeOf(w) && !lineOf(w)).slice(0, 2).join(" ")}`, "sold", 30), 0.5));
      // Lens names two kinds of goods for one picture: look for both, the pictures decide
      const base = kw.words.filter((w) => !typeOf(w))[0]; if (base && kw.kinds?.length > 1) kw.kinds.forEach((k) => { find(mercari.search(`${base} ${k}`, "sold"), 2.8); find(mercari.search(`${base} ${k}`, "sale"), 2.6); find(yahoo.search(`${base} ${k}`, "sale", 30), 2.4); });
      // the name used by shops showing this very picture
      matches.filter((m) => m.same).slice(0, 2).map((m) => keyword([m], 4)?.query).filter((q) => q && ![q1, ...rest].includes(q)).forEach((q) => { find(mercari.search(q, "sold", 30), 3.6); find(mercari.search(q, "sale", 30), 3.4); });
      // a series or product name only the best hits carry ("ベーカリー"): too few titles say it to enter the keyword, but this very item may be listed under it. The pictures decide.
      const known = norm(kw.words.join("")), kind = kindVote(matches), isNew = (w) => norm(w).length > 3 && !typeOf(w) && /[\u3040-\u30ff\u4e00-\u9fff]/.test(w) && !known.includes(norm(w));
      const named = matches.slice(0, 4).filter((m) => !isLot(m.title) && (!kind || typeOf(m.title) === kind)).map((m) => keyword([m], 4)).filter((k) => k && k.words.some(isNew)); named.forEach((k) => fresh.push(...k.words.filter(isNew)));
      const who = named.length && kw.words.find((w) => !typeOf(w) && !norm(named[0].query).includes(norm(w))); // Lens cuts titles before the character's name
      if (who && !kw.words.some((w) => w !== who && /[A-Za-z0-9]/.test(w) && !typeOf(w)) && matches.slice(0, 2).some((m) => norm(m.title).includes(norm(fresh[0])))) narrow = { who, name: fresh[0], kind };
      [...new Set([who && `${who} ${fresh[0]}`, ...named.map((k) => k.query)])].filter((q) => q && ![q1, ...rest].includes(q)).slice(0, 2).forEach((q) => { find(mercari.search(q, "sold", 60), 3.3); find(mercari.search(q, "sale", 40), 3.1); });
      rest.forEach((q, i) => { find(mercari.search(q, "sold"), 3 - i * 0.5); if (i < 2) find(mercari.search(q, "sale", 40), 2.4 - i * 0.5); if (i < 2) find(yahoo.search(q, "sold", 25), 2.6 - i * 0.5); });
    }
    // Yahoo's pages take seconds: meanwhile the likeliest listings that have come in are compared already
    let going = true, n = 0; const early = async () => { while (going && n < 45) { const i = [...pool.values()].filter((i) => i.thumb && !i.jan && i.w > 3 && !tried.has(i)).sort((a, b) => b.w - a.w)[0]; if (i) { n++; await check(i); } else await new Promise((r) => setTimeout(r, 60)); } }, ahead = [early(), early(), early()];
    await Promise.all(jobs); going = false; await Promise.all(ahead);
    // the shops do list this character under that series name: price those, not every other thing of the character. A keyword with a model, prize or series in Latin letters or digits ("A賞", "FunnyFace") is precise already and stays
    if (narrow) { const l = [...pool.values()].filter((i) => !isLot(i.name) && textMatch(i.name, [narrow.who, narrow.name]) === 1 && (!narrow.kind || typeOf(i.name) === narrow.kind)), type = kw.words.find(typeOf), top = kw.words.find((w) => w !== narrow.who && !typeOf(w));
      if (l.length > 2 && l.some((i) => i.sold)) kw = { ...kw, words: [narrow.who, narrow.name, type].filter(Boolean), query: [top, narrow.name, narrow.who, type].filter(Boolean).join(" ") }; }
    // many sellers put one piece on two sites: counted once, or a lone copy would look like two
    { const others = [...pool.values()].filter((i) => i.src !== "rakuma"); for (const [k, i] of pool) if (i.src === "rakuma" && others.some((o) => o.sold === i.sold && norm(o.name) === norm(i.name) && Math.abs(o.price - i.price) <= 0.15 * i.price)) pool.delete(k); }
    // shop pages on Mercari cannot be read one by one, but the search brings the same listing
    matches.slice(0, 20).forEach((m, n) => { const o = pool.get("mercari" + (m.link.match(/mercari\.com\/(?:en\/)?shops\/product\/(\w+)/)?.[1] || "-")); if (o) o.lens ??= n; });
    // whatever the searches brought along about a page Lens named (price, sold or not, day) belongs in the list of Lens pages too
    { const by = new Map([...pool.values()].map((i) => [i.url, i])); matches.forEach((m, n) => { const o = by.get(m.link) || (/mercari\.com\/(?:en\/)?shops/.test(m.link) && [...pool.values()].find((i) => i.lens === n)); if (o && m.sold === undefined) matches[n] = { ...m, title: o.name, price: o.price, cur: "¥", priceText: `¥${o.price}`, sold: o.sold, at: o.at }; }); }
    step("กำลังเทียบรูป…");
    const words = kw?.words || [];
    const ranked = [...pool.values()].filter((i) => i.thumb && !i.jan).map((i) => ({ i, r: i.w + 3 * rare(i.name, words) + (fresh.some((w) => norm(i.name).includes(norm(w))) ? 0.8 : 0) - (isLot(i.name) ? 0.8 : 0) })).sort((a, b) => b.r - a.r);
    const all = [...ranked.filter((x) => x.i.sold).slice(0, job.deep ? 64 : 42), ...ranked.filter((x) => !x.i.sold).slice(0, job.deep ? 44 : 30)].sort((a, b) => b.r - a.r);
    const done = () => ({ ...verdict([...pool.values()], kw, matches), query: kw?.query || "", lens: bar ? [] : matches, errs, via });
    if (job.onPart) job.onPart(done());
    // only one or two sales behind the price: look again, this time with the clean photo and the full name of the listing that matched. Costs no Lens search.
    // (Mercari's picture search refuses webp, so its jpeg copy is fetched)
    let second = null; const had = new Set(pool.keys()), more = () => {
      const v = verdict([...pool.values()], kw, matches); if (second || job.query || bar || !(v.status === "real" || v.status === "sale" || v.from === "look") || v.soldN > 2) return;
      const by = v.list.filter((i) => (i.sure || i.look) && i.thumb).sort((a, b) => b.sure - a.sure || b.sold - a.sold || b.pts - a.pts)[0]; if (!by) return;
      const also = (p, w) => p.then((l) => l.map((i) => ({ i, w })), () => []), q = keyword([{ title: by.name }], 5)?.query; // a second look that fails leaves the first answer whole
      second = Promise.all([photo(by.thumb.replace("/thumb/item/webp/", "/thumb/item/jpeg/")).then((pic) => (pic && pic.size < 400000 && !/webp/.test(pic.type) ? also(mercari.byImage(pic), 1) : [])), ...(q ? [also(mercari.search(q, "sold", 40), 2), also(yahoo.search(q, "sold", 25), 1.8)] : [])]);
    };
    // shops Lens found: their picture must pass the same check before they get a button
    all.push(...matches.filter((m) => m.thumb && m.pts === undefined && shopOf(m) && shopOf(m) !== "Mercari" && ![...pool.values()].some((i) => i.url === m.link)).slice(0, 12).map((i) => ({ i })));
    let at = 0; const lane = async () => { while (at < all.length) { await check(all[at++].i); if (job.onPart && at % 12 === 0) job.onPart(done()); if (at === Math.ceil(all.length * 0.6)) more(); } };
    await Promise.all(Array.from({ length: 6 }, lane));
    // nothing is this very item: the seller's full-size pictures of the likeliest listings, where a small thing can be told
    const now = verdict([...pool.values()], kw, matches);
    if (job.cmp.closer && !bar && !/real|sale/.test(now.status)) {
      step("กำลังดูรูปใหญ่…"); const kind = kindVote(matches), told = new Set(now.list.map((i) => i.url)), l = ranked.map((x) => x.i).filter((i) => !kind || !typeOf(i.name) || typeOf(i.name) === kind).sort((a, b) => told.has(b.url) - told.has(a.url)).slice(0, 36).flatMap((i) => large(i).map((u) => ({ i, u }))); let n = 0;
      await Promise.all(Array.from({ length: 6 }, async () => { while (n < l.length) { const { i, u } = l[n++]; if (i.pts >= 28) continue; const b = await photo(u); if (b?.size > 2000) try { const c = await job.cmp.closer(ref, b); if (c && c.n > i.pts && (isSame({ pts: c.n, cover: c.cover }) || c.n >= 8)) Object.assign(i, { pts: c.n, cover: c.cover, area: c.area, hue: otherHue(c) }); } catch { /* the small one has spoken */ } } }));
    }
    // shops showing this very picture: read what they ask for it
    const ask = matches.filter((m) => m.same && !isYen(m) && shopPage(m)).slice(0, 5); await Promise.all(ask.map(async (m) => { m.ask = await shopPrice(m.link); if (m.ask.price) Object.assign(m, { price: m.ask.price, cur: "¥", priceText: "", sold: m.sold ?? m.ask.sold }); }));
    more(); if (second) {
      step("กำลังตรวจซ้ำ…"); for (const l of await second) l.forEach(({ i, w }) => add([i], w));
      const extra = [...pool.entries()].filter(([k, i]) => !had.has(k) && i.thumb).map(([, i]) => i).sort((a, b) => b.w - a.w).slice(0, 40); let n = 0;
      await Promise.all(Array.from({ length: 6 }, async () => { while (n < extra.length) await check(extra[n++]); })); again = true;
    }
  } finally { job.cmp.drop(ref); }
  const v = verdict([...pool.values()], kw, matches), shops = [];
  await Promise.all(Object.values(sellers([...pool.values()], matches, kw, v.type, v.status === "real" ? v.price / 4 : 0)).map(async (l) => { for (const s of l.slice(0, 3)) if (!s.check || !(await gone(s.url))) return shops.push(s); }));
  return { ...v, again, shops: shops.sort((a, b) => a.rank - b.rank), query: kw?.query || "", lens: bar ? [] : matches, errs, via, base: { items: [...pool.values()], kw, matches, shops } };
}
/** The owner looked and said "not this item": the answer again without those listings. urls = every one struck out so far, so an empty list brings all back. */
export function without(r, urls) {
  if (!r.base) return r; const { items, kw, matches, shops } = r.base, out = new Set(urls), m = matches.filter((x) => !out.has(x.link));
  return { ...verdict(items.filter((i) => !out.has(i.url)), kw, m), again: r.again, shops: shops.filter((s) => !out.has(s.url)), query: r.query, lens: r.via === "jan" ? [] : m, errs: r.errs, via: r.via, base: r.base };
}

/** The other listings of the very thing the owner picked: Mercari, Yahoo and Rakuma are searched by its name and its picture, and only what shows the same picture and is no other kind of goods counts. Costs no Lens search.
 *  m = {title, link, thumb, site}, job = {blob, small, cmp} made from the picked listing's picture. */
export async function twins(m, job) {
  const r = await lookup({ ...job, deep: true, matches: [m] }), kind = typeOf(m.title);
  return { list: r.list.filter((i) => i.sure && !i.lot && !i.other && !i.recolor && !isLot(i.name) && i.price > 0 && i.url !== m.link && (!kind || !typeOf(i.name) || typeOf(i.name) === kind)), errs: r.errs.filter((e) => !e.page) };
}

/** One drawing sold as several kinds of goods (a wall scroll, a clear file): the kinds whose pictures all show this very thing, most listings first. One or none = nothing to ask. */
export function sorts(r) {
  const n = {}; for (const i of r?.list || []) { const k = (i.sure || exact(i)) && !isLot(i.name) && !isMixed(i.name) && typeOf(i.name); if (k) n[k] = (n[k] || 0) + 1; }
  const all = Object.values(n).reduce((a, b) => a + b, 0), l = Object.keys(n).filter((k) => n[k] > 1 || all < 4).sort((a, b) => n[b] - n[a]).slice(0, 4); return l.length > 1 ? l : [];
}
/** Every listing and page of another kind than the one in the owner's hand, to be left out by without(). */
export const otherSorts = (r, kind) => r.base ? [...r.base.items.map((i) => [i.url, i.name]), ...r.base.matches.map((m) => [m.link, m.title])].filter(([, t]) => { const k = typeOf(t); return k && k !== kind; }).map(([u]) => u) : [];

/** One barcode for every kind in the series: it names the series, not which one is in the bag. */
const MANY = /くじ|ガシャポン|ガチャ|カプセル|トレーディング|ランダム|ブラインド|食玩|エッグ|\bbox\b|ボックス|全\s*\d+\s*種|コレクション|コレクタブル|ワーコレ|アソート|第\s*\d+\s*弾|【\d{1,3}】/i;
/** What sellers who wrote this barcode down are selling: {own (their listings), matches (the same, as picture-search answers)}, or null when nobody did or it covers many kinds. */
export function barcodeHits(items) {
  const l = items.filter((i) => !isDeal(i.name) && !RESERVED.test(i.name)), as = (i) => ({ title: i.name, link: i.url, site: "Mercari", thumb: i.thumb, price: i.price, cur: "¥", priceText: `¥${i.price}`, sold: i.sold, pts: 99, cover: 1, area: 1, same: true });
  const kw = keyword(l.map(as)); if (!kw || isVague(kw.words) || l.some((i) => MANY.test(i.name.normalize("NFKC")))) return null;
  const own = l.filter((i) => textMatch(i.name, kw.words) >= 0.5 && (!kw.line || !lineOf(i.name) || lineOf(i.name) === kw.line)); // some list the barcodes of other goods they sell
  return own.length && own.length >= 0.5 * l.length ? { own: own.map((i) => ({ ...i, pts: 99, cover: 1, area: 1, jan: true })), matches: own.map(as) } : null;
}

/** A page that may sell the thing: not a blog, news, video, social or search page. */
export const shopPage = (m) => !!shopOf(m) || (!/facebook|instagram|pinterest|twitter|\/\/x\.com|youtube|tiktok|reddit|threads\.|ameblo|blog|news|prtimes|dengeki|famitsu|natalie|livedoor|impress|hatena|note\.com|wiki|\/search|article|review/i.test(m.link) && /^https?:\/\/[^/]+\/.*[\w-]/.test(m.link));
/** Name of the shop when the link is a page selling one thing there, else null (search pages, price archives, buy-back pages, news, social media). */
const SHOPS = [["Mercari", /jp\.mercari\.com\/(?:en\/)?(item|shops\/product)\//], ["Yahoo Japan", /auctions\.yahoo\.co\.jp\/(jp\/)?auction\/|paypayfleamarket\.yahoo\.co\.jp\/item\//], ["Suruga-ya", /suruga-ya\.(jp|com\/(en|ja))\/product\//], ["Rakuma", /(item\.)?fril\.jp\/|rakuma\.rakuten\.co\.jp\/item/], ["Lashinbang", /lashinbang\.com\/products?\//], ["Mandarake", /mandarake\.co\.jp\/.*item/], ["Hard Off", /netmall\.hardoff\.co\.jp\/product\//], ["Book Off", /bookoffonline\.co\.jp\/|shopping\.bookoff\.co\.jp\/used\//], ["Toranoana", /toranoana\.jp\/.*item\//], ["Melonbooks", /melonbooks\.co\.jp\/detail/], ["AmiAmi", /amiami\.(jp|com)\/.*detail/], ["Animate", /animate-onlineshop\.jp\/.*(pd|products?)\//], ["eBay", /ebay\.[a-z.]+\/itm\//]];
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

/** How many pieces a parcel says it holds, else 0. */
export const pieces = (t) => { const n = [...(t || "").normalize("NFKC").matchAll(/(?<![\d.])(\d{1,3})\s*(?:点|個|枚|体|種|セット|本)(?!目)/g)].map((m) => +m[1]).filter((x) => x > 1); return n.length ? Math.max(...n) : 0; };
const RESERVED = /^[^\s]{0,14}様(?=[\s\u3000]|$)/; // "for buyer X": a price agreed with one person, often for several things
export const EMPTY = /空き?箱|(?<!外)箱のみ(?!開封|未|傷|痛)/; // the box alone is another thing, not the thing in bad shape
export function verdict(items, kw, matches) {
  // the state of a copy never moves the price: the owner weighs that by eye (their rule, 26 Dec 2026)
  const whole = items.filter((i) => !EMPTY.test(i.name)); if (whole.length) items = whole;
  const words = kw?.words || [];
  // points that agree over a small part only (a shiny sleeve, a tilted phone) are proof when the name says the same thing too. 70 such photos of the
  // owner's own goods were looked at one by one: all showed the item. Sisters in one frame carry another character's name.
  const weak = (i) => i.pts >= 14 && i.cover >= 0.25 && words.length > 1 && !isSame(i) && textMatch(i.name, words) >= (words.length > 3 ? 0.75 : 1), proven = (i) => isSame(i) || weak(i);
  const same = items.filter(proven).sort((a, b) => b.pts - a.pts);
  // a frame shared by a whole series makes a sister item pass the picture check by a hair: when its name also lacks part of ours, it is that sister
  const sister = (i) => !exact(i) && !weak(i) && (i.pts < 20 || i.cover < 0.44) && (words.length > 2 ? textMatch(i.name, words) < 1 : i.cover < 0.44), recolor = (i) => i.hue || hueClash(i.name, words);
  const extra = FLAT.test(kindVote(matches) || typeOf(kw?.title) || "") && !WITH.test(kw?.title || ""), one = (i) => !isLot(i.name) && !isDeal(i.name) && !(extra && WITH.test(i.name)), vague = isVague(words);
  // the same artwork is often sold as a card, a tapestry and a badge: keep the kind of goods most sources name
  const type = kindVote(matches) || typeOf(same.find((i) => exact(i) && i.pts >= 28 && typeOf(i.name))?.name) || itemType([...matches.slice(0, 12).map((m) => m.title), ...same.slice(0, 6).map((i) => i.name)]) || typeOf(kw?.title);
  const kind = (i) => { const t = typeOf(i.name); return !type || !t || t === type; };
  const single = same.filter((i) => one(i) && alone(i) && !recolor(i) && !sister(i)), tinted = same.filter((i) => one(i) && alone(i) && recolor(i) && kind(i)); let ok = single.filter(kind); if (!ok.length) ok = single;
  const small = items.filter((i) => i.sold && one(i) && !RESERVED.test(i.name) && kind(i) && !recolor(i) && ((proven(i) && (!alone(i) || sister(i))) || (maybe(i) && alone(i)))); // right item but maybe a set photo, or a sister item
  // words only: take listings carrying every word; loosen to 3 of 4 words only when there are almost none
  const near = items.filter((i) => !proven(i) && !(i.pts >= 8) && one(i) && !RESERVED.test(i.name) && kind(i) && words.length > 1).map((i) => ({ i, t: textMatch(i.name, words) })), full = near.filter((x) => x.t === 1);
  let text = (full.filter((x) => x.i.sold).length >= 3 ? full : near.filter((x) => x.t >= (words.length > 3 ? 0.75 : 1))).map((x) => x.i);
  // one or two similar listings can be ten times off: lean on the wider group (same series or character) instead
  if (text.filter((i) => i.sold).length < 3) { const wide = near.filter((x) => x.t >= 0.5).map((x) => x.i); if (wide.filter((i) => i.sold).length >= 3) text = wide; }
  const keep = (f, n) => { const t = text.filter(f); if (t.filter((i) => i.sold).length >= n) text = t; };
  // a badge is never priced by acrylic stands: a similar title must name the kind of goods; for figures sellers often leave it out.
  // A long product name that never says the kind is known by that name alone, so a title carrying every word of it is enough.
  const bare = words.length > 3 && !words.some((w) => typeOf(w)), saysAll = (i) => bare && !typeOf(i.name) && textMatch(i.name, words) === 1;
  if (type && type !== "フィギュア") text = text.filter((i) => typeOf(i.name) === type || saysAll(i)); else if (type) keep((i) => typeOf(i.name) === type, 3);
  keep((i) => !isMixed(i.name), 3);
  // a figure of another product line is another product, however alike the title
  const line = kw?.flat ? null : lineOf(ok[0]?.name) || kw?.line || lineOf(kw?.title), lines = linesOf(near.filter((x) => x.t >= 0.5).map((x) => x.i), [line, ...otherLines(kw, matches)]);
  // listings Lens calls the same thing: for 3D goods the best evidence there is. A word most of them share (the character) must be there.
  const lens = items.filter((i) => i.lens < 30 && !ok.includes(i) && one(i) && !isMixed(i.name) && !RESERVED.test(i.name) && kind(i) && (!type || typeOf(i.name) || saysAll(i)) && (!line || !lineOf(i.name) || lineOf(i.name) === line) && textMatch(i.name, words) >= 0.5); let look = lens.filter((i) => !differs(i, type));
  const must = words.filter((w) => look.length > 1 && look.filter((i) => textMatch(i.name, [w])).length >= 0.6 * look.length); if (look.length > 1) look = look.filter((i) => textMatch(i.name, must) === 1);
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
  const lSold = look.filter((i) => i.sold), lSale = look.filter((i) => !i.sold && !(lSold.length && i.price < 0.25 * median(lSold))), sale = ok.filter((i) => !i.sold), tSold = text.filter((i) => i.sold), tSale = text.filter((i) => !i.sold);
  // one sale well down the picture search against five or more under the very same name: the group knows the level better
  if (lSold.length === 1 && lSold[0].lens >= 2 && tSold.filter((i) => textMatch(i.name, words) === 1).length > 4) { const [i] = lSold.splice(0); if (!tSold.includes(i)) tSold.push(i); }
  if (vague) lSold.length = lSale.length = tSold.length = tSale.length = 0; // "acrylic stand" fits a million things: only a matching picture may give a price
  // sold far above what several people ask for the same thing now: that is what it is worth, the odd sale is only mentioned (a parcel, a signed copy, a pushed-up price: the app cannot tell)
  const far = (i) => sale.length && i.price > (sale.length > 1 ? 2.5 : 8) * median(sale), odd = ok.filter((i) => i.sold && far(i)), sold = odd.length > Math.max(1, sale.length) ? ok.filter((i) => i.sold && i.price <= 8 * median(sale)) : ok.filter((i) => i.sold && !far(i));
  // same picture sold as different goods at different prices: say so instead of picking one with confidence
  const kinds = {}; for (const i of single.filter((i) => i.sold)) { const t = typeOf(i.name); if (t) kinds[t] = Math.max(kinds[t] || 0, i.price); }
  const kv = Object.values(kinds), mixed = kv.length > 1 && Math.max(...kv) > 1.5 * Math.min(...kv);
  // sold copies the picture check nearly passed, or Lens names: a high asking price proves nothing against them
  const near2 = [...new Set([...lSold, ...small.filter((i) => textMatch(i.name, words) >= 0.5)])];
  const mark = (l, sure, used) => l.map((i) => ({ ...i, sure, used })), top = max(every.filter((i) => i.sold)), usual = tSold.length > 1 ? median(tSold) : null, by = (src) => sale.filter((i) => i.src === src).length;
  const fair = (l) => { const m = sold.length ? median(sold) : lSold.length ? median(lSold) : median(l), f = l.filter((i) => i.price > 0.25 * m); return min(f.length ? f : l); };
  const out = { type: ok.length && !ok.some(kind) ? null : type, sale: (sale.length && !(lSale.length && (sold.length || lSold.length) && min(sale).price > 3 * median(sold.length ? sold : lSold)) && fair(sale)) || (lSale.length && fair(lSale)) || min(tSale), saleSure: false, saleFrom: sale.length ? "photo" : lSale.length ? "look" : "name", saleN: { mercari: by("mercari"), yahoo: by("yahoo"), rakuma: by("rakuma"), look: lSale.length, name: tSale.filter((i) => !look.includes(i)).length }, kinds: mixed ? kinds : null, lines: null, sold: null, soldN: 0, price: null, status: "none" };
  out.saleSure = !!out.sale && sale.includes(out.sale); if (!out.saleSure && out.sale && lSale.includes(out.sale)) out.saleFrom = "look";
  // the very picture in another shop, with a price: worth more than a listing that only shares part of the name
  const asked = matches.filter((m) => m.same && alone(m) && isYen(m) && shopPage(m) && kind({ name: m.title }) && !isLot(m.title) && !/mercari|paypayfleamarket|auctions\.yahoo/.test(m.link));
  const say = (status, from, l, price = median(l)) => Object.assign(out, { status, from, price, soldN: l.length, low: min(l).price, high: max(l).price });
  out.offers = sale.length + lSale.length; out.past = odd.length && odd.some((i) => !sold.includes(i)) ? { price: max(odd).price, url: max(odd).url } : null;
  if (sold.length) { say(mixed ? "est" : "real", "photo", sold); out.sold = max(sold); if (sold.length > 3) { out.q1 = part(sold, 0.25); out.q3 = part(sold, 0.75); } }
  else if (lSold.length > 1 || (lSold.length && !sale.length) || (sale.length && near2.length && median(near2) < min(sale).price)) {
    say("est", "look", near2.length > lSold.length ? near2 : lSold); out.q1 = out.low; out.q3 = out.high; out.unsure = out.soldN > 1 ? out.high > 2.5 * out.low : false; // listings that only share the name never widen it
  } else if (sale.length) say("sale", "photo", sale, out.past && sale.length > 1 ? median(sale) : min(sale).price); // the very item, on offer now, beats any guess from similar titles
  else if (tinted.some((i) => i.sold)) { say("est", "photo", tinted.filter((i) => i.sold)); out.recolor = true; }
  else if (small.length) say("est", "photo", small);
  else if (asked.length && !tSold.some((i) => textMatch(i.name, words) === 1)) { say("est", "site", asked); out.shop = true; }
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
  // parcels holding this item: never part of its price, shown apart. A picture of it first, then those that only carry every word of its name.
  const lots = vague ? [] : [...same.filter((i) => isLot(i.name) || (!alone(i) && !small.includes(i))), ...same.filter((i) => extra && WITH.test(i.name)), ...items.filter((i) => !same.includes(i) && isLot(i.name) && !isDeal(i.name) && words.length > 1 && textMatch(i.name, words) === 1 && kind(i)).slice(0, 12)];
  out.list = [...mark(once(lots), false).map((i) => ({ ...i, lot: true, pcs: pieces(i.name) })), ...mark(once(ok), true), ...once(look).map((i) => ({ ...i, sure: false, look: i.sold || lSale.includes(i), used: out.from === "look" || (out.from === "listing" && tSold.includes(i)) })), ...mark(once(tinted), false, !!out.recolor).map((i) => ({ ...i, recolor: true })), ...mark(once([...same, ...small]), false).map((i) => (one(i) && kind(i) && isSame(i) && sister(i) ? { ...i, kin: true } : i)), ...once(vague ? [] : lens.filter((i) => differs(i, type))).map((i) => ({ ...i, sure: false, alike: true, used: out.from === "listing" && tSold.includes(i) })), ...mark(once(tSold.sort((a, b) => b.price - a.price).slice(0, 60)), false, out.from === "listing"), ...mark(once(tSale.sort((a, b) => a.price - b.price).slice(0, 24)), false), ...(out.lines ? once(others).map((i) => ({ ...i, other: lineOf(i.name) })) : [])];
  // Lens cannot tell a badge from a stand here and no picture settled it: only a range is honest
  if (!type && kw?.kinds?.length > 1 && out.status === "est" && out.from === "listing") Object.assign(out, { unsure: true, q1: out.low, q3: out.high, toss: kw.kinds });
  out.unknown = vague && out.status === "none";
  // why this price turned up, for every price that does not come from the item's own picture
  const used = out.status === "real" ? sold : out.list.filter((i) => i.used), few = !used.length || used.filter((i) => textMatch(i.name, words) === 1).length < used.length / 2;
  out.why = { real: "same", sale: "same", none: "" }[out.status] ?? (out.from === "photo" ? (mixed ? "kinds" : out.recolor ? "recolor" : small.some((i) => !proven(i) || sister(i)) ? "sister" : "group") : out.from === "look" ? "look" : out.from === "site" ? (out.shop ? "shop" : "site") : out.toss ? "toss" : few ? "part" : "name");
  out.words = words.length;
  out.last = Math.max(0, ...used.map((i) => i.at || 0));
  const parcels = same.filter((i) => i.sold && (!alone(i) || isLot(i.name)) && out.price && i.price > 4 * out.price);
  out.parcel = out.soldN < 3 && parcels.length ? median(parcels) : null; // few sales, and sets that show it cost far more: it may be the piece that pulls the price up
  out.about = vague ? [] : about([...ok, ...look, ...used, ...matches.slice(0, 12).map((m) => ({ name: m.title })).filter((m) => textMatch(m.name, words) >= 0.5)].map((i) => i.name), out.why === "look" || out.why === "same" ? used.slice(0, used.length < 3 ? 2 : 0).map((i) => i.name) : []);
  // name to show: a listing title proven by its picture, else the best picture-search title
  out.title = ok[0]?.name || look.filter((i) => i.lens < 3).sort((a, b) => a.lens - b.lens)[0]?.name || kw?.title || same[0]?.name || "";
  return out;
}
/** Does the answer speak of this very item? The owner (26 Dec 2026): a price, a range, a count or a hint taken from something that only shares the name is useless and misleads.
 *  Yes = a picture that matched (also in another colour, in a set photo or in another shop), a line the owner picked. What only Google Lens calls the same thing is not: it is shown as the closest look-alike, for the owner to tick. */
export function mine(r) {
  if (!r || r.status === "none" || !r.price) return false; if (r.status === "real" || r.status === "sale" || r.from === "line") return true;
  return /^(kinds|recolor|group|shop)$/.test(r.why);
}
/** The pages whose picture is closest to the item, for the owner's eyes: those that passed the picture check, then the first ones Lens gave; a price that can be read comes before none.
 *  [{m, n (index), set}], four at most. */
export function closest(r) {
  const pins = (r?.list || []).filter((i) => i.pin).map((i) => ({ m: r.lens?.find((m) => m.link === i.url) || { link: i.url, title: i.name, thumb: i.thumb, site: i.src, price: i.price, cur: "¥", sold: i.sold, at: i.at }, n: -1, set: i.pack, pin: true })), had = new Set(pins.map((x) => x.m.link));
  const l = (r?.lens || []).map((m, n) => ({ m, n, set: isLot(m.title) })).filter(({ m }) => shopPage(m) && !isDeal(m.title)), pick = l.filter((x) => (x.m.same || x.n < 8) && !had.has(x.m.link) && had.add(x.m.link));
  const rank = ({ m }) => (m.same ? 0 : 4) + (isYen(m) ? (shopOf(m) && siteRank(m) < 4 ? 0 : 1) : m.ask?.no === "ended" ? 3 : 2);
  // Lens' own order stands (three picture models did no better), except that a shop page (Amazon most of all) whose name says little of what the other results agree on gives way to the first that says it.
  const words = (r?.query || "").split(/\s+/).filter(Boolean), says = (x) => textMatch(x.m.title, words), on = pick.filter((x) => x.m.ask?.no !== "ended"), most = Math.max(0, ...on.map(says)), seller = ({ m }) => isYen(m) && shopOf(m) && siteRank(m) < 4;
  const best = pick.find((x) => x.m.same) || on.find((x) => seller(x) || says(x) >= 0.6 * most);
  return [...pins, ...pick.sort((a, b) => (b === best) - (a === best) || rank(a) - rank(b) || a.n - b.n)].slice(0, Math.max(4, pins.length));
}
/** The owner looked and said "this is the one" about listings or pages of any kind: those give the answer, with whatever a matching picture proved before. A parcel they picked keeps its price, marked as a parcel;
 *  `packs` = {link: yes/no}, their own word on that, since a second photo often shows what the title leaves out.
 *  `more` = listings found afterwards by the picked one's own picture (twins): they count as the same item. */
export function pin(r, urls, packs = {}, more = []) {
  const on = new Set(urls), yes = { sure: true, pin: true, lot: false, other: undefined, recolor: false, alike: false, kin: false }, got = (r.list || []).filter((i) => on.has(i.url)).map((i) => ({ ...i, ...yes, pack: packs[i.url] ?? (!!i.lot || isLot(i.name)), used: i.sold }));
  for (const m of r.lens || []) if (on.has(m.link) && !got.some((i) => i.url === m.link)) got.push({ id: m.link, src: { Mercari: "mercari", "Yahoo Japan": "yahoo", Rakuma: "rakuma" }[shopOf(m)] || "", site: m.site, name: m.title, url: m.link, thumb: m.thumb, price: isYen(m) ? m.price : 0, sold: m.sold === true, at: m.at, pts: m.pts ?? -1, ...yes, pack: packs[m.link] ?? isLot(m.title), used: m.sold === true });
  if (!got.length) return r; const proven = r.status === "real" || r.status === "sale", twin = new Set(more.map((i) => i.url)), rest = [...more.filter((i) => !on.has(i.url)), ...(r.list || []).filter((i) => !on.has(i.url) && !twin.has(i.url)).map((i) => (proven ? i : { ...i, sure: false, look: false, used: false }))];
  const all = [...got, ...rest.filter((i) => i.sure && !i.lot && !i.other && !i.recolor)].filter((i) => i.price > 0), single = all.filter((i) => !i.pack), l = single.length ? single : all, sold = l.filter((i) => i.sold), sale = l.filter((i) => !i.sold), use = sold.length ? sold : sale, p = use.map((i) => i.price), by = (src) => sale.filter((i) => i.src === src).length;
  const out = { ...r, from: "pin", why: "pin", list: [...got, ...rest], title: got[0].name, sale: null, sold: null, soldN: sold.length, price: null, status: "none", low: null, high: null, q1: undefined, q3: undefined, unsure: false, choose: false, kinds: null, lines: null, rare: null, past: null, parcel: null, recolor: false, unknown: false, pack: !single.length, offers: sale.length, saleSure: sale.length > 0, saleFrom: "photo", saleN: { mercari: by("mercari"), yahoo: by("yahoo"), rakuma: by("rakuma"), look: by(""), name: 0 } };
  if (!l.length) return out; const cheap = sale.reduce((a, b) => (!a || b.price < a.price ? b : a), null);
  return { ...out, status: sold.length ? "real" : "sale", sale: cheap, sold: sold.reduce((a, b) => (!a || b.price > a.price ? b : a), null), price: sold.length ? median(sold) : cheap.price, low: Math.min(...p), high: Math.max(...p), last: Math.max(0, ...sold.map((i) => i.at || 0)) };
}
/** The owner's own rule (25 Dec 2026). "high" = every past sale of this very item was dear and what is on sale now is dear too, or gone.
 *  "low" = most copies go for little, however many there are. Everything else is "check", with the reason:
 *  once = one sale only, offer = nobody bought at that price yet, cheaper = on sale now for much less, mixed = both dear and cheap sales,
 *  "up" and "down" = not proven, but what there is points that way (leaning, dearAlike); shown apart from "high" and "low", and "down" is never called safe to skip.
 *  lack = a main site did not answer, parcel = sets with it cost far more, name = never seen in a matching picture, none = no price.
 *  lean = which way the unsettled ones point. Measured on 420 sold items: "high" (every price seen is dear) was dear 6 to 7 times in 8,
 *  "low" was dear about once in 9, so it is a hint and never a reason to skip.
 *  hot = the line in yen. maybe = something about it does reach that line, so it is worth a look first. */
export function judge(r, hot) {
  const j = leaning(weigh(r, hot), r, hot); return j.k !== "check" && j.k !== "high" && r.errs?.some((e) => /Mercari|Yahoo/.test(e.site)) ? { ...j, k: "check", by: "lack" } : j;
}
/** The owner's rule (25 Dec 2026): two copies of this very item on sale for little, and fewer people asking a dear price, means it can be had cheaply, whatever it once went for. */
const cheapNow = (r, hot) => { const o = (r.list || []).filter((i) => !i.sold && !i.lot && !i.other && !i.recolor && (i.sure || i.look)), n = o.filter((i) => i.price < 0.7 * hot).length; return n > 1 && o.filter((i) => i.price >= hot).length < n; };
/** The owner wants few things left to look up (25 Dec 2026). Set on 696 sold items: "up" was dear 4 times in 5; "down" was dear 1 time in 12.
 *  What people ask for now has to agree, which is what gave most of the wrong ones away. */
function leaning(j, r, hot) {
  if (/^(mixed|cheaper|once|offer)$/.test(j.by) && cheapNow(r, hot)) return { ...j, k: "low", by: "now" };
  if (j.k !== "check" || !/^(near|once|offer|kinds)$/.test(j.by)) return j;
  const l = r.list || [], used = l.filter((i) => i.used), on = l.filter((i) => !i.sold && !i.lot && !i.other), own = on.filter((i) => i.sure || i.look), o = own.length ? own : on, ask = o.length ? part(o, 0.5) : null;
  if (r.price >= hot && !(ask < 0.7 * hot && ask !== null)) return { ...j, k: "up" };
  if (j.lean === "low" && !(ask >= hot) && (used.length < 3 || part(used, 0.9) < 1.25 * hot)) return { ...j, k: "down" };
  if (j.by === "near" && r.price < 0.5 * hot && !(ask >= 0.7 * hot)) return { ...j, k: "down" }; // a few dear ones among them, yet most go for little and nobody asks much
  return j;
}
function weigh(r, hot) {
  if (!mine(r)) return { k: "check", by: r?.price ? "name" : "none", maybe: false, lean: "" };
  const lo = r.q1 ?? r.low, hi = r.q3 ?? r.high, same = r.saleFrom !== "name" ? r.sale : null, sold = r.status !== "sale";
  const maybe = Math.max(r.price, hi, same?.price || 0, r.parcel || 0, r.kinds ? Math.max(...Object.values(r.kinds)) : 0, r.choose ? Math.max(...r.lines.map((l) => l.price)) : 0, (r.rare?.price || 0) / 1.5) >= hot, lean = lo >= hot ? "high" : maybe ? "mid" : "low", is = (k, by = "") => ({ k, by, maybe, lean });
  if (r.pack) return is("check", "pack");
  if (r.kinds) return maybe ? is("check", "kinds") : is("low");
  if (!(r.status === "real" || r.status === "sale" || r.from === "line")) return is("check", "near");
  if (r.choose) return maybe ? is("check", "lines") : is("low");
  if (r.parcel) return is("check", "parcel");
  if (!sold) return r.price >= hot ? is("check", "offer") : r.past && r.offers < 2 ? is("check", "mixed") : is("low");
  if (r.price >= hot) return r.soldN < 2 && !(r.from === "pin" && !same) ? is("check", "once") : same && same.price < 0.7 * hot ? is("check", "cheaper") : lo < hot ? is("check", "mixed") : is("high");
  return hi >= hot ? is("check", "mixed") : r.soldN < 2 && !(same && same.price < hot) && r.from !== "line" ? is("check", "once") : is("low");
}
/** What the two main sites gave, for the note that says why an item looks dear or cheap: per site the listings of this very item, else those sharing its name. */
export function seen(r, hot) {
  const all = (r.list || []).filter((i) => !i.lot && !i.other), mine = all.filter((i) => (i.sure || i.look) && !i.recolor), exact = mine.length > 0, l = exact ? mine : all.filter((i) => i.used || !i.sold);
  return { exact, n: l.length, dear: l.filter((i) => i.price >= hot).length, sites: [["mercari", "Mercari"], ["yahoo", "Yahoo"], ...(l.some((i) => i.src === "rakuma") ? [["rakuma", "Rakuma"]] : [])].map(([src, name]) => { const a = l.filter((i) => i.src === src), sold = a.filter((i) => i.sold).length; return { name, n: a.length, sold, sale: a.length - sold, down: !!r.errs?.some((e) => (e.site || "").startsWith(name)) }; }) };
}
/** Listings of this very item, whichever site: parcels, other lines and other colours left out. */
const own = (r) => (r?.list || []).filter((i) => (i.sure || i.look) && !i.lot && !i.other && !i.recolor);
/** Words in the name that go with goods few people could get. Cheap-looking items carrying one were dear 21 times in 100, the others 5 (888 sold items). */
const FEWWORD = [["free", /非売品|当選|抽選|配布/], ["event", /会場|イベント限定/], ["limited", /限定|受注/], ["year", /周年|記念/]];
/** The owner's rules (26 Dec 2026) for "may be dear, look at it", whatever the price says: [{k, ...figures}], strongest first.
 *  never = its name is known and nobody was ever seen selling one (24 such items in 40 were dear); only = one listing ever found; gone = two or three ever found and none left; split = two found, one dear and one for a third of it or less;
 *  story = makers or news say few were made; word = the name says so. ask = people ask clearly more now than it went for.
 *  top = most of that name went for little but one was dear.
 *  The last four are only news when the price looks cheap or unsettled. */
export function special(r, hot, told) {
  if (!r || r.unknown || !r.query) return [];
  // the picture was found in a shop, so the name is right, yet nobody was ever seen selling one
  if (r.status === "none") return r.errs?.length || !r.lens?.some((m) => m.same) ? [] : [{ k: "never" }]; if (!mine(r)) return []; if (r.from === "pin") return /few|both/.test(told?.side || "") ? [{ k: "story" }] : []; const l = own(r).filter((i) => i.sure || i.pts >= 8), p = l.map((i) => i.price).sort((a, b) => a - b), out = [], k = judge(r, hot).k;
  if (r.errs?.length); else if (l.length === 1) out.push({ k: "only", sold: !!l[0].sold }); else if (l.length > 1 && l.length < 4 && l.every((i) => i.sold)) out.push({ k: "gone", n: l.length });
  if (!r.errs?.length && l.length === 2 && p[1] >= hot && p[1] >= 3 * p[0]) out.push({ k: "split", lo: p[0], hi: p[1] });
  if (k !== "high" && /few|both/.test(told?.side || "")) out.push({ k: "story" });
  // one seller's "limited" proves little: the agreed name says it, or a third of the listings do
  const names = (l.length ? l : (r.list || []).filter((i) => i.used)).map((i) => i.name), w = /^(down|low|check)$/.test(k) && FEWWORD.find(([, re]) => re.test(r.query) || names.filter((n) => re.test(n)).length >= Math.max(2, names.length / 3)); if (w) out.push({ k: "word", w: w[0] });
  // most of that name go for little, yet some copy did not, and no picture tells which of them this is. Of 139 such items 51 had one, and 9 of the 13 that were dear were among those 51.
  if (k === "down" && !out.length) { const m = Math.max(0, ...(r.list || []).filter((i) => i.used && i.sold).map((i) => i.price)); if (m >= hot) out.push({ k: "top", price: m }); }
  // it once went for little, but whoever has one now asks clearly more
  const on = (l.length ? l : (r.list || []).filter((i) => !i.lot && !i.other)).filter((i) => !i.sold), ask = on.length ? part(on, 0.5) : 0; if (k === "down" && ((ask >= 0.5 * hot && ask >= 1.3 * r.price) || on.filter((i) => i.price >= hot).length >= Math.max(1, 0.2 * on.length))) out.push({ k: "ask", price: ask });
  return out;
}
/** The four things the owner decides by, each with the way it points: 1 dear, -1 cheap, 0 neither. [{k: "sale" | "sold" | "buy" | "story", to, ...figures}] */
export function signals(r, hot, told) {
  const l = own(r), exact = l.length > 0, all = exact ? l : (r?.list || []).filter((i) => !i.lot && !i.other && (i.used || !i.sold)), on = all.filter((i) => !i.sold), sold = all.filter((i) => i.sold), way = (p) => (p >= hot ? 1 : p < 0.7 * hot ? -1 : 0);
  const mid = sold.length ? (exact && r.status === "real" ? r.price : median(sold)) : null, lo = on.length ? (exact && r.sale && r.saleFrom !== "name" ? r.sale.price : Math.min(...on.map((i) => i.price))) : null, mixed = sold.length > 1 && part(sold, 0.25) < 0.7 * hot && part(sold, 0.75) >= hot;
  return [{ k: "sale", n: on.length, exact, to: !exact ? 0 : !on.length ? 1 : on.length > 4 ? -1 : 0 }, { k: "sold", n: sold.length, exact, price: mid, low: sold.length ? part(sold, 0) : null, high: sold.length ? part(sold, 1) : null, mixed, to: mid === null || mixed ? 0 : way(mid) },
    { k: "buy", exact, price: lo, to: lo === null ? 0 : way(lo) }, { k: "story", side: told?.side || "", to: { few: 1, many: -1 }[told?.side] || 0 }];
}
/** Do the four point both ways? */
export const clash = (s) => s.some((x) => x.to > 0) && s.some((x) => x.to < 0);
export const bucket = (r, hot) => judge(r, hot).k;

// ---------------------------------------------------------------- the story of an item: what makers, news and shops wrote, never what a second-hand seller claims
const RESALE = /mercari|paypayfleamarket|auctions?\.yahoo|shopping\.yahoo|fril\.jp|rakuten|wowma|ebay|amazon|suruga-ya|lashinbang|mandarake|hardoff|bookoff|buyee|zenmarket|aliexpress|temu|shein|shopee|carousell|pinterest|facebook|instagram|threads|tiktok|youtube|(?:^|\.)x\.com|twitter|ameblo|ameba|hatena|livedoor|fc2|note\.com|wiki|aucfree|aucfan|kakaku/i;
/** Makers, their own shops, publishers, broadcasters and the hobby press. Any other page counts only when a second one says the same. */
const TRUSTED = /bandai|ensky|toy-people|chiikawa|banpre|tamashii|1kuji|bsp-prize|segaplaza|sega\.|taito|furyu|goodsmile|kotobukiya|alter-web|maxfactory|freeing|aniplex|square-enix|nintendo|pokemon|konami|capcom|bushiroad|takaratomy|san-x|sanrio|kadokawa|shueisha|kodansha|shogakukan|jump|amnibus|benelic|animate|amiami|hobbystock|movic|cospa|medicos|kujisuki|happy-collection-kuji|colorfulpalette|otomate|rejet|fwinc|tbs\.co|toei|toho|ntv\.|mxtv|disney|chara-ani|gee-?store|eeo\.today|stellaworth|gamers|toranoana|melonbooks|biccamera|yodobashi|7net|hmv|tower\.jp|natalie|famitsu|dengeki|impress|prtimes|atpress|inside-games|gamer\.ne|4gamer|gamebiz|animeanime|animatetimes|itmedia|mantan|oricon|corocoro|hobbyjapan|megahobby|ichiban|-anime\.(?:jp|com|net)|-official\./i;
const OFFICIAL = /公式|オフィシャル|official/i;
/** A maker's own account on X: its posts count like its site, everybody else's posts do not. */
const POSTS = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:\w*official\w*|ichibankuji|kujibikido|seganewsnavi|\w*bandai\w*|\w*animate\w*|\w*taito\w*|\w*furyu\w*)\/status/i;
/** What the words of a page say about how the item was sold: [name, words, +1 = few exist, -1 = made in quantity, 0 = neither]. */
const TOLD = [
  ["lottery", /抽選(?:販売|受付|応募|受注|\d次)/, 1], ["number", /数量限定|限定\s*[\d,]+\s*(?:個|体|枚|部|点|セット)/, 1],
  ["order", /受注(?:生産|販売|限定|期間|開始|受付|締切)|限定受注|事前受注/, 1], ["event", /(?:AGF|AnimeJapan|アニメジャパン|ジャンプフェスタ|ジャンフェス|コミケ|コミックマーケット)[\s_]*(?:20\d\d|\d{2,3})?\s*限定|会場限定|イベント限定|来場者|入場者|POP ?UP ?(?:SHOP|STORE|ショップ|ストア)|ポップアップ(?:ショップ|ストア)/i, 1],
  ["only", /[^\s、。「」『』【】()|]{2,14}(?:店舗|ショップ|ストア|オンライン|センター|ミュージアム|商店|アニメイト|ローソン|セブン)限定|(?:アニメイト|ローソン|セブン-?イレブン|ファミリーマート|リラノワ|ストア|ショップ|オンライン|ミュージアム)(?:店舗)?限定(?!.{0,4}特典)|限定販売/, 1],
  ["anniv", /\d+\s*周年|\d+th\s*anniversary|誕生日(?:記念|を記念)|生誕/i, 0], ["drawn", /描き?[下起お](?:ろし|こし)/, 0], ["collab", /コラボ/, 0],
  ["kuji", /一番くじ|放送記念くじ|オリジナルくじ|くじ(?:引き)?堂|くじ倶楽部|[^\s]くじ/, 0], ["prize", /プライズ|ゲームセンター|クレーンゲーム/, -1], ["gacha", /ガシャポン|カプセルトイ|ガチャ/, -1],
  ["again", /再販|再生産|復刻|再登場/, -1], ["shops", /一般店頭(?:発売|販売)(?!「)|全国の[^。]{0,16}(?:店|コンビニ|ストア|書店)|全国書店/, -1], ["ended", /販売終了|受付を?終了|完売|絶版/, 0]];
const GIVEN = /プレゼント|もらえ|付いてく|が付く|付属|特典|配布|ノベルティ/;
/** Short names fans use, next to the full ones makers write. */
const ALIAS = [["プロセカ", "プロジェクトセカイ"], ["ディアラバ", "DIABOLIK LOVERS"], ["ツイステ", "ツイステッドワンダーランド"], ["けいおん", "けいおん！"], ["セカライ", "COLORFUL LIVE"], ["あんスタ", "あんさんぶるスターズ"], ["ヒロアカ", "僕のヒーローアカデミア"], ["アイナナ", "アイドリッシュセブン"], ["ウマ娘", "ウマ娘 プリティーダービー"], ["ごちうさ", "ご注文はうさぎですか"], ["まどマギ", "魔法少女まどか☆マギカ"], ["リゼロ", "Re:ゼロから始める異世界生活"], ["転スラ", "転生したらスライムだった件"], ["SAO", "ソードアート・オンライン"], ["FGO", "Fate/Grand Order"], ["ヒプマイ", "ヒプノシスマイク"], ["おそ松", "おそ松さん"], ["文スト", "文豪ストレイドッグス"], ["アークナイツ", "明日方舟"], ["ブルアカ", "ブルーアーカイブ"]].map((l) => l.map((x) => [x, norm(x)]));
const wide = (t) => { const s = (t || "").normalize("NFKC").replace(/(?<=[\u3040-\u30ff])[~～〜](?=[\u3040-\u30ff])/g, "ー"), n = norm(s); return s + ALIAS.map(([a, b]) => (n.includes(b[1]) ? " " + a[0] : n.includes(a[1]) ? " " + b[0] : "")).join(""); };
const host = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
/** Words of the name that tell one product from another: neither the kind of goods nor a bare number. */
const telling = (q) => q.split(/\s+/).map((w) => w.replace(/(?<=.{3})(?:限定|特典|コラボ)$/, "")).filter((w) => w.length > 1 && !isVague([w]) && !/^\d{1,3}$|スケール|^(?:グッズ|限定|特典|新品|未開封|希少品|完成品|バンダイ|BANDAI|グッドスマイル(?:カンパニー)?)$/i.test(w));
/** How many separate things the name says: English words in a row are one, a short name next to the full one too. */
const sayings = (q) => { let last = false; const l = telling(q).filter((w) => { const en = /^[\x20-\x7e]+$/.test(w) && !/\d/.test(w), keep = !(en && last); last = en; return keep; }), n = norm(q); return l.length - ALIAS.filter(([a, b]) => n.includes(a[1]) && n.replace(a[1], "").includes(b[1])).length + (/スケール|\d\/\d/.test(q) ? 1 : 0); };
export const storyQuery = (r) => `${r.query} 限定 特典 発売日`;
/** Too little is known to look anything up: a title and a character fit hundreds of goods. */
export const storyless = (r) => !r.query || r.unknown || sayings(r.query) < 3;
/** pages = [{title, text, link, site, date}] -> {facts: [{k, n: page numbers}], pages: those that are about this item, side: "few" | "many" | "both" | "", year, month, cost}. */
export function story(r, pages) {
  const asked = norm(wide(`${r.query} ${r.title || ""}`)), words = telling(r.query), type = r.type, good = (p) => POSTS.test(p.link) || TRUSTED.test(host(p.link)) || OFFICIAL.test(p.site + p.title), facts = [];
  const mine = pages.filter((p) => POSTS.test(p.link) || !RESALE.test(host(p.link))).map((p) => { const t = wide(`${p.title} ${p.text}`); return { ...p, t, fit: textMatch(t, words), first: textMatch(wide(p.title), words) }; })
    .filter((p) => (p.fit >= 0.7 || (good(p) && p.fit >= 0.6 && p.fit * words.length > 2.5)) && (!type || isType(p.t, type))).sort((a, b) => b.fit - a.fit || b.first - a.first);
  // a page about "X Ver." tells of a sister product, unless the name says so too: how that one was limited says nothing here
  const sister = (p) => [...p.t.matchAll(/([^\s\/／「」『』【】()（）・]{2,12}?)\s?ver(?![a-z])/gi)].some((m) => { const v = norm(m[1]); return v.length > 1 && !/^[\d.]+$/.test(v) && !asked.includes(v) && !asked.includes(v.slice(-2)); });
  const add = (k, w, g) => { const f = (p) => g(p) && !sister(p); const n = mine.map((p, i) => (f(p) ? i : -1)).filter((i) => i >= 0); if (n.some((i) => good(mine[i])) || n.length > 1) facts.push({ k, w, n: n.sort((a, b) => good(mine[b]) - good(mine[a])).slice(0, 3) }); };
  // given away with something else: the page names this kind of goods as the present, not a present that comes with it
  if (type && type !== "フィギュア") add("bonus", 1, (p) => { const T = type === "カード" ? "(?:カード)" : type; return new RegExp(`(?:特典|ノベルティ|プレゼント|封入)[^。]{0,24}${T}|${T}[^。]{0,16}(?:プレゼント|が?付いて|が付く|がもらえ|を配布)`).test(p.t) && !new RegExp(`${T}[^。]{0,10}(?:特典|プレゼント)付き`).test(p.t); });
  for (const [k, re, w] of TOLD) if (!(k === "kuji" && !/くじ|賞/.test(r.query + (r.title || ""))) && !(k === "prize" && !/フィギュア|ぬいぐるみ/.test(type || ""))) add(k, w, (p) => re.test(p.t));
  if (/ラストワン/.test(r.query + (r.title || ""))) add("last", 1, (p) => /ラストワン/.test(p.t));
  // one page out of many that speaks of a draw or an order is most often about a sister version or a later rerun: few exist only when at least half of the pages say it was limited in some way
  const sure = mine.filter((p) => !sister(p)), bound = sure.filter((p) => /限定|抽選|受注(?!状況)|特典|来場者|入場者|非売品|プレゼント/.test(p.t)).length;
  if (bound * 2 < sure.length) for (let i = facts.length; i--;) if ((facts[i].w > 0 || facts[i].k === "anniv") && !["bonus", "last"].includes(facts[i].k)) facts.splice(i, 1);
  // the month it came out, from the page that fits best; two years apart on equally good pages means nobody knows, and with the kind of goods unknown only a page naming everything counts (else it may be the game's own date)
  const when = (p) => { const m = p.t.match(/(?:発売日?|開始)[^\d~～]{0,12}((?:20)?\d\d)年\s*(\d{1,2})月|(20\d\d)年\s*(\d{1,2})月[^。~～]{0,14}(?:発売|販売|登場|開始|開催)/); return m && `${String(m[1] || m[3]).padStart(4, "20")}-${String(m[2] || m[4]).padStart(2, "0")}`; };
  const days = mine.filter((p) => mine[0].fit - p.fit < 0.01 && (type || p.fit > 0.99)).map(when).filter(Boolean), day = days[0] && days.every((d) => Math.abs(Number(d.slice(0, 4)) - Number(days[0].slice(0, 4))) < 2) ? days.sort()[0] : "";
  const few = facts.some((f) => f.w > 0), many = facts.some((f) => f.w < 0);
  return { facts, pages: mine.slice(0, 6).map(({ title, link, site, date }) => ({ title, link, site, date })), side: few && many ? "both" : few ? "few" : many ? "many" : "", day };
}
