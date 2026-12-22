/* What the small craft share (tug, trawler, pilot boat, barge): a hull lofted from a few curves, with its bulwark and its
   deck, and the fittings seen from close by: tyres, fenders, rafts, lamps, radar, a wheelhouse with raked panes. */
import { YARD, clamp, lerp, WHITE, GREY, DARK, STEEL, RUBBER } from './kit.js';

export const RED_LEAD = 0x5a1f19, BLACK = 0x14171a, MATT = Object.freeze({ kind: YARD.matt });
/** A curve through [u, value] points, smooth between them. */
export function curve(points) {
  return (u) => {
    let i = 0;
    while (i < points.length - 2 && u > points[i + 1][0]) i++;
    const [a, p] = points[i], [b, q] = points[i + 1], [, o] = points[i - 1] ?? points[i], [, r] = points[i + 2] ?? points[i + 1];
    const a0 = points[i - 1]?.[0] ?? a, b1 = points[i + 2]?.[0] ?? b, w = b - a, t = clamp((u - a) / w, 0, 1);
    const m = i > 0 ? (q - o) / (b - a0) * w : q - p, n = i + 2 < points.length ? (r - p) / (b1 - a) * w : q - p, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p + (t3 - 2 * t2 + t) * m + (3 * t2 - 2 * t3) * q + (t3 - t2) * n;
  };
}

/**
 * A small craft's hull. `o`: at(u, h) the half breadth at a height, u from 0 (stern) to 1 (stem); z(u, h) the place along her;
 * top(u) and deck(u) heights; keel(u); stations; paint, bottom, deckPaint, inside; cuts, the shares of the topside's height
 * its rows stand at; bands [from, to, colour] by those rows' numbers; slot [half width, u], a stern ramp's opening.
 */
export function craftHull(y, o) {
  const { at, z, top, deck, keel, stations, paint, bottom = RED_LEAD, deckPaint, inside = paint, cuts = [0, 0.2, 0.45, 0.7, 0.88, 1], water = 0.25, thick = 0.12, bands = [], slot = null, kind = YARD.paint } = o;
  const P = (e, u, h) => [e * at(u, h), h, z(u, h)];
  const under = [0, 0.35, 0.72, 1], hue = (j) => bands.find(([i, k]) => j >= i && j < k)?.[2] ?? paint;
  for (const e of [1, -1]) {
    const flip = e > 0;
    y.sheet(stations.map((u) => under.map((k) => P(e, u, lerp(keel(u), water, k)))), bottom, { kind: YARD.paint, flip, ao: 0.85 });
    let from = 0;
    const strip = (i, j, c) => { if (j > i) y.sheet(stations.map((u) => cuts.slice(i, j + 1).map((k) => P(e, u, lerp(water, top(u), k)))), c, { kind, flip }); };
    for (const [i, j, c] of bands) { strip(from, i, paint); strip(i, j, c); from = j; }
    strip(from, cuts.length - 1, paint);
    // The bulwark's cap and its inner face, down to the deck.
    const inner = (u, h) => Math.max(0, at(u, h) - thick), back = (u) => (u > 0.95 ? thick * (u - 0.95) * 20 : 0), cap = stations.filter((u) => top(u) - deck(u) > 0.03);
    if (cap.length > 1) {
      y.sheet(cap.map((u) => { const t = top(u), q = z(u, t); return [[e * at(u, t), t, q], [e * inner(u, t), t, q - back(u)]]; }), o.cap ?? paint, { flip });
      y.sheet(cap.map((u) => { const t = top(u), q = z(u, t), d = deck(u); return [[e * inner(u, t), t, q - back(u)], [e * Math.max(0, Math.min(inner(u, t), inner(u, d) + 0.04) - 0.02), d, z(u, d) - back(u)]]; }), inside, { flip, ao: 0.82 });
    }
  }
  // The transom and the deck.
  const u0 = stations[0], dry = under.length - 1, levels = [...under.map((k) => lerp(keel(u0), water, k)), ...cuts.slice(1).map((k) => lerp(water, top(u0), k))];
  if (at(u0, top(u0)) > 0.3) for (let j = 0; j + 1 < levels.length; j++) {
    const a = P(1, u0, levels[j]), b = P(1, u0, levels[j + 1]);
    // From x port of the slot to the side, and the same to starboard; whole where there is none.
    for (const [m, n] of slot && j >= dry ? [[1, slot[0]], [slot[0], 1]] : [[1, 1]]) {
      const w = Math.max(a[0], 0.01), [ap, as, bp, bs] = m === n ? [w, -w, b[0], -b[0]] : m === 1 ? [a[0], n, b[0], n] : [-m, -a[0], -m, -b[0]];
      y.quad([ap, a[1], a[2]], [as, a[1], a[2]], [bs, b[1], b[2]], [bp, b[1], b[2]], j < dry ? bottom : hue(j - dry));
      if (levels[j + 1] > deck(u0) + 0.02) { const l = Math.max(levels[j], deck(u0)); y.quad([bs, l, b[2] + thick], [bp, l, b[2] + thick], [bp, b[1], b[2] + thick], [bs, b[1], b[2] + thick], inside, { ao: 0.82 }); y.quad([bs, b[1], b[2]], [bs, b[1], b[2] + thick], [bp, b[1], b[2] + thick], [bp, b[1], b[2]], o.cap ?? paint); }
    }
  }
  for (let i = 0; i + 1 < stations.length; i++) {
    const q = (u) => { const d = deck(u), t = top(u); return [Math.max(0, Math.min(at(u, t) - thick * 0.6, at(u, d) - 0.03)), d, z(u, d) + (u === u0 ? 0.04 : 0)]; }, a = q(stations[i]), b = q(stations[i + 1]);
    const cut = slot && stations[i + 1] <= slot[1] + 1e-6 ? slot[0] : 0;
    if (cut) { y.quad([-a[0], a[1], a[2]], [-b[0], b[1], b[2]], [-cut, b[1], b[2]], [-cut, a[1], a[2]], deckPaint, { kind: YARD.deck }); y.quad([cut, a[1], a[2]], [cut, b[1], b[2]], [b[0], b[1], b[2]], [a[0], a[1], a[2]], deckPaint, { kind: YARD.deck }); }
    else y.quad([-a[0], a[1], a[2]], [-b[0], b[1], b[2]], [b[0], b[1], b[2]], [a[0], a[1], a[2]], deckPaint, { kind: YARD.deck });
  }
}

