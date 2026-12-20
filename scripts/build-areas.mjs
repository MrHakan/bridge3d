// Builds the chart data of every area into data/areas/<id>.json plus a runtime
// seabed grid <id>-grid.bin (Int16 LE, decimetres; negative under water).
//
//   node scripts/build-areas.mjs istanbul --src ~/Projects/_work/bridge3d/src
//   node scripts/build-areas.mjs canakkale --src ~/Projects/_work/bridge3d/src-canakkale
//   node scripts/build-areas.mjs gibraltar --src ~/Projects/_work/bridge3d/src-gibraltar
//   node scripts/build-areas.mjs dover --src ~/Projects/_work/bridge3d/src-dover
//   node scripts/build-areas.mjs singapore --src ~/Projects/_work/bridge3d/src-singapore
//   node scripts/build-areas.mjs zhoushan --src ~/Projects/_work/bridge3d/src-zhoushan
//
// The sources come from scripts/fetch-istanbul.sh, fetch-canakkale.sh, fetch-gibraltar.sh,
// fetch-dover.sh, fetch-singapore.sh and fetch-zhoushan.sh (OSM coastline and seamarks, EMODnet
// DTM or GEBCO). Depths inside
// the Turkish Straits are MODELLED from the distance to the OSM coastline and an
// along-strait axis depth profile, then blended into the EMODnet DTM offshore;
// the Straits of Gibraltar's and Dover's are EMODnet's. All are approximate and must never
// be used for navigation.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { readTiff } from './tiff.mjs';
import { readGebcoAscii } from './gebco.mjs';
import { createProjection, TOWER_RADIUS } from '../js/chart/geo.js';
import { isoRings, simplifyRing, ringArea, distanceTransform } from '../js/chart/grid.js';
import { valueNoise } from '../js/colreg/sim-core.js';
import { parseLight, COLOUR_LETTER } from '../js/chart/lights.js';
import { indexCanal, canalAt } from '../js/canal.js';

const OUT = resolve('data/areas');
const CONTOURS = [2, 5, 10, 20, 30, 50, 100];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const round = (v, k = 1) => Math.round(v / k) * k;
const flat = (ring) => ring.map((v) => Math.round(v));
/** [e0, n0, e1, n1, …] in reverse point order. */

/* ── Chart objects ──────────────────────────────────────────────────────
   OSM seamark type → [the area JSON's `objects` key, its S-57 class, its geometry]. */
export const CHART_OBJECTS = Object.freeze({
  cable_submarine: ['cables', 'CBLSUB', 'line'],
  cable_area: ['cableAreas', 'CBLARE', 'area'],
  pipeline_submarine: ['pipelines', 'PIPSOL', 'line'],
  restricted_area: ['restricted', 'RESARE', 'area'],
  inshore_traffic_zone: ['itz', 'ISTZNE', 'area'],
  dredged_area: ['dredged', 'DRGARE', 'area'],
  fairway: ['fairways', 'FAIRWY', 'area'],
  marine_farm: ['farms', 'MARCUL', 'area'],
  pilot_boarding: ['pilots', 'PILBOP', 'point'],
  obstruction: ['obstructions', 'OBSTRN', 'point']
});
const tagList = (v) => (v ? v.split(';').map((s) => s.trim().replace(/_/g, ' ')).filter(Boolean) : []);
const tagNumber = (v) => (v != null && Number.isFinite(Number.parseFloat(v)) ? Number.parseFloat(v) : null);
/** One seamark into `objects`: a line or a closed area with a point of it inside the chart, or a point inside it. */
function chartObject(objects, el, t, type, { line, centreOf, inside, nameOf }) {
  const [key, , shape] = CHART_OBJECTS[type];
  const k = `seamark:${type}`, name = nameOf(t);
  const category = tagList(t[`${k}:category`]);
  const extra = {};
  if (category.length) extra.category = category;
  if (type === 'pipeline_submarine') { const p = tagList(t[`${k}:product`] ?? t[`${k}:substance`]); if (p.length) extra.product = p; }
  if (type === 'restricted_area' || type === 'marine_farm') { const r = tagList(t['seamark:restricted_area:restriction']); if (r.length) extra.restriction = r; }
  if (type === 'pilot_boarding' && t[`${k}:channel`]) extra.channel = t[`${k}:channel`];
  for (const d of ['minimum_depth', 'depth', 'valsou']) {
    const v = tagNumber(t[`${k}:${d}`]);
    if (v !== null) { extra.depth = v; break; }
  }
  if (shape === 'point') {
    const at = centreOf(el);
    if (!inside(at)) return;
    const [e, n] = at.map(Math.round);
    objects[key].push({ name, e, n, ...extra });
    return;
  }
  // Relations (multipolygons) carry their geometry on their members: left out.
  if (!el.geometry || el.geometry.length < 2) return;
  const pts = line(el);
  let any = false;
  for (let i = 0; i < pts.length && !any; i += 2) any = inside([pts[i], pts[i + 1]]);
  if (!any) return;
  if (shape === 'line') { objects[key].push({ name, line: pts, ...extra }); return; }
  const g = el.geometry, closed = g.length >= 4 && g[0].lat === g.at(-1).lat && g[0].lon === g.at(-1).lon;
  if (closed) objects[key].push({ name, ring: pts.slice(0, -2), ...extra });
}

/* ── Shared chart stage ─────────────────────────────────────────────────
   Input: a 25 m node grid with `seabed` (m; negative under water) and `land`
   (signed distance in metres, negative on land). Output: the chart JSON. */
function chartFrom({ grid, seabed, land, step }, soundCell = 300, contourTol = 5) {
  const { cols, rows, e0, n0 } = grid;
  const G = (data) => ({ e0, n0, step, cols, rows, data });
  // Land: inside where the signed distance is negative.
  const landRings = isoRings(G(land), 0, { outside: 1e6 })
    .map((r) => simplifyRing(r, 2.5))
    .filter((r) => Math.abs(ringArea(r)) > 300)
    .map(flat);
  // Depth contours: inside where depth < level (land counts as depth < 0).
  const depth = new Float32Array(seabed.length);
  for (let k = 0; k < depth.length; k++) depth[k] = -seabed[k];
  const contours = {};
  for (const level of CONTOURS) {
    contours[level] = isoRings(G(depth), level, { outside: 1e6 })
      .map((r) => simplifyRing(r, contourTol))
      .filter((r) => Math.abs(ringArea(r)) > 1500)
      .map(flat);
  }
  // Soundings: the shoalest node per `soundCell` m cell (300 m; wider in a large, deep area),
  // at least 40 m off the shore; `level` is the coarsest spacing (m) at which it is still the cell's shoalest.
  const cell = Math.round(soundCell / step);
  const best = new Map();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      if (land[k] < 40 || depth[k] <= 0.5) continue;
      const key = `${Math.floor(i / cell)},${Math.floor(j / cell)}`;
      const b = best.get(key);
      if (!b || depth[k] < b.d) best.set(key, { i, j, d: depth[k] });
    }
  }
  const pts = [...best.values()];
  const levelOf = new Map(pts.map((p) => [p, soundCell]));
  for (const spacing of [600, 1200, 2400].filter((x) => x > soundCell)) {
    const c = Math.round(spacing / step);
    const top = new Map();
    for (const p of pts) {
      const key = `${Math.floor(p.i / c)},${Math.floor(p.j / c)}`;
      const t = top.get(key);
      if (!t || p.d < t.d) top.set(key, p);
    }
    for (const p of top.values()) levelOf.set(p, spacing);
  }
  const soundings = pts.map((p) => [Math.round(e0 + p.i * step), Math.round(n0 + p.j * step),
    p.d < 31 ? round(p.d, 0.1) : Math.round(p.d), levelOf.get(p)]);
  return { landRings, contours, soundings };
}

/** Runtime grid: resampled every `factor` nodes, decimetres in Int16. */
function runtimeGrid({ grid, seabed, step }, factor) {
  const cols = Math.floor((grid.cols - 1) / factor) + 1, rows = Math.floor((grid.rows - 1) / factor) + 1;
  const out = new Int16Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) out[j * cols + i] = Math.max(-32000, Math.min(32000, Math.round(seabed[j * factor * grid.cols + i * factor] * 10)));
  }
  return { meta: { e0: grid.e0, n0: grid.n0, step: step * factor, cols, rows, scale: 0.1 }, data: out };
}

function write(id, json, rt) {
  mkdirSync(OUT, { recursive: true });
  json.grid = { file: `${id}-grid.bin`, ...rt.meta };
  writeFileSync(`${OUT}/${id}.json`, JSON.stringify(json));
  writeFileSync(`${OUT}/${id}-grid.bin`, Buffer.from(rt.data.buffer));
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  console.log(`${id}: ${json.land.length} land rings, ${Object.values(json.contours).reduce((a, r) => a + r.length, 0)} contour rings, `
    + `${json.soundings.length} soundings, ${json.lights.length} lights, ${json.buoys.length} buoys; `
    + `json ${kb(JSON.stringify(json).length)}, grid ${kb(rt.data.byteLength)} (${rt.meta.cols}×${rt.meta.rows} @ ${rt.meta.step} m)`);
}

/* ── Light characters ──────────────────────────────────────────────────── */

/**
 * One light from OSM light tags: the chart character in the form
 * js/chart/lights.js parses ("Fl(2) G 10s", "Q(6)+LFl W 15s", "Mo(A) W 8s"),
 * its colour, nominal range, focal height and the light list's flash
 * sequence where tagged. Characters the parser cannot read are reported and
 * left out rather than guessed.
 */
export function lightCharacter(tags, prefix = 'seamark:light:', fix = {}) {
  let kind = tags[`${prefix}character`];
  if (!kind) return null;
  kind = kind.replace(/\./g, '');
  const colours = String(tags[`${prefix}colour`] ?? 'white').split(';').filter((c) => COLOUR_LETTER[c]);
  if (!colours.length) colours.push('white');
  const letters = colours.map((c) => COLOUR_LETTER[c]).join('');
  let group = tags[`${prefix}group`] ?? null;
  if (group && kind !== 'Mo' && !/^\d+(\+\d+)*$/.test(group)) group = null;
  const period = tags[`${prefix}period`];
  let extra = fix.extra ?? '';
  // A south cardinal's composite character tagged whole ('Q+LFl' or 'VQ+LFl', group 6): the group
  // belongs to the quick flashes, as in the chart's Q(6)+LFl.
  const composite = /^(V?Q)\+LFl$/.exec(kind);
  if (composite) { kind = composite[1]; if (!extra) extra = '+LFl'; }
  const chart = `${kind}${group ? `(${group})` : ''}${extra} ${letters}${period ? ` ${period}s` : ''}`;
  const sequence = tags[`${prefix}sequence`] ?? null;
  try { parseLight(chart, sequence); } catch (err) { console.warn(`  light skipped: ${chart} (${err.message})`); return null; }
  return { chart, colour: colours[0], range: Number(tags[`${prefix}range`]) || null,
    height: Number(tags[`${prefix}height`]) || null, ...(sequence ? { sequence } : {}) };
}

const AXIS = [[40.95, 70], [40.99, 45], [41.005, 40], [41.02, 45], [41.035, 55], [41.05, 65], [41.065, 92], [41.075, 105],
  [41.085, 80], [41.10, 65], [41.12, 60], [41.14, 55], [41.16, 50], [41.18, 60], [41.20, 65], [41.22, 70], [41.24, 75], [41.30, 80]];
function axisDepth(lat, lon) {
  let d = AXIS[AXIS.length - 1][1];
  for (let k = 1; k < AXIS.length; k++) {
    if (lat <= AXIS[k][0]) { d = lerp(AXIS[k - 1][1], AXIS[k][1], (lat - AXIS[k - 1][0]) / (AXIS[k][0] - AXIS[k - 1][0])); break; }
  }
  if (lat < AXIS[0][0]) d = AXIS[0][1];
  // Golden Horn: about 32 m at its mouth, shoaling to 5 m towards Eyüp.
  if (lon < 28.979 && lat > 41.016 && lat < 41.07) d = lerp(32, 5, Math.min(1, (28.979 - lon) / 0.04));
  return d;
}

