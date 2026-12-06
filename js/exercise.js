/**
 * The exercise around a session: briefing, recording, assessment and coaching.
 *
 * A simulator exercise runs as brief → (familiarise) → run → debrief, the shape
 * STCW Code A-I/12 asks of simulator training: a briefing with the objectives
 * and the performance criteria, time to plan and to get to know the ship, and
 * a debrief that goes back over what happened. This module holds the parts of
 * that which do not touch the DOM, so node tests can run them:
 *
 *   · briefing(session, ctx)  – objectives, tasks, criteria, ship particulars, conditions
 *   · createRecorder()        – samples of own ship and traffic plus timed events, for the replay
 *   · noteAlerts(rec, list, t, clock) – alert raised / acknowledged events from the BAM list
 *   · assess(session, ctx)    – the criteria with their values and the time each one refers to
 *   · createCoach()           – training-mode hints, each given once, on triggers
 *
 * Every threshold here is this exercise's guide, not an STCW, COLREG or IMO number.
 * The assessment is formative: it describes the run against the guides; it is not
 * a validated assessment of competence.
 */

import { TARGET_GUIDE } from './targets.js';
import { KEEL_GUIDE } from './keel.js';
import { ROUTE_GUIDE } from './route.js';

const NM = 1852;
const KN = NM / 3600;

export const MODES = Object.freeze({
  training: { label: 'Training', hints: true, note: 'Coaching hints and spoken alerts are on.' },
  assessment: { label: 'Assessment', hints: false, note: 'No hints. The debrief shows the run against the criteria below.' }
});

/** Exercise guides for the assessment (not STCW, COLREG or IMO numbers). */
export const EXERCISE_GUIDE = Object.freeze({
  /** An alarm should be acknowledged within this time (s). */
  ackAlarmS: 60,
  /** Samples for the replay, one every this many simulated seconds. */
  sampleS: 5,
  /** At most this many samples are kept (four hours at 5 s). */
  maxSamples: 2880,
  /** At most this many events are kept. */
  maxEvents: 600
});

