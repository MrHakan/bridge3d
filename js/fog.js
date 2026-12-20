/**
 * Restricted visibility: the fog signals of COLREG Rule 35, how far they carry and at what
 * pitch (Annex III), a fog bank that closes in during the run, the signals own ship hears on
 * her sound reception system, and the record the debrief reads. No DOM: node tests run it.
 * `createFogSound()` is the signals' Web Audio voice, for the page.
 *
 * Figures from COLREG are named by their rule. Every other threshold here is this exercise's
 * guide, not a COLREG, SOLAS or IMO number.
 */

import { KN, NM, TELEGRAPH, stepOwnShip, mulberry32, closestApproach } from './colreg/sim-core.js';
import { audioContext, output } from './sound-out.js';

const RAD = Math.PI / 180;
const norm360 = (a) => ((a % 360) + 360) % 360;
const norm180 = (a) => ((a % 360) + 540) % 360 - 180;

/** Rule 32: a short blast is about one second, a prolonged blast from four to six seconds. */
export const BLAST_S = Object.freeze({ short: 1, prolonged: 5 });

/** Rule 35: whistle signals at intervals of not more than 2 minutes; the bell at anchor, 1 minute (s). */
export const RULE35 = Object.freeze({ whistleS: 120, bellS: 60 });

/** The exercise's guides for restricted visibility (not COLREG, SOLAS or IMO numbers). */
export const FOG_GUIDE = Object.freeze({
  /** In a fog bank, visibility under this (nm) counts as restricted (Rule 3(l) gives no figure). */
  restrictedNm: 2,
  /** A fog bank starts to close in between these times after the start (s)… */
  bankOnsetS: Object.freeze([300, 600]),
  /** …and takes this long to close to its least visibility (s). */
  bankCloseS: 180,
  /** Own ship is making way above this speed through the water (kn), and stopped again only
   *  under `stoppedKn`, where the STW readout shows 0.0. Between the two either signal is right,
   *  and the state does not flip at one figure. Traffic is making way above `makingWayKn`. */
  makingWayKn: 0.5, stoppedKn: 0.05,
  /** For this long after own ship starts or stops making way (s) either signal is right too. */
  switchGraceS: 120,
  /** A bell or a gong is heard out to this range (nm). Annex III 1(c) gives ranges for whistles
   *  only; for a bell it gives a sound pressure (110 dB at 1 m), under the smallest whistle's. */
  bellNm: 0.4,
  /** The fog signal programme sounds every this many seconds (Rule 35: not more than 2 minutes)… */
  programmeS: 100,
  /** …and at anchor (Rule 35(g): not more than 1 minute). */
  anchorProgrammeS: 50,
  /** Blasts more than this far apart (s) are separate signals, not one. */
  signalGapS: 3,
  /** Rule 19(e): after a fog signal heard forward of the beam from a ship with a risk of collision,
   *  the telegraph at this order or less (Slow ahead)… */
  minSpeedOrder: 2,
  /** …within this time (s). */
  minSpeedS: 180,
  /** A risk of collision for Rule 19(e): CPA under the encounter judge's risk CPA, within this TCPA (s). */
  riskTcpaS: 1800,
  /** Traffic sounds again within these times of her last signal (s): whistle, and bell at anchor. */
  trafficWhistleS: Object.freeze([95, 118]),
  trafficBellS: Object.freeze([45, 58]),
  /** The sound reception system shows the direction in this many sectors… */
  receptionSectors: 8,
  /** …lit for this long after a signal (s), and names the latest for this long (s). */
  rxShowS: 15, rxTextS: 150,
  /** The stopping distance is worked out every this many seconds of simulated time. */
  stopEveryS: 5
});

/**
 * Rule 35's signals. Pattern letters: P prolonged blast, S short blast, B the bell rung rapidly
 * for about 5 s, G the gong for about 5 s.
 */
export const SIGNALS = Object.freeze({
  way: Object.freeze({ id: 'way', pattern: 'P', label: 'one prolonged blast', rule: 'Rule 35(a)', who: 'power-driven, making way' }),
  stopped: Object.freeze({ id: 'stopped', pattern: 'PP', label: 'two prolonged blasts', rule: 'Rule 35(b)', who: 'power-driven, stopped' }),
  restricted: Object.freeze({ id: 'restricted', pattern: 'PSS', label: 'one prolonged and two short blasts', rule: 'Rule 35(c)', who: 'not under command, restricted in her ability to manoeuvre, constrained by her draught, sailing, fishing or towing' }),
  towed: Object.freeze({ id: 'towed', pattern: 'PSSS', label: 'one prolonged and three short blasts', rule: 'Rule 35(e)', who: 'being towed' }),
  pilotWay: Object.freeze({ id: 'pilotWay', pattern: 'PSSSS', label: 'one prolonged blast and four short (pilot)', rule: 'Rule 35(a), (k)', who: 'pilot vessel, making way' }),
  pilotStopped: Object.freeze({ id: 'pilotStopped', pattern: 'PPSSSS', label: 'two prolonged blasts and four short (pilot)', rule: 'Rule 35(b), (k)', who: 'pilot vessel, stopped' }),
  anchor: Object.freeze({ id: 'anchor', pattern: 'B', label: 'the bell rung rapidly', rule: 'Rule 35(g)', who: 'at anchor' }),
  anchorLong: Object.freeze({ id: 'anchorLong', pattern: 'BG', label: 'the bell forward, then the gong aft', rule: 'Rule 35(g)', who: 'at anchor, 100 m or more' })
});

