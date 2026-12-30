// The scene: a port of World.swift and Drift.swift from the Mac version.
// Coordinates are screen points with y growing upwards, as on the Mac.

export const PIXEL = 3, CELL = 48, COLUMNS = 20, ROWS = 5;
const BASELINE = 45, PROPS = 4, FOOT = (BASELINE - CELL / 2) * PIXEL;
const DOT = 0, GLOW = 1, SQUARE = 2, GROUND = 3, TILE = 4;
const F = Object.fromEntries(['idle0', 'idle1', 'blink', 'run0', 'run1', 'run2', 'run3', 'windup', 'toss', 'hit', 'cheer0', 'cheer1',
  'carry0', 'carry1', 'carry2', 'carry3', 'build0', 'build1', 'laugh0', 'laugh1'].map((n, i) => [n, i]));
const P = Object.fromEntries(['snowman1', 'snowman2', 'snowman3', 'treeBig', 'treeSmall', 'cabin', 'gift0', 'gift1', 'gift2',
  'flakeS', 'flakeM', 'flakeL', 'bulb0', 'bulb1', 'bulb2', 'bulb3', 'bulb4', 'hoho'].map((n, i) => [n, i]));
const WHITE = [1, 1, 1], DARK = [0.17, 0.13, 0.25], SHADE = [0.79, 0.87, 0.96], RIM = [0.5, 0.63, 0.84];
const { sin, cos, abs, min, max, round, floor, exp, hypot } = Math;
const clamp = (v, lo, hi) => min(max(v, lo), hi);

/// Growable list of sprites, 16 floats each: rect, colour, p, q (see the shader).
export class Sprites {
  constructor() { this.data = new Float32Array(16 * 4096); this.n = 0; }
  clear() { this.n = 0; }
  room(k) {
    if ((this.n + k) * 16 <= this.data.length) return;
    const bigger = new Float32Array(max(this.data.length * 2, (this.n + k) * 16));
    bigger.set(this.data); this.data = bigger;
  }
  add(shape, x, y, w, h, c = WHITE, alpha = 1, rot = 0, sx = 1, additive = 0, q0 = 0, q1 = 0, q2 = 0, q3 = 0) {
    if (alpha <= 0.003) return;
    this.room(1);
    const d = this.data, o = this.n++ * 16;
    d[o] = x; d[o + 1] = y; d[o + 2] = w; d[o + 3] = h;
    d[o + 4] = c[0]; d[o + 5] = c[1]; d[o + 6] = c[2]; d[o + 7] = alpha;
    d[o + 8] = rot; d[o + 9] = sx; d[o + 10] = shape; d[o + 11] = additive;
    d[o + 12] = q0; d[o + 13] = q1; d[o + 14] = q2; d[o + 15] = q3;
  }
  append(block) { this.room(block.length / 16); this.data.set(block, this.n * 16); this.n += block.length / 16; }
  since(start) { return this.data.slice(start * 16, this.n * 16); }
}

const COL = 3;
const noise = (i, seed) => { const v = sin(i * 12.9898 + seed * 78.233) * 43758.5453; return v - floor(v); };

/// A strip of snow in 3-point columns that can be brushed away and slowly grows back.
class Drift {
  constructor(x, bases, full, hanging, start) {
    this.x = x; this.bases = bases; this.full = full; this.hanging = hanging;
    this.h = full.map(v => v * start); this.drawn = null;
  }
  get width() { return this.h.length * COL; }

