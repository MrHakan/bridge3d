// A trainee's tug on another ship's line in a multiplayer exercise (#120 step 7). No DOM.
//
// The host runs it the way it judges collisions, from the ships' poses. A tug's master asks to pass her
// line; the host makes it fast when her towing hook lies within reach of one of the other ship's
// fairleads (on her centreline, forward or aft) and the two are going at about the same speed. From then on
// the line is a spring with some slack. Once it is taut, each ship feels its pull at her own end. Each
// station has her share as a force on her hull (sim.js `setTow`) until the next word from the host. A line
// snatched past its breaking load parts. Either ship's master may let go.

const RAD = Math.PI / 180;
const G0 = 9.80665;

/** The exercise's guide for a line between two trainees' ships. */
export const TOWLINE_GUIDE = Object.freeze({
  reachM: 80,       // her hook within this of the fairlead to pass the line (heaving line and messenger;
                    // the hulls clear of each other, as the host judges collisions)
  matchMs: 1.2,     // and her speed over the ground within this of the other ship's
  slackM: 6,        // the line's length past the gap when it is made fast
  bpT: 60,          // the tug's bollard pull (a harbour tug's), in tonnes
  stretchM: 6,      // the line takes her full bollard pull at this stretch
  dampS: 0.8,       // its damping: the spring's per metre, times this, per m/s of stretching
  partBp: 2.5,      // it parts at this times her bollard pull
  gapS: 0.25        // the host's word on the pull to each station (s, real time)
});

/** A ship's fairleads: on her centreline, 45 % of her length forward and aft of midships. */
export const fairleadX = (spec, at) => (at === 'bow' ? 0.45 : -0.45) * spec.L;
export const fairleads = (spec) => [{ id: 'bow', x: fairleadX(spec, 'bow') }, { id: 'stern', x: fairleadX(spec, 'stern') }];
/** A tug's towing hook: just aft of midships. */
export const hookX = (spec) => -0.1 * spec.L;

/** A point `x` metres forward of her midships, east and north. */
export function pointOn(ship, x) {
  const h = ship.heading * RAD;
  return [ship.e + Math.sin(h) * x, ship.n + Math.cos(h) * x];
}

/** Her velocity over the ground, east and north: her speed along her heading and her drift. */
export function groundVel(ship) {
  const h = ship.heading * RAD, d = ship.drift ?? [0, 0];
  return [Math.sin(h) * ship.speed + (d[0] || 0), Math.cos(h) * ship.speed + (d[1] || 0)];
}

/**
 * A force (east, north, in N) on her at `x` metres forward of midships, in her own frame: X ahead, Y to
 * starboard, N turning her bow to starboard (sim.js's and js/tugs.js's frame).
 */
export function bodyForce(ship, fe, fn, x) {
  const h = ship.heading * RAD, sh = Math.sin(h), ch = Math.cos(h);
  const X = fe * sh + fn * ch, Y = fe * ch - fn * sh;
  return { X, Y, N: x * Y };
}

