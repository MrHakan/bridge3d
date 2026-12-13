// The radar's data column: own ship's sensors, the radar's own settings, EBL/VRM and the cursor, as the
// strings the panel shows. DOM-free, so node tests read the same text the panel does.
import { RADAR_RANGES } from './radar.js';
import { formatLat, formatLon } from './chart/geo.js';

const NM = 1852;

/** Pulse length by range scale (the exercise's guide, as PULSE_GUIDE's smear): short, medium, long. */
export const PULSES = Object.freeze([[1.5, 'SP'], [6, 'MP'], [Infinity, 'LP']]);

/** The pulse a range scale of `nm` transmits. */
export function pulseName(nm) {
  for (const [max, name] of PULSES) if (nm <= max + 1e-9) return name;
  return 'LP';
}

// A bearing to 0.1°, rounded first so 359.96 reads 000.0, not 360.0.
const deg1 = (v) => `${(((Math.round(v * 10) % 3600) + 3600) % 3600 / 10).toFixed(1).padStart(5, '0')}°`;

/**
 * The data column's strings. `r` is the radar's state, `sensors` the session's sensors (hdg, stw, cog,
 * sog, set, drift), `latLon` own ship's [lat, lon], `vectorMin` the target vector time, `trial` whether a
 * trial manoeuvre is shown.
 */
export function radarReadouts(r, sensors, latLon, vectorMin, trial = false) {
  const rg = RADAR_RANGES[r.range];
  return {
    range: `${rg.nm} NM`,
    rings: `${rg.rings} NM`,
    pulse: pulseName(rg.nm),
    // Relative motion only: own ship stays at the centre.
    mode: `${r.presentation} RM`,
    // On a trial manoeuvre the vectors are drawn relative to the trial motion, whatever is chosen.
    vector: trial ? `R ${vectorMin} MIN TRIAL` : `${r.vector} ${vectorMin} MIN`,
    trails: r.trails ? `${r.trailMode} ${r.trails} MIN` : 'OFF',
    tx: r.standby ? 'STBY' : 'TX',
    gain: String(Math.round(r.gain * 100)),
    sea: String(Math.round(r.sea * 100)),
    rain: String(Math.round(r.rain * 100)),
    hdg: deg1(sensors.hdg),
    stw: `${sensors.stw.toFixed(1)} kn`,
    cog: deg1(sensors.cog),
    sog: `${sensors.sog.toFixed(1)} kn`,
    set: sensors.drift > 0.05 ? `${deg1(sensors.set)} ${sensors.drift.toFixed(1)} kn` : '***',
    lat: latLon ? formatLat(latLon[0]) : '***',
    lon: latLon ? formatLon(latLon[1]) : '***',
    ebl: r.ebl.on ? `${deg1(r.ebl.bearing)}T` : 'OFF',
    vrm: r.vrm.on ? `${(r.vrm.range / NM).toFixed(3)} NM` : 'OFF'
  };
}

/** The cursor box: bearing and range from own ship and the position, or stars off the picture. */
export function cursorReadout(m, latLon) {
  if (!m) return { cbrg: '***', crng: '***', clat: '***', clon: '***' };
  return {
    cbrg: `${deg1(m.bearing)}T`,
    crng: `${(m.range / NM).toFixed(3)} NM`,
    clat: latLon ? formatLat(latLon[0]) : '***',
    clon: latLon ? formatLon(latLon[1]) : '***'
  };
}
