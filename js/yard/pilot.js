/* The pilot boat's plan (js/ship-yard.js): a deep V that runs fast, a rubber fender all round, a clear foredeck to board from. */
import { YARD, clamp, lerp, smooth, windows, WHITE, CREAM, GREY, DARK, STEEL, RUBBER, SOOT, YELLOW } from './kit.js';
import { BLACK, curve, craftHull, hose, web, raft, lamp, scanner, whip, lifebuoy, door, bitts, ladder, sidelight, walls, plate, both, grown } from './craft.js';

const HULL = 0xd9531c, HOUSE = 0xe9eae5, DECK = 0x5b6468, FOUL = 0x1d2023, GRIP = 0xd9b12e;

const LETTERS = [
  [4, [[0, 0, 1, 5], [1, 4, 4, 5], [3, 2.9, 4, 4], [1, 1.9, 4, 2.9]]], [1, [[0, 0, 1, 5]]], [3.4, [[0, 0, 1, 5], [1, 0, 3.4, 1]]],
  [4, [[0, 0, 1, 5], [3, 0, 4, 5], [1, 4, 3, 5], [1, 0, 3, 1]]], [4, [[0, 4, 4, 5], [1.5, 0, 2.5, 4]]]
];

function build(y, s, f, rng) {
  const HALF = 2.42, LONG = 8.28;
  const deck = curve([[0, 1.18], [0.4, 1.30], [0.7, 1.62], [1, 2.12]]), top = (u) => deck(u) + 0.10;
  const keel = curve([[0, -0.55], [0.5, -0.85], [0.8, -0.75], [0.93, -0.3], [1, 0.3]]), chine = curve([[0, 0.02], [0.45, 0.10], [0.75, 0.48], [1, 1.35]]);
  const span = (u, r, p, q, a) => Math.min(Math.pow(1 - Math.pow(1 - clamp((1 - u) / r, 0, 1), p), q), a + (1 - a) * Math.sin(clamp(u / 0.35, 0, 1) * Math.PI / 2));
  // Half breadth: straight from the keel out to the chine, a step there (the spray rail), then flared up to the deck.
  const at = (u, h) => {
    const c = chine(u), k = keel(u), hard = HALF * 0.86 * span(u, 0.62, 1.9, 0.95, 0.92), edge = HALF * span(u, 0.42, 2.2, 0.62, 0.93);
    if (h <= c) return hard * Math.pow(clamp((h - k) / Math.max(0.05, c - k), 0, 1), 0.9);
    const t = clamp((h - c) / (top(u) - c), 0, 1);
    return lerp(Math.min(hard + 0.07, edge), edge, Math.pow(t, lerp(0.8, 1.5, smooth(0.5, 1, u))));
  };
  const z = (u, h) => lerp(-LONG + 0.12 * clamp(1 - h, 0, 1.5), LONG - 2.3 * Math.pow(1 - clamp((h + 0.7) / 2.9, 0, 1), 1.25), u);
  const stations = [0, 0.05, 0.13, 0.24, 0.36, 0.48, 0.58, 0.67, 0.75, 0.81, 0.86, 0.90, 0.935, 0.96, 0.98, 0.992, 1];
  craftHull(y, { at, z, top, deck, keel, stations, paint: HULL, bottom: FOUL, deckPaint: DECK, inside: DECK, cap: DARK, thick: 0.1, cuts: [0, 0.13, 0.3, 0.5, 0.75, 1], water: 0.12, bands: [[0, 1, WHITE]] });
  const uOf = (zz, h) => { let a = 0, b = 1; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (z(m, h) < zz) a = m; else b = m; } return (a + b) / 2; };
  const edgeAt = (zz) => { const u = uOf(zz, 1.6); return at(u, top(u)); }, d = (zz) => deck(uOf(zz, 1.6));

  // The fender: one thick rubber section round her at the deck, round the bow and across the transom; a lighter one below.
  const line = [0.0, 0.13, 0.24, 0.36, 0.48, 0.58, 0.67, 0.75, 0.81, 0.86, 0.90, 0.935, 0.96, 0.98, 0.992, 1];
  const round = (drop, off, us, aft = []) => { const half = [...aft, ...us.map((u) => { const h = top(u) - drop; return [at(u, h) + off * (1 - smooth(0.95, 1, u)), h, z(u, h) + off * smooth(0.88, 1, u)]; })]; half[half.length - 1][0] = 0; return [...half, ...half.slice(0, -1).reverse().map(([a, b, c]) => [-a, b, c])]; };
  hose(y, round(0.10, 0.08, line, [[0, 1.18, -LONG - 0.1], [2.05, 1.18, -LONG - 0.1]]), 0.18, RUBBER, { sides: 8 });
  hose(y, round(0.42, 0.04, line.slice(2)), 0.09, RUBBER, { sides: 6, ends: true });
  for (const e of [1, -1]) {
    // The spray rail along the chine; her sides' fender posts.
    const us = [0.03, 0.2, 0.4, 0.55, 0.68, 0.78, 0.86, 0.92];
    for (let i = 0; i + 1 < us.length; i++) {
      const p = (u, w, dh) => { const h = chine(u) + dh; return [e * (at(u, h + 0.03) + (w > 0 ? 0.02 + w * (1 - smooth(0.7, 0.92, u)) : w)), h, z(u, h)]; }, a = us[i], b = us[i + 1];
      const q = [p(a, 0.09, 0), p(b, 0.09, 0), p(b, -0.02, 0.09), p(a, -0.02, 0.09)]; if (e > 0) y.quad(q[1], q[0], q[3], q[2], WHITE); else y.quad(...q, WHITE);
    }
    // What she is, in white on her side: each letter's strokes [x0, y0, x1, y1] in fifths of its height.
    let from = -1.42;
    for (const [wide, strokes] of LETTERS) {
      for (const [x0, y0, x1, y1] of strokes) {
        const p = (a, b) => { const h = 0.45 + b * 0.108, zz = 0.55 - e * (from + a * 0.128), u = uOf(zz, h); return [e * (at(u, h) + 0.022), h, zz]; };
        y.quad(p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1), WHITE);
      }
      from += (wide + 1.2) * 0.128;
    }
    bitts(y, e * 1.95, d(-7.2), -7.2, Math.PI / 2, 0.62, STEEL); bitts(y, e * (edgeAt(4.6) - 0.35), d(4.6), 4.6, Math.PI / 2, 0.62, STEEL);
  }

  // The house: a trunk, the wheelhouse with its great raked panes, a roof with a brow over them, a coloured stripe.
  const base = both([[1.62, -3.9], [1.62, 2.35], [1.25, 3.2], [0, 3.32]]), SILL = 2.62, HEAD = 3.92, R = 4.18;
  walls(y, base, 1.1, SILL, HOUSE, { foot: 0.6 });
  walls(y, grown(base, 0.012), 2.16, 2.40, HULL);
  const foot = both([[1.62, -1.75], [1.62, -0.40], [1.62, 1.0], [1.62, 2.35], [1.25, 3.2], [0, 3.32]]), lean = (x, zz) => [x * 0.90, zz + lerp(0.10, -1.12, Math.pow(clamp((zz + 1.75) / 4.1, 0, 1), 1.4))], head = foot.map(([x, zz]) => lean(x, zz));
  walls(y, foot, SILL, HEAD, HOUSE, { kind: YARD.bridge, lean, pane: 1.4 });
  // The corner posts stand between the panes, a thin line of steel over the glass.
  for (const [x, zz] of foot) { const [a, b] = lean(x, zz); y.rod([x, SILL, zz], [a, HEAD, b], 0.055, HOUSE, { sides: 5 }); }
  plate(y, grown(head, 0.14), R, R - HEAD, HOUSE); plate(y, grown(head, -0.05), R + 0.05, 0.05, CREAM, { under: false });
  walls(y, grown(head, 0.15), R - 0.13, R - 0.05, HULL);
  // Abaft it a lower cabin's roof with the engines' intakes on it.
  plate(y, both([[1.68, -4.0], [1.68, -1.7]]), SILL + 0.06, 0.1, CREAM);
  for (const e of [1, -1]) {
    windows(y, rng, [e * 1.62, 1.86, 1.0], [0, 0, -e], 3.2, { pitch: 1.0, w: 0.42, h: 0.30 });
    y.box(e > 0 ? 0.95 : -1.5, SILL + 0.06, -3.6, e > 0 ? 1.5 : -0.95, SILL + 0.62, -2.3, HOUSE);
    for (let k = 0; k < 3; k++) y.box(e > 0 ? 1.5 : -1.52, SILL + 0.16 + k * 0.14, -3.45, e > 0 ? 1.52 : -1.5, SILL + 0.23 + k * 0.14, -2.45, DARK, { faces: e > 0 ? 'X' : 'x' });
    raft(y, e * 0.55, SILL + 0.06, -2.9, 0.26, 0.9);
    lifebuoy(y, e * 1.63, 1.95, -3.2, [e, 0], 0.27);
    // Side door, and the handrails along the house and its roof.
    door(y, e * 1.625, 1.12, -1.15, [e, 0], CREAM, 0.62, 1.32);
    y.rod([e * 1.78, 2.5, -3.8], [e * 1.78, 2.5, 2.3], 0.022, GRIP, { sides: 4 }); for (const zz of [-3.6, -2.0, -0.4, 0.9, 2.2]) y.rod([e * 1.62, 2.5, zz], [e * 1.78, 2.5, zz], 0.018, GRIP, { sides: 3 });
    y.rod([e * 1.32, R + 0.2, -1.4], [e * 1.32, R + 0.2, 1.0], 0.022, STEEL, { sides: 4 }); for (const zz of [-1.4, -0.2, 1.0]) y.rod([e * 1.32, R, zz], [e * 1.32, R + 0.2, zz], 0.018, STEEL, { sides: 3 });
    // The sidelight on its bracket.
    sidelight(y, e, 1.85, 3.13, 3.23, 0.5);
    y.beam([e * 1.38, 2.5, 2.85], [e * 1.8, 2.96, 3.15], 0.05, 0.05, STEEL);
    // Wipers.
    y.beam([e * 0.62, SILL + 0.08, 3.17], [e * 0.28, SILL + 0.85, 2.52], 0.03, 0.03, DARK);
    lamp(y, [e * 1.05, R + 0.2, 1.7], [0, -0.12, 0.99], 0.13); y.rod([e * 1.05, R, 1.66], [e * 1.05, R + 0.14, 1.68], 0.03, STEEL, { sides: 4 });
    lamp(y, [e * 1.2, R + 0.12, -1.55], [0, -0.6, -0.8], 0.10);
    whip(y, e * 1.2, R, -1.2, 3.2); whip(y, e * 0.95, R, -1.5, 2.2);
  }
  door(y, 0, 1.12, -3.92, [0, -1], CREAM, 0.68, 1.36);

  // The mast on the roof, folded aft a little: radar forward, the pilot's white over red at the head, a blue flash.
  const [, my, mz] = s.mastFwd;
  for (const e of [1, -1]) y.beam([e * 0.55, R, mz - 0.75], [e * 0.17, my - 0.75, mz - 0.05], 0.09, 0.12, HOUSE);
  y.box(-0.36, 5.0, mz - 0.42, 0.36, 5.06, mz + 0.72, GREY, { faces: 'xXYyzZ' }); scanner(y, 0, 5.06, mz + 0.38, 1.3);
  y.box(-0.24, my - 0.78, mz - 0.16, 0.24, my - 0.72, mz + 0.16, HOUSE, { faces: 'xXYyzZ' }); y.rod([0, my - 0.75, mz], [0, my + 0.1, mz], 0.035, HOUSE, { sides: 5 });
  y.beam([-0.95, my - 0.95, mz - 0.1], [0.95, my - 0.95, mz - 0.1], 0.05, 0.05, HOUSE, { ends: true });
  for (const [h, c] of [[my - 0.5, 0x8e1a16], [my - 0.02, 0xd8dad6]]) y.rod([0, h - 0.09, mz], [0, h + 0.07, mz], 0.075, c, { sides: 8, cap: true });
  for (const e of [1, -1]) { y.rod([e * 0.9, my - 0.95, mz - 0.1], [e * 0.9, my - 0.72, mz - 0.1], 0.05, e > 0 ? 0x274f9c : BLACK, { sides: 6, cap: true }); whip(y, e * 0.7, my - 0.95, mz - 0.1, 1.3); }
  y.dome(0, R + 0.42, -1.15, 0.24, WHITE, { sides: 8, rings: 4 }); y.rod([0, R, -1.15], [0, R + 0.3, -1.15], 0.05, WHITE);

  // The foredeck: a wide walk to the boarding platform, high handrails on both its sides, a step up at the rail.
  const h1 = d(3.6), h2 = d(6.4);
  for (const e of [1, -1]) {
    const foot = [[e * 0.62, h1, 3.45], [e * 0.62, lerp(h1, h2, 0.5), 5.0], [e * 0.60, h2, 6.4]], up = (p, k) => [p[0], p[1] + k, p[2]];
    for (const k of [0.6, 1.12]) for (let i = 0; i < 2; i++) y.rod(up(foot[i], k), up(foot[i + 1], k), 0.03, GRIP, { sides: 5 });
    for (const p of [foot[0], [e * 0.62, lerp(h1, h2, 0.27), 4.25], foot[1], [e * 0.61, lerp(h1, h2, 0.77), 5.7], foot[2]]) y.rod(p, up(p, 1.12), 0.032, GRIP, { sides: 5 });
    y.rod([e * 0.62, h1 + 1.12, 3.45], [e * 1.2, SILL + 0.02, 3.18], 0.03, GRIP, { sides: 5 });
    // Rails along the side decks, open by the platform.
    const side = [-7.6, -5.8, -4.0].map((zz) => [e * (edgeAt(zz) - 0.16), d(zz), zz]);
    y.rail(side, { h: 0.95, step: 1.2, courses: 2, r: 0.024, color: STEEL });
    y.quad([-0.02 + e * 0.72, h1 + 0.015, 3.4], [-0.02 + e * 0.70, h2 + 0.015, 6.5], [0.02 + e * 0.70, h2 + 0.015, 6.5], [0.02 + e * 0.72, h1 + 0.015, 3.4], YELLOW);
    lamp(y, [e * 0.6, h2 + 1.2, 6.4], [0, -0.75, -0.66], 0.07);
  }
  const hp = d(7.0);
  y.box(-0.62, h2 - 0.02, 6.35, 0.62, hp + 0.22, 7.25, DECK, { kind: YARD.deck, foot: 0.7 }); y.box(-0.63, hp + 0.16, 7.2, 0.63, hp + 0.225, 7.26, YELLOW);
  y.rod([0, hp + 0.2, 7.05], [0, s.anchor, 7.05], 0.028, STEEL, { sides: 5, cap: true });
  y.box(-0.4, h1 - 0.02, 3.75, 0.4, h1 + 0.12, 4.5, GREY, { foot: 0.7 });
  bitts(y, 0, d(7.6), 7.62, 0, 0.55, STEEL);

  // Aft: the engine hatch, the ensign staff with the sternlight, the platform low over the water with its ladder and frame.
  const ha = d(-6);
  y.box(-1.1, ha - 0.02, -6.4, 1.1, ha + 0.30, -4.5, CREAM, { foot: 0.6 }); y.box(-0.5, ha + 0.30, -5.8, 0.5, ha + 0.36, -5.0, GREY);
  y.box(-1.35, 0.28, -LONG - 0.62, 1.35, 0.36, -LONG + 0.1, STEEL, { faces: 'xXYyz' });
  for (let k = -5; k <= 5; k++) y.quad([k * 0.24 - 0.03, 0.365, -LONG - 0.58], [k * 0.24 - 0.03, 0.365, -LONG - 0.02], [k * 0.24 + 0.03, 0.365, -LONG - 0.02], [k * 0.24 + 0.03, 0.365, -LONG - 0.58], DARK);
  for (const e of [1, -1]) {
    web(y, [e * 1.2, -0.25, -LONG + 0.05], [e * 1.2, 0.28, -LONG - 0.55], [e * 1.2, 0.28, -LONG], [e * 1.2, 0.0, -LONG + 0.05], STEEL);
    // The recovery frame over the platform.
    y.rod([e * 1.0, d(-7.8), -7.75], [e * 0.95, 2.95, -8.05], 0.05, GRIP, { sides: 6 }); y.rod([e * 0.97, 2.0, -7.9], [e * 1.0, d(-7.0), -7.0], 0.035, GRIP, { sides: 5 });
    y.rail([[e * (edgeAt(-7.6) - 0.16), d(-7.7), -7.62], [e * 1.1, d(-7.7), -8.0]], { h: 0.95, step: 1.2, courses: 2, r: 0.024, color: STEEL });
    y.box(e > 0 ? 1.45 : -1.75, 0.35, -LONG - 0.06, e > 0 ? 1.75 : -1.45, 0.62, -LONG + 0.06, SOOT, { faces: 'z' });
  }
  y.rod([-0.96, 2.95, -8.05], [0.96, 2.95, -8.05], 0.05, GRIP, { sides: 6 });
  y.rod([0, 2.95, -8.05], [0, 2.4, -8.05], 0.015, DARK, { sides: 3 });
  const [, sy, sz] = s.stern; y.box(-0.09, sy - 0.02, sz, 0.09, sy + 0.16, sz + 0.12, BLACK, { faces: 'xXYyzZ' });
  ladder(y, 0.4, -LONG - 0.04, 0.36, 1.25, [0, -1], STEEL, 0.4);
}

export const pilot = Object.freeze({ L: 17, B: 5.3, fb: 1.35, height: 7, seed: 5, mastFwd: [0, 6.33, -0.15], stern: [0, 2.7, -8.2], anchor: 4.13, build });
