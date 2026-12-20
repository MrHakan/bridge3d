// Builds data/areas/previews.json: the small chart the start screen draws its
// areas on (a few tens of kB, so the screen works offline from the app shell).
//
//   node scripts/build-previews.mjs [--land ~/Projects/_work/bridge3d/src-previews/ne_10m_land.geojson]
//
// - The Sea of Marmara overview: Natural Earth 1:10m land (public domain,
//   https://www.naturalearthdata.com), clipped to the overview and simplified.
// - Each strait's frame: its chart's bounds as latitude and longitude, and
//   its own coastline inside it (the overview's 1:10m land closes the narrows).
// - The insets of areas far off the overview (the Straits of Gibraltar and Singapore): the
//   frame, its own coastline and its traffic lanes, as latitude and longitude. The Suez Canal,
//   too narrow for an inset, is framed wider, Natural Earth's land either side of its chart.
// - The Mediterranean's inset: the basin's coast from its 1′ overview (data/med/), coarsened to
//   6′, with the passages' tracks.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createProjection } from '../js/chart/geo.js';
import { MED_BOX, MED_VOYAGES, unpackGrid, gridContours } from '../js/areas/med.js';

/** The overview: west, south, east, north (degrees). */
export const OVERVIEW = Object.freeze([25.7, 38.95, 30.4, 42.35]);
const AREA_DIR = resolve('data/areas');

/** Sutherland–Hodgman: a ring ([[x, y], …]) clipped to a box; the box's edge closes what it cuts. */
function clipRing(ring, [x0, y0, x1, y1]) {
  const edges = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]
  ];
  let out = ring;
  for (const [inside, cut] of edges) {
    const pts = out;
    out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (inside(a)) { out.push(a); if (!inside(b)) out.push(cut(a, b)); }
      else if (inside(b)) out.push(cut(a, b));
    }
    if (!out.length) return [];
  }
  return out;
}

/** Douglas–Peucker on an open polyline of [x, y]. */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = pts[i], [bx, by] = pts[j];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-12;
    let worst = -1, at = -1;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs(dy * (pts[k][0] - ax) - dx * (pts[k][1] - ay)) / L;
      if (d > worst) { worst = d; at = k; }
    }
    if (worst > tol) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}

const area = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const pairs = (flat) => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]); return out; };
const flatten = (pts, k) => pts.flatMap(([x, y]) => [Math.round(x * k) / k, Math.round(y * k) / k]);
/** A closed ring simplified: split at its far point so the ends stay put. */
const simplifyRing = (r, tol) => {
  if (r.length < 8) return r;
  let far = 0, d = 0;
  for (let k = 1; k < r.length; k++) { const dk = Math.hypot(r[k][0] - r[0][0], r[k][1] - r[0][1]); if (dk > d) { d = dk; far = k; } }
  return [...simplify(r.slice(0, far + 1), tol).slice(0, -1), ...simplify([...r.slice(far), r[0]], tol).slice(0, -1)];
};

/** The Marmara overview's land: rings of [lon, lat, …] to 4 decimals (about 10 m). */
function overviewLand(geojson) {
  return naturalLand(geojson, [OVERVIEW[0] - 0.05, OVERVIEW[1] - 0.05, OVERVIEW[2] + 0.05, OVERVIEW[3] + 0.05]);
}

/** Natural Earth's land clipped to a box [west, south, east, north]: rings of [lon, lat, …] to 4 decimals. */
function naturalLand(geojson, box, tol = 0.0025) {
  const rings = [];
  for (const f of geojson.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      for (const ring of poly) {
        // Rings wholly outside the box are skipped before the clip.
        let inBox = false;
        for (const [x, y] of ring) if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) { inBox = true; break; }
        if (!inBox) continue;
        const clipped = clipRing(ring.slice(0, -1), box);
        if (clipped.length < 3) continue;
        const s = simplifyRing(clipped, tol);
        if (s.length >= 3 && Math.abs(area(s)) > 2e-5) rings.push(flatten(s, 1e4));
      }
    }
  }
  return rings;
}

/** A strait's own coastline in its frame, as rings of [lon, lat, …] (Natural Earth closes the narrows). */
function straitLand(chart, tol = 60, minArea = 1e-6) {
  const p = createProjection(chart.origin.lat, chart.origin.lon);
  return chart.land
    .map((flat) => simplifyRing(pairs(flat), tol).map(([e, n]) => { const [lat, lon] = p.toLatLon(e, n); return [lon, lat]; }))
    .filter((r) => r.length >= 3 && Math.abs(area(r)) > minArea)
    .map((r) => flatten(r, 1e4));
}

/**
 * An area far off the overview, for its inset: its frame, coastline and traffic lanes (lon, lat).
 * An area too narrow for an inset of its own (a canal, `minAspect`: width over height at its
 * latitude) is framed wider: `area` keeps its own chart's bounds, and `pad` is Natural Earth's land
 * (`ne`) either side of them, so the frame round it shows the country it runs through.
 */
