/**
 * Anchors, cable and windlass: the mechanics of anchoring (no DOM).
 *
 * The ground tackle comes from the ship's Equipment Number (IACS UR A1 Table 1): two bower
 * anchors, their mass, and the stud-link cable's length and diameter. The cable hangs from the
 * hawse pipe as a catenary; the anchor holds with its own weight in water and the cable lying on
 * the seabed (holding power P = Ka·Wa + Kc·w·lying). Pulled harder than that, the anchor drags.
 * The windlass heaves and walks the cable at its rated speed against its rated pull (IACS UR A3);
 * the brake holds what the windlass does not. The forecastle reports what it sees: shackles in the
 * water, where the cable leads and how much weight is on it, brought up, anchor aweigh.
 *
 * Units: metres, seconds, newtons. e = east, n = north, heading clockwise from north. Side −1 is
 * the port anchor, +1 the starboard one. The figures marked "guide" are this exercise's guide.
 */
import { KN } from './colreg/sim-core.js';
import { GALE, STORM, pmHs } from './sea-waves.js';

const RAD = Math.PI / 180, G = 9.81, RHO_W = 1025, RHO_A = 1.225;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** One shackle (shot) of cable: 15 fathoms. */
export const SHACKLE = 27.5;

export const ANCHOR_GUIDE = Object.freeze({
  /** Windlass speed heaving and walking back (m/min): a shackle in 2.5 min, as on a 156,000 t
   *  Suezmax tanker. IACS UR A3 asks at least 9 m/min on average (0.15 m/s). */
  heaveMPerMin: 11,
  /** Clearing an anchor away: lashings and stopper off, brake on, windlass out of gear (s). Guide. */
  standByS: 90,
  /** Way over the ground when letting go, ahead or astern (kn). Guide. */
  letGoKn: 0.5,
  /** Deeper than this, walk the anchor back to near the bottom before letting go (m). Guide. */
  walkBackDepth: 25,
  /** Let go with the anchor more than this above the bottom, the brake cannot check the running
   *  cable (m). Guide. */
  runAwayDepth: 60,
  /** Walked back: let go with the anchor within this of the bottom (m). Guide. */
  walkedClearM: 10,
  /** Cable to use for a depth D (m), by the weather: a·D + b metres. Fair weather 3D + 90 m and bad
   *  weather 4D + 145 m are the usual rules of thumb; moderate is taken between them. Guide. */
  scope: Object.freeze({ calm: [3, 90], moderate: [3.5, 115], rough: [4, 145], 'very-rough': [4, 145], high: [4, 145] }),
  /** The anchor sinks at this speed when let go (m/s). */
  fallMs: 4,
  /** The forecastle surges cable out under the brake at most this fast (m/s), letting it go
   *  whenever the pull passes this fraction of the anchor's holding power while she drops back
   *  faster than 0.3 kn (to check her), and under a light weight when she drops back slower. */
  surgeMs: 1,
  surgeFrac: 0.3,
  /** Securing a housed anchor: stopper on, lashings, hawse cover (s). Guide. */
  secureS: 60,
  /** The anchor has moved this far since brought up: dragging (m). Guide. */
  dragM: 15,
  /** Brought up: the ship has held still over the ground this long with the cable checked (s). */
  broughtUpS: 30,
  /** The drill's berth: the anchor within this of its centre (m). Guide. */
  berthM: 185,
  /** The berth no deeper than her whole cable at this scope (cable : depth). Guide. */
  berthScope: 5,
  /** The berth's swing circle: water at least her draught and this share of it everywhere. Guide. */
  swingUkc: 0.2,
  /** The drill ends this long after she is brought up, if the anchor holds (s). */
  holdS: 600
});

/** IACS UR A1 Table 1 (Rev.8): [EN up to, anchor mass (kg), total cable (m), Grade 2 (mm), Grade 3 (mm)]. */
const UR_A1 = [
  [240, 660, 302.5, 22, 20.5], [280, 780, 330, 24, 22], [320, 900, 357.5, 26, 24], [360, 1020, 357.5, 28, 24],
  [400, 1140, 385, 30, 26], [450, 1290, 385, 32, 28], [500, 1440, 412.5, 34, 30], [550, 1590, 412.5, 34, 30],
  [600, 1740, 440, 36, 32], [660, 1920, 440, 38, 34], [720, 2100, 440, 40, 36], [780, 2280, 467.5, 42, 36],
  [840, 2460, 467.5, 44, 38], [910, 2640, 467.5, 46, 40], [980, 2850, 495, 48, 42], [1060, 3060, 495, 50, 44],
  [1140, 3300, 495, 50, 46], [1220, 3540, 522.5, 52, 46], [1300, 3780, 522.5, 54, 48], [1390, 4050, 522.5, 56, 50],
  [1480, 4320, 550, 58, 50], [1570, 4590, 550, 60, 52], [1670, 4890, 550, 62, 54], [1790, 5250, 577.5, 64, 56],
  [1930, 5610, 577.5, 66, 58], [2080, 6000, 577.5, 68, 60], [2230, 6450, 605, 70, 62], [2380, 6900, 605, 73, 64],
  [2530, 7350, 605, 76, 66], [2700, 7800, 632.5, 78, 68], [2870, 8300, 632.5, 81, 70], [3040, 8700, 632.5, 84, 73],
  [3210, 9300, 660, 84, 76], [3400, 9900, 660, 87, 78], [3600, 10500, 660, 90, 78], [3800, 11100, 687.5, 92, 81],
  [4000, 11700, 687.5, 95, 84], [4200, 12300, 687.5, 97, 87], [4400, 12900, 715, 100, 87], [4600, 13500, 715, 102, 90],
  [4800, 14100, 715, 105, 92], [5000, 14700, 742.5, 107, 95], [5200, 15400, 742.5, 111, 97], [5500, 16100, 742.5, 111, 97],
  [5800, 16900, 742.5, 114, 100], [6100, 17800, 742.5, 117, 102]
];

