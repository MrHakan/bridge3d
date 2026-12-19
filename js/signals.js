/**
 * Manoeuvring and warning signals between vessels in sight of one another (COLREG Rules 32–34 and 9):
 * the whistle signals the traffic sounds and own ship hears (Rule 34(a) altering course or going
 * astern, with the manoeuvring light of Rule 34(b) on ships fitted with one; Rule 34(c) the overtaking
 * request in a narrow channel; Rule 34(d) the doubt signal; Rule 34(e) the bend signal), the signals
 * she should give herself and the debrief's check of them, and the `&signals=drill` drill in a strait.
 * No DOM: node tests run it. The blasts sound through the fog log's voice (js/fog.js), which also keeps
 * the heard list and her own signals.
 *
 * Sources: COLREG 1972 as amended, Rule 32 (blast lengths), Rule 34 (the signals and the light's
 * flashes), Rule 9(d), (e) and (f) (narrow channels), Annex I section 12 (the manoeuvring light's
 * place) and Annex III (how far a whistle carries, used through js/fog.js). Figures from COLREG are
 * named by their rule. Every other threshold here is this exercise's guide, not a COLREG, SOLAS or
 * IMO number.
 */

import { KN, NM, entity, closestApproach, assessTarget, mulberry32 } from './colreg/sim-core.js';
import { angleDelta, norm360 } from './colreg/navigation.js';
import { describe, sideWords } from './fog.js';

const RAD = Math.PI / 180;

/** Rule 34's whistle signals, by pattern (P prolonged, S short), with what each means. */
export const SIGNAL_MEANINGS = Object.freeze([
  { id: 'starboard', pattern: 'S', short: 'Altering to starboard', means: 'I am altering my course to starboard', rule: 'Rule 34(a)' },
  { id: 'port', pattern: 'SS', short: 'Altering to port', means: 'I am altering my course to port', rule: 'Rule 34(a)' },
  { id: 'astern', pattern: 'SSS', short: 'Operating astern propulsion', means: 'I am operating astern propulsion', rule: 'Rule 34(a)' },
  { id: 'overtakeStbd', pattern: 'PPS', short: 'Overtaking on your starboard side', means: 'I intend to overtake you on your starboard side', rule: 'Rule 34(c)(i)' },
  { id: 'overtakePort', pattern: 'PPSS', short: 'Overtaking on your port side', means: 'I intend to overtake you on your port side', rule: 'Rule 34(c)(i)' },
  { id: 'agree', pattern: 'PSPS', short: 'Agreement to be overtaken', means: 'agreement to be overtaken', rule: 'Rule 34(c)(ii)' },
  { id: 'doubt', pattern: 'SSSSS', short: 'Doubt', means: 'I fail to understand your intentions, or I doubt you are taking enough action to avoid collision', rule: 'Rule 34(d)' },
  { id: 'bend', pattern: 'P', short: 'Nearing a bend', means: 'I am nearing a bend, or an area where other vessels may be obscured (an approaching vessel answers with one prolonged blast)', rule: 'Rule 34(e)' }
].map((m) => Object.freeze(m)));

/** Rule 34's meaning of a whistle pattern (at least five short blasts: Rule 34(d)), or null. */
export function signalOf(pattern) {
  if (/^S{5,}$/.test(pattern)) return SIGNAL_MEANINGS.find((m) => m.id === 'doubt');
  return SIGNAL_MEANINGS.find((m) => m.pattern === pattern) ?? null;
}

/**
 * The manoeuvring light: Rule 34(b)(ii) flashes of about 1 s, about 1 s apart, signals at least 10 s
 * apart; Rule 34(b)(iii) all-round white, at least 5 miles; Annex I section 12 at least 2 m above the
 * forward masthead light, in the same fore-and-aft plane. `rapidS` (the doubt signal's "short and rapid"
 * flashes, Rule 34(d)) is this exercise's guide.
 */
export const MANOEUVRING_LIGHT = Object.freeze({ flashS: 1, gapS: 1, repeatS: 10, rangeNm: 5, aboveMastheadM: 2, rapidS: 0.5 });

