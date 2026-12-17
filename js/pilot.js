/* ==========================================================================
   Pilot boarding: the pilot boat comes out to her and asks for the ladder on
   one side, a lee on it and a steady speed; it lies alongside while the pilot
   climbs. A ladder to the weather in a sea throws him off it: he falls between
   the boat and her side, and the engine must be stopped for him. DOM-free;
   the session steps it (js/sim.js).

   · PILOT_DRILLS   – the setup's choice
   · PILOT_GUIDE    – the figures used, with their source
   · seaOnSide()    – where the sea is for a side of her (−1 a full lee … 1 full on it)
   · createPilot()  – the drill, stepped on simulation time
   · pilotRows()    – the debrief's rows
   ========================================================================== */

import { mulberry32 } from './colreg/sim-core.js';

const NM = 1852;
const KN = NM / 3600;
const RAD = Math.PI / 180;
const norm360 = (a) => ((a % 360) + 360) % 360;
const angleDelta = (from, to) => ((to - from) % 360 + 540) % 360 - 180;
const sideName = (side) => (side > 0 ? 'starboard' : 'port');

/** The pilot boarding drill: off, or a pilot to embark from the pilot boat during the run. */
export const PILOT_DRILLS = Object.freeze({ off: 'Off', drill: 'On: embark a pilot from the pilot boat' });

export const PILOT_GUIDE = Object.freeze({
  /** The pilot boat calls between these run times (s): the exercise's choice. */
  callS: [60, 150],
  /** It is then this far off her (m), this far (deg) off her head on the ladder side. */
  startM: 1500, startDeg: 40,
  /** The pilot boat's speed (kn): of the order of a pilot launch's. */
  boatKn: 16,
  /** The speed through the water asked for (kn) and the band the boat comes alongside in: pilot stations
   *  name their own (often 6 to 8 kn); the exercise's figures. */
  askKn: 7, minKn: 4, maxKn: 9,
  /** Steady enough for the boat while she turns slower than this (deg/min). */
  rotMax: 10,
  /** The ladder's place along her side (× L from amidships, − aft: near midships, clear of the flare and the
   *  propeller, as SOLAS V/23 asks), and the boat's gap off her side alongside (m). */
  ladderAlong: -0.1, gapM: 1,
  /** The boat's beam (m), where it stands by off her side (m), and how fast it closes in or sheers off (m/s). */
  boatB: 5, standM: 60, closeMs: 1.5,
  /** The pilot's climb from the boat to her deck (s), and his walk up to the bridge (s). */
  climbS: 40, bridgeS: 90,
  /** The sea on the ladder side: more than this (the sine of the sea's angle off her head, on that side) is
   *  to weather; less than −leeSin a lee (the sea at least 20° on her other bow or quarter). The ladder goes
   *  on the lee side (SOLAS V/23, IMO A.1045(27)). */
  weatherSin: 0.17, leeSin: 0.34,
  /** In this sea (the setup's), a climb with the ladder to weather throws him off it after this long (s): the
   *  exercise's model of the boat ranging and the ladder slamming against her side. */
  fallS: Object.freeze({ calm: Infinity, moderate: 14, rough: 6 }),
  /** With the pilot in the water: the engine stopped within this long (s) keeps the propeller off him. */
  stopS: 30,
  /** The boat has him out of the water after this long (s). */
  recoverS: 90,
  /** The boat calls again after this long (s) while she is not ready for it. */
  remindS: 120,
  /** Ready for the boat within this long of its call (s), or the debrief says she kept it waiting. */
  readyByS: 420,
  /** The boat runs off this long (s) once done, and is gone. */
  leaveS: 150
});

/**
 * Where the sea is for one side of her: the sine of its angle off her head, to that side. 1 abeam on that
 * side (the side to weather), −1 abeam on the other (a full lee), 0 right ahead or astern.
 */
export function seaOnSide(heading, seaFrom, side) {
  return Math.sin(angleDelta(heading, seaFrom) * RAD) * (side >= 0 ? 1 : -1);
}

/** The sea's place in words, from her head: "40° on the port bow", "right ahead". */
export function seaWords(heading, seaFrom) {
  const d = angleDelta(heading, seaFrom), a = Math.abs(d), side = d >= 0 ? 'starboard' : 'port';
  if (a <= 5) return 'right ahead';
  if (a >= 175) return 'right astern';
  if (a < 80) return `${Math.round(a)}° on the ${side} bow`;
  if (a <= 100) return `on the ${side} beam`;
  return `${Math.round(180 - a)}° on the ${side} quarter`;
}

