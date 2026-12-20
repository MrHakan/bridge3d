/**
 * The celestial navigation drill: with the GNSS lost and her dead reckoning some miles out, she takes the sun
 * (a morning sight, then the sun on the meridian at noon) or three stars or more at evening twilight with the
 * sextant, finds its index error on the horizon first, works each sight from her DR to a position line
 * (js/celestial.js), runs them up to one time, and plots the fix on the ECDIS.
 *
 * The sky is the almanac's (js/almanac.js) for the run's date and UTC, at her position. The run starts
 * two and a half to three and a half hours before the sun's meridian passage, or with the sun 4° under the
 * horizon in the evening (nautical twilight, 6–12° under, soon after: the stars and the horizon both seen). The sextant has a small index error (on or
 * off the arc) she must find and apply; her height of eye is the bridge's.
 *
 * The moon (by day with the sun, or at twilight) and the planets in view are taken and worked like the rest,
 * the moon by its lower or upper limb with its parallax and semi-diameter of the second (js/celestial.js). At
 * twilight Polaris gives her latitude, and one bright star is shown unnamed: she takes its altitude and its
 * azimuth, and the panel's star identifier names it, as a star finder does.
 *
 * Kept free of the DOM so node tests can run it.
 */

import { altAz, sextantAltitude, reduceSight, fixFrom, advanceLine, offNm, visibleBodies, dip, hasLimb, noonLatitude, semiDiameter, horizontalParallax, altitudeCorrection, polarisLatitude, identifyStar, isPlanet } from './celestial.js';

export const CELESTIAL_DRILLS = Object.freeze({
  off: 'Off',
  sun: 'Sun sights: a morning sight run up to the sun on the meridian at noon',
  stars: 'Star sights at evening twilight: a fix from three stars or more, Polaris, an unknown star'
});

/** The pick list's name for the unnamed star she is to identify. */
export const UNKNOWN = 'Unknown star';

export const CELESTIAL_GUIDE = Object.freeze({
  /** How far her DR is out at the start (nm). */
  drOffMin: 4, drOffMax: 12,
  /** The sextant's index error (′, on or off the arc). */
  ieMin: 0.5, ieMax: 3.0,
  /** The morning sight's time before the sun's meridian passage (h): its line cuts the noon one well. */
  amMinH: 2.5, amMaxH: 3.5,
  /** The sun at least this high for the morning sight (°). */
  amSunMin: 12,
  /** The sun's altitude at the start of the star drill (°): civil twilight's end comes a few minutes later. */
  starSun: -4,
  /** The index error found right within this (′). */
  ieFindMin: 0.3,
  /** A sight well taken: within this of what a perfect sextant read at that second (′). */
  sightMin: 1.5,
  /** The fix within this of her position (nm) is good. */
  fixNm: 2,
  /** Lines run up from sights within this of each other (s); older ones are not used for a fix. */
  spanS: 5 * 3600,
  /** The sextant's drum: the smallest step (′). */
  drumMin: 0.1,
  /** The azimuth circle reads to this (°): the unknown star's bearing. */
  azReadDeg: 0.5,
  /** The unknown star: one this bright (magnitude) and this high (°) at twilight, not among the three brightest. */
  unknownMag: 1.6, unknownMin: 15, unknownMax: 70
});

const RAD = Math.PI / 180;
const round1 = (x) => Math.round(x * 10) / 10;
const pad2 = (n) => String(n).padStart(2, '0');

/** Seconds of the day as hh:mm:ss. */
export const hms = (s) => {
  const t = ((Math.round(s) % 86400) + 86400) % 86400;
  return `${pad2(Math.floor(t / 3600))}:${pad2(Math.floor((t % 3600) / 60))}:${pad2(t % 60)}`;
};

/** An angle (°) as 35°12.4′. */
export const dm = (deg) => {
  const s = deg < 0 ? '−' : '', a = Math.abs(deg);
  let d = Math.floor(a), m = round1((a - d) * 60);
  if (m >= 60) { d += 1; m = 0; }
  return `${s}${d}°${m.toFixed(1).padStart(4, '0')}′`;
};