// No "-0.0": a value that rounds to zero is shown as zero.
const f1 = (v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1), f2 = (v) => v.toFixed(2);
export const clock = (t) => {
  const s = Math.max(0, Math.round(t));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/* ── Briefing ─────────────────────────────────────────────────────────── */

/**
 * The briefing card: what to do, how the run is judged, the ship and the conditions.
 * @param {object} session from createSession
 * @param {{mode?: string, daylight?: string, route?: boolean}} ctx
 */
export function briefing(session, ctx = {}) {
  const { area, keel: c, options: o } = session;
  const mode = MODES[ctx.mode] ? ctx.mode : 'training';
  const objective = area.scenario.objective ?? `${area.label}: complete the passage.`;
  const tasks = [
    'Plan before you start: check the route, the depths against your draught, and the traffic picture.',
    'Keep a proper lookout by sight, radar and AIS; acquire the targets that matter and watch their CPA and TCPA.',
    'Take early and substantial action to avoid collision, as the COLREGs require for your role.',
    `Keep a safe under-keel clearance: squat grows with speed in shallow water (guide: ${KEEL_GUIDE.ukcM} m net).`,
    'Acknowledge alerts and deal with their cause.'
  ];
  if (session.vis.restricted) tasks.splice(2, 0, 'Visibility is restricted: proceed at a safe speed (Rule 6) and follow Rule 19 for ships not in sight.');
  if (o.ais === 'none') tasks.splice(1, 1, 'No AIS in this exercise: acquire echoes on the radar to get their CPA and TCPA.');
  const criteria = [
    'No collision and no grounding.',
    `No ship inside a CPA of ${TARGET_GUIDE.cpaNm} NM where you could have kept her out (encounters are scored in the debrief).`,
    `Net under-keel clearance at or above ${KEEL_GUIDE.ukcM} m.`,
    ctx.route ? `Within the route's cross-track limit (${ROUTE_GUIDE.xtdM} m unless the leg says otherwise).` : 'No route is loaded: cross-track error is not judged.',
    `Alarms acknowledged within ${EXERCISE_GUIDE.ackAlarmS} s.`,
    'The passage completed.'
  ];
  const ship = [
    ['Ship', session.shipLabel],
    ['Loading', c.label],
    ['Length × beam', `${f1(c.L)} × ${f1(c.B)} m`],
    ['Draught fwd / aft', `${f2(c.fwd)} / ${f2(c.aft)} m`],
    ['Displacement', `${Math.round(c.disp).toLocaleString('en-GB')} t`],
    ['GM fluid', `${f2(c.gmFluid)} m`]
  ];
  const windFrom = session.own.env.windFrom, windKn = session.own.env.windKn;
  const conditions = [
    ['Area', area.label],
    ['Light', ctx.daylight === 'day' ? 'Day' : 'Night'],
    ['Visibility', session.vis.label],
    ['Sea', session.sea.label],
    ['Wind', windKn ? `${String(windFrom).padStart(3, '0')}° ${Math.round(windKn)} kn` : 'Calm'],
    ['Traffic', o.density[0].toUpperCase() + o.density.slice(1)],
    ['AIS', o.ais === 'none' ? 'None (radar only)' : 'Carried as required'],
    ['Water density', `${c.rho.toFixed(3)} t/m³`]
  ];
  return {
    title: `${area.label} — ${MODES[mode].label.toLowerCase()} run`,
    mode, modeLabel: MODES[mode].label, modeNote: MODES[mode].note,
    objective, tasks, criteria, ship, conditions,
    fine: 'Criteria and thresholds are this exercise\'s guides, not STCW, COLREG or IMO numbers. The debrief is formative feedback, not a validated assessment.'
  };
}

/* ── Recorder ─────────────────────────────────────────────────────────── */

/**
 * Samples of own ship and the traffic, and timed events, for the replay and the debrief.
 * Call `sample(session, sogKn)` every step; it keeps one sample every `sampleS` of simulated time.
 */
export function createRecorder({ guide = EXERCISE_GUIDE } = {}) {
  const rec = {
    samples: [], events: [], next: 0,
    /** Ships ever seen, by id: name and size for the replay. */
    ships: new Map(),
    /** @param {number} sogKn own ship's speed over the ground (kn) */
    sample(s, sogKn, force = false) {
      if (!force && s.time < rec.next) return;
      rec.next = s.time + guide.sampleS;
      const own = s.own;
      const traffic = [];
      for (const t of s.traffic.ships) {
        if (t.alive === false) continue;
        if (!rec.ships.has(t.id)) rec.ships.set(t.id, { name: t.spec.name, L: t.spec.L, B: t.spec.B });
        traffic.push(t.id, Math.round(t.e), Math.round(t.n), Math.round(t.heading));
      }
      rec.samples.push({
        t: s.time, e: own.e, n: own.n, hdg: own.heading, stw: own.speed / KN, sog: sogKn,
        helm: own.helm ?? 0, telegraph: own.telegraph, ukc: s.ukc?.net ?? null, traffic
      });
      if (rec.samples.length > guide.maxSamples) rec.samples.splice(0, rec.samples.length - guide.maxSamples);
    },
    /** A timed event: kind is 'alert' | 'ack' | 'order' | 'result' | 'note'. */
    event(t, kind, text, extra = {}) {
      rec.events.push({ t, kind, text, ...extra });
      if (rec.events.length > guide.maxEvents) rec.events.splice(0, rec.events.length - guide.maxEvents);
    },
    get duration() { return rec.samples.length ? rec.samples[rec.samples.length - 1].t : 0; },
    /** The sample at or just before time t (binary search). */
    at(t) {
      const a = rec.samples;
      if (!a.length) return null;
      let lo = 0, hi = a.length - 1;
      if (t <= a[0].t) return a[0];
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (a[mid].t <= t) lo = mid; else hi = mid - 1;
      }
      return a[lo];
    }
  };
  return rec;
}

/**
 * Alert events from the BAM list: one 'alert' event when an alert first shows
 * and one 'ack' event when it is acknowledged, with the time it took on the
 * alert clock (which runs in real time while the simulation runs).
 * An acknowledged alert leaves the list when it clears; a rectified one that
 * was never acknowledged stays listed until it is, then leaves at once.
 * @param {object} rec the recorder
 * @param {{id:string, level:string, state:string, text:string, since:number}[]} list from the alert manager
 * @param {number} t simulated time, for the replay
 * @param {number} clockNow the alert clock, for response times
 */
