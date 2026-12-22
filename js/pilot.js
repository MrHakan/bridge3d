/* ==========================================================================
   Pilot boarding: the pilot boat comes out to her and asks for the ladder on
   one side, a lee on it and a steady speed; it lies alongside while the pilot
   climbs. A ladder to the weather in a sea throws him off it: he falls between
   the boat and her side, and the engine must be stopped for him. DOM-free;
   the session steps it (js/sim.js).

   · PILOT_DRILLS   – the setup's choice
   · PILOT_GUIDE    – the figures used, with their source
   · seaOnSide()    – where the sea is for a side of her (−1 a full lee … 1 full on it)
   · freeboardM() / ladderArrangement() – her freeboard and what the climb asks for
   · createPilot()  – the drill, stepped on simulation time
   · pilotRows()    – the debrief's rows

   The boat finds its own way (js/pilot-path.js): it runs for where it meets
   her (a lead point from her course and speed), round land and shallows,
   and changes side round her stern, never across her bow.
   ========================================================================== */

import { mulberry32 } from './colreg/sim-core.js';
import { interceptPoint, planPath, clearLine } from './pilot-path.js';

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
  fallS: Object.freeze({ calm: Infinity, moderate: 14, rough: 6, 'very-rough': 6, high: 6 }),
  /** With the pilot in the water: the engine stopped within this long (s) keeps the propeller off him. */
  stopS: 30,
  /** The boat has him out of the water after this long (s). */
  recoverS: 90,
  /** The boat calls again after this long (s) while she is not ready for it. */
  remindS: 120,
  /** Ready for the boat within this long of its call (s), or the debrief says she kept it waiting. */
  readyByS: 420,
  /** The boat runs off this long (s) once done, and is gone; it is still clearing her side for the first `sheerS`. */
  leaveS: 150, sheerS: 20,
  /** Its path: planned again this often (s) or when where it runs for moves this far (m); a waypoint is
   *  passed this near (m). */
  replanS: 12, replanM: 200, wpM: 40,
  /** To change side it goes round her stern, this far (m) clear astern of her and off her side; within this
   *  distance of her (m), never across her bow. */
  sternM: 150, sternOffM: 60, bowRuleM: 1852,
  /** The pilot made late by the instructor: the boat holds off (or calls) this much later (s). */
  lateS: 300,
  /** The heights above the water the pilot station asks the ladder's foot at (m: the boat's deck), and how
   *  far off it may be rigged (m). */
  askHeightM: Object.freeze([1.5, 2, 2.5, 3]), heightTolM: 0.5,
  /** A pilot ladder alone for a climb of 1.5 m up to 9 m; over 9 m a combination arrangement (an
   *  accommodation ladder and the pilot ladder; SOLAS V/23.3.3.2, MSC.576(110)). */
  ladderMinM: 1.5, ladderMaxM: 9,
  /** The heights the bridge can rig it at (m above the water). */
  rigHeightsM: Object.freeze([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5])
});

/** The pilot ladder alone, or a combination arrangement (an accommodation ladder and the pilot ladder). */
export const LADDER_ARRANGEMENTS = Object.freeze({ pilot: 'Pilot ladder', combination: 'Combination arrangement' });

/** Her freeboard (m) at the ladder: her depth less her draught (the loading condition's). */
export const freeboardM = (spec) => (spec.D ?? spec.L * 0.09) - (spec.T ?? spec.L * 0.055);

