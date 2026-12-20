/* ==========================================================================
   Bridge 3D — Suez Canal: the convoys and the transits
   --------------------------------------------------------------------------
   The canal's area (js/areas/areas.js, STRAITS.suez) is built from its
   chart; this module gives it its traffic and its transits. The canal runs
   a southbound and a northbound convoy, each in line ahead at one speed and
   spacing; the two pass only where the canal has two channels (the
   bypasses, the 2015 new channel, the lakes). Her ship takes her place in a
   convoy between two traffic ships, and her transit is one stretch of the
   canal worth driving: each a session copy of the area, as js/areas/izmit.js
   makes the Gulf of Izmit's passages.

   Sources (each figure below names its own):
   - Suez Canal Authority, Rules of Navigation (Art. 6 pilotage, Art. 20
     mooring boats, Art. 28 searchlights, Art. 52 the canal's limits,
     Art. 54 transit speed, Art. 79 the canal's sections).
   - Wikipedia, "Suez Canal Bridge": 70 m clearance under the span.
   - Wikipedia, "2021 Suez Canal obstruction": 23 March 2021, a sandstorm,
     winds over 40 kn, aground at the 151 km mark from Port Said, about
     10 km from Suez.
   Anything else is the exercise's own and labelled so.
   ========================================================================== */

import { KN, entity, makeShipSpec, setAt } from '../colreg/sim-core.js';
import { canalAt, indexCanal } from '../canal.js';
import { ROUTE_GUIDE } from '../route.js';
import { TARGET_GUIDE } from '../targets.js';

const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const between = (rng, a, b) => a + (b - a) * rng();
/** km/h in m/s. */
export const KMH = 1000 / 3600;

/**
 * The canal's own figures, from the Suez Canal Authority's Rules of Navigation.
 * Art. 54 (1): 14 km/h for LPG and LNG carriers, and for loaded oil tankers and bulk carriers with a
 * draught over 44 ft (not container ships); (2) 16 km/h for the rest. Art. 52: the greatest air
 * draught 68 m above the highest high water level. Art. 28: a searchlight on the bow in her axis,
 * a single beam reaching at least 1800 m ahead. Art. 6: pilotage is compulsory. Art. 20: mooring
 * boats, each manned by three men.
 */
export const CANAL_RULES = Object.freeze({ speedKmh: 16, slowKmh: 14, deepFt: 44, airDraughtM: 68, searchlightM: 1800 });

/**
 * The exercise's own guide for the convoy (not from the Rules: they give no general spacing).
 * spacingM: between ships in a convoy; minM–maxM: her distance to the ship ahead; axisM: the most
 * she may be off the canal's axis; speedTolKmh: her one-minute mean over the limit before it counts;
 * twoWayM: where the convoys' channels lie this far apart they may pass.
 */
export const CONVOY_GUIDE = Object.freeze({ spacingM: 2000, minM: 1500, maxM: 2800, axisM: 50, speedTolKmh: 0.5, twoWayM: 250, meetMarginM: 400, windowM: 14000 });

/** The canal's route guide: legs kept close to the axis of a channel a few hundred metres wide. */
export const CANAL_ROUTE_GUIDE = Object.freeze({ ...ROUTE_GUIDE, xtdM: 60, xtdSteps: [60, 40, 30, 20], simplifyM: 12, extM: 200 });

/** The transits offered in the set-up (solo only: a shared exercise takes the first). */
export const SUEZ_PASSAGES = Object.freeze({
  southbound: 'Southbound: from the Port Said anchorage into the canal in the southbound convoy',
  bridge: 'Bridge: southbound under the El Qantara bridge to meet the northbound convoy in the Ballah bypass',
  newchannel: 'New channel: northbound through the 2015 channel past the southbound convoy',
  bitterlake: 'Great Bitter Lake: wait for the northbound convoy, then south to Suez',
  dust: 'Dust: northbound from Suez through the southern single channel in a gusting wind and dust',
  free: 'Free: a free start in the Great Bitter Lake, no passage plan'
});

/** The transit of a session's set-up: the first unless she sails alone and chose another. */
export const suezPassageId = (id, net) => (!net && Object.hasOwn(SUEZ_PASSAGES, id) ? id : 'southbound');

/**
 * Each transit: her convoy's direction ('south' runs Port Said to Suez), her start (lat, lon) and
 * where it ends, the time her convoy waits before it gets under way (s), and the other convoy:
 * `auto` ships placed to pass hers only in two-channel water, or ships lying `waiting` in the lake.
 * The southbound transit starts in the anchorage: she joins the channel as her place comes by.
 */
const VOYAGES = {
  // From the east side of the Port Said North Anchorage (charted; 23 m), across to the east approach channel.
  southbound: { dir: 'south', from: [31.4525, 32.333], to: [31.222, 32.343], join: 0.7, other: null },
  bridge: { dir: 'south', from: [30.92, 32.3155], to: [30.68, 32.338], other: { auto: 6 } },
  newchannel: { dir: 'north', from: [30.445, 32.358], to: [30.72, 32.343], other: { auto: 6 } },
  bitterlake: { dir: 'south', from: [30.339, 32.388], to: [29.952, 32.568], wait: 900, other: { auto: 5 } },
  dust: { dir: 'north', from: [29.905, 32.548], to: [30.262, 32.50], other: { waiting: [[30.339, 32.388], [30.325, 32.400], [30.31, 32.414]] }, dust: true },
  free: { dir: 'south', from: [30.339, 32.388], wait: 900, other: { auto: 5 }, free: { at: [30.345, 32.375], heading: 150 } }
};

/** The dust transit's weather: a strong wind gusting over 40 kn (as on 23 March 2021) and dust. Exercise's own. */
export const DUST_WEATHER = Object.freeze({ sea: 'rough', visibility: 'haze', windFrom: 250, gustKn: 15, gustPeriodS: 40 });