export function noteAlerts(rec, list, t, clockNow) {
  const open = rec.open ??= new Map();
  const now = new Set();
  const ack = (m, id) => {
    m.acked = true;
    const after = Math.max(0, clockNow - m.since);
    rec.event(t, 'ack', `Acknowledged after ${Math.round(after)} s: ${m.text}`, { level: m.level, id, after });
  };
  for (const a of list) {
    if (a.level === 'caution') continue;
    now.add(a.id);
    let m = open.get(a.id);
    if (!m || (m.acked && a.state === 'unack')) {
      m = { level: a.level, since: a.since ?? clockNow, text: a.text, acked: false, rectified: false, t };
      open.set(a.id, m);
      rec.event(t, 'alert', a.text, { level: a.level, id: a.id });
    }
    if (a.level !== m.level && a.state === 'unack') m.level = a.level;
    m.rectified = a.state === 'rectified';
    if (!m.acked && a.state === 'ack') ack(m, a.id);
  }
  for (const [id, m] of open) {
    if (now.has(id)) continue;
    // Only an acknowledgement takes a rectified alert off the list.
    if (!m.acked && m.rectified) ack(m, id);
    open.delete(id);
  }
}

/** Alarms still waiting for acknowledgement longer than the guide (at the alert clock's now). */
export function lateAlarms(rec, clockNow) {
  return [...(rec.open ?? new Map()).values()].filter((m) => m.level === 'alarm' && !m.acked && clockNow - m.since > EXERCISE_GUIDE.ackAlarmS);
}

/* ── Assessment ───────────────────────────────────────────────────────── */

/**
 * The criteria with the value reached and the time the value refers to.
 * `pass` is true, false, or null when the criterion did not apply.
 * @param {object} session
 * @param {{maxXtd?: number, maxXtdAt?: number, xtdLimit?: number|null, encounters?: object[], lateAlarms?: number}} ctx
 */
export function assess(session, ctx = {}) {
  const { stats, result } = session;
  const rec = session.record;
  const rows = [];
  const ended = result?.kind;
  rows.push({
    id: 'safe', label: 'No collision or grounding',
    pass: ended === 'collision' || ended === 'grounding' ? false : true,
    value: ended === 'collision' || ended === 'grounding' ? result.text : 'None',
    at: ended === 'collision' || ended === 'grounding' ? result.time : null
  });
  const enc = ctx.encounters ?? [];
  const scored = enc.filter((r) => r.score && Number.isFinite(r.score.total));
  const worst = scored.length ? scored.reduce((a, b) => (b.score.total < a.score.total ? b : a)) : null;
  rows.push({
    id: 'encounters', label: 'Encounters handled (mean score, exercise rubric)',
    pass: scored.length ? Math.round(scored.reduce((a, r) => a + r.score.total, 0) / scored.length) >= 50 : null,
    value: scored.length ? `${Math.round(scored.reduce((a, r) => a + r.score.total, 0) / scored.length)} / 100 over ${scored.length}; lowest ${worst.score.total} (${worst.name})` : 'No encounter to judge',
    at: worst ? worst.firstRisk : null
  });
  rows.push({
    id: 'closest', label: `Closest ship (guide: CPA ${TARGET_GUIDE.cpaNm} NM)`,
    pass: Number.isFinite(stats.closest) ? stats.closest >= TARGET_GUIDE.cpaNm * NM : null,
    value: Number.isFinite(stats.closest) ? `${(stats.closest / NM).toFixed(2)} NM${stats.closestName ? ` — ${stats.closestName}` : ''}` : 'No ship',
    at: Number.isFinite(stats.closest) ? stats.closestAt ?? null : null
  });
  rows.push({
    id: 'ukc', label: `Least net UKC (guide: ${KEEL_GUIDE.ukcM} m)`,
    pass: Number.isFinite(stats.minNet) ? stats.minNet >= KEEL_GUIDE.ukcM : null,
    value: Number.isFinite(stats.minNet) ? `${f1(stats.minNet)} m` : 'Off the chart',
    at: Number.isFinite(stats.minNet) ? stats.minNetAt ?? null : null
  });
  const lim = ctx.xtdLimit ?? null;
  rows.push({
    id: 'xtd', label: lim ? `Largest XTD (limit ${lim} m)` : 'Largest XTD',
    pass: lim && ctx.maxXtd != null ? ctx.maxXtd <= lim : null,
    value: lim ? `${Math.round(ctx.maxXtd ?? 0)} m` : 'No route monitored',
    at: lim ? ctx.maxXtdAt ?? null : null
  });
  const acks = rec ? rec.events.filter((e) => e.kind === 'ack' && e.level === 'alarm') : [];
  const alarms = rec ? rec.events.filter((e) => e.kind === 'alert' && e.level === 'alarm') : [];
  const late = acks.filter((e) => e.after > EXERCISE_GUIDE.ackAlarmS).length + (ctx.lateAlarms ?? 0);
  const slowest = acks.length ? acks.reduce((a, b) => (b.after > a.after ? b : a)) : null;
  rows.push({
    id: 'ack', label: `Alarms acknowledged (guide: within ${EXERCISE_GUIDE.ackAlarmS} s)`,
    pass: alarms.length ? late === 0 : null,
    value: alarms.length ? `${acks.length} of ${alarms.length} acknowledged${slowest ? `; slowest ${Math.round(slowest.after)} s` : ''}${late ? `; ${late} late` : ''}` : 'No alarm',
    at: slowest && slowest.after > EXERCISE_GUIDE.ackAlarmS ? slowest.t : alarms[0]?.t ?? null
  });
  rows.push({
    id: 'done', label: 'Passage completed',
    pass: ended === 'success',
    value: ended === 'success' ? 'Yes' : ended ? 'No' : 'Not yet',
    at: ended ? result.time : null
  });
  return rows;
}

