/* The LNG carrier's plan (js/ship-yard.js): a Moss ship, four spherical tanks under their weather covers. */
import { lerp, hull, house, funnel, forward, sternAndSides, windows, stairs, bollards, mushroom, WHITE, CREAM, GREY, DARK, STEEL, YELLOW, GREEN } from './kit.js';
import { draughtMarks } from './gear.js';

const COVER = 0xece5d0, SEAM = 0xbcb5a0, PIPE = 0xd3d8d8, FROST = 0xc3cccf, RED = 0x9b2a20, GRATE = 0x5c6666, TREAD = 0x9aa09a;
const SEG = 32, RINGS = 6;

/** A point on a tank's cover: `a` round from right aft, `e` up from level, `lift` off it. */
const onCover = (t, zc, a, e, lift = 0) => { const r = (t.R + lift) * Math.cos(e); return [r * Math.cos(a), t.c + (t.R + lift) * Math.sin(e), zc + r * Math.sin(a)]; };
const round = (k) => -Math.PI / 2 + k / SEG * 2 * Math.PI;
/** A pipe through the points `line`. */
const pipe = (y, line, r, color, sides = 7) => { for (let i = 1; i < line.length; i++) y.rod(line[i - 1], line[i], r, color, { sides }); };

/** The covers: skirt, flange, dome with its seams, steps up each side, the dome house and its pipes, the vent mast. */
function tanks(y, s) {
  const t = s.tanks, foot = s.fb, head = foot + t.skirt, e0 = Math.asin((head + 0.3 - t.c) / t.R), e1 = 1.49, rs = t.R * Math.cos(e0) + 0.12;
  const ev = Array.from({ length: RINGS + 1 }, (_, i) => lerp(e0, e1, i / RINGS)), crown = t.c + t.R;
  for (const zc of t.at) {
    const ring = (r, h) => Array.from({ length: SEG + 1 }, (_, j) => [r * Math.cos(round(j)), h, zc + r * Math.sin(round(j))]);
    y.sheet([ring(rs, foot), ring(rs, head)], COVER, { ao: 0.72 });
    y.sheet([ring(rs + 0.36, head), ring(rs - 0.25, head + 0.34)], CREAM, { ao: 0.9 });
    // (A column more at each edge of the sheet, just under it, so that no crease shows where it closes.)
    y.sheet(ev.map((e) => Array.from({ length: SEG + 3 }, (_, j) => onCover(t, zc, round(j - 1), e, j === 0 || j === SEG + 2 ? -0.05 : 0))), COVER);
    // Where the cover's plates are welded: its meridians.
    const w = 0.09;
    for (let k = 2; k < SEG; k += 4) for (let i = 0; i < RINGS - 1; i++) {
      const [a, p, q] = [round(k), ev[i], ev[i + 1]], d = (e) => w / (t.R * Math.cos(e));
      y.quad(onCover(t, zc, a + d(p), p, 0.03), onCover(t, zc, a - d(p), p, 0.03), onCover(t, zc, a - d(q), q, 0.03), onCover(t, zc, a + d(q), q, 0.03), SEAM);
    }
    // Steps from the deck to the crown on each side, a handrail to them.
    for (const k of [6, SEG - 6]) {
      const a = round(k), at = (e, off, up) => { const p = onCover(t, zc, a, e, up); return [p[0] - Math.sin(a) * off, p[1], p[2] + Math.cos(a) * off]; };
      for (let i = 0; i < RINGS; i++) {
        const p = ev[i], q = ev[i + 1];
        y.quad(at(p, 0.45, 0.14), at(p, -0.45, 0.14), at(q, -0.45, 0.14), at(q, 0.45, 0.14), TREAD);
        for (const o of [-0.48, 0.48]) y.rod(at(p, o, 1.0), at(q, o, 1.0), 0.045, WHITE, { sides: 3 });
        y.rod(at(p, 0.48, 0), at(p, 0.48, 1.0), 0.045, WHITE, { sides: 3 });
      }
    }
    // The dome house on the crown: the pipes and pumps' cables go in through it.
    const x = 1.7;
    y.rod([x, crown - 0.6, zc], [x, crown + 0.75, zc], 2.5, CREAM, { sides: 14, cap: true });
    y.rod([x, crown + 0.75, zc], [x, crown + 1.05, zc], 1.5, STEEL, { sides: 9, cap: true });
    for (const [dx, dz, h] of [[-0.6, 0.6, 1.9], [0.5, 0.5, 1.7], [0.1, -0.7, 2.0]]) y.rod([x + dx, crown + 1, zc + dz], [x + dx, crown + h, zc + dz], 0.22, FROST, { sides: 4, cap: true });
    for (const [dz, r, h] of [[0.6, 0.24, 1.55], [-0.7, 0.17, 1.7], [1.5, 0.13, 1.0]]) y.rod([x, crown + h, zc + dz], [s.trestle.x - 0.4, crown + h, zc + dz], r, FROST, { sides: 5 });
    y.rail([-1.9, -0.63, 0.63, 1.9].map((b) => [x + 3.1 * Math.cos(b), crown - 0.35, zc + 3.1 * Math.sin(b)]), { step: 2, h: 1.3, courses: 2 });
    // The vent mast, stayed, a flame screen at its head.
    const mx = 5.6, mz = zc - 2.4, my = t.c + Math.sqrt(t.R ** 2 - mx ** 2 - 2.4 ** 2), top = crown + s.trestle.vent;
    y.rod([mx, my - 0.2, mz], [mx, top - 1.2, mz], 0.30, WHITE, { sides: 6, r1: 0.22 });
    y.rod([mx, top - 1.3, mz], [mx, top, mz], 0.42, GREY, { sides: 6, cap: true });
    pipe(y, [[x, crown + 0.6, zc - 1.4], [mx, crown + 0.6, mz]], 0.2, WHITE, 5);
    for (const [dx, dz] of [[2.6, 1.6], [-0.6, -3.4], [-2.2, 2.6]]) { const px = mx + dx, pz = mz + dz; y.rod([px, t.c + Math.sqrt(t.R ** 2 - px ** 2 - (pz - zc) ** 2), pz], [mx, lerp(my, top, 0.62), mz], 0.05, WHITE, { sides: 3 }); }
  }
}

