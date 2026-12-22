/* The cruise ship's plan (js/ship-yard.js): a white hull, a promenade deck with the boats in it, seven decks of
   balconies, the bridge standing out over her sides, the lido with its pool, the funnel aft. */
import { YARD, lerp, smooth, winch, bollards, mushroom, WHITE, CREAM, GREY, SOOT, STEEL } from './kit.js';
import { PALE_GLASS, shape, shell, nose, wider, wall, glazed, floor, ring, flank, slab, pane, row, abaft, inHull, port, seats, tender, satdome, wheelhouse } from './passenger.js';

const NAVY = 0x14305c, GOLD = 0xc79a45, TEAK = 0xa98a62, POOL = 0x2fb3cf, GLASS = 0xbfd8dc, COURT = 0x3f7a5a, ROOF = 0x8f9a98;
const L = 290, B = 36.3, FB = 12.5, HW = 17.9, BOATS = 18.5, TIER = (35.7 - BOATS) / 6, D = (k) => BOATS + k * TIER, LIDO = D(7), SUN = LIDO + 3.8;
/** Each deck of cabins: its foremost point, how far its sides stand abaft that, its after end. */
const FORE = (k) => 82.6 + (5 - k) * 2.0, SAG = 9, AFT = (k) => [-134, -132.3, -130.6, -128.9, -121.5, -117.5, -107][k];
/** The stair and lift halls that break the balconies. */
const HALLS = [[4, 12], [-66, -58]];

/** Balconies along a deck from z0 to z1: the wall and its doors set back, a screen between each two, a glass rail. */
function balconies(y, rng, e, z0, z1, a, b, steel) {
  const n = Math.max(1, Math.round((z1 - z0) / 3.4)), p = (z1 - z0) / n, xi = HW - 1.75;
  flank(y, e, xi, a, b, z0, z1, WHITE, { ao: [0.72, 0.72, 0.5, 0.5] });
  slab(y, e, xi, HW, a - 0.16, a + 0.14, z0, z1, WHITE, { faces: e > 0 ? 'XYy' : 'xYy' });
  if (steel) flank(y, e, HW, a + 0.14, a + 1.16, z0, z1, WHITE);
  else { flank(y, e, HW - 0.06, a + 0.14, a + 1.08, z0, z1, GLASS, PALE_GLASS); flank(y, e, HW, a + 1.08, a + 1.17, z0, z1, WHITE); }
  for (let i = 0; i <= n; i++) {
    const z = z0 + i * p;
    slab(y, e, xi, HW - 0.1, a + 0.14, b - 0.16, z - 0.05, z + 0.05, WHITE, { faces: 'zZ', ao: 0.78 });
    if (i < n) pane(y, rng, e, xi, a + 1.28, z + p / 2, 2.4, 2.1);
  }
}

