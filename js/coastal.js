/**
 * Coastal navigation: with the GNSS lost in a strait, the officer of the watch fixes her by visual bearings
 * and radar ranges of charted lights and landmarks, names each object she took, crosses the lines at a good
 * cut, runs a line up by her DR for a running fix, and plots each fix on the ECDIS, at the interval the
 * passage needs.
 *
 * Position lines (US Army FM 55-501, Marine Crewman's Handbook, Chapter 6, Piloting, 6-164 to 6-193):
 *   · a bearing of a charted object: a straight line through it, on the bearing;
 *   · a radar range: a circle (a distance arc) round it, of the range;
 *   · a bearing and a range of one object: the two cross square, a fix from one object;
 *   · a running fix (6-171, 6-172): a line taken earlier advanced by her course and distance run since,
 *     by her DR, and crossed with a later one; labelled R FIX, and the time between kept within
 *     30 minutes (6-177).
 * Two lines crossing near 90° give the smallest error; under 30° apart they give a poor fix (6-167). With
 * three, each is a check on the others: a pinpoint or a small triangle (the cocked hat) shows the fix can be
 * relied on, and a spread of 60° between them is best (6-168). Lighthouses and fixed structures are
 * preferred to buoys, which may drift off their charted place (6-169): the objects here are the chart's
 * lights and landmarks, not its buoys.
 * The special cases of two bearings of one object (6-190, 6-191): bow and beam (45° on the bow, then
 * abeam), the run between is her distance off abeam; doubling the angle on the bow (the angle at the object
 * is then the first angle, the triangle isosceles), the run between is her distance off at the second.
 *
 * Everything is in the session's frame: metres east and north. The objects are the area chart's lights
 * (lighthouses, beacons and harbour lights: fixed, unlike buoys) and landmarks.
 *
 * Kept free of the DOM so node tests can run it.
 */

import { hms } from './celestial-drill.js';

export const COASTAL_DRILLS = Object.freeze({
  off: 'Off',
  drill: 'Fix her by bearings and radar ranges: the GNSS lost'
});

/** The areas with charted lights and landmarks in sight of her start (not the open sea, nor Dover's or
 *  Zhoushan's starts, 10 miles and more off the nearest). */
export const COASTAL_AREAS = Object.freeze(['istanbul', 'canakkale', 'gibraltar', 'singapore']);

export const COASTAL_GUIDE = Object.freeze({
  /** A fix at least this often (s): the exercise's guide for pilotage waters, every 6 minutes. */
  intervalS: 360,
  /** The angle of cut of a fix's lines at least this (°; 30°–150°): FM 55-501, 6-167. */
  cutMin: 30,
  /** A cocked hat under this (nm, its longest side): the exercise's guide. */
  hatNm: 0.2,
  /** A fix within this of her position (nm): the exercise's guide. */
  fixNm: 0.25,
  /** A line taken this much (s) before the last of a fix is run up to it: a running fix. */
  runMinS: 180,
  /** Lines older than this (s) before the last are not used: a running fix's lines within 30 minutes, FM 55-501, 6-177. */
  spanS: 1800,
  /** The doubled angle, or the four-point bearings, read within this (°). */
  specialDeg: 2,
  /** The objects offered to name a bearing: charted ones within this of it from her DR (°). */
  nameDeg: 15,
  /** Named right: the object she named within this of the bearing taken (°) or the range (nm, and 3% of it). */
  rightDeg: 3, rightNm: 0.2,
  /** What she sees: by day a lighthouse or landmark within this (nm), a small light's structure within
   *  `dayMinorNm`; at night a light within its charted range (or `nightNm` with none), inside the visibility. */
  dayMajorNm: 15, dayMinorNm: 6, nightNm: 5,
  /** The radar's ranges and bearings of charted points within this (nm). */
  radarNm: 16,
  /** Her DR's error at the start (nm): the GNSS lost a few minutes before. */
  drOffMin: 0.2, drOffMax: 0.5,
  /** A light and a landmark this close (m) are one object. */
  mergeM: 150
});

