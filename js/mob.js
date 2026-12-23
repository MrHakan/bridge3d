/* ==========================================================================
   Man overboard: the person in the water, the bridge's MOB mark, the turn she
   makes back to the person, and the rescue boat that brings the person home.
   DOM-free; the session steps it (js/sim.js).

   · createMob()        – the drill, stepped on simulation time
   · classifyTurn()     – which recovery turn a heading trace is (IAMSAR Vol. III)
   · MOB_GUIDE          – the figures used, with their source

   The turns, as IAMSAR Vol. III describes them:
   · Williamson: rudder hard over to the side of the person; 60° off the
     original course, hard over to the other side; 20° short of the reciprocal,
     midships, and steady on the reciprocal. Back along her own track.
   · Anderson (single turn): rudder hard over to the side of the person; 250°
     off the original course, midships and stop. The quickest return.
   · Scharnow: rudder hard over; 240° off the original course, hard over to the
     other side; 20° short of the reciprocal, midships. Back along her own track
     further astern: for a person missed some time ago, not seen going over.
   ========================================================================== */

import { mulberry32 } from './colreg/sim-core.js';

const NM = 1852;
const KN = NM / 3600;
const RAD = Math.PI / 180;
const norm360 = (a) => ((a % 360) + 360) % 360;
const angleDelta = (from, to) => ((to - from) % 360 + 540) % 360 - 180;

export const MOB_GUIDE = Object.freeze({
  /** A drill's person goes over the side between these run times (s): the exercise's choice. */
  fallS: [90, 240],
  /** Where along the hull from amidships (× L, + forward) and how far off her side (m) the person lands. */
  fallAlong: 0.15, fallOffM: 3,
  /** The person drifts with the current and downwind at this share of the wind plus a constant (kn):
   *  the exercise's figure, of the order of IAMSAR's leeway for a person in the water. */
  leewayWind: 0.011, leewayKn: 0.07,
  /** The aft part of the hull where the propeller is (× L from the stern): a person there is run over. */
  propellerFrac: 0.25,
  /** A rescue boat is ready for launching this long after the alarm: the exercise takes the full
   *  5 minutes SOLAS III/14 allows. */
  readyS: 300,
  /** Lowering and letting go, after the order (s): the exercise's figure. */
  lowerS: 60,
  /** She launches only with the ship making no more than this through the water, ahead or astern
   *  (kn; SOLAS III/17.3: a rescue boat launched with the ship making headway of up to 5 kn in calm
   *  water; applied astern too). */
  launchMaxKn: 5,
  /** The boat's speed through the water (kn; the LSA Code asks 6 kn for a rescue boat). */
  boatKn: 6,
  /** The boat is alongside the person within this distance (m), and takes this long to get them in (s). */
  pickupM: 6, pickupS: 60,
  /** Back alongside the ship within this distance of her side (m), hooked on and hoisted in this time (s). */
  alongsideM: 8, hoistS: 120,
  /** Of that, sliding in under the falls and hooking on (s); and on its way back it comes up her side from this far
   *  astern of the falls and this far out (m), unless she makes more way than this (m/s). */
  hookS: 12, laneAsternM: 24, laneOutM: 9, laneMs: 1.5,
  /** The recovery should be complete within this time of the fall (s): the exercise's guide. */
  recoverGuideS: 1800,
  /** Not recovered after this long (s), the person is lost: the exercise's limit. */
  giveUpS: 3600,
  /** The MOB mark should be put in within this time of the report (s): the exercise's guide. */
  markGuideS: 30,
  /** The rudder should go over to the person's side within this time of the report (s), by at least this much (°). */
  rudderGuideS: 15, rudderDeg: 20
});

/** The swing (°) that tells the side of the turn, and the most an Anderson turn swings (°). */
const SIDE_DEG = 45, ANDERSON_MAX = 310;
/** An Anderson turn is done when the helm has been within 10° of midships this long (s). */
const ANDERSON_QUIET_S = 15;

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Where her rescue boat hangs: abreast of midships, 2 m off her side (+1 starboard, −1 port). */
export function davitAt(own, side) {
  const h = own.heading * RAD, off = side * (own.spec.B / 2 + 2);
  return { e: own.e + Math.cos(h) * off, n: own.n - Math.sin(h) * off };
}

