/**
 * Celestial navigation: where a body stands in her sky, what the sextant reads for it, and the sight worked
 * back to a position line (Marcq St Hilaire's intercept), a noon latitude, and a fix from two or more lines.
 *
 * The body's GHA and declination come from the almanac (js/almanac.js). From a position (lat, lon, east +):
 *   LHA = GHA + lon;  sin Hc = sin lat sin dec + cos lat cos dec cos LHA;  Zn from the same triangle.
 * The sextant altitude (Hs) of the body's lower limb (the sun, the moon) or centre (a star, a planet) is the
 * true altitude (Ho) less the semi-diameter and the parallax, plus the refraction (Bennett's formula,
 * standard temperature and pressure) and the dip of the horizon from her height of eye (1.76'·√h m), with
 * the sextant's index error on top: the Nautical Almanac's altitude corrections, the other way round.
 * Worked back: Ho, and the intercept Ho − Hc (nm, towards the body when positive) along Zn from the
 * position the sight was worked from (her DR, or a chosen position).
 *
 * Kept free of the DOM so node tests can run it.
 */

import { bodyAt, STARS } from './almanac.js';

const RAD = Math.PI / 180;
const norm360 = (x) => ((x % 360) + 360) % 360;
const round1 = (x) => Math.round(x * 10) / 10;

/** The sun's and the moon's semi-diameters (′): the almanac's mean values. */
export const SEMI_DIAMETER = Object.freeze({ Sun: 16.0, Moon: 15.5 });
/** The moon's mean horizontal parallax (′); the sun's (0.15′) is small but kept. */
export const HORIZONTAL_PARALLAX = Object.freeze({ Sun: 0.15, Moon: 57.0, Venus: 0.3, Mars: 0.2 });

/** A body has a disc whose lower limb is brought to the horizon (the sun, the moon); stars and planets are points. */
export const hasLimb = (body) => body === 'Sun' || body === 'Moon';

/** Dip of the sea horizon (′) for a height of eye of `eyeM` metres. */
export const dip = (eyeM) => 1.76 * Math.sqrt(Math.max(0, eyeM));

/** Refraction (′) at apparent altitude `ha` (°): Bennett's formula, 10 °C and 1010 hPa. */
export function refraction(ha) {
  const h = Math.max(-1, ha);
  return 1 / Math.tan((h + 7.31 / (h + 4.4)) * RAD);
}

/**
 * The body's true altitude (Hc, °, geocentric, its centre) and true azimuth (Zn, °) at `ms` from `lat`, `lon`.
 * @returns {{hc: number, zn: number, gha: number, dec: number, lha: number}}
 */
export function altAz(body, ms, lat, lon) {
  const { gha, dec } = bodyAt(body, ms);
  const lha = norm360(gha + lon);
  const phi = lat * RAD, d = dec * RAD, t = lha * RAD;
  const sinH = Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.cos(t);
  const hc = Math.asin(Math.max(-1, Math.min(1, sinH))) / RAD;
  // Azimuth from north, east +: the body is west of her meridian when LHA < 180°.
  const zn = norm360(Math.atan2(-Math.cos(d) * Math.sin(t), Math.sin(d) * Math.cos(phi) - Math.cos(d) * Math.sin(phi) * Math.cos(t)) / RAD);
  return { hc, zn, gha, dec, lha };
}

/**
 * The altitude correction (°) from the apparent altitude `ha` to the true altitude Ho of `body` (its centre):
 * − refraction + semi-diameter (lower limb) + parallax in altitude.
 */
export function altitudeCorrection(body, ha, { limb = 'lower' } = {}) {
  const sd = hasLimb(body) ? (limb === 'upper' ? -1 : 1) * SEMI_DIAMETER[body] : 0;
  const pa = (HORIZONTAL_PARALLAX[body] ?? 0) * Math.cos(ha * RAD);
  return (-refraction(ha) + sd + pa) / 60;
}

/**
 * The sextant altitude (Hs, °) of `body` for a true altitude `ho` (°): what the observer reads with her
 * height of eye `eyeM` and the sextant's index error `ie` (′, + on the arc: the sextant reads high).
 */
export function sextantAltitude(body, ho, { eyeM = 0, ie = 0, limb = 'lower' } = {}) {
  // Ho = Ha + corr(Ha): solved for Ha by a few steps (the correction changes slowly with the altitude).
  let ha = ho;
  for (let i = 0; i < 6; i++) ha = ho - altitudeCorrection(body, ha, { limb });
  return ha + dip(eyeM) / 60 + ie / 60;
}

