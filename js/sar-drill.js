/* ==========================================================================
   The search and rescue drill (#121 step 4): a survival craft or a person in
   the water somewhere ahead, an MRCC's alert with its last known position,
   the search, the detection and the recovery. DOM-free; the session steps it
   (js/sim.js), solo only.

   · SAR_DRILLS / SAR_SCENARIOS – the three scenarios
   · createSarDrill()           – the drill, stepped on simulation time
   · detectionRate()            – the inverse cube law: a sensor's chance per second
   · lateralRange()             – the chance of a detection on a straight pass
   · sarRows()                  – the debrief's rows
   · SAR_DRILL_GUIDE            – the figures used: the exercise's guide

   What it is a search for drifts from the incident with the area's current and
   its own leeway (js/sar.js, IAMSAR's figures). The alert gives the position
   the casualty reported, a fix error off where it was, and when. Each sensor
   finds it at random by Koopman's inverse cube law, scaled to that sensor's
   sweep width (IAMSAR's track spacing by day, the light's luminous range by
   night, a SART's response within its range), so on average a pass at track
   spacing S sweeps every lane once.
   ========================================================================== */

import { mulberry32 } from './colreg/sim-core.js';
import { SEARCH_OBJECTS, leewayKn, leewayDirections, trackSpacing, searchArea, driftDatum, probableError } from './sar.js';
import { intensityOf, luminousRange } from './chart/lights.js';
import { MOB_GUIDE, davitAt, runBoat, homeward, hookOn, coast, keepPose } from './mob.js';

const NM = 1852;
const KN = NM / 3600;
const RAD = Math.PI / 180;
const norm360 = (a) => ((a % 360) + 360) % 360;
const minSec = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The scenarios offered at the set-up: off, or one of three. */
export const SAR_DRILLS = Object.freeze({
  off: 'Off',
  raft: 'Life raft with a SART, by day',
  piw: 'Person in the water, at night',
  boat: 'Disabled boat in fog'
});

/**
 * Each scenario: the search object (js/sar.js), the flotsam kind the sea shows (js/flotsam.js), how many
 * are aboard, the daylight and visibility it sets, the light shown by night (cd) and what calls for her.
 */
export const SAR_SCENARIOS = Object.freeze({
  raft: { object: 'raft-ballast', kind: 'sart', rangeNm: [6.5, 8], persons: 4, what: 'a liferaft, 4 persons, SART switched on', daylight: 'day', visibility: null, lightCd: 4.3, label: 'the liferaft' },
  piw: { object: 'piw-lifejacket', kind: 'piw', persons: 1, what: 'a person in the water, lifejacket and its light', daylight: 'night', visibility: 'clear', lightCd: 0.75, label: 'the person in the water' },
  boat: { object: 'cruiser', kind: 'boat', persons: 3, what: 'a disabled motor cruiser, 9 m, 3 persons', daylight: 'day', visibility: 'fog', lightCd: 0, label: 'the disabled boat' }
});

export const SAR_DRILL_GUIDE = Object.freeze({
  /** The alert reaches her this long into the run (s). */
  alertS: 20,
  /** And the incident was this long before the alert (s): seeded between. */
  ageS: [1800, 3600],
  /** Where it is when the run starts: this far from her (NM), this far either side of her heading (°). A
   *  SART's scenario puts it further (SAR_SCENARIOS `rangeNm`): its dots show 10 to 15 min on at 12 kn. */
  rangeNm: [3, 5], offBowDeg: 40,
  /** Clear water round it at the start (NM): no land within this of it. */
  roomNm: 0.6,
  /** The reported position is off where it was by up to this (NM): a GNSS fix or the caller's own estimate. */
  fixNm: 0.3,
  /** The object's leeway is the table's within this fraction either way, and to one side of downwind
   *  within its divergence angle. */
  leewayScatter: 0.2,
  /** The inverse cube law's speed (kn) when she is going slower: a lookout still sweeps round. */
  minSweepKn: 3,
  /** Nothing nearer than this (m) in the law: it would be infinite at zero. */
  minRangeM: 5,
  /** A radar SART is seen within this (NM), her antenna about 15 m up (IMO A.802(19): 5 NM). */
  sartNm: 5,
  /** A small craft's echo on the radar: its sweep width (NM), in moderate sea clutter. */
  radarBoatNm: 2,
  /** Recovered: within this (m) of her hull, she making no more than this (kn), for this long (s). */
  alongsideM: 30, alongsideKn: 1.5, recoverS: 60,
  /** The rescue boat goes for it once it is sighted within this (NM): at the boat's 6 kn, 10 min each way at
   *  the most. The rest of the boat's figures are the man overboard drill's (js/mob.js MOB_GUIDE). */
  boatNm: 1,
  /** Getting each person across into the boat takes this long (s): the exercise's figure. */
  personS: 25,
  /** The recovery should be within this time of the alert (s): the exercise's guide. */
  recoverGuideS: 5400,
  /** Not found and recovered after this long of the alert (s), the search is called off. */
  giveUpS: 4 * 3600,
  /** The coverage grid: cell (NM), and its span round the probable area (NM each side). */
  cellNm: 0.1, marginNm: 0.5,
  /** The coverage is worked this often (s). */
  coverEveryS: 1
});