const RAD = Math.PI / 180;
const NM = 1852;
const round2 = (x) => Math.round(x * 100) / 100;
const norm360 = (a) => ((a % 360) + 360) % 360;
/** The angle from `b` to `a`, −180..180 (°). */
const diff = (a, b) => ((a - b) % 360 + 540) % 360 - 180;
/** The true bearing (°) from (e0, n0) to (e1, n1). */
export const bearingTo = (e0, n0, e1, n1) => norm360(Math.atan2(e1 - e0, n1 - n0) / RAD);
const pad3 = (v) => String(Math.round(norm360(v)) % 360).padStart(3, '0');
/** A bearing as 047.5°. */
export const brgText = (b) => `${(Math.round(norm360(b) * 10) / 10 % 360).toFixed(1).padStart(5, '0')}°`;

/**
 * The charted objects to fix her by: the chart's lights and landmarks, a landmark on a light taken as one
 * (the light's character and the landmark's name). Unnamed lights go by their character.
 */
export function coastalObjects(chart, guide = COASTAL_GUIDE) {
  const out = [];
  for (const l of chart?.lights ?? []) {
    if (!Number.isFinite(l.e) || !Number.isFinite(l.n)) continue;
    out.push({ name: l.name || null, kind: l.structure === 'lighthouse' || l.major ? 'lighthouse' : 'light', chart: l.chart ?? '', major: !!l.major, range: Number.isFinite(l.range) ? l.range : null, e: l.e, n: l.n, lit: true });
  }
  for (const m of chart?.landmarks ?? []) {
    if (!Number.isFinite(m.e) || !Number.isFinite(m.n)) continue;
    const on = out.find((o) => Math.hypot(o.e - m.e, o.n - m.n) < guide.mergeM);
    if (on) { on.name ??= m.name || null; if (m.kind === 'lighthouse') on.kind = 'lighthouse'; continue; }
    out.push({ name: m.name || null, kind: m.kind || 'landmark', chart: '', major: true, range: null, e: m.e, n: m.n, lit: false });
  }
  // Names: an unnamed light by its character; one name twice, numbered.
  const seen = new Map();
  out.forEach((o, i) => {
    o.id = i;
    const base = o.name ?? `${o.chart || 'Unlit'} light`;
    const k = (seen.get(base) ?? 0) + 1;
    seen.set(base, k);
    o.label = k > 1 ? `${base} (${k})` : base;
  });
  return out;
}

/** The two points where two lines (a point and a direction each, °) cross; null when near parallel. */
function cross(a, b) {
  const ua = [Math.sin(a.dir * RAD), Math.cos(a.dir * RAD)], ub = [Math.sin(b.dir * RAD), Math.cos(b.dir * RAD)];
  const det = ua[0] * -ub[1] - ua[1] * -ub[0];
  if (Math.abs(det) < 1e-6) return null;
  const de = b.e - a.e, dn = b.n - a.n;
  const t = (de * -ub[1] - dn * -ub[0]) / det;
  return { e: a.e + ua[0] * t, n: a.n + ua[1] * t };
}

/**
 * Lines of position to a fix, by least squares from `start` (m e, n): each `{kind: 'bearing', e, n, value}`
 * (the object's place and its bearing from her, °) or `{kind: 'range', e, n, value}` (nm). Returns the fix,
 * each line as a straight line near it (a point and its direction, °: a range's tangent), the angle of cut
 * (0–90°, the widest pair's) and the cocked hat (nm, the longest side of the triangle the lines leave; null under three
 * lines). Null when the lines do not fix her (under two, or near parallel).
 */
