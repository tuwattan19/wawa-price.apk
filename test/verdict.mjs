// Price rules, no network: node test/verdict.mjs
import assert from "assert"; import { isLot, isMixed } from "../web/match.js"; import { verdict } from "../web/engine.js";
const it = (price, sold, name = "ワンピース ルフィ フィギュア", x = {}) => ({ src: "mercari", id: String(Math.random()), name, price, sold, pts: 0, cover: 0, area: 0, ...x }), kw = { title: "ワンピース ルフィ フィギュア", words: ["ワンピース", "ルフィ", "フィギュア"] }, same = { pts: 40, cover: 0.8, area: 0.6 };
let v = verdict([it(1200, true), it(1500, true), it(1800, true), it(1, true), it(22000, true), it(100, false), it(900, false)], kw, []);
assert.deepEqual([v.status, v.price, v.low, v.high, v.sale.price, v.saleSure], ["est", 1500, 1200, 1800, 900, false]);
v = verdict([it(1500, true), it(1600, true), it(1700, true), it(50, false)], kw, []); assert.equal(v.sale, null);
v = verdict([it(1200, true, undefined, same), it(400, true, undefined, same), it(150, false, undefined, same), it(9000, true)], kw, []); // a matching picture is never thrown away for its price
assert.deepEqual([v.status, v.price, v.soldN, v.sale.price, v.saleSure], ["real", 400, 2, 150, true]);
v = verdict([800, 700, 4500].map((p) => it(p, true, undefined, same)), kw, []); assert.deepEqual([v.price, v.high], [800, 4500]); // one lucky sale does not set the price
v = verdict([it(500, false), it(700, false)], kw, []); assert.equal(v.sale.price, 500); assert.equal(verdict([], kw, []).status, "none");
v = verdict([it(5000, true, "b*7様 ワンピース ルフィ フィギュア")], kw, []); assert.equal(v.status, "none");
v = verdict([], kw, [900, 1000, 100, 22000].map((price) => ({ title: "x", link: "https://a.jp/", site: "駿河屋", price, cur: "￥", priceText: "" }))); assert.deepEqual([v.status, v.low, v.high], ["est", 900, 1000]);
v = verdict([it(500, true), it(600, true), it(700, true), it(10000, true)], kw, []); assert.deepEqual([v.price, v.high, v.rare.price], [600, 700, 10000]); assert.equal(v.list.filter((i) => i.used).length, 3); // the listings behind an estimate can be shown
v = verdict([1399, 3666, 6999].map((p) => it(p, true)).concat(it(350, false, undefined, same), it(450, false, undefined, same)), kw, []); // the same picture on offer beats similar titles (user's badge, 25 Dec 2026)
assert.deepEqual([v.status, v.price, v.saleN.mercari], ["sale", 350, 2]);
v = verdict([it(35500, true, undefined, same), it(1055, false, undefined, same), it(1400, false, undefined, same)], kw, []); assert.deepEqual([v.status, v.price], ["sale", 1055]); // "x80" in the photo only
v = verdict([it(1188, true, undefined, same), it(1055, false), it(1414, false)], kw, []); assert.deepEqual([v.status, v.sale.price, v.saleSure, v.saleN], ["real", 1055, false, { mercari: 0, yahoo: 0, rakuma: 0, look: 0, name: 2 }]);
{ const k = { title: "figma ニーア 2B", words: ["ニーア", "2B"] }, n = (p, t) => it(p, true, t), m = ["figma ニーア 2B", "一番くじ ニーア 2B フィギュア", "ニーア 2B 1/4 フィギュア"].map((title) => ({ title, link: "", site: "", price: 0, cur: "", priceText: "" }));
  v = verdict([n(9000, "figma ニーア 2B"), n(10000, "figma ニーア 2B 可動"), n(11000, "figma ニーア 2B 美品"), n(3000, "一番くじ ニーア 2B"), n(3300, "一番くじ ニーア 2B A賞"), n(39000, "ニーア 2B 1/4"), n(38000, "FREEing ニーア 2B")], k, m);
  assert.deepEqual([v.price, v.low, v.high, v.lines.map((l) => [l.line, l.price]), v.choose], [10000, 9000, 11000, [["figma", 10000], ["一番くじ", 3000], ["1/4", 38000]], undefined]); }
