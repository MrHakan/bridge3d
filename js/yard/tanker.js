/* The product tanker's plan (js/ship-yard.js). */
import { YARD, hull, house, funnel, forward, sternAndSides, bollards, mushroom, stairs, windows, WHITE, CREAM, GREY, DARK, STEEL, YELLOW, ORANGE, SOOT } from './kit.js';
import { landingArea, LANDING_AT, LANDING_FROM_M } from '../helideck.js';
import { FIRE, PIPE, pipe, wheel, ladder, hatchlet, door, flood, pod, raft, casing, spaced } from './gear.js';

/** The landing area of a Suezmax (js/helideck.js), in this plan's metres: her paint is her own size at 274 m. */
const SUEZMAX = 274;
const landingOn = (s, f) => landingArea(f.breadth(s.L * LANDING_AT, s.fb) - 0.18, s.L * LANDING_AT, { scale: SUEZMAX / s.L });
/** `z`, or where it is clear of her landing area, if she has one. */
const free = (s, x, z, margin = 1) => s.landing?.settle(x, z, margin) ?? z;
/** A length along her at `x` (from, to), cut where the landing area lies. */
const runs = (s, x, from, to) => { const g = s.landing, r = g?.reach(x) > 0 ? g.reach(x) + 0.2 : -1; return r < 0 ? [[from, to]] : [[from, g.z - r], [g.z + r, to]].filter(([a, b]) => b > a); };

// Her cargo tanks: six pairs between these two bulkheads (z, m). The catwalk's height over the deck.
const AFT = -52, FORE = 62, PAIRS = 6, TANK = (FORE - AFT) / PAIRS, WALK = 2.82;
/** The cargo lines each side of the middle: their distance from it and their size. */
const RUNS = [[1.75, 0.19], [2.5, 0.23], [3.3, 0.19]];

/** The frames of the deck stand on it: a girder athwart every 3.8 m, and one along her each side. */
function frames(y, s, f) {
  const d = s.fb, n = 30;
  for (let i = 0; i <= n; i++) {
    const z = AFT + (FORE - AFT) * i / n, b = f.breadth(z, d) - 1.7;
    // (As far as her landing area, where the deck is flush.)
    let end = b;
    if (s.landing) for (let x = 0; x < b; x += 0.1) if (s.landing.covers(x, z, 0.1)) { end = x; break; }
    y.box(-b, d, z - 0.07, end, d + 0.42, z + 0.07, s.deckPaint, { faces: end < b ? 'XYzZ' : 'YzZ', foot: 0.55 });
  }
  for (const e of [1, -1]) {
    for (const [p, q] of runs(s, e * 7.4, AFT, FORE - 6)) y.box(e * 7.4 - 0.06, d, p, e * 7.4 + 0.06, d + 0.42, q, s.deckPaint, { faces: 'xXY', foot: 0.55 });
    // The plate along the deck's edge that keeps a spill aboard.
    for (let z = AFT; z < FORE - 1; z += 19) for (const [a, c] of runs(s, e * 15.7, z, z + 19).filter((r) => r[0] < z + 19 && r[1] > z).map((r) => [Math.max(z, r[0]), Math.min(z + 19, r[1])])) { const p = e * (f.breadth(a, d) - 0.75), q = e * (f.breadth(c, d) - 0.75); y.beam([p, d + 0.14, a], [q, d + 0.14, c], 0.05, 0.28, s.deckPaint); }
  }
}

