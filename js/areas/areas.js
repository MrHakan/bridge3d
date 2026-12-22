/* ==========================================================================
   Bridge 3D — Areas
   --------------------------------------------------------------------------
   An area is the chart (data/areas/<id>.json), its seabed grid
   (<id>-grid.bin) and a scenario object with the interface colreg3d's
   traffic (sim-core) and 3D world (sim-world) expect.

   The Istanbul and Çanakkale Straits are built here on the strait axis that scripts/build-areas.mjs traces
   mid-channel.
   ========================================================================== */

import {
  SCENARIOS, KN, entity, makeShipSpec, setAt, placeAlong, spawnTow, pointInWindow, joinPoint, clearOf, anchorClear,
  COMMERCIAL, densityCount, weighted, valueNoise
} from '../colreg/sim-core.js';
import { angleDelta, norm360 } from '../colreg/navigation.js';
import { createProjection } from '../chart/geo.js';
import { IMAZU_RUN, IMAZU_CASE_COUNT, IMAZU_SOURCE } from '../colreg/imazu.js';
import { DOVER_TIDE } from '../tide.js';
import { createFleet, FLEET_GUIDE } from '../fishing.js';
import { laneJoin } from '../route.js';
import { OCEAN, OCEAN_SCENARIO } from './ocean.js';
import { loadMed } from './med.js';
import { withBerths } from '../berths.js';
import { loadCover, HOMES } from '../land-cover.js';
// ── Suez Canal: its published sections over the grid (js/canal.js), its convoys (js/areas/suez.js) ──
import { withCanal } from '../canal.js';
import { suezScenario } from './suez.js';
// ── end Suez Canal ──

const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const between = (rng, a, b) => a + (b - a) * rng();

export const AREA_LIST = Object.freeze([
  { id: 'med', label: 'Mediterranean Sea', basin: true, brief: 'The whole Mediterranean, from the Strait of Gibraltar to Port Said and the Çanakkale Strait: a passage so long it is almost free sailing, or no passage at all. The chart is drawn round her as she goes, from GEBCO depths and OpenStreetMap lights; traffic from every quarter. Approximate — not for navigation.' },
  { id: 'istanbul', label: 'Istanbul Strait', brief: 'The Bosphorus from the Sea of Marmara to the Black Sea: OpenStreetMap coastline and aids, modelled depths, a southerly surface current. Approximate — not for navigation.' },
  { id: 'canakkale', label: 'Çanakkale Strait', brief: 'The Dardanelles from the Aegean to Gelibolu: through the Narrows and round Nara Burnu against a south-westerly surface current. OpenStreetMap coastline and aids, modelled depths, the exercise\'s own traffic lanes. Approximate — not for navigation.' },
  { id: 'gibraltar', label: 'Strait of Gibraltar', brief: 'From the Atlantic past Tarifa to Europa Point: eastbound in the traffic separation scheme, across the ferries from Tarifa and Algeciras to Tangier and Ceuta, with the east-going surface current behind her. OpenStreetMap coastline, aids and scheme, EMODnet depths; the Bay of Gibraltar anchorages are the exercise\'s. Approximate — not for navigation.' },
  { id: 'dover', label: 'Dover Strait', brief: 'South-west through the Dover Strait from the North Foreland line: in the south-west-going lane of the world\'s busiest scheme, across the Dover–Calais and Dover–Dunkirk ferries and past the Varne, reporting to CALDOVREP, with the tide: the stream turns and the height of tide is under her keel. OpenStreetMap coastline, aids and scheme, EMODnet depths; the Downs anchorage is the exercise\'s. Approximate — not for navigation.' },
  { id: 'singapore', label: 'Singapore Strait', brief: 'Eastbound through the Phillip Channel and past Singapore to the South China Sea: in one of the busiest traffic separation schemes there is, past the anchorages, across the high-speed ferries to Batam, reporting to STRAITREP sector by sector against the west-going stream. OpenStreetMap coastline, aids and scheme, GEBCO depths. Approximate — not for navigation.' },
  { id: 'zhoushan', label: 'Zhoushan Fishing Grounds', brief: 'North on the coastal route along 123°00′E off the Zhoushan archipelago, through China MSA\'s collision warning zones, where the East China Sea\'s fishing fleets work: pair trawlers 200 m apart with one net between them, trawlers turning without warning and drift-netters lying to a kilometre of nets. Most show lights and shapes, fewer show on AIS. OpenStreetMap coastline and aids, GEBCO depths; the coastal route is the exercise\'s. Approximate — not for navigation.' },
  { id: 'izmit', label: 'Gulf of Izmit', brief: 'East into the Gulf of Izmit from the Sea of Marmara: past the Yalova pilot station, through the Dil narrows under the Osmangazi Bridge (64 m under the span), across the Eskihisar–Topçular ferries, to the anchorages off Hereke and Yarımca. Tankers for the refinery, vehicle carriers, ro-ros and general cargo. OpenStreetMap coastline and aids, EMODnet depths, the anchorages of the ports regulation; no traffic separation scheme is charted, and the traffic\'s tracks are the exercise\'s. Approximate — not for navigation.' },
  // ── Suez Canal: the area (js/areas/suez.js) ──
  { id: 'suez', label: 'Suez Canal', brief: 'The Suez Canal from the Port Said anchorage to Port Tewfik and the Suez anchorage: a convoy transit at the canal\'s set speed in a channel a few hundred metres wide, under the El Qantara bridge (70 m under the span), past the El Ferdan swing bridge standing open, through the Ballah bypass, Lake Timsah, the 2015 channel and the Great Bitter Lake. The convoys pass only where the canal has two channels. OpenStreetMap coastline and aids, the canal authority\'s published sections for the channel\'s depths, EMODnet outside it. Approximate — not for navigation.' },
  // ── end Suez Canal ──
  { id: 'imazu', label: 'Open sea: Imazu cases', generated: true, brief: `One of the ${IMAZU_CASE_COUNT} Imazu encounters in open water: one to three ships on collision courses, timed to meet you at the same point. They hold course and speed whatever you do. Track them on radar and AIS.` }
]);

/** Areas a link can open that the set-up does not list yet: the open ocean, whose frame moves with her. */
export const UNLISTED_AREAS = Object.freeze([
  { id: 'ocean', label: OCEAN_SCENARIO.label, generated: true, brief: OCEAN_SCENARIO.brief }
]);

/** An area of the set-up's list or a link's. */
export const findArea = (id) => AREA_LIST.find((a) => a.id === id) ?? UNLISTED_AREAS.find((a) => a.id === id) ?? null;

const NM = 1852;
/** Depth of the open-sea area (m): the Imazu scenario's seabed. */
const OPEN_SEA_DEPTH = 60;

/**
 * The open-sea chart for the Imazu cases, generated here: deep water with
 * no land and no aids, around the meeting point, at a notional position.
 */