/**
 * The drill. `own` is her ship (e, n, heading, speed m/s, rot deg/s, telegraph, spec {L, B}); `say(text)` is
 * the boat's call on the radio. `step(dt, time, env)` each tick: env { windFrom, sea } (the sea runs with the
 * wind; `sea` the setup's calm|moderate|rough).
 */
export function createPilot({ seed, drill = false, own, record = null, clock = () => 0, say = () => {} }) {
  const rng = mulberry32((seed ^ 0x9a1) >>> 0);
  const G = PILOT_GUIDE;
  const callAt = drill ? G.callS[0] + (G.callS[1] - G.callS[0]) * rng() : null;
  const side = rng() < 0.5 ? 1 : -1;
  const note = (time, text) => record?.event(time, 'note', text);
  const p = {
    drill, callAt, side,
    /** idle · coming (the boat on its way, or standing by) · alongside (the pilot climbing) · aboard (on deck,
     *  walking up) · bridge (on the bridge: done) · fell (in the water) · picked (the boat has him: done). */
    state: 'idle',
    /** The pilot boat: shown once it calls; `off` its distance off her side (m) while it lies by her. */
    boat: { e: own.e, n: own.n, heading: own.heading, speed: 0, shown: false, off: G.standM, by: false, leaving: null, gone: false },
    /** The ladder rigged on her side (once the boat calls), the pilot's climb (0..1), and him in the water. */
    ladder: false, climb: 0, man: null,
    calledAt: null, alongsideAt: null, aboardAt: null, bridgeAt: null, fellAt: null, pickedAt: null,
    /** Climbs abandoned (she sped up or swung while he was on the ladder). */
    aborts: 0,
    /** Time (s) the ladder side was to weather while he climbed (all climbs), and the worst of it. */
    weatherS: 0, worst: null,
    /** The sea's place at the climb that counted: { words, x }. */
    atClimb: null,
    /** The engine stopped for him in the water (time), or null. */
    stoppedAt: null,
    /** Her speed (kn) and rate of turn (deg/min) when the boat came alongside. */
    alongKn: null,
    lastSay: null,
    said: [],
    /** The boat comes out now (an instructor's inject, or the drill's time). */
    call(time = clock()) {
      if (p.state !== 'idle') return false;
      p.state = 'coming';
      p.calledAt = time;
      p.ladder = true;
      const b = p.boat, h = (own.heading + side * G.startDeg) * RAD;
      b.e = own.e + Math.sin(h) * G.startM;
      b.n = own.n + Math.cos(h) * G.startM;
      b.heading = norm360(own.heading + 180);
      b.speed = G.boatKn * KN;
      b.shown = true;
      speak(time, `${'PILOT BOAT'}: PILOT LADDER ON YOUR ${sideName(side).toUpperCase()} SIDE, ONE POINT FIVE METRES ABOVE THE WATER. MAKE A LEE ON YOUR ${sideName(side).toUpperCase()} SIDE, SPEED ${G.askKn} KNOTS, STEADY COURSE. COMING ALONGSIDE.`);
      return true;
    },
    step(dt, time, env = {}) {
      if (p.state === 'idle') {
        if (p.callAt !== null && time >= p.callAt) p.call(time);
        else return;
      }
      const seaFrom = env.windFrom ?? 0, sea = env.sea ?? 'moderate';
      const kn = own.speed / KN, rotMin = (own.rot ?? 0) * 60;
      const ready = kn >= G.minKn && kn <= G.maxKn && Math.abs(rotMin) <= G.rotMax;
      const b = p.boat;
      if (p.state === 'coming') {
        // Out to where it stands by off her side, then in to the ladder while she is ready for it.
        const stand = spot(G.standM);
        if (!b.by) {
          const d = Math.hypot(stand.e - b.e, stand.n - b.n);
          if (d < 25) b.by = true;
          else run(dt, stand, G.boatKn * KN);
        }
        if (b.by) {
          b.off = ready ? Math.max(G.gapM, b.off - G.closeMs * dt) : Math.min(G.standM, b.off + G.closeMs * dt);
          lie();
          if (!ready && (p.lastSay === null || time - p.lastSay >= G.remindS)) {
            const why = kn > G.maxKn ? `REDUCE TO ${G.askKn} KNOTS` : kn < G.minKn ? `KEEP STEERAGE WAY, ${G.askKn} KNOTS` : 'STEADY YOUR HEAD';
            speak(time, `PILOT BOAT: STANDING BY ON YOUR ${sideName(side).toUpperCase()} SIDE. ${why}, PLEASE.`);
          }
          if (b.off <= G.gapM) {
            p.state = 'alongside';
            p.alongsideAt ??= time;
            p.alongKn = kn;
            p.climb = 0;
            p.wet = 0;
            note(time, `Pilot boat alongside, ${sideName(side)} side, at ${kn.toFixed(1)} kn; the pilot is on the ladder.`);
          }
        }
      } else if (p.state === 'alongside') {
        lie();
        if (!ready) {
          // She sped up or swung: he steps back onto the boat, and it sheers off.
          p.state = 'coming';
          p.aborts++;
          p.climb = 0;
          const why = kn > G.maxKn ? 'too fast' : kn < G.minKn ? 'no steerage way' : 'swinging';
          note(time, `The pilot stepped back onto the boat: she was ${why}.`);
          speak(time, `PILOT BOAT: YOU ARE ${why.toUpperCase()}. WE ARE OFF YOUR SIDE. ${G.askKn} KNOTS AND STEADY, PLEASE.`);
        } else {
          const x = seaOnSide(own.heading, seaFrom, side);
          p.atClimb = { words: seaWords(own.heading, seaFrom), x };
          if (x > G.weatherSin) {
            p.weatherS += dt;
            p.wet += dt;
            if (!p.worst || x > p.worst.x) p.worst = { x, words: p.atClimb.words, t: time };
          }
          p.climb = Math.min(1, p.climb + dt / G.climbS);
          if (p.wet >= (G.fallS[sea] ?? G.fallS.moderate)) fall(time);
          else if (p.climb >= 1) {
            p.state = 'aboard';
            p.aboardAt = time;
            note(time, `Pilot aboard (${p.atClimb.words}).`);
            leave(time);
          }
        }
      } else if (p.state === 'aboard') {
        if (time - p.aboardAt >= G.bridgeS) {
          p.state = 'bridge';
          p.bridgeAt = time;
          note(time, 'Pilot on the bridge.');
        }
      } else if (p.state === 'fell') {
        if (p.stoppedAt === null && (own.telegraph ?? 0) === 0 && time - p.fellAt <= G.stopS) {
          p.stoppedAt = time;
          note(time, `Engine stopped for the pilot in the water (${Math.round(time - p.fellAt)} s after he fell).`);
        }
        // The boat makes for him and has him out.
        if (!b.leaving) run(dt, p.man, 4 * KN);
        if (time - p.fellAt >= G.recoverS) {
          p.state = 'picked';
          p.pickedAt = time;
          p.man = null;
          note(time, 'The pilot boat has the pilot out of the water; it takes him ashore.');
          speak(time, 'PILOT BOAT: WE HAVE THE PILOT. HE IS HURT; WE ARE TAKING HIM IN. NO PILOT FOR YOU THIS TIME.');
          leave(time);
        }
      }
      if (b.leaving !== null) {
        if (time - b.leaving >= G.leaveS) { b.gone = true; b.shown = false; }
        else run(dt, null, G.boatKn * KN);
      }
    }
  };

  /** A point off her side at the ladder, `off` m out from her side to the boat's centreline. */
  function spot(off) {
    const h = own.heading * RAD, along = G.ladderAlong * own.spec.L, out = side * (own.spec.B / 2 + off + G.boatB / 2);
    return { e: own.e + Math.sin(h) * along + Math.cos(h) * out, n: own.n + Math.cos(h) * along - Math.sin(h) * out };
  }
  /** The boat lying by her side, `boat.off` out: her heading and her speed. */
  function lie() {
    const b = p.boat, at = spot(b.off);
    b.e = at.e; b.n = at.n; b.heading = own.heading; b.speed = own.speed;
  }
  /** The boat running towards `to` (or on its heading), turning at most 12°/s. */
  function run(dt, to, v) {
    const b = p.boat;
    if (to) {
      const want = norm360(Math.atan2(to.e - b.e, to.n - b.n) / RAD);
      const d = Math.hypot(to.e - b.e, to.n - b.n);
      const turn = Math.max(-12 * dt, Math.min(12 * dt, angleDelta(b.heading, want)));
      b.heading = norm360(b.heading + turn);
      v = Math.min(v, Math.max(own.speed, d / 4));
    }
    b.speed = v;
    b.e += Math.sin(b.heading * RAD) * v * dt;
    b.n += Math.cos(b.heading * RAD) * v * dt;
  }
  function leave(time) {
    const b = p.boat;
    b.leaving = time;
    b.by = false;
    b.heading = norm360(own.heading + side * 60);
  }
  function fall(time) {
    p.state = 'fell';
    p.fellAt = time;
    p.climb = 0;
    const b = p.boat, at = spot(0);
    p.man = { e: (at.e + b.e) / 2, n: (at.n + b.n) / 2 };
    b.off = G.standM / 3;
    lie();
    b.speed = 0;
    note(time, `The pilot fell from the ladder, ${sideName(side)} side: the sea was on the ladder side (${p.atClimb.words}).`);
    speak(time, `PILOT BOAT: MAN IN THE WATER! THE PILOT IS IN THE WATER ON YOUR ${sideName(side).toUpperCase()} SIDE. STOP YOUR ENGINE!`);
  }
  function speak(time, text) {
    p.lastSay = time;
    p.said.push({ t: time, text });
    say(text);
  }
  return p;
}

