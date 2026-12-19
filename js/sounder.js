/* ==========================================================================
   Bridge 3D — Echo sounder (no DOM)
   --------------------------------------------------------------------------
   The depth under the ship from two hull transducers, as a navigator sets
   it up and reads it. The session steps it (js/sim.js); the panel draws
   it (js/sounder-panel.js). The README's Echo sounder section has the figures.

   · createSounder()  – the set: its settings, the soundings and the readout
   · sounderRows()    – the setup drill's rows for the debrief
   · SOUNDER_GUIDE    – the figures used (the exercise's, unless sourced)

   What it models:
   · the depth below the transducer (DBT), below the keel (DBK: less the keel
     offset entered) or below the surface (DBS: plus the draught entered, less
     the keel offset). The set knows neither by itself: a wrong entry reads
     wrong;
   · range scales of 10 to 500 m, or AUTO (MSC.74(69) Annex 4, 5.1.2: 20 m and
     200 m at least). A bottom deeper than a manual scale is off it: no depth;
   · gain: too little loses a soft bottom; too much fills the water with
     clutter and, over a hard bottom, shows a double echo (bottom to surface
     to bottom) at twice the depth;
   · aeration under a transducer (the propeller going astern under the aft
     one, the bow pitching out of a rough sea, high speed) blanks the bottom;
   · two transducers, forward and aft, shown one at a time;
   · a shallow-depth alarm at a depth set in the reference shown;
   · an echogram of the last 15 or 30 minutes (5.1.3: at least 15 minutes shown).
   ========================================================================== */

import { mulberry32 } from './colreg/sim-core.js';
import { KEEL_GUIDE } from './keel.js';

/** Range scales (m). */
export const SOUNDER_RANGES = Object.freeze([10, 20, 50, 100, 200, 500]);
/** Where the depth shown is measured from. */
export const SOUNDER_REFS = Object.freeze({ DBT: 'below the transducer', DBK: 'below the keel', DBS: 'below the surface' });
/** Units: metres in the shown unit per metre, and decimals. */
export const SOUNDER_UNITS = Object.freeze({
  m: { label: 'm', per: 1, dp: 1 },
  ft: { label: 'ft', per: 1 / 0.3048, dp: 0 },
  fm: { label: 'fm', per: 1 / 1.8288, dp: 1 }
});
export const SOUNDER_FREQS = Object.freeze([200, 50]);
export const SOUNDER_HISTORY = Object.freeze([15, 30]);
/** The setup drill: off (the set is set up for the passage), or set it up from the ship's particulars. */
export const SOUNDER_DRILLS = Object.freeze({ off: 'Off: set up for the passage', drill: "On: set it up from the ship's particulars" });

export const SOUNDER_GUIDE = Object.freeze({
  /** One echogram column every this many seconds; this much history is kept (s). */
  columnS: 2.5, keepS: 1800,
  /** Echo strength (0…1 before gain) by seabed. */
  hardness: Object.freeze({ rock: 1, sand: 0.75, mud: 0.45 }),
  /** Attenuation depth (m) by frequency, exp(−d / k): 200 kHz is the finer and the shorter-reaching. */
  reach: Object.freeze({ 200: 300, 50: 1200 }),
  /** An echo at or above this (after gain and aeration) is detected. */
  detect: 0.3,
  /** Aeration at or above this blanks the bottom under that transducer. */
  aerationBlank: 0.5,
  /** Above this gain (%) the water fills with clutter. */
  clutterGain: 80,
  /** AUTO keeps the bottom inside this share of the scale. */
  autoFill: 0.8,
  /** The alarm clears this far (m) above the depth it is set to. */
  alarmHysteresisM: 0.3,
  /** The drill: every setting right within this time of the start (s). */
  setupS: 600,
  /** The drill's tolerances (m); the alarm may sound early by alarmEarlyM, never late by more than alarmLateM. */
  draftTolM: 0.3, keelTolM: 0.05, alarmEarlyM: 0.5, alarmLateM: 0.05
});