/** The Istanbul Strait: the Bosphorus from the Sea of Marmara to the Black Sea. */
const ISTANBUL = {
  id: 'istanbul', label: 'Istanbul Strait',
  origin: { lat: 41.10, lon: 29.06 },
  bounds: { e0: -10900, e1: 10900, n0: -16650, n1: 22200 },
  axisDepth,
  axisEnds: [[40.99, 29.005], [41.245, 29.135]],
  // Bridges over navigable water: published vertical clearance, and for the suspension bridges the main span,
  // the tower top above the sea and the side spans (docs/CHARTS.md gives the sources).
  bridges: {
    '15 Temmuz Şehitler Köprüsü': { clearance: 64, mainSpan: 1074, towerTop: 165 },
    'Fatih Sultan Mehmet Köprüsü': { clearance: 64, mainSpan: 1090, towerTop: 170 },
    'Yavuz Sultan Selim Köprüsü': { clearance: 64, mainSpan: 1408, towerTop: 322, sideSpan: 378 },
    'Galata Köprüsü': { clearance: 0 }, 'Atatürk Köprüsü': { clearance: 0 }
  },
  tss: 'charted', gridFactor: 2,
  // Berths (js/berths.js): the quay's ends on the charted coastline, the depth kept alongside, the
  // bollards' spacing (m), the side she lands, the turning basin and the channel in from open water.
  berths: [
    { name: 'Haydarpaşa', quay: [[41.00037, 29.01566], [40.99757, 29.01850]], depth: 12, bollards: 25, side: 'port',
      basin: { at: [40.9970, 29.0138], r: 300 }, info: 'Exercise berth, approximate' }
  ],
  notice: 'Coastline, aids and the traffic separation scheme from OpenStreetMap; depths modelled and approximate. Not for navigation.'
};

/* ── Çanakkale Strait (the same pipeline) ────────────────────────────────── */

/** Along-strait axis depth (m) by latitude: approximate, from published descriptions of the Dardanelles channel. */
const CANAKKALE_AXIS = [[40.00, 65], [40.04, 62], [40.07, 58], [40.10, 62], [40.13, 80], [40.15, 92], [40.17, 85], [40.19, 95],
  [40.205, 105], [40.22, 92], [40.25, 75], [40.29, 68], [40.33, 62], [40.37, 58], [40.41, 60], [40.44, 62]];
function canakkaleAxisDepth(lat) {
  if (lat <= CANAKKALE_AXIS[0][0]) return CANAKKALE_AXIS[0][1];
  for (let k = 1; k < CANAKKALE_AXIS.length; k++) {
    if (lat <= CANAKKALE_AXIS[k][0]) return lerp(CANAKKALE_AXIS[k - 1][1], CANAKKALE_AXIS[k][1], (lat - CANAKKALE_AXIS[k - 1][0]) / (CANAKKALE_AXIS[k][0] - CANAKKALE_AXIS[k - 1][0]));
  }
  return CANAKKALE_AXIS[CANAKKALE_AXIS.length - 1][1];
}

/** A line down the Gelibolu peninsula's spine, south to north (lat, lon), at least 1 km from both
 *  shores: water west of it (the Aegean coast and the Gulf of Saros) is open sea. */
const AEGEAN_COAST = [[39.90, 26.172], [40.045, 26.172], [40.07, 26.215], [40.12, 26.26], [40.20, 26.31], [40.26, 26.32],
  [40.31, 26.30], [40.34, 26.31], [40.38, 26.40], [40.42, 26.48], [40.50, 26.62]];
function aegeanSide(lat, lon) {
  for (let k = 1; k < AEGEAN_COAST.length; k++) {
    const [la, lo] = AEGEAN_COAST[k - 1], [lb, lob] = AEGEAN_COAST[k];
    if (lat <= lb || k === AEGEAN_COAST.length - 1) return lon < lerp(lo, lob, Math.min(1, Math.max(0, (lat - la) / (lb - la))));
  }
  return false;
}

/** The Çanakkale Strait (Dardanelles): from the Aegean entrance to Gelibolu and the Sea of Marmara. */
const CANAKKALE = {
  id: 'canakkale', label: 'Çanakkale Strait',
  origin: { lat: 40.22, lon: 26.44 },
  // West bound 27 km out, so traffic routes carried 4 km past the Aegean end stay on the chart.
  bounds: { e0: -27000, e1: 23000, n0: -25000, n1: 23500 },
  axisDepth: canakkaleAxisDepth,
  // West of the Gelibolu peninsula's Aegean coast the strait's depth profile does not apply.
  outside: aegeanSide,
  // The reaches are 5–7 km wide: pull the axis harder towards mid-channel and smooth it over
  // about 2 km (Istanbul keeps the defaults, 400 m and 400 m).
  axisCentreM: 1500, axisSmoothW: 20,
  axisEnds: [[40.015, 26.17], [40.40, 26.70]],
  // The towers stand in the water, 2023 m apart; 318 m is where the main cables meet them (334 m with the top).
  bridges: { '1915 Çanakkale Köprüsü': { clearance: 70, mainSpan: 2023, towerTop: 318, sideSpan: 770 } },
  // OpenStreetMap charts only the scheme's northern end here, so the exercise lays its own lanes on the
  // strait axis (axisScheme) rather than mixing them with a fragment of the charted one.
  tss: 'axis', gridFactor: 3,
  notice: 'Coastline and aids from OpenStreetMap; depths modelled and approximate; the traffic separation scheme is the exercise\'s, laid along the mid-channel axis, not the charted one. Not for navigation.'
};

/* ── Strait of Gibraltar (the same pipeline, EMODnet depths throughout) ───── */

/**
 * The Strait of Gibraltar: from Cape Spartel and Cape Trafalgar to Europa Point and Ceuta, with
 * the Bay of Gibraltar. 14 km wide at its narrowest and 300 to 900 m deep, so EMODnet's DTM
 * gives the depths throughout (no modelled axis profile). The axis runs west to east: the
 * scheme's lanes are told apart along it, eastbound (the southern lane) and westbound.
 */
const GIBRALTAR = {
  id: 'gibraltar', label: 'Strait of Gibraltar',
  origin: { lat: 35.95, lon: -5.60 },
  bounds: { e0: -40000, e1: 44000, n0: -27000, n1: 32500 },
  axisDepth: () => 300,
  outside: () => true,
  // Distance from the shore measured out to mid-strait (7 km and more), not stopped at 2.6 km.
  wide: true,
  // The Rif and the Rock: land up to 900 m (Jebel Musa is 851 m).
  landMax: 900,
  axisCentreM: 3000, axisSmoothW: 40,
  axisEnds: [[35.90, -5.98], [35.99, -5.20]],
  // Lanes along the axis (west to east) are 'north' in the chart's terms; `bound` names them.
  flow: [1, 0], laneNames: { north: 'eastbound', south: 'westbound' }, joinLanes: true,
  bridges: {},
  // The Bay of Gibraltar's anchorages, after the ports' (OpenStreetMap has only one, off Morocco): east
  // of the Rock, the western one in the bay off the harbour and Algeciras's, clear of the bay's canyon.
  anchorages: [
    { name: 'Gibraltar Eastern Anchorage', ring: [[36.160, -5.330], [36.160, -5.312], [36.115, -5.312], [36.115, -5.330]], info: 'Exercise anchorage, approximate' },
    { name: 'Gibraltar Western Anchorage', ring: [[36.155, -5.380], [36.155, -5.368], [36.125, -5.368], [36.125, -5.380]], info: 'Exercise anchorage, approximate' },
    { name: 'Algeciras Anchorage', ring: [[36.130, -5.425], [36.130, -5.405], [36.100, -5.405], [36.100, -5.425]], info: 'Exercise anchorage, approximate' }
  ],
  tss: 'charted', gridFactor: 4, soundCell: 600,
  // The South Mole's inner face, along its bollards (js/berths.js).
  berths: [
    { name: 'Gibraltar South Mole', quay: [[36.12921, -5.35963], [36.13351, -5.36371]], depth: 11, bollards: 18, side: 'starboard',
      basin: { at: [36.13376, -5.36002], r: 220 }, approach: { line: [[36.1368, -5.3685], [36.13376, -5.36002]], width: 160 },
      info: 'Exercise berth, approximate' }
  ],
  depthNote: 'Depths are EMODnet\'s throughout, with a taper towards the shore where its cells read too shallow.',
  notice: 'Coastline, aids and the traffic separation scheme from OpenStreetMap; depths from EMODnet, approximate. Not for navigation.'
};

/* ── Dover Strait (EMODnet depths, the charted scheme) ───────────────────── */

/**
 * The Dover Strait from inside the CALDOVREP line (North Foreland to the French–Belgian border) to
 * south-west of the Varne: a strait 33 km wide with the scheme down its middle, so the axis is drawn
 * between the two main lanes (axisLine). EMODnet's depths keep the Varne and the Ridge, which lie in
 * and beside the south-west-going lane.
 */
const DOVER = {
  id: 'dover', label: 'Dover Strait',
  origin: { lat: 51.08, lon: 1.55 },
  bounds: { e0: -38000, e1: 45000, n0: -31000, n1: 35500 },
  axisDepth: () => 40,
  outside: () => true,
  wide: true,
  // The North Downs behind the cliffs and the Boulonnais: land up to 200 m.
  landMax: 200,
  // Midway between the main lanes, north-east to south-west.
  axisLine: [[51.376, 1.973], [51.307, 1.887], [51.237, 1.806], [51.188, 1.738], [51.148, 1.688], [51.084, 1.616], [51.022, 1.516],
    [50.960, 1.416], [50.913, 1.352], [50.846, 1.281], [50.800, 1.230]],
  axisSmoothW: 8,
  // The Varne, the Ridge, the Goodwin Sands and the Sandettie lie offshore: EMODnet's depths over them,
  // the shore taper only within 600 m of the coast.
  shoreTaperM: 600,
  // The main lanes, OpenStreetMap ways in the order of their flow: south-west-going on the English side,
  // north-east-going on the French; the scheme's other lanes are kept as charted, as 'local' lanes.
  laneWays: { north: [129924698], south: [150972342, 129924700] },
  laneNames: { north: 'south-west-bound', south: 'north-east-bound' },
  bridges: {},
  // The Downs, inside the Goodwin Sands off Deal (OpenStreetMap charts no anchorage there).
  anchorages: [
    { name: 'The Downs', ring: [[51.265, 1.415], [51.265, 1.462], [51.195, 1.462], [51.195, 1.415]], info: 'Exercise anchorage, approximate' }
  ],
  // The Flemish banks' many small rings: wider soundings and looser contours than Gibraltar's.
  tss: 'charted', gridFactor: 4, soundCell: 900, contourTol: 12,
  // The Eastern Docks' quay west of berths 8 and 9, short of the pier head off its eastern end (js/berths.js).
  berths: [
    { name: 'Dover Eastern Docks', quay: [[51.12332, 1.32917], [51.12416, 1.33177]], depth: 10, bollards: 20, side: 'port',
      basin: { at: [51.1216, 1.3331], r: 230 }, approach: { line: [[51.1130, 1.3360], [51.1216, 1.3331]], width: 200 },
      info: 'Exercise berth, approximate' }
  ],
  depthNote: 'Depths are EMODnet\'s throughout (to chart datum), with a taper within 600 m of the shore where its cells read too shallow.',
  notice: 'Coastline, aids and the traffic separation scheme from OpenStreetMap; depths from EMODnet, approximate. Not for navigation.'
};

/* ── Singapore Strait (GEBCO depths, the charted scheme) ─────────────────── */

