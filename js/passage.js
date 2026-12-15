/* ==========================================================================
   Bridge 3D — Mariner's objects of a passage plan
   --------------------------------------------------------------------------
   IMO A.893(21) asks a passage plan to mark no-go areas, abort points and
   clearing bearings; MSC.530(106) has the ECDIS keep such user-defined
   objects and monitor them. They are placed by hand on the ECDIS, or drawn
   from the route and the safety contour (AUTO): drawn again whenever the
   route or the safety contour changes, as the chart's shading is.

   - No-go area: a polygon. Being in one is a warning, one ahead on the
     look-ahead a caution. A planned corridor into a hand-drawn one fails
     the route check. AUTO draws them over the water shallower than the
     safety contour beside the corridor (the land is no-go as it is), a
     convex outline per stretch and side.
   - Abort point: a point on the track, the last place to turn back or stop
     before narrows. Approaching it is a caution; passing it goes in the
     record. AUTO puts one a mile before each of the narrowest stretches,
     where the water deeper than the safety contour is narrowest across the
     track.
   - Clearing bearing: a line through a charted light. Her bearing of the
     light NMT (not more than) or NLT (not less than) the line's keeps her off
     the danger; the wrong side is a warning. AUTO draws one along a leg past
     its closest danger, from a light about ahead or astern.

   The numbers are this simulator's planning guides, not IMO values. No DOM.
   ========================================================================== */

import { pointOn, courseOn } from './route.js';

const RAD = Math.PI / 180;
const NM = 1852;
const norm360 = (a) => ((a % 360) + 360) % 360;
/** Signed difference a − b in degrees, in −180..180. */
const diff = (a, b) => ((a - b + 540) % 360) - 180;
/** True bearing from (e, n) to (e2, n2). */
export const bearingTo = (e, n, e2, n2) => norm360(Math.atan2(e2 - e, n2 - n) / RAD);
const pad3 = (v) => String(Math.round(norm360(v)) % 360).padStart(3, '0');

export const PASSAGE_GUIDE = Object.freeze({
  bandM: 600,          // how far beyond the corridor AUTO looks for shallow water
  stepM: 80,           // its grid along and across the track
  chunkM: 1500,        // a no-go outline per stretch this long, each side
  minCells: 3,         // fewer shallow cells than this in a stretch: no outline
  narrowM: 1400,       // a stretch is narrow where the water deeper than the safety contour is less wide
  narrowScanM: 1200,   // looked for this far either side of the track
  abortNm: 1,          // an abort point this far before a narrow stretch
  abortApartNm: 3,     // abort points at least this far apart
  narrowsM: 200,       // the narrows begin where the width comes within this of its least
  abortMax: 3,
  abortWarnNm: 0.5,    // approaching it: a caution from this far
  clearNearM: 300,     // a clearing bearing for a danger within this of the corridor
  clearRangeNm: 6,     // from a light within this of the danger
  clearAlongDeg: 30,   // the line within this of the leg's course (ahead or astern)
  clearMarginDeg: 1,   // the track at least this far inside the line
  clearMax: 6,
  manualRangeNm: 8     // a hand-drawn clearing bearing is watched within this of its light
});

/* ── Geometry ─────────────────────────────────────────────────────────── */