/** Own ship's fog signal programmes, as on a bridge's fog signal controller. */
export const PROGRAMMES = Object.freeze({
  off: Object.freeze({ id: 'off', label: 'Off', short: 'OFF', signal: null }),
  way: Object.freeze({ id: 'way', label: 'Making way', short: 'WAY', signal: SIGNALS.way }),
  stopped: Object.freeze({ id: 'stopped', label: 'Stopped', short: 'STOP', signal: SIGNALS.stopped }),
  /** The bell, and the gong after it for a ship of 100 m or more (`signalFor('anchored', …)`). */
  anchor: Object.freeze({ id: 'anchor', label: 'At anchor', short: 'ANCH', signal: SIGNALS.anchor, anchored: true })
});
export const PROGRAMME_ORDER = Object.freeze(['off', 'way', 'stopped', 'anchor']);

/** Annex III 1(c): range of audibility (nm) of the whistle by the ship's length (m). A bell or a
 *  gong carries `FOG_GUIDE.bellNm` (the exercise's guide). */
export const audibleNm = (L) => (L >= 200 ? 2 : L >= 75 ? 1.5 : L >= 20 ? 1 : 0.5);

/** Annex III 1(b): the whistle's fundamental frequency range (Hz) by the ship's length (m). */
export const whistleBand = (L) => (L >= 200 ? [70, 200] : L >= 75 ? [130, 350] : [250, 700]);

/** A ship's whistle pitch (Hz): fixed for her, inside her band. */
export function whistleHz(L, id = 0) {
  const [lo, hi] = whistleBand(L);
  const f = ((Math.abs(id) + 1) * 0.6180339887) % 1;
  return Math.round(lo + (hi - lo) * (0.25 + 0.5 * f));
}

/**
 * The signal a ship gives under Rule 35, or null: moored, or under 12 m. Rule 35(j) asks a vessel
 * under 12 m for "some other efficient sound signal"; leaving her silent is this simulator's
 * simplification.
 */
export function signalFor(status, makingWay, L) {
  if (L < 12 || status === 'moored') return null;
  switch (status) {
    case 'anchored': return L >= 100 ? SIGNALS.anchorLong : SIGNALS.anchor;
    case 'towed': return SIGNALS.towed;
    case 'nuc': case 'ram': case 'cbd': case 'sailing': case 'fishing': case 'trawling': case 'towing':
      return SIGNALS.restricted;
    case 'pilot': return makingWay ? SIGNALS.pilotWay : SIGNALS.pilotStopped;
    default: return makingWay ? SIGNALS.way : SIGNALS.stopped;
  }
}

/**
 * The parts of a signal in time: [{kind, at, len}] from its start (s). About 2 s between
 * prolonged blasts (Rule 35(b)), about 1 s after a short blast.
 */
export function timeline(pattern) {
  const out = [];
  let at = 0;
  for (const kind of pattern) {
    const len = kind === 'S' ? BLAST_S.short : kind === 'P' ? BLAST_S.prolonged : 5;
    out.push({ kind, at, len });
    at += len + (kind === 'P' ? 2 : kind === 'S' ? 1 : 0.5);
  }
  return out;
}
export const signalLength = (pattern) => {
  const t = timeline(pattern);
  return t.length ? t[t.length - 1].at + t[t.length - 1].len : 0;
};

/** Rule 19(e): a sound from this relative bearing (°) is forward of the beam. */
export const forwardOfBeam = (rel) => Math.abs(norm180(rel)) < 90;

/**
 * Which way a sound came from, in words: ahead, forward of the beam, abeam, abaft the beam,
 * astern. Everything `forwardOfBeam` counts is ahead or forward of the beam; abeam starts at 90°.
 * `short` gives the sound reception display's form ('Fwd of stbd beam').
 */
export function sideWords(rel, short = false) {
  const r = norm180(rel), a = Math.abs(r), side = r >= 0 ? (short ? 'stbd' : 'starboard') : 'port';
  if (a <= 11.25) return short ? 'Ahead' : 'ahead';
  if (a >= 168.75) return short ? 'Astern' : 'astern';
  if (forwardOfBeam(r)) return short ? `Fwd of ${side} beam` : `forward of the ${side} beam`;
  if (a <= 101.25) return short ? `Abeam ${side}` : `abeam to ${side}`;
  return short ? `Abaft ${side} beam` : `abaft the ${side} beam`;
}

/** A pattern as marks for a small display: ▬ prolonged, • short, BELL, GONG. */
export const patternMarks = (pattern) => [...pattern].map((k) => (k === 'P' ? '▬' : k === 'S' ? '•' : k === 'B' ? 'BELL' : 'GONG')).join(' ');

