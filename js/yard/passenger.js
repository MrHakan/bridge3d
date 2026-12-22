/* What the passenger ships' plans share (js/yard/cruise.js, js/yard/ferry.js): a shell in bands of paint, decks with
   rounded fore ends, windows let into a curved side, seats, a tender. */
import { YARD, clamp, lerp, smooth, unit, WHITE, ORANGE, DARK } from './kit.js';

/** A plain glazed face: half glass, half the colour it is given. (Between the bridge panes' mullion and their glass.) */
export const PALE_GLASS = Object.freeze({ kind: YARD.bridge, uvs: [0.5, 0.048, 0.5, 0.048] });

/** Lines like the kit's, for a finer bow and a broader stern: `runs` and `stern` at the water and at the deck (shares of L, of B/2). */
export function shape(s) {
  const { L, B, fb, runs: [r0, r1], stern: [t0, t1], deck, top, full, rake } = s.form, half = B / 2;
  const stem = (y) => L / 2 - rake * Math.pow(1 - clamp(y / full, 0, 1), 1.3) + 0.012 * L * smooth(0, -3, y);
  const aft = (y) => -L / 2 + 0.022 * L * Math.pow(1 - clamp((y + 1) / (fb + 1), 0, 1), 1.4);
  function breadth(z, y) {
    const h = clamp(y / full, 0, 1), low = clamp(-y / 3, 0, 1), t = clamp((stem(y) - z) / (L * lerp(r0, r1, Math.pow(h, 0.8))), 0, 1);
    const bow = Math.pow(1 - Math.pow(1 - t, lerp(1.75, 2.3, h)), lerp(0.95, 0.72, h));
    const tr = lerp(t0, t1, clamp((y + 1) / (fb + 1), 0, 1)) - 0.12 * low, a = clamp((z - aft(y)) / (L * lerp(0.18, 0.09, h)), 0, 1);
    return half * Math.min(bow, tr + (1 - tr) * Math.sin(a * Math.PI / 2));
  }
  return { deck, top, stem, aft, breadth, full };
}

/**
 * The shell, from three metres down to its top. `bands`: [colour, levels] from the bottom up, a level in metres, or
 * { of: a share } of the way from the band's foot to the top, or { deck } the deck's edge. `extra` are stations asked for besides, `covered(z)` where no
 * one sees the deck.
 */
export function shell(y, f, L, { bands, extra = [], deckPaint, inside, covered = () => false }) {
  const cuts = extra.map((z) => (z + L / 2) / L);
  for (let i = 0; i <= 8; i++) cuts.push(i / 8 * 0.12);
  for (const t of [0.2, 0.35, 0.5, 0.62]) cuts.push(t);
  for (let i = 0; i <= 22; i++) cuts.push(0.68 + 0.32 * Math.sin(i / 22 * Math.PI / 2));
  const u = [...new Set(cuts.map((c) => +c.toFixed(5)))].sort((a, b) => a - b), Z = (c) => lerp(-L / 2, L / 2, c);
  const at = (c, h) => { const z = lerp(f.aft(h), f.stem(h), c); return [f.breadth(z, h), h, z]; };
  const level = (l, c, low) => { const t = f.top(Z(c)); return typeof l === 'number' ? l : l.deck ? Math.min(f.deck(Z(c)), t - 0.04) : lerp(low, t, l.of); };
  for (const [paint, levels] of bands) {
    const low = levels[0];
    for (const e of [1, -1]) y.sheet(u.map((c) => levels.map((l) => { const p = at(c, level(l, c, low)); return [e * p[0], p[1], p[2]]; })), paint, { kind: YARD.hull, flip: e > 0 });
    for (let j = 0; j + 1 < levels.length; j++) { const a = at(0, level(levels[j], 0, low)), b = at(0, level(levels[j + 1], 0, low)); y.quad([a[0], a[1], a[2]], [-a[0], a[1], a[2]], [-b[0], b[1], b[2]], [b[0], b[1], b[2]], paint, { kind: YARD.hull, uvs: [0, a[1], 2 * a[0], b[1]] }); }
  }
  // Inside the bulwark, where there is one.
  const inner = u.filter((c) => c < 0.9995 && f.top(Z(c)) > f.deck(Z(c)) + 0.3 && !covered(Z(c)));
  for (const e of [1, -1]) if (inner.length > 1) y.sheet(inner.map((c) => {
    const t = f.top(Z(c)), p = at(c, t), d = at(c, f.deck(Z(c)));
    return [[e * p[0], t, p[2]], [e * Math.max(0, p[0] - 0.24), t + 0.02, p[2] - 0.05], [e * Math.max(0, d[0] - 0.26), d[1] - 0.02, d[2] - 0.05]];
  }), inside ?? deckPaint, { flip: e > 0, ao: 0.85 });
  for (let i = 0; i + 1 < u.length; i++) {
    if (covered(Z(u[i])) && covered(Z(u[i + 1]))) continue;
    const p = at(u[i], f.deck(Z(u[i]))), q = at(u[i + 1], f.deck(Z(u[i + 1]))), a = Math.max(0, p[0] - 0.05), b = Math.max(0, q[0] - 0.05);
    y.quad([-a, p[1], p[2]], [-b, q[1], q[2]], [b, q[1], q[2]], [a, p[1], p[2]], deckPaint, { kind: YARD.deck });
  }
}