/** What the climb from `heightM` above the water to her deck asks for: `pilot` or `combination`. */
export const ladderArrangement = (spec, heightM) => (freeboardM(spec) - heightM > PILOT_GUIDE.ladderMaxM ? 'combination' : 'pilot');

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
export function createPilot({ seed, drill = false, own, record = null, clock = () => 0, say = () => {}, water = null, crew = true }) {
  const rng = mulberry32((seed ^ 0x9a1) >>> 0);
  const G = PILOT_GUIDE;
  const callAt = drill ? G.callS[0] + (G.callS[1] - G.callS[0]) * rng() : null;
  let side = rng() < 0.5 ? 1 : -1;
  const askH = G.askHeightM[Math.floor(rng() * G.askHeightM.length)];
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
    /**
     * Who rigs the ladder: the crew, as asked, when the boat calls (`crew`), or the bridge (`rigLadder`).
     * `ask` what the boat asked for {side, heightM, arrangement}; `rig` what is rigged, or null; `rigFaults`
     * what the boat found wrong with it, once each {t, why}.
     */
    crew, ask: null, rig: null, rigFaults: [], climbM: null, askAt: null,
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
    /** The boat's planned way (waypoints, the last where it runs for), or null on a straight leg. */
    path: null, pathAt: -Infinity, pathTo: null,
    /** Until this run time (s) the boat holds off (the instructor made the pilot late), or null. */
    lateUntil: null,
    /** The boat comes out now (an instructor's inject, or the drill's time); again after a recall. */
    call(time = clock()) {
      if (p.state === 'recalled' && !p.boat.gone) return false;
      if (p.state !== 'idle' && p.state !== 'recalled') return false;
      if (p.state === 'recalled') {
        Object.assign(p.boat, { by: false, leaving: null, gone: false, off: G.standM });
        p.path = null; p.pathTo = null; p.climb = 0;
      }
      p.state = 'coming';
      p.calledAt = time;
      p.ask = { side, heightM: askH, arrangement: ladderArrangement(own.spec, askH) };
      if (crew) { p.rig = { ...p.ask, t: time }; p.ladder = true; p.climbM = freeboardM(own.spec) - askH; }
      const b = p.boat, h = (own.heading + side * G.startDeg) * RAD;
      b.e = own.e + Math.sin(h) * G.startM;
      b.n = own.n + Math.cos(h) * G.startM;
      b.heading = norm360(own.heading + 180);
      b.speed = G.boatKn * KN;
      b.shown = true;
      const arr = p.ask.arrangement === 'combination' ? 'COMBINATION ARRANGEMENT' : 'PILOT LADDER';
      speak(time, `PILOT BOAT: ${arr} ON YOUR ${sideName(side).toUpperCase()} SIDE, ${metres(askH)} ABOVE THE WATER. MAKE A LEE ON YOUR ${sideName(side).toUpperCase()} SIDE, SPEED ${G.askKn} KNOTS, STEADY COURSE. COMING ALONGSIDE.`);
      return true;
    },
    /**
     * The bridge rigs the ladder (or takes it in: null): {side, heightM, arrangement}. On her other side than
     * asked, the boat comes round her stern to it. {ok, why?}.
     */
    rigLadder(r, time = clock()) {
      if (r === null) {
        if (!p.rig) return { ok: false, why: 'No ladder is rigged.' };
        p.rig = null; p.ladder = false;
        note(time, 'Pilot ladder taken in.');
        return { ok: true };
      }
      const s = r.side >= 0 ? 1 : -1, h = Number(r.heightM);
      if (!G.rigHeightsM.includes(h)) return { ok: false, why: 'Choose a height for its foot.' };
      if (!LADDER_ARRANGEMENTS[r.arrangement]) return { ok: false, why: 'Choose a pilot ladder or a combination arrangement.' };
      p.rig = { side: s, heightM: h, arrangement: r.arrangement, t: time };
      p.ladder = true;
      p.climbM = freeboardM(own.spec) - h;
      note(time, `Pilot ladder rigged: ${sideName(s)} side, ${h} m above the water, ${LADDER_ARRANGEMENTS[r.arrangement].toLowerCase()} (a climb of ${(freeboardM(own.spec) - h).toFixed(1)} m).`);
      if (s !== side && p.state !== 'idle') p.setSide(s, time);
      else if (s !== side) side = p.side = s;
      return { ok: true };
    },
    /**
     * The instructor's orders to the boat: `recall` (it sheers off and goes; it may be sent again once gone),
     * `late` (it holds off, or calls, G.lateS later). True when it took the order.
     */
    order(what, time = clock()) {
      if (what === 'recall') {
        if (p.state !== 'coming' && p.state !== 'alongside') return false;
        p.state = 'recalled';
        p.climb = 0;
        p.lateUntil = null;
        note(time, 'The pilot boat was recalled by the pilot station.');
        speak(time, 'PILOT BOAT: WE ARE RECALLED BY THE PILOT STATION. NO PILOT FOR YOU NOW; WE WILL CALL AGAIN.');
        leave(time);
        return true;
      }
      if (what === 'late') {
        if (p.state === 'idle' && p.callAt !== null) { p.callAt = Math.max(p.callAt, time) + G.lateS; return true; }
        if (p.state !== 'coming' && p.state !== 'alongside') return false;
        p.lateUntil = time + G.lateS;
        if (p.state === 'alongside') { p.state = 'coming'; p.climb = 0; }
        note(time, `The pilot is late: the boat holds off for ${G.lateS / 60} min.`);
        speak(time, `PILOT BOAT: THE PILOT IS DELAYED ABOUT ${G.lateS / 60} MINUTES. KEEP YOUR SPEED AND COURSE, WE WILL CALL YOU.`);
        return true;
      }
      return false;
    },
    /** What is wrong with the ladder for the boat, in its words, or null. */
    rigFault() {
      const r = p.rig, a = p.ask;
      if (!a) return null;
      if (!r) return `NO LADDER. ${a.arrangement === 'combination' ? 'COMBINATION ARRANGEMENT' : 'PILOT LADDER'} ON YOUR ${sideName(side).toUpperCase()} SIDE, ${metres(a.heightM)} ABOVE THE WATER`;
      if (r.side !== side) return `THE LADDER IS ON YOUR ${sideName(r.side).toUpperCase()} SIDE: WE ARE ON YOUR ${sideName(side).toUpperCase()} SIDE`;
      const climb = freeboardM(own.spec) - r.heightM;
      if (climb > G.ladderMaxM && r.arrangement !== 'combination') return `YOUR FREEBOARD IS ${Math.round(freeboardM(own.spec))} METRES: A CLIMB OVER 9 METRES. RIG A COMBINATION ARRANGEMENT`;
      if (r.heightM > a.heightM + G.heightTolM) return `YOUR LADDER IS TOO HIGH. LOWER IT TO ${metres(a.heightM)} ABOVE THE WATER`;
      if (r.heightM < a.heightM - G.heightTolM) return `YOUR LADDER IS TOO LOW, IT WILL FOUL OUR DECK. RAISE IT TO ${metres(a.heightM)} ABOVE THE WATER`;
      return null;
    },
    /**
     * The ladder to her other side (the instructor's change, or the station's): a climb under way is
     * stopped, and the boat goes round her stern to it.
     */
    setSide(to, time = clock()) {
      to = to >= 0 ? 1 : -1;
      if (to === side || p.state === 'idle' || p.state === 'aboard' || p.state === 'bridge' || p.state === 'fell' || p.state === 'picked') return false;
      side = p.side = to;
      // It asks for the ladder there now; the crew (when they rig it) move it across.
      if (p.ask) p.ask = { ...p.ask, side };
      p.askAt = time;
      if (crew && p.rig) p.rig = { ...p.rig, side, t: time };
      if (p.state === 'alongside') { p.state = 'coming'; p.climb = 0; }
      const b = p.boat;
      b.by = false;
      b.off = G.standM;
      p.path = null;
      note(time, `The pilot ladder moved to her ${sideName(side)} side.`);
      speak(time, `PILOT BOAT: PILOT LADDER ON YOUR ${sideName(side).toUpperCase()} SIDE NOW. WE ARE COMING ROUND YOUR STERN.`);
      return true;
    },
    step(dt, time, env = {}) {
      if (p.state === 'idle') {
        if (p.callAt !== null && time >= p.callAt) p.call(time);
        else return;
      }
      const seaFrom = env.windFrom ?? 0, sea = env.sea ?? 'moderate';
      const kn = own.speed / KN, rotMin = (own.rot ?? 0) * 60;
      const steady = kn >= G.minKn && kn <= G.maxKn && Math.abs(rotMin) <= G.rotMax;
      // Made late: it stands by off her side until then, and says when it closes.
      const late = p.lateUntil !== null && time < p.lateUntil;
      if (p.lateUntil !== null && !late) {
        p.lateUntil = null;
        speak(time, `PILOT BOAT: THE PILOT IS READY. COMING ALONGSIDE YOUR ${sideName(side).toUpperCase()} SIDE.`);
      }
      // The boat closes in to a ladder it can use, the side it is on, at the height it asked.
      const fault = p.boat.by || p.state === 'alongside' ? p.rigFault() : null;
      const ready = steady && !fault && !late;
      const b = p.boat;
      if (p.state === 'coming') {
        // Out to where it stands by off her side, then in to the ladder while she is ready for it.
        const stand = spot(G.standM);
        if (!b.by) {
          const d = Math.hypot(stand.e - b.e, stand.n - b.n);
          if (d < 25) { b.by = true; p.path = null; }
          else head(dt, approach(stand), G.boatKn * KN, time);
        }
        if (b.by) {
          b.off = ready ? Math.max(G.gapM, b.off - G.closeMs * dt) : Math.min(G.standM, b.off + G.closeMs * dt);
          lie();
          if (fault && !p.rigFaults.some((f) => f.why === fault)) {
            p.rigFaults.push({ t: time, why: fault, excused: excused() });
            note(time, `The pilot boat cannot use the ladder. ${plainWords(fault)}.`);
            speak(time, `PILOT BOAT: ${fault}, PLEASE.`);
          } else if (!ready && !late && (p.lastSay === null || time - p.lastSay >= G.remindS)) {
            const why = fault ?? (kn > G.maxKn ? `REDUCE TO ${G.askKn} KNOTS` : kn < G.minKn ? `KEEP STEERAGE WAY, ${G.askKn} KNOTS` : 'STEADY YOUR HEAD');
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
        if (fault) {
          // The ladder taken in or changed under him: he steps back onto the boat.
          p.state = 'coming';
          p.climb = 0;
          if (!p.rigFaults.some((f) => f.why === fault)) p.rigFaults.push({ t: time, why: fault, excused: excused() });
          note(time, `The pilot stepped back onto the boat. ${plainWords(fault)}.`);
          speak(time, `PILOT BOAT: ${fault}. WE ARE OFF YOUR SIDE.`);
        } else if (!ready) {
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
        else {
          // Off and away, turning from land or shallows ahead of it.
          if (water && !clearLine(b, ahead(b.heading, 250), water)) {
            for (const d of [30, -30, 60, -60, 90, -90, 135, -135, 180]) {
              if (clearLine(b, ahead(b.heading + d, 250), water)) { b.heading = norm360(b.heading + Math.sign(d) * Math.min(Math.abs(d), 12 * dt)); break; }
            }
          }
          run(dt, null, G.boatKn * KN);
        }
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
  /** A point `m` metres from the boat on bearing `brg`. */
  function ahead(brg, m) {
    const b = p.boat;
    return { e: b.e + Math.sin(brg * RAD) * m, n: b.n + Math.cos(brg * RAD) * m };
  }
  /**
   * Where the boat runs for, on its way to `stand` (off her ladder side): where it meets that point as she
   * moves on; or, from her other side within a mile of her, down that side and round her stern first.
   */
  function approach(stand) {
    const b = p.boat, h = own.heading * RAD, sh = Math.sin(h), ch = Math.cos(h);
    const re = b.e - own.e, rn = b.n - own.n;
    const along = re * sh + rn * ch, lat = re * ch - rn * sh, L = own.spec.L;
    if (Math.sign(lat) !== side && Math.hypot(re, rn) < G.bowRuleM) {
      // Down her side to clear astern of her, then across her wake there to the ladder side.
      const back = -(L / 2 + G.sternM), clear = along < -(L / 2 + G.sternM * 0.8);
      const out = (clear ? side : Math.sign(lat || -side)) * (own.spec.B / 2 + G.sternOffM);
      // (Turning short, it turns away from her: `away` her side it is on.)
      return { e: own.e + sh * back + ch * out, n: own.n + ch * back - sh * out, away: clear ? 0 : Math.sign(lat || -side) };
    }
    return interceptPoint(b, stand, sh * own.speed, ch * own.speed, G.boatKn * KN);
  }
  /**
   * The boat on its way to `to` through the water it may use: on a straight leg while that is clear, else
   * along a path round land and shallows (planned again as `to` moves).
   */
  function head(dt, to, v, time) {
    if (!water) return run(dt, to, v);
    const b = p.boat;
    if (p.pathTo === null || time - p.pathAt >= G.replanS || Math.hypot(to.e - p.pathTo.e, to.n - p.pathTo.n) > G.replanM) {
      p.path = clearLine(b, to, water) ? null : planPath(b, to, water);
      p.pathAt = time;
      p.pathTo = { e: to.e, n: to.n };
    }
    const path = p.path;
    while (path && path.length > 1 && Math.hypot(path[0].e - b.e, path[0].n - b.n) < G.wpM) path.shift();
    if (path && path.length > 1) run(dt, path[0], v, false);
    else run(dt, to, v);
  }
  /** The turn (deg, signed) from the boat's head to `want`; a long turn (over 90°) made away from her side `away`. */
  function turnTo(want, away) {
    const b = p.boat, d = angleDelta(b.heading, want);
    if (!away || Math.abs(d) <= 90) return d;
    // Right (+) takes the boat to her own starboard: away from her when that is outboard of her.
    const out = away * Math.sign(Math.cos((b.heading - own.heading) * RAD)) || away;
    return Math.sign(d) === out ? d : out * (360 - Math.abs(d));
  }
  /** The boat running towards `to` (or on its heading), turning at most 12°/s; easing in near `to` when `ease`. */
  function run(dt, to, v, ease = true) {
    const b = p.boat;
    if (to) {
      const want = norm360(Math.atan2(to.e - b.e, to.n - b.n) / RAD);
      const d = Math.hypot(to.e - b.e, to.n - b.n);
      const turn = Math.max(-12 * dt, Math.min(12 * dt, turnTo(want, to.away ?? 0)));
      b.heading = norm360(b.heading + turn);
      if (ease) v = Math.min(v, Math.max(own.speed, d / 4));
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
  /** A fault the bridge did not make: the ladder rigged as asked before the boat asked for her other side. */
  function excused() { return !!p.rig && p.askAt !== null && p.rig.t < p.askAt; }
  function speak(time, text) {
    p.lastSay = time;
    p.said.push({ t: time, text });
    say(text);
  }
  return p;
}

const mmss = (s) => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`;
/** The boat's words as a sentence or two: "YOUR LADDER IS TOO HIGH. LOWER IT" → "Your ladder is too high. Lower it". */
export const plainWords = (text) => text.toLowerCase().replace(/(^|[.:!?]\s+)([a-z])/g, (m, a, c) => a + c.toUpperCase());
/** Metres as the boat says them: "1.5 METRES", "2 METRES". */
function metres(m) { return `${m} METRE${m === 1 ? '' : 'S'}`; }

/** The debrief's rows for the drill (none when it was not on, or the boat has not called yet). */
export function pilotRows(p, { over = false } = {}) {
  // (Recalled by the instructor: the pilot station's doing, not hers.)
  if (!p || p.state === 'idle' || p.state === 'recalled') return [];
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
  // The ladder, when the bridge rigs it: as asked, at the first go.
  if (!p.crew && p.ask) {
    const a = p.ask, r = p.rig, f = p.rigFaults.find((x) => !x.excused);
    rows.push({
      id: 'pilot-ladder',
      label: `Pilot ladder rigged as asked: the side, its foot ${G.heightTolM} m of the height asked, a combination arrangement for a climb over ${G.ladderMaxM} m (SOLAS V/23, MSC.576(110))`,
      pass: f ? false : p.alongsideAt !== null ? true : over ? false : null,
      value: f ? `The boat found: ${plainWords(f.why)}`
        : r ? `${sideName(r.side).replace(/^./, (c) => c.toUpperCase())} side, ${r.heightM} m above the water, ${LADDER_ARRANGEMENTS[r.arrangement].toLowerCase()}${p.climbM != null ? ` (a climb of ${p.climbM.toFixed(1)} m)` : ''}`
          : over ? 'Not rigged' : `Asked: ${sideName(a.side)} side, ${a.heightM} m above the water`,
      at: f?.t ?? r?.t ?? p.calledAt
    });
  }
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
