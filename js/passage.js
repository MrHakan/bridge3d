/* ==========================================================================
   Bridge 3D — The fictional strait's passage: crossing traffic and the debrief
   --------------------------------------------------------------------------
   Northbound through the strait, a ship meets what crosses it: a trawler
   working across the lanes, a tug with a barge on a long hawser, a
   drift-netter with her nets streamed towards the deep-water route, a yacht
   and a ferry. Each comes when own ship is a set distance from where they
   meet (not at a set time), placed so that, held as she goes, she meets them
   with the risk the exercise intends; the seed varies the place, the speeds
   and the margins a little, and the same seed brings the same passage.

   The trawler, the tow, the netter and the yacht keep their course and speed
   (an instructor's targets): a fishing vessel, a vessel under 20 m and a
   sailing vessel shall not impede a vessel following a traffic lane (Rule
   10(i), (j)), nor a vessel constrained by her draught (Rule 18(d)), but
   these do; own ship keeps clear by Rules 2, 8 and 17. The ferry gives way
   as the traffic does.

   The debrief adds, for this passage: the time a ship constrained by her
   draught spent outside the deep-water route over the bank, and for each of
   the crossings how close she came to the vessel and to its gear, and what
   she did (her largest alteration and her lowest speed while it lasted).
   ========================================================================== */

import { KN, NM, STRAIT, entity, spawnTow, mulberry32, setAt, overGround } from './colreg/sim-core.js';
import { DEEP_WATER, bankWeight, routeCentre, routeHalf } from './areas/deepwater.js';

/** The passage's guides (this exercise's, not COLREG or IMO numbers). */
export const PASSAGE_GUIDE = Object.freeze({
  /** Keep at least this far from fishing gear (m): 0.1 NM. */
  gearM: 185,
  /** Over the bank a ship constrained by her draught may be outside the route this long (s) before it counts. */
  outsideS: 10,
  /** A crossing is followed until it is this far off (m) and opening. */
  doneM: 2500
});

/**
 * The crossings, northbound: where they meet own ship's track (northing, m), which side they come
 * from (−1 west, +1 east), their speed (kn), and how many seconds before her they cross her track
 * (`leadS`; one that `lies` stays by her track), and how far north of the meeting she sets out
 * (`skew`, m): a tow crosses at right angles (Rule 10(c)).
 */
export const CROSSINGS = Object.freeze([
  // Working in the separation zone south of the narrows, she crosses the northbound lane trawling.
  { id: 'trawler', label: 'Trawler crossing the lane', rules: 'Rules 10(i), 18(d), 26', meetN: -6200, from: -1, wait: 'zone', speedKn: 3.5, leadS: 70, gear: { kind: 'trawl', length: 260 } },
  // Down the eastern inshore zone, then across the lanes at right angles (Rule 10(c)) over the bank,
  // clear of the slip ferries' crossing at n = -2600 (sim-core's ferryCrossings).
  { id: 'tow', label: 'Tug and barge crossing', rules: 'Rules 10(c), 15, 18(d), 24', meetN: -1950, from: 1, wait: 'inshore', along: 300, speedKn: 6.5, leadS: 28 },
  // Lying in the eastern inshore zone with her nets streamed west towards the route, north of the tow.
  { id: 'netter', label: 'Drift-netter by the route', rules: 'Rules 10(i), 18(d), 26', meetN: -700, from: 1, lies: true, speedKn: 0, gear: { kind: 'nets', length: 280 } },
  { id: 'yacht', label: 'Yacht crossing', rules: 'Rules 10(j), 12, 18', meetN: 500, from: -1, wait: 'inshore', skew: -150, speedKn: 6, leadS: 45 },
  // From her slip on the western shore across the narrows north of the bridge; she gives way as the traffic does.
  // Put at her slip only when own ship is within `nearM` of the meeting: a route ship far ahead of
  // her and heading across is retired by the traffic engine otherwise. She is the last wave, so the
  // crossings' generator draws in the same order.
  { id: 'ferry', label: 'Ferry crossing', rules: 'Rules 10(c), 15, 17', meetN: 3300, from: -1, wait: 'shore', speedKn: 13, leadS: -10, yields: true, nearM: 9000 }
]);

const laneHalf = (n) => STRAIT.laneHalf(n);

/** Where a crosser waits: in the separation zone, in the inshore zone on her side, or at the shore (a ferry's slip). */
function waitOff(kind, n) {
  const h = STRAIT.halfWidth(n), l = laneHalf(n);
  return kind === 'zone' ? 0 : kind === 'shore' ? h - 150 : l + (h - l) / 2;
}

