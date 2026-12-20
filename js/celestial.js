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
 * The moon's horizontal parallax comes from its distance in the almanac, its semi-diameter from that (the
 * moon's radius over the Earth's, 1737.4 km / 6378.1 km = 0.2724), grown as it climbs (its augmentation:
 * it comes nearer her by up to the Earth's radius); a planet's parallax is the sun's at 1 AU (8.794″)
 * over its distance in AU. The phase of Venus and Mars is left out.
 * Also: the amplitude of a body rising or setting, the azimuth by the A, B, C tables (the owner's compass
 * observation app), the latitude by Polaris, and a star found from its altitude and azimuth.
 *
 * Kept free of the DOM so node tests can run it.
 */

import { bodyAt, STARS } from './almanac.js';

const RAD = Math.PI / 180;
const norm360 = (x) => ((x % 360) + 360) % 360;
const round1 = (x) => Math.round(x * 10) / 10;

/** The sun's and the moon's semi-diameters (′): the almanac's mean values. */
export const SEMI_DIAMETER = Object.freeze({ Sun: 16.0, Moon: 15.5 });
/** The moon's mean horizontal parallax (′); the sun's (0.15′) is small but kept. Used when no time is given. */
export const HORIZONTAL_PARALLAX = Object.freeze({ Sun: 0.15, Moon: 57.0, Venus: 0.3, Mars: 0.2 });
/** The moon's semi-diameter over its horizontal parallax: its radius over the Earth's equatorial radius. */
export const MOON_SD_HP = 0.2724;
/** The solar parallax (″): a body's equatorial horizontal parallax at 1 AU (IAU 2012 constant 8.794143″). */
const SOLAR_PARALLAX = 8.794;
const PLANET_NAMES = Object.freeze(['Venus', 'Mars', 'Jupiter', 'Saturn']);
export const isPlanet = (body) => PLANET_NAMES.includes(body);

/** A body has a disc whose lower limb is brought to the horizon (the sun, the moon); stars and planets are points. */
export const hasLimb = (body) => body === 'Sun' || body === 'Moon';

/**
 * A body's horizontal parallax (′) at `ms`: the moon's from its distance (sin HP = 1 / distance in Earth
 * radii), a planet's 8.794″ over its distance in AU, the sun's mean 0.15′; a star has none.
 */
export function horizontalParallax(body, ms) {
  if (body === 'Moon') return Math.asin(1 / bodyAt('Moon', ms).dist) / RAD * 60;
  if (isPlanet(body)) return SOLAR_PARALLAX / bodyAt(body, ms).dist / 60;
  return HORIZONTAL_PARALLAX[body] ?? 0;
}

/**
 * A disc's semi-diameter (′) at apparent altitude `ha` (°): the sun's mean; the moon's from its horizontal
 * parallax `hp` (′) with its augmentation, SD·(1 + sin HP · sin Ha); 0 for a point.
 */
export function semiDiameter(body, hp, ha = 0) {
  if (body === 'Sun') return SEMI_DIAMETER.Sun;
  if (body !== 'Moon') return 0;
  const h = hp ?? HORIZONTAL_PARALLAX.Moon;
  return MOON_SD_HP * h * (1 + Math.sin(h / 60 * RAD) * Math.sin(Math.max(0, ha) * RAD));
}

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
 * − refraction + semi-diameter (lower limb; − for the upper) + parallax in altitude (HP · cos Ha). `hp` the
 * body's horizontal parallax (′) when known (see `horizontalParallax`), else the mean.
 */
export function altitudeCorrection(body, ha, { limb = 'lower', hp } = {}) {
  const h = hp ?? HORIZONTAL_PARALLAX[body] ?? 0;
  const sd = hasLimb(body) ? (limb === 'upper' ? -1 : 1) * semiDiameter(body, h, ha) : 0;
  const pa = h * Math.cos(ha * RAD);
  return (-refraction(ha) + sd + pa) / 60;
}

/**
 * The sextant altitude (Hs, °) of `body` for a true altitude `ho` (°): what the observer reads with her
 * height of eye `eyeM` and the sextant's index error `ie` (′, + on the arc: the sextant reads high); with `ms`
 * the moon's and the planets' parallax of that time.
 */
export function sextantAltitude(body, ho, { eyeM = 0, ie = 0, limb = 'lower', ms = null } = {}) {
  const hp = ms === null ? undefined : horizontalParallax(body, ms);
  // Ho = Ha + corr(Ha): solved for Ha by a few steps (the correction changes slowly with the altitude).
  let ha = ho;
  for (let i = 0; i < 6; i++) ha = ho - altitudeCorrection(body, ha, { limb, hp });
  return ha + dip(eyeM) / 60 + ie / 60;
}

/**
 * A sight worked: the sextant altitude `hs` (°) of `body` at `ms`, from the position `at` ({lat, lon}),
 * with her height of eye and index error. Ho, Hc, Zn and the intercept (nm, + towards).
 * @returns {{body: string, ms: number, hs: number, ha: number, ho: number, hc: number, zn: number, intercept: number, gha: number, dec: number, lha: number, hp: number, at: {lat: number, lon: number}}}
 */
export function reduceSight({ body, ms, hs, at, eyeM = 0, ie = 0, limb = 'lower' }) {
  const ha = hs - ie / 60 - dip(eyeM) / 60;
  const hp = horizontalParallax(body, ms);
  const ho = ha + altitudeCorrection(body, ha, { limb, hp });
  const { hc, zn, gha, dec, lha } = altAz(body, ms, at.lat, at.lon);
  return { body, ms, hs, ha, ho, hc, zn, intercept: (ho - hc) * 60, gha, dec, lha, hp, at: { ...at } };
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
 * nautical twilight), the sun by day, the planets in the twilight, the moon when up and clear of the sun.
 * Brightest first.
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
  // The moon by day or by night, but not lost in the sun's glare (a thin crescent within 30° of it).
  if (moonElongation(ms, lat, lon) >= 30) take('Moon', -10);
  if (twilight) {
    for (const [p, mag] of [['Venus', -4.2], ['Jupiter', -2.2], ['Mars', 0.6], ['Saturn', 0.7]]) take(p, mag);
    for (const [name, s] of Object.entries(STARS)) take(name, s.mag);
  }
  return out.sort((a, b) => a.mag - b.mag);
}

