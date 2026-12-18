/* ==========================================================================
   Bridge 3D — Tugs: their pull and push on her hull (#120 step 3)
   --------------------------------------------------------------------------
   One or two tugs work on her: forward and aft on lines, or one on the
   shoulder. Each is sent for her size (her displacement gives the tug's
   bollard pull), is made fast at a station on her hull on one side, and takes
   the master's orders in SMCP: make fast, push or pull at half or full, stop,
   let go. She answers after a delay and her pull builds up slowly, so the
   order has to come early. Her pull fades as the ship gathers way through the
   water: a tug on a line at right angles cannot hold that angle at speed.

   The forces are square to her hull at the tug's station: a pull draws her
   towards the tug's side, a push sets her away from it. They are returned in
   the MMG frame (X ahead, Y to starboard, N turning the bow to starboard,
   about midships); js/sim.js adds them to her step (the colreg copy is
   locked). Where each tug lies (on her line, or against the hull pushing) is
   kept for the 3D scene and the multiplayer tug. No DOM.
   ========================================================================== */

import { KN } from './colreg/sim-core.js';

const G0 = 9.81;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const TUG_GUIDE = Object.freeze({
  /** The tug sent for her: bollard pull (t) by her displacement (t). */
  classes: Object.freeze([
    Object.freeze({ upTo: 6000, bp: 15, kind: 'harbour tug' }),
    Object.freeze({ upTo: 30000, bp: 40, kind: 'ASD tug' }),
    Object.freeze({ upTo: 80000, bp: 60, kind: 'ASD tug' }),
    Object.freeze({ upTo: Infinity, bp: 80, kind: 'large ASD tug' })
  ]),
  /** Where the tugs work on her, a share of her length forward of midships. */
  stations: Object.freeze({ fore: 0.42, shoulder: 0.3, aft: -0.42 }),
  /** Her towline, chock to tug (m). */
  line: 40,
  /** The tug answers an order after this (s). */
  answerS: 8,
  /** Making fast and letting go take this after the answer (s). */
  makeFastS: 90,
  letGoS: 30,
  /** Her pull builds up by this share of her full each second, and eases off twice as fast. */
  buildPerS: 1 / 30,
  /** The ship's speed through the water (kn) at which a tug no longer helps. */
  fadeKn: 6
});

const NAMES = Object.freeze({ fore: 'Forward tug', shoulder: 'Shoulder tug', aft: 'After tug' });
const POWERS = Object.freeze({ 0.5: 'half', 1: 'full' });

/** The tug sent for a ship of `disp` tonnes. */
export function tugFor(disp) {
  return TUG_GUIDE.classes.find((c) => disp <= c.upTo);
}

/** An order to a tug in SMCP: `Forward tug, pull half.` */
export function tugPhrase(tug, kind, power) {
  const name = NAMES[tug.station], where = `${tug.side} ${tug.station === 'aft' ? 'quarter' : tug.station === 'shoulder' ? 'shoulder' : 'bow'}`;
  switch (kind) {
    case 'fast': return `${name}, make fast on the ${where}.`;
    case 'push': return `${name}, push ${POWERS[power]}.`;
    case 'pull': return `${name}, pull ${POWERS[power]}.`;
    case 'stop': return `${name}, stop ${tug.mode === 'push' ? 'pushing' : tug.mode === 'pull' ? 'pulling' : 'engines'}.`;
    case 'letgo': return `${name}, let go.`;
    default: throw new Error(`No such tug order: ${kind}`);
  }
}

/**
 * The tugs working on one ship.
 * @param {{L: number, B: number}} spec her particulars
 * @param {number} disp her displacement (t)
 * @param {{now?: () => number, guide?: object}} o `now`: the run's clock (s), for an order given between steps
 */