/** Above the upper deck: the houses wider than B/4 (height, length as a fraction of L) and deck cargo's height. */
const ABOVE = Object.freeze({
  container: { h: 17, len: 0.12, cargo: 10 },
  ferry: { h: 14, len: 0.75, cargo: 0 },
  coaster: { h: 8.4, len: 0.15, cargo: 0 },
  tug: { h: 5.6, len: 0.45, cargo: 0 },
  tanker: { h: 15, len: 0.1, cargo: 0 },
  bulk: { h: 15, len: 0.1, cargo: 0 },
  lng: { h: 22, len: 0.1, cargo: 14 },
  cruise: { h: 38, len: 0.85, cargo: 0 },
  trawler: { h: 5, len: 0.35, cargo: 0 },
  pilot: { h: 2.8, len: 0.4, cargo: 0 },
  motorboat: { h: 2.8, len: 0.5, cargo: 0 }
});
const aboveOf = (type) => ABOVE[type] ?? ABOVE.coaster;

/** Holding power coefficients by seabed: anchor (Ka) and cable lying on the bottom (Kc). */
export const SEABEDS = Object.freeze({
  sand: { label: 'Sand', ka: 3.5, kc: 0.75 },
  mud: { label: 'Mud', ka: 2, kc: 0.6 }
});

/** Significant wave height by sea state (m), for the mean wave drift force. Guide. */
const WAVE_HS = Object.freeze({ calm: 0.5, moderate: 1.25, rough: 2.5, 'very-rough': pmHs(GALE), high: pmHs(STORM) });

/**
 * The Equipment Number (IACS UR A1 A1.2.1): Δ^(2/3) + 2(hB) + A/10, from the summer draught.
 * Houses and their side area are this exercise's estimates for the ship type.
 * @param {{type:string, L:number, B:number, D:number, T:number, designT?:number}} spec
 * @param {number} cb block coefficient
 */
export function equipmentNumber(spec, cb = 0.7) {
  const T = spec.designT ?? spec.T;
  const disp = spec.L * spec.B * T * cb * 1.025;
  const a = Math.max(0.5, spec.D - T), up = aboveOf(spec.type);
  const h = a + up.h;
  const A = spec.L * a + up.len * spec.L * up.h;
  return disp ** (2 / 3) + 2 * h * spec.B + A / 10;
}

/** Breaking load of stud-link cable (N): IACS UR A1 Table 4. */
export function breakingLoad(d, grade) {
  const bl1 = 9.80665e-3 * d * d * (44 - 0.08 * d) * 1000;
  return grade === 3 ? 2 * bl1 : grade === 2 ? 1.4 * bl1 : bl1;
}

/**
 * The ground tackle for a ship: anchor mass, cable per anchor, its diameter and grade, the
 * windlass's continuous pull (IACS UR A3 3.1.2) and speed.
 */
export function groundTackle(spec, cb = 0.7) {
  const en = equipmentNumber(spec, cb);
  const row = UR_A1.find((r) => en <= r[0]) ?? UR_A1[UR_A1.length - 1];
  const grade = en >= 1000 ? 3 : 2;
  const d = grade === 3 ? row[4] : row[3];
  const perSide = Math.floor(row[2] / 2 / SHACKLE) * SHACKLE;
  const wAir = 0.0219 * d * d;   // stud-link cable, kg per metre
  return {
    en: Math.round(en), anchorKg: row[1], cableM: perSide, shackles: perSide / SHACKLE, d, grade,
    wAir, w: wAir * (1 - RHO_W / 7850) * G,                     // weight in water, N per metre
    anchorW: row[1] * (1 - RHO_W / 7850) * G,                  // anchor's weight in water, N
    bl: breakingLoad(d, grade),
    pull: (grade === 3 ? 47.5 : grade === 2 ? 42.5 : 37.5) * d * d,   // N, 30 min rating
    speed: ANCHOR_GUIDE.heaveMPerMin / 60
  };
}

/**
 * The cable from the hawse to the seabed as a catenary, under horizontal tension H (N), with a
 * vertical drop h (m) from the hawse to the seabed and w (N/m) its weight in water.
 * `s` is the hanging length, `x` its horizontal span.
 */
export function catenary(H, h, w) {
  if (H <= 0) return { s: h, x: 0 };
  const a = H / w;
  const s = Math.sqrt(h * h + 2 * h * a);
  return { s, x: a * Math.asinh(s / a) };
}

/** Horizontal distance from the hawse to the anchor with `out` metres of cable and tension H. */
export const spanAt = (H, out, h, w) => { const c = catenary(H, h, w); return out - c.s + c.x; };

/** The tension at which all of `out` metres hang clear of the seabed (none lying). */
export const fullyLifted = (out, h, w) => (out <= h ? 0 : (w * (out * out - h * h)) / (2 * h));

/**
 * The horizontal tension for a horizontal distance X from the hawse to the anchor, with `out`
 * metres of cable: slack (0) while the cable can lie in a heap, growing as it lifts off the bottom.
 * Beyond the fully lifted span it rises steeply (the cable straightens).
 */
