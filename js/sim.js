/* ==========================================================================
   Bridge 3D — Simulation session (no DOM)
   --------------------------------------------------------------------------
   Own ship and traffic run on colreg3d's models (sim-core) in fixed 0.25 s
   steps; the display loop asks for `advance(frameDt)` and reads the state.
   ========================================================================== */

import {
  KN, OWN_SHIPS, TELEGRAPH, RUDDER_MAX, makeShipSpec, createOwnShip, stepOwnShip, createTraffic, mulberry32,
  colregEntryId, overGround, underKeel, groundingPoints, shipsCollide, closestApproach
} from './colreg/sim-core.js';
import { norm360 } from './colreg/navigation.js';

export const STEP = 0.25;
export const WARPS = Object.freeze([1, 2, 4, 8, 16]);
export const TRACK_INTERVAL = 10;       // s between past-track points
export const TRACK_POINTS = 1080;       // three hours

export const VISIBILITY = Object.freeze({
  clear: { label: 'Clear', fogNear: 1500, fogFar: 14000, restricted: false, haze: 0 },
  haze: { label: 'Haze — about 2 nm', fogNear: 500, fogFar: 4800, restricted: true, haze: 0.6 },
  fog: { label: 'Fog — about 0.3 nm', fogNear: 30, fogFar: 750, restricted: true, haze: 1 }
});
export const SEA_STATES = Object.freeze({
  calm: { label: 'Calm', chop: 0.35, clouds: 0.2, windKn: 6 },
  moderate: { label: 'Moderate', chop: 1, clouds: 0.45, windKn: 16 },
  rough: { label: 'Rough', chop: 2, clouds: 0.8, windKn: 28 }
});
export const DENSITIES = Object.freeze(['light', 'moderate', 'heavy']);
export const SESSION_DEFAULTS = Object.freeze({ ship: 'container', density: 'moderate', visibility: 'clear', sea: 'moderate' });

const distance = (a, b) => Math.hypot(a.e - b.e, a.n - b.n);

/**
 * @param {{scenario, id:string, label:string}} area from areas.js
 * @param {{ship?:string, density?:string, visibility?:string, sea?:string, seed?:number}} opts
 */
