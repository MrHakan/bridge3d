/**
 * The compass error by the sun's azimuth: the sun placed from the date, the time and her position, and the
 * drill that finds the gyro's error with it, writes it in the compass error book and corrects the gyro.
 *
 * Checking the compass error once a watch and after each large alteration is a routine duty of the
 * officer of the watch. The drill gives her gyro a steady error of a few tenths to a few degrees, high
 * or low, and starts the run with the sun low enough to take its bearing on the azimuth circle (the
 * morning or the afternoon, by seed). The officer takes the sun's bearing by the gyro, its true
 * azimuth comes as from the almanac or the ECDIS, and the difference is the error: HIGH when the gyro
 * reads more than true. He enters it in the book and sets it on the gyro's correction, which feeds the
 * autopilot and every repeater.
 *
 * The sun: NOAA's low-precision solar position (the declination and the equation of time from Meeus'
 * mean elements), well under 0.01° in azimuth for this century. Refraction is left out: it lifts the
 * sun, it does not move its azimuth.
 *
 * Two more ways (`mode`), each with the standard (magnetic) compass's bearing too:
 *   - amplitude: the run starts a few minutes before sunrise or sunset, on the open sea; she takes the sun's
 *     bearing as its centre stands on the celestial horizon ("its lower limb is approximately two thirds of a
 *     diameter above the visible horizon": Bowditch, The American Practical Navigator, 2024 ed., vol. 1
 *     §2017), and its true bearing is its amplitude, sin A = sin dec / cos lat (js/celestial.js);
 *   - polaris: at night, the Pole Star's bearing; its true azimuth from the almanac's place of the star.
 * There the sun and the star come from the almanac (js/almanac.js), as the declination she works with.
 * The standard compass reads true less the variation (this exercise's, a few degrees east or west, not the
 * chart's) and the deviation off the deviation card in the owner's compass observation app (MrHakan/
 * SHIP-STUFF, `COMPASS ERROR CALCULATOR/public/deviation.js`, a standard compass's card of 2026, indexed by
 * the ship's head by that compass); the compass error is the variation and the deviation together, E +.
 *
 * Kept free of the DOM so node tests can run it. The error range, the sun's altitude band and the
 * tolerances are this exercise's guides.
 */

import { norm360 } from './colreg/navigation.js';
import { altAz, amplitude, amplitudeBearing, amplitudeWords, sextantAltitude, SEMI_DIAMETER } from './celestial.js';
import { sunTime } from './celestial-drill.js';

export const COMPASS_DRILLS = Object.freeze({
  off: 'Off',
  sun: "On: find the gyro error by the sun's azimuth",
  amplitude: "Amplitude: the sun's bearing as it rises or sets, gyro and standard compass (open sea)",
  polaris: "Polaris: the Pole Star's bearing at night, gyro and standard compass"
});

/**
 * The standard compass's deviation card (°, E +) by the ship's head by that compass, 0° to 360° in 10°
 * steps, as the owner's compass observation app has it (SHIP-STUFF deviation.js); read between the steps
 * in a straight line.
 */
export const DEVIATION_CARD = Object.freeze([
  2.5, 2.1, 1.6, 1.2, 0.7, 0.2, -0.3, -0.9, -1.4,
  -2.0, -1.6, -1.1, -0.7, -0.2, -0.1, -0.3, -0.6, -0.8,
  -1.0, -0.9, -0.8, -0.7, -0.6, -0.2, 0.5, 1.2, 1.8,
  2.5, 2.1, 1.6, 1.2, 0.7, 0.7, 1.2, 1.6, 2.1,
  2.5
]);

/** The deviation (°, E +) on the ship's head `head` (° by the standard compass), off the card. */
export function deviationAt(head) {
  const h = norm360(head), i = Math.floor(h / 10), f = (h - i * 10) / 10;
  return DEVIATION_CARD[i] + (DEVIATION_CARD[i + 1] - DEVIATION_CARD[i]) * f;
}

/**
 * The ship's head by the standard compass for her true head `trueHead` and the variation `variation` (°, E +):
 * the deviation is read off the card by the compass head, so worked a few times (as the owner's app does).
 * @returns {{head: number, dev: number}}
 */
export function compassHead(trueHead, variation) {
  const mag = norm360(trueHead - variation);
  let head = mag;
  for (let k = 0; k < 5; k++) head = norm360(mag - deviationAt(head));
  return { head, dev: deviationAt(head) };
}