export function solveLines(lines, start) {
  if (lines.length < 2) return null;
  let e = start.e, n = start.n;
  for (let it = 0; it < 30; it++) {
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
    for (const l of lines) {
      const de = e - l.e, dn = n - l.n;
      let r, je, jn;
      if (l.kind === 'bearing') {
        // Her distance off the line through the object on its bearing (square to it).
        const ue = Math.sin(l.value * RAD), un = Math.cos(l.value * RAD);
        r = de * un - dn * ue; je = un; jn = -ue;
      } else {
        const d = Math.hypot(de, dn) || 1;
        r = d - l.value * NM; je = de / d; jn = dn / d;
      }
      a11 += je * je; a12 += je * jn; a22 += jn * jn; b1 += je * r; b2 += jn * r;
    }
    const det = a11 * a22 - a12 * a12;
    if (!(Math.abs(det) > 1e-9)) return null;
    const se = -(a22 * b1 - a12 * b2) / det, sn = -(a11 * b2 - a12 * b1) / det;
    e += se; n += sn;
    if (Math.hypot(se, sn) < 0.01) break;
  }
  // Each line straight near the fix: a bearing's foot from the fix, a range's nearest point and tangent.
  const near = lines.map((l) => {
    if (l.kind === 'bearing') {
      const ue = Math.sin(l.value * RAD), un = Math.cos(l.value * RAD), t = (e - l.e) * ue + (n - l.n) * un;
      return { e: l.e + ue * t, n: l.n + un * t, dir: norm360(l.value) };
    }
    const de = e - l.e, dn = n - l.n, d = Math.hypot(de, dn) || 1, R = l.value * NM;
    return { e: l.e + de / d * R, n: l.n + dn / d * R, dir: norm360(Math.atan2(de, dn) / RAD + 90) };
  });
  // The angle of cut: the widest between any two of its lines (with more than two, the pair that fixes her best).
  const cutOf = (a, b) => { const c = Math.abs(diff(a.dir, b.dir)) % 180; return Math.min(c, 180 - c); };
  let cut = 0;
  for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) cut = Math.max(cut, cutOf(near[i], near[j]));
  if (cut < 5) return null;
  // The cocked hat: the widest apart of the points where its lines cross two by two (pairs cutting under
  // 30°, whose crossing is ill-defined, left out).
  let hat = null;
  if (near.length >= 3) {
    const pts = [];
    for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
      if (cutOf(near[i], near[j]) < 30) continue;
      const p = cross(near[i], near[j]);
      if (p) pts.push(p);
    }
    hat = 0;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) hat = Math.max(hat, Math.hypot(pts[i].e - pts[j].e, pts[i].n - pts[j].n) / NM);
  }
  return { e, n, near, cut, hat };
}

/**
 * The special cases of two bearings of one object on a steady course: the angle on the bow doubled (the run
 * is her distance off at the second bearing), or 45° then 90° (the run is her distance off abeam).
 * `a`, `b`: the angles on the bow (°, 0–180) at the first and second bearing; `runNm` the run between.
 */
export function specialCase(a, b, runNm, guide = COASTAL_GUIDE) {
  const tol = guide.specialDeg;
  if (Math.abs(a - 45) <= tol && Math.abs(b - 90) <= tol) return { kind: 'four-point', a, b, offNm: runNm };
  if (a >= 10 && b < 170 && Math.abs(b - 2 * a) <= tol) return { kind: 'doubling', a, b, offNm: runNm };
  return null;
}

/** The special case in words. */
export const specialWords = (sp) => (sp.kind === 'four-point'
  ? `Bow and beam bearings (45° on the bow, then abeam): she passes ${sp.offNm.toFixed(2)} nm off, the run between`
  : `The angle on the bow doubled (${Math.round(sp.a)}° to ${Math.round(sp.b)}°): ${sp.offNm.toFixed(2)} nm off at the second bearing, the run between`);

/**
 * The drill.
 * @param {{on?: boolean, objects?: object[], night?: boolean, utc0?: number, rng?: () => number,
 *   isLand?: (e: number, n: number) => boolean, guide?: typeof COASTAL_GUIDE}} [o]
 */
