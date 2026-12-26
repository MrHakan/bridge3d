/* The wheelhouse poster (IMO Res. A.601(15), Appendix 1): the own ship's particulars and her
   manoeuvring characteristics, from trials run on this simulator's own ship model
   (js/colreg/sim-core.js stepOwnShip, or the MMG model when she runs on it: js/mmg.js) in deep, calm water
   with no wind or current. No DOM. */

import { KN, NM, TELEGRAPH, RUDDER_MAX, createOwnShip, stepOwnShip, rudderRate } from './colreg/sim-core.js';

/** Trial step (s), the longest trial (s), and the speed (kn) a coasting stop is timed to. */
export const POSTER_GUIDE = Object.freeze({ dt: 0.5, maxS: 3600, coastKn: 2, trackEveryS: 10, trackEveryDeg: 10 });

const ahead = (order) => TELEGRAPH.find((t) => t.order === order);

/**
 * A fresh ship on the trial ground: heading north from the origin, at the order's steady speed. With a
 * hull model (`model`, a factory of step functions: js/sim.js `hull.trial`) she runs up to it first (her
 * speed for an order is the model's own); `st.step` steps her.
 */
function trialShip(spec, order, model = null) {
  const st = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: order });
  st.env = null;
  st.step = model ? model() : stepOwnShip;
  if (model && order !== 0) {
    st.helm = 0;
    let was = -1;
    for (let t = 0; t < 3000 && Math.abs(st.speed - was) > 1e-5; t += POSTER_GUIDE.dt) { was = st.speed; st.step(st, POSTER_GUIDE.dt); }
    Object.assign(st, { e: 0, n: 0, heading: 0, rot: 0 });
  }
  return st;
}

/**
 * A turning circle: from the order's steady speed, the helm hard over to `side` (+1 starboard, −1 port).
 * Advance and transfer when she has turned 90°, the tactical diameter at 180°, the times to 90°, 180° and
 * 360°, her speed after 360° and her highest rate of turn (°/s), and her track ([lateral, ahead] m, to
 * starboard positive whichever way she turns), with where she was at 90° and 180°.
 */
export function turningTrial(spec, order = 4, side = 1, model = null) {
  const { dt, maxS, trackEveryS } = POSTER_GUIDE;
  const st = trialShip(spec, order, model);
  st.helm = side * RUDDER_MAX;
  const out = { order, side, speed0: st.speed / KN, advance: null, transfer: null, tactical: null, t90: null, t180: null, t360: null, rotMax: 0, speedKn: null, at90: null, at180: null, track: [[0, 0]] };
  let turned = 0, last = st.heading, t = 0, nextTrack = trackEveryS, nextTurn = POSTER_GUIDE.trackEveryDeg;
  while (t < maxS && out.t360 === null) {
    st.step(st, dt);
    t += dt;
    turned += Math.abs((((st.heading - last) % 360) + 540) % 360 - 180);
    last = st.heading;
    out.rotMax = Math.max(out.rotMax, Math.abs(st.rot));
    if (out.t90 === null && turned >= 90) { out.t90 = t; out.advance = st.n; out.transfer = side * st.e; out.at90 = [side * st.e, st.n]; }
    if (out.t180 === null && turned >= 180) { out.t180 = t; out.tactical = side * st.e; out.at180 = [side * st.e, st.n]; }
    if (turned >= 360) { out.t360 = t; out.speedKn = st.speed / KN; }
    // A point every trackEveryS, and every POSTER_GUIDE.trackEveryDeg she turns: a small craft's circle, round.
    if (t >= nextTrack || turned >= nextTurn) {
      out.track.push([side * st.e, st.n]);
      nextTrack = t + trackEveryS;
      nextTurn = turned + POSTER_GUIDE.trackEveryDeg;
    }
  }
  out.track.push([side * st.e, st.n]);
  return out;
}

