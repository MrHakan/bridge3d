/**
 * Sea trials: the IMO Standards for Ship Manoeuvrability (resolution MSC.137(76)), the trial manoeuvres
 * measured from her track, and the drill that has the officer of the watch run them on her own ship.
 *
 * The standards apply to ships of 100 m and over, and to chemical tankers and gas carriers of any length
 * (3.1), in deep, unrestricted water, a calm environment, at full load and after a steady approach at the
 * test speed (5.2). Her manoeuvrability is satisfactory when (5.3): in the 35° turning circle the advance
 * is no more than 4.5 ship lengths and the tactical diameter no more than 5; with 10° of rudder she has
 * travelled no more than 2.5 lengths by the time her heading has changed 10°; the 10°/10° zig-zag's first
 * overshoot is no more than 10° when L/V is under 10 s, 20° from 30 s, 5 + ½ L/V between, and its second
 * no more than 25°, 40°, 17.5 + 0.75 L/V; the 20°/20° zig-zag's first overshoot no more than 25°; and the
 * track reach of the full astern stop no more than 15 lengths, which the Administration may stretch for
 * ships of large displacement but never past 20.
 *
 * The explanatory notes (MSC/Circ.1053) give the procedures: the trial conditions kept for at least two
 * minutes before the test (2.2.1.2.6), the turn carried on to 360° with rudder and engine left alone
 * (2.2.1.3), the zig-zag's rudder shifted each time her heading is the angle off the base course (2.2.1.4),
 * and full astern with the rudder amidships until she is stopped dead in the water (2.2.1.5).
 *
 * The meters take her track step by step from the moment the order is given, in the frame of her heading
 * then: the advance along it, the transfer across it (to starboard positive), the heading change, the
 * distance run. The tests' sea trials (tests/sea-trials.test.mjs) run them on a ship alone; the drill runs
 * them on her session, where she gives the orders herself and the panel calls them.
 *
 * Kept free of the DOM so node tests can run it. What counts as steady and how quickly an order is to be
 * given are this exercise's guides.
 */

import { KN, RUDDER_MAX } from './colreg/sim-core.js';
import { turningTrial, stoppingTrial } from './poster.js';

export const TRIALS_DRILLS = Object.freeze({ off: 'Off', on: 'On: turning circles, zig-zags and the crash stop (IMO MSC.137(76))' });

/** The trials she can run: the turning circle to each side, the two zig-zags (first to starboard), the crash stop. */
export const TRIALS = Object.freeze({
  turnStbd: Object.freeze({ label: 'Turning circle to starboard, 35°', kind: 'turn', side: 1, rudder: RUDDER_MAX }),
  turnPort: Object.freeze({ label: 'Turning circle to port, 35°', kind: 'turn', side: -1, rudder: RUDDER_MAX }),
  zz10: Object.freeze({ label: 'Zig-zag 10°/10°', kind: 'zigzag', side: 1, rudder: 10 }),
  zz20: Object.freeze({ label: 'Zig-zag 20°/20°', kind: 'zigzag', side: 1, rudder: 20 }),
  stop: Object.freeze({ label: 'Crash stop: full astern from full ahead', kind: 'stop', side: 0, rudder: 0 })
});

/** MSC.137(76)'s figures, by paragraph. */
export const IMO_STANDARDS = Object.freeze({
  /** 3.1: ships of this length (m) and over (and chemical tankers and gas carriers of any length). */
  minL: 100,
  /** 5.3.1: the advance and the tactical diameter (ship lengths) in the 35° turning circle. */
  advanceL: 4.5, tacticalL: 5,
  /** 5.3.2: with 10° of rudder, the distance run (ship lengths) by 10° of heading change. */
  initialL: 2.5,
  /** 5.3.3.3: the 20°/20° zig-zag's first overshoot (°). */
  first20: 25,
  /** 5.3.4: the crash stop's track reach (ship lengths); for large displacement the Administration's, never past reachMaxL. */
  reachL: 15, reachMaxL: 20
});

