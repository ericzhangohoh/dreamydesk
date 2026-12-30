// Finds the apps, widgets and Dock in an iPad Home Screen screenshot.
//
// Every iPad page is one grid of equal cells, mirrored about the middle of the screen. An app sits in the centre of its cell and a
// widget fills 1, 2, 4 or 8 cells. So the whole page votes on where the grid is first, and only then is each cell looked at.
// That holds up on busy wallpapers, where hunting for single squares does not.

const { min, max, round, floor, ceil, abs } = Math;
export const SHORT = 820;                  // pictures are examined with their short side at this size, about one pixel per point
const SIDE = 0.27;                         // part of each side taken up by the rounded corner

/// Edge strength along straight lines. A line only counts for what it adds over the lines just outside it, which cancels busy wallpaper.
function lines(px, w, h) {
  const flat = new Float32Array((w + 1) * h), upright = new Float32Array(w * (h + 1));
  const H = new Float32Array(w * h), V = new Float32Array(w * h), D = new Float32Array(w * h), E = new Float32Array(w * h);   // down, right, and both diagonals
  const step = (a, b) => max(abs(px[a] - px[b]), abs(px[a + 1] - px[b + 1]), abs(px[a + 2] - px[b + 2]));
  // What counts as an edge depends on the wallpaper: little on a plain dark one, a lot on a photo of leaves.
  const seen = new Uint32Array(256);
  let total = 0;
  for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) { const o = (y * w + x) * 4; seen[max(step(o - 4, o + 4), step(o - w * 4, o + w * 4))]++; total++; }
  let common = 0;
  for (let n = 0; common < 255 && n + seen[common] < total * 0.6; common++) n += seen[common];
  const full = min(100, max(14, common * 2.2));
  const diff = (a, b) => min(1, step(a, b) / full);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = i * 4, r = w * 4;
    if (y > 0 && y < h - 1) H[i] = diff(o - r, o + r);
    if (x > 0 && x < w - 1) V[i] = diff(o - 4, o + 4);
    if (y > 0 && y < h - 1 && x > 0 && x < w - 1) { D[i] = diff(o - r - 4, o + r + 4); E[i] = diff(o - r + 4, o + r - 4); }
    flat[y * (w + 1) + x + 1] = flat[y * (w + 1) + x] + H[i];
    upright[(y + 1) * w + x] = upright[i] + V[i];
  }
  const F = (x0, x1, y) => y < 0 || y >= h ? 0 : (flat[y * (w + 1) + x1] - flat[y * (w + 1) + x0]) / (x1 - x0);
  const U = (x, y0, y1) => x < 0 || x >= w ? 0 : (upright[y1 * w + x] - upright[y0 * w + x]) / (y1 - y0);
  // `out` is -1 when the outside of the box lies towards zero.
  const across = (x0, x1, y, out, gap) => max(F(x0, x1, y), F(x0, x1, y - 1), F(x0, x1, y + 1)) - 0.45 * (F(x0, x1, y + out * gap) + F(x0, x1, y + out * gap * 2));
  const along = (x, y0, y1, out, gap) => max(U(x, y0, y1), U(x - 1, y0, y1), U(x + 1, y0, y1)) - 0.45 * (U(x + out * gap, y0, y1) + U(x + out * gap * 2, y0, y1));
  // The strongest of a point and its neighbours along the direction (dx, dy), less what lies further out.
  const point = (map, x, y, dx, dy, gap) => {
    x = round(x); y = round(y);
    const at = k => { const q = x + dx * k, t = y + dy * k; return q < 0 || t < 0 || q >= w || t >= h ? 0 : map[t * w + q]; };
    return max(at(0), at(1), at(-1)) - 0.45 * (at(gap) + at(gap * 2));
  };
  /// How much of the four rounded corners of radius r is there. Names under an app and stripes inside it can pass for its sides, but never for these.
  const corners = (x, y, bw, bh, r, gap) => {
    let sum = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const cx = sx < 0 ? x : x + bw, cy = sy < 0 ? y : y + bh, a = r * 0.076, b = r * 0.617, m = r * 0.293;
      sum += point(V, cx - sx * a, cy - sy * b, sx, 0, gap) + point(H, cx - sx * b, cy - sy * a, 0, sy, gap) + point(sx === sy ? D : E, cx - sx * m, cy - sy * m, sx, sy, max(2, round(gap * 0.7)));
    }
    return max(0, sum / 12);
  };
  return { w, h, F, U, across, along, corners };
}

