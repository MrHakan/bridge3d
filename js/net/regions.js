/* ==========================================================================
   Bridge 3D — Weather by position on a shared sea
   On a sea whose frame moves (the Mediterranean) the instructor may change
   the weather round one ship rather than for every ship: a region of
   REGION_GUIDE.nm round where she is. Each station takes the weather of
   where her own ship is, so a ship that sails out of a fog leaves it, and
   one that sails into it meets it. A region newer than another it covers
   the centre of replaces it; the weather for every ship clears them all.
   ========================================================================== */

/** The exercise's guide: a region's radius (nm), and how many there may be at once. */
export const REGION_GUIDE = Object.freeze({ nm: 30, max: 8 });

const RAD = Math.PI / 180;
/** Nautical miles between two latitudes and longitudes (the sphere's, ample for weather). */
export function distNm(lat1, lon1, lat2, lon2) {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * The weather at a latitude and longitude: the newest region round it, else `base` (the exercise's).
 * Each is `{visibility, sea, precip, k, vk}` (host steps: its change, its visibility's); a region also
 * has `lat`, `lon` and `nm`.
 */
export function weatherAt(base, regions, lat, lon) {
  for (let i = regions.length - 1; i >= 0; i--) {
    const r = regions[i];
    if (distNm(lat, lon, r.lat, r.lon) <= r.nm) return r;
  }
  return base;
}

/** The regions with `region` added: those whose centre it covers go, and the oldest beyond REGION_GUIDE.max. */
export function addRegion(regions, region) {
  const kept = regions.filter((r) => distNm(r.lat, r.lon, region.lat, region.lon) > region.nm);
  return [...kept, region].slice(-REGION_GUIDE.max);
}

/** Where a weather is from: the exercise's, or a region (by its place), so a ship that sails from one into another is told. */
export const regionKey = (w) => (w.lat === undefined ? 'base' : `${w.lat},${w.lon}`);
