// The player's own Home Screen: finds the apps and the Dock in a screenshot, and cuts them out so the scene can run behind them.
// Boxes are {x, y, w, h} in screenshot pixels, measured from the top left. Nothing here leaves the device.

const { min, max, round, floor, abs } = Math;
const SHORT = 820;                         // screenshots are examined at this size, about one pixel per screen point

// MARK: Finding icons

/// Edge strength with prefix sums, so the average along any straight line costs two lookups.
function edges(px, w, h) {
  const across = new Float32Array((w + 1) * h), down = new Float32Array(w * (h + 1));   // horizontal edges summed along x, vertical ones along y
  const diff = (a, b) => min(1, max(abs(px[a] - px[b]), abs(px[a + 1] - px[b + 1]), abs(px[a + 2] - px[b + 2])) / 36);
  const H = new Float32Array(w * h), V = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const o = (y * w + x) * 4;
    H[y * w + x] = diff(o - w * 4, o + w * 4); V[y * w + x] = diff(o - 4, o + 4);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) across[y * (w + 1) + x + 1] = across[y * (w + 1) + x] + H[y * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) down[(y + 1) * w + x] = down[y * w + x] + V[y * w + x];
  return {
    w, h,
    flat: (x0, x1, y) => (across[y * (w + 1) + x1] - across[y * (w + 1) + x0]) / (x1 - x0),
    upright: (x, y0, y1) => (down[y1 * w + x] - down[y0 * w + x]) / (y1 - y0),
  };
}

/// How much a box looks like a rounded tile: edges along the straight part of each side, forgiving one weak side.
function score(e, x, y, bw, bh, floorScore = 0) {
  if (x < 1 || y < 1 || x + bw >= e.w - 1 || y + bh >= e.h - 1) return 0;
  const cx = floor(bw * 0.27), cy = floor(bh * 0.27);
  const top = e.flat(x + cx, x + bw - cx, y), bottom = e.flat(x + cx, x + bw - cx, y + bh);
  if (top + bottom < floorScore) return 0;
  const left = e.upright(x, y + cy, y + bh - cy), right = e.upright(x + bw, y + cy, y + bh - cy);
  const low = min(top, bottom, left, right);
  return (top + bottom + left + right - low) / 3 * 0.65 + low * 0.35;
}

/// Non-overlapping square tiles of one size between two heights, best first.
function tiles(e, s, y0, y1, bar) {
  const found = [];
  for (let y = max(1, y0); y + s < min(e.h - 1, y1); y++) for (let x = 1; x + s < e.w - 1; x++) {
    const v = score(e, x, y, s, s, 0.7);
    if (v > bar) found.push({ x, y, w: s, h: s, v });
  }
  found.sort((a, b) => b.v - a.v);
  const kept = [];
  for (const f of found) if (kept.every(k => abs(k.x - f.x) > s * 0.9 || abs(k.y - f.y) > s * 0.9)) kept.push(f);
  return kept;
}

const groups = (values, slack) => {
  const out = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    const g = out[out.length - 1];
    if (g && v - g[g.length - 1] <= slack) g.push(v); else out.push([v]);
  }
  return out.map(g => ({ at: g[g.length >> 1], n: g.length }));
};

/// Keeps tiles that line up with others, since icons sit on a grid and stray matches do not.
function aligned(list) {
  const lines = (k, i) => list.filter((o, j) => j !== i && abs(o[k] - list[i][k]) <= 3).length;
  return list.filter((t, i) => lines('y', i) + lines('x', i) >= (list.length >= 4 ? 2 : 1));
}

function bestSize(e, y0, y1, bar) {
  let best = { total: 0, list: [], s: 0 };
  for (let s = 48; s <= 118; s += 2) {
    const list = aligned(tiles(e, s, y0, y1, bar)), total = list.reduce((t, k) => t + k.v - bar * 0.8, 0);
    if (total > best.total) best = { total, list, s };
  }
  for (const s of [best.s - 1, best.s + 1]) if (best.s) {
    const list = aligned(tiles(e, s, y0, y1, bar)), total = list.reduce((t, k) => t + k.v - bar * 0.8, 0);
    if (total > best.total) best = { total, list, s };
  }
  return best;
}

