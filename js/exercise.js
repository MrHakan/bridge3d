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
import { shiftDeep } from './rebase.js';
import { KEEL_GUIDE } from './keel.js';
import { ROUTE_GUIDE } from './route.js';
import { fogRows, FOG_GUIDE } from './fog.js';
import { mobRows, MOB_GUIDE } from './mob.js';
import { sarRows } from './sar-drill.js';
import { CBD_TASK, dwrRows, PASSAGE_GUIDE } from './dwr.js';
import { bankRows } from './bank.js';
import { anchorRows, ANCHOR_GUIDE, SHACKLE } from './anchor.js';
import { berthingRows } from './berthing.js';
import { sounderRows, SOUNDER_GUIDE } from './sounder.js';
import { steerTestRows, steerTestTask } from './steer-test.js';
import { handoverRows, handoverTask } from './handover.js';
import { compassRows, compassTask } from './compass-error.js';
import { heavyRows, HEAVY_TASK } from './heavy-weather.js';
import { celestialRows, celestialTask } from './celestial-drill.js';
import { emergencyRows, emergencyTask } from './emergency.js';
import { cycloneRows, degrees } from './cyclone.js';
import { seaTrialsRows, seaTrialsTask } from './sea-trials.js';
import { emsteerRows, emsteerTask } from './emergency-steering.js';
import { identifyRows, identifyTask } from './identify.js';
import { signalRows, signalsTask } from './signals.js';
// Parallel indexing (js/pindex.js).
import { pindexRows, pindexTask } from './pindex.js';
import { IZMIT_NOTES } from './areas/izmit.js';
import { SUEZ_NOTES, canalRows } from './areas/suez.js';
import { coastalRows, coastalTask } from './coastal.js';
import { satcRows, SATC_GUIDE } from './gmdss/satc.js';
import { navtexRows, NAVTEX_GUIDE } from './gmdss/navtex.js';
import { dscRows, dscTask } from './gmdss/dsc.js';
import { vtsRows, vtsTask } from './vts.js';
import { vtsInstructionRows } from './net/vts-seat.js';
import { flotsamRows } from './flotsam.js';
import { fleetRows, FLEET_RULES_GUIDE } from './fleet-rules.js';
import { pilotRows, PILOT_GUIDE } from './pilot.js';
import { HELI_LIMITS, HELI_PASS, heliRows } from './heli.js';
import { TELEGRAPH } from './colreg/sim-core.js';
import { DAYLIGHT_TEXT } from './daylight.js';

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
  /** At most this many events are kept for the list and the replay (alarm outcomes are kept apart). */
  maxEvents: 600,
  /** Encounters: a mean score on the exercise's rubric at or above this passes. */
  encounterPass: 50
});

