// "Is this listing photo the same print/object as my crop?" Plain-JS SIFT-style matching, no library.
// features(gray, w, h) -> {n, xy, d}; compare(a, b) -> {n: points that agree on one shift+turn+zoom,
// cover: share of the crop those points spread over, area: share of the listing photo the item fills, a long thin thing counted more, as it never fills one}.
const S = 3, SIG = 1.6, DESC = 128;

function blur(src, w, h, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 2.5)), k = new Float32Array(r * 2 + 1); let s = 0;
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp(-i * i / (2 * sigma * sigma));
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) { let v = 0; if (x >= r && x < w - r) for (let i = -r; i <= r; i++) v += k[i + r] * src[o + x + i]; else for (let i = -r; i <= r; i++) v += k[i + r] * src[o + Math.min(w - 1, Math.max(0, x + i))]; tmp[o + x] = v; } }
  for (let i = -r; i <= r; i++) { const c = k[i + r]; for (let y = 0; y < h; y++) { const o = y * w, q = Math.min(h - 1, Math.max(0, y + i)) * w; for (let x = 0; x < w; x++) out[o + x] += c * tmp[q + x]; } }
  return out;
}

export function features(gray, w, h, max = 450) {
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
  // cells of the 4 x 4 grid burnt out by a lamp or a shiny sleeve: nothing can be seen there, so nothing is asked of them
  const burnt = new Set(), hot = new Float32Array(16), all = new Float32Array(16); for (let y = 0; y < H0; y += 2) for (let x = 0; x < W0; x += 2) { const c = Math.min(3, Math.floor((y / H0) * 4)) * 4 + Math.min(3, Math.floor((x / W0) * 4)); all[c]++; if (gray[y * W0 + x] > 248) hot[c]++; }
  for (let c = 0; c < 16; c++) if (hot[c] > 0.3 * all[c]) burnt.add(c);
  return { w: W0, h: H0, burnt, n: ds.length, xy: Float32Array.from(xy), d };
}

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
export const inliers = (a, b) => compare(a, b).n;
export function compare(a, b) {
  const none = { n: 0, cover: 0, area: 0 }; if (a.n < 6 || b.n < 6) return none;
  const m = [];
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