export function createCoastal({ on = false, objects = [], night = false, utc0 = 0, rng = Math.random, isLand = null, guide = COASTAL_GUIDE } = {}) {
  const G = guide;
  const drOff = G.drOffMin + rng() * (G.drOffMax - G.drOffMin), drDir = rng() * 360;
  const ok = !!on && objects.length >= 3;
  /** Whether the sight line from (e0, n0) to the object is clear of land (not the last 600 m: its own shore). */
  const clear = (e0, n0, o) => {
    if (!isLand) return true;
    const d = Math.hypot(o.e - e0, o.n - n0), steps = Math.floor((d - 600) / 250);
    for (let i = 1; i <= steps; i++) { const t = i * 250 / d; if (isLand(e0 + (o.e - e0) * t, n0 + (o.n - n0) * t)) return false; }
    return true;
  };
  const byId = (id) => objects.find((x) => x.id === id) ?? null;
  const c = {
    on: ok, night, utc0,
    objects,
    /** The DR's error at the start: how far (nm) and which way (° true) it is from her position. */
    drOff: { nm: round2(drOff), dir: Math.round(drDir), de: drOff * Math.sin(drDir * RAD), dn: drOff * Math.cos(drDir * RAD) },
    /**
     * Bearings and ranges taken: {id, kind: 'bearing'|'range', how: 'visual'|'radar', at, value (° or nm),
     * obj (the object named, or null until named), right (the name right), true {e, n}, dr {e, n}, hdg, use, pair}.
     */
    obs: [],
    /** The fixes she plotted: {at, e, n, offNm, lines, cut, hat, running, special, trueOffNm}. */
    fixes: [],
    /** The ECDIS's plot of the last fix: its lines and the fix (m). */
    chart: null,
    /** The run's clock (s of the day, UTC) at `time`. */
    clock(time) { return hms(c.utc0 + time).slice(0, 5); },
    /**
     * The objects in sight from (e, n): by eye (by day the structures, at night the lights in their ranges,
     * inside `visNm`) or on the radar (`radar`); each with its true bearing (°) and range (nm), nearest first.
     */
    inSight(e, n, { visNm = 10, radar = false } = {}) {
      const out = [];
      for (const o of objects) {
        const d = Math.hypot(o.e - e, o.n - n) / NM;
        const max = radar ? G.radarNm : c.night ? (o.lit ? Math.min(o.range ?? G.nightNm, visNm) : 0) : Math.min(o.major || o.kind !== 'light' ? G.dayMajorNm : G.dayMinorNm, visNm);
        if (d > max || d < 0.05) continue;
        if (!clear(e, n, o)) continue;
        out.push({ obj: o, brg: bearingTo(e, n, o.e, o.n), nm: d });
      }
      return out.sort((a, b) => a.nm - b.nm);
    },
    /**
     * A bearing (°) or a range (nm) taken (`kind`), by eye or on the radar (`how`), at `time`, with her
     * position, her DR and her heading then. Not named yet (see `name`), unless `obj` is given.
     */
    take(kind, how, value, time, truePos, dr, hdg, obj = null, pair = null) {
      if (!c.on || !Number.isFinite(value)) return null;
      // One line waits to be named at a time: an older one not named is dropped.
      if (pair === null) for (const y of c.obs) if (y.obj === null && !y.dropped) c.discard(y);
      const x = {
        id: c.obs.length, kind, how, at: time, value: kind === 'bearing' ? norm360(value) : value, obj: null, right: null,
        true: { e: truePos.e, n: truePos.n }, dr: { e: dr.e, n: dr.n }, hdg: norm360(hdg ?? 0), use: true, pair
      };
      c.obs.push(x);
      if (obj !== null) c.name(x, obj);
      return x;
    },
    /** A bearing and a range of one object at once (the radar's EBL and VRM on it): two lines, named together. */
    takeBoth(brg, nm, how, time, truePos, dr, hdg) {
      const a = c.take('bearing', how, brg, time, truePos, dr, hdg);
      if (!a) return null;
      const b = c.take('range', how, nm, time, truePos, dr, hdg, null, a.id);
      a.pair = b.id;
      return [a, b];
    },
    /**
     * Without the 3D window: the bearing of an object in sight picked by name, as the azimuth ring reads it
     * (to the half degree).
     */
    visual(objId, time, truePos, dr, hdg) {
      const o = byId(objId);
      if (!o) return null;
      const b = Math.round(bearingTo(truePos.e, truePos.n, o.e, o.n) * 2) / 2;
      return c.take('bearing', 'visual', b, time, truePos, dr, hdg, objId);
    },
    /** Names the object she took for `x` (and its pair): checked against what she really had on it. */
    name(x, objId) {
      const o = byId(objId);
      if (!x || !o) return false;
      for (const y of [x, x.pair !== null ? c.obs[x.pair] : null]) {
        if (!y) continue;
        y.obj = o.id;
        if (y.kind === 'bearing') y.right = Math.abs(diff(bearingTo(y.true.e, y.true.n, o.e, o.n), y.value)) <= G.rightDeg;
        else { const d = Math.hypot(o.e - y.true.e, o.n - y.true.n) / NM; y.right = Math.abs(d - y.value) <= G.rightNm + 0.03 * y.value; }
      }
      return true;
    },
    /** The last bearing or range not yet named, or null. */
    get unnamed() { for (let i = c.obs.length - 1; i >= 0; i--) if (c.obs[i].obj === null && !c.obs[i].dropped) return c.obs[i]; return null; },
    /** Drops a bearing or range not yet named (and its pair). */
    discard(x) {
      if (!x || x.obj !== null) return;
      x.use = false; x.dropped = true;
      if (x.pair !== null && c.obs[x.pair]) { c.obs[x.pair].use = false; c.obs[x.pair].dropped = true; }
    },
    /**
     * The charted objects she may have taken for `x`, from her DR: near the bearing (within `nameDeg`, wider
     * for near objects, the DR's error swinging their bearings), or at about the range; nearest the line first,
     * at most ten.
     */
    candidates(x, dr) {
      if (!x) return [];
      const both = x.pair !== null ? c.obs[x.pair] : null;
      const brg = x.kind === 'bearing' ? x : both?.kind === 'bearing' ? both : null, rng = x.kind === 'range' ? x : both?.kind === 'range' ? both : null;
      const out = [];
      for (const o of objects) {
        const d = Math.hypot(o.e - dr.e, o.n - dr.n) / NM;
        if (d > 20) continue;
        let score = 0;
        if (brg) {
          const a = Math.abs(diff(bearingTo(dr.e, dr.n, o.e, o.n), brg.value));
          if (a > G.nameDeg + Math.atan2(0.6, d) / RAD) continue;
          score += a;
        }
        if (rng) { const r = Math.abs(d - rng.value); if (r > Math.max(1, 0.25 * rng.value)) continue; score += r * 10; }
        out.push({ obj: o, score });
      }
      return out.sort((a, b) => a.score - b.score).slice(0, 10).map((s) => s.obj);
    },
    /** A bearing or range in words: "12:04 Anadolu Feneri 047.5° by eye"; a bearing and range together. */
    words(x) {
      const o = x.obj !== null ? byId(x.obj) : null, y = x.pair !== null ? c.obs[x.pair] : null;
      const b = x.kind === 'bearing' ? x : y, r = x.kind === 'range' ? x : y;
      const v = [b ? brgText(b.value) : '', r ? `${r.value.toFixed(2)} nm` : ''].filter(Boolean).join(' ');
      const how = x.how !== 'radar' ? 'by eye' : y ? 'EBL and VRM' : x.kind === 'bearing' ? 'EBL' : 'VRM';
      return `${c.clock(x.at)} ${o ? o.label : 'not named'} ${v} ${how}`;
    },
    /** The lines ticked for the next fix: named, not dropped, within `spanS` of the last. */
    ticked() {
      const use = c.obs.filter((x) => x.use && x.obj !== null && !x.dropped);
      const last = use.reduce((m, x) => Math.max(m, x.at), -Infinity);
      return use.filter((x) => last - x.at <= G.spanS);
    },
    /**
     * The fix from the lines ticked: each run up to the last one's time by her DR's run since it was taken,
     * cut by least squares from her DR then. Returns it, or why not.
     */
    fix() {
      const use = c.ticked();
      if (!use.length) return { why: 'Take bearings or ranges of charted objects first, and name each one.' };
      if (use.length < 2) return { why: 'One line: take another object, or the same one again later for a running fix.' };
      const last = use.reduce((a, b) => (b.at >= a.at ? b : a));
      const lines = use.map((x) => {
        const o = byId(x.obj), re = last.dr.e - x.dr.e, rn = last.dr.n - x.dr.n;
        return { kind: x.kind, value: x.value, e: o.e + re, n: o.n + rn, obj: o, x, moved: last.at - x.at >= G.runMinS };
      });
      const f = solveLines(lines, last.dr);
      if (!f) return { why: 'The lines cut too fine for a fix: take objects farther apart in bearing.' };
      const running = lines.some((l) => l.moved);
      // The special cases: two bearings of one object, the run between them by her DR.
      let special = null;
      for (const a of use) for (const b of use) {
        if (special || a === b || a.kind !== 'bearing' || b.kind !== 'bearing' || a.obj !== b.obj || b.at - a.at < G.runMinS) continue;
        const run = Math.hypot(b.dr.e - a.dr.e, b.dr.n - a.dr.n) / NM;
        const sp = specialCase(Math.abs(diff(a.value, a.hdg)), Math.abs(diff(b.value, b.hdg)), run, G);
        if (sp) {
          const o = byId(a.obj);
          // Either way the run is her distance off at the second bearing (abeam, for the four-point one).
          special = { ...sp, label: o.label, at: b.at, trueOffNm: round2(Math.hypot(o.e - b.true.e, o.n - b.true.n) / NM) };
        }
      }
      const offNm = round2(Math.hypot(f.e - last.true.e, f.n - last.true.n) / NM);
      return {
        at: last.at, e: f.e, n: f.n, dr: { e: last.dr.e, n: last.dr.n }, cut: Math.round(f.cut), hat: f.hat === null ? null : round2(f.hat), running, special, offNm,
        lines: lines.map((l, i) => ({ ...l, near: f.near[i] }))
      };
    },
    /** Plots the fix (from `fix()`): for the debrief and the ECDIS; its lines are not ticked again. */
    plot(f) {
      if (!f || f.why) return false;
      c.fixes.push({ at: f.at, e: f.e, n: f.n, offNm: f.offNm, lines: f.lines.length, cut: f.cut, hat: f.hat, running: f.running, special: f.special });
      for (const l of f.lines) l.x.use = false;
      // Each line on the chart: a bearing 1.5 nm either side of its foot from the fix, a range as an arc.
      const lines = f.lines.map((l) => {
        const label = `${l.obj.label} ${l.kind === 'bearing' ? pad3(l.value) + '°' : `${l.value.toFixed(1)} nm`}${l.moved ? ' (run up)' : ''}`;
        if (l.kind === 'bearing') return { e: l.near.e, n: l.near.n, zn: l.value + 90, half: 1.5 * NM, moved: l.moved, label };
        const R = l.value * NM, a0 = Math.atan2(l.near.e - l.e, l.near.n - l.n), span = Math.min(0.6, NM / R), pts = [];
        for (let k = 0; k <= 16; k++) { const a = a0 - span + 2 * span * k / 16; pts.push([l.e + Math.sin(a) * R, l.n + Math.cos(a) * R]); }
        return { e: l.near.e, n: l.near.n, pts, moved: l.moved, label };
      });
      c.chart = { fix: { e: f.e, n: f.n, label: `${f.running ? 'R FIX' : 'FIX'} ${c.clock(f.at)}` }, lines };
      return true;
    }
  };
  return c;
}

