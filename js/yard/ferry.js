/* The ferry's plan (js/ship-yard.js): a ro-pax ship, high straight sides over a vehicle deck from the bow's doors to the
   stern ramps, three decks of passengers, the bridge right across her, two funnels abreast. */
import { YARD, lerp, smooth, boat, stairs, winch, bollards, mushroom, WHITE, CREAM, GREY, DARK, SOOT, STEEL } from './kit.js';
import { shape, shell, nose, wider, wall, glazed, floor, ring, flank, slab, row, abaft, inHull, port, seats, satdome, wheelhouse, casing } from './passenger.js';

const BLUE = 0x1b4577, RED = 0xb3271e, DECK = 0x3f6f5c, L = 140, B = 23.8, FB = 7.0, HW = 11.75, IN = 8.3;
/** The decks: over the vehicles, the lounges, the boats, the bridge. */
const [A, C, E, G] = [10.2, 12.85, 15.5, 18.15];
const deckAt = (z) => (z < -50.65 ? FB : A);

/** What is in the hull's sides: the vehicle deck's openings with their louvres, ports, doors, the strake, the bow's doors. */
function sides(y, rng, f) {
  for (const e of [1, -1]) {
    for (let i = 0; i < 17; i++) {
      const z = -45 + i * 5.2;
      inHull(y, f, e, z, 8.5, 3.5, 1.75, GREY, {}, 0.03); inHull(y, f, e, z, 8.5, 3.2, 1.45, 0x101416, { kind: YARD.matt }, 0.05);
      for (const h of [8.1, 8.5, 8.9]) inHull(y, f, e, z, h, 3.2, 0.12, STEEL, {}, 0.08);
    }
    for (let z = -40; z < 44; z += 3.4) if (Math.abs(z - 26) > 3.4) port(y, rng, f, e, z, 5.0, 0.55, 0.55);
    for (const [z, h, w, t] of [[26, 4.6, 2.4, 2.3], [-52, 4.3, 2.0, 2.2]]) { inHull(y, f, e, z, h, w, t, STEEL, {}, 0.03); inHull(y, f, e, z, h, w - 0.16, t - 0.16, BLUE, {}, 0.05); }
    // The rubbing strake.
    const at = (z, h, o) => [e * (f.breadth(z, h) + o), h, z];
    for (let i = 0; i < 18; i++) y.beam(at(lerp(-66, 46, i / 18), 2.55, 0.1), at(lerp(-66, 46, (i + 1) / 18), 2.55, 0.1), 0.36, 0.34, SOOT, { kind: YARD.matt });
    // The clamshell doors of the bow: their after edge, their foot, the hinges' housings on the deck.
    const seam = (p, q, w, h) => { const k = e * w / 2; y.quad(at(p[0] + k, p[1] - h, 0.05), at(q[0] - k, q[1] - h, 0.05), at(q[0] - k, q[1] + h, 0.05), at(p[0] + k, p[1] + h, 0.05), DARK, { kind: YARD.matt }); };
    const edge = (h) => f.stem(h) - 10.5;
    for (let i = 0; i < 6; i++) { const a = lerp(2.1, 10.9, i / 6), b = lerp(2.1, 10.9, (i + 1) / 6), k = e * 0.09; y.quad(at(edge(a) + k, a, 0.05), at(edge(a) - k, a, 0.05), at(edge(b) - k, b, 0.05), at(edge(b) + k, b, 0.05), DARK, { kind: YARD.matt }); }
    for (let i = 0; i < 5; i++) { const z0 = lerp(edge(2.1), f.stem(2.1) - 0.4, i / 5), z1 = lerp(edge(2.1), f.stem(2.1) - 0.4, (i + 1) / 5); if (e > 0) seam([z1, 2.1], [z0, 2.1], 0, 0.08); else seam([z0, 2.1], [z1, 2.1], 0, 0.08); }
    y.box(e * 5.2 - 0.7, A, 57.2, e * 5.2 + 0.7, A + 1.5, 60.6, WHITE, { foot: 0.6 });
    // Her anchor.
    const ay = 7.9, az = 53.5, ax = f.breadth(az, ay);
    y.rod([e * (ax - 0.4), ay + 0.4, az], [e * (ax + 0.12), ay + 0.2, az], 0.75, WHITE, { sides: 10, r1: 0.65 });
    y.beam([e * (ax + 0.14), ay + 0.5, az], [e * (ax - 0.02), ay - 1.1, az], 0.26, 0.24, SOOT, { ends: true });
    y.beam([e * ax, ay - 1.05, az - 0.85], [e * ax, ay - 1.05, az + 0.85], 0.34, 0.34, SOOT, { ends: true });
  }
  for (let i = 0; i < 5; i++) { const a = lerp(1.6, 11.2, i / 5), b = lerp(1.6, 11.2, (i + 1) / 5); y.rod([0, a, f.stem(a) - 0.02], [0, b, f.stem(b) - 0.02], 0.1, DARK, { sides: 4, kind: YARD.matt }); }
}