/** The lines between seats' ships, as the host has them. */
export function createTowlines(guide = TOWLINE_GUIDE) {
  const lines = new Map();     // the tug's seat → her line
  const bpN = guide.bpT * 1000 * G0, k = bpN / guide.stretchM;
  const add = (m, seat, f) => {
    const was = m.get(seat);
    m.set(seat, was ? { X: was.X + f.X, Y: was.Y + f.Y, N: was.N + f.N } : f);
  };
  return {
    guide,
    get list() { return [...lines.values()]; },
    get size() { return lines.size; },
    /** The lines on a seat's ship: hers as the tug, and those of the tugs fast to her. */
    of(seat) { return [...lines.values()].filter((l) => l.tug === seat || l.ship === seat); },
    /**
     * The tug at `tugSeat` asks to pass her line to one of `ships` ([{ seat, ship }]): the nearest free
     * fairlead within reach. Returns { line } or { why } (said to her master).
     */
    fast(tugSeat, tug, ships) {
      if (lines.has(tugSeat)) return { why: 'Your line is already fast.' };
      if (tug?.spec?.type !== 'tug') return { why: 'Only a tug passes her line.' };
      const hook = pointOn(tug, hookX(tug.spec));
      let best = null;
      for (const { seat, ship } of ships) {
        if (seat === tugSeat || !ship) continue;
        for (const f of fairleads(ship.spec)) {
          const p = pointOn(ship, f.x), d = Math.hypot(hook[0] - p[0], hook[1] - p[1]);
          if (d <= guide.reachM && (!best || d < best.d)) best = { seat, ship, f, d };
        }
      }
      if (!best) return { why: `No ship's fairlead within ${guide.reachM} m of your towing hook.` };
      if ([...lines.values()].some((l) => l.ship === best.seat && l.at === best.f.id)) return { why: `${best.ship.spec.name} has a tug on her ${best.f.id} already.` };
      const [ue, un] = groundVel(tug), [se, sn] = groundVel(best.ship), dv = Math.hypot(ue - se, un - sn);
      if (dv > guide.matchMs) return { why: `Match her speed first: you are ${dv.toFixed(1)} m/s off hers.` };
      const line = { tug: tugSeat, ship: best.seat, at: best.f.id, x: best.f.x, len: best.d + guide.slackM, last: best.d, tension: 0, shipName: best.ship.spec.name, tugName: tug.spec.name };
      lines.set(tugSeat, line);
      return { line };
    },
    /** A seat's master lets go: her own line, or the lines of the tugs fast to her. Returns those let go. */
    letGo(seat) {
      const gone = this.of(seat);
      for (const l of gone) lines.delete(l.tug);
      return gone;
    },
    /**
     * One step of `dt` seconds of the exercise's time: each line's pull on both ships, summed per seat
     * (seat → { X, Y, N }), and the lines that parted or whose ship has gone (`why`).
     */
    step(dt, poseOf) {
      const forces = new Map(), ended = [];
      for (const l of [...lines.values()]) {
        const tug = poseOf(l.tug), ship = poseOf(l.ship);
        if (!tug || !ship) { lines.delete(l.tug); ended.push({ ...l, why: 'gone' }); continue; }
        const hx = hookX(tug.spec), p = pointOn(ship, l.x), q = pointOn(tug, hx);
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6;
        const rate = dt > 0 ? (d - l.last) / dt : 0;
        l.last = d;
        const stretch = d - l.len;
        if (stretch * k > guide.partBp * bpN) { lines.delete(l.tug); ended.push({ ...l, tension: stretch * k / 1000 / G0, why: 'parted' }); continue; }
        const T = stretch > 0 ? Math.max(0, k * stretch + k * guide.dampS * rate) : 0;
        l.tension = T / 1000 / G0;
        if (T <= 0) continue;
        const ue = (q[0] - p[0]) / d, un = (q[1] - p[1]) / d;
        add(forces, l.ship, bodyForce(ship, ue * T, un * T, l.x));
        add(forces, l.tug, bodyForce(tug, -ue * T, -un * T, hx));
      }
      return { forces, ended };
    }
  };
}

/** What a line's word says to each end. */
export const LINE_TEXT = Object.freeze({
  fast: (l) => ({ tug: `Your line is fast on ${l.shipName}'s ${l.at}.`, ship: `${l.tugName}'s line is fast on your ${l.at}.` }),
  go: (l) => ({ tug: `Your line on ${l.shipName} is let go.`, ship: `${l.tugName}'s line on your ${l.at} is let go.` }),
  parted: (l) => ({ tug: `Your line to ${l.shipName} parted at ${Math.round(l.tension)} t.`, ship: `${l.tugName}'s line on your ${l.at} parted at ${Math.round(l.tension)} t.` }),
  gone: (l) => ({ tug: `Your line on ${l.shipName} is gone: she is out of the exercise.`, ship: `${l.tugName}'s line on your ${l.at} is gone: she is out of the exercise.` })
});