/** A deck's rounded fore end in plan, from her port side to starboard: `F` its foremost point, its sides `sag` abaft it. */
export const nose = (F, hw, sag, n = 16, k = 2.6) => Array.from({ length: n + 1 }, (_, i) => {
  const a = lerp(Math.PI / 2, -Math.PI / 2, i / n), s = Math.sin(a), c = Math.max(0, Math.cos(a));
  return [hw * Math.sign(s) * Math.pow(Math.abs(s), 2 / k), F - sag + sag * Math.pow(c, 2 / k)];
});
/** The same line `d` further out. */
export const wider = (pts, d) => pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], t = unit([b[0] - a[0], 0, b[1] - a[1]]); return [p[0] + t[2] * d, p[1] - t[0] * d]; });
/** A wall on such a line from height a to b. */
export const wall = (y, pts, a, b, color, { lean = 0, ...o } = {}) => y.sheet([pts.map(([x, z]) => [x, a, z]), pts.map(([x, z]) => [x, b, z + lean])], color, o);
/** Panes on such a line, `pitch` m each. */
export function glazed(y, pts, a, b, { lean = 0, pitch = 1.5, color = WHITE } = {}) {
  const len = pts.slice(1).reduce((v, p, i) => v + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0), k = Math.max(1, Math.round(len / pitch)) / len;
  let u = 0;
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i], pts[i - 1]], v = u + Math.hypot(p[0] - q[0], p[1] - q[1]) * k;
    y.quad([p[0], a, p[1]], [q[0], a, q[1]], [q[0], b, q[1] + lean], [p[0], b, p[1] + lean], color, { kind: YARD.bridge, uvs: [v, 0, u, 1] });
    u = v;
  }
}
/** The deck between such a line and another inside it (or a place abaft it), seen from over it or from under. */
export function floor(y, pts, inner, h, color, { under = false, kind = YARD.deck, ...o } = {}) {
  const out = pts.map(([x, z]) => [x, h, z]), back = Array.isArray(inner) ? inner.map(([x, z]) => [x, h, z]) : pts.map(([x]) => [x, h, inner]);
  y.sheet(under ? [back, out] : [out, back], color, { kind, ...o });
}
/** Windows on such a line. */
export function ring(y, rng, pts, mid, { w = 1.2, h = 1.0, pitch = 2.6, skip = 0.04 } = {}) {
  const runs = [0];
  for (let i = 1; i < pts.length; i++) runs.push(runs[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = runs[runs.length - 1], n = Math.floor((len - 1) / pitch);
  const on = (d) => { let i = 1; while (i < runs.length - 1 && runs[i] < d) i++; const t = clamp((d - runs[i - 1]) / (runs[i] - runs[i - 1] || 1), 0, 1); return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)]; };
  for (let i = 0; i < n; i++) {
    if (rng() < skip) continue;
    const d = len / 2 + (i - (n - 1) / 2) * pitch, a = on(d + w / 2), b = on(d - w / 2), m = on(d), t = unit([b[0] - a[0], 0, b[1] - a[1]]);
    // (Out as far as the wall bulges between its two edges.)
    const out = 0.05 + Math.max(0, (m[1] - (a[1] + b[1]) / 2) * t[0] - (m[0] - (a[0] + b[0]) / 2) * t[2]), ox = -t[2] * out, oz = t[0] * out;
    y.quad([a[0] + ox, mid - h / 2, a[1] + oz], [b[0] + ox, mid - h / 2, b[1] + oz], [b[0] + ox, mid + h / 2, b[1] + oz], [a[0] + ox, mid + h / 2, a[1] + oz], WHITE, { kind: YARD.window, seed: rng(), uvs: [0, 0, 1, 1], extra: w / h });
  }
}