const G = SOUNDER_GUIDE;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mmss = (t) => `${String(Math.floor(Math.max(0, t) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, t) % 60)).padStart(2, '0')}`;

/**
 * Where the transducers are: forward at 0.15 L abaft the stem, aft at 0.2 L forward of the
 * stern (the exercise's), both the keel offset above the keel; x is from amidships, + forward.
 * @param {{L:number}} spec
 * @param {number} seed
 */
export function transducers(spec, seed) {
  const rng = mulberry32((seed ^ 0x5d0e) >>> 0);
  const keel = [0.15, 0.2, 0.3, 0.4, 0.5][Math.floor(rng() * 5)];
  const fromStem = Math.round(spec.L * 0.15), fromStern = Math.round(spec.L * 0.2);
  return { fwd: { x: spec.L / 2 - fromStem, fromStem }, aft: { x: -spec.L / 2 + fromStern, fromStern }, keel };
}

/** The static draught (m) at x from amidships (+ forward), from the loading condition. */
export const draughtAt = (c, x) => c.mean - (c.trim * x) / c.L;

/**
 * The drill's tasks, in the order the briefing gives them.
 * Each `ok(S, x)` reads the settings S and the set's facts x (keel offset, static draughts, the bottom now).
 */
const TASKS = Object.freeze([
  { id: 'unit', short: 'metres', text: 'Depths in metres, as the chart gives them.', ok: (S) => S.unit === 'm' },
  {
    id: 'ref', short: 'DBK and the keel offset', text: "Depth below the keel (DBK), with the keel offset from the ship's particulars.",
    ok: (S, x) => S.ref === 'DBK' && Math.abs(S.keel - x.keel) <= G.keelTolM + 1e-9
  },
  {
    id: 'draft', short: 'draught at the transducer', text: 'The draught at the transducer in use entered, for depth below the surface (DBS).',
    ok: (S, x) => Math.abs(S.draft - x.static[S.xdcr]) <= G.draftTolM + 1e-9
  },
  {
    id: 'range', short: 'range', text: 'A range that keeps the bottom on the scale, or AUTO.',
    ok: (S, x) => (x.dbt === null ? null : x.dbt <= x.range)
  },
  {
    // Aeration blanking the bottom says nothing of the gain: not judged meanwhile.
    id: 'gain', short: 'gain', text: `Gain that holds the bottom without clutter (${G.clutterGain} % at most).`,
    ok: (S, x) => (x.dbt === null || x.aeration >= G.aerationBlank ? null : S.gain <= G.clutterGain && x.strength >= G.detect)
  },
  {
    id: 'alarm', short: 'shallow-depth alarm', text: `The shallow-depth alarm on, sounding at the exercise's UKC guide: ${KEEL_GUIDE.ukcM} m below the keel, in the reference set.`,
    ok: (S, x) => {
      const at = alarmBelowKeel(S, x.keel);
      return S.alarmOn && at >= KEEL_GUIDE.ukcM - G.alarmLateM - 1e-9 && at <= KEEL_GUIDE.ukcM + G.alarmEarlyM + 1e-9;
    }
  }
]);

/** The true depth below the keel (m) at which the alarm, as set, sounds. */
export function alarmBelowKeel(S, keelTrue) {
  // Shown = DBT + shift; the alarm sounds when shown < at, so at DBT < at − shift, DBK = DBT − keel.
  return S.alarmAt - shiftOf(S) - keelTrue;
}

/**
 * What the reference adds to the depth below the transducer (m): the draught entered is the ship's
 * at the transducer, which sits the keel offset above the keel.
 */
const shiftOf = (S) => (S.ref === 'DBS' ? S.draft - S.keel : S.ref === 'DBK' ? -S.keel : 0);