/** A wave as this seed has it: the place, the speed and the margin varied a little. */
function varied(w, rng) {
  return {
    ...w,
    meetN: w.meetN + Math.round((rng() - 0.5) * 400),
    speedKn: w.speedKn * (0.9 + 0.2 * rng()),
    leadS: (w.leadS ?? 0) + Math.round((rng() - 0.5) * 20)
  };
}

/** Her course to the meeting and on to the far side: from where she waits, by the lane's edge, across her track. */
function crossingRoute(w, S, lateral) {
  const P = [STRAIT.centre(w.meetN) + lateral, w.meetN];
  const nQ = w.meetN + (w.skew ?? 0);
  const Q = w.along ? [STRAIT.centre(nQ) + w.from * waitOff(w.wait, nQ), nQ] : null;
  const from = Q ?? S;
  const dx = P[0] - from[0], dy = P[1] - from[1], d = Math.hypot(dx, dy);
  const far = Math.max(300, STRAIT.halfWidth(w.meetN) - 200 + w.from * lateral);
  const E = [P[0] + (dx / d) * far, P[1] + (dy / d) * far];
  const route = Q ? [S, Q, P, E] : [S, P, E];
  let length = 0;
  for (let i = 1; i < route.length - 1; i++) length += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
  return { route, length };
}

/**
 * The strait with its crossings: `populate` puts each where she waits (or lies), `maintain` (every
 * few seconds, with own ship) sends each on her way when own ship comes within her distance. Only
 * northbound in the fictional strait, and not in a multiplayer exercise (the traffic is the host's).
 */
export function withCrossings(scenario, seed) {
  if (!scenario.deepWater) return scenario;
  const rng = mulberry32((seed ^ 0xc205) >>> 0);
  const waves = CROSSINGS.map((w) => varied(w, rng));
  const crossers = [];
  const hold = (s) => { s.speed = s.targetSpeed = s.cruiseSpeed = 0; };
  const place = (ctx, add, w) => {
    const lateral = DEEP_WATER.k * laneHalf(w.meetN);
    let s;
    if (w.lies) {
      // Lying by the lane's edge, moved north until clear of the ships already there.
      const at = (n) => STRAIT.centre(n) + w.from * (laneHalf(n) + 120);
      let n = w.meetN;
      for (let i = 0; i < 6 && ctx.ships.some((o) => Math.hypot(o.e - at(n), o.n - n) < 250); i++) n += 150;
      const e = at(n);
      const route = [[e, n], [e, n + 600]];
      s = add(entity('trawler', rng, { L: 18, status: 'fishing', route, mode: 'route', loop: 'once', speedKn: w.speedKn }));
      s.gear = { kind: w.gear.kind, length: w.gear.length, bearing: w.from > 0 ? 270 : 90 };
      // Stopped, lying to her nets.
      hold(s);
    } else {
      // Where she waits, moved north along her side until it is clear of the ships already there.
      let nS = w.meetN + (w.along ?? w.skew ?? 0);
      const at = (n) => STRAIT.centre(n) + w.from * waitOff(w.wait, n);
      for (let i = 0; i < 6 && ctx.ships.some((o) => Math.hypot(o.e - at(nS), o.n - nS) < 250); i++) nS += 150;
      const S = [at(nS), nS];
      const { route } = crossingRoute(w, S, lateral);
      if (w.id === 'tow') {
        // On the crossings' own generator, so the strait's traffic is the same with them as without.
        s = spawnTow({ ...ctx, rng }, add, route, 0, 'crossing', w.speedKn);
        // Her tow: the hawser from her stern to the barge counts as her gear (never pass between them).
        s.towed = ctx.ships.find((x) => x.id === s.tow.barge) ?? null;
      }
      else {
        const type = w.id === 'yacht' ? 'sailboat' : w.id;
        s = add(entity(type, rng, {
          L: type === 'trawler' ? 21 : type === 'sailboat' ? 12 : undefined,
          status: type === 'trawler' ? 'trawling' : type === 'sailboat' ? 'sailing' : 'underway',
          route, mode: 'route', loop: 'once', speedKn: w.speedKn, yields: !!w.yields
        }));
        setAt(s, 0);
      }
      if (w.gear) s.gear = { ...w.gear };
      hold(s);
    }
    s.routeKey = 'crossing';
    if (!w.yields) s.holdsCourse = true;
    s.crossing = w.id;
    const c = { wave: w, ship: s, sent: !!w.lies };
    crossers.push(c);
    return c;
  };
  return {
    ...scenario,
    crossings: { waves, crossers },
    populate(ctx, own, add) {
      scenario.populate(ctx, own, add);
      for (const w of waves) if (!w.nearM) place(ctx, add, w);
    },
    maintain(ctx, own, add, ships) {
      scenario.maintain(ctx, own, add, ships);
      if (!own) return;
      for (const w of waves) {
        if (w.nearM && !crossers.some((c) => c.wave === w) && w.meetN - own.n < w.nearM) place(ctx, add, w);
      }
      // Her velocity over the ground: the strait sets south.
      const [cog, sog] = overGround(own);
      const vn = sog * Math.cos(cog * Math.PI / 180);
      for (const c of crossers) {
        const { wave: w, ship: s } = c;
        if (c.sent || s.alive === false) continue;
        const ahead = w.meetN - own.n;
        // Northbound only; once she is nearly there it is too late to set it up.
        if (vn < 1 || ahead < 100) continue;
        // Her offset across her lane, carried to the meeting as the same share of the lane there.
        const lateral = (own.e - STRAIT.centre(own.n)) / laneHalf(own.n) * laneHalf(w.meetN);
        const { route, length } = crossingRoute(w, [s.e, s.n], lateral);
        if (w.speedKn * KN * (ahead / vn - w.leadS) > length) continue;
        // Away, for where own ship is now across the strait.
        c.sent = true;
        s.route = route;
        setAt(s, 0);
        s.cruiseSpeed = s.targetSpeed = w.speedKn * KN;
        s.speed = Math.max(s.speed, 0.5 * s.targetSpeed);
      }
    }
  };
}

