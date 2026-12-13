import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import {
  MED_BOX, MED_VOYAGES, MED_LEVELS, packGrid, unpackGrid, tileContours, loadMedData, createMedArea, loadMed
} from '../js/areas/med.js';
import { loadArea } from '../js/areas/areas.js';
import { metresPerDegree } from '../js/chart/geo.js';
import { createSession } from '../js/sim.js';
import { laneRoute, createMonitor, checkRoute } from '../js/route.js';

const root = new URL('../', import.meta.url);
const NM = 1852;
/** fetch from the repository: as the page would, with a count of what was asked for. */
function diskFetch(asked = []) {
  return async (url) => {
    asked.push(url);
    try {
      const b = readFileSync(new URL(url, root));
      return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
    } catch { return { ok: false, status: 404 }; }
  };
}
const fetchImpl = diskFetch();
const manifest = JSON.parse(readFileSync(new URL('data/med/manifest.json', root)));
const { lat0, lon0, cols, cells: C, overview: OV } = MED_BOX;
const tileOf = (r, c) => unpackGrid(inflateRawSync(readFileSync(new URL(`data/med/t/${r}-${c}.bin`, root))), C + 1, C + 1);

test('packed heights come back exactly', () => {
  const w = 37, rows = 23, h = new Int16Array(w * rows);
  for (let k = 0; k < h.length; k++) h[k] = Math.round(4000 * Math.sin(k * 0.37) - 1500 * Math.cos(k * 0.011));
  h[0] = -32767; h[h.length - 1] = 32767;
  assert.deepEqual(unpackGrid(packGrid(h, w, rows), w, rows), h);
  assert.throws(() => unpackGrid(new Uint8Array(10), w, rows));
});

test('the manifest is the build\'s: its box, a file for every tile and no file without one, the attribution', () => {
  assert.deepEqual(manifest.box, { lat0, lon0, rows: MED_BOX.rows, cols, cells: C, overview: OV });
  const files = readdirSync(new URL('data/med/t/', root)).sort();
  assert.deepEqual(files, manifest.tiles.map(([r, c]) => `${r}-${c}.bin`).sort());
  assert.ok(manifest.tiles.length > 200 && manifest.tiles.length < 400, `${manifest.tiles.length} tiles`);
  assert.ok(manifest.attribution.some((a) => /GEBCO/.test(a)) && manifest.attribution.some((a) => /OpenStreetMap/.test(a)));
  // The basin's water, from the Strait of Gibraltar to the Levant and the head of the Adriatic.
  const [w, s, e, n] = manifest.frame;
  assert.ok(w <= -5.5 && w >= -6.01 && e >= 36 && s <= 30.5 && n >= 45.5, String(manifest.frame));
});

test('tiles meet: a tile\'s last row and column are its neighbours\' first', () => {
  const have = new Set(manifest.tiles.map(([r, c]) => `${r}-${c}`));
  let checked = 0;
  for (const [r, c] of manifest.tiles) {
    if (checked > 30) break;
    const a = tileOf(r, c);
    if (have.has(`${r}-${c + 1}`)) {
      const b = tileOf(r, c + 1);
      for (let j = 0; j <= C; j++) assert.equal(a[j * (C + 1) + C], b[j * (C + 1)], `${r}-${c} east edge, row ${j}`);
      checked++;
    }
    if (have.has(`${r + 1}-${c}`)) {
      const b = tileOf(r + 1, c);
      for (let i = 0; i <= C; i++) assert.equal(a[C * (C + 1) + i], b[i], `${r}-${c} north edge, column ${i}`);
      checked++;
    }
  }
  assert.ok(checked > 20, `${checked} edges`);
});

test('where a tile has not come the overview stands in, and is never deeper than the tile it stands for', async () => {
  const data = await loadMedData({ fetchImpl: diskFetch() });
  const ow = cols * OV;
  // Off Malta, in the basin's water near the coast (a tile there).
  const [lat, lon] = [35.85, 14.62];
  const r = Math.floor(lat - lat0), c = Math.floor(lon - lon0);
  assert.equal(data.squares[r * cols + c], 2);
  assert.equal(data.tiles.size, 0);
  const coarse = data.heightLL(lat, lon);
  await data.want(lat, lon, 0);
  assert.ok(data.tiles.has(r * cols + c));
  const fine = data.heightLL(lat, lon);
  assert.ok(coarse >= fine - 1e-9, `overview ${coarse} m, tile ${fine} m`);
  // Every 1′ cell of the folio's water in the tile is at least as high as each of its 15″ samples.
  const t = data.tiles.get(r * cols + c).h, k = C / OV;
  for (let J = 0; J < OV; J++) {
    for (let I = 0; I < OV; I++) {
      const at = (r * OV + J) * ow + c * OV + I;
      if (!data.cover[at]) continue;
      for (let dj = 0; dj < k; dj++) for (let di = 0; di < k; di++) assert.ok(data.overview[at] >= t[(J * k + dj) * (C + 1) + I * k + di]);
    }
  }
});