/** The cabins' decks: rounded and stepped forward, balconies along the sides, terraces aft. */
function cabins(y, rng) {
  for (let k = 0; k < 7; k++) {
    const a = D(k), b = D(k + 1), last = k === 6, fore = last ? 73.6 : FORE(k) - SAG, aft = AFT(k);
    if (!last) {
      const pts = nose(FORE(k), HW, SAG, 14);
      wall(y, pts, a, b, WHITE);
      wall(y, wider(pts, 0.14), b - 0.2, b + 0.12, WHITE);
      floor(y, wider(pts, 0.14), k === 5 ? 73 : nose(FORE(k + 1), HW, SAG, 14), b + 0.12, TEAK);
      ring(y, rng, pts, a + 1.55, { w: 1.7, h: 1.25, pitch: 2.75 });
    }
    const runs = [[HALLS[0][1], fore], [HALLS[1][1], HALLS[0][0]], [aft, HALLS[1][0]]];
    for (const e of [1, -1]) {
      for (const [z0, z1] of runs) balconies(y, rng, e, z0, z1, a, b, k === 0);
      for (const [z0, z1] of HALLS) {
        flank(y, e, HW + 0.12, a - 0.16, b - 0.16, z0, z1, WHITE);
        slab(y, e, HW - 1.7, HW + 0.12, a - 0.16, b - 0.16, z0, z1, WHITE, { faces: 'zZ' });
        for (const c of [0.28, 0.72]) pane(y, rng, e, HW + 0.12, a + 1.4, lerp(z0, z1, c), 2.9, 2.3);
      }
    }
    // Aft: doors onto a terrace on the deck below, its glass rail.
    y.quad([HW, a, aft], [-HW, a, aft], [-HW, b, aft], [HW, b, aft], WHITE, { ao: [0.7, 0.7, 1, 1] });
    for (let i = 0; i < 11; i++) abaft(y, rng, (i - 5) * 3.05, a + 1.32, aft, 2.1, 2.05);
    if (!k) continue;
    const z = AFT(k - 1), h = a + 0.14;
    y.quad([-HW, h, z], [-HW, h, aft], [HW, h, aft], [HW, h, z], TEAK, { kind: YARD.deck });
    y.quad([HW, a - 0.16, z - 0.02], [-HW, a - 0.16, z - 0.02], [-HW, h, z - 0.02], [HW, h, z - 0.02], WHITE);
    y.quad([HW, h, z + 0.04], [-HW, h, z + 0.04], [-HW, h + 0.96, z + 0.04], [HW, h + 0.96, z + 0.04], GLASS, PALE_GLASS);
    y.quad([-HW, h, z + 0.08], [HW, h, z + 0.08], [HW, h + 0.96, z + 0.08], [-HW, h + 0.96, z + 0.08], GLASS, PALE_GLASS);
    y.beam([-HW, a + 1.14, z + 0.06], [HW, a + 1.14, z + 0.06], 0.1, 0.08, WHITE);
    for (const e of [1, -1]) slab(y, e, HW - 0.1, HW, a - 0.16, a + 1.17, z, aft, WHITE, { faces: 'xXY' });
    if (k === 4) { y.box(-5, h, z + 1.8, 5, h + 0.6, z + 5.4, CREAM); y.box(-4.5, h, z + 2.2, 4.5, h + 0.62, z + 5.0, POOL, { faces: 'Y', kind: YARD.matt }); }
    if (k === 4 || k === 6) for (const x of [-16.5, 6.4]) seats(y, rng, x, x + 10.1, z + 1, aft - 1.4, h, { pz: 1.7 });
  }
}