/* ── Gear ─────────────────────────────────────────────────────────────── */

/**
 * A vessel's gear as a line from her to its end: a trawl astern of her on its warps, a drift-net
 * streamed on its bearing to a dan buoy, a tug's hawser to the far end of her barge. Null for a
 * vessel without any.
 * @returns {{kind: string, from: number[], to: number[]}|null}
 */
export function gearLine(s) {
  if (s?.towed && s.towed.alive !== false) {
    const h = s.heading * Math.PI / 180, b = s.towed.heading * Math.PI / 180;
    return { kind: 'tow', from: [s.e - Math.sin(h) * s.spec.L / 2, s.n - Math.cos(h) * s.spec.L / 2], to: [s.towed.e - Math.sin(b) * s.towed.spec.L / 2, s.towed.n - Math.cos(b) * s.towed.spec.L / 2] };
  }
  if (!s?.gear) return null;
  const g = s.gear;
  const b = (g.kind === 'trawl' ? s.heading + 180 : g.bearing) * Math.PI / 180;
  const back = g.kind === 'trawl' ? s.spec.L / 2 : 0;
  const from = [s.e + Math.sin(b) * back, s.n + Math.cos(b) * back];
  return { kind: g.kind, from, to: [from[0] + Math.sin(b) * g.length, from[1] + Math.cos(b) * g.length] };
}

const toSegment = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
};

/* ── The passage log ──────────────────────────────────────────────────── */

const angle = (a) => ((a % 360) + 540) % 360 - 180;

/** The northbound lane's direction at northing n (degrees true). */
const laneCourse = (n) => {
  const e = (m) => STRAIT.centre(m) + DEEP_WATER.k * laneHalf(m);
  return (Math.atan2(e(n + 50) - e(n - 50), 100) * 180 / Math.PI + 360) % 360;
};

/**
 * What the debrief needs from the passage, stepped with the session: `step(dt, own, time)`.
 * @param {{cbd: boolean, scenario: object}} o
 */