/** The moon's angle from the sun (°) seen from `lat`, `lon` at `ms`: 0 at new moon, 180 at full. */
export function moonElongation(ms, lat, lon) {
  const m = altAz('Moon', ms, lat, lon), s = altAz('Sun', ms, lat, lon);
  const c = Math.sin(m.hc * RAD) * Math.sin(s.hc * RAD) + Math.cos(m.hc * RAD) * Math.cos(s.hc * RAD) * Math.cos((m.zn - s.zn) * RAD);
  return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
}

/* ── The compass error by amplitude and by Polaris, the latitude by Polaris, a star found ────────────── */

/**
 * The amplitude (°) of a body whose centre is on the celestial horizon (its true altitude 0°): sin A =
 * sin dec / cos lat (Bowditch, The American Practical Navigator, 2024 ed., vol. 1 §2017 "Amplitudes"; its
 * vol. 2 Table 22 tabulates it). Named E rising, W setting, and N or S with the declination: + here for N.
 * Null where the body neither rises nor sets. The owner's compass observation app has no amplitude: checked
 * instead against its A, B, C azimuth (`abcAzimuth`) at the instant the sun's centre is on the horizon.
 */
export function amplitude(lat, dec) {
  const s = Math.sin(dec * RAD) / Math.cos(lat * RAD);
  return Math.abs(s) > 1 ? null : Math.asin(s) / RAD;
}

/** The true bearing (°) of a body rising (`rising`) or setting on the celestial horizon, from its amplitude. */
export function amplitudeBearing(lat, dec, rising) {
  const a = amplitude(lat, dec);
  return a === null ? null : norm360(rising ? 90 - a : 270 + a);
}

/** An amplitude in words: E 10.4° S, W 32.7° N. */
export const amplitudeWords = (a, rising) => `${rising ? 'E' : 'W'} ${Math.abs(a).toFixed(1)}° ${a >= 0 ? 'N' : 'S'}`;