/** Between the hull and the cabins: the public rooms, the promenade and the boats let into her sides. */
function promenade(y, rng) {
  const z0 = -90, z1 = 58, xi = 13.7, a = FB, b = BOATS, pts = nose(95.6, HW, 10.4, 14), fore = 95.6 - 10.4;
  wall(y, pts, a, b, WHITE); wall(y, wider(pts, 0.14), b - 0.2, b + 0.12, WHITE);
  floor(y, wider(pts, 0.14), nose(FORE(0), HW, SAG, 14), b + 0.12, TEAK);
  ring(y, rng, pts, b - 1.05, { w: 1.7, h: 1.1, pitch: 2.9 });
  y.quad([HW, a, AFT(0)], [-HW, a, AFT(0)], [-HW, b, AFT(0)], [HW, b, AFT(0)], WHITE, { ao: [0.7, 0.7, 1, 1] });
  for (let i = 0; i < 9; i++) { abaft(y, rng, (i - 4) * 3.6, a + 1.6, AFT(0), 2.4, 2.0); abaft(y, rng, (i - 4) * 3.6, b - 1.4, AFT(0), 2.0, 1.2); }
  for (const e of [1, -1]) {
    for (const [p, q] of [[z1, fore], [AFT(0), z0]]) {
      flank(y, e, HW, a, b - 0.16, p, q, WHITE, { ao: [0.92, 0.92, 1, 1] });
      slab(y, e, HW, B / 2 - 0.02, a, a, p, q, WHITE, { faces: 'Y' });
      row(y, rng, e, HW, a + 1.75, p + 0.5, q - 0.5, { w: 2.3, h: 1.9, pitch: 3.1 });
      row(y, rng, e, HW, b - 1.45, p + 0.5, q - 0.5, { w: 1.5, h: 1.2, pitch: 3.1 });
    }
    flank(y, e, xi, a, b, z0, z1, WHITE, { ao: [0.75, 0.75, 0.55, 0.55] });
    row(y, rng, e, xi, a + 1.7, z0 + 1, z1 - 1, { w: 2.5, h: 2.3, pitch: 3.6 });
    row(y, rng, e, xi, b - 1.35, z0 + 1, z1 - 1, { w: 1.7, h: 1.1, pitch: 4.8 });
    slab(y, e, xi, B / 2 - 0.02, a, a + 0.03, z0, z1, TEAK, { faces: 'Y', kind: YARD.deck });
    slab(y, e, xi, HW, b - 0.16, b, z0, z1, WHITE, { faces: 'y', ao: 0.5 });
    // The recess's two ends face into it.
    slab(y, e, xi, HW, a, b - 0.16, z0, z0, WHITE, { faces: 'Z', ao: 0.8 }); slab(y, e, xi, HW, a, b - 0.16, z1, z1, WHITE, { faces: 'z', ao: 0.8 });
    y.rail([[e * (HW + 0.05), a, z0 + 0.1], [e * (HW + 0.05), a, z1 - 0.1]], { step: 7.4, r: 0.04 });
    for (let i = 0; i < 8; i++) tender(y, e, e * 16.9, a + 2.65, lerp(z0 + 9.5, z1 - 9.5, i / 7), { len: i === 3 || i === 4 ? 14 : 12.2, wide: 4.1, wall: xi, top: b - 0.1 });
    for (let i = 1; i < 8; i++) { const z = lerp(z0, z1, i / 8); y.beam([e * (HW - 0.2), a, z], [e * (HW - 0.2), b, z], 0.45, 0.4, WHITE); }
  }
}

/** The hull's openings: ports in two rows, the lounges' windows over them, doors, the anchors. */
function sides(y, rng, f) {
  for (const e of [1, -1]) {
    for (let z = -118; z < 90; z += 3.05) {
      if (z < 66 && Math.abs(z - 30) > 3 && Math.abs(z + 52) > 3) port(y, rng, f, e, z, 5.7, 0.62, 0.62);
      port(y, rng, f, e, z, 8.2, 1.15, 0.95);
      port(y, rng, f, e, z, 10.6, 1.85, 1.25);
    }
    // The gangway and bunker doors, and the pilot's.
    for (const [z, h, w, t] of [[30, 5.2, 3.2, 2.7], [-52, 5.2, 3.2, 2.7], [12, 3.4, 1.6, 1.9], [-86, 3.7, 4.2, 1.9]]) { inHull(y, f, e, z, h, w, t, STEEL, {}, 0.03); inHull(y, f, e, z, h, w - 0.18, t - 0.18, WHITE, {}, 0.05); }
    // Where the lines are led out aft.
    for (const z of [-124, -129.5, -135]) inHull(y, f, e, z, 9.3, 3.4, 1.5, SOOT, { kind: YARD.matt }, 0.04);
    // The gold line under the promenade.
    for (let i = 0; i < 32; i++) { const p = lerp(-143, 88, i / 32), q = lerp(-143, 88, (i + 1) / 32); inHull(y, f, e, (p + q) / 2, 11.95, q - p, 0.24, GOLD, {}, 0.06); }
    // Two ribbons sweeping up from the band to her bow.
    for (const [c, from, h0, h1, wide] of [[NAVY, 62, 3.0, 14.4, 1.9], [GOLD, 70, 2.9, 12.6, 0.6]]) for (let i = 0; i < 18; i++) {
      const at = (t, d) => { const z = lerp(from, 136, t), h = lerp(h0, h1, t ** 1.7) + d * wide * Math.sin(t * Math.PI * 0.94 + 0.12) / 2; return [e * (f.breadth(z, h) + 0.05), h, z]; };
      const [p, q] = e > 0 ? [(i + 1) / 18, i / 18] : [i / 18, (i + 1) / 18];
      y.quad(at(p, -1), at(q, -1), at(q, 1), at(p, 1), c, { kind: YARD.hull });
    }
    const ay = 8.2, az = 126.5, ax = f.breadth(az, ay);
    y.rod([e * (ax - 0.7), ay + 0.5, az], [e * (ax + 0.2), ay + 0.25, az], 1.15, WHITE, { sides: 12, r1: 1.0 });
    y.beam([e * (ax + 0.2), ay + 0.8, az], [e * (ax - 0.1), ay - 1.7, az], 0.4, 0.34, SOOT, { ends: true });
    y.beam([e * (ax - 0.05), ay - 1.6, az - 1.3], [e * (ax - 0.05), ay - 1.6, az + 1.3], 0.5, 0.5, SOOT, { ends: true });
  }
}