/** MSC.137(76) 5.3.3.1: the 10°/10° zig-zag's first overshoot limit (°) by her L/V (s). */
export const firstOver10 = (LV) => (LV < 10 ? 10 : LV >= 30 ? 20 : 5 + LV / 2);
/** MSC.137(76) 5.3.3.2: the 10°/10° zig-zag's second overshoot limit (°) by her L/V (s). */
export const secondOver10 = (LV) => (LV < 10 ? 25 : LV >= 30 ? 40 : 17.5 + 0.75 * LV);

export const TRIALS_GUIDE = Object.freeze({
  /** MSC/Circ.1053 2.2.1.2.6: the approach kept steady at least this long (s) before the test. */
  approachS: 120,
  /** Steady: her heading within this (°) of where it was, her speed within this (kn) of her test speed, her rate of turn under this (°/s). */
  steadyDeg: 1, steadyKn: 0.2, rotDegS: 0.1,
  /** The approach's telegraph order (full ahead: her test speed here) and the stop's. */
  ahead: 4, astern: -3,
  /** A helm order this far off amidships (°), in hand steering, starts a turning circle or a zig-zag. */
  triggerDeg: 7,
  /** Each order given within this (s) of its moment, and the helm within this (°) of what the trial wants. */
  orderS: 5, helmDeg: 1,
  /** MSC/Circ.1053 2.2.1.3: the turn carried on to this heading change (°). */
  turnDeg: 360,
  /** A trial not done in this time (s) is left unfinished. */
  maxS: 1800,
  /** Her track for the plot: a point every plotS (s) or plotDeg (°) of turn, at most plotMax points. */
  plotS: 2, plotDeg: 5, plotMax: 1024,
  /** Her approach run for the drill: this long (s) at full ahead, in steps of dt (s), before the run starts. */
  settleS: 1500, dt: 0.25
});

const RAD = Math.PI / 180;
const norm180 = (d) => ((d % 360) + 540) % 360 - 180;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const f1 = (x) => x.toFixed(1), f2 = (x) => x.toFixed(2);
const pad3 = (h) => String(Math.round(((h % 360) + 360) % 360) % 360).padStart(3, '0');

/** A helm order in words: amidships, 10° to starboard, 35° to port. */
export const helmWords = (h) => (!h ? 'amidships' : `${Math.abs(Math.round(h))}° to ${h > 0 ? 'starboard' : 'port'}`);

/**
 * Her approach run: `s` (s) at the order she has with the helm amidships, stepped by `step(st, dt)`, then put
 * back where and on the heading she was. Her speed and the hull model's state are the steady ones.
 */
export function steadyAhead(st, step, { s = TRIALS_GUIDE.settleS, dt = TRIALS_GUIDE.dt } = {}) {
  const { e, n, heading } = st;
  st.helm = 0;
  for (let t = 0; t < s; t += dt) step(st, dt);
  Object.assign(st, { e, n, heading });
  return st;
}

/** What every meter keeps: the frame of her heading when the order was given, and her track in it. */
function meter(kind, st, side, guide) {
  const h = st.heading * RAD;
  const m = {
    kind, side, L: st.spec.L, speed0: st.speed, heading0: st.heading,
    e0: st.e, n0: st.n, sin: Math.sin(h), cos: Math.cos(h),
    /** Where she was at the last sample (m) and her heading then (°). */
    e: st.e, n: st.n, last: st.heading,
    /** Time since the order (s); along and across her first heading (m, to starboard positive); heading change (°, to starboard positive); distance run (m). */
    t: 0, along: 0, across: 0, hd: 0, dist: 0,
    done: false,
    /** Her track as [t, across, along, heading change] fours, `points` of them. */
    plot: new Float32Array(guide.plotMax * 4), points: 0, plotS: guide.plotS, nextS: 0, plotHd: 0, plotDeg: guide.plotDeg
  };
  mark(m);
  return m;
}

/** A point of her track for the plot; a full plot keeps every other point and takes them half as often. */
function mark(m) {
  if (m.points * 4 >= m.plot.length) {
    const half = Math.ceil(m.points / 2);
    for (let i = 1; i < half; i++) m.plot.copyWithin(4 * i, 8 * i, 8 * i + 4);
    m.points = half;
    m.plotS *= 2;
  }
  const i = 4 * m.points++;
  m.plot[i] = m.t; m.plot[i + 1] = m.across; m.plot[i + 2] = m.along; m.plot[i + 3] = m.hd;
  m.nextS = m.t + m.plotS;
  m.plotHd = m.hd;
}

