/* Deck gear the cargo ships share (tanker.js, bulk.js): pipes with their bends, ladders, handwheels, small hatches, vents. */
import { sub, unit, lerp, cross, WHITE, STEEL, GREY, DARK } from './kit.js';

export const FIRE = 0x9c2a1e, PIPE = 0xb4b8b3;
const on = (p, t, k) => [p[0] + t[0] * k, p[1] + t[1] * k, p[2] + t[2] * k];

/** A pipe through the points `pts`, each corner cut by a short length across it, `bend` m from it. */
export function pipe(y, pts, r, color, { sides = 6, bend = 0.4, cap = false } = {}) {
  const run = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) for (const o of [pts[i - 1], pts[i + 1]]) run.push(on(pts[i], unit(sub(o, pts[i])), bend));
  run.push(pts[pts.length - 1]);
  for (let i = 1; i < run.length; i++) {
    // A little longer than the run, so that no gap shows outside a bend.
    const t = unit(sub(run[i], run[i - 1])), last = i + 1 === run.length;
    y.rod(on(run[i - 1], t, i > 1 ? -r * 0.35 : 0), on(run[i], t, last ? 0 : r * 0.35), r, color, { sides, cap: cap && last });
  }
}
/** A handwheel lying flat: seen from a deck away, a thin disc. */
export const wheel = (y, x, h, z, r, color = FIRE) => y.rod([x, h, z], [x, h + 0.06, z], r, color, { sides: 6, cap: true });
/** An upright ladder at a wall or a post: `out` the way it stands off it, [x, z]. */
export function ladder(y, x, z, h0, h1, out = [0, 1], color = WHITE, step = 0.7) {
  const a = [out[1] * 0.2, -out[0] * 0.2], px = x + out[0] * 0.16, pz = z + out[1] * 0.16;
  for (const e of [-1, 1]) y.rod([px + a[0] * e, h0, pz + a[1] * e], [px + a[0] * e, h1, pz + a[1] * e], 0.028, color, { sides: 3 });
  for (let h = h0 + step * 0.7; h < h1; h += step) y.rod([px - a[0], h, pz - a[1]], [px + a[0], h, pz + a[1]], 0.02, color, { sides: 3 });
}
/** A round hatch on its coaming, dogged down. */
export function hatchlet(y, x, h, z, r, tall, color, lid = GREY, sides = 7) {
  y.rod([x, h, z], [x, h + tall, z], r, color, { sides, ao: 0.6 });
  y.rod([x, h + tall, z], [x, h + tall + 0.1, z], r * 1.14, lid, { sides, cap: true });
}
/** A tank's air pipe: up, and its head turned down towards `e`. */
export function gooseneck(y, x, h, z, e, r = 0.13, color = WHITE) {
  y.rod([x, h, z], [x + e * 0.06, h + 0.95, z], r, color, { sides: 5, cap: true });
  y.rod([x + e * 0.36, h + 0.55, z], [x + e * 0.1, h + 1.06, z], r * 1.25, color, { sides: 5, cap: true });
}
/** A door on a wall that looks along z (`e` its way) or, with `side`, along x. */
export function door(y, x, h, z, e, side = false, color = GREY) {
  const w = 0.42, t = 0.06;
  if (side) y.box(Math.min(x, x + e * t), h + 0.3, z - w, Math.max(x, x + e * t), h + 2.15, z + w, color, { faces: e > 0 ? 'XYzZ' : 'xYzZ' });
  else y.box(x - w, h + 0.3, Math.min(z, z + e * t), x + w, h + 2.15, Math.max(z, z + e * t), color, { faces: e > 0 ? 'xXYZ' : 'xXYz' });
}
/** Floodlights on a post, looking along `e` (z). */
export function flood(y, x, h, z, tall, e = 1) {
  y.rod([x, h, z], [x, h + tall, z], 0.08, WHITE, { sides: 5 });
  y.box(x - 0.75, h + tall, z - 0.05, x + 0.75, h + tall + 0.1, z + 0.05, WHITE, { faces: 'xXYyzZ' });
  for (const k of [-0.55, 0.55]) y.beam([x + k, h + tall - 0.05, z + e * 0.05], [x + k, h + tall - 0.2, z + e * 0.4], 0.42, 0.34, DARK, { ends: true });
}
/** A closed boat about `c`: `d` the way she points, `u` up, both unit vectors square to each other. */
export function pod(y, c, d, u, L, W, H, color, { fine = 2.2, sides = 12, rows = 9 } = {}) {
  const x = cross(u, d), at = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows * 2 - 1, k = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t), t > 0 ? fine : 6)));
    at.push(Array.from({ length: sides + 1 }, (_, j) => {
      const a = j / sides * 2 * Math.PI, p = Math.cos(a), q = Math.sin(a), s = W / 2 * k * Math.sign(p) * Math.pow(Math.abs(p), 0.7), h = H / 2 * Math.sign(q) * Math.pow(Math.abs(q), 0.8) * lerp(0.35, 1, k);
      return [0, 1, 2].map((n) => c[n] + d[n] * t * L / 2 + x[n] * s + u[n] * h);
    }));
  }
  y.sheet(at, color, { flip: true });
}
/** A life raft in its canister on a cradle. */
export function raft(y, x, h, z) {
  y.box(x - 0.3, h, z - 0.5, x + 0.3, h + 0.45, z + 0.5, STEEL, { faces: 'xXzZ' });
  for (const e of [-1, 1]) y.rod([x, h + 0.76, z], [x, h + 0.76, z + e * 0.75], 0.36, WHITE, { sides: 8, cap: true });
}
/** On the engine casing under the kit's funnel: louvres to the engine room, a door each side, a ladder up its after end. */
export function casing(y, s, f) {
  const { z0, z1, w } = s.funnel, h = f.deck(z0), top = h + (s.funnel.casing ?? 5.5), hw = w * 0.75, a = z0 - 1.6, b = z1 + 0.8;
  for (const e of [1, -1]) {
    const X = e * hw, x0 = Math.min(X, X + e * 0.08), x1 = Math.max(X, X + e * 0.08);
    for (let i = 0; i < 5; i++) y.box(x0, top - 2.5 + i * 0.36, a + 1.0, x1, top - 2.3 + i * 0.36, a + 3.4, DARK, { faces: e > 0 ? 'XYy' : 'xYy' });
    door(y, X, h, b - 1.3, e, true); door(y, e * hw * 0.55, h, a, -1);
  }
  ladder(y, 0, a, h, top + 1, [0, -1]);
}
/** The builder with its guard rails' stanchions further apart, for a ship with much on her deck. */
export const spaced = (y, k = 1.45) => ({ ...y, rail: (line, o = {}) => y.rail(line, { ...o, step: (o.step ?? 2.2) * k }) });

/** Draught marks on each side at the places `at`, from `h0` up to `h1`: a figure every `step` m, a tick between. */
export function draughtMarks(y, f, at, h0, h1, step, k = 1) {
  for (const e of [1, -1]) for (const z of at) for (let h = h0, i = 0; h < h1; h += step / 2, i++) {
    const w = (i % 2 ? 0.16 : 0.34) * k, t = (i % 2 ? 0.05 : 0.15) * k, p = (dz, dh) => [e * (f.breadth(z + dz, h + dh) + 0.03), h + dh, z + dz];
    y.quad(p(e * w, -t), p(-e * w, -t), p(-e * w, t), p(e * w, t), 0xd9dad4);
  }
}
