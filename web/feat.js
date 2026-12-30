// "Is this listing photo the same print/object as my crop?" Plain-JS SIFT-style matching, no library.
// features(gray, w, h) -> {n, xy, d}; compare(a, b) -> {n: points that agree on one shift+turn+zoom,
// cover: share of the crop those points spread over, area: share of the listing photo the item fills, a long thin thing counted more, as it never fills one}.
const S = 3, SIG = 1.6, DESC = 128, PIX = 424 * 424;
const kernel = (sigma) => { const r = Math.max(1, Math.ceil(sigma * 2.5)), k = new Float32Array(r * 2 + 1); let s = 0; for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp(-i * i / (2 * sigma * sigma)); for (let i = 0; i < k.length; i++) k[i] /= s; return k; };

function blur(src, w, h, sigma) {
  const k = kernel(sigma), r = k.length >> 1;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) { let v = 0; if (x >= r && x < w - r) for (let i = -r; i <= r; i++) v += k[i + r] * src[o + x + i]; else for (let i = -r; i <= r; i++) v += k[i + r] * src[o + Math.min(w - 1, Math.max(0, x + i))]; tmp[o + x] = v; } }
  for (let i = -r; i <= r; i++) { const c = k[i + r]; for (let y = 0; y < h; y++) { const o = y * w, q = Math.min(h - 1, Math.max(0, y + i)) * w; for (let x = 0; x < w; x++) out[o + x] += c * tmp[q + x]; } }
  return out;
}

// cells of the 4 x 4 grid burnt out by a lamp or a shiny sleeve: nothing can be seen there, so nothing is asked of them
function burns(gray, W0, H0) {
  const burnt = new Set(), hot = new Float32Array(16), all = new Float32Array(16); for (let y = 0; y < H0; y += 2) for (let x = 0; x < W0; x += 2) { const c = Math.min(3, Math.floor((y / H0) * 4)) * 4 + Math.min(3, Math.floor((x / W0) * 4)); all[c]++; if (gray[y * W0 + x] > 248) hot[c]++; }
  for (let c = 0; c < 16; c++) if (hot[c] > 0.3 * all[c]) burnt.add(c);
  return burnt;
}