/** One sample of her track: `t` (s since the order), where she is and her heading. */
function track(m, t, st) {
  m.t = t;
  m.hd += norm180(st.heading - m.last);
  m.last = st.heading;
  m.dist += Math.hypot(st.e - m.e, st.n - m.n);
  m.e = st.e; m.n = st.n;
  const de = st.e - m.e0, dn = st.n - m.n0;
  m.along = de * m.sin + dn * m.cos;
  m.across = de * m.cos - dn * m.sin;
  if (t >= m.nextS || Math.abs(m.hd - m.plotHd) >= m.plotDeg) mark(m);
}

/**
 * The turning circle (MSC.137(76) 4.2.2–4.2.4), to `side` (+1 starboard, −1 port): the advance and the
 * transfer (m) when she has turned 90°, the tactical diameter (m) at 180°, the times to 10°, 90°, 180° and
 * 360°, and her speed (m/s) at 360°, when it is done.
 */
export function turnMeter(st, side = 1, guide = TRIALS_GUIDE) {
  const m = Object.assign(meter('turn', st, side, guide), {
    advance: null, transfer: null, tactical: null, t10: null, t90: null, t180: null, t360: null, speedEnd: null
  });
  m.sample = (t, s) => {
    track(m, t, s);
    const turned = side * m.hd;
    if (m.t10 === null && turned >= 10) m.t10 = t;
    if (m.advance === null && turned >= 90) { m.advance = m.along; m.transfer = side * m.across; m.t90 = t; mark(m); }
    if (m.tactical === null && turned >= 180) { m.tactical = side * m.across; m.t180 = t; mark(m); }
    if (!m.done && turned >= guide.turnDeg) { m.t360 = t; m.speedEnd = s.speed; m.done = true; mark(m); }
  };
  return m;
}

/**
 * A zig-zag of `a`° of rudder at `a`° off the base course (MSC.137(76) 4.2.5–4.2.9), the first execute to
 * `side`: `helm` the order wanted now; the executes' times; the time and the distance run to the second
 * execute (the initial turning: with 10°, MSC.137(76) 5.3.2's); the first two overshoots (°); her L/V (s).
 */
export function zigZagMeter(st, a, side = 1, guide = TRIALS_GUIDE) {
  const m = Object.assign(meter('zigzag', st, side, guide), {
    a, LV: st.spec.L / st.speed, helm: side * a, executes: [0], t1: null, reach1: null, over: [], peaks: [],
    phase: 1, checks: 0, peak: 0
  });
  m.sample = (t, s) => {
    track(m, t, s);
    const hd = side * m.hd;
    if (m.checks > 0) m.peak = m.phase < 0 ? Math.max(m.peak, hd) : Math.min(m.peak, hd);
    if ((m.phase > 0 && hd >= a) || (m.phase < 0 && hd <= -a)) {
      if (++m.checks > 1) { m.over.push(Math.abs(m.peak) - a); m.peaks.push(m.peak * side); } else { m.t1 = t; m.reach1 = m.dist; }
      m.phase = -m.phase;
      m.helm = side * m.phase * a;
      m.peak = hd;
      m.executes.push(t);
      mark(m);
    }
    if (!m.done && m.over.length >= 2) { m.done = true; mark(m); }
  };
  return m;
}

/**
 * The full astern stop (MSC.137(76) 4.2.10–4.2.11): the track reach (m) from the order until she is
 * stopped in the water, the time, the head reach along her first heading and the lateral deviation (m).
 */
export function stopMeter(st, guide = TRIALS_GUIDE) {
  const m = Object.assign(meter('stop', st, 0, guide), { time: null, headReach: null, lateral: null });
  m.sample = (t, s) => {
    track(m, t, s);
    if (!m.done && s.speed <= 0) { m.done = true; m.time = t; m.headReach = m.along; m.lateral = m.across; mark(m); }
  };
  return m;
}

/**
 * A trial on a ship alone: `step(st, dt)` steps her (her own `st.trial` unless given), the meter samples
 * her after each step until `until(meter)` or `maxS`, and a zig-zag's helm follows the meter's executes.
 */