  /// Snow along the top of a rounded box. `unit` is the size of a normal app icon.
  static box(b, unit, start) {
    const r = b.r, first = r * 0.34, span = b.w - first * 2, n = round(span / COL), k = unit / 64, seed = b.x * 0.37 + b.y * 0.11;
    const bases = [], full = [];
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, x = first + u * span, side = max(0, r - min(x, b.w - x));
      const drop = r - Math.sqrt(max(0, r * r - side * side));            // how far the corner has curved away
      bases.push(b.y + b.h - drop - 3);
      full.push((5 + 8 * sin(Math.PI * u) ** 0.6 + 5 * noise(i >> 1, seed)) * clamp(k, 0.7, 1.4));
    }
    return new Drift(b.x + first, bases, full, false, start);
  }
  static ledge(x, width, y, start) {
    const n = max(1, floor(width / COL)), full = [];
    for (let i = 0; i < n; i++) {
      const edge = min(1, (min(i, n - 1 - i) + 1) / 6);
      full.push((8 + 4 * sin(i * 0.09) + 3 * sin(i * 0.23 + 2) + 2 * noise(i >> 1, 3)) * edge);
    }
    return new Drift(x, new Array(n).fill(y), full, false, start);
  }
  /// `calm` points at both ends stay thin, so the iPad's clock and battery remain readable.
  static fringe(width, y, calm) {
    const n = floor(width / COL) + 1, full = [];
    for (let i = 0; i < n; i++) {
      const roll = 7 + 3 * sin(i * 0.07) + 2.5 * sin(i * 0.19 + 1);
      const cell = floor(i / 13), middle = cell * 13 + 3 + 7 * noise(cell, 5);
      const reach = noise(cell, 9) > 0.45 ? 8 + 16 * noise(cell, 11) : 0;
      const edge = min(i, n - 1 - i) * COL, soft = calm ? clamp((edge - calm) / 60, 0, 1) : 1;
      full.push((roll + max(0, reach * (1 - abs(i - middle) / 2.6))) * soft + 3 * (1 - soft));
    }
    return new Drift(0, new Array(n).fill(y), full, true, 0.8);
  }
  grow(dt) {
    const { h, full } = this;
    for (let i = 0; i < h.length; i++) if (h[i] < full[i]) {
      const before = round(h[i] / COL);
      h[i] = min(full[i], h[i] + full[i] * dt / 22);
      if (round(h[i] / COL) !== before) this.drawn = null;
    }
  }
  /// Clears columns near (px, py) and reports each spot where snow came loose.
  brush(px, py, radius, loose) {
    const first = max(0, Math.trunc((px - radius - this.x) / COL)), last = min(this.h.length - 1, Math.trunc((px + radius - this.x) / COL));
    for (let i = first; i <= last; i++) {
      if (this.h[i] <= 1.5) continue;
      const base = this.bases[i], tip = this.hanging ? base - this.h[i] : base + this.h[i];
      if (py <= min(tip, base) - radius || py >= max(tip, base) + radius) continue;
      loose(this.x + (i + 0.5) * COL, (tip + base) / 2);
      this.h[i] = max(0, this.h[i] - 8);
      this.drawn = null;
    }
  }
  draw(out) {
    if (this.drawn) { out.append(this.drawn); return; }
    const start = out.n, blocks = [];
    for (let i = 0; i < this.h.length; i++) {                             // equal neighbours become one block
      const h = round(this.h[i] / COL) * COL, x = this.x + i * COL;
      if (h < COL) continue;
      const lo = this.hanging ? this.bases[i] - h : this.bases[i], hi = this.hanging ? this.bases[i] : this.bases[i] + h;
      const b = blocks[blocks.length - 1];
      if (b && b.lo === lo && b.hi === hi && abs(b.x + b.w - x) < 0.01) b.w += COL; else blocks.push({ x, w: COL, lo, hi });
    }
    // A soft blue edge first, so white snow still shows on a pale wallpaper.
    for (const b of blocks) out.add(SQUARE, b.x + b.w / 2, (b.lo + b.hi) / 2, b.w + 3, b.hi - b.lo + 3, RIM);
    for (const b of blocks) {
      out.add(SQUARE, b.x + b.w / 2, (b.lo + b.hi) / 2, b.w, b.hi - b.lo);
      out.add(SQUARE, b.x + b.w / 2, b.lo + COL / 2, b.w, COL, SHADE);
    }
    this.drawn = out.since(start);
  }
}

const run = (x, pace) => ({ k: 'run', x, pace }), wait = d => ({ k: 'wait', d }), toss = who => ({ k: 'toss', who });
const cheer = d => ({ k: 'cheer', d }), build = d => ({ k: 'build', d }), laugh = d => ({ k: 'laugh', d }), fall = d => ({ k: 'fall', d });
const hit = d => ({ k: 'hit', d }), hop = () => ({ k: 'hop' }), payback = () => ({ k: 'payback' }), look = x => ({ k: 'look', x }), call = f => ({ k: 'call', f });
const GRAVITY = 700;