export const COMPASS_GUIDE = Object.freeze({
  /** The gyro's steady error (°): this much either way, in tenths. */
  errMin: 0.3, errMax: 3,
  /** The sun's altitude when the run starts (°): low enough for the azimuth circle. */
  altMin: 12, altMax: 24,
  /** The error found within this much of the gyro's (°), named right. */
  findDeg: 0.3,
  /** The error checked within this time (s) of the start. */
  checkS: 15 * 60,
  /** The gyro left within this much of true by the correction (°). */
  leftDeg: 0.2,
  /** The azimuth circle reads to this (°). */
  readDeg: 0.1,
  /** The standard compass's azimuth mirror reads to this (°). */
  magReadDeg: 0.5,
  /** The standard compass's error found within this (°), named right (E or W). */
  magDeg: 0.5,
  /** This exercise's variation (°): this much east or west. */
  varMin: 0.5, varMax: 6,
  /** Amplitude: the run starts this long (s) before the sun's centre is on the celestial horizon. */
  ampLeadS: 6 * 60,
  /** Amplitude: the bearing taken with the sun's centre within this (°) of the celestial horizon. */
  ampAltDeg: 0.25,
  /** Polaris: the run starts with the sun this far (°) under the horizon in the evening. */
  polarisSun: -12,
  /** Polaris: high enough to take (°); in low latitudes it is too near the horizon, in the south not seen. */
  polarisMin: 5
});

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const deg = (a) => `${norm360(a).toFixed(1).padStart(5, '0')}°`;
const utc = (s) => new Date(Math.round(s) * 1000).toISOString().slice(11, 19);
const round1 = (x) => Math.round(x * 10) / 10;
const dm1 = (x) => { const a = Math.abs(x); let d = Math.floor(a), m = Math.round((a - d) * 600) / 10; if (m >= 60) { d += 1; m = 0; } return `${d}°${m.toFixed(1).padStart(4, '0')}′`; };

/**
 * The sun's true azimuth and altitude (°) at `ms` (ms since 1970, UTC) seen from `lat`, `lon` (°, east +).
 * @returns {{az: number, alt: number, dec: number}}
 */
export function sunPosition(ms, lat, lon) {
  const T = (ms / DAY_MS + 2440587.5 - 2451545) / 36525;
  const L0 = norm360(280.46646 + T * (36000.76983 + T * 0.0003032));
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * RAD) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const dec = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan(eps * RAD / 2) ** 2;
  const eot = 4 / RAD * (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD) + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD));
  const minutes = ((ms % DAY_MS) + DAY_MS) % DAY_MS / 60000;
  const ha = ((minutes + eot + 4 * lon) / 4 - 180) * RAD;
  const phi = lat * RAD;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha)) / RAD;
  const az = norm360(Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) / RAD + 180);
  return { az, alt, dec: dec / RAD };
}

/**
 * The seconds of `date0`'s UTC day when the sun stands at `alt` (°) and climbing (`am`) or sinking, at
 * `lat`, `lon`; or null if it never does that day.
 */
export function sunAt(date0, lat, lon, alt, am) {
  const day = Date.parse(`${date0}T00:00:00Z`);
  let found = null, a = sunPosition(day, lat, lon).alt;
  for (let m = 1; m <= 1440; m++) {
    const b = sunPosition(day + m * 60000, lat, lon).alt;
    if ((a - alt) * (b - alt) <= 0 && a !== b && (b > a) === am) {
      found = Math.round((m - 1) * 60 + 60 * (alt - a) / (b - a));
      if (am) break;
    }
    a = b;
  }
  return found !== null && found < 86400 ? found : null;
}

/** The sun's greatest altitude (°) on `date0` at `lat`, `lon`, to a few hundredths. */
function noonAlt(date0, lat, lon) {
  const day = Date.parse(`${date0}T00:00:00Z`);
  let best = -90;
  for (let m = 0; m < 1440; m += 5) best = Math.max(best, sunPosition(day + m * 60000, lat, lon).alt);
  return best;
}

/**
 * The drill: the gyro's steady error, the run's start (UTC, with the sun low; or just before the sun rises or
 * sets; or at night for Polaris), the observations, the book and its debrief.
 * @param {{drill?: boolean, mode?: string, rng?: () => number, date0?: string, lat?: number, lon?: number, eyeM?: number, guide?: typeof COMPASS_GUIDE}} [o]
 */