/** Its place and heading before a step, kept for the 3D window, which draws what moves between two steps. */
export function keepPose(o) {
  const p = o.pose0 ?? (o.pose0 = { e: 0, n: 0, heading: 0 });
  p.e = o.e; p.n = o.n; p.heading = o.heading ?? 0;
}

/**
 * One step of a rescue boat `b` {e, n, heading, speed} towards `target`: it steers for it, slowing in the
 * last boat length, and the current carries it too. It gathers way and turns as a boat does: up to 18° a second
 * with way on it, easing onto its heading. Coming `home` to a ship with way on it keeps up with
 * her: never slower than she is, plus a margin.
 */
export function runBoat(b, target, own, dt, env = {}, home = false) {
  const de = target.e - b.e, dn = target.n - b.n;
  const off = angleDelta(b.heading, norm360(Math.atan2(de, dn) / RAD));
  b.heading = norm360(b.heading + Math.max(-18, Math.min(18, off * 0.9)) * Math.min(1, 0.35 + Math.abs(b.speed) / 2) * dt);
  const least = home ? Math.max(0.5, Math.abs(own.speed) + 0.5) : 0.5;
  // Half its speed until it points where it is going.
  const want = Math.min(MOB_GUIDE.boatKn * KN * (Math.abs(off) > 50 ? 0.5 : 1), Math.max(least, Math.hypot(de, dn) / 8));
  b.speed += Math.max(-1.2 * dt, Math.min(0.8 * dt, want - b.speed));
  const [ce, cn] = env.current?.(b.e, b.n) ?? [0, 0];
  b.e += (Math.sin(b.heading * RAD) * b.speed + ce) * dt;
  b.n += (Math.cos(b.heading * RAD) * b.speed + cn) * dt;
}

/** The last of its way off alongside, over a second or so. */
export function coast(b, dt) {
  b.speed = Math.max(0, b.speed - 1.2 * dt);
  b.e += Math.sin(b.heading * RAD) * b.speed * dt; b.n += Math.cos(b.heading * RAD) * b.speed * dt;
}

/**
 * Where the boat steers on its way back to the falls at `davit` on `side`: out to a point off her quarter, then up along
 * her side, so that it comes alongside heading as she does. Straight for them when she has way on.
 */
export function homeward(b, own, davit, side) {
  const G = MOB_GUIDE, h = own.heading * RAD, s = Math.sin(h), c = Math.cos(h);
  if (Math.abs(own.speed ?? 0) > G.laneMs) return davit;
  const place = (along, out) => ({ e: davit.e + s * along + c * out * side, n: davit.n + c * along - s * out * side });
  const along = (b.e - davit.e) * s + (b.n - davit.n) * c, out = ((b.e - davit.e) * c - (b.n - davit.n) * s) * side;
  if (!b.lane) {
    const at = place(-G.laneAsternM, G.laneOutM);
    b.lane = Math.hypot(at.e - b.e, at.n - b.n) < 7 || along < -G.laneAsternM && Math.abs(out) < G.laneOutM;
    if (!b.lane) return at;
  }
  return place(Math.min(0, along + 11), 0);
}

/** The boat alongside, `time` into its hoist: it slides in under the falls from where it was, turning to lie as she does. */
export function hookOn(b, own, davit, side, time) {
  const h = own.heading * RAD, s = Math.sin(h), c = Math.cos(h);
  b.hook ??= { along: (b.e - davit.e) * s + (b.n - davit.n) * c, out: ((b.e - davit.e) * c - (b.n - davit.n) * s) * side, turn: angleDelta(own.heading, b.heading) };
  const k = hookLeft(b, time), along = b.hook.along * k, out = b.hook.out * k * side;
  b.e = davit.e + s * along + c * out; b.n = davit.n + c * along - s * out; b.heading = norm360(own.heading + b.hook.turn * k);
}
/** How much of that slide is left (1..0). */
export function hookLeft(b, time) {
  const t = Math.max(0, Math.min(1, (time - (b.at - MOB_GUIDE.hoistS)) / MOB_GUIDE.hookS));
  return b.state === 'hoisting' && b.hook ? 1 - t * t * (3 - 2 * t) : 0;
}