/**
 * The Singapore Strait from west of the Phillip Channel to past the STRAITREP sector 8/9 limit
 * (104°02.1′E): an archipelago, so the axis is drawn along the scheme's separation zone (axisLine), not
 * found between two shores. GEBCO_2026's 15″ grid gives the depths; it does not resolve the channel's
 * controlling shoals, so the lanes carry the exercise's floor (laneFloor), labelled as modelled.
 */
const SINGAPORE = {
  id: 'singapore', label: 'Singapore Strait',
  origin: { lat: 1.17, lon: 103.80 },
  bounds: { e0: -33000, e1: 31000, n0: -16500, n1: 16500 },
  axisDepth: () => 30,
  outside: () => true,
  wide: true,
  // Bukit Timah is 164 m; Batam's hills reach about 160 m.
  landMax: 200,
  // Along the separation zone, west to east, north of Pulau Pelampong and Pulau Nipa (the Phillip Channel between 103°43′E and 103°49′E).
  axisLine: [[1.150, 103.515], [1.126, 103.620], [1.1402, 103.6877], [1.1411, 103.7039], [1.1365, 103.7146], [1.1302, 103.7281], [1.1257, 103.7461], [1.1455, 103.770], [1.166, 103.800],
    [1.1885, 103.850], [1.235, 103.950], [1.256, 104.050], [1.262, 104.075]],
  axisSmoothW: 6,
  // The scheme's main lanes, OpenStreetMap ways in the order of their flow; its other lanes (the port's
  // approaches) are kept as charted, as 'local' lanes.
  laneWays: { north: [182076276, 182075775, 182075812], south: [182075975, 182075772, 182076258] },
  laneNames: { north: 'eastbound', south: 'westbound' },
  // The lanes' modelled floor: at least 23 m within 900 m of a main lane's centre line (the deep-water
  // route's controlling depths are 22.5 to 23.5 m, which GEBCO's cells cannot show).
  laneFloor: { depth: 23, within: 900 },
  bridges: {},
  bathy: 'gebco',
  // GEBCO's 460 m cells: wider soundings and looser contours than the EMODnet straits carry.
  tss: 'charted', gridFactor: 3, soundCell: 800, contourTol: 15,
  depthNote: 'Depths from GEBCO_2026 with a taper towards the shore; within 900 m of the main lanes at least 23 m, the exercise\'s model of the dredged and surveyed channel.',
  notice: 'Coastline, aids and the traffic separation scheme from OpenStreetMap; depths from GEBCO, approximate, and modelled in the lanes. Not for navigation.'
};

/**
 * The Zhoushan fishing grounds (East China Sea, 29°50′–30°51′N, 122°23′–123°13′E): a coastal route
 * northbound along 123°00′E through China MSA's merchant and fishing vessel collision warning zones
 * 19 and 17, off the Zhoushan archipelago, where thousands of fishing vessels work after the
 * moratorium. No charted scheme: the exercise lays its own coastal route along the meridian.
 */
const ZHOUSHAN = {
  id: 'zhoushan', label: 'Zhoushan Fishing Grounds',
  origin: { lat: 30.20, lon: 122.70 },
  // Zhoushan Island and Daishan to the west, the collision warning zones to the east.
  bounds: { e0: -50000, e1: 50000, n0: -42000, n1: 72000 },
  // GEBCO's 460 m cells: a 50 m build grid is fine enough for the islands' coastlines.
  step: 50,
  axisDepth: () => 40,
  outside: () => true,
  wide: true,
  // Zhujiajian's and the Zhongjieshan islands' hills are under 400 m.
  landMax: 400,
  // The coastal route along 123°00′E, south to north.
  axisLine: [[29.83, 123.00], [30.84, 123.00]],
  axisSmoothW: 4,
  // The shelf is 10–20 m among the islands: the taper only within 400 m of the shore.
  shoreTaperM: 400,
  bridges: {},
  bathy: 'gebco',
  tss: 'axis', gridFactor: 4, soundCell: 900, contourTol: 15,
  // Class B transponders and the local fleet's are Chinese (MID 412).
  mid: 412,
  // China MSA's merchant and fishing vessel collision warning zones (Nos. 17, 18 and 19 of 38).
  cautions: [
    { name: 'Collision warning zone 17 (west of Haijiao)', ring: [[30.5692, 122.9752], [30.5692, 123.0312], [30.8100, 123.0312], [30.8100, 122.9752]] },
    { name: 'Collision warning zone 18 (Xiaobanmen)', ring: [[29.9000, 122.5833], [29.9000, 122.6667], [30.3500, 122.6667], [30.3500, 122.5833]] },
    { name: 'Collision warning zone 19 (east of Waishuijiao)', circle: { at: [30.165889, 123.006194], radiusNm: 5.5 } }
  ],
  depthNote: 'Depths from GEBCO_2026 with a taper within 400 m of the shore; the shelf\'s depths are indicative.',
  notice: 'Coastline and aids from OpenStreetMap; depths from GEBCO, approximate. The coastal route and its lanes are the exercise\'s, not charted; the collision warning zones as China MSA publishes them. Not for navigation.'
};

/* ── Gulf of Izmit (EMODnet depths, no scheme) ───────────────────────────── */

/** Degrees, minutes and seconds (north and east) to decimal degrees. */
const dms = (d, m, s = 0) => d + m / 60 + s / 3600;

/**
 * The Gulf of Izmit from the Sea of Marmara off Tuzla and Yalova, through the Dil narrows under the
 * Osmangazi Bridge, to the head of the gulf at Izmit. EMODnet's DTM covers it all at its finest
 * (1/16′, about 115 m), so its depths are used throughout. No traffic separation scheme is charted
 * here (OpenStreetMap has none, nor does the ports regulation): the axis is only the gulf's
 * mid-line, for the exercise's current and scenery, and lays no lanes.
 */
const IZMIT = {
  id: 'izmit', label: 'Gulf of Izmit',
  origin: { lat: 40.73, lon: 29.58 },
  // Inside the fetched box (40.62–40.84 N, 29.20–29.96 E), where the coastline is whole.
  bounds: { e0: -31800, e1: 31800, n0: -12000, n1: 12000 },
  axisDepth: () => 60,
  outside: () => true,
  wide: true,
  // The Samanlı hills south of the gulf: EMODnet's land heights reach 1049 m in the box.
  landMax: 1000,
  // The gulf's deepest water, west to east: the Marmara off Tuzla, the entrance off Yelkenkaya
  // Burnu, the Dil narrows under the bridge, the Hereke–Karamürsel basin, off Yarımca and Derince,
  // and the inner basin off Izmit.
  axisLine: [[40.733, 29.215], [40.732, 29.30], [40.733, 29.36], [40.725, 29.42], [40.735, 29.46], [40.752, 29.49],
    [40.7545, 29.515], [40.745, 29.54], [40.728, 29.58], [40.728, 29.65], [40.733, 29.71], [40.733, 29.77],
    [40.737, 29.84], [40.739, 29.90]],
  axisSmoothW: 6,
  // EMODnet's depths, with the shore taper only within 400 m of the coast (the gulf's slopes are steep).
  shoreTaperM: 400,
  // Osman Gazi Bridge: main span 1550 m, side spans 566 m, towers 252 m high, clearance 64 m under
  // the deck (Wikipedia, "Osman Gazi Bridge", after its builders' figures); both towers stand in
  // the water. OpenStreetMap charts the deck's outline (way 451782650).
  bridges: { 'Osmangazi Köprüsü': { clearance: 64, mainSpan: 1550, towerTop: 252, sideSpan: 566 } },
  // The anchorages of the ports regulation (Limanlar Yönetmeliği, RG 31.10.2012 No. 28453, Ek-1),
  // Kocaeli's Hereke and Yarımca and the fuel barges' as amended (RG 24.9.2019 No. 30898), and
  // Yalova's Nos. 1 and 2 as amended then. (OpenStreetMap has Hereke's and Yarımca's as relations,
  // which the pipeline leaves out.) Eskihisar's, a line and the shore north of it, is not drawn.
  anchorages: [
    { name: 'Izmit anchorage', ring: [[dms(40, 45), dms(29, 52, 48)], [dms(40, 44), dms(29, 52, 48)], [dms(40, 44), dms(29, 55)], [dms(40, 45), dms(29, 55)]],
      source: 'Non-dangerous cargo (Limanlar Yönetmeliği Ek-1, Kocaeli)' },
    { name: 'Yarımca anchorage', ring: [[dms(40, 46, 27), dms(29, 39, 30)], [dms(40, 45, 14), dms(29, 39, 30)], [dms(40, 45, 2), dms(29, 41, 30)], [dms(40, 46, 19), dms(29, 41, 30)]],
      source: 'Dangerous cargo, quarantine (Limanlar Yönetmeliği Ek-1, Kocaeli, as amended 2019)' },
    { name: 'Hereke anchorage', ring: [[dms(40, 46, 22), dms(29, 37, 11)], [dms(40, 45, 25), dms(29, 37, 11)], [dms(40, 45, 14), dms(29, 39, 30)], [dms(40, 46, 16), dms(29, 39, 30)]],
      source: 'Non-dangerous cargo (Limanlar Yönetmeliği Ek-1, Kocaeli, as amended 2019)' },
    { name: 'Fuel barges anchorage', ring: [[dms(40, 46, 41.25), dms(29, 37, 46)], [dms(40, 46, 20.5), dms(29, 37, 46)], [dms(40, 46, 16), dms(29, 39, 30)], [dms(40, 46, 40), dms(29, 39, 30)]],
      source: 'Fuel barges (Limanlar Yönetmeliği Ek-1, Kocaeli, as amended 2019)' },
    { name: 'Yalova anchorage No. 1', ring: [[dms(40, 42, 5), dms(29, 20, 7)], [dms(40, 40, 53), dms(29, 20, 13)], [dms(40, 40, 30), dms(29, 18, 24)], [dms(40, 41, 30), dms(29, 18, 24)]],
      source: 'Non-dangerous cargo, naval (Limanlar Yönetmeliği Ek-1, Yalova, as amended 2019)' },
    { name: 'Yalova anchorage No. 2', ring: [[dms(40, 42, 36), dms(29, 21, 53)], [dms(40, 41, 43), dms(29, 21, 47)], [dms(40, 41, 0), dms(29, 20, 30)], [dms(40, 40, 53), dms(29, 20, 13)], [dms(40, 42, 5), dms(29, 20, 7)]],
      source: 'Dangerous cargo, quarantine, gas-freeing (Limanlar Yönetmeliği Ek-1, Yalova, as amended 2019)' }
  ],
  // The pilot boarding and landing places of Yalova's port authority at the gulf's entrance (Ek-1).
  pilots: [
    { name: 'Pilot boarding (Yalova)', at: [dms(40, 43, 24), dms(29, 21, 24)] },
    { name: 'Pilot landing (Yalova)', at: [dms(40, 44, 24), dms(29, 21, 24)] }
  ],
  gridFactor: 3, soundCell: 600, contourTol: 10,
  // Class B transponders and the local craft are Turkish (MID 271).
  mid: 271,
  depthNote: 'Depths are EMODnet\'s throughout, with a taper within 400 m of the shore where its cells read too shallow.',
  notice: 'Coastline and aids from OpenStreetMap; depths from EMODnet, approximate; anchorages and pilot places from the ports regulation. No traffic separation scheme is charted here; the traffic\'s tracks are the exercise\'s. Not for navigation.'
};

/* ── Suez Canal: the canal authority's sections over EMODnet ───────────── */