/** The bridge, its wings a metre out over her sides. */
const bridge = (y) => wheelhouse(y, { w: 18.9, z: 80.2, sweep: 1.3, back: 73.6, hw: HW - 1.7, a: D(6), sill: 36.65, head: 38.1, roof: 38.85, lean: 0.45, brow: 0.3, lamp: [18.9, 36.6, 78.74] });

/** The mast over the bridge: a raked box, its yards, the radars on their platforms, the light's bracket. */
function mast(y, z, foot, top, scanners) {
  const on = (h, x = 0) => [x, lerp(foot, top, h), lerp(z - 1.8, z - 0.6, h)];
  y.beam(on(0), on(0.95), 0.9, 1.4, WHITE, { ends: true });
  for (const e of [1, -1]) { const p = on(0, e * 2.4); y.beam([p[0], p[1], p[2] - 2.2], on(0.7, e * 0.3), 0.3, 0.4, WHITE); }
  for (const [h, half] of [[0.86, 2.0], [0.62, 3.6]]) { const p = on(h); y.box(-half, p[1], p[2] - 0.25, half, p[1] + 0.16, p[2] + 0.25, WHITE, { faces: 'xXYyzZ' }); }
  for (const [h, dz, wide, x] of scanners) {
    y.box(x - 0.9, h - 0.16, z + dz - 0.9, x + 0.9, h, z + dz + 0.9, GREY, { faces: 'xXYyzZ' });
    y.beam([0, h - 0.3, z - 1.2], [x, h - 0.12, z + dz], 0.35, 0.3, WHITE);
    y.rod([x, h, z + dz], [x, h + 0.6, z + dz], 0.26, WHITE, { cap: true });
    y.beam([x - wide / 2, h + 0.78, z + dz + 0.3], [x + wide / 2, h + 0.78, z + dz - 0.3], 0.26, 0.34, WHITE, { ends: true });
  }
  y.box(-0.4, top - 0.45, z - 1, 0.4, top - 0.33, z + 0.12, GREY, { faces: 'xXYyzZ' });
  for (const x of [-3.4, -2.4, 2.4, 3.4]) { const p = on(0.62, x); y.rod(p, [x, p[1] + 2.6, p[2]], 0.04, WHITE, { sides: 3 }); }
  y.rod(on(0.94), [0, top + 1.6, z - 0.7], 0.07, WHITE, { sides: 4 });
}