/** This exercise's guide, not a COLREG, SOLAS or IMO number. */
export const SIGNALS_GUIDE = Object.freeze({
  /** What is looked at, every this many seconds of simulated time. */
  sampleS: 1,
  /** A ship is steady on her heading after this many seconds turning less than `steadyDegS` a second. */
  steadyS: 3, steadyDegS: 0.25,
  /**
   * A traffic ship manoeuvring for another vessel (giving way, or the drill's) and altering this much from
   * her steady heading sounds Rule 34(a) with own ship in sight within `trafficNearNm`; following her route
   * round the fairway is not a manoeuvre under the Rules.
   */
  trafficAlterDeg: 10, trafficNearNm: 1,
  /** The traffic has no astern order of its own: taking her way off to stop for another (slowed below `asternSlow` of her speed from over `asternFromKn`) is taken as going astern. */
  asternSlow: 0.1, asternFromKn: 4,
  /** Ships of the traffic this long or longer carry a manoeuvring light (Rule 34(b)(iii): if fitted). */
  lightFromL: 50,
  /** Own ship: an alteration of this much from her steady heading (in a strait, from her heading along it: following the strait is not counted), a vessel in sight within `nearNm`. */
  ownAlterDeg: 15, nearNm: 2,
  /** Her Rule 34(a) signal counts from this long before the alteration began to this long after. */
  beforeS: 30, afterS: 60,
  /** Overtaking in a narrow channel: a faster ship more than 22.5° abaft her beam (Rule 13(b)), within this range, passing this close. */
  overtakeNm: 0.5, overtakeCpaNm: 0.2, overtakeFasterKn: 1,
  /** Her answer to an overtaking request, within this long. */
  answerS: 60,
  /** A doubt: a vessel that should give way (or meeting her head-on) has not acted (altered under `actedDeg`, slowed under `actedSlow`) for `doubtWaitS` within `doubtNm`, the closest approach under `doubtCpaNm`. */
  doubtNm: 1, doubtCpaNm: 0.15, doubtTcpaS: 600, doubtWaitS: 40, actedDeg: 10, actedSlow: 0.2,
  /** Her doubt signal within this long of the doubt. */
  doubtS: 60,
  /** The traffic doubts her (she gives way and has not acted) within this range, closest approach under `trafficDoubtCpaNm`. */
  trafficDoubtNm: 0.6, trafficDoubtCpaNm: 0.1, trafficDoubtTcpaS: 300,
  /** The strait's bends, from the chart: the axis turns `turnDeg` or more within ±`halfSpanM`, and the land hides the water ±`sightM` along it. */
  bend: Object.freeze({ halfSpanM: 1200, sightM: 2000, turnDeg: 45, stepM: 100, mergeM: 2500 }),
  /** Nearing a bend: the bend signal from within this distance (m) of it, along the strait. */
  bendM: 1000, bendGiveM: 1500, trafficBendNm: 1.5,
  /** The drill's panel: this share right. */
  passShare: 0.75
});

/** The setup's choices. */
export const SIGNALS_DRILLS = Object.freeze({ off: 'Off', drill: 'Drill: signals heard in the strait' });
/** The straits the drill runs in: narrow channels (Rule 9) with an axis. */
export const SIGNALS_AREAS = Object.freeze(['istanbul', 'canakkale']);

/** Power-driven statuses (Rule 3(b)) that give Rule 34(a)'s signals. */
const POWER = new Set(['underway', 'pilot', 'cbd', 'towing']);
const power = (s) => POWER.has(s.status) && s.spec.type !== 'sailboat' && s.spec.L >= 12 && s.mode === 'route';

/**
 * The strait's bends from the chart: where its axis turns `turnDeg` or more within ±`halfSpanM` and
 * land lies on the straight line ±`sightM` along it (the water round the bend is hidden). [{d, e, n, turn}]
 * (d along the axis, m; turn ° to starboard northbound). None without an axis.
 */
export function straitBends(scenario) {
  const ax = scenario?.axis;
  if (!ax?.at || !scenario.isLand) return [];
  const G = SIGNALS_GUIDE.bend, H = G.halfSpanM, V = G.sightM;
  const out = [];
  for (let d = Math.max(H, V); d < ax.length - Math.max(H, V); d += G.stepM) {
    const a = ax.at(d - H), b = ax.at(d + H);
    const turn = angleDelta(a.heading, b.heading);
    if (Math.abs(turn) < G.turnDeg) continue;
    const c = ax.at(d - V), f = ax.at(d + V), L = Math.hypot(f.e - c.e, f.n - c.n);
    let land = false;
    for (let k = 0; k <= L && !land; k += 50) land = scenario.isLand(c.e + ((f.e - c.e) * k) / L, c.n + ((f.n - c.n) * k) / L);
    if (!land) continue;
    const p = ax.at(d), last = out[out.length - 1];
    if (last && d - last.d < G.mergeM) {
      if (Math.abs(turn) > Math.abs(last.turn)) Object.assign(last, { d, e: p.e, n: p.n, turn });
      continue;
    }
    out.push({ d, e: p.e, n: p.n, turn });
  }
  return out.map((b) => Object.freeze({ ...b, turn: Math.round(b.turn) }));
}

const cap = (t) => `${t[0].toUpperCase()}${t.slice(1)}`;

/**
 * A manoeuvring light's flashes (Rule 34(b)): `count` flashes of `flashS`, `gapS` apart, the signal repeated
 * no sooner than `repeatS` after it ends, from `start` to `until`. Whether it is lit at `time`.
 */
export function lit(f, time) {
  if (!f || time < f.start) return false;
  const on = f.rapid ? MANOEUVRING_LIGHT.rapidS : MANOEUVRING_LIGHT.flashS;
  const off = f.rapid ? MANOEUVRING_LIGHT.rapidS : MANOEUVRING_LIGHT.gapS;
  const len = f.count * (on + off) - off;
  const period = len + MANOEUVRING_LIGHT.repeatS;
  const t = time - f.start, p = t % period;
  // A signal under way is finished; none begins after `until`.
  if (time > f.until && t - p + 1e-9 > f.until - f.start) return false;
  return p < len && p % (on + off) < on;
}