for (const [t, w] of [["缶バッジ 80個", 1], ["缶バッジ ×80", 1], ["フィギュア 全1種", 0], ["全6種 コンプ", 1], ["1点のみ", 0], ["グッズ キャラ分け", 1]]) assert.equal(isLot(t), !!w, t); assert(isMixed("アクリルスタンド 缶バッジ") && !isMixed("CD特典 缶バッジ"));
console.log("verdict ok");
// site buttons: only listings whose picture is this item; same name with another picture never counts
{ const { sellers } = await import("../web/engine.js"), M = (id, o, x = same) => ({ ...it(o.price, o.sold, o.name, x), url: "https://jp.mercari.com/item/" + id }), L = (link, title, x) => ({ link, title, site: "", price: 0, cur: "", priceText: "", ...x }), t = "ワンピース ルフィ フィギュア";
  const s = sellers([M("m1", { price: 100, sold: true }), M("m2", { price: 900, sold: false }), M("m3", { price: 300, sold: false, name: t + " 3点セット" }), M("m4", { price: 50, sold: false }, {}), M("m5", { price: 60, sold: false, name: "ワンピース ルフィ 缶バッジ" })],
    [L("https://www.suruga-ya.jp/product/detail/1", t, same), L("https://www.suruga-ya.jp/kaitori/kaitori_detail/1", t, same), L("https://auctions.yahoo.co.jp/jp/auction/x1", t), L("https://netmall.hardoff.co.jp/product/1/", "ナルト カード", same), L("https://x.com/a", t, same)], kw, "フィギュア");
  assert.deepEqual(Object.keys(s), ["Mercari", "Suruga-ya"]); assert.deepEqual(s.Mercari.map((i) => i.url.slice(-2)), ["m2", "m3", "m1"]); assert.equal(s["Suruga-ya"].length, 1);
  assert.deepEqual(sellers([M("m3", { price: 300, sold: true, name: t + " 3点セット" })], [], kw, "フィギュア").Mercari[0].set, true); }
console.log("buttons ok");

// reasons and background lines (user, 25 Dec 2026): nothing is said without listings that say it
{ const { about } = await import("../web/engine.js"), L = { lens: 0, thumb: "" };
  v = verdict([it(25000, true, "鬼滅の刃 アクリルスタンド", { lens: 1 })], { title: "x", words: ["アクリルスタンド"] }, []); assert.deepEqual([v.status, v.unknown, v.price], ["none", true, null]); // only the kind of goods is known: no price
  v = verdict([it(15500, true, "ワンピース ルフィ フィギュア 東京センター限定", L), it(2100, false, undefined, { lens: 5 })], kw, []); assert.deepEqual([v.price, v.why, v.about, v.saleFrom], [15500, "look", ["shop"], "name"]);
  v = verdict([it(3800, true, undefined, { lens: 17 }), ...[5000, 5500, 6000, 7000, 8000].map((p) => it(p, true))], kw, []); assert.deepEqual([v.price, v.why], [5500, "name"]); // one far-down match does not beat the group
  assert.deepEqual(about(["一番くじ A賞", "一番くじ ルフィ", "ルフィ"]), ["kuji"]); assert.deepEqual(about(["限定 ルフィ", "ルフィ", "ルフィ 2"]), []); }
console.log("reasons ok");