export function runTrial(st, m, { dt = TRIALS_GUIDE.dt, maxS = 3600, until = (x) => x.done, step = st.trial } = {}) {
  for (let t = 0; t < maxS && !until(m); t += dt) {
    step(st, dt);
    m.sample(t + dt, st);
    if (m.kind === 'zigzag') st.helm = m.helm;
  }
  return m;
}

/**
 * The drill: she picks a trial, steadies her at full ahead, gives its orders as the panel calls them, and
 * each trial is measured from her track and kept with what went wrong in it. `spec` her ship, `model` her
 * hull model's trial factory (js/sim.js `hull.trial`) for her poster's figures; `testSpeed` (m/s) her steady
 * speed at full ahead, the test speed her approach is to be at; `note(at, text)` puts a line in her record.
 * @param {{drill?: boolean, spec?: object, model?: (() => Function) | null, testSpeed?: number, note?: ((at: number, text: string) => void) | null, guide?: typeof TRIALS_GUIDE}} [o]
 */
export function createSeaTrials({ drill = false, spec = null, model = null, testSpeed = 0, note = null, guide = TRIALS_GUIDE } = {}) {
  const G = guide, L = spec?.L ?? 0;
  const posters = {};
  const fault = (r, key, text) => { if (!r.flags[key]) { r.flags[key] = true; r.faults.push(text); d.rev++; } };
  const finish = (r, complete) => {
    r.complete = complete;
    r.end = r.at + r.meter.t;
    d.results[r.id] = r;
    d.log.push({ id: r.id, at: r.at, end: r.end, complete, faults: r.faults.length });
    note?.(r.end, `Sea trial ${complete ? 'done' : 'not finished'}: ${TRIALS[r.id].label.toLowerCase()}. ${trialSummary(d, r)}.`);
    d.run = null;
    d.last = r;
    d.phase = 'idle';
    unsteady();
    d.rev++;
  };
  /** Her approach starts again: a trial, or the end of one, is no steady approach. */
  const unsteady = () => { d.steadyFrom = null; d.steadyS = 0; };
  const d = {
    drill: !!drill && !!spec,
    L,
    /** Whether the IMO standards apply to her (MSC.137(76) 3.1). */
    imo: L >= IMO_STANDARDS.minL,
    /** Her test speed (m/s): her steady speed at full ahead (MSC.137(76) 4.2.1 has at least 90 % of her speed at 85 % of her engine's output). */
    testSpeed,
    /** The trial picked (a TRIALS key) and where it stands: 'idle', 'approach' (steadying for it), 'run'. */
    pick: null, phase: 'idle',
    /** The steady approach: since when (s), on what heading (°), and how long so far (s). */
    steadyFrom: null, refHeading: 0, steadyS: 0,
    /** The trial running: { id, at, meter, approachS, faults, flags }. */
    run: null,
    /** Each trial's last run, by TRIALS key; the last one finished; every one finished in order. */
    results: {}, last: null, log: [],
    /** Counts what the panel shows changing. */
    rev: 0,
    /** Picks the trial to run next: she then steadies her for it. False while one runs. */
    choose(id) {
      if (!d.drill || !TRIALS[id] || d.run) return false;
      d.pick = id;
      d.phase = 'approach';
      d.rev++;
      return true;
    },
    /** Gives up the trial running (nothing kept of it); she steadies her again for the same one. */
    abandon() {
      if (!d.run) return false;
      d.run = null;
      d.phase = 'approach';
      unsteady();
      d.rev++;
      return true;
    },
    /** Whether she is at full ahead and her test speed. */
    atSpeed: (own) => own.telegraph === G.ahead && (!d.testSpeed || Math.abs(own.speed - d.testSpeed) <= G.steadyKn * KN),
    /** Whether her approach has been steady long enough for the trial. */
    get ready() { return d.phase === 'approach' && d.steadyS >= G.approachS; },
    /**
     * Before the ship model's step at `time` (s): the trial's first order given (the helm put over in hand
     * steering, or the engine taken off full ahead for the stop) starts it, measured from where she is.
     */
    before(time, own, mode) {
      if (!d.drill || d.phase !== 'approach') return;
      const tr = TRIALS[d.pick];
      const go = tr.kind === 'stop' ? own.telegraph < G.ahead : mode === 'hand' && Math.abs(own.helm ?? 0) >= G.triggerDeg;
      if (!go) return;
      const m = tr.kind === 'turn' ? turnMeter(own, tr.side, G) : tr.kind === 'zigzag' ? zigZagMeter(own, tr.rudder, tr.side, G) : stopMeter(own, G);
      const r = d.run = { id: d.pick, at: time, end: null, meter: m, approachS: d.steadyS, faults: [], flags: {}, complete: false, heading0: own.heading, speedKn: own.speed / KN };
      d.phase = 'run';
      const steadyS = d.steadyS;
      unsteady();
      note?.(time, `Sea trial: ${tr.label.toLowerCase()}, from ${pad3(own.heading)}° at ${f1(own.speed / KN)} kn.`);
      if (steadyS < G.approachS) fault(r, 'approach', `Not steady on the approach: ${mmss(steadyS)} of the ${mmss(G.approachS)} at her test speed on a steady heading`);
      d.rev++;
    },
    /** After the ship model's step, at `time` (s): the approach's steadiness, or the trial measured and its orders checked. */
    step(time, own, mode) {
      if (!d.drill) return;
      if (d.run) return runStep(time, own, mode);
      const steady = d.steadyFrom !== null && d.atSpeed(own) && Math.abs(own.rot ?? 0) <= G.rotDegS
        && Math.abs(norm180(own.heading - d.refHeading)) <= G.steadyDeg;
      if (!steady) { d.steadyFrom = time; d.refHeading = own.heading; }
      d.steadyS = time - d.steadyFrom;
    },
    /** The frame moved under her (js/rebase.js): the trial's positions with it. */
    rebase(T) {
      const m = d.run?.meter;
      if (!m) return;
      m.e0 = T.e(m.e0); m.n0 = T.n(m.n0);
      m.e = T.e(m.e); m.n = T.n(m.n);
    },
    /**
     * Her poster's figures for a trial (js/poster.js, from full ahead): a turning trial's or the crash stop's;
     * null for a zig-zag (the poster has none). Worked out once each.
     */
    poster(id) {
      const tr = TRIALS[id];
      if (!d.drill || !tr || tr.kind === 'zigzag') return null;
      if (!(id in posters)) posters[id] = tr.kind === 'turn' ? turningTrial(spec, G.ahead, tr.side, model) : stoppingTrial(spec, G.ahead, G.astern, model);
      return posters[id];
    }
  };

  function runStep(time, own, mode) {
    const r = d.run, m = r.meter, tr = TRIALS[r.id], t = time - r.at;
    m.sample(t, own);
    const helm = mode === 'hand' ? own.helm ?? 0 : null;
    if (tr.kind === 'stop') {
      if (t > G.orderS && own.telegraph !== G.astern) fault(r, 'engine', `Not full astern within ${G.orderS} s of the order (${mmss(t)})`);
      if (t > G.orderS && (helm === null || Math.abs(helm) > G.helmDeg)) fault(r, 'rudder', `The rudder not kept amidships in hand steering (${mmss(t)})`);
    } else {
      if (own.telegraph !== G.ahead) fault(r, 'engine', `The engine taken off full ahead (${mmss(t)}): the trial keeps it as it was`);
      const want = tr.kind === 'zigzag' ? m.helm : tr.side * tr.rudder;
      const due = tr.kind === 'zigzag' ? m.executes[m.executes.length - 1] : 0;
      if (t - due > G.orderS && (helm === null || Math.abs(helm - want) > G.helmDeg)) {
        fault(r, 'rudder', `Wrong rudder: ${helm === null ? 'not in hand steering' : helmWords(helm)} at ${mmss(t)}, ${helmWords(want)} wanted${tr.kind === 'zigzag' ? ` from ${mmss(due)}` : ''}`);
      }
    }
    if (m.done) finish(r, true);
    else if (t >= G.maxS) { fault(r, 'time', `Not finished in ${G.maxS / 60} min`); finish(r, false); }
  }
  return d;
}

