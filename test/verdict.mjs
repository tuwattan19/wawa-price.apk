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