/**
 * The signals given and heard in a run.
 * @param {{drill?: boolean, record?: object|null, seed?: number, bends?: object[]}} o drill: the
 *   `&signals=drill` drill (its ships and its panel); bends: `straitBends(scenario)`
 */
export function createSignalLog({ drill = false, record = null, seed = 0, bends = [] } = {}) {
  const G = SIGNALS_GUIDE;
  const rng = mulberry32((seed ^ 0x5196a1) >>> 0);
  /** Per traffic ship: {ship, seen, h0, hPrev, steady, armed, v[6], vAt, flash, bendDone, requested, doubted, risk}. */
  const ships = new Map();
  const log = {
    drill, bends,
    /** Rule 34 signals heard from the traffic, newest last: {k, t, id, name, pattern, rel, range, meaning, answer, right}. */
    heard: [], heardTotal: 0,
    /** Her cases, each judged: Rule 34(a) {kind:'alter', t, want, got, pass}; overtaking requests; doubts; bends. */
    alters: [], requests: [], doubts: [], bendCases: [],
    /** The drill's ships and stage. */
    stage: drill ? 'overtake' : null, drillShips: {},
    clock: 0, signalsCursor: 0,
    own: { h0: null, hPrev: null, steady: 0, armed: false, leftAt: 0, telegraph: null, bendOpen: null },
    /** Her manoeuvring light flashed with her whistle (Rule 34(b)), when her ship has one; its flashes now. */
    ownLight: false, ownFlash: null,
    /** Whether her own manoeuvring light is lit at `time`. */
    ownLit(time) { return lit(log.ownFlash, time); },
    /** Whether ship `id`'s manoeuvring light is lit now (Rule 34(b)). */
    lightOn(id, time) {
      return lit(ships.get(id)?.flash, time);
    },
    /**
     * The ships whose manoeuvring light is flashing at `time` (in the signal or between its repeats), into
     * `out` (an array kept by the caller: no allocation); returns how many.
     */
    flashing(time, out) {
      let n = 0;
      for (const st of ships.values()) if (st.flash && time >= st.flash.start && time <= st.flash.until + 10) out[n++] = st.ship.id;
      out.length = n;
      return n;
    },
    /** Her answer in the drill's panel: what heard signal `k` meant (a SIGNAL_MEANINGS id). */
    answer(k, id) {
      const h = log.heard.find((x) => x.k === k);
      if (!h) return { why: 'No such signal heard.' };
      if (h.answer) return { why: 'Answered already.', h };
      const truth = signalOf(h.pattern), pick = SIGNAL_MEANINGS.find((m) => m.id === id);
      if (!pick) return { why: 'Say what the signal means first.' };
      h.answer = id;
      h.right = !!truth && truth.id === pick.id;
      const said = `${cap(describe(h.pattern))} from ${h.name}, ${sideWords(h.rel)}: ${truth ? `${truth.rule}, "${truth.means}"` : 'no Rule 34 signal'}.`;
      record?.event(h.t, 'note', `Signal heard (${h.name}): taken as "${pick.means}" — ${h.right ? 'right' : 'wrong'}.`);
      return { h, why: h.right ? `Right. ${said}` : `Not "${pick.means}". ${said}` };
    },
    /** The heard signals not yet answered, the latest first. */
    open() { return log.heard.filter((h) => !h.answer).reverse(); }
  };

  function sound(ship, pattern, time, ctx) {
    const h = ctx.fog?.hearWhistle?.(ship, pattern, time, ctx.own, { meaning: !log.drill }) ?? null;
    if (!h) return null;
    const e = { k: log.heardTotal++, t: time, id: ship.id, name: ship.spec.name, pattern, rel: h.rel, range: h.range, meaning: signalOf(pattern)?.id ?? null, answer: null, right: null };
    log.heard.push(e);
    if (log.heard.length > 40) log.heard.splice(0, log.heard.length - 40);
    return e;
  }
  function flash(st, time, count, rapid = false, holdS = 0) {
    if (st.ship.spec.L < G.lightFromL) return;
    const on = rapid ? MANOEUVRING_LIGHT.rapidS : MANOEUVRING_LIGHT.flashS, off = rapid ? MANOEUVRING_LIGHT.rapidS : MANOEUVRING_LIGHT.gapS;
    // The whole signal at least; while she turns it is repeated (the steady check stretches it).
    st.flash = { start: time, until: time + Math.max(holdS, count * (on + off)), count, rapid, fixed: holdS > 0 };
  }

  /** Her own whole signals since the last look (from the fog log). */
  function ownSignals(fog, time, fn) {
    if (!fog?.signals) return;
    const fresh = Math.min(fog.signals.length, fog.signalsTotal - log.signalsCursor);
    for (let i = fog.signals.length - fresh; i < fog.signals.length; i++) fn(fog.signals[i]);
    log.signalsCursor = fog.signalsTotal;
  }

  function given(sig, ctx) {
    const { pattern, t } = sig;
    // Rule 34(b): her light with the signal (Rule 34(a)'s, or the doubt's), when she has it on.
    if (log.ownLight && /^S{1,3}$|^S{5,}$/.test(pattern)) {
      const rapid = pattern.length >= 5, on = rapid ? MANOEUVRING_LIGHT.rapidS : MANOEUVRING_LIGHT.flashS;
      log.ownFlash = { start: t, until: t + pattern.length * 2 * on, count: pattern.length, rapid, fixed: true };
    }
    // Rule 34(a): the open alterations.
    for (const c of log.alters) if (c.pass === null && t >= c.t - G.beforeS && t <= c.until && pattern === c.want) { c.pass = true; c.at = t; }
    // Rule 34(c)(ii) / (d): the open overtaking requests.
    for (const r of log.requests) {
      if (r.answer || t < r.t || t > r.t + G.answerS) continue;
      if (pattern === 'PSPS') r.answer = 'agree';
      else if (/^S{5,}$/.test(pattern)) r.answer = 'doubt';
      if (r.answer) { r.at = t; react(r, ctx); }
    }
    // Rule 34(d): the open doubts.
    if (/^S{5,}$/.test(pattern)) for (const d of log.doubts) if (d.pass === null && t >= d.t - G.doubtS && t <= d.t + G.doubtS) { d.pass = true; d.at = t; }
    // Rule 34(e): the bend she is nearing.
    if (pattern === 'P' && log.own.bendOpen) log.own.bendOpen.given = t;
    // Before a case opens: kept for a moment (a signal just before the alteration or the doubt).
    log.recent = sig;
  }

  /** An overtaking request answered: the drill's overtaker passes, or holds back. */
  function react(r, ctx) {
    const s = ctx.ships.find((x) => x.id === r.id);
    if (!s || !s.signalsDrill) return;
    s.cruiseSpeed = r.answer === 'agree' ? s.signalsCruise : Math.max(1, ctx.own.speed * 0.9);
  }

  function stepOwn(ctx) {
    const { own, time } = ctx;
    const o = log.own;
    // Rule 34(a): an alteration of course from steady, or going astern, with a vessel in sight near her.
    // In a strait her heading is taken from the strait's direction: following it is not an alteration.
    let h = own.heading;
    const p = ctx.axis ? ctx.axis.locate(own.e, own.n) : null;
    const inStrait = !!p && Math.abs(p.lateral) < p.half + 500;
    const dir = p && Math.abs(angleDelta(p.heading, own.heading)) < 90 ? 1 : -1;
    if (inStrait) h = norm360(own.heading - p.heading + (dir < 0 ? 180 : 0));
    if (o.hPrev === null || inStrait !== o.inStrait) { o.hPrev = o.h0 = h; o.steady = 0; o.armed = false; }
    o.inStrait = inStrait;
    const rate = Math.abs(angleDelta(o.hPrev, h)) / G.sampleS;
    o.hPrev = h;
    if (rate < G.steadyDegS) {
      o.steady += G.sampleS;
      if (o.steady >= G.steadyS) { o.h0 = h; o.armed = true; o.leftAt = time; }
    } else o.steady = 0;
    const near = nearest(ctx);
    if (o.armed && Math.abs(angleDelta(o.h0, h)) >= G.ownAlterDeg) {
      o.armed = false;
      if (near) openAlter(o.leftAt, angleDelta(o.h0, h) > 0 ? 'S' : 'SS', near, time);
    }
    const tg = own.telegraph ?? 0;
    if (o.telegraph !== null && o.telegraph >= 0 && tg < 0 && own.speed > 0.5 * KN && near) openAlter(time, 'SSS', near, time);
    o.telegraph = tg;
    // Rule 34(e): nearing a bend of the strait (along it, towards it).
    if (log.bends.length && inStrait) {
      if (o.bendOpen) {
        const b = o.bendOpen.bend;
        if ((p.dist - b.d) * o.bendOpen.dir > 0 || Math.abs(p.lateral) > p.half + 1000) {
          const c = o.bendOpen;
          c.pass = c.given !== null;
          o.bendOpen = null;
          if (!c.pass) record?.event(time, 'note', `Nearing a bend of the strait with no prolonged blast (Rule 34(e), Rule 9(f)).`, { level: 'warning' });
        }
      } else if (own.speed > 1 * KN) {
        for (const b of log.bends) {
          const to = (b.d - p.dist) * dir;
          if (to > 0 && to <= G.bendM && !log.bendCases.some((c) => c.bend === b && time - c.t < 900)) {
            const c = { bend: b, dir, t: time, given: null, pass: null };
            // A prolonged blast just given (from `bendGiveM` off) counts.
            if (log.recent?.pattern === 'P' && time - log.recent.t <= ((G.bendGiveM - G.bendM) / Math.max(1, own.speed))) c.given = log.recent.t;
            log.bendCases.push(c);
            o.bendOpen = c;
            break;
          }
        }
      }
    }
    // Judged once their time is over.
    for (const c of log.alters) if (c.pass === null && time > c.until) {
      c.pass = false;
      record?.event(c.t, 'note', `Altered ${c.want === 'SSS' ? 'to astern propulsion' : `course to ${c.want === 'S' ? 'starboard' : 'port'}`} with ${c.near} in sight and no ${describe(c.want)} (Rule 34(a)).`, { level: 'warning' });
    }
    for (const r of log.requests) if (!r.answer && !r.closed && time > r.t + G.answerS) {
      r.closed = true;
      record?.event(time, 'note', `No answer to ${r.name}'s overtaking signal (Rule 34(c)(ii) agreement, or Rule 34(d) doubt).`, { level: 'warning' });
    }
    for (const d of log.doubts) if (d.pass === null && time > d.t + G.doubtS) {
      d.pass = false;
      record?.event(d.t, 'note', `${d.name} should have given way and did not act: no doubt signal (Rule 34(d)).`, { level: 'warning' });
    }
  }

  function openAlter(t, want, near, now) {
    const c = { t, until: Math.max(t + G.afterS, now + 20), want, near: near.spec.name, pass: null, at: null };
    // A signal given just before counts.
    if (log.recent && log.recent.pattern === want && log.recent.t >= t - G.beforeS) { c.pass = true; c.at = log.recent.t; }
    log.alters.push(c);
    if (log.alters.length > 60) log.alters.shift();
  }

  /**
   * In a narrow channel, a vessel meeting her and keeping to the starboard side of it (Rule 9(a)), with her
   * on her own starboard side, gives no cause for doubt, however the bends make the two heads look.
   */
  function keepsSide(s, ctx) {
    if (!ctx.axis || !ctx.narrow) return false;
    const side = (x) => {
      const q = ctx.axis.locate(x.e, x.n);
      if (Math.abs(q.lateral) > q.half + 300) return 0;
      const dir = Math.abs(angleDelta(q.heading, x.heading)) < 90 ? 1 : -1;
      return Math.sign(q.lateral) * dir;
    };
    return side(s) > 0 && side(ctx.own) > 0;
  }

  /** The nearest vessel in sight within `nearNm` of her, or null. */
  function nearest(ctx) {
    let best = null, bd = Math.min(G.nearNm * NM, ctx.visM);
    for (const s of ctx.ships) {
      if (s.alive === false) continue;
      const d = Math.hypot(s.e - ctx.own.e, s.n - ctx.own.n);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  function stepTraffic(ctx) {
    const { own, time, visM } = ctx;
    for (const s of ctx.ships) {
      if (s.alive === false || ctx.bridged?.(s)) continue;
      let st = ships.get(s.id);
      if (!st) ships.set(s.id, st = { ship: s, seen: time, h0: s.heading, hPrev: s.heading, steady: 0, armed: false, flash: null, bendDone: 0, requested: false, doubted: -Infinity, astern: -Infinity, risk: null });
      st.ship = s; st.seen = time;
      const range = Math.hypot(s.e - own.e, s.n - own.n);
      const inSight = range <= visM;
      // Steady, or turning; a manoeuvre from steady sounds once.
      const rate = Math.abs(angleDelta(st.hPrev, s.heading)) / G.sampleS;
      st.hPrev = s.heading;
      if (rate < G.steadyDegS) {
        st.steady += G.sampleS;
        if (st.steady >= G.steadyS) { st.h0 = s.heading; st.armed = true; }
      } else st.steady = 0;
      if (st.flash && !st.flash.fixed && st.steady < G.steadyS) st.flash.until = Math.max(st.flash.until, time + 1);
      if (!power(s)) continue;
      const near = inSight && range <= G.trafficNearNm * NM;
      const turned = angleDelta(st.h0, s.heading);
      const avoiding = !!s.avoid && s.avoid.until > time;
      if (st.armed && Math.abs(turned) >= G.trafficAlterDeg) {
        st.armed = false;
        if (near && (avoiding || s.signalsTurn)) { sound(s, turned > 0 ? 'S' : 'SS', time, ctx); flash(st, time, turned > 0 ? 1 : 2); }
      }
      // Going astern (the exercise's model: stopping for another vessel).
      const stopping = avoiding && s.avoid.slow !== undefined && s.avoid.slow <= G.asternSlow && s.speed > G.asternFromKn * KN;
      if (stopping && time - st.astern > 180) {
        st.astern = time;
        if (near) { sound(s, 'SSS', time, ctx); flash(st, time, 3, false, 20); }
      }
      if (!near) continue;
      // Rule 34(c)(i): overtaking her in a narrow channel.
      if (!st.requested && ctx.narrow && s.speed > own.speed + G.overtakeFasterKn * KN && range < G.overtakeNm * NM && Math.abs(angleDelta(own.heading, s.heading)) < 30) {
        const rel = norm360(Math.atan2(s.e - own.e, s.n - own.n) / RAD - own.heading);
        const { cpa } = closestApproach(own, s);
        if (rel > 112.5 && rel < 247.5 && cpa < G.overtakeCpaNm * NM) {
          st.requested = true;
          const pattern = rel > 180 ? 'PPSS' : 'PPS';
          if (sound(s, pattern, time, ctx)) {
            const r = { id: s.id, name: s.spec.name, t: time, pattern, answer: null, at: null };
            log.requests.push(r);
            if (log.recent && log.recent.t >= time - 5 && (log.recent.pattern === 'PSPS' || /^S{5,}$/.test(log.recent.pattern))) r.answer = log.recent.pattern === 'PSPS' ? 'agree' : 'doubt';
            if (s.signalsDrill) s.cruiseSpeed = Math.max(1, own.speed);
            if (r.answer) react(r, ctx);
          }
        }
      }
      // Rule 34(d): a doubt, either way.
      if (range < G.doubtNm * NM) {
        const { cpa, tcpa } = closestApproach(own, s);
        const risk = cpa < G.doubtCpaNm * NM && tcpa > 0 && tcpa < G.doubtTcpaS;
        if (!risk) { st.risk = null; continue; }
        const a = assessTarget(own, s);
        if (!a.closing) continue;
        st.risk ??= { t: time, h: s.heading, v: s.speed, oh: own.heading, ov: own.speed, mine: false };
        const k = st.risk;
        const sheActed = Math.abs(angleDelta(k.h, s.heading)) >= G.actedDeg || s.speed < k.v * (1 - G.actedSlow);
        const iActed = Math.abs(angleDelta(k.oh, own.heading)) >= G.actedDeg || own.speed < k.ov * (1 - G.actedSlow);
        // She should give way (or meet her head-on) and has not acted: her doubt. (Not an overtaking vessel
        // in a narrow channel: that is Rule 34(c)'s request and answer.)
        if (a.targetRole === 'giveway' && !String(a.rule ?? '').startsWith('Rule 13') && !sheActed && !k.mine && time - k.t >= G.doubtWaitS && !keepsSide(s, ctx)) {
          k.mine = true;
          const d = { id: s.id, name: s.spec.name, t: time, pass: null, at: null };
          if (log.recent && /^S{5,}$/.test(log.recent.pattern) && log.recent.t >= time - G.doubtS) { d.pass = true; d.at = log.recent.t; }
          log.doubts.push(d);
        }
        // Own ship should give way and has not: the traffic's doubt.
        if (a.ownRole === 'giveway' && !s.signalsDrill && !iActed && range < G.trafficDoubtNm * NM && cpa < G.trafficDoubtCpaNm * NM && tcpa < G.trafficDoubtTcpaS && time - st.doubted > 300) {
          st.doubted = time;
          sound(s, 'SSSSS', time, ctx);
          flash(st, time, 5, true, 12);
        }
      } else st.risk = null;
    }
    // Rule 34(e): the traffic nearing a bend of the strait.
    if (log.bends.length && ctx.axis) {
      for (const s of ctx.ships) {
        if (s.alive === false || !power(s) || (s.signalsDrill && s.signalsDrill !== 'bend') || s.speed < 2 * KN || Math.hypot(s.e - own.e, s.n - own.n) > G.trafficBendNm * NM) continue;
        const st = ships.get(s.id);
        if (!st) continue;
        const p = ctx.axis.locate(s.e, s.n);
        if (Math.abs(p.lateral) > p.half + 300) continue;
        const dir = Math.abs(angleDelta(p.heading, s.heading)) < 60 ? 1 : Math.abs(angleDelta(p.heading, s.heading)) > 120 ? -1 : 0;
        if (!dir) continue;
        for (let i = 0; i < log.bends.length && i < 30; i++) {
          const to = (log.bends[i].d - p.dist) * dir;
          if (to > 0 && to <= G.bendM && !(st.bendDone & (1 << i))) { st.bendDone |= 1 << i; sound(s, 'P', time, ctx); }
        }
      }
    }
    // Ships gone for a while are forgotten.
    if (ships.size > ctx.ships.length + 20) for (const [id, st] of ships) if (time - st.seen > 30) ships.delete(id);
  }

  /* ── The drill: an overtaking request, a bend, a crossing vessel that alters and sounds, a doubt ── */

  function lane(ax, from, to, k, step = 300) {
    const pts = [], dir = to > from ? 1 : -1;
    for (let d = from; (to - d) * dir >= 0; d += step * dir) {
      const p = ax.at(d), lat = k * p.half;
      pts.push([p.e + p.un * lat, p.n - p.ue * lat]);
    }
    return pts;
  }
  function spawn(ctx, type, route, kn, key) {
    const s = ctx.traffic.add(entity(type, rng, { status: 'underway', mode: 'route', loop: 'once', route, speedKn: kn }));
    // She keeps to the drill's plan (an instructor's target ship: the traffic keeps clear of her by the rules).
    s.holdsCourse = true;
    s.signalsDrill = key;
    s.signalsCruise = s.cruiseSpeed;
    log.drillShips[key] = s;
    return s;
  }
  const clearLine = (ctx, a, b) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let k = 0; k <= L; k += 50) if (ctx.isLand(a[0] + ((b[0] - a[0]) * k) / L, a[1] + ((b[1] - a[1]) * k) / L)) return false;
    return true;
  };

  function stepDrill(ctx) {
    const { own, time } = ctx, ax = ctx.axis;
    if (!ax || !ctx.traffic?.add) return;
    const p = ax.locate(own.e, own.n);
    const dir = Math.abs(angleDelta(p.heading, own.heading)) < 90 ? 1 : -1;
    const k0 = Math.max(-0.9, Math.min(0.9, p.lateral / Math.max(1, p.half)));
    const ds = log.drillShips;
    const kn = own.speed / KN;
    if (!ds.overtake && time >= 8) {
      // Astern of her, faster, in her lane a little to her port side.
      const d0 = p.dist - dir * 1300;
      spawn(ctx, 'container', lane(ax, d0, d0 + dir * 12000, k0 - 0.3 * dir), Math.max(12, Math.min(20, kn + 5)), 'overtake');
    }
    // The next bend ahead of her: a ship coming the other way, beyond it.
    const next = log.bends.find((b) => (b.d - p.dist) * dir > 0);
    if (!ds.bend && next && (next.d - p.dist) * dir < 1800 && time >= 60) {
      const d0 = next.d + dir * 1700;
      spawn(ctx, 'bulk', lane(ax, d0, d0 - dir * 9000, -0.4 * dir), 11, 'bend');
      log.stage = 'bend';
    }
    // Past the bend (or a while on, without one): a ferry crossing from her port bow, who gives way.
    const pastBend = ds.bend ? log.bendCases.some((c) => c.pass !== null) : !next && time > 420;
    if (!ds.crossing && pastBend && time - (log.tryAt ?? -Infinity) > 5) {
      log.tryAt = time;
      const vo = Math.max(3 * KN, own.speed), vs = 10 * KN, h = own.heading * RAD;
      const ue = Math.sin(h), un = Math.cos(h), pe = -un, pn = ue;   // ahead; to port
      for (const w of [700, 600, 500, 400]) {
        const A = (w * vo) / vs;
        const X = [own.e + ue * A, own.n + un * A], S = [X[0] + pe * w, X[1] + pn * w], E = [X[0] - pe * w * 0.8, X[1] - pn * w * 0.8];
        if (!clearLine(ctx, S, X) || !clearLine(ctx, X, E)) continue;
        spawn(ctx, 'ferry', [S, X, E], 10, 'crossing');
        log.stage = 'crossing';
        ds.crossingAt = time;
        break;
      }
    }
    const fx = ds.crossing;
    if (fx && !ds.crossingTurned && fx.alive !== false && (time - ds.crossingAt > 25 || Math.hypot(fx.e - own.e, fx.n - own.n) < 0.35 * NM)) {
      // She gives way: round to starboard, under her stern.
      ds.crossingTurned = true;
      fx.signalsTurn = true;
      const h = own.heading * RAD, Q = [own.e - Math.sin(h) * (300 + own.spec.L / 2), own.n - Math.cos(h) * (300 + own.spec.L / 2)];
      const cross = fx.route[2], X = fx.route[1];
      const R = [Q[0] + (cross[0] - X[0]), Q[1] + (cross[1] - X[1])];
      fx.route = clearLine(ctx, [fx.e, fx.n], Q) && clearLine(ctx, Q, R) ? [[fx.e, fx.n], Q, R] : [[fx.e, fx.n], Q];
      fx.wp = 1;
      fx.cruiseSpeed = 8 * KN;
    }
    // Then a ship meeting her in her own lane, who does not keep to her side: a doubt.
    if (!ds.doubt && ds.crossingTurned && time - ds.crossingAt > 150) {
      const d0 = p.dist + dir * 3400;
      if (d0 > 600 && d0 < ax.length - 600) {
        spawn(ctx, 'tanker', lane(ax, d0, d0 - dir * 9000, k0), 10, 'doubt');
        log.stage = 'doubt';
      }
    }
    const m = ds.doubt;
    if (m && !ds.doubtTurned && m.alive !== false) {
      const r = Math.hypot(m.e - own.e, m.n - own.n);
      const doubted = log.recent && /^S{5,}$/.test(log.recent.pattern) && log.recent.t > (ds.doubtAt ?? 0);
      ds.doubtAt ??= time;
      if (r < 0.4 * NM || (doubted && r < 0.9 * NM)) {
        // At last she keeps to her own starboard side.
        ds.doubtTurned = true;
        m.signalsTurn = true;
        const q = ax.locate(m.e, m.n);
        m.route = [[m.e, m.n], ...lane(ax, q.dist - dir * 300, q.dist - dir * 9000, -0.5 * dir)];
        m.wp = 1;
      }
    }
    if (m && ds.doubtTurned && log.stage !== 'done' && Math.hypot(m.e - own.e, m.n - own.n) > 1.2 * NM) log.stage = 'done';
  }

  /**
   * @param {number} dt
   * @param {{time:number, own:object, ships:object[], visM:number, fog:object, narrow?:boolean, axis?:object,
   *   isLand?:(e:number,n:number)=>boolean, traffic?:object, bridged?:(ship:object)=>boolean}} ctx
   */
  log.step = (dt, ctx) => {
    ownSignals(ctx.fog, ctx.time, (sig) => { if (sig.by === 'whistle') given(sig, ctx); });
    log.clock -= dt;
    if (log.clock > 0) return;
    log.clock = G.sampleS;
    if (log.drill) stepDrill(ctx);
    stepTraffic(ctx);
    stepOwn(ctx);
  };
  return log;
}