/* ── Coaching (training mode) ─────────────────────────────────────────── */

/**
 * Hints on triggers, each given once per run. `update(ctx)` returns the next
 * hint to show, or null; ctx = { time, sensors, alerts, options, vis, ttCount, ukc }.
 */
export function createCoach() {
  const given = new Set();
  const since = new Map();
  const rules = [
    {
      id: 'start', when: (c) => c.time > 2 && c.time < 120,
      text: c0 => c0.sensors.telegraph === 0
        ? 'Ring the engine ahead with W (or ↑) and steer with A and D, 5° a press (Shift for 1°). X puts the helm amidships; K acknowledges an alert; F1 lists every key.'
        : 'Engine orders with W and S (or ↑ ↓); helm with A and D, 5° a press (Shift for 1°). X puts the helm amidships; K acknowledges an alert; F1 lists every key.'
    },
    {
      id: 'restricted', when: (c) => c.vis.restricted && c.time > 20,
      text: 'Visibility is restricted. Proceed at a safe speed for the conditions (Rule 6), use the radar, and remember Rule 19 for ships you cannot see.'
    },
    {
      id: 'radar-only', when: (c) => c.options.ais === 'none' && c.time > 90 && c.ttCount === 0,
      text: 'Nobody carries AIS here. On the radar press ACQ, then click an echo, to track it and read its CPA and TCPA.'
    },
    {
      id: 'dangerous', when: (c) => c.alerts.some((a) => a.id.startsWith('cpa-')),
      text: 'A target will pass inside the CPA guide. Decide early which rule applies, then make an alteration large enough for her to see it (Rule 8(b)): a series of small ones is hard to read. TRIAL on the radar tries a course and speed against every target first.'
    },
    {
      id: 'ack', when: (c) => {
        const a = c.alerts.find((x) => x.level === 'alarm' && x.state === 'unack');
        if (!a) { since.delete('ack'); return false; }
        if (!since.has('ack')) since.set('ack', c.time);
        return c.time - since.get('ack') > 20;
      },
      text: 'An alarm is waiting for acknowledgement: click it in the alert list or press K. M silences the sound for 30 s, but the cause still needs your action.'
    },
    {
      id: 'squat', when: (c) => c.ukc && (c.ukc.net < KEEL_GUIDE.ukcM || c.ukc.fnh >= KEEL_GUIDE.fnhCaution),
      text: 'Under-keel clearance is shrinking. Squat grows with about the square of the speed: easing the engine is the quickest way to win clearance back.'
    },
    {
      id: 'wheel-over', when: (c) => c.alerts.some((a) => a.id.startsWith('wop-')),
      text: 'Wheel-over ahead: start the turn as the ship reaches the wheel-over line on the chart, not at the waypoint itself.'
    },
    {
      id: 'xtd', when: (c) => c.alerts.some((a) => a.id === 'xtd'),
      text: 'You are off the planned track. Steer back towards the leg with a small, steady correction rather than a large swing.'
    }
  ];
  return {
    given,
    update(c) {
      for (const r of rules) {
        if (given.has(r.id)) continue;
        if (r.when(c)) { given.add(r.id); return { id: r.id, text: typeof r.text === 'function' ? r.text(c) : r.text }; }
      }
      return null;
    }
  };
}

/** A short spoken form of an alert: its priority and the part before the first colon. */
export function spokenAlert(a) {
  const head = String(a.text).split(/[:—]/)[0].trim();
  return `${a.level === 'alarm' ? 'Alarm' : a.level === 'warning' ? 'Warning' : 'Caution'}. ${head}.`;
}