// the owner's rule for dear / look yourself / cheap (25 Dec 2026)
{ const { judge, pieces } = await import("../web/engine.js"), S = (p, x = same) => it(p, true, undefined, x), O = (p, x = same) => it(p, false, undefined, x), j = (l) => { const r = verdict(l, kw, []), a = judge(r, 2000); return [a.k, a.by, a.maybe, r.price]; };
  assert.deepEqual(j([S(5000), S(6000), O(7000)]), ["high", "", true, 5000]); assert.deepEqual(j([S(5000), S(6000)]), ["high", "", true, 5000]); // dear every time, dear or gone now
  assert.deepEqual(j([S(300), S(400), ...Array(30).fill(0).map(() => O(300))]).slice(0, 2), ["low", ""]); // many copies do not make it dear
  assert.deepEqual(j([O(10000)]), ["up", "offer", true, 10000]); assert.deepEqual(j([S(15500)]), ["up", "once", true, 15500]); // one asking price, one sale
  assert.deepEqual(j([S(5000), S(6000), O(1000)]).slice(0, 3), ["check", "cheaper", true]); assert.deepEqual(j([S(900), S(5000)]).slice(0, 3), ["check", "mixed", true]);
  { const M = [S(1500), S(1600), S(3000)]; assert.deepEqual(j([...M, O(1300), O(1350), O(6000)]).slice(0, 2), ["low", "now"]); assert.equal(j([...M, O(1300), O(6000)])[0], "check"); assert.equal(j([...M, O(1300), O(1350), O(6000), O(7000)])[0], "check"); } // two cheap copies on sale outweigh one dear one
  { const r = verdict([S(30000), O(3000), O(3200)], kw, []); assert.deepEqual([r.status, r.price, r.past.price], ["sale", 3000, 30000]); } // what several people ask now beats one odd sale, which is still mentioned
  assert.deepEqual(j([it(500, true), it(600, true), it(700, true)]).slice(0, 2), ["down", "name"]); // a name alone never makes it cheap for sure
  { const set = it(9000, true, "ワンピース ルフィ フィギュア 5点セット", same), r = verdict([S(800), set], kw, []); assert.deepEqual([r.price, r.parcel, judge(r, 2000).by, r.list.filter((i) => i.lot).map((i) => i.pcs)], [800, 9000, "parcel", [5]]); } // a parcel is shown apart, never in the price
  assert.deepEqual([pieces("缶バッジ 3点セット"), pieces("全12種 コンプ"), pieces("1点のみ"), pieces("3点目")], [3, 12, 0, 0]);
  { const r = verdict([S(4000, { ...same, hue: true })], kw, []); assert.deepEqual([r.status, r.why, judge(r, 2000).k, r.list[0].recolor], ["est", "recolor", "up", true]); } } // the same drawing in another colour
console.log("dear or cheap ok");
// barcodes: a drawn one is read at any turn, a wrong check digit never; a barcode shared by a whole series proves nothing
{ const { barcodes, eanOk } = await import("../web/feat.js"), { barcodeHits } = await import("../web/engine.js"), L = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"], P = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const draw = (code, turn) => { let r = "111"; [...code].slice(1, 7).forEach((d, i) => (r += P[code[0]][i] === "G" ? [...L[d]].reverse().join("") : L[d])); r += "11111"; [...code].slice(7).forEach((d) => (r += L[d])); r += "111"; let b = ""; [...r].forEach((n, i) => (b += (i % 2 ? "0" : "1").repeat(+n)));
    const W = 500, H = 400, g = new Uint8Array(W * H).fill(230), c = Math.cos(turn), s = Math.sin(turn); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const u = (x - W / 2) * c + (y - H / 2) * s + 142.5, v = -(x - W / 2) * s + (y - H / 2) * c; if (Math.abs(v) < 60 && b[Math.floor(u / 3)] === "1" && u >= 0) g[y * W + x] = 25; } return barcodes(g, W, H).map((x) => x.code); };
  for (const t of [0, 0.3, 1.57, 2.6, 3.14, 4.4]) assert.deepEqual(draw("4545784061466", t), ["4545784061466"], "turn " + t); assert.deepEqual(draw("4545784061467", 0), []); assert(eanOk("4580590127913"));
  const N = "figma メティス ペルソナ3", M = (name) => ({ ...it(6000, true, name), url: "https://jp.mercari.com/item/m1", thumb: "" }); assert.equal(barcodeHits([M(N), M(N + " 未開封")]).own.length, 2); assert.equal(barcodeHits([]), null); assert.equal(barcodeHits([M("一番くじ ルフィ A賞 フィギュア"), M("一番くじ ゾロ B賞 フィギュア")]), null); console.log("barcode ok"); }
