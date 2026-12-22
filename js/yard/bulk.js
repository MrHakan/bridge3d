/* The bulk carrier's plan (js/ship-yard.js): five holds, four cranes. */
import { YARD, lerp, hull, house, funnel, forward, sternAndSides, bollards, mushroom, stairs, WHITE, GREY, DARK, STEEL, SOOT, YELLOW } from './kit.js';
import { FIRE, ladder, gooseneck, door, flood, raft, casing, spaced } from './gear.js';

/** Her holds' hatches from aft forward (z of each end, m), and how wide they are; the cranes stand between them. */
const HATCH = [[-60, -41.4], [-33.6, -15], [-7.2, 11.4], [19.2, 37.8], [45.6, 62.4]], WIDE = 17.4, COAMING = 1.75, COVER = 0.95;
const CRANES = [[-37.5, 1], [-11.1, 1], [15.3, 1], [41.7, 1]];
const LID = 0x7d8a84, BUFF = 0xd8cfae;

/** A bracket under a ledge: a plate square to the wall, wide at its foot. `out` the way it stands, [x, z]. */
function bracket(y, x, z, h0, h1, out, foot, head, color) {
  const t = [out[1] * 0.05, -out[0] * 0.05], p = (k, h, e) => [x + out[0] * k + t[0] * e, h, z + out[1] * k + t[1] * e], o = { ao: [0.6, 0.6, 1, 1] };
  y.quad(p(0, h0, 1), p(foot, h0, 1), p(head, h1, 1), p(0, h1, 1), color, o);
  y.quad(p(foot, h0, -1), p(0, h0, -1), p(0, h1, -1), p(head, h1, -1), color, o);
  y.quad(p(foot, h0, 1), p(foot, h0, -1), p(head, h1, -1), p(head, h1, 1), color, o);
}

/** Hatches: a coaming with its brackets, and steel covers in two folding pairs, wheels and cleats along their edges. */
function hatches(y, s) {
  const d = s.fb, hw = WIDE / 2, c = d + COAMING, top = c + COVER;
  HATCH.forEach(([a, b]) => {
    y.box(-hw, d, a, hw, c, b, s.deckPaint, { faces: 'xXzZ', foot: 0.5 });
    // The coaming's bar, that the covers lie on.
    y.box(-hw - 0.35, c - 0.1, a - 0.35, hw + 0.35, c, b + 0.35, s.deckPaint, { faces: 'xXYyzZ', ao: 0.8 });
    const n = Math.round((b - a) / 2.7), m = 5;
    for (let i = 0; i <= n; i++) for (const e of [1, -1]) bracket(y, e * hw, lerp(a + 0.15, b - 0.15, i / n), d, c - 0.1, [e, 0], 0.75, 0.3, s.deckPaint);
    for (let i = 0; i <= m; i++) for (const [z, e] of [[a, -1], [b, 1]]) bracket(y, lerp(-hw + 0.3, hw - 0.3, i / m), z, d, c - 0.1, [0, e], 0.75, 0.3, s.deckPaint);
    // Four panels, each a little higher in the middle; the two pairs' joint is the wider.
    const len = (b - a - 0.1) / 4;
    for (let i = 0; i < 4; i++) {
      const z0 = a + 0.05 + i * len + 0.09, z1 = z0 + len - (i === 1 ? 0.3 : 0.16), w = hw + 0.18, mid = top + 0.2, o = { kind: YARD.deck };
      y.quad([0, mid, z0], [0, mid, z1], [w, top, z1], [w, top, z0], LID, o); y.quad([-w, top, z0], [-w, top, z1], [0, mid, z1], [0, mid, z0], LID, o);
      y.box(-w, c + 0.04, z0, w, top, z1, LID, { faces: 'xX', foot: 0.7 });
      for (const [z, e] of [[z0, -1], [z1, 1]]) for (const k of [1, -1]) {
        const p = [[0, c + 0.04, z], [k * w, c + 0.04, z], [k * w, top, z], [0, mid, z]], open = (i === 0 && e < 0) || (i === 3 && e > 0);
        if (k * e > 0) y.quad(p[0], p[1], p[2], p[3], LID, { ao: open ? 0.9 : 0.35 }); else y.quad(p[1], p[0], p[3], p[2], LID, { ao: open ? 0.9 : 0.35 });
      }
      // The side plate's stiffeners, a wheel at the end of each pair, two beams across the top.
      for (const e of [1, -1]) {
        for (let k = 1; k < 3; k++) { const z = lerp(z0, z1, k / 3); y.box(Math.min(e * w, e * (w + 0.12)), c + 0.04, z - 0.05, Math.max(e * w, e * (w + 0.12)), top - 0.02, z + 0.05, LID, { faces: e > 0 ? 'XzZ' : 'xzZ', foot: 0.8 }); }
        if (i % 3) continue;
        const z = i ? z1 - 0.45 : z0 + 0.45; y.rod([e * w, c + 0.3, z], [e * (w + 0.28), c + 0.3, z], 0.27, DARK, { sides: 6, cap: true });
      }
      for (const k of [0.33, 0.67]) { const z = lerp(z0, z1, k); for (const e of [1, -1]) { const [p, q] = e > 0 ? [0, w - 0.3] : [-w + 0.3, 0], h = (x) => top + 0.2 * (1 - Math.abs(x) / w); y.quad([p, h(p) + 0.07, z - 0.1], [p, h(p) + 0.07, z + 0.1], [q, h(q) + 0.07, z + 0.1], [q, h(q) + 0.07, z - 0.1], LID, { ao: 1.08 }); y.quad([q, h(q), z - 0.1], [p, h(p), z - 0.1], [p, h(p) + 0.07, z - 0.1], [q, h(q) + 0.07, z - 0.1], LID, { ao: 0.75 }); } }
    }
    // A ladder up the coaming, a trimming hatch in each end panel.
    for (const e of [1, -1]) { ladder(y, e * (hw + 0.72), a + 1.1, d, c + 1.0, [e, 0], YELLOW); }
    for (const z of [a + len * 0.5, b - len * 0.5]) y.rod([4.6, top + 0.05, z], [4.6, top + 0.35, z], 0.42, GREY, { sides: 8, cap: true });
  });
}

