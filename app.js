import { World, Sprites } from './world.js';
import { Renderer } from './renderer.js';
import { findFurniture, buildLayers, nightSky, usual, saveShot, loadShot, deleteShots, decode, loadImage, DETECTOR } from './desktop.js';

const $ = id => document.getElementById(id), canvas = $('scene');
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
const settings = { cast: true, piles: true, lights: false, awake: false, density: 1, ...JSON.parse(localStorage.getItem('settings') || '{}') };
const shots = {};                          // 'wide' and 'tall': { image, bytes, type, boxes, dock }
let renderer, world, W = 0, H = 0, ratio = 1, last = 0, hasOverlay = false;
const back = new Sprites(), front = new Sprites();
const side = () => W >= H ? 'wide' : 'tall';

// MARK: Scene

function rebuild() {
  W = canvas.clientWidth; H = canvas.clientHeight; ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio);
  const shot = shots[side()], layers = shot && buildLayers(shot, W, H, ratio);
  renderer.setPicture('back', layers ? layers.back : nightSky(W, H, ratio));
  hasOverlay = !!layers;
  if (layers) renderer.setPicture('front', layers.front);
  const dock = layers?.dock, before = world;
  // The cast stands just above the Dock, as on the Mac.
  world = new World(W, H, { base: dock ? dock.y + dock.h + 34 : 62, calm: standalone ? 170 : 0 });
  if (before) world.time = before.time;
  if (layers) world.setFurniture(layers.boxes, dock, layers.unit);
}

function draw() {
  const { gl } = renderer;
  gl.viewport(0, 0, canvas.width, canvas.height);
  renderer.drawPicture('back');
  world.drawBack(back, settings); renderer.drawSprites(back, W, H);
  if (hasOverlay) renderer.drawPicture('front');
  world.drawFront(front, settings); renderer.drawSprites(front, W, H);
}
function advance(dt) { world.moveHands(dt); world.update(dt, settings.cast); }
function frame(now) {
  requestAnimationFrame(frame);
  if (last && now - last < 12) return;     // 60 a second is plenty, also on 120 Hz screens
  const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
  last = now;
  advance(dt); draw();
}

// MARK: Touch

const at = e => ({ x: e.clientX, y: H - e.clientY });
const fine = e => e.pointerType !== 'touch';
canvas.addEventListener('pointerdown', e => {
  if (!$('menu').hidden) { showMenu(false); return; }
  if (e.button > 0) return;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  world.press(e.pointerId, at(e), fine(e) ? { reach: 16, lift: 0, radius: 9 } : undefined);
});
canvas.addEventListener('pointermove', e => { if (fine(e) && !e.buttons) world.hover(e.pointerId, at(e)); else world.move(e.pointerId, at(e)); });
canvas.addEventListener('pointerup', e => { world.move(e.pointerId, at(e)); world.release(e.pointerId); });
canvas.addEventListener('pointercancel', e => world.release(e.pointerId, true));
canvas.addEventListener('pointerleave', e => { if (!world.hands.get(e.pointerId)?.down) world.hands.delete(e.pointerId); });
for (const name of ['contextmenu', 'gesturestart', 'dblclick', 'selectstart']) document.addEventListener(name, e => e.preventDefault());

// MARK: Menu

let noteTimer;
function note(text, seconds = 4) {
  clearTimeout(noteTimer);
  $('note').textContent = text; $('note').hidden = !text;
  if (text && seconds) noteTimer = setTimeout(() => { $('note').hidden = true; }, seconds * 1000);
}
function showMenu(on) { $('menu').hidden = !on; $('open').setAttribute('aria-expanded', on); if (on) refresh(); }
function refresh() {
  for (const b of document.querySelectorAll('[data-setting]')) b.setAttribute('aria-checked', settings[b.dataset.setting]);
  for (const b of document.querySelectorAll('[data-density]')) b.setAttribute('aria-checked', +b.dataset.density === settings.density);
  $('have').textContent = [shots.wide && '横屏 ✓', shots.tall && '竖屏 ✓'].filter(Boolean).join('  ');
  $('adjust').hidden = !shots[side()]; $('forget').hidden = !shots.wide && !shots.tall;
  $('awake').hidden = !('wakeLock' in navigator);
}
function save() { localStorage.setItem('settings', JSON.stringify(settings)); refresh(); }
$('open').onclick = () => showMenu($('menu').hidden);
for (const b of document.querySelectorAll('[data-setting]')) b.onclick = () => { settings[b.dataset.setting] = !settings[b.dataset.setting]; save(); keepAwake(); };
for (const b of document.querySelectorAll('[data-density]')) b.onclick = () => { settings.density = +b.dataset.density; save(); };