/** The stern: two ramps, shut, in their frames; the mooring deck behind them. */
function sternRamps(y, f) {
  const lo = 1.5, hi = 7.9, zAt = (h) => f.aft(h) - 0.06, n = 5, H = (i) => lerp(lo, hi, i / n);
  const post = (x, w) => { for (let i = 0; i < n; i++) y.beam([x, H(i), f.aft(H(i)) - 0.1], [x, H(i + 1), f.aft(H(i + 1)) - 0.1], w, 0.5, WHITE); y.beam([x, FB, x ? -69.75 : -69.2], [x, 9.3, x ? -69.75 : -69.2], w, 0.6, WHITE); };
  for (const e of [1, -1]) {
    const x0 = Math.min(e * 1.0, e * 9.1), x1 = Math.max(e * 1.0, e * 9.1);
    for (let i = 0; i < n; i++) {
      const a = H(i), b = H(i + 1), za = zAt(a), zb = zAt(b);
      y.quad([x1, a, za - 0.22], [x0, a, za - 0.22], [x0, b, zb - 0.22], [x1, b, zb - 0.22], STEEL);
      y.quad([x1, a, za + 0.1], [x1, a, za - 0.22], [x1, b, zb - 0.22], [x1, b, zb + 0.1], STEEL, { ao: 0.8 });
      y.quad([x0, a, za - 0.22], [x0, a, za + 0.1], [x0, b, zb + 0.1], [x0, b, zb - 0.22], STEEL, { ao: 0.8 });
    }
    y.box(x0, FB, zAt(hi) - 0.22, x1, hi, zAt(hi) + 0.05, STEEL, { faces: 'YZ', ao: 0.8 });
    for (let i = 0; i < 6; i++) { const h = lerp(lo + 0.5, hi - 0.4, i / 5); y.box(x0 + 0.15, h - 0.09, zAt(h) - 0.38, x1 - 0.15, h + 0.09, zAt(h) - 0.2, GREY, { faces: 'xXYyz' }); }
    for (const x of [x0 + 1.9, x1 - 1.9]) for (let i = 0; i < n; i++) y.beam([x, H(i), zAt(H(i)) - 0.3], [x, H(i + 1), zAt(H(i + 1)) - 0.3], 0.22, 0.2, GREY);
    // The posts beside them, the hoisting wires and their sheaves.
    post(e * 9.6, 0.7);
    y.rod([e * 8.6, 9.0, -69.2], [e * 8.6, hi - 0.3, zAt(hi) - 0.3], 0.05, DARK, { sides: 3 });
    y.rod([e * 1.6, 9.0, -69.2], [e * 1.6, hi - 0.3, zAt(hi) - 0.3], 0.05, DARK, { sides: 3 });
    winch(y, e * 5.6, FB, -65.2); bollards(y, e * f.breadth(-66, FB) * 0.9, FB, -66); bollards(y, e * f.breadth(-57, FB) * 0.92, FB, -57); mushroom(y, e * 9.6, FB, -61);
    y.rail([[e * (f.breadth(-53, FB) - 0.2), FB, -53], [e * (f.breadth(-69, FB) - 0.2), FB, -69]], { step: 2.6 });
    stairs(y, [e * 9.6, FB, -56.5], [e * 9.6, A, -51.6], 0.9);
  }
  post(0, 0.9);
  y.box(-10, 8.95, -69.95, 10, 9.4, -69.35, WHITE, { faces: 'xXYyzZ' });
  y.box(-0.25, 8.02, -70.1, 0.25, 8.14, -69.4, WHITE, { faces: 'xXYyzZ' });
  y.rod([0, 9.4, -69.6], [0, 12.4, -70.2], 0.05, WHITE, { sides: 4 });
}