/**
 * The exercise's own notes on what the chart does not carry, for the briefing. Labelled as the
 * exercise's where they are not the Rules'.
 */
/**
 * The target alarm's guide inside the canal, an exercise figure (not from the Rules): CPA 0.05 NM (some
 * 90 m) within 3 min. In the canal the other convoy in its own channel (250 m and more off) and the
 * ferries held at their landings pass well inside the open sea's 0.5 NM within 12 min by design, and
 * would keep that alarm on through most of a transit; this one is left for a ship really closing on her
 * (the ship ahead overtaken, a ferry crossing ahead). Her UKC guide is the exercise's own.
 */
export const CANAL_TARGET_GUIDE = Object.freeze({ ...TARGET_GUIDE, cpaNm: 0.05, tcpaMin: 3 });

export const SUEZ_NOTES = Object.freeze([
  'Exercise note (not charted): the convoys keep 2,000 m between ships, the exercise\'s own figure; the Rules give no general spacing. Keep 1,500 to 2,800 m behind the ship ahead.',
  'Exercise note (not charted): the convoys pass each other only where the canal has two channels (the Ballah bypass, the 2015 channel and the lakes). In a single channel the other convoy waits for yours to clear it.',
  'Pilotage is compulsory in the canal (Rules of Navigation, Art. 6); she carries mooring boats, each manned by three men (Art. 20). In this exercise the pilot\'s advice is yours to give.',
  `Exercise note (not charted): in the canal and its lakes the target alarm's guide is CPA ${CANAL_TARGET_GUIDE.cpaNm} NM within ${CANAL_TARGET_GUIDE.tcpaMin} min, as the other convoy in its own channel and the ferries held at their landings pass well inside ${TARGET_GUIDE.cpaNm} NM; at sea off either end it is ${TARGET_GUIDE.cpaNm} NM within ${TARGET_GUIDE.tcpaMin} min again.`
]);

/** Her speed limit in the canal (km/h), Art. 54: by her type, and for a tanker or bulk carrier her draught (m). */
export function canalSpeedKmh(spec, draughtM) {
  if (spec.type === 'lng') return CANAL_RULES.slowKmh;
  if ((spec.type === 'tanker' || spec.type === 'bulk') && draughtM > CANAL_RULES.deepFt * 0.3048) return CANAL_RULES.slowKmh;
  return CANAL_RULES.speedKmh;
}

/** The El Qantara bridge: the fixed bridge the chart gives a clearance. */
export const canalBridge = (area) => (area.chart?.bridges ?? []).find((b) => b.clearance && !b.opening) ?? null;

/**
 * Her air draught against the El Qantara bridge, for the briefing: a warning where she cannot pass
 * under it, or is over the Rules' limit (Art. 52, 68 m), on a transit that passes it; else null.
 */
export function suezBridgeTask(area, air, id) {
  const b = canalBridge(area);
  if (!b || !passesBridge(area, id)) return null;
  if (air >= b.clearance) return `Her air draught is ${air.toFixed(1)} m: the chart gives ${b.clearance} m under the El Qantara bridge. She cannot pass under it: hold short of the bridge. Choose another ship or loading to make the transit.`;
  if (air > CANAL_RULES.airDraughtM) return `Her air draught is ${air.toFixed(1)} m: over the ${CANAL_RULES.airDraughtM} m the Rules of Navigation allow (Art. 52), though under the ${b.clearance} m the chart gives at the El Qantara bridge.`;
  return `The El Qantara bridge: ${b.clearance} m under the span on the chart, the Rules' limit ${CANAL_RULES.airDraughtM} m (Art. 52). Her air draught is ${air.toFixed(1)} m: ${(b.clearance - air).toFixed(1)} m to spare under the span.`;
}

/** Whether a transit's plan passes under the El Qantara bridge. */
function passesBridge(area, id) {
  const v = VOYAGES[id];
  const b = canalBridge(area);
  if (!v || v.free || !b) return false;
  const bl = area.projection.toLatLon(b.line[0], b.line[1])[0];
  const lo = Math.min(v.from[0], v.to[0]), hi = Math.max(v.from[0], v.to[0]);
  return bl > lo && bl < hi;
}

/* ── The convoys' routes ─────────────────────────────────────────────── */

/** A route: flat [e, n, …] points, their distance along it (m), its length. */
function makePath(flat) {
  const n = flat.length / 2;
  const cum = new Float64Array(n);
  for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + Math.hypot(flat[2 * k] - flat[2 * k - 2], flat[2 * k + 1] - flat[2 * k - 1]);
  return { flat, n, cum, L: cum[n - 1] };
}

/** The point `s` m along a path: `out` filled with e, n, heading (deg) and the index of its segment. */
function pathAt(p, s, out = {}) {
  const d = clamp(s, 0, p.L);
  let lo = 0, hi = p.n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.cum[m] <= d) lo = m; else hi = m; }
  const ae = p.flat[2 * lo], an = p.flat[2 * lo + 1], be = p.flat[2 * hi], bn = p.flat[2 * hi + 1];
  const L = p.cum[hi] - p.cum[lo] || 1, t = (d - p.cum[lo]) / L;
  out.e = ae + (be - ae) * t; out.n = an + (bn - an) * t; out.k = lo;
  out.heading = ((Math.atan2(be - ae, bn - an) / RAD) + 360) % 360;
  return out;
}

/**
 * Where (e, n) lies against a path: `s` along it and `d` off it, at the nearest segment. With `hint`
 * (a segment index) only the segments within `span` of it are searched. `out` is filled and returned.
 */
