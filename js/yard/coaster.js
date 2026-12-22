/* The coaster's plan (js/ship-yard.js): a short-sea general cargo ship, one box hold, her house right aft. */
import { YARD, clamp, lerp, hull, windows, stairs, bollards, mushroom, WHITE, CREAM, GREY, DARK, SOOT, STEEL, YELLOW, ORANGE, RUBBER } from './kit.js';
import { draughtMarks } from './gear.js';

const COAMING = 0x6f3127, COVER = 0x77827c, COVER2 = 0x838d86, ROPE = 0xb9a77c;
const span = (e, a, b) => [Math.min(e * a, e * b), Math.max(e * a, e * b)];

/** The bulwark's inner side with its stays, the freeing ports, the fender bar, tyres hung over the side. */
function sides(y, s, f) {
  const z0 = -s.L / 2, z1 = f.foreAt - 1.6, n = 26;
  for (const e of [1, -1]) {
    const rows = Array.from({ length: n + 1 }, (_, i) => {
      const z = lerp(z0 + 0.12, z1, i / n), d = f.deck(z), t = f.top(z), b = f.breadth(z, t);
      return [[e * (f.breadth(z, d) - 0.12), d, z], [e * (b - 0.12), t + 0.01, z], [e * b, t + 0.01, z]];
    });
    y.sheet(rows.map((r) => r.slice(0, 2)), s.inside, { flip: e < 0, ao: 0.75 });
    y.sheet(rows.map((r) => r.slice(1)), s.paint, { flip: e < 0 });
    for (let z = -26; z < 33; z += 2.95) { const b = f.breadth(z, s.fb + 0.5) - 0.12; y.beam([e * (b - 0.42), s.fb, z], [e * b, s.fb + 0.95, z], 0.05, 0.12, s.inside); }
    // Freeing ports: the dark of them, and the water they have let run.
    for (const z of [-21, -12.2, -3.3, 5.5, 14.4, 23.2]) {
      const at = (h, dz) => [e * (f.breadth(z + dz, h) + 0.025), h, z + dz], [a, b] = e > 0 ? [0.8, -0.8] : [-0.8, 0.8];
      y.quad(at(s.fb + 0.10, a), at(s.fb + 0.10, b), at(s.fb + 0.46, b), at(s.fb + 0.46, a), SOOT, { kind: YARD.matt });
    }
    // The fender bar at the deck's height, doubled over the hold.
    const bar = (h, a, b, m) => { for (let i = 0; i < m; i++) { const p = lerp(a, b, i / m), q = lerp(a, b, (i + 1) / m); y.beam([e * (f.breadth(p, h) + 0.05), h, p], [e * (f.breadth(q, h) + 0.05), h, q], 0.36, 0.28, DARK, { ends: i === 0 || i === m - 1 }); } };
    bar(s.fb - 0.06, z0 + 0.35, 35, 14);
    for (const z of [-34, -23.6, -8.6, 9.6, 26.6]) {
      const b = f.breadth(z, 2.2) + 0.03, x = (v) => e * (b + v);
      y.rod([x(0), 2.25, z], [x(0.26), 2.25, z], 0.52, RUBBER, { sides: 12, kind: YARD.matt }); y.rod([x(0.255), 2.25, z], [x(0.26), 2.25, z], 0.52, 0x24272a, { sides: 12, r1: 0.44, cap: true, kind: YARD.matt });
      y.rod([x(0.262), 2.25, z], [x(0.27), 2.25, z], 0.26, 0x08090a, { sides: 10, cap: true, kind: YARD.matt });
      y.rod([x(0.14), 2.7, z], [e * (f.breadth(z, f.top(z)) + 0.05), f.top(z), z], 0.03, ROPE, { sides: 3 });
    }
  }
  // The bar goes on across the transom.
  const zt = f.aft(s.fb) - 0.02, bt = f.breadth(zt + 0.1, s.fb) + 0.1; y.beam([-bt, s.fb - 0.02, zt], [bt, s.fb - 0.02, zt], 0.3, 0.28, DARK, { ends: true });
  const zb = f.aft(f.top(z0)) + 0.12, b = f.breadth(zb, s.fb + 1) - 0.05;
  y.quad([-b, s.fb, zb], [b, s.fb, zb], [b, f.top(z0), zb], [-b, f.top(z0), zb], s.inside, { ao: 0.75 });
}