export function openSeaChart() {
  const half = 26000, step = 1000, cols = (2 * half) / step + 1;
  const soundings = [];
  for (let n = -half + 2000; n < half; n += 4000) for (let e = -half + 2000; e < half; e += 4000) soundings.push([e, n, OPEN_SEA_DEPTH]);
  return {
    id: 'imazu', label: 'Open sea: Imazu cases', kind: 'fictional',
    origin: { lat: 36.5, lon: -24 },
    notice: 'Open sea at a notional position. Nothing here is charted.',
    attribution: [`Encounter geometry: ${IMAZU_SOURCE.cases}, tabulated in ${IMAZU_SOURCE.table} (CC BY 4.0).`],
    bounds: { e0: -half, e1: half, n0: -half, n1: half },
    land: [], contours: { 2: [], 5: [], 10: [], 20: [], 30: [], 50: [] }, soundings,
    lights: [], buoys: [], beacons: [], wrecks: [], anchorages: [], tss: null, bridges: [],
    grid: { file: null, e0: -half, n0: -half, step, cols, rows: cols, scale: 0.1 }
  };
}

/**
 * The open ocean's chart, generated here: no land, no aids and no soundings, at a notional position.
 * Its frame moves with her, so nothing on it is fixed to the frame; the grid is a token one.
 */
export function oceanChart() {
  const half = 26000, step = 2000, cols = (2 * half) / step + 1;
  return {
    id: 'ocean', label: OCEAN_SCENARIO.label, kind: 'fictional',
    origin: { ...OCEAN.origin },
    notice: 'Open ocean at a notional position. Nothing here is charted.',
    attribution: [],
    bounds: { e0: -half, e1: half, n0: -half, n1: half },
    land: [], contours: { 2: [], 5: [], 10: [], 20: [], 30: [], 50: [] }, soundings: [],
    lights: [], buoys: [], beacons: [], wrecks: [], anchorages: [], tss: null, bridges: [],
    grid: { file: null, e0: -half, n0: -half, step, cols, rows: cols, scale: 1 }
  };
}

/** Bilinear sampler over an Int16 grid (value × scale); clamps to the edges. */
export function createSampler(meta, data) {
  const { e0, n0, step, cols, rows, scale = 1 } = meta;
  if (data.length !== cols * rows) throw new Error(`Grid has ${data.length} values for ${cols}×${rows}`);
  return (e, n) => {
    const x = clamp((e - e0) / step, 0, cols - 1.0001), y = clamp((n - n0) / step, 0, rows - 1.0001);
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, k = j * cols + i;
    const a = data[k] * (1 - fx) + data[k + 1] * fx;
    const b = data[k + cols] * (1 - fx) + data[k + cols + 1] * fx;
    return (a * (1 - fy) + b * fy) * scale;
  };
}

/**
 * An area for a session. The Mediterranean (js/areas/med.js) is each session's own, at the start of its
 * `voyage`, its tiles under `medBase`; the others can be shared between sessions.
 */
export async function loadArea(id, { base = 'data/areas/', fetchImpl = globalThis.fetch, medBase = 'data/med/', voyage } = {}) {
  if (id === 'med') return loadMed({ base: medBase, fetchImpl, voyage });
  if (id === 'imazu') {
    const chart = openSeaChart();
    return makeArea(chart, new Int16Array(chart.grid.cols * chart.grid.rows).fill(-OPEN_SEA_DEPTH / chart.grid.scale));
  }
  if (id === 'ocean') {
    const chart = oceanChart();
    return makeArea(chart, new Int16Array(chart.grid.cols * chart.grid.rows).fill(-OCEAN.depth / chart.grid.scale));
  }
  const res = await fetchImpl(`${base}${id}.json`);
  if (!res.ok) throw new Error(`Area ${id}: HTTP ${res.status}`);
  const chart = await res.json();
  const [bin, cover] = await Promise.all([fetchImpl(`${base}${chart.grid.file}`), loadCover(id, { base, fetchImpl })]);
  if (!bin.ok) throw new Error(`Area ${id} grid: HTTP ${bin.status}`);
  return makeArea(chart, new Int16Array(await bin.arrayBuffer()), cover);
}

/**
 * Own ship's start on the exercise's passage plan (route.js `laneRoute`, along the lane whose
 * direction is 'north'). She is moved onto the line of that lane if she starts abreast of it, or if
 * `snap` (a start the area names on the lane's line carried back). She then heads for the plan's
 * first waypoint, so she starts on its track and on its course. Without the lane, the pose is unchanged.
 */
function onPlan(tss, { e, n, heading }, snap) {
  const line = tss?.lanes?.find((l) => l.direction === 'north')?.line;
  if (!(line?.length >= 4)) return { e, n, heading };
  const pts = [];
  for (let k = 0; k < line.length; k += 2) pts.push([line[k], line[k + 1]]);
  const j = laneJoin(pts, e, n);
  if (snap || (j.at >= 0 && j.at <= j.length)) ({ e, n } = j);
  const [we, wn] = pts[laneJoin(pts, e, n).k];
  return { e, n, heading: norm360(Math.atan2(we - e, wn - n) / RAD) };
}

/** `cover`: what stands on its land (js/land-cover.js), for the 3D window; null without one. */
export function makeArea(chart, gridData, cover = null) {
  const sample = withCanal(chart.canal, createSampler(chart.grid, gridData));
  const projection = createProjection(chart.origin.lat, chart.origin.lon);
  const scenario = chart.id === 'imazu' ? SCENARIOS.imazu : chart.id === 'ocean' ? OCEAN_SCENARIO : straitScenario(chart, sample, cover);
  // Depth below chart datum (m, positive in water) for the sounder, keel and radar.
  const depthAt = (e, n) => -(scenario.seabedAt ?? scenario.heightAt).call(scenario, e, n);
  // The grid's coverage: beyond it the sampler only repeats its edge, so nothing there is charted.
  const { e0, n0, step, cols, rows } = chart.grid;
  // A rebasing area's (js/rebase.js) is all of it, wherever the frame has moved.
  const covers = scenario.rebases ? () => true : (e, n) => e >= e0 && n >= n0 && e <= e0 + (cols - 1) * step && n <= n0 + (rows - 1) * step;
  const sampleCovered = (e, n) => (covers(e, n) ? sample(e, n) : -100);
  // The Imazu cases' planned track: due north through the meeting point to the waypoint and on. An
  // area with the exercise's own tracks plans along its eastbound one (`scenario.plannedTrack`).
  const plannedTrack = chart.id === 'imazu' ? [0, -IMAZU_RUN * NM, 0, IMAZU_RUN * NM, 0, (IMAZU_RUN + 2) * NM] : scenario.plannedTrack ?? null;
  return { id: chart.id, label: chart.label, chart, cover, sample, sampleCovered, covers, projection, scenario, depthAt, plannedTrack };
}

/* ── Strait axis ──────────────────────────────────────────────────────── */