/// How well a rounded box fits: all four sides should show, and one weak side is forgiven.
function box(e, x, y, w, h, gap, corner = SIDE) {
  x = round(x); y = round(y); w = round(w); h = round(h);
  if (x < 1 || y < 1 || x + w >= e.w - 1 || y + h >= e.h - 1) return 0;
  const c = max(2, round(min(w, h) * corner));
  const t = e.across(x + c, x + w - c, y, -1, gap), b = e.across(x + c, x + w - c, y + h, 1, gap);
  const l = e.along(x, y + c, y + h - c, -1, gap), r = e.along(x + w, y + c, y + h - c, 1, gap);
  const low = min(t, b, l, r);
  const sides = max(0, (t + b + l + r - low) / 3 * 0.65 + low * 0.35);
  return sides < 0.1 ? 0 : sides * min(1, 0.25 + 0.95 * e.corners(x, y, w, h, min(w, h) * (corner === SIDE ? 0.24 : 0.15), gap));
}

const half = (px, w, h) => {
  const W = w >> 1, H = h >> 1, out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    const o = (y * 2 * w + x * 2) * 4 + c;
    out[(y * W + x) * 4 + c] = (px[o] + px[o + 4] + px[o + w * 4] + px[o + w * 4 + 4]) / 4;
  }
  return [out, W, H];
};

/// Votes for the grid at half size. Returns the few best guesses in full-size units.
function guessGrids(e, bottom) {
  const { w } = e, mid = w / 2, guesses = [];
  for (let s = 26; s <= 56; s++) {
    // Best fit for a tile at each spot, allowing one pixel of slack.
    const T = new Float32Array(w * bottom), c = round(s * SIDE);
    for (let y = 14; y + s < bottom; y++) for (let x = 2; x + s < w - 2; x++) {
      const t = e.F(x + c, x + s - c, y), b = e.F(x + c, x + s - c, y + s);
      if (t + b < 0.3 && t + b + e.U(x, y + c, y + s - c) < 0.5) continue;
      T[y * w + x] = box(e, x, y, s, s, 4);
    }
    const at = (x, y) => max(T[y * w + x], T[y * w + x + 1], T[(y + 1) * w + x], T[(y + 1) * w + x + 1]);
    for (let n = 3; n <= 8; n++) for (let p = ceil(s * 1.35); p <= s * 3.1; p += 0.5) {
      const width = (n - 1) * p + s;
      if (width > w * 0.95 || width < w * 0.5) continue;
      const rows = new Float32Array(bottom);
      for (let y = 14; y + s < bottom - 1; y++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += max(0, at(round(mid + (i - (n - 1) / 2) * p - s / 2) - 0, y) - 0.16);
        rows[y] = sum;
      }
      // The strongest rows that do not overlap give a quick estimate.
      const best = [], copy = rows.slice();
      for (let k = 0; k < 6; k++) {
        let y = 0; for (let i = 1; i < bottom; i++) if (copy[i] > copy[y]) y = i;
        if (copy[y] < 0.12) break;
        best.push([y, copy[y]]); copy.fill(0, max(0, y - floor(s * 1.2)), y + ceil(s * 1.2));
      }
      if (best.length) guesses.push({ s, n, p, rows, quick: best.reduce((t, b) => t + b[1], 0) - n * 0.02 });
    }
  }
  guesses.sort((a, b) => b.quick - a.quick);
  // Fit evenly spaced rows to the best of them.
  const out = [];
  for (const g of guesses.slice(0, 60)) {
    let top = { v: 0 };
    for (let py = ceil(g.s * 1.45); py <= g.s * 3.1; py += 0.5) for (let y0 = 14; y0 < 14 + py; y0++) {
      let v = 0, used = 0;
      for (let y = y0; y + g.s < bottom - 1; y += py) { const r = g.rows[round(y)]; v += r; if (r > 0.12) used++; }
      v += abs(py - g.p) <= 1 ? 0.12 : 0;                                 // pages with widgets have square cells
      if (used === 1 && abs(py - g.p) > 1) v -= 1;
      if (v > top.v) top = { v, py, y0 };
    }
    if (top.v) out.push({ s: g.s * 2, n: g.n, px: g.p * 2, py: top.py * 2, y0: top.y0 * 2, v: top.v });
  }
  return out.sort((a, b) => b.v - a.v);
}