/** Over the cabins: the lounge under the mast, the pool between its galleries, the restaurant, the court and the slide. */
function lido(y, rng) {
  const w = 15.6, a = LIDO, b = SUN, g = HW - 0.2, z1 = 38, z0 = -4, za = -77, end = AFT(6);
  // The deck itself, her sides' glass screens.
  y.quad([-HW, a, end], [-HW, a, 73.6], [HW, a, 73.6], [HW, a, end], TEAK, { kind: YARD.deck });
  y.quad([HW, a - 0.16, end - 0.02], [-HW, a - 0.16, end - 0.02], [-HW, a + 0.05, end - 0.02], [HW, a + 0.05, end - 0.02], WHITE);
  y.rail([[HW - 0.1, a, z0 - 1], [HW - 0.1, a, end + 0.1], [0.1 - HW, a, end + 0.1], [0.1 - HW, a, z0 - 1]], { step: 6, r: 0.04 });
  for (const e of [1, -1]) {
    flank(y, e, HW + 0.02, a - 0.16, a + 0.35, end, 73.6, WHITE); slab(y, e, HW - 1.8, HW, a - 0.16, a, end, 73.6, WHITE, { faces: 'y', ao: 0.5 });
    flank(y, e, HW, a + 0.35, a + 2.5, z0, 72, WHITE, { kind: YARD.bridge, uvs: [0, 0, 34, 1] });
    flank(y, -e, 0.08 - HW, a + 0.05, a + 2.5, z0, 72, GLASS, PALE_GLASS);
    y.beam([e * (HW - 0.03), a + 2.55, z0], [e * (HW - 0.03), a + 2.55, 72], 0.16, 0.12, WHITE);
  }
  // Forward: the observation lounge.
  const pts = nose(76.8, w, 8, 18), brow = wider(pts, 0.35);
  wall(y, pts, a, a + 0.9, WHITE); glazed(y, pts, a + 0.9, b - 0.7, { pitch: 1.9 }); wall(y, brow, b - 0.7, b + 0.1, WHITE);
  floor(y, brow, z1, b + 0.1, ROOF); floor(y, brow, 68.8, b - 0.7, WHITE, { under: true, kind: YARD.paint, ao: 0.5 });
  for (const e of [1, -1]) {
    // Its sides, and the restaurant's abaft the pool.
    for (const [p, q] of [[z1, 68.8], [za, z0]]) { flank(y, e, w, a, b - 0.35, p, q, WHITE); row(y, rng, e, w, a + 1.95, p, q, { w: 2.3, h: 2.1, pitch: 2.75 }); }
    flank(y, e, w + 0.35, b - 0.7, b + 0.1, z1, 68.8, WHITE);
    flank(y, e, g, b - 0.35, b + 0.1, za - 0.3, z1, WHITE);
    // The gallery each side of the pool, on its pillars, sun beds on it.
    slab(y, e, 11.6, g, b - 0.3, b + 0.1, z0, z1, WHITE, { faces: e > 0 ? 'xy' : 'Xy' });
    slab(y, e, 11.6, g, b, b + 0.1, z0, z1, TEAK, { faces: 'Y', kind: YARD.deck });
    y.rail([[e * 11.7, b + 0.1, z0], [e * 11.7, b + 0.1, z1]], { step: 7, r: 0.04 });
    for (let i = 0; i < 6; i++) { const z = lerp(z0 + 1, z1 - 1, i / 5); y.rod([e * 12, a, z], [e * 12, b - 0.3, z], 0.16, WHITE, { sides: 5 }); }
    seats(y, rng, e > 0 ? 12.4 : -17.2, e > 0 ? 17.2 : -12.4, z0 + 1, z1 - 1, b + 0.1, { pz: 1.9 });
    seats(y, rng, e > 0 ? 7 : -11.2, e > 0 ? 11.2 : -7, z0 + 2, z1 - 3, a, { pz: 1.5, skip: 0.3 });
    y.rail([[e * (HW - 0.3), b + 0.1, z1], [e * (HW - 0.3), b + 0.1, za], [0, b + 0.1, za]], { step: 7, r: 0.04 });
    y.rail([[e * w, b + 0.1, z1], [e * w, b + 0.1, 66]], { step: 7, r: 0.04 });
    slab(y, e, w, g, b - 0.35, b, za - 0.3, z0, WHITE, { faces: 'y' });
  }
  y.box(-w, a, z1, w, b + 0.1, z1, WHITE, { faces: 'z' }); y.box(-w, a, z0, w, b + 0.1, z0, WHITE, { faces: 'Z' }); y.box(-w, a, za, w, b - 0.35, za, WHITE, { faces: 'z' });
  y.box(-g, b - 0.35, za - 0.3, g, b + 0.1, za - 0.3, WHITE, { faces: 'z' });
  y.box(-g, b, za - 0.3, g, b + 0.1, z0, ROOF, { faces: 'Y', kind: YARD.deck });
  for (let i = 0; i < 9; i++) abaft(y, rng, (i - 4) * 3.2, a + 1.5, za, 2.4, 2.3);
  // The screen over the pool.
  y.box(-7.3, b + 0.1, z1, 7.3, b + 4.4, z1 + 0.7, WHITE); y.box(-6.9, b + 0.6, z1 - 0.05, 6.9, b + 4.1, z1 - 0.05, 0x0d1116, { faces: 'z', kind: YARD.bridge, uvs: [0.5, 0.5, 0.5, 0.5] });
  // The pool, a hot tub at each corner of it, parasols.
  y.box(-4.6, a, 9, 4.6, a + 0.65, 25, CREAM); y.box(-4.1, a, 9.5, 4.1, a + 0.67, 24.5, POOL, { faces: 'Y', kind: YARD.matt });
  for (const [x, z] of [[-3, 29.5], [3, 29.5], [-3, 4.5], [3, 4.5]]) { y.rod([x, a, z], [x, a + 0.8, z], 1.9, CREAM, { sides: 10, cap: true }); y.rod([x, a + 0.6, z], [x, a + 0.83, z], 1.55, POOL, { sides: 10, cap: true, kind: YARD.matt }); }
  for (const e of [1, -1]) for (const z of [2, 11, 20, 29]) { y.rod([e * 8.6, a, z], [e * 8.6, a + 2.5, z], 0.06, WHITE, { sides: 4 }); y.rod([e * 8.6, a + 2.2, z], [e * 8.6, a + 2.95, z], 1.7, z % 2 ? NAVY : 0xf0ead8, { sides: 8, r1: 0.05, kind: YARD.matt }); }
  // The court in its net, the slide's coil about its tower.
  const mark = (x0, x1, p, q, c = WHITE, h = 0.16) => y.box(x0, b, p, x1, b + h, q, c, { faces: 'Y', kind: YARD.matt });
  mark(-7.5, 7.5, -42, -14, COURT, 0.13); mark(-5.5, 5.5, -28.1, -27.9); mark(-6.6, 6.6, -15.2, -15); mark(-6.6, 6.6, -41, -40.8); for (const e of [-6.5, 6.5]) mark(e - 0.1, e + 0.1, -41, -15);
  y.rail([[-7.5, b + 0.1, -14], [7.5, b + 0.1, -14], [7.5, b + 0.1, -42], [-7.5, b + 0.1, -42], [-7.5, b + 0.1, -14]], { h: 3.6, step: 7, courses: 3 });
  const c = [6.5, -58], coil = (t) => { const k = t * Math.PI * 5; return [c[0] + Math.cos(k) * (3.2 + 1.6 * t), b + 8.6 - 7.6 * t, c[1] + Math.sin(k) * (3.2 + 1.6 * t)]; };
  for (let i = 0; i < 30; i++) y.rod(coil(i / 30), coil((i + 1) / 30), 0.72, i % 10 < 5 ? 0xe07a1f : 0x1f9fb5, { sides: 5 });
  y.rod([c[0], b, c[1]], [c[0], b + 9.2, c[1]], 0.45, WHITE, { sides: 8 }); y.box(c[0] - 1.6, b + 9.2, c[1] - 1.6, c[0] + 3.6, b + 9.4, c[1] + 1.6, WHITE, { faces: 'xXYyzZ' });
  y.rail([[c[0] - 1.6, b + 9.4, c[1] - 1.6], [c[0] + 3.6, b + 9.4, c[1] - 1.6], [c[0] + 3.6, b + 9.4, c[1] + 1.6], [c[0] - 1.6, b + 9.4, c[1] + 1.6]], { step: 2.6 });
  // The mast, and the domes in pairs.
  mast(y, 75.24, b + 0.1, 49.4, [[46.4, 1.0, 5.2, 0], [44.7, 0.9, 3.6, 1.9]]);
  for (const e of [1, -1]) { satdome(y, e * 8.5, b, 60, 1.9); satdome(y, e * 9.5, b, 48, 1.5); satdome(y, e * 12.5, b, -71, 1.7); }
  y.box(-3.5, b, 52, 3.5, b + 2.4, 66, WHITE); seats(y, rng, -13, 13, 40, 45.5, b + 0.1, { pz: 1.8 });
}