/**
 * A trial's figures against the standards and her poster: rows of { id, name, value, limit, pass, poster }
 * (`pass` null where no standard applies, or none to her length).
 */
export function trialChecks(d, r) {
  const tr = TRIALS[r.id], m = r.meter, L = m.L, S = IMO_STANDARDS, imo = d.imo;
  const len = (x) => (x === null ? '—' : `${f2(x / L)} L`);
  const time = (x) => (x === null ? '—' : mmss(x));
  const within = (x, lim) => (!imo || x === null ? null : x <= lim + 1e-9);
  const p = d.poster(r.id);
  if (tr.kind === 'turn') {
    return [
      { id: 'advance', name: 'Advance', value: len(m.advance), limit: `≤ ${S.advanceL} L`, pass: within(m.advance === null ? null : m.advance / L, S.advanceL), poster: p ? len(p.advance) : '—' },
      { id: 'transfer', name: 'Transfer', value: len(m.transfer), limit: '', pass: null, poster: p ? len(p.transfer) : '—' },
      { id: 'tactical', name: 'Tactical diameter', value: len(m.tactical), limit: `≤ ${S.tacticalL} L`, pass: within(m.tactical === null ? null : m.tactical / L, S.tacticalL), poster: p ? len(p.tactical) : '—' },
      { id: 't90', name: 'Time to 90°', value: time(m.t90), limit: '', pass: null, poster: p ? time(p.t90) : '—' },
      { id: 't180', name: 'Time to 180°', value: time(m.t180), limit: '', pass: null, poster: p ? time(p.t180) : '—' }
    ];
  }
  if (tr.kind === 'zigzag') {
    const ten = m.a === 10, over = (i) => (m.over[i] === undefined ? '—' : `${f1(m.over[i])}°`);
    const lim1 = ten ? firstOver10(m.LV) : S.first20, lim2 = ten ? secondOver10(m.LV) : null;
    return [
      { id: 'lv', name: 'L/V', value: `${f1(m.LV)} s`, limit: '', pass: null, poster: '—' },
      { id: 'initial', name: `Run to ${m.a}° of heading`, value: len(m.reach1), limit: ten ? `≤ ${S.initialL} L` : '', pass: ten ? within(m.reach1 === null ? null : m.reach1 / L, S.initialL) : null, poster: '—' },
      { id: 't1', name: 'Initial turning time', value: time(m.t1), limit: '', pass: null, poster: '—' },
      { id: 'over1', name: 'First overshoot', value: over(0), limit: `≤ ${f1(lim1)}°`, pass: within(m.over[0] ?? null, lim1), poster: '—' },
      { id: 'over2', name: 'Second overshoot', value: over(1), limit: lim2 === null ? '' : `≤ ${f1(lim2)}°`, pass: lim2 === null ? null : within(m.over[1] ?? null, lim2), poster: '—' }
    ];
  }
  return [
    { id: 'reach', name: 'Track reach', value: len(m.done ? m.dist : null), limit: `≤ ${S.reachL} L`, pass: within(m.done ? m.dist / L : null, S.reachL), poster: p ? len(p.trackReach) : '—' },
    { id: 'time', name: 'Time to stop', value: time(m.time), limit: '', pass: null, poster: p ? time(p.time) : '—' },
    { id: 'head', name: 'Head reach', value: len(m.headReach), limit: '', pass: null, poster: p ? len(p.headReach) : '—' },
    { id: 'lateral', name: 'Lateral deviation', value: len(m.lateral), limit: '', pass: null, poster: p ? len(p.lateral) : '—' }
  ];
}

