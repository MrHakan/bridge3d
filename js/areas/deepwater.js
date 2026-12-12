/* ==========================================================================
   Bridge 3D — The fictional strait's bank and deep-water routes
   --------------------------------------------------------------------------
   colreg3d's strait shelves evenly from its shores to 40 m. Bridge 3D lays a
   bank across its widest reach, south of the bridge: 17 m over its crest, outside two
   deep-water routes dredged to 24 m along the traffic lanes. A loaded
   Suezmax (16.4 m) has the routes and nothing else; the other ships of the
   exercise (a loaded 220 m container ship draws 9.9 m) cross the bank
   anywhere.

   The bank is this simulator's: it changes the scenario's seabed (heightAt)
   for the 3D world, the sounder and the keel, and the chart is built from
   the same function (scripts/build-areas.mjs), so they agree.
   ========================================================================== */

import { STRAIT } from '../colreg/sim-core.js';

export const DEEP_WATER = Object.freeze({
  /** The bank's crest along the strait (northings, m); it rises and falls over `taper` m beyond. */
  n0: -3000, n1: -400, taper: 600,
  /** Least depth over the bank, outside the routes (m below chart datum). */
  bankM: 17,
  /** The routes' maintained depth (m): dredged through the bank. */
  routeM: 24,
  /** A route's centre line and half-width as fractions of the lane's half-width from the separation line. */
  k: 0.45, halfK: 0.24,
  /** Side slope of the dredged cut: from the route's limit to the bank's depth over this distance (m). */
  edge: 60,
  /** The charted routes run this far beyond the bank's crest each way (m), over the tapers. */
  chartBeyond: 700
});

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How much of the bank lies at northing `n`: 1 over its crest, easing to 0 over the tapers. */
export function bankWeight(n) {
  const D = DEEP_WATER;
  return smooth(D.n0 - D.taper, D.n0, n) * (1 - smooth(D.n1, D.n1 + D.taper, n));
}

/** A route's half-width (m) at northing `n`. */
export const routeHalf = (n) => DEEP_WATER.halfK * STRAIT.laneHalf(n);

/** A route's centre line at northing `n`: east of the separation line northbound, west southbound. */
export const routeCentre = (n, dir) => STRAIT.centre(n) + dir * DEEP_WATER.k * STRAIT.laneHalf(n);

/** 1 within a deep-water route, 0 outside its dredged cut. */
export function inRoute(e, n) {
  const half = routeHalf(n);
  const d = Math.min(Math.abs(e - routeCentre(n, 1)), Math.abs(e - routeCentre(n, -1)));
  return 1 - smooth(half, half + DEEP_WATER.edge, d);
}

/**
 * The seabed with the bank: `heightAt(e, n)` (m, negative under water) raised to the bank's depth,
 * or the routes' within them, where it is deeper; the land and the shallows inshore of the bank's
 * depth are as they were.
 */
export function withBank(heightAt) {
  const D = DEEP_WATER;
  return (e, n) => {
    const h = heightAt(e, n);
    if (h >= 0) return h;
    const w = bankWeight(n);
    if (w <= 0) return h;
    const r = inRoute(e, n);
    const floor = -(D.routeM * r + D.bankM * (1 - r));
    return h + (Math.max(h, floor) - h) * w;
  };
}

/**
 * The routes as the chart gives them: for each direction the centre line (in the direction of
 * traffic flow) and the two limits, as flat [e, n, …] lists every `step` m, with the depth.
 */
export function deepWaterRoutes(step = 200) {
  const D = DEEP_WATER;
  const n0 = D.n0 - D.chartBeyond, n1 = D.n1 + D.chartBeyond;
  const along = (fn) => {
    const pts = [];
    for (let n = n0; n <= n1 + 1e-6; n += step) pts.push(Math.round(fn(n)), n);
    return pts;
  };
  const reverse = (flat) => {
    const out = [];
    for (let i = flat.length - 2; i >= 0; i -= 2) out.push(flat[i], flat[i + 1]);
    return out;
  };
  return [1, -1].map((dir) => {
    const centre = along((n) => routeCentre(n, dir));
    const limits = [along((n) => routeCentre(n, dir) - routeHalf(n)), along((n) => routeCentre(n, dir) + routeHalf(n))];
    return { direction: dir > 0 ? 'north' : 'south', line: dir > 0 ? centre : reverse(centre), limits, depth: D.routeM };
  });
}

/** Whether (e, n) lies within a deep-water route as charted (over the bank and its tapers). */
export function inDeepWaterRoute(e, n) {
  const D = DEEP_WATER;
  if (n < D.n0 - D.chartBeyond || n > D.n1 + D.chartBeyond) return false;
  const half = routeHalf(n);
  return Math.abs(e - routeCentre(n, 1)) <= half || Math.abs(e - routeCentre(n, -1)) <= half;
}

/** colreg3d's strait with the bank under it and its deep-water routes. */
export function withDeepWater(scenario) {
  return Object.freeze({ ...scenario, heightAt: withBank(scenario.heightAt.bind(scenario)), deepWater: deepWaterRoutes() });
}