export function findFurniture(image) {
  const k = SHORT / min(image.width, image.height), w = round(image.width * k), h = round(image.height * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, w, h);
  const e = edges(g.getImageData(0, 0, w, h).data, w, h);

  // The Dock's icons sit just above the bottom edge; everything else is the grid.
  const dockTop = h - 150, bar = 0.5;
  const low = bestSize(e, dockTop, h, bar);
  const row = groups(low.list.map(t => t.y), 3).sort((a, b) => b.n - a.n)[0];
  const dockIcons = row && row.n >= 2 ? low.list.filter(t => abs(t.y - row.at) <= 3) : [];
  let dock = null;
  if (dockIcons.length) {
    const s = low.s, y = row.at, x0 = min(...dockIcons.map(t => t.x)), x1 = max(...dockIcons.map(t => t.x)) + s;
    // The Dock's own outline is the strongest long edge just outside its icons.
    const seek = (from, to, f, fallback) => {
      let best = fallback, v = 0.22;
      for (let i = round(from); i <= to; i++) { const t = f(i); if (t > v) { v = t; best = i; } }
      return best;
    };
    const mid = [floor(x0 + s * 0.2), floor(x1 - s * 0.2)], side = [floor(y + s * 0.2), floor(y + s * 0.8)];
    const top = seek(y - s * 0.5, y - 4, i => e.flat(mid[0], mid[1], i), y - s * 0.2);
    const bottom = seek(y + s + 4, min(h - 2, y + s * 1.5), i => e.flat(mid[0], mid[1], i), min(h, y + s * 1.2));
    const left = seek(max(1, x0 - s * 0.5), x0 - 4, i => e.upright(i, side[0], side[1]), x0 - s * 0.2);
    const right = seek(x1 + 4, min(w - 2, x1 + s * 0.5), i => e.upright(i, side[0], side[1]), x1 + s * 0.2);
    dock = { x: left, y: top, w: right - left, h: bottom - top };
  }

  const gridEnd = dock ? floor(dock.y) : h - 20;
  const main = bestSize(e, 24, gridEnd, bar), s = main.s;
  let boxes = main.list;
  if (boxes.length >= 4) {
    const cols = groups(boxes.map(t => t.x), 3).map(t => t.at), rows = groups(boxes.map(t => t.y), 3).map(t => t.at);
    const step = list => { const d = list.slice(1).map((v, i) => v - list[i]).filter(v => v > s * 1.1); return d.length ? min(...d) : 0; };
    const px = step(cols), py = step(rows), hits = (a, b) => a.x < b.x + b.w - 6 && b.x < a.x + a.w - 6 && a.y < b.y + b.h - 6 && b.y < a.y + a.h - 6;
    const near = (x, y, bw, bh, bar) => {
      let best = null;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const v = score(e, x + dx, y + dy, bw, bh);
        if (v > bar && v > (best?.v ?? 0)) best = { x: x + dx, y: y + dy, w: bw, h: bh, v };
      }
      return best;
    };
    // Faint icons in line with clear ones.
    for (const y of rows) for (const x of cols) {
      const spot = { x, y, w: s, h: s };
      if (boxes.some(b => hits(b, spot))) continue;
      const f = near(x, y, s, s, 0.33);
      if (f) boxes.push(f);
    }
    // Widgets cover several cells.
    if (px && py) for (const [nx, ny] of [[4, 4], [4, 2], [2, 4], [2, 2]]) for (const x of cols) for (const y of rows) {
      const bw = round((nx - 1) * px + s), bh = round((ny - 1) * py + s);
      let f = null;
      for (let grow = -round(s * 0.2); grow <= s * 0.35; grow += 2) for (let taller = -round(s * 0.2); taller <= s * 0.35; taller += 2) {
        const W = bw + grow, H = bh + taller, t = score(e, x - round(grow / 2), y, W, H, 0.7);
        if (t > (f?.v ?? 0.55)) f = { x: x - round(grow / 2), y, w: W, h: H, v: t };
      }
      if (f && !boxes.some(b => hits(b, f) && b.v > f.v && b.w > s)) boxes = [...boxes.filter(b => !hits(b, f)), f];
    }
  }
  const back = b => ({ x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k });
  return { boxes: boxes.map(back), dock: dock && back(dock) };
}

// MARK: Layers

const rounded = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, min(r, w / 2, h / 2)); };
export const usual = boxes => boxes.length ? boxes.map(b => min(b.w, b.h)).sort((a, b) => a - b)[floor(boxes.length * 0.3)] : 0;

/// Fits the screenshot to the window and returns the wallpaper layer, the icon layer and the boxes in scene coordinates.
export function buildLayers(shot, W, H, ratio) {
  const { image, boxes, dock } = shot;
  const make = () => Object.assign(document.createElement('canvas'), { width: round(W * ratio), height: round(H * ratio) });
  const back = make(), front = make(), g = back.getContext('2d'), f = front.getContext('2d', { willReadFrequently: true });
  // Fill the window, keeping the Dock at the bottom edge.
  const k = max(W / image.width, H / image.height), ox = (W - image.width * k) / 2, oy = H - image.height * k;
  g.scale(ratio, ratio); f.scale(ratio, ratio);
  g.imageSmoothingQuality = f.imageSmoothingQuality = 'high';
  g.drawImage(image, ox, oy, image.width * k, image.height * k);
  // The real clock is drawn over the page, so paint out the one in the screenshot.
  const unit = 820 / min(image.width, image.height), strip = 28 / unit;
  if (oy > -strip * k) {
    const y = floor(strip), bottom = oy + strip * k;
    g.drawImage(image, 0, y, image.width, 2, ox, 0, image.width * k, bottom + 0.5);
  }

  const place = b => ({ x: ox + b.x * k, y: oy + b.y * k, w: b.w * k, h: b.h * k });
  const size = usual(boxes) * k;
  const cut = (b, r) => { f.save(); rounded(f, b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, r); f.clip(); f.drawImage(image, ox, oy, image.width * k, image.height * k); f.restore(); };
  const spots = boxes.map(b => { const p = place(b); p.r = min(p.w, p.h) > size * 1.4 ? size * 0.3 : min(p.w, p.h) * 0.225; return p; });
  for (const b of spots) { label(f, image, b, { ox, oy, k }, ratio); cut(b, b.r); }
  let d = null;
  if (dock) { d = place(dock); d.r = d.h * 0.3; cut(d, d.r); }
  const flip = b => ({ x: b.x, y: H - b.y - b.h, w: b.w, h: b.h, r: b.r });
  return { back, front, boxes: spots.map(flip), dock: d && flip(d), unit: size || 64 };
}