/** Whether a trial passes: run as the procedure says, finished, and within every standard that applies to her. */
export function trialPassed(d, r) {
  if (!r.complete || r.faults.length) return false;
  return trialChecks(d, r).every((c) => c.pass !== false);
}

/** What she is to do now, for the panel: the approach, the order due, the trial's progress. */
export function trialsPrompt(d, own) {
  if (!d?.drill) return '';
  const G = TRIALS_GUIDE;
  if (d.run) {
    const r = d.run, m = r.meter, tr = TRIALS[r.id];
    if (tr.kind === 'turn') return `Helm ${helmWords(tr.side * tr.rudder)}, engine full ahead: turned ${Math.round(Math.abs(m.hd))}° of ${G.turnDeg}°.`;
    if (tr.kind === 'stop') return `Full astern, the helm amidships: ${f1(own.speed / KN)} kn through the water.`;
    const due = m.executes[m.executes.length - 1];
    const off = m.hd === 0 ? 'on the base course' : `${f1(Math.abs(m.hd))}° to ${m.hd > 0 ? 'starboard' : 'port'} of the base course`;
    if (due > 0 && m.t - due <= G.orderS) return `Execute now: ${helmWords(m.helm)}. Heading ${off}.`;
    return `Helm ${helmWords(m.helm)}: next execute at ${m.a}° to ${m.helm > 0 ? 'starboard' : 'port'} of the base course; heading ${off}.`;
  }
  if (d.phase !== 'approach') return d.last ? `${TRIALS[d.last.id].label}: done. Pick the next trial.` : 'Pick a trial, then steady her for it.';
  const tr = TRIALS[d.pick];
  if (own.telegraph !== G.ahead) return 'Approach: ring full ahead, and steady her on a heading with the helm amidships.';
  if (!d.atSpeed(own)) return `Approach: full ahead, working up to her test speed: ${f1(own.speed / KN)} of ${f1(d.testSpeed / KN)} kn.`;
  if (!d.ready) return `Approach: full ahead, steady on ${pad3(d.refHeading)}° with the least helm: ${mmss(d.steadyS)} of ${mmss(G.approachS)}.`;
  const order = tr.kind === 'stop' ? 'full astern, the helm amidships in hand steering'
    : tr.kind === 'turn' ? `hard over, ${helmWords(tr.side * tr.rudder)}` : `${helmWords(tr.side * tr.rudder)}`;
  return `Steady on ${pad3(d.refHeading)}° at full ahead. Execute now: ${order}.`;
}