/** The drill's brief: what to do. It says nothing of the signals she must give herself. */
export function signalsTask(log) {
  if (!log?.drill) return '';
  return `Signals in the strait: say what each whistle signal you hear from the vessels in sight means (Signals panel). Guide: ${Math.round(SIGNALS_GUIDE.passShare * 100)}% right.`;
}

/**
 * The debrief's rows: her Rule 34(a) signals, her answers to an overtaking request, her doubt signals,
 * the bend signal, and in the drill the signals heard and answered. Rows without a case are left out.
 */
export function signalRows(log, { over = false } = {}) {
  if (!log) return [];
  const G = SIGNALS_GUIDE, rows = [];
  const judged = (list) => list.filter((c) => c.pass !== null);
  if (log.alters.length) {
    const done = judged(log.alters), missed = done.filter((c) => !c.pass), open = log.alters.length - done.length;
    rows.push({
      id: 'signals-34a', label: `Manoeuvring signals given (Rule 34(a): one short blast to starboard, two to port, three astern; guide: an alteration of ${G.ownAlterDeg}° or more with a vessel in sight within ${G.nearNm} nm, the signal from ${G.beforeS} s before to ${G.afterS} s after)`,
      pass: missed.length ? false : open ? null : true,
      value: `${done.length - missed.length} of ${done.length} given` + (missed.length ? `; none for ${missed.slice(0, 3).map((c) => `${describe(c.want)} with ${c.near} in sight`).join(', ')}` : '') + (open ? `; ${open} still within the time` : ''),
      at: missed[0]?.t ?? log.alters[0].t
    });
  }
  if (log.requests.length) {
    const r = log.requests, missed = r.filter((x) => !x.answer && x.closed), open = r.filter((x) => !x.answer && !x.closed);
    rows.push({
      id: 'signals-overtake', label: `Overtaking request answered (Rule 34(c)(ii) agreement: one prolonged, one short, one prolonged, one short; or Rule 34(d) doubt; guide: within ${G.answerS} s)`,
      pass: missed.length ? false : open.length ? (over ? false : null) : true,
      value: r.map((x) => `${x.name} (${describe(x.pattern)}): ${x.answer === 'agree' ? 'agreed' : x.answer === 'doubt' ? 'doubt signalled' : x.closed ? 'no answer' : 'still within the time'}`).join('; '),
      at: missed[0]?.t ?? r[0].t
    });
  }
  if (log.doubts.length) {
    const done = judged(log.doubts), missed = done.filter((d) => !d.pass), open = log.doubts.length - done.length;
    rows.push({
      id: 'signals-doubt', label: `Doubt signal given (Rule 34(d): at least five short and rapid blasts; guide: a vessel that should give way, or meets her, has not acted within ${G.doubtNm} nm with the closest approach under ${G.doubtCpaNm} nm; within ${G.doubtS} s)`,
      pass: missed.length ? false : open ? null : true,
      value: `${done.length - missed.length} of ${done.length} given` + (missed.length ? `; none for ${missed.slice(0, 3).map((d) => d.name).join(', ')}` : '') + (open ? `; ${open} still within the time` : ''),
      at: missed[0]?.t ?? log.doubts[0].t
    });
  }
  if (log.bendCases.length) {
    const done = judged(log.bendCases), missed = done.filter((c) => !c.pass), open = log.bendCases.length - done.length;
    rows.push({
      id: 'signals-bend', label: `Bend signal (Rule 34(e) and Rule 9(f): one prolonged blast nearing a bend where other vessels may be hidden; guide: the strait's bends from the chart, the blast within ${G.bendGiveM} m of the bend)`,
      pass: missed.length ? false : open ? null : true,
      value: `${done.length - missed.length} of ${done.length} bends signalled` + (open ? `; ${open} still ahead` : ''),
      at: missed[0]?.t ?? log.bendCases[0].t
    });
  }
  if (log.drill) {
    const tried = log.heard.filter((h) => h.answer), right = tried.filter((h) => h.right), missed = log.heard.length - tried.length;
    const share = tried.length ? right.length / tried.length : 0;
    rows.push({
      id: 'signals-heard', label: `Signals heard and understood (Rule 34; guide: ${Math.round(G.passShare * 100)}% right)`,
      pass: tried.length ? share >= G.passShare : over ? false : null,
      value: `${right.length} right, ${tried.length - right.length} wrong${tried.length > right.length ? ` (${tried.filter((h) => !h.right).slice(0, 3).map((h) => `${describe(h.pattern)} taken as "${SIGNAL_MEANINGS.find((m) => m.id === h.answer)?.short.toLowerCase()}"`).join('; ')})` : ''}; ${missed} heard not answered`,
      at: tried[0]?.t ?? log.heard[0]?.t ?? null
    });
  }
  return rows;
}