/** A light's nominal range (NM) from its intensity (cd): IALA's, by bisection of intensityOf. */
export function nominalRange(cd) {
  if (!(cd > 0)) return 0;
  let lo = 0, hi = 0.25;
  while (intensityOf(hi) < cd && hi < 200) hi *= 2;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (intensityOf(mid) < cd) lo = mid; else hi = mid; }
  return lo;
}

/**
 * A sensor's sweep width W (NM) for a scenario's object: the eye by day takes IAMSAR's merchant track
 * spacing (S_u × f_w: coverage one), by night the object's light at its luminous range; the radar the
 * SART's range or a small craft's echo. Zero for none.
 */
export function sweepWidth(sensor, sc, { day = true, visNm = 10, windKn = 0, seaM = 0, guide = SAR_DRILL_GUIDE } = {}) {
  if (sensor === 'eye') {
    if (day) return trackSpacing(sc.object, { visNm, windKn, seaM }).S;
    return sc.lightCd > 0 ? luminousRange(nominalRange(sc.lightCd), visNm) : 0;
  }
  if (sensor === 'radar') return sc.kind === 'sart' ? 2 * guide.sartNm : sc.kind === 'boat' ? guide.radarBoatNm : 0;
  return 0;
}

/**
 * Koopman's inverse cube law: the detection rate (1/s) of a sensor at range r (m), she sweeping at v (m/s)
 * with sweep width W (m). On a straight pass at lateral range x it gives p(x) = 1 − exp(−W²/(4π x²)), whose
 * integral over x is W.
 */
export const detectionRate = (rM, vMs, wM, minM = SAR_DRILL_GUIDE.minRangeM) => (wM > 0 ? (vMs * wM * wM) / (8 * Math.PI * Math.max(minM, rM) ** 3) : 0);

/** The chance of a detection on a straight pass at lateral range x (m), sweep width W (m). */
export const lateralRange = (xM, wM) => (wM > 0 ? 1 - Math.exp(-(wM * wM) / (4 * Math.PI * Math.max(1e-9, xM * xM))) : 0);

/**
 * The drill. `own` her ship (read each step), `water(e, n)` whether a point is sea, `current(e, n)` the
 * area's current [ve, vn] (m/s) or null, `env()` → { windKn, windFrom, visNm, seaM, day }.
 * Positions are the session's; the module keeps its own copy of the object and moves it.
 */