/** A finished trial in a few words: its main figures, or why it is not scored. */
export function trialSummary(d, r) {
  const m = r.meter, L = m.L, tr = TRIALS[r.id];
  const fig = tr.kind === 'turn' ? `advance ${m.advance === null ? '—' : f2(m.advance / L)} L, tactical diameter ${m.tactical === null ? '—' : f2(m.tactical / L)} L`
    : tr.kind === 'zigzag' ? `overshoots ${m.over.length ? m.over.map((v) => `${f1(v)}°`).join(' and ') : '—'} (L/V ${f1(m.LV)} s)`
      : `track reach ${m.done ? f2(m.dist / L) : '—'} L${m.time === null ? '' : ` in ${mmss(m.time)}`}`;
  return `${fig[0].toUpperCase()}${fig.slice(1)}${r.faults.length ? `; ${r.faults.join('; ')}` : ''}`;
}

/** The briefing's task for the drill. */
export function seaTrialsTask(d) {
  if (!d?.drill) return '';
  return `Run her sea trials (IMO MSC.137(76)): pick a trial on the Sea trials panel, steady her at full ahead for ${TRIALS_GUIDE.approachS / 60} minutes with the least helm, then give the orders yourself as the panel calls them: the 35° turning circle to each side, the 10°/10° and 20°/20° zig-zags and the crash stop. Each is measured from her track against the standards and her wheelhouse poster.`;
}

/** The debrief's rows for the drill: each trial run, and whether she ran any. */
export function seaTrialsRows(d, { over = false } = {}) {
  if (!d?.drill) return [];
  const rows = [];
  for (const id of Object.keys(TRIALS)) {
    const r = d.results[id];
    if (!r) continue;
    rows.push({
      id: `trials-${id}`,
      label: `Sea trial: ${TRIALS[id].label}${d.imo ? ', run as MSC/Circ.1053 says and within MSC.137(76)' : ', run as MSC/Circ.1053 says'}`,
      pass: trialPassed(d, r),
      value: `${trialSummary(d, r)}${d.imo ? '' : `; the standards apply from ${IMO_STANDARDS.minL} m, for reference only`}`,
      at: r.at
    });
  }
  if (!rows.length) rows.push({ id: 'trials-none', label: 'Sea trials run (IMO MSC.137(76))', pass: over ? false : null, value: 'No trial finished', at: null });
  return rows;
}