/**
 * @param {object} o
 * @param {number} o.seed
 * @param {{fwd:{x:number, fromStem:number}, aft:{x:number, fromStern:number}, keel:number}} o.xdcr from transducers()
 * @param {{fwd:number, aft:number}} o.static static draughts at the transducers (m)
 * @param {string} [o.seabed] rock, sand or mud
 * @param {boolean} [o.drill] the setup drill: the set starts as the last watch left it
 * @param {object|null} [o.record] the run's recorder (drill events), or null
 * @param {() => number} [o.clock] the run's time (s)
 */
export function createSounder({ seed = 1, xdcr, static: draughts, seabed = 'mud', drill = false, record = null, clock = () => 0 }) {
  const rng = mulberry32((seed ^ 0x50de) >>> 0);
  const hard = G.hardness[seabed] ?? G.hardness.mud;
  const keepCols = Math.ceil(G.keepS / G.columnS);
  // As set up for the passage; or, for the drill, as another ship's officer left it in ballast.
  const settings = drill
    ? { ref: 'DBS', draft: Math.round(Math.max(2, Math.min(draughts.fwd, draughts.aft) * 0.55) * 10) / 10, keel: 0, range: 10, gain: 15, freq: 200, alarmOn: false, alarmAt: 5, unit: 'ft', hist: 15, xdcr: 'fwd' }
    : { ref: 'DBK', draft: round2(draughts.fwd), keel: xdcr.keel, range: 'auto', gain: 60, freq: 200, alarmOn: true, alarmAt: KEEL_GUIDE.ukcM, unit: 'm', hist: 15, xdcr: 'fwd' };
  const snd = {
    drill: !!drill, seabed: G.hardness[seabed] ? seabed : 'mud', xdcr, static: { ...draughts }, settings,
    /** Bumped on every change of settings: the panel redraws. */
    rev: 0,
    /** Echogram columns, oldest first: { t, fwd: {d, a}, aft: {d, a}, fish: {z, s}|null }. */
    columns: [],
    /** The soundings now (d: depth below the transducer, or null off the chart; a: aeration 0…1). */
    now: { fwd: { d: null, a: 0 }, aft: { d: null, a: 0 } },
    autoRange: 50,
    /** The shallow-depth alarm; `lost` while it is held with no bottom to clear it by. */
    alarm: false, lost: false,
    tasks: drill ? TASKS.map((k) => ({ id: k.id, short: k.short, text: k.text, ok: false, doneAt: null })) : [],
    /** The drill: when every setting was first right at once (s), or null. */
    setupAt: null,
    set, reading, range: rangeNow, strength, shown, step
  };
  let colClock = 0, taskClock = 0, burst = 1, fish = null, fishClock = 30 + rng() * 120;

  function round2(v) { return Math.round(v * 100) / 100; }

  /**
   * A change of a setting; false (nothing changed) for an unknown key or a value out of bounds.
   * Depths and offsets are in metres whatever the unit shown.
   */
  function set(key, value) {
    const S = settings;
    let v = value;
    switch (key) {
      case 'ref': if (!Object.hasOwn(SOUNDER_REFS, v)) return false; break;
      case 'unit': if (!Object.hasOwn(SOUNDER_UNITS, v)) return false; break;
      case 'xdcr': if (v !== 'fwd' && v !== 'aft') return false; break;
      case 'freq': v = Number(v); if (!SOUNDER_FREQS.includes(v)) return false; break;
      case 'hist': v = Number(v); if (!SOUNDER_HISTORY.includes(v)) return false; break;
      case 'range': if (v !== 'auto') { v = Number(v); if (!SOUNDER_RANGES.includes(v)) return false; } break;
      case 'gain': v = Number(v); if (!Number.isFinite(v)) return false; v = Math.round(clamp(v, 0, 100)); break;
      case 'draft': v = Number(v); if (!Number.isFinite(v)) return false; v = round2(clamp(v, 0, 30)); break;
      case 'keel': v = Number(v); if (!Number.isFinite(v)) return false; v = round2(clamp(v, 0, 3)); break;
      case 'alarmAt': v = Number(v); if (!Number.isFinite(v)) return false; v = round2(clamp(v, 0, 500)); break;
      case 'alarmOn': v = !!v; break;
      default: return false;
    }
    if (S[key] === v) return false;
    S[key] = v;
    if (key === 'range' && v === 'auto') snd.autoRange = autoFor(snd.now[S.xdcr].d, snd.autoRange, true);
    snd.rev++;
    // The alarm and the drill follow the change at once (paused, or the last change before the end).
    alarmNow();
    if (snd.drill) checkTasks();
    return true;
  }

  /** The scale in use (m). */
  function rangeNow() { return settings.range === 'auto' ? snd.autoRange : settings.range; }

  /** The bottom echo's strength after gain (0…2), before aeration, at depth d below the transducer. */
  function strength(d, S = settings) {
    if (d === null) return 0;
    return hard * Math.exp(-d / G.reach[S.freq]) * (S.gain / 50);
  }

  /** A depth below the transducer (m) as shown: in the reference, in metres. */
  function shown(dbt, S = settings) { return dbt + shiftOf(S); }

  /**
   * The readout: `ok` with the depth shown (m, in the reference), or why there is none:
   * 'nodata' (off the chart: the simulator has no depth there), 'aeration', 'weak' (the echo too
   * weak for the gain) or 'offscale' (the bottom below a manual range).
   */
  function reading() {
    const S = settings, end = snd.now[S.xdcr];
    if (end.d === null) return { ok: false, why: 'nodata' };
    if (end.a >= G.aerationBlank) return { ok: false, why: 'aeration' };
    if (strength(end.d) * (1 - end.a) < G.detect) return { ok: false, why: 'weak' };
    if (end.d > rangeNow()) return { ok: false, why: 'offscale' };
    return { ok: true, dbt: end.d, value: shown(end.d) };
  }

  /**
   * AUTO's scale for a bottom at d: up as soon as it leaves the fill, down once it fits the next lower
   * with room; `fresh` (AUTO just chosen) takes the scale that fits.
   */
  function autoFor(d, cur, fresh = false) {
    if (d === null) return cur;
    const fit = SOUNDER_RANGES.find((r) => d <= r * G.autoFill) ?? SOUNDER_RANGES[SOUNDER_RANGES.length - 1];
    if (fresh || fit > cur) return fit;
    return d <= fit * 0.6 ? fit : cur;
  }

  /**
   * @param {number} dt
   * @param {{fwd:number|null, aft:number|null, stwKn:number, engine:number, sea:string, loading:string}} input
   *   fwd/aft: the depth below each transducer now (m; null off the chart); engine: the engine's output (−1…1)
   */
  function step(dt, input) {
    const S = settings;
    const pitch = { calm: 0, moderate: 0.08, rough: 0.35, 'very-rough': 0.55, high: 1 }[input.sea] ?? 0.08;
    const bowOut = { ballast: 1.5, part: 1.15 }[input.loading] ?? 1;
    const fast = input.stwKn > 18 ? (input.stwKn - 18) * 0.08 : 0;
    const eng = input.engine ?? 0;
    const aerate = (end) => {
      let a = fast + pitch * (end === 'fwd' ? bowOut : 0.4) * burst;
      // The propeller going astern throws its wash forward under the aft transducer; sternway carries
      // the water stirred up under the hull forward too.
      if (end === 'aft' && eng < -0.05) a = Math.max(a, 0.35 + Math.min(0.65, -eng));
      if (end === 'fwd' && input.stwKn < -1) a = Math.max(a, 0.2 + 0.1 * (-input.stwKn - 1));
      return clamp(a, 0, 1);
    };
    snd.now = { fwd: { d: input.fwd, a: aerate('fwd') }, aft: { d: input.aft, a: aerate('aft') } };
    snd.autoRange = autoFor(snd.now[S.xdcr].d, snd.autoRange);
    alarmNow();
    colClock += dt;
    if (colClock >= G.columnS) {
      colClock -= G.columnS;
      // The bow's slamming comes and goes: a new burst for each column.
      burst = 0.5 + rng();
      fishClock -= G.columnS;
      if (fish && fish.until <= 0) fish = null;
      if (fish) fish.until -= G.columnS;
      else if (fishClock <= 0) { fish = { z: 0.3 + rng() * 0.4, s: 0.35 + rng() * 0.5, until: 30 + rng() * 60 }; fishClock = 120 + rng() * 300; }
      snd.columns.push({ t: clock(), fwd: { ...snd.now.fwd }, aft: { ...snd.now.aft }, fish: fish ? { z: fish.z, s: fish.s } : null });
      if (snd.columns.length > keepCols) snd.columns.splice(0, snd.columns.length - keepCols);
    }
    if (snd.drill) {
      taskClock += dt;
      if (taskClock >= 1) { taskClock = 0; checkTasks(); }
    }
  }

  /**
   * The alarm: the depth shown under the depth set, until it is the hysteresis above it again. Losing
   * the bottom (aeration, too little gain, off the scale) holds an alarm sounding: it clears on a
   * sounding, or switched off.
   */
  function alarmNow() {
    const S = settings, r = reading();
    if (!S.alarmOn) { snd.alarm = false; snd.lost = false; return; }
    if (!r.ok) { snd.lost = snd.alarm; return; }
    snd.lost = false;
    if (r.value < S.alarmAt) snd.alarm = true;
    else if (r.value > S.alarmAt + G.alarmHysteresisM) snd.alarm = false;
  }

  /** The drill: each task's state now, the time each was first right, and when all of them first were at once. */
  function checkTasks() {
    const S = settings, end = snd.now[S.xdcr];
    const x = { keel: xdcr.keel, static: snd.static, dbt: end.d, aeration: end.a, strength: strength(end.d) * (1 - end.a), range: rangeNow() };
    for (const t of snd.tasks) {
      const ok = TASKS.find((k) => k.id === t.id).ok(S, x);
      if (ok === null) continue;   // nothing to judge it by now (off the chart, or aeration)
      t.ok = ok;
      if (ok && t.doneAt === null) {
        t.doneAt = clock();
        record?.event(t.doneAt, 'note', `Echo sounder: ${t.short} set.`);
      }
    }
    if (snd.setupAt === null && snd.tasks.every((t) => t.ok)) {
      snd.setupAt = clock();
      record?.event(snd.setupAt, 'note', 'Echo sounder set up.');
    }
  }
  snd.checkTasks = checkTasks;
  return snd;
}