/** The hold: a high coaming with its stays, pontoon covers, the gantry that lifts them, ventilators, a ladder. */
function hold(y, s, rng) {
  const { z0, z1, w, coaming, cover, n } = s.hold, fb = s.fb, hw = w / 2, hc = fb + coaming, len = (z1 - z0) / n;
  y.box(-hw, fb, z0, hw, hc, z1, COAMING, { faces: 'xXzZ', foot: 0.5 });
  y.box(-hw - 0.34, hc - 0.14, z0 - 0.34, hw + 0.34, hc, z1 + 0.34, COAMING, { faces: 'xXYyzZ' });
  for (const e of [1, -1]) {
    // Stays, a horizontal stiffener between them, the gantry's rail.
    for (let i = 0; i <= 24; i++) {
      const z = lerp(z0 + 0.5, z1 - 0.5, i / 24), a = [e * hw, fb, z], b = [e * (hw + 0.72), fb, z], c = [e * (hw + 0.3), hc - 0.14, z], d = [e * hw, hc - 0.14, z];
      if (e > 0) { y.quad(a, b, c, d, COAMING, { ao: 0.8 }); y.quad(b, a, d, c, COAMING, { ao: 0.6 }); } else { y.quad(b, a, d, c, COAMING, { ao: 0.8 }); y.quad(a, b, c, d, COAMING, { ao: 0.6 }); }
    }
    const [a, b] = span(e, hw, hw + 0.24); y.box(a, fb + coaming * 0.5, z0, b, fb + coaming * 0.5 + 0.1, z1, COAMING, { faces: 'xXYy' });
    y.rod([e * (hw + 0.9), fb + 0.35, z0], [e * (hw + 0.9), fb + 0.35, z1], 0.07, STEEL, { sides: 5 });
    // Hold ventilators at its ends.
    for (const z of [z0 - 0.9, z1 + 1.1]) mushroom(y, e * (hw - 0.8), fb, z, 1.7);
  }
  // Pontoons: a skirt with ribs, a plate a little proud of its joint, lifting lugs.
  for (let i = 0; i < n; i++) {
    const a = z0 + i * len + 0.05, b = a + len - 0.1, c = i % 2 ? COVER : COVER2, up = hc + cover - (rng() < 0.3 ? 0.03 : 0);
    y.box(-hw - 0.22, hc + 0.02, a, hw + 0.22, up, b, c, { foot: 0.7 });
    for (const e of [1, -1]) for (let k = 0; k < 4; k++) { const [p, q] = span(e, hw + 0.22, hw + 0.34), z = lerp(a + 0.5, b - 0.5, k / 3); y.box(p, hc + 0.05, z - 0.05, q, up - 0.04, z + 0.05, c, { faces: e > 0 ? 'XYzZ' : 'xYzZ', ao: 0.85 }); }
    for (const x of [-hw * 0.62, hw * 0.62]) for (const z of [a + 0.8, b - 0.8]) y.box(x - 0.16, up, z - 0.1, x + 0.16, up + 0.12, z + 0.1, DARK);
    for (const x of [-hw / 3, hw / 3]) y.box(x - 0.05, up, a + 0.15, x + 0.05, up + 0.05, b - 0.15, c, { ao: 0.8 });
    y.box(-hw - 0.1, hc + cover - 0.12, b, hw + 0.1, hc + cover - 0.1, b + 0.1, SOOT, { faces: 'Y', kind: YARD.matt });
  }
  // The gantry, parked by the house: legs on the rails, a girder across, its walkway, hoists and motor.
  const g = z0 + 5.2, gx = hw + 0.9, gt = hc + cover + 1.9;
  for (const e of [1, -1]) {
    for (const dz of [-1.5, 1.5]) { y.beam([e * gx, fb + 0.75, g + dz * 1.15], [e * gx, gt, g + dz * 0.7], 0.3, 0.34, YELLOW); y.box(e * gx - 0.16, fb + 0.36, g + dz * 1.15 - 0.42, e * gx + 0.16, fb + 0.85, g + dz * 1.15 + 0.42, DARK); }
    y.beam([e * gx, fb + 0.95, g - 1.7], [e * gx, fb + 0.95, g + 1.7], 0.28, 0.3, YELLOW); y.beam([e * gx, fb + 2.9, g - 1.45], [e * gx, fb + 2.9, g + 1.45], 0.16, 0.18, YELLOW);
    y.rod([e * (hw - 1.9), gt, g], [e * (hw - 1.9), hc + cover + 0.35, g], 0.035, DARK, { sides: 3 }); y.beam([e * (hw - 1.9), hc + cover + 0.35, g - 1.2], [e * (hw - 1.9), hc + cover + 0.35, g + 1.2], 0.16, 0.16, YELLOW, { ends: true });
  }
  for (const dz of [-1.05, 1.05]) y.box(-gx - 0.2, gt - 0.1, g + dz - 0.2, gx + 0.2, gt + 0.55, g + dz + 0.2, YELLOW, { faces: 'xXYyzZ' });
  y.box(-gx, gt + 0.5, g - 0.85, gx, gt + 0.56, g + 0.85, GREY, { faces: 'Yy' }); y.rail([[-gx, gt + 0.56, g + 1.2], [gx, gt + 0.56, g + 1.2]], { step: 1.9, courses: 2 });
  y.box(gx - 2.3, gt + 0.56, g - 0.7, gx - 0.7, gt + 1.6, g + 0.7, YELLOW);
  // Ladders on to the hatch.
  for (const [x, z, t] of [[2.6, z0 - 0.42, -1], [-2.6, z1 + 0.42, 1]]) { for (const o of [-0.22, 0.22]) y.rod([x + o, fb, z + t * 0.2], [x + o, hc + cover, z], 0.03, YELLOW, { sides: 3 }); for (let h = fb + 0.4; h < hc + cover; h += 0.4) y.rod([x - 0.22, h, z + t * 0.12], [x + 0.22, h, z + t * 0.12], 0.02, YELLOW, { sides: 3 }); }
}