/** The pipes down the middle on their supports, the catwalk over them, the fire main and its monitors. */
function piping(y, s) {
  const d = s.fb, h = d + 1.15, w = d + WALK, front = s.house.z1;
  // What runs to port of the catwalk ends short of the landing area, but for the innermost line, which serves the tank ahead of it.
  const short = (x, r, z) => (s.landing && s.landing.reach(x + r) > 0 ? Math.min(z, s.landing.z - s.landing.outer.r - 1) : z);
  for (let i = 0; i <= 10; i++) {
    const z = AFT + 1.9 + i * 11.4;
    if (z > FORE) break;
    const out = s.landing?.covers(4.9, z, 0.5) ? 2.2 : 4.9;
    y.box(-4.9, h - 0.42, z - 0.1, out, h - 0.23, z + 0.1, STEEL, { faces: 'xXYzZ' });
    for (const x of [-4.75, -0.95, 0.95, out - 0.15]) y.box(x - 0.08, d, z - 0.08, x + 0.08, Math.abs(x) < 1 ? w - 0.1 : h - 0.3, z + 0.08, STEEL, { faces: 'xXzZ', foot: 0.6 });
  }
  RUNS.forEach(([x, r], k) => {
    for (const e of [1, -1]) {
      // Each line bends out and back, so that it can stretch in the heat; the loops lie one inside another.
      const pts = [[e * x, h, AFT - 1.2]], end = short(e * x, r, FORE - 5 - 3 * (2 - k) - (e > 0 ? 0 : 4));
      for (const zc of [-39]) { const a = 0.9 + k * 0.75, out = 5.4 + k * 0.62; pts.push([e * x, h, zc - a], [e * out, h, zc - a], [e * out, h, zc + a], [e * x, h, zc + a]); }
      pts.push([e * x, h, end]);
      pipe(y, pts, r, PIPE, { sides: 5, cap: true });
      for (const z of [-46, -28, -14, 13, 29, 43]) if (z < end) y.box(e * x - r * 1.45, h - r * 1.45, z - 0.09, e * x + r * 1.45, h + r * 1.45, z + 0.09, GREY);
    }
  });
  // The small ones: heating, hydraulics, inert gas; the vapour main, the thickest.
  pipe(y, [[4.35, h + 0.12, AFT - 1.2], [4.35, h + 0.12, short(4.35, 0.32, FORE - 3)]], 0.32, 0xc3c1b0, { sides: 8, cap: true });
  for (const [x, r, c] of [[-4.2, 0.13, 0x6f7f86], [-4.55, 0.09, 0x6f7f86], [0.35, 0.12, STEEL], [-0.35, 0.09, STEEL]]) y.rod([x, h - 0.1, AFT - 1.2], [x, h - 0.1, FORE - 4], r, c, { sides: 5 });
  y.rod([1.12, w - 0.3, front], [1.12, w - 0.3, FORE - 1], 0.13, FIRE, { sides: 6, cap: true });
  // The catwalk, from the house's door to the break of the forecastle.
  y.box(-0.8, w - 0.1, front, 0.8, w, FORE + 1, GREY, { faces: 'xXYyZ' });
  for (const e of [1, -1]) y.rail([[e * 0.76, w, front], [e * 0.76, w, FORE + 1]], { step: 3.7, color: YELLOW });
  stairs(y, [0, d, FORE + 3.4], [0, w, FORE + 1.1], 0.9, YELLOW);
  door(y, 0, w, front, 1, false, DARK);
  // Foam monitors on platforms beside it, and one on each side of the house's front.
  for (const [z, e] of [[-26, -1], [-10, 1], [18, -1], [44, s.landing ? -1 : 1]]) {
    const x = e * 1.75, p = d + 4.7;
    for (const [a, b] of [[-0.7, -0.7], [0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]]) y.box(x + a - 0.05, a * e < 0 ? w : h - 0.3, z + b - 0.05, x + a + 0.05, p, z + b + 0.05, STEEL, { faces: 'xXzZ' });
    y.box(x - 0.8, p, z - 0.8, x + 0.8, p + 0.08, z + 0.8, GREY, { faces: 'xXYyzZ' });
    y.rail([[x - e * 0.76, p, z - 0.76], [x + e * 0.76, p, z - 0.76], [x + e * 0.76, p, z + 0.76], [x - e * 0.76, p, z + 0.76]], { step: 3, courses: 2 });
    ladder(y, x - e * 0.8, z, w, p + 1, [-e, 0]);
    monitor(y, x, p + 0.08, z);
  }
}
/** A foam monitor on its riser, laid forward and a little up. */
function monitor(y, x, h, z) {
  y.rod([x, h, z], [x, h + 1.05, z], 0.13, FIRE, { sides: 6, cap: true });
  y.rod([x, h + 0.98, z - 0.35], [x, h + 1.3, z + 1.0], 0.11, FIRE, { sides: 6, r1: 0.07 });
}