/**
 * Stopping from the order's steady speed: `to` the telegraph order then given (−3 full astern for the
 * crash stop, 0 for the engine stopped), the helm amidships. Head reach (along her first heading), the
 * lateral deviation, the track reach, the time, and the heading change when she stops through the water
 * (with the engine stopped, when she has slowed to POSTER_GUIDE.coastKn).
 */
export function stoppingTrial(spec, order = 4, to = -3, model = null) {
  const { dt, maxS, coastKn, trackEveryS } = POSTER_GUIDE;
  const st = trialShip(spec, order, model);
  st.helm = 0;
  st.telegraph = to;
  const stopAt = to === 0 ? coastKn * KN : 0;
  const out = { order, to, speed0: st.speed / KN, headReach: null, lateral: null, trackReach: 0, time: null, headingChange: null, track: [[0, 0]], done: false };
  let t = 0, nextTrack = trackEveryS, pe = 0, pn = 0;
  while (t < maxS) {
    st.step(st, dt);
    t += dt;
    out.trackReach += Math.hypot(st.e - pe, st.n - pn);
    pe = st.e; pn = st.n;
    if (t >= nextTrack) { out.track.push([st.e, st.n]); nextTrack += trackEveryS; }
    if (st.speed <= stopAt) { out.done = true; break; }
  }
  out.track.push([st.e, st.n]);
  Object.assign(out, { headReach: st.n, lateral: st.e, time: t, headingChange: (((st.heading + 180) % 360) + 360) % 360 - 180 });
  return out;
}

/** Time (s) and distance (m) from rest to 90 % of the order's steady speed. */
export function accelerationTrial(spec, order = 4, model = null) {
  const { dt, maxS } = POSTER_GUIDE;
  const st = trialShip(spec, 0, model);
  st.telegraph = order;
  const want = 0.9 * (model ? trialShip(spec, order, model).speed : ahead(order).frac * spec.maxSpeedKn * KN);
  let t = 0, run = 0;
  while (t < maxS && st.speed < want) { st.step(st, dt); t += dt; run += st.speed * dt; }
  return { order, time: t, distance: run, done: st.speed >= want };
}

/**
 * Everything on her poster: the telegraph's steady speeds, turning circles from full and half ahead
 * to both sides, the crash stops from full and half ahead, the engine stopped from full ahead, the
 * acceleration to full, and the steering gear's figures (SOLAS II-1/29.3.2: 35° one side to 30° the
 * other within 28 s).
 */
export function wheelhousePoster(spec, model = null) {
  const h = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 0 }).handling;
  const speeds = TELEGRAPH.filter((t) => t.order !== 0).map((t) => ({
    order: t.order, label: t.label, kn: model ? trialShip(spec, t.order, model).speed / KN : t.frac * spec.maxSpeedKn
  }));
  const turns = [];
  for (const order of [4, 3]) for (const side of [1, -1]) turns.push(turningTrial(spec, order, side, model));
  return {
    speeds,
    turns,
    crash: [stoppingTrial(spec, 4, -3, model), stoppingTrial(spec, 3, -3, model)],
    coast: stoppingTrial(spec, 4, 0, model),
    accel: accelerationTrial(spec, 4, model),
    steering: { hardOverS: (RUDDER_MAX + 30) / rudderRate(spec.L), rudderMax: RUDDER_MAX, limitS: 28 },
    twin: !!h.twin,
    reversalS: h.reversal
  };
}

// The trials depend only on the ship and her hull model: one set per spec and model.
const trials = new WeakMap();
/** Her poster on the hull model she runs on (js/sim.js `hull`), run once: the dialog's and the one in the 3D wheelhouse. */
export function posterOf(spec, hull = null) {
  const key = hull?.trial ? 'mmg' : 'steering', set = trials.get(spec) ?? trials.set(spec, {}).get(spec);
  return set[key] ??= wheelhousePoster(spec, hull?.trial ?? null);
}

/** Metres as cables (tenths of a nautical mile) and ship lengths, the poster's units. */
export const cables = (m) => m / (NM / 10);