/** A position as 38°21.4′N 025°10.2′E. */
export const latLonText = (p) => {
  const la = Math.abs(p.lat), lo = Math.abs(p.lon);
  const f = (a, w) => { let d = Math.floor(a), m = round1((a - d) * 60); if (m >= 60) { d += 1; m = 0; } return `${String(d).padStart(w, '0')}°${m.toFixed(1).padStart(4, '0')}′`; };
  return `${f(la, 2)}${p.lat < 0 ? 'S' : 'N'} ${f(lo, 3)}${p.lon < 0 ? 'W' : 'E'}`;
};

/** An index error (′) in words: 1.5′ ON the arc (the sextant reads high), OFF the arc (low). */
export const ieWords = (ie) => (Math.abs(ie) < 0.05 ? 'nil' : `${Math.abs(ie).toFixed(1)}′ ${ie > 0 ? 'ON' : 'OFF'} the arc`);

/** Her height of eye (m) on her bridge, from her length: about 15 m on a 100 m ship, 37 m on a 300 m one. */
export const eyeHeight = (spec) => Math.round(Math.max(4, Math.min(40, 4 + 0.11 * (spec?.L ?? 100))));

/** The seconds of `date0`'s UTC day when the sun stands at `alt` (°), rising (`am`) or setting; or null. */
export function sunTime(date0, lat, lon, alt, am) {
  const day = Date.parse(`${date0}T00:00:00Z`);
  let a = altAz('Sun', day, lat, lon).hc, found = null;
  for (let m = 2; m <= 1440; m += 2) {
    const b = altAz('Sun', day + m * 60000, lat, lon).hc;
    if ((a - alt) * (b - alt) <= 0 && a !== b && (b > a) === am) { found = Math.round((m - 2) * 60 + 120 * (alt - a) / (b - a)); break; }
    a = b;
  }
  return found;
}

/** The sun's meridian passage at `lon` on `date0`: seconds of the day UTC, to a few seconds. */
export function meridianPassage(date0, lat, lon) {
  const day = Date.parse(`${date0}T00:00:00Z`);
  // Near 12:00 local mean time: the most altitude, by golden-section search over ±1 h.
  let lo = 43200 - lon * 240 - 3600, hi = lo + 7200;
  const alt = (s) => altAz('Sun', day + s * 1000, lat, lon).hc;
  for (let i = 0; i < 40; i++) {
    const a = lo + (hi - lo) * 0.382, b = lo + (hi - lo) * 0.618;
    if (alt(a) < alt(b)) lo = a; else hi = b;
  }
  return Math.round((lo + hi) / 2);
}

/**
 * The drill.
 * @param {{mode?: string, rng?: () => number, date0?: string, lat?: number, lon?: number, eyeM?: number, guide?: typeof CELESTIAL_GUIDE}} [o]
 */