// No "-0.0": a value that rounds to zero is shown as zero.
const f1 = (v) => (Math.abs(v) < 0.05 ? 0 : v).toFixed(1), f2 = (v) => v.toFixed(2);
export const clock = (t) => {
  const s = Math.max(0, Math.round(t));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/* ── Criteria ─────────────────────────────────────────────────────────── */

/**
 * The criteria, as briefed and as judged: the briefing's list and the debrief's rows come from
 * these, so the trainee is judged on what was briefed. Rows without a `brief` are informational.
 */
export const CRITERIA = Object.freeze([
  { id: 'safe', brief: () => 'No collision and no grounding.' },
  { id: 'encounters', brief: () => `Encounters with a risk of collision handled: a mean score of at least ${EXERCISE_GUIDE.encounterPass} of 100 on the exercise's rubric (early, substantial and readily apparent action, by the rule that applies; a close pass you could have avoided costs points).` },
  { id: 'ukc', brief: () => `Net under-keel clearance at or above ${KEEL_GUIDE.ukcM} m.` },
  { id: 'xtd', brief: (ctx) => (ctx.route ? `Within each leg's cross-track limit (${ROUTE_GUIDE.xtdM} m unless the leg says otherwise) while the route is monitored.` : 'No route is loaded: cross-track error is not judged.') },
  { id: 'ack', brief: () => `Alarms acknowledged within ${EXERCISE_GUIDE.ackAlarmS} s.` },
  {
    id: 'fog', brief: (ctx) => (ctx.fog ? `In restricted visibility: the fog signal for making way or for stopped at intervals of not more than 2 minutes, and at anchor the bell (and the gong) every minute (Rule 35), and on hearing a fog signal forward of the beam, speed down to ${TELEGRAPH.find((t) => t.order === FOG_GUIDE.minSpeedOrder).label} or less within ${FOG_GUIDE.minSpeedS / 60} minutes unless there is no risk of collision (Rule 19(e); the time and the order are the exercise's guide).` : null)
  },
  {
    id: 'fleet', brief: (ctx) => (ctx.fleet ? `Through the fishing fleet: never between the two vessels of a pair trawler, never over a trawl or a drift net, and no fishing vessel passed closer than ${FLEET_RULES_GUIDE.failNm} NM. China MSA's guide for these waters is shown in the debrief for information: ${FLEET_RULES_GUIDE.cpaNm} NM off a fishing vessel, ${FLEET_RULES_GUIDE.sternNm} NM off a trawler's stern, ${FLEET_RULES_GUIDE.netsNm} NM off drift nets, and ${FLEET_RULES_GUIDE.denseKn} kn or less where the fleet is dense (${FLEET_RULES_GUIDE.fogKn} kn in restricted visibility).` : null)
  },
  { id: 'done', brief: () => 'The passage completed.' }
]);

/* ── Briefing ─────────────────────────────────────────────────────────── */

/**
 * The briefing card: what to do, how the run is judged, the ship and the conditions.
 * @param {object} session from createSession
 * @param {{mode?: string, daylight?: string, route?: boolean}} ctx
 */
export function briefing(session, ctx = {}) {
  const { area, keel: c, options: o } = session;
  const mode = MODES[ctx.mode] ? ctx.mode : 'training';
  const objective = session.cyclone ? `${session.cyclone.title}: keep clear of the 34 kt winds. Do not cross ahead of the storm.`
    : session.emergency?.on ? `Keep the ship safe while dealing with ${session.emergency.fire ? 'an engine room fire' : 'flooding after contact'}.`
    : session.heli ? 'A casualty needs a MEDEVAC. Meet Rescue 01 and hold steady for the winch.'
    : session.berthing ? `${area.label}: ${session.berthing.objective()}` : area.scenario.objective ?? `${area.label}: complete the passage.`;
  const tasks = [
    'Plan before you start: check the route, the depths against your draught, and the traffic picture.',
    'Keep a proper lookout by sight, radar and AIS; acquire the targets that matter and watch their CPA and TCPA.',
    'Take early and substantial action to avoid collision, as the COLREGs require for your role.',
    `Keep a safe under-keel clearance: squat grows with speed in shallow water (guide: ${KEEL_GUIDE.ukcM} m net).`,
    'Acknowledge alerts and deal with their cause.'
  ];
  const fog = !!(session.vis.restricted || session.vis.bank);
  if (session.vis.restricted) tasks.splice(2, 0, 'Visibility is restricted: sound the fog signal (Rule 35), proceed at a safe speed (Rule 6) and follow Rule 19 for ships not in sight.');
  else if (session.vis.bank) tasks.splice(2, 0, 'Fog is expected: when visibility closes in, sound the fog signal (Rule 35), proceed at a safe speed (Rule 6) and follow Rule 19 for ships not in sight.');
  else if (session.weather?.rain > 0) tasks.splice(2, 0, `Rain: a ship beyond about ${Math.round(session.vis.nm)} nm is not in sight, and Rule 19 applies to her until she is seen. No fog signals are asked for.`);
  if (o.ais === 'none') tasks.splice(1, 1, 'No AIS in this exercise: acquire echoes on the radar to get their CPA and TCPA.');
  if (session.dwr) tasks.unshift(CBD_TASK, 'Watch for the ferry, the trawl astern of the fishing vessel, the tug and her tow and a sailing yacht. Rules 10(i) and (j) do not relieve you of action to avoid collision (Rules 2, 8 and 17). In fog, sound one prolonged and two short blasts, even when stopped (Rule 35(c)).');
  // ── Gulf of Izmit: the exercise's own notes on what the chart does not carry (js/areas/izmit.js) ──
  if (area.id === 'izmit') tasks.push(...IZMIT_NOTES);
  if (session.izmitBridge) tasks.unshift(session.izmitBridge);
  // ── end Gulf of Izmit ──
  // ── Suez Canal: its notes, the El Qantara bridge (js/areas/suez.js) ──
  if (area.id === 'suez') tasks.push(...SUEZ_NOTES);
  if (session.suezBridge) tasks.unshift(session.suezBridge);
  // ── end Suez Canal ──
  const berth = session.anchorBerth;
  if (berth) {
    const sh = Math.round(session.anchors.scopeGuide(berth.depth) / SHACKLE);
    tasks.splice(1, 0, `Anchor in ${berth.name} (${berth.depth} m, within ${berth.r} m of its centre): about ${sh} shackles of cable there, and brought up, the anchor holding for ${ANCHOR_GUIDE.holdS / 60} minutes.${anchorShortWords(session.anchors, berth)}`);
  }
  if (session.berthing) tasks.splice(1, 0, session.berthing.brief(ctx.keyFor));
  if (session.steerTest?.drill) tasks.splice(1, 0, steerTestTask(session.steerTest));
  if (session.handover?.drill) tasks.unshift(handoverTask(session.handover));
  if (session.compass?.drill) tasks.splice(1, 0, compassTask(session.compass));
  if (session.heavyweather?.drill) tasks.unshift(HEAVY_TASK);
  if (session.celestial?.on) tasks.splice(1, 0, celestialTask(session.celestial));
  if (session.emergency?.on) tasks.splice(1, 0, emergencyTask(session.emergency));
  if (session.trials?.drill) tasks.splice(1, 0, seaTrialsTask(session.trials));
  if (session.emsteer?.drill) tasks.splice(1, 0, emsteerTask(session.emsteer));
  if (session.identify?.on) tasks.splice(1, 0, identifyTask(session.identify));
  if (session.cyclone) tasks.splice(0, 4,
    'She lies stopped. From the change of true wind in the last three hours, name the semicircle and estimate the bearing of the centre at relief.',
    'Read the six-hourly SafetyNET warnings. Plot each on the ECDIS. Compare the glass with normal for the hour; watch the swell and sky.',
    'Act early at the best speed practicable. Follow the wind round. Use heading control and up to ×72 between observations: 30 hours take 25 minutes.');
  // Manoeuvring and warning signals (js/signals.js): the drill's task; her own signals are not reminded.
  if (session.signals?.drill) tasks.splice(1, 0, signalsTask(session.signals));
  // Parallel indexing (js/pindex.js).
  if (session.pindex?.on) tasks.splice(1, 0, pindexTask(session.pindex));
  // Coastal navigation (js/coastal.js).
  if (session.coastal?.on) tasks.splice(1, 0, coastalTask(session.coastal));
  const snd = session.sounder;
  if (snd?.drill) {
    tasks.splice(1, 0, `Set up the echo sounder within ${SOUNDER_GUIDE.setupS / 60} minutes (U): the last watch left it as it was in ballast. ${snd.tasks.map((t) => t.text).join(' ')}`);
  }
  const sat = session.satc;
  if (sat?.drill) {
    tasks.splice(1, 0, `Keep the Inmarsat-C watch at the GMDSS station (6; the master has the conn while you are there): the last passage left the terminal logged in to a region now out of view. Within ${SATC_GUIDE.setupS / 60} minutes: ${sat.tasks.map((t) => t.text).join(' ')}`);
  }
  const td = session.tide;
  if (td && session.dwr) {
    tasks.splice(1, 0, 'Allow for the tidal stream. Check the charted depths plus the height of tide off Sandettie Bank. Watch the south-westbound lane close to port.');
  } else if (td) {
    const c = td.cfg;
    tasks.splice(1, 0, `Work the tide: the stream runs ${c.floodTo} from about HW ${c.port} −1 h to +5 h, ${c.ebbTo} the rest of the cycle, up to ${td.range === 'springs' ? c.springs.ebb : c.neaps.ebb} kn here today, and turns during the passage. Depths on the chart are to chart datum: the water under her keel is the charted depth plus the height of tide, so check the Varne and the banks against her draught at the time she is over them. The Varne (about 4 m at chart datum) lies under the south-west-going lane's centre line, and the plan the exercise starts with follows that line: amend it to pass north-west or south-east of the bank.`);
  }
  if (session.scenario.fleet) {
    tasks.splice(1, 0, 'Make your way through the fishing fleet: vessels engaged in fishing hold their courses and you keep out of their way (Rule 18). Pair trawlers tow one net between them 200 m apart: never pass between them. A drift-netter lies to a kilometre and more of nets: pass round the dan buoy at its end, not over them. Many show only their lights and shapes, not AIS.');
  }
  const dt = dscTask(session.dsc);
  if (dt) tasks.splice(1, 0, dt);
  const vt = vtsTask(session.vts);
  if (vt) tasks.splice(1, 0, vt);
  const ntx = session.navtex;
  if (ntx?.drill) {
    tasks.splice(1, 0, `Keep the NAVTEX watch at the GMDSS station (6): the receiver holds the messages of the last broadcast, and more come in on receipt. Read them and act on them: a hazard reported on her passage is passed ${NAVTEX_GUIDE.clearM} m or more off, and a SAR message's alarm answered within ${NAVTEX_GUIDE.sarReadS / 60} minutes.`);
  }
  const criteria = CRITERIA.map((c) => c.id === 'done' && session.emergency?.on ? null : c.brief({ ...ctx, fog, fleet: !!session.fleetRules })).filter(Boolean);
  if (session.emergency?.on) {
    const d = session.emergency;
    const limits = d.orders.map(([, name, seconds]) => `${name} ${seconds} s`);
    criteria.unshift(`Exercise guide, from ${d.fire ? 'the detector alarm' : 'contact'}: ${limits.join('; ')}.`);
  }
  if (session.cyclone) criteria.splice(0, criteria.length,
    'Name the semicircle, find the centre within 10° and plot the warning. The old 1-2-3 construction is for practice, not present warning-centre guidance.',
    'Stay outside the 34 kt winds. Exercise guide for early action in open water: hold the wind on the proper bow (10–45°) or quarter (110–160°) for ten minutes at full ahead, making at least 60% of full speed.');
  if (session.heli) {
    tasks.unshift(`Open VHF for the rendezvous, checklist and report. ${HELI_LIMITS}`);
    criteria.unshift(HELI_PASS);
  }
  if (session.dwr) criteria.push(`Exercise guides: at most ${PASSAGE_GUIDE.outsideS} s outside the DW limits after the entrance. Keep at least ${PASSAGE_GUIDE.gearM} m off the trawl and the tow.`);
  const ship = [
    ['Ship', session.shipLabel],
    ['Loading', c.label],
    ['Length × beam', `${f1(c.L)} × ${f1(c.B)} m`],
    ['Draught fwd / aft', `${f2(c.fwd)} / ${f2(c.aft)} m`],
    ['Displacement', `${Math.round(c.disp).toLocaleString('en-GB')} t`],
    ['GM fluid', `${f2(c.gmFluid)} m`]
  ];
  if (snd) {
    const x = snd.xdcr;
    ship.push(['Echo sounder', `transducers ${x.fwd.fromStem} m abaft the stem and ${x.aft.fromStern} m forward of the stern, ${f2(x.keel)} m above the keel`]);
  }
  const windFrom = session.own.env.windFrom, windKn = session.own.env.windKn;
  const conditions = [
    ['Area', area.label],
    ['Light', DAYLIGHT_TEXT[ctx.daylight] ?? 'Night'],
    ['Visibility', session.vis.brief ?? session.vis.label],
    ['Sea', session.sea.label],
    ['Rain', session.weather?.label ?? 'None'],
    ['Wind', windKn ? `${degrees(windFrom)} ${Math.round(windKn)} kn` : 'Calm'],
    ...(session.tide ? [['Tide', session.tide.describe(session.tideClock.t)]] : []),
    ['Traffic', session.cyclone ? 'None' : o.density[0].toUpperCase() + o.density.slice(1)],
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
    samples: [], events: [], next: 0, trimmed: 0,
    /** Every event ever recorded (the list keeps the latest maxEvents): a cursor that only grows. */
    total: 0,
    /** Alarm raised and acknowledged events, kept apart from the capped list for the assessment. */
    alarms: [],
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
        // The helm order (in NFU and on the autopilot the rudder angle), the rudder angle, the
        // steering mode and the autopilot's set heading.
        helm: s.steering?.mode === 'hand' ? own.helm ?? 0 : own.rudder ?? 0, rudder: own.rudder ?? 0, steer: s.steering?.mode ?? 'hand',
        set: s.steering?.mode === 'auto' ? s.steering.setHeading : null,
        telegraph: own.telegraph, ukc: s.ukc?.net ?? null, traffic
      });
      if (rec.samples.length > guide.maxSamples) {
        rec.samples.splice(0, rec.samples.length - guide.maxSamples);
        // Each hour of samples let go, the ships no kept sample has are let go too (a long passage meets
        // thousands): the replay draws only the samples kept.
        if (++rec.trimmed % 720 === 0) {
          const kept = new Set();
          for (const x of rec.samples) for (let k = 0; k < x.traffic.length; k += 4) kept.add(x.traffic[k]);
          for (const id of rec.ships.keys()) if (!kept.has(id)) rec.ships.delete(id);
        }
      }
    },
    /** Carries the samples and events into a moved frame (js/rebase.js): `T` its map, `seen` the rebase's. */
    shift(T, seen) {
      // A replay's drawing that keeps its samples' positions draws them again (js/replay.js).
      rec.frameRev = (rec.frameRev ?? 0) + 1;
      for (const x of rec.samples) {
        x.e = T.e(x.e); x.n = T.n(x.n);
        const a = x.traffic;
        // Not rounded again: a metre's rounding at each move would add up over a long passage.
        for (let i = 0; i < a.length; i += 4) { a[i + 1] = T.e(a[i + 1]); a[i + 2] = T.n(a[i + 2]); }
      }
      shiftDeep(rec.events, T, seen);
      shiftDeep(rec.alarms, T, seen);
    },
    /** A timed event: kind is 'alert' | 'ack' | 'order' | 'result' | 'note'. */
    event(t, kind, text, extra = {}) {
      const e = { t, kind, text, ...extra };
      rec.events.push(e);
      rec.total++;
      if ((kind === 'alert' || kind === 'ack') && e.level === 'alarm') rec.alarms.push(e);
      if (rec.events.length > guide.maxEvents) rec.events.splice(0, rec.events.length - guide.maxEvents);
    },
    /** Events recorded since the cursor `from` (a former `total`) that are still in the list. */
    since(from) {
      const n = Math.min(rec.events.length, Math.max(0, rec.total - from));
      return rec.events.slice(rec.events.length - n);
    },
    get duration() { return rec.samples.length ? rec.samples[rec.samples.length - 1].t : 0; },
    /** The earliest time the replay still holds (older samples are dropped on a long run). */
    get start() { return rec.samples.length ? rec.samples[0].t : 0; },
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
function ackOpen(rec, m, id, t, clockNow) {
  m.acked = true;
  const after = Math.max(0, clockNow - m.since);
  rec.event(t, 'ack', `Acknowledged after ${Math.round(after)} s: ${m.text}`, { level: m.level, id, after, raisedAt: m.t });
}