/** Even-odd point in polygon for [[e, n], …]. */
export function inPolygon(ring, e, n) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > n) !== (yj > n) && e < ((xj - xi) * (n - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Convex hull (monotone chain) of [[e, n], …], counter-clockwise. */
export function convexHull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** The track every `stepM` metres: { e, n, c (course), s (along the route), leg, xtd }. */
export function trackPoints(route, stepM = PASSAGE_GUIDE.stepM) {
  const out = [];
  for (const el of route.elements) {
    const k = Math.max(1, Math.ceil(el.length / stepM));
    for (let i = out.length ? 1 : 0; i <= k; i++) {
      const s = (el.length * i) / k;
      out.push({ ...pointOn(el, s), c: courseOn(el, s), s: el.along + s, leg: el.leg, xtd: el.xtdM });
    }
  }
  return out;
}

/** The point of the track nearest (e, n): { e, n, s, leg, d }. */
export function nearestOnTrack(route, e, n) {
  let best = null;
  const pts = trackPoints(route, 20);
  for (const p of pts) {
    const d = Math.hypot(p.e - e, p.n - n);
    if (!best || d < best.d) best = { e: p.e, n: p.n, s: p.s, leg: p.leg, d };
  }
  return best;
}

/* ── AUTO: from the route and the safety contour ──────────────────────── */

/**
 * The objects AUTO draws for a route: no-go areas over the water shallower than the safety contour
 * beside the corridor, abort points before its narrow stretches, and clearing bearings past its closest
 * dangers. `lights`: [{ e, n, name, major }] (the chart's lights).
 */
export function autoObjects(area, route, { safetyContour, lights = [], guide = PASSAGE_GUIDE } = {}) {
  if (!route?.elements.length) return [];
  const G = guide, half = G.stepM / 2;
  const pts = trackPoints(route, G.stepM);
  const shallow = (e, n) => area.covers?.(e, n) !== false && area.depthAt(e, n) < safetyContour;
  // A no-go area is drawn over the water shallower than the safety contour: the land is no-go as it is.
  const shoal = (e, n) => { if (area.covers?.(e, n) === false) return false; const d = area.depthAt(e, n); return d > 0 && d < safetyContour; };
  // Shallow cells beside the corridor, each side, and how close the nearest is to the track.
  const chunks = new Map();
    pts.forEach((p) => {
    const ce = Math.cos(p.c * RAD), cn = -Math.sin(p.c * RAD);   // to starboard
    const ue = Math.sin(p.c * RAD), un = Math.cos(p.c * RAD);    // along
    for (const [side, sg] of [[0, -1], [1, 1]]) {
      for (let off = p.xtd; off <= p.xtd + G.bandM; off += G.stepM) {
        const e = p.e + ce * off * sg, n = p.n + cn * off * sg;
        if (!shoal(e, n)) continue;
        const key = `${Math.floor(p.s / G.chunkM)}:${side}`;
        let c = chunks.get(key);
        if (!c) chunks.set(key, (c = { side, cells: [], s0: p.s, s1: p.s, leg: p.leg, near: Infinity, at: null }));
        c.s1 = p.s;
        for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) c.cells.push([e + (ue * a + ce * b) * half, n + (un * a + cn * b) * half]);
        if (off - p.xtd < c.near) { c.near = off - p.xtd; c.at = p; }
      }
    }
  });
  const out = [];
  let k = 0;
  for (const c of chunks.values()) {
    if (c.cells.length < G.minCells * 4) continue;
    const ring = convexHull(c.cells);
    if (ring.length < 3) continue;
    out.push({ kind: 'nogo', id: `NG${++k}`, ring, auto: true, side: c.side, s0: c.s0, s1: c.s1, near: c.near, at: c.at, leg: c.leg });
  }
  // Abort points: before each narrow stretch (the water deeper than the safety contour narrower than
  // the guide across the track).
  const width = pts.map((p) => {
    const ce = Math.cos(p.c * RAD), cn = -Math.sin(p.c * RAD);
    let w = 0;
    for (const sg of [-1, 1]) {
      let off = G.stepM / 2;
      while (off <= G.narrowScanM && !shallow(p.e + ce * off * sg, p.n + cn * off * sg)) off += G.stepM / 2;
      w += off;
    }
    return w;
  });
  // The narrowest first: an abort point this far before where its narrows begin.
  const order = width.map((w, i) => i).filter((i) => width[i] < G.narrowM).sort((x, y) => width[x] - width[y]);
  const taken = [], aborts = [];
  for (const i of order) {
    if (aborts.length >= G.abortMax) break;
    if (taken.some((t) => Math.abs(t - pts[i].s) < G.abortApartNm * NM)) continue;
    taken.push(pts[i].s);
    let j = i;
    while (j > 0 && width[j - 1] < width[i] + G.narrowsM) j--;
    const s = pts[j].s - G.abortNm * NM;
    if (s < G.stepM) continue;
    const p = pts.reduce((b, q) => (Math.abs(q.s - s) < Math.abs(b.s - s) ? q : b));
    aborts.push({ kind: 'abort', e: p.e, n: p.n, s: p.s, leg: p.leg, auto: true, before: pts[j].s, width: width[i] });
  }
  aborts.sort((x, y) => x.s - y.s).forEach((a, k) => out.push({ ...a, id: `AB${k + 1}`, name: `ABORT ${k + 1}` }));
  // Clearing bearings: past the closest dangers, from a light about ahead or astern on the leg.
  const nogos = out.filter((o) => o.kind === 'nogo' && o.near <= G.clearNearM && o.at).sort((x, y) => x.near - y.near);
  const used = [];
  let c = 0;
  for (const g of nogos) {
    if (c >= G.clearMax) break;
    if (used.some((u) => Math.abs(u.s - g.at.s) < G.chunkM)) continue;
    const line = clearingFor(g, pts, lights, G);
    // One line per light on a leg.
    if (!line || used.some((u) => u.leg === line.leg && u.name === line.mark.name)) continue;
    used.push({ s: g.at.s, leg: line.leg, name: line.mark.name });
    out.push({ kind: 'clearing', id: `CB${++c}`, ...line, auto: true, nogo: g.id });
  }
  return out;
}

/** The best clearing bearing past one no-go area for the track beside it, or null. */
function clearingFor(g, pts, lights, G) {
  const course = g.at.c;
  // The track it is watched along: the stretch beside the danger, on the same leg.
  const track = pts.filter((p) => p.leg === g.leg && p.s >= g.s0 - G.chunkM / 2 && p.s <= g.s1 + G.chunkM / 2);
  if (track.length < 2) return null;
  const cx = g.ring.reduce((t, q) => t + q[0], 0) / g.ring.length, cy = g.ring.reduce((t, q) => t + q[1], 0) / g.ring.length;
  let best = null;
  for (const L of lights) {
    if (!L.name || Math.hypot(L.e - cx, L.n - cy) > G.clearRangeNm * NM) continue;
    const ref = bearingTo(cx, cy, L.e, L.n);
    const along = Math.min(Math.abs(diff(ref, course)), Math.abs(diff(ref, course + 180)));
    if (along > G.clearAlongDeg) continue;
    const hb = g.ring.map(([e, n]) => diff(bearingTo(e, n, L.e, L.n), ref));
    const tb = track.map((p) => diff(bearingTo(p.e, p.n, L.e, L.n), ref));
    const hmin = Math.min(...hb), hmax = Math.max(...hb), tmin = Math.min(...tb), tmax = Math.max(...tb);
    let line = null;
    if (tmin - hmax >= G.clearMarginDeg) {
      // The track bears the light more than the danger does: not less than a whole degree past it.
      const brg = Math.ceil(ref + hmax);
      if (diff(ref + tmin, brg) >= 0) line = { brg: norm360(brg), sense: 'NLT', margin: tmin - hmax };
    } else if (hmin - tmax >= G.clearMarginDeg) {
      const brg = Math.floor(ref + hmin);
      if (diff(brg, ref + tmax) >= 0) line = { brg: norm360(brg), sense: 'NMT', margin: hmin - tmax };
    }
    if (!line) continue;
    const score = line.margin + (L.major ? 2 : 0);
    // Drawn from the light past the far end of the stretch it is watched along.
    const len = Math.max(...track.map((p) => Math.hypot(p.e - L.e, p.n - L.n))) + 300;
    if (!best || score > best.score) best = { ...line, score, len, mark: { e: L.e, n: L.n, name: L.name }, s0: track[0].s, s1: track.at(-1).s, leg: g.leg };
  }
  if (!best) return null;
  const { score, margin, ...out } = best;
  void score; void margin;
  return out;
}

/* ── By hand ──────────────────────────────────────────────────────────── */

/**
 * A clearing bearing drawn by hand through a mark and a second point on its line: NMT or NLT so that
 * `safe` (the track nearest the line, or own ship) is on the right side of it.
 */
export function clearingThrough(mark, e, n, safe) {
  const brg = bearingTo(e, n, mark.e, mark.n);
  const side = safe ? diff(bearingTo(safe.e, safe.n, mark.e, mark.n), brg) : -1;
  const len = Math.max(NM, 1.5 * Math.hypot(e - mark.e, n - mark.n));
  return { kind: 'clearing', mark: { e: mark.e, n: mark.n, name: mark.name ?? 'mark' }, brg: Math.round(brg) % 360, sense: side >= 0 ? 'NLT' : 'NMT', len, auto: false };
}

/** Each hand-drawn no-go area a leg's corridor runs into (for the route check). */
export function checkObjects(route, objects, stepM = 40) {
  const out = [];
  const nogos = objects.filter((o) => o.kind === 'nogo' && !o.auto);
  if (!nogos.length || !route) return out;
  const found = new Set();
  for (const p of trackPoints(route, stepM)) {
    const ce = Math.cos(p.c * RAD), cn = -Math.sin(p.c * RAD);
    for (const g of nogos) {
      const key = `${p.leg}:${g.id}`;
      if (found.has(key)) continue;
      for (const off of [-p.xtd, -p.xtd / 2, 0, p.xtd / 2, p.xtd]) {
        const e = p.e + ce * off, n = p.n + cn * off;
        if (inPolygon(g.ring, e, n)) {
          found.add(key);
          out.push({ leg: p.leg, kind: 'nogo', e, n, text: `Leg ${p.leg + 1} ${off === 0 ? 'track' : 'corridor'} runs into no-go area ${g.id}` });
          break;
        }
      }
    }
  }
  return out;
}

/* ── Monitoring ───────────────────────────────────────────────────────── */

/**
 * The alerts the objects raise for her at `pos` (the ECDIS position) with COG/SOG (m/s), the look-ahead
 * minutes and her distance along the route (`along`, null with no route).
 */
export function watchObjects(objects, pos, { cog = 0, sog = 0, minutes = 3, along = null, length = 100, guide = PASSAGE_GUIDE } = {}) {
  const out = [];
  const ahead = Math.max(length, sog * minutes * 60);
  const ue = Math.sin(cog * RAD), un = Math.cos(cog * RAD);
  for (const o of objects) {
    if (o.kind === 'nogo') {
      if (inPolygon(o.ring, pos.e, pos.n)) { out.push({ id: `nogo-in-${o.id}`, level: 'warning', text: `Inside no-go area ${o.id}` }); continue; }
      if (sog < 0.3) continue;
      for (let s = 25; s <= ahead; s += 25) {
        if (inPolygon(o.ring, pos.e + ue * s, pos.n + un * s)) {
          out.push({ id: `nogo-ahead-${o.id}`, level: 'caution', text: `No-go area ${o.id} ahead: ${(s / sog / 60).toFixed(1)} min on this course` });
          break;
        }
      }
    } else if (o.kind === 'abort') {
      if (along === null || o.s === undefined) continue;
      const d = o.s - along;
      if (d > 0 && d < guide.abortWarnNm * NM) out.push({ id: `abort-${o.id}`, level: 'caution', text: `${o.name} in ${(d / NM).toFixed(2)} NM: the last point to turn back or stop` });
    } else if (o.kind === 'clearing') {
      const watched = o.auto ? along !== null && along >= o.s0 && along <= o.s1 : Math.hypot(o.mark.e - pos.e, o.mark.n - pos.n) <= guide.manualRangeNm * NM;
      if (!watched) continue;
      const b = bearingTo(pos.e, pos.n, o.mark.e, o.mark.n);
      const d = diff(b, o.brg);
      if ((o.sense === 'NMT' && d > 0) || (o.sense === 'NLT' && d < 0)) {
        out.push({ id: `clearing-${o.id}`, level: 'warning', text: `Clearing bearing: ${o.mark.name} ${o.sense} ${pad3(o.brg)}°, bears ${pad3(b)}°` });
      }
    }
  }
  return out;
}

/** The abort points passed between two distances along the route. */
export function abortsPassed(objects, from, to) {
  if (from === null || to === null || !(to > from)) return [];
  return objects.filter((o) => o.kind === 'abort' && o.s !== undefined && o.s > from && o.s <= to);
}

/** The objects moved with a rebase of the frame (js/rebase.js `frameShift`). */
export function shiftObjects(objects, T) {
  return objects.map((o) => {
    if (o.kind === 'nogo') return { ...o, ring: o.ring.map(([e, n]) => [T.e(e), T.n(n)]), at: o.at ? { ...o.at, e: T.e(o.at.e), n: T.n(o.at.n) } : o.at };
    if (o.kind === 'abort') return { ...o, e: T.e(o.e), n: T.n(o.n) };
    if (o.kind === 'clearing') return { ...o, mark: { ...o.mark, e: T.e(o.mark.e), n: T.n(o.mark.n) } };
    return o;
  });
}

/** A short line for the object list. */
export function objectLabel(o) {
  if (o.kind === 'nogo') return `No-go ${o.id}`;
  if (o.kind === 'abort') return `${o.name}`;
  return `${o.mark.name} ${o.sense} ${pad3(o.brg)}°`;
}
