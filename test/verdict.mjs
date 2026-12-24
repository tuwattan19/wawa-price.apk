// Price rules, no network: node test/verdict.mjs
import assert from "assert"; import { verdict } from "../web/engine.js";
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
v = verdict([it(500, true), it(600, true), it(700, true), it(10000, true)], kw, []); assert.deepEqual([v.price, v.high, v.rare, v.list[0].price], [600, 700, 10000, 10000]);
console.log("verdict ok");
// site buttons: only listings whose picture is this item; same name with another picture never counts
{ const { sellers } = await import("../web/engine.js"), M = (id, o, x = same) => ({ ...it(o.price, o.sold, o.name, x), url: "https://jp.mercari.com/item/" + id }), L = (link, title, x) => ({ link, title, site: "", price: 0, cur: "", priceText: "", ...x }), t = "ワンピース ルフィ フィギュア";
  const s = sellers([M("m1", { price: 100, sold: true }), M("m2", { price: 900, sold: false }), M("m3", { price: 300, sold: false, name: t + " 3点セット" }), M("m4", { price: 50, sold: false }, {}), M("m5", { price: 60, sold: false, name: "ワンピース ルフィ 缶バッジ" })],
    [L("https://www.suruga-ya.jp/product/detail/1", t, same), L("https://www.suruga-ya.jp/kaitori/kaitori_detail/1", t, same), L("https://auctions.yahoo.co.jp/jp/auction/x1", t), L("https://netmall.hardoff.co.jp/product/1/", "ナルト カード", same), L("https://x.com/a", t, same)], kw, "フィギュア");
  assert.deepEqual(Object.keys(s), ["Mercari", "Suruga-ya"]); assert.deepEqual(s.Mercari.map((i) => i.url.slice(-2)), ["m2", "m3", "m1"]); assert.equal(s["Suruga-ya"].length, 1);
  assert.deepEqual(sellers([M("m3", { price: 300, sold: true, name: t + " 3点セット" })], [], kw, "フィギュア").Mercari[0].set, true); }
console.log("buttons ok");
