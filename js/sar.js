/* Search and rescue, IAMSAR (#121 step 1): the search object, its leeway, and the datum it has drifted
   to since the last known position, with the probable error and the area to search.

   Leeway (kn) = multiplier × wind (kn) + modifier, downwind with a divergence angle either side, from
   Allen & Plourde 1999 (USCG R&D Center CG-D-08-99) as tabled in IAMSAR Vol. II and the national SAR
   manuals (docs/SAR.md). As IAMSAR Vol. II 4.4.7 does, the drift makes two datums, one with the leeway
   left of downwind and one right of it; each moves with the water's current where it is, a step at a
   time, plus its leeway. The drift error is the drift distance times a confidence factor (0.3, or
   0.125 when the drift is well known), and the total probable error E = √(De² + X² + Y²) (IAMSAR
   Vol. II 4.5.3). The area to search is the rectangle round both datums' circles of radius E.

   The search (#121 step 3): the track spacing for merchant vessels by the object and the visibility,
   corrected for the weather (IAMSAR Vol. III Section 3), and the three patterns a ship searches by
   herself, expanding square (SS), sector (VS) and parallel sweep (PS), as a route (js/route.js).

   Positions are east/north metres on the area's projection; the current is m/s, as `own.env.current`
   gives it (js/sim.js). No DOM. */

import { KN, NM } from './colreg/sim-core.js';
import { buildRoute } from './route.js';

const RAD = Math.PI / 180;

/**
 * Search objects: leeway multiplier and modifier (kn), divergence angle (deg) either side of
 * downwind. A subset of the leeway taxonomy (docs/SAR.md, Table D-5:1 and its sub-table). `sweep`: the
 * row of the track spacing table it is searched by (the 4-person raft's for a raft of 4–6: the closer).
 */