function openAlert(rec, a, t, clockNow) {
  // Timed from when it last began to wait for acknowledgement (an acknowledged warning that
  // later escalates waits from the escalation, not from the warning's first raise).
  const m = { level: a.level, since: a.unackSince ?? a.since ?? clockNow, text: a.text, acked: false, rectified: false, t };
  rec.open.set(a.id, m);
  rec.event(t, 'alert', a.text, { level: a.level, id: a.id });
  return m;
}

export function noteAlerts(rec, list, t, clockNow) {
  const open = rec.open ??= new Map();
  const now = new Set();
  for (const a of list) {
    if (a.level === 'caution') continue;
    now.add(a.id);
    let m = open.get(a.id);
    if (!m || (m.acked && a.state === 'unack')) m = openAlert(rec, a, t, clockNow);
    // A warning escalated to an alarm is an alarm from then on: recorded, and timed from then.
    // An alert waiting for acknowledgement keeps the highest level it reached, and its clock, if
    // its condition eases or clears and comes back: it is the same alert, still unacknowledged.
    if (a.level === 'alarm' && m.level !== 'alarm' && a.state === 'unack') {
      m.since = clockNow; m.t = t; m.level = 'alarm';
      rec.event(t, 'alert', `Escalated to an alarm: ${a.text}`, { level: 'alarm', id: a.id });
    }
    m.rectified = a.state === 'rectified';
    if (!m.acked && a.state === 'ack') ackOpen(rec, m, a.id, t, clockNow);
  }
  for (const [id, m] of open) {
    if (now.has(id)) continue;
    // Only an acknowledgement takes a rectified alert off the list.
    if (!m.acked && m.rectified) ackOpen(rec, m, id, t, clockNow);
    // An alarm that leaves the list unacknowledged (its condition eased to a caution, which needs
    // none) keeps its outcome: late if it had waited past the guide, else eased in time.
    else if (!m.acked && m.level === 'alarm') {
      m.endedAt = clockNow;
      if (clockNow - m.since > EXERCISE_GUIDE.ackAlarmS) (rec.missed ??= []).push(m);
      else rec.eased = (rec.eased ?? 0) + 1;
    }
    open.delete(id);
  }
}