export function createCelestialDrill({ mode = 'off', rng = Math.random, date0 = new Date().toISOString().slice(0, 10), lat = 0, lon = 0, eyeM = 20, guide = CELESTIAL_GUIDE } = {}) {
  const G = guide;
  const want = mode === 'sun' || mode === 'stars' ? mode : 'off';
  const ie = round1((G.ieMin + rng() * (G.ieMax - G.ieMin)) * (rng() < 0.5 ? 1 : -1));
  const drOff = G.drOffMin + rng() * (G.drOffMax - G.drOffMin), drDir = rng() * 360;
  let utc0 = null;
  if (want === 'sun') {
    const mp = meridianPassage(date0, lat, lon), d0 = Date.parse(`${date0}T00:00:00Z`);
    const t = Math.round(mp - (G.amMinH + rng() * (G.amMaxH - G.amMinH)) * 3600) - 120;
    // Not if the sun stays low all day (a high latitude's winter), or is too near the zenith at noon.
    const am = altAz('Sun', d0 + (t + 120) * 1000, lat, lon).hc, noon = altAz('Sun', d0 + mp * 1000, lat, lon).hc;
    if (am >= G.amSunMin && noon > 15 && noon < 85) utc0 = t;
  } else if (want === 'stars') {
    utc0 = sunTime(date0, lat, lon, G.starSun, false);
  }
  const on = utc0 !== null;
  const day = Date.parse(`${date0}T00:00:00Z`);
  // At twilight (ten minutes in): Polaris if it is up, and the unknown star (drawn last: a seed keeps its run).
  let unknown = null, polarisUp = false;
  if (on && want === 'stars') {
    const ms = day + (utc0 + 600) * 1000;
    polarisUp = altAz('Polaris', ms, lat, lon).hc >= 8;
    const up = visibleBodies(ms, lat, lon, { minAlt: G.unknownMin, maxAlt: G.unknownMax })
      .filter((b) => b.body !== 'Moon' && b.body !== 'Polaris' && !isPlanet(b.body));
    const pool = up.slice(3).filter((b) => b.mag <= G.unknownMag);
    const from = pool.length ? pool : up.slice(1);
    if (from.length) unknown = from[Math.floor(rng() * from.length)].body;
  }
  const c = {
    on, mode: on ? want : 'off', date0,
    /** The run's start, seconds of the day UTC; null when off (the exercise's own). */
    utc0,
    /** The sextant's index error (′, + ON the arc: it reads high). */
    ie,
    /** The DR's error at the start: how far (nm) and which way (° true) it is from her position. */
    drOff: { nm: round1(drOff), dir: Math.round(drDir), de: drOff * Math.sin(drDir * RAD), dn: drOff * Math.cos(drDir * RAD) },
    /** Her height of eye (m): the 3D window gives the bridge's. */
    eyeM,
    /** The sextant: its reading (′ of arc, the arc and the drum together), and what she looks at. */
    reading: 0,
    body: null,
    limb: 'lower',
    /** The index error she found and entered (′, + on the arc), or null. */
    ieFound: null,
    ieAt: null,
    /** Sights taken: {body, limb, at (s), utcS, hs (°), truth (° what a perfect sextant read then), true: {lat, lon}, dr: {lat, lon}}. */
    sights: [],
    /** The fixes she plotted: {at, utcS, lat, lon, offNm, lines, cut}. */
    fixes: [],
    /** The noon latitude, when she took the sun on the meridian: {at, lat, trueLat}. */
    noon: null,
    /** The meridian passage (s UTC) at her start's longitude. */
    merPass: on && want === 'sun' ? meridianPassage(date0, lat, lon) : null,
    /** Polaris up at twilight (stars): her latitude by it. */
    polarisUp,
    /** The latitude by Polaris, when she worked it: {at, utcS, lat, trueLat, offNm}. */
    polaris: null,
    /** The star she is to identify (its name, kept from her), or null; and what the identifier made of it. */
    unknown,
    found: null,

    /** The body's name for `name` from the pick list: the unknown star's own. */
    real(name) { return name === UNKNOWN ? c.unknown : name; },
    /** What the sextant is on (its real name), or null. */
    get target() { return c.body ? c.real(c.body) : null; },

    /** ms since 1970 at the run's `time` (s). */
    msAt(time, u0 = c.utc0 ?? 0) { return day + (u0 + time) * 1000; },
    /** The sun at the run's `time` (s) from `la`, `lo`: {alt, az}, as js/compass-error.js `sunAt` gives it. */
    sunAt(time, u0, la, lo) { const p = altAz('Sun', c.msAt(time, u0), la, lo); return { alt: p.hc, az: p.zn }; },
    /** The bodies she can take now, brightest first. */
    bodies(time, la, lo) {
      if (!c.on) return [];
      // By day the sun and the moon; at twilight the stars, the planets and the moon (the unknown star unnamed).
      return visibleBodies(c.msAt(time), la, lo, { minAlt: 8, maxAlt: 80 })
        .filter((b) => (c.mode === 'sun' ? b.body === 'Sun' || b.body === 'Moon' : b.body !== 'Sun'))
        .map((b) => (b.body === c.unknown ? { ...b, body: UNKNOWN } : b));
    },
    /** What a perfect sextant reads for `body` now (°): its limb (or centre) on her sea horizon. */
    truth(body, time, la, lo) {
      const b = c.real(body), ms = c.msAt(time);
      return sextantAltitude(b, altAz(b, ms, la, lo).hc, { eyeM: c.eyeM, limb: c.limb, ms });
    },
    /** The disc's semi-diameter (′) now: the sun's, the moon's (with its augmentation), 0 for a point. */
    semiAt(time, la = 0, lo = 0) {
      const b = c.target;
      if (!b || !hasLimb(b)) return 0;
      const ms = c.msAt(time);
      return semiDiameter(b, horizontalParallax(b, ms), b === 'Moon' ? altAz(b, ms, la, lo).hc : 0);
    },
    /**
     * Where the body's image stands in the horizon mirror (′ above her sea horizon, its limb or centre): 0
     * when the sextant reads it. Null when the body is not up.
     */
    image(time, la, lo) {
      if (!c.body) return null;
      if (c.body === 'Horizon') return -(c.reading - c.ie);
      const p = altAz(c.target, c.msAt(time), la, lo);
      if (p.hc < -1) return null;
      return (c.truth(c.body, time, la, lo) - (c.reading - c.ie) / 60) * 60;
    },
    /** Sets the sextant's reading (′), to its drum's step. */
    setReading(min) {
      const r = Math.round(Math.max(-5 * 60, Math.min(120 * 60, min)) / G.drumMin) * G.drumMin;
      c.reading = Math.round(r * 10) / 10;
      return c.reading;
    },
    /** What she looks at with the sextant: a body's name, 'Horizon' (the index error) or null. */
    aim(body) { c.body = body || null; },
    /** The index error she found (′, + on the arc). */
    enterIe(time, v) {
      if (!c.on || !Number.isFinite(v) || Math.abs(v) > 10) return false;
      c.ieFound = round1(v); c.ieAt = time;
      return true;
    },
    /**
     * A sight: the reading now against the body, her position (`truePos`) and her DR (`dr`) at the second.
     * Returns it, or why not.
     */
    mark(time, truePos, dr) {
      if (!c.on || !c.body || c.body === 'Horizon') return { why: 'Bring a body down to the horizon first.' };
      const b = c.target, p = altAz(b, c.msAt(time), truePos.lat, truePos.lon);
      if (p.hc < 3) return { why: `${c.body} is too low to take.` };
      const s = {
        body: c.body, star: b, limb: hasLimb(b) ? c.limb : 'centre', at: time, utcS: c.utc0 + time, hs: c.reading / 60,
        truth: c.truth(c.body, time, truePos.lat, truePos.lon) + c.ie / 60,
        true: { lat: truePos.lat, lon: truePos.lon }, dr: { lat: dr.lat, lon: dr.lon }
      };
      // The unknown star's bearing, on the azimuth circle as she takes its altitude (the gyro is true here).
      if (c.body === UNKNOWN) s.zn = Math.round(p.zn / G.azReadDeg) * G.azReadDeg % 360;
      c.sights.push(s);
      return s;
    },
    /** A sight worked from the DR it was taken at, with the index error she found and her height of eye. */
    work(s) {
      return reduceSight({ body: s.star ?? s.body, ms: c.msAt(s.at), hs: s.hs, at: s.dr, eyeM: c.eyeM, ie: c.ieFound ?? 0, limb: s.limb === 'upper' ? 'upper' : 'lower' });
    },
    /**
     * The fix: every sight within `spanS` of the last worked and run up to the last one's time by her DR's
     * run between them; with `dr` her DR then. Null (with why) under two lines or a poor cut.
     */
    fix() {
      const last = c.sights.at(-1);
      if (!last) return { why: 'Take a sight first.' };
      // The unknown star is worked once it has a name.
      const use = c.sights.filter((s) => last.at - s.at <= G.spanS && (s.body !== UNKNOWN || c.found));
      if (use.length < 2) return { why: c.mode === 'sun' ? 'One line: take the sun again later and run the first one up.' : 'Take two stars or more.' };
      const lines = use.map((s) => {
        const w = c.work(s);
        // Her run between the sight and the last one, by her DR (nm east and north).
        const k = Math.cos(s.dr.lat * RAD);
        return { ...advanceLine(w, { de: (last.dr.lon - s.dr.lon) * 60 * k, dn: (last.dr.lat - s.dr.lat) * 60 }), sight: s };
      });
      const f = fixFrom(lines);
      if (!f) return { why: 'The lines cut too fine for a fix: take bodies farther apart in azimuth.' };
      return { at: last.at, utcS: last.utcS, lat: f.lat, lon: f.lon, cut: Math.round(f.cut), lines, offNm: round1(offNm(f, last.true)) };
    },
    /** Plots the fix (from `fix()`), for the debrief. */
    plot(f) {
      if (!f || f.why) return false;
      c.fixes.push({ at: f.at, utcS: f.utcS, lat: f.lat, lon: f.lon, offNm: f.offNm, lines: f.lines.length, cut: f.cut });
      // Each line through its intercept's foot, square to the body's azimuth.
      c.lastLines = f.lines.map((l) => {
        const z = l.zn * RAD, k = Math.cos(l.at.lat * RAD);
        return { lat: l.at.lat + l.intercept * Math.cos(z) / 60, lon: l.at.lon + l.intercept * Math.sin(z) / (60 * k), zn: l.zn, label: l.sight.body };
      });
      return true;
    },
    /** The noon latitude from the highest sun taken within 20 min of the meridian passage; null if none. */
    noonLat() {
      if (c.mode !== 'sun') return null;
      const near = c.sights.filter((s) => s.body === 'Sun' && Math.abs(s.utcS - c.merPass) <= 1200);
      if (!near.length) return null;
      const s = near.reduce((a, b) => (b.hs > a.hs ? b : a));
      const w = c.work(s);
      const lat = noonLatitude(w.ho, w.dec, w.zn > 90 && w.zn < 270);
      c.noon = { at: s.at, utcS: s.utcS, lat, trueLat: s.true.lat, offNm: round1(Math.abs(lat - s.true.lat) * 60) };
      return c.noon;
    },
    /**
     * The latitude by Polaris: its last sight worked from the DR (Ho; its declination and LHA from the almanac
     * at the second); null if she has not taken it.
     */
    polarisLat() {
      const s = c.sights.findLast((g) => g.body === 'Polaris');
      if (!s) return null;
      const w = c.work(s);
      const lat = polarisLatitude(w.ho, w.dec, w.lha);
      c.polaris = { at: s.at, utcS: s.utcS, lat, trueLat: s.true.lat, offNm: round1(Math.abs(lat - s.true.lat) * 60) };
      return c.polaris;
    },
    /**
     * The star identifier on the unknown star's last sight: its true altitude (the sextant's corrected: index
     * error, dip, refraction) and its true bearing, from her DR at the second, give its declination, LHA and
     * SHA, and the catalogue's nearest star its name. Null if she has not taken it.
     */
    identify() {
      const s = c.sights.findLast((g) => g.body === UNKNOWN);
      if (!s) return null;
      const ha = s.hs - (c.ieFound ?? 0) / 60 - dip(c.eyeM) / 60;
      const ho = ha + altitudeCorrection(s.star, ha);
      const f = identifyStar(ho, s.zn, s.dr.lat, s.dr.lon, c.msAt(s.at));
      c.found = { ...f, ho, zn: s.zn, at: s.at, utcS: s.utcS, right: f.name === s.star };
      return c.found;
    },
    /** A sight's name in the list: the unknown star's, with what the identifier named it. */
    label(s) { return s.body === UNKNOWN && c.found ? `${UNKNOWN} (${c.found.name})` : s.body; },
    /** The plot on the ECDIS: each line of the last fix (lat, lon of its intercept's foot, Zn) and the fix. */
    get chart() {
      const f = c.fixes.at(-1);
      if (!f) return null;
      return { fix: { lat: f.lat, lon: f.lon, label: `FIX ${hms(f.utcS).slice(0, 5)}` }, lines: c.lastLines };
    },
    lastLines: null,
    dip() { return dip(c.eyeM); }
  };
  return c;
}