/** The passengers' decks. */
function decks(y, rng) {
  const back = -50, tiers = [[A, C, 46.5, 9.5, back], [C, E, 44, 9.5, -46.5]];
  // Under them, the after end of the vehicle deck.
  y.box(-HW, FB, back - 1.08, HW, A + 0.02, back, WHITE, { faces: 'zY', ao: 0.8 });
  for (const e of [1, -1]) y.box(e * 5 - 3.4, FB + 0.1, back - 1.12, e * 5 + 3.4, A - 0.35, back - 1.12, DARK, { faces: 'z', ao: 0.8 });
  tiers.forEach(([a, b, F, sag, aft], k) => {
    const pts = nose(F, HW, sag, 14), lip = wider(pts, 0.12);
    wall(y, pts, a, b, WHITE, { ao: 1 }); wall(y, lip, b - 0.18, b + 0.06, WHITE);
    floor(y, lip, k ? 24 : nose(tiers[1][2], HW, tiers[1][3], 14), b + 0.06, DECK);
    if (k) glazed(y, wider(pts, 0.05).slice(2, 13), a + 0.75, a + 2.0, { pitch: 1.7 }); else ring(y, rng, pts, a + 1.5, { w: 1.5, h: 1.1, pitch: 2.3 });
    for (const e of [1, -1]) {
      flank(y, e, HW, a, b, aft, F - sag, WHITE, { ao: [0.93, 0.93, 1, 1] });
      slab(y, e, HW, HW + 0.12, b - 0.18, b + 0.06, aft, F - sag, WHITE, { faces: e > 0 ? 'XYyz' : 'xYyz' });
      slab(y, e, HW, B / 2 - 0.03, a, a, aft, F - sag, WHITE, { faces: 'Y' });
      row(y, rng, e, HW, a + 1.45, aft + 1.5, F - sag - 0.3, { w: k ? 1.75 : 1.55, h: 1.15, pitch: 2.25 });
    }
    y.quad([HW, a, aft], [-HW, a, aft], [-HW, b, aft], [HW, b, aft], WHITE, { ao: [0.75, 0.75, 1, 1] });
    for (let i = 0; i < 8; i++) abaft(y, rng, (i - 3.5) * 2.7, a + 1.3, aft, i === 1 || i === 6 ? 1.0 : 1.7, i === 1 || i === 6 ? 2.0 : 1.15);
  });
  // The open deck aft on the lounges, its rail and benches, the way down.
  y.box(-HW, C - 0.18, -50.2, HW, C + 0.06, -46.5, DECK, { faces: 'Y', kind: YARD.deck }); y.box(-HW, C - 0.18, -50.2, HW, C + 0.06, -46.5, WHITE, { faces: 'xXyz' });
  y.rail([[HW - 0.1, C, -46.6], [HW - 0.1, C, -50.1], [0.1 - HW, C, -50.1], [0.1 - HW, C, -46.6]], { step: 2.2 });
  // The boat deck, right aft round the funnels.
  y.box(-HW - 0.12, E, -46.7, HW + 0.12, E + 0.06, 24, DECK, { faces: 'Y', kind: YARD.deck }); y.box(-HW - 0.12, E - 0.18, -46.7, HW + 0.12, E + 0.06, -46.7, WHITE, { faces: 'z' });
  y.rail([[HW, E, 23.9], [HW, E, -46.6], [-HW, E, -46.6], [-HW, E, 23.9]], { step: 2.8 });
  for (const e of [1, -1]) { stairs(y, [e * 10.6, C, -49.6], [e * 10.6, E, -46.9], 0.8); seats(y, rng, e > 0 ? 3 : -10.6, e > 0 ? 10.6 : -3, -35.6, -29, E, { colors: [0xb98a4c, 0xd06a28], len: 2.2, px: 2.8, pz: 1.2, skip: 0.05 }); }
  // The upper house: right across her under the bridge, narrower abaft it, the boats beside it.
  const pts = nose(41, HW, 8, 14), lip = wider(pts, 0.12);
  wall(y, pts, E, G, WHITE); wall(y, lip, G - 0.18, G + 0.06, WHITE); floor(y, lip, 27, G + 0.06, DECK); ring(y, rng, pts, E + 1.5, { w: 1.3, h: 1.0, pitch: 2.4 });
  for (const e of [1, -1]) {
    flank(y, e, HW, E, G, 24, 33, WHITE); slab(y, e, IN, HW, E, G, 24, 24, WHITE, { faces: 'z' }); row(y, rng, e, HW, E + 1.45, 24.4, 33, { w: 1.2, h: 1.0, pitch: 2.2 });
    y.box(e > 0 ? IN : -HW - 0.12, G - 0.18, 23.8, e > 0 ? HW + 0.12 : -IN, G + 0.06, 33, WHITE, { faces: 'xXYz' });
    flank(y, e, IN, E, G, -28, 24, WHITE, { ao: [0.7, 0.7, 1, 1] }); row(y, rng, e, IN, E + 1.45, -27.5, 23.5, { w: 1.3, h: 1.1, pitch: 2.5, skip: 0.08 });
    slab(y, e, IN, IN + 0.5, G - 0.18, G + 0.06, -28.4, 24, WHITE, { faces: e > 0 ? 'XYyz' : 'xYyz' });
    y.rail([[e * (HW + 0.05), G, 26.9], [e * (HW + 0.05), G, 23.9], [e * (IN + 0.4), G, 23.9], [e * (IN + 0.4), G, -28.3], [0, G, -28.3]], { step: 2.8 });
    // Boats, the evacuation slides' stowage, rafts in their canisters.
    for (const z of [17, 7]) boat(y, e * 10.5, E + 2.6, z, e, IN);
    for (const z of [-2.2, -14.5]) { slab(y, e, 10.0, HW + 0.25, E, E + 2.0, z - 1.5, z + 1.5, WHITE, { foot: 0.7 }); slab(y, e, HW + 0.25, HW + 0.27, E + 0.35, E + 0.75, z - 1.1, z + 1.1, RED, { faces: e > 0 ? 'X' : 'x' }); }
    for (let i = 0; i < 9; i++) { const z = i < 4 ? -5 - i * 1.75 : -17.6 - (i - 4) * 1.95; y.rod([e * 10.9, E + 0.75, z - 0.7], [e * 10.9, E + 0.75, z + 0.7], 0.4, 0xf2f1ea, { sides: 7, cap: true }); y.box(e * 10.9 - 0.4, E, z - 0.5, e * 10.9 + 0.4, E + 0.4, z + 0.5, GREY, { faces: 'xXzZ' }); }
  }
  y.box(-IN - 0.5, G, -28.4, IN + 0.5, G + 0.06, 27, DECK, { faces: 'Y', kind: YARD.deck });
  y.box(-IN, E, -28, IN, G, -28, WHITE, { faces: 'z', ao: 0.95 }); for (const x of [-6, -3, 0, 3, 6]) abaft(y, rng, x, E + 1.3, -28, x ? 1.5 : 1.8, x ? 1.1 : 2.1);
  y.box(-IN - 0.5, G - 0.18, -28.4, IN + 0.5, G + 0.06, -28.4, WHITE, { faces: 'z' });
  // The sun deck: benches, a bar under its awning, ventilators.
  for (const e of [1, -1]) { seats(y, rng, e > 0 ? 2.2 : -7.6, e > 0 ? 7.6 : -2.2, -26.5, -2, G, { colors: [0xb98a4c, 0xd06a28, 0x2f6f9f], len: 2.2, px: 2.9, pz: 1.3, skip: 0.1 }); mushroom(y, e * 6.5, G, 22, 1.2); mushroom(y, e * 6.5, G, 14, 1.2); }
  y.box(-5, G, 2, 5, G + 2.6, 11, WHITE, { foot: 0.7 }); y.box(-5.6, G + 2.6, 0.6, 5.6, G + 2.75, 11.6, CREAM, { faces: 'xXYyzZ' });
  for (const e of [1, -1]) row(y, rng, e, 5, G + 1.4, 2.4, 10.8, { w: 1.6, h: 1.2, pitch: 2.3 });
}