export function features(gray, w, h, max = 450) {
  const q = max === 450 && w * h <= PIX && w <= 960 ? quick() : null; if (q) { q.gray.set(gray); const n = q.x.run(w, h); if (n >= 0) return { w, h, burnt: burns(gray, w, h), n, xy: q.xy.slice(0, 2 * n), d: q.a.slice(0, n * DESC) }; }
  const W0 = w, H0 = h, xy = [], ds = [], found = []; let base = blur(gray, w, h, 1.2), scale = 1;
  const kf = 2 ** (1 / S), inc = []; for (let i = 1; i < S + 3; i++) inc.push(SIG * kf ** (i - 1) * Math.sqrt(kf * kf - 1));
  for (let oct = 0; Math.min(w, h) >= 24 && oct < 5; oct++) {
    const g = [base]; for (const s of inc) g.push(blur(g[g.length - 1], w, h, s));
    const D = []; for (let i = 0; i < g.length - 1; i++) { const a = g[i], b = g[i + 1], d = new Float32Array(w * h); for (let p = 0; p < d.length; p++) d[p] = b[p] - a[p]; D.push(d); }
    for (let l = 1; l <= S; l++) {
      const d = D[l], up = D[l + 1], dn = D[l - 1];
      for (let y = 8; y < h - 8; y++) for (let x = 8; x < w - 8; x++) {
        const p = y * w + x, v = d[p], a = Math.abs(v); if (a < 0.9) continue;
        let ok = true; const sg = v > 0 ? 1 : -1;
        for (let dy = -1; ok && dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = p + dy * w + dx; if (sg * up[q] >= a || sg * dn[q] >= a || (q !== p && sg * d[q] >= a)) { ok = false; break; } }
        if (!ok) continue;
        const xx = d[p + 1] + d[p - 1] - 2 * v, yy = d[p + w] + d[p - w] - 2 * v, xyv = (d[p + w + 1] - d[p + w - 1] - d[p - w + 1] + d[p - w - 1]) / 4, det = xx * yy - xyv * xyv, tr = xx + yy;
        if (det <= 0 || tr * tr / det > 12.1) continue; // on a straight edge, not a corner
        found.push({ x, y, l, a, g: g[l], w, h, scale });
      }
    }
    const nw = w >> 1, nh = h >> 1, nx = new Float32Array(nw * nh), src = g[S]; for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) nx[y * nw + x] = src[y * 2 * w + x * 2];
    base = nx; w = nw; h = nh; scale *= 2;
  }
  found.sort((p, q) => q.a - p.a); if (found.length > max) found.length = max;
  const hist = new Float32Array(36), v = new Float32Array(DESC);
  for (const f of found) {
    const { g, w, h, x, y } = f, sig = SIG * kf ** f.l;
    hist.fill(0); const R = Math.round(4.5 * sig);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const X = x + dx, Y = y + dy; if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue; const p = Y * w + X, gx = g[p + 1] - g[p - 1], gy = g[p + w] - g[p - w];
      hist[(Math.round((Math.atan2(gy, gx) / Math.PI + 1) * 18)) % 36] += Math.sqrt(gx * gx + gy * gy) * Math.exp(-(dx * dx + dy * dy) / (4.5 * sig * sig));
    }
    const sm = hist.map((_, i) => (hist[(i + 35) % 36] + 2 * hist[i] + hist[(i + 1) % 36]) / 4), top = Math.max(...sm);
    let dirs = 0;
    for (let i = 0; i < 36 && dirs < 2; i++) {
      if (sm[i] < 0.8 * top || sm[i] < sm[(i + 35) % 36] || sm[i] <= sm[(i + 1) % 36]) continue; dirs++;
      const ang = (i / 18 - 1) * Math.PI, c = Math.cos(ang), s = Math.sin(ang), cell = 3 * sig, rad = Math.round(cell * 2.5 * Math.SQRT2);
      v.fill(0);
      for (let dy = -rad; dy <= rad; dy += 2) for (let dx = -rad; dx <= rad; dx += 2) { // every second pixel: a quarter of the work, same matches
        const u = (c * dx + s * dy) / cell + 1.5, t = (-s * dx + c * dy) / cell + 1.5; if (u <= -1 || t <= -1 || u >= 4 || t >= 4) continue;
        const X = x + dx, Y = y + dy; if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue; const p = Y * w + X, gx = g[p + 1] - g[p - 1], gy = g[p + w] - g[p - w];
        const mag = Math.sqrt(gx * gx + gy * gy) * Math.exp(-((u - 1.5) ** 2 + (t - 1.5) ** 2) / 8); let o = (Math.atan2(gy, gx) - ang) * 4 / Math.PI; o = ((o % 8) + 8) % 8;
        const u0 = Math.floor(u), t0 = Math.floor(t), o0 = Math.floor(o), fu = u - u0, ft = t - t0, fo = o - o0;
        for (let a = 0; a < 2; a++) { const T = t0 + a; if (T < 0 || T > 3) continue; const wt = mag * (a ? ft : 1 - ft); for (let b = 0; b < 2; b++) { const U = u0 + b; if (U < 0 || U > 3) continue; const wu = wt * (b ? fu : 1 - fu), k = (T * 4 + U) * 8; v[k + (o0 & 7)] += wu * (1 - fo); v[k + ((o0 + 1) & 7)] += wu * fo; } }
      }
      let n = 0; for (const e of v) n += e * e; n = Math.sqrt(n) || 1; let m = 0; for (let j = 0; j < DESC; j++) { v[j] = Math.min(0.2, v[j] / n); m += v[j] * v[j]; } m = Math.sqrt(m) || 1;
      const out = new Float32Array(DESC); for (let j = 0; j < DESC; j++) out[j] = v[j] / m; ds.push(out); xy.push(x * f.scale, y * f.scale);
    }
  }
  const d = new Float32Array(ds.length * DESC); ds.forEach((e, i) => d.set(e, i * DESC));
  return { w: W0, h: H0, burnt: burns(gray, W0, H0), n: ds.length, xy: Float32Array.from(xy), d };
}