let lock = null;
async function keepAwake() {
  try {
    if (settings.awake && !lock && !document.hidden) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
    else if (!settings.awake && lock) await lock.release();
  } catch {}
}
document.addEventListener('visibilitychange', () => { last = 0; if (!document.hidden) keepAwake(); });

// MARK: Screenshots

const pick = () => { showMenu(false); $('file').click(); };
$('import').onclick = $('choose').onclick = pick;
$('later').onclick = () => { $('welcome').hidden = true; };
$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) await take(file);
};
async function take(file) {
  note('正在找图标…', 0);
  await new Promise(r => setTimeout(r, 60));                              // let the message appear first
  try {
    const image = await decode(file), which = image.width >= image.height ? 'wide' : 'tall';
    shots[which] = { image, bytes: await file.arrayBuffer(), type: file.type, ...findFurniture(image) };
    $('welcome').hidden = true;
    rebuild();
    let kept = true;
    try { await saveShot(which, shots[which]); } catch { kept = false; }
    if (which === side()) { note(kept ? '' : '这次能用，但截图没能保存，下次要重新导入。'); edit(); }
    else note(which === 'wide' ? '横屏截图已导入，把 iPad 横过来就能看到。' : '竖屏截图已导入，把 iPad 竖过来就能看到。', 6);
  } catch (error) { console.error(error); note('这张图片打不开，请换一张主屏幕截图。', 6); }
}
$('forget').onclick = async () => {
  if (!confirm('删除保存在飘飘桌面里的截图？相册里的原图不受影响。')) return;
  try { await deleteShots(); } catch { note('没能删除，请再试一次。'); return; }
  delete shots.wide; delete shots.tall;
  showMenu(false); rebuild();
};

// MARK: Adjusting where snow lies