export function createTugs(spec, disp, { now = () => 0, guide = TUG_GUIDE } = {}) {
  const cls = tugFor(disp);
  /** @type {object[]} */
  const tugs = [];
  const events = [];

  /** A tug: where she works, on which side, her state and the order she has yet to answer. */
  function tugAt(station, side) {
    if (!Object.hasOwn(guide.stations, station)) throw new Error(`No such tug station: ${station}`);
    if (side !== 'port' && side !== 'starboard') throw new Error(`No such side: ${side}`);
    return {
      id: station, station, side, name: NAMES[station], bp: cls.bp, kind: cls.kind,
      x: guide.stations[station] * spec.L, sign: side === 'starboard' ? 1 : -1,
      /** standby → making fast → fast → letting go → standby */
      status: 'standby', mode: null, target: 0, power: 0, pending: null, until: 0
    };
  }

  /** Her answer to the order she was given, when it comes. */
  function answer(t, time) {
    const o = t.pending;
    t.pending = null;
    switch (o.kind) {
      case 'fast': t.status = 'making fast'; t.until = time + guide.makeFastS; break;
      case 'push': case 'pull': t.mode = o.kind; t.target = o.power; break;
      case 'stop': t.target = 0; break;
      case 'letgo': t.target = 0; t.status = 'letting go'; t.until = time + guide.letGoS; break;
    }
    const said = { fast: 'coming to make fast', push: `push ${POWERS[o.power]}`, pull: `pull ${POWERS[o.power]}`, stop: 'stopping', letgo: 'letting go' }[o.kind];
    events.push({ kind: 'answer', tug: t.id, order: o.kind, power: o.power, at: time, text: `${t.name}: ${said}.` });
  }

  const fadeAt = (speed) => clamp(1 - (speed / (guide.fadeKn * KN)) ** 2, 0, 1);
  const off = (t) => spec.B / 2 + (t.status === 'standby' ? 2 * guide.line : t.mode === 'push' ? 6 : guide.line);
  return {
    tugs, fadeAt, off,
    tug: cls,
    /** Send tugs to her, e.g. [{ station: 'fore', side: 'starboard' }, { station: 'aft', side: 'starboard' }]. */
    assign(list) {
      tugs.length = 0;
      for (const { station, side } of list) {
        if (tugs.some((t) => t.station === station)) throw new Error(`Two tugs at the ${station}`);
        tugs.push(tugAt(station, side));
      }
      return tugs;
    },
    /**
     * The master's order to a tug: `fast`, `push` or `pull` (power ½ or 1), `stop`, `letgo`. Returns
     * { ok, phrase } or { ok: false, why }.
     */
    order(id, kind, power = 1, time = now()) {
      const t = tugs.find((x) => x.id === id);
      if (!t) return { ok: false, why: `No tug at the ${id}` };
      if ((kind === 'push' || kind === 'pull') && !Object.hasOwn(POWERS, power)) return { ok: false, why: 'Half or full' };
      const fast = t.status === 'fast';
      if (kind === 'fast' && t.status !== 'standby') return { ok: false, why: `${t.name} is ${t.status}` };
      if ((kind === 'push' || kind === 'pull' || kind === 'stop') && !fast) return { ok: false, why: `${t.name} is not fast` };
      if (kind === 'letgo' && !fast && t.status !== 'making fast') return { ok: false, why: `${t.name} is not fast` };
      const phrase = tugPhrase(t, kind, power);
      t.pending = { kind, power, phrase, at: time + guide.answerS };
      events.push({ kind: 'order', tug: t.id, order: kind, power, at: time, text: phrase });
      return { ok: true, phrase };
    },
    /** One step: answers due, lines made fast or let go, the pull towards what was ordered. */
    step(dt, time) {
      for (const t of tugs) {
        if (t.pending && time >= t.pending.at) answer(t, time);
        if (t.status === 'making fast' && time >= t.until) {
          t.status = 'fast';
          events.push({ kind: 'fast', tug: t.id, at: time, text: `${t.name}: made fast on your ${t.side} side.` });
        }
        if (t.status === 'letting go' && time >= t.until && t.power === 0) {
          t.status = 'standby'; t.mode = null;
          events.push({ kind: 'gone', tug: t.id, at: time, text: `${t.name}: all clear.` });
        }
        const rate = guide.buildPerS * (t.target < t.power ? 2 : 1) * dt;
        t.power = clamp(t.target, t.power - rate, t.power + rate);
      }
    },
    /**
     * Their forces on her (N, N·m) in the MMG frame, or null when none is pushing or pulling. `speed` is
     * her way through the water (m/s).
     */
    forces(speed) {
      let Y = 0, N = 0, any = false;
      const fade = fadeAt(speed);
      for (const t of tugs) {
        if (t.power <= 0 || !t.mode) continue;
        const F = t.power * t.bp * 1000 * G0 * fade * (t.mode === 'pull' ? t.sign : -t.sign);
        Y += F; N += t.x * F;
        any = true;
      }
      return any ? { X: 0, Y, N } : null;
    },
    /** Where each tug lies, east and north, and her heading: on her line, or against the hull pushing. */
    positions(own) {
      const h = own.heading * Math.PI / 180, sh = Math.sin(h), ch = Math.cos(h);
      return tugs.map((t) => {
        const y = t.sign * off(t);
        return { id: t.id, e: own.e + sh * t.x + ch * y, n: own.n + ch * t.x - sh * y, heading: (own.heading + (t.sign > 0 ? 90 : 270)) % 360, status: t.status, mode: t.mode, power: t.power };
      });
    },
    /** What happened since the last call: orders, answers, lines made fast and let go. */
    take: () => events.splice(0)
  };
}