/** The funnel: an oval casing raked aft, a wing each side near its top, the uptakes, her after masthead light over it. */
function stack(y) {
  const a = LIDO, top = 54.6, oval = (t) => { const hz = lerp(9.4, 7.4, t), hx = lerp(5.4, 3.7, t), zc = -87.4 - 2.4 * t; return Array.from({ length: 21 }, (_, i) => { const k = i / 20 * 2 * Math.PI, c = Math.cos(k), s = Math.sin(k); return [hx * Math.sign(c) * Math.pow(Math.abs(c), 0.75), lerp(a, top, t), zc + hz * s]; }); };
  for (const [p, q, c] of [[0, 0.30, WHITE], [0.30, 0.66, NAVY], [0.66, 0.70, GOLD], [0.70, 0.93, NAVY], [0.93, 1, SOOT]]) y.sheet([oval(p), oval(q)], c);
  const crown = oval(0.985); y.sheet([crown, crown.map((v) => [v[0] * 0.02, v[1], -89.7])], SOOT, { kind: YARD.matt });
  // The wings: a thin aerofoil swept aft, an end plate on it.
  for (const e of [1, -1]) {
    const h = 49.2, P = (x, z, up) => [e * x, h + (x > 5 ? 1.5 : 0) + up, z], [ra, rf, of, oa] = [[3.4, -95.5], [3.4, -82.5], [9.2, -88], [9.2, -96.5]];
    const face = (v, ao) => y.quad(...(e > 0 ? v : [...v].reverse()), WHITE, { ao }), U = ([x, z]) => P(x, z, x > 5 ? 0.2 : 0.4), N = ([x, z]) => P(x, z, x > 5 ? -0.2 : -0.4);
    face([U(ra), U(rf), U(of), U(oa)], 1); face([N(oa), N(of), N(rf), N(ra)], 0.6); face([N(rf), N(of), U(of), U(rf)], 0.95); face([N(oa), N(ra), U(ra), U(oa)], 0.9);
    y.beam([e * 9.3, h + 0.9, -92.3], [e * 9.3, h + 2.6, -92.9], 0.2, 7.2, WHITE, { ends: true });
  }
  for (const [x, z, r] of [[0, -84.6, 1.0], [1.7, -87.2, 0.7], [-1.7, -87.2, 0.7], [1.5, -90, 0.7], [-1.5, -90, 0.7]]) {
    y.rod([x, top - 0.4, z], [x, top + 1.9, z - 0.7], r, SOOT, { sides: 9, kind: YARD.matt });
    y.rod([x, top + 1.9, z - 0.7], [x, top + 1.92, z - 0.7], r * 0.86, 0x0a0b0c, { sides: 9, kind: YARD.matt, ao: 0.4, cap: true });
  }
  y.beam([0, top - 0.6, -93.2], [0, 59.2, -92.95], 0.5, 0.6, WHITE, { ends: true });
  y.box(-1.8, 57.3, -93.3, 1.8, 57.45, -92.9, WHITE, { faces: 'xXYyzZ' }); y.box(-0.35, 58.95, -93.2, 0.35, 59.05, -92.6, GREY, { faces: 'xXYyzZ' });
  y.rod([0, 59, -93.1], [0, 60.6, -93.1], 0.05, WHITE, { sides: 4 });
}

