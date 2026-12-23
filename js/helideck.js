/* A helicopter landing area at the ship's side, on the main deck of a tanker (non-purpose built): ICS Guide to
   Helicopter/Ship Operations, fig. 2.1. The clear zone is a circle D across with nothing over 2.5 cm in it; it opens out to
   1.5D at the rail, and the manoeuvring zone round it to 2D, with nothing over 25 cm and the rails down all the way.

   Written in the ship's metres: +x to port, +z ahead. A ship's plan at another size gives `scale`, her length over the
   plan's, so that the paint has its real measures on her. */

const { abs, acos, atan2, cos, hypot, sin, sqrt, PI } = Math;

/** The D-value painted on her: Rescue 01, over all, rotors running (m). */
export const HELI_D = 18;
/** Tankers this long and longer have one; so says the Q88 of Suezmaxes (274 m). Where it lies: this share of her length ahead of amidships. */
export const LANDING_FROM_M = 240, LANDING_AT = 0.24;
/** Where the manoeuvring zone's line runs round the clear zone, off fig. 2.1 (the text gives its length at the rail only). */
const OUTER = 0.65;

const YELLOW = 0xf2bd1d, WHITE = 0xeeeee8, GREEN = 0x174a2c;

/** `half` is her deck's half-breadth there, `z` the middle, `side` 1 to port or -1 to starboard. */
export function landingArea(half, z, { scale = 1, side = 1 } = {}) {
  const D = HELI_D / scale, rail = D / 2, x = half - 0.15 / scale - rail;
  /** A zone round the middle, `r` its radius and `open` half its length at the rail: its circle, then its two tangents out to there. */
  const zone = (r, open) => {
    const a = atan2(rail, open) - acos(r / hypot(rail, open)), ta = r * cos(a), tv = r * sin(a);
    return { r, open, a, reach: (v) => (v < -r || v > rail + 1e-6 ? -1 : v <= tv ? sqrt(r * r - v * v) : ta + (open - ta) * (v - tv) / (rail - tv)) };
  };
  const clear = zone(D / 2, 0.75 * D), outer = zone(OUTER * D, D);
  const area = {
    D, x: side * x, z, side, scale, clear, outer,
    /** Half its length (m) at a place `at` x across the deck, -1 where it does not reach. */
    reach: (at, what = outer) => what.reach(side * at - x),
    covers(at, zz, margin = 0, what = outer) {
      const v = side * at - x, r = max3(what.reach(v - margin), what.reach(v), what.reach(Math.min(rail, v + margin)));
      return r >= 0 && abs(zz - z) < r + margin;
    },
    /** `zz`, or the nearest place ahead or astern of it that leaves the manoeuvring zone free by `margin`. */
    settle(at, zz, margin = 1 / scale) {
      if (!area.covers(at, zz, margin)) return zz;
      const v = side * at - x, r = max3(outer.reach(v - margin), outer.reach(v), outer.reach(Math.min(rail, v + margin)));
      return z + (zz < z ? -1 : 1) * (r + margin);
    },
    paint: () => paint(area)
  };
  return area;
}
const max3 = (a, b, c) => Math.max(a, b, c);