// not proven, but pointing one way: "up" / "down", never "high" / "low"; what people ask now has to agree, and a silent site settles nothing
{ const { judge } = await import("../web/engine.js"), k = { title: "", words: ["ワンピース", "ルフィ", "限定"] }, N = "ワンピース ルフィ 限定 フィギュア", J = (sold, sale, errs = []) => judge({ ...verdict([...sold.map((p) => it(p, true, N)), ...sale.map((p) => it(p, false, N))], k, []), errs }, 2000).k;
  assert.equal(J([5000, 5500, 6000], [7000]), "up"); assert.equal(J([5000, 5500], []), "up"); assert.equal(J([2400, 2500, 2600], [900, 1000, 7000]), "check"); assert.equal(J([1500, 1600, 6000], []), "check"); assert.equal(J([500, 550, 600, 610], [400]), "down"); assert.equal(J([500, 550], [400]), "down"); assert.equal(J([900, 1000, 1000, 1100], [2500, 2600]), "check");
  for (const l of [[[5000, 5500, 6000], [7000]], [[500, 550, 600], [400]]]) assert.equal(J(...l, [{ site: "Yahoo Japan" }]), "check"); console.log("leaning ok"); }
// the note that says where the answer comes from
{ const { seen } = await import("../web/engine.js"), r = verdict([it(5000, true, undefined, same), it(900, false, undefined, same), it(700, false)], kw, []), n = seen({ ...r, errs: [{ site: "Yahoo Japan" }] }, 2000); assert.deepEqual([n.exact, n.n, n.dear, n.sites[0].sold, n.sites[0].sale, n.sites[1].down], [true, 2, 1, 1, 1, true]);
  const m = seen(verdict([it(500, true), it(600, true)], kw, []), 2000); assert.deepEqual([m.exact, m.n, m.sites[0].n, m.sites[1].n], [false, 2, 2, 0]); assert.equal(seen({ status: "none" }, 2000).n, 0); console.log("note ok"); }
// pictures to compare by eye: both price levels, never when the very item was found
{ const { rivals } = await import("../web/engine.js"), T = (p, n, x) => it(p, true, "ワンピース ルフィ フィギュア " + n, { thumb: "t", ...x }), l = [1, 2, 3, 4].map((n) => T(1500, n)).concat([1, 2, 3, 4].map((n) => T(2600, "d" + n)));
  const p = rivals(verdict(l, kw, []), 2000).map((i) => i.price); assert.deepEqual(p, [2600, 2600, 2600, 1500, 1500, 1500]); assert.equal(rivals(verdict([...l, T(900, "x", same)], kw, []), 2000).length, 0); console.log("compare ok"); }
// build 18: a flat thing Lens calls alike but whose picture check failed is another drawing, a figure is not; a book sold with its bonus is a set
{ const C = { title: "ワンピース ルフィ 限定 アクリルスタンド", words: ["ワンピース", "ルフィ", "限定", "アクリルスタンド"] }, L = (p, sold, pts, name = C.title) => it(p, sold, name, { lens: 1, pts, cover: 0.3 }), r = verdict([L(1300, true, 3), L(9000, true, 9)], C, []);
  assert.deepEqual([r.list.find((i) => i.price === 1300).alike, r.list.find((i) => i.price === 9000).look], [true, true]);
  assert.equal(verdict([it(3000, true, undefined, { lens: 1, pts: 2 })], kw, []).list[0].look, true);
  const K = { title: "ワンピース ルフィ カード", words: ["ワンピース", "ルフィ"] }, s = verdict([it(500, true, K.title, same), it(22000, true, "ワンピース ルフィ DVD 全巻 特典ポストカード付き", same)], K, []); assert.deepEqual([s.price, s.list.find((i) => i.price === 22000).lot], [500, true]); console.log("alike ok"); }
