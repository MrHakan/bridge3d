/**
 * Steering modes: hand (follow-up), non-follow-up and the autopilot.
 *
 *   · HAND – follow-up: the helm order is a rudder angle; the rudder follows it.
 *   · NFU  – non-follow-up: the rudder moves at its rate while the tiller is held
 *            to port or starboard, and stays where it is when let go.
 *   · AUTO – heading control: the autopilot steers to a set heading within a
 *            rudder limit, and raises an off-heading alert when she does not
 *            come back to it.
 *
 * Kept free of the DOM so node tests can run it. The off-heading limit and
 * time are this exercise's guides, not figures from a heading-control standard.
 */

import { RUDDER_MAX, rudderRate } from './colreg/sim-core.js';

export const STEER_MODES = Object.freeze({
  hand: { label: 'HAND', title: 'Hand steering, follow-up: the rudder follows the helm order' },
  nfu: { label: 'NFU', title: 'Non-follow-up: the rudder moves while the tiller is held, and stays' },
  auto: { label: 'AUTO', title: 'Autopilot: steers to the set heading within the rudder limit' }
});

/** Exercise guides for the autopilot. */
export const STEERING_GUIDE = Object.freeze({
  /** Off-heading alert: further off the set heading than this (°)… */
  offHeadingDeg: 10,
  /** …for this long without turning back towards it (s). */
  offHeadingS: 20,
  /** Rudder limits the autopilot may be set to (°). */
  rudderLimits: Object.freeze([10, 20, 35]),
  defaultLimit: 20
});

const norm360 = (a) => ((a % 360) + 360) % 360;
const norm180 = (a) => norm360(a + 180) - 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * @param {object} own own ship's state (heading, rot in °/s, rudder, helm, spec, handling)
 */
export function createSteering(own) {
  const st = {
    mode: 'hand',
    /** Autopilot: set heading (°) and rudder limit (°). */
    setHeading: Math.round(norm360(own.heading)),
    rudderLimit: STEERING_GUIDE.defaultLimit,
    /** NFU tiller: −1 to port, 0 let go, +1 to starboard. */
    tiller: 0,
    /** Seconds off heading without coming back. */
    offClock: 0,
    get offHeading() { return st.mode === 'auto' && st.offClock >= STEERING_GUIDE.offHeadingS; },
    get error() { return norm180(st.setHeading - own.heading); },

    setMode(mode) {
      if (!STEER_MODES[mode] || mode === st.mode) return;
      if (mode === 'auto') { st.setHeading = Math.round(norm360(own.heading)); st.offClock = 0; }
      // Back to hand: the helm order takes the rudder angle she has, so nothing jumps.
      if (mode === 'hand') own.helm = Math.round(clamp(own.rudder ?? 0, -RUDDER_MAX, RUDDER_MAX));
      if (mode === 'nfu') st.tiller = 0;
      st.mode = mode;
    },
    /** Changes the set heading by delta degrees (autopilot). */
    turnBy(delta) { st.setHeading = norm360(Math.round(st.setHeading + delta)); },
    setTo(deg) { st.setHeading = norm360(Math.round(deg)); },
    setLimit(deg) { st.rudderLimit = clamp(Math.round(deg), 5, RUDDER_MAX); },

    /** Runs before the ship model's step. */
    step(dt) {
      if (st.mode === 'nfu') {
        own.helm = null;
        if (st.tiller) own.rudder = clamp((own.rudder ?? 0) + st.tiller * rudderRate(own.spec.L) * dt, -RUDDER_MAX, RUDDER_MAX);
        return;
      }
      if (st.mode !== 'auto') return;
      // Heading control: rudder against the heading error, eased by the rate of turn
      // she already has. The gains scale with how quickly the hull answers (her
      // tactical-diameter rate of turn), so a big ship is not over-driven.
      const rotMax = own.handling?.rotMax ?? 0.5;
      const err = norm180(st.setHeading - own.heading);
      const rot = own.rot ?? 0;
      const wantRot = clamp(err * 0.06, -0.55 * rotMax, 0.55 * rotMax);
      const order = clamp((wantRot - rot) / rotMax * RUDDER_MAX * 2.2 + err * 0.4, -st.rudderLimit, st.rudderLimit);
      own.helm = order;
      // Off heading: well off, and not turning back towards the set heading.
      const comingBack = Math.sign(rot) === Math.sign(err) && Math.abs(rot) > 0.03;
      st.offClock = Math.abs(err) > STEERING_GUIDE.offHeadingDeg && !comingBack ? st.offClock + dt : 0;
    }
  };
  return st;
}