// ---------- the same two loops, four numbers at a time (tools/feat.c, built by tools/build-feat.sh). Any trouble with it, and the plain ones above do the work
const WASM = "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AAQAIR0gBEHg+quAAGr9AAQAIR4gBEHQ+quAAGr9AAQAIR8gBEHA+quAAGr9AAQAISAgBEGw+quAAGr9AAQAISEgBEGg+quAAGr9AAQAISIgBEGQ+quAAGr9AAQAISMgBEGA+quAAGr9AAQAISRDAACAvyElQYCKyIAAIQRBACEmQQAhJ0MAAIC/ISgDQAJAAkAgBEHQA2r9AAQAIAf95gEgBEGQA2r9AAQAIAv95gEgBEHQAmr9AAQAIA/95gEgBEGQAmr9AAQAIBP95gEgBEHQAWr9AAQAIBf95gEgBEGQAWr9AAQAIBv95gEgBEHQAGr9AAQAIB/95gEgBEEQav0ABAAgI/3mAf3kAf3kAf3kAf3kAf3kAf3kAf3kASAEQcADav0ABAAgCP3mASAEQYADav0ABAAgDP3mASAEQcACav0ABAAgEP3mASAEQYACav0ABAAgFP3mASAEQcABav0ABAAgGP3mASAEQYABav0ABAAgHP3mASAEQcAAav0ABAAgIP3mASAE/QAEACAk/eYB/eQB/eQB/eQB/eQB/eQB/eQB/eQB/eQBIARB4ANq/QAEACAG/eYBIARBoANq/QAEACAK/eYBIARB4AJq/QAEACAO/eYBIARBoAJq/QAEACAS/eYBIARB4AFq/QAEACAW/eYBIARBoAFq/QAEACAa/eYBIARB4ABq/QAEACAe/eYBIARBIGr9AAQAICL95gH95AH95AH95AH95AH95AH95AH95AH95AEgBEHwA2r9AAQAIAX95gEgBEGwA2r9AAQAIAn95gEgBEHwAmr9AAQAIA395gEgBEGwAmr9AAQAIBH95gEgBEHwAWr9AAQAIBX95gEgBEGwAWr9AAQAIBn95gEgBEHwAGr9AAQAIB395gEgBEEwav0ABAAgIf3mAf3kAf3kAf3kAf3kAf3kAf3kAf3kAf3kASIp/R8AICn9HwGSICn9HwKSICn9HwOSIiogKCIrXkUNACAqISggKyElICYhJwwBCwJAICogJV9FDQAgKyEoDAELICshKCAqISULIARBgARqIQQgASAmQQFqIiZHDQALAkBDAAAAQCAoICiSk0MK16M/ICVDCtejP5STXUUNACACQQN0IgRBpNLkgABqICc2AgAgBEGg0uSAAGogAzYCACACQQFqIQILIANBAWoiAyAARw0ACwsgAgs=";
let fast; const quick = () => {
  if (fast !== undefined) return fast; fast = null;
  try {
    const x = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0)))).exports, at = (p, n) => new Float32Array(x.memory.buffer, p, n), kf = 2 ** (1 / S);
    [1.2, ...Array.from({ length: S + 2 }, (_, i) => SIG * kf ** i * Math.sqrt(kf * kf - 1))].forEach((sigma, n) => { const k = kernel(sigma); at(x.kern(n, k.length >> 1), k.length).set(k); });
    for (let l = 1; l <= S; l++) {
      const sig = SIG * kf ** l, R = Math.round(4.5 * sig), N = 2 * R + 1, cell = 3 * sig, rad = Math.round(cell * 2.5 * Math.SQRT2), M = rad + 1, h = at(x.hist(l, R, sig), N * N), d = at(x.desc(l, rad), M * M);
      for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) h[y * N + i] = Math.exp(-((i - R) ** 2 + (y - R) ** 2) / (4.5 * sig * sig));
      for (let y = 0; y < M; y++) for (let i = 0; i < M; i++) d[y * M + i] = Math.exp(-((2 * i - rad) ** 2 + (2 * y - rad) ** 2) / (8 * cell * cell));
    }
    const cs = at(x.cs(), 72); for (let i = 0; i < 36; i++) { cs[2 * i] = Math.cos((i / 18 - 1) * Math.PI); cs[2 * i + 1] = Math.sin((i / 18 - 1) * Math.PI); }
    fast = { x, gray: at(x.gray(), PIX), xy: at(x.xy(), 1800), a: at(x.dA(), 900 * DESC), b: at(x.dB(), 900 * DESC), near: new Int32Array(x.memory.buffer, x.near(), 1800) };
  } catch { /* the plain loops */ }
  return fast;
};