export function createSession(area, opts = {}) {
  const o = { ...SESSION_DEFAULTS, ...opts };
  const seed = (o.seed ?? (Math.random() * 2 ** 31)) >>> 0;
  const scenario = area.scenario;
  const shipDef = OWN_SHIPS[o.ship] ?? OWN_SHIPS.container;
  const spec = makeShipSpec(shipDef.type, mulberry32(seed ^ 0x51f15e), { L: shipDef.L, name: 'Own ship' });
  const own = createOwnShip(spec, scenario.start(spec));
  own.id = -1;
  own.status = 'underway';
  own.entryId = colregEntryId(spec, 'underway');
  const seabed = (e, n) => (scenario.seabedAt ?? scenario.heightAt).call(scenario, e, n);
  own.env = {
    current: scenario.current ?? null,
    windFrom: Math.round(mulberry32(seed ^ 0x3d1)() * 36) * 10 % 360,
    windKn: SEA_STATES[o.sea]?.windKn ?? 0,
    leeway: scenario.leeway !== false,
    depthAt: seabed,
    isLand: (e, n) => scenario.isLand(e, n)
  };
  const traffic = createTraffic(scenario, { seed, density: o.density, own });

  const s = {
    seed, area, scenario, own, traffic, options: o, shipLabel: shipDef.label,
    time: 0, acc: 0, warpIndex: 0, paused: false, result: null,
    vis: VISIBILITY[o.visibility] ?? VISIBILITY.clear, sea: SEA_STATES[o.sea] ?? SEA_STATES.moderate,
    track: [], trackClock: 0, ukc: null, warnings: [], warnClock: 0,
    stats: { distance: 0, closest: Infinity, minUkc: Infinity },
    seabed,
    /** Advance by real elapsed seconds × warp; returns the number of steps run. */
    advance(frameDt) {
      if (s.paused || s.result) return 0;
      s.acc += frameDt * WARPS[s.warpIndex];
      let steps = 0;
      while (s.acc >= STEP && steps < 64) {
        stepOnce(STEP);
        s.acc -= STEP;
        steps++;
        if (s.result) break;
      }
      if (steps >= 64) s.acc = 0;
      return steps;
    },
    step: (dt = STEP) => stepOnce(dt),
    setHelm(deg) { own.helm = Math.max(-RUDDER_MAX, Math.min(RUDDER_MAX, Math.round(deg))); },
    setTelegraph(order) { own.telegraph = Math.max(TELEGRAPH[0].order, Math.min(TELEGRAPH[TELEGRAPH.length - 1].order, order)); },
    setThruster(v) { own.thruster = Math.max(-1, Math.min(1, v)); },
    setWarp(i) { s.warpIndex = Math.max(0, Math.min(WARPS.length - 1, i)); },
    /** Sensor values as the ECDIS would receive them. */
    sensors() {
      const [cog, sog] = overGround(own);
      const [ce, cn] = own.env.current?.(own.e, own.n) ?? [0, 0];
      return {
        hdg: own.heading, cog, sog: sog / KN, stw: own.speed / KN, rot: (own.rot ?? 0) * 60,
        rudder: own.rudder ?? 0, helm: own.helm ?? 0, telegraph: own.telegraph, engine: own.engine ?? 0,
        depth: -seabed(own.e, own.n), ukc: s.ukc?.ukc ?? null,
        set: norm360(Math.atan2(ce, cn) * 180 / Math.PI), drift: Math.hypot(ce, cn) / KN,
        windFrom: own.env.windFrom, windKn: own.env.windKn
      };
    },
    /** CPA/TCPA of every live target against own ship. */
    targets() {
      return traffic.ships.filter((t) => t.alive !== false).map((t) => {
        const { cpa, tcpa } = closestApproach(own, t);
        const [cog, sog] = overGround(t);
        return { id: t.id, ship: t, e: t.e, n: t.n, heading: t.heading, cog, sog: sog / KN, range: distance(own, t), cpa, tcpa };
      });
    }
  };

  function remember(ship) {
    const p = ship.prev ?? (ship.prev = { e: 0, n: 0, heading: 0 });
    p.e = ship.e; p.n = ship.n; p.heading = ship.heading;
  }

  function stepOnce(dt) {
    const e0 = own.e, n0 = own.n;
    remember(own);
    for (const t of traffic.ships) remember(t);
    stepOwnShip(own, dt);
    traffic.step(dt, own);
    s.time += dt;
    s.stats.distance += Math.hypot(own.e - e0, own.n - n0);
    s.trackClock += dt;
    if (s.trackClock >= TRACK_INTERVAL || !s.track.length) {
      s.trackClock = 0;
      s.track.push({ e: own.e, n: own.n, t: s.time });
      if (s.track.length > TRACK_POINTS) s.track.shift();
    }
    for (const t of traffic.ships) {
      const d = distance(own, t);
      if (d < s.stats.closest) s.stats.closest = d;
      if (d < (own.spec.L + t.spec.L) / 2 + 30 && shipsCollide(own, t)) return finish('collision', `Collision with ${t.spec.name}.`);
    }
    const aground = groundingPoints(own, scenario.isLand);
    if (aground.length) return finish('grounding', `Aground — ${aground.join(' and ')} on the shore.`);
    const keel = underKeel(own, seabed);
    s.ukc = keel;
    s.stats.minUkc = Math.min(s.stats.minUkc, keel.ukc);
    if (keel.ukc <= 0) return finish('grounding', `Touched bottom in ${keel.depth.toFixed(1)} m of water (draught ${own.spec.T} m).`);
    s.warnClock += dt;
    if (s.warnClock >= 1) { s.warnClock = 0; s.warnings = scenario.warnings(own) ?? []; }
    if (scenario.done(own)) finish('success', `${area.label}: transit complete.`);
    return null;
  }

  function finish(kind, text) {
    s.result = { kind, text, time: s.time };
    if (kind !== 'success') { own.speed = 0; own.rot = 0; }
    return s.result;
  }

  return s;
}