/** The briefing's task for the drill. */
export function celestialTask(c) {
  if (!c?.on) return '';
  const what = c.mode === 'sun'
    ? `take a morning sight of the sun, then the sun on the meridian (about ${hms(c.merPass).slice(0, 5)} UTC), and run the morning line up to it for a fix`
    : `take three stars or more (or planets, or the moon) spread round the horizon while the horizon is still clear, and fix her by them${c.polarisUp ? '; work her latitude by Polaris' : ''}${c.unknown ? '; take the altitude and the azimuth of the unknown star and name it with the star identifier' : ''}`;
  const moon = c.mode === 'sun' ? ' The moon, when it is up and clear of the sun, gives a second line by day.' : '';
  return `The GNSS is lost and her DR is some miles out. Find the sextant's index error on the horizon, then ${what}. Plot the fix on the ECDIS (Celestial panel; the sextant in the 3D window).${moon}`;
}

/** The debrief's rows. */
export function celestialRows(c, { over = false } = {}) {
  if (!c?.on) return [];
  const G = CELESTIAL_GUIDE;
  const mmss = (s) => `${pad2(Math.floor(s / 60))}:${pad2(Math.floor(s % 60))}`;
  const ieRight = c.ieFound !== null && Math.abs(c.ieFound - c.ie) <= G.ieFindMin + 1e-9;
  const errs = c.sights.map((s) => Math.abs(s.hs - s.truth) * 60);
  const good = errs.filter((e) => e <= G.sightMin).length;
  const f = c.fixes.at(-1) ?? null;
  const rows = [
    {
      id: 'celestial-ie', label: `Index error found on the horizon (within ${G.ieFindMin}′, on or off the arc right)`,
      pass: c.ieFound !== null ? ieRight : over ? false : null,
      value: `${c.ieFound !== null ? `Found ${ieWords(c.ieFound)} at ${mmss(c.ieAt)}` : 'Not found'}; the sextant's ${ieWords(c.ie)}`, at: c.ieAt
    },
    {
      id: 'celestial-sights', label: `Sights well taken (within ${G.sightMin}′ of the true altitude)`,
      pass: c.sights.length ? good >= Math.min(c.sights.length, c.mode === 'sun' ? 2 : 3) : over ? false : null,
      value: c.sights.length ? `${good} of ${c.sights.length}: ${c.sights.map((s, i) => `${c.label(s)}${s.limb === 'centre' ? '' : s.limb === 'upper' ? ' UL' : ' LL'} ${errs[i].toFixed(1)}′`).join(', ')}` : 'None taken', at: c.sights[0]?.at ?? null
    },
    {
      id: 'celestial-fix', label: `Fix plotted within ${G.fixNm} nm of her position`,
      pass: f ? f.offNm <= G.fixNm : over ? false : null,
      value: f ? `${latLonText(f)} at ${hms(f.utcS).slice(0, 5)} UTC, ${f.offNm} nm off (${f.lines} lines, cut ${f.cut}°); her DR was ${c.drOff.nm} nm out` : 'No fix plotted', at: f?.at ?? null
    }
  ];
  if (c.mode === 'sun') rows.push({
    id: 'celestial-noon', label: `Noon latitude within ${G.fixNm} nm`,
    pass: c.noon ? c.noon.offNm <= G.fixNm : over ? false : null,
    value: c.noon ? `${dm(Math.abs(c.noon.lat))} ${c.noon.lat < 0 ? 'S' : 'N'}, ${c.noon.offNm} nm off` : 'The sun not taken on the meridian', at: c.noon?.at ?? null
  });
  if (c.mode === 'stars' && c.polarisUp) rows.push({
    id: 'celestial-polaris', label: `Latitude by Polaris within ${G.fixNm} nm`,
    pass: c.polaris ? c.polaris.offNm <= G.fixNm : over ? false : null,
    value: c.polaris ? `${dm(Math.abs(c.polaris.lat))} ${c.polaris.lat < 0 ? 'S' : 'N'} at ${hms(c.polaris.utcS).slice(0, 5)} UTC, ${c.polaris.offNm} nm off` : 'Polaris not worked', at: c.polaris?.at ?? null
  });
  if (c.mode === 'stars' && c.unknown) {
    const f = c.found;
    rows.push({
      id: 'celestial-identify', label: 'The unknown star named by its altitude and azimuth (the star identifier)',
      pass: f ? f.right : over ? false : null,
      value: f ? `Dec ${f.dec < 0 ? 'S' : 'N'} ${dm(Math.abs(f.dec))}, SHA ${dm(f.sha)}: named ${f.name} (${f.off.toFixed(1)}° off its place); it was ${c.unknown}` : `Not identified; it was ${c.unknown}`,
      at: f?.at ?? null
    });
  }
  return rows;
}