export function createCompassCheck({ drill = false, mode = 'sun', rng = Math.random, date0 = new Date().toISOString().slice(0, 10), lat = 0, lon = 0, eyeM = 20, guide = COMPASS_GUIDE } = {}) {
  const G = guide;
  const kind = mode === 'amplitude' || mode === 'polaris' ? mode : 'sun';
  const size = round1(G.errMin + rng() * (G.errMax - G.errMin)), high = rng() < 0.5;
  const am = rng() < 0.5, want = G.altMin + rng() * (G.altMax - G.altMin);
  // The exercise's variation (drawn after the sun's, so a seed gives the same sun drill as before).
  const variation = round1((G.varMin + rng() * (G.varMax - G.varMin)) * (rng() < 0.5 ? 1 : -1));
  let at = null, rising = am;
  if (drill && kind === 'sun') {
    // A winter's day in high latitudes may not lift the sun that far: then a little under its noon height.
    const alt = Math.min(want, noonAlt(date0, lat, lon) - 3);
    at = alt >= 5 ? sunAt(date0, lat, lon, alt, am) ?? sunAt(date0, lat, lon, alt, !am) : null;
  } else if (drill && kind === 'amplitude') {
    // The sun's centre on the celestial horizon (true altitude 0°), rising or setting by seed; either if the
    // day has only one of them in its UTC hours.
    let t = sunTime(date0, lat, lon, 0, am);
    if (t === null) { rising = !am; t = sunTime(date0, lat, lon, 0, rising); }
    at = t === null ? null : t - G.ampLeadS;
  } else if (drill && kind === 'polaris' && lat >= G.polarisMin) {
    at = sunTime(date0, lat, lon, G.polarisSun, false) ?? sunTime(date0, lat, lon, -8, false);
  }
  const on = drill && at !== null;
  const day = Date.parse(`${date0}T00:00:00Z`);
  const c = {
    drill: on,
    mode: on ? kind : 'off',
    date0,
    /** The gyro's steady error (°, + high: it reads more than true). */
    err: drill ? (high ? size : -size) : 0,
    /** The run's start, seconds of the day UTC, with the sun low; or null (the exercise's own). */
    utc0: at,
    am: kind === 'amplitude' ? rising : am,
    /** The variation (°, + east) and her height of eye (m), for the standard compass and the sun's limb. */
    variation, eyeM,
    /** The sun's (or Polaris's) bearings taken: when (s), the gyro bearing and the true azimuth (°), the altitude. */
    obs: [],
    /** The compass error book: when (s), the error (°, + high), the observation it rests on. */
    book: [],
    /** The correction set on the gyro (°, + high): the gyro reads her heading less this. */
    corr: 0,
    /** ms since 1970 at the run's `time` (s), from the run's UTC `utc0`. */
    msAt(time, utc0 = c.utc0 ?? 0) { return day + (utc0 + time) * 1000; },
    /**
     * The sun at the run's `time` (s): the almanac's with the amplitude or Polaris, else `sunPosition`'s. With the
     * amplitude its `alt` is where she sees its centre over the sea horizon (refraction and dip), for the 3D sky.
     */
    sunAt(time, utc0, latNow, lonNow) {
      if (c.mode === 'amplitude' || c.mode === 'polaris') {
        const p = altAz('Sun', c.msAt(time, utc0), latNow, lonNow);
        const alt = c.mode === 'amplitude' && p.hc > -2 ? sextantAltitude('Sun', p.hc, { eyeM: c.eyeM }) + SEMI_DIAMETER.Sun / 60 : p.hc;
        return { az: p.zn, alt, dec: p.dec };
      }
      return sunPosition(day + (utc0 + time) * 1000, latNow, lonNow);
    },
    /**
     * The sun's lower limb above her visible horizon (in its diameters) at the run's `time`: what she sees as
     * it rises or sets (refraction, dip, its semi-diameter). Negative when it is under.
     */
    limbAbove(time, utc0, latNow, lonNow) {
      const p = altAz('Sun', c.msAt(time, utc0), latNow, lonNow);
      return sextantAltitude('Sun', p.hc, { eyeM: c.eyeM }) * 60 / (2 * SEMI_DIAMETER.Sun);
    },
    /**
     * Takes the bearing on the azimuth circle: the gyro's reading of it (to 0.1°), the standard compass's
     * (to 0.5°, with the amplitude and Polaris) and its true bearing (as from the almanac or the ECDIS; worked
     * from the amplitude), or why not. `gyroErr` the gyro's error now (°); `head` her true heading (°).
     */
    observe(time, { utc0, lat: la, lon: lo, gyroErr, head = 0, clear = true }) {
      if (!c.drill) return null;
      if (c.mode === 'sun') {
        const sun = c.sunAt(time, utc0, la, lo);
        if (!clear || sun.alt < 1) return { at: time, why: sun.alt < 1 ? 'The sun is below the horizon.' : 'The sun is hidden.' };
        const read = Math.round(norm360(sun.az + gyroErr) / G.readDeg) * G.readDeg;
        const o = { at: time, utcS: utc0 + time, gyro: norm360(read), az: round1(sun.az), alt: Math.round(sun.alt) };
        c.obs.push(o);
        return o;
      }
      const ms = c.msAt(time, utc0);
      const body = c.mode === 'polaris' ? 'Polaris' : 'Sun';
      const p = altAz(body, ms, la, lo);
      if (!clear) return { at: time, why: `${body === 'Sun' ? 'The sun' : 'Polaris'} is hidden.` };
      let extra;
      if (body === 'Sun') {
        const limb = c.limbAbove(time, utc0, la, lo);
        if (limb < 0) return { at: time, why: 'The sun is below the horizon.' };
        const a = amplitude(la, p.dec);
        if (a === null) return { at: time, why: 'The sun neither rises nor sets here today.' };
        // The amplitude worked from her latitude and the declination at the second (the almanac's).
        extra = { limb: round1(limb), dec: p.dec, lat: la, amp: a, rising: c.am, worked: amplitudeBearing(la, p.dec, c.am) };
      } else {
        if (altAz('Sun', ms, la, lo).hc > -6) return { at: time, why: 'Polaris is not seen yet: wait for the dark.' };
        extra = { worked: p.zn };
      }
      const ch = compassHead(head, c.variation);
      const read = Math.round(norm360(p.zn + gyroErr) / G.readDeg) * G.readDeg;
      const mag = Math.round(norm360(p.zn - c.variation - ch.dev) / G.magReadDeg) * G.magReadDeg;
      const o = {
        at: time, utcS: utc0 + time, body, gyro: norm360(read), compass: norm360(mag), az: p.zn, hc: p.hc, alt: Math.round(p.hc),
        head: norm360(head), compassHead: Math.round(ch.head), dev: ch.dev, magErr: c.variation + ch.dev, ...extra
      };
      c.obs.push(o);
      return o;
    },
    /**
     * An entry in the compass error book: the gyro error (°, + high) and, with the amplitude and Polaris, the
     * standard compass's error (°, + east). Kept against the last observation.
     */
    enter(time, error, mag = null) {
      if (!c.drill || !Number.isFinite(error) || !c.obs.length) return false;
      if (c.mode !== 'sun' && !Number.isFinite(mag)) return false;
      const o = c.obs.at(-1);
      const e = { at: time, error: round1(error), obs: o };
      if (c.mode !== 'sun') { e.mag = round1(mag); e.dev = round1(mag - c.variation); }
      c.book.push(e);
      return true;
    },
    /** The correction on the gyro (°, + high), to 0.1°, within ±10°. */
    setCorr(v) {
      c.corr = round1(Math.max(-10, Math.min(10, v)));
      return c.corr;
    },
    /** The gyro's steady error left after the correction (°, + high). */
    get left() { return round1(c.err - c.corr); }
  };
  return c;
}