/** The trestle from the house over all the tanks: the liquid and vapour headers, the walkway, the towers it stands on. */
function trestle(y, s) {
  const t = s.tanks, { x, from, to } = s.trestle, crown = t.c + t.R, h = crown + 0.55, half = 2.1, fb = s.fb;
  for (const e of [-1, 1]) y.box(x + e * half - 0.13, h - 0.55, from, x + e * half + 0.13, h, to, WHITE, { faces: 'xXyZ', foot: 0.8 });
  y.quad([x - half, h, from], [x - half, h, to], [x + half, h, to], [x + half, h, from], GRATE);
  y.box(x - half, h - 0.3, to - 0.2, x + half, h, to, WHITE, { faces: 'Z' });
  for (const e of [0.55, 2.02]) y.rail([[x + e, h, from], [x + e, h, to]], { step: 7, courses: 2 });
  y.rail([[x + 0.55, h, to - 0.1], [x + 2.02, h, to - 0.1]], { step: 1.5, courses: 2 });
  const gaps = t.at.slice(1).map((z, i) => (z + t.at[i]) / 2);
  // The outer header has a loop in each gap: the cold shrinks it.
  const loop = [[x - 1.6, h + 0.55, from]];
  for (const g of gaps) loop.push([x - 1.6, h + 0.55, g - 1.7], [x - 4.3, h + 0.55, g - 1.7], [x - 4.3, h + 0.55, g + 1.7], [x - 1.6, h + 0.55, g + 1.7]);
  pipe(y, [...loop, [x - 1.6, h + 0.55, to - 1]], 0.36, FROST, 6);
  pipe(y, [[x - 0.65, h + 0.6, from], [x - 0.65, h + 0.6, to - 0.6]], 0.42, PIPE, 8);
  pipe(y, [[x + 0.08, h + 0.35, from], [x + 0.08, h + 0.35, to - 2]], 0.17, RED, 5);
  for (let z = from + 6; z < to - 4; z += 22.7) { y.box(x - 2.05, h, z - 0.12, x + 0.3, h + 0.22, z + 0.12, DARK, { faces: 'YzZ' }); y.rod([x - 0.65, h + 0.6, z + 3], [x - 0.65, h + 0.6, z + 3.25], 0.56, STEEL, { sides: 7, cap: true }); }
  // Legs on the covers.
  for (const zc of t.at) for (const dz of [-13, -7, 7, 13]) {
    if (zc + dz > to) continue;
    for (const e of [-1, 1]) { const px = x + e * half; y.beam([px, t.c + Math.sqrt(t.R ** 2 - px ** 2 - dz ** 2) - 0.1, zc + dz], [px, h - 0.4, zc + dz], 0.24, 0.24, WHITE); }
  }
  // Towers in the gaps, braced; one more before the house.
  for (const g of [t.at[0] - 23.4, ...gaps]) {
    const n = 2, d = 1.5, y0 = fb, dh = (h - 0.5 - y0) / n;
    for (const ex of [-1, 1]) for (const ez of [-1, 1]) y.beam([x + ex * half, y0, g + ez * d], [x + ex * half, h - 0.4, g + ez * d], 0.3, 0.3, WHITE);
    for (let k = 0; k < n; k++) {
      const a = y0 + k * dh, b = a + dh, turn = k % 2 ? 1 : -1;
      for (const ez of [-1, 1]) { y.beam([x - half * turn, a, g + ez * d], [x + half * turn, b, g + ez * d], 0.14, 0.14, WHITE); y.beam([x - half, b, g + ez * d], [x + half, b, g + ez * d], 0.16, 0.18, WHITE); }
      for (const ex of [-1, 1]) { y.beam([x + ex * half, b, g - d], [x + ex * half, b, g + d], 0.16, 0.18, WHITE); }
    }
  }
}