/// Letters under an app: many short upright strokes in the middle, few beside it.
function name(e, x, y, s) {
  const band = (x0, x1) => { let t = 0, n = 0; for (let q = round(x0); q < x1; q++) { t += e.U(q, round(y + s + 7), min(e.h, round(y + s + 19))); n++; } return n ? t / n : 0; };
  return max(0, band(x + s * 0.25, x + s * 0.75) - band(x - s * 0.38, x - s * 0.2) * 0.5 - band(x + s * 1.2, x + s * 1.38) * 0.5);
}

function findDock(e, s, w, h) {
  // A row of equally tall tiles near the bottom edge.
  let row = { v: 0 };
  for (const size of [s, s - 1, s + 1, s - 2, s + 2]) for (let y = h - round(size * 1.9); y + size < h - 6; y++) {
    const hits = [];
    let v = 0;
    for (let x = 4; x + size < w - 4; x++) { const t = box(e, x, y, size, size, 7); if (t > 0.24) hits.push([t, x]); }
    hits.sort((a, b) => b[0] - a[0]);
    const kept = [];
    for (const [t, x] of hits) if (kept.every(k => abs(k - x) > size * 1.08)) { kept.push(x); v += t - 0.12; }
    if (v > row.v) row = { v, y, size, xs: kept.sort((a, b) => a - b) };
  }
  if (!row.xs) return null;
  // Its icons stand shoulder to shoulder; anything further off is wallpaper.
  const { y, size } = row, runs = [[]];
  for (const x of row.xs) { const run = runs[runs.length - 1]; if (run.length && x - run[run.length - 1] > size * 1.9) runs.push([x]); else run.push(x); }
  const middle = run => abs((run[0] + run[run.length - 1] + size - w) / 2) / size, xs = runs.sort((a, b) => (b.length - middle(b)) - (a.length - middle(a)))[0];
  if (xs.length < 2) return null;
  const reach = max(w / 2 - xs[0], xs[xs.length - 1] + size - w / 2);
  // It is centred, and leaves the same margin above and below its icons, so opposite sides are measured together.
  const span = [round(w / 2 - reach + size * 0.3), round(w / 2 + reach - size * 0.3)], c = round(size * 0.12);
  let pad = { v: 0.12, d: size * 0.24 }, wide = { v: 0.12, d: size * 0.24 };
  for (let d = size * 0.1; d <= size * 0.5; d += 0.5) {
    const v = e.across(span[0], span[1], round(y - d), -1, 6) + (y + size + d < h - 2 ? e.across(span[0], span[1], round(y + size + d), 1, 6) : 0);
    if (v > pad.v) pad = { v, d };
  }
  for (let d = size * 0.1; d <= size * 1.6; d += 0.5) {
    const v = e.along(round(w / 2 - reach - d), y + c, y + size - c, -1, 6) + e.along(round(w / 2 + reach + d), y + c, y + size - c, 1, 6) - max(0, d / size - 0.5) * 0.3;
    if (v > wide.v) wide = { v, d };
  }
  const top = y - pad.d, bottom = min(h - 1, y + size + pad.d);
  return { x: w / 2 - reach - wide.d, y: top, w: (reach + wide.d) * 2, h: bottom - top };
}

/// Cell pitch and widget size by portrait screen size, from Apple's Human Interface Guidelines. These hold on pages laid out for widgets.
const IPADS = [[768, 1024, 140, 120], [744, 1133, 140, 120], [810, 1080, 148, 124], [820, 1180, 164, 136], [834, 1112, 156, 132], [834, 1194, 164, 136], [834, 1210, 164, 136],
  [954, 1373, 188, 162], [970, 1389, 188, 162], [1024, 1366, 196, 160], [1032, 1376, 196, 160], [1192, 1590, 224, 188]];