/** A mast: a tapered post, its yard, the radars. */
function mast(y, z, foot, top, radars, light = 0) {
  y.beam([0, foot, z - 0.5], [0, top - 0.3, z - 0.4], 0.55, 0.7, WHITE, { ends: true });
  for (const e of [1, -1]) y.beam([e * 1.7, foot, z - 1.8], [e * 0.2, lerp(foot, top, 0.7), z - 0.5], 0.16, 0.18, WHITE);
  y.box(-2.4, lerp(foot, top, 0.72), z - 0.5, 2.4, lerp(foot, top, 0.72) + 0.12, z - 0.3, WHITE, { faces: 'xXYyzZ' });
  for (const x of [-2.2, -1.4, 1.4, 2.2]) y.rod([x, lerp(foot, top, 0.72), z - 0.4], [x, lerp(foot, top, 0.72) + 1.5, z - 0.4], 0.03, WHITE, { sides: 3 });
  for (const [h, wide] of radars) {
    y.box(-0.65, h - 0.12, z - 0.4, 0.65, h, z + 1.3, GREY, { faces: 'xXYyzZ' }); y.rod([0, h, z + 0.6], [0, h + 0.5, z + 0.6], 0.2, WHITE, { cap: true });
    y.beam([-wide / 2, h + 0.64, z + 0.8], [wide / 2, h + 0.64, z + 0.4], 0.22, 0.26, WHITE, { ends: true });
  }
  if (light) y.box(-0.3, top - 0.42, z - 0.4, 0.3, top - 0.32, z + 0.1, GREY, { faces: 'xXYyzZ' });
  y.rod([0, top - 0.4, z - 0.4], [0, top + 1.2, z - 0.4], 0.045, WHITE, { sides: 4 });
}