export function tensionAt(X, out, h, w) {
  if (out <= h || X <= out - h) return 0;
  const Hf = fullyLifted(out, h, w), Xf = spanAt(Hf, out, h, w);
  if (X >= Xf) return Hf * (1 + 40 * (X - Xf) / Math.max(1, out));
  let lo = 0, hi = Hf;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (spanAt(mid, out, h, w) < X) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The horizontal distance at which the tension is H (inverse of tensionAt), H at most fully lifted. */
export function spanFor(H, out, h, w) {
  const Hf = fullyLifted(out, h, w);
  if (H <= Hf) return spanAt(H, out, h, w);
  return spanAt(Hf, out, h, w) + (H / Hf - 1) * Math.max(1, out) / 40;
}

/** The clock bearing of the cable from the bow: 12 dead ahead, 3 abeam to starboard. */
export function clockOf(rel) {
  const r = ((rel % 360) + 360) % 360;
  const c = Math.round(r / 30) % 12;
  return c === 0 ? 12 : c;
}

const sideName = (side) => (side < 0 ? 'Port' : 'Starboard');
const fmtSh = (m) => {
  const q = Math.round((m / SHACKLE) * 2) / 2;
  return `${q % 1 ? q.toFixed(1) : q} shackle${q === 1 ? '' : 's'}`;
};

/**
 * Both bower anchors of the own ship.
 * @param {{own, spec, disp:number, cb?:number, depthAt:(e:number,n:number)=>number, sea?:string,
 *   seabed?:string, record?, clock:()=>number, say?:(text:string)=>void}} o
 *   disp in tonnes (her displacement now); depthAt gives the seabed height (negative under water).
 */
export function createAnchors(o) {
  const { own, spec, depthAt } = o;
  const gear = groundTackle(spec, o.cb ?? 0.7);
  const bed = SEABEDS[o.seabed] ?? SEABEDS.sand;
  const m = Math.max(1, o.disp ?? 1000) * 1000;
  const L = spec.L, B = spec.B;
  const xB = 0.46 * L, yB = Math.max(0.6, B * 0.3);
  const hawseH = Math.max(1.5, spec.D - spec.T);                 // hawse pipe above the water
  const up = aboveOf(spec.type);
  const areaFront = B * (hawseH + up.h + up.cargo);
  const LT = L * spec.T;
  let hs, waveShare;
  // The waves' length for the sea state (deep water, a peak period of about 4·√Hs s): λ = g·T²/2π.
  const seaOf = (sea) => {
    hs = WAVE_HS[sea] ?? WAVE_HS.moderate;
    const waveLength = (G * (4 * Math.sqrt(Math.max(hs, 0.1))) ** 2) / (2 * Math.PI);
    waveShare = clamp(L / waveLength, 0.15, 1);
  };
  seaOf(o.sea);
  const clock = o.clock;
  const say = o.say ?? (() => {});
  const note = (text) => { say(text); o.record?.event(clock(), 'note', text); };

  const make = (side) => ({
    side, state: 'stowed', gear: 'brake', out: 0, z: 0, e: 0, n: 0, target: 0, at: 0,
    H: 0, X: 0, P: 0, weight: 'none', lead: 12, upAndDown: false,
    reported: 0, letGo: null, walked: false, downAt: null, dragged: 0, held: null,
    heaveFrom: null, stalled: false, lostM: 0, sighted: false, aweighAt: null
  });
  const anchors = { port: make(-1), stbd: make(1) };
  const list = [anchors.port, anchors.stbd];
  /** Extra velocity the cable gives her over what the engine, wind and current do (m/s, east/north). */
  const dv = [0, 0];
  let stillFor = 0, yaw = 0;
  const Xprev = new Map();
  const log = { orders: [], broughtUp: null, bringUps: 0, aweigh: null, lost: [], dragged: 0, maxDrag: 0 };

  const api = {
    gear, anchors, log, seabed: bed, sea: o.sea ?? 'moderate',
    broughtUp: false, watch: null, dragging: false,
    get any() { return list.some((a) => a.state === 'down' || a.state === 'falling'); },
    /** A change of sea in the run (sim's setWeather): the waves' drift and the scope guide from now on. */
    setSea(sea) { o.sea = sea; api.sea = sea ?? 'moderate'; seaOf(sea); },
    /** The cable's pull on the ship now (N), both anchors. */
    get tension() { return list.reduce((t, a) => t + a.H, 0); },
    /** Whether either anchor held on the brake has moved over the last minute (not while the cable is
     *  being worked: heaving, walking or surging). */
    get draggingNow() { return list.some((a) => a.state === 'down' && a.gear === 'brake' && a.isDragging); },
    hawse,
    depthHere,
    standBy, letGo, walkBack, payOutTo, holdOn, heaveUp, step, report, scopeGuide, scopeShort
  };

  function sideOf(id) { return id === 'port' || id === -1 ? anchors.port : anchors.stbd; }
  function order(a, text) { log.orders.push({ t: clock(), side: a.side, text }); o.record?.event(clock(), 'order', text); }

  /** The hawse pipe's position (east, north) for an anchor side. */
  function hawse(side) {
    const h = own.heading * RAD, se = Math.sin(h), cn = Math.cos(h);
    return [own.e + se * xB + cn * yB * side, own.n + cn * xB - se * yB * side];
  }
  function depthHere(e, n) { return Math.max(0, -depthAt(e, n)); }

  function standBy(id) {
    const a = sideOf(id);
    if (a.state !== 'stowed') return false;
    a.state = 'clearing'; a.at = clock() + ANCHOR_GUIDE.standByS;
    order(a, `Stand by the ${sideName(a.side).toLowerCase()} anchor`);
    return true;
  }

  function letGo(id) {
    const a = sideOf(id);
    if (a.state === 'stowed' || a.state === 'clearing') { say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor not cleared away yet.`); return false; }
    if (a.state === 'ready' || a.state === 'hanging') {
      const [he, hn] = hawse(a.side);
      a.state = 'falling'; a.gear = 'run'; a.e = he; a.n = hn;
      const depth = depthHere(he, hn);
      a.letGo = { t: clock(), sogKn: sog() / KN, depth, fromZ: a.z, walked: a.z > 0 && depth - a.z <= ANCHOR_GUIDE.walkedClearM };
      a.target = Math.max(a.target, 0);
      a.heaveFrom = null; a.aweighAt = null;
      order(a, `Let go the ${sideName(a.side).toLowerCase()} anchor`);
      return true;
    }
    if (a.state === 'down' && a.gear !== 'run') { a.gear = 'surge'; return true; }
    return false;
  }

  /** In gear: walk the cable out at the windlass's speed, to `shackles` (or to near the bottom). */
  function walkBack(id, shackles) {
    const a = sideOf(id);
    if (a.state === 'stowed' || a.state === 'clearing' || a.state === 'lost' || a.state === 'falling' || a.gear === 'run') return false;
    if (a.state === 'ready') a.state = 'hanging';
    a.gear = 'walk'; a.walked = true; a.heaveFrom = null;
    a.target = shackles != null ? shackles * SHACKLE : a.state === 'hanging' ? Infinity : a.target;
    order(a, shackles != null ? `Walk back the ${sideName(a.side).toLowerCase()} anchor to ${fmtSh(a.target)}` : `Walk back the ${sideName(a.side).toLowerCase()} anchor to the bottom`);
    return true;
  }

  /** On the brake: let the cable go out as she drops back, to `shackles` in the water, then hold on. */
  function payOutTo(id, shackles) {
    const a = sideOf(id);
    if (a.state === 'stowed' || a.state === 'clearing' || a.state === 'housing' || a.state === 'lost' || a.gear === 'run') return false;
    a.target = clamp(shackles, 0, gear.shackles) * SHACKLE;
    // The heave's clock and its overload window start again at the next heave.
    if (a.gear === 'heave') a.heaveFrom = null;
    if (a.state === 'down' && a.gear !== 'run') a.gear = a.out < a.target ? 'surge' : 'brake';
    order(a, `${sideName(a.side)} anchor: ${fmtSh(a.target)} in the water`);
    return true;
  }

  function holdOn(id) {
    const a = sideOf(id);
    // A running cable is past what the brake can check (the deep-water lesson): it runs to the bitter end.
    if (a.state === 'stowed' || a.state === 'clearing' || a.state === 'lost' || a.gear === 'run') return false;
    a.gear = 'brake'; a.target = a.out; a.stalled = false; a.heaveFrom = null;
    order(a, `Hold on the ${sideName(a.side).toLowerCase()} cable`);
    return true;
  }

  function heaveUp(id) {
    const a = sideOf(id);
    if (!(a.state === 'down' || a.state === 'hanging') || a.gear === 'run') return false;
    a.gear = 'heave'; a.target = 0; a.stalled = false;
    a.heaveFrom ??= { t: clock(), out: a.out };
    order(a, `Heave up the ${sideName(a.side).toLowerCase()} anchor`);
    return true;
  }

  /** Speed over the ground. Inside step(), before the cable's share is folded into her drift, pass
   *  `fresh` to add it (stepOwnShip has just set the drift without it). */
  function sog(fresh = false) {
    const d = own.drift ?? [0, 0], h = own.heading * RAD, k = fresh ? 1 : 0;
    return Math.hypot(Math.sin(h) * own.speed + d[0] + k * dv[0], Math.cos(h) * own.speed + d[1] + k * dv[1]);
  }

  /** The cable to use in `depth` metres by the sea state (m, guide), at most the cable she has. */
  function scopeGuide(depth) {
    const [a, b] = ANCHOR_GUIDE.scope[o.sea] ?? ANCHOR_GUIDE.scope.moderate;
    return Math.min(gear.cableM, a * depth + b);
  }

  /** All her cable is short of the guide's scope in `depth` metres for the sea. */
  function scopeShort(depth) {
    const [a, b] = ANCHOR_GUIDE.scope[o.sea] ?? ANCHOR_GUIDE.scope.moderate;
    return a * depth + b > gear.cableM + 0.5;
  }

  function shackleReports(a) {
    const n = Math.floor((a.out + 0.01) / SHACKLE);
    if (n !== a.reported && a.state !== 'stowed') {
      if (n > 0 && (n > a.reported || a.gear === 'heave')) say(`Forecastle: ${fmtSh(n * SHACKLE)} in the water.`);
      a.reported = n;
    }
  }

  /** The cable runs out to the bitter end and parts there: anchor and cable lost. */
  function lose(a) {
    a.state = 'lost'; a.gear = 'brake'; a.lostM = gear.cableM; a.H = 0;
    log.lost.push({ t: clock(), side: a.side, m: gear.cableM });
    note(`Forecastle: the ${sideName(a.side).toLowerCase()} cable ran out to the bitter end and parted. Anchor and ${fmtSh(gear.cableM)} lost.`);
  }

  function step(dt, env = own.env) {
    const t = clock();
    let Fe = 0, Fn = 0, N = 0;
    for (const a of list) {
      const [he, hn] = hawse(a.side);
      if (a.gear !== 'heave') a.stalled = false;
      switch (a.state) {
        case 'clearing':
          if (t >= a.at) { a.state = 'ready'; say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor cleared away, ready to let go.`); }
          break;
        case 'housing':
          if (t >= a.at) { a.state = 'stowed'; a.reported = 0; a.sighted = false; say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor secured.`); }
          break;
        case 'hanging':
        case 'falling': {
          a.e = he; a.n = hn;
          const depth = depthHere(he, hn);
          if (a.state === 'falling') {
            a.z += ANCHOR_GUIDE.fallMs * dt;
          } else if (a.gear === 'walk') {
            a.z += gear.speed * dt;
          } else if (a.gear === 'heave') {
            a.z -= gear.speed * dt;
            if (a.z <= 0 && !a.sighted) { a.sighted = true; say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor sighted and clear.`); }
            if (a.z <= -hawseH) { a.z = -hawseH; home(a); break; }
          }
          a.out = Math.max(0, a.z + hawseH);
          if (a.state === 'hanging' && a.gear === 'walk' && a.target === Infinity && a.z >= depth - 5) {
            a.gear = 'brake'; a.target = a.out;
            say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor walked back to just clear of the bottom, ${fmtSh(a.out)}.`);
          }
          if (a.z >= depth && a.gear === 'heave') {
            // Aweigh where it lay, but the bottom under the hawse is shallower: the windlass keeps it
            // coming, dragged up the slope, instead of a second "on the bottom".
            a.z = depth; a.out = depth + hawseH;
          } else if (a.z >= depth) {
            // Only a free fall runs away; walked to the bottom later, an old let-go is history.
            const fell = a.state === 'falling';
            a.z = depth; a.state = 'down'; a.downAt = t; a.out = depth + hawseH;
            if (fell && a.letGo && depth - a.letGo.fromZ > ANCHOR_GUIDE.runAwayDepth) { a.gear = 'run'; say(`Forecastle: the ${sideName(a.side).toLowerCase()} cable is running away: the brake cannot check it!`); }
            else {
              a.gear = a.gear === 'walk' && a.target !== Infinity ? 'walk' : a.target > a.out ? 'surge' : 'brake';
              say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor on the bottom, ${fmtSh(a.out)} in the water.`);
              a.reported = Math.floor((a.out + 0.01) / SHACKLE);
            }
          }
          if (a.state !== 'down') { a.H = 0; a.weight = 'none'; shackleReports(a); break; }
        }
        // falls through: on the bottom now
        case 'down': {
          const depth = depthHere(a.e, a.n);
          const h = depth + hawseH;
          // The cable going out or coming in.
          if (a.gear === 'run') {
            a.out += 6 * dt;
            if (a.out >= gear.cableM) { lose(a); break; }
          } else if (a.gear === 'walk') {
            a.out = Math.min(a.target, a.out + gear.speed * dt);
            if (a.out >= a.target) { a.gear = 'brake'; a.reported = Math.floor((a.out + 0.01) / SHACKLE); say(`Forecastle: ${fmtSh(a.out)} in the water, holding on.`); }
          } else if (a.gear === 'surge') {
            // The brake is eased to let the cable out under a steady weight, so the cable checks her
            // as she drops back: out to where the pull would be that weight, no faster than surgeMs.
            const Hs = (sog(true) > 0.3 * KN ? ANCHOR_GUIDE.surgeFrac : 0.08) * a.P, c = catenary(Hs, h, gear.w);
            const want = Math.hypot(a.e - he, a.n - hn) + c.s - c.x;
            if (want > a.out) a.out = Math.min(a.target, want, a.out + ANCHOR_GUIDE.surgeMs * dt);
            if (a.out >= a.target) { a.gear = 'brake'; a.reported = Math.floor((a.out + 0.01) / SHACKLE); say(`Forecastle: ${fmtSh(a.out)} in the water, holding on.`); }
          } else if (a.gear === 'heave') {
            const T = Math.hypot(a.H, gear.w * Math.min(a.out, catenary(a.H, h, gear.w).s)) / 0.7;
            const pull = gear.pull * (a.heaveFrom && t - a.heaveFrom.t < 120 ? 1.5 : 1);
            // Stalled past its pull; it heaves again once the weight is a tenth below it.
            if (T > pull || (a.stalled && T > 0.9 * pull)) {
              if (!a.stalled) {
                a.stalled = true;
                if (t >= (a.stallSaid ?? -Infinity)) { a.stallSaid = t + 60; say(`Forecastle: windlass stalled, too much weight on the ${sideName(a.side).toLowerCase()} cable. Ease it with the engine.`); }
              }
            } else {
              a.stalled = false;
              a.out = Math.max(0, a.out - gear.speed * dt);
            }
            if (a.out < h - 0.5) {
              // Broken out: hanging under the hawse now.
              a.state = 'hanging'; a.z = a.out - hawseH; a.H = 0; a.aweighAt = t; a.weight = 'none';
              log.aweigh ??= t;
              say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor aweigh.`);
              shackleReports(a);
              break;
            }
          }
          if (a.out >= gear.cableM) { a.out = gear.cableM; if (a.gear === 'surge' || a.gear === 'walk') a.gear = 'brake'; }
          // The pull at the hawse and the anchor's hold.
          const dx = a.e - he, dn = a.n - hn;
          const X = Math.hypot(dx, dn);
          const w = gear.w;
          let H = tensionAt(X, a.out, h, w);
          const lifted = catenary(H, h, w).s >= a.out - 0.5;
          const lying = Math.max(0, a.out - catenary(Math.min(H, fullyLifted(a.out, h, w)), h, w).s);
          a.P = (lifted ? 0.5 : 1) * bed.ka * gear.anchorW + bed.kc * w * lying;
          if (H > a.P && X > 0.1) {
            // The anchor drags towards her until it holds again.
            const Xp = spanFor(a.P, a.out, h, w);
            const k = Math.max(0, X - Xp);
            a.e -= (dx / X) * k; a.n -= (dn / X) * k;
            a.dragged += k; H = a.P;
          }
          // Brake: rendered by more than it holds (45% of the cable's breaking load).
          if (a.gear === 'brake' && H > 0.45 * gear.bl) { a.out += 1 * dt; H = 0.45 * gear.bl; }
          a.H = H; a.X = X;
          // The cable's damping: water and seabed against the hawse moving along it.
          const prev = Xprev.get(a) ?? X;
          Xprev.set(a, X);
          const Xdot = (X - prev) / Math.max(dt, 1e-6);
          // A cable pulls, it does not push: the damping only eases the pull.
          const pull = Math.max(0, H + (H > 0 ? (m / 600) * Xdot : 0));
          if (X > 0.1) {
            const fe = (dx / X) * pull, fn = (dn / X) * pull;
            Fe += fe; Fn += fn;
            N += (hn - own.n) * fe - (he - own.e) * fn;
          }
          // Dragging: the anchor has moved over the last minute, held on the brake (a cable being worked
          // starts the minute again).
          if (a.gear !== 'brake') { a.isDragging = false; a.dragRef = a.dragged; a.dragAt = t + 60; }
          else if (t >= (a.dragAt ?? 0)) {
            const moved = a.dragged - (a.dragRef ?? 0);
            const was = a.isDragging;
            a.isDragging = moved > 3;
            if (a.isDragging && !was && a.gear === 'brake') note(`Forecastle: the ${sideName(a.side).toLowerCase()} cable is jerking, the anchor is dragging.`);
            a.dragRef = a.dragged; a.dragAt = t + 60;
          }
          // The forecastle's reading of the cable.
          const rel = Math.atan2(dx, dn) / RAD - own.heading;
          a.lead = clockOf(rel);
          a.upAndDown = X < Math.max(5, 0.25 * h);
          a.weight = H <= 0.02 * a.P ? 'none' : H < 0.25 * a.P ? 'light' : H < 0.6 * a.P ? 'moderate' : 'heavy';
          shackleReports(a);
          break;
        }
        default: break;
      }
    }

    const down = list.some((a) => a.state === 'down');
    const h = own.heading * RAD, hx = Math.sin(h), hy = Math.cos(h);
    // Along (u) and across (v) her heading, the extra velocity.
    let u = dv[0] * hx + dv[1] * hy, v = dv[0] * hy - dv[1] * hx;
    let Fu = Fe * hx + Fn * hy, Fv = Fe * hy - Fn * hx;
    // Wind on her ends (the steering model has only its beam push) and the waves' mean drift: on the
    // anchor, and while she lies stopped with an anchor cleared away, so she drops back before it
    // touches the bottom. Fading out by 1 kn along her head, through the water and in that drift, where
    // the engine's model takes over.
    const working = list.some((a) => a.state === 'ready' || a.state === 'hanging' || a.state === 'falling');
    const env1 = down ? 1 : working ? clamp(1 - Math.abs(own.speed + u) / KN, 0, 1) : 0;
    if (env1 > 0) {
      const windTo = ((env?.windFrom ?? 0) + 180) * RAD;
      const V = (env?.windKn ?? 0) * KN;
      const rel = (env?.windFrom ?? 0) * RAD - h;
      Fu += -env1 * 0.5 * RHO_A * 0.8 * areaFront * V * V * Math.cos(rel);
      // A ship short against the waves reflects little of them: the drift force grows with her length
      // to about one wavelength.
      const wave = env1 * 0.5 * RHO_W * G * (hs / 2) ** 2 * B * 0.3 * waveShare * (1 + 0.3 * Math.sin((2 * Math.PI * t) / 90));
      Fu += wave * (Math.sin(windTo) * hx + Math.cos(windTo) * hy);
      Fv += wave * (Math.sin(windTo) * hy - Math.cos(windTo) * hx);
    }
    // Water resistance to the extra motion: end-on (a dragging ship sheers about, so more than her
    // streamlined resistance ahead) and beam-on.
    Fu -= 0.5 * RHO_W * 0.4 * LT * u * Math.abs(u);
    Fv -= 0.5 * RHO_W * 0.6 * LT * v * Math.abs(v);
    u += (Fu / (1.05 * m)) * dt;
    v += (Fv / (1.8 * m)) * dt;
    if (!down) {
      // Off the bottom: the wind's and waves' push sets her over the ground (her drift), not through the
      // log: stopped and blown astern she is not making way. Once she has way on, or no anchor is
      // cleared away, the drift dies away; the sideways part always does.
      if (env1 === 0) u *= Math.exp(-dt / 30);
      v *= Math.exp(-dt / 60);
    }
    dv[0] = u * hx + v * hy; dv[1] = u * hy - v * hx;
    own.e += dv[0] * dt; own.n += dv[1] * dt;
    // Her drift over the ground carries the cable's share too, so the log, the SOG and the replay see it
    // (stepOwnShip sets the drift afresh every step).
    const drift = own.drift ?? (own.drift = [0, 0]);
    drift[0] += dv[0]; drift[1] += dv[1];
    // The cable's turning moment swings her about her own yaw (the steering model damps its rate of
    // turn hard at no way, which would hold her across the wind for an hour).
    const Iz = 1.2 * m * (0.25 * L) ** 2;
    yaw += (N / Iz - yaw / 60) * dt;
    if (!down) yaw *= Math.exp(-dt / 10);
    own.heading = (((own.heading + (yaw * dt) / RAD) % 360) + 360) % 360;

    // Brought up: the cable checked at its length, and her held still over the ground. Working the held
    // cable (paying out, walking, heaving) ends it, and the next bring-up is the reference again: its
    // position and time for the berth, the scope and the hold, and the anchor watch from there.
    if (api.broughtUp) {
      const a = list.find((x) => x.held);
      if (!a || a.state !== 'down' || a.gear !== 'brake') {
        api.broughtUp = false; api.watch = null; api.dragging = false; stillFor = 0;
        if (a) a.held = null;
      } else {
        const moved = Math.hypot(a.e - a.held.e, a.n - a.held.n);
        log.maxDrag = Math.max(log.maxDrag, moved);
        api.dragging = moved >= ANCHOR_GUIDE.dragM;
        if (a.out > a.held.out + 1) { a.held.out = a.out; api.watch.r = horizontalReach(a) + xB + 0.1 * a.out; }
      }
    }
    const held = list.find((a) => a.state === 'down' && a.gear === 'brake');
    if (held && !api.broughtUp) {
      stillFor = sog() < 0.15 * KN ? stillFor + dt : 0;
      if (stillFor >= ANCHOR_GUIDE.broughtUpS && held.out > depthHere(held.e, held.n) + hawseH) {
        api.broughtUp = true; held.held = { e: held.e, n: held.n, t, out: held.out };
        log.broughtUp = { t, side: held.side, out: held.out, depth: depthHere(held.e, held.n), e: held.e, n: held.n };
        log.bringUps++;
        const hawseToBridge = xB;
        api.watch = { e: held.e, n: held.n, r: horizontalReach(held) + hawseToBridge + 0.1 * held.out, side: held.side };
        own.status = 'anchored';
        note(`Forecastle: brought up, ${fmtSh(held.out)} in the water, cable leading ${held.lead} o'clock.`);
      }
    } else if (!held) stillFor = 0;
    // At anchor until no anchor is on the bottom: weighing one with the other still down, she is at anchor.
    if (own.status === 'anchored' && !down) own.status = own.underwayStatus ?? 'underway';
  }

  function horizontalReach(a) {
    const h = depthHere(a.e, a.n) + hawseH;
    return Math.sqrt(Math.max(0, a.out * a.out - h * h));
  }

  function home(a) {
    a.out = 0; a.z = 0; a.state = 'housing'; a.gear = 'brake'; a.at = clock() + ANCHOR_GUIDE.secureS;
    say(`Forecastle: ${sideName(a.side).toLowerCase()} anchor home.`);
  }

  /** What the forecastle can tell the bridge now, per anchor. */
  function report() {
    return list.map((a) => ({
      side: a.side, name: sideName(a.side), state: a.state, gear: a.gear, out: a.out, shackles: a.out / SHACKLE,
      weight: a.weight, lead: a.lead, upAndDown: a.upAndDown, stalled: a.stalled, tension: a.H, holding: a.P
    }));
  }

  return api;
}