/**
 * The Suez Canal from the Port Said anchorages in the Mediterranean to the Suez anchorages in the
 * Gulf of Suez (29°48′–31°29′N, 32°15′–32°37′E): 186 km long and 35 km wide, but the water is a
 * channel 270–313 m wide between two seas and three lakes. The build grid is 25 m, so the chart's
 * coastline holds the banks; the runtime grid is 125 m, too coarse for the channel, so the canal's
 * published sections are carried in the chart as reaches (js/canal.js) and laid over the grid at run
 * time, as they are laid over the build's seabed here.
 *
 * The sections are the Suez Canal Authority's, Rules of Navigation (2024 flipbook), Part II, Ch. VI,
 * Art. 79 "Canal and approaches", Tables 4/1/1–4/4 and the approach channels' characteristics:
 * - Port Said East Approach Channel (Hm 230 to Hm 0.00 E): 25 m, 300 m wide at 25 m at Hm 230–195,
 *   205 m at Hm 80 E, 150 m at Hm 0.00 E; side slopes 4/1 near the shore to about 50/1 offshore.
 * - Port Said West Approach Channel (Hm 94.90 to Hm 21.50): 16.50 m, 190 m wide at 16.50 m at Hm 80.
 * - West Channel, Port Said branch (Km 6 to Km 16.45): 15.50 m, 201 m wide at 14 m.
 * - East Channel (Km 2.8 E to Km 15.19 E), single channel (Km 17 to Km 51.66), Ballah: 24 m,
 *   135 m wide at 22.25 m.
 * - West channel, Km 64.5–71.96: 24 m, 142.50 m; the S curves and Lake Timsah, Km 71.96–92.97:
 *   24 m, 167.50 m; Deversoir West, Km 99–102.6: 23.50 m, 137.50 m; Bitter Lake West, Km 104.16–114.2:
 *   23 m, 266.25 m; Kabret West, Km 115.45–122.1: 24 m, 137.50 m (widths at 22.25 m).
 * - The new East channel, Km 66.2 E–96.47 E: 24 m, 157.50 m; Deversoir East to Km 102.6: 23.50 m,
 *   157.50 m; Bitter Lakes East, Km 105.25–112.87: 23 m, 322.25 m; Kabret East: 24 m, 137.50 m.
 * - Single channel, Km 122.1 to Km 162.25: 24 m, 137.50 m (147.50–167.50 m on its curves); 25 m and
 *   167.50 m from Km 153.5 to Port Tewfik.
 * - South Approach Channel (Hm 0.00 to Hm 80.50): 23.50 m, 265 m wide at 23.50 m, slopes 3/1.
 * - The section is a trapezoid; side slopes 4/1 up to Km 61, 3/1 south of it.
 * With these, the single channel's water line is 313 m wide in the north and 271 m in the south, and
 * 225 m and 205 m wide at 11 m: the widths at 11 m the authority's "Canal Characteristics" page gives.
 * The reaches run between the latitudes their kilometres fall at on OpenStreetMap's canal ways
 * (approximate, the exercise's reading). The bed's half-width is the width at 22.25 m less the slope
 * down to the design depth.
 */
const bedOf = (w2225, depth, slope) => (w2225 - 2 * slope * (depth - 22.25)) / 2;
const SUEZ_REACHES = [
  // route, from (lat, north), to (lat), name, depth, bed half-width, slope, lane ('single', 'east', 'west', 'approach', 'port')
  ['east', 31.436, 31.333, 'Port Said East Approach Channel', 25, 150, 4, 'approach'],
  ['east', 31.333, 31.27, 'Port Said East Approach Channel', 25, 102.5, 4, 'approach'],
  ['east', 31.27, 31.114, 'Port Said East Channel', 24, bedOf(135, 24, 4), 4, 'approach'],
  ['east', 31.114, 30.8114, 'Single channel (Km 17 to Km 51.66)', 24, bedOf(135, 24, 4), 4, 'single'],
  ['east', 30.8114, 30.736, 'Ballah East Channel', 24, bedOf(135, 24, 4), 4, 'east'],
  ['east', 30.736, 30.43, 'New East Channel', 24, bedOf(157.5, 24, 3), 3, 'east'],
  ['east', 30.43, 30.40, 'Deversoir East Channel', 23.5, bedOf(157.5, 23.5, 3), 3, 'east'],
  ['east', 30.40, 30.29, 'Bitter Lakes East Channel', 23, bedOf(322.25, 23, 3), 3, 'east'],
  ['east', 30.29, 30.2483, 'Kabret East Channel', 24, bedOf(137.5, 24, 3), 3, 'east'],
  ['east', 30.2483, 30.02, 'Single channel (Km 122.1 to Km 162.25)', 24, bedOf(137.5, 24, 3), 3, 'single'],
  ['east', 30.02, 29.9303, 'Single channel (Km 122.1 to Km 162.25)', 25, bedOf(167.5, 25, 3), 3, 'single'],
  ['east', 29.9303, 29.855, 'Suez South Approach Channel', 23.5, 132.5, 3, 'approach'],
  ['west', 30.8114, 30.70, 'Ballah West Channel', 24, bedOf(135, 24, 4), 4, 'west'],
  ['west', 30.70, 30.64, 'West Channel', 24, bedOf(142.5, 24, 3), 3, 'west'],
  ['west', 30.64, 30.47, 'West Channel (Lake Timsah)', 24, bedOf(167.5, 24, 3), 3, 'west'],
  ['west', 30.47, 30.40, 'Deversoir West Channel', 23.5, bedOf(137.5, 23.5, 3), 3, 'west'],
  ['west', 30.40, 30.30, 'Bitter Lake West Channel', 23, bedOf(266.25, 23, 3), 3, 'west'],
  ['west', 30.30, 30.2483, 'Kabret West Channel', 24, bedOf(137.5, 24, 3), 3, 'west'],
  ['portsaid', 31.318, 31.265, 'Port Said West Approach Channel', 16.5, 95, 4, 'port'],
  ['portsaid', 31.265, 31.114, 'Port Said West Channel', 15.5, bedOf(201 - 2 * 4 * (22.25 - 14), 15.5, 4), 4, 'port']
];

/**
 * The canal's routes on OpenStreetMap, north to south: its ways (by id, from node to node) and the
 * middle of its dredged areas (seamark:type=dredged_area, by latitude). The east route is the deep
 * one from sea to sea: the East Approach and East Channel at Port Said, the single channel, Ballah
 * East, the new East channel and the Bitter Lakes' east channel, the southern single channel and the
 * South Approach. The west route is the west channel of the two-way part, Km 51.66 to Km 122.1, by
 * Ballah West, Lake Timsah and the Bitter Lake's west channel; 'portsaid' the West Channel there.
 */
const SUEZ_ROUTES = {
  east: [{ poly: 197425507, from: 31.436, to: 31.334 }, { poly: 197425494, from: 31.326, to: 31.114 }, { way: 5038117, fromLat: 31.108, to: 20 },
    { way: 411577627 }, { way: 925360882, from: 1 }, { poly: 197425505, from: 29.926, to: 29.855 }],
  west: [{ way: 5038117, from: 16, to: 16 }, { way: 411577625 }, { way: 5038117, from: 22 }, { way: 925360882, from: 0, to: 2 }, { way: 925360881, from: 11, to: 0 },
    { way: 925360882, from: 16, to: 16 }],
  portsaid: [{ poly: 197425500, from: 31.318, to: 31.114 }, { way: 5038117, fromLat: 31.108, to: -1 }]
};

/** The middle of a polygon's crossings, every `d` degrees of latitude from `a` to `b`: [[lat, lon], …]. */
function polygonMidline(geom, a, b, d = 0.002) {
  const out = [], dir = b < a ? -1 : 1;
  for (let lat = a; dir * (b - lat) >= -1e-9; lat += dir * d) {
    const xs = [];
    for (let i = 1; i < geom.length; i++) {
      const p = geom[i - 1], q = geom[i];
      if ((p.lat - lat) * (q.lat - lat) < 0) xs.push(p.lon + ((q.lon - p.lon) * (lat - p.lat)) / (q.lat - p.lat));
    }
    if (xs.length >= 2) out.push([lat, (Math.min(...xs) + Math.max(...xs)) / 2]);
  }
  return out;
}

/** One route's points ([lat, lon], north to south) from its pieces. */
function canalRoute(pieces, ways, polys) {
  const pts = [];
  for (const p of pieces) {
    let seg;
    if (p.poly) seg = polygonMidline(polys.get(p.poly).geometry, p.from, p.to);
    else {
      const g = ways.get(p.way).geometry.map((q) => [q.lat, q.lon]);
      const a = p.fromLat !== undefined ? g.findIndex(([lat]) => lat <= p.fromLat) : (p.from ?? 0);
      const b = p.to === undefined ? g.length - 1 : p.to < 0 ? a : p.to;
      seg = a <= b ? g.slice(a, b + 1) : g.slice(b, a + 1).reverse();
    }
    for (const q of seg) {
      const last = pts[pts.length - 1];
      if (!last || Math.abs(last[0] - q[0]) + Math.abs(last[1] - q[1]) > 1e-7) pts.push(q);
    }
  }
  return pts;
}

/** The part of a route between latitudes `a` (north) and `b` (south), its ends cut on them. */
function routeBetween(pts, a, b) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [lat, lon] = pts[i], prev = pts[i - 1];
    if (prev && prev[0] > a && lat <= a) out.push([a, prev[1] + ((lon - prev[1]) * (a - prev[0])) / (lat - prev[0])]);
    if (lat <= a && lat >= b) out.push([lat, lon]);
    if (prev && prev[0] > b && lat <= b) { out.push([b, prev[1] + ((lon - prev[1]) * (b - prev[0])) / (lat - prev[0])]); break; }
  }
  return out;
}

const SUEZ = {
  id: 'suez', label: 'Suez Canal',
  origin: { lat: 30.645, lon: 32.43 },
  // Inside the fetched box (29.80–31.50 N, 32.15–32.68 E): the Port Said North Anchorage to the Suez
  // anchorages, Lake Manzala's eastern edge to Port Said East and the Gulf of Suez's east shore.
  bounds: { e0: -17300, e1: 17300, n0: -93100, n1: 92600 },
  axisDepth: () => 24,
  outside: () => true,
  wide: true,
  // Jebel Ataqa west of Suez: EMODnet's land heights reach 875 m in the box.
  landMax: 900,
  // The lakes' and the bays' EMODnet depths with the shore taper only within 300 m of the shore.
  shoreTaperM: 300,
  canal: { reaches: SUEZ_REACHES, routes: SUEZ_ROUTES },
  // The east route, south to north, is the area's axis (set from the routes in the build).
  axisSmoothW: 4,
  // The canal's crossings on OpenStreetMap, by way. The Suez Canal Bridge at El Qantara (way 26925457,
  // the southern carriageway of the cable-stayed bridge): 70 m clearance, 404 m main span, pylons 154 m
  // high (Wikipedia, "Suez Canal Bridge"); the canal authority's air draught limit is 68 m (Rules of
  // Navigation, Art. 52). The swing bridges (OpenStreetMap: bridge=movable, swing) and the floating
  // bridge at Port Said stand open for the convoys (the exercise's): El Ferdan's over the west channel
  // (way 29566925, its 340 m span the longest swing span: Wikipedia, "El Ferdan Railway Bridge") and
  // the railway's over the new East channel (way 1110505498), the road bridges at Ismailia
  // (688857957, 688857961) and north of Deversoir (689246809, 689246810), the Al Nasr floating bridge
  // over the West Channel at Port Said (500762512). Names are OpenStreetMap's; where it has none, the
  // crossing is described.
  bridges: {},
  bridgeWays: {
    26925457: { name: 'Suez Canal Bridge', clearance: 70, mainSpan: 404, towerTop: 154 },
    29566925: { name: 'El Ferdan Railway Bridge', swing: true },
    1110505498: { name: 'Railway swing bridge, East channel (El Ferdan)', swing: true },
    688857957: { name: 'Al Shahid Ahmed Mansy Bridge', swing: true },
    688857961: { name: 'Road swing bridge, East channel (Ismailia)', swing: true },
    689246809: { name: 'Road swing bridge, West channel (Deversoir)', swing: true },
    689246810: { name: 'Road swing bridge, East channel (Deversoir)', swing: true },
    500762512: { name: 'Al Nasr floating bridge', swing: true }
  },
  // The runtime grid at 125 m: the canal's own sections are laid over it at run time (js/canal.js),
  // so the grid carries only the sea, the lakes and the land.
  step: 25, gridFactor: 5, soundCell: 900, contourTol: 12,
  // Ships and craft of Egypt (MID 622).
  mid: 622,
  depthNote: 'In the canal, its approaches and the lakes\' channels the depths are the Suez Canal Authority\'s published sections (Rules of Navigation, Art. 79) laid along OpenStreetMap\'s canal ways and dredged areas. Elsewhere, in the sea off Port Said, the lakes and the Gulf of Suez, they are EMODnet\'s DTM (coarse cells of about 115 m, beyond the Mediterranean close to GEBCO\'s), with a taper within 300 m of the shore.',
  notice: 'Coastline, aids, anchorages, bridges and the canal\'s ways from OpenStreetMap; the canal\'s depths and widths from the Suez Canal Authority\'s Rules of Navigation, approximate; other depths from EMODnet. The convoys\' spacing and the traffic\'s tracks are the exercise\'s. Not for navigation.'
};