/**
 * The drill's rows for the debrief (none without the drill).
 * @param {object} snd from createSounder
 * @param {{over?: boolean, time?: number}} o over: the run has ended; time: the run's time now
 */
export function sounderRows(snd, { over = false, time = 0 } = {}) {
  if (!snd?.drill) return [];
  const tasks = snd.tasks, at = snd.setupAt;
  const off = tasks.filter((t) => !t.ok);
  return [
    {
      id: 'sounder-setup', label: `Echo sounder set up (drill; guide: all ${tasks.length} settings right at once within ${G.setupS / 60} min of the start)`,
      pass: at !== null ? at <= G.setupS : !over && time < G.setupS ? null : false,
      value: at !== null ? `All set at ${mmss(at)}` : `${tasks.length - off.length} of ${tasks.length} right now; not set: ${off.map((t) => t.short).join(', ')}`,
      at
    },
    {
      id: 'sounder-kept', label: 'Echo sounder still set up at the end (the transducer in use)',
      pass: over ? !off.length : null,
      value: off.length ? `${over ? 'Off' : 'Off now'}: ${off.map((t) => t.short).join(', ')}` : over ? 'All set' : 'All set now',
      at: null
    }
  ];
}

/** The depth (m) in the unit, as text with the unit's decimals. */
export function inUnit(m, unit) {
  const u = SOUNDER_UNITS[unit] ?? SOUNDER_UNITS.m;
  return (m * u.per).toFixed(u.dp);
}