/** The drill's berth: depths it may lie in (m, the deepest also by her cable), and how far it is looked
 *  for from her start (nm). Guide. */
export const BERTH_DEPTH = Object.freeze([12, 40]);
export const BERTH_SEARCH_NM = 4;

/**
 * The anchor berth for the drill: the centre of the nearest charted anchorage within BERTH_SEARCH_NM in
 * the berth's depths (to the depth her cable suits, `maxDepth`), or else the nearest open water, ahead of her first, in the berth's
 * depths. Either way with room to swing: within `swing(depth)` metres of the centre (the berth, her
 * cable's reach and her length) no land, and at least `keel` metres of water everywhere. Never in the
 * traffic lanes or a narrow channel (Rules 9(g), 10(g)): `inLanes(e, n)` says where those are (with
 * the lane guide's margin, wider than any swing), and on the chart (`onChart`).
 * @returns {{e:number, n:number, r:number, depth:number, name:string} | null} null when there is none
 */
export function pickBerth(area, own, depthAt, isLand, {
  inLanes = () => false, maxDepth = BERTH_DEPTH[1], onChart = () => true, swing = () => 500, keel = 0
} = {}) {
  const deep = (e, n) => Math.max(0, -depthAt(e, n));
  // On the chart with a kilometre to spare: beyond its grid the soundings only repeat its edge.
  const charted = (e, n) => onChart(e - 1000, n - 1000) && onChart(e + 1000, n + 1000);
  // The swing circle: three rings of 16 bearings, every point afloat with `keel` under her.
  const roomToSwing = (e, n, d) => {
    const R = swing(d);
    for (let ring = 1; ring <= 3; ring++) {
      const r = (R * ring) / 3;
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        const x = e + Math.sin(a) * r, y = n + Math.cos(a) * r;
        if (isLand(x, y) || deep(x, y) < keel || !onChart(x, y)) return false;
      }
    }
    return true;
  };
  const fits = (e, n, d, least) => d >= least && d >= keel && d <= maxDepth + 0.5 && !isLand(e, n)
    && !inLanes(e, n) && charted(e, n) && roomToSwing(e, n, d);
  let best = null;
  for (const a of area.chart?.anchorages ?? []) {
    const r = a.ring;
    if (!(r?.length >= 6)) continue;
    let e = 0, n = 0;
    for (let k = 0; k < r.length; k += 2) { e += r[k]; n += r[k + 1]; }
    e /= r.length / 2; n /= r.length / 2;
    const d = deep(e, n), far = Math.hypot(e - own.e, n - own.n);
    if (far > BERTH_SEARCH_NM * 1852 || !fits(e, n, d, BERTH_DEPTH[0])) continue;
    if (!best || far < best.far) best = { e, n, depth: d, far, name: a.name ?? 'the anchorage' };
  }
  if (!best) {
    // Rings round her start, a tenth of a mile apart with points at most 150 m apart on each: the
    // nearest ring with a berth that fits, and on it the bearing most nearly ahead of her.
    const h = own.heading * RAD;
    for (let nm = 0.5; nm <= BERTH_SEARCH_NM + 1e-9 && !best; nm += 0.1) {
      const rM = nm * 1852, count = Math.max(24, Math.ceil((2 * Math.PI * rM) / 150));
      let pick = null;
      for (let k = 0; k < count; k++) {
        const b = h + (k * 2 * Math.PI) / count;
        const ahead = Math.cos(b - h);
        if (pick && ahead <= pick.ahead) continue;
        const e = own.e + Math.sin(b) * rM, n = own.n + Math.cos(b) * rM;
        if (!fits(e, n, deep(e, n), BERTH_DEPTH[0])) continue;
        pick = { e, n, depth: deep(e, n), ahead, name: 'the anchor berth' };
      }
      best = pick;
    }
  }
  return best && { e: Math.round(best.e), n: Math.round(best.n), r: ANCHOR_GUIDE.berthM, depth: Math.round(best.depth), name: best.name };
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * The debrief's rows for the anchoring: empty when no anchor went down and there was no drill.
 * @param {ReturnType<typeof createAnchors>} anchors
 * @param {{berth?:{e:number,n:number,r:number,name?:string}|null, drill?:boolean}} [opts]
 */