/** Her paint as flat four-sided pieces, face up: { p: four [x, z], color, up (which lies over which) }. */
function paint({ D, x, z, side, scale, clear, outer }) {
  const out = [], m = 1 / scale, rail = D / 2;
  // From along the ship (a, to the right as seen from outboard) and across her (v, outboard) to her own axes.
  const at = ([a, v]) => [x + side * v, z - side * a];
  const put = (p, color, up) => {
    const q = p.map(at), [[x0, z0], [x1, z1], [x2, z2]] = q;
    out.push({ p: (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0) < 0 ? q.reverse() : q, color, up });
  };
  const on = (r, a) => [r * cos(a), r * sin(a)];
  /** A line `w` wide along points, drawn where `draw(from, to)` (metres along it) lets it. */
  const line = (points, w, color, up) => {
    for (let i = 1; i < points.length; i++) {
      const n = (k) => { const p = points[Math.max(0, k - 1)], q = points[Math.min(points.length - 1, k + 1)], l = hypot(q[0] - p[0], q[1] - p[1]) || 1; return [-(q[1] - p[1]) / l * w / 2, (q[0] - p[0]) / l * w / 2]; };
      const p = points[i - 1], q = points[i], [a, b] = n(i - 1), [c, d] = n(i);
      put([[p[0] - a, p[1] - b], [q[0] - c, q[1] - d], [q[0] + c, q[1] + d], [p[0] + a, p[1] + b]], color, up);
    }
  };
  /** A zone's edge from the rail round its inboard side to the rail again, and a piece of it between two lengths. */
  const edge = (o) => {
    const a0 = o.a, pts = [[o.open, rail]];
    for (let i = 0; i <= 36; i++) pts.push(on(o.r, a0 - (PI + 2 * a0) * i / 36));
    pts.push([-o.open, rail]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const spot = (s) => { let i = 1; while (i < pts.length - 1 && cum[i] < s) i++; const k = (s - cum[i - 1]) / (cum[i] - cum[i - 1]); return [0, 1].map((c) => pts[i - 1][c] + (pts[i][c] - pts[i - 1][c]) * k); };
    return { length: cum.at(-1), part: (s0, s1) => [spot(s0), ...pts.filter((_, i) => cum[i] > s0 + 0.02 && cum[i] < s1 - 0.02), spot(s1)], corners: [cum[1], cum.at(-1) / 2, cum.at(-2)], spot };
  };
  // The clear zone's line, 0.3 m, with D in white figures 0.9 m high in it at three places.
  const c = edge(clear), gap = 0.95 * m, stops = [0, ...c.corners.flatMap((s) => [s - gap, s + gap]), c.length];
  for (let i = 0; i < stops.length; i += 2) line(c.part(stops[i], stops[i + 1]), 0.3 * m, YELLOW, 0);
  for (const s of c.corners) figures(String(HELI_D), c.spot(s), 0.9 * m);
  // The manoeuvring zone's, broken.
  const o = edge(outer), n = Math.round(o.length / (2.8 * m)), step = o.length / n;
  for (let i = 0; i < n; i++) line(o.part((i + 0.14) * step, (i + 0.86) * step), 0.3 * m, YELLOW, 0);
  // Where she touches down: half of D across, dark green in a yellow line, a white H 4 m by 3 m of 0.75 m strokes.
  const r = D / 4, w = 0.7 * m, N = 40;
  for (let i = 0; i < N; i += 2) put([[0, 0], ...[0, 1, 2].map((k) => on(r + 0.05 * m, (i + k) / N * 2 * PI))], GREEN, 0);
  for (let i = 0; i < N; i++) { const a = i / N * 2 * PI, b = (i + 1) / N * 2 * PI; put([on(r, a), on(r, b), on(r + w, b), on(r + w, a)], YELLOW, 1); }
  const box = (a0, v0, a1, v1, color, up) => put([[a0 * m, v0 * m], [a1 * m, v0 * m], [a1 * m, v1 * m], [a0 * m, v1 * m]], color, up);
  box(-1.5, -2, -0.75, 2, WHITE, 1); box(0.75, -2, 1.5, 2, WHITE, 1); box(-0.75, -0.375, 0.75, 0.375, WHITE, 1);

  /** Figures of seven strokes round a point, their heads inboard. */
  function figures(text, [a, v], tall) {
    const wide = tall * 0.5, t = tall * 0.17, pitch = wide + tall * 0.22, from = a - (text.length * pitch - tall * 0.22) / 2;
    const STROKES = { top: [0, 0, 1, 0], mid: [0, 0.5, 1, 0.5], low: [0, 1, 1, 1], lt: [0, 0, 0, 0.5], lb: [0, 0.5, 0, 1], rt: [1, 0, 1, 0.5], rb: [1, 0.5, 1, 1] };
    const OF = ['top low lt lb rt rb', 'rt rb', 'top mid low rt lb', 'top mid low rt rb', 'mid lt rt rb', 'top mid low lt rb', 'top mid low lt lb rb', 'top rt rb', 'top mid low lt lb rt rb', 'top mid low lt rt rb'];
    [...text].forEach((d, i) => {
      for (const name of OF[+d].split(' ')) {
        const [p, q, s, u] = STROKES[name], l = from + i * pitch, X = (k) => l + k * (wide - t), Y = (k) => v - tall / 2 + k * (tall - t);
        put([[X(p), Y(q)], [X(s) + t, Y(q)], [X(s) + t, Y(u) + t], [X(p), Y(u) + t]], WHITE, 0);
      }
    });
  }
  return out;
}