/** A coaster's house: a broad first tier, two of cabins, the small wheelhouse with panes all round, its mast. */
function smallHouse(y, s, f, rng) {
  const { z1, floor, tiers } = s.house, y0 = s.fb, n = tiers.length, dh = (floor - y0) / n;
  tiers.forEach(([hw, a, b], k) => {
    const h = y0 + k * dh, mid = h + dh * 0.56, uw = tiers[k + 1]?.[0] ?? hw;
    y.box(-hw, h, a, hw, h + dh, b, WHITE, { faces: 'xXzZ', foot: k ? 0.88 : 0.55 });
    y.box(-hw - 0.08, h + dh - 0.12, a - 0.08, hw + 0.08, h + dh, b + 0.08, k < n - 1 ? s.deckPaint : CREAM, { faces: 'xXYyzZ' });
    for (const e of [1, -1]) windows(y, rng, [e * hw, mid, (a + b) / 2 + (k ? 0 : 1)], [0, 0, -e], b - a - (k ? 0 : 2), { pitch: 2.15, w: 0.56, h: 0.72, skip: k ? 0 : 0.2 });
    if (k) { windows(y, rng, [0, mid, b], [1, 0, 0], hw * 2 - 0.6, { pitch: 2.0, w: 0.56, h: 0.72 }); }
    windows(y, rng, [k ? 0 : 2.2, mid, a], [-1, 0, 0], hw, { pitch: 2.2, w: 0.5, h: 0.6 });
    if (k < n - 1) { const m = h + dh; y.rail([[uw, m, b - 0.05], [hw - 0.08, m, b - 0.05], [hw - 0.08, m, a + 0.05], [-hw + 0.08, m, a + 0.05], [-hw + 0.08, m, b - 0.05], [-uw, m, b - 0.05]], { step: 1.9, r: 0.024 }); }
    // Doors to the deck, and the steps up abaft the house.
    for (const e of [1, -1]) { const [p, q] = span(e, hw, hw + 0.05); y.box(p, h + 0.15, a + 0.5, q, h + 2.1, a + 1.25, k ? STEEL : s.paint, { faces: e > 0 ? 'XYzZ' : 'xYzZ' }); }
    if (k < n - 1) { const x = k % 2 ? 1 : -1, up = h + dh; stairs(y, [x * (hw - 0.55), h, a - 2.1], [x * (hw - 0.55), up, a + 0.05], 0.7); }
  });
  // The wheelhouse, on a deck with narrow wings open to the sea.
  const { bw, bd, wings } = s.house, wx = wings / 2, zb = z1 - bd, sill = floor + 0.95, head = floor + 2.15, roof = floor + 2.6, lean = 0.32, [hw] = tiers[n - 1];
  y.box(-wx, floor - 0.1, z1 - 2.5, wx, floor + 0.08, z1 + 0.3, WHITE, { faces: 'xXYyzZ' });
  y.box(-hw - 0.1, floor - 0.1, tiers[n - 1][1] - 0.4, hw + 0.1, floor + 0.08, z1 - 2.5, WHITE, { faces: 'xXYyz' });
  y.rail([[hw, floor + 0.08, z1 - 2.5], [hw, floor + 0.08, tiers[n - 1][1] - 0.3], [-hw, floor + 0.08, tiers[n - 1][1] - 0.3], [-hw, floor + 0.08, z1 - 2.5]], { step: 1.7, r: 0.024 });
  for (const e of [1, -1]) {
    const [a, b] = span(e, bw, wx), [c, d] = span(e, wx - 0.06, wx);
    y.box(a, floor + 0.08, z1 + 0.22, b, floor + 1.12, z1 + 0.3, WHITE, { faces: 'xXYzZ' }); y.box(c, floor + 0.08, z1 - 2.5, d, floor + 1.12, z1 + 0.3, WHITE, { faces: 'xXYz' });
    y.rail([[e * (wx - 0.05), floor + 0.08, z1 - 2.45], [e * hw, floor + 0.08, z1 - 2.45]], { step: 1.4, r: 0.024 });
    for (const z of [z1 - 0.2, z1 - 2.1]) y.beam([e * hw, floor - 1.9, z], [e * (wx - 0.3), floor - 0.1, z], 0.1, 0.16, WHITE);
    y.rod([e * (wx - 0.5), floor, z1 - 0.35], [e * (wx - 0.5), floor + 1.25, z1 - 0.35], 0.08, STEEL, { sides: 6, cap: true });
    // The sidelight's screen on the wing's edge, red to port and green to starboard.
    const [sx, sy, sz] = s.side, [p, q] = span(e, wx, sx + 0.22); y.box(p, sy - 0.34, sz - 0.5, q, sy - 0.26, sz + 0.5, WHITE, { faces: 'xXYyzZ' }); y.box(p, sy - 0.26, sz - 0.5, q, sy + 0.3, sz - 0.42, DARK, { faces: 'xXYzZ' });
    // A lifebuoy on the wing.
    y.rod([(wx + 0.01) * e, floor + 0.62, z1 - 1.9], [(wx + 0.07) * e, floor + 0.62, z1 - 1.9], 0.34, ORANGE, { sides: 10, cap: true }); y.rod([(wx + 0.07) * e, floor + 0.62, z1 - 1.9], [(wx + 0.075) * e, floor + 0.62, z1 - 1.9], 0.19, WHITE, { sides: 8, cap: true });
  }
  y.box(-bw, floor + 0.05, zb, bw, sill, z1, WHITE, { faces: 'xXzZ', foot: 0.8 });
  const pane = (a, b, c, d, len) => y.quad(a, b, c, d, WHITE, { kind: YARD.bridge, uvs: [0, 0, Math.max(1, Math.round(len / 1.05)), 1] });
  pane([-bw, sill, z1], [bw, sill, z1], [bw, head, z1 + lean], [-bw, head, z1 + lean], bw * 2);
  pane([bw, sill, z1], [bw, sill, zb], [bw, head, zb], [bw, head, z1 + lean], bd); pane([-bw, sill, zb], [-bw, sill, z1], [-bw, head, z1 + lean], [-bw, head, zb], bd);
  pane([bw, sill, zb], [-bw, sill, zb], [-bw, head, zb], [bw, head, zb], bw * 2);
  y.box(-bw - 0.06, head, zb - 0.06, bw + 0.06, roof, z1 + lean + 0.06, WHITE, { faces: 'xXzZ' }); y.box(-bw - 0.22, roof, zb - 0.22, bw + 0.22, roof + 0.1, z1 + lean + 0.34, CREAM, { faces: 'xXYyzZ' });
  // On its roof: rails, compass, searchlight, aerials, a satellite dome, the mast with its radars.
  const m = roof + 0.1, zt = z1 + lean, [, my, mz] = s.mastAft;
  y.rail([[-bw, m, zt], [bw, m, zt], [bw, m, zb], [-bw, m, zb], [-bw, m, zt]], { step: 1.6, r: 0.022, h: 0.95 });
  y.rod([0, m, zt - 1.2], [0, m + 1.2, zt - 1.2], 0.13, WHITE, { cap: true });
  y.dome(bw - 0.9, m + 0.95, zb + 0.9, 0.46, WHITE, { sides: 9, rings: 4 }); y.rod([bw - 0.9, m, zb + 0.9], [bw - 0.9, m + 0.7, zb + 0.9], 0.1, WHITE);
  y.rod([-bw + 1, m, zt - 0.6], [-bw + 1, m + 0.75, zt - 0.6], 0.04, STEEL, { sides: 4 }); y.beam([-bw + 1, m + 0.9, zt - 0.8], [-bw + 1, m + 0.9, zt - 0.35], 0.3, 0.32, DARK, { ends: true });
  for (const [x, z, h] of [[bw - 0.2, zt - 0.4, 4.4], [-bw + 0.2, zb + 0.3, 5.2], [-bw + 0.5, zt - 1.6, 3.0]]) y.rod([x, m, z], [x, m + h, z], 0.03, WHITE, { r1: 0.01, sides: 4 });
  y.beam([0, m, mz], [0, my - 0.25, mz], 0.42, 0.5, WHITE);
  for (const e of [1, -1]) y.beam([e * 1.2, m, mz - 0.7], [e * 0.14, my - 2.0, mz - 0.1], 0.1, 0.1, WHITE);
  y.box(-1.9, my - 1.5, mz - 0.06, 1.9, my - 1.4, mz + 0.06, WHITE, { faces: 'xXYyzZ' }); y.box(-1.0, my - 0.65, mz - 0.05, 1.0, my - 0.57, mz + 0.05, WHITE, { faces: 'xXYyzZ' });
  for (const [dy, dz, wd] of [[-2.5, 0.95, 2.6], [-4.1, 0.95, 1.9]]) {
    const h = my + dy; y.box(-0.45, h - 0.1, mz, 0.45, h, mz + dz + 0.45, GREY, { faces: 'xXYyzZ' });
    y.rod([0, h, mz + dz], [0, h + 0.4, mz + dz], 0.17, WHITE, { cap: true }); y.beam([-wd / 2, h + 0.5, mz + dz + 0.12], [wd / 2, h + 0.5, mz + dz - 0.12], 0.14, 0.2, WHITE, { ends: true });
  }
  y.rod([0, my - 0.3, mz], [0, my + 0.9, mz], 0.035, WHITE, { sides: 4 });
}