test('a tile is fetched once, and the tiles held are bounded', async () => {
  const asked = [];
  const data = await loadMedData({ fetchImpl: diskFetch(asked) });
  const tiles = () => asked.filter((u) => u.includes('/t/')).length;
  await data.want(36.0, 14.65);
  const n = tiles();
  assert.ok(n > 0 && n <= 9);
  assert.equal(data.want(36.0, 14.65), null, 'all here: nothing to wait for');
  assert.equal(tiles(), n);
  // A passage east along 36°N: never more than the guide's tiles held.
  for (let lon = 12; lon < 28; lon += 0.5) { await data.want(36, lon); assert.ok(data.tiles.size <= 16, `${data.tiles.size} at ${lon}°E`); }
});

test('contours: rings close along the tile\'s edge, and the land they hold is the land of the tile', () => {
  const [r, c] = manifest.tiles.find(([r, c]) => r === Math.floor(37.9 - lat0) && c === Math.floor(23.6 - lon0));
  const h = tileOf(r, c);
  const [land, ...levels] = tileContours(h, r, c, [0, ...MED_LEVELS.map((l) => -l)]);
  assert.equal(levels.length, MED_LEVELS.length);
  // The shoelace area of the land rings (deg², even-odd) against the share of samples above water.
  let area = 0;
  for (const ring of land.rings) {
    for (let k = 0; k < ring.length; k += 2) {
      const k2 = (k + 2) % ring.length;
      area += ring[k] * ring[k2 + 1] - ring[k2] * ring[k + 1];
    }
  }
  let dry = 0;
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) if (h[j * (C + 1) + i] > 0) dry++;
  const share = Math.abs(area / 2), want = dry / (C * C);
  assert.ok(Math.abs(share - want) < 0.03, `land ${share.toFixed(3)} deg² against ${want.toFixed(3)}`);
  // Each line of coast lies inside the tile's samples (its cells' centres, the next tile's first included).
  const lo = (x) => lon0 + (c * C + x + 0.5) / C, la = (y) => lat0 + (r * C + y + 0.5) / C;
  for (const line of land.lines) {
    for (let k = 0; k < line.length; k += 2) {
      assert.ok(line[k] >= lo(0) - 1e-9 && line[k] <= lo(C) + 1e-9 && line[k + 1] >= la(0) - 1e-9 && line[k + 1] <= la(C) + 1e-9);
    }
  }
});

test('every voyage starts at sea in the basin; a passage\'s legs keep to water, and a passage plan is checked clear', async () => {
  for (const v of MED_VOYAGES) {
    const area = await loadMed({ fetchImpl, voyage: v.id });
    const own = area.scenario.start({});
    assert.ok(area.covers(own.e, own.n), `${v.id}: on the chart`);
    assert.ok(area.depthAt(own.e, own.n) > 40, `${v.id}: ${area.depthAt(own.e, own.n).toFixed(0)} m at the start`);
    assert.equal(!!area.plannedTrack, !!v.route);
    if (!v.route) { assert.equal(area.scenario.progress(own), 0); continue; }
    // Along each leg: in the basin's water, never shoaler than 18 m (the shelf off Port Said).
    for (let k = 1; k < v.route.length; k++) {
      const [a, b] = [v.route[k - 1], v.route[k]], m = metresPerDegree((a[0] + b[0]) / 2);
      const L = Math.hypot((b[1] - a[1]) * m.lon, (b[0] - a[0]) * m.lat);
      for (let d = 0; d <= L; d += 1000) {
        const t = d / L, la = a[0] + (b[0] - a[0]) * t, lo = a[1] + (b[1] - a[1]) * t;
        await area.basin.want(la, lo, 0);
        assert.ok(area.basin.coversLL(la, lo), `${v.id} leg ${k}: off the chart at ${la.toFixed(3)}, ${lo.toFixed(3)}`);
        assert.ok(-area.basin.heightLL(la, lo) > 18, `${v.id} leg ${k}: ${(-area.basin.heightLL(la, lo)).toFixed(0)} m at ${la.toFixed(3)}, ${lo.toFixed(3)}`);
      }
    }
    // She starts on the plan, heading along its first leg's track.
    const s = createSession(area, { seed: 3, density: 'light' });
    const plan = laneRoute(area, s.own);
    assert.ok(plan && plan.waypoints.length >= v.route.length - 1, v.id);
    const at = createMonitor(plan).locate(s.own.e, s.own.n).update(s.own);
    assert.ok(Math.abs(at.xtd) < 1, `${v.id}: XTD ${at.xtd} m at the start`);
    // Its corridors: no land, and the plan's own check passes for her draught's contour.
    assert.deepEqual(checkRoute(plan, area, { safetyContour: -Infinity }).filter((f) => f.kind === 'land'), [], v.id);
    const total = plan.legs.reduce((sum, l) => sum + l.length, 0) / NM;
    assert.ok(total > 1000, `${v.id}: ${total.toFixed(0)} nm`);
    assert.ok(/nm/.test(area.scenario.objective));
  }
});