/// `px` is RGBA, `w` by `h`, with the short side at SHORT. Boxes come back in the same pixels, with the grid they sit on.
export function detect(px, w, h) {
  const e = lines(px, w, h), small = lines(...half(px, w, h)), limit = h - 100;
  const tries = [], free = guessGrids(small, floor((h - 96) / 2));
  for (const g of free) if (tries.length < 6 && !tries.some(t => abs(t.px - g.px) < 5 && abs(t.py - g.py) < 5 && abs(t.y0 - g.y0) < 6 && abs(t.s - g.s) < 6)) tries.push(g);
  // Pages with few apps say little about their grid, so also try the ones this shape of iPad is known to use.
  const shape = max(w, h) / min(w, h), pitches = [...new Set(IPADS.filter(([a, b]) => abs(b / a / shape - 1) < 0.012).map(([a, , p]) => round(p / a * SHORT * 2) / 2))];
  for (const p of pitches) for (const n of w > h ? [6] : [4]) {
    const seeds = [];
    for (const ratio of [0.42, 0.45, 0.48]) for (let y0 = 30; y0 < 30 + p; y0 += 3) {
      const g = { s: round(p * ratio), n, px: p, py: p, y0 };
      seeds.push({ ...g, v: total(e, g, limit) });
    }
    seeds.sort((a, b) => b.v - a.v);
    tries.push(seeds[0], ...seeds.slice(1).filter(q => abs(q.y0 - seeds[0].y0) > 12).slice(0, 1));
  }
  let best = null;
  for (const g of tries) {
    const fit = refine(e, g, limit), found = readCells(e, fit, limit);
    if (!best || found.v > best.v) best = { ...found, fit };
  }
  if (!best || !best.boxes.length) return { boxes: [], dock: findDock(e, 68, w, h), grid: null };
  const dock = findDock(e, best.fit.s, w, h);
  const { boxes, grid } = readCells(e, best.fit, dock ? dock.y - 4 : h - 90);
  return { boxes, dock, grid };
}

/// A quick measure of how much of the page a grid explains.
function total(e, g, limit) {
  const { s, px, py, n } = g, mid = e.w / 2, a = px * 0.83;
  let v = 0;
  for (let y = g.y0; y + s < limit; y += py) for (let i = 0; i < n; i++) {
    const x = mid + (i - (n - 1) / 2) * px, c = y + s / 2;
    v += max(0, box(e, x - s / 2, y, s, s, 7) - 0.16, box(e, x - a / 2, c - a / 2, a, a, 7, 0.16) - 0.25);
    if (i + 1 < n) v += max(0, box(e, x - a / 2, c - a / 2, px + a, a, 7, 0.16) - 0.25) * 2 + max(0, box(e, x - a / 2, c - a / 2, px + a, py + a, 7, 0.16) - 0.25) * 4;
  }
  return v;
}

/// Slides and stretches a guess at full size until it fits as tightly as it can.
function refine(e, g, limit) {
  const square = abs(g.px - g.py) < g.px * 0.03, value = (s, px, py, y0) => total(e, { s, px, py, y0, n: g.n }, limit);
  if (square) g = { ...g, py: g.px };
  let q = { s: g.s, px: g.px, py: g.py, y0: g.y0 }, v = value(q.s, q.px, q.py, q.y0);
  for (const step of [2, 1, 0.5]) for (let again = true, turns = 0; again && turns < 12; turns++) {
    again = false;
    for (const [ds, dx, dy, d0] of [[1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0], [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1], [1, 0, 0, -0.5], [-1, 0, 0, 0.5], [0, 0, 1, -2], [0, 0, -1, 2], [0, 1, 0, -2], [0, -1, 0, 2]]) {
      if (square && dy) continue;                                         // square cells stay square
      const t = { s: q.s + ds * max(1, step), px: q.px + dx * step, py: q.py + (square ? dx : dy) * step, y0: q.y0 + d0 * step }, u = value(t.s, t.px, t.py, t.y0);
      if (u > v + 1e-6) { v = u; q = t; again = true; }
    }
  }
  return { ...q, n: g.n, v };
}