/** The bridge right across her, its mast; the funnels abreast and the after mast between them. */
function upperworks(y) {
  wheelhouse(y, { w: 12.3, z: 35.65, sweep: 0.8, back: 27, hw: IN, a: G, sill: 19.05, head: 20.1, roof: 20.95, lean: 0.3, brow: 0.02, lamp: [11.68, 16.72, 34.6] });
  y.box(-7, 19.05, 26.96, 7, 20.1, 26.96, WHITE, { faces: 'z', kind: YARD.bridge, uvs: [0, 0, 9, 1] });
  y.rail([[-11.8, 20.95, 35.2], [11.8, 20.95, 35.2], [11.8, 20.95, 27.2], [-11.8, 20.95, 27.2], [-11.8, 20.95, 35.2]], { step: 2.8 });
  mast(y, 30.6, 20.95, 26.2, [[24.0, 3.8], [22.7, 2.6]]);
  satdome(y, 6.4, 20.95, 29.6, 0.95); satdome(y, -6.4, 20.95, 29.6, 0.7);
  y.rod([0, 20.95, 33.6], [0, 22.2, 33.6], 0.15, WHITE, { sides: 8, cap: true });
  for (const [x, h] of [[-10.8, 5.6], [10.8, 5.0], [-9, 3.4], [9.4, 4.2]]) y.rod([x, 20.95, 27.8], [x, 20.95 + h, 27.8], 0.035, WHITE, { sides: 3, r1: 0.012 });
  y.box(-4.2, E, -45, 4.2, G + 0.4, -37, WHITE, { foot: 0.7 });
  for (const e of [1, -1]) {
    const x = e * 6.5, z = -40.6;
    y.box(x - 2.3, E, -45.2, x + 2.3, E + 1.9, -36.2, WHITE, { foot: 0.7 });
    casing(y, x, z, E + 1.9, 25.2, [3.9, 1.95], [3.2, 1.55], 0.9, [[0, 0.5, BLUE], [0.5, 0.72, WHITE], [0.72, 0.92, BLUE], [0.92, 1, SOOT]], 16);
    for (const [dx, dz, r] of [[0, 1.1, 0.55], [-0.45, -0.6, 0.36], [0.45, -0.6, 0.36], [0, -1.8, 0.3]]) {
      y.rod([x + dx, 25, z - 0.9 + dz], [x + dx, 26.6, z - 1.2 + dz], r, SOOT, { sides: 8, kind: YARD.matt }); y.rod([x + dx, 26.58, z - 1.2 + dz], [x + dx, 26.6, z - 1.2 + dz], r * 0.86, 0x0a0b0c, { sides: 8, kind: YARD.matt, ao: 0.4, cap: true });
    }
    for (let i = 0; i < 5; i++) { const h = E + 0.4 + i * 0.28; slab(y, e, 6.5 + 2.3, 6.5 + 2.36, h, h + 0.12, -43.5, -38, DARK, { faces: e > 0 ? 'XYy' : 'xYy' }); }
  }
  mast(y, -41.2, G + 0.4, 27.7, [[24.4, 3.0]], 1);
}