function pathLocate(p, e, n, out = {}, hint = -1, span = 60) {
  const k0 = hint < 0 ? 0 : Math.max(0, hint - span), k1 = hint < 0 ? p.n - 1 : Math.min(p.n - 1, hint + span);
  let best = Infinity, bs = 0, bk = 0;
  for (let k = k0 + 1; k <= k1; k++) {
    const ae = p.flat[2 * k - 2], an = p.flat[2 * k - 1], ex = p.flat[2 * k] - ae, en = p.flat[2 * k + 1] - an;
    const L2 = ex * ex + en * en || 1;
    const t = clamp(((e - ae) * ex + (n - an) * en) / L2, 0, 1);
    const d = Math.hypot(e - ae - ex * t, n - an - en * t);
    if (d < best) { best = d; bs = p.cum[k - 1] + t * Math.sqrt(L2); bk = k - 1; }
  }
  out.s = bs; out.d = best; out.k = bk;
  return out;
}

/**
 * The canal's two convoy routes from the chart (`canal.routes`, every 200 m: the build's), each point
 * flagged where the other route lies at least CONVOY_GUIDE.twoWayM away (two channels: the convoys may
 * pass) and given its distance along the area's axis (to tell when two ships are abeam). Made once
 * per chart.
 */
const CACHE = new WeakMap();
export function canalRoutes(chart, axis) {
  if (CACHE.has(chart)) return CACHE.get(chart);
  const south = makePath(chart.canal.routes.south), north = makePath(chart.canal.routes.north);
  const index = indexCanal(chart.canal);
  // Two-channel water: the other route at least 250 m off, or the Great and Little Bitter Lakes'
  // channels, open water where the two convoys' channels run a few hundred metres apart.
  const flag = (p, q) => {
    const out = new Uint8Array(p.n), at = {}, ca = {};
    for (let k = 0; k < p.n; k++) {
      const e = p.flat[2 * k], n = p.flat[2 * k + 1];
      canalAt(index, e, n, ca);
      const lake = ca.depth > 0 && /^Bitter Lake/.test(index.reaches[ca.reach]?.name ?? '');
      out[k] = lake || pathLocate(q, e, n, at).d >= CONVOY_GUIDE.twoWayM ? 1 : 0;
    }
    return out;
  };
  const along = (p) => {
    const out = new Float64Array(p.n);
    for (let k = 0; k < p.n; k++) out[k] = axis.locate(p.flat[2 * k], p.flat[2 * k + 1]).dist;
    return out;
  };
  south.two = flag(south, north); north.two = flag(north, south);
  south.A = along(south); north.A = along(north);
  // The single stretches of each, [from, to] m along it: where the convoys may not pass.
  for (const p of [south, north]) {
    p.single = [];
    for (let k = 0; k < p.n; k++) {
      if (p.two[k]) continue;
      const last = p.single[p.single.length - 1];
      if (last && last[1] >= p.cum[k] - 250) last[1] = p.cum[k];
      else p.single.push([p.cum[k], p.cum[k]]);
    }
  }
  const routes = { south, north, index };
  CACHE.set(chart, routes);
  return routes;
}

/** Whether a path is two-channel water for `margin` m either side of `s`. */
function twoWayAt(p, s, margin = CONVOY_GUIDE.meetMarginM) {
  if (s < 0 || s > p.L) return true;   // off the canal's ends: open water
  const at = {};
  for (let x = s - margin; x <= s + margin; x += 100) {
    pathAt(p, x, at);
    if (!p.two[at.k] || !p.two[Math.min(p.n - 1, at.k + 1)]) return false;
  }
  return true;
}

/** Distance along the axis of the point `s` m along a path. */
function axisAt(p, s) {
  const d = clamp(s, 0, p.L);
  let lo = 0, hi = p.n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.cum[m] <= d) lo = m; else hi = m; }
  const t = (d - p.cum[lo]) / (p.cum[hi] - p.cum[lo] || 1);
  return p.A[lo] + (p.A[hi] - p.A[lo]) * t;
}

/* ── The convoys' timetable ──────────────────────────────────────────── */

/** Where a convoy's ship is at time t (m along its path): her place at t = 0, on at the convoy's speed once it moves. */
export const slotAt = (stream, slot, t) => slot.s0 + stream.v * Math.max(0, t - stream.wait);

/**
 * Every meeting between a ship of one convoy and a ship of the other within `horizon` s, from the
 * timetable: when the two are abeam (the same distance along the axis), where each is, and whether
 * both are in two-channel water there. Ships not yet on the chart or past its end do not meet.
 */
export function timetableMeetings(streams, horizon) {
  const out = [];
  const south = streams.filter((x) => x.dir === 'south'), north = streams.filter((x) => x.dir === 'north');
  for (const X of south) for (const Y of north) {
    for (const a of X.slots) for (const b of Y.slots) {
      const f = (t) => axisAt(X.path, slotAt(X, a, t)) - axisAt(Y.path, slotAt(Y, b, t));
      if (f(0) <= 0 || f(horizon) > 0) continue;
      let lo = 0, hi = horizon;
      for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; }
      const sa = slotAt(X, a, hi), sb = slotAt(Y, b, hi);
      if (sa < 0 || sa > X.path.L || sb < 0 || sb > Y.path.L) continue;
      out.push({ t: hi, south: { stream: X.key, slot: a.i, s: sa }, north: { stream: Y.key, slot: b.i, s: sb }, twoWay: twoWayAt(X.path, sa) && twoWayAt(Y.path, sb) });
    }
  }
  return out.sort((p, q) => p.t - q.t);
}

/**
 * The transit's timetable: her convoy (her place `i` 0, three ships ahead, three astern) and the other.
 * The other convoy's head is put where every meeting falls in two-channel water, the first with her
 * at least five minutes on: searched outward from 3 km off along its route.
 */