/** A plate on edge seen from both its sides (a bracket, a stay): its foot p to q, its head r to t. */
export const web = (y, p, q, r, t, color, o) => { y.quad(p, q, r, t, color, o); y.quad(q, p, t, r, color, o); };
/** A round fender or a pipe along points; `r` its radius. Its joints are shared, so that it bends without a gap. */
export function hose(y, line, r, color = RUBBER, { sides = 7, kind = YARD.matt, ends = false } = {}) {
  const rows = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], n = Math.hypot(...t) || 1;
    const up = Math.abs(t[1] / n) > 0.9 ? [0, 0, 1] : [0, 1, 0], s = [up[1] * t[2] - up[2] * t[1], up[2] * t[0] - up[0] * t[2], up[0] * t[1] - up[1] * t[0]], m = Math.hypot(...s) || 1;
    const S = s.map((v) => v / m), T = t.map((v) => v / n), U = [T[1] * S[2] - T[2] * S[1], T[2] * S[0] - T[0] * S[2], T[0] * S[1] - T[1] * S[0]];
    return Array.from({ length: sides + 1 }, (_, k) => { const g = k / sides * 2 * Math.PI, c = Math.cos(g) * r, d = Math.sin(g) * r; return [0, 1, 2].map((j) => p[j] + S[j] * c + U[j] * d); });
  });
  // Its ends rounded off, where they are seen.
  if (ends) for (const [i, j] of [[0, 1], [line.length - 1, line.length - 2]]) { const p = line[i], t = [0, 1, 2].map((k) => p[k] - line[j][k]), n = Math.hypot(...t) || 1, cap = rows[i ? rows.length - 1 : 0].map((q) => q.map((v, k) => lerp(p[k], v, 0.3) + t[k] / n * r * 0.45)); if (i) rows.push(cap); else rows.unshift(cap); }
  y.sheet(rows, color, { kind, flip: true });
}
/** A tyre hung flat on a side: `out` the way it faces (x, z). */
export function tyre(y, x, h, z, out, r = 0.42, w = 0.2) {
  const [nx, nz] = out, ring = [];
  for (let i = 0; i <= 8; i++) {
    const g = i / 8 * 2 * Math.PI, c = Math.cos(g), s = Math.sin(g);
    ring.push([[r, 0], [r * 0.9, w], [r * 0.56, w * 0.85], [r * 0.5, 0]].map(([q, d]) => [x - nz * c * q + nx * d, h + s * q, z + nx * c * q + nz * d]));
  }
  y.sheet(ring, RUBBER, { kind: YARD.matt, flip: true });
}
/** A liferaft in its canister on a cradle, lying along her. */
export function raft(y, x, h, z, r = 0.32, len = 1.15) {
  y.rod([x, h + r + 0.12, z - len / 2], [x, h + r + 0.12, z + len / 2], r, WHITE, { sides: 9, cap: true });
  y.rod([x, h + r + 0.12, z], [x, h + r + 0.12, z - len / 2], r, WHITE, { sides: 9, cap: true });
  y.box(x - r * 0.9, h, z - 0.34, x + r * 0.9, h + 0.24, z + 0.34, STEEL, { faces: 'xXzZ' });
  y.rod([x, h + r + 0.12, z - 0.04], [x, h + r + 0.12, z + 0.04], r + 0.015, DARK, { sides: 9 });
}
/** A lamp in its housing, looking along `t` (x, y, z). */
export function lamp(y, p, t, r = 0.14, color = DARK) {
  y.rod(p, [p[0] + t[0] * r * 1.6, p[1] + t[1] * r * 1.6, p[2] + t[2] * r * 1.6], r * 0.7, color, { sides: 7, r1: r });
  y.rod([p[0] + t[0] * r * 1.4, p[1] + t[1] * r * 1.4, p[2] + t[2] * r * 1.4], [p[0] + t[0] * r * 1.55, p[1] + t[1] * r * 1.55, p[2] + t[2] * r * 1.55], r * 0.92, 0xd6d8d2, { sides: 7, cap: true });
}
/** A radar scanner on its pedestal, `w` across. */
export function scanner(y, x, h, z, w = 1.5, turn = 0.25) {
  y.rod([x, h, z], [x, h + 0.28, z], 0.17, WHITE, { sides: 8, r1: 0.13, cap: true });
  y.beam([x - w / 2 * Math.cos(turn), h + 0.36, z + w / 2 * Math.sin(turn)], [x + w / 2 * Math.cos(turn), h + 0.36, z - w / 2 * Math.sin(turn)], 0.13, 0.13, WHITE, { ends: true });
}
/** A whip aerial. */
export const whip = (y, x, h, z, len, color = WHITE) => { y.rod([x, h, z], [x, h + 0.35, z], 0.035, DARK, { sides: 4 }); y.rod([x, h + 0.35, z], [x, h + len, z], 0.016, color, { sides: 3, r1: 0.007 }); };
/** A drum athwart between two cheeks, with what is wound on it. */
export function drum(y, x, h, z, w, r, color, wound = 0xb9a77c, full = 0.68) {
  for (const e of [-1, 1]) {
    y.rod([x + e * (w / 2 - 0.06), h, z], [x + e * w / 2, h, z], r, color, { sides: 12, cap: true });
    y.rod([x + e * w / 2, h, z], [x + e * (w / 2 - 0.06), h, z], r, color, { sides: 12, cap: true });
  }
  y.rod([x - w / 2, h, z], [x + w / 2, h, z], r * full, wound, { sides: 12, kind: YARD.matt });
}
/** A lifebuoy on a wall or a rail, facing `out` (x, z). */
export function lifebuoy(y, x, h, z, out, r = 0.36) {
  const [nx, nz] = out;
  for (let i = 0; i < 12; i += 1) {
    const p = (k, q, d) => { const g = k / 12 * 2 * Math.PI; return [x - nz * Math.cos(g) * q + nx * d, h + Math.sin(g) * q, z + nx * Math.cos(g) * q + nz * d]; };
    y.quad(p(i, r * 0.58, 0.07), p(i + 1, r * 0.58, 0.07), p(i + 1, r, 0.05), p(i, r, 0.05), i % 3 ? 0xd9541e : WHITE);
  }
}
/** A steel door in a wall with its dogs and a round light; the wall faces `out` (x, z). */
export function door(y, x, h, z, out, color = GREY, w = 0.72, tall = 1.75) {
  const [nx, nz] = out, p = (a, b, d) => [x - nz * a + nx * d, h + b, z + nx * a + nz * d];
  const slab = (a, b, c, e, d, col, o) => y.quad(p(c, b, d), p(a, b, d), p(a, e, d), p(c, e, d), col, o);
  slab(-w / 2 - 0.06, 0.12, w / 2 + 0.06, tall + 0.2, 0.02, DARK);
  slab(-w / 2, 0.18, w / 2, tall + 0.14, 0.05, color);
  slab(-0.15, tall * 0.66, 0.15, tall * 0.66 + 0.32, 0.06, WHITE, { kind: YARD.window, uvs: [0, 0, 1, 1], extra: 0.95, seed: 0.3 });
  y.rod(p(w / 2 - 0.12, tall * 0.5, 0.05), p(w / 2 - 0.12, tall * 0.5 + 0.3, 0.09), 0.02, STEEL, { sides: 3 });
}
/** A bitt of two posts with a bar through them, across (`turn` 0) or along her. */
export function bitts(y, x, h, z, turn = 0, k = 1, color = BLACK) {
  const a = [Math.cos(turn) * 0.3 * k, Math.sin(turn) * 0.3 * k];
  for (const e of [-1, 1]) y.rod([x + e * a[0], h, z + e * a[1]], [x + e * a[0], h + 0.62 * k, z + e * a[1]], 0.11 * k, color, { sides: 7, r1: 0.125 * k, cap: true });
  y.rod([x - a[0] * 1.9, h + 0.36 * k, z - a[1] * 1.9], [x + a[0] * 1.9, h + 0.36 * k, z + a[1] * 1.9], 0.055 * k, color, { sides: 5, cap: true });
}
/** Rungs and strings up a wall or a mast from height a to b; `out` (x, z) away from it. */
export function ladder(y, x, z, a, b, out, color = WHITE, w = 0.4) {
  const [nx, nz] = out, X = -nz * w / 2, Z = nx * w / 2;
  for (const e of [-1, 1]) y.rod([x + e * X, a, z + e * Z], [x + e * X, b, z + e * Z], 0.02, color, { sides: 3 });
  for (let h = a + 0.25; h < b; h += 0.32) y.rod([x - X, h, z - Z], [x + X, h, z + Z], 0.014, color, { sides: 3 });
}

