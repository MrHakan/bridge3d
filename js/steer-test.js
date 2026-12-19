/**
 * The steering gear test before departure (SOLAS V/26): the drill, its checks and its debrief rows.
 *
 * She lies stopped. The officer of the watch runs each steering pump alone and then both, putting the
 * rudder hard over and across to 30° the other side (SOLAS II-1/29.3.2: from 35° on one side to 30° on
 * the other within 28 s), moves it in NFU and with the autopilot, calls the steering gear room (the
 * communications, and the local rudder indicator against the bridge's), and reports the result. One run
 * in two has a slow pump (air in its hydraulics, a worn pump): only the timings give it away.
 *
 * Kept free of the DOM so node tests can run it. The pump's slowness and the angles that count are this
 * exercise's guides.
 */

import { RUDDER_MAX } from './colreg/sim-core.js';

export const STEER_TEST_DRILLS = Object.freeze({ off: 'Off', test: 'On: test it before departure (SOLAS V/26)' });

export const STEER_TEST_GUIDE = Object.freeze({
  /** SOLAS II-1/29.3.2: from `fromDeg` on one side to `toDeg` on the other within `limitS` (s). */
  fromDeg: 35, toDeg: 30, limitS: 28,
  /** A rudder this close to an angle is at it (°). */
  slackDeg: 0.5,
  /** NFU: the rudder moved at least this far to each side (°); AUTO: at least this far (°). */
  nfuDeg: 10, autoDeg: 5,
  /** A slow pump gives this share of a sound pump's rate. */
  slowShare: 0.6
});

/** The pumps running, as a key: 'p1', 'p2', 'both', or null (none). */
export const pumpKey = (pumps) => (pumps[0] && pumps[1] ? 'both' : pumps[0] ? 'p1' : pumps[1] ? 'p2' : null);
export const PUMP_RUNS = Object.freeze({ p1: 'Pump 1 alone', p2: 'Pump 2 alone', both: 'Both pumps' });
/** The verdicts the officer can report, by id. */
export const STEER_VERDICTS = Object.freeze({ ready: 'Ready for sea', slow1: 'Pump 1 slow', slow2: 'Pump 2 slow' });

const RUN_KEYS = Object.keys(PUMP_RUNS);

/**
 * @param {{drill?: boolean, rng?: () => number, guide?: typeof STEER_TEST_GUIDE}} [o]
 *   `rng` picks the run's defect (one in two: a slow pump, 1 or 2)
 */
export function createSteerTest({ drill = false, rng = Math.random, guide = STEER_TEST_GUIDE } = {}) {
  const slow = drill && rng() < 0.5 ? (rng() < 0.5 ? 0 : 1) : null;
  const G = guide;
  // A hard-over run under way: the side it left (±1), when the rudder last stood there, and its pumps.
  let hold = null;
  const t = {
    drill,
    /** The slow pump (0 or 1), or null: what the timings should show. */
    slow,
    /** Each pump's share of a sound pump's rate (js/faults.js `pumpHealth`). */
    health: [slow === 0 ? G.slowShare : 1, slow === 1 ? G.slowShare : 1],
    /** The latest time (s) from hard over to 30° the other side, by the pumps running. */
    runs: { p1: null, p2: null, both: null },
    /** NFU: the furthest the rudder went to port and to starboard while in NFU (°); AUTO moved it. */
    nfu: { port: 0, stbd: 0 },
    auto: false,
    /** The steering gear room called (s), and its last report. */
    calledAt: null,
    report: '',
    /** The verdict reported (an id of STEER_VERDICTS) and when (s). */
    verdict: null,
    verdictAt: null,
    get timed() { return RUN_KEYS.every((k) => t.runs[k] !== null); },
    get controls() { return t.nfu.port <= -G.nfuDeg && t.nfu.stbd >= G.nfuDeg && t.auto; },
    /** The verdict the timings call for. */
    get truth() { return slow === 0 ? 'slow1' : slow === 1 ? 'slow2' : 'ready'; },

    /**
     * After the ship model's step: watches the rudder. `pumps` [on, on]; `mode` the steering mode;
     * `held` true while a fault holds the rudder or the power is off (no run counts across it).
     */
    step(time, { rudder, pumps, mode, held = false }) {
      if (!drill || t.verdict) return;
      const key = held ? null : pumpKey(pumps);
      if (mode === 'nfu') { t.nfu.port = Math.min(t.nfu.port, rudder); t.nfu.stbd = Math.max(t.nfu.stbd, rudder); }
      if (mode === 'auto' && Math.abs(rudder) >= G.autoDeg) t.auto = true;
      if (!key) { hold = null; return; }
      if (Math.abs(rudder) >= Math.min(G.fromDeg, RUDDER_MAX) - G.slackDeg) {
        hold = { side: Math.sign(rudder), since: time, key };
        return;
      }
      if (hold && hold.key !== key) { hold = null; return; }
      if (hold && rudder * hold.side <= -(G.toDeg - G.slackDeg)) {
        t.runs[key] = time - hold.since;
        hold = null;
      }
    },
    /** The steering gear room's answer: the rudder by its local indicator and the pumps running. */
    call(time, { rudder, pumps }) {
      if (t.calledAt === null) t.calledAt = time;
      const a = Math.round(rudder);
      const run = pumps[0] && pumps[1] ? 'pumps 1 and 2 running' : pumps[0] ? 'pump 1 running' : pumps[1] ? 'pump 2 running' : 'no pump running';
      t.report = `Steering gear room: rudder ${a === 0 ? 'midships' : `${Math.abs(a)}° ${a < 0 ? 'port' : 'starboard'}`} by the local indicator, ${run}. Communications good.`;
      return t.report;
    },
    /** Reports the result: once, after the three runs are timed. */
    decide(time, id) {
      if (!drill || t.verdict || !t.timed || !STEER_VERDICTS[id]) return false;
      t.verdict = id; t.verdictAt = time;
      return true;
    }
  };
  return t;
}