export function makeTimetable(routes, voyage, herS, speedMs, otherSpeedMs, horizon) {
  const { spacingM } = CONVOY_GUIDE;
  const mineP = routes[voyage.dir], otherDir = voyage.dir === 'south' ? 'north' : 'south', otherP = routes[otherDir];
  const mine = { key: `convoy-${voyage.dir}`, dir: voyage.dir, path: mineP, v: speedMs, wait: voyage.wait ?? 0, mine: true, slots: [] };
  for (let i = -3; i <= 3; i++) mine.slots.push({ i, s0: herS - i * spacingM, her: i === 0 });
  const streams = [mine];
  const o = voyage.other;
  if (o?.waiting) {
    const at = {};
    const slots = o.waiting.map((ll, j) => ({ i: j, s0: pathLocate(otherP, ...routes.toEN(ll), at).s }));
    streams.push({ key: `convoy-${otherDir}`, dir: otherDir, path: otherP, v: otherSpeedMs, wait: Infinity, slots });
  } else if (o?.auto) {
    const at = {};
    const herOther = pathLocate(otherP, ...pathXY(mineP, herS), at).s;
    const other = { key: `convoy-${otherDir}`, dir: otherDir, path: otherP, v: otherSpeedMs, wait: 0, slots: [] };
    streams.push(other);
    for (let lead = 3000; lead < otherP.L; lead += 250) {
      const head = herOther - lead;
      if (head < 0) break;
      other.slots = Array.from({ length: o.auto }, (_, j) => ({ i: j, s0: head - j * spacingM }));
      const meets = timetableMeetings(streams, horizon);
      const first = meets.find((m) => m[voyage.dir].slot === 0 && m[voyage.dir].stream === mine.key);
      if (meets.every((m) => m.twoWay) && (!first || first.t >= 300)) return streams;
    }
    other.slots = [];
  }
  return streams;
}

/** The point `s` m along a path as [e, n]. */
function pathXY(p, s) {
  const at = pathAt(p, s);
  return [at.e, at.n];
}

/* ── The scenario ─────────────────────────────────────────────────────── */

/** The ships of the convoys: container ships, tankers, bulk carriers, car carriers and the odd LNG carrier. */
const CONVOY_MIX = [['container', 4], ['tanker', 3], ['bulk', 3], ['vehicle', 2], ['lng', 1]];
const pick = (rng, list) => {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let r = rng() * total;
  for (const [k, w] of list) { if ((r -= w) < 0) return k; }
  return list[list.length - 1][0];
};

/**
 * The canal's scenario for transit `id`: `base` is the area's (js/areas/areas.js), `ctx` its chart,
 * projection, seabed sampler and the look-alike ships.
 */
