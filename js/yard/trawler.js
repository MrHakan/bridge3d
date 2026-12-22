/* The stern trawler's plan (js/ship-yard.js): a high flared bow under its whaleback, the house forward, the net aft. */
import { YARD, clamp, lerp, smooth, windows, stairs, mushroom, WHITE, CREAM, GREY, DARK, STEEL, SOOT, ORANGE, YELLOW } from './kit.js';
import { BLACK, RED_LEAD, curve, craftHull, hose, web, tyre, raft, lamp, scanner, whip, drum, lifebuoy, door, bitts, ladder, sidelight, walls, plate, both, grown } from './craft.js';

const HULL = 0x214872, DECK = 0x6f4538, INSIDE = 0x8fa9ad, GEAR = 0x35604f, BUFF = 0xcda45a, RUST = 0x5d3a26, NET = 0x2c6b52, NET2 = 0x2f5f8c, TWINE = 0xc4663a;

function build(y, s, f, rng) {
  const HALF = 3.82, LONG = 14.9, STEP = 0.735;
  const main = curve([[0, 1.80], [0.4, 1.80], [0.7, 2.00], [1, 2.4]]), low = curve([[0, 2.85], [0.4, 2.80], [0.7, 3.10], [1, 3.6]]), high = curve([[0, 4.2], [0.72, 4.22], [0.86, 4.55], [1, 5.15]]);
  const top = (u) => lerp(low(u), high(u), smooth(STEP - 0.045, STEP, u)), deck = (u) => (u < STEP - 1e-6 ? main(u) : top(u) - 0.02);
  const keel = curve([[0, -1.2], [0.15, -2.2], [0.8, -2.4], [1, -1.4]]);
  const at = (u, h) => {
    const k = smooth(-0.2, 1, clamp(h / high(u), -1, 1) * 0.9 + 0.1), t = (r) => clamp((1 - u) / r, 0, 1);
    const fine = Math.pow(1 - Math.pow(1 - t(0.56), 1.7), 1.05), full = Math.pow(1 - Math.pow(1 - t(0.40), 2.3), 0.66), aft = (q) => q + (1 - q) * Math.sin(clamp(u / 0.3, 0, 1) * Math.PI / 2);
    const b = HALF * lerp(0.94 * Math.min(fine, aft(0.70)), Math.min(full, aft(0.86)), k);
    return h >= 0 ? b : b * (1 - 0.75 * Math.pow(clamp(h / keel(u), 0, 1), 1.8));
  };
  const z = (u, h) => lerp(-LONG + 0.55 * Math.pow(1 - clamp((h + 0.4) / 3.2, 0, 1), 1.2), LONG - 2.6 * Math.pow(1 - clamp((h + 0.4) / 5.5, 0, 1), 1.2) - 1.2 * smooth(-0.4, -2.4, h), u);
  const stations = [0, 0.03, 0.06, 0.095, 0.16, 0.24, 0.33, 0.42, 0.51, 0.60, 0.67, STEP - 0.045, STEP - 0.025, STEP - 0.0001, STEP, 0.77, 0.81, 0.85, 0.89, 0.92, 0.95, 0.972, 0.988, 1], RAMP = 1.25, HEAD = 0.095, CUTS = [0, 0.07, 0.40, 0.70, 0.78, 1];
  craftHull(y, { at, z, top, deck, keel, stations, paint: HULL, bottom: RED_LEAD, deckPaint: DECK, inside: INSIDE, cap: WHITE, cuts: CUTS, bands: [[0, 1, BLACK], [3, 4, WHITE]], slot: [RAMP, HEAD] });
  const uOf = (zz, h) => { let a = 0, b = 1; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (z(m, h) < zz) a = m; else b = m; } return (a + b) / 2; };
  const sideAt = (zz, h) => at(uOf(zz, h), h), d = (zz) => main(uOf(zz, 2)), D = 1.8;

  // The ramp down through the stern, its cheeks and the bulwark's returns along it; the roller at its head.
  const zh = z(HEAD, D), zs = z(0, 0.25), zt = z(0, 2.85);
  y.quad([RAMP, 0.25, zs], [-RAMP, 0.25, zs], [-RAMP, D, zh], [RAMP, D, zh], RUST, { ao: [0.6, 0.6, 0.9, 0.9] });
  for (const e of [1, -1]) {
    const p = (h, zz) => [e * RAMP, h, zz], face = (a, b, c, g, col, o) => (e > 0 ? y.quad(a, b, c, g, col, o) : y.quad(b, a, g, c, col, o));
    // In the transom's own steps of height, so that the two edges meet.
    const steps = CUTS.map((k) => lerp(0.25, top(0), k)), stern = (h) => { let i = 0; while (h > steps[i + 1] + 1e-6) i++; return lerp(z(0, steps[i]), z(0, steps[i + 1]), (h - steps[i]) / (steps[i + 1] - steps[i])); }, hs = [...steps.filter((h) => h < D), D], slope = (h) => lerp(zs, zh, (h - 0.25) / (D - 0.25));
    for (let i = 0; i + 1 < hs.length; i++) face(p(hs[i], stern(hs[i])), p(hs[i], slope(hs[i]) + (i ? 0 : 0.01)), p(hs[i + 1], slope(hs[i + 1])), p(hs[i + 1], stern(hs[i + 1])), HULL, { ao: 0.7 });
    y.box(e > 0 ? RAMP : -RAMP - 0.12, D, zt, e > 0 ? RAMP + 0.12 : -RAMP, 2.85, zh + 0.25, INSIDE, { ao: 0.85 });
  }
  y.rod([-RAMP, D + 0.02, zh], [RAMP, D + 0.02, zh], 0.14, STEEL, { sides: 7 });

  for (const e of [1, -1]) {
    // A rubbing strake each side, freeing ports with the rust they weep, stays, a few tyres.
    hose(y, [0.0, 0.06, 0.16, 0.3, 0.45, 0.6, 0.7, 0.8, 0.88].map((u) => { const h = main(u) - 0.05; return [e * (at(u, h) + 0.02), h, z(u, h)]; }), 0.10, BLACK, { sides: 5, ends: true });
    hose(y, [STEP, 0.77, 0.80, 0.84, 0.87, 0.90, 0.95, 0.98, 1].map((u) => { const h = top(u) - 0.04; return [e * (at(u, h) + (u < 1 ? 0.02 : 0)), h, z(u, h) + 0.02]; }), 0.07, WHITE, { sides: 5, kind: YARD.paint });
    for (let i = 0; i < 9; i++) {
      const zz = -12.4 + i * 2.05, h = d(zz), x = sideAt(zz, h + 0.4), q = (dz, b, o) => [e * (sideAt(zz, h + b) + o), h + b, zz - e * dz], i0 = x - 0.18, r = (dz, b) => [e * i0, h + b, zz + e * dz];
      y.quad(q(-0.36, 0.14, 0.02), q(0.36, 0.14, 0.02), q(0.36, 0.40, 0.02), q(-0.36, 0.40, 0.02), SOOT); y.quad(r(-0.36, 0.06), r(0.36, 0.06), r(0.36, 0.32), r(-0.36, 0.32), SOOT);
      const g = (rng() - 0.5) * 0.4, len = 0.45 + rng() * 0.6; y.quad(q(g - 0.012, -len, 0.02), q(g + 0.012, -len, 0.02), q(g + 0.045, -0.16, 0.025), q(g - 0.045, -0.16, 0.025), 0x3f4458);
    }
    for (let zz = -13.2; zz < 6.2; zz += 1.3) { const h = d(zz), u = uOf(zz, 2.8), t = top(u), x = at(u, t) - 0.13, w = Math.min(x, sideAt(zz, h) - 0.16); web(y, [e * w, h, zz], [e * (w - 0.36), h, zz], [e * (x - 0.09), t - 0.03, zz], [e * x, t - 0.03, zz], INSIDE, { ao: 0.75 }); }
    for (const zz of [-10.6, -4.6, 1.6]) { const h = d(zz) - 0.25, x = sideAt(zz, h); tyre(y, e * (x + 0.05), h, zz, [e, 0], 0.42, 0.2); y.rod([e * (x + 0.12), h + 0.4, zz], [e * sideAt(zz, 2.8), 2.85, zz], 0.018, DARK, { sides: 3 }); }
    bitts(y, e * (sideAt(-11.2, 2) - 0.55), D, -11.2, Math.PI / 2, 0.9);
    // On the whaleback: bitts, a rail round it; the anchor in its hawse, rust under it.
    const wb = [0.75, 0.80, 0.86, 0.91, 0.95, 0.98].map((u) => { const h = top(u); return [e * Math.max(0.1, at(u, h) - 0.12), h, z(u, h)]; });
    y.rail(wb, { h: 0.9, step: 1.4, courses: 2, r: 0.024 });
    const wf = uOf(11, 4.8); bitts(y, e * 0.95, top(wf), 11.0, Math.PI / 2, 0.8);
    const au = 0.905, ah = 3.1, ax = at(au, ah), az = z(au, ah);
    y.rod([e * (ax - 0.25), ah + 0.25, az], [e * (ax + 0.07), ah + 0.16, az], 0.27, DARK, { sides: 9 });
    y.beam([e * (ax + 0.1), ah + 0.3, az], [e * (ax - 0.02), ah - 0.55, az + 0.04], 0.11, 0.11, SOOT, { ends: true });
    y.beam([e * (ax - 0.02), ah - 0.5, az - 0.42], [e * (ax - 0.10), ah - 0.5, az + 0.5], 0.13, 0.15, SOOT, { ends: true });
  }
  // The whaleback's after bulkhead has a door each side; a hatch, a windlass and the forestay's plate on it.
  const zb = z(STEP, 3);
  for (const e of [1, -1]) door(y, e * 1.8, 1.85, zb - 0.06, [0, -1], WHITE, 0.66, 1.65);
  const uw = uOf(9.4, 4.6), hw = top(uw);
  y.box(-0.75, hw - 0.05, 9.0, 0.75, hw + 0.18, 9.9, GEAR); y.rod([-0.95, hw + 0.52, 9.45], [0.95, hw + 0.52, 9.45], 0.2, GEAR, { sides: 8, cap: true }); y.rod([0.95, hw + 0.52, 9.45], [-0.95, hw + 0.52, 9.45], 0.2, GEAR, { sides: 8, cap: true });
  y.rod([-0.16, hw + 0.52, 9.45], [0.16, hw + 0.52, 9.45], 0.38, DARK, { sides: 10, cap: true }); y.box(0.3, hw + 0.1, 9.15, 0.72, hw + 0.95, 9.75, GEAR);
  mushroom(y, -1.5, hw - 0.05, 8.4, 0.5); mushroom(y, 1.5, hw - 0.05, 8.4, 0.5);
  y.rod([0, top(1) - 0.05, LONG - 0.45], [0, top(1) + 1.5, LONG - 0.45], 0.03, WHITE, { sides: 5 });

  // The deckhouse with a passage each side; the wheelhouse on it, its glass leaning forward; the funnel abaft.
  const FLOOR = 4.43, house = both([[2.55, -1.6], [2.55, 5.9], [2.1, 6.5]]);
  walls(y, house, 1.75, FLOOR - 0.1, WHITE, { foot: 0.55 });
  plate(y, both([[2.95, -2.7], [2.95, 6.1], [2.35, 6.9]]), FLOOR, 0.12, DECK, { kind: YARD.deck, edge: CREAM });
  const wheel = both([[1.95, 1.7], [1.95, 5.05], [1.25, 5.55]]), SILL = 5.38, TOPW = 6.42, zc = 3.6, lean = (k) => (x, zz) => [x * k, zc + (zz - zc) * k];
  walls(y, wheel, FLOOR, SILL, WHITE, { foot: 0.7 });
  walls(y, wheel, SILL, TOPW, WHITE, { kind: YARD.bridge, lean: lean(1.05), pane: 0.95 });
  const eaves = grown(wheel.map(([x, zz]) => lean(1.05)(x, zz)), 0.02), R = 6.86;
  walls(y, eaves, TOPW, R - 0.12, WHITE);
  plate(y, grown(eaves, 0.22), R, 0.14, CREAM);
  // A stripe in her hull's blue under the panes.
  walls(y, grown(wheel, 0.012), SILL - 0.42, SILL - 0.2, HULL);
  for (const x of [-0.6, 0.6]) y.beam([x, SILL + 0.08, 5.6], [x + 0.36, SILL + 0.7, 5.72], 0.03, 0.03, DARK);
  door(y, 0.9, FLOOR - 0.12, 1.69, [0, -1], CREAM, 0.66, 1.65);
  windows(y, rng, [-0.6, 5.75, 1.69], [-1, 0, 0], 2.6, { pitch: 1.4, w: 0.6, h: 0.6 });
  for (const e of [1, -1]) {
    windows(y, rng, [e * 2.55, 3.35, 2.4], [0, 0, -e], 7, { pitch: 1.45, w: 0.42, h: 0.42, skip: 0.1 });
    door(y, e * 1.3, 1.72, -1.61, [0, -1], CREAM, 0.68, 1.7);
    y.rail([[e * 2.0, FLOOR, -2.62], [e * 2.88, FLOOR, -2.62], [e * 2.88, FLOOR, 6.05], [e * 2.3, FLOOR, 6.82], ...(e > 0 ? [[-2.3, FLOOR, 6.82]] : [])], { h: 0.95, step: 1.6, r: 0.022 });
    lifebuoy(y, e * 1.98, 4.98, 2.5, [e, 0], 0.3);
    raft(y, e * 2.4, FLOOR, 0.6, 0.3, 1.05);
    // The sidelight on its board.
    sidelight(y, e, 2.28, 5.18, 5.6);
    y.rod([e * 2.19, FLOOR, 5.5], [e * 2.19, 5.0, 5.5], 0.035, WHITE, { sides: 5 });
    lamp(y, [e * 1.6, R + 0.3, 5.3], [0, -0.2, 0.98], 0.15); y.rod([e * 1.6, R, 5.2], [e * 1.6, R + 0.24, 5.25], 0.03, STEEL, { sides: 4 });
    lamp(y, [e * 1.7, R + 0.2, 1.8], [e * 0.2, -0.55, -0.8], 0.14);
    whip(y, e * 1.75, R, 2.2, 4.2); whip(y, e * 1.5, R, 4.6, 2.6);
  }
  stairs(y, [1.3, 1.85, -4.3], [1.3, FLOOR, -2.65], 0.62);
  const fc = [[-1.9, -1.1], [-0.7, -1.1], [-0.7, 0.4], [-1.9, 0.4]], fl = (x, zz) => [-1.3 + (x + 1.3) * 0.86, zz * 0.9 - 0.25];
  walls(y, fc, FLOOR, 6.9, HULL, { lean: fl, foot: 0.75 });
  plate(y, fc.map(([x, zz]) => fl(x, zz)), 7.35, 0.45, SOOT, { under: false });
  walls(y, fc.map(([x, zz]) => { const [a, b] = fl(x, zz), [c, g] = [lerp(x, a, 0.62), lerp(zz, b, 0.62)]; return [-1.3 + (c + 1.3) * 1.02, -0.45 + (g + 0.45) * 1.02]; }), 5.75, 6.25, WHITE);
  y.rod([-1.3, 7.3, -0.45], [-1.3, 8.1, -0.75], 0.2, SOOT, { sides: 8, kind: YARD.matt }); y.rod([-1.3, 8.1, -0.75], [-1.3, 8.11, -0.75], 0.19, 0x08090a, { sides: 8, cap: true, kind: YARD.matt, ao: 0.4 });
  y.rod([-0.95, 7.3, -0.1], [-0.95, 7.8, -0.2], 0.09, SOOT, { sides: 6, kind: YARD.matt, cap: true });

  // The foremast on the wheelhouse: a pole and two legs, radars, the trawling lights over one another, a cross yard.
  const [, fy, fz] = s.mastFwd;
  y.rod([0, R, fz - 0.2], [0, fy - 0.12, fz], 0.11, BUFF, { sides: 8, r1: 0.06, cap: true });
  for (const e of [1, -1]) y.rod([e * 1.0, R, fz - 1.5], [0, 9.9, fz - 0.15], 0.055, BUFF, { sides: 5 });
  y.box(-0.42, 7.95, fz - 0.1, 0.42, 8.02, fz + 0.85, GREY, { faces: 'xXYyzZ' }); scanner(y, 0, 8.02, fz + 0.5, 1.8);
  y.box(-0.35, 9.2, fz - 0.1, 0.35, 9.26, fz + 0.7, GREY, { faces: 'xXYyzZ' }); scanner(y, 0, 9.26, fz + 0.42, 1.1, -0.6);
  for (const [h, w] of [[10.2, 1.1], [11.4, 0.6]]) { y.beam([-w, h, fz], [w, h, fz], 0.06, 0.06, BUFF, { ends: true }); for (const e of [1, -1]) y.rod([e * (w - 0.05), h, fz], [e * (w - 0.05), h + 0.24, fz], 0.055, BLACK, { sides: 6, cap: true }); }
  for (const h of [10.7, 11.1, 11.8, fy - 0.02]) y.rod([0, h - 0.12, fz + 0.14], [0, h + 0.1, fz + 0.14], 0.08, BLACK, { sides: 7, cap: true });
  ladder(y, 0, fz - 0.45, R, 9.0, [0, -1], BUFF, 0.32);
  y.dome(-1.0, R + 0.5, 2.6, 0.3, WHITE, { sides: 8, rings: 4 }); y.rod([-1.0, R, 2.6], [-1.0, R + 0.35, 2.6], 0.06, WHITE);

  // The gantry over the ramp: two legs each side, a beam, the after mast on it, blocks, and the trawl doors hung outside.
  const [, ay, gz] = s.mastAft, GH = 7.3, GX = 2.55;
  for (const e of [1, -1]) {
    y.beam([e * (GX + 0.15), D, gz - 0.35], [e * GX, GH, gz], 0.32, 0.36, BUFF); y.beam([e * (GX + 0.15), D, gz + 1.7], [e * GX, GH - 0.6, gz + 0.1], 0.2, 0.24, BUFF);
    y.beam([e * (GX + 0.12), 4.1, gz + 0.0], [e * (GX + 0.08), 4.1, gz + 0.95], 0.12, 0.12, BUFF);
    ladder(y, e * (GX - 0.25), gz + 0.95, D, 6.2, [-e, 0], BUFF, 0.34);
    // A block under the beam, its wire to the winch forward.
    y.rod([e * 1.7, GH - 0.15, gz], [e * 1.7, GH - 0.55, gz], 0.03, STEEL, { sides: 4 }); y.rod([e * 1.7 - 0.09, GH - 0.78, gz], [e * 1.7 + 0.09, GH - 0.78, gz], 0.24, RUST, { sides: 9, cap: true }); y.rod([e * 1.7 + 0.09, GH - 0.78, gz], [e * 1.7 - 0.09, GH - 0.78, gz], 0.24, RUST, { sides: 9, cap: true });
    y.rod([e * 1.75, GH - 0.58, gz], [e * 1.75, D + 1.2, -3.9], 0.02, STEEL, { sides: 3 }); y.rod([e * 1.72, GH - 0.9, gz - 0.2], [e * 2.7, 4.7, -LONG + 0.12], 0.02, STEEL, { sides: 3 });
    // A trawl door, bowed, its stiffeners and its shoe.
    const X = e * 2.45, Z = -LONG - 0.16, W = 0.85, rows = (o) => [-1, -0.5, 0, 0.5, 1].map((t) => [2.55, 3.55, 4.6].map((h) => [X + t * W, h, Z + o - 0.22 * (1 - t * t)]));
    y.sheet(rows(0), TWINE, { flip: false }); y.sheet(rows(0.05), RUST, { flip: true });
    for (const h of [2.62, 3.3, 3.9, 4.5]) { y.beam([X - W, h, Z - 0.03], [X, h, Z - 0.26], 0.06, 0.09, RUST); y.beam([X, h, Z - 0.26], [X + W, h, Z - 0.03], 0.06, 0.09, RUST); }
    lamp(y, [e * 1.0, GH - 0.25, gz + 0.2], [0, -0.7, 0.71], 0.14);
  }
  y.beam([-GX - 0.35, GH, gz], [GX + 0.35, GH, gz], 0.36, 0.42, BUFF, { ends: true });
  y.box(-1.6, GH + 0.21, gz - 0.4, 1.6, GH + 0.26, gz + 0.4, GREY, { faces: 'xXYyzZ' }); y.rail([[-1.6, GH + 0.26, gz + 0.38], [1.6, GH + 0.26, gz + 0.38]], { h: 0.8, step: 1.6, courses: 2, r: 0.022 });
  y.rod([0, GH, gz], [0, ay - 0.12, gz], 0.12, BUFF, { sides: 8, r1: 0.06, cap: true });
  for (const e of [1, -1]) y.rod([e * 1.9, GH + 0.1, gz], [0, 10.6, gz], 0.05, BUFF, { sides: 5 });
  y.rod([0, ay - 0.16, gz + 0.13], [0, ay + 0.08, gz + 0.13], 0.08, BLACK, { sides: 7, cap: true });
  // Two derricks topped up from the gantry, and the wires that stay the masts.
  for (const e of [1, -1]) { y.rod([e * 0.5, 8.0, gz + 0.3], [e * 1.3, 9.7, -7.6], 0.09, BUFF, { sides: 6, r1: 0.06, cap: true }); y.rod([e * 1.3, 9.7, -7.6], [0, 12.4, gz], 0.016, DARK, { sides: 3 }); y.rod([e * 1.3, 9.66, -7.6], [e * 0.7, 4.3, -8.3], 0.016, DARK, { sides: 3 }); }
  y.rod([0, 12.9, gz], [0, 11.9, fz], 0.016, DARK, { sides: 3 }); y.rod([0, 11.9, fz], [0, top(0.985), 14.2], 0.016, DARK, { sides: 3 });
  for (const e of [1, -1]) y.rod([0, 11.6, fz], [e * 2.7, FLOOR, -2.3], 0.016, DARK, { sides: 3 });

  // The working deck: the net drum and what hangs from it, two trawl winches, the fish hatch, boxes, a heap of net and floats.
  drum(y, 0, 3.05, -9.2, 2.9, 1.18, GEAR, NET, 0.84);
  for (const e of [1, -1]) { y.beam([e * 1.6, D, -9.9], [e * 1.55, 3.15, -9.2], 0.16, 0.24, GEAR); y.beam([e * 1.6, D, -8.5], [e * 1.55, 3.15, -9.2], 0.16, 0.24, GEAR); }
  y.box(1.65, D, -9.6, 2.2, 3.4, -8.8, GEAR, { foot: 0.6 });
  y.sheet([[-1.2, 0], [-0.7, 0.05], [0, -0.05], [0.65, 0.04], [1.15, 0]].map(([x, o]) => [[x, 3.35 + o, -10.18], [x * 0.98, 2.4 + o, -10.5], [x * 0.9, 1.98, -11.2], [x * 0.86, 1.95, zh + 0.1], [x * 0.8, 1.35 + o, zh - 0.55]]), NET, { kind: YARD.matt, flip: false });
  for (const e of [1, -1]) {
    drum(y, e * 1.75, D + 0.85, -3.7, 1.15, 0.66, GEAR, 0x5c5e5d, 0.78); y.box(e * 1.75 - 0.75, D, -4.2, e * 1.75 + 0.75, D + 0.2, -3.2, GEAR, { foot: 0.6 });
    y.box(e > 0 ? 0.75 : -1.15, D + 0.2, -4.1, e > 0 ? 1.15 : -0.75, D + 1.15, -3.3, GEAR);
  }
  y.box(-0.85, 1.75, -7.2, 0.85, 2.35, -5.6, DECK, { foot: 0.55 }); y.box(-0.95, 2.35, -7.3, 0.95, 2.44, -5.5, STEEL);
  for (const [x, zz, n, c] of [[-2.55, -6.2, 3, 0x2a62a6], [-2.55, -7.2, 2, YELLOW], [2.5, -6.7, 2, 0x2a62a6]]) for (let k = 0; k < n; k++) y.box(x - 0.42, D + k * 0.33, zz - 0.42, x + 0.42, D + 0.3 + k * 0.33, zz + 0.42, k % 2 ? c : 0x2c5a94, { foot: 0.7 });
  const heap = (cx, cz, a, b, h, c) => y.sheet(Array.from({ length: 7 }, (_, i) => Array.from({ length: 6 }, (_, j) => { const u = i / 6 * 2 - 1, v = j / 5 * 2 - 1, k = Math.max(0, 1 - Math.pow(Math.hypot(u, v) / 1.25, 2.4)); return [cx + v * a, D - 0.02 + h * k * (0.75 + 0.5 * rng()), cz + u * b]; })), c, { kind: YARD.matt });
  heap(2.2, -11.0, 0.68, 1.5, 0.75, NET2); heap(-2.2, -10.9, 0.68, 1.6, 0.85, TWINE);
  for (const [x, h, zz, c] of [[2.2, 2.45, -10.4, ORANGE], [2.55, 2.35, -11.2, ORANGE], [2.05, 2.3, -11.7, YELLOW], [-2.2, 2.55, -10.5, YELLOW], [-2.5, 2.5, -11.2, ORANGE], [-1.95, 2.35, -11.6, ORANGE], [0.6, 2.12, -11.5, ORANGE], [-0.5, 2.12, -11.7, YELLOW]]) y.dome(x, h, zz, 0.15, c, { sides: 7, rings: 3 });

  // The sternlight on its staff at the starboard gantry's foot side, amidships over the ramp.
  const [, sy, sz] = s.stern;
  y.beam([-RAMP - 0.1, sy - 0.12, sz], [RAMP + 0.1, sy - 0.12, sz], 0.07, 0.07, WHITE); for (const e of [1, -1]) y.rod([e * (RAMP + 0.06), 2.8, sz], [e * (RAMP + 0.06), sy - 0.09, sz], 0.035, WHITE, { sides: 5 });
}

export const trawler = Object.freeze({ L: 30, B: 7.8, fb: 1.8, height: 13.9, seed: 12, mastFwd: [0, 12.38, 4.2], mastAft: [0, 13.78, -13.4], stern: [0, 3.43, -14.5], build });