/// Pseudo-random value in 0..<1 that depends only on its inputs.
function rnd(i, cycle, k) {
  let h = Math.imul(i + 1, 73856093) ^ Math.imul(cycle + 7, 19349663) ^ Math.imul(k + 3, 83492791);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class World {
  constructor(W, H, { base = 30, calm = 0, seed = (Math.random() * 2 ** 32) >>> 0 } = {}) {
    Object.assign(this, { W, H, base, seed });
    this.time = 40; this.frameTime = 0;
    this.actors = [[0.36, 4], [0.52, 0], [0.60, 9], [0.68, 14]].map(([u, lane], i) => ({
      x: u * W, lane, y: 0, vy: 0, vx: 0, push: 0, right: i === 0, queue: [], clock: 0, stride: 0, frame: 0, tilt: 0, spin: 0,
      held: null, flying: false, knocked: false, carrying: false, released: false, laughing: false, seed: i * 1.7,
    }));
    this.balls = []; this.puffs = []; this.splats = []; this.flakes = [];
    this.snowmanX = W * 0.76; this.snowman = 0; this.snowmanHits = 0; this.gifts = 2; this.rest = 0; this.act = 0;
    this.castVisible = true;
    this.fringe = Drift.fringe(W, H + 1, calm); this.drifts = []; this.dock = null; this.dockRect = null;
    this.hands = new Map();              // fingers on the glass, or a hovering trackpad pointer
    this.recent = null;                  // where the last finger was, so payback snowballs still have a target
  }
  random(a, b) {
    this.seed = (this.seed + 0x6D2B79F5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + ((t ^ (t >>> 14)) >>> 0) / 4294967296 * (b - a);
  }
  chance(p) { return this.random(0, 1) < p; }

  // The same curves as shape 3 in the shader.
  ground(x) { return round((this.base + 9 * sin(x * 0.0061 + 1) + 5 * sin(x * 0.0137 + 4)) / 3) * 3; }
  hill(x) { return round((this.base + 34 + 16 * sin(x * 0.0042 + 2.2) + 7 * sin(x * 0.011 + 0.6)) / 3) * 3; }

  /// Where the player is, or was a moment ago.
  focus() { return this.recent && this.time - this.recent.t < 6 ? this.recent : null; }

  // MARK: Simulation

  update(dt, cast) {
    if (!cast && this.castVisible) for (const a of this.actors) a.held = null;
    if (!cast) for (const h of this.hands.values()) h.actor = null;
    this.castVisible = cast;
    this.time += dt; this.frameTime = dt;
    for (const d of this.drifts) d.grow(dt);
    this.fringe.grow(dt); this.dock?.grow(dt);
    for (const s of this.splats) { s.life -= dt; s.y -= 7 * dt; }
    this.splats = this.splats.filter(s => s.life > 0);
    for (const h of this.hands.values()) if (h.ball) h.ball = min(2.6, h.ball + dt * 1.3);
    if (cast) this.actors.forEach((a, i) => this.step(a, i, dt));
    this.stepBalls(dt);
    for (const p of this.puffs) { p.life -= dt; p.vy -= 520 * dt; p.x += p.vx * dt; p.y += p.vy * dt; }
    this.puffs = this.puffs.filter(p => p.life > 0);
    if (cast && !this.balls.length && this.actors.every(a => !a.queue.length && !a.held && !a.flying)) {
      this.rest -= dt;
      if (this.rest <= 0) { this.nextAct(); this.rest = 1.2; }
    }
  }

  burst(x, y, n, power) {
    for (let k = 0; k < n; k++) {
      const a = this.random(0.1, 3.04), v = this.random(0.3, 1) * power, life = this.random(0.35, 0.8);
      this.puffs.push({ x, y, vx: cos(a) * v, vy: sin(a) * v, life, max: life, size: this.chance(0.3) ? 6 : 3 });
    }
  }
  finish(a) { a.queue.shift(); a.clock = 0; a.released = false; }
  interrupt(a, ...actions) { a.queue.unshift(...actions); a.clock = 0; a.released = false; }

  step(a, i, dt) {
    if (a.held) return this.dangle(a, dt);
    if (a.flying) return this.fly(a, i, dt);
    if (a.y > 0 || a.vy > 0) {
      a.vy -= 1000 * dt; a.y = max(0, a.y + a.vy * dt);
      if (a.y === 0) { a.vy = 0; this.burst(a.x, this.ground(a.x) - a.lane, 4, 70); }
    }
    a.x = clamp(a.x + a.push * dt, 40, this.W - 40);
    a.push *= exp(-6 * dt); a.tilt = 0; a.laughing = false;
    const c = this.focus(), action = a.queue[0];
    if (!action) {
      if (c) a.right = c.x > a.x;                                         // idle characters watch the player
      const t = this.time + a.seed;
      a.frame = t % 3.1 < 0.13 ? F.blink : floor(t * 1.7) % 2 ? F.idle1 : F.idle0;
      return;
    }
    a.clock += dt;
    const t = a.clock, beat = floor(t * 7) % 2 === 0;
    switch (action.k) {
      case 'run': {
        // Slow down for a nearby finger, so a runner can be caught.
        const near = this.hands.size && c && abs(c.x - a.x) < 75 && c.y < this.ground(a.x) + 130;
        const speed = near ? action.pace * 0.3 : action.pace, d = action.x - a.x;
        if (abs(d) <= speed * dt) { a.x = action.x; this.finish(a); return; }
        a.right = d > 0; a.x += (d > 0 ? speed : -speed) * dt;
        const before = floor(a.stride); a.stride += speed * dt / 15;
        const k = floor(a.stride);
        if (k !== before && k % 2 === 0 && speed > 120) this.burst(a.x, this.ground(a.x) - a.lane + 2, 2, 60);
        a.frame = (a.carrying ? F.carry0 : F.run0) + k % 4;
        break;
      }
      case 'wait': a.frame = floor((this.time + a.seed) * 2) % 2 ? F.idle1 : F.idle0; if (t > action.d) this.finish(a); break;
      case 'toss':
        a.right = this.actors[action.who].x > a.x; a.frame = t < 0.32 ? F.windup : F.toss;
        if (t >= 0.32 && !a.released) { a.released = true; this.launch(a, i, action.who); }
        if (t > 0.65) this.finish(a);
        break;
      case 'payback':
        if (!c) { this.finish(a); return; }
        a.right = c.x > a.x; a.frame = t < 0.32 ? F.windup : F.toss;
        if (t >= 0.32 && !a.released) { a.released = true; this.launchAt(a, i, c); }
        if (t > 0.6) this.finish(a);
        break;
      case 'cheer':
        a.frame = beat ? F.cheer0 : F.cheer1;
        if (a.y === 0 && a.vy === 0 && t < action.d - 0.4) a.vy = 210;
        if (t > action.d && a.y === 0) this.finish(a);
        break;
      case 'build':
        a.right = this.snowmanX > a.x; a.frame = floor(t * 5) % 2 ? F.build1 : F.build0;
        this.snowman = min(3, this.snowman + dt / 7);
        if (this.chance(dt * 6)) this.burst(this.snowmanX + (a.right ? -22 : 22), this.ground(this.snowmanX) + this.random(8, 50), 2, 60);
        if (t > action.d) this.finish(a);
        break;
      case 'laugh': a.frame = beat ? F.laugh0 : F.laugh1; a.laughing = i === 0; if (t > action.d) this.finish(a); break;
      case 'fall': {
        a.frame = F.hit;
        const up = clamp((t - action.d + 0.25) / 0.25, 0, 1);
        a.tilt = min(1, t / 0.16) * (1 - up);
        if (t - dt < 0.16 && t >= 0.16) this.burst(a.x + (a.right ? 40 : -40), this.ground(a.x), 16, 190);
        if (t > action.d) this.finish(a);
        break;
      }
      case 'hit': a.frame = F.hit; if (t > action.d) this.finish(a); break;
      case 'hop': if (t <= dt) a.vy = 340; a.frame = F.cheer0; if (t > 0.1 && a.y === 0) this.finish(a); break;
      case 'look': a.right = action.x > a.x; this.finish(a); break;
      case 'call': this.finish(a); action.f(); break;
    }
  }

  hand(a, i) { return { x: a.x + (a.right ? 26 : -26), y: this.ground(a.x) - a.lane + a.y + (i === 0 ? 50 : 40) }; }
  launch(a, i, who) {
    const b = this.actors[who], { x, y } = this.hand(a, i), goal = this.ground(b.x) - b.lane + 34, flight = 0.45 + abs(b.x - x) / 850;
    this.balls.push({ x, y, vx: (b.x - x) / flight, vy: (goal - y) / flight + GRAVITY * flight / 2, from: i, lane: a.lane, size: 1 });
    // Sometimes the target sees it coming and jumps clear.
    if (this.chance(0.3) && b.queue[0]?.k === 'wait') { b.queue.unshift(wait(max(0, flight - 0.3)), hop()); b.clock = 0; }
  }
  launchAt(a, i, c) {
    const { x, y } = this.hand(a, i), flight = 0.4 + hypot(c.x - x, c.y - y) / 1100;
    this.balls.push({ x, y, vx: (c.x - x) / flight, vy: (c.y - y) / flight + GRAVITY * flight / 2, from: i, lane: a.lane, size: 1.2, atCursor: true });
  }

  stepBalls(dt) {
    const kept = [], c = this.focus();
    for (const b of this.balls) {
      if (b.atCursor && c && hypot(c.x - b.x, c.y - b.y) < 20) {
        this.burst(b.x, b.y, 20, 190);
        this.splats.push({ x: b.x, y: b.y, life: 3.2, seed: floor(this.random(0, 9999)) });
        const a = this.actors[b.from];
        if (this.chance(0.7) && !a.held && !a.flying) this.interrupt(a, b.from === 0 ? laugh(1.2) : cheer(1.1));
        continue;
      }
      b.vy -= GRAVITY * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      const i = this.castVisible ? this.actors.findIndex((a, i) => {
        const feet = this.ground(a.x) - a.lane + a.y;
        return i !== b.from && !a.held && !a.flying && abs(a.x - b.x) < (i === 0 ? 24 : 18) + b.size * 3 && b.y > feet + 6 && b.y < feet + (i === 0 ? 82 : 66);
      }) : -1;
      if (i >= 0) { this.burst(b.x, b.y, floor(18 * b.size), 170); this.struck(b, i); continue; }
      if (this.castVisible && this.snowman >= 3 && abs(b.x - this.snowmanX) < 22 && b.y < this.ground(this.snowmanX) + 110) {
        this.burst(b.x, b.y, 14, 150);
        this.snowmanHits += b.size > 1.8 ? 2 : 1;
        if (this.snowmanHits >= 2) { for (const h of [20, 50, 85]) this.burst(this.snowmanX, this.ground(this.snowmanX) + h, 26, 230); this.snowman = 0; }
        continue;
      }
      if (b.y < this.ground(b.x) - b.lane) { this.burst(b.x, this.ground(b.x) - b.lane, floor(9 * b.size), 110); continue; }
      if (b.x > -20 && b.x < this.W + 20) kept.push(b);
    }
    this.balls = kept;
  }

  struck(b, i) {
    const a = this.actors[i];
    if (b.from < 0 && b.size > 1.8) return this.fling(a, b.vx * 0.55, 420);   // a big one from the player sends them flying
    a.right = b.vx < 0; a.push = b.vx > 0 ? 130 : -130; a.clock = 0; a.released = false;
    // A second hit while still reeling replaces the first instead of piling up.
    if (['hit', 'fall', 'hop'].includes(a.queue[0]?.k)) a.queue.shift();
    const reaction = [this.chance(0.22) ? fall(1.3) : hit(0.55)];
    if (b.from < 0) { if (this.chance(0.75) && a.queue.length < 40) reaction.push(payback()); }
    else if (this.chance(0.45) && a.queue.length < 14) reaction.push(toss(b.from));
    a.queue.unshift(...reaction);
    if (b.from < 0) return;
    const thrower = this.actors[b.from];
    if (thrower.queue[0]?.k === 'wait' && this.chance(0.4)) { thrower.queue.unshift(laugh(0.9)); thrower.clock = 0; }
  }

  // MARK: The player's hands

  /// `boxes` are the pictures of apps, folders and widgets; `dock` is the Dock or null.
  setFurniture(boxes, dock, unit) {
    this.drifts = boxes.map(b => Drift.box(b, unit, 0.75));
    this.dockRect = dock;
    this.dock = dock ? Drift.ledge(dock.x + dock.r * 0.5, dock.w - dock.r, dock.y + dock.h - 2, 0.8) : null;
  }

  actorAt(p, reach) {
    if (!this.castVisible) return null;
    let best = null, distance = reach;
    // Front to back, so whoever is drawn on top wins a tie.
    for (const i of [0, 1, 2, 3].sort((a, b) => this.actors[b].lane - this.actors[a].lane)) {
      const a = this.actors[i];
      if (a.held) continue;
      const feet = this.ground(a.x) - a.lane + a.y, half = i === 0 ? 28 : 22, height = i === 0 ? 94 : 80;
      const d = hypot(max(0, abs(p.x - a.x) - half), max(0, feet - p.y, p.y - feet - height));
      if (d < distance) { best = i; distance = d; }
    }
    return best;
  }

  /// A finger lands. `lift` raises a packed snowball above the fingertip so it can be seen.
  press(id, p, { reach = 26, lift = 30, radius = 15 } = {}) {
    const h = { p: { ...p }, next: { ...p }, wx: 0, wy: 0, actor: null, ball: 0, lift, radius, down: true };
    this.hands.set(id, h);
    this.recent = { ...p, t: this.time };
    const i = this.actorAt(p, reach), d = this.dockRect;
    if (i !== null) {
      const a = this.actors[i];
      h.actor = i; h.grip = { x: p.x - a.x, y: p.y - (this.ground(a.x) - a.lane + a.y) };
      Object.assign(a, { held: h, flying: false, spin: 0, clock: 0, released: false });
    } else if (this.castVisible && p.y < this.ground(p.x) && !(d && p.x > d.x && p.x < d.x + d.w && p.y < d.y + d.h)) {
      h.ball = 1; this.burst(p.x, p.y, 7, 90);
    }
  }
  hover(id, p) {
    const h = this.hands.get(id);
    if (h) h.next = { ...p }; else this.hands.set(id, { p: { ...p }, next: { ...p }, wx: 0, wy: 0, actor: null, ball: 0, lift: 0, radius: 9, down: false });
  }
  move(id, p) { const h = this.hands.get(id); if (h) h.next = { ...p }; }

  release(id, cancelled = false) {
    const h = this.hands.get(id);
    if (!h) return;
    this.hands.delete(id);
    const vx = cancelled ? 0 : clamp(h.wx, -1500, 1500), vy = cancelled ? 0 : clamp(h.wy, -1200, 1300);
    if (h.actor !== null) { const a = this.actors[h.actor]; a.held = null; this.fling(a, vx, vy); }
    else if (h.ball && !cancelled) {
      const x = h.next.x, b = { x, y: max(h.next.y + h.lift, this.ground(x) + 6), vx, vy, from: -1, lane: 8, size: h.ball };
      // A plain tap has no flick to it, so aim at whoever is closest.
      if (hypot(vx, vy) < 160) {
        const a = this.actors.reduce((p, q) => abs(q.x - x) < abs(p.x - x) ? q : p), flight = 0.45 + abs(a.x - x) / 900;
        b.vx = (a.x - x) / flight; b.vy = (this.ground(a.x) + 36 - b.y) / flight + GRAVITY * flight / 2;
      }
      this.balls.push(b);
    }
  }

  /// Once per frame, before update(): moves every hand, stirring the air and brushing snow off along the way.
  moveHands(dt) {
    if (dt <= 0) return;
    for (const h of this.hands.values()) {
      const from = h.p, to = h.next; h.p = to;
      const ease = min(1, dt * 18);
      h.wx += ((to.x - from.x) / dt - h.wx) * ease; h.wy += ((to.y - from.y) / dt - h.wy) * ease;
      this.recent = { ...to, t: this.time };
      const distance = hypot(to.x - from.x, to.y - from.y), steps = max(1, floor(distance / 7));
      if (distance <= 0.5 && (h.touched || !h.down)) continue;            // a still finger brushes only where it landed
      h.touched = true;
      const loose = (x, y) => this.loosen(h, x, y);
      for (let k = 1; k <= steps; k++) {
        const x = from.x + (to.x - from.x) * k / steps, y = from.y + (to.y - from.y) * k / steps, r = h.radius;
        this.dock?.brush(x, y, r, loose); this.fringe.brush(x, y, r, loose);
        for (const d of this.drifts) if (x > d.x - r - 2 && x < d.x + d.width + r + 2) d.brush(x, y, r, loose);
      }
    }
  }
  loosen(h, x, y) {
    for (let k = 0; k < 2 && this.puffs.length < 700; k++) {
      const life = this.random(0.5, 1.1);
      this.puffs.push({ x, y, vx: clamp(h.wx, -900, 900) * this.random(0.1, 0.35) + this.random(-40, 40),
        vy: clamp(h.wy, -500, 700) * this.random(0.1, 0.3) + this.random(10, 110), life, max: life, size: this.chance(0.35) ? 6 : 3 });
    }
  }

  fling(a, vx, vy) { Object.assign(a, { flying: true, knocked: false, vx, vy, clock: 0, released: false }); }
  dangle(a, dt) {
    const h = a.held;
    a.laughing = false;
    a.x = clamp(h.p.x - h.grip.x, 20, this.W - 20);
    a.y = max(0, h.p.y - h.grip.y - this.ground(a.x) + a.lane);
    a.spin += (clamp(-h.wx / 900, -0.9, 0.9) + sin(this.time * 9) * 0.08 - a.spin) * min(1, dt * 10);
    a.frame = floor(this.time * 10) % 2 ? F.cheer1 : F.cheer0;
  }
  fly(a, i, dt) {
    a.laughing = false;
    a.vy -= 1300 * dt; a.x += a.vx * dt; a.y += a.vy * dt; a.spin -= a.vx / 110 * dt; a.frame = F.hit;
    if (a.x < 30 || a.x > this.W - 30) {
      a.x = clamp(a.x, 30, this.W - 30); a.vx *= -0.6;
      this.burst(a.x, this.ground(a.x) + a.y + 40, 10, 150);
    }
    // Bowl over anyone in the way.
    this.actors.forEach((o, j) => {
      if (j === i || a.knocked || o.held || o.flying || abs(o.x - a.x) >= 36 || a.y >= 70 || abs(a.vx) <= 260) return;
      a.knocked = true; this.burst(o.x, this.ground(o.x) + 40, 16, 200); this.fling(o, a.vx * 0.6, 330);
    });
    if (a.y > 0) return;
    a.y = 0;
    const impact = -a.vy;
    this.burst(a.x, this.ground(a.x) - a.lane, min(30, 6 + floor(impact / 40)), 90 + impact * 0.18);
    if (impact > 380) { a.vy = impact * 0.36; a.vx *= 0.6; return; }
    const c = this.focus();
    Object.assign(a, { flying: false, vy: 0, push: a.vx * 0.5, spin: 0, right: c ? c.x > a.x : a.right });
    if (a.queue.length < 40) a.queue.unshift(impact > 150 ? fall(1.1) : wait(0.2), payback(), wait(0.25), payback());
  }

  // MARK: Acts

  nextAct() {
    const k = this.act++ % 3;
    if (k === 0) this.fight(); else if (k === 1 && this.snowman < 3) this.buildSnowman(); else this.chase();
  }
  fight() {
    const { W } = this, flip = this.chance(0.5), spots = [0.33, 0.56, 0.64, 0.71];
    this.actors.forEach((a, i) => {
      const x = W * ((flip ? 1 - spots[i] : spots[i]) + this.random(-0.02, 0.02));
      a.queue = [run(x, i === 0 ? 130 : this.random(140, 180)), look(W / 2), wait(this.random(0.1, 1))];
      for (let n = i === 0 ? 7 : 4; n > 0; n--) {
        a.queue.push(toss(i === 0 ? 1 + floor(this.random(0, 3)) : this.chance(0.8) ? 0 : i % 3 + 1), wait(this.random(0.5, 1.5)));
        if (this.chance(0.3)) a.queue.push(run(x + this.random(-50, 50), 150));
      }
      a.queue.push(i === 0 ? laugh(2.4) : cheer(1.6));
    });
  }
  buildSnowman() {
    const X = this.snowmanX = this.W * this.random(0.35, 0.65);
    this.snowman = 0; this.snowmanHits = 0;
    for (const [i, dx] of [[1, -58], [2, 58], [3, -98]])
      this.actors[i].queue = [run(X + dx, this.random(140, 175)), look(X), wait(this.random(0, 0.4)), build(i === 3 ? 6.6 : 7), hop(), cheer(2.6)];
    this.actors[0].queue = [run(X + 190, 95), look(X), wait(6), run(X + 125, 95), laugh(3.2)];
  }
  chase() {
    const { W, actors } = this, k = 1 + floor(this.random(0, 3)), thief = actors[k], santa = actors[0];
    const away = santa.x < W / 2 ? 1 : -1, far = away > 0 ? W * 0.86 : W * 0.16, near = away > 0 ? W * 0.2 : W * 0.8;
    const start = santa.x + away * 45, meet = W * 0.5;
    thief.queue = [run(start, 190), call(() => { thief.carrying = true; this.burst(thief.x, this.ground(thief.x) + 60, 8, 120); }),
      run(far, 205), run(near, 205), run(far, 205), run(meet, 205), call(() => { thief.carrying = false; this.gifts = this.gifts % 5 + 1; }), look(W * 0.8), cheer(2)];
    santa.queue = [wait(abs(start - thief.x) / 190 + 0.2), hop(), run(far - away * 60, 165), run(W * 0.5, 170),
      fall(1.5), run(near + away * 80, 165), run(meet - away * 95, 170), look(meet), laugh(2.6)];
    for (const i of [1, 2, 3]) if (i !== k)
      actors[i].queue = [wait(this.random(0.6, 1.4)), run(far - away * this.random(90, 150), 160), hop(), run(near + away * this.random(100, 180), 170),
        cheer(1.6), run(meet + away * [0, 80, 130, 180][i], 160), look(meet), cheer(1.6)];
  }

  // MARK: Drawing

  /// Draws an atlas cell centred on (x, y).
  tile(out, col, row, x, y, scale = PIXEL, alpha = 1, rot = 0, sx = 1, tint = WHITE) {
    const s = CELL * scale;
    out.add(TILE, round(x * 2) / 2, round(y * 2) / 2, s, s, tint, alpha, rot, sx, 0, col, row, COLUMNS, ROWS);
  }
  prop(out, p, x, feet, tint = WHITE) { this.tile(out, p, PROPS, x, feet + FOOT, PIXEL, 1, 0, 1, tint); }

  /// What belongs behind the app icons.
  drawBack(out, o) {
    out.clear();
    this.snow(out, o.density, false);
    if (o.cast) { this.scenery(out); this.cast(out); }
    if (o.lights) this.lights(out);
    this.snow(out, o.density, true);
  }

  /// What belongs in front of them.
  drawFront(out, o) {
    out.clear();
    if (o.piles) { this.fringe.draw(out); for (const d of this.drifts) d.draw(out); this.dock?.draw(out); }
    if (o.cast) this.actors.forEach((a, i) => { if (a.held || a.flying) this.tumbling(out, a, i); });
    for (const b of this.balls) this.ball(out, b.x, b.y, b.size);
    for (const s of this.splats) this.splat(out, s);
    for (const p of this.puffs) {
      const u = p.life / p.max;
      out.add(SQUARE, p.x, p.y, p.size, p.size, u > 0.5 ? WHITE : [0.86, 0.92, 1], min(1, u * 2));
    }
    for (const h of this.hands.values()) {
      if (h.ball) this.ball(out, h.p.x, h.p.y + h.lift, h.ball);
      const i = h.down || !o.cast ? null : this.actorAt(h.p, 16);
      if (i === null || this.actors[i].flying) continue;
      // With a trackpad, a little arrow marks who can be picked up.
      const a = this.actors[i], top = this.ground(a.x) - a.lane + a.y + (i === 0 ? 112 : 96) + (floor(this.time * 5) % 2 ? 0 : 3);
      [3, 9, 15, 21].forEach((w, k) => out.add(SQUARE, a.x, top + k * 3, w + 6, 6, DARK));
      [3, 9, 15].forEach((w, k) => out.add(SQUARE, a.x, top + 3 + k * 3, w, 3, [1, 0.82, 0.34]));
    }
  }

  ball(out, x, y, size) {
    const r = round(size * 1.5) * 3 + 1.5;
    out.add(SQUARE, x, y, r * 2 + 3, r + 1.5, DARK); out.add(SQUARE, x, y, r + 1.5, r * 2 + 3, DARK); out.add(SQUARE, x, y, r * 2, r * 2, DARK);
    out.add(SQUARE, x, y, r * 2 - 3, r); out.add(SQUARE, x, y, r, r * 2 - 3);
    if (size > 1.5) { out.add(SQUARE, x, y, r * 2 - 9, r * 2 - 9); out.add(SQUARE, x - 3, y - r + 4.5, r, 3, SHADE); }
  }
  splat(out, s) {
    const alpha = min(1, s.life / 0.8), parts = [[27, 15], [15, 27], [21, 21]];
    for (const [w, h] of parts) out.add(SQUARE, s.x, s.y, w + 6, h + 6, [0.62, 0.73, 0.9], alpha * 0.9);
    for (const [w, h] of parts) out.add(SQUARE, s.x, s.y, w, h, WHITE, alpha);
    for (let k = 0; k < 9; k++) {
      const a = rnd(s.seed, k, 0) * 6.28, d = 21 + 15 * rnd(s.seed, k, 1), z = rnd(s.seed, k, 2) > 0.5 ? 6 : 3;
      out.add(SQUARE, s.x + round(cos(a) * d / 3) * 3, s.y + round(sin(a) * d / 3) * 3, z, z, WHITE, alpha);
    }
    for (let k = 0; k < 3; k++) {                                         // drips
      const len = round((3.2 - s.life) * (4 + 6 * rnd(s.seed, k, 3)) / 3) * 3;
      out.add(SQUARE, s.x + (k - 1) * 9, s.y - 12 - len / 2, 3, len + 3, WHITE, alpha);
    }
  }
  tumbling(out, a, i) {
    const y = this.ground(a.x) - a.lane + a.y + 45, reach = FOOT - 45;
    this.tile(out, a.frame, i, a.x - sin(a.spin) * reach, y + cos(a.spin) * reach, PIXEL, 1, a.spin, a.right ? 1 : -1);
  }

  scenery(out) {
    const { W, base, time } = this, far = [0.74, 0.86, 1], top = base + 90;
    for (const [u, d] of [[0.215, 6], [0.255, 0], [0.44, 3], [0.66, 4], [0.70, 0], [0.97, 2]]) this.prop(out, P.treeSmall, W * u, this.hill(W * u) - 8 - d, far);
    out.add(GROUND, W / 2, top / 2, W, top, WHITE, 1, 0, 1, 0, base, 1, time);

    const cabinX = W * 0.105, cabinY = this.ground(cabinX) - 3;
    for (let k = 0; k < 6; k++) {                                         // chimney smoke
      const u = (time * 0.16 + k / 6) % 1, size = round((6 + u * 15) / 3) * 3;
      out.add(SQUARE, cabinX + 33 + sin(u * 5 + time * 0.4) * 9 + u * 26, cabinY + 122 + u * 95, size, size, [0.93, 0.96, 1], 0.6 * (1 - u));
    }
    this.prop(out, P.treeSmall, W * 0.035, this.ground(W * 0.035) + 2);
    this.prop(out, P.cabin, cabinX, cabinY);
    out.add(GLOW, cabinX - 22, cabinY + 29, 190, 160, [1, 0.72, 0.28], 0.42 + 0.05 * sin(time * 5) + 0.04 * sin(time * 8.3), 0, 1, 0.6);

    const treeX = W * 0.885, treeY = this.ground(treeX) - 2;
    this.prop(out, P.treeBig, treeX, treeY);
    const lamps = [[-14, 28, [1, 0.85, 0.3]], [15, 40, [1, 0.35, 0.3]], [-6, 62, [0.4, 0.7, 1]], [8, 84, [1, 0.6, 0.3]]];
    lamps.forEach(([dx, dy, c], k) => out.add(GLOW, treeX + dx, treeY + dy, 66, 66, c, 0.45 * (0.5 + 0.5 * sin(time * 2.4 + k * 1.6)), 0, 1, 0.8));
    out.add(GLOW, treeX + 2, treeY + 104, 100, 100, [1, 0.88, 0.45], 0.5 + 0.2 * sin(time * 2), 0, 1, 0.7);

    out.add(GROUND, W / 2, top / 2, W, top, WHITE, 1, 0, 1, 0, base, 0, time);
    [-66, 60, -34, 96, 28].slice(0, this.gifts).forEach((dx, k) =>
      this.prop(out, P.gift0 + k % 3, treeX + dx, this.ground(treeX + dx) - 8 - k % 2 * 5));
  }

  shadow(out, x, y, w) { out.add(DOT, x, y, w, 11, [0.25, 0.37, 0.62], 0.42, 0, 1, 0, 0.55); }
  cast(out) {
    if (this.snowman > 0.05) {
      const g = this.ground(this.snowmanX) + 2;
      this.shadow(out, this.snowmanX, g + 1, 66);
      this.prop(out, this.snowman < 1.2 ? P.snowman1 : this.snowman < 2.4 ? P.snowman2 : P.snowman3, this.snowmanX, g);
    }
    for (const i of [0, 1, 2, 3].sort((a, b) => this.actors[a].lane - this.actors[b].lane)) {
      const a = this.actors[i], feet = this.ground(a.x) - a.lane, dir = a.right ? 1 : -1;
      this.shadow(out, a.x, feet + 1, (i === 0 ? 66 : 48) * (1 - min(a.y / 140, 0.5)));
      if (a.held || a.flying) continue;                                   // drawn in front of the icons instead
      // Falling tips the figure around its feet and lands it on its face.
      const angle = -dir * a.tilt * 1.45, lift = a.tilt * (i === 0 ? 30 : 20);
      this.tile(out, a.frame, i, a.x - sin(angle) * FOOT, feet + a.y + lift + cos(angle) * FOOT, PIXEL, 1, angle, dir);
    }
    const s = this.actors[0];
    if (s.laughing) this.tile(out, P.hoho, PROPS, s.x + 45, this.ground(s.x) + 118 + (floor(this.time * 7) % 2 ? 0 : 3));
  }

  /// Each flake is a function of (index, time), so the sky is full from the first frame.
  snow(out, density, pass) {
    const { W, H, time, frameTime: dt } = this, n = floor(430 * density * W * H / (1512 * 982));
    for (let i = this.flakes.length; i < n; i++)
      this.flakes.push({ near: rnd(i, 0, 0) ** 2, phase: rnd(i, 0, 1), rate: 0.35 + 0.5 * rnd(i, 0, 3), turn: rnd(i, 0, 4) * 6.28, ox: 0, oy: 0, vx: 0, vy: 0 });
    const drag = exp(-1.6 * dt), settle = exp(-0.35 * dt), span = H + 60, stir = min(1, dt * 5);
    for (let i = 0; i < n; i++) {
      const k = this.flakes[i], near = k.near;
      if ((near > 0.35) !== pass) continue;
      const v = time * (26 + near * 60) / span + k.phase, c = floor(v), f = v - c;
      let x = rnd(i, c, 2) * (W + 200) - 150 + f * 90 + sin(time * k.rate + k.turn) * (12 + 20 * near), y = H + 30 - f * span;
      for (const h of this.hands.values()) {                              // a moving hand stirs the air around it
        if (hypot(h.wx, h.wy) <= 60) continue;
        const d = hypot(h.p.x - x - k.ox, h.p.y - y - k.oy);
        if (d < 130) { k.vx += h.wx * (1 - d / 130) * stir; k.vy += h.wy * (1 - d / 130) * stir; }
      }
      k.vx *= drag; k.vy *= drag;
      k.ox = (k.ox + k.vx * dt) * settle; k.oy = (k.oy + k.vy * dt) * settle;
      x += k.ox; y += k.oy;
      if (near < 0.12) out.add(SQUARE, x, y, 2, 2, WHITE, 0.6);
      else if (near < 0.45) this.tile(out, P.flakeS, PROPS, x, y, 1.5 + near, 0.85);
      else if (near < 0.8) this.tile(out, P.flakeM, PROPS, x, y, 2, 0.92);
      else this.tile(out, P.flakeL, PROPS, x, y, 2, 0.95);
    }
  }

  lights(out) {
    const { W, time } = this, colors = [[1, 0.3, 0.27], [1, 0.8, 0.3], [0.3, 0.9, 0.45], [0.32, 0.62, 1], [0.7, 0.45, 1]];
    const top = this.H, swags = max(3, round(W / 300)), span = W / swags;
    const wire = x => { const u = x / span - floor(x / span); return round((top - 4 * 34 * u * (1 - u)) / 3) * 3; };
    for (let k = 0; k <= floor(W / 3); k++) { const x = k * 3 + 1.5; out.add(SQUARE, x, wire(x), 3, 5, [0.08, 0.3, 0.2]); }
    for (let b = 0, n = swags * 7; b < n; b++) {
      const x = (b + 0.5) * W / n, y = wire(x), on = 0.5 + 0.5 * sin(time * 1.8 + (b % 5) * 1.2566), t = 0.65 + 0.35 * on;
      out.add(GLOW, x, y - 14, 90, 90, colors[b % 5], 0.2 + 0.6 * on, 0, 1, 0.7);
      this.tile(out, P.bulb0 + b % 5, PROPS, x, y - 14, 2.5, 1, 0, 1, [t, t, t]);
    }
  }
}