// "worth a look whatever the price": the owner's scarce cases (26 Dec 2026), the four signs, and striking a listing out
{ const { special, signals, clash, without } = await import("../web/engine.js"), S = (p, sold = true) => it(p, sold, undefined, same), V = (l) => ({ ...verdict(l, kw, []), query: kw.words.join(" ") }), k = (l, t) => special(V(l), 2000, t).map((x) => x.k);
  assert.deepEqual(k([S(300)]), ["only"]); assert.deepEqual(k([S(9000)]), ["only"]); assert.deepEqual(k([S(300), S(400)]), ["gone"]); assert.deepEqual(k([S(300), S(9000)]), ["gone", "split"]); assert.deepEqual(k([S(300), S(9000, false)]), ["split"]);
  assert.deepEqual(k([S(300), S(400), S(300, false)]), []); assert.deepEqual(k([S(300), S(400), S(300, false)], { side: "few" }), ["story"]); assert.deepEqual(k([S(5000), S(6000), S(6000, false)], { side: "few" }), []); assert.deepEqual(special({ status: "none" }, 2000), []); assert.equal(special({ status: "none", query: "a b" }, 2000)[0].k, "never"); assert.deepEqual(special({ status: "none", query: "a b", errs: [{ site: "Mercari" }] }, 2000), []);
  const g = signals(V([S(5000), S(6000), ...[1, 2, 3, 4, 5].map(() => S(900, false))]), 2000, { side: "few" }); assert.deepEqual([g.map((x) => x.to), clash(g)], [[-1, 1, -1, 1], true]); assert.deepEqual(signals(V([S(5000), S(6000)]), 2000).map((x) => x.to), [1, 1, 0, 0]);
  const items = [S(300), S(9000), S(350)].map((i, n) => ({ ...i, url: "u" + n })), r = { ...verdict(items, kw, []), base: { items, kw, matches: [], shops: [{ url: "u1" }] }, errs: [], via: "lens" }; const w = without(r, ["u1"]); assert.deepEqual([w.high, w.shops.length, w.list.length, without(w, []).high], [350, 0, 2, 9000]); console.log("special ok"); }
// the story: from makers and news only, never from a second-hand shop, and only pages about this very item
{ const { story, storyless, storyQuery } = await import("../web/engine.js"), r = { query: "呪術廻戦 五条悟 牛角 缶バッジ", title: "", type: "缶バッジ" }, P = (link, text, title = "呪術廻戦×牛角 コラボ") => ({ title, text, link, site: "", date: "" });
  const say = "五条悟の缶バッジを数量限定でプレゼント。2025年3月1日より開始", a = story(r, [P("https://natalie.mu/1", say)]); assert.equal(a.side, "few"); assert(a.facts.some((f) => f.k === "number") && a.facts.every((f) => f.n[0] === 0));
  assert.deepEqual([story(r, [P("https://jp.mercari.com/item/m1", say), P("https://item.rakuten.co.jp/x", say)]).pages.length, story(r, [P("https://someblog.example/1", say)]).facts.length], [0, 0]); // one unknown page alone proves nothing
  assert.equal(story(r, [P("https://natalie.mu/2", "東京リベンジャーズの缶バッジ 数量限定", "東京リベンジャーズ")]).pages.length, 0);
  // a draw for "X Ver." is about a sister product, and one page out of many that speaks of an order is not proof
  { const f = { query: "S.H.Figuarts タジャドル 仮面ライダーオーズ", type: "フィギュア" }, T = "S.H.Figuarts 仮面ライダーオーズ タジャドル", ok = [P("https://tamashiiweb.com/1", "発売日: 2020年8月8日", T), P("https://hobby.dengeki.com/2", "予約受付中", T)];
    assert.equal(story(f, [...ok, P("https://p-bandai.jp/3", "抽選販売（最終回Ver.）", T)]).side, ""); assert.equal(story(f, [...ok, P("https://p-bandai.jp/4", "受注生産", T)]).side, ""); assert.equal(story(f, [P("https://p-bandai.jp/5", "抽選販売", T)]).side, "few"); assert.equal(story(f, ok).day, "2020-08"); }
  assert.deepEqual([storyless({ query: "銀魂 坂田銀時 缶バッジ" }), storyless(r), storyless({ query: "" })], [true, false, true]); assert(storyQuery(r).startsWith(r.query)); console.log("story ok"); }
