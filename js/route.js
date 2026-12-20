/* ==========================================================================
   Bridge 3D — Routes: planning, checking and monitoring
   --------------------------------------------------------------------------
   A route is a list of waypoints in local metres (east, north). Between two
   legs the planned track turns on an arc of the waypoint's turn radius, so
   the track is straight legs joined by arcs; the wheel-over point (WOP) is
   where the arc starts, R·tan(Δ/2) before the waypoint for a course change Δ.

   Monitoring follows MSC.530(106) §11.4.5 and the ECDIS route box: active
   waypoint, bearing and distance to it, cross-track distance (XTD, + to
   starboard of the planned track), course to the next leg and time to the
   wheel-over. The XTD limits and turn radii are the exercise's planning
   guides, set per waypoint; they are not IMO numbers.

   Route check (MSC.530 §11.3.4): every leg's corridor (track ± XTD limit) is
   sampled against the safety contour, land and the separation zones or
   separation line of a traffic separation scheme (where the scheme has zones
   too, only the track is held off its line), and the foundations of bridge
   towers standing in the water.
   ========================================================================== */

import { TOWER_RADIUS } from './chart/geo.js';

const RAD = Math.PI / 180;
const NM = 1852;
const KN = NM / 3600;
const norm360 = (a) => ((a % 360) + 360) % 360;
/** Signed smallest turn from course a to course b (deg, + to starboard). */
const turnOf = (a, b) => ((b - a + 540) % 360) - 180;

/** Planning guides for a new route (exercise values). */
export const ROUTE_GUIDE = Object.freeze({ xtdM: 110, radiusM: 400, wopWarnS: 60, arrivalM: 300, lookAheadMin: 3, checkStepM: 40, xtdSteps: [110, 80, 60, 40], separationM: 40 });

/**
 * Builds the track geometry: legs and arcs in sailing order.
 * @param {{e:number, n:number, name?:string, xtdM?:number, radiusM?:number}[]} waypoints
 */
export function buildRoute(waypoints, { name = 'Route', guide = ROUTE_GUIDE } = {}) {
  const wps = waypoints.map((w, i) => ({
    e: w.e, n: w.n, name: w.name ?? `WP${i + 1}`,
    xtdM: w.xtdM ?? guide.xtdM, radiusM: w.radiusM ?? guide.radiusM
  }));
  const legs = [];
  for (let i = 0; i + 1 < wps.length; i++) {
    const a = wps[i], b = wps[i + 1];
    const de = b.e - a.e, dn = b.n - a.n, length = Math.hypot(de, dn);
    legs.push({ from: i, to: i + 1, course: norm360(Math.atan2(de, dn) / RAD), length, ue: de / (length || 1), un: dn / (length || 1), xtdM: b.xtdM });
  }
  // Turn at each inner waypoint: course change, wheel-over distance, the arc.
  const turns = [];
  for (let i = 1; i + 1 < wps.length; i++) {
    const inLeg = legs[i - 1], outLeg = legs[i];
    const delta = turnOf(inLeg.course, outLeg.course);
    const R = wps[i].radiusM;
    // The wheel-over cannot reach back past the middle of either leg.
    const wo = Math.min(R * Math.tan(Math.abs(delta) * RAD / 2), inLeg.length / 2, outLeg.length / 2);
    const r = Math.abs(delta) > 0.5 ? wo / Math.tan(Math.abs(delta) * RAD / 2) : 0;
    const dir = Math.sign(delta) || 1;   // +1 turning to starboard
    const s = { e: wps[i].e - inLeg.ue * wo, n: wps[i].n - inLeg.un * wo };    // wheel-over point (arc start)
    const t = { e: wps[i].e + outLeg.ue * wo, n: wps[i].n + outLeg.un * wo };  // arc end
    // Centre: r to the turning side of the incoming leg at the arc start.
    const c = { e: s.e + dir * inLeg.un * r, n: s.n - dir * inLeg.ue * r };
    turns.push({ at: i, delta, wo, r, dir, start: s, end: t, centre: c, length: r * Math.abs(delta) * RAD });
  }
  // Elements in order: leg 0 (shortened), arc 1, leg 1, …
  const elements = [];
  let along = 0;
  for (let i = 0; i < legs.length; i++) {
    const L = legs[i];
    const tin = turns[i - 1], tout = turns[i];
    const a = tin ? tin.end : wps[i], b = tout ? tout.start : wps[i + 1];
    const len = Math.hypot(b.e - a.e, b.n - a.n);
    elements.push({ type: 'leg', leg: i, a, b, ue: L.ue, un: L.un, length: len, along, xtdM: L.xtdM });
    along += len;
    if (tout && tout.r > 0) {
      elements.push({ type: 'arc', leg: i, turn: tout, length: tout.length, along, xtdM: Math.min(L.xtdM, legs[i + 1].xtdM) });
      along += tout.length;
    }
  }
  return { name, waypoints: wps, legs, turns, elements, length: along };
}