/**
 * An acknowledgement, recorded when it is given: the alert can clear before the next look at
 * the alert list, and its acknowledgement must not be lost with it.
 * @param {{id:string, level:string, text:string, since?:number}} a the alert as listed just before
 */
export function noteAck(rec, a, t, clockNow) {
  if (!a || a.level === 'caution') return;
  const open = rec.open ??= new Map();
  const m = open.get(a.id) ?? openAlert(rec, a, t, clockNow);
  if (!m.acked) ackOpen(rec, m, a.id, t, clockNow);
}

/** Alarms still waiting for acknowledgement longer than the guide (at the alert clock's now). */
export function lateAlarms(rec, clockNow) {
  const open = [...(rec.open ?? new Map()).values()].filter((m) => m.level === 'alarm' && !m.acked && clockNow - m.since > EXERCISE_GUIDE.ackAlarmS);
  // With those that left the list unacknowledged after the guide's time.
  return rec.missed ? [...rec.missed, ...open] : open;
}

/** Alarms waiting for acknowledgement, still inside the guide's time: neither met nor missed yet. */
export function pendingAlarms(rec, clockNow) {
  return [...(rec.open ?? new Map()).values()].filter((m) => m.level === 'alarm' && !m.acked && clockNow - m.since <= EXERCISE_GUIDE.ackAlarmS);
}

