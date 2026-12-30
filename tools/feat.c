// The heavy loops of feat.js: features() and the nearest-twin search of compare(). Same steps as the plain JavaScript there, four numbers at a time.
// Built by tools/build-feat.sh into web/feat.js as text; the JavaScript stays as the fallback.
#include <wasm_simd128.h>
#define MAXP (424 * 424)
#define S 3
#define DESC 128
#define MAXF 450
#define MAXC 60000
#define P(n) __attribute__((export_name(n)))
typedef float f32; typedef v128_t v4;
f32 gray[MAXP]; static f32 G[6][MAXP], D[5][MAXP], tmp[MAXP], bas[MAXP], line[1024];
static f32 ca[MAXC]; static int cp[MAXC], ord[MAXC]; static short cl[MAXC];
f32 dA[2 * MAXF * DESC], dB[2 * MAXF * DESC], xy[4 * MAXF]; int near[4 * MAXF];
static f32 kern[6][32]; static int krad[6]; static f32 hw[S + 1][33 * 33], dw[S + 1][64 * 64]; static f32 sigs[S + 1]; static int hR[S + 1], dR[S + 1];
P("gray") f32 *pgray(void) { return gray; } P("dA") f32 *pdA(void) { return dA; } P("dB") f32 *pdB(void) { return dB; } P("xy") f32 *pxy(void) { return xy; } P("near") int *pnear(void) { return near; }
P("kern") f32 *pk(int i, int r) { krad[i] = r; return kern[i]; } P("hist") f32 *ph(int l, int r, f32 s) { hR[l] = r; sigs[l] = s; return hw[l]; } P("desc") f32 *pd(int l, int r) { dR[l] = r; return dw[l]; }
static inline f32 fabs_(f32 a) { return __builtin_fabsf(a); } static inline f32 sqrt_(f32 a) { return __builtin_sqrtf(a); }
static f32 at2(f32 y, f32 x) { // within 0.00001 of a turn
  f32 ax = fabs_(x), ay = fabs_(y), mx = ax > ay ? ax : ay, mn = ax > ay ? ay : ax; if (mx == 0) return 0; f32 a = mn / mx, s = a * a;
  f32 r = ((((((-0.0040540580f * s + 0.0218612288f) * s - 0.0559098861f) * s + 0.0964200441f) * s - 0.1390853351f) * s + 0.1994653599f) * s - 0.3332985605f) * s * a + 0.9999993329f * a;
  if (ay > ax) r = 1.57079632679f - r; if (x < 0) r = 3.14159265359f - r; return y < 0 ? -r : r;
}
static void blur(const f32 *src, f32 *out, int w, int h, int ki) {
  const int r = krad[ki], n = 2 * r + 1; const f32 *k = kern[ki];
  for (int y = 0; y < h; y++) { const f32 *s = src + y * w; f32 *t = tmp + y * w; for (int i = 0; i < r; i++) { line[i] = s[0]; line[r + w + i] = s[w - 1]; } __builtin_memcpy(line + r, s, w * 4); int x = 0;
    for (; x + 4 <= w; x += 4) { v4 v = wasm_f32x4_mul(wasm_f32x4_splat(k[r]), wasm_v128_load(line + r + x)); for (int i = 0; i < r; i++) v = wasm_f32x4_add(v, wasm_f32x4_mul(wasm_f32x4_splat(k[i]), wasm_f32x4_add(wasm_v128_load(line + x + i), wasm_v128_load(line + x + n - 1 - i)))); wasm_v128_store(t + x, v); }
    for (; x < w; x++) { f32 v = 0; for (int i = 0; i < n; i++) v += k[i] * line[x + i]; t[x] = v; } }
  for (int y = 0; y < h; y++) { f32 *o = out + y * w; const f32 *rows[64]; for (int i = 0; i < n; i++) { int q = y + i - r; q = q < 0 ? 0 : q >= h ? h - 1 : q; rows[i] = tmp + q * w; } int x = 0;
    for (; x + 4 <= w; x += 4) { v4 v = wasm_f32x4_mul(wasm_f32x4_splat(k[r]), wasm_v128_load(rows[r] + x)); for (int i = 0; i < r; i++) v = wasm_f32x4_add(v, wasm_f32x4_mul(wasm_f32x4_splat(k[i]), wasm_f32x4_add(wasm_v128_load(rows[i] + x), wasm_v128_load(rows[n - 1 - i] + x)))); wasm_v128_store(o + x, v); }
    for (; x < w; x++) { f32 v = 0; for (int i = 0; i < n; i++) v += k[i] * rows[i][x]; o[x] = v; } }
}
static void sort(int n) { for (int g = n / 2; g > 0; g = g == 2 ? 1 : (int)(g / 2.2f)) for (int i = g; i < n; i++) { int v = ord[i], j = i; f32 a = ca[v]; while (j >= g && (ca[ord[j - g]] < a || (ca[ord[j - g]] == a && ord[j - g] > v))) { ord[j] = ord[j - g]; j -= g; } ord[j] = v; } }
static int nd, cn; static f32 cs[72];
static void describe(const f32 *g, int w, int h, int x, int y, int l, f32 scale) {
  f32 hist[36] = {0}, sm[36], top = 0; const f32 sig = sigs[l]; { const int R = hR[l], N = 2 * R + 1; const f32 *W = hw[l];
    for (int dy = -R; dy <= R; dy++) { const int Y = y + dy; if (Y < 1 || Y >= h - 1) continue; for (int dx = -R; dx <= R; dx++) { const int X = x + dx; if (X < 1 || X >= w - 1) continue; const f32 *p = g + Y * w + X; const f32 gx = p[1] - p[-1], gy = p[w] - p[-w];
      int b = (int)((at2(gy, gx) * 0.31830988618f + 1) * 18 + 0.5f); hist[b >= 36 ? b - 36 : b] += sqrt_(gx * gx + gy * gy) * W[(dy + R) * N + dx + R]; } } }
  for (int i = 0; i < 36; i++) { sm[i] = (hist[(i + 35) % 36] + 2 * hist[i] + hist[(i + 1) % 36]) / 4; if (sm[i] > top) top = sm[i]; }
  int dirs = 0;
  for (int i = 0; i < 36 && dirs < 2; i++) {
    if (sm[i] < 0.8f * top || sm[i] < sm[(i + 35) % 36] || sm[i] <= sm[(i + 1) % 36]) continue; dirs++;
    const f32 ang = (i / 18.0f - 1) * 3.14159265359f; const f32 c = cs[2 * i], s = cs[2 * i + 1], cell = 3 * sig; const int rad = dR[l], N = rad + 1; const f32 *W = dw[l]; f32 v[DESC + 16] = {0};
    for (int dy = -rad, a = 0; dy <= rad; dy += 2, a++) { const int Y = y + dy; if (Y < 1 || Y >= h - 1) continue; for (int dx = -rad, b = 0; dx <= rad; dx += 2, b++) {
      const f32 u = (c * dx + s * dy) / cell + 1.5f, t = (-s * dx + c * dy) / cell + 1.5f; if (u <= -1 || t <= -1 || u >= 4 || t >= 4) continue; const int X = x + dx; if (X < 1 || X >= w - 1) continue;
      const f32 *p = g + Y * w + X; const f32 gx = p[1] - p[-1], gy = p[w] - p[-w], mag = sqrt_(gx * gx + gy * gy) * W[a * N + b]; f32 o = (at2(gy, gx) - ang) * 1.27323954474f; if (o < 0) o += 8; if (o < 0) o += 8; if (o >= 8) o -= 8;
      const int u0 = (int)(u + 1) - 1, t0 = (int)(t + 1) - 1, o0 = (int)o; const f32 fu = u - u0, ft = t - t0, fo = o - o0;
      for (int A = 0; A < 2; A++) { const int T = t0 + A; if (T < 0 || T > 3) continue; const f32 wt = mag * (A ? ft : 1 - ft); for (int B = 0; B < 2; B++) { const int U = u0 + B; if (U < 0 || U > 3) continue; const f32 wu = wt * (B ? fu : 1 - fu); f32 *k = v + (T * 4 + U) * 8; k[o0 & 7] += wu * (1 - fo); k[(o0 + 1) & 7] += wu * fo; } } } }
    f32 n = 0; for (int j = 0; j < DESC; j++) n += v[j] * v[j]; n = sqrt_(n); if (n == 0) n = 1; f32 m = 0; for (int j = 0; j < DESC; j++) { v[j] = v[j] / n < 0.2f ? v[j] / n : 0.2f; m += v[j] * v[j]; } m = sqrt_(m); if (m == 0) m = 1;
    f32 *o = dA + nd * DESC; for (int j = 0; j < DESC; j++) o[j] = v[j] / m; xy[2 * nd] = x * scale; xy[2 * nd + 1] = y * scale; nd++;
  }
}
P("cs") f32 *pcs(void) { return cs; }
/** Finds the points of gray (w x h), leaves descriptors in dA and places in xy; returns how many. -1 = too many candidates, use the other way. */
P("run") int run(int w0, int h0) {
  static f32 pyr[MAXP * 4]; f32 *base = bas; int w = w0, h = h0; nd = 0; cn = 0; blur(gray, base, w, h, 0); f32 scale = 1;
  static struct { f32 *g[S + 1]; int w, h; f32 scale; } O[5]; static short co[MAXC]; f32 *store = pyr; int oct = 0;
  for (; (w < h ? w : h) >= 24 && oct < 5; oct++) {
    const int n = w * h; f32 *g[6]; g[0] = base; for (int i = 1; i < 6; i++) { g[i] = G[i]; blur(g[i - 1], g[i], w, h, i); }
    for (int i = 0; i < 5; i++) { int p = 0; for (; p + 4 <= n; p += 4) wasm_v128_store(D[i] + p, wasm_f32x4_sub(wasm_v128_load(g[i + 1] + p), wasm_v128_load(g[i] + p))); for (; p < n; p++) D[i][p] = g[i + 1][p] - g[i][p]; }
    O[oct].w = w; O[oct].h = h; O[oct].scale = scale;
    for (int l = 1; l <= S; l++) {
      __builtin_memcpy(store, g[l], n * 4); O[oct].g[l] = store; store += n;
      const f32 *d = D[l], *up = D[l + 1], *dn = D[l - 1]; const v4 th = wasm_f32x4_splat(0.9f);
      for (int y = 8; y < h - 8; y++) for (int x = 8; x < w - 8; x++) {
        const int p = y * w + x; if (x + 4 <= w - 8 && !wasm_v128_any_true(wasm_f32x4_ge(wasm_f32x4_abs(wasm_v128_load(d + p)), th))) { x += 3; continue; }
        const f32 v = d[p], a = fabs_(v); if (a < 0.9f) continue; const f32 sg = v > 0 ? 1 : -1; int ok = 1;
        for (int dy = -1; ok && dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) { const int q = p + dy * w + dx; if (sg * up[q] >= a || sg * dn[q] >= a || (q != p && sg * d[q] >= a)) { ok = 0; break; } }
        if (!ok) continue;
        const f32 xx = d[p + 1] + d[p - 1] - 2 * v, yy = d[p + w] + d[p - w] - 2 * v, xyv = (d[p + w + 1] - d[p + w - 1] - d[p - w + 1] + d[p - w - 1]) / 4, det = xx * yy - xyv * xyv, tr = xx + yy; if (det <= 0 || tr * tr / det > 12.1f) continue;
        if (cn >= MAXC) return -1; ca[cn] = a; cp[cn] = p; cl[cn] = l; co[cn] = oct; ord[cn] = cn; cn++;
      }
    }
    const int nw = w >> 1, nh = h >> 1; const f32 *src = g[S]; for (int y = 0; y < nh; y++) for (int x = 0; x < nw; x++) bas[y * nw + x] = src[y * 2 * w + x * 2]; w = nw; h = nh; scale *= 2;
  }
  sort(cn); for (int i = 0; i < cn && i < MAXF; i++) { const int c = ord[i], o = co[c]; describe(O[o].g[cl[c]], O[o].w, O[o].h, cp[c] % O[o].w, cp[c] / O[o].w, cl[c], O[o].scale); }
  return nd;
}
/** For each point of A its best twin in B, when it is clearly better than the second best: pairs in near, returns how many. */
P("twin") int twin(int na, int nb) {
  int m = 0; for (int i = 0; i < na; i++) { const f32 *a = dA + i * DESC; f32 b1 = -1, b2 = -1; int j1 = 0;
    for (int j = 0; j < nb; j++) { const f32 *b = dB + j * DESC; v4 p = wasm_f32x4_splat(0), q = p, r = p, s = p; for (int k = 0; k < DESC; k += 16) { p = wasm_f32x4_add(p, wasm_f32x4_mul(wasm_v128_load(a + k), wasm_v128_load(b + k))); q = wasm_f32x4_add(q, wasm_f32x4_mul(wasm_v128_load(a + k + 4), wasm_v128_load(b + k + 4))); r = wasm_f32x4_add(r, wasm_f32x4_mul(wasm_v128_load(a + k + 8), wasm_v128_load(b + k + 8))); s = wasm_f32x4_add(s, wasm_f32x4_mul(wasm_v128_load(a + k + 12), wasm_v128_load(b + k + 12))); }
      p = wasm_f32x4_add(wasm_f32x4_add(p, q), wasm_f32x4_add(r, s)); const f32 v = wasm_f32x4_extract_lane(p, 0) + wasm_f32x4_extract_lane(p, 1) + wasm_f32x4_extract_lane(p, 2) + wasm_f32x4_extract_lane(p, 3); if (v > b1) { b2 = b1; b1 = v; j1 = j; } else if (v > b2) b2 = v; }
    if (2 - 2 * b1 < 0.64f * (2 - 2 * b2)) { near[2 * m] = i; near[2 * m + 1] = j1; m++; } }
  return m;
}