/** Amidships on each side: the manifold over its drip tray, the crossover pipes and risers, a platform, the hose crane. */
function manifolds(y, s, f) {
  const { fb, trestle: { x: tx } } = s, t = s.tanks, zm = (t.at[1] + t.at[2]) / 2, up = t.c + t.R + 1.1;
  for (const e of [1, -1]) {
    const X = (v) => e * v, side = f.breadth(zm, fb);
    const slab = (a, b, y0, y1, z0, z1, c, o) => y.box(Math.min(X(a), X(b)), y0, z0, Math.max(X(a), X(b)), y1, z1, c, o);
    slab(side - 3.6, side - 0.5, fb, fb + 0.95, zm - 7.4, zm + 7.4, DARK, { foot: 0.6 });
    for (const a of [side - 3.0, side - 5.4]) { y.beam([X(a), fb + 1.75, zm - 7], [X(a), fb + 1.75, zm + 7], 0.3, 0.36, WHITE, { ends: true }); for (const dz of [-6.8, -2.3, 2.3, 6.8]) y.beam([X(a), fb, zm + dz], [X(a), fb + 1.6, zm + dz], 0.26, 0.26, WHITE); }
    [-5.6, -3.4, -1.2, 1, 3.2, 5.4].forEach((dz, i) => {
      const r = i === 2 || i === 5 ? 0.34 : 0.27, h = fb + 2.3, z = zm + dz, c = i === 2 ? PIPE : FROST;
      y.rod([X(12.4), h, z], [X(side - 0.95), h, z], r, c, { sides: 6 });
      y.rod([X(side - 0.95), h, z], [X(side - 0.72), h, z], r * 1.75, STEEL, { sides: 8, cap: true });
      // A valve and its actuator.
      slab(side - 4.4, side - 3.6, h - 0.4, h + 0.55, z - 0.36, z + 0.36, 0x2d5d86);
    });
    // Headers athwart the gap, up to the trestle.
    pipe(y, [[X(12.4), fb + 2.3, zm - 5.8], [X(12.4), fb + 2.3, zm + 5.6]], 0.4, FROST, 6);
    const rise = e > 0 ? tx + 3.6 : tx - 5.2;
    pipe(y, [[X(12.4), fb + 2.3, zm - 0.9], [rise, fb + 2.3, zm - 0.9], [rise, up, zm - 0.9], [tx - 1.6, up, zm - 0.9]], 0.36, FROST, 6);
    pipe(y, [[X(12.4), fb + 2.9, zm + 1.1], [rise, fb + 2.9, zm + 1.1], [rise, up, zm + 1.1], [tx - 0.65, up, zm + 1.1]], 0.3, PIPE, 7);
    // The working platform over them, its steps.
    const ph = fb + 4.4;
    slab(side - 8.6, side - 5.2, ph - 0.16, ph, zm - 6.6, zm + 6.6, GRATE, { faces: 'xXYyzZ' });
    y.rail([[X(side - 8.6), ph, zm - 6.6], [X(side - 5.2), ph, zm - 6.6], [X(side - 5.2), ph, zm + 6.6], [X(side - 8.6), ph, zm + 6.6], [X(side - 8.6), ph, zm - 6.6]], { step: 3.4, courses: 2 });
    for (const dz of [-6.4, 6.4]) for (const a of [side - 8.5, side - 5.3]) y.beam([X(a), fb, zm + dz], [X(a), ph, zm + dz], 0.22, 0.22, WHITE);
    stairs(y, [X(side - 6.1), fb, zm - 11.2], [X(side - 6.1), ph, zm - 6.7], 0.85);
    // The hose crane, its jib stowed aft on its rest.
    const cx = X(side - 3.6), cz = zm + 10.6, ch = fb + 9.2, jz = zm - 9.4;
    y.rod([cx, fb, cz], [cx, ch, cz], 0.85, CREAM, { sides: 12, r1: 0.7, cap: true });
    y.rod([cx, ch, cz], [cx, ch + 0.4, cz], 1.0, DARK, { sides: 12, cap: true });
    y.box(cx - 0.95, ch + 0.4, cz - 1.3, cx + 0.95, ch + 2.5, cz + 1.6, YELLOW);
    y.beam([cx, ch + 1.9, cz - 0.9], [cx, ch + 1.25, (cz + jz) / 2], 0.7, 1.0, YELLOW); y.beam([cx, ch + 1.25, (cz + jz) / 2], [cx, ch + 0.75, jz - 1.2], 0.52, 0.66, YELLOW, { ends: true });
    for (const o of [-0.42, 0.42]) y.rod([cx + o, ch - 1.2, cz - 0.7], [cx + o, ch + 1.1, cz - 6], 0.13, STEEL, { sides: 6 });
    y.rod([cx, ch + 0.5, jz - 0.8], [cx, ch - 1.5, jz - 0.8], 0.04, DARK, { sides: 3 }); y.box(cx - 0.2, ch - 2.2, jz - 1, cx + 0.2, ch - 1.5, jz - 0.6, YELLOW, { faces: 'xXYyzZ' });
    y.beam([cx, fb, jz + 1], [cx, ch + 0.6, jz + 1], 0.36, 0.36, WHITE); y.box(cx - 0.7, ch + 0.35, jz + 0.75, cx + 0.7, ch + 0.6, jz + 1.25, WHITE);
  }
}