/** The sound reception system's sector (0 = ahead, clockwise) for a relative bearing. */
export const sectorOf = (rel, n = FOG_GUIDE.receptionSectors) => Math.floor(norm360(rel + 180 / n) / (360 / n)) % n;

/* ── Visibility ───────────────────────────────────────────────────────── */

const lerpLog = (a, b, p) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * p);

/**
 * The visibility of a run: a copy of a VISIBILITY entry (js/sim.js) that a fog bank (`bank` with
 * `to`, the entry it closes to) changes as the run goes on. `step(time)` brings it up to date and
 * returns whether it changed.
 * @param {object} def a VISIBILITY entry
 * @param {object} [to] for a fog bank, the entry it closes to
 * @param {number} [seed]
 * @param {number} [from] run time (s) the bank's approach is counted from (a change of weather in the run)
 */
export function createVisibility(def, to = null, seed = 0, from = 0) {
  const v = { ...def, onset: null, closed: !def.bank };
  if (!def.bank || !to) { v.step = () => false; return v; }
  const [a, b] = FOG_GUIDE.bankOnsetS;
  v.onset = from + Math.round(a + (b - a) * mulberry32((seed ^ 0xf06b) >>> 0)());
  v.step = (time) => {
    const p = Math.max(0, Math.min(1, (time - v.onset) / FOG_GUIDE.bankCloseS));
    if (p === v.progress) return false;
    v.progress = p;
    v.nm = lerpLog(def.nm, to.nm, p);
    v.fogNear = lerpLog(def.fogNear, to.fogNear, p);
    v.fogFar = lerpLog(def.fogFar, to.fogFar, p);
    v.haze = def.haze + (to.haze - def.haze) * p;
    v.restricted = v.nm < FOG_GUIDE.restrictedNm;
    v.closed = p >= 1;
    v.label = p <= 0 ? def.brief ?? def.label : p >= 1 ? to.label : `Fog closing in — about ${v.nm < 1 ? v.nm.toFixed(1) : Math.round(v.nm)} nm`;
    return true;
  };
  v.progress = null;
  v.step(0);
  return v;
}

/* ── Stopping distance ────────────────────────────────────────────────── */

/**
 * How far she runs before she stops (m) on a crash stop from now: full astern, the helm as it is,
 * no wind or current. A copy of her is stepped on colreg3d's own-ship model, or on a fresh hull model from
 * `trial` (js/sim.js `hull.trial`, the MMG model).
 */
export function stopDistance(own, maxS = 1800, trial = null) {
  if (!(own.speed > 0)) return 0;
  const st = { ...own, env: null, external: null, drift: [0, 0], telegraph: TELEGRAPH[0].order };
  const step = trial ? trial() : stepOwnShip;
  const dt = 1;
  let run = 0;
  for (let t = 0; t < maxS && st.speed > 0; t += dt) {
    step(st, dt);
    run += Math.max(0, st.speed) * dt;
  }
  return run;
}

/* ── The fog log: signals given and heard, and what the debrief reads ─── */

const HEARD_KEEP = 200;
/** Other bridges' signals waiting for the next step, at most. */
const REMOTE_QUEUE = 32;

/**
 * The run's fog signals: own ship's programme and whistle, the traffic's signals and which of them
 * own ship hears, and the judging of Rule 35 and Rule 19(e). Call `step(dt, ctx)` every
 * simulation step.
 * @param {{seed?: number, record?: object, cbd?: boolean}} o record: the exercise recorder, for events
 */