/**
 * The true azimuth (°) by the A, B, C tables, as the owner's compass observation app works it (MrHakan/
 * SHIP-STUFF, `COMPASS ERROR CALCULATOR/public/script.js` calcABC, the "Celestial 1.xls" Azimuth sheet):
 * A = tan lat / tan LHA, named like the latitude when LHA is between 90° and 270°, else contrary;
 * B = tan dec / sin LHA, named like the declination; C = A + B; tan Z = 1 / (C cos lat). Null on the
 * meridian (LHA 0° or 180°). Signs N +, S −.
 * @returns {{A: number, B: number, C: number, z: number, zn: number} | null}
 */
export function abcAzimuth(lat, dec, lha) {
  const sinLHA = Math.sin(lha * RAD), tanLHA = Math.tan(lha * RAD);
  if (Math.abs(sinLHA) < 1e-9) return null;
  const aMag = Math.abs(Math.tan(lat * RAD) / tanLHA);
  const sameName = lha > 90 && lha < 270, latN = lat >= 0;
  const A = (sameName ? (latN ? 1 : -1) : (latN ? -1 : 1)) * aMag;
  const B = (dec >= 0 ? 1 : -1) * Math.abs(Math.tan(dec * RAD) / sinLHA);
  const C = A + B;
  if (Math.abs(C) < 1e-12) return null;
  const z = Math.abs(Math.atan(1 / (Math.cos(lat * RAD) * C)) / RAD);
  const zn = C < 0 ? (lha < 180 ? 180 + z : 180 - z) : (lha < 180 ? 360 - z : z);
  return { A, B, C, z, zn: norm360(zn) };
}

/**
 * The latitude (°) by Polaris: its true altitude `ho`, its declination and LHA (°) from the almanac. The
 * Nautical Almanac's Polaris tables (latitude = Ho − 1° + a0 + a1 + a2, entered with LHA Aries) are the
 * navigational triangle worked for the latitude from the star's place; here it is worked directly from the
 * almanac's place of the star: sin Ho = sin lat sin dec + cos lat cos dec cos LHA, solved for lat.
 */
export function polarisLatitude(ho, dec, lha) {
  const a = Math.sin(dec * RAD), b = Math.cos(dec * RAD) * Math.cos(lha * RAD), r = Math.hypot(a, b);
  return (Math.asin(Math.max(-1, Math.min(1, Math.sin(ho * RAD) / r))) - Math.atan2(b, a)) / RAD;
}

/**
 * A star found from its true altitude `ho` and true azimuth `zn` (°) seen from `lat`, `lon` at `ms`, as a star
 * finder does it: the same triangle as `altAz`, worked the other way for the declination and the LHA
 * (sin dec = sin lat sin Ho + cos lat cos Ho cos Zn; tan LHA = −sin Zn cos Ho / (cos lat sin Ho − sin lat
 * cos Ho cos Zn)), then its SHA = LHA − LHA Aries, and the catalogue's star (or planet) nearest that place.
 * @returns {{dec: number, lha: number, sha: number, name: string, off: number}}  off: the star's distance (°) from the place found
 */
export function identifyStar(ho, zn, lat, lon, ms) {
  const phi = lat * RAD, h = ho * RAD, z = zn * RAD;
  const sinD = Math.sin(phi) * Math.sin(h) + Math.cos(phi) * Math.cos(h) * Math.cos(z);
  const dec = Math.asin(Math.max(-1, Math.min(1, sinD))) / RAD;
  const lha = norm360(Math.atan2(-Math.sin(z) * Math.cos(h), Math.cos(phi) * Math.sin(h) - Math.sin(phi) * Math.cos(h) * Math.cos(z)) / RAD);
  const lhaAries = norm360(bodyAt('Sirius', ms).ghaAries + lon);
  const sha = norm360(lha - lhaAries);
  let name = null, off = Infinity;
  const d0 = dec * RAD, s0 = sha * RAD;
  for (const b of [...Object.keys(STARS), ...PLANET_NAMES]) {
    const p = bodyAt(b, ms), sb = norm360(p.gha - p.ghaAries) * RAD, db = p.dec * RAD;
    const c = Math.sin(d0) * Math.sin(db) + Math.cos(d0) * Math.cos(db) * Math.cos(sb - s0);
    const a = Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
    if (a < off) { off = a; name = b; }
  }
  return { dec, lha, sha, name, off };
}