/** Between the tanks: the compressor house to starboard, the spray pumps' and stores' to port, and the steps to the trestle. */
function deckHouses(y, s) {
  const { fb, trestle: { x: tx } } = s, t = s.tanks, zg = (t.at[0] + t.at[1]) / 2, zf = (t.at[2] + t.at[3]) / 2, h1 = t.c + t.R + 0.5;
  const shed = (x0, x1, z, d, h, out) => {
    y.box(x0, fb, z - d, x1, fb + h, z + d, WHITE, { foot: 0.6 });
    y.box(x0 - 0.15, fb + h, z - d - 0.15, x1 + 0.15, fb + h + 0.16, z + d + 0.15, CREAM, { faces: 'xXYyzZ' });
    const m = fb + h + 0.16; y.rail([[x0, m, z - d], [x1, m, z - d], [x1, m, z + d], [x0, m, z + d], [x0, m, z - d]], { step: 3.4, courses: 2 });
    const wx = out > 0 ? x1 : x0, on = (a, b, y0, y1, c, faces = out > 0 ? 'XYzZ' : 'xYzZ') => y.box(Math.min(wx, wx + out * 0.06), fb + y0, z + a, Math.max(wx, wx + out * 0.06), fb + y1, z + b, c, { faces });
    on(-d + 0.7, -d + 1.7, 0.3, 2.4, GREY); on(d - 2.6, d - 0.7, 0.2, 2.6, STEEL);
    for (let k = 0; k < 5; k++) on(-1.4, 1.2, h - 2.4 + k * 0.36, h - 2.22 + k * 0.36, DARK, out > 0 ? 'X' : 'x');
  };
  shed(-20.4, -11.2, zg, 5.0, 7.4, -1); shed(11.6, 19.6, zg, 4.2, 4.2, 1); shed(-19.6, -12.4, zf, 4.0, 3.4, -1); shed(12.4, 19.6, zf, 4.0, 3.4, 1);
  const m = fb + 7.56;
  for (const [x, z] of [[-18.6, zg - 3], [-18.6, zg + 3], [-15.4, zg + 3.2]]) mushroom(y, x, m, z, 1.5);
  y.rod([-14, m, zg - 2.6], [-14, m + 4.4, zg - 2.6], 0.34, STEEL, { sides: 8, cap: true });
  // The compressors' suction and discharge, up to the trestle.
  for (const [dz, r, c] of [[-1.1, 0.46, PIPE], [0.6, 0.36, FROST]]) pipe(y, [[-12.6, m, zg + dz], [-12.6, m + 1.6 + r, zg + dz], [tx - 5, m + 1.6 + r, zg + dz], [tx - 5, h1 + 0.6, zg + dz], [tx - 1, h1 + 0.6, zg + dz]], r, c, 8);
  // Steps to port of the tower, four flights.
  const px = [3.2, 8.4], dh = (h1 - fb) / 4;
  for (let k = 0; k < 4; k++) {
    const a = fb + k * dh, b = a + dh, from = px[k % 2], to = px[1 - k % 2], z = zg + (k % 2 ? 0.55 : -0.55);
    stairs(y, [from, a, z], [to, b, z], 0.85);
    const [l0, l1] = to > from ? [to, to + 1.2] : [to - 1.2, to];
    y.box(l0, b - 0.12, zg - 1.2, l1, b, zg + 1.2, GRATE, { faces: 'xXYyzZ' }); y.rail([[l0, b, zg - 1.2], [l1, b, zg - 1.2], [l1, b, zg + 1.2], [l0, b, zg + 1.2]], { step: 2.4, courses: 2 });
  }
  for (const x of [2.2, 9.4]) for (const dz of [-1.1, 1.1]) y.beam([x, fb, zg + dz], [x, x < 3 ? h1 : h1 - dh, zg + dz], 0.18, 0.18, WHITE);
  y.box(tx + 2.1, h1 - 0.12, zg - 1.2, 2.0, h1, zg + 1.2, GRATE, { faces: 'YyzZ' });
}

