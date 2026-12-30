// Heavy work off the screen thread: finding the items in a photo, and comparing listing photos with a crop.
import { features, look, closer, barcodes, sign, unsign, hint, twins, shade } from "./feat.js";
let sess, ort, base;
async function model() {
  if (sess) return sess;
  ort = await import(base + "vendor/ort.wasm.min.mjs");
  ort.env.wasm.wasmPaths = base + "vendor/"; ort.env.wasm.numThreads = 1; ort.env.logLevel = "error";
  return (sess = await ort.InferenceSession.create(base + "vendor/seg.onnx", { executionProviders: ["wasm"] }));
}
const pixels = (bmp, w, h, x0 = 0, y0 = 0, W = bmp.width, H = bmp.height) => { const c = new OffscreenCanvas(w, h), x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(bmp, x0, y0, W, H, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };

// ---------- find items. Boxes are fractions of the photo: [x0,y0,x1,y1,conf]
const ar = (b) => (b[2] - b[0]) * (b[3] - b[1]);
const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const iou = (a, b) => { const i = inter(a, b); return i / (ar(a) + ar(b) - i); };

async function run(bmp, size) {
  const s = size / Math.max(bmp.width, bmp.height), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s), W = Math.ceil(w / 32) * 32, H = Math.ceil(h / 32) * 32, ox = (W - w) >> 1, oy = (H - h) >> 1;
  const d = pixels(bmp, w, h), t = new Float32Array(3 * W * H).fill(114 / 255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4, q = (y + oy) * W + x + ox; t[q] = d[p] / 255; t[q + W * H] = d[p + 1] / 255; t[q + 2 * W * H] = d[p + 2] / 255; }
  const o = Object.values(await sess.run({ [sess.inputNames[0]]: new ort.Tensor("float32", t, [1, 3, H, W]) }))[0], N = o.dims[2], a = o.data, B = [];
  for (let i = 0; i < N; i++) { const c = a[4 * N + i]; if (c < 0.25) continue; const cx = a[i] - ox, cy = a[N + i] - oy, bw = a[2 * N + i] / 2, bh = a[3 * N + i] / 2; B.push([Math.max(0, (cx - bw) / w), Math.max(0, (cy - bh) / h), Math.min(1, (cx + bw) / w), Math.min(1, (cy + bh) / h), c]); }
  B.sort((p, q) => q[4] - p[4]); const K = []; for (const b of B) if (K.every((k) => iou(b, k) < 0.7)) K.push(b);
  return K;
}
export function choose(all, W, H, px) { // px = RGBA of the photo at W x H
  const shape = (b) => ((b[2] - b[0]) * W) / ((b[3] - b[1]) * H), edges = (b) => (b[0] < 0.02) + (b[1] < 0.02) + (b[2] > 0.98) + (b[3] > 0.98);
  const stats = (b, inset) => {
    const x0 = Math.floor((b[0] + (b[2] - b[0]) * inset) * W), x1 = Math.ceil((b[2] - (b[2] - b[0]) * inset) * W), y0 = Math.floor((b[1] + (b[3] - b[1]) * inset) * H), y1 = Math.ceil((b[3] - (b[3] - b[1]) * inset) * H), V = [], S = [];
    for (let y = y0; y < Math.min(H, y1); y++) for (let x = x0; x < Math.min(W, x1); x++) { const p = (y * W + x) * 4, mx = Math.max(px[p], px[p + 1], px[p + 2]), mn = Math.min(px[p], px[p + 1], px[p + 2]); V.push(mx); S.push(mx ? ((mx - mn) * 255) / mx : 0); }
    return { V, S };
  };
  const paper = (b) => { const { V, S } = stats(b, 0.06), med = Uint8Array.from(V).sort()[V.length >> 1]; let n = 0; for (let i = 0; i < V.length; i++) if (Math.abs(V[i] - med) < 28 && S[i] < 45) n++; return n / V.length; };
  const ruler = (b) => { const w = (b[2] - b[0]) * W, h = (b[3] - b[1]) * H, lo = Math.max(w, h), sh = Math.min(w, h); if (lo / sh < 3.2 || (w > h ? b[2] - b[0] : b[3] - b[1]) < 0.5) return false; const { S } = stats(b, 0); return S.filter((s) => s < 50).length / S.length > 0.6; };
  // one thing filling the photo is an item; the table or cloth reaches the photo's edges
  const fit = all.filter((b) => ar(b) > 0.003 && (ar(b) < 0.5 || (ar(b) < 0.8 && b[4] >= 0.6 && edges(b) < 2)));
  const cards = fit.filter((b) => ar(b) > 0.01 && ar(b) < 0.5 && b[4] > 0.5 && paper(b) > 0.75);
  // the shop's own name card touching an item: never one thing, and the card must not leave the phone
  const carded = (b) => b[4] < 0.85 && !cards.includes(b) && cards.some((k) => { const c = inter(b, k) / ar(k); return ar(k) > 0.05 * ar(b) && ar(k) < 0.8 * ar(b) && c > 0.3 && (b[4] < 0.6 || c < 0.9); });
  const K = []; for (const b of fit.filter((b) => !carded(b)).sort((p, q) => q[4] - p[4])) {
    const k = K.findIndex((k) => iou(b, k) >= 0.6); if (k < 0) { K.push(b); continue; }
    // two readings of one thing: take the larger when it is nearly as sure, the smaller one often misses an edge
    if (ar(b) > ar(K[k]) && b[4] >= 0.6 && inter(b, K[k]) / ar(K[k]) > 0.9 && (ar(b) < 0.4 || b[4] > K[k][4] - 0.1) && !fit.some((o) => o[4] > 0.8 && inter(o, b) > 0.15 * ar(o) && inter(o, K[k]) < 0.1 * ar(o))) K[k] = [b[0], b[1], b[2], b[3], K[k][4]];
  }
  const bad = K.filter((b) => ar(b) > 0.01 && (ruler(b) || (ar(b) < 0.5 && paper(b) > 0.75))); let L = K.filter((b) => !bad.includes(b)); const by = [...L].sort((p, q) => ar(q) - ar(p));
  const parts = (b) => { const ch = []; for (const k of by) if (k !== b && ar(k) > 0.15 * ar(b) && ar(k) < 0.75 * ar(b) && k[4] >= b[4] - 0.15 && inter(k, b) / ar(k) > 0.85 && ch.every((c) => inter(k, c) < 0.2 * Math.min(ar(k), ar(c)))) ch.push(k); return ch; }, fills = (ch, b, n) => ch.reduce((s, c) => s + ar(c), 0) > n * ar(b);
  // a weak box that is really several separate items next to each other
  const group = (b) => { if (b[4] >= 0.6) return false; const ch = parts(b); return ch.length > 1 && fills(ch, b, 0.5); };
  // a weak box around or across a clear one: the clear one is the item
  const vague = (b) => b[4] < 0.5 && L.some((k) => k[4] >= 0.6 && k[4] > b[4] + 0.2 && ar(k) > 0.42 * ar(b) && inter(b, k) > 0.3 * Math.min(ar(b), ar(k)));
  L = L.filter((b) => !group(b) && !vague(b)).filter((b) => !bad.some((k) => inter(b, k) / ar(b) > 0.7)).sort((p, q) => ar(q) - ar(p));
  const outer = (l, n = 0.7) => { const t = []; for (const b of l) if (t.every((k) => inter(b, k) / ar(b) <= n)) t.push(b); return t; };
  let top = outer(L);
  if (top.length <= 6) {
    top = outer(L, 0.55);
    // two or three alike in one bag are separate goods, however clearly the bag itself is seen
    const whole = new Set(), bags = new Set();
    for (const b of L) { if (whole.has(b)) continue; const ch = parts(b); if (ch.length > 1 && ch.length < 4 && ch.every((c) => c[4] >= 0.55 && ar(c) > 0.6 * ar(ch[0]) && Math.abs(Math.log(shape(c) / shape(ch[0]))) < 0.3) && fills(ch, b, 0.35)) { bags.add(b); ch.forEach((c) => whole.add(c)); } }
    // what is left of the bag around them (a corner, a strip across both) is not an item
    if (bags.size) top = outer(L.filter((b) => !bags.has(b) && (whole.has(b) || [...whole].reduce((s, c) => s + inter(b, c), 0) < 0.25 * ar(b))), 0.55);
  }
  // a box laid across two bigger, clearer items, made up of a piece of each, is neither
  top = top.filter((b) => { const c = top.filter((k) => k !== b && k[4] >= b[4] && ar(k) > ar(b) && inter(k, b) > 0.15 * ar(b)).map((k) => inter(k, b) / ar(b)).sort((x, y) => y - x); return !(c.length > 1 && c[0] < 0.9 && c[0] + c[1] > 0.8); });
  // everything found but not clearly an item goes to spare: no box is drawn, a tap on the thing adds it
  const largest = (l) => l.reduce((m, b) => Math.max(m, ar(b)), 0), big = largest(top), busy = top.filter((b) => ar(b) > 0.06 * big).length > 6;
  let keep = top;
  if (busy) { // a cluttered scene: things cut off by the photo's edge, thin strips and surfaces with things standing on them are background
    const cut = (b) => (b[0] < 0.01 || b[1] < 0.01 || b[2] > 0.99 || b[3] > 0.99) && b[4] < 0.9, wide = (b) => ((b[2] - b[0]) * W) / ((b[3] - b[1]) * H), thin = (b) => wide(b) > 3.8 || wide(b) < 1 / 3.8;
    const under = (b, l) => b[4] < 0.7 && wide(b) > 1.8 && l.filter((k) => k !== b && inter(k, b) > 0.15 * Math.min(ar(k), ar(b))).length > 2;
    keep = top.filter((b) => !cut(b) && !thin(b)); keep = keep.filter((b, _, l) => !under(b, l)); if (!keep.length) keep = top;
  }
  const min = (busy ? 0.25 : 0.2) * largest(keep); // four or more alike are goods laid out in rows, however small
  const alike = (b) => keep.filter((k) => k[4] > 0.6 && ar(k) > 0.6 * ar(b) && ar(k) < 1.6 * ar(b)).length >= 4;
  keep = keep.filter((b) => ar(b) >= min || (b[4] > 0.6 && ar(b) > 0.03 * largest(keep) && alike(b)));
  if (!busy) { const whole = keep.filter((b) => b[4] >= 0.6 || edges(b) < 2); if (whole.length) keep = whole; // a weak box running off two sides is the scene
    // nothing seen clearly: one thing held up close, so take the box that stands free of the photo's edges
    if (keep.every((b) => b[4] < 0.5)) { const free = all.filter((b) => ar(b) > 0.15 && ar(b) < 0.8 && !edges(b) && !carded(b)).sort((p, q) => ar(q) - ar(p))[0]; if (free) keep = [free]; }
    const clear = keep.filter((b) => b[4] >= 0.8 || (shape(b) < 5 && shape(b) > 0.2)); if (clear.length) keep = clear; // the empty end of a bag
    // a flat base with a figure standing on it is one thing
    for (const b of [...keep]) { const f = keep.find((k) => k !== b && shape(b) > 2.2 && b[3] - b[1] < 0.5 * (k[3] - k[1]) && Math.min(k[2], b[2]) - Math.max(k[0], b[0]) > 0.7 * (k[2] - k[0]) && k[3] > b[1] && k[3] < b[3] + 0.02 && k[1] < b[1]); if (f) keep = [...keep.filter((k) => k !== b && k !== f), [Math.min(b[0], f[0]), f[1], Math.max(b[2], f[2]), Math.max(b[3], f[3]), f[4]]]; }
  }
  // clear acrylic lets what is behind it show, so it is seen weakly and lost to the things around it: one more of three alike standing free belongs to the row, and a weak box across them is the scene
  const free = (b, n) => keep.every((k) => k === b || inter(b, k) < n * Math.min(ar(b), ar(k)));
  if (keep.length > 1) {
    const like = (b) => keep.filter((k) => k[4] >= 0.6 && ar(k) > 0.6 * ar(b) && ar(k) < 1.7 * ar(b) && Math.abs(Math.log(shape(k) / shape(b))) < 0.25).length;
    for (const b of outer(fit.filter((b) => b[4] >= 0.4 && b[4] < 0.7 && !edges(b) && !cards.some((k) => k[4] >= 0.7 && inter(b, k) > 0.1 * ar(k))))) if (!keep.includes(b) && like(b) > 2 && free(b, 0.15)) keep = [...keep, b];
  }
  const spare = [...top, ...outer(L.filter((b) => !top.includes(b) && b[4] >= 0.4 && ar(b) >= min && free(b, 0.3)))].filter((b) => !keep.some((k) => iou(b, k) > 0.5) && !(b[4] < 0.5 && keep.filter((k) => inter(b, k) > 0.3 * ar(k)).length > 1));
  // the name card reaching in from one side is cut off
  const trim = (b) => { b = [...b]; for (const k of cards) if (inter(b, k) > 0) { const w = b[2] - b[0], h = b[3] - b[1], c = [[1, 1, b[3] - k[1], h], [1, -1, k[3] - b[1], h], [0, 1, b[2] - k[0], w], [0, -1, k[2] - b[0], w]].sort((p, q) => p[2] / p[3] - q[2] / q[3])[0]; if (c[2] < 0.25 * c[3]) { if (c[1] > 0) b[2 + c[0]] = k[c[0]]; else b[c[0]] = k[2 + c[0]]; } } return b; };
  const pad = (l) => l.map((b) => { const p = 0.02 * Math.max(b[2] - b[0], b[3] - b[1]); return [Math.max(0, b[0] - p), Math.max(0, b[1] - p), Math.min(1, b[2] + p), Math.min(1, b[3] + p), b[4]]; }).map(trim), out = pad(keep);
  // reading order: rows top to bottom, then left to right
  const rh = out.reduce((s, b) => s + b[3] - b[1], 0) / (out.length || 1); out.sort((a, b) => a[1] + a[3] - b[1] - b[3]);
  const rows = []; for (const b of out) { const c = (b[1] + b[3]) / 2, r = rows[rows.length - 1]; if (r && c - r.c < rh * 0.5) { r.b.push(b); } else rows.push({ c, b: [b] }); }
  return { items: rows.flatMap((r) => r.b.sort((a, b) => a[0] - b[0])), spare: pad(spare) };
}