const TOP = 6;
/** Best fit of a flat thing seen at a slant (least squares) through agreeing points, or null when it would be squeezed or mirrored beyond what a hand-held photo does. */
function lean(pts) {
  const n = pts.length; if (n < 6) return null; let mx = 0, my = 0, ux = 0, uy = 0; for (const e of pts) { mx += e[0]; my += e[1]; ux += e[2]; uy += e[3]; } mx /= n; my /= n; ux /= n; uy /= n;
  let xx = 0, xy = 0, yy = 0, xu = 0, yu = 0, xv = 0, yv = 0; for (const e of pts) { const x = e[0] - mx, y = e[1] - my, u = e[2] - ux, v = e[3] - uy; xx += x * x; xy += x * y; yy += y * y; xu += x * u; yu += y * u; xv += x * v; yv += y * v; }
  const D = xx * yy - xy * xy; if (D < 1e-3 * (xx + yy) ** 2) return null; // all on one line
  const a = (xu * yy - yu * xy) / D, b = (yu * xx - xu * xy) / D, c = (xv * yy - yv * xy) / D, d = (yv * xx - xv * xy) / D, det = a * d - b * c, q = a * a + b * b + c * c + d * d; // q / det = ratio of the two stretches + its inverse
  return det > 0.02 && q / det < 2.6 ? [a, b, ux - a * mx - b * my, c, d, uy - c * mx - d * my] : null;
}
/** Does listing photo show the crop? make(side) -> features of the photo at that size; ref = {a: crop at 420 px, b: at 320 px}. A quick small look first;
 *  a promising photo gets the fine one, which sees through glare and a tilted phone, and when that leaves doubt the 320 px one, better for figures. */
export async function look(ref, make) {
  const q = compare(ref.a, await make(240)); if (q.n < 4) return q; const ok = (c) => c.n >= 8 && c.cover >= 0.44, c = compare(ref.a, await make(420)); if (ok(c)) return c;
  const d = compare(ref.b, await make(320)); return ok(d) || d.n > c.n ? d : c;
}
/** look() for a seller's full-size picture, where the thing may lie small in a wide view: when the whole view leaves doubt, the part it seems to be in is
 *  looked at again enlarged, else the middle. make(side, part) with part = {x, y, w, h} as shares of the picture. */