/** Where (e, n) sits on one element: along-element distance and signed XTD (+ starboard). */
function onElement(el, e, n) {
  if (el.type === 'leg') {
    const de = e - el.a.e, dn = n - el.a.n;
    return { s: de * el.ue + dn * el.un, xtd: de * el.un - dn * el.ue };
  }
  const T = el.turn;
  const de = e - T.centre.e, dn = n - T.centre.n;
  const d = Math.hypot(de, dn);
  // Angle swept from the arc start, measured in the turning direction.
  const a0 = Math.atan2(T.start.e - T.centre.e, T.start.n - T.centre.n);
  const a = Math.atan2(de, dn);
  let swept = (a - a0) * T.dir;
  swept = ((swept % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  // Turning to starboard the centre is to starboard: inside the arc is starboard of the track.
  return { s: swept * T.r, xtd: T.dir * (T.r - d) };
}

/** Course along an element at along-distance s (deg true). */
export function courseOn(el, s) {
  if (el.type === 'leg') return norm360(Math.atan2(el.ue, el.un) / RAD);
  const T = el.turn;
  const a0 = Math.atan2(T.start.e - T.centre.e, T.start.n - T.centre.n) / RAD;
  return norm360(a0 + T.dir * (90 + (s / T.r) / RAD));
}

/**
 * Route monitoring state: which element own ship is on, and the route box.
 * Keeps an active element index and moves it forward as the ship passes each
 * element's end; it never jumps backwards on its own (the mariner can select
 * a waypoint with `selectWaypoint`).
 */
export function createMonitor(route) {
  const m = { route, index: 0, finished: false };
  /** Start on the element nearest to (e, n). */
  m.locate = (e, n) => {
    let best = 0, bestD = Infinity;
    route.elements.forEach((el, k) => {
      const p = onElement(el, e, n);
      const outside = p.s < 0 ? -p.s : p.s > el.length ? p.s - el.length : 0;
      const d = Math.hypot(outside, p.xtd);
      if (d < bestD) { bestD = d; best = k; }
    });
    m.index = best; m.finished = false;
    return m;
  };
  m.selectWaypoint = (i) => {
    const k = route.elements.findIndex((el) => el.type === 'leg' && el.leg === Math.max(0, i - 1));
    if (k >= 0) { m.index = k; m.finished = false; }
  };
  /**
   * @param {{e:number, n:number}} own
   * @param {{sog?:number, cog?:number}} [motion] SOG in m/s
   */
  m.update = (own, motion = {}) => {
    const els = route.elements;
    if (!els.length) return null;
    let p = onElement(els[m.index], own.e, own.n);
    while (p.s > els[m.index].length && m.index < els.length - 1) { m.index++; p = onElement(els[m.index], own.e, own.n); }
    const el = els[m.index];
    const legIdx = el.leg;
    const leg = route.legs[legIdx];
    const toWp = route.waypoints[leg.to];
    const last = m.index === els.length - 1;
    if (last && p.s > el.length) m.finished = true;
    const sog = motion.sog ?? 0;
    // On a leg the next critical point is its wheel-over (the leg end), or the final waypoint.
    const toEnd = Math.max(0, el.length - p.s);
    const nextTurn = el.type === 'leg' ? route.turns[legIdx] : null;
    const brg = norm360(Math.atan2(toWp.e - own.e, toWp.n - own.n) / RAD);
    const dist = Math.hypot(toWp.e - own.e, toWp.n - own.n);
    // Remaining distance along the track to the end of the route.
    const remaining = Math.max(0, route.length - (el.along + Math.min(Math.max(p.s, 0), el.length)));
    return {
      element: el.type, leg: legIdx, wp: leg.to, wpName: toWp.name,
      brg, dist, xtd: p.xtd, xtdLimit: el.xtdM,
      course: courseOn(el, Math.min(Math.max(p.s, 0), el.length)),
      nextCourse: nextTurn ? route.legs[legIdx + 1].course : null,
      wopDist: nextTurn ? toEnd : null,
      wopTime: nextTurn && sog > 0.2 ? toEnd / sog : null,
      remaining, ttg: sog > 0.2 ? remaining / sog : null,
      // How far along the route she is (the mariner's objects' abort points are placed by it).
      along: route.length - remaining,
      // To the waypoint at the present speed, and how many waypoints the route has after its start.
      wpTtg: sog > 0.2 ? dist / sog : null, wpCount: route.waypoints.length - 1,
      finished: m.finished, lastLeg: legIdx === route.legs.length - 1
    };
  };
  return m;
}

/* ── Route check ───────────────────────────────────────────────────────── */

/** Even-odd point-in-polygon for a flat [e, n, e, n, …] ring. */
function inRing(ring, e, n) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if ((yi > n) !== (yj > n) && e < ((xj - xi) * (n - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether (e, n) lies within `d` metres of a flat [e, n, e, n, …] polyline. */
function nearPolyline(line, e, n, d) {
  for (let i = 0; i + 3 < line.length; i += 2) {
    const ax = line[i], ay = line[i + 1], dx = line[i + 2] - ax, dy = line[i + 3] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((e - ax) * dx + (n - ay) * dy) / len2)) : 0;
    const px = ax + t * dx - e, py = ay + t * dy - n;
    if (px * px + py * py < d * d) return true;
  }
  return false;
}

/**
 * Checks every leg's whole corridor (out to both XTD limits) on a grid of
 * `checkStepM` metres along it and half that across it. Reports at most one finding of
 * each kind per leg, at its first point.
 * @param {object} route from buildRoute
 * @param {{depthAt:(e:number,n:number)=>number, chart:object}} area
 * @param {{safetyContour:number}} settings
 * @returns {{leg:number, kind:string, e:number, n:number, text:string}[]}
 */
/** Distance from a point to segment a–b. */
function segGap(p, ax, an, bx, bn) {
  const de = bx - ax, dn = bn - an, L2 = de * de + dn * dn;
  const k = L2 ? Math.max(0, Math.min(1, ((p.e - ax) * de + (p.n - an) * dn) / L2)) : 0;
  return Math.hypot(p.e - ax - de * k, p.n - an - dn * k);
}

/**
 * Distance from point `p` to a route element's band `half` either side of its track (0: the track
 * itself): a rectangle along a leg, an annular sector along a turn; 0 inside.
 */
export function bandGap(el, p, half) {
  if (el.type === 'leg') {
    const de = p.e - el.a.e, dn = p.n - el.a.n;
    // Two waypoints in the same place: a leg of no length or direction, only its waypoint.
    if (!(el.length > 0) || !(Math.abs(el.ue) + Math.abs(el.un) > 0)) return Math.hypot(de, dn);
    const along = de * el.ue + dn * el.un, off = de * el.un - dn * el.ue;
    return Math.hypot(along - Math.max(0, Math.min(el.length, along)), off - Math.max(-half, Math.min(half, off)));
  }
  const T = el.turn, c = T.centre, sweep = el.length / T.r;
  const a0 = Math.atan2(T.start.e - c.e, T.start.n - c.n);
  const d = Math.hypot(p.e - c.e, p.n - c.n);
  const rel = (((Math.atan2(p.e - c.e, p.n - c.n) - a0) * T.dir) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  if (rel <= sweep) return Math.max(0, Math.abs(d - T.r) - half);
  // Outside the sweep: the nearest point is on one of the band's end edges (from the centre at most,
  // where the band is wider than the turn's radius).
  const r0 = Math.max(0, T.r - half);
  const edge = (a) => segGap(p, c.e + Math.sin(a) * r0, c.n + Math.cos(a) * r0, c.e + Math.sin(a) * (T.r + half), c.n + Math.cos(a) * (T.r + half));
  return Math.min(edge(a0), edge(a0 + T.dir * sweep));
}

/** The bridge tower foundations standing in the water, with their bridge's name. */
const foundationsOf = (area) => (area.chart?.bridges ?? []).flatMap((b) => (b.foundations ?? []).map(([e, n]) => ({ name: b.name ?? 'a bridge', e, n })));

export function checkRoute(route, area, settings, { guide = area.scenario?.routeGuide ?? ROUTE_GUIDE } = {}) {
  const out = [];
  const foundations = foundationsOf(area);
  const zones = (area.chart.tss?.zones ?? []).map((z) => z.ring ?? z);
  // A separation line counts as a zone either side of it, as the lane rule reads it. Where the
  // scheme also has zones (Istanbul) only the track is kept off its line: the lanes' corridors
  // reach it there. Where the line alone divides the lanes (Çanakkale) the whole corridor is.
  const lines = area.chart.tss?.lines ?? [];
  const lineAcross = !zones.length;
  route.elements.forEach((el) => {
    const legNo = el.leg + 1;
    const found = new Set(out.filter((f) => f.leg === el.leg).map((f) => f.kind));
    const steps = Math.max(1, Math.ceil(el.length / guide.checkStepM));
    // Across the corridor at half the spacing along it, and always on the track itself
    // (an even number of steps across puts one on the centreline).
    const across = 2 * Math.max(1, Math.ceil((2 * el.xtdM) / guide.checkStepM));
    for (let k = 0; k <= steps; k++) {
      const s = (el.length * k) / steps;
      const centre = pointOn(el, s), c = courseOn(el, s) * RAD;
      for (let j = 0; j <= across; j++) {
        const off = -el.xtdM + (2 * el.xtdM * j) / across;
        const e = centre.e + Math.cos(c) * off, n = centre.n - Math.sin(c) * off;
        const note = (kind, text) => { if (!found.has(kind)) { found.add(kind); out.push({ leg: el.leg, kind, e, n, text }); } };
        // Off the chart's coverage the depth is unknown, not safe.
        if (area.covers?.(e, n) === false) note('uncharted', `Leg ${legNo} corridor runs off the chart's coverage: depth unknown`);
        else {
          const depth = area.depthAt(e, n);
          if (depth <= 0) note('land', `Leg ${legNo} crosses land`);
          else if (depth < settings.safetyContour) note('safety', `Leg ${legNo} corridor crosses the ${settings.safetyContour} m safety contour (${depth.toFixed(1)} m)`);
        }
        // A separation zone is checked on its own: shallow water does not hide it.
        if (zones.some((r) => inRing(r, e, n))) note('zone', `Leg ${legNo} corridor runs into a traffic separation zone`);
        // A separation line counts as a zone this many metres either side, as the lane rule reads it.
        else if ((lineAcross || 2 * j === across) && lines.some((l) => nearPolyline(l, e, n, guide.separationM))) {
          note('zone', `Leg ${legNo} ${lineAcross ? 'corridor' : 'track'} runs onto a separation line (within ${guide.separationM} m, the exercise's guide)`);
        }
      }
    }
    // A tower's foundation is small beside the sampling step: measure the leg's track and corridor against it.
    for (const t of foundations) {
      if (found.has('tower')) break;
      if (bandGap(el, t, el.xtdM) < TOWER_RADIUS) {
        found.add('tower');
        out.push({ leg: el.leg, kind: 'tower', e: t.e, n: t.n, text: `Leg ${legNo} ${bandGap(el, t, 0) < TOWER_RADIUS ? 'track' : 'corridor'} runs into a tower of ${t.name}` });
      }
    }
  });
  return out;
}

/** Point at along-distance s on an element. */
export function pointOn(el, s) {
  if (el.type === 'leg') return { e: el.a.e + el.ue * s, n: el.a.n + el.un * s };
  const T = el.turn;
  const a0 = Math.atan2(T.start.e - T.centre.e, T.start.n - T.centre.n);
  const a = a0 + T.dir * (s / T.r);
  return { e: T.centre.e + Math.sin(a) * T.r, n: T.centre.n + Math.cos(a) * T.r };
}

/**
 * The track sampled for drawing: points with course (deg) and the XTD limit,
 * legs at their ends, arcs every `arcStepM`.
 */
export function trackSamples(route, arcStepM = 40) {
  const out = [];
  for (const el of route.elements) {
    const k = el.type === 'leg' ? 1 : Math.max(2, Math.ceil(el.length / arcStepM));
    for (let i = out.length ? 1 : 0; i <= k; i++) {
      const s = (el.length * i) / k;
      out.push({ ...pointOn(el, s), c: courseOn(el, s), xtd: el.xtdM });
    }
  }
  return out;
}

/** The track as a polyline (for drawing), arcs in `arcStepM` steps. */
export function trackPolyline(route, arcStepM = 40) {
  const pts = [];
  for (const el of route.elements) {
    if (el.type === 'leg') { if (!pts.length) pts.push([el.a.e, el.a.n]); pts.push([el.b.e, el.b.n]); continue; }
    const k = Math.max(2, Math.ceil(el.length / arcStepM));
    for (let i = 1; i <= k; i++) { const p = pointOn(el, (el.length * i) / k); pts.push([p.e, p.n]); }
  }
  return pts;
}

/* ── Look-ahead (anti-grounding) ───────────────────────────────────────── */

/**
 * Samples a corridor ahead of own ship along its course over ground for
 * `minutes` at `sog` m/s, half as wide as the beam plus `marginM`. Returns the
 * first point shallower than the safety contour and the time to reach it, or
 * the first bridge tower foundation in it (`tower`: its bridge's name) if that
 * comes first.
 * MSC.530 leaves the look-ahead geometry to the manufacturer; this corridor
 * is this simulator's choice.
 */
export function lookAhead(area, own, { cog, sog, minutes = ROUTE_GUIDE.lookAheadMin, safetyContour, beam = 32, marginM = 20, stepM = 25 }) {
  const len = Math.max(own.spec?.L ?? 100, sog * minutes * 60);
  const ue = Math.sin(cog * RAD), un = Math.cos(cog * RAD);
  const half = beam / 2 + marginM;
  // The seabed under a foundation is deep: the tower is checked on its own, as the nearest point of its
  // circle inside the corridor (0..len ahead, `half` either side).
  let tower = null;
  for (const t of foundationsOf(area)) {
    const de = t.e - own.e, dn = t.n - own.n;
    const along = de * ue + dn * un, d = Math.max(0, Math.abs(de * un - dn * ue) - half);
    if (d >= TOWER_RADIUS) continue;
    const chord = Math.sqrt(TOWER_RADIUS ** 2 - d * d);
    if (along + chord < 0 || along - chord > len) continue;
    const s = Math.max(0, along - chord);
    if (!tower || s < tower.dist) tower = { e: t.e, n: t.n, depth: null, tower: t.name, dist: s, time: sog > 0.1 ? s / sog : Infinity };
  }
  for (let s = 0; s <= len && !(tower && s > tower.dist); s += stepM) {
    for (const off of [0, -half, half]) {
      const e = own.e + ue * s + un * off, n = own.n + un * s - ue * off;
      const depth = area.depthAt(e, n);
      if (depth < safetyContour) return { e, n, depth, dist: s, time: sog > 0.1 ? s / sog : Infinity };
    }
  }
  return tower;
}

/* ── Default route ─────────────────────────────────────────────────────── */

/** Douglas–Peucker on [[e, n], …]. */
export function simplify(points, tol) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = points[i], [bx, by] = points[j];
    const L = Math.hypot(bx - ax, by - ay) || 1;
    let best = -1, bestD = tol;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((bx - ax) * (ay - points[k][1]) - (ax - points[k][0]) * (by - ay)) / L;
      if (d > bestD) { bestD = d; best = k; }
    }
    if (best > 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  return points.filter((_, k) => keep[k]);
}

/**
 * Where a ship at (e, n) joins a lane line [[e, n], …]. Returns her projection on the line (`e`, `n`:
 * on the line carried on, if she is before its first point or past its last), how far along the line
 * that is (`at`, negative before it; the line's `length`), her distance off it (`off`), the line's
 * heading there, and `k`: the index of the first point she steers for.
 * - Before the line's first point, she steers for that point.
 * - On the line, she steers for the next point ahead.
 * - Off the line, she steers for the first point at least three times her distance off ahead of
 *   her projection, so she closes the line at no more than about 18°.
 * Points closer than 50 m ahead are passed over. The exercise's start (areas.js) and its passage plan
 * (`laneRoute`) both use this join, so her heading at the start is the plan's first course.
 */
export function laneJoin(pts, e, n) {
  if (pts.length < 2) return { e: pts[0][0], n: pts[0][1], off: Math.hypot(e - pts[0][0], n - pts[0][1]), heading: 0, k: 0 };
  const s = [0];
  for (let k = 1; k < pts.length; k++) s.push(s[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  // The nearest segment by true distance; only then is its line carried on past either end.
  let bk = 0, bt = 0, bd = Infinity;
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, ay] = pts[k], ex = pts[k + 1][0] - ax, ey = pts[k + 1][1] - ay, L2 = ex * ex + ey * ey || 1;
    const t = ((e - ax) * ex + (n - ay) * ey) / L2, tc = Math.min(1, Math.max(0, t));
    const d = Math.hypot(ax + ex * tc - e, ay + ey * tc - n);
    if (d < bd) { bd = d; bk = k; bt = t; }
  }
  const last = pts.length - 2;
  const t = Math.min(bk === last ? Infinity : 1, Math.max(bk === 0 ? -Infinity : 0, bt));
  const [ax, ay] = pts[bk], ex = pts[bk + 1][0] - ax, ey = pts[bk + 1][1] - ay, L = Math.hypot(ex, ey) || 1;
  const pe = ax + ex * t, pn = ay + ey * t, at = s[bk] + t * L, off = Math.hypot(e - pe, n - pn);
  const want = at < 0 ? at : at + 3 * off;
  let k = s.findIndex((x) => x > want + 50);
  if (k < 0) k = pts.length - 1;
  return { e: pe, n: pn, off, heading: norm360(Math.atan2(ex, ey) / RAD), k, at, length: s[s.length - 1] };
}

/**
 * The passage plan the exercise starts with: own ship's position, then the
 * centre line of the scheme's traffic lane for `direction`, simplified to
 * waypoints, from where own ship joins it (`laneJoin`) to the lane's end (or the exercise's passage
 * end, if that comes first) and `extM` beyond. Each leg's XTD limit is
 * narrowed (down `guide.xtdSteps`) until the route check finds nothing on it:
 * land, the separation zones or line, and with a safety contour the contour
 * too, as a planner would.
 */
export function laneRoute(area, own, { direction = 'north', extM, tol, guide = area.scenario?.routeGuide ?? ROUTE_GUIDE, safetyContour = null } = {}) {
  // How far the plan may cut a lane's bends: 60 m, or the area guide's own (a canal's channel is narrower);
  // and how far it runs on past the passage's end: 2500 m, or the guide's own (a canal bends sooner).
  tol ??= guide.simplifyM ?? 60;
  extM ??= guide.extM ?? 2500;
  const lane = area.chart.tss?.lanes?.find((l) => l.direction === direction)?.line;
  const line = lane ?? area.plannedTrack;
  if (!line) return null;
  const pts = [];
  for (let k = 0; k < line.length; k += 2) pts.push([line[k], line[k + 1]]);
  // Join the lane ahead of her (`laneJoin`), never at a point already abeam or astern.
  let path = pts.slice(laneJoin(pts, own.e, own.n).k);
  // Stop at the first point past the passage end: the plan goes no further than the exercise.
  const done = area.scenario?.done;
  if (done) {
    const past = path.findIndex(([e, n]) => done({ e, n }));
    if (past >= 1) path = path.slice(0, past + 1);
  }
  const [le, ln] = path[path.length - 1], [pe, pn] = path.length > 1 ? path[path.length - 2] : [own.e, own.n];
  const L = Math.hypot(le - pe, ln - pn) || 1;
  path.push([le + ((le - pe) / L) * extM, ln + ((ln - pn) / L) * extM]);
  // The first leg runs from her to the join, as she heads at the start; only the lane is simplified.
  path = [[own.e, own.n], ...simplify(path, tol)];
  const wps = path.map(([e, n], i) => ({ e, n, name: i === 0 ? 'START' : `WP${i}` }));
  const name = lane ? `${area.label} ${direction}bound lane` : `${area.label} planned track`;
  let route = buildRoute(wps, { name, guide });
  const contour = safetyContour ?? -Infinity;
  for (const step of guide.xtdSteps.slice(1)) {
    const bad = new Set(checkRoute(route, area, { safetyContour: contour }, { guide }).map((f) => f.leg + 1));
    if (!bad.size) break;
    for (const i of bad) wps[i].xtdM = Math.min(wps[i].xtdM ?? guide.xtdM, step);
    route = buildRoute(wps, { name, guide });
  }
  return route;
}

export { NM, KN, turnOf };