export function suezScenario(base, ctx, id = 'southbound') {
  const { chart, P, sample, lookalikes } = ctx;
  const routes = canalRoutes(chart, base.axis);
  routes.toEN ??= (ll) => P.toEN(...ll);
  const voyage = VOYAGES[id] ?? VOYAGES.southbound;
  const path = routes[voyage.dir];
  const at = {};
  const sFrom = pathLocate(path, ...P.toEN(...voyage.from), at).s;
  const sTo = voyage.to ? pathLocate(path, ...P.toEN(...voyage.to), at).s : path.L;
  // The anchorage start: she joins the channel `join` × her distance off it further along (about 55°).
  const start = P.toEN(...voyage.from);
  const offRoute = pathLocate(path, ...start, at).d;
  const sJoin = voyage.join ? sFrom + offRoute * voyage.join : sFrom;
  const joinLeg = voyage.join ? Math.hypot(...pathXY(path, sJoin).map((v, k) => v - start[k])) : 0;

  /** Her convoy's speed (m/s): her own limit (Art. 54); the other convoy at the Rules' 16 km/h. */
  const convoySpeed = (spec, draughtM) => canalSpeedKmh(spec, draughtM) * KMH;
  const otherSpeed = CANAL_RULES.speedKmh * KMH;
  // Her place at the start: where her slot is when she has run her join leg at the convoy's speed.
  const herS0 = sJoin - joinLeg;
  const horizon = (sTo - sFrom) / (CANAL_RULES.slowKmh * KMH) + (voyage.wait ?? 0) + 3600;
  const timetables = new Map();
  /** The timetable for her convoy's speed (one per speed, made once). */
  const timetableFor = (v) => {
    const key = Math.round(v * 1000);
    if (!timetables.has(key)) timetables.set(key, makeTimetable(routes, voyage, herS0, v, otherSpeed, horizon));
    return timetables.get(key);
  };

  // The plan: from her start (the anchorage start: to the join) along the route to past the end.
  const track = [];
  if (voyage.join) track.push(...start.map(Math.round));
  for (let s = sJoin; s <= Math.min(path.L, sTo + 3000); s += 200) track.push(...pathXY(path, s).map(Math.round));
  const plannedTrack = voyage.free ? null : track;
  const herAt = {};
  const along = (e, n) => pathLocate(path, e, n, herAt).s;

  // The OSM ferry crossings the area found water for (areas.js), each run by one ferry when she is near;
  // the anchorages, one ship in each near her. Each session's own (keyed by its traffic's list of
  // ships, as an area is shared between sessions), with its convoys' timetable for her ship.
  const STATE = new WeakMap();
  const copyOf = (tt) => tt.map((x) => ({ ...x, slots: x.slots.map((sl) => ({ ...sl })) }));
  function stateOf(c, spec) {
    let st = STATE.get(c.ships);
    if (!st) {
      st = {
        timetable: copyOf(timetableFor(convoySpeed(spec, spec.T))),
        ferries: (base.ferryRoutes ?? []).map((r) => ({ route: r, done: false })),
        ferryShips: [],
        anchorRings: (chart.anchorages ?? []).filter((a) => a.ring?.length >= 6).map((a) => ({ ring: a.ring, done: false }))
      };
      STATE.set(c.ships, st);
    }
    return st;
  }
  /** The traffic's clock (s), as the session hands it over (`convoyState(ships).clock`); 0 until it does. */
  const now = (c) => STATE.get(c.ships)?.clock?.() ?? 0;

  /** One convoy ship of `stream` at its slot, `s` m along its path. */
  function spawnSlot(c, add, stream, slot, s) {
    const { rng } = c;
    const kind = pick(rng, CONVOY_MIX);
    const like = lookalikes[kind];
    const spec = like ? { ...makeShipSpec(like.model, rng, { L: between(rng, ...like.L) }), label: like.label, aisType: 'Cargo' }
      : makeShipSpec(kind, rng, { L: between(rng, 200, 330) });
    const p = stream.path, k0 = pathAt(p, s, at).k;
    const route = [[at.e, at.n]];
    for (let k = k0 + 1; k < p.n; k++) route.push([p.flat[2 * k], p.flat[2 * k + 1]]);
    if (route.length < 2) return null;
    const x = add(entity(like?.model ?? kind, rng, { spec, speedKn: stream.v / KN, status: 'underway', route, mode: 'route', loop: 'once', routeKey: stream.key }));
    setAt(x, 0);
    // The convoy's ships keep their places: course along the canal, speed set by the convoy (below).
    x.holdsCourse = true;
    x.convoy = stream.key;
    x.convoySlot = slot.i;
    x.pathHint = k0;
    if (stream.wait > now(c)) { x.waitUntil = stream.wait; x.speed = 0; x.cruiseSpeed = x.targetSpeed = stream.v; }
    slot.id = x.id;
    return x;
  }

  /** Puts in the convoys' ships due near her: on their timetable, inside the window, coming towards her or abeam. */
  function spawnDue(c, own, add, ships, timetable) {
    const t = now(c);
    for (const stream of timetable) {
      for (const slot of stream.slots) {
        if (slot.her || slot.done) continue;
        if (slot.id) {
          if (!ships.some((x) => x.id === slot.id && x.alive)) slot.done = true;
          continue;
        }
        const s = slotAt(stream, slot, t);
        if (s > stream.path.L) { slot.done = true; continue; }
        if (s < 0) continue;
        pathAt(stream.path, s, at);
        const d = Math.hypot(at.e - own.e, at.n - own.n);
        if (d > CONVOY_GUIDE.windowM) {
          // Out of the window and running away from her: it is not seen.
          const ahead = Math.sin(at.heading * RAD) * (at.e - own.e) + Math.cos(at.heading * RAD) * (at.n - own.n);
          if (ahead > 0 && stream.wait <= t) slot.done = true;
          continue;
        }
        if (t > 0 && d < 5000) continue;   // never put in where she would see it appear
        spawnSlot(c, add, stream, slot, s);
      }
    }
  }

  /** A ship at anchor in a ring near her, with water under her keel. */
  function anchorIn(c, add, a) {
    const { rng } = c;
    const xs = a.ring.filter((_, k) => k % 2 === 0), ys = a.ring.filter((_, k) => k % 2 === 1);
    for (let t = 0; t < 20; t++) {
      const e = between(rng, Math.min(...xs), Math.max(...xs)), n = between(rng, Math.min(...ys), Math.max(...ys));
      if (!inRing(a.ring, e, n)) continue;
      const depth = -sample(e, n);
      const kind = pick(rng, [['tanker', 3], ['bulk', 3], ['container', 2], ['coaster', 2]]);
      const spec = makeShipSpec(kind, rng);
      if (depth < spec.T + 3 || c.ships.some((x) => Math.hypot(x.e - e, x.n - n) < 500)) continue;
      return add(entity(kind, rng, { spec, status: 'anchored', mode: 'anchored', speedKn: 0, e, n, heading: between(rng, 0, 360) }));
    }
    return null;
  }

  /** The ferries and the ships at anchor near her: each crossing one ferry, each anchorage one ship. */
  function nearby(c, own, add, first, st) {
    const { ferries, anchorRings } = st;
    const { rng } = c;
    const near = (pts, r) => pts.some(([e, n]) => Math.hypot(e - own.e, n - own.n) < r);
    for (const f of ferries) {
      if (f.done || !near(f.route, first ? 12000 : 10000) || (!first && near(f.route, 4000))) continue;
      f.done = true;
      const r = rng() < 0.5 ? f.route : [...f.route].reverse();
      // Her route runs on 40 m past each landing: a ferry turns 70 m short of her waypoint (sim-core's
      // `follow`) and runs on some 30 m as she stops, so she lies at the landing, not out in the channel.
      const route = r.map((p) => [...p]);
      route[0] = beyond(r[0], r[1], FERRY_OVERRUN_M);
      route[route.length - 1] = beyond(r[r.length - 1], r[r.length - 2], FERRY_OVERRUN_M);
      const x = add(entity('ferry', rng, { L: between(rng, 30, 60), status: 'underway', route, mode: 'route', loop: 'pingpong', dwell: 120, speedKn: between(rng, 5, 8), yields: true }));
      x.ferry = true;
      x.crossing = f.route;
      st.ferryShips.push(x);
      setAt(x, 0);
      x.e = r[0][0];
      x.n = r[0][1];
      x.speed = 0;
      x.waitUntil = now(c) + rng() * 120;
    }
    const want = c.density === 'light' ? 3 : c.density === 'heavy' ? 9 : 6;
    let made = c.ships.filter((x) => x.mode === 'anchored').length;
    for (const a of anchorRings) {
      if (made >= want) break;
      if (a.done) continue;
      const pts = [];
      for (let k = 0; k < a.ring.length; k += 2) pts.push([a.ring[k], a.ring[k + 1]]);
      if (!near(pts, 12000) || (!first && near(pts, 4000))) continue;
      a.done = true;
      if (anchorIn(c, add, a)) made++;
    }
  }

  /**
   * A ferry at her landing waits there while a ship of either convoy, or her, is within 1500 m of the
   * crossing (the exercise's guide: she is across in about a minute, a convoy ship covers 1500 m in
   * five), so it never starts across ahead of a ship in the channel.
   */
  function holdFerries(c, own, ships, st) {
    const t = now(c);
    for (const x of st.ferryShips) {
      if (!x.alive) continue;
      const r = x.crossing, a = r[0], b = r[r.length - 1];
      const atLanding = x.speed < 0.5 && Math.min(Math.hypot(x.e - a[0], x.n - a[1]), Math.hypot(x.e - b[0], x.n - b[1])) < 60;
      if (!atLanding) continue;
      const me = (a[0] + b[0]) / 2, mn = (a[1] + b[1]) / 2;
      let busy = Math.hypot(own.e - me, own.n - mn) < 1500;
      for (const y of ships) if (!busy && y.convoy && y.alive && Math.hypot(y.e - me, y.n - mn) < 1500) busy = true;
      if (busy) { x.waitUntil = Math.max(x.waitUntil ?? 0, t + 12); x.speed = 0; }
    }
  }

  /**
   * The convoys' speeds, a few times a minute: each ship at its convoy's speed, easing down to stop
   * 1,550 m short of the ship ahead on its route (her too, when she is on it), and a ship of the other
   * convoy held short of a single channel while hers is in it or coming through it.
   */
  function steer(c, own, ships, timetable) {
    const others = (key) => ships.filter((x) => x.alive && x.convoy && x.convoy !== key);
    for (const stream of timetable) {
      const p = stream.path;
      const members = ships.filter((x) => x.alive && x.convoy === stream.key);
      const where = new Map();
      for (const x of members) {
        pathLocate(p, x.e, x.n, at, x.pathHint ?? -1);
        x.pathHint = at.k;
        where.set(x, at.s);
      }
      const hers = pathLocate(p, own.e, own.n, {}, -1);
      const herOn = hers.d < 150;
      // The other direction's ships on this path (shared water), as distances along it.
      const opposite = [];
      for (const x of others(stream.key)) {
        const l = pathLocate(p, x.e, x.n, {}, -1);
        if (l.d < 150) opposite.push(l.s);
      }
      if (stream.dir !== voyage.dir && herOn) opposite.push(hers.s);
      for (const x of members) {
        if (x.waitUntil > now(c)) continue;
        const s = where.get(x);
        let gap = Infinity;
        for (const y of members) { const g = where.get(y) - s; if (g > 1 && g < gap) gap = g; }
        if (herOn && stream.dir === voyage.dir && hers.s > s && hers.s - s < gap) gap = hers.s - s;
        // Full speed from 1,950 m behind the ship ahead, stopped at 1,550 m: a held convoy closes up no
        // nearer than the guide's 1,500 m.
        let v = stream.v * clamp((gap - 1550) / 400, 0, 1);
        // Short of a single channel: the other convoy waits while hers is in it or coming through it;
        // hers waits only for one of the other already in it.
        for (const [a, b] of p.single) {
          if (a - s <= 0 || a - s > 1500) continue;
          const blocked = stream.mine ? opposite.some((o) => o > a && o < b) : opposite.some((o) => o > a - 300 && o < b + 3000);
          if (blocked) v = 0;
          break;
        }
        x.cruiseSpeed = v;
      }
    }
  }

  const scenario = {
    ...base,
    voyageId: id,
    voyage,
    routeGuide: CANAL_ROUTE_GUIDE,
    routeDirection: 'north',
    canalRoutes: routes,
    canalPath: path,
    plannedTrack,
    objective: voyage.free
      ? 'Free start in the Great Bitter Lake: no passage plan is set. The southbound convoy waits in the lake\'s west channel while the northbound one comes up the east channel.'
      : OBJECTIVES[id],
    /** No stream in the canal: the exercise's own simplification. */
    current: () => [0, 0],
    // The 3D ground: the canal is a few hundred metres wide, finer than the chart's 125 m grid, so the
    // view builds a window 10 km across and 20 km along at 40 m about her and builds it again when she
    // is 3 km off its centre (`terrainRev`; js/view3d.js). The desert has no woods.
    terrain: windowAt(...P.toEN(...(voyage.free?.at ?? voyage.from))),
    terrainRev: 0,
    noTrees: true,
    start(spec) {
      if (voyage.free) {
        const [e, n] = P.toEN(...voyage.free.at);
        recentre(e, n);
        return { e, n, heading: voyage.free.heading, telegraph: 0 };
      }
      const [e, n] = start;
      const [je, jn] = voyage.join ? pathXY(path, sJoin) : pathXY(path, sFrom + 200);
      const p = voyage.join ? null : pathAt(path, sFrom, {});
      recentre(p ? p.e : e, p ? p.n : n);
      return {
        e: p ? p.e : e, n: p ? p.n : n,
        heading: ((Math.atan2(je - (p ? p.e : e), jn - (p ? p.n : n)) / RAD) + 360) % 360,
        telegraph: voyage.wait ? 0 : telegraphFor(spec, convoySpeed(spec, spec.T))
      };
    },
    /** A session's convoys (by its traffic's list of ships): their timetable, null before it has traffic. */
    convoyState: (ships) => STATE.get(ships) ?? null,
    progress: (own) => (voyage.free ? 0 : clamp((along(own.e, own.n) - sFrom) / (sTo - sFrom), 0, 1)),
    done: (own) => !voyage.free && pathLocate(path, own.e, own.n, herAt).d < 1500 && herAt.s > sTo,
    populate(c, own, add) {
      const st = stateOf(c, own.spec);
      spawnDue(c, own, add, c.ships, st.timetable);
      nearby(c, own, add, true, st);
      steer(c, own, c.ships, st.timetable);
      holdFerries(c, own, c.ships, st);
    },
    maintain(c, own, add, ships) {
      const T = scenario.terrain;
      if (Math.abs(own.e - (T.e0 + T.e1) / 2) > WINDOW.moveM || Math.abs(own.n - (T.n0 + T.n1) / 2) > WINDOW.moveM) recentre(own.e, own.n);
      const st = stateOf(c, own.spec);
      spawnDue(c, own, add, ships, st.timetable);
      nearby(c, own, add, false, st);
      steer(c, own, ships, st.timetable);
      holdFerries(c, own, ships, st);
    }
  };
  function recentre(e, n) {
    scenario.terrain = windowAt(e, n);
    scenario.terrainRev++;
  }
  return scenario;
}