/** A small boat with a rounded bow and a square stern: open, or under a hood. */
function smallBoat(y, x, yb, z, L, W, hood) {
  const rows = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7, k = 0.86 * Math.sqrt(Math.max(0, 1 - Math.pow(t, 3.4))) + 0.14 * (1 - t) + 0.01, up = 0.16 * t * t;
    rows.push([[0, -0.62 + 0.3 * t * t], [0.62 * k, -0.45 + 0.3 * t * t], [0.94 * k, -0.05], [k, 0.22 + up]].map(([a, h]) => [a * W / 2, yb + h, z + (t - 0.5) * L]));
  }
  const mirror = rows.map((r) => r.map(([a, h, q]) => [-a, h, q])), at = (rs) => rs.map((r) => r.map(([a, h, q]) => [x + a, h, q]));
  y.sheet(at(rows), ORANGE, { flip: true }); y.sheet(at(mirror), ORANGE);
  const top = rows.map((r) => r[3]);
  if (hood) {
    const cap = (r, sgn) => { const [a, h, q] = r[3]; return [[sgn * a, h, q], [sgn * a * 0.86, h + 0.55 * clamp(a * 2, 0, 1), q], [sgn * a * 0.4, h + 0.82 * clamp(a * 2, 0, 1), q], [0, h + 0.86 * clamp(a * 2, 0, 1), q]]; };
    y.sheet(at(rows.map((r) => cap(r, 1))), ORANGE, { flip: true }); y.sheet(at(rows.map((r) => cap(r, -1))), ORANGE);
    const c = cap(rows[0], 1);
    for (let i = 0; i < 3; i++) { const [p, q] = [c[i], c[i + 1]]; y.quad([x + p[0], p[1], p[2]], [x - p[0], p[1], p[2]], [x - q[0] - 0.001, q[1], q[2]], [x + q[0] + 0.001, q[1], q[2]], ORANGE, { ao: 0.9 }); }
    // Its ports, and the grab line round it.
    for (const e of [1, -1]) {
      for (const dz of [-0.3, -0.08, 0.14]) { const [p, q] = span(e, W * 0.41, W * 0.475); y.box(x + p, yb + 0.42, z + dz * L - 0.17, x + q, yb + 0.68, z + dz * L + 0.17, SOOT, { faces: e > 0 ? 'XYzZ' : 'xYzZ' }); }
      for (let i = 0; i + 1 < top.length - 1; i++) y.rod([x + e * (top[i][0] + 0.02), top[i][1] - 0.05, top[i][2]], [x + e * (top[i + 1][0] + 0.02), top[i + 1][1] - 0.05, top[i + 1][2]], 0.045, WHITE, { sides: 3 });
    }
  } else {
    for (let i = 0; i + 1 < top.length; i++) { const [p, q] = [top[i], top[i + 1]]; y.quad([x - p[0] * 0.8, p[1] - 0.22, p[2]], [x - q[0] * 0.8, q[1] - 0.22, q[2]], [x + q[0] * 0.8, q[1] - 0.22, q[2]], [x + p[0] * 0.8, p[1] - 0.22, p[2]], 0x3a3f42, { kind: YARD.matt }); }
    for (const e of [1, -1]) for (let i = 0; i + 1 < top.length; i++) y.rod([x + e * top[i][0], top[i][1], top[i][2]], [x + e * top[i + 1][0], top[i + 1][1], top[i + 1][2]], 0.13, ORANGE, { sides: 5 });
    y.box(x - 0.3, yb, z - L * 0.18, x + 0.3, yb + 0.85, z + 0.1, WHITE); y.box(x - 0.2, yb - 0.1, z - L / 2 - 0.4, x + 0.2, yb + 0.9, z - L / 2, DARK, { faces: 'xXYyzZ' });
  }
  const r0 = rows[0]; y.quad([x + r0[1][0], r0[1][1], r0[1][2]], [x - r0[1][0], r0[1][1], r0[1][2]], [x - r0[3][0], r0[3][1], r0[3][2]], [x + r0[3][0], r0[3][1], r0[3][2]], ORANGE, { ao: 0.9 });
}