/** A plan's points in the order that turns its walls outward, whichever way they came. */
const round = (plan) => (plan.reduce((s, p, i) => { const q = plan[(i + 1) % plan.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) < 0 ? [...plan].reverse() : plan);
/** The half plan's points [x, z], x to port, and the same to starboard. */
export const both = (half) => [...half, ...half.filter((p) => p[0] > 0.01).map(([x, z]) => [-x, z]).reverse()];
/** A plan made larger (or smaller) about its middle by `d` m. */
export const grown = (plan, d) => { const zs = plan.map((p) => p[1]), zc = (Math.min(...zs) + Math.max(...zs)) / 2, hx = Math.max(...plan.map((p) => p[0])), hz = Math.max(...zs) - zc; return plan.map(([x, z]) => [x * (1 + d / hx), zc + (z - zc) * (1 + d / hz)]); };
/** Walls round a plan of points [x, z], from height a to b, the top moved by lean(x, z) → [x, z]. */
export function walls(y, points, a, b, color, { lean = (x, z) => [x, z], kind = YARD.paint, foot = 1, pane = 0.9 } = {}) {
  const plan = round(points);
  plan.forEach((p, i) => {
    const q = plan[(i + 1) % plan.length], P = lean(...p), Q = lean(...q), glass = kind === YARD.bridge, n = glass ? Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / pane)) : 1;
    const low = (t) => [lerp(q[0], p[0], t), a, lerp(q[1], p[1], t)], high = (t) => [lerp(Q[0], P[0], t), b, lerp(Q[1], P[1], t)];
    // A quad to each pane, so that no mullion breaks on a quad's diagonal.
    for (let k = 0; k < n; k++) y.quad(low(k / n), low((k + 1) / n), high((k + 1) / n), high(k / n), color, { kind, ao: [foot, foot, 1, 1], ...(glass ? { uvs: [k, 0, k + 1, 1] } : {}) });
  });
}
/** A flat plate over a plan (a roof, a deck), `h` its top, `d` its thickness. */
export function plate(y, points, h, d, color, { kind = YARD.paint, under = true, edge = color } = {}) {
  const plan = round(points), n = plan.length;
  walls(y, plan, h - d, h, edge);
  const mid = [plan.reduce((s, p) => s + p[0], 0) / n, plan.reduce((s, p) => s + p[1], 0) / n];
  for (let i = 0; i < n; i += 1) {
    const p = plan[i], q = plan[(i + 1) % n], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    y.quad([mid[0], h, mid[1]], [q[0], h, q[1]], [m[0], h, m[1]], [p[0], h, p[1]], color, { kind });
    if (under) y.quad([mid[0], h - d, mid[1]], [p[0], h - d, p[1]], [m[0], h - d, m[1]], [q[0], h - d, q[1]], color, { ao: 0.5 });
  }
}
/** A sidelight on its black screen, `e` the side: the lamp's middle at x, h, z. */
export function sidelight(y, e, x, h, z, len = 0.62) {
  const a = e * (x - 0.16), b = e * (x - 0.11);
  y.box(Math.min(a, b), h - 0.2, z - len * 0.7, Math.max(a, b), h + 0.22, z + len * 0.3, BLACK, { faces: 'xXYzZy' });
  y.box(e > 0 ? x - 0.11 : -x - 0.06, h - 0.2, z - len * 0.7, e > 0 ? x + 0.06 : -x + 0.11, h - 0.16, z + len * 0.3, BLACK, { faces: 'xXYzZy' });
  y.rod([e * x - e * 0.02, h - 0.16, z], [e * x - e * 0.02, h + 0.1, z], 0.07, e > 0 ? 0x7a1512 : 0x0f5a35, { sides: 7, cap: true });
}