/**
 * Which recovery turn a heading trace shows.
 * @param {{t:number, heading:number, rudder:number}[]} trace from the report on
 * @param {number} h0 the heading when the person went over
 * @returns {{kind:'williamson'|'anderson'|'scharnow'|'other'|'none', side:number, counterAt:number|null, turned:number, label:string}}
 *   side +1 starboard, −1 port; counterAt the swing (°) when the rudder went the other way; turned the net change
 */
export function classifyTurn(trace, h0) {
  let c = 0, prev = h0, side = 0, peak = 0, top = 0, counterAt = null, turned = 0, quietFrom = null, last = null;
  const out = (kind, label) => ({ kind, side, counterAt, turned, label });
  const anderson = () => out('anderson', `Anderson turn (${Math.round(peak)}° one way)`);
  // The helm order when the trace has it (the rudder lags the order, more on a big ship).
  const order = (p) => p.helm ?? p.rudder;
  // One turn of about 250°, the helm the other way at most to check the swing.
  const andersonLike = () => peak >= 200 && peak <= ANDERSON_MAX && (counterAt === null || counterAt >= 200);
  // Each turn is done, and latched, when she has made it: what she does after it (a lee, the boat,
  // stopping) is not part of it.
  for (const p of trace) {
    c += angleDelta(prev, p.heading);
    prev = p.heading;
    // The side is the way she really turns: a brief start the other way, or the end of an
    // alteration the person fell in, does not fix it.
    if (!side && Math.abs(c) >= SIDE_DEG) side = Math.sign(c);
    if (!side) continue;
    turned = side * c;
    // The most she has swung, the counter or not: a Scharnow comes back from it.
    top = Math.max(top, turned);
    last = p;
    if (counterAt === null) {
      peak = Math.max(peak, turned);
      if (Math.sign(order(p)) === -side && Math.abs(order(p)) >= 10 && peak >= 20) counterAt = peak;
    }
    if (counterAt !== null && Math.abs(angleDelta(180, norm360(turned))) <= 35) {
      // Williamson: swung back across the original heading to the reciprocal on the other side.
      if (turned < 0 && counterAt >= 40 && counterAt <= 90) return out('williamson', `Williamson turn (other way at ${Math.round(counterAt)}°)`);
      // Scharnow: on round, and back to the reciprocal from beyond it.
      if (turned > 0 && turned <= top - 20 && counterAt >= 200 && counterAt <= 290) return out('scharnow', `Scharnow turn (other way at ${Math.round(counterAt)}°)`);
    }
    // Anderson: done once the helm is near midships for a while, or the engine is stopped.
    if (andersonLike()) {
      const quiet = Math.abs(order(p)) <= 10;
      const against = Math.sign(order(p)) === -side && Math.abs(order(p)) >= 10;
      quietFrom = quiet ? quietFrom ?? p.t : null;
      // Stop with the helm hard over the other way, or once she is swinging back, is a Scharnow coming
      // back, not an Anderson done.
      if ((p.stop && !against && turned > top - 10) || (quiet && p.t - quietFrom >= ANDERSON_QUIET_S)) return anderson();
    }
  }
  if (!side || peak < SIDE_DEG) return out('none', 'No turn');
  // Cut short with the helm still hard over the other way (a Scharnow's counter, not a check of the
  // swing), it is not an Anderson.
  const cut = last && Math.sign(order(last)) === -side && Math.abs(order(last)) >= MOB_GUIDE.rudderDeg;
  if (andersonLike() && !cut) return anderson();
  if (counterAt === null && peak > ANDERSON_MAX) return out('other', `A round turn of ${Math.round(peak)}°`);
  return out('other', counterAt === null ? `A turn of ${Math.round(peak)}° one way` : `A turn the other way at ${Math.round(counterAt)}°`);
}