/**
 * Arc-length helpers over a polyline [[e, n, half], …] running south to
 * north. Lateral offsets are positive to the RIGHT of northbound travel.
 */
export function createAxis(points) {
  const s = [0];
  for (let k = 1; k < points.length; k++) s.push(s[k - 1] + Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]));
  const length = s[s.length - 1];
  // Half-width smoothed to the narrowest within ±500 m, so lanes do not swing into bays.
  const half = points.map((_, k) => Math.min(...points.slice(Math.max(0, k - 2), k + 3).map((p) => p[2])));
  function at(dist) {
    const d = clamp(dist, 0, length);
    let k = 1;
    while (k < s.length - 1 && s[k] < d) k++;
    const a = points[k - 1], b = points[k];
    const t = (d - s[k - 1]) / (s[k] - s[k - 1] || 1);
    const de = b[0] - a[0], dn = b[1] - a[1], len = Math.hypot(de, dn) || 1;
    return {
      e: a[0] + de * t, n: a[1] + dn * t, half: half[k - 1] + (half[k] - half[k - 1]) * t,
      ue: de / len, un: dn / len, heading: norm360(Math.atan2(de, dn) / RAD)
    };
  }
  function locate(e, n) {
    let best = null;
    const last = points.length - 1;
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1], b = points[k];
      const de = b[0] - a[0], dn = b[1] - a[1], L2 = de * de + dn * dn || 1;
      const raw = ((e - a[0]) * de + (n - a[1]) * dn) / L2;
      const t = clamp(raw, 0, 1);
      const pe = a[0] + de * t, pn = a[1] + dn * t;
      const d = Math.hypot(e - pe, n - pn);
      if (!best || d < best.d) {
        const len = Math.sqrt(L2);
        // Right of travel: (un, -ue).
        const lateral = ((e - pe) * dn - (n - pn) * de) / len;
        // Beyond either end the along-track distance carries on (negative before the start).
        const beyond = (k === 1 && raw < 0 ? raw * len : 0) + (k === last && raw > 1 ? (raw - 1) * len : 0);
        best = { d, dist: s[k - 1] + t * len + beyond, lateral, half: half[k - 1] + (half[k] - half[k - 1]) * t, heading: norm360(Math.atan2(de, dn) / RAD) };
      }
    }
    return best;
  }
  /** Route along the axis at a fraction of the lane half-width, extended `ext` m beyond both ends. */
  function lane(k, northbound, { step = 400, ext = 0, isLand = null } = {}) {
    const pts = [];
    for (let d = 0; d <= length; d += step) {
      const p = at(d);
      const off = k * Math.max(60, p.half - 140);
      pts.push([p.e + p.un * off, p.n - p.ue * off]);
    }
    const out = [];
    if (ext > 0) {
      const p0 = at(0), p1 = at(length);
      for (let x = ext; x > 0; x -= step) {
        const off = k * Math.max(60, p0.half - 140);
        out.push([p0.e - p0.ue * x + p0.un * off, p0.n - p0.un * x - p0.ue * off]);
      }
      out.push(...pts);
      for (let x = step; x <= ext; x += step) {
        const off = k * Math.max(60, p1.half - 140);
        out.push([p1.e + p1.ue * x + p1.un * off, p1.n + p1.un * x - p1.ue * off]);
      }
    } else out.push(...pts);
    const route = isLand ? out.filter(([e, n]) => !isLand(e, n)) : out;
    return northbound ? route : route.reverse();
  }
  return { points, length, at, locate, lane };
}

/* ── Istanbul and Çanakkale Straits ──────────────────────────────────── */

// Water a ferry keeps under her along a crossing and at the piers (m): the exercise's guide.
const FERRY_DEPTH = 7;

const FERRIES = [
  // [lat, lon] pairs of piers: Karaköy–Kadıköy, Eminönü–Üsküdar, Beşiktaş–Üsküdar, Emirgan–Kanlıca, Sarıyer–Anadolu Kavağı.
  [[41.0216, 28.9772], [40.9925, 29.0219]],
  [[41.0177, 28.9745], [41.0262, 29.0116]],
  [[41.0418, 29.0072], [41.0268, 29.0125]],
  [[41.1046, 29.0557], [41.0997, 29.0662]],
  [[41.1681, 29.0566], [41.1738, 29.0883]]
];

// Strait of Gibraltar crossings (lat, lon), from off each harbour's mouth where the grid has water for a
// hull (OpenStreetMap's routes end at the piers): high-speed craft Tarifa–Tangier and Algeciras–Ceuta,
// ro-pax Algeciras–Tanger Med out of the bay clear of Punta Carnero (`via`).
const GIBRALTAR_FERRIES = [
  { piers: [[36.0084, -5.5986], [35.7946, -5.806]], hsc: true },
  { piers: [[36.119, -5.4277], [35.8988, -5.3163]], hsc: true },
  { piers: [[36.119, -5.4277], [35.8858, -5.5115]], via: [[36.06, -5.40]], L: [120, 180], speedKn: [18, 21] }
];

// Singapore Strait crossings (lat, lon): high-speed craft of 35 to 45 m at 24 to 30 kn across the scheme,
// HarbourFront to Sekupang and to Harbour Bay (Batam) and Tanah Merah to Batam Centre. The HarbourFront
// boats start off the Southern Islands, where GEBCO's grid first has water for a hull; the rest follows
// OpenStreetMap's routes.
const SINGAPORE_FERRIES = [
  { piers: [[1.2203, 103.7930], [1.1330, 103.9168]], via: [[1.1956, 103.8858], [1.1659, 103.9080]], hsc: true, L: [35, 45], speedKn: [24, 30] },
  { piers: [[1.2203, 103.7950], [1.1532, 103.9897]], via: [[1.1800, 103.9400]], hsc: true, L: [35, 45], speedKn: [24, 30] },
  { piers: [[1.3067, 103.9939], [1.1470, 104.0628]], via: [[1.2452, 104.0584], [1.1734, 104.0620]], hsc: true, L: [35, 45], speedKn: [24, 30] }
];

// Dover Strait crossings (lat, lon): ro-pax ferries of 180 to 215 m at 18 to 22 kn from Dover to Calais
// and to Dunkirk, across both lanes, along OpenStreetMap's routes.
const DOVER_FERRIES = [
  { piers: [[51.1211, 1.3405], [50.9721, 1.8380]], via: [[51.0957, 1.4282], [51.0517, 1.5472], [51.0043, 1.6487], [50.9638, 1.7479]], L: [180, 215], speedKn: [18, 22] },
  { piers: [[51.1211, 1.3405], [51.0396, 2.1674]], via: [[51.1100, 1.3897], [51.1225, 1.5727], [51.0492, 1.7425], [51.0424, 2.0208], [51.0440, 2.1500]], L: [180, 215], speedKn: [18, 22] }
];