/** The 3D ground's window about her (m): its half-sizes across (east) and along (north), its step, and how far she goes before it moves. */
const WINDOW = Object.freeze({ halfE: 5000, halfN: 10000, step: 40, moveM: 3000 });
const windowAt = (e, n) => ({ e0: e - WINDOW.halfE, e1: e + WINDOW.halfE, n0: n - WINDOW.halfN, n1: n + WINDOW.halfN, step: WINDOW.step });

const OBJECTIVES = {
  southbound: 'Weigh from the Port Said anchorage, join the southbound convoy in your place behind the ship ahead, and follow it down the approach channel into the canal past Port Said.',
  bridge: 'Southbound in the convoy under the El Qantara bridge and into the Ballah bypass, where the northbound convoy passes in the other channel.',
  newchannel: 'Northbound in the convoy up the 2015 channel from the Deversoir end past Ismailia, the southbound convoy passing in the west channel.',
  bitterlake: 'Lie in the Great Bitter Lake while the northbound convoy passes, then follow your convoy south through the southern single channel to Port Tewfik.',
  dust: 'Northbound from the Suez approach through the southern single channel to the Great Bitter Lake, in a strong gusting wind with the visibility closed in by dust.'
};

/** How far a ferry's route runs on past her landing (m): see `nearby`. */
const FERRY_OVERRUN_M = 40;
/** The point `m` metres on from `b` through `a`. */
function beyond(a, b, m) {
  const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
  return [a[0] + ((a[0] - b[0]) / d) * m, a[1] + ((a[1] - b[1]) / d) * m];
}

