/* ==========================================================================
   Bridge 3D — One clock on a shared sea: time warp by every ship's leave
   On a sea whose frame moves (the Mediterranean, the open ocean) the ships may be
   hundreds of miles apart, on one clock: AIS, CPA, daylight and the
   meetings all hang on it. Time warp is asked for, and comes on only once
   every sailing ship's station has agreed; any of them may have real time
   again at once; and the host takes the clock back to ×1 itself as a risk
   of collision develops, the water shoals, the chart is not yet there, the
   visibility closes in, or a ship joins. Elsewhere the clock is the
   instructor's alone, as it was.
   ========================================================================== */

import { approach, NM, TARGET_GUIDE } from '../targets.js';

const RAD = Math.PI / 180;

/** The exercise's guide (not a rule's): when the clock goes back to ×1 by itself. */
export const WARP_GUIDE = Object.freeze({
  /** A developing risk of collision: a ship passing closer than this within this long (the bridge's dangerous target). */
  cpaNm: TARGET_GUIDE.cpaNm, tcpaMin: TARGET_GUIDE.tcpaMin,
  /**
   * Shoaling: under-keel clearance under this (m), where she is or anywhere this far ahead on her course
   * (min), looked at every trackS (s) of it (her hull's length or more apart at speed).
   */
  ukcM: 10, aheadMin: 6, trackS: 15,
  /** Ships farther apart than this (nm) are not checked against each other. */
  rangeNm: 15,
  /** An ask every station has not agreed to in this long (real s) lapses. */
  askS: 60
});

/** Why the clock went back to ×1 (wire codes: append only, a code never changes meaning). */
export const WARP_WHY = Object.freeze(['', 'refused', 'asked', 'risk', 'shallow', 'chart', 'visibility', 'join', 'lapsed', 'over']);

/** What the bridges are told when the clock goes back to ×1. */
export const WARP_TEXT = Object.freeze({
  refused: 'A ship has refused the time warp.',
  asked: 'A ship has asked for real time.',
  risk: 'A risk of collision is developing.',
  shallow: 'A ship is in shoaling water.',
  chart: 'The chart round a ship is still coming.',
  visibility: 'The visibility round a ship is restricted.',
  join: 'A ship has joined the exercise.',
  lapsed: 'Not every ship agreed to the time warp in time.',
  over: 'The instructor\'s run is over: the clock runs in real time.'
});

/**
 * The host's ask for time warp: who asked, for what (an index of WARPS), who has agreed. One at a
 * time; a new ask replaces the last.
 */
export function createWarpVote() {
  let next = 0, ask = null, why = '';
  return {
    /** The ask standing: {id, want, by, yes: Set of seats, at}, or null. */
    get ask() { return ask; },
    /** Why the clock last went back to ×1 ('' when it has not, or a later ask has been made). */
    get why() { return why; },
    /** `seat` asks for warp `want` at real time `t`: hers is the first yes. */
    propose(seat, want, t) {
      ask = { id: ++next, want, by: seat, yes: new Set([seat]), at: t };
      why = '';
      return ask;
    },
    /** `seat` answers ask `id`: a yes counts, a no ends it. False for an ask that is not standing. */
    vote(seat, id, yes) {
      if (!ask || ask.id !== id) return false;
      if (yes) ask.yes.add(seat);
      else { ask = null; why = 'refused'; }
      return true;
    },
    /** The clock goes back to ×1, and any ask with it, for `reason` (WARP_WHY). */
    stop(reason) { ask = null; why = reason; },
    /** The warp asked for, once every one of `voters` (seat numbers) has agreed (the ask then done); else null. */
    agreed(voters) {
      if (!ask || !voters.every((s) => ask.yes.has(s))) return null;
      const want = ask.want;
      ask = null;
      why = '';
      return want;
    },
    /** An ask standing longer than WARP_GUIDE.askS at real time `t` lapses. True if it did. */
    lapse(t) {
      if (!ask || t - ask.at <= WARP_GUIDE.askS) return false;
      ask = null;
      why = 'lapsed';
      return true;
    }
  };
}

/** A ship's velocity over the ground (m/s east, north): her heading and speed, and any drift. */
const motion = (s) => {
  const v = s.speed ?? 0, d = Array.isArray(s.drift) ? s.drift : [0, 0];
  return { e: s.e, n: s.n, ve: Math.sin((s.heading ?? 0) * RAD) * v + (d[0] ?? 0), vn: Math.cos((s.heading ?? 0) * RAD) * v + (d[1] ?? 0) };
};

/**
 * Why the clock must run at ×1 now (a WARP_WHY), or ''. `people`: each sailing ship's station, as
 * `{ ship, ready, worse, ukc }` (her chart there; the visibility where she is worse than a second ago;
 * `ukc(e, n)`, her under-keel clearance (m) were she there, null where it is not known); `others`:
 * every ship afloat, the people's too.
 */
export function warpStop({ people, others }) {
  if (people.some((p) => !p.ready)) return 'chart';
  if (people.some((p) => p.worse)) return 'visibility';
  const ahead = WARP_GUIDE.aheadMin * 60;
  for (const { ship, ukc } of people) {
    if (!ukc) continue;
    const m = motion(ship);
    // Along her track every WARP_GUIDE.trackS (a shoal between here and there is met on the way).
    for (let t = 0; t <= ahead; t += WARP_GUIDE.trackS) {
      const u = ukc(m.e + m.ve * t, m.n + m.vn * t);
      if (Number.isFinite(u) && u < WARP_GUIDE.ukcM) return 'shallow';
    }
  }
  const range = WARP_GUIDE.rangeNm * NM, cpa = WARP_GUIDE.cpaNm * NM, tcpa = WARP_GUIDE.tcpaMin * 60;
  for (const { ship } of people) {
    const a = motion(ship);
    for (const o of others) {
      if (o === ship || Math.abs(o.e - a.e) > range || Math.abs(o.n - a.n) > range) continue;
      const x = approach(a, motion(o));
      // Closing to pass within cpaNm in tcpaMin: ships keeping station together, or opening, are no risk.
      if (x.tcpa > 0 && x.tcpa <= tcpa && x.cpa < cpa) return 'risk';
    }
  }
  return '';
}