// Çanakkale ferry crossings, pier to pier (lat, lon; approximate, snapped to water): Kilitbahir and
// Eceabat across the Narrows from Çanakkale, and Gelibolu–Lapseki at the northern end.
const CANAKKALE_FERRIES = [
  [[40.1478, 26.3795], [40.1525, 26.4035]],
  [[40.1840, 26.3575], [40.1530, 26.4040]],
  [[40.4078, 26.6713], [40.3458, 26.6858]]
];

// Gulf of Izmit crossings, along OpenStreetMap's routes (lat, lon): the car ferry Eskihisar–Topçular
// across the gulf west of the narrows (way 4640660), and the city's passenger boats Hereke–Karamürsel
// (way 1211249680), whose size and speed are the exercise's guess.
const IZMIT_FERRIES = [
  { piers: [[40.7658, 29.4223], [40.6914, 29.4336]] },
  { piers: [[40.7822, 29.6154], [40.6947, 29.6146]], L: [30, 45], speedKn: [10, 13] }
];

// ── Suez Canal: the ferries across the canal, along OpenStreetMap's routes (lat, lon of each end; way ids) ──
const SUEZ_FERRIES = [
  { piers: [[31.2540, 32.3135], [31.2592, 32.3102]], L: [40, 60], speedKn: [6, 8] },   // Port Said–Port Fouad, way 87556966
  { piers: [[31.2035, 32.3359], [31.2024, 32.3408]], L: [30, 45], speedKn: [5, 7] },   // way 1058496148
  { piers: [[30.8574, 32.3148], [30.8573, 32.3181]], L: [30, 45], speedKn: [5, 7] },   // El Qantara, way 88091952
  { piers: [[30.8416, 32.3152], [30.8417, 32.3188]], L: [30, 45], speedKn: [5, 7] },   // way 313088249
  { piers: [[30.6686, 32.3345], [30.6680, 32.3382]], L: [30, 45], speedKn: [5, 7] },   // way 89200966
  { piers: [[30.6636, 32.3449], [30.6633, 32.3484]], L: [30, 45], speedKn: [5, 7] },   // way 500748722
  { piers: [[30.5870, 32.3294], [30.5873, 32.3333]], L: [30, 45], speedKn: [5, 7] },   // way 500748730
  { piers: [[30.4708, 32.3486], [30.4702, 32.3451]], L: [30, 45], speedKn: [5, 7] },   // way 88741029
  { piers: [[30.4706, 32.3534], [30.4710, 32.3568]], L: [30, 45], speedKn: [5, 7] },   // way 500748736
  { piers: [[30.0431, 32.5737], [30.0429, 32.5772]], L: [30, 45], speedKn: [5, 7] }    // way 88699441
];
// ── end Suez Canal ──

/**
 * Ships of the gulf that sim-core has no type for: a vehicle carrier and a ro-ro cargo ship, both
 * drawn with the ro-pax ferry's hull and named for what they are, with AIS type Cargo.
 */
const LOOKALIKES = {
  vehicle: { model: 'ferry', label: 'Vehicle carrier', L: [180, 200], speedKn: [15, 18] },
  roro: { model: 'ferry', label: 'Ro-ro cargo ship', L: [140, 195], speedKn: [15, 19] }
};

/**
 * What differs between the straits. `start` and `end` are distances along the axis (m): the
 * exercise's passage. `current` is the exercise's surface current model (kn = clamp(kn × ref /
 * half-width, min, max)), not a tidal-stream prediction; `waterDensity` the exercise's assumption.
 */
