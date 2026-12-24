// Heavy work off the screen thread: finding the items in a photo, and comparing listing photos with a crop.
import { features, compare } from "./feat.js";
let sess, ort, base;
async function model() {
  if (sess) return sess;
  ort = await import(base + "vendor/ort.wasm.min.mjs");
  ort.env.wasm.wasmPaths = base + "vendor/"; ort.env.wasm.numThreads = 1; ort.env.logLevel = "error";
  return (sess = await ort.InferenceSession.create(base + "vendor/seg.onnx", { executionProviders: ["wasm"] }));
}
const pixels = (bmp, w, h) => { const c = new OffscreenCanvas(w, h), x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(bmp, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };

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
  const K = []; for (const b of all.filter((b) => ar(b) > 0.003 && ar(b) < 0.5).sort((p, q) => q[4] - p[4])) {
    const k = K.findIndex((k) => iou(b, k) >= 0.6); if (k < 0) { K.push(b); continue; }
    // two readings of one thing: take the larger when it is nearly as sure, the smaller one often misses an edge
    if (ar(b) > ar(K[k]) && b[4] >= 0.6 && inter(b, K[k]) / ar(K[k]) > 0.9) K[k] = [b[0], b[1], b[2], b[3], K[k][4]];
  }
  const stats = (b, inset) => {
    const x0 = Math.floor((b[0] + (b[2] - b[0]) * inset) * W), x1 = Math.ceil((b[2] - (b[2] - b[0]) * inset) * W), y0 = Math.floor((b[1] + (b[3] - b[1]) * inset) * H), y1 = Math.ceil((b[3] - (b[3] - b[1]) * inset) * H), V = [], S = [];
    for (let y = y0; y < Math.min(H, y1); y++) for (let x = x0; x < Math.min(W, x1); x++) { const p = (y * W + x) * 4, mx = Math.max(px[p], px[p + 1], px[p + 2]), mn = Math.min(px[p], px[p + 1], px[p + 2]); V.push(mx); S.push(mx ? ((mx - mn) * 255) / mx : 0); }
    return { V, S };
  };
  const paper = (b) => { const { V, S } = stats(b, 0.06), med = Uint8Array.from(V).sort()[V.length >> 1]; let n = 0; for (let i = 0; i < V.length; i++) if (Math.abs(V[i] - med) < 28 && S[i] < 45) n++; return n / V.length; };
  const ruler = (b) => { const w = (b[2] - b[0]) * W, h = (b[3] - b[1]) * H, lo = Math.max(w, h), sh = Math.min(w, h); if (lo / sh < 3.2 || (w > h ? b[2] - b[0] : b[3] - b[1]) < 0.5) return false; const { S } = stats(b, 0); return S.filter((s) => s < 50).length / S.length > 0.6; };
  const bad = K.filter((b) => ar(b) > 0.01 && (ruler(b) || paper(b) > 0.75)); let L = K.filter((b) => !bad.includes(b)); const by = [...L].sort((p, q) => ar(q) - ar(p));
  // a weak box that is really several separate items next to each other
  const group = (b) => {
    if (b[4] >= 0.6) return false; const ch = [];
    for (const k of by) if (k !== b && ar(k) > 0.15 * ar(b) && ar(k) < 0.75 * ar(b) && k[4] >= b[4] - 0.15 && inter(k, b) / ar(k) > 0.85 && ch.every((c) => inter(k, c) < 0.2 * Math.min(ar(k), ar(c)))) ch.push(k);
    return ch.length > 1 && ch.reduce((s, c) => s + ar(c), 0) > 0.5 * ar(b);
  };
  L = L.filter((b) => !group(b)).filter((b) => !bad.some((k) => inter(b, k) / ar(b) > 0.7)).sort((p, q) => ar(q) - ar(p));
  const top = []; for (const b of L) if (top.every((k) => inter(b, k) / ar(b) <= 0.7)) top.push(b);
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
  keep = keep.filter((b) => ar(b) >= min || (b[4] > 0.6 && alike(b)));
  const spare = top.filter((b) => !keep.includes(b));
  const pad = (l) => l.map((b) => { const p = 0.02 * Math.max(b[2] - b[0], b[3] - b[1]); return [Math.max(0, b[0] - p), Math.max(0, b[1] - p), Math.min(1, b[2] + p), Math.min(1, b[3] + p), b[4]]; }), out = pad(keep);
  // reading order: rows top to bottom, then left to right
  const rh = out.reduce((s, b) => s + b[3] - b[1], 0) / (out.length || 1); out.sort((a, b) => a[1] + a[3] - b[1] - b[3]);
  const rows = []; for (const b of out) { const c = (b[1] + b[3]) / 2, r = rows[rows.length - 1]; if (r && c - r.c < rh * 0.5) { r.b.push(b); } else rows.push({ c, b: [b] }); }
  return { items: rows.flatMap((r) => r.b.sort((a, b) => a[0] - b[0])), spare: pad(spare) };
}

// ---------- compare pictures
async function feat(bmp, side) {
  const s = side / Math.max(bmp.width, bmp.height), w = Math.round(bmp.width * s), h = Math.round(bmp.height * s), d = pixels(bmp, w, h), g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = d[4 * i] * 0.299 + d[4 * i + 1] * 0.587 + d[4 * i + 2] * 0.114;
  return features(g, w, h);
}
const refs = new Map();
const ops = {
  async init(m) { base = m.base; },
  async load() { await model(); },
  async detect({ bmp }) {
    await model(); const all = [...(await run(bmp, 384)), ...(await run(bmp, 640))];
    const s = 500 / Math.max(bmp.width, bmp.height), W = Math.round(bmp.width * s), H = Math.round(bmp.height * s), px = pixels(bmp, W, H); bmp.close(); return choose(all, W, H, px);
  },
  async ref({ key, blob }) { const bmp = await createImageBitmap(blob); refs.set(key, await feat(bmp, 320)); bmp.close(); },
  // quick look first; only a promising photo gets the full-size look that decides
  async same({ key, blob }) { const r = refs.get(key); if (!r) return null; const bmp = await createImageBitmap(blob); let c = compare(r, await feat(bmp, 240)); if (c.n >= 5) c = compare(r, await feat(bmp, 320)); bmp.close(); return c; },
  async drop({ key }) { refs.delete(key); },
};
if (typeof WorkerGlobalScope !== "undefined") onmessage = async (e) => { try { postMessage({ id: e.data.id, ok: await ops[e.data.op](e.data) }); } catch (err) { postMessage({ id: e.data.id, err: String(err?.message || err) }); } };