/** A face of her side at x = e·x from z0 (aft) to z1. */
export const flank = (y, e, x, a, b, z0, z1, color, o) => { const [p, q] = e > 0 ? [z1, z0] : [z0, z1]; y.quad([e * x, a, p], [e * x, a, q], [e * x, b, q], [e * x, b, p], color, o); };
/** A box on one side of her, from x0 out to x1. */
export const slab = (y, e, x0, x1, a, b, z0, z1, color, o) => y.box(Math.min(e * x0, e * x1), a, z0, Math.max(e * x0, e * x1), b, z1, color, o);
/** One window or door in such a face. */
export const pane = (y, rng, e, x, mid, z, w, h) => flank(y, e, x + 0.03, mid - h / 2, mid + h / 2, z - w / 2, z + w / 2, WHITE, { kind: YARD.window, seed: rng(), uvs: [0, 0, 1, 1], extra: w / h });
/** A row of them, middle to middle `pitch`. */
export function row(y, rng, e, x, mid, z0, z1, { w = 1.5, h = 1.2, pitch = 2.2, skip = 0 } = {}) {
  const n = Math.floor((z1 - z0 - (pitch - w)) / pitch);
  for (let i = 0; i < n; i++) if (!skip || rng() >= skip) pane(y, rng, e, x, mid, (z0 + z1) / 2 + (i - (n - 1) / 2) * pitch, w, h);
}
/** A quad let into the hull's curved side: a port, a door, a vent. */
export function inHull(y, f, e, z, mid, w, h, color, o = {}, out = 0.035) {
  const at = (dz, dy) => [e * (f.breadth(z + dz, mid + dy) + out), mid + dy, z + dz], k = e * w / 2;
  y.quad(at(k, -h / 2), at(-k, -h / 2), at(-k, h / 2), at(k, h / 2), color, o);
}
export const port = (y, rng, f, e, z, mid, w, h) => inHull(y, f, e, z, mid, w, h, WHITE, { kind: YARD.window, seed: rng(), uvs: [0, 0, 1, 1], extra: w / h });
/** A window looking aft in a wall at z. */
export const abaft = (y, rng, x, mid, z, w, h) => y.quad([x + w / 2, mid - h / 2, z - 0.04], [x - w / 2, mid - h / 2, z - 0.04], [x - w / 2, mid + h / 2, z - 0.04], [x + w / 2, mid + h / 2, z - 0.04], WHITE, { kind: YARD.window, seed: rng(), uvs: [0, 0, 1, 1], extra: w / h });

/** Sun beds or benches: flat colours a hand over the deck, in rows. */
export function seats(y, rng, x0, x1, z0, z1, h, { colors = [0x2f6f9f, 0xe9e6da], w = 0.62, len = 1.9, px = 2.4, pz = 1.25, skip = 0.2 } = {}) {
  for (let x = x0 + len / 2; x <= x1 - len / 2 + 0.01; x += px) for (let z = z0 + w / 2; z <= z1 - w / 2; z += pz) {
    if (rng() < skip) continue;
    y.quad([x - len / 2, h + 0.34, z + w / 2], [x + len / 2, h + 0.34, z + w / 2], [x + len / 2, h + 0.34, z - w / 2], [x - len / 2, h + 0.34, z - w / 2], colors[Math.floor(rng() * colors.length)], { kind: YARD.matt });
  }
}

/** A tender or a large lifeboat, `len` long and `wide` broad, a white hull under an orange canopy, hung in its davits. */
export function tender(y, e, x, yc, z, { len = 12.6, wide = 4.2, wall: xw, top }) {
  const n = 7, end = (t) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 3)), 0.55), st = Array.from({ length: n + 1 }, (_, i) => i / n * 2 - 1);
  // From the outboard gunwale under the keel, and from over the top back to it; what faces the ship no one sees.
  const low = [[1, 0], [0.92, -0.75], [0.45, -1.45], [-0.6, -1.4]], high = [[-0.7, 1.5], [0.62, 1.65], [0.93, 0.95], [1, 0]];
  for (const [sect, c] of [[low, WHITE], [high, ORANGE]]) y.sheet(st.map((t) => { const k = end(t); return sect.map(([a, b]) => [x + e * a * wide / 2 * (0.08 + 0.92 * k), yc + b * (0.35 + 0.65 * k) + 0.35 * Math.pow(Math.abs(t), 3), z + t * len / 2]); }), c, { flip: e < 0 });
  // Her windows along the outboard side, a rubber fender under them.
  const xo = wide / 2 * 0.985, X = (v) => x + e * v, m = e * len * 0.27;
  y.quad([X(xo + 0.02), yc + 0.28, z + m], [X(xo + 0.02), yc + 0.28, z - m], [X(xo - 0.08), yc + 0.9, z - m], [X(xo - 0.08), yc + 0.9, z + m], ORANGE, { kind: YARD.bridge, uvs: [0, 0, 6, 1] });
  y.quad([X(xo + 0.08), yc - 0.1, z + m * 1.3], [X(xo + 0.08), yc - 0.1, z - m * 1.3], [X(xo + 0.08), yc + 0.1, z - m * 1.3], [X(xo + 0.08), yc + 0.1, z + m * 1.3], DARK, { kind: YARD.matt });
  for (const dz of [-0.31, 0.31]) {
    const zz = z + dz * len;
    slab(y, e, xw, e * x + 0.7, top - 0.6, top - 0.1, zz - 0.16, zz + 0.16, WHITE, { faces: e > 0 ? 'XyzZ' : 'xyzZ' });
    slab(y, e, xw, xw + 0.35, top - 4.8, top - 0.6, zz - 0.18, zz + 0.18, WHITE, { faces: e > 0 ? 'XzZ' : 'xzZ', ao: 0.85 });
    y.rod([x, top - 0.5, zz], [x, yc + 1.2, zz], 0.05, DARK, { sides: 3 });
  }
}
/** A satellite dome on its pedestal. */
export const satdome = (y, x, h, z, r) => { y.rod([x, h, z], [x, h + r * 0.9, z], r * 0.45, WHITE, { sides: 8 }); y.dome(x, h + r * 1.35, z, r, WHITE); };
/**
 * A wheelhouse from wing to wing, its front a slight bow: `w` half its breadth, `z` its front amidships, `sweep` how far
 * the wings stand abaft that, `back` its after wall, `hw` the half breadth of the house it stands out from; `a` its floor.
 */