export function createSarDrill({ seed = 1, scenario = 'off', own, water = () => true, current = null, env = () => ({}), guide = SAR_DRILL_GUIDE }) {
  const sc = SAR_SCENARIOS[scenario] ?? null;
  const drill = {
    scenario: sc ? scenario : 'off', sc, state: sc ? 'waiting' : 'off',
    /** The object in the sea (a flotsam row: id, kind, e, n) and its drift. */
    object: null, drift: null,
    /** The MRCC's alert: when (run time), and the last known position it gives { e, n, t }. */
    alert: null,
    /** First detection by each sensor { t, e, n, rangeNm }; the first of them. */
    detected: {}, firstDetection: null,
    /** Alongside: since when (s), and the time recovered. */
    alongsideSince: null, recoveredAt: null, lostAt: null,
    /** Her rescue boat {e, n, heading, speed, side, at, launchAt, aboard (persons in it), state}: the states are
     *  the man overboard drill's (js/mob.js createMob). `falls`: held on them, she making this (kn), or null. */
    boat: { e: own?.e ?? 0, n: own?.n ?? 0, heading: own?.heading ?? 0, speed: 0, side: 1, at: 0, launchAt: null, aboard: 0, state: 'stowed' },
    falls: null,
    /** The coverage grid: its origin (south-west corner), size, and each cell's accumulated hazard. */
    grid: null,
    /** What to show the bridge once: the alert, a detection. */
    news: []
  };
  if (!sc) return Object.assign(drill, { step: () => null, flotsam: () => [], coverage: () => null, launchBlocked: () => 'No search is under way', launch: () => 'No search is under way', boatStatus: () => '' });

  const rng = mulberry32((seed ^ 0x5a12) >>> 0);
  const between = ([a, b]) => a + rng() * (b - a);
  // The thresholds each sensor's accumulated hazard must reach: exponential, one draw each.
  const need = { eye: -Math.log(1 - rng()), radar: -Math.log(1 - rng()) };
  const hazard = { eye: 0, radar: 0 };
  // The object's own leeway: within the scatter of the table's, to one side of downwind.
  const side = rng() < 0.5 ? -1 : 1, divShare = 0.4 + 0.6 * rng(), lwShare = 1 + guide.leewayScatter * (2 * rng() - 1);
  const ageS = between(guide.ageS);
  const fix = { r: guide.fixNm * Math.sqrt(rng()) * NM, a: rng() * 360 };
  const placeAt = { r: between(sc.rangeNm ?? guide.rangeNm), off: (2 * rng() - 1) * guide.offBowDeg };

  /** Its velocity over the ground at (e, n): the current and its leeway. */
  const velocity = (e, n) => {
    const w = env();
    const lw = leewayKn(sc.object, w.windKn ?? 0) * lwShare * KN;
    const dirs = leewayDirections(sc.object, w.windFrom ?? 0);
    const dir = norm360(dirs.down + side * divShare * (norm360(dirs.right - dirs.down)));
    const [ce, cn] = current ? current(e, n) : [0, 0];
    return [ce + Math.sin(dir * RAD) * lw, cn + Math.cos(dir * RAD) * lw];
  };
  const clear = (e, n) => {
    if (!water(e, n)) return false;
    for (let k = 0; k < 8; k++) {
      const a = k * 45 * RAD;
      if (!water(e + Math.sin(a) * guide.roomNm * NM, n + Math.cos(a) * guide.roomNm * NM)) return false;
    }
    return true;
  };

  /** Where it is when the run starts: ahead of her in clear water, the nearest such spot to the drawn one. */
  function place() {
    for (const dr of [0, -0.5, 0.5, -1, 1, -1.5]) {
      for (const da of [0, 15, -15, 30, -30, 50, -50, 75, -75, 110, -110, 150, -150, 180]) {
        const r = Math.max(1, placeAt.r + dr) * NM, b = norm360(own.heading + placeAt.off + da) * RAD;
        const p = { e: own.e + Math.sin(b) * r, n: own.n + Math.cos(b) * r };
        if (clear(p.e, p.n)) return p;
      }
    }
    return null;
  }

  function start() {
    const p = place();
    if (!p) { drill.state = 'off'; drill.news.push({ level: 'info', text: 'SAR drill: no clear water near her for it here.' }); return; }
    drill.object = { id: 900001, kind: sc.kind, e: p.e, n: p.n, t: 0, sar: true };
    // Where it was at the incident: back along its drift from where it is now, then the alert's fix error.
    const back = { e: p.e, n: p.n };
    const tInc = guide.alertS - ageS;
    for (let t = 0, h = 60; t < ageS - guide.alertS; t += h) {
      const [ve, vn] = velocity(back.e, back.n);
      back.e -= ve * h; back.n -= vn * h;
    }
    drill.truthLkp = { ...back, t: tInc };
    drill.alertAt = guide.alertS;
    drill.alertLkp = { e: back.e + Math.sin(fix.a * RAD) * fix.r, n: back.n + Math.cos(fix.a * RAD) * fix.r, t: tInc };
    drill.state = 'waiting';
  }

  /** The coverage grid round the probable area at the alert, as worked from the alert's position. */
  function makeGrid(time) {
    const w = env();
    const hours = (time - drill.alertLkp.t) / 3600 + 1;
    const drift = driftDatum({ lkp: drill.alertLkp, hours, object: sc.object, windKn: w.windKn ?? 0, windFrom: w.windFrom ?? 0, current });
    const area = searchArea(drift, probableError(drift));
    const xs = area.corners.map((c) => c.e), ys = area.corners.map((c) => c.n);
    const m = guide.marginNm * NM, cell = guide.cellNm * NM;
    const e0 = Math.min(...xs, drill.alertLkp.e) - m, n0 = Math.min(...ys, drill.alertLkp.n) - m;
    const cols = Math.min(120, Math.ceil((Math.max(...xs, drill.alertLkp.e) + m - e0) / cell));
    const rows = Math.min(120, Math.ceil((Math.max(...ys, drill.alertLkp.n) + m - n0) / cell));
    drill.grid = { origin: { e: e0, n: n0 }, cell, cols, rows, H: new Float32Array(cols * rows), area: { corners: area.corners.map((c) => ({ ...c })) } };
  }

  /** The grid's cells near her: the eye's hazard added for dt (the area she sweeps, not where it is). */
  function cover(dt, vMs, wM) {
    const g = drill.grid;
    if (!g || !(wM > 0)) return;
    const reach = 3 * wM, { origin: o, cell } = g;
    const c0 = Math.max(0, Math.floor((own.e - reach - o.e) / cell)), c1 = Math.min(g.cols - 1, Math.floor((own.e + reach - o.e) / cell));
    const r0 = Math.max(0, Math.floor((own.n - reach - o.n) / cell)), r1 = Math.min(g.rows - 1, Math.floor((own.n + reach - o.n) / cell));
    for (let r = r0; r <= r1; r++) {
      const y = o.n + (r + 0.5) * cell - own.n;
      for (let c = c0; c <= c1; c++) {
        const x = o.e + (c + 0.5) * cell - own.e;
        g.H[r * g.cols + c] += detectionRate(Math.hypot(x, y), vMs, wM, guide.minRangeM) * dt;
      }
    }
  }
  let coverClock = 0;

  /** Distance (m) from a point to her hull, a line L long amidships. */
  const toHull = (p) => {
    const h = own.heading * RAD, ue = Math.sin(h), un = Math.cos(h), de = p.e - own.e, dn = p.n - own.n;
    const L = own.spec?.L ?? 100, B = own.spec?.B ?? L * 0.16;
    const along = Math.max(-L / 2, Math.min(L / 2, de * ue + dn * un));
    return Math.max(0, Math.hypot(de - along * ue, dn - along * un) - B / 2);
  };

  start();

  const Label = `${sc.label[0].toUpperCase()}${sc.label.slice(1)}`;
  function recovered(time, by) {
    drill.state = 'recovered';
    drill.recoveredAt = time;
    drill.recoveredBy = by;
    const who = sc.persons === 1 ? Label : `All ${sc.persons} persons from ${sc.label}`;
    return { kind: 'success', text: `${who} recovered${by === 'boat' ? ' by the rescue boat' : ''}, ${mmss(time - drill.alert.t)} after the alert.` };
  }
  const say = (text) => drill.news.push({ kind: 'boat', level: 'info', text });

  /** Why the rescue boat cannot go now, or null. */
  drill.launchBlocked = (stwKn = (own.speed ?? 0) / KN) => {
    if (drill.state !== 'searching') return 'No search is under way';
    if (!drill.firstDetection) return `Nothing sighted yet: find ${sc.label} first`;
    if (drill.boat.state !== 'stowed') return 'The rescue boat is already away';
    const nm = Math.hypot(drill.object.e - own.e, drill.object.n - own.n) / NM;
    if (nm > guide.boatNm) return `Too far for the rescue boat: ${nm.toFixed(1)} NM (close to within ${guide.boatNm} NM)`;
    if (Math.abs(stwKn) > MOB_GUIDE.launchMaxKn) return `Too fast to launch: ${Math.abs(stwKn).toFixed(1)} kn through the water (at most ${MOB_GUIDE.launchMaxKn} kn, SOLAS III/17.3)`;
    return null;
  };
  /** The order to launch the rescue boat, on the side the object bears; returns the reason when it cannot go. */
  drill.launch = (time, stwKn = (own.speed ?? 0) / KN) => {
    const why = drill.launchBlocked(stwKn);
    if (why) return why;
    const b = drill.boat, h = own.heading * RAD, o = drill.object;
    b.side = (o.e - own.e) * Math.cos(h) - (o.n - own.n) * Math.sin(h) >= 0 ? 1 : -1;
    b.state = 'lowering';
    b.launchAt = time + MOB_GUIDE.lowerS;
    say(`Rescue boat ordered away, ${b.side > 0 ? 'starboard' : 'port'} side (in the water in ${minSec(MOB_GUIDE.lowerS)}).`);
    return null;
  };
  /** A line for the bridge: where the boat stands. */
  drill.boatStatus = (time) => {
    const b = drill.boat, o = drill.object;
    if (drill.state === 'recovered') return `${sc.persons === 1 ? Label : `All ${sc.persons} persons`} recovered.`;
    if (drill.state !== 'searching' || !drill.firstDetection) return '';
    const m = Math.round(Math.hypot(b.e - o.e, b.n - o.n)), held = sc.persons === 1 ? 'the person' : `${b.aboard} persons`;
    switch (b.state) {
      case 'stowed': return drill.launchBlocked() ? `${drill.launchBlocked()}.` : `Rescue boat ready: ${sc.label} ${(Math.hypot(o.e - own.e, o.n - own.n) / NM).toFixed(1)} NM off.`;
      case 'lowering': return drill.falls !== null
        ? `Rescue boat holding on the falls: ${drill.falls.toFixed(1)} kn through the water, take the way off (at most ${MOB_GUIDE.launchMaxKn} kn).`
        : `Rescue boat lowering: in the water in ${minSec(Math.max(0, b.launchAt - time))}.`;
      case 'out': return `Rescue boat on the way: ${m} m to ${sc.label}.`;
      case 'pickup': return sc.persons === 1 ? 'Rescue boat alongside the person: getting them in.' : `Rescue boat alongside ${sc.label}: ${b.aboard} of ${sc.persons} persons in the boat.`;
      case 'returning': return Math.abs(own.speed ?? 0) / KN >= MOB_GUIDE.boatKn
        ? `Rescue boat returning with ${held}: the ship is faster than the boat (${MOB_GUIDE.boatKn} kn), take the way off.`
        : `Rescue boat returning with ${held}: ${Math.round(Math.hypot(b.e - own.e, b.n - own.n))} m to go.`;
      case 'hoisting': return 'Rescue boat alongside: hooking on and hoisting.';
      default: return '';
    }
  };

  /** The boat: down the falls, out to the object, the persons across one by one, back and hoisted. */
  function stepBoat(dt, time) {
    const b = drill.boat, o = drill.object, davit = davitAt(own, b.side);
    if (b.state === 'stowed' || b.state === 'lowering' || b.state === 'hoisting' || b.state === 'aboard') {
      b.speed = own.speed ?? 0;
      if (b.state === 'hoisting') hookOn(b, own, davit, b.side, time);
      else { b.e = davit.e; b.n = davit.n; b.heading = own.heading; b.lane = false; b.hook = null; }
      if (b.state === 'lowering' && time >= b.launchAt) {
        // Let go only with the ship inside the limit: rung ahead after the order, it holds on the falls.
        const stw = Math.abs(own.speed ?? 0) / KN;
        if (stw > MOB_GUIDE.launchMaxKn) {
          if (drill.falls === null) say(`Rescue boat holding on the falls: ${stw.toFixed(1)} kn through the water.`);
          drill.falls = stw;
        } else { drill.falls = null; b.state = 'out'; say('Rescue boat in the water.'); }
      }
      if (b.state === 'hoisting' && time >= b.at) { b.state = 'aboard'; return recovered(time, 'boat'); }
      return null;
    }
    if (b.state === 'pickup') {
      // Held alongside, drifting with it.
      coast(b, dt);
      b.e += drill.drift[0] * dt; b.n += drill.drift[1] * dt;
      b.aboard = Math.min(sc.persons, Math.floor((time - b.at) / guide.personS));
      if (b.aboard >= sc.persons) {
        b.state = 'returning';
        o.empty = true;
        say(sc.persons === 1 ? 'The person is in the rescue boat.' : `All ${sc.persons} persons in the rescue boat.`);
      }
      return null;
    }
    const out = b.state === 'out', target = out ? o : davit;
    if (Math.hypot(target.e - b.e, target.n - b.n) <= (out ? MOB_GUIDE.pickupM : MOB_GUIDE.alongsideM)) {
      b.state = out ? 'pickup' : 'hoisting';
      b.at = time + (out ? 0 : MOB_GUIDE.hoistS);
      if (!out) hookOn(b, own, davit, b.side, time);
      say(out ? `Rescue boat alongside ${sc.label}.` : 'Rescue boat alongside: hooking on.');
      return null;
    }
    runBoat(b, out ? target : homeward(b, own, davit, b.side), own, dt, { current: current ?? undefined }, !out);
    return null;
  }

  drill.step = (dt, time) => {
    if (drill.state === 'off' || drill.state === 'recovered' || drill.state === 'lost') return null;
    const o = drill.object, w = env();
    keepPose(o); keepPose(drill.boat);
    // It drifts, but not onto the land: there it stays, aground.
    const [ve, vn] = velocity(o.e, o.n);
    const ne = o.e + ve * dt, nn = o.n + vn * dt;
    if (water(ne, nn)) { o.e = ne; o.n = nn; }
    o.t = time;
    drill.drift = [ve, vn];
    if (drill.state === 'waiting' && time >= drill.alertAt) {
      drill.state = 'searching';
      drill.alert = { t: time, lkp: { ...drill.alertLkp } };
      makeGrid(time);
      drill.news.push({ kind: 'alert', level: 'alarm' });
    }
    if (drill.state === 'waiting') return null;
    const vMs = Math.max(guide.minSweepKn * KN, Math.abs(own.speed ?? 0));
    const ctx = { day: w.day !== false, visNm: w.visNm ?? 10, windKn: w.windKn ?? 0, seaM: w.seaM ?? 0, guide };
    const rM = Math.hypot(o.e - own.e, o.n - own.n);
    for (const sensor of ['eye', 'radar']) {
      if (drill.detected[sensor]) continue;
      const wM = sweepWidth(sensor, sc, ctx) * NM;
      // The eye sees nothing past the visibility; a SART answers only within its range.
      if (sensor === 'eye' && rM > ctx.visNm * NM) continue;
      if (sensor === 'radar' && sc.kind === 'sart' && rM > guide.sartNm * NM) continue;
      // A SART answers every sweep within its range: a definite range, W = 2 R.
      hazard[sensor] = sensor === 'radar' && sc.kind === 'sart' ? Infinity : hazard[sensor] + detectionRate(rM, vMs, wM, guide.minRangeM) * dt;
      if (hazard[sensor] >= need[sensor]) {
        const d = { t: time, rangeNm: rM / NM, e: o.e, n: o.n, brg: norm360(Math.atan2(o.e - own.e, o.n - own.n) / RAD) };
        drill.detected[sensor] = d;
        if (!drill.firstDetection) drill.firstDetection = { ...d, sensor };
        drill.news.push({ kind: 'detected', sensor, level: 'warning', ...d });
      }
    }
    if ((coverClock -= dt) <= 0) {
      const step = guide.coverEveryS - coverClock;
      coverClock = guide.coverEveryS;
      cover(step, vMs, sweepWidth('eye', sc, ctx) * NM);
    }
    const boat = stepBoat(dt, time);
    if (boat) return boat;
    // Alongside, near enough stopped, long enough: recovered (her own side, her boat not away).
    if (drill.boat.state === 'stowed' && toHull(o) <= guide.alongsideM && Math.abs(own.speed ?? 0) <= guide.alongsideKn * KN) {
      drill.alongsideSince ??= time;
      if (time - drill.alongsideSince >= guide.recoverS) return recovered(time, 'ship');
    } else drill.alongsideSince = null;
    // (Not with her boat away: the boat comes home first.)
    if (time - drill.alert.t >= guide.giveUpS && drill.boat.state === 'stowed') {
      drill.state = 'lost';
      drill.lostAt = time;
      return { kind: 'sar-lost', text: `Search called off ${guide.giveUpS / 3600} h after the alert: ${sc.label} ${drill.firstDetection ? 'found but not recovered' : 'not found'}.` };
    }
    return null;
  };

  /** The object as a flotsam row, for the radar, AIS, the 3D view and the watch: there from the start, gone once recovered. */
  const inSea = [drill.object].filter(Boolean), none = [];
  drill.flotsam = () => (inSea.length && drill.state !== 'recovered' && drill.state !== 'off' && !(drill.object.empty && sc.kind === 'piw') ? inSea : none);

  /**
   * The coverage of the probable area (as the alert's position gave it): the mean chance the eye has
   * seen into each cell inside it (POD), and the share of cells seen into at 50 % or better.
   */
  drill.coverage = () => {
    const g = drill.grid;
    if (!g) return null;
    const inside = insideQuad(g.area.corners);
    let n = 0, pod = 0, half = 0;
    for (let r = 0; r < g.rows; r++) {
      for (let c = 0; c < g.cols; c++) {
        const p = { e: g.origin.e + (c + 0.5) * g.cell, n: g.origin.n + (r + 0.5) * g.cell };
        if (!inside(p)) continue;
        const v = 1 - Math.exp(-g.H[r * g.cols + c]);
        n++; pod += v; if (v >= 0.5) half++;
      }
    }
    return n ? { pod: pod / n, covered: half / n, cells: n, areaNm2: n * (g.cell / NM) ** 2 } : null;
  };

  return drill;
}