export function createFogLog({ seed = 0, record = null, cbd = false } = {}) {
  const rng = mulberry32((seed ^ 0xf0a5) >>> 0);
  const due = new Map();
  const firstHeard = new Set();
  const log = {
    cbd, programmes: cbd ? {
      ...PROGRAMMES, way: { ...PROGRAMMES.way, signal: SIGNALS.restricted }, stopped: { ...PROGRAMMES.stopped, signal: SIGNALS.restricted }
    } : PROGRAMMES,
    programme: 'off', programmeNext: 0,
    /** Own ship making way (with the guide's hysteresis) and when that last changed (s); `between`
     *  while her speed is between the two figures, where either signal is right. */
    makingWay: null, flipAt: -Infinity, between: false,
    /** At anchor (own.status), and when that last changed (s). */
    anchored: null, anchorFlipAt: -Infinity,
    /** The manual signal being given: the gap and the making-way state at its first blast, and
     *  the overdue time held aside until it is judged. */
    group: null,
    /** Own signals as given: {t, pattern, by: 'programme'|'whistle'}; manual blasts gather in `blasts`. */
    blasts: [], given: 0,
    /** Signals heard, newest last (`heardTotal` is a cursor that only grows). */
    heard: [], heardTotal: 0,
    /** Signals sounding now (own and heard), for the page's voice: a cursor that only grows. */
    sounds: [], soundsTotal: 0,
    /** Own whole signals as given, newest last: {t, pattern, by}; `signalsTotal` only grows (js/signals.js reads them). */
    signals: [], signalsTotal: 0,
    // Rule 35: time in restricted visibility, the gap since the last right signal, and its worst.
    restrictedS: 0, gap: 0, maxGap: 0, maxGapEnd: null, overdueS: 0, firstOverdue: null, ok: 0, wrong: [],
    // Rule 19(e): one case per ship heard forward of the beam with a risk of collision.
    cases: new Map(),
    // Safe speed, for information: time making way with a stopping distance over the visibility.
    movingS: 0, overS: 0, worst: null, stopClock: 0,
    /** Sets own ship's fog signal programme ('off' | 'way' | 'stopped' | 'anchor'). */
    setProgramme(id, time) {
      if (!PROGRAMMES[id] || id === log.programme) return;
      log.programme = id;
      log.programmeNext = time;   // the first signal at once
      const words = programmeWords(log.programmes[id]);
      record?.event(time, 'note', `Fog signal programme: ${PROGRAMMES[id].label.toLowerCase()}${words ? ` (${words})` : ''}.`);
    },
    /**
     * One blast on the whistle: 'P' prolonged or 'S' short. Blasts close together are one signal;
     * one pressed while another sounds follows it after the usual pause (about 2 s after a
     * prolonged blast, 1 s after a short one).
     */
    whistle(kind, time) {
      const len = kind === 'S' ? BLAST_S.short : BLAST_S.prolonged;
      const g = log.blasts;
      const last = g[g.length - 1];
      const at = last ? Math.max(time, last.t + last.len + (last.kind === 'P' ? 2 : 1)) : time;
      if (!g.length) log.group = { gap0: log.gap, makingWay: log.makingWay, between: log.between, held: 0 };
      g.push({ kind, t: at, len });
      sound({ pattern: kind, at, own: true });
    }
  };

  function givenSignal(t, pattern, by) {
    log.signals.push({ t, pattern, by });
    log.signalsTotal++;
    if (log.signals.length > 40) log.signals.splice(0, log.signals.length - 40);
  }

  function sound(o) {
    log.sounds.push(o);
    log.soundsTotal++;
    if (log.sounds.length > 40) log.sounds.splice(0, log.sounds.length - 40);
  }

  /**
   * A whole signal given: judged against what she should sound (making way or stopped as when it
   * began). Between the two speeds, and just after she starts or stops making way, either signal
   * is right. True when right.
   */
  function given(pattern, time, by, ctx, makingWay, between) {
    log.given++;
    if (!ctx.restricted) return false;
    // At anchor Rule 35(g): the bell (and the gong at 100 m or more); just brought up or just aweigh,
    // the signal she gave a moment before is still right.
    const L = ctx.own?.spec?.L ?? 0;
    const anchored = log.anchored, grace = time - log.anchorFlipAt <= FOG_GUIDE.switchGraceS;
    const want = anchored ? signalFor('anchored', false, L) : log.cbd ? SIGNALS.restricted : makingWay ? SIGNALS.way : SIGNALS.stopped;
    const ok = (p) => p === want.pattern
      || (!anchored && !log.cbd && p === (makingWay ? SIGNALS.stopped : SIGNALS.way).pattern && (between || time - log.flipAt <= FOG_GUIDE.switchGraceS))
      || (grace && (anchored ? (log.cbd ? p === SIGNALS.restricted.pattern : p === SIGNALS.way.pattern || p === SIGNALS.stopped.pattern) : p === signalFor('anchored', false, L).pattern));
    if (ok(pattern)) { log.gap = 0; log.ok++; return true; }
    if (log.wrong.length < 20) log.wrong.push({ t: time, pattern, want: want.pattern, by });
    const state = anchored ? 'at anchor' : log.cbd ? 'constrained by her draught' : makingWay ? `making way (the exercise's guide: over ${FOG_GUIDE.makingWayKn} kn)` : `stopped (the exercise's guide: under ${FOG_GUIDE.stoppedKn} kn)`;
    record?.event(time, 'note', `Fog signal ${describe(pattern)} given while ${state}: ${want.rule} asks for ${want.label}.`, { level: 'warning' });
    return false;
  }

  /** Where a ship's signal comes from, and whether it carries to own ship (null if not). */
  function placeOf(ship, pattern, own) {
    const de = ship.e - own.e, dn = ship.n - own.n;
    const range = Math.hypot(de, dn);
    const audible = (pattern[0] === 'B' ? FOG_GUIDE.bellNm : audibleNm(ship.spec.L)) * NM;
    if (range > audible) return null;
    const rel = norm180(norm360(Math.atan2(de, dn) / RAD) - own.heading);
    return { range, audible, rel };
  }

  /** A signal on the heard list (and the sound reception) at `time`, from where `at` places her. */
  function entry(ship, sig, time, { range, rel }) {
    const h = { t: time, id: ship.id, pattern: sig.pattern, label: sig.label, rule: sig.rule, rel, sector: sectorOf(rel), range, L: ship.spec.L, hz: whistleHz(ship.spec.L, ship.id), whistle: sig.whistle ?? null };
    log.heard.push(h);
    log.heardTotal++;
    if (log.heard.length > HEARD_KEEP) log.heard.splice(0, log.heard.length - HEARD_KEEP);
    return h;
  }

  /**
   * A signal heard from `ship`. One from another ship's bridge (`bridge`, a multiplayer exercise) has
   * sounded already blast by blast, and is judged under Rule 19(e) only in restricted visibility and if
   * it is a fog signal; any other whistle signal (`sig.whistle`: Rule 34's) goes into the debrief as heard.
   */
  function hear(ship, sig, time, own, ctx, bridge = false, pending = null) {
    let h = pending;
    if (h) Object.assign(h, { pattern: sig.pattern, label: sig.label, rule: sig.rule, whistle: sig.whistle ?? null });
    else {
      const at = placeOf(ship, sig.pattern, own);
      if (!at) return;
      h = entry(ship, sig, time, at);
      if (!bridge) sound({ pattern: sig.pattern, at: time, rel: at.rel, range: at.range, hz: h.hz, audible: at.audible });
    }
    const rel = h.rel;
    if (sig.whistle) {
      record?.event(time, 'note', `Whistle heard from ${ship.spec.name}: ${sig.label} (${sig.whistle}), ${sideWords(rel)}.`, { heard: ship.id });
      return;
    }
    if (!firstHeard.has(ship.id)) {
      firstHeard.add(ship.id);
      record?.event(time, 'note', `Fog signal heard: ${sig.label}, ${sideWords(rel)}.`, { heard: ship.id });
    }
    if (bridge && !ctx.restricted) return;
    // Rule 19(e): heard apparently forward of her beam, and a risk of collision not ruled out.
    if (forwardOfBeam(rel) && !log.cases.has(ship.id)) {
      const { cpa, tcpa } = closestApproach(own, ship);
      if (cpa < ctx.riskCpa && tcpa > 0 && tcpa < FOG_GUIDE.riskTcpaS) {
        const c = { id: ship.id, name: ship.spec.name, t: time, rel, cpa, met: null, at: null };
        log.cases.set(ship.id, c);
        if (own.telegraph <= FOG_GUIDE.minSpeedOrder) { c.met = true; c.at = time; }
      }
    }
  }

  /**
   * A whistle signal sounded by a ship of the traffic in sight (Rule 34, js/signals.js): heard, logged and
   * on the sound reception like any other when it carries to her (Annex III's range). Returns the heard
   * entry, or null when it does not carry.
   */
  log.hearWhistle = (ship, pattern, time, own, { meaning = true } = {}) => {
    const n = log.heardTotal;
    const sig = heardSignal(pattern, { restricted: false });
    // In the signals drill her answer gives the meaning: the log keeps the pattern and the side only.
    hear(ship, meaning ? sig : { ...sig, whistle: 'what it means: the Signals panel asks' }, time, own, null);
    return log.heardTotal > n ? log.heard[log.heard.length - 1] : null;
  };

  /**
   * Signals from other ships' bridges (a multiplayer exercise), as they come: `pattern` sounded from
   * `at` (s, own clock). Each sounds at once and is on the sound reception from its first blast (its
   * meaning still to come: `label` null); blasts close together are one signal, judged when the next
   * one is late (as own whistle's are), and timed from when the first came.
   */
  const remoteQ = [];
  const groups = new Map();
  log.remote = (ship, pattern, at) => {
    if (remoteQ.length < REMOTE_QUEUE) remoteQ.push({ ship, pattern, at });
  };
  function hearRemote(ctx) {
    const { time, own } = ctx;
    if (remoteQ.length) {
      for (const r of remoteQ) {
        const ship = r.ship;
        if (ship.alive === false) continue;
        const at = placeOf(ship, r.pattern, own);
        if (at) sound({ pattern: r.pattern, at: r.at, rel: at.rel, range: at.range, hz: whistleHz(ship.spec.L, ship.id), audible: at.audible });
        let g = groups.get(ship.id);
        if (!g) groups.set(ship.id, g = { ship, t: time, pattern: '', end: -Infinity, h: null });
        for (const b of timeline(r.pattern)) {
          if (g.pattern.length >= 12) break;
          g.pattern += b.kind;
          g.end = Math.max(g.end, r.at + b.at + b.len);
        }
        if (g.h) g.h.pattern = g.pattern;
        else if (at) g.h = entry(ship, { pattern: g.pattern, label: null, rule: null }, time, at);
      }
      remoteQ.length = 0;
    }
    if (!groups.size) return;
    for (const [id, g] of groups) {
      if (time <= g.end + FOG_GUIDE.signalGapS) continue;
      groups.delete(id);
      hear(g.ship, heardSignal(g.pattern, ctx), g.t, own, ctx, true, g.h);
    }
  }

  /**
   * @param {number} dt
   * @param {{time:number, own:object, ships:object[], restricted:boolean, visM:number, riskCpa:number, bridged?:(ship:object)=>boolean}} ctx
   *   `bridged(ship)`: her signals come from her own bridge (a multiplayer exercise's trainee), not the traffic's.
   */
  log.step = (dt, ctx) => {
    const { time, own } = ctx;
    const anchored = own.status === 'anchored';
    if (anchored !== log.anchored) { if (log.anchored !== null) log.anchorFlipAt = time; log.anchored = anchored; }
    // Making way, with a gap between the two speeds so the state does not flip at one figure.
    // Judged on the speed the STW readout shows (to 0.1 kn), so a reading of 0.5 is not making way.
    const kn = Math.round((Math.abs(own.speed) / KN) * 10) / 10;
    const way = log.makingWay === null ? kn > FOG_GUIDE.makingWayKn
      : log.makingWay ? kn >= FOG_GUIDE.stoppedKn : kn > FOG_GUIDE.makingWayKn;
    if (log.makingWay !== null && way !== log.makingWay) log.flipAt = time;
    log.makingWay = way;
    log.between = kn >= FOG_GUIDE.stoppedKn && kn <= FOG_GUIDE.makingWayKn;
    // Own programme.
    const prog = log.programmes[log.programme];
    if (prog.signal && time >= log.programmeNext) {
      const sig = prog.anchored ? signalFor('anchored', false, own.spec?.L ?? 0) : prog.signal;
      log.programmeNext = time + (prog.anchored ? FOG_GUIDE.anchorProgrammeS : FOG_GUIDE.programmeS);
      sound({ pattern: sig.pattern, at: time, own: true });
      givenSignal(time, sig.pattern, 'programme');
      given(sig.pattern, time, 'programme', ctx, way, log.between);
    }
    // Manual blasts: a signal once the next blast is late. Rule 34's manoeuvring and warning
    // signals (for vessels in sight of one another) are not fog signals: recorded, not judged.
    const g = log.blasts, grp = log.group;
    if (g.length && time > g[g.length - 1].t + g[g.length - 1].len + FOG_GUIDE.signalGapS) {
      const pattern = g.map((b) => b.kind).join('');
      givenSignal(g[0].t, pattern, 'whistle');
      // Rule 34's signals, and at anchor Rule 35(g)'s warning to an approaching vessel: recorded, not judged.
      const r34 = rule34(pattern) ?? (log.anchored && pattern === 'SPS' ? 'Rule 35(g), at anchor: a warning to an approaching vessel' : null);
      if (r34) {
        record?.event(g[0].t, 'note', `Whistle: ${describe(pattern)} (${r34}).`);
        if (grp?.held) { log.overdueS += grp.held; log.firstOverdue ??= time - grp.held; }
      } else if (given(pattern, g[0].t, 'whistle', ctx, grp?.makingWay ?? way, grp?.between ?? log.between)) {
        // Right: the gap ended at its first blast, and the time held aside was never overdue.
        log.gap = time - g[0].t;
        if (grp && grp.gap0 > log.maxGap) { log.maxGap = grp.gap0; log.maxGapEnd = g[0].t; }
      } else if (grp?.held) { log.overdueS += grp.held; log.firstOverdue ??= time - grp.held; }
      g.length = 0;
      log.group = null;
    }
    // Rule 35: the gap since the last right signal, while visibility is restricted. While a
    // signal is being given, time past the 2 minutes is held aside until it is judged.
    if (ctx.restricted) {
      log.restrictedS += dt;
      log.gap += dt;
      const open = g.length ? log.group : null;
      if (!open && log.gap > log.maxGap) { log.maxGap = log.gap; log.maxGapEnd = time; }
      // At anchor the bell's minute, once the switch's grace is over: just brought up, the gap she
      // started underway runs on the 2 minutes until the new programme can answer.
      const limit = log.anchored && time - log.anchorFlipAt > FOG_GUIDE.switchGraceS ? RULE35.bellS : RULE35.whistleS;
      if (log.gap > limit) {
        if (open) open.held += dt;
        else { log.overdueS += dt; log.firstOverdue ??= time; }
      }
    } else log.gap = 0;
    // Other bridges' signals, then the traffic's, and what own ship hears.
    hearRemote(ctx);
    if (ctx.restricted) {
      for (const ship of ctx.ships) {
        if (ship.alive === false || ctx.bridged?.(ship)) continue;
        const d = due.get(ship.id);
        if (d === undefined) { due.set(ship.id, time + rng() * FOG_GUIDE.trafficWhistleS[1]); continue; }
        if (time < d) continue;
        const sig = signalFor(ship.status, Math.abs(ship.speed) > FOG_GUIDE.makingWayKn * KN, ship.spec.L);
        const [a, b] = sig && sig.pattern[0] === 'B' ? FOG_GUIDE.trafficBellS : FOG_GUIDE.trafficWhistleS;
        due.set(ship.id, time + a + (b - a) * rng());
        if (sig) hear(ship, sig, time, own, ctx);
      }
    } else if (due.size) due.clear();
    // Rule 19(e) cases: the telegraph at the guide's order or less, in time.
    for (const k of log.cases.values()) {
      if (k.met === true) continue;
      if (own.telegraph <= FOG_GUIDE.minSpeedOrder) { if (k.met === null) k.met = true; k.at ??= time; }
      else if (k.met === null && time - k.t > FOG_GUIDE.minSpeedS) k.met = false;
    }
    // Safe speed (information): the stopping distance against the visibility.
    if (ctx.restricted && way) {
      log.movingS += dt;
      log.stopClock -= dt;
      if (log.stopClock <= 0) {
        log.stopClock = FOG_GUIDE.stopEveryS;
        const m = stopDistance(own, undefined, ctx.trial);
        log.lastStop = m;
        if (m > ctx.visM) log.over = true; else log.over = false;
        if (!log.worst || m - ctx.visM > log.worst.m - log.worst.vis) log.worst = { m, vis: ctx.visM, t: time, kn: own.speed / KN };
      }
      if (log.over) log.overS += dt;
    }
  };
  return log;
}