/**
 * The canal's reaches in the chart's frame: each a centre line (m, flat, north to south) with its
 * section, and whether it is cut through the land (`banks`: OpenStreetMap's water no wider than the
 * section and 250 m to spare), split where that changes. Also the routes' points and the kilometre
 * placer for the signal stations.
 */
function suezCanal(src, cfg, P, isWater) {
  const water = JSON.parse(readFileSync(`${src}/water.json`, 'utf8')).elements;
  const marks = JSON.parse(readFileSync(`${src}/seamarks.json`, 'utf8')).elements;
  const ways = new Map(water.filter((el) => el.type === 'way').map((el) => [el.id, el]));
  const polys = new Map(marks.filter((el) => el.type === 'way').map((el) => [el.id, el]));
  const routes = Object.fromEntries(Object.entries(cfg.canal.routes).map(([k, pieces]) => [k, canalRoute(pieces, ways, polys)]));
  const reaches = [];
  for (const [route, a, b, name, depth, bed, slope, lane] of cfg.canal.reaches) {
    const pts = densify(routeBetween(routes[route], a, b).map(([lat, lon]) => P.toEN(lat, lon)), 100);
    const w = bed + depth * slope;
    // OpenStreetMap's water across the line at each point: out to the land either side, 10 m steps.
    const cut = pts.map(([e, n], i) => {
      const [pe, pn] = pts[Math.max(0, i - 1)], [qe, qn] = pts[Math.min(pts.length - 1, i + 1)];
      const L = Math.hypot(qe - pe, qn - pn) || 1, ue = (qe - pe) / L, un = (qn - pn) / L;
      let across = 0;
      for (const side of [1, -1]) {
        let d = 0;
        while (d < 1500 && isWater(e + un * side * d, n - ue * side * d)) d += 10;
        across += d;
      }
      return across < 2 * w + 250;
    });
    // Runs of one kind, a run shorter than 600 m taking its neighbours' (no flicker at a garage).
    for (let i = 1; i < cut.length - 1; i++) {
      let j = i;
      while (j < cut.length && cut[j] !== cut[i - 1]) j++;
      if (j < cut.length && (j - i) * 100 < 600) for (let k = i; k < j; k++) cut[k] = cut[i - 1];
    }
    let start = 0;
    for (let i = 1; i <= pts.length; i++) {
      if (i < pts.length && cut[i] === cut[start]) continue;
      const line = pts.slice(start, Math.min(pts.length, i + 1)).flat().map(Math.round);
      if (line.length >= 4) reaches.push({ name, lane, depth, bed: round(bed, 0.01), slope, banks: cut[start], line });
      start = i;
    }
  }
  // The convoys' routes in the chart's frame, flat [e, n, …] every 200 m. Southbound: the east route to
  // the Ballah fork, the west channel of the two-way part to the Kabret junction, the east route on to
  // the South Approach. Northbound: the east route all the way (the new East channel in the two-way
  // part). Each carried 4 km on beyond the canal's ends: north (000°) off Port Said, as Art. 51 A has
  // the northbound convoy leave; on the South Approach's line off Suez.
  const west = routes.west, east = routes.east;
  const south = [...routeBetween(east, 31.5, west[0][0]), ...west.slice(1, -1), ...routeBetween(east, west[west.length - 1][0], 29.8)];
  const flat = (pts) => densify(pts.map(([lat, lon]) => P.toEN(lat, lon)), 200);
  const extend = (pts) => {
    const [ae, an] = pts[0], [be, bn] = pts[pts.length - 2], [ze, zn] = pts[pts.length - 1];
    const L = Math.hypot(ze - be, zn - bn) || 1;
    const head = [], tail = [];
    for (let d = 4000; d > 0; d -= 200) head.push([ae, an + d]);
    for (let d = 200; d <= 4000; d += 200) tail.push([ze + ((ze - be) / L) * d, zn + ((zn - bn) / L) * d]);
    return [...head, ...pts, ...tail].flat().map(Math.round);
  };
  const southM = extend(flat(south)), eastS = extend(flat(east));
  // Northbound runs south to north: the east route reversed, point by point.
  const northM = [];
  for (let k = eastS.length - 2; k >= 0; k -= 2) northM.push(eastS[k], eastS[k + 1]);
  return { reaches, routes, convoy: { south: southM, north: northM } };
}

/**
 * The exercise's traffic separation scheme along a strait axis ([[e, n, half], …] every 250 m,
 * south to north): the axis is the separation line (a line, as in the real scheme inside the
 * strait), and each lane's centre line runs 40 % of the local half-width off it (150 m to 1000 m),
 * smoothed over about 3 km, from 1 km after the axis starts to 3.5 km before it ends, so a plan
 * carried on past either end stays on the chart: the exercise's guide.
 */
export function axisScheme(axis, towers = []) {
  const K = axis.length, at = (k) => axis[Math.min(K - 1, Math.max(0, k))];
  const right = (k) => {
    const a = at(k - 1), b = at(k + 1), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
  };
  // Near a bridge whose towers stand in the water, both lanes pass between them with TOWER_CLEAR to spare
  // from the edge of each foundation (1 m more for the rounding of the lanes' coordinates).
  const TOWER_CLEAR = 350 + TOWER_RADIUS + 1;
  const cap = axis.map(([e, n], k) => {
    const [re, rn] = right(k);
    let c = Infinity;
    for (const [te, tn] of towers) {
      const along = Math.abs((te - e) * rn - (tn - n) * re);
      if (along < 1500) c = Math.min(c, Math.abs((te - e) * re + (tn - n) * rn) - TOWER_CLEAR);
    }
    return c;
  });
  const narrow = axis.map((_, k) => { let h = Infinity; for (let q = k - 4; q <= k + 4; q++) h = Math.min(h, at(q)[2]); return h; });
  const raw = narrow.map((h, k) => Math.min(1000, Math.max(150, 0.4 * h), cap[k]));
  const off = raw.map((_, k) => { let s = 0, c = 0; for (let q = Math.max(0, k - 6); q <= Math.min(K - 1, k + 6); q++) { s += raw[q]; c++; } return Math.min(s / c, cap[k]); });
  const north = [], south = [], centre = [];
  for (let k = 4; k < K - 14; k += 2) {
    const [e, n] = axis[k], [re, rn] = right(k);
    north.push(Math.round(e + re * off[k]), Math.round(n + rn * off[k]));
    south.push(Math.round(e - re * off[k]), Math.round(n - rn * off[k]));
    if (k % 4 === 0) centre.push(e, n);
  }
  const back = [];
  for (let k = south.length - 2; k >= 0; k -= 2) back.push(south[k], south[k + 1]);
  // A separation line, not a zone: inside the Çanakkale Strait the regulation divides the lanes by a
  // centre line (Turkish Straits Maritime Traffic Regulation 2019, Annex 1.4).
  return { zones: [], boundaries: [], lines: [centre], lanes: [{ direction: 'north', line: north }, { direction: 'south', line: back }], source: 'exercise' };
}

/**
 * A suspension bridge's towers: its main span centred on the water it crosses, along the line between the
 * two farthest-apart points of its outline (the axis js/view3d.js builds the deck on).
 * @returns {{mainSpan:number, towerTop:number, sideSpan?:number, towers:number[][]}} (the caller adds
 *   `foundations`: the towers that stand in the water)
 */
function bridgeTowers(line, spec, waterAt) {
  let p0 = [line[0], line[1]], p1 = [line[2], line[3]], best = 0;
  for (let i = 0; i < line.length; i += 2) {
    for (let j = i + 2; j < line.length; j += 2) {
      const d = Math.hypot(line[i] - line[j], line[i + 1] - line[j + 1]);
      if (d > best) { best = d; p0 = [line[i], line[i + 1]]; p1 = [line[j], line[j + 1]]; }
    }
  }
  const ue = (p1[0] - p0[0]) / best, un = (p1[1] - p0[1]) / best;
  let first = -1, last = -1;
  for (let d = 0; d <= best; d += 10) {
    if (!waterAt(p0[0] + ue * d, p0[1] + un * d)) continue;
    if (first < 0) first = d;
    last = d;
  }
  if (first < 0) throw new Error('bridge crosses no water');
  const mid = (first + last) / 2;
  const towers = [mid - spec.mainSpan / 2, mid + spec.mainSpan / 2]
    .map((d) => [Math.round(p0[0] + ue * d), Math.round(p0[1] + un * d)]);
  const out = { mainSpan: spec.mainSpan, towerTop: spec.towerTop, towers };
  if (spec.sideSpan) out.sideSpan = spec.sideSpan;
  return out;
}

/** A polyline [[e, n], …] with a point at least every `step` m. */
/**
 * A berth for the chart (js/berths.js): the quay's ends snapped onto the nearest edge of the charted
 * coastline, in metres. They are given A to B with the water on the right, which is checked.
 */
function berthFrom(b, landRings, P, seabedAt) {
  const snap = ([lat, lon]) => {
    const [e, n] = P.toEN(lat, lon);
    let best = null;
    for (const ring of landRings) {
      for (let k = 0; k < ring.length; k += 2) {
        const ae = ring[k], an = ring[k + 1], be = ring[(k + 2) % ring.length], bn = ring[(k + 3) % ring.length];
        const ex = be - ae, en = bn - an, L2 = ex * ex + en * en;
        const t = L2 ? Math.max(0, Math.min(1, ((e - ae) * ex + (n - an) * en) / L2)) : 0;
        const pe = ae + ex * t, pn = an + en * t, d = Math.hypot(e - pe, n - pn);
        if (!best || d < best.d) best = { d, e: pe, n: pn };
      }
    }
    if (best.d > 30) throw new Error(`Berth ${b.name}: the quay's end at ${lat}, ${lon} is ${Math.round(best.d)} m off the coastline`);
    return [best.e, best.n];
  };
  const [a, z] = b.quay.map(snap);
  const L = Math.hypot(z[0] - a[0], z[1] - a[1]), we = (z[1] - a[1]) / L, wn = -(z[0] - a[0]) / L;
  const me = (a[0] + z[0]) / 2, mn = (a[1] + z[1]) / 2;
  if (seabedAt(me + we * 30, mn + wn * 30) >= 0) throw new Error(`Berth ${b.name}: no water on the right of its quay, A to B`);
  const ll = (p) => P.toEN(...p).map(Math.round);
  return {
    name: b.name, quay: [...a, ...z].map(Math.round), depth: b.depth, bollards: b.bollards, side: b.side,
    basin: { ...Object.fromEntries(['e', 'n'].map((k, i) => [k, ll(b.basin.at)[i]])), r: b.basin.r },
    ...(b.approach ? { approach: { line: b.approach.line.flatMap(ll), width: b.approach.width } } : {}),
    info: b.info
  };
}