/** Between the hatches: a masthouse, on it the crane's pedestal, and what is stowed about them. */
function cranes(y, s, f, rng) {
  const d = s.fb;
  CRANES.forEach(([z, e], i) => {
    const h = d + 2.9, w = 5.6;
    y.box(-w, d, z - 2.3, w, h, z + 2.3, WHITE, { foot: 0.55 });
    y.box(-w - 0.25, h, z - 2.5, w + 0.25, h + 0.1, z + 2.5, s.deckPaint, { faces: 'xXYyzZ' });
    y.rail([[-w - 0.2, h + 0.1, z - 2.45], [w + 0.2, h + 0.1, z - 2.45], [w + 0.2, h + 0.1, z + 2.45], [-w - 0.2, h + 0.1, z + 2.45], [-w - 0.2, h + 0.1, z - 2.45]], { step: 4, courses: 2 });
    door(y, w, d, z - 1.1, 1, true); door(y, -w, d, z + 1.1, -1, true);
    for (const k of [1, -1]) { mushroom(y, k * 4.4, h + 0.1, z + k * 1.4, 1.05); }
    ladder(y, w, z + 1.5, d, h + 1.1, [1, 0]);
    crane(y, z, h + 0.1, d, i === CRANES.length - 1 ? 19.4 : 22.2, i % 2 ? 1 : -1, e);
    // A grab on the deck beside each masthouse, on alternate sides; hydraulic units on the other.
    const k = i % 2 ? 1 : -1;
    grab(y, k * 8.6, d, z, rng);
    y.box(-k * 8.4 - 1.2, d, z - 0.9, -k * 8.4 + 1.2, d + 1.35, z + 0.9, s.deckPaint, { foot: 0.6 });
    y.rod([-k * 8.4 - 0.6, d + 1.35, z], [-k * 8.4 - 0.6, d + 1.75, z], 0.32, GREY, { sides: 7, cap: true });
  });
}
/** A deck crane: its pedestal from `h`, the slewing house with the cab and the winches, the jib lying forward in its crutch. */
function crane(y, z, h, d, reach, e) {
  const ring = d + 9.4, C = BUFF, r = 1.35, hz = 1.75, hx = 1.6, roof = ring + 5.6;
  y.rod([0, h, z], [0, h + 0.7, z], r + 0.5, C, { sides: 12, r1: r, ao: 0.75 });
  y.rod([0, h + 0.7, z], [0, ring - 0.9, z], r, C, { sides: 12 });
  y.rod([0, ring - 0.9, z], [0, ring - 0.1, z], r, C, { sides: 12, r1: r + 0.42 });
  y.rod([0, ring - 0.1, z], [0, ring + 0.15, z], r + 0.5, DARK, { sides: 12, cap: true });
  ladder(y, 0, z - r, h, ring - 0.2, [0, -1]);
  // The gallery under the slewing ring.
  const g = ring - 1.15, G = 2.45;
  y.box(-G, g - 0.08, z - G, G, g, z + G, GREY, { faces: 'xXYyzZ' });
  y.rail([[-G, g, z - G], [G, g, z - G], [G, g, z + G], [-G, g, z + G], [-G, g, z - G]], { step: 5, courses: 2 });
  // The house, its back sloped, louvres in its sides and the ropes' sheaves on its head.
  const b = ring + 0.15, z0 = z - hz - 0.5, z1 = z + hz, k = 1.5;
  y.quad([-hx, b, z1], [hx, b, z1], [hx, roof, z1 - 0.7], [-hx, roof, z1 - 0.7], C);
  y.quad([hx, b, z0], [-hx, b, z0], [-hx, roof - k, z0], [hx, roof - k, z0], C);
  y.quad([hx, roof - k, z0], [-hx, roof - k, z0], [-hx, roof, z0 + 1.6], [hx, roof, z0 + 1.6], C);
  y.quad([-hx, roof, z0 + 1.6], [-hx, roof, z1 - 0.7], [hx, roof, z1 - 0.7], [hx, roof, z0 + 1.6], C);
  for (const q of [1, -1]) {
    const p = [[q * hx, b, z1], [q * hx, b, z0], [q * hx, roof - k, z0], [q * hx, roof, z0 + 1.6], [q * hx, roof, z1 - 0.7]];
    if (q > 0) { y.quad(p[0], p[1], p[2], [q * hx, roof - k, z1 - 0.5], C); y.quad([q * hx, roof - k, z1 - 0.5], p[2], p[3], p[4], C); }
    else { y.quad(p[1], p[0], [q * hx, roof - k, z1 - 0.5], p[2], C); y.quad(p[2], [q * hx, roof - k, z1 - 0.5], p[4], p[3], C); }
    for (let i = 0; i < 3; i++) y.box(Math.min(q * hx, q * (hx + 0.05)), b + 1.9 + i * 0.3, z0 + 0.4, Math.max(q * hx, q * (hx + 0.05)), b + 2.05 + i * 0.3, z0 + 1.9, DARK, { faces: q > 0 ? 'XYy' : 'xYy' });
    y.box(q * 0.75 - 0.14, roof - 0.1, z1 - 1.9, q * 0.75 + 0.14, roof + 0.75, z1 - 0.8, C);
    y.rod([q * 0.75 - 0.2, roof + 0.45, z1 - 1.1], [q * 0.75 + 0.2, roof + 0.45, z1 - 1.1], 0.42, DARK, { sides: 7, cap: true });
  }
  door(y, 0.7, b - 0.2, z0, -1);
  // The driver's cab, hung out ahead at one side: glass all round.
  const cx = e * (hx + 0.85), c0 = b + 1.0, x0 = cx - 0.8, x1 = cx + 0.8, a0 = z1 - 1.0, a1 = z1 + 1.15, top = c0 + 2.4, glass = { kind: YARD.bridge };
  y.box(x0, c0, a0, x1, c0 + 0.75, a1, C, { faces: 'xXyzZ' });
  y.quad([x0, c0 + 0.75, a1], [x1, c0 + 0.75, a1], [x1, top, a1 - 0.25], [x0, top, a1 - 0.25], C, { ...glass, uvs: [0, 0, 1, 1] });
  y.quad([x1, c0 + 0.75, a1], [x1, c0 + 0.75, a0], [x1, top, a0], [x1, top, a1 - 0.25], C, { ...glass, uvs: [0, 0, 2, 1] });
  y.quad([x0, c0 + 0.75, a0], [x0, c0 + 0.75, a1], [x0, top, a1 - 0.25], [x0, top, a0], C, { ...glass, uvs: [0, 0, 2, 1] });
  y.quad([x1, c0 + 0.75, a0], [x0, c0 + 0.75, a0], [x0, top, a0], [x1, top, a0], C);
  y.box(x0 - 0.1, top, a0 - 0.1, x1 + 0.1, top + 0.12, a1, C, { faces: 'xXYyzZ' });
  // The jib: two box girders drawing together to the head, ties and braces between them.
  const heel = [ring + 1.1, z1 + 0.2], tip = [d + 7.6, z + reach], at = (t, w) => [w * lerp(1.15, 0.5, t), lerp(heel[0], tip[0], t), lerp(heel[1], tip[1], t)];
  for (const q of [1, -1]) {
    y.beam(at(0, q), at(0.5, q), 0.42, 0.95, C, { ends: true }); y.beam(at(0.5, q), at(1, q), 0.34, 0.72, C, { ends: true });
    y.box(q * 1.15 - 0.3, heel[0] - 0.55, z1 - 0.1, q * 1.15 + 0.3, heel[0] + 0.55, z1 + 0.5, DARK, { faces: 'xXYyzZ' });
  }
  for (let i = 1; i <= 6; i++) { const t = i / 6.2; y.beam(at(t, -1), at(t, 1), 0.24, 0.3, C); if (i < 6) y.beam(at(t, i % 2 ? 1 : -1), at((i + 1) / 6.2, i % 2 ? -1 : 1), 0.13, 0.13, C); }
  y.rod([-0.62, tip[0] + 0.1, tip[1] - 0.1], [0.62, tip[0] + 0.1, tip[1] - 0.1], 0.5, DARK, { sides: 10, cap: true });
  // Luffing and hoisting wires, the hook block made fast under the head.
  for (const x of [-0.85, -0.62, 0.62, 0.85]) y.rod([x, roof + 0.7, z1 - 1.0], [x * 0.7, tip[0] + 0.5, tip[1] - 0.2], 0.035, SOOT, { sides: 3 });
  y.rod([0, tip[0] - 0.3, tip[1] - 0.2], [0, tip[0] - 1.5, tip[1] - 0.2], 0.05, SOOT, { sides: 3 });
  y.box(-0.28, tip[0] - 2.5, tip[1] - 0.5, 0.28, tip[0] - 1.4, tip[1] + 0.1, YELLOW, { faces: 'xXYyzZ' });
  // The crutch, on the next masthouse's after edge or on posts of its own.
  const cz = tip[1] - 1.3, ch = lerp(heel[0], tip[0], 1 - 1.3 / (tip[1] - heel[1])) - 0.5, own = reach < 20, f0 = own ? d : d + 3.0;
  const px = own ? 1.6 : 1.3;
  for (const q of [1, -1]) y.beam([q * px, own ? d : d + 2.9, own ? cz : cz + 0.55], [q * 0.8, ch, cz], 0.26, 0.26, C);
  y.box(-1.1, ch - 0.12, cz - 0.2, 1.1, ch + 0.12, cz + 0.2, C, { faces: 'xXYyzZ' });
  y.beam([-px * 0.92, f0 + 1.2, cz + (own ? 0 : 0.4)], [px * 0.92, f0 + 1.2, cz + (own ? 0 : 0.4)], 0.18, 0.18, C);
  for (const q of [1, -1]) y.box(q * 1.0 - 0.08, ch + 0.1, cz - 0.2, q * 1.0 + 0.08, ch + 0.9, cz + 0.2, C, { faces: 'xXYzZ' });
}
/** A clamshell grab standing closed on the deck: two shells, the head over them, four arms. */
function grab(y, x, d, z) {
  const C = 0xa8752a, w = 1.35, h = d + 0.12;
  for (const e of [1, -1]) {
    const P = (a, b, c) => [x + c * w, h + b, z + e * a], q = (...p) => (e > 0 ? y.quad(...p, C) : y.quad(p[1], p[0], p[3], p[2], C));
    q(P(0.05, 0, -1), P(0.05, 0, 1), P(1.15, 0.75, 1), P(1.15, 0.75, -1));
    q(P(1.15, 0.75, -1), P(1.15, 0.75, 1), P(1.3, 1.6, 1), P(1.3, 1.6, -1));
    y.quad(P(1.3, 1.6, -1), P(1.3, 1.6, 1), P(0.05, 1.45, 1), P(0.05, 1.45, -1), 0x3a2f22, { ao: 0.6 });
    if (e > 0) y.quad(P(0.05, 1.45, -1), P(0.05, 1.45, 1), P(1.3, 1.6, 1), P(1.3, 1.6, -1), 0x3a2f22, { ao: 0.6 });
    for (const c of [1, -1]) {
      const v = [P(0.05, 0, c), P(1.15, 0.75, c), P(1.3, 1.6, c), P(0.05, 1.45, c)];
      if (c * e > 0) y.quad(v[1], v[0], v[3], v[2], C, { ao: 0.9 }); else y.quad(v[0], v[1], v[2], v[3], C, { ao: 0.9 });
      y.beam([x + c * w * 0.8, h + 1.55, z + e * 1.1], [x + c * 0.4, h + 3.1, z + e * 0.3], 0.16, 0.2, C);
    }
  }
  y.box(x - 0.7, h + 2.95, z - 0.45, x + 0.7, h + 3.45, z + 0.45, C, { faces: 'xXYyzZ' });
  for (const e of [1, -1]) y.rod([x + e * 0.35 - 0.1, h + 3.5, z], [x + e * 0.35 + 0.1, h + 3.5, z], 0.36, DARK, { sides: 8, cap: true });
}