/** A programme's signal in words, with its rule and the programme's interval kept apart (no brackets: callers punctuate). */
export const programmeWords = (p) => (!p.signal ? ''
  : p.anchored ? `${SIGNALS.anchor.label} (then the gong aft, 100 m or more), ${p.signal.rule}; sounded every ${FOG_GUIDE.anchorProgrammeS} s, the exercise's guide within Rule 35(g)'s 1 minute`
  : `${p.signal.label}, ${p.signal.rule}; sounded every ${FOG_GUIDE.programmeS} s, the exercise's guide within Rule 35's 2 minutes`);

/** A pattern in words, in the order sounded: 'PPS' → 'two prolonged blasts and one short blast'. */
export function describe(pattern) {
  const known = Object.values(SIGNALS).find((s) => s.pattern === pattern);
  if (known) return known.label;
  const words = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  const parts = (pattern.match(/P+|S+/g) ?? []).map((run) => `${words[run.length] ?? run.length} ${run[0] === 'P' ? 'prolonged' : 'short'} blast${run.length === 1 ? '' : 's'}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? 'no blasts';
}

/**
 * A signal as heard: Rule 35's by its pattern, else a whistle signal in words with Rule 34's meaning
 * (`r34`) when it has one.
 */
export function heardSignal(pattern, { restricted = true } = {}) {
  const known = Object.values(SIGNALS).find((s) => s.pattern === pattern);
  if (known && restricted) return known;
  const r34 = RULE34[pattern] ?? (/^S{5,}$/.test(pattern) ? 'Rule 34(d): doubt about the other vessel\'s intentions'
    : pattern === 'P' ? 'Rule 34(e): nearing a bend or an area where other vessels may be obscured' : null);
  const whistle = r34 ?? (known ? `${known.rule}'s fog signal, in clear visibility` : 'no signal under the rules');
  return { pattern, label: describe(pattern), rule: r34 ? r34.slice(0, r34.indexOf(':')) : known?.rule ?? 'no rule', whistle };
}

/** Rule 34's whistle signals by pattern (vessels in sight of one another). */
const RULE34 = Object.freeze({
  S: 'Rule 34(a): I am altering my course to starboard',
  SS: 'Rule 34(a): I am altering my course to port',
  SSS: 'Rule 34(a): I am operating astern propulsion',
  PPS: 'Rule 34(c)(i): I intend to overtake you on your starboard side',
  PPSS: 'Rule 34(c)(i): I intend to overtake you on your port side',
  PSPS: 'Rule 34(c)(ii): agreement to be overtaken'
});
/**
 * The bracket text for a whistle signal that is not judged as a fog signal: a Rule 34 signal's
 * meaning (five or more short: Rule 34(d)), or a note for other short blasts alone; null for a
 * pattern that is judged.
 */
export const rule34 = (pattern) => {
  const r = RULE34[pattern] ?? (/^S{5,}$/.test(pattern) ? 'Rule 34(d): doubt about the other vessel\'s intentions' : null);
  if (r) return `${r}; a Rule 34 signal, not a fog signal`;
  // Short blasts alone that Rule 34 does not define (four): no fog signal either, so not judged.
  return /^S+$/.test(pattern) ? 'not a Rule 34 signal or a fog signal; not judged' : null;
};

const mmss = (s) => { const r = Math.round(s); return r >= 60 ? `${Math.floor(r / 60)} min${r % 60 ? ` ${r % 60} s` : ''}` : `${r} s`; };

/**
 * The debrief's rows for restricted visibility, or [] when visibility was never restricted.
 * Judged rows have pass true or false; the safe-speed row is for information (pass null).
 */
export function fogRows(log) {
  if (!log || !(log.restrictedS > 0)) return [];
  const rows = [];
  const late = log.overdueS > 0, wrong = log.wrong.length;
  rows.push({
    id: 'fog', label: log.cbd ? 'Fog signals (Rule 35(c), one prolonged and two short blasts at most 2 min apart; at anchor Rule 35(g), 1 min)'
      : `Fog signals (Rule 35, at most 2 min apart, at anchor 1 min; guide: making way over ${FOG_GUIDE.makingWayKn} kn, stopped under ${FOG_GUIDE.stoppedKn} kn, either between and ${mmss(FOG_GUIDE.switchGraceS)} after a change)`,
    pass: !late && !wrong,
    value: `${log.ok} right signal${log.ok === 1 ? '' : 's'} in ${mmss(log.restrictedS)} of restricted visibility; longest gap ${mmss(log.maxGap)}`
      + (late ? `; overdue for ${mmss(log.overdueS)}` : '') + (wrong ? `; ${wrong} wrong (${describe(log.wrong[0].pattern)} for ${describe(log.wrong[0].want)})` : ''),
    at: late ? log.firstOverdue : wrong ? log.wrong[0].t : null
  });
  const cases = [...log.cases.values()];
  if (cases.length) {
    const missed = cases.filter((k) => k.met === false);
    const pending = cases.filter((k) => k.met === null);
    rows.push({
      id: 'r19e', label: `Speed reduced on hearing a fog signal forward of the beam (Rule 19(e); guide: ${TELEGRAPH.find((t) => t.order === FOG_GUIDE.minSpeedOrder).label} or less within ${mmss(FOG_GUIDE.minSpeedS)})`,
      pass: missed.length ? false : pending.length ? null : true,
      value: `${cases.length - missed.length - pending.length} of ${cases.length} in time` + (missed.length ? `; late or not at all for ${missed.map((k) => k.name).join(', ')}` : '') + (pending.length ? `; ${pending.length} still within the time` : ''),
      at: missed.length ? missed[0].t : cases[0].t
    });
  }
  if (log.movingS > 0) {
    const w = log.worst;
    rows.push({
      id: 'safespeed', label: 'Safe speed (for information; guide: able to stop within the visibility)',
      pass: null,
      value: log.overS > 0 && w
        ? `Stopping distance over the visibility for ${mmss(log.overS)} of ${mmss(log.movingS)} making way; most ${(w.m / NM).toFixed(2)} nm at ${w.kn.toFixed(1)} kn against ${(w.vis / NM).toFixed(2)} nm`
        : `Able to stop within the visibility throughout (${mmss(log.movingS)} making way)`,
      at: log.overS > 0 && w ? w.t : null
    });
  }
  return rows;
}

/* ── The signals' voice ───────────────────────────────────────────────── */

/**
 * Fog signals through Web Audio (started on the first user gesture, as browsers require): a
 * whistle at the ship's pitch, panned by where it came from and quieter with range, the bell and
 * the gong. `play(sound)` takes an entry of the fog log's `sounds`.
 */
export function createFogSound() {
  let ctx = null;
  function unlock() {
    try {
      ctx ??= audioContext();
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; }
  }
  function out(level, pan) {
    const g = ctx.createGain();
    g.gain.value = level;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p).connect(output(ctx));
    } else g.connect(output(ctx));
    return g;
  }
  function blast(dest, at, len, hz) {
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(1, at + 0.12);
    env.gain.setValueAtTime(1, at + len - 0.2);
    env.gain.linearRampToValueAtTime(0, at + len);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = Math.min(4000, hz * 5);
    lp.connect(env).connect(dest);
    for (const [type, mul, gain] of [['sawtooth', 1, 0.6], ['triangle', 2, 0.25]]) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = type; o.frequency.value = hz * mul; og.gain.value = gain;
      o.connect(og).connect(lp);
      o.start(at); o.stop(at + len + 0.05);
    }
  }
  function strokes(dest, at, len, hz, every, decay) {
    for (let t = 0; t < len; t += every) {
      for (const [mul, gain] of [[1, 0.5], [1.51, 0.3], [2.76, 0.15]]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = hz * mul;
        g.gain.setValueAtTime(gain, at + t);
        g.gain.exponentialRampToValueAtTime(0.001, at + t + decay);
        o.connect(g).connect(dest);
        o.start(at + t); o.stop(at + t + decay + 0.05);
      }
    }
  }
  /**
   * @param {{pattern:string, bells?:boolean, rel?:number, range?:number, audible?:number, hz?:number, own?:boolean}} snd
   * @param {number} [delay] seconds from now
   */
  function play(snd, delay = 0) {
    if (!ctx || ctx.state !== 'running') return;
    const far = snd.own ? 0 : Math.min(1, (snd.range ?? 0) / Math.max(1, snd.audible ?? 1));
    const level = snd.own ? 0.09 : 0.08 * (1 - 0.8 * far);
    const dest = out(level, snd.own ? 0 : Math.sin((snd.rel ?? 0) * RAD) * 0.85);
    const at0 = ctx.currentTime + 0.03 + delay, hz = snd.hz ?? 160;
    for (const p of timeline(snd.pattern)) {
      if (p.kind === 'B') strokes(dest, at0 + p.at, p.len, 1900, 0.16, 0.35);
      else if (p.kind === 'G') strokes(dest, at0 + p.at, p.len, 330, 0.7, 1.4);
      else {
        blast(dest, at0 + p.at, p.len, hz);
        // General emergency: the electric bells ring for the length of each blast.
        if (snd.bells) strokes(dest, at0 + p.at, p.len, 1900, 0.16, 0.35);
      }
    }
  }
  return { unlock, play, get running() { return ctx?.state === 'running'; } };
}