const STRAITS = {
  istanbul: {
    label: 'Istanbul Strait',
    // Brackish Black Sea water in the southbound surface current (exercise assumption for the whole strait).
    waterDensity: 1.014,
    objective: 'Transit northbound in the eastern lane and clear the Black Sea entrance.',
    start: () => 1500, end: (length) => length - 900,
    // About 2 kn in mid-channel, faster where the strait narrows (to 3.8 kn).
    current: { kn: 2.0, ref: 420, min: 0.8, max: 3.8 },
    ferries: FERRIES, terrainStep: 175
  },
  canakkale: {
    label: 'Çanakkale Strait',
    // Marmara surface water in the south-westerly outflow (exercise assumption for the whole strait).
    waterDensity: 1.018,
    objective: 'Transit northbound in the eastern lane through the Narrows and round Nara Burnu.',
    // From 10 km below the Narrows to the open reach past Nara Burnu (about 24 km).
    start: () => 14000, end: () => 38000,
    // About 1.5 kn in the open reaches, to 3.5 kn in the Narrows and off Nara Burnu.
    current: { kn: 1.5, ref: 1800, min: 1.0, max: 3.5 },
    ferries: CANAKKALE_FERRIES, terrainStep: 220
  },
  gibraltar: {
    label: 'Strait of Gibraltar',
    // Atlantic surface water in the east-going inflow (exercise assumption for the whole strait).
    waterDensity: 1.026,
    objective: 'Transit eastbound in the southern lane of the traffic separation scheme and clear Europa Point.',
    // West of the GIBREP meridian (5°58′W) on the line of the eastbound lane, to past the scheme's eastern end.
    startAt: [35.8858, -5.99], endAt: [36.00, -5.36],
    // The Atlantic inflow sets east: about 1 m/s (2 kn) in the Tarifa narrows, slacker where the strait
    // widens and by the shores (a mean, without its tidal and wind-driven swings: the exercise's model).
    current: { kn: 2.0, ref: 7300, min: 1.2, max: 2.6, sign: 1, fadeM: 12000 },
    // A strait 14 km wide with a traffic separation scheme: Rule 10, not Rule 9's narrow channel.
    narrow: false,
    ferries: GIBRALTAR_FERRIES, ferryCount: [2, 3, 3], terrainStep: 300,
    // Densities: lane ships (both lanes), anchored ships, fishing vessels (light, moderate, heavy).
    laneCount: [6, 10, 14], anchorCount: [6, 10, 16], fishCount: [2, 4, 6],
    // Traffic joins the lanes 20 km out, where own ship starts.
    laneExt: 20000,
    // Fishing vessels work the strait between the lanes and the shelf, not along the shore.
    fishOff: (rng, half) => between(rng, 0.35, 0.75) * half
  },
  singapore: {
    label: 'Singapore Strait',
    // Warm tropical sea water (exercise assumption).
    waterDensity: 1.022,
    objective: 'Transit eastbound in the eastbound lane through the Phillip Channel and past 104°02.1′E.',
    // On the eastbound lane south-west of the Phillip Channel, to past STRAITREP's sector 8/9 limit.
    startAt: [1.0633, 103.616], endAt: [1.247, 104.045],
    // A tidal stream, here west-going against her: about 1.5 kn, to 2.5 kn in the Phillip Channel (the
    // exercise's model: one direction for the whole run, without its turn).
    // Its band is at least 8 km either side of the axis: the lanes stand off it among the islands.
    current: { kn: 1.5, ref: 4200, min: 0.8, max: 2.5, sign: -1, fadeM: 8000, band: 8000 },
    // A traffic separation scheme in a strait some 10 km wide: Rule 10.
    narrow: false,
    ferries: SINGAPORE_FERRIES, ferryCount: [2, 3, 3], terrainStep: 300,
    // One of the world's busiest straits: lane ships, anchored ships and a few fishing boats.
    laneCount: [8, 13, 18], anchorCount: [8, 14, 20], fishCount: [1, 2, 3],
    laneExt: 8000, laneTries: 3
  },
  dover: {
    label: 'Dover Strait',
    waterDensity: 1.025,
    objective: 'Transit south-west in the south-west-going lane of the traffic separation scheme, across the ferries and past the Varne.',
    // In the south-west-going lane 3.5 km before the CALDOVREP line, to south-west of the Varne.
    startAt: [51.3125, 1.835], endAt: [50.93, 1.26],
    // The tidal stream's shape: 1 kn south-west-going where the strait is narrowest (half-width 15.2 km),
    // slacker where it widens and by the shores. js/tide.js sets its rate and direction from the time.
    current: { kn: 1, ref: 15200, min: 0.6, max: 1, sign: 1, fadeM: 12000 },
    tide: DOVER_TIDE,
    // A strait 33 km wide with a traffic separation scheme: Rule 10.
    narrow: false,
    ferries: DOVER_FERRIES, ferryCount: [2, 2, 2], terrainStep: 300,
    // The busiest scheme in the world: lane ships, a few at anchor in the Downs, Boulogne's trawlers.
    laneCount: [10, 16, 22], anchorCount: [3, 5, 7], fishCount: [2, 3, 5],
    laneExt: 8000, laneTries: 3,
    // The Varne lies under the south-west-going lane's centre line: its ships pass north-west of it
    // (two in three) or south-east, between it and the separation zone (m right of the centre line).
    laneOff: { north: [[900, 1500], [900, 1500], [-1800, -1500]] },
    fishOff: (rng, half) => between(rng, 0.45, 0.85) * half
  },
  zhoushan: {
    label: 'Zhoushan Fishing Grounds',
    waterDensity: 1.022,
    objective: 'Make the coastal route north along 123°00′E through collision warning zone 19, keeping clear of the fishing fleet, to past 30°21′N.',
    // South of collision warning zone 19 on the coastal route, to 6 NM north of it.
    startAt: [30.01, 123.0], endAt: [30.355, 123.0],
    // The shelf's tidal streams turn round the clock; the exercise's model is a weak north-going
    // set of half a knot (the coastal current), the same for the whole run.
    current: { kn: 0.5, ref: 20000, min: 0.4, max: 0.6, sign: 1, fadeM: 20000, band: 30000 },
    // Open water on the shelf: no narrow channel, and the coastal route's lanes are the exercise's.
    narrow: false,
    ferries: [], ferryCount: [0, 0, 0], terrainStep: 300,
    // Coastal traffic on the route, and the fishing fleet (js/fishing.js) round her.
    laneCount: [4, 6, 9], anchorCount: [0, 0, 0], fishCount: [0, 0, 0],
    laneExt: 8000, laneTries: 3,
    fleet: true
  },
  izmit: {
    label: 'Gulf of Izmit',
    // Marmara surface water (the exercise's assumption for the whole gulf, as in the Çanakkale Strait).
    waterDensity: 1.018,
    objective: 'Make the passage east from the Marmara through the Dil narrows under the Osmangazi Bridge to off the Hereke and Yarımca anchorages.',
    // West of the Yalova pilot station, to abeam the line between the Hereke and Yarımca anchorages.
    startAt: [40.728, 29.32], endAt: [40.728, 29.65],
    // The gulf has no strong stream: the exercise's model is a weak westerly set, a little faster in the narrows.
    current: { kn: 0.3, ref: 1500, min: 0.2, max: 0.6, sign: -1, fadeM: 6000 },
    // A gulf 2.5 to 10 km wide with no scheme: neither Rule 9's narrow channel nor Rule 10's lanes.
    narrow: false,
    // No scheme is charted: the traffic keeps to the exercise's tracks, each 30% of the way from the
    // gulf's mid-line to its starboard shore (at most 900 m off it, nearer it where the water within
    // 200 m is under 30 m); her plan is the eastbound one.
    tracks: { k: 0.3, maxOff: 900, floor: 30 },
    ferries: IZMIT_FERRIES, ferryCount: [1, 2, 2], terrainStep: 250,
    // The exercise's mix, not a count: tankers for the refinery and the chemical terminals, vehicle
    // carriers and ro-ros, general cargo, bulk and container ships for the port terminals, tows.
    mix: [['tanker', 28], ['vehicle', 12], ['roro', 8], ['coaster', 20], ['bulk', 12], ['container', 12], ['tow', 8]],
    laneCount: [4, 7, 10], anchorCount: [3, 6, 9], fishCount: [1, 2, 4],
    laneExt: 6000, laneTries: 3,
    // The fuel barges' anchorage is the barges', not a ship's.
    anchorSkip: ['Fuel barges anchorage']
  },
  // ── Suez Canal: the base the convoys' scenario (js/areas/suez.js) builds on ──
  suez: {
    label: 'Suez Canal',
    // Sea water from both ends (the exercise's assumption for the whole canal).
    waterDensity: 1.027,
    objective: 'Transit the canal in your convoy.',
    startAt: [31.30, 32.312], endAt: [29.93, 32.57],
    // No stream in the canal (the exercise's model); the convoys' scenario sets it to nothing.
    current: { kn: 0, ref: 1, min: 0, max: 0 },
    // A canal with its own Rules of Navigation; Rule 9's narrow channel as well.
    narrow: true,
    // The canal's ferries are small: 5 m of water 15 m round their landings at the banks (the exercise's).
    ferries: SUEZ_FERRIES, ferryWater: [5, 15], ferryCount: [0, 0, 0], terrainStep: 125,
    laneCount: [0, 0, 0], anchorCount: [0, 0, 0], fishCount: [0, 0, 0]
  }
  // ── end Suez Canal ──
};