/* ── Assessment ───────────────────────────────────────────────────────── */

/**
 * The criteria with the value reached and the time the value refers to.
 * `pass` is true, false, or null when the criterion did not apply.
 * @param {object} session
 * @param {{xtd?: {monitored: boolean, max: number, maxAt: number|null, breach: {xtd: number, limit: number, leg: number, at: number}|null},
 *          encounters?: object[], lateAlarms?: object[], pendingAlarms?: object[]}} ctx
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
  // Judged on the mean itself, and shown to a tenth where it is not whole (49.5 is not 50).
  const meanRaw = scored.length ? scored.reduce((a, r) => a + r.score.total, 0) / scored.length : null;
  const mean = meanRaw === null ? null : Number.isInteger(meanRaw) ? String(meanRaw) : (Math.floor(meanRaw * 10) / 10).toFixed(1);
  rows.push({
    id: 'encounters', label: `Encounters handled (mean score, exercise rubric; pass at ${EXERCISE_GUIDE.encounterPass})`,
    pass: meanRaw === null ? null : meanRaw >= EXERCISE_GUIDE.encounterPass,
    value: scored.length ? `${mean} / 100 over ${scored.length}; lowest ${worst.score.total} (${worst.name})` : 'No encounter to judge',
    at: worst ? worst.firstRisk : null
  });
  // For information: every close pass shows here, avoidable or not (the encounters judge that).
  rows.push({
    id: 'closest', label: `Closest ship (for information; guide CPA ${TARGET_GUIDE.cpaNm} NM)`,
    pass: null,
    value: Number.isFinite(stats.closest) ? `${(stats.closest / NM).toFixed(2)} NM${stats.closestName ? ` — ${stats.closestName}` : ''}` : 'No ship',
    at: Number.isFinite(stats.closest) ? stats.closestAt ?? null : null
  });
  rows.push({
    id: 'ukc', label: `Least net UKC (guide: ${KEEL_GUIDE.ukcM} m${session.area?.chart?.berths?.length ? '; in a berth\'s dredged water a tenth of her draught' : ''})`,
    pass: Number.isFinite(stats.minNet) ? (Number.isFinite(stats.minMargin) ? stats.minMargin >= -1e-9 : stats.minNet >= KEEL_GUIDE.ukcM) : null,
    value: Number.isFinite(stats.minNet) ? `${f1(stats.minNet)} m` : session.time > 0 ? 'Off the chart' : 'Not sampled yet',
    at: Number.isFinite(stats.minNet) ? stats.minNetAt ?? null : null
  });
  // Cross-track error: each excursion against the limit of the leg it happened on.
  const x = ctx.xtd ?? null;
  const breach = x?.breach ?? null;
  rows.push({
    id: 'xtd', label: 'Cross-track error (each leg\'s limit)',
    pass: x?.monitored ? !breach : null,
    value: !x?.monitored ? 'No route monitored'
      : breach ? `${Math.round(breach.xtd)} m on leg ${breach.leg + 1} (limit ${breach.limit} m)`
        : `Largest ${Math.round(x.max)} m, inside each leg's limit`,
    at: !x?.monitored ? null : breach ? breach.at : x.maxAt
  });
  // Alarms: met (acknowledged in time), late (acknowledged late, or still waiting past the
  // guide) and pending (still waiting, inside the guide, when the debrief is drawn).
  const log = rec?.alarms ?? [];
  const acks = log.filter((e) => e.kind === 'ack');
  const alarms = log.filter((e) => e.kind === 'alert');
  const lateAcks = acks.filter((e) => e.after > EXERCISE_GUIDE.ackAlarmS);
  const waiting = ctx.lateAlarms ?? [];
  const pending = ctx.pendingAlarms ?? [];
  const late = lateAcks.length + waiting.length;
  const slowest = acks.length ? acks.reduce((a, b) => (b.after > a.after ? b : a)) : null;
  const firstLate = [...lateAcks.map((e) => e.raisedAt ?? e.t), ...waiting.map((m) => m.t)].sort((a, b) => a - b)[0];
  rows.push({
    id: 'ack', label: `Alarms acknowledged (guide: within ${EXERCISE_GUIDE.ackAlarmS} s)`,
    pass: !alarms.length ? null : late ? false : pending.length ? null : true,
    value: alarms.length ? `${acks.length} of ${alarms.length} acknowledged${slowest ? `; slowest ${Math.round(slowest.after)} s` : ''}${late ? `; ${late} late` : ''}${pending.length ? `; ${pending.length} still within the ${EXERCISE_GUIDE.ackAlarmS} s` : ''}${rec?.eased ? `; ${rec.eased} eased before acknowledgement` : ''}` : 'No alarm',
    at: late ? firstLate ?? null : pending.length ? pending[0].t : slowest ? slowest.raisedAt ?? slowest.t : alarms[0]?.t ?? null
  });
  rows.push(...fogRows(session.fog));
  rows.push(...sounderRows(session.sounder, { over: !!session.result, time: session.time }));
  rows.push(...steerTestRows(session.steerTest, { over: !!session.result }));
  rows.push(...handoverRows(session.handover, { over: !!session.result }));
  rows.push(...compassRows(session.compass, { over: !!session.result }));
  rows.push(...heavyRows(session.heavyweather, { over: !!session.result }));
  rows.push(...celestialRows(session.celestial, { over: !!session.result }));
  rows.push(...seaTrialsRows(session.trials, { over: !!session.result }));
  rows.push(...emsteerRows(session.emsteer, { over: !!session.result, result: session.result }));
  rows.push(...identifyRows(session.identify, { over: !!session.result }));
  // Rule 34: her manoeuvring and warning signals, and in the drill the signals heard (js/signals.js).
  if (!session.familiarise) rows.push(...signalRows(session.signals, { over: !!session.result }));
  // Parallel indexing (js/pindex.js).
  rows.push(...pindexRows(session.pindex, { over: !!session.result }));
  // Coastal navigation (js/coastal.js).
  rows.push(...coastalRows(session.coastal, { over: !!session.result, time: session.time }));
  // An emergency needing immediate help is not the GMDSS false alert drill.
  rows.push(...emergencyRows(session.emergency, { over: !!session.result }));
  // An alert is no false alert with a person in the water, or after a collision or a grounding.
  const genuine = !!session.emergency?.at?.distress || (session.mob && session.mob.state !== 'idle') || ['collision', 'grounding'].includes(session.result?.kind);
  rows.push(...satcRows(session.satc, { over: !!session.result, time: session.time, genuine }));
  rows.push(...navtexRows(session.navtex, { over: !!session.result, time: session.time }));
  rows.push(...dscRows(session.dsc, { over: !!session.result, time: session.time, genuine, satc: session.satc }));
  rows.push(...vtsRows(session.vts, { over: !!session.result, time: session.time }));
  // A VTS seat's INSTRUCTIONs to her in a multiplayer exercise, and her answers.
  rows.push(...vtsInstructionRows(session.record?.events, session.options?.net?.seat?.name ?? session.options?.net?.name ?? null, { over: !!session.result, time: session.time }));
  rows.push(...fleetRows(session.fleetRules, { over: !!session.result }));
  rows.push(...pilotRows(session.pilot, { over: !!session.result }));
  rows.push(...flotsamRows(session.flotsamWatch));
  rows.push(...bankRows(session.bank));
  // ── Suez Canal: her transit against the canal's figures (js/areas/suez.js) ──
  rows.push(...canalRows(session.canal));
  // ── end Suez Canal ──
  // Anchoring: rows once an anchor went down; the drill's rows take the passage's place.
  rows.push(...anchorRows(session.anchors, { berth: session.anchorBerth ?? null, drill: !!session.anchorBerth }));
  if (session.dwr) rows.push(...dwrRows(session.dwr));
  if (session.cyclone) return rows.concat(cycloneRows(session.cyclone, { over: !!session.result }));
  if (session.heli) return rows.concat(heliRows(session.heli, !!session.result));
  // A search and rescue drill's rows take the passage's place, as a man overboard's do.
  const sar = sarRows(session.sarDrill, { over: !!session.result, time: session.time });
  if (sar.length) { rows.push(...sar); return rows; }
  // A man overboard turns the run into the recovery: its rows take the passage's place.
  const mob = mobRows(session.mob, { over: !!session.result });
  if (mob.length) { rows.push(...mob); return rows; }
  if (session.emergency?.on) return rows;
  if (session.heavyweather?.drill) return rows;
  if (session.anchorBerth) return rows;
  // The berthing drill's rows take the passage's place.
  if (session.berthing) {
    const ev = session.record?.events ?? [];
    rows.push(...berthingRows(session.berthing, {
      landings: session.fenders?.state.landings, tugs: session.tugs?.tugs, orders: ev.filter((e) => e.id === 'tug-order').length,
      over: !!session.result, start: session.berthing.state.start ?? 0
    }));
    return rows;
  }
  rows.push({
    id: 'done', label: 'Passage completed',
    // A run still going is not judged yet, like the other rows.
    pass: ended ? ended === 'success' : null,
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
/** The default keys, in the coach's words, when the page does not say which are set. */
/** In this sea all her cable is short of the guide's scope at the berth: the other anchor ready. */
const anchorShortWords = (anchors, berth) => (anchors.scopeShort(berth.depth)
  ? ' All her cable is short of the guide\'s scope here: have the other anchor ready to let go if she drags.' : '');