/** Boats, rafts, the funnel, the store davit, and the mooring deck right aft. */
function after(y, s, f) {
  const { fb } = s, [t1, t2] = s.house.tiers, dh = (s.house.floor - fb) / s.house.tiers.length, d1 = fb + dh, d2 = d1 + dh, end = -s.L / 2;
  // The rescue boat to starboard on its cradle, a slewing davit over it; a small lifeboat to port in fixed davits.
  const bx = (t1[0] + t2[0]) / 2 + 0.55, bz = -38.2;
  smallBoat(y, -bx, d1 + 1.15, bz, 4.6, 1.8, false); smallBoat(y, bx, d1 + 1.25, bz, 5.2, 2.0, true);
  for (const e of [1, -1]) for (const dz of [-1.3, 1.3]) y.box(e * bx - 0.7, d1, bz + dz - 0.08, e * bx + 0.7, d1 + 0.75, bz + dz + 0.08, STEEL, { faces: 'xXzZ' });
  y.rod([-t1[0] + 0.45, d1, bz + 3.1], [-t1[0] + 0.45, d1 + 2.9, bz + 3.1], 0.17, WHITE, { sides: 7, cap: true }); y.beam([-t1[0] + 0.45, d1 + 2.8, bz + 3.2], [-bx, d1 + 3.7, bz + 0.1], 0.2, 0.26, WHITE, { ends: true }); y.rod([-bx, d1 + 3.6, bz + 0.15], [-bx, d1 + 1.9, bz + 0.1], 0.025, DARK, { sides: 3 });
  for (const dz of [-1.7, 1.7]) { y.beam([t2[0] + 0.2, d1, bz + dz], [t2[0] + 0.5, d1 + 3.1, bz + dz], 0.18, 0.24, WHITE); y.beam([t2[0] + 0.45, d1 + 3.05, bz + dz], [bx + 0.35, d1 + 3.2, bz + dz], 0.16, 0.2, WHITE, { ends: true }); y.rod([bx, d1 + 3.1, bz + dz], [bx, d1 + 1.9, bz + dz], 0.025, DARK, { sides: 3 }); }
  // Liferafts in their canisters.
  for (const e of [1, -1]) for (const z of [-34.2, -32.8]) { const x = e * (t1[0] - 0.55); y.rod([x, d1 + 0.62, z - 0.55], [x, d1 + 0.62, z + 0.55], 0.33, WHITE, { sides: 9, cap: true }); y.rod([x, d1 + 0.62, z + 0.55], [x, d1 + 0.62, z - 0.55], 0.33, WHITE, { sides: 9, cap: true }); y.box(x - 0.3, d1, z - 0.4, x + 0.3, d1 + 0.3, z + 0.4, DARK, { faces: 'xXzZ' }); }
  // The funnel, short and square with its corners cut, on the after end of the second tier.
  const { x, z0, z1, w, top, paint, band } = s.funnel, hw = w / 2, zc = (z0 + z1) / 2, dz = (z1 - z0) / 2;
  const ring = (h) => [[-1, 0.6], [-0.6, 1], [0.6, 1], [1, 0.6], [1, -0.7], [0.7, -1], [-0.7, -1], [-1, -0.7]].map(([a, b]) => [x + a * hw, h, zc + b * dz - (h - d2) * 0.05]);
  for (const [a, b, c] of [[d1, lerp(d2, top, 0.42), paint], [lerp(d2, top, 0.42), lerp(d2, top, 0.74), band], [lerp(d2, top, 0.74), top - 0.35, paint], [top - 0.35, top, SOOT]]) { const p = ring(a), q = ring(b); for (let i = 0; i < 8; i++) y.quad(p[i], p[(i + 1) % 8], q[(i + 1) % 8], q[i], c); }
  const r = ring(top); y.quad(r[0], r[1], r[2], r[3], SOOT); y.quad(r[4], r[5], r[6], r[7], SOOT); y.quad(r[0], r[3], r[4], r[7], SOOT);
  for (const [dx, q, rr, hh] of [[0, 0.25, 0.3, 1.1], [-0.55, -0.4, 0.14, 0.8], [0.55, -0.4, 0.14, 0.8]]) y.rod([x + dx, top - 0.05, zc + q - 0.3], [x + dx, top + hh, zc + q - 0.5], rr, SOOT, { sides: 8, kind: YARD.matt, cap: true });
  for (const e of [1, -1]) for (let i = 0; i < 4; i++) { const [a, b] = span(e, hw * 0.98, hw + 0.05); y.box(x + a, d2 + 0.5 + i * 0.26, zc - 0.7, x + b, d2 + 0.62 + i * 0.26, zc + 0.5, DARK, { faces: e > 0 ? 'XYyzZ' : 'xYyzZ' }); }
  // A provision davit by the funnel, the air conditioning's box, fire stations, gas bottles.
  y.rod([-4.6, d1, -42.6], [-4.6, d1 + 3.6, -42.6], 0.15, WHITE, { sides: 7, cap: true }); y.beam([-4.6, d1 + 3.5, -42.4], [-4.9, d1 + 4.3, -45.6], 0.18, 0.22, YELLOW, { ends: true }); y.rod([-4.9, d1 + 4.2, -45.4], [-4.9, d1 + 2.9, -45.4], 0.025, DARK, { sides: 3 });
  y.box(2.6, d1, -43.0, 4.6, d1 + 1.3, -41.4, STEEL, { foot: 0.7 }); y.box(2.75, d1 + 0.3, -43.04, 4.45, d1 + 1.05, -43.0, DARK, { faces: 'z' });
  for (const e of [1, -1]) { y.box(e * 6.62 - 0.12, fb + 0.7, -32.2, e * 6.62 + 0.12, fb + 1.5, -31.5, 0xa32b1f); mushroom(y, e * 3.4, fb, end + 1.3, 0.8); mushroom(y, e * (t1[0] - 1.0), d1, -42.6, 0.8); }
  for (let i = 0; i < 4; i++) y.rod([-3.2 + i * 0.32, d1, -41.3], [-3.2 + i * 0.32, d1 + 1.35, -41.3], 0.14, i < 2 ? 0x2d5d86 : 0x8a2f25, { sides: 6, cap: true });
  // Right aft: a mooring winch, bollards, fairleads, the ensign staff, the stern light's bracket.
  smallWinch(y, 0, fb, end + 2.7, s.gear);
  for (const e of [1, -1]) { bollards(y, e * f.breadth(end + 2, fb) * 0.8, fb, end + 2.2); bollards(y, e * 6.7, fb, -25.2); y.box(e * 4.6 - 0.4, f.top(end) - 0.02, end + 0.02, e * 4.6 + 0.4, f.top(end) + 0.3, end + 0.4, DARK); }
  y.rod([1.4, fb, end + 0.7], [1.4, fb + 3.9, end + 0.1], 0.04, WHITE, { sides: 4 });
  y.rod([0, fb, end + 0.62], [0, s.stern[1] - 0.2, end + 0.45], 0.06, WHITE, { sides: 5 }); y.box(-0.22, s.stern[1] - 0.26, end + 0.15, 0.22, s.stern[1] - 0.18, end + 0.62, WHITE, { faces: 'xXYyzZ' });
}

