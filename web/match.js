// Turns Google Lens matches into a Mercari keyword, and keeps only the Mercari listings that are the same thing.
const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
const SPLIT = /[\s\u3000「」『』【】()（）\[\]［］〔〕,、。/／|｜&＆!！?？:：;；~～〜<>＜＞"'“”«»★☆◆◇●○■□♪※＊*+＋=＝]+/;
const SITES = /メルカリ|mercari|yahoo|ヤフオク|フリマ|ラクマ|rakuma|駿河屋|suruga|楽天|amazon|ebay|まんだらけ|らしんばん|ブックオフ|オフモール|ハードオフ|オークフリー|アニメイト|通販|公式|オンライン|ショップ|ストア|store|shop/i;
const NOISE = /^(新品|中古|未使用|未使用品|未開封|未開封品|新品未開封|新品未開封品|美品|極美品|良品|訳あり|ジャンク|送料無料|送料込み?|匿名配送|即購入可?|即決|値下げ|レア|希少|激レア|正規品|国内正規品|限定|非売品|公式|通販|買取|販売|予約|特典付?|まとめ売り|おまとめ|お得|グッズ|アニメ|japan|jp|the|of|and|on|x|vol|no|\d{1,3}|.*様|.*専用)$/i;
/** "A lot of things at once" words: such listings cost more than one piece and would inflate the highest sold price. */
const LOT = /まとめ|セット|コンプ|全\s*([2-9]|\d{2,})\s*種|(^|[^\d.])([2-9]|\d{2,})\s*(点|個|枚|体|種|冊|箱)|[×✕]\s*([2-9]|\d{2,})|大量|詰め?合わ?せ|キャラ分け|福袋|\bbox\b|ボックス|カートン|\bset\b|\blot\b/i;
const HARD = /専用|確認用|相談|リクエスト|買取|募集|求/;

export const norm = (s) => (s || "").normalize("NFKC").toLowerCase().replace(/[\s☆★♡♥♪・･\-‐–—_.,、。'"“”!?:;~〜～/|()\[\]「」『』【】<>&]+/g, "");
export const cleanTitle = (t) => (t || "").replace(/<[^>]*>/g, " ").replace(/^(amazon(\.co\.jp)?|yahoo!?オークション)\s*[:：-]\s*/i, "").replace(/【(買取|アダルト|中古|新品|送料無料|特典付)】/g, " ").replace(/[\u2b50\u2728\u203c\u2757\ufe0f\u{1f300}-\u{1faff}]/gu, " ").replace(/(\.\.\.|…)/g, " ").replace(/(?<=[\u3040-\u30ff])[☆★♡♥](?=[\u3040-\u30ff])/g, "")
  .replace(/(ねんどろいど)\s+(ぷち|プチ)/g, "$1$2").split(/\s*[|｜]\s*|\s+[-–—]\s*|^駿河屋\s*-/).filter((p) => p.trim() && !(SITES.test(p) && p.trim().length < 22)).join(" ").replace(/\s+/g, " ").trim();
const tokens = (t) => cleanTitle(t).replace(/(?<=[\u3040-\u30ff\u4e00-\u9fff])(?=\d+th|[A-Za-z]{5,})/g, " ").split(SPLIT).map((x) => x.replace(/^[-・.]+|[-・.]+$/g, "")).filter((x) => x.length > 1 && !NOISE.test(x) && !SITES.test(x));

export const isMercari = (m) => /mercari/i.test(m.link || "") || /メルカリ|mercari/i.test(m.source || "");
const SHOPLIKE = /mercari|メルカリ|フリマ|yahoo|ヤフオク|ラクマ|駿河屋|suruga|らしんばん|まんだらけ|mandarake|ハードオフ|オークフリー|ブックオフ|とらのあな|メロンブックス|k-books|アニメイト/i;

/** -> { title, words:[strongest agreement first] , query } or null when the matches say nothing usable. */
export function keyword(matches, max = 5) {
  const k = agreed(matches, max); if (!k) return k;
  // the closest pictures come first. When not one of the first four carries a word of the name the longer list agreed on, and two of them share a product name of their own, that name is the item (a small trading figure, among robots that look like it)
  const first = matches.slice(0, 4).map((m) => norm(cleanTitle(m.title))).filter((n) => JP.test(n)); if (first.some((n) => k.words.some((w) => n.includes(norm(w))))) return k;
  const head = [...new Set(matches.slice(0, 4).flatMap((m) => tokens(m.title)))].map(norm).filter((n) => n.length > 5 && !PLAIN.test(n) && first.filter((x) => x.includes(n)).length > 1);
  return (head.length && agreed(matches.filter((m, i) => i < 4 || head.some((h) => norm(cleanTitle(m.title)).includes(h))), max)) || k;
}
function agreed(matches, max) {
  const top = matches.slice(0, 20).map((m, i) => ({ m, i, t: cleanTitle(m.title), n: norm(cleanTitle(m.title)), w: (1 / (1 + i * 0.12)) * (SHOPLIKE.test((m.source || "") + (m.link || "")) ? 1.6 : 1) * (m.same ? 1.6 : 1) })).filter((x) => x.t);
  if (!top.length) return null;
  const score = (tok) => { const n = norm(tok); return n.length < 2 ? 0 : top.reduce((s, x) => s + (x.n.includes(n) ? x.w : 0), 0); };
  const hits = (tok) => { const n = norm(tok); return top.filter((x) => x.n.includes(n)).length; };
  // the title whose words the other titles agree with most is the best description of the item
  const kind = kindVote(matches), { line, sure } = kind && kind !== "フィギュア" ? { line: null, sure: true } : lineVote(matches), kindOk = (x) => { const k = typeOf(x.m.title); return !kind || !k || k === kind; }; let best = null;
  for (const x of top) {
    if (!JP.test(x.t) && top.some((y) => JP.test(y.t))) continue;
    const ts = [...new Set(tokens(x.m.title))]; if (!ts.length) continue;
    const s = ts.filter((t) => !ts.some((u) => u !== t && norm(u).includes(norm(t)))).map(score).sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0) * (LOT.test(x.t) ? 0.75 : 1) * (!line || !lineOf(x.t) ? 1 : lineOf(x.t) === line ? 1.5 : 0.1) * (kindOk(x) ? 1 : 0.3) * (x.m.same ? 1.5 : 1) + x.w;
    if (!best || s > best.s) best = { s, x, ts };
  }
  if (!best) return null;
  // the name of the product or series, when the top titles repeat it: "ゴールデン缶バッジ" says more than "缶バッジ", even if the best title left it out
  const near = top.filter((x) => x.i < 10), all = near.reduce((s, x) => s + x.w, 0), own = norm(best.x.t);
  const phrases = [...new Set(near.filter((x) => JP.test(x.t) && kindOk(x)).flatMap((x) => tokens(x.m.title)))].filter((t) => { const n = norm(t); if (n.length < 4 || LOT.test(t) || typeOf(t) && typeOf(t) !== kind) return false; const h = near.filter((x) => x.n.includes(n)); return h.length > 2 && h.reduce((s, x) => s + x.w, 0) > 0.3 * all; });
  const extra = phrases.filter((t) => !phrases.some((u) => u !== t && norm(u).includes(norm(t)))).filter((t) => !best.ts.some((b) => norm(b).includes(norm(t)))).slice(0, 2);
  best.ts = [...best.ts.filter((b) => !extra.some((e) => norm(e).includes(norm(b)))), ...extra];
  let ts = best.ts.map((t, pos) => ({ t, pos, s: score(t), h: hits(t) })).filter((a) => !LOT.test(a.t));
  if (!ts.length) return null;
  const agreed = ts.filter((a) => a.h >= 2); if (agreed.length) ts = agreed;
  ts.sort((a, b) => b.s - a.s);
  const picked = [];
  for (const a of ts) if (!picked.some((p) => norm(p.t).includes(norm(a.t)) || norm(a.t).includes(norm(p.t)))) { picked.push(a); if (picked.length >= max) break; }
  for (const p of picked) p.t = p.t.replace(/(?<=..)20\d\d年?$/, ""); // a wrong year glued to a word hides every right listing
  return { kinds: kind ? null : kindVote(matches, true).slice(0, 2), line, lineSure: sure, flat: !!kind && kind !== "フィギュア", title: best.x.t, words: picked.map((p) => p.t), query: [...picked].sort((a, b) => a.pos - b.pos).map((p) => p.t).join(" ") };
}

export const isLot = (t) => LOT.test((t || "").normalize("NFKC")), isDeal = (t) => HARD.test(t || "") || /^[^\s]{1,12}\*[^\s]{0,4}様/.test(t || "") && /リクエスト/.test(t);
export const median = (a) => { const s = a.map((x) => x.price).sort((x, y) => x - y); return s.length ? s[(s.length - 1) >> 1] : null; };
/** Share (0..1) of the words that a listing title carries. */
export const textMatch = (name, words) => { if (!words.length) return 0; const n = norm(name); return words.filter((w) => n.includes(norm(w))).length / words.length; };

/** Words that say what kind of goods it is and nothing about which one. */
const PLAIN = /^(缶|アクリル|ラバー|メタル|ミニ|トレーディング|コレクション|キャラクター|スタンド|バッ[ジチ]|キーホルダー|ストラップ|チャーム|フィギュア|カード|ぬいぐるみ|タペストリー|ポスター|グッズ|マスコット|色紙|コースター|figure|badge|acrylic|stand|anime|きれい|かわいい)+$/i;
/** The picture search agreed on nothing but the kind of goods: there is no item to price. */
export const isVague = (words) => words.length > 0 && words.every((w) => PLAIN.test(w));

const TYPES = [["色紙", /色紙|shikishi/i], ["タペストリー", /タペストリ|tapestry/i], ["缶バッジ", /缶バッ[ジチ]|バッジ|badge/i], ["コースター", /コースター|coaster/i], ["アクリル", /アクリル|アクスタ|アクキー/], ["ポストカード", /ポストカード|postcard|絵葉書/i], ["ブロマイド", /ブロマイド|生写真/],
  ["クリアファイル", /クリアファイル|clear file/i], ["ぬいぐるみ", /ぬいぐるみ|plush|寝そべり/i], ["フィギュア", /フィギュア|figure|figuarts|ねんどろいど|figma|プライズ|ソフビ|可動/i], ["同人誌", /同人誌|コミケ|C\d{2,3}\b/], ["キーホルダー", /キーホルダー|ストラップ|チャーム/], ["タオル", /タオル/], ["抱き枕", /抱き枕/], ["カード", /カード|トレカ|ヴァイス|遊戯王|ポケカ/], ["CD", /\bCD\b|DVD|Blu-?ray/i], ["Tシャツ", /Tシャツ|パーカー/]];
export const typeOf = (t) => TYPES.find(([, re]) => re.test(t || ""))?.[0] || null;
const KIT = /プラモ|ガンプラ|ガレージキット|未組立|ミニカー|模型|\b(HG|MG|RG|PG)[A-Z]*\b.*1\/\d+/i, SOLO = /^\d+$|^ver\.?|賞$|周年|anniversary|^限定|^bandai$|^バンダイ$|^タカラ|^未組立|^プラモ|^グッドスマイル/i;
/** Hobby Search (1999.co.jp) sells figures and model kits new, at the launch price; other goods get no link there. It blocks programs, so nothing is read:
 *  {url, price?} = this item's own page when Google Lens found it by picture, else {url} = its search with up to three words of the name. */
export function hobbySearch(r) {
  const there = r.lens.filter((m) => /\b1999\.co\.jp\/(eng\/)?\d+/.test(m.link)), kit = !r.type && KIT.test(`${r.title} ${r.query}`); // goods with no kind of their own (a robot, a car): that shop files them under "完成品" or "プラモデル"
  if (!r.query || !(kit || r.type === "フィギュア" || (!r.type && there.some((m) => /(完成品|プラモデル|フィギュア|ミニカー|Plastic model|Completed)\s*[|｜]/i.test(m.title))))) return null;
  const own = there.find((m) => m.same); if (own) return { url: own.link, price: /^(¥|￥|JPY|円)$/.test(own.cur) ? own.price : 0, own: true };
  // the site wants every word: a series number, a version, a prize letter, a maker or "フィギュア" too many finds nothing. Words one of its own titles carries are safe.
  const all = r.query.normalize("NFKC").split(" ").map((x) => x.replace(/^\d+\.(?=\D)/, "")).filter(Boolean), w = all.filter((x, n) => !PLAIN.test(x) && !SOLO.test(x) && !/^\d+[a-z]$/.test(x) && !all.some((y, k) => k !== n && y !== x && y.includes(x)));
  const known = there.map((m) => w.filter((x) => norm(m.title).includes(norm(x)))).sort((a, b) => b.length - a.length)[0] || [], q = (known.length > 1 ? known : w.length ? w : all).slice(0, 3).join(" ");
  return { url: `https://www.1999.co.jp/search?typ1_c=101&cat=&sold=0&sortid=0&searchkey=${encodeURIComponent(q)}` }; // no cat: figures, finished robots and kits sit in different departments
}
export const isType = (t, kind) => !!TYPES.find(([k]) => k === kind)?.[1].test(t || "");
/** Kind of goods most titles agree on, or null when they do not. */
export function itemType(titles) { const n = {}; titles.forEach((t, i) => { const k = typeOf(t); if (k) n[k] = (n[k] || 0) + 1 / (1 + i * 0.05); }); const s = Object.entries(n).sort((a, b) => b[1] - a[1]); return s[0] && s[0][1] >= 1.5 ? s[0][0] : null; }

/** Product lines of figures: the same character costs 1,000 yen in one line and 30,000 in another, so they are never mixed. */
const LINES = [["ねんどろいどぷち", /(ねんどろいど|nendoroid)\s*(ぷち|プチ|petite?)|ねんぷち/i], ["figma", /figma/i], ["S.H.Figuarts", /s\.?\s?h\.?\s?figuarts|フィギュアーツ|真骨彫/i], ["ねんどろいど", /ねんどろ|nendoroid/i], ["POP UP PARADE", /pop\s?up\s?parade|ポップアップパレード/i], ["PLAY ARTS", /play\s?arts|プレイアーツ/i], ["MAFEX", /mafex|マフェックス/i], ["リボルテック", /リボルテック|revoltech/i], ["BUZZmod", /buzzmod/i], ["ROBOT魂", /robot魂|ロボット魂/i], ["METAL BUILD", /metal\s?build/i], ["超合金", /超合金/], ["P.O.P", /p\.o\.p|portrait\.?\s?of/i], ["ムービーモンスター", /ムービーモンスター/], ["超造形魂", /超造形魂/], ["ソフビ魂", /ソフビ魂/], ["一番くじ", /くじ|ラストワン賞/], ["1/4", /1\/4|b-?style|freeing|フリーイング/i], ["1/6", /1\/6/], ["1/7", /1\/7/], ["1/8", /1\/8/], ["MODEROID", /moderoid/i], ["ガシャポン", /ガシャポン|ガチャ|カプセルフィギュア|チョコエッグ/], ["プライズ", /プライズ|luminasta|ルミナスタ|coreful|grandista|グランディスタ|bicute|ぬーどるストッパー|espresto|q\s?posket|trio-?try|figurizm|ワールドコレクタブル|アミューズメント/i]];
export const lineOf = (t) => LINES.find(([, re]) => re.test((t || "").normalize("NFKC")))?.[0] || null;
/** The line the picture search points at. Second-hand listings show the item itself, catalogue pages often a relative, so they count double; so does being near the top.
 *  A title cut off right after "ねんどろいど" may be the small "ぷち", which costs a third: it has no vote. */
export function lineVote(matches) {
  const n = {}; matches.slice(0, 20).forEach((m, i) => { const t = m.title || ""; if (/ねんどろ(いど)?\s*(\.\.\.|…)\s*$/.test(t)) return; const l = lineOf(t); if (l) n[l] = (n[l] || 0) + (SECOND.test(m.link || "") ? 2 : 1) / (1 + i * 0.3); });
  const l = Object.keys(n).sort((a, b) => n[b] - n[a]), all = l.reduce((s, k) => s + n[k], 0);
  return { line: l[0] || null, sure: !l.length || n[l[0]] >= 0.6 * all };
}
/** Kind of goods the picture search points at, weighed the same way; null when it is a toss-up (both = the two it is between).
 *  A shop whose picture was compared here and is this very item (same) outweighs the rest. */
export function kindVote(matches, both) {
  const n = {}; matches.slice(0, 20).forEach((m, i) => { const k = typeOf(m.title); if (k) n[k] = (n[k] || 0) + (SECOND.test(m.link || "") ? 2 : 1) / (1 + i * 0.3) + (m.same ? 3 : 0); });
  const l = Object.keys(n).sort((a, b) => n[b] - n[a]); return both ? l.slice(0, 2) : l.length && n[l[0]] > 1.3 * (n[l[1]] || 0) ? l[0] : null;
}
const SECOND = /mercari\.com|paypayfleamarket|auctions\.yahoo|fril\.jp/;
/** Two or more kinds of goods in one title: a mixed parcel, whose price says nothing about one of them. */
export const isMixed = (t) => TYPES.filter(([k, re]) => k !== "CD" && k !== "カード" && re.test(t || "")).length > 1;