/** Whether a point is inside a convex quadrilateral (its corners in order). */
function insideQuad(q) {
  return (p) => {
    let sign = 0;
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length];
      const cr = (b.e - a.e) * (p.n - a.n) - (b.n - a.n) * (p.e - a.e);
      if (cr === 0) continue;
      if (!sign) sign = Math.sign(cr);
      else if (Math.sign(cr) !== sign) return false;
    }
    return true;
  };
}

const mmss = (s) => `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h ` : ''}${Math.floor((s % 3600) / 60)} min`;

/** The debrief's rows: the time to detection and by what, the coverage, the recovery. Empty with no drill. */
export function sarRows(drill, { over = false, time = 0, guide = SAR_DRILL_GUIDE } = {}) {
  if (!drill || drill.state === 'off' || !drill.alert) return [];
  const rows = [], a = drill.alert.t, f = drill.firstDetection;
  const sensor = (s) => (s === 'eye' ? 'the lookout' : drill.sc.kind === 'sart' ? 'the radar, the SART\'s twelve dots' : 'the radar');
  rows.push({
    id: 'sar-detected', label: `${drill.sc.label[0].toUpperCase()}${drill.sc.label.slice(1)} found`,
    pass: f ? true : over || drill.state === 'lost' ? false : null,
    value: f ? `${mmss(f.t - a)} after the alert, by ${sensor(f.sensor)}, ${f.rangeNm.toFixed(1)} NM off` : 'Not found',
    at: f?.t ?? null
  });
  const cov = drill.coverage();
  if (cov) {
    rows.push({
      id: 'sar-coverage', label: 'Probable area searched (the lookout\'s chance of having seen into it, as the alert\'s position gave the area)',
      pass: null,
      value: `${Math.round(cov.pod * 100)} % mean POD; ${Math.round(cov.covered * 100)} % of ${cov.areaNm2.toFixed(1)} NM² at 50 % or better`,
      at: null
    });
  }
  rows.push({
    id: 'sar-recovered', label: `Recovered (guide: within ${guide.recoverGuideS / 60} min of the alert, by the rescue boat or alongside and stopped)`,
    pass: drill.state === 'recovered' ? drill.recoveredAt - a <= guide.recoverGuideS : drill.state === 'lost' || over ? false : null,
    value: drill.state === 'recovered' ? `${mmss(drill.recoveredAt - a)} after the alert, ${drill.recoveredBy === 'boat' ? 'by the rescue boat' : 'alongside'}` : drill.state === 'lost' ? 'Search called off' : over ? 'Not recovered' : `Not yet (${mmss(time - a)} since the alert)`,
    at: drill.recoveredAt ?? drill.lostAt ?? null
  });
  return rows;
}