export function createPassageLog({ cbd, scenario }) {
  const log = {
    cbd, outsideS: 0, outsideAt: null, worstOff: 0,
    /** Per crossing: the closest the ship and its gear came, and what own ship did meanwhile. */
    crossings: new Map(),
    step(dt, own, time) {
      // Northbound, her route is the eastern one; over the bank and its tapers only.
      const off = Math.abs(own.e - routeCentre(own.n, 1)) - routeHalf(own.n);
      if (cbd && bankWeight(own.n) > 0 && off > 0) {
        log.outsideS += dt;
        log.outsideAt ??= time;
        log.worstOff = Math.max(log.worstOff, off);
      }
      for (const x of scenario.crossings?.crossers ?? []) {
        const { wave, ship } = x;
        // Followed from when she sets out (one lying by the route, from 2 NM off).
        if (!x.sent || (wave.lies && !log.crossings.has(wave.id) && Math.hypot(ship.e - own.e, ship.n - own.n) > 2 * NM)) continue;
        let c = log.crossings.get(wave.id);
        if (!c) {
          c = { id: wave.id, label: wave.label, rules: wave.rules, closest: Infinity, closestAt: null, gear: wave.gear || ship.towed ? Infinity : null, gearAt: null,
            gearKind: ship.towed ? 'tow' : wave.gear?.kind ?? null, from: time,
            off0: angle(own.heading - laneCourse(own.n)), kn0: own.speed / KN, maxAlter: 0, minKn: own.speed / KN, done: false, name: ship.spec.name };
          log.crossings.set(wave.id, c);
        }
        if (c.done || ship.alive === false) { c.done = true; continue; }
        // The ship, or her barge if that is the nearer.
        const d = Math.min(Math.hypot(ship.e - own.e, ship.n - own.n), ship.towed ? Math.hypot(ship.towed.e - own.e, ship.towed.n - own.n) : Infinity);
        if (d < c.closest) { c.closest = d; c.closestAt = time; }
        const g = gearLine(ship);
        if (g) {
          const dg = toSegment([own.e, own.n], g.from, g.to);
          if (dg < c.gear) { c.gear = dg; c.gearAt = time; }
        }
        // Her alteration: how much more off the lane's direction (where she is) than when it began.
        const alter = angle(own.heading - laneCourse(own.n)) - c.off0;
        if (Math.abs(alter) > Math.abs(c.maxAlter)) c.maxAlter = alter;
        c.minKn = Math.min(c.minKn, own.speed / KN);
        // Done once she is well clear and opening (passed, astern of own ship's beam).
        const aft = (ship.e - own.e) * Math.sin(own.heading * Math.PI / 180) + (ship.n - own.n) * Math.cos(own.heading * Math.PI / 180) < 0;
        if (d > PASSAGE_GUIDE.doneM && aft) c.done = true;
      }
    }
  };
  return log;
}

/** The debrief's rows for the passage: the deep-water route (constrained by her draught) and each crossing met. */
export function passageRows(log) {
  if (!log) return [];
  const rows = [];
  if (log.cbd) {
    const out = log.outsideS > PASSAGE_GUIDE.outsideS;
    rows.push({
      id: 'dw', label: 'Kept to the deep-water route over the bank (constrained by her draught)',
      pass: !out,
      value: log.outsideS > 0 ? `${Math.round(log.outsideS)} s outside, up to ${Math.round(log.worstOff)} m` : 'Inside the route throughout',
      at: log.outsideAt
    });
  }
  for (const c of log.crossings.values()) {
    if (!Number.isFinite(c.closest)) continue;
    const did = [];
    if (Math.abs(c.maxAlter) >= 10) did.push(`altered up to ${Math.round(Math.abs(c.maxAlter))}° to ${c.maxAlter > 0 ? 'starboard' : 'port'} of the lane`);
    if (c.kn0 - c.minKn >= 1) did.push(`slowed to ${c.minKn.toFixed(1)} kn`);
    const gear = c.gear === null ? null : c.gear;
    const gearBad = gear !== null && gear < PASSAGE_GUIDE.gearM;
    rows.push({
      id: `crossing-${c.id}`, label: `${c.label} (${c.rules})`,
      // Judged on keeping clear of fishing gear and of a tow; the rest is for discussion.
      pass: gear === null ? null : !gearBad,
      value: `${c.name}: closest ${(c.closest / NM).toFixed(2)} NM${gear !== null ? `, ${c.gearKind === 'tow' ? 'her tow' : 'her gear'} ${(gear / NM).toFixed(2)} NM (guide ${(PASSAGE_GUIDE.gearM / NM).toFixed(1)})` : ''}; you ${did.length ? did.join(' and ') : 'held your course and speed'}`,
      at: gearBad ? c.gearAt : c.closestAt
    });
  }
  return rows;
}

/** The passage notes for the briefing: the bank, the routes, and what works across them (no times or places to meet them). */
export function passageNotes(scenario, { cbd, draught }) {
  if (!scenario.deepWater) return [];
  const D = DEEP_WATER;
  const notes = [
    `South of the bridge the strait crosses a bank: ${D.bankM} m outside two deep-water routes dredged to ${D.routeM} m along the traffic lanes (the magenta dashed limits on the chart).`
  ];
  if (scenario.crossings) notes.push('Fishing vessels work the bank and tows cross the strait between the bank and the bridge: they shall not impede a vessel following a lane (Rule 10(i), (j)), but keep clear of them and their gear if they do.');
  if (cbd) notes.unshift(`At ${draught.toFixed(1)} m she is constrained by her draught: keep to the northbound deep-water route over the bank. She shows three all-round red lights in a vertical line, or a cylinder by day (Rule 28).`);
  return notes;
}