export const SEARCH_OBJECTS = Object.freeze({
  piw: { label: 'Person in the water', m: 0.011, b: 0.07, div: 30, sweep: 'piw' },
  'piw-lifejacket': { label: 'Person in the water, lifejacket (upright)', m: 0.005, b: 0.07, div: 18, sweep: 'piw' },
  'piw-suit': { label: 'Person in the water, survival suit', m: 0.014, b: 0.10, div: 30, sweep: 'piw' },
  raft: { label: 'Liferaft, no ballast', m: 0.042, b: 0.03, div: 28, sweep: 'raft4' },
  'raft-drogue': { label: 'Liferaft, no ballast, canopy, drogue out', m: 0.030, b: 0.00, div: 28, sweep: 'raft4' },
  'raft-ballast': { label: 'Liferaft, 4–6 person, deep ballast and canopy, no drogue', m: 0.038, b: -0.04, div: 15, sweep: 'raft4' },
  'raft-ballast-drogue': { label: 'Liferaft, 4–6 person, deep ballast and canopy, drogue out', m: 0.018, b: 0.03, div: 12, sweep: 'raft4' },
  capsule: { label: 'Life capsule (enclosed)', m: 0.038, b: -0.08, div: 22, sweep: 'raft15' },
  fishing: { label: 'Fishing vessel, disabled', m: 0.037, b: 0.02, div: 48, sweep: 'boat12' },
  cruiser: { label: 'Cabin cruiser, disabled', m: 0.069, b: -0.08, div: 19, sweep: 'boat7' }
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
  stepH: 1 / 12,
  /** The closest a ship's search legs are laid (NM): the table times f_w can go lower in fog. */
  minSpacingNm: 0.1,
  /** A sector search's radius (NM): IAMSAR Vol. III, 2 to 5 NM for ships. */
  vsRadiusNm: 2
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

/**
 * Recommended uncorrected track spacing S_u (NM) for merchant vessels, by the meteorological visibility
 * (NM, `vis`), IAMSAR Vol. III (2016) Section 3 (docs/SAR.md).
 */
export const TRACK_SPACING = Object.freeze({
  vis: Object.freeze([3, 5, 10, 15, 20]),
  piw: Object.freeze([0.4, 0.5, 0.6, 0.7, 0.7]),
  raft4: Object.freeze([2.3, 3.2, 4.2, 4.9, 5.5]),
  raft6: Object.freeze([2.5, 3.6, 5.0, 6.2, 6.9]),
  raft15: Object.freeze([2.6, 4.0, 5.1, 6.4, 7.3]),
  raft25: Object.freeze([2.7, 4.2, 5.2, 6.5, 7.5]),
  boat5: Object.freeze([1.1, 1.4, 1.9, 2.1, 2.3]),
  boat7: Object.freeze([2.0, 2.9, 4.3, 5.2, 5.8]),
  boat12: Object.freeze([2.8, 4.5, 7.6, 9.4, 11.6]),
  boat24: Object.freeze([3.2, 5.6, 10.7, 14.7, 18.1])
});

/**
 * Weather correction factors f_w, IAMSAR Vol. III Section 3: by the wind (kn) or the sea (m), the
 * worse of the two, for a person in the water and for a liferaft (the exercise's guide: boats as rafts).
 */
export const WEATHER_FACTOR = Object.freeze({ windKn: Object.freeze([15, 25]), seaM: Object.freeze([1, 1.5]), piw: Object.freeze([1, 0.5, 0.25]), other: Object.freeze([1, 0.9, 0.6]) });

/** The weather correction factor for the object in this wind (kn) and sea (significant height, m). */
export function weatherFactor(object, { windKn = 0, seaM = 0 } = {}) {
  const o = objectOf(object), W = WEATHER_FACTOR;
  const band = Math.max(windKn > W.windKn[1] ? 2 : windKn > W.windKn[0] ? 1 : 0, seaM > W.seaM[1] ? 2 : seaM > W.seaM[0] ? 1 : 0);
  return (o.sweep === 'piw' ? W.piw : W.other)[band];
}

/**
 * Track spacing S (NM) = S_u × f_w: S_u from the table by the visibility, between its columns in
 * proportion, and below 3 NM in proportion to the visibility (the exercise's guide; the table stops
 * at 3 NM). { S, Su, fw }.
 */
export function trackSpacing(object, { visNm = 10, windKn = 0, seaM = 0 } = {}) {
  const o = objectOf(object);
  if (!o) throw new Error(`unknown search object: ${object}`);
  const row = TRACK_SPACING[o.sweep], V = TRACK_SPACING.vis;
  let Su;
  if (visNm <= V[0]) Su = row[0] * Math.max(0, visNm) / V[0];
  else if (visNm >= V[V.length - 1]) Su = row[row.length - 1];
  else {
    let i = 0;
    while (visNm > V[i + 1]) i++;
    Su = row[i] + (row[i + 1] - row[i]) * (visNm - V[i]) / (V[i + 1] - V[i]);
  }
  const fw = weatherFactor(o, { windKn, seaM });
  return { S: Su * fw, Su, fw };
}

const at = (p, brg, d) => ({ e: p.e + Math.sin(brg * RAD) * d, n: p.n + Math.cos(brg * RAD) * d });

/**
 * Expanding square search (SS), IAMSAR Vol. III: from the datum, legs of S, S, 2S, 2S, 3S, … each a
 * 90° turn to starboard, the first on `firstCourse` (deg; usually into the wind). Legs enough to
 * reach `radiusM` from the datum every way (at most `maxLegs`). Waypoints {e, n, name}, the datum first.
 */
export function expandingSquare({ datum, spacingM, firstCourse = 0, radiusM = 2 * spacingM, maxLegs = 40 }) {
  const legs = Math.min(maxLegs, 2 * Math.max(2, Math.ceil((2 * radiusM) / spacingM)));
  const out = [{ e: datum.e, n: datum.n, name: 'CSP' }];
  let p = datum, course = firstCourse;
  for (let k = 0; k < legs; k++) {
    p = at(p, course, Math.ceil((k + 1) / 2) * spacingM);
    out.push({ e: p.e, n: p.n, name: `SS${k + 1}` });
    course = (course + 90) % 360;
  }
  return out;
}

/**
 * Sector search (VS), single unit, IAMSAR Vol. III: three triangles of side `radiusM` round the datum,
 * each turn 120° to starboard, through the datum straight on between them; the first leg on
 * `firstCourse`. Nine legs, the datum first and last. A second search (`second`) is turned 30°.
 */
export function sectorSearch({ datum, radiusM, firstCourse = 0, second = false }) {
  const t = (firstCourse + (second ? 30 : 0)) % 360;
  const p = (b) => at(datum, (t + b) % 360, radiusM);
  const D = (k) => ({ e: datum.e, n: datum.n, name: k ? `DATUM ${k}` : 'CSP' });
  const pts = [D(0), p(0), p(60), D(1), p(240), p(300), D(2), p(120), p(180), D(3)];
  let k = 0;
  return pts.map((w) => (w.name ? w : { ...w, name: `VS${++k}` }));
}

/**
 * Parallel sweep (PS), one ship, IAMSAR Vol. III: legs along the area's long side (`area` from
 * `searchArea`), a track space apart (the nearest to S that fills the width in whole tracks), the
 * commence search point half a track space in from the two sides of the corner nearest `from` {e, n},
 * creeping across the width. Waypoints {e, n, name}.
 */
export function parallelSweep({ area, spacingM, from = null }) {
  const L = area.lengthNm * NM, Wd = area.widthNm * NM;
  const n = Math.max(1, Math.round(Wd / spacingM));
  const S = Wd / n;
  const ue = Math.sin(area.axis * RAD), un = Math.cos(area.axis * RAD), ve = un, vn = -ue;
  const c = area.centre;
  const pos = (a, b) => ({ e: c.e + ue * a + ve * b, n: c.n + un * a + vn * b });
  // The corner to start from: the nearest to `from` (or the first).
  let sa = -1, sb = -1;
  if (from) {
    const da = (from.e - c.e) * ue + (from.n - c.n) * un, db = (from.e - c.e) * ve + (from.n - c.n) * vn;
    sa = da >= 0 ? 1 : -1; sb = db >= 0 ? 1 : -1;
  }
  const out = [];
  const a0 = sa * (L / 2 - S / 2);
  for (let i = 0; i < n; i++) {
    const b = sb * (Wd / 2 - S / 2 - i * S);
    const dir = i % 2 === 0 ? 1 : -1;
    const p0 = pos(dir * a0, b), p1 = pos(-dir * a0, b);
    out.push({ ...p0, name: i === 0 ? 'CSP' : `PS${2 * i}` }, { ...p1, name: `PS${2 * i + 1}` });
  }
  return out;
}

/**
 * An area (`searchArea`'s { centre, axis, lengthNm, widthNm }) cut into `n` equal sub-areas along its
 * length, for `n` ships searching together (IAMSAR Vol. III: the OSC's assignment). Each comes back as an
 * area of its own, its long side the axis: a parallel sweep in it runs the long way.
 */
export function splitArea(area, n) {
  n = Math.max(1, Math.floor(n));
  const ue = Math.sin(area.axis * RAD), un = Math.cos(area.axis * RAD);
  const step = area.lengthNm / n, out = [];
  for (let i = 0; i < n; i++) {
    const a = (-area.lengthNm / 2 + (i + 0.5) * step) * NM;
    const centre = { e: area.centre.e + ue * a, n: area.centre.n + un * a };
    const long = step >= area.widthNm;
    const sub = { centre, axis: long ? area.axis : (area.axis + 90) % 360, lengthNm: long ? step : area.widthNm, widthNm: long ? area.widthNm : step };
    const su = Math.sin(sub.axis * RAD), sn = Math.cos(sub.axis * RAD), half = (sub.lengthNm / 2) * NM, r = (sub.widthNm / 2) * NM;
    const at = (p, q) => ({ e: centre.e + su * p + sn * q, n: centre.n + sn * p - su * q });
    sub.corners = [at(-half, -r), at(half, -r), at(half, r), at(-half, r)];
    out.push(sub);
  }
  return out;
}

/**
 * The OSC's assignment: the area cut among the ships [{ id, e, n }] in the order that keeps them from
 * crossing (by where each is along the area's length), each her sub-area. → [{ id, area }].
 */
export function assignSearch(area, ships) {
  const ue = Math.sin(area.axis * RAD), un = Math.cos(area.axis * RAD);
  const along = (s) => (s.e - area.centre.e) * ue + (s.n - area.centre.n) * un;
  const order = [...ships].sort((a, b) => along(a) - along(b) || a.id - b.id);
  const subs = splitArea(area, order.length);
  return order.map((s, i) => ({ id: s.id, area: subs[i] }));
}

/**
 * A pattern's waypoints as a route the monitor steers her along: turns and the cross-track limit
 * sized to the track space (at most the route guide's), so the legs stay apart.
 */
export function patternRoute(waypoints, { name = 'Search', spacingM }) {
  const radiusM = Math.min(400, Math.max(60, spacingM / 3)), xtdM = Math.min(110, Math.max(30, spacingM / 4));
  return buildRoute(waypoints.map((w) => ({ ...w, radiusM, xtdM })), { name });
}

/** The patterns a ship can search by herself. */
export const SAR_PATTERNS = Object.freeze({ SS: 'Expanding square', VS: 'Sector', PS: 'Parallel sweep' });

const pathNm = (w) => w.reduce((s, p, i) => (i ? s + Math.hypot(p.e - w[i - 1].e, p.n - w[i - 1].n) : 0), 0) / NM;

/**
 * The search, worked from the last known position: the datum `hours` on, its probable error and the
 * area, the track spacing, and the pattern's waypoints. SS starts at the datum and VS goes through it,
 * both with the first leg into the wind (IAMSAR Vol. III). PS starts at the area's corner nearest
 * `from` (her position). { drift, E (NM), area, spacing { S, Su, fw } (NM, S no closer than the
 * guide's), pattern, waypoints, lengthNm (the pattern's track) }.
 */
export function planSearch({ lkp, hours, object, windKn = 0, windFrom = 0, current = null, visNm = 10, seaM = 0, pattern = 'SS', vsRadiusNm = SAR_GUIDE.vsRadiusNm, from = null, guide = SAR_GUIDE }) {
  if (!SAR_PATTERNS[pattern]) throw new Error(`unknown search pattern: ${pattern}`);
  const drift = driftDatum({ lkp, hours, object, windKn, windFrom, current, stepH: guide.stepH });
  const E = probableError({ driftNm: drift.driftNm, cf: guide.cf, fixNm: guide.fixNm, navNm: guide.navNm });
  const area = searchArea(drift, E);
  const sp = trackSpacing(object, { visNm, windKn, seaM });
  const spacing = { ...sp, S: Math.max(guide.minSpacingNm, sp.S) };
  const S = spacing.S * NM;
  const into = ((windFrom % 360) + 360) % 360;
  const waypoints = pattern === 'SS'
    ? expandingSquare({ datum: drift.datum, spacingM: S, firstCourse: into, radiusM: (Math.max(area.lengthNm, area.widthNm) / 2) * NM })
    : pattern === 'VS' ? sectorSearch({ datum: drift.datum, radiusM: vsRadiusNm * NM, firstCourse: into })
      : parallelSweep({ area, spacingM: S, from });
  return { drift, E, area, spacing, pattern, waypoints, lengthNm: pathNm(waypoints) };
}
