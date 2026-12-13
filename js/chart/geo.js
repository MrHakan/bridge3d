/* ==========================================================================
   Bridge 3D — Local chart projection and position formats
   --------------------------------------------------------------------------
   Each area works in metres east (e) and north (n) of its origin on a local
   equirectangular projection, scaled for the origin's latitude (WGS-84
   ellipsoid series). Across an area of a few tens of kilometres the scale
   error stays well under 0.5 %, far below the accuracy of the area data.
   A passage longer than that moves the frame with the ship (js/rebase.js):
   `frameShift` carries positions from one such frame to another.
   ========================================================================== */

/** Half the width of a suspension bridge tower's foundation in the water (m): the exercise's figure for a caisson. */
export const TOWER_RADIUS = 40;

const RAD = Math.PI / 180;

/** Metres per degree of latitude and longitude at latitude `lat`. */
export function metresPerDegree(lat) {
  const p = lat * RAD;
  return {
    lat: 111132.954 - 559.822 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p),
    lon: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p)
  };
}

export function createProjection(lat0, lon0) {
  const m = metresPerDegree(lat0);
  return Object.freeze({
    lat0, lon0,
    toEN: (lat, lon) => [(lon - lon0) * m.lon, (lat - lat0) * m.lat],
    toLatLon: (e, n) => [lat0 + n / m.lat, lon0 + e / m.lon]
  });
}

/**
 * The map from one local frame (`createProjection`) to another: per axis a scale and an offset.
 * Both frames are linear in latitude and longitude, so it is exact. Velocities (m/s) take the scales.
 */
export function frameShift(from, to) {
  const a = metresPerDegree(from.lat0), b = metresPerDegree(to.lat0);
  const sx = b.lon / a.lon, sy = b.lat / a.lat;
  const tx = (from.lon0 - to.lon0) * b.lon, ty = (from.lat0 - to.lat0) * b.lat;
  return Object.freeze({ sx, sy, tx, ty, e: (e) => e * sx + tx, n: (n) => n * sy + ty });
}

const pad = (v, width) => String(v).padStart(width, '0');

/** Degrees and decimal minutes: 41°04.830'N, 029°03.300'E. */
export function formatLat(lat, decimals = 3) {
  return formatDM(Math.abs(lat), 2, decimals) + (lat < 0 ? 'S' : 'N');
}

export function formatLon(lon, decimals = 3) {
  const wrapped = ((lon + 540) % 360) - 180;
  return formatDM(Math.abs(wrapped), 3, decimals) + (wrapped < 0 ? 'W' : 'E');
}

function formatDM(value, width, decimals) {
  let deg = Math.floor(value);
  let min = Number(((value - deg) * 60).toFixed(decimals));
  if (min >= 60) { deg += 1; min = 0; }
  return `${pad(deg, width)}°${pad(min.toFixed(decimals), decimals + 3)}'`;
}

/** Bearing (degrees true) and range (metres) from a to b, both {e, n}. */
export function bearingRange(a, b) {
  const de = b.e - a.e, dn = b.n - a.n;
  return { bearing: ((Math.atan2(de, dn) / RAD) + 360) % 360, range: Math.hypot(de, dn) };
}