function straitScenario(chart, sample, cover = null) {
  const cfg = STRAITS[chart.id];
  if (!cfg) throw new Error(`No scenario for area ${chart.id}`);
  const P = createProjection(chart.origin.lat, chart.origin.lon);
  const axis = createAxis(chart.axis);
  // The berths' dredged water (js/berths.js) is water, though the grid's coarse cells have the coast in it.
  const seabedAt = withBerths(chart.berths, (e, n) => sample(e, n));
  const isLand = (e, n) => seabedAt(e, n) > 0;
  const { e0, e1, n0, n1 } = chart.bounds;
  const at = (ll) => axis.locate(...P.toEN(...ll)).dist;
  const START = cfg.startAt ? at(cfg.startAt) : cfg.start(axis.length), END = cfg.endAt ? at(cfg.endAt) : cfg.end(axis.length);

  /** Whether a circle of `clear` m round (e, n) is all at least `depth` m deep. */
  function deepAround(e, n, depth, clear) {
    // A 12.5 m lattice over the disc plus one lattice step, so no part of the disc falls between samples.
    const R2 = (clear + 12.5) ** 2;
    for (let y = -clear - 12.5; y <= clear + 12.5; y += 12.5) {
      for (let x = -clear - 12.5; x <= clear + 12.5; x += 12.5) {
        if (x * x + y * y <= R2 && -sample(e + x, n + y) < depth) return false;
      }
    }
    return true;
  }

  /** Nearest point within `r` m of (e, n) with room for a hull: `depth` m of water `clear` m all round. */
  // A small canal ferry's landings lie at the bank: an area may set the water her piers need (`ferryWater`).
  const [ferryDepth, ferryClear] = cfg.ferryWater ?? [FERRY_DEPTH, 50];
  function snapWater(e, n, depth = ferryDepth, r = 800, clear = ferryClear) {
    for (let rad = 0; rad <= r; rad += 25) {
      for (let a = 0; a < 360; a += rad ? Math.max(6, 900 / rad) : 360) {
        const pe = e + rad * Math.sin(a * RAD), pn = n + rad * Math.cos(a * RAD);
        if (deepAround(pe, pn, depth, clear)) return [pe, pn];
      }
    }
    return null;
  }

  /** Whether a straight leg keeps `depth` m of water under it, sampled every 25 m. */
  const clearLeg = (a, b, depth = ferryDepth) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = 0; d <= L; d += 25) {
      const t = L ? d / L : 0;
      if (-sample(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) < depth) return false;
    }
    return true;
  };

  /** A ferry crossing between two piers: direct, or round one waypoint off a headland; null if neither works. */
  function ferryPath(pa, pb) {
    if (clearLeg(pa, pb)) return [pa, pb];
    const L = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) || 1;
    const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], nrm = [-(pb[1] - pa[1]) / L, (pb[0] - pa[0]) / L];
    for (let off = 100; off <= 2500; off += 100) {
      for (const side of [1, -1]) {
        const m = [mid[0] + nrm[0] * off * side, mid[1] + nrm[1] * off * side];
        if (clearLeg(pa, m) && clearLeg(m, pb)) return [pa, m, pb];
      }
    }
    return null;
  }

  // Each crossing: its piers, its waypoints (`via`, where one off a headland would not do) and, for
  // some, the craft (high-speed craft, a ro-pax's length and speed).
  const crossings = cfg.ferries.map((f) => (Array.isArray(f) ? { piers: f } : f)).map((f) => {
    const [a, b] = f.piers;
    const pa = snapWater(...P.toEN(...a)), pb = snapWater(...P.toEN(...b));
    const via = (f.via ?? []).map((ll) => P.toEN(...ll)), legs = pa && pb ? [pa, ...via, pb] : null;
    const path = !legs ? null : via.length ? (legs.every((p, i) => !i || clearLeg(legs[i - 1], p)) ? legs : null) : ferryPath(pa, pb);
    return path ? { ...f, path } : null;
  }).filter(Boolean);
  const ferryRoutes = crossings.map((c) => c.path);

  const anchorRings = (chart.anchorages ?? []).filter((a) => !cfg.anchorSkip?.includes(a.name)).map((a) => a.ring).filter((r) => r?.length >= 6);
  // The fishing fleet, where the area has one: in the chart's frame, 1 km in from its edges, and in
  // water deep enough for it.
  const fleetWater = cfg.fleet ? (e, n) => e > e0 + 1000 && e < e1 - 1000 && n > n0 + 1000 && n < n1 - 1000 && -sample(e, n) >= FLEET_GUIDE.depth : null;
  const fleet = cfg.fleet ? createFleet({ water: fleetWater }) : null;
  const inRing = (ring, e, n) => {
    let inside = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
      if ((yi > n) !== (yj > n) && e < ((xj - xi) * (n - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };

  /* The traffic separation scheme drives both the lane rule and the traffic: the charted one, or
     where the chart has none the exercise's own along the axis (tss.source 'exercise'). */
  const tss = chart.tss ?? { zones: [], lines: [], lanes: [] };

  /* Where no scheme is charted (`cfg.tracks`), the exercise's own tracks along the axis, one each way
     to starboard of the mid-line, for the traffic and her plan. Not charted: neither drawn nor ruled.
     Where the water within 200 m of a track is shoaler than `floor`, it closes in on the mid-line. */
  const tracks = cfg.tracks ? exerciseTracks(cfg.tracks) : null;
  function exerciseTracks({ k, maxOff, floor = 0, step = 300 }) {
    const line = (sign) => {
      const out = [];
      for (let d = 0; d <= axis.length; d += step) {
        const p = axis.at(d);
        let off = Math.min(maxOff, k * Math.max(60, p.half - 140));
        while (off > 0 && !deepAround(p.e + p.un * sign * off, p.n - p.ue * sign * off, floor, 200)) off = Math.max(0, off - 50);
        out.push(p.e + p.un * sign * off, p.n - p.ue * sign * off);
      }
      return out;
    };
    const south = line(-1), back = [];
    for (let i = south.length - 2; i >= 0; i -= 2) back.push(south[i], south[i + 1]);
    return { north: line(1), south: back };
  }
  /** Her start at `ll` (lat, lon) put on the line of a track, heading for its next point. */
  const startOn = (line, ll, spec) => ({ ...onPlan({ lanes: [{ direction: 'north', line }] }, { e: P.toEN(...ll)[0], n: P.toEN(...ll)[1], heading: 0 }, true), telegraph: spec.L > 60 ? 3 : 2 });

  /** Distance from (e, n) to a flat polyline, and the direction of the nearest segment. */
  function nearLine(line, e, n) {
    let d = Infinity, heading = 0;
    for (let k = 2; k < line.length; k += 2) {
      const ax = line[k - 2], ay = line[k - 1], ex = line[k] - ax, ey = line[k + 1] - ay, L2 = ex * ex + ey * ey || 1;
      const t = clamp(((e - ax) * ex + (n - ay) * ey) / L2, 0, 1);
      const dk = Math.hypot(e - ax - ex * t, n - ay - ey * t);
      if (dk < d) { d = dk; heading = norm360(Math.atan2(ex, ey) / RAD); }
    }
    return { d, heading };
  }

  /**
   * A route along the scheme's lane for `direction` ('north' | 'south'), `off` m
   * to the right of its centre line, extended `ext` m beyond both ends, keeping
   * only points with `depth` m of water. Lane lines run in the direction of traffic flow.
   */
  function chartLane(direction, off, { step = 300, ext = 4000, depth = 14 } = {}) {
    const line = tss.lanes.find((l) => l.direction === direction)?.line ?? tracks?.[direction];
    if (!line) return [];
    const pts = [];
    // Only points on the chart: a ship has no depth to steer by off it.
    const { e0, e1, n0, n1 } = chart.bounds;
    const push = (e, n, ue, un) => {
      const p = [e + un * off, n - ue * off];
      if (p[0] >= e0 && p[0] <= e1 && p[1] >= n0 && p[1] <= n1) pts.push(p);
    };
    for (let k = 2; k < line.length; k += 2) {
      const ax = line[k - 2], ay = line[k - 1], ex = line[k] - ax, ey = line[k + 1] - ay, L = Math.hypot(ex, ey) || 1;
      const ue = ex / L, un = ey / L;
      if (k === 2) for (let x = ext; x > 0; x -= step) push(ax - ue * x, ay - un * x, ue, un);
      for (let d = 0; d < L; d += step) push(ax + ue * d, ay + un * d, ue, un);
      if (k === line.length - 2) for (let x = 0; x <= ext; x += step) push(line[k] + ue * x, line[k + 1] + un * x, ue, un);
    }
    // Keep the longest run of deep waypoints joined by legs that stay deep: never bridge a gap over land.
    let best = [], run = [];
    for (const p of pts) {
      const ok = -sample(p[0], p[1]) >= depth && (!run.length || clearLeg(run[run.length - 1], p, depth));
      if (ok) run.push(p);
      else { if (run.length > best.length) best = run; run = -sample(p[0], p[1]) >= depth ? [p] : []; }
    }
    return run.length > best.length ? run : best;
  }

  const separationLine = tss.source === 'exercise' ? 'the exercise\'s separation line' : 'the charted separation line';

  const scenario = {
    id: chart.id,
    label: cfg.label,
    waterDensity: cfg.waterDensity,
    brief: AREA_LIST.find((a) => a.id === chart.id).brief,
    objective: cfg.objective,
    narrow: cfg.narrow ?? true,
    /** The area's tide (js/tide.js), where it has one: the session sets the stream and the height of tide from it. */
    tide: cfg.tide ?? null,
    /** Whether the area has a fishing fleet (js/fishing.js) for the briefing. */
    fleet: !!cfg.fleet,
    /** Where the fleet's vessels can work: in the chart's frame and deep enough (js/fleet-agents.js). */
    fleetWater,
    axis,
    narrowAt(e, n) {
      if (cfg.narrow === false) return false;
      const p = axis.locate(e, n);
      return p.dist > 600 && p.dist < axis.length - 600 && Math.abs(p.lateral) < p.half + 300;
    },
    start: (spec) => {
      // A named start (`startAt`) is put on the line of the lane she is to join. Otherwise she starts
      // on the starboard side of the strait's axis. Either way she heads along the passage plan.
      const p = axis.at(START), off = 0.45 * Math.max(60, p.half - 140);
      const [e, n] = cfg.startAt ? P.toEN(...cfg.startAt) : [p.e + p.un * off, p.n - p.ue * off];
      return { ...onPlan(tracks ? { lanes: [{ direction: 'north', line: tracks.north }] } : tss, { e, n, heading: p.heading }, !!cfg.startAt), telegraph: spec.L > 60 ? 3 : 2 };
    },
    /** The exercise's tracks where no scheme is charted (null where one is), her plan the eastbound one. */
    tracks,
    plannedTrack: tracks?.north ?? null,
    startOn,
    /** Distance along the axis (m) of a position (lat, lon): a passage's ends. */
    alongAt: at,
    isLand,
    heightAt: (e, n) => sample(e, n),
    // The keel's seabed: the grid's, with the berths' pockets, basins and channels dredged (js/berths.js).
    seabedAt,
    /**
     * Surface current along the axis: against it, out of the strait's northern end (south towards
     * the Sea of Marmara in the Istanbul Strait, south-west towards the Aegean in the Çanakkale
     * Strait), or with it where `sign` is 1 (east, into the Mediterranean, in the Strait of
     * Gibraltar): faster where the strait narrows, slacker by the banks, fading out in the open sea
     * beyond either entrance. An exercise model (STRAITS[id].current), not a tidal-stream prediction.
     * Where the area has a tide (the Dover Strait) this is the stream's shape at 1 kn south-west-going,
     * and the session scales and turns it with the tide.
     */
    current(e, n) {
      const p = axis.locate(e, n);
      const off = Math.abs(p.lateral) / Math.max(p.half, cfg.current.band ?? 1);
      if (off >= 1.05) return [0, 0];
      const c = cfg.current;
      const fade = clamp(1 - Math.max(-p.dist, p.dist - axis.length, 0) / (c.fadeM ?? 2500), 0, 1);
      const kn = clamp(c.kn * (c.ref / Math.max(p.half, 200)), c.min, c.max) * (0.35 + 0.65 * (1 - Math.min(1, off) ** 2)) * fade;
      const h = p.heading * RAD, sign = c.sign ?? -1;
      return [sign * Math.sin(h) * kn * KN, sign * Math.cos(h) * kn * KN];
    },
    // Near the shore the 3D ground is laid at the chart grid's own fineness (js/colreg/sim-world.js).
    terrain: { e0, e1, n0, n1, step: cfg.terrainStep, fine: chart.grid.step },
    progress: (own) => clamp((axis.locate(own.e, own.n).dist - START) / (END - START), 0, 1),
    done: (own) => axis.locate(own.e, own.n).dist > END,
    tss,
    chartLane,
    ferryRoutes,
    /** Lane rule against the scheme (charted, or the exercise's): the nearest lane line gives the lane and its flow. */
    warnings(own) {
      const sep = Math.min(Infinity, ...tss.lines.map((l) => nearLine(l, own.e, own.n).d));
      // Charted separation zones, and 40 m either side of the separation line (this exercise's guide).
      if (sep < 40 || tss.zones.some((z) => inRing(z, own.e, own.n))) {
        return [{ id: 'zone', rule: 'Rule 10(b)(ii)', text: `In the separation zone — keep clear of it (exercise guide: 40 m either side of ${separationLine}).` }];
      }
      if (!tss.lanes.length) return [];
      let lane = null;
      for (const l of tss.lanes) {
        const near = nearLine(l.line, own.e, own.n);
        if (!lane || near.d < lane.d) lane = near;
      }
      // 1200 m from either lane line is this exercise's guide for being inside the scheme.
      if (lane.d > 1200) return [];
      if (Math.abs(angleDelta(own.heading, lane.heading)) > 110) {
        return [{ id: 'lane', rule: 'Rule 10(b)(i)', text: 'Wrong traffic lane — proceed in the general direction of traffic flow for the lane you are in.' }];
      }
      return [];
    },
    aids: () => [],
    houses(rng, count = 1400) {
      const out = [];
      // Where homes are, if the area knows (js/land-cover.js): most tries fall elsewhere then.
      for (let tries = 0; out.length < count && tries < count * (cover ? 30 : 6); tries++) {
        const p = axis.at(rng() * axis.length);
        const side = rng() < 0.5 ? -1 : 1;
        const d = p.half + 30 + 1400 * rng() ** 1.7;
        const e = p.e + side * p.un * d, n = p.n - side * p.ue * d;
        if (cover && cover.at(e, n) !== HOMES) continue;
        const h = sample(e, n);
        if (h <= 0.8 || h > 150) continue;
        out.push({ e, n, h, w: between(rng, 9, 18), d: between(rng, 8, 15), storeys: 1 + Math.floor(rng() * rng() * 7), rot: rng() * Math.PI });
      }
      return out;
    },
    populate(ctx, own, add) {
      const { rng, density } = ctx;
      // Where the lanes part far from her start, a ship that finds no room in one gets `laneTries` goes.
      const laneN = densityCount(density, cfg.laneCount ?? [5, 9, 13]);
      for (let i = 0, made = 0; made < laneN && i < laneN * (cfg.laneTries ?? 1); i++) if (this.spawnLane(ctx, own, add, rng() < 0.5, true)) made++;
      crossings.slice(0, densityCount(density, cfg.ferryCount ?? [2, 3, 5])).forEach((c) => {
        const route = c.path, r = rng() < 0.5 ? route : [...route].reverse();
        // High-speed craft: a catamaran of 80 to 100 m at 30 to 36 kn unless the crossing gives its own (the exercise's guide).
        const L = c.L ? between(rng, ...c.L) : c.hsc ? between(rng, 80, 100) : between(rng, 55, 80);
        const speedKn = c.speedKn ? between(rng, ...c.speedKn) : c.hsc ? between(rng, 30, 36) : between(rng, 11, 14);
        const s = add(entity('ferry', rng, { L, status: 'underway', route: r.map((p) => [...p]), mode: 'route', loop: 'pingpong', dwell: 60, speedKn, yields: true }));
        // On her timetable: she is there when a ship gets to her crossing (sim-core retires other traffic 16 km off).
        s.ferry = s.scheduled = true;
        if (c.hsc) s.hsc = true;
        setAt(s, 0);
        s.speed = 0;
        s.waitUntil = rng() * 90;
      });
      for (let i = 0; i < densityCount(density, cfg.fishCount ?? [1, 3, 4]); i++) {
        const type = rng() < 0.6 ? 'trawler' : 'sailboat';
        const d0 = between(rng, 2500, axis.length - 4000), span = between(rng, 900, 1600);
        const side = rng() < 0.5 ? -1 : 1;
        const route = [];
        for (let k = 0; k <= 5; k++) {
          const p = axis.at(d0 + (span * k) / 5);
          const off = side * (cfg.fishOff ? cfg.fishOff(rng, p.half) : Math.max(40, p.half - between(rng, 90, 140)));
          route.push([p.e + p.un * off, p.n - p.ue * off]);
        }
        if (route.some(([e, n]) => isLand(e, n))) continue;
        const s = add(entity(type, rng, { L: type === 'trawler' ? between(rng, 12, 22) : undefined,
          status: type === 'trawler' ? 'fishing' : 'sailing', route, mode: 'route', loop: 'pingpong', yields: true,
          speedKn: type === 'trawler' ? between(rng, 2, 3.5) : between(rng, 4, 6) }));
        placeAlong(s, rng());
      }
      // With the fleet's agents (js/fleet-agents.js) the fleet joins the traffic from them instead.
      if (!ctx.scenario.fleetAgents) fleet?.populate(ctx, own, add);
      for (let i = 0; i < densityCount(density, cfg.anchorCount ?? [2, 4, 6]) && anchorRings.length; i++) {
        const ring = anchorRings[i % anchorRings.length];
        const xs = ring.filter((_, k) => k % 2 === 0), ys = ring.filter((_, k) => k % 2 === 1);
        anchorClear(ctx, add, () => {
          for (let t = 0; t < 30; t++) {
            const e = between(rng, Math.min(...xs), Math.max(...xs)), n = between(rng, Math.min(...ys), Math.max(...ys));
            if (inRing(ring, e, n) && -sample(e, n) > 18) return [e, n, between(rng, 0, 360)];
          }
          return [ring[0], ring[1], 0];
        });
      }
    },
    /** One lane ship; `initial` scatters it along the lane, else it enters out of sight. */
    spawnLane(ctx, own, add, northbound, initial) {
      const { rng } = ctx;
      // Along the scheme's lane, up to 90 m either side of its centre line, or where the area gives
      // the lane bands of its own (the Dover Strait's either side of the Varne), in one of them.
      const bands = cfg.laneOff?.[northbound ? 'north' : 'south'];
      const off = bands ? between(rng, ...bands[Math.floor(rng() * bands.length)]) : between(rng, -90, 90);
      const route = chartLane(northbound ? 'north' : 'south', off, { ext: cfg.laneExt });
      if (route.length < 2) return null;
      const index = initial ? pointInWindow(route, own, 1500, 10500, rng) : joinPoint(ctx, route, own, 6000, 10500);
      if (index < 0 || !clearOf(ctx, route[index][0], route[index][1], 900)) return null;
      const kind = weighted(rng, cfg.mix ?? COMMERCIAL);
      const key = `lane${northbound ? 1 : -1}`;
      if (kind === 'tow') return spawnTow(ctx, add, route, index, key);
      // A ship sim-core has no type for: another's hull, her own name for what she is (LOOKALIKES).
      const like = LOOKALIKES[kind];
      const spec = like ? { ...makeShipSpec(like.model, rng, { L: between(rng, ...like.L) }), label: like.label, aisType: 'Cargo' } : undefined;
      const s = add(entity(like?.model ?? kind, rng, {
        spec, speedKn: like ? between(rng, ...like.speedKn) : undefined,
        status: kind === 'tanker' && rng() < 0.35 ? 'cbd' : rng() < 0.03 ? 'nuc' : 'underway',
        route, mode: 'route', loop: 'once', routeKey: key
      }));
      if (s.status === 'nuc') s.targetSpeed = Math.min(s.targetSpeed, 4 * KN);
      if (s.status === 'cbd') s.targetSpeed = Math.min(s.targetSpeed, 10 * KN);
      setAt(s, index);
      return s;
    },
    maintain(ctx, own, add, ships) {
      const lane = ships.filter((s) => s.routeKey?.startsWith('lane') && !s.towedBy).length;
      if (lane < densityCount(ctx.density, cfg.laneCount ?? [5, 9, 13])) this.spawnLane(ctx, own, add, ctx.rng() < 0.5, false);
      if (!ctx.scenario.fleetAgents) fleet?.maintain(ctx, own, add, ships);
    },
    noise: valueNoise
  };
  // ── Suez Canal: the convoys and the first transit on this base (js/areas/suez.js) ──
  if (chart.id === 'suez') {
    const ctx = { chart, P, sample, lookalikes: LOOKALIKES };
    return Object.assign(suezScenario(scenario, ctx), { canalBase: scenario, canalCtx: ctx });
  }
  // ── end Suez Canal ──
  return scenario;
}