function densify(pts, step) {
  const out = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    const [ae, an] = pts[k - 1], [be, bn] = pts[k], n = Math.max(1, Math.ceil(Math.hypot(be - ae, bn - an) / step));
    for (let q = 1; q <= n; q++) out.push([ae + (be - ae) * q / n, an + (bn - an) * q / n]);
  }
  return out;
}

function buildStrait(src, cfg) {
  const { id, origin, bounds } = cfg;
  const P = createProjection(origin.lat, origin.lon);
  const step = cfg.step ?? 25;
  const cols = Math.round((bounds.e1 - bounds.e0) / step) + 1, rows = Math.round((bounds.n1 - bounds.n0) / step) + 1;
  const grid = { e0: bounds.e0, n0: bounds.n0, cols, rows };
  const N = cols * rows;
  const t0 = Date.now();

  // Coastline polylines in metres (land on the left of the way direction).
  const ways = JSON.parse(readFileSync(`${src}/coast.json`, 'utf8')).elements.filter((w) => w.type === 'way' && w.geometry?.length > 1);
  const lines = ways.map((w) => w.geometry.map((p) => P.toEN(p.lat, p.lon)));
  const segs = [];   // [ax, ay, bx, by, line, index]
  lines.forEach((pts, li) => { for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], li, i]); });
  // Ways that start or end at a node, so the land side at a joint between two ways uses both.
  const endKey = (p) => `${p[0]},${p[1]}`;
  const startsAt = new Map(), endsAt = new Map();
  lines.forEach((pts, li) => { startsAt.set(endKey(pts[0]), li); endsAt.set(endKey(pts[pts.length - 1]), li); });
  const B = 250;
  const buckets = new Map();
  segs.forEach((s, si) => {
    const i0 = Math.floor(Math.min(s[0], s[2]) / B), i1 = Math.floor(Math.max(s[0], s[2]) / B);
    const j0 = Math.floor(Math.min(s[1], s[3]) / B), j1 = Math.floor(Math.max(s[1], s[3]) / B);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const key = i * 100003 + j;
      let list = buckets.get(key);
      if (!list) buckets.set(key, (list = []));
      list.push(si);
    }
  });
  const CAP = 2600;
  const dist = new Float32Array(N).fill(CAP);
  const sign = new Int8Array(N);   // +1 water, -1 land, 0 unknown
  const leftNormal = (s) => { const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy) || 1; return [-dy / L, dx / L]; };
  for (let j = 0; j < rows; j++) {
    const y = bounds.n0 + j * step;
    for (let i = 0; i < cols; i++) {
      const x = bounds.e0 + i * step;
      const bi = Math.floor(x / B), bj = Math.floor(y / B);
      let best = Infinity, bestSeg = -1, bestT = 0;
      for (let r = 0; r <= Math.ceil(CAP / B); r++) {
        if (best < (r - 1) * B) break;
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const list = buckets.get((bi + di) * 100003 + (bj + dj));
          if (!list) continue;
          for (const si of list) {
            const s = segs[si];
            const dx = s[2] - s[0], dy = s[3] - s[1];
            const L2 = dx * dx + dy * dy || 1e-9;
            const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / L2));
            const d = Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy);
            if (d < best) { best = d; bestSeg = si; bestT = t; }
          }
        }
      }
      if (bestSeg < 0 || best >= CAP) continue;
      const s = segs[bestSeg];
      let nrm = leftNormal(s);
      let vx = s[0] + bestT * (s[2] - s[0]), vy = s[1] + bestT * (s[3] - s[1]);
      // At a vertex, use the pseudo-normal of the two segments that meet there, also where
      // they belong to two ways joined end to start (else a wedge of sea turns into land).
      const line = lines[s[4]];
      let p = null, q = null;
      if (bestT <= 1e-6) {
        if (s[5] > 0) [p, q] = [line[s[5] - 1], line[s[5]]];
        else {
          const prev = lines[endsAt.get(endKey(line[0]))];
          if (prev) [p, q] = [prev[prev.length - 2], prev[prev.length - 1]];
        }
      } else if (bestT >= 1 - 1e-6) {
        if (s[5] + 2 < line.length) [p, q] = [line[s[5] + 1], line[s[5] + 2]];
        else {
          const next = lines[startsAt.get(endKey(line[line.length - 1]))];
          if (next) [p, q] = [next[0], next[1]];
        }
      }
      if (p) {
        const n2 = leftNormal([p[0], p[1], q[0], q[1]]);
        nrm = [nrm[0] + n2[0], nrm[1] + n2[1]];
      }
      const k = j * cols + i;
      dist[k] = best;
      sign[k] = (x - vx) * nrm[0] + (y - vy) * nrm[1] > 0 ? -1 : 1;
    }
  }
  // Nodes beyond CAP take the side of their known neighbours (flood fill).
  const queue = [];
  for (let k = 0; k < N; k++) if (sign[k]) queue.push(k);
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q], i = k % cols, j = (k - i) / cols;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= cols || jj >= rows) continue;
      const kk = jj * cols + ii;
      if (!sign[kk]) { sign[kk] = sign[k]; queue.push(kk); }
    }
  }
  // A wide strait: water past CAP takes its chamfer distance from the land (within 8 %), so the
  // half-width and the axis see the middle of the strait.
  if (cfg.wide) {
    const seed = new Uint8Array(N);
    for (let k = 0; k < N; k++) seed[k] = sign[k] < 0 ? 1 : 0;
    const far = distanceTransform(seed, cols, rows, step);
    for (let k = 0; k < N; k++) if (sign[k] > 0 && dist[k] >= CAP) dist[k] = Math.max(CAP, far[k]);
  }
  const land = new Float32Array(N);
  for (let k = 0; k < N; k++) land[k] = sign[k] * dist[k];
  // Water pockets cut off from the open sea come from stray coastline ways
  // inland (reservoirs, mapping slivers): they become land.
  {
    const comp = new Int32Array(N).fill(-1);
    const sizes = [];
    const touches = [];
    for (let s = 0; s < N; s++) {
      if (sign[s] <= 0 || comp[s] >= 0) continue;
      const id = sizes.length, stack = [s];
      comp[s] = id;
      let size = 0, edge = false;
      while (stack.length) {
        const k = stack.pop(), i = k % cols, j = (k - i) / cols;
        size++;
        if (i === 0 || j === 0 || i === cols - 1 || j === rows - 1) edge = true;
        for (const kk of [k - 1, k + 1, k - cols, k + cols]) {
          if (kk < 0 || kk >= N || (kk === k - 1 && i === 0) || (kk === k + 1 && i === cols - 1)) continue;
          if (sign[kk] > 0 && comp[kk] < 0) { comp[kk] = id; stack.push(kk); }
        }
      }
      sizes.push(size); touches.push(edge);
    }
    let removed = 0;
    for (let k = 0; k < N; k++) {
      if (comp[k] >= 0 && !touches[comp[k]] && sizes[comp[k]] < 4000) { land[k] = -step; removed++; }
    }
    console.log(`${id}: ${sizes.length} water components, ${removed} nodes of inland pockets set to land`);
  }
  console.log(`${id}: signed distance ${cols}×${rows} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  // Local half-width: the largest distance from shore within ±1200 m (separable sliding max).
  const R = Math.round(1200 / step);
  const water = new Float32Array(N);
  for (let k = 0; k < N; k++) water[k] = Math.max(0, land[k]);
  const slide = (src2, dst, count, len, stride, pitch) => {
    for (let c = 0; c < count; c++) {
      const base = c * pitch;
      const dq = [];
      for (let x = 0; x < len + R; x++) {
        if (x < len) {
          const v = src2[base + x * stride];
          while (dq.length && src2[base + dq[dq.length - 1] * stride] <= v) dq.pop();
          dq.push(x);
        }
        const centre = x - R;
        if (centre < 0) continue;
        while (dq[0] < centre - R) dq.shift();
        dst[base + centre * stride] = src2[base + dq[0] * stride];
      }
    }
  };
  const tmp = new Float32Array(N), half = new Float32Array(N);
  slide(water, tmp, rows, cols, 1, cols);
  slide(tmp, half, cols, rows, cols, 1);

  // EMODnet DTM or GEBCO (metres, negative below sea level; land heights included).
  const meta = JSON.parse(readFileSync(`${src}/meta.json`, 'utf8'));
  const gebco = cfg.bathy === 'gebco' ? readGebcoAscii(readFileSync(`${src}/gebco.ascii`, 'utf8')) : null;
  const [S, W, Nn, E] = gebco?.bbox ?? meta.bbox;
  const tif = gebco ?? readTiff(readFileSync(`${src}/emodnet.tif`));
  const dx = (E - W) / tif.width, dy = (Nn - S) / tif.height;
  const emod = (lat, lon) => {
    const x = Math.min(tif.width - 1.001, Math.max(0, (lon - W) / dx - 0.5));
    const y = Math.min(tif.height - 1.001, Math.max(0, (Nn - lat) / dy - 0.5));
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, w = tif.width, d = tif.data;
    return (d[j * w + i] * (1 - fx) + d[j * w + i + 1] * fx) * (1 - fy) + (d[(j + 1) * w + i] * (1 - fx) + d[(j + 1) * w + i + 1] * fx) * fy;
  };

  const seabed = new Float32Array(N);
  for (let j = 0; j < rows; j++) {
    const n = bounds.n0 + j * step;
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i, e = bounds.e0 + i * step;
      const [lat, lon] = P.toLatLon(e, n);
      const em = emod(lat, lon);
      if (land[k] > 0 && cfg.outside?.(lat, lon)) {
        // Open sea outside the strait: EMODnet, with a shore taper where its coarse cells read too shallow.
        // Where the area has banks offshore (shoreTaperM), the taper fades out beyond that distance.
        const floor = 1.2 + 0.02 * Math.min(land[k], 1000), T = cfg.shoreTaperM, w = T ? smooth(T, 2 * T, land[k]) : 0;
        seabed[k] = -Math.max(floor * (1 - w) + 0.5 * w, em < 0 ? -em : 0);
      } else if (land[k] > 0) {
        const d = land[k];
        const ax = cfg.axisDepth(lat, lon);
        const x = Math.min(1, d / Math.max(half[k], 120));
        let depth = 1.2 + (ax - 1.2) * (1 - (1 - x) ** 2.2);
        depth *= 1 + 0.14 * valueNoise(e / 380, n / 380) + 0.05 * valueNoise(e / 95, n / 95);
        const w = smooth(900, 2600, d);
        const open = em < -3 ? -em : Math.max(3, depth);
        seabed[k] = -Math.max(0.6, depth * (1 - w) + open * w);
      } else {
        const dl = -land[k];
        seabed[k] = Math.min(cfg.landMax ?? 450, Math.max(1.2 + 0.05 * dl, Math.max(0, em) * smooth(0, 160, dl)));
      }
    }
  }
  if (cfg.laneFloor) {
    // The modelled floor along the scheme's main lanes: no shallower than `depth` within `within` m of
    // a lane's centre line.
    const { depth, within } = cfg.laneFloor;
    const ways = new Map(JSON.parse(readFileSync(`${src}/seamarks.json`, 'utf8')).elements.filter((el) => el.type === 'way').map((el) => [el.id, el]));
    for (const wid of [...cfg.laneWays.north, ...cfg.laneWays.south]) {
      const pts = ways.get(wid).geometry.map((p) => P.toEN(p.lat, p.lon));
      for (let s = 1; s < pts.length; s++) {
        const [ae, an] = pts[s - 1], [be, bn] = pts[s], ex = be - ae, en = bn - an, L2 = ex * ex + en * en;
        const i0 = Math.max(0, Math.floor((Math.min(ae, be) - within - bounds.e0) / step)), i1 = Math.min(cols - 1, Math.ceil((Math.max(ae, be) + within - bounds.e0) / step));
        const j0 = Math.max(0, Math.floor((Math.min(an, bn) - within - bounds.n0) / step)), j1 = Math.min(rows - 1, Math.ceil((Math.max(an, bn) + within - bounds.n0) / step));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const k = j * cols + i;
          if (land[k] <= 0) continue;
          const e = bounds.e0 + i * step, n = bounds.n0 + j * step;
          const t = Math.max(0, Math.min(1, ((e - ae) * ex + (n - an) * en) / L2));
          if (Math.hypot(e - ae - ex * t, n - an - en * t) <= within) seabed[k] = Math.min(seabed[k], -depth);
        }
      }
    }
  }
  console.log(`${id}: depth model in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // A canal's published sections (js/canal.js) laid over the water of the build's seabed, as the
  // runtime lays them over its coarser grid.
  let canal = null;
  if (cfg.canal) {
    const isWater = (e, n) => {
      const i = Math.round((e - bounds.e0) / step), j = Math.round((n - bounds.n0) / step);
      return i >= 0 && j >= 0 && i < cols && j < rows && land[j * cols + i] > 0;
    };
    canal = suezCanal(src, cfg, P, isWater);
    const index = indexCanal({ reaches: canal.reaches }), at = {};
    let laid = 0;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        if (land[k] <= 0) continue;
        canalAt(index, bounds.e0 + i * step, bounds.n0 + j * step, at);
        if (!(at.depth > 0)) continue;
        seabed[k] = canal.reaches[at.reach].banks ? -at.depth : Math.min(seabed[k], -at.depth);
        laid++;
      }
    }
    const km = (r) => { let s = 0; for (let q = 2; q < r.line.length; q += 2) s += Math.hypot(r.line[q] - r.line[q - 2], r.line[q + 1] - r.line[q - 1]); return s / 1000; };
    console.log(`${id}: ${canal.reaches.length} canal reaches, ${canal.reaches.reduce((a, r) => a + km(r), 0).toFixed(1)} km, ${laid} nodes laid`);
  }
  const chart = chartFrom({ grid, seabed, land, step }, cfg.soundCell, cfg.contourTol);

  // Strait axis: the cheapest water path from the southern end of the strait to
  // the northern when every step costs more the closer it runs to the shore, so it
  // follows the middle of the channel. Smoothed, resampled every 250 m, with
  // the local half-width (distance to the shore) at each point.
  const axis = (() => {
    // Along the waypoints given (an archipelago's scheme), or found between the strait's two ends.
    const raw = canal ? densify(canal.routes.east.slice().reverse().map(([lat, lon]) => P.toEN(lat, lon)), 50)
      : cfg.axisLine ? densify(cfg.axisLine.map(([lat, lon]) => P.toEN(lat, lon)), 50) : axisPath();
    function axisPath() {
      const F = 2, ac = Math.floor((cols - 1) / F) + 1, ar = Math.floor((rows - 1) / F) + 1, AS = step * F;
      const dAt = (i, j) => land[(j * F) * cols + i * F];
      const snap = (lat, lon) => {
        const [e, n] = P.toEN(lat, lon);
        let best = null;
        for (let j = 0; j < ar; j++) for (let i = 0; i < ac; i++) {
          if (dAt(i, j) < 150) continue;
          const d = Math.hypot(bounds.e0 + i * AS - e, bounds.n0 + j * AS - n);
          if (!best || d < best.d) best = { i, j, d };
        }
        return best.j * ac + best.i;
      };
      const from = snap(...cfg.axisEnds[0]), to = snap(...cfg.axisEnds[1]);
      const cost = new Float64Array(ac * ar).fill(Infinity), prev = new Int32Array(ac * ar).fill(-1);
      const heap = [];
      const push = (k, c) => { heap.push([c, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
      cost[from] = 0; push(from, 0);
      const moves = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
      while (heap.length) {
        const [c, k] = pop();
        if (c > cost[k]) continue;
        if (k === to) break;
        const i = k % ac, j = (k - i) / ac;
        for (const [di, dj, len] of moves) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= ac || jj >= ar) continue;
          const d = dAt(ii, jj);
          if (d < 30) continue;
          const kk = jj * ac + ii, nc = c + len * AS * (1 + ((cfg.axisCentreM ?? 400) / d) ** 2);
          if (nc < cost[kk]) { cost[kk] = nc; prev[kk] = k; push(kk, nc); }
        }
      }
      if (prev[to] < 0) throw new Error('No water path through the strait');
      const path = [];
      for (let k = to; k >= 0; k = prev[k]) { const i = k % ac, j = (k - i) / ac; path.push([bounds.e0 + i * AS, bounds.n0 + j * AS]); }
      return path.reverse();
    }
    const W = cfg.axisSmoothW ?? 8;
    const smoothPts = raw.map((_, k) => {
      let se = 0, sn = 0, c = 0;
      for (let q = Math.max(0, k - W); q <= Math.min(raw.length - 1, k + W); q++) { se += raw[q][0]; sn += raw[q][1]; c++; }
      return [se / c, sn / c];
    });
    const out = [];
    let acc = 0;
    out.push(smoothPts[0]);
    for (let k = 1; k < smoothPts.length; k++) {
      const a = smoothPts[k - 1], b = smoothPts[k];
      let seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let t0 = 0;
      while (acc + seg * (1 - t0) >= 250) {
        const t = t0 + (250 - acc) / seg;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        t0 = t; acc = 0;
      }
      acc += seg * (1 - t0);
    }
    const halfAt = (e, n) => {
      const i = Math.round((e - bounds.e0) / step), j = Math.round((n - bounds.n0) / step);
      return Math.max(0, land[j * cols + i]);
    };
    return out.map(([e, n]) => [Math.round(e), Math.round(n), Math.round(halfAt(e, n))]);
  })();
  console.log(`${id}: strait axis ${axis.length} points, ${(axis.length * 0.25).toFixed(1)} km, narrowest half-width ${Math.min(...axis.slice(20, -20).map((p) => p[2]))} m`);

  // Seamarks, structures.
  const seamarks = JSON.parse(readFileSync(`${src}/seamarks.json`, 'utf8')).elements;
  const structures = JSON.parse(readFileSync(`${src}/structures.json`, 'utf8')).elements;
  const inside = ([e, n]) => e >= bounds.e0 && e <= bounds.e1 && n >= bounds.n0 && n <= bounds.n1;
  const centreOf = (el) => {
    if (el.lat != null) return P.toEN(el.lat, el.lon);
    const g = el.geometry ?? [];
    const s = g.reduce((a, p) => [a[0] + p.lat, a[1] + p.lon], [0, 0]);
    return P.toEN(s[0] / g.length, s[1] / g.length);
  };
  const line = (el) => el.geometry.flatMap((p) => P.toEN(p.lat, p.lon)).map(Math.round);
  const nameOf = (t) => t['seamark:name'] && !/^(adsız|unknown)$/i.test(t['seamark:name']) ? t['seamark:name'] : (t.name ?? null);
  const lights = [], buoys = [], beacons = [], wrecks = [], anchorages = [];
  const tss = { zones: [], boundaries: [], lanes: [], lines: [] };
  const objects = Object.fromEntries(Object.values(CHART_OBJECTS).map(([key]) => [key, []]));
  for (const el of seamarks) {
    const t = el.tags ?? {};
    const type = t['seamark:type'];
    const at = centreOf(el);
    if (!type) continue;
    if (CHART_OBJECTS[type]) { chartObject(objects, el, t, type, { line, centreOf, inside, nameOf }); continue; }
    if (type.startsWith('separation_') || type === 'recommended_track') {
      if (!el.geometry || cfg.tss !== 'charted') continue;
      const pts = line(el);
      if (type === 'separation_zone') tss.zones.push(pts.slice(0, -2));
      else if (type === 'separation_boundary') tss.boundaries.push(pts);
      else if (type === 'separation_line') tss.lines.push(pts);
      else if (type === 'separation_lane' && cfg.laneWays) {
        // The main lanes named by their ways; the scheme's other lanes keep their own flow as 'local'.
        const direction = cfg.laneWays.north.includes(el.id) ? 'north' : cfg.laneWays.south.includes(el.id) ? 'south' : 'local';
        tss.lanes.push({ direction, line: pts, way: el.id });
      } else if (type === 'separation_lane' && !t.note) {
        // 'north' is along the axis (northward in the Turkish Straits, eastward where cfg.flow says so).
        const [fe, fn] = cfg.flow ?? [0, 1];
        const ahead = (pts[pts.length - 2] - pts[0]) * fe + (pts[pts.length - 1] - pts[1]) * fn > 0;
        tss.lanes.push({ direction: ahead ? 'north' : 'south', line: pts });
      }
      continue;
    }
    if (!inside(at)) continue;
    const [e, n] = at.map(Math.round);
    if (type === 'anchorage' && el.geometry && el.geometry.length >= 4) { anchorages.push({ name: nameOf(t), ring: line(el).slice(0, -2), info: t['seamark:information'] ?? null }); continue; }
    if (type === 'wreck') { wrecks.push({ e, n, category: t['seamark:wreck:category'] ?? 'dangerous' }); continue; }
    const cls = type.split('_')[0], key = `seamark:${type}`;
    let cat = type.slice(cls.length + 1);
    const colours = t[`${key}:colour`] ?? null, topmark = t['seamark:topmark:shape'] ?? null;
    const notes = [], source = {};
    // OSM tags some isolated danger marks as special marks. The exercise redraws one only when
    // both the paint and the topmark say isolated danger; one of them alone is reported, not acted on.
    if (cat === 'special_purpose') {
      const paint = colours === 'black;red;black', spheres = topmark === '2 spheres';
      if (paint && spheres) {
        cat = 'isolated_danger'; source.kind = 'special_purpose';
        notes.push('Exercise reconstruction: OSM tags a special mark, but its black-red-black paint and two-sphere topmark are those of an isolated danger mark, so it is drawn as one.');
      } else if (paint || spheres) {
        notes.push(`Conflicting source: a special mark with ${paint ? 'black-red-black paint' : 'a two-sphere topmark'}, which belongs to an isolated danger mark; drawn as tagged.`);
      }
    }
    // A south cardinal's group of six is followed by a long flash (IALA R1001); OSM often leaves it out.
    const southQuick = cat === 'cardinal' && t[`${key}:category`] === 'south' && /^V?Q$/.test(t['seamark:light:character'] ?? '') && t['seamark:light:group'] === '6';
    if (southQuick) {
      source.light = lightCharacter(t, 'seamark:light:')?.chart ?? null;
      notes.push(`Exercise reconstruction: the source gives ${source.light}; a south cardinal shows a long flash after the six (IALA R1001), so the exercise adds it.`);
    }
    const sectors = [];
    for (let s = 1; t[`seamark:light:${s}:character`]; s++) {
      const c = lightCharacter(t, `seamark:light:${s}:`);
      if (c) sectors.push({ ...c, from: Number(t[`seamark:light:${s}:sector_start`]), to: Number(t[`seamark:light:${s}:sector_end`]) });
    }
    // A sector-only light: the parent takes the first sector's character, but not its range,
    // which would look charted for every sector that has none of its own.
    const light = lightCharacter(t, 'seamark:light:', southQuick ? { extra: '+LFl' } : {}) ?? (sectors.length ? { ...sectors[0], range: null, sectors: undefined } : null);
    if (light && sectors.length) {
      light.sectors = sectors.map(({ chart, colour, range, height, sequence, from, to }) => ({ chart, colour, range, from, to, ...(sequence ? { sequence } : {}) }));
      light.height ??= sectors[0].height;
      delete light.from; delete light.to;
    }
    if (cls === 'buoy' || cls === 'beacon') {
      const rec = { kind: cat, category: t[`${key}:category`] ?? null, name: nameOf(t), e, n,
        colours, pattern: t[`${key}:colour_pattern`] ?? null, shape: t[`${key}:shape`] ?? (cls === 'beacon' ? 'pile' : 'pillar'),
        topmark, light, ais: /ais/.test(t['seamark:radio_station:category'] ?? ''),
        racon: /racon/.test(t['seamark:radar_transponder:category'] ?? '') ? (t['seamark:radar_transponder:group'] ?? null) : undefined,
        ...(notes.length ? { notes } : {}), ...(Object.keys(source).length ? { source } : {}) };
      if (rec.racon === undefined) delete rec.racon;
      (cls === 'buoy' ? buoys : beacons).push(rec);
      continue;
    }
    if ((type === 'light_major' || type === 'light_minor') && light) {
      lights.push({ name: nameOf(t), e, n, ...light, sectors: light.sectors ?? [], major: type === 'light_major', reference: t['seamark:light:reference'] ?? null });
    }
  }
  // Named lighthouses (man_made) that carry no light tags of their own are added as landmarks.
  const landmarks = [];
  for (const el of structures) {
    const t = el.tags ?? {};
    if (t.man_made !== 'lighthouse' || !t.name) continue;
    const at = centreOf(el).map(Math.round);
    if (!inside(at)) continue;
    const lit = lights.find((l) => Math.hypot(l.e - at[0], l.n - at[1]) < 150);
    if (lit) { lit.name = t.name; lit.structure = 'lighthouse'; lit.major = true; }
    else landmarks.push({ kind: 'lighthouse', name: t.name, e: at[0], n: at[1] });
  }
  const SPEC = cfg.bridges;
  const waterAt = (e, n) => {
    const i = Math.round((e - bounds.e0) / step), j = Math.round((n - bounds.n0) / step);
    return i >= 0 && j >= 0 && i < cols && j < rows && land[j * cols + i] > 0;
  };
  const bridges = structures.filter((el) => el.tags?.man_made === 'bridge' && el.tags.name in SPEC && el.geometry)
    .map((el) => {
      const spec = SPEC[el.tags.name];
      const b = { name: el.tags.name, line: line(el), clearance: spec.clearance, opening: spec.clearance === 0 };
      if (!spec.mainSpan) return b;
      const out = { ...b, ...bridgeTowers(b.line, spec, waterAt) };
      // The towers that stand in the water: their foundations are an obstruction to ships.
      const wet = out.towers.filter(([e, n]) => waterAt(e, n));
      return wet.length ? { ...out, foundations: wet } : out;
    });
  const wetTowers = bridges.flatMap((b) => b.foundations ?? []);
  // Bridges named by their OpenStreetMap way (a canal's road and railway crossings, not man_made=bridge).
  // A fixed one keeps its line within 1200 m of the middle of the water it crosses; a swing bridge
  // standing open is charted apart (`swings`): its arms swung back along the banks, the channel clear.
  const swings = [];
  for (const [wid, spec] of Object.entries(cfg.bridgeWays ?? {})) {
    const el = structures.find((x) => x.id === Number(wid) && x.geometry);
    if (!el) throw new Error(`${id}: bridge way ${wid} is not in the sources`);
    const pts = densify(el.geometry.map((p) => P.toEN(p.lat, p.lon)), 10);
    const wet = pts.map(([e, n]) => waterAt(e, n));
    const first = wet.indexOf(true), last = wet.lastIndexOf(true);
    if (first < 0) throw new Error(`${id}: ${spec.name} crosses no water`);
    const [me, mn] = pts[Math.round((first + last) / 2)];
    if (!spec.swing) {
      const kept = el.geometry.map((p) => P.toEN(p.lat, p.lon)).filter(([e, n]) => Math.hypot(e - me, n - mn) <= 1200);
      const b = { name: spec.name, line: kept.flat().map(Math.round), clearance: spec.clearance, opening: false };
      const out = { ...b, ...bridgeTowers(b.line, spec, waterAt) };
      const wetT = out.towers.filter(([e, n]) => waterAt(e, n));
      bridges.push(wetT.length ? { ...out, foundations: wetT } : out);
      continue;
    }
    // The canal's direction at the crossing, and each arm from its bank, half the water's width long.
    const at = canalAt(indexCanal({ reaches: canal?.reaches ?? [] }), me, mn, {});
    const span = Math.hypot(pts[last][0] - pts[first][0], pts[last][1] - pts[first][1]);
    const arm = ([be, bn]) => {
      const L = Math.hypot(be - me, bn - mn) || 1, ox = ((be - me) / L) * 15, oy = ((bn - mn) / L) * 15;
      return [be + ox, bn + oy, be + ox - at.ue * (span / 2), bn + oy - at.un * (span / 2)].map(Math.round);
    };
    const A = pts[Math.max(0, first - 1)], B = pts[Math.min(pts.length - 1, last + 1)];
    swings.push({ name: spec.name, line: [...pts[0], ...pts[pts.length - 1]].map(Math.round), span: Math.round(span), open: [arm(A), arm(B)] });
    // Each arm, swung back along its bank, is charted (and drawn) as a bridge standing open.
    for (const leaf of [arm(A), arm(B)]) bridges.push({ name: `${spec.name} (standing open)`, line: leaf, opening: true, open: true });
  }
  if (swings.length) console.log(`${id}: ${swings.length} swing bridges standing open`);
  for (const b of bridges) if (b.towers) console.log(`${id}: ${b.name}, towers ${b.towers.map(([e, n]) => (waterAt(e, n) ? 'in the water' : 'ashore')).join(' and ')}`);
  if (cfg.tss === 'axis') Object.assign(tss, axisScheme(axis, wetTowers));
  // A scheme charted in pieces (across a precautionary area): each direction's pieces joined in
  // the order of its flow, so a lane is one line.
  if (cfg.joinLanes) {
    const [fe, fn] = cfg.flow ?? [0, 1];
    const along = (l) => l.line[0] * fe + l.line[1] * fn;
    tss.lanes = ['north', 'south'].map((direction) => {
      const parts = tss.lanes.filter((l) => l.direction === direction).sort((a, b) => (along(a) - along(b)) * (direction === 'north' ? 1 : -1));
      return parts.length ? { direction, line: parts.flatMap((l) => l.line) } : null;
    }).filter(Boolean);
  }
  if (cfg.laneWays) {
    const main = ['north', 'south'].map((direction) => ({
      direction, line: cfg.laneWays[direction].flatMap((wid) => tss.lanes.find((l) => l.way === wid).line)
    }));
    tss.lanes = [...main, ...tss.lanes.filter((l) => l.direction === 'local').map(({ direction, line }) => ({ direction, line }))];
  }
  if (cfg.laneNames) for (const l of tss.lanes) if (cfg.laneNames[l.direction]) l.bound = cfg.laneNames[l.direction];
  // The exercise's own anchorages, or (with `source`) those a regulation publishes.
  for (const a of cfg.anchorages ?? []) {
    const ring = a.ring.flatMap(([lat, lon]) => P.toEN(lat, lon)).map(Math.round);
    anchorages.push(a.source ? { name: a.name, ring, info: a.source } : { name: a.name, ring, info: a.info, exercise: true });
  }
  // Pilot places a regulation publishes, where OpenStreetMap has none.
  for (const p of cfg.pilots ?? []) {
    const [e, n] = P.toEN(...p.at).map(Math.round);
    if (inside([e, n])) objects.pilots.push({ name: p.name, e, n });
  }
  // Caution areas the exercise charts from a published notice (CTNARE).
  const cautions = (cfg.cautions ?? []).map((c) => {
    if (!c.circle) return { name: c.name, ring: c.ring.flatMap(([lat, lon]) => P.toEN(lat, lon)).map(Math.round) };
    // A circle about its centre, 36 points.
    const [ce, cn] = P.toEN(...c.circle.at), r = c.circle.radiusNm * 1852;
    return { name: c.name, ring: Array.from({ length: 36 }, (_, k) => [ce + r * Math.sin(k * Math.PI / 18), cn + r * Math.cos(k * Math.PI / 18)]).flat().map(Math.round) };
  });
  const berths = (cfg.berths ?? []).map((b) => berthFrom(b, chart.landRings, P, (e, n) => {
    const i = Math.round((e - bounds.e0) / step), j = Math.round((n - bounds.n0) / step);
    return seabed[Math.max(0, Math.min(rows - 1, j)) * cols + Math.max(0, Math.min(cols - 1, i))];
  }));
  // A canal's signal stations where OpenStreetMap places them (seamark:type=signal_station_traffic):
  // only those; the Rules' other stations are named by their kilometres in the briefing, not charted.
  const stations = [];
  if (canal) {
    for (const el of seamarks) {
      const t = el.tags ?? {};
      if (t['seamark:type'] !== 'signal_station_traffic') continue;
      const [e, n] = centreOf(el).map(Math.round), name = nameOf(t) ?? 'Signal station';
      if (!inside([e, n])) continue;
      landmarks.push({ kind: 'signal station', name, e, n });
      stations.push({ name, e, n });
    }
  }

  const json = {
    id, label: cfg.label, kind: 'real', origin,
    notice: cfg.notice,
    attribution: [
      'Coastline, seamarks, bridges: © OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright).',
      cfg.bathy === 'gebco'
        ? 'Depths and land heights: GEBCO Compilation Group (2026) GEBCO 2026 Grid (doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa).'
        : 'Offshore depths and land heights: EMODnet Bathymetry Consortium, EMODnet Digital Bathymetry (DTM), CC BY 4.0.',
      cfg.depthNote ?? 'Depths inside the strait are modelled from the distance to the coastline and an approximate axis depth profile.'
    ],
    fetched: meta.fetched,
    bounds, land: chart.landRings, contours: chart.contours, soundings: chart.soundings,
    lights, buoys, beacons, wrecks, anchorages, ...(cautions.length ? { cautions } : {}), ...(cfg.mid ? { mid: cfg.mid } : {}), landmarks, tss, bridges, axis,
    ...(berths.length ? { berths } : {}), ...(swings.length ? { swings } : {}),
    ...(canal ? { canal: { reaches: canal.reaches, stations, routes: canal.convoy } } : {})
  };
  // The other chart objects OSM's seamarks carry (cables, pipelines, restricted areas, pilot boarding places…):
  // only the kinds there are some of.
  const found = Object.fromEntries(Object.entries(objects).filter(([, v]) => v.length));
  if (Object.keys(found).length) json.objects = found;
  for (const [k, v] of Object.entries(found)) console.log(`${id}: ${v.length} ${k}`);
  write(id, json, runtimeGrid({ grid, seabed, step }, cfg.gridFactor));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const srcAt = args.indexOf('--src');
  const src = resolve(srcAt >= 0 ? args[srcAt + 1] : `${process.env.HOME}/Projects/_work/bridge3d/src`);
  const which = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--src');
  const straits = ['istanbul', 'canakkale', 'gibraltar', 'dover', 'singapore', 'zhoushan', 'izmit', 'suez'];
  if (srcAt >= 0 && which.filter((id) => straits.includes(id)).length !== 1) {
    throw new Error(`--src names the sources of one strait: give exactly one of ${straits.join(', ')} with it`);
  }
  for (const id of which.length ? which : straits) {
    if (id === 'istanbul') buildStrait(src, ISTANBUL);
    else if (id === 'canakkale') buildStrait(srcAt >= 0 ? src : `${src}-canakkale`, CANAKKALE);
    else if (id === 'gibraltar') buildStrait(srcAt >= 0 ? src : `${src}-gibraltar`, GIBRALTAR);
    else if (id === 'dover') buildStrait(srcAt >= 0 ? src : `${src}-dover`, DOVER);
    else if (id === 'singapore') buildStrait(srcAt >= 0 ? src : `${src}-singapore`, SINGAPORE);
    else if (id === 'zhoushan') buildStrait(srcAt >= 0 ? src : `${src}-zhoushan`, ZHOUSHAN);
    else if (id === 'izmit') buildStrait(srcAt >= 0 ? src : `${src}-izmit`, IZMIT);
    else if (id === 'suez') buildStrait(srcAt >= 0 ? src : `${src}-suez`, SUEZ);
    else throw new Error(`Unknown area ${id}`);
  }
}