/** An error in words: 1.5° HIGH, 0.4° LOW, 0.0°. */
export function errorWords(x) {
  const v = round1(x);
  return v === 0 ? '0.0°' : `${Math.abs(v).toFixed(1)}° ${v > 0 ? 'HIGH' : 'LOW'}`;
}

/** A compass error, a variation or a deviation in words: 1.5° E, 0.4° W, 0.0°. */
export function eastWest(x) {
  const v = round1(x);
  return v === 0 ? '0.0°' : `${Math.abs(v).toFixed(1)}° ${v > 0 ? 'E' : 'W'}`;
}

/** An observation in words, for the panel and the log. */
export function observationLine(o) {
  if (!o) return '';
  if (o.why) return o.why;
  if (!o.body) return `${utc(o.utcS)} UTC: the sun by the gyro ${deg(o.gyro)}, its true azimuth ${deg(o.az)}, altitude ${o.alt}°.`;
  const seen = `by the gyro ${deg(o.gyro)}, by the standard compass ${deg(o.compass)} (ship's head ${String(o.compassHead).padStart(3, '0')}° C)`;
  if (o.body === 'Polaris') return `${utc(o.utcS)} UTC: Polaris ${seen}; its true azimuth ${deg(o.worked)} (the almanac), altitude ${o.alt}°.`;
  const lat = `${dm1(o.lat)}${o.lat < 0 ? 'S' : 'N'}`, dec = `${o.dec < 0 ? 'S' : 'N'} ${dm1(o.dec)}`;
  return `${utc(o.utcS)} UTC: the sun ${seen}, its lower limb ${o.limb.toFixed(1)} of a diameter above the horizon. Dec ${dec}, lat ${lat}: amplitude ${amplitudeWords(o.amp, o.rising)}, true ${deg(o.worked)}.`;
}

