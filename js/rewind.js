/* Rewind and branch (#122): go back a few minutes after a close pass and take the conn again.

   A run is its seed, its options and what the bridge team did. Every order and action the bridge
   gives the session (the helm, the telegraph, the steering modes, the anchors, the GMDSS sets, the
   radar's acquisitions…) is logged with the step it came before, and so are the few switches set as
   fields (the NFU tiller, the radar's transmit, auto acquisition). To rewind, a new session is made
   from the same seed and options and stepped up to the moment with the same log, so it comes back
   exactly as it was (the traffic, the judges, the record), and the run goes on live from there.
   The run before is kept as a branch for the debrief to draw beside the new one.

   Single-player runs only: in a multiplayer exercise the other ships run on the host's clock. No DOM. */

import { STEP } from './sim.js';

export const REWIND_GUIDE = Object.freeze({
  /** The debrief's rewind (s). */
  backS: 180,
  /** Runs kept for the debrief: the first and two branches. */
  maxRuns: 3
});

/** The calls that change a run, by the subsystem they are on ('' the session itself). */
export const INPUT_CALLS = Object.freeze({
  '': ['setHelm', 'setTelegraph', 'setThruster', 'setFogProgramme', 'whistle', 'acquire', 'setWeather'],
  steering: ['setMode', 'turnBy', 'setTo', 'setLimit'],
  cyclone: ['answer', 'plot'],
  record: ['event'],
  ais: ['dismissLost', 'activate'],
  tt: ['acquire', 'cancel', 'confirm', 'dismissLost'],
  fog: ['setProgramme', 'whistle'],
  faults: ['inject', 'clear', 'setSource', 'setFix', 'mark'],
  mob: ['start', 'markPosition', 'launch', 'turn'],
  sarDrill: ['launch'],
  anchors: ['standBy', 'letGo', 'walkBack', 'payOutTo', 'holdOn', 'heaveUp'],
  sounder: ['set'],
  satc: ['loginTo', 'logout', 'setLes', 'send', 'startPv', 'sendDistress', 'read', 'ack'],
  navtex: ['toggleStation', 'toggleSubject', 'read', 'ack'],
  dsc: ['setChannel', 'setPower', 'read', 'ack', 'sendDistress', 'selfCancel', 'transmit', 'call', 'dscAck', 'dscRelay', 'enterPosition'],
  pilot: ['call', 'rigLadder', 'order', 'rigFault', 'setSide'],
  heli: ['check', 'report'],
  tugs: ['assign', 'order']
});

/** The switches the bridge sets as fields: [subsystem, field]. */
export const INPUT_FIELDS = Object.freeze([['steering', 'tiller'], ['', 'radarTx'], ['tt', 'auto']]);

const at = (s, path) => (path ? s[path] : s);
/** The step a call made now comes before. */
export const stepIndex = (s) => Math.round(s.time / STEP);

// Arguments kept as they were: a later change to an object passed in does not reach the log.
const keep = (args) => {
  try { return structuredClone(args); } catch { return args; }
};

/**
 * Logs what the bridge does to session `s` from now on, in `s.inputs` ({ log }): [step, path, args]
 * for a call ('anchors.letGo'), [step, '=steering.tiller', value] for a field. What the session
 * does to itself while it steps is not logged.
 */
export function recordInputs(s) {
  const log = [];
  let busy = 0;
  for (const [path, names] of Object.entries(INPUT_CALLS)) {
    const obj = at(s, path);
    if (!obj || typeof obj !== 'object') continue;
    for (const name of names) {
      const f = obj[name];
      if (typeof f !== 'function') continue;
      const key = path ? `${path}.${name}` : name;
      // Only the bridge's own call: what it calls in turn (the helm taking her off the autopilot) is its.
      obj[name] = function (...args) {
        if (busy) return f.apply(this, args);
        log.push([stepIndex(s), key, keep(args)]);
        busy++;
        try { return f.apply(this, args); } finally { busy--; }
      };
    }
  }
  const last = INPUT_FIELDS.map(([p, f]) => at(s, p)?.[f]);
  // Fields are set between frames: read before each frame's steps.
  const fields = () => {
    INPUT_FIELDS.forEach(([p, f], i) => {
      const v = at(s, p)?.[f];
      if (v !== last[i]) { last[i] = v; log.push([stepIndex(s), `=${p ? `${p}.` : ''}${f}`, v]); }
    });
  };
  for (const name of ['advance', 'step']) {
    const f = s[name];
    s[name] = function (...args) {
      fields();
      busy++;
      try { return f.apply(this, args); } finally { busy--; }
    };
  }
  s.inputs = { log };
  return s.inputs;
}

/** Applies one logged input to session `s` (through its logging wrappers, so her own log has it again). */
function apply(s, [, key, v]) {
  if (key[0] === '=') {
    const path = key.slice(1).split('.'), field = path.pop();
    const obj = path.length ? s[path[0]] : s;
    if (obj) obj[field] = v;
    return;
  }
  const dot = key.indexOf('.');
  const obj = dot < 0 ? s : s[key.slice(0, dot)];
  const name = dot < 0 ? key : key.slice(dot + 1);
  obj?.[name]?.(...keep(v));
}

/**
 * Steps a new session `s` (made from the same seed and options, with `recordInputs` on) from where
 * she stands to step `toStep`, giving her the inputs of `log` from now up to, not at, that step: at
 * the moment she stands as she stood before anything was done then. `onChunk(done)` is told every
 * `chunk` steps (0–1). Returns the steps run.
 */
export function replayInputs(s, log, toStep, { chunk = 0, onChunk = null } = {}) {
  let steps = 0;
  const target = Math.max(0, Math.round(toStep));
  let i = 0;
  while (i < log.length && log[i][0] < stepIndex(s)) i++;
  for (;;) {
    const k = stepIndex(s);
    if (k >= target || s.result) break;
    while (i < log.length && log[i][0] <= k) apply(s, log[i++]);
    s.step();
    steps++;
    if (chunk && onChunk && steps % chunk === 0) onChunk(k / target);
  }
  return steps;
}

/** Where to rewind to from a run that ended (or stands) at `t` (s): `backS` before it, on a step. */
export const rewindStep = (t, backS = REWIND_GUIDE.backS) => Math.max(0, Math.floor((t - backS) / STEP));

/**
 * The runs kept for the debrief when session `from` is rewound: hers (and her branches before her),
 * the latest `maxRuns − 1` of them; the new run is the last.
 */
export function keepRuns(from, label) {
  const runs = [...(from.runs ?? []), { label, record: from.record, result: from.result, stats: { ...from.stats }, branchAt: from.branchAt ?? null }];
  return runs.slice(-(REWIND_GUIDE.maxRuns - 1));
}