/** On each tank: its hatch, the cleaning hatches, the ullage pipes, the cargo pump and its line, the P/V vents on their posts. */
function tanks(y, s, f) {
  const d = s.fb, h = d + 1.15;
  for (let i = 0; i < PAIRS; i++) for (const e of [1, -1]) {
    const a = AFT + i * TANK, b = Math.min(f.breadth(a + 2, d), f.breadth(a + TANK - 1, d)), out = e * Math.min(10.2, b - 3.4), k = s.landing && e > 0 && a + TANK > s.landing.z + s.landing.outer.r ? 0 : i % 3;
    const hz = free(s, out, a + 15.5, 1.2), cz = free(s, out + e * 1.2, a + 5.8), uz = free(s, out - e * 1.5, a + 15.5);
    hatchlet(y, out, d, hz, 0.62, 0.95, WHITE); wheel(y, out, d + 1.22, hz, 0.34);
    y.rod([out + e * 1.2, d, cz], [out + e * 1.2, d + 0.55, cz], 0.34, CREAM, { sides: 6, cap: true });
    y.rod([out - e * 1.5, d, uz], [out - e * 1.5, d + 1.25, uz], 0.1, YELLOW, { sides: 4, cap: true });
    // The deepwell pump's motor on its trunk, the riser and the branch to one of the lines.
    const px = e * 6, pz = free(s, e * 6, a + 3.2, 1.2), [lx] = RUNS[k];
    y.box(px - 0.55, d, pz - 0.55, px + 0.55, d + 0.6, pz + 0.55, STEEL, { foot: 0.6 });
    y.rod([px, d + 0.6, pz], [px, d + 1.75, pz], 0.32, 0x55707c, { sides: 7, cap: true });
    y.rod([px, h + 0.38, pz], [e * lx, h + 0.38, pz], 0.15, PIPE, { sides: 5, cap: true }); y.rod([e * lx, h, pz], [e * lx, h + 0.42, pz], 0.17, PIPE, { sides: 5, cap: true });
    y.box(e * 5.05 - 0.2, h + 0.15, pz - 0.2, e * 5.05 + 0.2, h + 0.85, pz + 0.2, 0x4b5c66);
    // High velocity vents: two posts with a stay between them.
    const vx = e * 8.6, vz = free(s, e * 8.6, a + 10, 1.4);
    for (const g of [-0.65, 0.65]) {
      y.rod([vx, d, vz + g], [vx, d + 3.3, vz + g], 0.12, WHITE, { sides: 5 });
      y.rod([vx, d + 3.2, vz + g], [vx, d + 3.8, vz + g], 0.27, g > 0 ? FIRE : YELLOW, { sides: 6, r1: 0.2, cap: true });
    }
    y.rod([vx, d + 2.3, vz - 0.65], [vx, d + 2.3, vz + 0.65], 0.06, WHITE, { sides: 3 });
    y.rod([vx, d + 0.62, vz - 0.65], [e * 4.35, d + 0.62, vz - 0.65], 0.11, 0xc3c1b0, { sides: 4 });
  }
}