export async function closer(ref, make) {
  const ok = (c) => c.n >= 8 && c.cover >= 0.44, whole = { x: 0, y: 0, w: 1, h: 1 }; let best = { n: 0, cover: 0, area: 0 };
  const see = async (part) => {
    for (const [a, side] of [[ref.a, 420], [ref.b, 320]]) {
      const b = await make(side, part), c = compare(a, b); if (c.n > best.n || ok(c)) best = c; if (ok(c)) return null;
      if (c.n >= 6 && c.M) { const M = c.M, at = [[0, 0], [a.w, 0], [0, a.h], [a.w, a.h]].map(([x, y]) => [part.x + (part.w * (M[0] * x + M[1] * y + M[2])) / b.w, part.y + (part.h * (M[3] * x + M[4] * y + M[5])) / b.h]), X = at.map((p) => p[0]), Y = at.map((p) => p[1]), pw = (Math.max(...X) - Math.min(...X)) * 0.08, ph = (Math.max(...Y) - Math.min(...Y)) * 0.08;
        const x = Math.max(0, Math.min(...X) - pw), y = Math.max(0, Math.min(...Y) - ph), w = Math.min(1, Math.max(...X) + pw) - x, h = Math.min(1, Math.max(...Y) + ph) - y; if (w > 0.05 && h > 0.05 && w * h < 0.7 * part.w * part.h) return { x, y, w, h }; }
    }
    return undefined;
  };
  let next = await see(whole); if (next === undefined) next = await see({ x: 0.2, y: 0.2, w: 0.6, h: 0.6 }); if (next) await see(next);
  return best;
}
export const inliers = (a, b) => compare(a, b).n;
export function compare(a, b) {
  const none = { n: 0, cover: 0, area: 0 }; if (a.n < 6 || b.n < 6) return none;
  const m = [], q = a.n <= 900 && b.n <= 900 ? quick() : null;
  if (q) { q.a.set(a.d); q.b.set(b.d); const n = q.x.twin(a.n, b.n); for (let k = 0; k < n; k++) { const i = q.near[2 * k], j = q.near[2 * k + 1]; m.push([a.xy[2 * i], a.xy[2 * i + 1], b.xy[2 * j], b.xy[2 * j + 1]]); } return settle(m, a, b); }
  for (let i = 0; i < a.n; i++) {
    let b1 = -1, b2 = -1, j1 = 0; const o = i * DESC;
    for (let j = 0; j < b.n; j++) { const q = j * DESC; let s = 0; for (let k = 0; k < DESC; k += 4) s += a.d[o + k] * b.d[q + k] + a.d[o + k + 1] * b.d[q + k + 1] + a.d[o + k + 2] * b.d[q + k + 2] + a.d[o + k + 3] * b.d[q + k + 3]; if (s > b1) { b2 = b1; b1 = s; j1 = j; } else if (s > b2) b2 = s; }
    if (2 - 2 * b1 < 0.64 * (2 - 2 * b2)) m.push([a.xy[2 * i], a.xy[2 * i + 1], b.xy[2 * j1], b.xy[2 * j1 + 1]]);
  }
  return settle(m, a, b);
}
/** Which of these matches [x, y, x', y'] agree on one placing of picture a in picture b. */
function settle(m, a, b) {
  const none = { n: 0, mid: 0, cover: 0, area: 0 }; if (m.length < 5) return none;
  // every pair of matches proposes a shift + turn + zoom; the few most points agree with are kept. [a, b, tx, c, d, ty]: x' = a x + b y + tx, y' = c x + d y + ty
  let r = 7; const N = m.length, tries = Math.min(1500, N * (N - 1) / 2), tops = [];
  const agree = ([a1, b1, tx, c1, d1, ty], tol) => { const seen = new Set(), pts = []; for (const e of m) if ((a1 * e[0] + b1 * e[1] + tx - e[2]) ** 2 + (c1 * e[0] + d1 * e[1] + ty - e[3]) ** 2 < tol) { const k = (Math.round(e[0]) << 12) | Math.round(e[1]); if (!seen.has(k)) { seen.add(k); pts.push(e); } } return pts; };
  const rnd = () => (r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let t = 0; t < tries; t++) {
    const p = m[Math.floor(rnd() * N) % N], q = m[Math.floor(rnd() * N) % N], dx = q[0] - p[0], dy = q[1] - p[1], ex = q[2] - p[2], ey = q[3] - p[3], L = dx * dx + dy * dy; if (L < 100) continue;
    const A = (ex * dx + ey * dy) / L, B = (ey * dx - ex * dy) / L, z = Math.sqrt(A * A + B * B); if (z < 0.15 || z > 4) continue;
    const M = [A, -B, p[2] - A * p[0] + B * p[1], B, A, p[3] - B * p[0] - A * p[1]], pts = agree(M, 25);
    if (tops.length < TOP || pts.length > tops[TOP - 1].pts.length) { tops.push({ M, pts }); tops.sort((x, y) => y.pts.length - x.pts.length); if (tops.length > TOP) tops.length = TOP; }
  }
  if (!tops.length) return none;
  // a thing lying at a slant is squeezed one way: let the best few guesses lean and see whether more points fall in place
  let top = tops[0]; for (const g of tops) { let cur = g; for (let k = 0; k < 5; k++) { const M = lean(cur.pts); if (!M) break; const pts = agree(M, 25); if (pts.length <= cur.pts.length) break; cur = { M, pts }; } if (cur.pts.length > top.pts.length) top = cur; }
  const { M: bt, pts: bs } = top, best = bs.length, turn = Math.abs(bt[0] * bt[4] - bt[1] * bt[3]);
  // 4 x 4 grid over the crop: cells with agreeing points / cells that have any points
  const cell = (x, y) => Math.min(3, Math.floor((x / a.w) * 4)) * 4 + Math.min(3, Math.floor((y / a.h) * 4)), any = new Map(); for (let i = 0; i < a.n; i++) { const c = cell(a.xy[2 * i], a.xy[2 * i + 1]); any.set(c, (any.get(c) || 0) + 1); }
  const hit = new Set(bs.map((e) => cell(e[0], e[1]))), full = [...any].filter(([c, k]) => k >= 3 && !a.burnt?.has(c)).length || 1;
  const mid = [5, 6, 9, 10].filter((c) => any.get(c) >= 3 && !a.burnt?.has(c));
  return { n: best, M: bt, mid: mid.length ? mid.filter((c) => hit.has(c)).length / mid.length : 0, cover: Math.min(1, hit.size / full), area: Math.min(1, (turn * a.w * a.h * Math.sqrt(Math.max(a.w / a.h, a.h / a.w))) / (b.w * b.h)), tint: a.rgb && b.rgb && best >= 8 ? tint(a, b, bt) : null };
}
/** Are the colours of the two pictures different where they show the same drawing? A lamp or a phone camera multiplies red, green and blue by
 *  one factor each over the whole picture, so the best three factors are taken out first; what stays is a difference in the print itself.
 *  -> {left: median distance that stays (a/b plane of Lab), gain: how uneven the factors are, 1 = no colour cast, off: how far green strays from midway
 *  between red and blue; daylight against a bulb keeps it near 0}. */