// ---------- compare pictures
async function feat(bmp, side, p = { x: 0, y: 0, w: 1, h: 1 }) {
  const W = p.w * bmp.width, H = p.h * bmp.height, s = side / Math.max(W, H), w = Math.round(W * s), h = Math.round(H * s), d = pixels(bmp, w, h, p.x * bmp.width, p.y * bmp.height, W, H), g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = d[4 * i] * 0.299 + d[4 * i + 1] * 0.587 + d[4 * i + 2] * 0.114;
  const f = features(g, w, h); f.rgb = d; return f;
}
const refs = new Map(), shelf = new Map();
const ops = {
  async init(m) { base = m.base; },
  // one empty run: the first pass on a phone is much slower than the next ones, so it happens before the photo comes
  async load({ size }) { await model(); await run(new OffscreenCanvas(size, size * 0.75), size); },
  async look({ bmp, size }) { await model(); const l = await run(bmp, size); bmp.close(); return l; },
  async choose({ bmp, all }) {
    const s = 500 / Math.max(bmp.width, bmp.height), W = Math.round(bmp.width * s), H = Math.round(bmp.height * s), px = pixels(bmp, W, H); bmp.close(); return choose(all, W, H, px);
  },
  async codes({ bmp }) { const W = bmp.width, H = bmp.height, d = pixels(bmp, W, H), g = new Uint8Array(W * H); bmp.close(); for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 151 + d[i * 4 + 2] * 28) >> 8; return barcodes(g, W, H).map((c) => ({ code: c.code, x: c.x / W, y: c.y / H, w: c.w / W })); },
  async ref({ key, blob }) { const bmp = await createImageBitmap(blob); refs.set(key, { a: await feat(bmp, 420), b: await feat(bmp, 320) }); bmp.close(); },
  async closer({ key, blob }) { const r = refs.get(key); if (!r) return null; const bmp = await createImageBitmap(blob), c = await closer(r, (side, part) => feat(bmp, side, part)); bmp.close(); return c; },
  async same({ key, blob }) { const r = refs.get(key); if (!r) return null; const bmp = await createImageBitmap(blob), c = await look(r, (side) => feat(bmp, side)); bmp.close(); return c; },
  async drop({ key }) { refs.delete(key); },
  // the owner's table: this worker's share of the fingerprints, looked through in two steps, a quick one over all and a real one over the most likely
  async sign({ blob }) { const bmp = await createImageBitmap(blob), f = await feat(bmp, 420); bmp.close(); return sign(f); },
  async shelve({ add = [], drop = [], clear }) { if (clear) shelf.clear(); for (const id of drop) shelf.delete(id); for (const [id, s] of add) if (s?.length > 200) shelf.set(id, unsign(s)); },
  async seek({ s }) {
    const q = unsign(s), top = []; let low = 1; for (const [id, x] of shelf) { const n = hint(q, x); if (n > low) { top.push([n, id, x]); if (top.length > 24) { top.sort((a, b) => b[0] - a[0]); top.length = 12; low = top[11][0]; } } }
    return top.sort((a, b) => b[0] - a[0]).slice(0, 12).flatMap(([, id, x]) => { const c = twins(q, x); return c ? [{ id, n: c.n, M: c.M }] : []; });
  },
  async shade({ blob, pic, M }) { const [a, b] = await Promise.all([[blob, 420], [pic, 160]].map(async ([f, side]) => { const bmp = await createImageBitmap(f), k = side / Math.max(bmp.width, bmp.height), w = Math.round(bmp.width * k), h = Math.round(bmp.height * k), rgb = pixels(bmp, w, h); bmp.close(); return { w, h, rgb }; })); return shade(a, b, M); },
};
if (typeof WorkerGlobalScope !== "undefined") onmessage = async (e) => { try { postMessage({ id: e.data.id, ok: await ops[e.data.op](e.data) }); } catch (err) { postMessage({ id: e.data.id, err: String(err?.message || err) }); } };
