// A station's clock (M15): the host keeps the exercise's time; a station runs its own session to the
// host's time as the snapshots give it, and never ahead of the latest one by more than LEAD_S of
// host time. Pause and time warp are the host's alone.
import { STEP } from '../sim.js';

/** How far (host seconds) a station may run past the latest snapshot before it waits for the next. */
export const LEAD_S = 1;
/** The most steps a station runs in one frame (as the session's own advance). */
export const MAX_STEPS = 64;

/**
 * Local session time = host time − `offset`: a station that joins mid-run starts its session at 0 at
 * the host time of its first snapshot.
 */
export function createClock() {
  let last = null;      // { hostT, at (local ms), w, p }
  let offset = null;
  return {
    get offset() { return offset; },
    get warp() { return last?.w ?? 1; },
    get paused() { return last?.p ?? false; },
    get synced() { return last !== null; },
    /** A snapshot's step `k`, warp `w` and pause `p`, received at local time `atMs`. Returns its host time. */
    onSnap(k, w, p, atMs) {
      const hostT = k * STEP;
      if (last && hostT < last.hostT) return null;   // an older snapshot, out of order
      if (offset === null) offset = hostT;
      last = { hostT, at: atMs, w, p };
      return hostT;
    },
    /** The station's session time the host should have reached at local time `nowMs`. */
    target(nowMs) {
      if (!last) return 0;
      const ran = last.p ? 0 : Math.max(0, (nowMs - last.at) / 1000) * last.w;
      return last.hostT - offset + Math.min(ran, LEAD_S * Math.max(1, last.w));
    },
    /** A host time in station time. */
    local(hostT) { return hostT - (offset ?? hostT); },
    /**
     * Runs `session` (its `step` and `time`) up to the target. Returns the steps run; a station far
     * behind catches up at MAX_STEPS a frame.
     */
    drive(session, nowMs) {
      if (!last || session.result) return 0;
      const to = this.target(nowMs);
      let steps = 0;
      while (session.time + STEP / 2 <= to && steps < MAX_STEPS && !session.result) {
        session.step(STEP);
        steps++;
      }
      // The views draw between steps on `acc` (the time run past the last step), as after `advance`.
      session.acc = Math.max(0, Math.min(STEP, to - session.time));
      return steps;
    }
  };
}