/**
 * A sight worked: the sextant altitude `hs` (°) of `body` at `ms`, from the position `at` ({lat, lon}),
 * with her height of eye and index error. Ho, Hc, Zn and the intercept (nm, + towards).
 * @returns {{body: string, ms: number, hs: number, ha: number, ho: number, hc: number, zn: number, intercept: number, gha: number, dec: number, lha: number, at: {lat: number, lon: number}}}
 */
export function reduceSight({ body, ms, hs, at, eyeM = 0, ie = 0, limb = 'lower' }) {
  const ha = hs - ie / 60 - dip(eyeM) / 60;
  const ho = ha + altitudeCorrection(body, ha, { limb });
  const { hc, zn, gha, dec, lha } = altAz(body, ms, at.lat, at.lon);
  return { body, ms, hs, ha, ho, hc, zn, intercept: (ho - hc) * 60, gha, dec, lha, at: { ...at } };
}

/**
 * The latitude by the sun's meridian altitude: Ho at noon (its greatest), the declination, and whether the
 * sun bore south (`south`) or north of her. lat = dec ± (90° − Ho).
 */
export function noonLatitude(ho, dec, south) {
  const zd = 90 - ho;
  return south ? dec + zd : dec - zd;
}

/**
 * A position line moved for her run between the sight and the fix: `run` {de, dn} in nm east and north.
 * The line keeps its azimuth; its point moves.
 */
export function advanceLine(line, run) {
  return { ...line, at: { lat: line.at.lat + run.dn / 60, lon: line.at.lon + run.de / (60 * Math.cos(line.at.lat * RAD)) } };
}

/**
 * The fix from two or more position lines (each {at, zn, intercept}): the point nearest to them all, by
 * least squares on a plane about the first line's position. Null for fewer than two lines, or lines too
 * nearly parallel (cut under 15°) to give a fix.
 * @returns {{lat: number, lon: number, cut: number} | null}
 */
export function fixFrom(lines) {
  if (lines.length < 2) return null;
  const o = lines[0].at, k = Math.cos(o.lat * RAD);
  let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
  let cut = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const ux = Math.sin(l.zn * RAD), uy = Math.cos(l.zn * RAD);
    // The line: points p with (p − (at + intercept·u))·u = 0, in nm east/north of o.
    const px = (l.at.lon - o.lon) * 60 * k + l.intercept * ux, py = (l.at.lat - o.lat) * 60 + l.intercept * uy;
    const c = px * ux + py * uy;
    a11 += ux * ux; a12 += ux * uy; a22 += uy * uy; b1 += c * ux; b2 += c * uy;
    for (let j = 0; j < i; j++) {
      const d = Math.abs(((l.zn - lines[j].zn) % 180 + 180) % 180);
      cut = Math.max(cut, Math.min(d, 180 - d));
    }
  }
  const det = a11 * a22 - a12 * a12;
  if (cut < 15 || Math.abs(det) < 1e-9) return null;
  const x = (b1 * a22 - b2 * a12) / det, y = (a11 * b2 - a12 * b1) / det;
  return { lat: o.lat + y / 60, lon: o.lon + x / (60 * k), cut };
}

/** Distance (nm) between two positions, on the plane about the first (good for a few tens of miles). */
export function offNm(a, b) {
  const k = Math.cos(a.lat * RAD);
  return Math.hypot((b.lon - a.lon) * 60 * k, (b.lat - a.lat) * 60);
}

/**
 * The bodies she can take at `ms` from `lat`, `lon`: above `minAlt` and under `maxAlt` (°), the stars only
 * while the sky is dark enough to see them and the horizon still light (the sun between −3° and −10°,
 * nautical twilight), the sun by day, the moon and the planets when up. Brightest first.
 * @returns {{body: string, hc: number, zn: number, mag: number}[]}
 */
export function visibleBodies(ms, lat, lon, { minAlt = 10, maxAlt = 75 } = {}) {
  const sun = altAz('Sun', ms, lat, lon).hc;
  const twilight = sun <= -3 && sun >= -10;
  const out = [];
  const take = (body, mag) => {
    const { hc, zn } = altAz(body, ms, lat, lon);
    if (hc >= minAlt && hc <= maxAlt) out.push({ body, hc: round1(hc), zn: round1(zn), mag });
  };
  if (sun > 0) take('Sun', -26.7);
  if (sun < 3) take('Moon', -10);
  if (twilight) {
    for (const [p, mag] of [['Venus', -4.2], ['Jupiter', -2.2], ['Mars', 0.6], ['Saturn', 0.7]]) take(p, mag);
    for (const [name, s] of Object.entries(STARS)) take(name, s.mag);
  }
  return out.sort((a, b) => a.mag - b.mag);
}