/// Lifts the white name below an icon off the wallpaper, so snow and trees pass behind the letters too.
function label(f, image, b, { ox, oy, k }, ratio) {
  const x = b.x - 14, y = b.y + b.h + 2, w = b.w + 28, h = 20, pw = round(w * ratio), ph = round(h * ratio);
  const c = Object.assign(document.createElement('canvas'), { width: pw, height: ph }), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, (x - ox) / k, (y - oy) / k, w / k, h / k, 0, 0, pw, ph);
  const d = g.getImageData(0, 0, pw, ph), px = d.data, light = [];
  for (let i = 0; i < px.length; i += 16) light.push(min(px[i], px[i + 1], px[i + 2]));
  light.sort((a, b) => a - b);
  const wall = light[light.length >> 1];
  if (wall > 205) return;                                                 // too pale to tell the letters from the wallpaper
  for (let i = 0; i < px.length; i += 4) {
    const v = max(0, (min(px[i], px[i + 1], px[i + 2]) - wall - 25) / (225 - wall));
    px[i] = px[i + 1] = px[i + 2] = 255; px[i + 3] = min(255, v * 255);
  }
  g.putImageData(d, 0, 0);
  f.save();                                                               // keeps white letters readable against snow
  f.shadowColor = 'rgba(22, 34, 80, .8)'; f.shadowBlur = 3 * ratio; f.shadowOffsetY = ratio * 0.5;
  f.drawImage(c, x, y, w, h);
  f.restore();
}

/// The sky shown before any screenshot is chosen.
export function nightSky(W, H, ratio) {
  const c = Object.assign(document.createElement('canvas'), { width: round(W * ratio), height: round(H * ratio) }), g = c.getContext('2d');
  g.scale(ratio, ratio);
  const stops = [[20, 26, 68], [36, 50, 108], [62, 88, 156], [104, 138, 198], [158, 186, 226]], n = 40;
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
    const dither = [0, 0.5, 0.75, 0.25][(x / 3 & 1) + (y / 3 & 1) * 2];
    const t = min(1, floor(y / H * n + dither) / n) * (stops.length - 1), i = min(stops.length - 2, floor(t)), u = t - i;
    g.fillStyle = `rgb(${stops[i].map((v, j) => round(v + (stops[i + 1][j] - v) * u))})`;
    g.fillRect(x, y, 3, 3);
  }
  for (let i = 0; i < W * H / 9000; i++) {
    const r = k => { const v = Math.sin(i * 91.7 + k * 47.3) * 43758.5; return v - floor(v); }, y = floor(r(1) ** 1.6 * H * 0.6 / 3) * 3, x = floor(r(0) * W / 3) * 3;
    g.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * r(2)})`; g.fillRect(x, y, 3, 3);
    if (r(3) > 0.88) { g.fillRect(x - 3, y, 9, 3); g.fillRect(x, y - 3, 3, 9); }
  }
  const mx = floor(W * 0.8 / 3) * 3, my = floor(H * 0.17 / 3) * 3;
  for (let y = -13; y <= 13; y++) for (let x = -13; x <= 13; x++) {
    const d = x * x + y * y, crater = [[-4, -3, 9], [4, 4, 14], [5, -6, 5], [-5, 6, 4]].some(([a, b, r]) => (x - a) ** 2 + (y - b) ** 2 < r);
    if (d <= 170) { g.fillStyle = crater ? '#e4dcc0' : d > 120 && x + y > 6 ? '#e9e0c0' : '#fff6da'; g.fillRect(mx + x * 3, my + y * 3, 3, 3); }
  }
  return c;
}

// MARK: Keeping it on this device

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('dreamydesk', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('shots');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const request = async (mode, f) => {
  const db = await open();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction('shots', mode), r = f(t.objectStore('shots'));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
};
/// `side` is 'wide' or 'tall'. The picture is kept as raw bytes because some Safari versions fail to store Blobs.
export const saveShot = (side, { bytes, type, boxes, dock }) => request('readwrite', s => s.put({ bytes, type, boxes, dock }, side));
export const loadShot = side => request('readonly', s => s.get(side));
export const deleteShots = () => request('readwrite', s => s.clear());

export async function decode(blob) {
  const url = URL.createObjectURL(blob);
  try { return await loadImage(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
/// Waits for `load` rather than decode(), which some browsers put off while the page is in the background.
export const loadImage = src => new Promise((ok, no) => {
  const image = new Image();
  image.onload = () => ok(image); image.onerror = () => no(new Error('图片打不开'));
  image.src = src;
});
