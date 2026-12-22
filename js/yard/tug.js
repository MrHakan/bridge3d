/* The harbour and escort tug's plan (js/ship-yard.js): broad and low aft, high forward, black rubber all round. */
import { YARD, clamp, lerp, smooth, windows, stairs, mushroom, WHITE, CREAM, GREY, DARK, STEEL, RUBBER, SOOT, YELLOW } from './kit.js';
import { BLACK, RED_LEAD, curve, craftHull, hose, web, tyre, raft, lamp, scanner, whip, drum, lifebuoy, door, bitts, ladder, sidelight, walls, plate, both, grown } from './craft.js';

const HULL = 0x14222f, DECK = 0x3d6a52, INSIDE = 0xb9bdb2, BUFF = 0xc58a35, GEAR = 0x2f4d63, RED = 0xb3261d, ROPE = 0x3f6fa3;

function build(y, s, f, rng) {
  const HALF = 5.18, LONG = 15.55;
  // Her sheer: a low working deck aft, the bow high and full.
  const deck = curve([[0, 1.32], [0.35, 1.30], [0.55, 1.50], [0.75, 2.05], [1, 2.85]]);
  const top = curve([[0, 2.28], [0.35, 2.22], [0.55, 2.48], [0.75, 3.20], [1, 4.25]]);
  const keel = curve([[0, -0.7], [0.25, -2.0], [0.5, -3.1], [0.85, -3.0], [1, -1.2]]);
  const plan = (u, run, p, q, sq, st) => Math.min(Math.pow(1 - Math.pow(1 - clamp((1 - u) / run, 0, 1), p), q), sq + (1 - sq) * Math.pow(1 - Math.pow(1 - clamp(u / st, 0, 1), 2.4), 0.5));
  const at = (u, h) => {
    const k = smooth(-0.4, top(u), h), up = HALF * plan(u, 0.36, 2.3, 0.52, 0.62, 0.13), low = (HALF - 0.42) * plan(u, 0.50, 2.0, 0.72, 0.56, 0.15);
    const b = lerp(low, up, k);
    return h >= 0 ? b : b * (1 - 0.62 * Math.pow(clamp(h / keel(u), 0, 1), 2.2));
  };
  const z = (u, h) => lerp(-LONG + 0.7 * Math.pow(1 - clamp((h + 0.8) / 3, 0, 1), 1.5), LONG - 1.5 * Math.pow(1 - clamp((h + 0.4) / 4.6, 0, 1), 1.3) - 2.5 * smooth(-0.4, -3, h), u);
  const stations = [0, 0.012, 0.03, 0.06, 0.1, 0.16, 0.25, 0.35, 0.45, 0.55, 0.64, 0.71, 0.77, 0.82, 0.865, 0.90, 0.93, 0.955, 0.975, 0.99, 1];
  craftHull(y, { at, z, top, deck, keel, stations, paint: HULL, bottom: RED_LEAD, deckPaint: DECK, inside: INSIDE, cap: BLACK, cuts: [0, 0.3, 0.6, 1], water: 0.12 });
  const uOf = (zz, h) => { let a = 0, b = 1; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (z(m, h) < zz) a = m; else b = m; } return (a + b) / 2; };
  const sideAt = (zz, h) => at(uOf(zz, h), h), d = (zz) => deck(uOf(zz, 2));

  // Rubber: a stout tube round the bow under the bulwark's cap, two more below it, a belt along the sides, a tube aft.
  const bowTube = (us, drop, off, r) => {
    const half = us.map((u) => { const q = top(u) - drop; return [at(u, q) + off * (1 - smooth(0.96, 1, u)), q, z(u, q) + off * smooth(0.9, 1, u)]; });
    hose(y, [...half, ...half.slice(0, -1).reverse().map(([a, b, c]) => [-a, b, c])], r, RUBBER, { sides: 6, ends: true });
  };
  const bow = [0.74, 0.80, 0.85, 0.89, 0.92, 0.945, 0.965, 0.98, 0.992, 1];
  bowTube(bow, 0.30, 0.12, 0.42); bowTube(bow.slice(1), 1.12, 0.10, 0.36); bowTube(bow.slice(3), 1.86, 0.05, 0.30);
  const quarter = [0.1, 0.06, 0.03, 0.012, 0].map((u) => [at(u, 1.75) + lerp(0.12, 0.17, clamp(u / 0.06, 0, 1)), 1.75, z(u, 1.75) - 0.2 * (1 - clamp(u / 0.08, 0, 1))]);
  hose(y, [...quarter, ...[...quarter].reverse().map(([a, b, c]) => [-a, b, c])], 0.34, RUBBER, { sides: 8, ends: true });
  for (const e of [1, -1]) {
    hose(y, [0.07, 0.1, 0.16, 0.25, 0.35, 0.45, 0.55, 0.65, 0.74, 0.79].map((u) => { const h = deck(u) + 0.1; return [e * (at(u, h) + 0.04), h, z(u, h)]; }), 0.17, RUBBER, { sides: 6 });
    // Tyres on their chains; the bulwark's freeing ports, outside and in, and its stays.
    for (const zz of [-11.4, -8.7, -6.0, -3.3, -0.6, 2.1, 4.8]) {
      const h = d(zz) - 0.18, x = sideAt(zz, h), u = uOf(zz, h);
      tyre(y, e * (x + 0.10), h, zz, [e, 0], 0.50, 0.26);
      y.rod([e * (x + 0.2), h + 0.45, zz], [e * (at(u, top(u)) + 0.02), top(u), zz], 0.024, STEEL, { sides: 3 });
    }
    for (const zz of [-10.4, -7.9, -5.5, -3.1, -0.8, 1.6]) {
      const h = d(zz), x = sideAt(zz, h + 0.45), xi = x - 0.16, p = (dz, b) => [e * xi, h + b, zz + e * dz];
      y.box(e > 0 ? x - 0.02 : -x - 0.03, h + 0.32, zz - 0.42, e > 0 ? x + 0.03 : -x + 0.02, h + 0.56, zz + 0.42, SOOT, { faces: e > 0 ? 'XY' : 'xY' });
      y.quad(p(-0.42, 0.06), p(0.42, 0.06), p(0.42, 0.34), p(-0.42, 0.34), SOOT);
    }
    for (let zz = -13.6; zz < 13.6; zz += 1.25) { const h = d(zz), u = uOf(zz, top(uOf(zz, 3))), t = top(u), x = at(u, t) - 0.14, w = Math.min(x, sideAt(zz, h) - 0.16); web(y, [e * w, h, zz], [e * (w - 0.46), h, zz], [e * (x - 0.10), t - 0.03, zz], [e * x, t - 0.03, zz], INSIDE, { ao: 0.75 }); }
    bitts(y, e * (sideAt(-12.4, 2) - 0.8), d(-12.4), -12.4, Math.PI / 2, 1.1);
    bitts(y, e * (sideAt(-7.2, 2) - 0.7), d(-7.2), -7.2, Math.PI / 2);
    bitts(y, e * (sideAt(9.6, 3) - 0.8), d(9.6), 9.6, Math.PI / 2, 1.1);
  }

  // The deckhouse, its corners cut and its fore side rounded, the boat deck on it.
  const FLOOR = 3.85, house = both([[2.9, -3.4], [3.35, -2.7], [3.35, 5.6], [2.6, 7.9], [1.3, 8.6]]);
  walls(y, house, 1.2, FLOOR - 0.1, WHITE, { foot: 0.6 });
  plate(y, both([[3.4, -4.3], [3.95, -3.9], [3.95, 5.9], [3.0, 8.35], [1.45, 9.0]]), FLOOR, 0.14, DECK, { kind: YARD.deck, edge: CREAM });
  for (const e of [1, -1]) {
    windows(y, rng, [e * 3.35, 2.85, 1.6], [0, 0, -e], 9, { pitch: 1.9, w: 0.46, h: 0.46 });
    door(y, e * 3.36, 1.42, -1.9, [e, 0], CREAM); door(y, e * 1.1, 1.35, -3.41, [0, -1], CREAM);
    y.rod([e * 3.43, 2.25, -1.2], [e * 3.43, 2.4, 5.4], 0.022, STEEL, { sides: 3 });
    lifebuoy(y, e * 3.37, 2.75, -0.75, [e, 0], 0.34);
    y.box(e > 0 ? 3.95 : -3.965, FLOOR - 0.12, -3.8, e > 0 ? 3.965 : -3.95, FLOOR - 0.03, 5.85, YELLOW, { faces: e > 0 ? 'X' : 'x' });
    y.rail([[e * 2.95, FLOOR, -4.2], [e * 3.32, FLOOR, -4.2], [e * 3.86, FLOOR, -3.82], [e * 3.86, FLOOR, 5.85], [e * 2.95, FLOOR, 8.25], [e * 1.42, FLOOR, 8.9], ...(e > 0 ? [[-1.42, FLOOR, 8.9]] : [])], { step: 1.9, h: 1.0, r: 0.024 });
    raft(y, e * 3.35, FLOOR, 0.9);
    // Funnels: a casing each side abaft the wheelhouse, louvres, soot at its head, two pipes.
    const x = e * 2.35, a = -2.9, b = -1.0, casing = [[x - 0.55, a], [x + 0.55, a], [x + 0.55, b], [x - 0.55, b]];
    const lean = (px, pz) => [x + (px - x) * 0.86, -1.95 + (pz + 1.95) * 0.84 - 0.25], head = casing.map(([px, pz]) => lean(px, pz));
    walls(y, casing, FLOOR, 6.7, BUFF, { lean, foot: 0.75 }); plate(y, head, 7.25, 0.55, SOOT, { under: false });
    for (let k = 0; k < 6; k++) y.box(e > 0 ? x + 0.4 : x - 0.56, 4.35 + k * 0.2, -2.45, e > 0 ? x + 0.56 : x - 0.4, 4.45 + k * 0.2, -1.4, DARK, { faces: e > 0 ? 'XYz' : 'xYz' });
    for (const [dz, r] of [[0.3, 0.2], [-0.35, 0.13]]) { y.rod([x, 7.2, -2.2 + dz], [x, 7.85, -2.45 + dz], r, SOOT, { sides: 8, kind: YARD.matt }); y.rod([x, 7.85, -2.45 + dz], [x, 7.86, -2.45 + dz], r * 0.98, 0x08090a, { sides: 8, cap: true, kind: YARD.matt, ao: 0.4 }); }
    stairs(y, [e * 2.5, 1.32, -6.0], [e * 2.5, FLOOR, -4.25], 0.7);
    // The sidelight in its screen on the boat deck.
    sidelight(y, e, 2.95, 4.5, 6.58);
    y.rod([e * 2.86, FLOOR, 6.5], [e * 2.86, 4.32, 6.5], 0.04, WHITE, { sides: 5 });
  }

  // The wheelhouse: glass all round, leaning out at its head, and a smaller row above that looks up at the ship over her.
  const wheel = both([[1.75, 1.7], [2.4, 2.35], [2.4, 5.5], [1.75, 6.85], [0.95, 7.15]]), SILL = 4.7, HEAD = 5.98, ROOF = 6.62, zc = 4.4;
  const lean = (k) => (x, zz) => [x * k, zc + (zz - zc) * k], eaves = wheel.map(([x, zz]) => lean(1.055)(x, zz)), crown = eaves.map(([x, zz]) => lean(0.88)(x, zz));
  walls(y, wheel, FLOOR, SILL, WHITE, { foot: 0.7 });
  walls(y, wheel, SILL, HEAD, WHITE, { kind: YARD.bridge, lean: lean(1.055), pane: 1.0 });
  plate(y, grown(eaves, 0.12), HEAD + 0.12, 0.14, WHITE);
  walls(y, eaves, HEAD + 0.12, ROOF, WHITE, { kind: YARD.bridge, pane: 1.0, lean: lean(0.88) });
  plate(y, grown(crown, 0.1), ROOF + 0.14, 0.16, CREAM, { under: false });
  for (const x of [-0.8, 0.8]) y.beam([x, SILL + 0.1, 7.2], [x + 0.42, SILL + 0.85, 7.34], 0.035, 0.03, DARK);
  door(y, 0, FLOOR - 0.12, 1.69, [0, -1], CREAM, 0.7, 1.7);
  const R = ROOF + 0.14;
  y.rail([[1.5, R, 6.2], [1.95, R, 5.3], [1.95, R, 2.6], [1.4, R, 2.0], [-1.4, R, 2.0], [-1.95, R, 2.6], [-1.95, R, 5.3], [-1.5, R, 6.2]], { h: 0.8, step: 1.3, courses: 2, r: 0.022 });
  for (const e of [1, -1]) {
    // Fire monitors on their stands, searchlights forward, floodlights over the after deck, aerials.
    const x = e * 1.35, zz = 5.6;
    y.rod([x, R, zz], [x, R + 0.55, zz], 0.09, RED, { sides: 7 }); y.box(x - 0.13, R + 0.5, zz - 0.13, x + 0.13, R + 0.78, zz + 0.13, RED);
    y.rod([x, R + 0.68, zz - 0.1], [x + e * 0.28, R + 1.12, zz + 1.15], 0.085, RED, { sides: 7, r1: 0.06 }); y.rod([x + e * 0.28, R + 1.12, zz + 1.15], [x + e * 0.33, R + 1.2, zz + 1.38], 0.10, DARK, { sides: 7, cap: true });
    y.rod([e * 0.62, R, 6.2], [e * 0.62, R + 0.35, 6.2], 0.035, STEEL, { sides: 4 }); lamp(y, [e * 0.62, R + 0.42, 6.1], [0, -0.15, 0.99], 0.17);
    whip(y, e * 1.8, R, 2.7, 3.4); whip(y, e * 1.2, R, 2.2, 2.4);
    lamp(y, [e * 1.9, R + 0.15, 2.2], [e * 0.3, -0.5, -0.81], 0.13); lamp(y, [e * 3.7, FLOOR + 1.1, -4.1], [e * 0.2, -0.6, -0.77], 0.12);
  }
  y.dome(-0.95, R + 0.55, 3.0, 0.32, WHITE); y.rod([-0.95, R, 3.0], [-0.95, R + 0.4, 3.0], 0.07, WHITE);

  // The mast: two legs and a stay, two radars, yards, the towing lights one over the other.
  const [, my, mz] = s.mastFwd, M = my - 0.25;
  for (const e of [1, -1]) y.beam([e * 0.85, R, mz - 0.7], [e * 0.16, M - 1.5, mz - 0.05], 0.13, 0.17, BUFF);
  y.beam([0, R, mz - 2.3], [0, 9.6, mz - 0.4], 0.10, 0.10, BUFF);
  for (const [h, w] of [[8.05, 0.72], [9.1, 0.55]]) y.beam([-w, h, mz - 0.55 + (h - R) * 0.12], [w, h, mz - 0.55 + (h - R) * 0.12], 0.1, 0.1, BUFF);
  y.rod([0, M - 1.7, mz - 0.05], [0, M, mz], 0.075, BUFF, { sides: 7, r1: 0.05, cap: true });
  y.box(-0.5, 7.9, mz - 0.6, 0.5, 7.98, mz + 0.95, GREY, { faces: 'xXYyzZ' }); scanner(y, 0, 7.98, mz + 0.55, 1.9);
  y.box(-0.4, 9.15, mz - 0.4, 0.4, 9.22, mz + 0.65, GREY, { faces: 'xXYyzZ' }); scanner(y, 0, 9.22, mz + 0.35, 1.2, -0.5);
  for (const [h, w] of [[10.35, 1.15], [11.3, 0.7]]) { y.beam([-w, h, mz], [w, h, mz], 0.07, 0.07, BUFF, { ends: true }); for (const e of [1, -1]) y.rod([e * (w - 0.06), h, mz], [e * (w - 0.06), h + 0.28, mz], 0.06, BLACK, { sides: 6, cap: true }); }
  for (const h of [10.75, 11.7, my - 0.06]) y.rod([0, h - 0.13, mz + 0.14], [0, h + 0.13, mz + 0.14], 0.085, BLACK, { sides: 7, cap: true });
  y.box(-0.14, my - 0.27, mz - 0.1, 0.14, my - 0.21, mz + 0.26, BLACK, { faces: 'xXYyzZ' });
  ladder(y, 0, mz - 0.75, R, 9.0, [0, -1], BUFF, 0.34);

  // Forward: the escort winch, its drum full of rope, and the staple the line runs through.
  const wz = 10.6, hb = d(wz), sz = 13.15, hs = d(sz);
  y.box(-1.75, hb - 0.1, wz - 0.75, 1.75, hb + 0.22, wz + 0.8, GEAR, { foot: 0.6 });
  drum(y, 0, hb + 0.95, wz, 1.9, 0.78, GEAR, ROPE, 0.76);
  y.box(1.0, hb + 0.2, wz - 0.55, 1.6, hb + 1.35, wz + 0.55, GEAR); y.box(-1.5, hb + 0.2, wz - 0.4, -0.98, hb + 1.2, wz + 0.4, GEAR);
  for (const e of [1, -1]) {
    y.rod([e * 1.55, hb + 0.95, wz], [e * 2.0, hb + 0.95, wz], 0.24, STEEL, { sides: 9, r1: 0.3, cap: true });
    y.rod([e * 0.62, hs - 0.05, sz], [e * 0.62, hs + 1.55, sz], 0.17, BLACK, { sides: 9 }); y.rod([e * 0.62, hs + 0.9, sz - 0.05], [e * 0.62, hs - 0.05, sz - 1.0], 0.1, BLACK, { sides: 6 });
    mushroom(y, e * 2.7, d(9.2), 9.2, 0.65);
  }
  hose(y, [[0.62, hs + 1.5, sz], [0.5, hs + 1.72, sz], [0.25, hs + 1.82, sz], [-0.25, hs + 1.82, sz], [-0.5, hs + 1.72, sz], [-0.62, hs + 1.5, sz]], 0.17, BLACK, { sides: 8, kind: YARD.paint });
  hose(y, [[0.15, hb + 1.5, wz + 0.15], [0.1, hs + 1.55, sz], [0.1, top(1) + 0.03, 15.2]], 0.05, ROPE, { sides: 5 });

  // Aft: the towing winch behind the house, the hook on its post, the H bitts, a hatch, a capstan, the line's roller.
  const tz = -7.0, h0 = 1.3;
  y.box(-1.7, h0, tz - 0.9, 1.7, h0 + 0.22, tz + 0.95, GEAR, { foot: 0.6 });
  drum(y, 0.1, h0 + 1.05, tz, 2.3, 0.88, GEAR, 0x6f6a60, 0.66);
  y.box(-1.65, h0 + 0.2, tz - 0.6, -1.08, h0 + 1.4, tz + 0.6, GEAR); y.box(1.28, h0 + 0.2, tz - 0.45, 1.62, h0 + 1.3, tz + 0.45, GEAR);
  y.rod([1.62, h0 + 1.05, tz], [2.05, h0 + 1.05, tz], 0.26, STEEL, { sides: 9, r1: 0.33, cap: true });
  y.box(-0.32, h0, -9.35, 0.32, h0 + 0.95, -8.75, GEAR, { foot: 0.6 }); y.beam([0, h0 + 0.82, -9.3], [0, h0 + 0.80, -10.0], 0.2, 0.26, RED, { ends: true });
  hose(y, [[0, h0 + 0.72, -9.9], [0, h0 + 0.62, -10.25], [0, h0 + 0.78, -10.48], [0, h0 + 1.0, -10.4]], 0.075, RED, { sides: 6, kind: YARD.paint });
  for (const e of [1, -1]) y.rod([e * 0.75, h0, -12.0], [e * 0.75, h0 + 1.35, -12.0], 0.19, BLACK, { sides: 9, cap: true });
  for (const e of [1, -1]) y.rod([0, h0 + 0.9, -12.0], [e * 1.15, h0 + 0.9, -12.0], 0.14, BLACK, { sides: 8, cap: true });
  y.box(1.7, h0, -11.0, 2.8, h0 + 0.42, -9.9, DECK, { foot: 0.6 }); y.box(1.63, h0 + 0.42, -11.07, 2.87, h0 + 0.5, -9.83, GREY);
  y.rod([-2.5, h0, -10], [-2.5, h0 + 0.25, -10], 0.34, GEAR, { sides: 9, cap: true }); y.rod([-2.5, h0 + 0.25, -10], [-2.5, h0 + 0.8, -10], 0.2, STEEL, { sides: 9, r1: 0.27, cap: true });
  y.rod([-1.3, 2.40, -LONG + 0.05], [1.3, 2.40, -LONG + 0.05], 0.13, STEEL, { sides: 8 });
  for (const e of [1, -1]) y.rod([e * 1.35, 2.2, -LONG + 0.05], [e * 1.35, 2.85, -LONG + 0.05], 0.11, BLACK, { sides: 7, cap: true });
  y.rod([0.1, h0 + 1.6, tz - 0.3], [0, h0 + 1.08, -12.0], 0.035, STEEL, { sides: 4 });
  for (const [r, h] of [[0.42, 0.07], [0.38, 0.17]]) hose(y, Array.from({ length: 10 }, (_, i) => [-1.9 + r * Math.cos(i / 9 * 2 * Math.PI), h0 + h, -13.2 + r * Math.sin(i / 9 * 2 * Math.PI)]), 0.06, 0xb8a067, { sides: 4 });
  // The staff, with the sternlight's bracket.
  const [, sy, sz2] = s.stern;
  y.rod([0, 2.2, sz2 + 0.25], [0, sy + 1.3, sz2 + 0.1], 0.035, WHITE, { sides: 5 }); y.box(-0.1, sy - 0.16, sz2, 0.1, sy - 0.1, sz2 + 0.25, BLACK, { faces: 'xXYyzZ' });
}

export const tug = Object.freeze({ L: 32, B: 11.2, fb: 1.3, height: 12.8, seed: 7, mastFwd: [0, 12.7, 5.28], stern: [0, 2.9, -15.6], build });