test('a rebase draws the chart again in the new frame: the same sea under the same latitude and longitude', async () => {
  const area = await loadMed({ fetchImpl, voyage: 'free-malta' });
  const p0 = area.projection, rev = area.chart.rev;
  const probe = [[35.95, 14.4], [36.1, 14.9], [35.8, 14.55]];
  const before = probe.map(([la, lo]) => { const m = metresPerDegree(p0.lat0); return area.sample((lo - p0.lon0) * m.lon, (la - p0.lat0) * m.lat); });
  const s = createSession(area, { seed: 9, density: 'light' });
  const T = s.rebase(36.3, 15.2);
  assert.ok(T && area.projection === s.projection && area.projection !== p0);
  assert.ok(area.chart.rev > rev);
  assert.deepEqual([area.chart.origin.lat, area.chart.origin.lon], [s.projection.lat0, s.projection.lon0]);
  const p1 = area.projection, m1 = metresPerDegree(p1.lat0);
  probe.forEach(([la, lo], i) => assert.ok(Math.abs(area.sample((lo - p1.lon0) * m1.lon, (la - p1.lat0) * m1.lat) - before[i]) < 1e-6, `${la}, ${lo}`));
  // The lights in the chart are where the light list puts them, in the new frame.
  const l = area.chart.lights.find((x) => x.name);
  const src = area.basin.lights.find((x) => x.name === l.name && Math.abs((x.lon - p1.lon0) * m1.lon - l.e) < 1 && Math.abs((x.lat - p1.lat0) * m1.lat - l.n) < 1);
  assert.ok(src, l.name);
});

test('traffic: every ship of an encounter starts at sea, on a route that keeps to water', async () => {
  for (const voyage of ['free-heraklion', 'free-marseille', 'gibraltar-portsaid']) {
    const area = await loadMed({ fetchImpl, voyage });
    const s = createSession(area, { seed: 21, density: 'heavy' });
    assert.ok(s.traffic.ships.length >= 3, `${voyage}: ${s.traffic.ships.length} ships`);
    for (const x of s.traffic.ships) {
      assert.ok(area.depthAt(x.e, x.n) > 10, `${voyage} ship ${x.id}: ${area.depthAt(x.e, x.n).toFixed(0)} m`);
      for (const [e, n] of x.route ?? []) assert.ok(area.covers(e, n) && area.depthAt(e, n) > 10, `${voyage} ship ${x.id}: a waypoint aground`);
    }
    // Ten minutes on: nobody aground.
    for (let i = 0; i < 4 * 600 && !s.result; i++) s.step();
    for (const x of s.traffic.ships) if (x.alive !== false) assert.ok(area.depthAt(x.e, x.n) > 3, `${voyage} ship ${x.id} aground`);
  }
});

test('loadArea opens the Mediterranean as each session\'s own area', async () => {
  const a = await loadArea('med', { fetchImpl, voyage: 'free-marseille' });
  const b = await loadArea('med', { fetchImpl, voyage: 'free-portsaid' });
  assert.notEqual(a, b);
  assert.equal(a.basin, b.basin);
  assert.ok(a.chart.kind === 'real' && /not for navigation/i.test(a.chart.notice));
  assert.ok(a.scenario.rebases && a.scenario.terrain && a.chart.land.length > 0 && a.chart.lights.length > 0);
});
