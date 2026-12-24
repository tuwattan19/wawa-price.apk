// Turns Google Lens matches into a Mercari keyword, and keeps only the Mercari listings that are the same thing.
const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
const SPLIT = /[\s\u3000「」『』【】()（）\[\]［］〔〕,、。/／|｜&＆!！?？:：;；~～〜<>＜＞"'“”«»★☆◆◇●○■□♪※＊*+＋=＝]+/;
const SITES = /メルカリ|mercari|yahoo|ヤフオク|フリマ|ラクマ|rakuma|駿河屋|suruga|楽天|amazon|ebay|まんだらけ|らしんばん|ブックオフ|オフモール|ハードオフ|オークフリー|アニメイト|通販|公式|オンライン|ショップ|ストア|store|shop/i;
const NOISE = /^(新品|中古|未使用|未使用品|未開封|未開封品|新品未開封|新品未開封品|美品|極美品|良品|訳あり|ジャンク|送料無料|送料込み?|匿名配送|即購入可?|即決|値下げ|レア|希少|激レア|正規品|国内正規品|限定|非売品|公式|通販|買取|販売|予約|特典付?|まとめ売り|おまとめ|お得|グッズ|アニメ|japan|jp|the|of|and|on|x|vol|no|\d{1,3}|.*様|.*専用)$/i;
/** "A lot of things at once" words: such listings cost more than one piece and would inflate the highest sold price. */
const LOT = /まとめ|セット|コンプ|フルセット|全\s*\d+\s*種|\d+\s*(点|個|枚|体|種|冊|箱)|大量|\bbox\b|ボックス|カートン|\bset\b|\blot\b/i;
const HARD = /専用|確認用|相談|リクエスト|買取|募集|求/;

export const norm = (s) => (s || "").normalize("NFKC").toLowerCase().replace(/[\s・･\-‐–—_.,、。'"“”!?:;~〜～/|()\[\]「」『』【】<>&]+/g, "");
export const cleanTitle = (t) => (t || "").replace(/<[^>]*>/g, " ").replace(/【(買取|アダルト|中古|新品|送料無料|特典付)】/g, " ").replace(/(\.\.\.|…)/g, " ")
  .split(/\s*[|｜]\s*|\s+[-–—]\s*|^駿河屋\s*-/).filter((p) => p.trim() && !(SITES.test(p) && p.trim().length < 22)).join(" ").replace(/\s+/g, " ").trim();
const tokens = (t) => cleanTitle(t).split(SPLIT).map((x) => x.replace(/^[-・.]+|[-・.]+$/g, "")).filter((x) => x.length > 1 && !NOISE.test(x) && !SITES.test(x));

export const isMercari = (m) => /mercari/i.test(m.link || "") || /メルカリ|mercari/i.test(m.source || "");
const SHOPLIKE = /mercari|メルカリ|フリマ|yahoo|ヤフオク|ラクマ|駿河屋|suruga|らしんばん|まんだらけ|mandarake|ハードオフ|オークフリー|ブックオフ|とらのあな|メロンブックス|k-books|アニメイト/i;

/** -> { title, words:[strongest agreement first] , query } or null when the matches say nothing usable. */
export function keyword(matches, max = 5) {
  const top = matches.slice(0, 20).map((m, i) => ({ m, i, t: cleanTitle(m.title), n: norm(cleanTitle(m.title)), w: (1 / (1 + i * 0.12)) * (SHOPLIKE.test((m.source || "") + (m.link || "")) ? 1.6 : 1) })).filter((x) => x.t);
  if (!top.length) return null;
  const score = (tok) => { const n = norm(tok); return n.length < 2 ? 0 : top.reduce((s, x) => s + (x.n.includes(n) ? x.w : 0), 0); };
  const hits = (tok) => { const n = norm(tok); return top.filter((x) => x.n.includes(n)).length; };
  // the title whose words the other titles agree with most is the best description of the item
  let best = null;
  for (const x of top) {
    if (!JP.test(x.t) && top.some((y) => JP.test(y.t))) continue;
    const ts = [...new Set(tokens(x.m.title))]; if (!ts.length) continue;
    const s = ts.map(score).sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0) * (LOT.test(x.t) ? 0.75 : 1) + x.w;
    if (!best || s > best.s) best = { s, x, ts };
  }
  if (!best) return null;
  let ts = best.ts.map((t, pos) => ({ t, pos, s: score(t), h: hits(t) })).filter((a) => !LOT.test(a.t));
  if (!ts.length) return null;
  const agreed = ts.filter((a) => a.h >= 2); if (agreed.length) ts = agreed;
  ts.sort((a, b) => b.s - a.s);
  const picked = [];
  for (const a of ts) if (!picked.some((p) => norm(p.t).includes(norm(a.t)) || norm(a.t).includes(norm(p.t)))) { picked.push(a); if (picked.length >= max) break; }
  return { title: best.x.t, words: picked.map((p) => p.t), query: [...picked].sort((a, b) => a.pos - b.pos).map((p) => p.t).join(" ") };
}

export const isLot = (t) => LOT.test(t || ""), isDeal = (t) => HARD.test(t || "") || /^[^\s]{1,12}\*[^\s]{0,4}様/.test(t || "") && /リクエスト/.test(t);
export const median = (a) => { const s = a.map((x) => x.price).sort((x, y) => x - y); return s.length ? s[(s.length - 1) >> 1] : null; };
/** Share (0..1) of the words that a listing title carries. */
export const textMatch = (name, words) => { if (!words.length) return 0; const n = norm(name); return words.filter((w) => n.includes(norm(w))).length / words.length; };

const TYPES = [["色紙", /色紙|shikishi/i], ["タペストリー", /タペストリ|tapestry/i], ["缶バッジ", /缶バッ[ジチ]|バッジ|badge/i], ["コースター", /コースター|coaster/i], ["アクリル", /アクリル|アクスタ|アクキー/], ["ポストカード", /ポストカード|postcard|絵葉書/i], ["ブロマイド", /ブロマイド|生写真/],
  ["クリアファイル", /クリアファイル|clear file/i], ["ぬいぐるみ", /ぬいぐるみ|plush|寝そべり/i], ["フィギュア", /フィギュア|figure|figuarts|ねんどろいど|figma|プライズ|ソフビ|可動/i], ["同人誌", /同人誌|コミケ|C\d{2,3}\b/], ["キーホルダー", /キーホルダー|ストラップ|チャーム/], ["タオル", /タオル/], ["抱き枕", /抱き枕/], ["カード", /カード|トレカ/], ["CD", /\bCD\b|DVD|Blu-?ray/i], ["Tシャツ", /Tシャツ|パーカー/]];
export const typeOf = (t) => TYPES.find(([, re]) => re.test(t || ""))?.[0] || null;
/** Kind of goods most titles agree on, or null when they do not. */
export function itemType(titles) { const n = {}; titles.forEach((t, i) => { const k = typeOf(t); if (k) n[k] = (n[k] || 0) + 1 / (1 + i * 0.05); }); const s = Object.entries(n).sort((a, b) => b[1] - a[1]); return s[0] && s[0][1] >= 1.5 ? s[0][0] : null; }