/**
 * The drill. `session.mob`: plain objects the views and (later) the network read:
 *   state      'idle' | 'overboard' | 'recovered' | 'lost'
 *   person     {e, n, heading, speed, inBoat, aboard} once over the side
 *   lifebuoy   {e, n} thrown by the lookout at the report
 *   boat       {e, n, heading, speed, state} state 'stowed' | 'lowering' | 'out' | 'pickup' | 'returning' | 'hoisting' | 'aboard'
 *   mark       {e, n, t} the MOB mark the bridge put in, or null
 *   side       +1 starboard, −1 port
 * @param {{seed:number, drill?:boolean, own:object, record?:object, clock?:() => number, steerMode?:() => string}} o
 *   clock: the run time (s); steerMode: 'hand', 'nfu' or 'auto' (the autopilot's rudder orders are not the trainee's)
 */
export function createMob({ seed, drill = false, own, record = null, clock = () => 0, steerMode = () => 'hand' }) {
  const rng = mulberry32((seed ^ 0x30b) >>> 0);
  const fallAt = drill ? MOB_GUIDE.fallS[0] + (MOB_GUIDE.fallS[1] - MOB_GUIDE.fallS[0]) * rng() : null;
  const drillSide = rng() < 0.5 ? 1 : -1;
  const trace = [];
  const m = {
    state: 'idle', drill, fallAt, side: 0, reportAt: null, h0: null,
    person: null, lifebuoy: null, mark: null,
    boat: { e: own.e, n: own.n, heading: own.heading, speed: 0, state: 'stowed', at: 0, readyAt: null, launchAt: null },
    recoveredAt: null, lostText: null,
    /** The trainee's first rudder order of at least MOB_GUIDE.rudderDeg after the report: {t, side}. */
    firstRudder: null,
    /** The helm order already on (at the report, or when the autopilot was left): not an order for the person. */
    baseHelm: null,
    /** Lowered and holding on the falls: the ship is making too much way to let go (kn), or null. */
    falls: null,
    /** Someone goes over the side now: +1 starboard, −1 port (an instructor's inject, or the drill). */
    start({ side = 1, time = clock() } = {}) {
      if (m.state !== 'idle') return false;
      m.side = side >= 0 ? 1 : -1;
      const h = own.heading * RAD, along = MOB_GUIDE.fallAlong * own.spec.L, off = m.side * (own.spec.B / 2 + MOB_GUIDE.fallOffM);
      const e = own.e + Math.sin(h) * along + Math.cos(h) * off, n = own.n + Math.cos(h) * along - Math.sin(h) * off;
      m.person = { e, n, heading: own.heading, speed: 0, inBoat: false, aboard: false };
      m.lifebuoy = { e: e - Math.sin(h) * 12, n: n - Math.cos(h) * 12 };
      m.state = 'overboard';
      m.fallTime = time;
      m.reportAt = time;
      m.h0 = own.heading;
      m.baseHelm = steerMode() === 'auto' ? Math.round(own.rudder ?? 0) : own.helm ?? own.rudder ?? 0;
      m.boat.readyAt = time + MOB_GUIDE.readyS;
      // The lookout's report; the MOB alarm itself is the bridge's alert (recorded once, by BAM).
      record?.event(time, 'note', `Man overboard, ${m.side > 0 ? 'starboard' : 'port'} side! (lookout)`);
      return true;
    },
    /** The MOB button: the ship's position now, as the GNSS receiver and ECDIS keep it. */
    markPosition(time = clock()) {
      if (m.mark) return false;
      m.mark = { e: own.e, n: own.n, t: time };
      record?.event(time, 'note', 'MOB mark put in.');
      return true;
    },
    /** Why the boat cannot be launched now, or null. */
    launchBlocked(stwKn) {
      if (m.state !== 'overboard') return 'Nobody is in the water';
      if (m.boat.state !== 'stowed') return 'The rescue boat is already away';
      if (Math.abs(stwKn) > MOB_GUIDE.launchMaxKn) return `Too fast to launch: ${Math.abs(stwKn).toFixed(1)} kn through the water (at most ${MOB_GUIDE.launchMaxKn} kn, SOLAS III/17.3)`;
      return null;
    },
    /** The order to launch the rescue boat; returns the reason when it cannot go. */
    launch(time = clock(), stwKn = own.speed / KN) {
      const why = m.launchBlocked(stwKn);
      if (why) return why;
      const b = m.boat;
      b.state = 'lowering';
      b.launchAt = Math.max(time + MOB_GUIDE.lowerS, b.readyAt ?? time);
      b.side = m.side;
      record?.event(time, 'note', `Rescue boat ordered away (in the water in ${mmss(b.launchAt - time)}).`);
      return null;
    },
    /** A line for the bridge: where the drill stands. */
    status(time) {
      if (m.state === 'idle') return '';
      if (m.state === 'recovered') return `Person recovered at ${mmss(m.recoveredAt - m.fallTime)} after the fall.`;
      if (m.state === 'lost') return m.lostText;
      const b = m.boat, d = Math.hypot(b.e - m.person.e, b.n - m.person.n);
      switch (b.state) {
        case 'stowed': return `Person in the water ${mmss(time - m.fallTime)}. Rescue boat ${time >= b.readyAt ? 'ready' : `ready in ${mmss(b.readyAt - time)}`}.`;
        case 'lowering': return m.falls !== null
          ? `Rescue boat holding on the falls: ${m.falls.toFixed(1)} kn through the water, take the way off (at most ${MOB_GUIDE.launchMaxKn} kn).`
          : `Rescue boat lowering: in the water in ${mmss(Math.max(0, b.launchAt - time))}.`;
        case 'out': return `Rescue boat on the way: ${Math.round(d)} m to the person.`;
        case 'pickup': return 'Rescue boat alongside the person: getting them in.';
        case 'returning': {
          const v = Math.abs(own.speed) / KN;
          if (v >= MOB_GUIDE.boatKn) return `Rescue boat returning with the person: the ship is faster than the boat (${MOB_GUIDE.boatKn} kn), take the way off.`;
          const togo = `Rescue boat returning with the person: ${Math.round(Math.hypot(b.e - own.e, b.n - own.n))} m to go`;
          return v > MOB_GUIDE.launchMaxKn ? `${togo}; slow down for the boat.` : `${togo}.`;
        }
        case 'hoisting': return 'Rescue boat alongside: hooking on and hoisting.';
        default: return '';
      }
    },
    /** The recovery turn the ship made from the report on. */
    turn: () => classifyTurn(trace, m.h0 ?? own.heading),
    /**
     * One step. `env.current(e, n)` → [ce, cn] m/s; `env.windFrom` (°), `env.windKn`.
     * Returns a result {kind, text} when the drill ends the run, else null.
     */
    step(dt, time, env = {}) {
      if (m.state !== 'idle') for (const o of [m.person, m.lifebuoy, m.boat]) if (o) keepPose(o);
      if (m.drill && m.state === 'idle' && time >= m.fallAt) m.start({ side: drillSide, time });
      if (m.state !== 'overboard') return null;
      const since = time - m.reportAt;
      // The rudder order, not the rudder: a big ship's rudder takes seconds to get there.
      const helm = own.helm ?? own.rudder ?? 0;
      // The turn (classifyTurn latches each kind once it is made, so the trace runs on).
      trace.push({ t: time, heading: own.heading, rudder: own.rudder ?? 0, helm, stop: own.telegraph <= 0 });
      // The first rudder order for the person: a change from what was on at the report, and not the
      // autopilot's. On the autopilot the base follows the rudder, which is what taking hand steering
      // puts on, so a hard-over order that takes over from the autopilot counts and the take-over alone
      // does not. Easing the helm towards midships is not an order to that side either.
      if (steerMode() === 'auto') m.baseHelm = Math.round(own.rudder ?? 0);
      else if (!m.firstRudder && Math.abs(helm) >= MOB_GUIDE.rudderDeg && Math.abs(helm - m.baseHelm) >= 2
        && (Math.sign(helm) !== Math.sign(m.baseHelm) || Math.abs(helm) > Math.abs(m.baseHelm))) m.firstRudder = { t: since, side: Math.sign(helm) };
      // The person and the lifebuoy drift: the current, and downwind with the leeway (the buoy after the
      // person is picked up too).
      const p = m.person;
      const lee = (MOB_GUIDE.leewayWind * (env.windKn ?? 0) + MOB_GUIDE.leewayKn) * KN, to = ((env.windFrom ?? 0) + 180) * RAD;
      for (const o of p.inBoat ? [m.lifebuoy] : [p, m.lifebuoy]) {
        const [ce, cn] = env.current?.(o.e, o.n) ?? [0, 0];
        o.e += (ce + Math.sin(to) * lee) * dt;
        o.n += (cn + Math.cos(to) * lee) * dt;
        if (o === p) p.speed = Math.hypot(ce + Math.sin(to) * lee, cn + Math.cos(to) * lee);
      }
      if (!p.inBoat) {
        // The hull: a person in the propeller's reach is run over.
        const h = own.heading * RAD, de = p.e - own.e, dn = p.n - own.n;
        const along = de * Math.sin(h) + dn * Math.cos(h), off = de * Math.cos(h) - dn * Math.sin(h);
        const half = own.spec.L / 2;
        if (along <= -half * (1 - 2 * MOB_GUIDE.propellerFrac) && along >= -half - 4 && Math.abs(off) <= own.spec.B / 2 && Math.abs(own.engine ?? 0) > 0.02) {
          return lose(time, 'The stern swept over the person in the water: the propeller.');
        }
      }
      stepBoat(dt, time, env);
      if (m.state === 'recovered') return { kind: 'success', text: `Man overboard: person recovered ${mmss(m.recoveredAt - m.fallTime)} after the fall.` };
      if (time - m.fallTime >= MOB_GUIDE.giveUpS) return lose(time, `The person was not recovered within ${MOB_GUIDE.giveUpS / 60} minutes (the exercise's limit).`);
      return null;
    }
  };

  function lose(time, text) {
    m.state = 'lost';
    m.lostText = text;
    return { kind: 'mob-lost', text };
  }

  // The boat: at its davit on the person's side until in the water, then straight for the person at
  // its speed through the water, then back to the ship's side.
  function stepBoat(dt, time, env) {
    const b = m.boat, p = m.person;
    const davit = davitAt(own, b.side ?? m.side);
    if (b.state === 'stowed' || b.state === 'lowering' || b.state === 'hoisting' || b.state === 'aboard') {
      b.speed = own.speed;
      if (b.state === 'hoisting') hookOn(b, own, davit, b.side ?? m.side, time);
      else { b.e = davit.e; b.n = davit.n; b.heading = own.heading; b.lane = false; b.hook = null; }
      if (b.state === 'lowering' && time >= b.launchAt) {
        // Let go only with the ship inside the limit: rung ahead after the order, the boat holds on the falls.
        const stw = Math.abs(own.speed) / KN;
        if (stw > MOB_GUIDE.launchMaxKn) {
          if (m.falls === null) record?.event(time, 'note', `Rescue boat holding on the falls: ${stw.toFixed(1)} kn through the water.`);
          m.falls = stw;
        } else { m.falls = null; b.state = 'out'; record?.event(time, 'note', 'Rescue boat in the water.'); }
      }
      if (b.state === 'hoisting' && time >= b.at) {
        b.state = 'aboard'; p.aboard = true; m.state = 'recovered'; m.recoveredAt = time;
        record?.event(time, 'note', `Person recovered on board, ${mmss(time - m.fallTime)} after the fall.`, { level: 'info' });
      }
      return;
    }
    if (b.state === 'pickup') {
      coast(b, dt);
      if (time >= b.at) { b.state = 'returning'; p.inBoat = true; record?.event(time, 'note', 'Person in the rescue boat.'); }
      p.e = b.e; p.n = b.n;
      return;
    }
    const target = b.state === 'out' ? p : davit;
    const de = target.e - b.e, dn = target.n - b.n, d = Math.hypot(de, dn);
    const reach = b.state === 'out' ? MOB_GUIDE.pickupM : MOB_GUIDE.alongsideM;
    if (d <= reach) {
      if (b.state === 'out') { b.state = 'pickup'; b.at = time + MOB_GUIDE.pickupS; record?.event(time, 'note', 'Rescue boat alongside the person.'); }
      else { b.state = 'hoisting'; b.at = time + MOB_GUIDE.hoistS; hookOn(b, own, davit, b.side ?? m.side, time); record?.event(time, 'note', 'Rescue boat alongside: hooking on.'); }
      return;
    }
    const back = b.state === 'returning';
    runBoat(b, back ? homeward(b, own, davit, b.side ?? m.side) : target, own, dt, env, back);
    if (b.state === 'returning') { p.e = b.e; p.n = b.n; }
  }

  return m;
}