const DEFAULT_KEY_WORDS = Object.freeze({ tugs: 'I', thrusterPort: 'Z', thrusterStbd: 'C', ahead: 'W (or ↑)', astern: 'S (or ↓)', port: 'A', stbd: 'D', midships: 'X', ack: 'K', silence: 'M', help: 'F1', fogProgramme: 'F', whistle: 'G', mobMark: 'O', launchBoat: 'L', anchors: 'J' });

export function createCoach() {
  const given = new Set();
  const since = new Map();
  const rules = [
    { id: 'heavyweather', when: (c) => c.heavyweather?.drill && c.heavyweather.zones && c.time > 2, text: () => HEAVY_TASK },
    {
      id: 'cyclone', when: (c) => c.cyclone && c.time > 1,
      text: (c) => c.cyclone.origin.lat > 0
        ? 'Facing the wind, look about 110° right for the centre. Veering puts her in danger: keep the wind on the starboard bow. Backing or steady: starboard quarter.'
        : 'Facing the wind, look about 110° left for the centre. Backing puts her in danger: keep the wind on the port bow. Veering or steady: port quarter.'
    },
    {
      id: 'cbd', when: (c) => c.sensors.aisNav === 4 && c.time > 8,
      text: () => CBD_TASK
    },
    {
      id: 'start', when: (c) => c.time > 2 && c.time < 120,
      // The keys as the trainee has set them (c.keyFor), or the defaults.
      text: (c0) => {
        const k = c0.keyFor ?? ((id) => DEFAULT_KEY_WORDS[id]);
        return c0.sensors.telegraph === 0
          ? `Ring the engine ahead with ${k('ahead')} and steer with ${k('port')} and ${k('stbd')}, 5° a press (Shift for 1°). ${k('midships')} puts the helm amidships; ${k('ack')} acknowledges an alert; ${k('help')} lists every key.`
          : `Engine orders with ${k('ahead')} and ${k('astern')}; helm with ${k('port')} and ${k('stbd')}, 5° a press (Shift for 1°). ${k('midships')} puts the helm amidships; ${k('ack')} acknowledges an alert; ${k('help')} lists every key.`;
      }
    },
    {
      id: 'mob', when: (c) => c.mob?.state === 'overboard',
      text: (c0) => {
        const k = c0.keyFor ?? ((id) => DEFAULT_KEY_WORDS[id]);
        const side = c0.mob.side > 0 ? 'starboard' : 'port';
        return `Man overboard, ${side} side! Rudder hard over to ${side} to swing the stern clear, put in the MOB mark (${k('mobMark')}) and keep the person in sight. Turn back: a Williamson turn (at 60° off the course, hard over the other way; midships 20° short of the reciprocal) or an Anderson turn. Launch the rescue boat (${k('launchBoat')}) at 5 kn or less.`;
      }
    },
    {
      id: 'berth', when: (c) => !!c.berthing && c.time > 30 && c.berthing.state.since == null,
      text: (c0) => {
        const k = c0.keyFor ?? ((id) => DEFAULT_KEY_WORDS[id]);
        const st = c0.berthing.state;
        return `Berth her ${st.side} side to at ${st.berth.name}. Come in slowly, take most of the way off before the turning basin, and use the tugs (${k('tugs')}: make fast first, then push or pull) and the bow thruster (${k('thrusterPort')} and ${k('thrusterStbd')}) to bring her bodily onto the fenders, parallel, at under 0.15 m/s.`;
      }
    },
    {
      id: 'anchor-drag', when: (c) => !!(c.anchors?.dragging || c.anchors?.draggingNow),
      text: () => 'The anchor is dragging: pay out more cable, or let go the other anchor, or heave up and anchor again. Have the engine ready.'
    },
    {
      id: 'anchor', when: (c) => !!c.anchorBerth && c.time > 125 && !Object.values(c.anchors?.anchors ?? {}).some((a) => a.state !== 'stowed'),
      text: (c0) => {
        const k = c0.keyFor ?? ((id) => DEFAULT_KEY_WORDS[id]);
        const b = c0.anchorBerth, sh = Math.round(c0.anchors.scopeGuide(b.depth) / 27.5);
        return `Anchor in ${b.name}, ${b.depth} m of water: about ${sh} shackles of cable here. Come up to the berth slowly, head to wind or current, and take the way off near it. Stand by an anchor in the forecastle panel (${k('anchors')}), let go with a little sternway, lay the cable out with the engine astern, and hold on: she is brought up when the cable checks her.${b.depth > 25 ? ' This deep, walk the anchor back to near the bottom before letting go.' : ''}${anchorShortWords(c0.anchors, b)}`;
      }
    },
    {
      id: 'mob-boat-way', when: (c) => c.mob?.state === 'overboard' && c.mob.boat?.state === 'returning' && Math.abs(c.sensors.stw ?? 0) >= MOB_GUIDE.boatKn,
      text: () => 'The rescue boat is coming back with the person, but the ship is too fast for it to come alongside: take the way off.'
    },
    {
      id: 'sar-boat', when: (c) => c.sarDrill?.state === 'searching' && !!c.sarDrill.detected.eye && c.sarDrill.boat.state === 'stowed',
      text: (c0) => {
        const k = c0.keyFor ?? ((id) => DEFAULT_KEY_WORDS[id]);
        return `${c0.sarDrill.sc.label[0].toUpperCase()}${c0.sarDrill.sc.label.slice(1)} in sight. Close to within 1 NM, make a lee, take the way off to 5 kn or less and launch the rescue boat (${k('launchBoat')}). Stay stopped while it is away; it brings everybody back to be hoisted.`;
      }
    },
    {
      id: 'restricted', when: (c) => c.vis.restricted && c.time > 20,
      text: (c0) => {
        if (c0.fog?.cbd) return 'Restricted visibility. WAY and STOP both sound one prolonged and two short blasts (Rule 35(c)). Use safe speed and the radar. Follow Rule 19 for ships not in sight.';
        const k = c0.keyFor ?? ((id) => DEFAULT_KEY_WORDS[id]);
        return `Visibility is restricted. Sound the fog signal: ${k('fogProgramme')} sets the programme (making way: one prolonged blast at least every 2 minutes; stopped: two; at anchor: the bell rung rapidly every minute, Rule 35). Proceed at a safe speed for the conditions (Rule 6), use the radar, and remember Rule 19 for ships you cannot see.`;
      }
    },
    {
      id: 'heard-forward', when: (c) => !!c.fog && [...c.fog.cases.values()].some((k) => k.met === null),
      text: 'A fog signal is heard forward of the beam. Unless you have determined that there is no risk of collision, reduce to the least speed at which she keeps her course, and take all way off if need be (Rule 19(e)).'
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
      text: (c0) => {
        const k = c0.keyFor ?? ((id) => DEFAULT_KEY_WORDS[id]);
        return `An alarm is waiting for acknowledgement: click it in the alert list or press ${k('ack')}. ${k('silence')} silences the sound for 30 s, but the cause still needs your action.`;
      }
    },
    {
      id: 'squat', when: (c) => c.ukc && (c.ukc.net < (c.ukc.guide ?? KEEL_GUIDE.ukcM) || c.ukc.fnh >= KEEL_GUIDE.fnhCaution),
      text: 'Under-keel clearance is shrinking. Squat grows with about the square of the speed: easing the engine is the quickest way to win clearance back.'
    },
    {
      id: 'pilot', when: (c) => c.pilot?.state === 'coming',
      text: (c) => `The pilot boat is coming: the ladder on her ${c.pilot.side > 0 ? 'starboard' : 'port'} side, and that side must be the lee. Bring the sea onto her ${c.pilot.side > 0 ? 'port' : 'starboard'} bow (20° or more), slow to ${PILOT_GUIDE.askKn} kn and hold her steady while the pilot climbs: a ladder to weather throws him off it.`
    },
    {
      id: 'pilot-water', when: (c) => c.pilot?.state === 'fell',
      text: 'The pilot is in the water: stop the engine at once to keep the propeller off him, and let the pilot boat pick him up.'
    },
    {
      id: 'bank', when: (c) => !!c.bank?.on,
      text: 'Bank effect: the stern is drawn towards the nearer bank and the bow sheers away from it. Hold her with a little helm towards that bank, keep to the middle of the channel and ease the speed: the effect goes with its square.'
    },
    {
      id: 'wheel-over', when: (c) => c.alerts.some((a) => a.id.startsWith('wop-')),
      text: 'Wheel-over ahead: start the turn as the ship reaches the wheel-over line on the chart, not at the waypoint itself.'
    },
    {
      id: 'xtd', when: (c) => c.alerts.some((a) => a.id === 'xtd'),
      text: 'You are off the planned track. Steer back towards the leg with a small, steady correction rather than a large swing.'
    },
    {
      id: 'fleet-pair', when: (c) => !!c.fleetAhead,
      text: (c0) => `Within a mile ahead: the pair trawlers ${c0.fleetAhead.names[0]} and ${c0.fleetAhead.names[1]}, one net between them. Never pass between them: alter in good time to go round both.`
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
