/* The deck barge's plan (js/ship-yard.js): a steel box raked at both ends, stone in her between timber walls, bitts and tyres. */
import { YARD, clamp, lerp, windows, WHITE, CREAM, GREY, DARK, STEEL, SOOT, YELLOW } from './kit.js';
import { BLACK, craftHull, hose, web, tyre, lamp, drum, lifebuoy, door, bitts, ladder, walls, plate, sidelight } from './craft.js';

const HULL = 0x2f3a40, DECK = 0x6d5348, GEAR = 0x3b5f52, ROPE = 0xb8a067, STONES = [0x9a9283, 0x958d7e, 0x9e9687, 0x928a7b];

function build(y, s, f, rng) {
  const HALF = 7.62, LONG = 29.7, D = 1.5;
  // Wall sided, her bilges turned, both her ends raked up out of the water like a sledge's.
  const at = (u, h) => HALF * (h > -2.2 ? 1 : lerp(1, 0.93, (-2.2 - h) / 0.8)) - 0.45 * Math.pow(clamp(Math.abs(u - 0.5) * 2 - 0.965, 0, 1) / 0.035, 2);
  const sheer = (u) => D + 0.35 * Math.pow(Math.abs(u - 0.5) * 2, 4), rake = (h) => 4.6 * Math.pow(clamp((0.95 - h) / 3.95, 0, 1), 0.9);
  const z = (u, h) => lerp(-LONG + rake(h), LONG - rake(h), u), stations = [0, 0.006, 0.0175, 0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.95, 0.9825, 0.994, 1];
  craftHull(y, { at, z, top: sheer, deck: sheer, keel: () => -3, stations, paint: HULL, bottom: 0x4a221c, deckPaint: DECK, cuts: [0, 0.45, 1] });
  // Her fore end is as square as her after one.
  const rows = [...[0, 0.35, 0.72, 1].map((k) => lerp(-3, 0.25, k)), lerp(0.25, sheer(1), 0.45), sheer(1)];
  for (let i = 0; i + 1 < rows.length; i++) { const [a, b] = [rows[i], rows[i + 1]], x0 = at(1, a), x1 = at(1, b); y.quad([-x0, a, z(1, a)], [x0, a, z(1, a)], [x1, b, z(1, b)], [-x1, b, z(1, b)], i < 3 ? 0x4a221c : HULL); }
  const d = (zz) => sheer((zz + LONG) / (2 * LONG));

  for (const e of [1, -1]) {
    // Two rubbing strakes, the frames between them, tyres on chains, bitts along the deck's edge, a toe rail.
    for (const h of [0.55, 1.36]) y.beam([e * (HALF + 0.03), h, -28.4], [e * (HALF + 0.03), h, 28.4], 0.16, 0.16, BLACK, { ends: true });
    for (let zz = -27; zz <= 27; zz += 3.6) y.box(e > 0 ? HALF : -HALF - 0.09, 0.62, zz - 0.06, e > 0 ? HALF + 0.09 : -HALF, 1.3, zz + 0.06, HULL, { faces: e > 0 ? 'XzZ' : 'xzZ' });
    for (const zz of [-25.2, -18, -10.8, -3.6, 3.6, 10.8, 18, 25.2]) { tyre(y, e * (HALF + 0.1), 0.85, zz, [e, 0], 0.55, 0.28); y.rod([e * (HALF + 0.24), 1.35, zz], [e * (HALF - 0.1), D + 0.02, zz], 0.026, STEEL, { sides: 3 }); }
    for (const zz of [-27.2, -14, 0, 14, 27.2]) bitts(y, e * 6.75, d(zz) - 0.02, zz, Math.PI / 2, 1.25);
    for (const zz of [-20.5, 20.5, -7, 7]) { y.box(e * 6.95 - 0.35, D, zz - 0.35, e * 6.95 + 0.35, D + 0.14, zz + 0.35, GREY, { foot: 0.7 }); }
    for (let zz = -28; zz < 27; zz += 8) y.beam([e * (HALF - 0.05), d(zz) + 0.05, zz], [e * (HALF - 0.05), d(zz + 8) + 0.05, zz + 8], 0.13, 0.14, YELLOW, { ends: zz === -28 || zz === 20 });
    // The rail along the walk where there are no bitts, and the sidelight on its stand.
    for (const [a, b] of [[-12.6, -8.2], [-5.8, -1.6], [1.6, 5.8], [8.2, 12.6]]) y.rail([[e * 7.35, D, a], [e * 7.35, D, b]], { h: 1.0, step: 2.1, courses: 2, r: 0.026, color: YELLOW });
    y.rod([e * 7.25, d(28), 28], [e * 7.25, 2.72, 28], 0.05, WHITE, { sides: 5 }); sidelight(y, e, 7.36, 2.9, 28, 0.6);
    web(y, [e * 7.25, d(28), 27.95], [e * 6.8, d(28), 27.95], [e * 7.22, 2.4, 27.95], [e * 7.25, 2.4, 27.95], WHITE);
  }

  // The cargo's bin: timber walls between steel posts, an end wall each way.
  const W = 5.55, A = -18.5, B = 20.5, H = D + 1.75, plank = (a, b, along, h0, h1, k) => { const c = [0x7d6a4e, 0x72604a, 0x89765a, 0x6b5a45][k % 4], [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])]; y.box(x0 - (along ? 0.09 : 0), h0, a[1] - (along ? 0 : 0.09), x1 + (along ? 0.09 : 0), h1, b[1] + (along ? 0 : 0.09), c, { faces: 'xXYzZ' }); };
  for (let k = 0; k < 5; k++) {
    const h0 = D + k * 0.35, h1 = h0 + 0.32;
    for (const e of [1, -1]) for (const [a, b, q] of [[A, A + 13, 0], [A + 13.04, A + 26, 1], [A + 26.04, B, 2]]) plank([e * W, a], [e * W, b], true, h0, h1, k * 3 + q + (e > 0 ? 1 : 0));
    plank([-W, A], [W, A], false, h0, h1, k); plank([-W, B], [W, B], false, h0, h1, k + 1);
  }
  for (const e of [1, -1]) for (let zz = A; zz <= B + 0.01; zz += (B - A) / 12) { y.box(e > 0 ? W + 0.09 : -W - 0.27, D, zz - 0.09, e > 0 ? W + 0.27 : -W - 0.09, H + 0.05, zz + 0.09, GEAR, { faces: 'xXYzZ' }); web(y, [e * (W + 0.27), D, zz], [e * (W + 0.95), D, zz], [e * (W + 0.30), H - 0.5, zz], [e * (W + 0.27), H - 0.5, zz], GEAR); }
  for (const zz of [A - 0.18, B + 0.18]) for (let k = -2; k <= 2; k++) y.box(k * 2.2 - 0.09, D, zz - 0.09, k * 2.2 + 0.09, H + 0.05, zz + 0.09, GEAR);

  // Broken stone in three heaps run into one another, and loose blocks on it.
  const heap = (x, zz) => { const u = Math.abs(x) / W; let h = 0; for (const [c, w, t] of [[-11.5, 7.5, 2.5], [0.5, 8.5, 3.0], [12.8, 7.6, 2.4]]) h = Math.max(h, t * (1 - Math.pow(Math.hypot((zz - c) / w, u * 0.82), 1.35))); return D + 0.75 + Math.max(0, h) * 0.9; };
  const nz = 34, nx = 13, grid = Array.from({ length: nz + 1 }, (_, i) => Array.from({ length: nx + 1 }, (_, j) => { const edge = i === 0 || i === nz || j === 0 || j === nx, x = lerp(-W + 0.05, W - 0.05, j / nx) + (edge ? 0 : (rng() - 0.5) * 0.6), zz = lerp(A + 0.05, B - 0.05, i / nz) + (edge ? 0 : (rng() - 0.5) * 0.6); return [x, heap(x, zz) + (rng() - 0.5) * 0.28, zz]; }));
  // Each facet a shade of its own: stones, not sand.
  for (let i = 0; i < nz; i++) for (let j = 0; j < nx; j++) y.quad(grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1], STONES[Math.floor(rng() * 4)], { kind: YARD.matt, ao: 0.9 + rng() * 0.1 });
  for (let i = 0; i < 60; i++) { const x = (rng() * 2 - 1) * (W - 0.6), zz = lerp(A + 0.8, B - 0.8, rng()), h = heap(x, zz), r = 0.2 + rng() * 0.26, t = rng() * Math.PI, c = Math.cos(t) * r, n = Math.sin(t) * r; y.beam([x - c, h + r * 0.45, zz - n], [x + c, h + r * 0.65, zz + n], r * 1.7, r * 1.4, STONES[i % 3], { kind: YARD.matt, ends: true }); }

  // Forward: an anchor winch, the anchor in its roller; the towing bridle's eyes and chain.
  const zw = 24.6, h = d(zw);
  y.box(-1.7, h - 0.05, zw - 0.8, 1.7, h + 0.22, zw + 0.8, GEAR, { foot: 0.6 }); drum(y, 0, h + 0.92, zw, 1.9, 0.74, GEAR, 0x55585a, 0.72);
  y.box(1.02, h + 0.2, zw - 0.5, 1.6, h + 1.25, zw + 0.5, GEAR); y.box(-1.5, h + 0.2, zw - 0.35, -1.0, h + 1.1, zw + 0.35, GEAR);
  y.rod([0.2, h + 1.42, zw + 0.1], [0, sheer(1) + 0.18, LONG - 0.1], 0.04, STEEL, { sides: 4 });
  y.box(-0.45, sheer(1), LONG - 0.6, 0.45, sheer(1) + 0.12, LONG + 0.1, DARK); y.rod([-0.35, sheer(1) + 0.16, LONG], [0.35, sheer(1) + 0.16, LONG], 0.13, STEEL, { sides: 7, cap: true });
  y.beam([0, sheer(1) + 0.05, LONG + 0.2], [0, 0.1, LONG - 0.05], 0.14, 0.14, SOOT, { ends: true }); y.beam([-0.75, 0.15, LONG], [0.75, 0.15, LONG], 0.2, 0.22, SOOT, { ends: true });
  for (const e of [1, -1]) {
    y.beam([e * 0.72, 0.18, LONG], [e * 0.62, 0.85, LONG + 0.12], 0.26, 0.1, SOOT, { ends: true });
    y.box(e * 5.4 - 0.3, sheer(0.98), 28.2, e * 5.4 + 0.3, sheer(0.98) + 0.42, 28.9, DARK, { foot: 0.7 });
    hose(y, [[e * 5.4, 1.95, 28.8], [e * 5.35, 1.98, 29.75], [e * 5.0, 1.0, 29.95], [e * 4.2, 0.2, 30.2]], 0.075, SOOT, { sides: 5 });
  }

  // Aft: a small deck cabin with a generator beside it, a ladder, the staff for the lights, a workboat's fenders.
  const za = -22.6, ha = D + 0.02, cab = [[4.2, za - 1.6], [4.2, za + 1.5], [-0.4, za + 1.5], [-0.4, za - 1.6]];
  walls(y, cab, ha, ha + 2.45, WHITE, { foot: 0.6 }); plate(y, [[4.4, za - 1.8], [4.4, za + 1.7], [-0.6, za + 1.7], [-0.6, za - 1.8]], ha + 2.57, 0.13, CREAM);
  windows(y, rng, [1.9, ha + 1.5, za - 1.6], [-1, 0, 0], 4.4, { pitch: 1.5, w: 0.62, h: 0.62 }); windows(y, rng, [4.2, ha + 1.5, za], [0, 0, -1], 2.6, { pitch: 1.2, w: 0.6, h: 0.6 });
  door(y, -0.41, ha - 0.05, za + 0.2, [-1, 0], GEAR, 0.75, 1.85); lifebuoy(y, -0.42, ha + 1.35, za - 0.85, [-1, 0], 0.34); ladder(y, 4.26, za - 1.1, ha, ha + 2.9, [1, 0], STEEL, 0.42);
  y.box(-3.9, ha, za - 1.0, -2.0, ha + 1.35, za + 1.0, 0xb98a2c, { foot: 0.6 }); for (let k = 0; k < 5; k++) y.box(-3.92, ha + 0.35 + k * 0.17, za - 0.7, -3.9, ha + 0.43 + k * 0.17, za + 0.7, DARK, { faces: 'x' });
  y.rod([-2.6, ha + 1.35, za + 0.5], [-2.6, ha + 2.0, za + 0.5], 0.06, SOOT, { sides: 6, kind: YARD.matt, cap: true });
  y.rod([0, sheer(0), -29.5], [0, 4.6, -29.5], 0.045, WHITE, { sides: 6, cap: true }); y.box(-0.12, 2.95, -29.72, 0.12, 3.01, -29.45, BLACK, { faces: 'xXYyzZ' });
  for (const e of [1, -1]) y.rod([e * 0.7, sheer(0), -28.6], [0, 3.8, -29.5], 0.025, WHITE, { sides: 4 });
  y.rod([-3.2, d(27), 27.2], [-3.2, 5.4, 27.2], 0.05, WHITE, { sides: 6, cap: true }); lamp(y, [-3.2, 5.1, 27.1], [0, -0.5, -0.86], 0.14);
  for (const e of [1, -1]) y.rod([-3.2 + e * 0.8, d(27), 26.4], [-3.2, 4.4, 27.2], 0.025, WHITE, { sides: 4 });
  // Coils of rope by the bitts.
  for (const [x, zz] of [[5.4, -26.4], [-5.2, -26.0], [4.6, 26.6]]) for (const [r, q] of [[0.48, 0.07], [0.42, 0.18]]) hose(y, Array.from({ length: 10 }, (_, i) => [x + r * Math.cos(i / 9 * 2 * Math.PI), d(zz) + q, zz + r * Math.sin(i / 9 * 2 * Math.PI)]), 0.065, ROPE, { sides: 4 });
}

export const barge = Object.freeze({ L: 60, B: 15.6, fb: 1.5, height: 5.6, seed: 23, stern: [0, 3.1, -29.5], build });