const s1 = (x) => `${x.toFixed(1)} s`;
const mmss = (s) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** The briefing's task for the drill. */
export function steerTestTask(t) {
  if (!t?.drill) return '';
  const G = STEER_TEST_GUIDE;
  return `Test the steering gear before departure (SOLAS V/26), lying stopped: with pump 1 alone, pump 2 alone and both, put the rudder hard over and across to ${G.toDeg}° the other side (the gear's limit: ${G.fromDeg}° to ${G.toDeg}° in ${G.limitS} s); move it both ways in NFU and with the autopilot; call the steering gear room; then report the result to the master.`;
}

/** The test's line in the conning panel: the runs timed so far, and what is left. */
export function steerTestLine(t) {
  if (!t?.drill) return '';
  const runs = RUN_KEYS.map((k) => `${PUMP_RUNS[k]} ${t.runs[k] === null ? '—' : s1(t.runs[k])}`).join(' · ');
  const left = [!t.controls && 'NFU and AUTO', t.calledAt === null && 'the steering gear room'].filter(Boolean);
  return `${runs}${left.length ? `. Still to do: ${left.join(', ')}.` : '.'}`;
}

/** The debrief's rows for the drill. */
export function steerTestRows(t, { over = false } = {}) {
  if (!t?.drill) return [];
  const G = STEER_TEST_GUIDE, done = (ok) => (ok ? true : over ? false : null);
  const runs = RUN_KEYS.map((k) => `${PUMP_RUNS[k]}: ${t.runs[k] === null ? 'not timed' : s1(t.runs[k])}`).join('; ');
  const both = t.runs.both;
  return [
    {
      id: 'steer-test-runs', label: `Steering pumps tested, each alone and both: hard over to ${G.toDeg}° the other side, timed (SOLAS V/26.2)`,
      pass: done(t.timed),
      value: `${runs}${both !== null ? `. Both pumps ${both <= G.limitS ? 'within' : 'over'} the ${G.limitS} s limit (SOLAS II-1/29.3.2)` : ''}`,
      at: null
    },
    {
      id: 'steer-test-controls', label: `Rudder moved in NFU (${G.nfuDeg}° each way) and by the autopilot`,
      pass: done(t.controls),
      value: `NFU ${Math.round(-t.nfu.port)}° P, ${Math.round(t.nfu.stbd)}° S; autopilot ${t.auto ? 'moved it' : 'not tried'}`,
      at: null
    },
    {
      id: 'steer-test-call', label: 'Steering gear room called: communications and the local rudder indicator',
      pass: done(t.calledAt !== null), value: t.calledAt === null ? 'Not called' : `Called at ${mmss(t.calledAt)}`, at: t.calledAt
    },
    {
      id: 'steer-test-verdict', label: 'Result reported to the master, as the timings show it',
      pass: t.verdict ? t.verdict === t.truth : over ? false : null,
      value: t.verdict
        ? `${STEER_VERDICTS[t.verdict]} at ${mmss(t.verdictAt)}${t.verdict === t.truth ? '' : `; the gear: ${STEER_VERDICTS[t.truth].toLowerCase()}`}`
        : 'Not reported',
      at: t.verdictAt
    }
  ];
}
