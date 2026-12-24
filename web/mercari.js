// Mercari JP internal search API with DPoP (ES256) — same mechanism the jp.mercari.com web app uses.
// Works in browsers (WebCrypto) and Node 20+.
const subtle = globalThis.crypto.subtle;
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uStr = (s) => b64u(new TextEncoder().encode(s));

let keyPair, jwk, deviceUuid;
async function initKey() {
  if (keyPair) return;
  keyPair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const pub = await subtle.exportKey("jwk", keyPair.publicKey);
  jwk = { crv: pub.crv, kty: pub.kty, x: pub.x, y: pub.y };
  deviceUuid = crypto.randomUUID();
}

export async function dpop(url, method) {
  await initKey();
  const header = { typ: "dpop+jwt", alg: "ES256", jwk };
  const payload = { iat: Math.floor(Date.now() / 1000), jti: crypto.randomUUID(), htu: url, htm: method, uuid: deviceUuid };
  const signingInput = `${b64uStr(JSON.stringify(header))}.${b64uStr(JSON.stringify(payload))}`;
  const sig = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, new TextEncoder().encode(signingInput));
  return `${signingInput}.${b64u(sig)}`; // WebCrypto gives raw r||s, which is what JWS ES256 wants
}

export async function mercariPost(url, body) {
  const headers = { "Content-Type": "application/json", "X-Platform": "web", "x-country-code": "JP", "accept-language": "ja", DPoP: await dpop(url, "POST") };
  const r = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`Mercari ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

const cond = (keyword, status, sort, order) => ({
  keyword, excludeKeyword: "", sort, order, status, sizeId: [], categoryId: [], brandId: [], sellerId: [], priceMin: 0, priceMax: 0,
  itemConditionId: [], shippingPayerId: [], shippingFromArea: [], shippingMethod: [], colorId: [], hasCoupon: false, attributes: [], itemTypes: [], skuIds: [], shopIds: [], excludeShippingMethodIds: [],
});

/** status: "sold" | "on_sale". Returns {items:[{id,name,price,status,url}], total} */
export async function search(keyword, status, { sort = "SORT_SCORE", order = "ORDER_DESC", pageSize = 60 } = {}) {
  const st = status === "sold" ? ["STATUS_SOLD_OUT", "STATUS_TRADING"] : ["STATUS_ON_SALE"];
  const body = {
    userId: "", config: { responseToggles: ["QUERY_SUGGESTION_WEB_1"] }, pageSize, pageToken: "",
    searchSessionId: crypto.randomUUID().replace(/-/g, ""), source: "BaseSerp", indexRouting: "INDEX_ROUTING_UNSPECIFIED", thumbnailTypes: [],
    searchCondition: cond(keyword, st, sort, order),
    serviceFrom: "suruga", withItemBrand: true, withItemSize: false, withItemPromotions: true, withItemSizes: true, withShopname: false,
    useDynamicAttribute: true, withSuggestedItems: true, withOfferPricePromotion: true, withProductSuggest: true, withParentProducts: false,
    withProductArticles: true, withSearchConditionId: false, withAuction: true,
  };
  const j = await mercariPost("https://api.mercari.jp/v2/entities:search", body);
  const items = (j.items || []).filter((i) => !i.isNoPrice).map((i) => ({
    id: i.id, name: i.name, price: Number(i.price), status: i.status, thumb: (i.thumbnails || [])[0],
    url: `https://jp.mercari.com/${i.itemType === "ITEM_TYPE_BEYOND" ? "shops/product" : "item"}/${i.id}`,
  }));
  return { items, total: Number(j.meta?.numFound ?? items.length) };
}

/** Per-item price summary: highest sold (recent 60), cheapest on sale or null. */
export async function prices(keyword) {
  const sold = await search(keyword, "sold", { sort: "SORT_CREATED_TIME" });
  const sale = await search(keyword, "on_sale", { sort: "SORT_PRICE", order: "ORDER_ASC", pageSize: 30 });
  const soldMax = sold.items.reduce((a, b) => (!a || b.price > a.price ? b : a), null);
  return { nSold: sold.items.length, soldMax, cheapest: sale.items[0] || null, onSaleCount: sale.total };
}

/** Mercari's own image search: look-alike listings. blob = JPEG crop. Returns items like search(). */
export async function imageSearch(blob, status = "all") {
  const b64 = btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
  const st = status === "sold" ? ["STATUS_SOLD_OUT", "STATUS_TRADING"] : status === "on_sale" ? ["STATUS_ON_SALE"] : [];
  const body = {
    searchSessionId: crypto.randomUUID().replace(/-/g, ""), pageSize: 30, pageToken: "",
    config: { responseToggles: ["WITH_FILTERING", "WITH_CATEGORY_FACETS_SUGGEST"] },
    imageSearchCondition: { photoBinary: b64, searchCondition: cond("", st, "SORT_SIMILARITY", "ORDER_DESC") },
  };
  const j = await mercariPost("https://api.mercari.jp/v2/entities:imageSearch", body);
  return (j.items || []).map((i) => ({ id: i.id, name: i.name, price: Number(i.price), status: i.status, url: `https://jp.mercari.com/${i.itemType === "ITEM_TYPE_BEYOND" ? "shops/product" : "item"}/${i.id}` }));
}