/** Amidships, each side: six cargo connections and two for vapour over a drip tray, a gangway inboard of them, the hose rail. */
function manifolds(y, s, f) {
  const d = s.fb, h = d + 1.95, half = f.breadth(0, d), face = half - 4.6;
  for (const e of [1, -1]) {
    const X = (x) => e * x, span = (a, b) => [Math.min(X(a), X(b)), Math.max(X(a), X(b))];
    const [t0, t1] = span(face - 1.2, face + 2.0), [g0, g1] = span(face - 3.0, face - 1.35);
    y.box(t0, d, -8.6, t1, d + 0.85, 8.6, s.deckPaint, { foot: 0.6 });
    y.box(t0 + 0.12, d + 0.85, -8.48, t1 - 0.12, d + 0.87, 8.48, 0x3a4043, { faces: 'Y', ao: 0.7 });
    for (const z of [-4.3, 0, 4.3]) y.box(t0 + 0.12, d + 0.85, z - 0.05, t1 - 0.12, d + 0.9, z + 0.05, STEEL, { faces: 'xXYzZ' });
    y.box(g0, d + 0.95, -8.6, g1, d + 1.03, 8.6, GREY, { faces: 'xXYyzZ' });
    for (let i = 0; i < 8; i++) {
      const z = (i - 3.5) * 2.15, gas = i === 0 || i === 7, r = gas ? 0.2 : 0.25, c = gas ? YELLOW : PIPE, from = gas ? 4.35 : RUNS[i % 3][0];
      y.rod([X(from), d + 1.1, z], [X(from), h + r * 0.6, z], r, c, { sides: 6, cap: true });
      y.rod([X(from), h, z], [X(face - 0.75), h, z], r, c, { sides: 5 });
      // The valve and its handwheel; the reducer, and a blank bolted on its flange.
      const v = X(face - 1.9), q = r * 1.7;
      y.box(v - 0.4, h - q, z - q, v + 0.4, h + q, z + q, 0x4b5c66);
      y.rod([v, h + q, z], [v, h + 0.8, z], 0.1, STEEL, { sides: 4 }); wheel(y, v, h + 0.8, z, 0.4);
      y.rod([X(face - 0.8), h, z], [X(face - 0.1), h, z], r, c, { r1: r * 0.72 });
      y.rod([X(face - 0.12), h, z], [X(face + 0.06), h, z], r * 1.55, gas ? FIRE : DARK, { sides: 8, cap: true });
      y.box(X(face - 0.62) - 0.07, d + 0.85, z - 0.16, X(face - 0.62) + 0.07, h - 0.2, z + 0.16, STEEL, { faces: e > 0 ? 'XzZ' : 'xzZ' });
    }
    // The rail the hoses hang over.
    y.rod([X(half - 0.95), d + 1.35, -8.8], [X(half - 0.95), d + 1.35, 8.8], 0.16, DARK);
    for (const z of [-8.6, 0, 8.6]) y.box(X(half - 0.95) - 0.1, d, z - 0.1, X(half - 0.95) + 0.1, d + 1.25, z + 0.1, DARK, { faces: 'xXzZ', foot: 0.6 });
    for (const z of [-9.9, 9.9]) bollards(y, X(half - 1.6), d, z * 1.25, 0);
    flood(y, X(6.4), d, 10.8, 7.5, -1);
    hoseCrane(y, X(7.6), d, -12.6, e);
  }
}
/** A hose crane: a post with its ladder, the slewing head and its seat, the jib stowed aft on a crutch. */
function hoseCrane(y, x, d, z, e) {
  const top = d + 8.6, tip = [x, top - 0.35, z - 16.4], heel = [x, top + 1.5, z - 0.75], C = CREAM;
  y.rod([x, d, z], [x, d + 0.5, z], 1.05, C, { sides: 9, r1: 0.8 });
  y.rod([x, d + 0.5, z], [x, top, z], 0.74, C, { sides: 9, r1: 0.66 });
  y.rod([x, top, z], [x, top + 0.3, z], 0.95, DARK, { sides: 9, cap: true });
  ladder(y, x, z + 0.72, d + 0.3, top - 0.6, [0, 1]);
  y.box(x - 0.62, top + 0.3, z - 0.85, x + 0.62, top + 2.1, z + 0.75, C, { faces: 'xXYyzZ' });
  y.box(x - 0.5, top + 0.45, z + 0.75, x + 0.5, top + 1.5, z + 1.6, DARK, { faces: 'xXYyzZ' });
  // The driver's stand, inboard.
  const px = x - e * 1.25;
  y.box(px - 0.6, top + 0.2, z - 0.7, px + 0.6, top + 0.28, z + 0.7, GREY, { faces: 'xXYyzZ' });
  y.rail([[x - e * 0.65, top + 0.28, z + 0.66], [x - e * 1.8, top + 0.28, z + 0.66], [x - e * 1.8, top + 0.28, z - 0.66], [x - e * 0.65, top + 0.28, z - 0.66]], { step: 2, courses: 2 });
  const mid = [x, (heel[1] + tip[1]) / 2 + 0.1, (heel[2] + tip[2]) / 2];
  y.beam(heel, mid, 0.62, 0.86, C, { ends: true }); y.beam(mid, tip, 0.46, 0.62, C, { ends: true });
  y.rod([x, top + 0.45, z - 0.95], [x, (heel[1] + mid[1]) / 2 - 0.35, z - 4.6], 0.15, STEEL, { sides: 6 });
  y.rod([tip[0], tip[1] - 0.1, tip[2] + 0.4], [tip[0], tip[1] - 1.5, tip[2] + 0.4], 0.025, SOOT, { sides: 3 });
  y.box(x - 0.2, tip[1] - 2.0, tip[2] + 0.2, x + 0.2, tip[1] - 1.45, tip[2] + 0.6, YELLOW, { faces: 'xXYyzZ' });
  // The crutch.
  const cz = tip[2] + 1.6, ch = tip[1] - 0.22;
  for (const k of [-1, 1]) { y.beam([x + k * 0.9, d, cz], [x + k * 0.3, ch, cz], 0.16, 0.16, WHITE); y.box(x + k * 0.38 - 0.05, ch - 0.15, cz - 0.15, x + k * 0.38 + 0.05, ch + 0.6, cz + 0.15, WHITE); }
  for (const q of [0.3, 0.62]) { const w = 0.9 - 0.6 * q; y.box(x - w, d + (ch - d) * q - 0.07, cz - 0.05, x + w, d + (ch - d) * q + 0.07, cz + 0.05, WHITE, { faces: 'YyzZ' }); }
  y.box(x - 0.45, ch - 0.14, cz - 0.15, x + 0.45, ch, cz + 0.15, WHITE, { faces: 'xXYyzZ' });
}

