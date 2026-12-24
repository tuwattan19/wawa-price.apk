// Split a photo of several items on a plain background into bounding boxes. Pure canvas, no external AI.
// Returns boxes in original-image pixels: [{x,y,w,h}], sorted top-to-bottom then left-to-right.
export function splitItems(img, { work = 320, minFrac = 0.01, maxFrac = 0.8 } = {}) {
  const scale = work / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const W = Math.max(1, Math.round((img.naturalWidth || img.width) * scale)), H = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const gray = new Uint8Array(W * H), sat = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    gray[i] = (r * 299 + g * 587 + b * 114) / 1000; sat[i] = mx ? ((mx - mn) * 255) / mx : 0;
  }
  // background = median gray of a 4px border
  const border = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 4 || y < 4 || x >= W - 4 || y >= H - 4) border.push(gray[y * W + x]);
  border.sort((a, b) => a - b); const bg = border[border.length >> 1];
  let mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = Math.abs(gray[i] - bg) > 40 || sat[i] > 60 ? 1 : 0;
  mask = erode(dilate(mask, W, H, 3), W, H, 3); // close
  mask = dilate(erode(mask, W, H, 3), W, H, 3); // open
  // connected components (BFS)
  const seen = new Uint8Array(W * H), boxes = [], stack = [];
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || seen[s]) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, area = 0; stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % W, y = (p - x) / W; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx; if (mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    const frac = area / (W * H);
    if (frac > minFrac && frac < maxFrac) boxes.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  // a blob covering most of the frame that holds other blobs is background/table, not an item
  const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  const kept = boxes.filter((b) => !(b.w * b.h > 0.5 * W * H && boxes.some((o) => o !== b && inside(o, b))));
  boxes.length = 0; boxes.push(...kept);
  const pad = 0.03;
  return boxes.sort((a, b) => (Math.floor(a.y / (H / 4)) - Math.floor(b.y / (H / 4))) || a.x - b.x).map((b) => {
    const p = pad * Math.max(b.w, b.h);
    return { x: Math.max(0, (b.x - p) / scale), y: Math.max(0, (b.y - p) / scale), w: (b.w + 2 * p) / scale, h: (b.h + 2 * p) / scale };
  });
}
function dilate(m, W, H, r) { const o = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (let dy = -r; dy <= r && !v; dy++) for (let dx = -r; dx <= r; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < W && ny < H && m[ny * W + nx]) { v = 1; break; } } o[y * W + x] = v; } return o; }
function erode(m, W, H, r) { const o = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 1; for (let dy = -r; dy <= r && v; dy++) for (let dx = -r; dx <= r; dx++) { const nx = x + dx, ny = y + dy; if (!(nx >= 0 && ny >= 0 && nx < W && ny < H && m[ny * W + nx])) { v = 0; break; } } o[y * W + x] = v; } return o; }

/** Crop box from img to a JPEG blob, longest side <= maxSide */
export function cropToBlob(img, box, maxSide = 600) {
  const s = Math.min(1, maxSide / Math.max(box.w, box.h));
  const c = document.createElement("canvas"); c.width = Math.round(box.w * s); c.height = Math.round(box.h * s);
  c.getContext("2d").drawImage(img, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
}

/** Re-encode a JPEG blob with longest side <= maxSide (Mercari image search wants ~400px). */
export async function shrink(blob, maxSide = 400) {
  const bmp = await createImageBitmap(blob); const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
}