function tint(a, b, [A, B, tx, C, E, ty]) {
  const lin = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; }, f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const at = (p, x, y, r) => { const s = [0, 0, 0]; let n = 0; for (let v = Math.round(y - r); v <= y + r; v++) for (let u = Math.round(x - r); u <= x + r; u++) { if (u < 0 || v < 0 || u >= p.w || v >= p.h) return null; const k = (v * p.w + u) * 4; for (let c = 0; c < 3; c++) s[c] += p.rgb[k + c]; n++; } return s.map((v) => lin(v / n)); };
  const ab = ([R, G, U]) => { const X = f((0.4124 * R + 0.3576 * G + 0.1805 * U) / 0.9505), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * U), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * U) / 1.089); return [500 * (X - Y), 200 * (Y - Z)]; };
  const z = Math.sqrt(Math.abs(A * E - B * C)), P = []; for (let i = 2; i < 14; i++) for (let j = 2; j < 14; j++) { const x = (a.w * (i + 0.5)) / 16, y = (a.h * (j + 0.5)) / 16, p = at(a, x, y, 3), q = at(b, A * x + B * y + tx, C * x + E * y + ty, Math.max(1, 3 * z)); if (p && q) P.push([p, q]); }
  if (P.length < 40) return null;
  const fit = (P) => {
    const g = [0, 1, 2].map((c) => { const r = P.map(([p, q]) => (p[c] + 0.01) / (q[c] + 0.01)).sort((x, y) => x - y); return r[r.length >> 1]; });
    const D = P.map(([p, q]) => { const u = ab(p), v = ab(q.map((e, c) => e * g[c])); return Math.hypot(u[0] - v[0], u[1] - v[1]); }).sort((x, y) => x - y); return { left: D[D.length >> 1], gain: Math.max(...g) / Math.min(...g), off: Math.abs(Math.log(g[1]) - (Math.log(g[0]) + Math.log(g[2])) / 2) };
  };
  // haze (a plastic bag, a dirty lens) adds light everywhere, so even the darkest points are bright: it is taken off the hazier picture first
  let best = fit(P); const lo = [0, 1].map((k) => [0, 1, 2].map((c) => P.map((x) => x[k][c]).sort((x, y) => x - y)[Math.floor(P.length * 0.03)])), k = Math.min(...lo[0]) > Math.min(...lo[1]) ? 0 : 1;
  if (Math.min(...lo[k]) - Math.min(...lo[1 - k]) > 0.02) { const w = fit(P.map((x) => { const y = [...x]; y[k] = x[k].map((v, c) => Math.max(0, v - 0.95 * Math.max(0, lo[k][c] - lo[1 - k][c]))); return y; })); if (w.left < best.left || w.gain < best.gain) best = w; }
  return best;
}