export function wheelhouse(y, { w, z, sweep, back, hw, a, sill, head, roof, lean, brow, lamp }) {
  const line = (d) => Array.from({ length: 13 }, (_, i) => { const x = lerp(w, -w, i / 12); return [x, z + d - sweep * (x / w) ** 2]; }), pts = line(0), over = line(lean + brow), z1 = z - sweep, foot = a - 0.22;
  floor(y, pts, back, foot, WHITE, { under: true, kind: YARD.paint, ao: 0.5 });
  wall(y, pts, foot, sill, WHITE); glazed(y, pts, sill, head, { lean, pitch: 1.5 });
  wall(y, over, head, roof, WHITE); floor(y, over, pts, head, WHITE, { under: true, kind: YARD.paint, ao: 0.5 });
  floor(y, over, back, roof, 0xcfd2cd, { kind: YARD.paint });
  y.quad([w, foot, back], [-w, foot, back], [-w, roof, back], [w, roof, back], WHITE, { ao: 0.92 });
  for (const e of [1, -1]) {
    const [p, q] = e > 0 ? [z1, back] : [back, z1], lp = e > 0 ? lean : 0, lq = e > 0 ? 0 : lean;
    flank(y, e, w, foot, sill, back, z1, WHITE);
    y.quad([e * w, sill, p], [e * w, sill, q], [e * w, head, q + lq], [e * w, head, p + lp], WHITE, { kind: YARD.bridge, uvs: [0, 0, Math.round((z1 - back) / 1.4), 1] });
    flank(y, e, w, head, roof, back, z1 + lean + brow, WHITE);
    const [r, s] = e > 0 ? [w - 0.15, hw] : [-hw, 0.15 - w];
    y.quad([r, sill, back - 0.03], [s, sill, back - 0.03], [s, head, back - 0.03], [r, head, back - 0.03], WHITE, { kind: YARD.bridge, uvs: [0, 0, 2, 1] });
    // Her sidelight's screen.
    if (lamp) slab(y, e, lamp[0], lamp[0] + 0.1, lamp[1] - 0.35, lamp[1] + 0.35, lamp[2] - 0.45, lamp[2] - 0.2, 0x17191b, { faces: 'xXYyzZ', kind: YARD.matt });
  }
}
/** An oval casing (a funnel's) from height a to b: `half` its half length and half breadth at the foot, `up` at the top, its rake; `coats` [from, to, colour]. */
export function casing(y, x, z, a, b, half, up, rake, coats, n = 20) {
  const oval = (t) => { const hz = lerp(half[0], up[0], t), hx = lerp(half[1], up[1], t); return Array.from({ length: n + 1 }, (_, i) => { const k = i / n * 2 * Math.PI, c = Math.cos(k); return [x + hx * Math.sign(c) * Math.pow(Math.abs(c), 0.75), lerp(a, b, t), z - rake * t + hz * Math.sin(k)]; }); };
  for (const [p, q, c] of coats) y.sheet([oval(p), oval(q)], c);
  const crown = oval(0.985); y.sheet([crown, crown.map((v) => [x + (v[0] - x) * 0.02, v[1], z - rake])], 0x17191b, { kind: YARD.matt });
}