/** The briefing's task for the drill. */
export function compassTask(c) {
  if (!c?.drill) return '';
  if (c.mode === 'amplitude') {
    return `Find the gyro and the standard compass errors by the sun's amplitude as it ${c.am ? 'rises' : 'sets'}: take its bearing with its centre on the celestial horizon (the lower limb about two thirds of a diameter above the visible horizon), work its true bearing from the amplitude (sin A = sin dec / cos lat), enter both errors in the compass error book (the variation is ${eastWest(c.variation)}), and set the gyro's correction.`;
  }
  if (c.mode === 'polaris') {
    return `Find the gyro and the standard compass errors by Polaris: take its bearing, compare it with its true azimuth from the almanac, enter both errors in the compass error book (the variation is ${eastWest(c.variation)}), and set the gyro's correction.`;
  }
  return "Find the gyro error by the sun's azimuth: take the sun's bearing on the azimuth circle, compare it with its true azimuth, enter the error (HIGH or LOW) in the compass error book, and set it on the gyro's correction.";
}

/** The debrief's rows for the drill. */
export function compassRows(c, { over = false } = {}) {
  if (!c?.drill) return [];
  const G = COMPASS_GUIDE, first = c.book[0] ?? null;
  const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const right = first && Math.abs(first.error - c.err) <= G.findDeg + 1e-9 && Math.sign(first.error) === Math.sign(c.err);
  const by = c.mode === 'amplitude' ? "the sun's amplitude" : c.mode === 'polaris' ? 'Polaris' : "the sun's azimuth";
  const rows = [
    {
      id: 'compass-found', label: `Gyro error found by ${by} (within ${G.findDeg}°, HIGH or LOW right)`,
      pass: first ? !!right : over ? false : null,
      value: `${first ? `Entered ${errorWords(first.error)} at ${mmss(first.at)}` : 'Not entered'}; her gyro's error ${errorWords(c.err).toLowerCase()}`,
      at: first?.at ?? null
    },
    {
      id: 'compass-time', label: `Compass error checked within ${G.checkS / 60} min`,
      pass: first ? first.at <= G.checkS : over ? false : null,
      value: first ? `At ${mmss(first.at)}` : 'Not checked', at: first?.at ?? null
    }
  ];
  if (c.mode !== 'sun') {
    const want = first ? first.obs.magErr : null;
    const ok = first && Math.abs(first.mag - want) <= G.magDeg + 1e-9 && (Math.abs(want) < 0.05 || Math.sign(first.mag) === Math.sign(want));
    rows.push({
      id: 'compass-mag', label: `Standard compass error found (within ${G.magDeg}°, E or W right), and its deviation`,
      pass: first ? !!ok : over ? false : null,
      value: first ? `Entered ${eastWest(first.mag)} (deviation ${eastWest(first.dev)} on ${String(first.obs.compassHead).padStart(3, '0')}° C); it was ${eastWest(want)}: variation ${eastWest(c.variation)}, deviation ${eastWest(first.obs.dev)}` : 'Not entered',
      at: first?.at ?? null
    });
  }
  if (c.mode === 'amplitude') {
    const o = first?.obs ?? null, onIt = o && Math.abs(o.hc) <= G.ampAltDeg + 1e-9;
    rows.push({
      id: 'compass-horizon', label: `Bearing taken with the sun's centre on the celestial horizon (within ${G.ampAltDeg}°: its lower limb about two thirds of a diameter up)`,
      pass: o ? !!onIt : over ? false : null,
      value: o ? `The centre ${Math.abs(o.hc).toFixed(2)}° ${o.hc >= 0 ? 'above' : 'below'} it, the lower limb ${o.limb.toFixed(1)} of a diameter above the visible horizon; true bearing then ${deg(o.az)}, by the amplitude ${deg(o.worked)}` : 'No bearing in the book',
      at: first?.at ?? null
    });
  }
  rows.push({
    id: 'compass-corr', label: `Gyro corrected: within ${G.leftDeg}° of true`,
    pass: Math.abs(c.left) <= G.leftDeg + 1e-9 ? true : over ? false : null,
    value: `Correction ${errorWords(c.corr).toLowerCase()}; the gyro now ${errorWords(c.left).toLowerCase()}`, at: null
  });
  return rows;
}