/** The assessment rows for a drill that happened (none when nobody went over the side). */
export function mobRows(mob, { over = false } = {}) {
  if (!mob || mob.state === 'idle') return [];
  const rows = [];
  const fell = mob.fallTime, reported = mob.reportAt;
  const sideWord = mob.side > 0 ? 'starboard' : 'port';
  rows.push({
    id: 'mob-mark', label: `MOB mark put in (guide: within ${MOB_GUIDE.markGuideS} s of the report)`,
    pass: mob.mark ? mob.mark.t - reported <= MOB_GUIDE.markGuideS : false,
    value: mob.mark ? `${Math.round(mob.mark.t - reported)} s after the report` : 'Not put in',
    at: mob.mark?.t ?? reported
  });
  const r = mob.firstRudder;
  rows.push({
    id: 'mob-rudder', label: `Rudder over to the person's side, ${sideWord} (guide: ${MOB_GUIDE.rudderDeg}° or more within ${MOB_GUIDE.rudderGuideS} s), the stern swung clear`,
    pass: !!r && r.side === mob.side && r.t <= MOB_GUIDE.rudderGuideS,
    value: !r ? 'No rudder order' : `${r.side > 0 ? 'Starboard' : 'Port'} after ${Math.round(r.t)} s${r.side !== mob.side ? ': the wrong side, the stern swings towards the person' : ''}`,
    at: r ? reported + r.t : reported
  });
  const turn = mob.turn();
  rows.push({
    id: 'mob-turn', label: 'Recovery turn (IAMSAR: Williamson or Anderson for a person seen going over)',
    pass: turn.kind === 'williamson' || turn.kind === 'anderson' ? true : turn.kind === 'none' && mob.state === 'recovered' ? null : false,
    value: turn.kind === 'scharnow' ? `${turn.label}: suits a person missed some time ago; this one was seen going over` : turn.label,
    at: reported
  });
  rows.push({
    id: 'mob-recovered', label: `Person recovered (guide: within ${MOB_GUIDE.recoverGuideS / 60} min of the fall)`,
    pass: mob.state === 'recovered' ? mob.recoveredAt - fell <= MOB_GUIDE.recoverGuideS : mob.state === 'lost' || over ? false : null,
    value: mob.state === 'recovered' ? `${mmss(mob.recoveredAt - fell)} after the fall` : mob.state === 'lost' ? mob.lostText : over ? (mob.person?.inBoat ? 'In the rescue boat, not yet hoisted, when the run ended' : 'Still in the water when the run ended') : 'Still in the water',
    at: mob.recoveredAt ?? null
  });
  return rows;
}