/** Along each side: the fire main, the ballast tanks' air pipes, bollards; the sidelights' screens; the store cranes aft. */
function sides(y, s, f) {
  const { fb } = s, t = s.tanks;
  for (const e of [1, -1]) {
    for (const [z0, z1] of [[-88, -9], [10, 94]]) { y.rod([e * 20.9, fb + 0.55, z0], [e * 20.9, fb + 0.55, z1], 0.15, RED, { sides: 6 }); y.rod([e * 20.45, fb + 0.4, z0], [e * 20.45, fb + 0.4, z1], 0.1, STEEL, { sides: 5 }); }
    for (let i = 0; i < 6; i++) {
      const z = lerp(-84, 90, i / 5); if (Math.abs(z) < 12) continue;
      y.rod([e * 21.5, fb, z], [e * 21.5, fb + 1.0, z], 0.16, WHITE, { sides: 5 }); y.box(e * 21.5 - 0.26, fb + 1.0, z - 0.26, e * 21.5 + 0.26, fb + 1.35, z + 0.26, GREY);
      y.box(e * 20.9 - 0.3, fb, z + 3, e * 20.9 + 0.3, fb + 1.1, z + 3.7, RED);
    }
    for (const z of [(t.at[0] + t.at[1]) / 2 + 9, t.at[3] + 20]) bollards(y, e * (f.breadth(z, fb) - 1.1), fb, z);
    // The sidelight on its bracket off the house, its screen inboard and abaft it.
    const [sx, sy, sz] = s.side, hw = s.house.width / 2;
    y.box(Math.min(e * hw, e * (sx + 0.35)), sy - 0.55, sz - 0.9, Math.max(e * hw, e * (sx + 0.35)), sy - 0.42, sz + 0.6, WHITE, { faces: 'xXYyzZ' });
    y.box(Math.min(e * hw, e * (sx + 0.3)), sy - 0.42, sz - 0.85, Math.max(e * hw, e * (sx + 0.3)), sy + 0.5, sz - 0.65, DARK, { faces: 'xXYzZ' });
    // Store cranes abreast the casing.
    const cz = s.funnel.z0 - 3.5, cx = e * 13.4, ch = fb + 8.5;
    y.rod([cx, fb, cz], [cx, ch, cz], 0.6, CREAM, { sides: 10, r1: 0.5, cap: true }); y.box(cx - 0.7, ch, cz - 0.9, cx + 0.7, ch + 1.5, cz + 1, YELLOW);
    y.beam([cx, ch + 1.1, cz + 0.6], [cx, ch + 1.7, cz + 9], 0.45, 0.6, YELLOW, { ends: true }); y.rod([cx, ch - 0.6, cz + 0.5], [cx, ch + 1.1, cz + 4.4], 0.12, STEEL, { sides: 6 });
  }
  // Forward of the tanks: the bosun's store and lockers.
  y.box(-6.5, fb, 93.5, 6.5, fb + 3.0, 99.5, WHITE, { foot: 0.6 }); y.box(-6.7, fb + 3, 93.3, 6.7, fb + 3.15, 99.7, CREAM, { faces: 'xXYyzZ' });
  for (const x of [-4.5, 3.2]) y.box(x, fb + 0.2, 99.5, x + 1.1, fb + 2.2, 99.56, GREY, { faces: 'xXYZ' });
  for (const x of [-4, 0, 4]) mushroom(y, x, fb + 3.15, 96.5, 1.2);
  for (const e of [1, -1]) y.box(e * 15 - 1.4, fb, 95, e * 15 + 1.4, fb + 1.3, 98, GREEN, { foot: 0.6 });
}

