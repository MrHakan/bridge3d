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
 * Kept free of the DOM so node tests can run it. The error range, the sun's altitude band and the
 * tolerances are this exercise's guides.
 */

import { norm360 } from './colreg/navigation.js';

export const COMPASS_DRILLS = Object.freeze({ off: 'Off', sun: "On: find the gyro error by the sun's azimuth" });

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
  readDeg: 0.1
});

const RAD = Math.PI / 180;
const DAY_MS = 86400000;
const deg = (a) => `${norm360(a).toFixed(1).padStart(5, '0')}°`;
const utc = (s) => new Date(Math.round(s) * 1000).toISOString().slice(11, 19);
const round1 = (x) => Math.round(x * 10) / 10;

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
 * The drill: the gyro's steady error, the run's start (UTC, with the sun low), the observations, the
 * book and its debrief.
 * @param {{drill?: boolean, rng?: () => number, date0?: string, lat?: number, lon?: number, guide?: typeof COMPASS_GUIDE}} [o]
 */
export function createCompassCheck({ drill = false, rng = Math.random, date0 = new Date().toISOString().slice(0, 10), lat = 0, lon = 0, guide = COMPASS_GUIDE } = {}) {
  const G = guide;
  const size = round1(G.errMin + rng() * (G.errMax - G.errMin)), high = rng() < 0.5;
  const am = rng() < 0.5, want = G.altMin + rng() * (G.altMax - G.altMin);
  // A winter's day in high latitudes may not lift the sun that far: then a little under its noon height.
  const alt = drill ? Math.min(want, noonAlt(date0, lat, lon) - 3) : want;
  const at = drill && alt >= 5 ? sunAt(date0, lat, lon, alt, am) ?? sunAt(date0, lat, lon, alt, !am) : null;
  const c = {
    drill: drill && at !== null,
    date0,
    /** The gyro's steady error (°, + high: it reads more than true). */
    err: drill ? (high ? size : -size) : 0,
    /** The run's start, seconds of the day UTC, with the sun low; or null (the exercise's own). */
    utc0: at,
    am,
    /** The sun's bearings taken: when (s), the gyro bearing and the true azimuth (°), the altitude. */
    obs: [],
    /** The compass error book: when (s), the error (°, + high), the observation it rests on. */
    book: [],
    /** The correction set on the gyro (°, + high): the gyro reads her heading less this. */
    corr: 0,
    /** The sun at the run's `time` (s), as `sunPosition` gives it; `utc0` the run's (the drill's, or the exercise's). */
    sunAt(time, utc0, latNow, lonNow) {
      return sunPosition(Date.parse(`${date0}T00:00:00Z`) + (utc0 + time) * 1000, latNow, lonNow);
    },
    /**
     * Takes the sun's bearing on the azimuth circle: the gyro's reading of it (to 0.1°) and its true
     * azimuth (as from the almanac or the ECDIS), or why not. `gyroErr` the gyro's error now (°).
     */
    observe(time, { utc0, lat: la, lon: lo, gyroErr, clear = true }) {
      if (!c.drill) return null;
      const sun = c.sunAt(time, utc0, la, lo);
      if (!clear || sun.alt < 1) return { at: time, why: sun.alt < 1 ? 'The sun is below the horizon.' : 'The sun is hidden.' };
      const read = Math.round(norm360(sun.az + gyroErr) / G.readDeg) * G.readDeg;
      const o = { at: time, utcS: utc0 + time, gyro: norm360(read), az: round1(sun.az), alt: Math.round(sun.alt) };
      c.obs.push(o);
      return o;
    },
    /** An entry in the compass error book: the error (°, + high). Kept against the last observation. */
    enter(time, error) {
      if (!c.drill || !Number.isFinite(error) || !c.obs.length) return false;
      c.book.push({ at: time, error: round1(error), obs: c.obs.at(-1) });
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

/** An observation in words, for the panel and the log. */
export function observationLine(o) {
  if (!o) return '';
  if (o.why) return o.why;
  return `${utc(o.utcS)} UTC: the sun by the gyro ${deg(o.gyro)}, its true azimuth ${deg(o.az)}, altitude ${o.alt}°.`;
}

/** The briefing's task for the drill. */
export function compassTask(c) {
  if (!c?.drill) return '';
  return "Find the gyro error by the sun's azimuth: take the sun's bearing on the azimuth circle, compare it with its true azimuth, enter the error (HIGH or LOW) in the compass error book, and set it on the gyro's correction.";
}

/** The debrief's rows for the drill. */
export function compassRows(c, { over = false } = {}) {
  if (!c?.drill) return [];
  const G = COMPASS_GUIDE, first = c.book[0] ?? null;
  const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const right = first && Math.abs(first.error - c.err) <= G.findDeg + 1e-9 && Math.sign(first.error) === Math.sign(c.err);
  return [
    {
      id: 'compass-found', label: `Gyro error found by the sun's azimuth (within ${G.findDeg}°, HIGH or LOW right)`,
      pass: first ? !!right : over ? false : null,
      value: `${first ? `Entered ${errorWords(first.error)} at ${mmss(first.at)}` : 'Not entered'}; her gyro's error ${errorWords(c.err).toLowerCase()}`,
      at: first?.at ?? null
    },
    {
      id: 'compass-time', label: `Compass error checked within ${G.checkS / 60} min`,
      pass: first ? first.at <= G.checkS : over ? false : null,
      value: first ? `At ${mmss(first.at)}` : 'Not checked', at: first?.at ?? null
    },
    {
      id: 'compass-corr', label: `Gyro corrected: within ${G.leftDeg}° of true`,
      pass: Math.abs(c.left) <= G.leftDeg + 1e-9 ? true : over ? false : null,
      value: `Correction ${errorWords(c.corr).toLowerCase()}; the gyro now ${errorWords(c.left).toLowerCase()}`, at: null
    }
  ];
}