/** The briefing's task for the drill. */
export function coastalTask(c) {
  if (!c?.on) return '';
  return `The GNSS is lost: the ECDIS is on dead reckoning. Fix her at least every ${COASTAL_GUIDE.intervalS / 60} minutes by visual bearings (T: the window's centre) and radar bearings and ranges (EBL, VRM) of charted lights and landmarks. Name each object you took; cross two or three lines at a good cut (${COASTAL_GUIDE.cutMin}°–${180 - COASTAL_GUIDE.cutMin}°), run one object's bearing up for a running fix, and plot each fix on the ECDIS (Coastal navigation panel).`;
}

/** The debrief's rows: `time` the run's time now, `over` when it has ended. */
export function coastalRows(c, { over = false, time = 0 } = {}) {
  if (!c?.on) return [];
  const G = COASTAL_GUIDE;
  const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const F = c.fixes;
  // The gaps: from the GNSS lost to the first fix, between fixes, and from the last to now.
  let gap = 0, gapAt = null, prev = 0;
  for (const f of F) { if (f.at - prev > gap) { gap = f.at - prev; gapAt = prev; } prev = f.at; }
  const open = time - prev;
  const lateNow = open > G.intervalS;
  if (open > gap && (over || lateNow)) { gap = open; gapAt = prev; }
  const named = c.obs.filter((x) => x.obj !== null && !x.dropped);
  const wrong = named.filter((x) => !x.right);
  const three = F.filter((f) => f.lines >= 3 && f.hat !== null);
  const run = F.find((f) => f.running) ?? null;
  const sp = F.find((f) => f.special)?.special ?? null;
  const label = (x) => c.objects.find((o) => o.id === x.obj)?.label ?? '?';
  return [
    {
      id: 'coastal-interval', label: `Fixed at least every ${G.intervalS / 60} minutes (the GNSS lost)`,
      pass: gap > G.intervalS ? false : F.length && (over || time - prev <= G.intervalS) ? true : over ? false : null,
      value: `${F.length} fix${F.length === 1 ? '' : 'es'}; the longest without one ${mmss(Math.max(gap, F.length ? 0 : time))}`, at: gapAt
    },
    {
      id: 'coastal-cut', label: `Lines cut between ${G.cutMin}° and ${180 - G.cutMin}°`,
      pass: F.length ? F.every((f) => f.cut >= G.cutMin) : over ? false : null,
      value: F.length ? F.map((f) => `${c.clock(f.at)} ${f.cut}°`).join(', ') : 'No fix plotted', at: F.find((f) => f.cut < G.cutMin)?.at ?? F[0]?.at ?? null
    },
    {
      id: 'coastal-hat', label: `A fix by three lines, its cocked hat under ${G.hatNm} nm`,
      pass: three.length ? three.some((f) => f.hat < G.hatNm) : over ? false : null,
      value: three.length ? three.map((f) => `${c.clock(f.at)} ${f.hat.toFixed(2)} nm`).join(', ') : 'No fix by three lines', at: three[0]?.at ?? null
    },
    {
      id: 'coastal-fix', label: `Each fix within ${G.fixNm} nm of her position`,
      pass: F.length ? F.every((f) => f.offNm <= G.fixNm) : over ? false : null,
      value: F.length ? F.map((f) => `${c.clock(f.at)} ${f.offNm.toFixed(2)} nm off`).join(', ') : 'No fix plotted', at: F.find((f) => f.offNm > G.fixNm)?.at ?? F[0]?.at ?? null
    },
    {
      id: 'coastal-objects', label: 'Each object named right',
      pass: named.length ? !wrong.length : over ? false : null,
      value: named.length ? `${named.length - wrong.length} of ${named.length} right${wrong.length ? `; ${wrong.map((x) => `${c.clock(x.at)} ${x.kind === 'bearing' ? brgText(x.value) : `${x.value.toFixed(2)} nm`} was not ${label(x)}`).join(', ')}` : ''}` : 'None named', at: wrong[0]?.at ?? named[0]?.at ?? null
    },
    {
      id: 'coastal-running', label: 'A running fix: one object\'s bearing twice, the first line run up by her DR',
      pass: run ? true : over ? false : null,
      value: run ? `${c.clock(run.at)}, ${run.offNm.toFixed(2)} nm off${sp ? `. ${specialWords(sp)}; ${sp.trueOffNm.toFixed(2)} nm in truth` : ''}` : 'None plotted', at: run?.at ?? null
    }
  ];
}