/** A mooring winch athwart, a small ship's: one drum with rope on it, a warping end each side. */
function smallWinch(y, x, h, z, c) {
  y.box(x - 1.5, h, z - 0.5, x + 1.5, h + 0.2, z + 0.5, c, { foot: 0.6 });
  for (const d of [-0.75, 0.55]) y.rod([x + d, h + 0.66, z], [x + d + 0.05, h + 0.66, z], 0.5, c, { sides: 11, cap: true }); y.rod([x + 0.6, h + 0.66, z], [x - 0.76, h + 0.66, z], 0.5, c, { sides: 11, cap: true, r1: 0.5 });
  y.rod([x - 0.7, h + 0.66, z], [x + 0.55, h + 0.66, z], 0.36, ROPE, { sides: 9, kind: YARD.matt }); y.box(x + 0.75, h + 0.2, z - 0.36, x + 1.35, h + 0.95, z + 0.36, c);
  for (const e of [-1, 1]) y.rod([x + e * 1.35, h + 0.66, z], [x + e * 1.85, h + 0.66, z], 0.17, STEEL, { sides: 8, r1: 0.23, cap: true });
}

/** The forecastle: its break with doors and steps, the windlass, bollards, the foremast, the anchors. */
function forecastle(y, s, f) {
  const { fb } = s, z = f.foreAt, h = f.deck(z + 4), b = f.breadth(z - 2.2, fb) - 0.3, [, mh, mz] = s.mastFwd;
  // The break is a wall: the deck behind it rises.
  y.quad([b, fb, z - 2.3], [-b, fb, z - 2.3], [-b, h + 0.02, z - 2.3], [b, h + 0.02, z - 2.3], WHITE, { ao: [0.6, 0.6, 1, 1] });
  const c = f.breadth(z + 2.6, h) - 0.25; y.quad([-b, h + 0.02, z - 2.3], [-c, h + 0.02, z + 2.6], [c, h + 0.02, z + 2.6], [b, h + 0.02, z - 2.3], s.deckPaint, { kind: YARD.deck });
  for (const x of [-3.4, 2.7]) y.box(x, fb + 0.2, z - 2.36, x + 0.72, fb + 2.0, z - 2.3, s.paint, { faces: 'xXYz' });
  y.rail([[b, h, z - 2.25], [-b, h, z - 2.25]], { step: 1.7, r: 0.026 }); stairs(y, [5.3, fb, z - 4.4], [5.3, h, z - 2.4], 0.7);
  // Windlass: two gypsies on one shaft, a warping end each side.
  const g = mz + 1.7;
  y.box(-1.9, h, g - 0.6, 1.9, h + 0.2, g + 0.6, s.gear, { foot: 0.6 }); y.rod([-2.3, h + 0.75, g], [2.3, h + 0.75, g], 0.13, STEEL, { sides: 6, cap: true }); y.box(-0.5, h + 0.2, g - 0.5, 0.5, h + 1.2, g + 0.5, s.gear);
  for (const e of [1, -1]) {
    y.rod([e * 0.85, h + 0.75, g], [e * 1.3, h + 0.75, g], 0.46, DARK, { sides: 10, cap: true }); y.rod([e * 2.0, h + 0.75, g], [e * 2.45, h + 0.75, g], 0.2, STEEL, { sides: 8, r1: 0.27, cap: true });
    y.beam([e * 1.08, h + 1.0, g + 0.3], [e * 1.2, h + 0.1, g + 1.9], 0.16, 0.12, SOOT, { kind: YARD.matt });
    bollards(y, e * f.breadth(z + 2.4, h) * 0.84, h, z + 1.2); mushroom(y, e * 2.6, h, z + 0.4, 0.9);
    // The anchor in its hawse.
    const ay = 4.4, az = f.stem(ay) - 5.2, ax = f.breadth(az, ay), X = (v) => e * (ax + v);
    y.rod([X(-0.3), ay + 0.3, az], [X(0.12), ay + 0.15, az], 0.46, s.paint, { sides: 10, r1: 0.4 });
    y.beam([X(0.1), ay + 0.3, az], [X(0.0), ay - 0.95, az + 0.05], 0.2, 0.18, SOOT, { ends: true }); y.beam([X(0.0), ay - 0.9, az - 0.62], [X(0.05), ay - 0.9, az + 0.7], 0.24, 0.26, SOOT, { ends: true });
    for (const k of [-1, 1]) y.beam([X(0.1), ay - 0.85, az + 0.04 + k * 0.54], [X(0.2), ay - 0.2, az + 0.04 + k * 0.42], 0.24, 0.1, SOOT, { ends: true });
  }
  // The foremast: a tube with a spreader, its ladder, two stays, the light's bracket.
  y.rod([0, h, mz], [0, mh - 0.35, mz], 0.24, WHITE, { sides: 8, r1: 0.13, cap: true }); y.box(-0.9, mh - 1.9, mz - 0.05, 0.9, mh - 1.82, mz + 0.05, WHITE, { faces: 'xXYyzZ' }); y.box(-0.3, mh - 0.45, mz - 0.1, 0.3, mh - 0.37, mz + 0.45, GREY, { faces: 'xXYyzZ' });
  for (const e of [1, -1]) y.beam([e * 1.5, h, mz - 1.5], [e * 0.1, h + 7.2, mz - 0.1], 0.12, 0.12, WHITE);
  for (const e of [-0.17, 0.17]) y.rod([e, h + 0.6, mz + 0.36], [e, mh - 0.9, mz + 0.24], 0.02, WHITE, { sides: 3 }); for (let q = h + 0.9; q < mh - 1; q += 0.5) y.rod([-0.17, q, mz + 0.32], [0.17, q, mz + 0.32], 0.015, WHITE, { sides: 3 });
}

