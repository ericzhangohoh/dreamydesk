// The player's own Home Screen: takes a screenshot and cuts its apps and Dock out so the scene can run behind them.
// Boxes are {x, y, w, h} in screenshot pixels, measured from the top left. Nothing here leaves the device.

import { detect, SHORT } from './detect.js';
const { min, max, round, floor } = Math;

/// Goes up when finding icons improves, so screenshots saved earlier are looked at again.
export const DETECTOR = 2;

export function findFurniture(image) {
  const k = SHORT / min(image.width, image.height), w = round(image.width * k), h = round(image.height * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(image, 0, 0, w, h);
  const { boxes, dock, grid } = detect(g.getImageData(0, 0, w, h).data, w, h);
  const back = b => ({ x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k });
  return { boxes: boxes.map(back), dock: dock && back(dock), detector: DETECTOR,
    grid: grid && { xs: grid.xs.map(v => v / k), ys: grid.ys.map(v => v / k), s: grid.s / k, a: grid.a / k } };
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
  const cut = (b, r) => { f.save(); rounded(f, b.x + 1, b.y + 1, b.w - 2, b.h - 2, r); f.clip(); f.drawImage(image, ox, oy, image.width * k, image.height * k); f.restore(); };
  const spots = boxes.map(b => { const p = place(b); p.r = min(p.w, p.h) > size * 1.4 ? size * 0.3 : min(p.w, p.h) * 0.225; return p; });
  for (const b of spots) { if (max(b.w, b.h) < size * 1.4) label(f, image, b, { ox, oy, k }, ratio); cut(b, b.r); }   // widgets go without a name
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
  // Letters are close to pure white; anything duller is wallpaper and must not come along.
  const from = max(wall + 40, 175);
  if (from > 225) return;                                                 // too pale to tell the letters from the wallpaper
  for (let i = 0; i < px.length; i += 4) {
    const v = max(0, (min(px[i], px[i + 1], px[i + 2]) - from) / (245 - from));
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
export const saveShot = (side, { bytes, type, boxes, dock, grid, detector }) => request('readwrite', s => s.put({ bytes, type, boxes, dock, grid, detector }, side));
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