/** The side decks: topside tanks' hatches and air pipes, the fire main and its hydrants, bollards, lights; before the house, stores. */
function sidedecks(y, s, f) {
  const d = s.fb, hw = s.house.width / 2, { z1 } = s.house;
  for (const e of [1, -1]) {
    HATCH.forEach(([a, b], i) => {
      const wide = (z) => f.breadth(z, d), mid = (a + b) / 2;
      for (const z of [a + 3, b - 3]) y.rod([e * (wide(z) - 2.2), d, z], [e * (wide(z) - 2.2), d + 0.6, z], 0.44, STEEL, { sides: 7, cap: true });
      for (const z of [a + 0.6, b + 1.2]) gooseneck(y, e * (wide(z) - 1.25), d, z, -e);
      if (i % 2 === 0) bollards(y, e * (wide(mid - 3) - 1.3), d, mid - 3, 0);
      // A hydrant and its hose box.
      const z = mid + 4, x = e * (WIDE / 2 + 1.35);
      y.rod([x, d + 0.3, z], [x, d + 1.0, z], 0.08, FIRE, { sides: 5, cap: true });
      y.box(x - 0.3, d + 0.5, z + 0.5, x + 0.3, d + 1.2, z + 1.1, FIRE);
    });
    y.rod([e * (WIDE / 2 + 1.35), d + 0.32, z1 + 1], [e * (WIDE / 2 + 1.35), d + 0.32, 61], 0.11, FIRE, { sides: 5 });
    y.rod([e * (WIDE / 2 + 1.7), d + 0.25, z1 + 1], [e * (WIDE / 2 + 1.7), d + 0.25, 61], 0.08, STEEL, { sides: 4 });
    raft(y, e * (hw + 2.4), d, z1 + 1.6);
    for (const z of [-13.4, 39.4]) flood(y, e * 5.2, d + 3, z, 4.6, -1);
  }
  // Steps up to the first hatch's gangway, by the house.
  stairs(y, [0, d, z1 + 1.0], [0, d + COAMING + COVER, z1 + 4.0], 0.8, YELLOW);
}

const PARTS = [hatches, cranes, casing, sidedecks];
export const bulk = Object.freeze({
  L: 190, B: 30.4, fb: 6.5, height: 36, paint: 0x5c231c, deckPaint: 0x44604f, inside: 0x44604f,
  mastFwd: [0, 22.28, 80.75], mastAft: [0, 33.22, -71.5], stern: [0, 8.35, -94.6],
  house: { z1: -66.5, depth: 11.6, width: 21.9, floor: 23.42, wings: 30.6 },
  funnel: { z0: -87.4, z1: -82.0, w: 5.4, top: 26.6, casing: 7.2, paint: 0xc9a227, band: 0x1f2a30 }, seed: 73,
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