// Strokes, each from one point of a square to another: what a tanker says on the front of her house.
const LETTER = {
  N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]], O: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0, 1, 0], [0, 1, 1, 1]],
  S: [[0, 0, 1, 0], [1, 0, 1, 0.5], [0, 0.5, 1, 0.5], [0, 0.5, 0, 1], [0, 1, 1, 1]], M: [[0, 0, 0, 1], [0, 1, 0.5, 0.45], [0.5, 0.45, 1, 1], [1, 0, 1, 1]],
  K: [[0, 0, 0, 1], [0, 0.42, 1, 1], [0.25, 0.55, 1, 0]], I: [[0.5, 0, 0.5, 1]], G: [[0, 0, 1, 0], [0, 0, 0, 1], [0, 1, 1, 1], [1, 0, 1, 0.45], [0.5, 0.45, 1, 0.45]]
};
/** Painted on a wall that looks ahead at z: `x` the middle, `h` the foot, `tall` the letters' height. */
function sign(y, text, x, h, z, tall, color) {
  const w = tall * 0.56, step = w * 1.5, t = tall * 0.085, from = x - (text.length * step - (step - w)) / 2;
  [...text].forEach((c, i) => {
    for (const [a, b, p, q] of LETTER[c] ?? []) {
      const A = [from + i * step + a * w, h + b * tall], Q = [from + i * step + p * w, h + q * tall], n = Math.hypot(Q[0] - A[0], Q[1] - A[1]), u = [(Q[0] - A[0]) / n, (Q[1] - A[1]) / n], o = [-u[1] * t, u[0] * t], g = [u[0] * t, u[1] * t];
      y.quad([A[0] - g[0] - o[0], A[1] - g[1] - o[1], z], [Q[0] + g[0] - o[0], Q[1] + g[1] - o[1], z], [Q[0] + g[0] + o[0], Q[1] + g[1] + o[1], z], [A[0] - g[0] + o[0], A[1] - g[1] + o[1], z], color);
    }
  });
}

