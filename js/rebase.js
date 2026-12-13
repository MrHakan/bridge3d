/* ==========================================================================
   Bridge 3D — Moving the session's frame with the ship (re-origin)
   --------------------------------------------------------------------------
   Every position in a session is metres east and north of an origin on a
   local projection (js/chart/geo.js), true to a few tenths of a percent for
   some tens of kilometres round it. On a passage longer than that the origin
   moves: once own ship is `radiusM` from it, a new origin is taken near her
   and every position the session holds is carried into the new frame
   (`frameShift`). Nothing moves on the Earth; only the numbers change.

   A position is an object with numeric `e` and `n`, a velocity one with `ve`
   and `vn`, and a few fields of the traffic hold [e, n] pairs or lists of
   them (`PAIR_KEYS`). `shiftDeep` finds them all under the roots it is given,
   each object once (`seen`), so a route that two ships share moves once.
   ========================================================================== */

import { createProjection, frameShift } from './chart/geo.js';

export const REBASE_GUIDE = Object.freeze({
  /** Own ship's distance from the origin (m) that moves the frame: 10 nm. */
  radiusM: 18520,
  /** The new origin's latitude and longitude, to this grid (deg): the same frame for every ship there. */
  gridDeg: 1 / 12,
  /** No frame nearer a pole than this latitude (deg), where a degree of longitude is next to no metres. */
  maxLat: 80
});

/** Fields that hold an [e, n] pair or a list of them, and those that hold a velocity pair. */
const PAIR_KEYS = new Set(['route', 'departRoute', 'trail', 'prev']);
const VELOCITY_PAIR_KEYS = new Set(['drift']);
/** Fields that lead out of the state being moved: the ship's build, the area's data and the recorder. */
const SKIP = new Set(['spec', 'static', 'env', 'handling', 'record', 'area', 'scenario', 'chart']);

/**
 * The frame a rebase moves to from own ship's latitude and longitude: its origin on the guide's grid.
 * Null for a position or grid that is not a number, a latitude (hers or the frame's) past the guide's
 * `maxLat`, or a longitude more than 540° either way.
 */
export function rebaseFrame(lat, lon, gridDeg = REBASE_GUIDE.gridDeg) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !(gridDeg > 0) || !Number.isFinite(gridDeg)) return null;
  // Her latitude and the frame's both, and a longitude within a turn of the date line either side.
  if (Math.abs(lat) > REBASE_GUIDE.maxLat || Math.abs(lon) > 540) return null;
  const snap = (v) => Math.round(v / gridDeg) * gridDeg;
  const lat0 = snap(lat), lon0 = snap(lon);
  return Math.abs(lat0) > REBASE_GUIDE.maxLat || !Number.isFinite(lon0) ? null : createProjection(lat0, lon0);
}

/**
 * Carries every position under `roots` from frame `T` was made from into the one it was made for.
 * Pass the same `seen` to every call of one rebase.
 */
export function shiftDeep(root, T, seen = new WeakSet()) {
  const pair = (p, velocity) => {
    if (seen.has(p) || typeof p[0] !== 'number') return;
    seen.add(p);
    if (velocity) { p[0] *= T.sx; p[1] *= T.sy; } else { p[0] = T.e(p[0]); p[1] = T.n(p[1]); }
  };
  const pairs = (a, velocity) => {
    if (typeof a[0] === 'number') return pair(a, velocity);
    if (seen.has(a)) return;
    seen.add(a);
    for (const p of a) if (Array.isArray(p)) pair(p, velocity);
  };
  const walk = (x) => {
    if (!x || typeof x !== 'object' || seen.has(x) || ArrayBuffer.isView(x)) return;
    seen.add(x);
    if (x instanceof Map || x instanceof Set) { for (const v of x.values()) walk(v); return; }
    if (Array.isArray(x)) { for (const v of x) walk(v); return; }
    if (typeof x.e === 'number' && typeof x.n === 'number') { x.e = T.e(x.e); x.n = T.n(x.n); }
    if (typeof x.ve === 'number' && typeof x.vn === 'number') { x.ve *= T.sx; x.vn *= T.sy; }
    for (const k of Object.keys(x)) {
      if (SKIP.has(k)) continue;
      const v = x[k];
      if (Array.isArray(v) && PAIR_KEYS.has(k)) pairs(v, false);
      else if (Array.isArray(v) && VELOCITY_PAIR_KEYS.has(k)) pairs(v, true);
      else walk(v);
    }
  };
  walk(root);
  return seen;
}