// Rakuma's page: price, name, sold ribbon; a page without items is simply empty
{ const { rList } = await import("../web/sources.js"), P = (id, sold) => `<div class="item-box"><a href="https://item.fril.jp/${id}" data-rat-item_name="A &amp; B" data-rat-price="700"><img data-original="https://img.fril.jp/img/1/m/2.jpg?3">${sold ? '<div class="item-box__soldout_ribbon">SOLD OUT</div>' : ""}</a></div>`;
  assert.deepEqual(rList(P("ab1", true) + P("cd2", false)).map((i) => [i.id, i.name, i.price, i.sold, !!i.thumb]), [["ab1", "A & B", 700, true, true], ["cd2", "A & B", 700, false, true]]); assert.deepEqual(rList("<html></html>"), []); console.log("rakuma ok"); }
// a long name that never says the kind of goods: titles carrying all of it count, not only the few dear ones that also name the kind
{ const { judge } = await import("../web/engine.js"), w = ["HUNTER×HUNTER", "冨樫義博展", "名場面ジオラマコレクション", "キルア"], T = "HUNTER×HUNTER 冨樫義博展 名場面ジオラマコレクション キルア", i = (price, name, n) => ({ src: "mercari", id: "z" + n, name, price, sold: true, at: 0, thumb: "", url: "z" + n, pts: -1, cover: 0, w: 1 });
  const r = verdict([i(2600, "アクリルスタンド " + T, 1), i(2400, T + " アクリル", 2), i(1000, T, 3), i(1200, T, 4), i(1100, T, 5)], { words: w, query: T, title: T, kinds: null, line: null }, [{ title: T + " アクリル", link: "https://a.example/1" }]); assert.equal(r.price, 1200); assert.equal(judge(r, 2000).k !== "up", true); console.log("long name ok"); }
// the launch-price link: figures and kits only, the very item's page when the picture was found there, else a short search
{ const { hobbySearch } = await import("../web/match.js"), R = (type, title, query, lens = []) => hobbySearch({ type, title, query, lens }), P = { link: "https://www.1999.co.jp/10344427", same: true, price: 5610, cur: "￥" }, key = (h) => new URL(h.url).searchParams.get("searchkey");
  assert.equal(R("アクリル", "x", "ルフィ アクリルスタンド", [P]), null); assert.equal(R("フィギュア", "x", "", [P]), null); assert.deepEqual(R("フィギュア", "x", "ルフィ", [P]), { url: P.link, price: 5610, own: true });
  const h = R("フィギュア", "figma 649 A2", "figma 649 A2 NieR フィギュア", [{ ...P, same: false }]); assert.equal(key(h), "figma A2 NieR"); assert.ok(R(null, "HG 1/144 ガンダム", "HG ガンダム") && R(null, "x", "未組立 ワタル")); assert.equal(R(null, "トランプ", "ジョジョ トランプ"), null); assert.equal(R("缶バッジ", "x", "HG 1/144 缶バッジ", [P]), null);
  assert.ok(R(null, "SS-108", "SS-108 チーター", [{ link: P.link, title: "SS-108 チーター 完成品｜ホビーサーチ" }])); assert.equal(key(R("フィギュア", "x", "らきすた 泉こなた チョココロネ グッドスマイル", [{ link: P.link, title: "らきすた 泉こなた フィギュア｜ホビーサーチ" }])), "らきすた 泉こなた"); assert.equal(key(R("フィギュア", "x", "NieR Automata Ver.1.1a A賞 A2")), "NieR Automata A2"); assert.equal(key(R("フィギュア", "x", "セカンド 10.スタープラチナ・セカンド ジョジョの奇妙な冒険 超像可動")), "スタープラチナ・セカンド ジョジョの奇妙な冒険 超像可動"); console.log("hobby search ok"); }