const mmss = (s) => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`;

/** The debrief's rows for the drill (none when it was not on, or the boat has not called yet). */
export function pilotRows(p, { over = false } = {}) {
  if (!p || p.state === 'idle') return [];
  const G = PILOT_GUIDE, rows = [];
  const done = p.state === 'bridge' || p.state === 'aboard';
  const lost = p.state === 'fell' || p.state === 'picked';
  const waited = p.alongsideAt !== null ? p.alongsideAt - p.calledAt : null;
  rows.push({
    id: 'pilot-ready', label: `Ready for the pilot boat (asked ${G.askKn} kn; guide ${G.minKn}–${G.maxKn} kn through the water, turning under ${G.rotMax}°/min)`,
    pass: p.alongsideAt === null ? (over ? false : null) : waited <= G.readyByS && p.aborts === 0,
    value: p.alongsideAt === null ? (over ? 'The boat never came alongside' : 'The boat is standing by')
      : `Alongside ${mmss(waited)} after its call, at ${p.alongKn.toFixed(1)} kn${p.aborts ? `; the pilot stepped back ${p.aborts === 1 ? 'once' : `${p.aborts} times`} (she sped up or swung)` : ''}`,
    at: p.alongsideAt ?? p.calledAt
  });
  const climbed = p.atClimb !== null;
  rows.push({
    id: 'pilot-lee', label: 'A lee for the pilot ladder (the sea on her other side)',
    pass: !climbed ? (over ? false : null) : p.weatherS === 0,
    value: !climbed ? 'No climb'
      : p.weatherS > 0 ? `The ladder side to weather for ${Math.round(p.weatherS)} s (sea ${p.worst.words})`
        : p.atClimb.x <= -G.leeSin ? `A lee on the ${sideName(p.side)} side (sea ${p.atClimb.words})` : `Little lee, but not to weather (sea ${p.atClimb.words})`,
    at: p.worst?.t ?? p.alongsideAt
  });
  rows.push({
    id: 'pilot-aboard', label: 'Pilot embarked safely',
    pass: done ? true : lost ? false : over ? false : null,
    value: done ? (p.state === 'bridge' ? 'On the bridge' : 'Aboard, on his way up') : lost ? 'He fell from the ladder into the water: the boat took him ashore' : over ? 'Not embarked' : 'Not yet',
    at: p.bridgeAt ?? p.aboardAt ?? p.fellAt
  });
  if (p.fellAt !== null) {
    rows.push({
      id: 'pilot-stop', label: `Engine stopped for the pilot in the water (guide: within ${G.stopS} s)`,
      pass: p.stoppedAt !== null,
      value: p.stoppedAt !== null ? `In ${Math.round(p.stoppedAt - p.fellAt)} s` : 'Not in time',
      at: p.stoppedAt ?? p.fellAt
    });
  }
  return rows;
}