/** The highest telegraph order whose speed is not over `v` (m/s), at least dead slow. */
function telegraphFor(spec, v) {
  const fracs = [[1, 0.2], [2, 0.38], [3, 0.62], [4, 1]];
  let best = 1;
  for (const [order, f] of fracs) if (f * spec.maxSpeedKn * KN <= v) best = order;
  return best;
}

function inRing(ring, e, n) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if ((yi > n) !== (yj > n) && e < ((xj - xi) * (n - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A session copy of the canal's area for transit `id`; the first is the area itself. */
export function suezArea(area, id) {
  if (area.id !== 'suez' || !Object.hasOwn(SUEZ_PASSAGES, id) || id === area.scenario.voyageId) return area;
  const scenario = suezScenario(area.scenario.canalBase, area.scenario.canalCtx, id);
  scenario.canalBase = area.scenario.canalBase;
  scenario.canalCtx = area.scenario.canalCtx;
  return { ...area, scenario, plannedTrack: scenario.plannedTrack };
}

/* ── Her watch in the canal, and the debrief ─────────────────────────── */

/**
 * Her transit against the canal's figures, stepped with the session: her speed (a minute's mean over
 * the ground) against her limit, her distance to the ship ahead of her in the convoy, her distance off
 * the canal's axis, her least under-keel clearance in the canal, and her air draught as she passes
 * under the El Qantara bridge. Only once she is in the canal's water; the distance to the ship ahead
 * once she is on her convoy's route. Allocates nothing per step.
 */
export function createCanalWatch(area, { spec, draughtM, air, at = null }) {
  const sc = area.scenario;
  const routes = sc.canalRoutes, path = sc.canalPath;
  const limitKmh = canalSpeedKmh(spec, draughtM);
  const bridge = canalBridge(area);
  const st = {
    limitKmh, air, bridge: bridge ? { name: bridge.name, clearance: bridge.clearance } : null,
    passesBridge: passesBridge(area, sc.voyageId), inCanal: false, inside: false,
    maxKmh: -Infinity, maxKmhAt: null,
    minGap: Infinity, minGapAt: null, maxGap: -Infinity, maxGapAt: null,
    maxOff: -Infinity, maxOffAt: null, offReach: null,
    minUkc: Infinity, minUkcAt: null, underBridgeAt: null
  };
  // A minute of positions, every 5 s: [t, e, n] × 13 (rolling; the oldest 60 s before the newest).
  const RING = 13, ring = new Float64Array(RING * 3);
  let filled = 0, head = 0, clock = 0, tick = 0;
  const here = {}, near = {}, ca = {};
  let bridgeSide = 0;
  const bridgeLine = bridge?.towers?.length === 2 ? bridge.towers : null;
  // The canal between its banked ends (Port Said to Port Tewfik, the lakes between them included): in
  // there, or in an approach channel's water, she is in the canal for the target alarm's guide; at sea
  // off either end (the anchorages, Port Said roads, the Gulf of Suez) she is not.
  let nLo = Infinity, nHi = -Infinity;
  for (const r of routes.index.reaches) {
    if (!r.banks) continue;
    for (let k = 1; k < r.line.length; k += 2) { nLo = Math.min(nLo, r.line[k]); nHi = Math.max(nHi, r.line[k]); }
  }
  const inCanal = (e, n) => canalAt(routes.index, e, n, ca).depth > 0 || (n > nLo && n < nHi);
  // Where she starts (`at`), so the guide is right from the first look, before the first step.
  if (at) st.inside = inCanal(at.e, at.n);
  return {
    state: st,
    step(dt, own, ships, t, ukc) {
      clock += dt;
      if (clock < 1) return;
      clock = 0;
      st.inside = inCanal(own.e, own.n);
      const inside = ca.depth > 0;
      if (inside) st.inCanal = true;
      // A minute's mean speed over the ground, from positions every 5 s.
      if (++tick >= 5) {
        tick = 0;
        ring[head * 3] = t; ring[head * 3 + 1] = own.e; ring[head * 3 + 2] = own.n;
        const oldest = filled >= RING ? (head + 1) % RING : 0;
        filled = Math.min(RING, filled + 1);
        if (filled >= RING) {
          const dtm = t - ring[oldest * 3];
          if (dtm > 30 && inside) {
            const kmh = Math.hypot(own.e - ring[oldest * 3 + 1], own.n - ring[oldest * 3 + 2]) / dtm / KMH;
            if (kmh > st.maxKmh) { st.maxKmh = kmh; st.maxKmhAt = t; }
          }
        }
        head = (head + 1) % RING;
      }
      if (inside) {
        const off = Math.abs(ca.off);
        if (off > st.maxOff) { st.maxOff = off; st.maxOffAt = t; st.offReach = routes.index.reaches[ca.reach]?.name ?? null; }
        if (ukc && Number.isFinite(ukc.net) && ukc.net < st.minUkc) { st.minUkc = ukc.net; st.minUkcAt = t; }
      }
      // The ship ahead: the nearest of her convoy's ships ahead of her on its route.
      if (path && !sc.voyage?.free) {
        pathLocate(path, own.e, own.n, here, here.k ?? -1);
        if (here.d < 150 && own.speed > 0.5) {
          let gap = Infinity;
          for (const x of ships) {
            if (!x.alive || x.convoy !== `convoy-${sc.voyage.dir}`) continue;
            pathLocate(path, x.e, x.n, near, x.pathHint ?? -1);
            const g = near.s - here.s;
            if (near.d < 150 && g > 0 && g < gap) gap = g;
          }
          if (Number.isFinite(gap) && gap < 6000) {
            if (gap < st.minGap) { st.minGap = gap; st.minGapAt = t; }
            if (gap > st.maxGap) { st.maxGap = gap; st.maxGapAt = t; }
          }
        }
      }
      // Under the bridge: her side of the line between its towers changes.
      if (bridgeLine) {
        const [[ae, an], [be, bn]] = bridgeLine;
        const side = Math.sign((be - ae) * (own.n - an) - (bn - an) * (own.e - ae));
        const tt = ((own.e - ae) * (be - ae) + (own.n - an) * (bn - an)) / ((be - ae) ** 2 + (bn - an) ** 2);
        if (bridgeSide && side && side !== bridgeSide && tt > 0 && tt < 1) st.underBridgeAt = t;
        if (side) bridgeSide = side;
      }
    }
  };
}

const f0 = (v) => Math.round(v).toLocaleString('en-GB');
const f1 = (v) => v.toFixed(1);

/** The canal's rows of the debrief, each against the exercise's guide or the Rules' figure. */
export function canalRows(watch) {
  const st = watch?.state;
  if (!st) return [];
  const rows = [];
  const lim = st.limitKmh, tol = CONVOY_GUIDE.speedTolKmh;
  rows.push({
    id: 'canal-speed', label: `Speed in the canal (her limit ${lim} km/h, Rules of Navigation Art. 54; a minute's mean over the ground)`,
    pass: Number.isFinite(st.maxKmh) ? st.maxKmh <= lim + tol : null,
    value: Number.isFinite(st.maxKmh) ? `Highest ${f1(st.maxKmh)} km/h (${f1(st.maxKmh * KMH / KN)} kn)` : 'Not in the canal yet',
    at: st.maxKmhAt
  });
  const { spacingM, minM, maxM, axisM } = CONVOY_GUIDE;
  rows.push({
    id: 'canal-spacing', label: `Distance to the ship ahead (convoy spacing ${f0(spacingM)} m, exercise note; guide ${f0(minM)} to ${f0(maxM)} m)`,
    pass: Number.isFinite(st.minGap) ? st.minGap >= minM && st.maxGap <= maxM : null,
    value: Number.isFinite(st.minGap) ? `Least ${f0(st.minGap)} m, most ${f0(st.maxGap)} m` : 'Not in the convoy yet',
    at: Number.isFinite(st.minGap) ? (st.minGap < minM ? st.minGapAt : st.maxGap > maxM ? st.maxGapAt : st.minGapAt) : null
  });
  rows.push({
    id: 'canal-axis', label: `Largest distance off the canal's axis (exercise guide: ${axisM} m)`,
    pass: Number.isFinite(st.maxOff) ? st.maxOff <= axisM : null,
    value: Number.isFinite(st.maxOff) ? `${f0(st.maxOff)} m${st.offReach ? ` (${st.offReach})` : ''}` : 'Not in the canal yet',
    at: st.maxOffAt
  });
  rows.push({
    id: 'canal-ukc', label: 'Least net under-keel clearance in the canal (exercise guide: 2 m)',
    pass: Number.isFinite(st.minUkc) ? st.minUkc >= 2 : null,
    value: Number.isFinite(st.minUkc) ? `${f1(st.minUkc)} m` : 'Not in the canal yet',
    at: st.minUkcAt
  });
  if (st.bridge && (st.passesBridge || st.underBridgeAt !== null)) {
    const margin = st.bridge.clearance - st.air;
    rows.push({
      id: 'canal-air', label: `Air draught under the El Qantara bridge (charted ${st.bridge.clearance} m; the Rules' limit ${CANAL_RULES.airDraughtM} m, Art. 52)`,
      pass: st.air <= CANAL_RULES.airDraughtM && margin > 0,
      value: `${f1(st.air)} m: ${f1(margin)} m under the span${st.underBridgeAt === null ? '; not passed yet' : ''}`,
      at: st.underBridgeAt
    });
  }
  return rows;
}