function farInset(chart, { tol = 250, minArea = 2e-5, minAspect = 0, ne = null } = {}) {
  const p = createProjection(chart.origin.lat, chart.origin.lon);
  const ll = (flat) => pairs(flat).map(([e, n]) => { const [lat, lon] = p.toLatLon(e, n); return [lon, lat]; });
  const own = frameOf(chart), [w, s, e, n] = own;
  const inset = {
    frame: own,
    land: straitLand(chart, tol, minArea),
    // The scheme's through lanes only, not a port's approach lanes.
    lanes: chart.tss.lanes.filter((l) => l.direction !== 'local').map((l) => ({ direction: l.direction, line: flatten(simplify(ll(l.line), 0.004), 1e3) }))
  };
  const cos = Math.cos(((s + n) / 2) * Math.PI / 180);
  if (ne && ((e - w) * cos) / (n - s) < minAspect) {
    const side = Math.round(((minAspect * (n - s)) / cos - (e - w)) / 2 * 1e4) / 1e4;
    inset.frame = [w - side, s, e + side, n].map((v) => Math.round(v * 1e4) / 1e4);
    inset.area = own;
    // At an inset's scale (some 60 px to the degree) a hundredth of a degree is under a pixel.
    inset.pad = [...naturalLand(ne, [w - side, s, w, n], 0.01), ...naturalLand(ne, [e, s, e + side, n], 0.01)];
  }
  return inset;
}

/** A strait's frame: its chart's bounds as [west, south, east, north]. */
function frameOf(chart) {
  const p = createProjection(chart.origin.lat, chart.origin.lon);
  const [s, w] = p.toLatLon(chart.bounds.e0, chart.bounds.n0);
  const [n, e] = p.toLatLon(chart.bounds.e1, chart.bounds.n1);
  const r = (v) => Math.round(v * 1e4) / 1e4;
  return [r(w), r(s), r(e), r(n)];
}

/** The Mediterranean's inset: its frame (the basin's water), coast (at 6′, to a tenth of a degree) and the passages' tracks. */
export function medInset({ dir = resolve('data/med'), every = 6, tol = 2, minArea = 0.25 } = {}) {
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`));
  const { lat0, lon0, rows, cols, overview: per } = MED_BOX;
  const ow = cols * per, oh = rows * per;
  const h = unpackGrid(inflateRawSync(readFileSync(`${dir}/${manifest.files.overview}`)), ow, oh);
  // The 1′ cells are each the highest of their 15″ ones: the highest of `every` × `every` again.
  const w = ow / every, rws = oh / every, g = new Int16Array(w * rws);
  for (let j = 0; j < rws; j++) {
    for (let i = 0; i < w; i++) {
      let m = -32767;
      for (let dj = 0; dj < every; dj++) for (let di = 0; di < every; di++) m = Math.max(m, h[(j * every + dj) * ow + i * every + di]);
      g[j * w + i] = m;
    }
  }
  const [lv] = gridContours(g, w, rws, per / every, 0, 0, [0], tol);
  const r = (v) => Math.round(v * 100) / 100;
  const land = lv.rings.map(pairs).filter((ring) => Math.abs(area(ring)) > minArea).map((ring) => flatten(ring, 10));
  return {
    frame: manifest.frame.map(r),
    land,
    lanes: [],
    passages: MED_VOYAGES.filter((v) => v.route).map((v) => v.route.flatMap(([la, lo]) => [r(lo), r(la)]))
  };
}

export function buildPreviews({ land }) {
  const read = (id) => JSON.parse(readFileSync(`${AREA_DIR}/${id}.json`));
  return {
    note: 'Start-screen previews; built by scripts/build-previews.mjs. Not for navigation.',
    attribution: 'Overview land: Natural Earth (public domain). Strait frames and insets: the areas\' own charts.',
    overview: { bbox: OVERVIEW, land: overviewLand(land) },
    frames: { istanbul: frameOf(read('istanbul')), canakkale: frameOf(read('canakkale')), izmit: frameOf(read('izmit')) },
    straits: { istanbul: straitLand(read('istanbul')), canakkale: straitLand(read('canakkale')), izmit: straitLand(read('izmit'), 150, 2e-6) },
    insets: { gibraltar: farInset(read('gibraltar')), dover: farInset(read('dover')), singapore: farInset(read('singapore')), zhoushan: farInset(read('zhoushan'), { tol: 900, minArea: 4e-4 }), suez: farInset(read('suez'), { tol: 500, minArea: 2e-4, minAspect: 0.85, ne: land }), med: medInset() }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--land');
  const src = resolve(at >= 0 ? args[at + 1] : `${process.env.HOME}/Projects/_work/bridge3d/src-previews/ne_10m_land.geojson`);
  const out = buildPreviews({ land: JSON.parse(readFileSync(src)) });
  const json = JSON.stringify(out);
  writeFileSync(`${AREA_DIR}/previews.json`, json + '\n');
  console.log(`previews.json: ${(json.length / 1024).toFixed(1)} kB, ${out.overview.land.length} land rings, ${out.overview.land.reduce((a, r) => a + r.length / 2, 0)} points`);
}