/** What stands before the house and beside it, and the winches on the tank deck. */
function poop(y, s, f, rng) {
  const d = s.fb, { z1, width } = s.house, hw = width / 2;
  // The pump room's entrance and the foam store, each side of the catwalk.
  for (const e of [1, -1]) {
    const [a, b] = [e * 1.6, e * 8.4].sort((p, q) => p - q);
    y.box(a, d, z1, b, d + 2.6, z1 + 3.2, WHITE, { faces: 'xXYZ', foot: 0.55 });
    door(y, e * 3.0, d, z1 + 3.2, 1); door(y, e * 8.4, d, z1 + 1.5, e, true);
    windows(y, rng, [e * 6, d + 1.6, z1 + 3.2], [1, 0, 0], 4, { pitch: 1.6, w: 0.5, h: 0.5 });
    mushroom(y, e * 6.8, d + 2.6, z1 + 1.6, 1.15);
    monitor(y, e * 2.6, d + 2.6, z1 + 2.2);
    raft(y, e * (hw + 2.6), d, z1 - 2.5);
    const bz = free(s, e * (f.breadth(44, d) - 1.6), 44, 1.6); bollards(y, e * (f.breadth(bz, d) - 1.6), d, bz, 0);
  }
  sign(y, 'NO SMOKING', 0, d + 3.75, z1 + 0.03, 1.35, FIRE);
}