let draft = null, drag = null;
const fit = () => { const { image } = shots[side()], k = Math.max(W / image.width, H / image.height); return { k, ox: (W - image.width * k) / 2, oy: H - image.height * k }; };
function edit() { showMenu(false); const s = shots[side()]; draft = { boxes: [...s.boxes], dock: s.dock }; $('editor').hidden = false; $('open').hidden = true; paint(); }
function paint() {
  const { k, ox, oy } = fit(), size = usual(draft.boxes);
  const all = draft.boxes.map(b => [b, Math.min(b.w, b.h) > size * 1.4 || b.w > b.h * 1.3 ? 'box wide' : 'box']);
  if (draft.dock) all.push([draft.dock, 'box wide dock']);
  $('boxes').replaceChildren(...all.map(([b, name]) => {
    const d = document.createElement('div');
    d.className = name; d.box = b;
    Object.assign(d.style, { left: ox + b.x * k + 'px', top: oy + b.y * k + 'px', width: b.w * k + 'px', height: b.h * k + 'px' });
    return d;
  }));
  $('count').textContent = `找到 ${draft.boxes.length} 个图标${draft.dock ? '和 Dock' : ''}。`;
}
/// The grid cell under a screen point, or null when the page's grid is unknown or the point is between cells.
function cellAt(x, y) {
  const { grid } = shots[side()], { k, ox, oy } = fit();
  if (!grid) return null;
  const px = (x - ox) / k, py = (y - oy) / k, near = (list, v) => list.reduce((b, c, i) => Math.abs(c - v) < Math.abs(list[b] - v) ? i : b, 0);
  const i = near(grid.xs, px), j = near(grid.ys, py), reach = grid.a * 0.62;
  return Math.abs(grid.xs[i] - px) < reach && Math.abs(grid.ys[j] - py) < reach ? { i, j } : null;
}
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function put(b) { draft.boxes = [...draft.boxes.filter(o => !overlaps(o, b)), b]; }
$('adjust').onclick = edit;
$('editor').addEventListener('pointerdown', e => {
  if (e.target.closest('#bar') || drag) return;
  const mark = document.createElement('div');
  mark.className = 'box new';
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, hit: e.target.box, mark };
  $('editor').setPointerCapture(e.pointerId);
});
$('editor').addEventListener('pointermove', e => {
  if (drag?.id !== e.pointerId) return;
  const w = Math.abs(e.clientX - drag.x), h = Math.abs(e.clientY - drag.y);
  if (!drag.mark.isConnected && Math.max(w, h) > 14) $('boxes').append(drag.mark);
  drag.rect = { x: Math.min(e.clientX, drag.x), y: Math.min(e.clientY, drag.y), w, h };
  Object.assign(drag.mark.style, { left: drag.rect.x + 'px', top: drag.rect.y + 'px', width: w + 'px', height: h + 'px' });
});
$('editor').addEventListener('pointerup', e => {
  if (drag?.id !== e.pointerId) return;
  const { rect: r, hit, mark } = drag, { k, ox, oy } = fit();
  drag = null;
  if (mark.isConnected) {
    const { grid } = shots[side()], b = { x: (r.x - ox) / k, y: (r.y - oy) / k, w: r.w / k, h: r.h / k };
    const from = cellAt(r.x, r.y), to = cellAt(r.x + r.w, r.y + r.h);
    if (r.w > r.h * 2.5 && r.h > 24 && r.y + r.h > H - 45) draft.dock = b;  // a long box along the bottom edge is the Dock
    else if (from && to && (from.i !== to.i || from.j !== to.j)) {        // from one cell to another: a widget covering both
      const h = grid.a / 2, x = grid.xs[from.i] - h, y = grid.ys[from.j] - h;
      put({ x, y, w: grid.xs[to.i] + h - x, h: grid.ys[to.j] + h - y });
    } else if (r.w > 24 && r.h > 24) put(b);
  } else if (hit) { if (hit === draft.dock) draft.dock = null; else draft.boxes = draft.boxes.filter(b => b !== hit); }
  else {
    const c = cellAt(e.clientX, e.clientY), { grid } = shots[side()];
    if (c) put({ x: grid.xs[c.i] - grid.s / 2, y: grid.ys[c.j] - grid.s / 2, w: grid.s, h: grid.s });
  }
  paint();
});
$('editor').addEventListener('pointercancel', () => { drag = null; paint(); });
$('done').onclick = async () => {
  const which = side();
  Object.assign(shots[which], draft);
  closeEditor(); rebuild();
  try { await saveShot(which, shots[which]); } catch { note('这次能用，但位置没能保存。'); }
};
function closeEditor() { draft = drag = null; $('editor').hidden = true; $('open').hidden = false; }

// MARK: Start

let resizing;
// Watches the canvas itself: iPadOS can report the wrong window height just after a Home Screen launch.
const resized = () => { clearTimeout(resizing); resizing = setTimeout(() => {
  if (!renderer || (canvas.clientWidth === W && canvas.clientHeight === H)) return;
  if (draft) closeEditor();
  rebuild();
  if ((shots.wide || shots.tall) && !shots[side()]) note(`还没有${side() === 'wide' ? '横屏' : '竖屏'}的截图，可以在菜单里再导入一张。`, 6);
}, 150); };
new ResizeObserver(resized).observe(canvas);

try {
  renderer = new Renderer(canvas, await loadImage('atlas.png'));
  for (const which of ['wide', 'tall']) {
    try {
      const s = await loadShot(which);
      if (!s) continue;
      shots[which] = { ...s, image: await decode(new Blob([s.bytes], { type: s.type })) };
      if (s.detector === DETECTOR) continue;
      Object.assign(shots[which], findFurniture(shots[which].image));     // saved before finding icons got better
      saveShot(which, shots[which]).catch(() => {});
    } catch (error) { console.error(error); }
  }
  rebuild();
  if (!shots.wide && !shots.tall) {
    // Safari and the Home Screen version keep separate storage, so the screenshot has to be added after installing.
    const install = navigator.standalone === false;
    $('first-install').hidden = !install; $('first-shot').hidden = install; $('choose').hidden = install;
    $('welcome').hidden = false;
  }
  refresh(); keepAwake();
  requestAnimationFrame(frame);
} catch (error) { console.error(error); note('雪景没能启动：' + error.message, 0); }

if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
export const debug = { get world() { return world; }, shots, settings, take, advance, draw, rebuild, edit };
