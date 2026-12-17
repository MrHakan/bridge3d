// A station's clock (M15): the host keeps the exercise's time; a station runs its own session to the
// host's time as the snapshots give it, and never ahead of the latest one by more than its lead of
// host time. Pause and time warp are the host's alone.
import { STEP } from '../sim.js';

/** How far (host seconds) a station may run past the latest snapshot before it waits for the next. */
export const LEAD_S = 1;
/** The most steps a station runs in one frame (as the session's own advance). */
export const MAX_STEPS = 64;

/**
 * Local session time = host time − `offset`. `t0` (host seconds) is where her session's time 0 lies:
 * the host time of the set-up that started her run; without it, the first snapshot's.
 * `lead`: LEAD_S, or more on a slow road, so that one lost snapshot never stalls her bridge.
 */
export function createClock({ t0 = null, lead = LEAD_S } = {}) {
  let anchor = null;    // { hostT, at (local ms), w, p }: the host time this clock runs on from
  let latest = -Infinity;
  let offset = t0;
  const predict = (a, atMs) => a.hostT + (a.p ? 0 : Math.max(0, (atMs - a.at) / 1000) * a.w);
  return {
    get offset() { return offset; },
    get warp() { return anchor?.w ?? 1; },
    get paused() { return anchor?.p ?? false; },
    get synced() { return anchor !== null; },
    get lead() { return lead; },
    /**
     * A snapshot's step `k`, warp `w` and pause `p`, received at local time `atMs`. Returns its host
     * time, or null for one older than the latest (out of order), or of the latest's time with nothing
     * new (the host paused, or a duplicate).
     *
     * The clock runs on from where it predicted the host to be: a snapshot moves it only when it shows
     * the host further on than predicted, or a change of pause or warp. One that arrives late (jitter)
     * never pulls the target back; the lead past the latest snapshot bounds a host that runs slow.
     */
    onSnap(k, w, p, atMs) {
      const hostT = k * STEP;
      if (hostT < latest || (hostT === latest && p === anchor?.p && w === anchor?.w)) return null;
      latest = hostT;
      if (offset === null) offset = hostT;
      if (!anchor || p !== anchor.p || w !== anchor.w || hostT >= predict(anchor, atMs)) anchor = { hostT, at: atMs, w, p };
      return hostT;
    },
    /** The station's session time the host should have reached at local time `nowMs`. */
    target(nowMs) {
      if (!anchor) return 0;
      return Math.min(predict(anchor, nowMs), latest + (anchor.p ? 0 : lead * Math.max(1, anchor.w))) - offset;
    },
    /** Her session's time goes on from `t` (s, station time) at once: the host's time she was out of the run is skipped, not run through. */
    skipTo(t, nowMs) {
      if (!anchor) return;
      const gap = this.target(nowMs) - t;
      if (gap > 0) offset += gap;
    },
    /** A host time in station time. */
    local(hostT) { return hostT - (offset ?? hostT); },
    /**
     * Runs `session` (its `step` and `time`) up to the target. Returns the steps run; a station far
     * behind catches up at MAX_STEPS a frame.
     */
    drive(session, nowMs) {
      if (!anchor || session.result) return 0;
      const to = this.target(nowMs);
      let steps = 0;
      // A step only once the target is a whole step on: the time drawn (`time + acc`) then rises every
      // frame, instead of standing still after each step run early.
      while (to - session.time >= STEP - 1e-9 && steps < MAX_STEPS && !session.result) {
        session.step(STEP);
        steps++;
      }
      // The views draw between steps on `acc` (the time run past the last step), as after `advance`.
      session.acc = Math.max(0, Math.min(STEP, to - session.time));
      return steps;
    }
  };
}
