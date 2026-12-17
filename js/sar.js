/* Search and rescue, IAMSAR (#121 step 1): the search object, its leeway, and the datum it has drifted
   to since the last known position, with the probable error and the area to search.

   Leeway (kn) = multiplier × wind (kn) + modifier, downwind with a divergence angle either side, from
   Allen & Plourde 1999 (USCG R&D Center CG-D-08-99) as tabled in IAMSAR Vol. II and the national SAR
   manuals (docs/SAR.md). As IAMSAR Vol. II 4.4.7 does, the drift makes two datums, one with the leeway
   left of downwind and one right of it; each moves with the water's current where it is, a step at a
   time, plus its leeway. The drift error is the drift distance times a confidence factor (0.3, or
   0.125 when the drift is well known), and the total probable error E = √(De² + X² + Y²) (IAMSAR
   Vol. II 4.5.3). The area to search is the rectangle round both datums' circles of radius E.

   Positions are east/north metres on the area's projection; the current is m/s, as `own.env.current`
   gives it (js/sim.js). No DOM. */

import { KN, NM } from './colreg/sim-core.js';

const RAD = Math.PI / 180;

/**
 * Search objects: leeway multiplier and modifier (kn), divergence angle (deg) either side of
 * downwind. A subset of the leeway taxonomy (docs/SAR.md, Table D-5:1 and its sub-table).
 */
export const SEARCH_OBJECTS = Object.freeze({
  piw: { label: 'Person in the water', m: 0.011, b: 0.07, div: 30 },
  'piw-lifejacket': { label: 'Person in the water, lifejacket (upright)', m: 0.005, b: 0.07, div: 18 },
  'piw-suit': { label: 'Person in the water, survival suit', m: 0.014, b: 0.10, div: 30 },
  raft: { label: 'Liferaft, no ballast', m: 0.042, b: 0.03, div: 28 },
  'raft-drogue': { label: 'Liferaft, no ballast, canopy, drogue out', m: 0.030, b: 0.00, div: 28 },
  'raft-ballast': { label: 'Liferaft, 4–6 person, deep ballast and canopy, no drogue', m: 0.038, b: -0.04, div: 15 },
  'raft-ballast-drogue': { label: 'Liferaft, 4–6 person, deep ballast and canopy, drogue out', m: 0.018, b: 0.03, div: 12 },
  capsule: { label: 'Life capsule (enclosed)', m: 0.038, b: -0.08, div: 22 },
  fishing: { label: 'Fishing vessel, disabled', m: 0.037, b: 0.02, div: 48 },
  cruiser: { label: 'Cabin cruiser, disabled', m: 0.069, b: -0.08, div: 19 }
});

/** The exercise's guide: the confidence factors, the position errors (NM) and the drift's time step. */
export const SAR_GUIDE = Object.freeze({
  /** Drift error as a fraction of the drift distance: low confidence, and a well-known drift. */
  cf: 0.3,
  cfKnown: 0.125,
  /** X: the distress position's error, a GNSS fix (NM). Y: the searching ship's, by GNSS (NM). */
  fixNm: 0.1,
  navNm: 0.1,
  /** The drift's step (h). */
  stepH: 1 / 12
});

const objectOf = (o) => (typeof o === 'string' ? SEARCH_OBJECTS[o] : o);

/** Leeway speed (kn) of the search object in this much wind (kn); never less than nothing. */
export function leewayKn(object, windKn) {
  const o = objectOf(object);
  if (!o) throw new Error(`unknown search object: ${object}`);
  return Math.max(0, o.m * Math.max(0, windKn) + o.b);
}

/** The two leeway directions (deg true, towards): downwind less and plus the object's divergence. */
export function leewayDirections(object, windFrom) {
  const o = objectOf(object);
  const down = (windFrom + 180) % 360;
  return { down, left: (down - o.div + 360) % 360, right: (down + o.div) % 360 };
}

/**
 * The datum `hours` after the last known position `lkp` {e, n}: each of the two datums (leeway left and
 * right of downwind) moved by the current where it is (`current(e, n)` → [ve, vn] m/s, or null) and its
 * leeway, a step at a time. Returns { left, right, datum (between them), driftNm (the longer of the two
 * drifts), divergenceNm (left to right), leewayKn, dirs }.
 */
export function driftDatum({ lkp, hours, object, windKn, windFrom, current = null, stepH = SAR_GUIDE.stepH }) {
  const lw = leewayKn(object, windKn) * KN, dirs = leewayDirections(object, windFrom);
  const move = (dir) => {
    const p = { e: lkp.e, n: lkp.n };
    const le = Math.sin(dir * RAD) * lw, ln = Math.cos(dir * RAD) * lw;
    let left = Math.max(0, hours);
    while (left > 1e-9) {
      const h = Math.min(stepH, left);
      // The current at the step's middle, from where it is then (a midpoint step).
      const c0 = current ? current(p.e, p.n) : [0, 0];
      const me = p.e + (c0[0] + le) * h * 1800, mn = p.n + (c0[1] + ln) * h * 1800;
      const c = current ? current(me, mn) : [0, 0];
      p.e += (c[0] + le) * h * 3600;
      p.n += (c[1] + ln) * h * 3600;
      left -= h;
    }
    return p;
  };
  const left = move(dirs.left), right = move(dirs.right);
  const dist = (p) => Math.hypot(p.e - lkp.e, p.n - lkp.n) / NM;
  return {
    left, right,
    datum: { e: (left.e + right.e) / 2, n: (left.n + right.n) / 2 },
    driftNm: Math.max(dist(left), dist(right)),
    divergenceNm: Math.hypot(right.e - left.e, right.n - left.n) / NM,
    leewayKn: lw / KN,
    dirs
  };
}

/** Total probable error E (NM): √(De² + X² + Y²), De the drift distance times the confidence factor. */
export function probableError({ driftNm = 0, cf = SAR_GUIDE.cf, fixNm = SAR_GUIDE.fixNm, navNm = SAR_GUIDE.navNm } = {}) {
  const de = driftNm * cf;
  return Math.sqrt(de * de + fixNm * fixNm + navNm * navNm);
}

/**
 * The area to search round a drift (`driftDatum`'s): the rectangle that holds the circles of radius
 * `eNm` round both datums, its long side along the line between them. { centre {e, n}, axis (deg true,
 * left datum to right), lengthNm, widthNm, corners [{e, n}] (clockwise from the left datum's far corner) }.
 */
export function searchArea(drift, eNm = probableError(drift)) {
  const { left, right } = drift;
  const sep = Math.hypot(right.e - left.e, right.n - left.n);
  const axis = sep > 1 ? (Math.atan2(right.e - left.e, right.n - left.n) / RAD + 360) % 360 : (drift.dirs.down + 90) % 360;
  const r = eNm * NM, half = sep / 2 + r;
  const ue = Math.sin(axis * RAD), un = Math.cos(axis * RAD), ve = un, vn = -ue;
  const c = { e: (left.e + right.e) / 2, n: (left.n + right.n) / 2 };
  const at = (a, b) => ({ e: c.e + ue * a + ve * b, n: c.n + un * a + vn * b });
  return { centre: c, axis, lengthNm: (2 * half) / NM, widthNm: (2 * r) / NM, corners: [at(-half, -r), at(half, -r), at(half, r), at(-half, r)] };
}