export function anchorRows(anchors, opts = {}) {
  if (!anchors) return [];
  const rows = [];
  const used = Object.values(anchors.anchors).filter((a) => a.letGo || a.walked);
  if (!used.length && !opts.drill) return rows;
  const name = (side) => (side < 0 ? 'Port' : 'Starboard');
  for (const a of used) {
    if (!a.letGo) continue;
    rows.push({
      id: `anchor-sog-${a.side < 0 ? 'port' : 'stbd'}`,
      label: `${name(a.side)} anchor let go with little way over the ground (guide: ${ANCHOR_GUIDE.letGoKn} kn or less)`,
      pass: a.letGo.sogKn <= ANCHOR_GUIDE.letGoKn,
      value: `${a.letGo.sogKn.toFixed(1)} kn`,
      at: a.letGo.t
    });
    if (a.letGo.depth > ANCHOR_GUIDE.walkBackDepth) rows.push({
      id: `anchor-walk-${a.side < 0 ? 'port' : 'stbd'}`,
      label: `Walked back to near the bottom before letting go in deep water (guide: deeper than ${ANCHOR_GUIDE.walkBackDepth} m)`,
      pass: a.letGo.walked,
      value: a.letGo.walked ? `Walked back, ${Math.round(a.letGo.depth)} m`
        : a.letGo.fromZ > 0 ? `Let go ${Math.round(a.letGo.depth - a.letGo.fromZ)} m above the bottom in ${Math.round(a.letGo.depth)} m`
        : `Let go from the hawse in ${Math.round(a.letGo.depth)} m`,
      at: a.letGo.t
    });
  }
  const b = anchors.log.broughtUp;
  if (b) {
    const guide = anchors.scopeGuide(b.depth);
    const [k, c] = ANCHOR_GUIDE.scope[anchors.sea] ?? ANCHOR_GUIDE.scope.moderate;
    rows.push({
      id: 'anchor-scope', label: `Cable for the depth and the weather (guide in this sea: ${k}D + ${c} m, ${fmtSh(guide)} here${guide >= anchors.gear.cableM ? ', all she has' : ''})`,
      pass: b.out >= guide - SHACKLE / 2,
      value: `${fmtSh(b.out)} (${Math.round(b.out)} m) in ${Math.round(b.depth)} m`,
      at: b.t
    });
    if (opts.berth) {
      const d = Math.hypot(b.e - opts.berth.e, b.n - opts.berth.n);
      rows.push({
        id: 'anchor-berth', label: `Anchor in the berth (guide: within ${opts.berth.r} m of the centre of ${opts.berth.name ?? 'the berth'})`,
        pass: d <= opts.berth.r, value: `${Math.round(d)} m off`, at: b.t
      });
    }
    rows.push({
      id: 'anchor-held', label: `The anchor held (guide: dragged less than ${ANCHOR_GUIDE.dragM} m)`,
      pass: anchors.log.maxDrag < ANCHOR_GUIDE.dragM,
      value: anchors.log.maxDrag < ANCHOR_GUIDE.dragM ? 'Held' : `Dragged ${Math.round(anchors.log.maxDrag)} m`,
      at: b.t
    });
  } else {
    rows.push({ id: 'anchor-brought-up', label: 'Brought up at anchor', pass: opts.drill ? false : null, value: 'Not brought up', at: null });
  }
  for (const l of anchors.log.lost) rows.push({
    id: `anchor-lost-${l.side < 0 ? 'port' : 'stbd'}`, label: `${name(l.side)} anchor and cable kept`,
    pass: false, value: `Anchor and ${fmtSh(l.m)} of cable lost`, at: l.t
  });
  for (const a of used) {
    if (a.heaveFrom && a.aweighAt != null) rows.push({
      id: `anchor-heave-${a.side < 0 ? 'port' : 'stbd'}`, label: `${name(a.side)} anchor hove up to aweigh`,
      pass: null, value: `${fmtSh(a.heaveFrom.out)} in ${mmss(a.aweighAt - a.heaveFrom.t)}`, at: a.aweighAt
    });
  }
  return rows;
}