export const coaster = Object.freeze({
  L: 95, B: 15.2, fb: 3.3, height: 25.3, paint: 0x1f4a3a, deckPaint: 0x6b3d31, inside: 0x7d8580, gear: 0x3c5f4d,
  forecastle: 2.3, foreLength: 0.125, bulwark: 0.25, sheer: 0.7, rake: 0.040, entrance: 0.22,
  mastFwd: [0, 18.76, 40.38], mastAft: [0, 24.35, -37.3], stern: [0, 5.07, -47.1], side: [7.8, 14.59, -33.5],
  // Each tier: half its width, its after and fore ends.
  house: { z1: -32.3, floor: 14.55, tiers: [[6.6, -43.4, -30.2], [5.3, -41.0, -31.6], [4.9, -40.4, -32.0], [4.7, -39.8, -32.2]], bw: 4.1, bd: 5.6, wings: 15.2 },
  funnel: { x: 0, z0: -44.0, z1: -41.2, w: 2.7, top: 15.6, paint: 0x1f4a3a, band: 0xd9b23c },
  hold: { z0: -26.6, z1: 32.0, w: 11.6, coaming: 2.5, cover: 0.85, n: 9 }, seed: 47,
  build(y, s, f0, rng) {
    // A bulwark all round her, not forward alone.
    const f = { ...f0, top: (z) => f0.top(z) + 1.0 };
    hull(y, s, f); sides(y, s, f); hold(y, s, rng); smallHouse(y, s, f, rng); after(y, s, f); forecastle(y, s, f);
    draughtMarks(y, f, [-43.4, 0, 42.4], 1.6, 3.3, 0.5, 0.6);
  }
});