/** The house's lower decks, broad and plain, under the kit's: she is ten decks high. */
function lowerHouse(y, s, rng) {
  const { z1, depth, lift } = s.house, hw = s.house.width / 2 + 1.6, z0 = z1 - depth - 0.6, n = 3, dh = lift / n;
  for (let k = 0; k < n; k++) {
    const a = s.fb + k * dh, mid = a + dh * 0.56;
    y.box(-hw, a, z0, hw, a + dh, z1, WHITE, { faces: 'xXzZ', foot: k ? 0.9 : 0.55 });
    y.box(-hw - 0.07, a + dh - 0.1, z0 - 0.07, hw + 0.07, a + dh + (k === n - 1 ? 0 : 0.08), z1 + 0.07, k === n - 1 ? s.deckPaint : CREAM, { faces: 'xXzZYy' });
    for (const e of [1, -1]) {
      windows(y, rng, [e * hw, mid, (z0 + z1) / 2], [0, 0, -e], depth - 0.6, { pitch: 2.75, skip: k ? 0.1 : 0.4 });
      if (!k) for (const z of [z1 - 2.8, z0 + 1.6]) y.box(e > 0 ? hw : -hw - 0.06, a + 0.2, z, e > 0 ? hw + 0.06 : -hw, a + 2.2, z + 0.95, GREY, { faces: e > 0 ? 'XYzZ' : 'xYzZ' });
    }
    if (k === 2) windows(y, rng, [0, mid, z1], [1, 0, 0], hw * 2 - 1, { pitch: 3.3, skip: 0.1 });
  }
  const m = s.fb + lift; y.rail([[hw - 0.1, m, z1], [hw - 0.1, m, z0], [-hw + 0.1, m, z0], [-hw + 0.1, m, z1]], { step: 3, courses: 2 });
}

