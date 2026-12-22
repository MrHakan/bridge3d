/**
 * The light of a run: day, dusk or night.
 *
 * By day and by night the light stands as it was set. A run at dusk begins with the sun just over the horizon,
 * at the true time (UTC) of that for the date and the place, and the sun then goes down where the almanac has it
 * (js/almanac.js): the 3D window's light follows its altitude into the night, which stays.
 *
 * Navigation lights are shown "from sunset to sunrise" (COLREG Rule 20(b)), so a bridge at dusk works by the
 * night's rules: lights lit, the night's checklists, the displays dimmed.
 *
 * Free of the DOM so node tests can run it. The altitudes of the light are this exercise's guide, held to what the
 * twilights are named for: the sun's centre 6° under the horizon ends civil twilight, 12° nautical twilight.
 */

import { altAz } from './celestial.js';
import { sunTime } from './celestial-drill.js';

export const DAYLIGHTS = Object.freeze(['day', 'dusk', 'night']);
export const DAYLIGHT_TEXT = Object.freeze({ day: 'Day', dusk: 'Dusk', night: 'Night' });

/** Whether ships show their lights, and the bridge works by the night's rules. */
export const lightsLit = (daylight) => daylight !== 'day';

/** The sun's altitude (°) as a run at dusk begins, and where the night is dark and stays so. */
export const DUSK_GUIDE = Object.freeze({ startAlt: 1.5, darkAlt: -14 });

/** The start of a run by day and by night, seconds of the day UTC. */
const START_UTC = Object.freeze({ day: 9.5 * 3600, night: 21.5 * 3600 });

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The light (1 day … 0 night, the scene's day mix) by the sun's altitude (°). */
const LIGHT = [[-12, 0], [-9, 0.04], [-6, 0.14], [-3, 0.28], [-0.6, 0.42], [1, 0.52], [3, 0.62], [7, 0.82], [12, 1]];
export function lightAt(alt) {
  if (alt <= LIGHT[0][0]) return 0;
  for (let i = 1; i < LIGHT.length; i++) {
    const [a, x] = LIGHT[i - 1], [b, y] = LIGHT[i];
    if (alt <= b) return x + (y - x) * (alt - a) / (b - a);
  }
  return 1;
}

/** How much of the sun's light comes over the horizon: 1 with its lower limb clear of it, 0 with its upper limb gone. */
export const sunUp = (alt) => clamp01((alt + 0.4) / 1.1);

/**
 * Where a run's clocks take their dusk from: her own position; in a multiplayer exercise one place for every
 * station, as they share a clock (the area's origin; the Mediterranean's frame moves with each ship, so its middle).
 * @returns {[number, number]} latitude, longitude
 */
export function duskPlace(area, own, net) {
  if (!net) return area.projection.toLatLon(own.e, own.n);
  if (area.id === 'med') return [36, 15];
  const o = area.chart?.origin;
  return o ? [o.lat, o.lon] : area.projection.toLatLon(0, 0);
}

/**
 * A run's light: `daylight` as set, its start `utc0` (s of the day UTC, at the exercise's time 0), and at dusk the
 * sun by the run's time.
 * @param {string} daylight
 * @param {{date0?: string, lat?: number, lon?: number}} [o]
 */
export function createDaylight(daylight, { date0 = new Date().toISOString().slice(0, 10), lat = 0, lon = 0 } = {}) {
  if (daylight !== 'dusk') return { kind: daylight, dusk: false, utc0: START_UTC[daylight] ?? START_UTC.day };
  const G = DUSK_GUIDE, day = Date.parse(`${date0}T00:00:00Z`);
  // Where the sun does not come down to it that day (a polar summer or winter), six in the evening by the sun.
  const utc0 = sunTime(date0, lat, lon, G.startAlt, false) ?? Math.round((((18 - lon / 15) % 24) + 24) % 24 * 3600);
  // Once dark it stays dark: the run's lights and displays are the night's.
  let dark = null;
  const hcAt = (t) => altAz('Sun', day + (utc0 + t) * 1000, lat, lon).hc;
  for (let t = 0; t <= 6 * 3600 && dark === null; t += 300) if (hcAt(t) <= G.darkAlt) dark = t;
  return {
    kind: 'dusk', dusk: true, utc0, dark: dark ?? 6 * 3600,
    /**
     * The sun at the run's `time` (s; `utc` the day's second it began at) from `latNow`, `lonNow`: its azimuth and its
     * altitude over the horizon as she sees it, lifted by the refraction low down.
     */
    sunAt(time, utc, latNow, lonNow) {
      const p = altAz('Sun', day + Math.min(utc + time, utc0 + this.dark) * 1000, latNow, lonNow);
      return { az: p.zn, alt: p.hc + 0.6 * smooth(-6, -1, p.hc) * (1 - smooth(3, 15, p.hc)) };
    }
  };
}