// ---------- a short fingerprint of a picture, so that a table of many thousand things can be looked through on the phone
/** 4 bytes about the picture, then for each of its strongest points 16 bytes for the surroundings (one bit for each of the 128 numbers: above the middle one or not), then 4 bytes for its place. */
export function sign(f, max = 110) {
  const n = Math.min(max, f.n), m = Math.max(f.w, f.h), o = new Uint8Array(4 + n * 20); o[0] = Math.round((255 * f.w) / m); o[1] = Math.round((255 * f.h) / m); for (const c of f.burnt) o[2 + (c >> 3)] |= 1 << (c & 7);
  for (let i = 0; i < n; i++) {
    const d = f.d.subarray(i * DESC, (i + 1) * DESC), mid = Float32Array.from(d).sort()[DESC >> 1], q = 4 + i * 16, z = 4 + n * 16 + i * 4, x = Math.round((65535 * f.xy[2 * i]) / f.w), y = Math.round((65535 * f.xy[2 * i + 1]) / f.h);
    for (let k = 0; k < DESC; k++) if (d[k] > mid) o[q + (k >> 3)] |= 1 << (k & 7); o[z] = x >> 8; o[z + 1] = x & 255; o[z + 2] = y >> 8; o[z + 3] = y & 255;
  }
  return o;
}
/** A fingerprint ready for comparing, as if the picture were `side` pixels long. */
export function unsign(o, side = 420) {
  if (o.byteOffset % 4) o = Uint8Array.from(o); const n = Math.floor((o.length - 4) / 20), m = Math.max(o[0], o[1]) || 1, w = (side * o[0]) / m, h = (side * o[1]) / m;
  return { w, h, n, bits: new Uint32Array(o.buffer, o.byteOffset + 4, n * 4), get burnt() { const b = new Set(); for (let c = 0; c < 16; c++) if (o[2 + (c >> 3)] & (1 << (c & 7))) b.add(c); return b; },
    get xy() { const xy = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const z = 4 + n * 16 + i * 4; xy[2 * i] = ((o[z] * 256 + o[z + 1]) / 65535) * w; xy[2 * i + 1] = ((o[z + 2] * 256 + o[z + 3]) / 65535) * h; } return xy; } };
}
const ones = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };
/** How many of the strongest points of b have a near twin in a: quick, only to choose which pictures are worth a real look. */
export function hint(a, b, na = 80, nb = 40, near = 26) {
  const A = a.bits, B = b.bits, n = Math.min(na, a.n) * 4, m = Math.min(nb, b.n) * 4; let c = 0;
  for (let j = 0; j < m; j += 4) { const p = B[j], q = B[j + 1], r = B[j + 2], s = B[j + 3]; for (let i = 0; i < n; i += 4) { const d = ones(A[i] ^ p) + ones(A[i + 1] ^ q); if (d > near) continue; if (d + ones(A[i + 2] ^ r) + ones(A[i + 3] ^ s) <= near) { c++; break; } } }
  return c;
}
/** compare() for two fingerprints. */
export function compareSigns(a, b) {
  const m = [], p = a.xy, q = b.xy; for (let i = 0; i < a.n; i++) { let b1 = 129, b2 = 129, j1 = 0; for (let j = 0; j < b.n; j++) { const d = ones(a.bits[i * 4] ^ b.bits[j * 4]) + ones(a.bits[i * 4 + 1] ^ b.bits[j * 4 + 1]) + ones(a.bits[i * 4 + 2] ^ b.bits[j * 4 + 2]) + ones(a.bits[i * 4 + 3] ^ b.bits[j * 4 + 3]); if (d < b1) { b2 = b1; b1 = d; j1 = j; } else if (d < b2) b2 = d; } if (b1 < 40 && b1 < 0.8 * b2) m.push([p[2 * i], p[2 * i + 1], q[2 * j1], q[2 * j1 + 1]]); }
  return settle(m, { w: a.w, h: a.h, n: a.n, burnt: a.burnt, xy: p }, b);
}
/** The same thing beyond doubt: seen from both sides, over most of it, and in its middle too, for sister designs share their frame. */
export function twins(a, b) { const p = compareSigns(a, b); if (p.n < 16 || p.cover < 0.6 || p.mid < 0.5) return null; const q = compareSigns(b, a); return q.n < 16 || q.cover < 0.6 || q.mid < 0.5 ? null : { n: Math.min(p.n, q.n), M: p.M }; }
/** Are the colours of picture b different where it shows what a shows? M = where a's points lie in b, both taken as 420 px long. */
export const shade = (a, b, M) => { const z = Math.max(b.w, b.h) / 420; return tint(a, b, M.map((v) => v * z)); };