/** The engine casing under the funnel: louvres to the fan rooms, doors, exhaust and vent pipes up its after side, a ladder. */
function casing(y, s) {
  const { z0, z1, w } = s.funnel, hw = w * 0.75, a = z0 - 1.6, b = z1 + 0.8, fb = s.fb, top = fb + s.funnel.casing;
  for (const e of [1, -1]) {
    const on = (za, zb, y0, y1, c, faces = e > 0 ? 'XYzZ' : 'xYzZ', d = 0.06) => y.box(Math.min(e * hw, e * (hw + d)), y0, za, Math.max(e * hw, e * (hw + d)), y1, zb, c, { faces });
    for (const [za, h] of [[a + 1.1, 9.4], [b - 4.3, 9.4], [a + 1.1, 4.2]]) { on(za, za + 3.2, fb + h, fb + h + 2.9, DARK, e > 0 ? 'X' : 'x', 0.03); for (let k = 0; k < 7; k++) on(za, za + 3.2, fb + h + 0.12 + k * 0.4, fb + h + 0.32 + k * 0.4, GREY, e > 0 ? 'XY' : 'xY', 0.1); }
    on(b - 3.2, b - 2.2, fb + 0.2, fb + 2.3, GREY); on(b - 3.2, b - 2.2, fb + 6.0, fb + 8.1, GREY); on(a + 0.6, b - 0.6, fb + 5.7, fb + 5.9, GRATE, e > 0 ? 'XYyzZ' : 'xYyzZ', 1.2);
    y.rail([[e * (hw + 1.15), fb + 5.9, a + 0.6], [e * (hw + 1.15), fb + 5.9, b - 0.6]], { step: 2.8, courses: 2 }); stairs(y, [e * (hw + 0.6), fb, a + 2.2], [e * (hw + 0.6), fb + 5.8, a + 6.6], 0.8);
    y.rod([e * (hw - 0.9), fb, a - 0.3], [e * (hw - 0.9), top + 2.2, a - 0.3], 0.24, STEEL, { sides: 7, cap: true });
  }
  for (const x of [-0.25, 0.25]) y.rod([x, fb, a - 0.2], [x, top + 1, a - 0.2], 0.04, WHITE, { sides: 3 });
  for (let h = fb + 0.6; h < top; h += 1.5) y.rod([-0.25, h, a - 0.2], [0.25, h, a - 0.2], 0.035, WHITE, { sides: 3 });
  y.box(-3.6, fb + 0.2, a - 0.06, -2.6, fb + 2.3, a, GREY, { faces: 'xXYz' });
  // The poop: the steering gear's hatch, a rope locker, the emergency generator's house.
  y.box(-1.6, fb, a - 7.2, 1.6, fb + 1.1, a - 4.6, WHITE, { foot: 0.6 }); y.box(9.2, fb, -116, 13.4, fb + 2.9, -110.6, WHITE, { foot: 0.6 }); y.box(9.05, fb + 2.9, -116.15, 13.55, fb + 3.05, -110.45, CREAM, { faces: 'xXYyzZ' });
  for (const x of [-9, 9]) y.box(x - 1.1, fb, -128.2, x + 1.1, fb + 1.2, -126.4, GREEN, { foot: 0.6 });
}

export const lng = Object.freeze({
  L: 280, B: 44.8, fb: 16.2, height: 55.6, paint: 0xa8451a, deckPaint: 0x5a4038, inside: 0x5a4038,
  mastFwd: [0, 32.99, 119], mastAft: [0, 54.16, -100.2], stern: [0, 18.26, -139.6], side: [16.73, 28.49, -96.4],
  house: { z1: -95.2, depth: 14.6, width: 32.0, floor: 44.36, wings: 44.4, lift: 8.4 },
  funnel: { z0: -123, z1: -113.8, w: 8.4, top: 44.5, casing: 15, paint: 0xa8451a, band: 0xe3e2da },
  // The covers' crowns are all of a height, as spheres of one size are, and under her line of sight over the bow (SOLAS V/22:
  // from 46.1 m over the forward one she sees the sea 500 m ahead of the stem).
  tanks: { at: [-67.6, -22.2, 23.2, 68.6], R: 19.6, c: 13.5, skirt: 2.0 },
  trestle: { x: -3.3, from: -95.2, to: 71.6, vent: 10.5 }, seed: 43,
  build(y, s, f, rng) {
    // Her rails and steps are many and seen from afar: fewer stanchions, two courses, treads with no underside.
    const tread = (p, q, w, c) => {
      const x = Math.abs(p[0] - q[0]) / 2 || w / 2, z = Math.abs(p[2] - q[2]) / 2 || w / 2, m = [(p[0] + q[0]) / 2, p[1], (p[2] + q[2]) / 2];
      y.box(m[0] - x, m[1], m[2] - z, m[0] + x, m[1], m[2] + z, c, { faces: 'Y' });
    };
    const far = (step) => ({ ...y, rail: (line, o) => y.rail(line, { ...o, step, courses: 2, r: 0.034 }), beam: (p, q, w, d, c, o) => (d === 0.04 ? tread(p, q, w, c) : y.beam(p, q, w, d, c, o)) }), up = s.fb + s.house.lift;
    hull(y, s, f); lowerHouse(y, s, rng);
    house(far(2.8), s, { ...f, deck: () => up }, rng);
    funnel(far(4), s, f); forward(y, s, f); sternAndSides(far(8), s, f);
    tanks(y, s); trestle(y, s); manifolds(far(4), s, f); deckHouses(far(3), s); sides(y, s, f); casing(far(4), s); draughtMarks(y, f, [-126, 0, 119], 2, 11.9, 1, 1.5);
  }
});