/** The free-fall boat on her slip over the stern, and the small rescue boat on the port side with its davit. */
function boats(y, s, f) {
  const d = s.fb, end = -s.L / 2, k = 35 * Math.PI / 180, c = Math.cos(k), q = Math.sin(k), foot = [d + 4.5, end + 1.6], n = 9.6;
  const at = (x, t, h = 0) => [x, foot[0] + t * q + h * c, foot[1] + t * c - h * q];
  for (const e of [1, -1]) {
    y.beam(at(e * 0.85, 0), at(e * 0.85, n), 0.2, 0.42, WHITE, { ends: true });
    y.beam(at(e * 1.75, 4.2, -0.1), at(e * 1.75, n, -0.1), 0.5, 0.07, GREY);
    y.rail([at(e * 2.0, 4.2), at(e * 2.0, n)], { step: 1.8 });
    const legs = [0.8, 4.6, 8.8].map((t) => at(e * 0.95, t));
    for (const p of legs) y.beam([p[0], d, p[2]], p, 0.24, 0.24, WHITE);
    for (let i = 0; i < 2; i++) { y.beam([legs[i][0], d + 0.3, legs[i][2]], [legs[i + 1][0], legs[i + 1][1] - 1.2, legs[i + 1][2]], 0.13, 0.13, WHITE); }
    // The arms that lower her when she is not to fall.
    y.beam(at(e * 1.75, 1.2, -0.2), at(e * 1.75, 3.0, 3.6), 0.2, 0.28, WHITE, { ends: true });
  }
  y.beam(at(-1.75, 3.0, 3.6), at(1.75, 3.0, 3.6), 0.2, 0.24, WHITE);
  for (const t of [0.8, 4.6, 8.8]) { const p = at(0, t, -0.2); y.box(-0.95, p[1] - 0.1, p[2] - 0.08, 0.95, p[1] + 0.1, p[2] + 0.08, WHITE, { faces: 'YyzZ' }); }
  const dir = [0, -q, -c], up = [0, c, -q];
  pod(y, at(0, 4.6, 1.42), dir, up, 7.6, 2.5, 2.35, ORANGE);
  // Her steersman's dome, windows and door.
  pod(y, at(0, 6.9, 2.62), dir, up, 1.9, 1.35, 1.1, ORANGE, { fine: 4, sides: 8, rows: 4 });
  { const a = at(-0.48, 5.88, 2.62), b = at(0.48, 5.88, 2.62), g = at(0.48, 5.94, 3.0), h = at(-0.48, 5.94, 3.0); y.quad(a, b, g, h, SOOT); }
  for (const e of [1, -1]) for (const t of [3.2, 4.4, 5.6]) y.beam(at(e * 1.2, t - 0.2, 1.95), at(e * 1.2, t + 0.2, 1.95), 0.12, 0.26, SOOT, { ends: true });
  // The landing at the slip's head, and its steps from the casing.
  const p = at(0, n);
  y.box(-2.2, p[1] - 0.1, p[2], 2.2, p[1], p[2] + 1.5, GREY, { faces: 'xXYyzZ' });
  y.rail([[-2.15, p[1], p[2]], [-2.15, p[1], p[2] + 1.45], [2.15, p[1], p[2] + 1.45], [2.15, p[1], p[2]]], { step: 1.5 });
  for (const e of [1, -1]) y.beam([e * 2, d, p[2] + 1.2], [e * 2, p[1] - 0.1, p[2] + 1.2], 0.2, 0.2, WHITE);
  // The rescue boat on her cradle, abreast of the house to port.
  const hw = s.house.width / 2, rx = hw + 2.35, rz = s.house.z1 - 9.2, rh = d + 2.9;
  y.box(hw, rh - 0.14, rz - 3, hw + 3.9, rh, rz + 3, GREY, { faces: 'xXYyzZ' });
  for (const z of [-2.7, 0, 2.7]) y.beam([hw + 3.7, d, rz + z], [hw + 3.7, rh - 0.14, rz + z], 0.16, 0.16, WHITE);
  pod(y, [rx, rh + 0.75, rz], [0, 0, 1], [0, 1, 0], 4.6, 1.9, 1.1, ORANGE, { rows: 7, sides: 8 });
  y.box(rx - 0.5, rh + 1.15, rz - 1.4, rx + 0.5, rh + 1.5, rz - 0.4, DARK, { faces: 'xXYzZ' });
  y.rod([hw + 0.7, rh, rz - 2.6], [hw + 0.7, rh + 3.6, rz - 2.6], 0.2, WHITE, { sides: 8, cap: true });
  y.beam([hw + 0.7, rh + 3.4, rz - 2.6], [rx, rh + 3.9, rz - 0.2], 0.22, 0.3, WHITE, { ends: true });
  y.rod([rx, rh + 3.8, rz - 0.2], [rx, rh + 1.3, rz - 0.2], 0.03, SOOT, { sides: 3 });
}

/** The landing area's paint. */
function landing(y, s) {
  if (!s.landing) return;
  for (const { p, color, up } of s.landing.paint()) y.quad(...p.map(([x, z]) => [x, s.fb + 0.02 + 0.012 * up, z]), color, { kind: YARD.matt });
}

const PARTS = [frames, piping, tanks, manifolds, casing, poop, boats, landing];
export const tanker = Object.freeze({
  L: 180, B: 32.4, fb: 6.3, height: 36, paint: 0x1c1f22, deckPaint: 0x7a3327, inside: 0x7a3327,
  mastFwd: [0, 22.04, 76.5], mastAft: [0, 32.98, -62.6], stern: [0, 8.14, -89.6],
  house: { z1: -57.6, depth: 11.6, width: 23.3, floor: 23.18, wings: 32.4, boats: false },
  funnel: { z0: -77.0, z1: -72.0, w: 6.0, top: 28.6, casing: 8.4, paint: 0x20566b, band: 0xe0e1dc }, seed: 57,
  /** From this long, she has a landing area for helicopters: as `large`, the same ship with it. */
  largeFrom: LANDING_FROM_M, large: (s, f) => ({ landing: landingOn(s, f) }),
  build(y, s, f, rng) {
    const wide = spaced(y);
    hull(y, s, f);
    house(wide, s, f, rng);
    funnel(y, s, f);
    forward(y, s, f);
    sternAndSides(wide, s, f);
    for (const part of PARTS) part(y, s, f, rng);
  }
});