// ---------- barcode on a box (EAN-13, the kind every Japanese product carries)
const EAN_L = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"].map((s) => [...s].map(Number)), EAN_FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
export const eanOk = (s) => /^\d{13}$/.test(s) && [...s].reduce((a, c, i) => a + c * (i % 2 ? 3 : 1), 0) % 10 === 0;
/** Edge positions of one line of brightness -> [{code, a, b}] (a, b = where on the line). */
function eanLine(v, n) {
  // each point against the darkest and brightest near it, so shade across the box does not matter
  const W = 24, lo = new Float32Array(n), hi = new Float32Array(n), B = Math.ceil(n / W), bl = new Float32Array(B).fill(255), bh = new Float32Array(B);
  for (let i = 0; i < n; i++) { const b = (i / W) | 0; if (v[i] < bl[b]) bl[b] = v[i]; if (v[i] > bh[b]) bh[b] = v[i]; }
  for (let i = 0; i < n; i++) { const b = (i / W) | 0; lo[i] = Math.min(bl[b], bl[Math.max(0, b - 1)], bl[Math.min(B - 1, b + 1)]); hi[i] = Math.max(bh[b], bh[Math.max(0, b - 1)], bh[Math.min(B - 1, b + 1)]); }
  const E = []; let dark = false, prev = 0;
  for (let i = 0; i < n; i++) { const d = hi[i] - lo[i] < 30 ? -1 : (lo[i] + hi[i]) / 2 - v[i], now = d > 0; if (now !== dark) { E.push(i - 1 + (prev === d ? 0.5 : Math.min(1, Math.max(0, prev / (prev - d))))); dark = now; } prev = d; }
  const out = []; // E[even] = a bar starts
  for (let s = 0; s + 59 < E.length; s += 2) {
    const at = (k) => E[s + k], m = (at(59) - at(0)) / 95; if (m < 0.9) continue;
    const near = (k, w, t) => Math.abs(at(k + 1) - at(k) - w * m) < t * m;
    if (![0, 1, 2, 27, 28, 29, 30, 31, 56, 57, 58].every((k) => near(k, 1, 0.75))) continue;
    const digit = (k, sets) => { const w = (at(k + 4) - at(k)) / 7; if (Math.abs(w - m) > 0.25 * m) return null; let best = null, second = 9; for (const g of sets) EAN_L.forEach((p, d) => { let e = 0; for (let j = 0; j < 4; j++) e += Math.abs((at(k + j + 1) - at(k + j)) / w - (g === "G" ? p[3 - j] : p[j])); if (!best || e < best.e) { second = best ? best.e : 9; best = { d, g, e }; } else if (e < second) second = e; }); return best.e < 1.9 && second - best.e > 0.25 ? best : null; };
    const L = [], R = []; for (let i = 0; i < 6; i++) { L.push(digit(3 + i * 4, "LG")); R.push(digit(32 + i * 4, "L")); }
    if ([...L, ...R].some((x) => !x)) continue;
    const f = EAN_FIRST.indexOf(L.map((x) => x.g).join("")), code = f + [...L, ...R].map((x) => x.d).join(""); if (f >= 0 && eanOk(code)) out.push({ code, a: at(0), b: at(59) });
  }
  return out;
}
/** All product barcodes in a grey picture: [{code, x, y, w}] in pixels (middle, length). Any turn of the box; two lines have to agree. */
export function barcodes(g, W, H) {
  const seen = {}, len = Math.ceil(Math.hypot(W, H)), v = new Float32Array(len), r = new Float32Array(len), gap = Math.max(3, Math.round(Math.max(W, H) / 400));
  for (let t = 0; t < 8; t++) {
    const c = Math.cos((t * Math.PI) / 8), s = Math.sin((t * Math.PI) / 8);
    for (let o = -len / 2; o < len / 2; o += gap) {
      let n = 0, x0 = 0, y0 = 0;
      for (let i = 0; i < len; i++) { const p = i - len / 2, x = W / 2 + p * c - o * s, y = H / 2 + p * s + o * c, xi = Math.floor(x), yi = Math.floor(y); if (xi < 0 || yi < 0 || xi >= W - 1 || yi >= H - 1) { if (n) break; continue; } if (!n) { x0 = x; y0 = y; } const fx = x - xi, fy = y - yi, q = yi * W + xi; v[n++] = (g[q] * (1 - fx) + g[q + 1] * fx) * (1 - fy) + (g[q + W] * (1 - fx) + g[q + W + 1] * fx) * fy; }
      if (n < 95) continue; for (let i = 0; i < n; i++) r[i] = v[n - 1 - i];
      for (const [line, back] of [[v, false], [r, true]]) for (const h of eanLine(line, n)) { const m = back ? n - 1 - (h.a + h.b) / 2 : (h.a + h.b) / 2; (seen[h.code] ??= []).push({ x: x0 + m * c, y: y0 + m * s, w: h.b - h.a }); }
    }
  }
  const mid = (l, k) => l.map((p) => p[k]).sort((a, b) => a - b)[l.length >> 1];
  return Object.entries(seen).filter(([, l]) => l.length > 1).map(([code, l]) => ({ code, n: l.length, x: mid(l, "x"), y: mid(l, "y"), w: mid(l, "w") })).sort((a, b) => b.n - a.n);
}