/// Decides what is in each cell.
function readCells(e, g, limit) {
  const { s, px, py, n } = g, mid = e.w / 2, square = abs(px - py) < px * 0.05;
  let first = g.y0;
  while (first - py > 22) first -= py;
  const xs = Array.from({ length: n }, (_, i) => mid + (i - (n - 1) / 2) * px), ys = [];
  for (let y = first; y + s < limit; y += py) ys.push(y + s / 2);
  // How far a widget reaches beyond its cell's app is the same everywhere on a page, so it is chosen once.
  const spans = [[4, 2], [2, 2], [2, 1], [1, 1]].filter(([a]) => a <= n);
  const at = (i, j, nx, ny, a) => box(e, xs[i] - a / 2, ys[j] - a / 2, (nx - 1) * px + a, (ny - 1) * py + a, 7, nx * ny > 1 || a > 90 ? 0.16 : SIDE);
  let size = { v: 0, a: px * 0.83 };
  for (let a = px * 0.76; a <= px * 0.9; a += 1) {
    let v = 0;
    for (let j = 0; j < ys.length; j++) for (let i = 0; i < n; i++) for (const [nx, ny] of spans) if (i + nx <= n && j + ny <= ys.length) v += max(0, at(i, j, nx, ny, a) - 0.3) * nx * ny;
    if (v > size.v) size = { v, a };
  }
  const a = size.a, boxes = [], taken = ys.map(() => new Array(n).fill(false));
  const app = ys.map(y => xs.map(x => box(e, x - s / 2, y - s / 2, s, s, 7)));
  const words = ys.map(y => xs.map(x => name(e, x - s / 2, y - s / 2, s)));
  // Between two separate neighbours both facing sides show; inside one big widget at most one of them does, by chance.
  const c = a * 0.18, seamX = (i, j) => min(e.along(round(xs[i] + a / 2), round(ys[j] - a / 2 + c), round(ys[j] + a / 2 - c), 1, 5), e.along(round(xs[i + 1] - a / 2), round(ys[j] - a / 2 + c), round(ys[j] + a / 2 - c), -1, 5));
  const seamY = (i, j) => min(e.across(round(xs[i] - a / 2 + c), round(xs[i] + a / 2 - c), round(ys[j] + a / 2), 1, 5), e.across(round(xs[i] - a / 2 + c), round(xs[i] + a / 2 - c), round(ys[j + 1] - a / 2), -1, 5));
  const wide = ys.map(() => false);
  let sum = 0;
  // The second pass looks again, less strictly, at what is left beside the widgets already found: see-through ones barely show.
  for (const bar of [square ? 0.24 : 0.34, square ? 0.1 : 0.2]) for (const [nx, ny] of spans) for (let j = 0; j + ny <= ys.length; j++) for (let i = 0; i + nx <= n; i++) {
    let free = true, apps = 0, seam = 0;
    for (let q = j; q < j + ny; q++) for (let p = i; p < i + nx; p++) {
      free &&= !taken[q][p]; apps += app[q][p];
      if (p + 1 < i + nx) seam = max(seam, seamX(p, q));
      if (q + 1 < j + ny) seam = max(seam, seamY(p, q));
    }
    const v = at(i, j, nx, ny, a), cells = nx * ny;
    if (bar <= 0.2 && !wide.some((b, q) => q >= j && q < j + ny && b)) continue;
    if (!free || v < bar || seam > v * 0.6 || apps / cells > v * 1.15) continue;
    boxes.push({ x: xs[i] - a / 2, y: ys[j] - a / 2, w: (nx - 1) * px + a, h: (ny - 1) * py + a });
    sum += max(0, v - 0.16) * cells;
    for (let q = j; q < j + ny; q++) { taken[q].fill(true, i, i + nx); if (bar > 0.2) wide[q] = true; }
  }
  // Names only help where this page shows them.
  const sure = [];
  ys.forEach((_, j) => xs.forEach((_, i) => { if (!taken[j][i] && app[j][i] > 0.4) sure.push(words[j][i]); }));
  sure.sort((p, q) => p - q);
  const usual = sure.length > 3 ? sure[sure.length >> 1] : 0;
  ys.forEach((y, j) => xs.forEach((x, i) => {
    if (taken[j][i]) return;
    const named = usual > 0.07 && words[j][i] > usual * 0.5;
    if (app[j][i] > (named ? 0.1 : 0.22)) { boxes.push({ x: x - s / 2, y: y - s / 2, w: s, h: s }); sum += max(0, app[j][i] - 0.16); }
  }));
  return { boxes, grid: { xs, ys, s, a }, v: sum };
}