/** The foredeck: windlass, winches, bollards, a breakwater before the house. */
function foredeck(y, f) {
  y.quad([-8.6, A, 50.0], [8.6, A, 50.0], [8.6, A + 1.5, 50.6], [-8.6, A + 1.5, 50.6], WHITE, { ao: [0.6, 0.6, 1, 1] }); y.quad([8.6, A, 49.9], [-8.6, A, 49.9], [-8.6, A + 1.5, 50.5], [8.6, A + 1.5, 50.5], WHITE, { ao: 0.7 });
  for (const e of [1, -1]) {
    winch(y, e * 3.6, A, 53.2); bollards(y, e * f.breadth(53, A) * 0.84, A, 53, e * 0.3); bollards(y, e * f.breadth(63, A) * 0.6, A, 63, e * 0.6); mushroom(y, e * 1.4, A, 61.5, 0.8);
    y.beam([e * 1.6, A + 0.9, 54], [e * 5.8, A + 0.15, 55.6], 0.22, 0.2, SOOT, { kind: YARD.matt });
  }
  y.rod([0, A, 67], [0, A + 3.4, 67.4], 0.06, WHITE, { sides: 5 });
}

export const ferry = Object.freeze({
  L, B, fb: FB, height: 28.9, seed: 29,
  form: Object.freeze({ L, B, fb: FB, runs: [0.34, 0.225], stern: [0.80, 0.97], rake: 7.5, full: 12.4, deck: deckAt, top: (z) => FB + (A - FB) * smooth(-55.5, -51, z) + 1.1 * smooth(41, 47, z) + 0.8 * smooth(56, 70, z) }),
  build(y, s, _, rng) {
    const f = shape(s);
    shell(y, f, L, { bands: [[BLUE, [-3, -1, 0.4, 1.7, 4, 6.4]], [RED, [6.4, 6.75]], [WHITE, [6.75, { deck: true }, { of: 1 }]]], extra: [-55.5, -54.6, -53.7, -52.8, -51.9, -51, -50.66, -50.64, 41, 43, 45, 47], deckPaint: DECK, inside: WHITE, covered: (z) => z > -50.65 && z < 36 });
    sides(y, rng, f); sternRamps(y, f); decks(y, rng); upperworks(y); foredeck(y, f);
  }
});