/** Forward: the helicopter deck, the moorings. Aft: the mooring deck under the terraces, the ensign, her stern light. */
function ends(y, f) {
  const z = 115, r = 9.2, h = f.deck(z) + 1.5, d = f.deck(130);
  y.rod([0, h - 0.35, z], [0, h, z], r, 0x2f5a4c, { sides: 28, cap: true, kind: YARD.matt });
  y.rod([0, h - 1.5, z], [0, h - 0.35, z], r * 0.6, WHITE, { sides: 14 });
  const p = (k, q) => { const g = k / 28 * 2 * Math.PI; return [Math.sin(g) * q, h + 0.03, z + Math.cos(g) * q]; };
  for (let i = 0; i < 28; i++) y.quad(p(i, 6.1), p(i + 1, 6.1), p(i + 1, 5.7), p(i, 5.7), WHITE, { kind: YARD.matt });
  for (const [x0, x1, m, n] of [[-1.7, -1.1, -2.2, 2.2], [1.1, 1.7, -2.2, 2.2], [-1.1, 1.1, -0.3, 0.3]]) y.box(x0, h, z + m, x1, h + 0.04, z + n, WHITE, { faces: 'Y', kind: YARD.matt });
  for (const e of [1, -1]) {
    winch(y, e * 3.8, d, 128, STEEL); bollards(y, e * f.breadth(131, d) * 0.74, d, 131, e * 0.4); bollards(y, e * f.breadth(122, d) * 0.86, d, 122, e * 0.3); mushroom(y, e * 2, d, 133.5);
    y.beam([e * 1.6, d + 0.9, 129], [e * 1.8, d + 0.2, 136], 0.3, 0.24, SOOT, { kind: YARD.matt });
    bollards(y, e * 14, FB, -140); mushroom(y, e * 11.5, FB, -137);
  }
  y.rod([0, d, 141.5], [0, d + 5, 142.2], 0.09, WHITE, { sides: 5 });
  const b = f.breadth(-144.4, FB) - 0.25, q = f.breadth(-134, FB) - 0.25;
  y.rail([[q, FB, -134], [b, FB, -144.4], [-b, FB, -144.4], [-q, FB, -134]], { r: 0.035 });
  for (const x of [-9, 0, 9]) y.box(x - 2.2, 9.1, f.aft(9.8) - 0.12, x + 2.2, 10.5, f.aft(9.8) - 0.12, SOOT, { faces: 'z', kind: YARD.matt });
  y.rod([0, FB, -144.3], [0, FB + 5, -145.2], 0.07, WHITE, { sides: 5 }); y.box(-0.3, 13.68, -144.75, 0.3, 13.8, -144.2, WHITE, { faces: 'xXYyzZ' });
}

const deckAt = (z) => FB + 4 * smooth(96, 100, z);
export const cruise = Object.freeze({
  L, B, fb: FB, height: 60.6, seed: 73,
  form: Object.freeze({ L, B, fb: FB, runs: [0.30, 0.185], stern: [0.72, 0.95], rake: 13, full: 18, deck: deckAt, top: (z) => deckAt(z) + 1.15 * smooth(92, 99, z) + 1.2 * smooth(112, 145, z) }),
  build(y, s, _, rng) {
    const f = shape(s);
    shell(y, f, L, { bands: [[NAVY, [-3, -1, 0.4, 1.7, 3.3]], [WHITE, [3.3, { of: 0.45 }, { deck: true }, { of: 1 }]]], extra: [93, 96, 97.3, 98.7, 100], deckPaint: TEAK, inside: WHITE, covered: (z) => z > -110 && z < 80 });
    sides(y, rng, f); promenade(y, rng); cabins(y, rng); bridge(y); lido(y, rng); stack(y); ends(y, f);
  }
});
