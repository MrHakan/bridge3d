import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import {
  MED_BOX, MED_VOYAGES, MED_LEVELS, MED_GUIDE, packGrid, unpackGrid, tileContours, loadMedData, createMedArea, loadMed
} from '../js/areas/med.js';
import { loadArea } from '../js/areas/areas.js';
import { metresPerDegree } from '../js/chart/geo.js';
import { createSession } from '../js/sim.js';
import { laneRoute, createMonitor, checkRoute } from '../js/route.js';
import { medDistNm, medWatch } from '../js/gmdss/med-services.js';
import { createNavtex } from '../js/gmdss/navtex.js';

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
  // Over the whole square, between the samples too.
  const probe = [];
  for (let k = 0; k < 400; k++) probe.push([lat0 + r + ((k * 0.618034) % 1), lon0 + c + ((k * 0.754877) % 1)]);
  const coarse = probe.map(([la, lo]) => data.heightLL(la, lo));
  await data.want(lat, lon, 0);
  assert.ok(data.tiles.has(r * cols + c));
  probe.forEach(([la, lo], k) => {
    const fine = data.heightLL(la, lo);
    assert.ok(coarse[k] >= fine - 1e-9, `${la.toFixed(4)}, ${lo.toFixed(4)}: overview ${coarse[k]} m, tile ${fine} m`);
  });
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
  // A passage east along 36°N: never more than the guide's tiles held beyond her window's.
  for (let lon = 12; lon < 28; lon += 0.5) { await data.want(36, lon); assert.ok(data.tiles.size <= MED_GUIDE.keep + 9, `${data.tiles.size} at ${lon}°E`); }
  // Two windows far apart (two ships of one sea): each keeps its own tiles through the other's passage.
  const a = {}, b = {};
  await data.want(36.0, 14.65, 1, a);
  const malta = [...data.tiles.keys()].filter((k) => data.wants(a, k));
  for (let lon = -5; lon < 12; lon += 0.5) await data.want(36, lon, 1, b);
  for (const k of malta) assert.ok(data.tiles.has(k), `Malta's tile ${k} kept`);
  data.release(a);
  for (let lon = 12; lon < 30; lon += 0.5) await data.want(36, lon, 1, b);
  assert.ok(data.tiles.size <= MED_GUIDE.keep + 9);
});

test('tiles that come are published at once: the heights change and every window with one of their squares is told in the same turn', async () => {
  let release;
  const gate = new Promise((done) => { release = done; });
  const disk = diskFetch();
  const data = await loadMedData({ fetchImpl: (u) => (u.includes('/t/') ? gate.then(() => disk(u)) : disk(u)) });
  const [lat, lon] = [35.85, 14.62], key = Math.floor(lat - lat0) * cols + Math.floor(lon - lon0);
  const near = {}, far = {}, told = [];
  data.listen((keys) => told.push({ keys, h: data.heightLL(lat, lon) }));
  const coarse = data.heightLL(lat, lon);
  const p = data.want(lat, lon, 0, near);
  data.want(43.1, 5.3, 0, far);
  assert.equal(data.tiles.size, 0);
  release();
  await p;
  const fine = data.heightLL(lat, lon);
  assert.ok(told.length >= 1 && told.some((t) => t.keys.includes(key)));
  assert.equal(told.find((t) => t.keys.includes(key)).h, fine, 'the listener reads the new heights');
  assert.ok(data.wants(near, key) && !data.wants(far, key));
  assert.ok(coarse >= fine - 1e-9);
});

test('a session\'s chart is drawn again when the tiles of her window come, and a passage starts on her first leg\'s course', async () => {
  let release;
  const gate = new Promise((done) => { release = done; });
  const disk = diskFetch();
  const slow = (u) => (u.includes('/t/') ? gate.then(() => disk(u)) : disk(u));
  const area = await loadMed({ fetchImpl: diskFetch(), voyage: 'gibraltar-portsaid' });
  const own = area.scenario.start({}), t = area.plannedTrack;
  const course = (Math.atan2(t[2] - t[0], t[3] - t[1]) * 180 / Math.PI + 360) % 360;
  assert.ok(Math.abs(own.heading - course) < 1e-9, `${own.heading} against ${course}`);
  // A rebase on to squares whose tiles have not come: drawn from the overview, then again from the tiles,
  // with no call from the session.
  const other = createMedArea(await loadMedData({ fetchImpl: slow }));
  const opening = other.begin('free-malta');
  await new Promise((done) => setTimeout(done, 20));
  release();
  await opening;
  const s = createSession(other, { seed: 4, density: 'light' });
  s.rebase(37.2, 11.3);
  const rev = other.chart.rev, coarse = other.chart.land.length;
  for (let i = 0; i < 50 && other.chart.rev === rev; i++) await new Promise((done) => setTimeout(done, 10));
  assert.ok(other.chart.rev > rev, 'drawn again when the tiles came');
  assert.ok(other.chart.land.length > 0 && coarse >= 0);
  other.close();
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
  // Each line of coast and ring lies in the square, its rings' edges on its degree lines (so the rings of
  // neighbouring squares, a tile's and the overview's, meet there).
  const [w, e, s, n] = [lon0 + c, lon0 + c + 1, lat0 + r, lat0 + r + 1];
  let onEdge = 0;
  for (const line of [...land.lines, ...land.rings]) {
    for (let k = 0; k < line.length; k += 2) {
      assert.ok(line[k] >= w - 1e-9 && line[k] <= e + 1e-9 && line[k + 1] >= s - 1e-9 && line[k + 1] <= n + 1e-9);
    }
  }
  for (const ring of land.rings) for (let k = 0; k < ring.length; k += 2) if ([w, e].some((x) => Math.abs(ring[k] - x) < 1e-9) || [s, n].some((y) => Math.abs(ring[k + 1] - y) < 1e-9)) onEdge++;
  assert.ok(onEdge > 0, 'the land runs over the square\'s edge');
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
    const levels = Object.keys(area.chart.contours).map(Number).sort((a, b) => a - b);
    const safetyContour = levels.find((l) => l >= s.own.spec.T + 2) ?? levels[levels.length - 1];
    assert.deepEqual(checkRoute(plan, area, { safetyContour }).map((f) => f.text), [], `${v.id}, ${safetyContour} m contour`);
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

/** Whether (e, n) is inside rings [e, n, …] (even-odd). */
function inside(rings, e, n) {
  let odd = false;
  for (const r of rings) {
    for (let k = 0, j = r.length - 2; k < r.length; j = k, k += 2) {
      if ((r[k + 1] > n) !== (r[j + 1] > n) && e < r[j] + (n - r[j + 1]) / (r[k + 1] - r[j + 1]) * (r[k] - r[j])) odd = !odd;
    }
  }
  return odd;
}

test('the chart never shows deep water it does not know: a tile that fails is drawn from the overview\'s depth areas, and beyond the basin is no data', async () => {
  const disk = diskFetch();
  const area = await loadMed({ fetchImpl: (u) => (u.endsWith('/t/1-38.bin') ? Promise.reject(new Error('offline')) : disk(u)), voyage: 'free-portsaid' });
  assert.ok(!area.basin.tiles.has(1 * cols + 38));
  const at = (lat, lon) => { const p = area.projection, m = metresPerDegree(p.lat0); return [(lon - p.lon0) * m.lon, (lat - p.lat0) * m.lat]; };
  // (31.32, 32.31): about 10 m, in the failed square; inside the 20 m depth area's rings (shoal water).
  const [e, n] = at(31.32, 32.31);
  assert.ok(-area.sample(e, n) <= 10, `${-area.sample(e, n)} m`);
  assert.ok(inside(area.chart.contours[20], e, n), 'drawn shoal');
  // Off Gibraltar: the Atlantic beyond Cape Trafalgar is no data, the Alboran Sea is not; the window ends at the box.
  const g = await loadMed({ fetchImpl: disk, voyage: 'free-gibraltar' });
  const atG = (lat, lon) => { const p = g.projection, m = metresPerDegree(p.lat0); return [(lon - p.lon0) * m.lon, (lat - p.lat0) * m.lat]; };
  assert.ok(inside(g.chart.noData, ...atG(35.9, -6.3)), 'the Atlantic is no data');
  assert.ok(!inside(g.chart.noData, ...atG(36.0, -4.0)), 'the Alboran Sea is charted');
  assert.ok(g.chart.bounds.e0 >= atG(36, lon0)[0] - 1);
});

test('the coastal services are her waters\': every voyage\'s NAVTEX drill comes from a station in range, and the DSC and EGC name the MRCC whose watch it is', async () => {
  for (const v of MED_VOYAGES) {
    const area = await loadMed({ fetchImpl, voyage: v.id });
    const s = createSession(area, { seed: 7, navtex: 'warning', dsc: 'receive', satc: 'drill', density: 'light' });
    const n = s.navtex, [lat, lon] = v.start;
    assert.ok(n.home && medDistNm([lat, lon], n.home) <= n.home.rangeNm, `${v.id}: ${n.home?.name}`);
    for (let i = 0; i < 4 * 700 && !s.result; i++) s.step();
    const kinds = n.messages.map((m) => m.kind);
    for (const k of ['container', 'sar', 'forecast']) assert.ok(kinds.includes(k), `${v.id}: ${kinds}`);
    assert.ok(n.messages.every((m) => m.station === n.home.id), v.id);
    // Each printed with the line its station signs with.
    assert.ok(n.messages.every((m) => n.frame(m).split('\n')[2] === `${n.home.name.toUpperCase()} RADIO` || n.frame(m).split('\n')[2] === n.home.sign), v.id);
    // One MRCC for all three.
    assert.equal(s.dsc.mrcc, n.mrcc, v.id);
    assert.equal(s.satc.plan.mrcc, n.mrcc, v.id);
  }
  // The watch by the GMDSS Master Plan's sites and ranges (GMDSS.1/Circ.22, annex 2), worked by hand:
  // off Heraklion Knossos (35°17'N 24°53'E, 87 NM) is 21 NM away; off Gibraltar Tarifa (47 NM) 26 NM;
  // off Port Said her nearest, Ras El Barr (27 NM), is 32 NM away, Port Said's own (21 NM) 33 NM: none.
  const watch = {
    'free-heraklion': ['OLYMPIA RADIO', '002371000', 'JRCC PIRAEUS'], 'free-malta': ['MALTA RADIO', '002150100', 'RCC MALTA'],
    'free-gibraltar': ['TARIFA RADIO', '002241026', 'MRCC TARIFA'], 'free-marseille': ['CROSS LA GARDE', '002275400', 'MRCC LA GARDE'],
    'free-portsaid': [null, null, 'RCC CAIRO']
  };
  for (const [id, want] of Object.entries(watch)) {
    const s = createSession(await loadMed({ fetchImpl, voyage: id }), { seed: 7, dsc: 'receive', density: 'light' });
    assert.deepEqual([s.dsc.cs?.name ?? null, s.dsc.cs?.mmsi ?? null, s.dsc.mrcc], want, id);
  }
  assert.equal(medWatch(39.4, 2.6, 'valencia').mrcc, 'MRCC PALMA', 'the Balearics are MRCC Palma\'s');
  // Off Marseille La Maddalena's NAVTEX serves, but the watch is CROSS La Garde's; off Malta, Malta's.
  const m = createSession(await loadMed({ fetchImpl, voyage: 'free-marseille' }), { seed: 7, navtex: 'warning', dsc: 'receive', density: 'light' });
  assert.deepEqual([m.navtex.home.name, m.navtex.mrcc, m.dsc.cs.name], ['La Maddalena', 'MRCC LA GARDE', 'CROSS LA GARDE']);
  const t = createSession(await loadMed({ fetchImpl, voyage: 'free-malta' }), { seed: 7, navtex: 'warning', dsc: 'receive', density: 'light' });
  assert.deepEqual([t.navtex.home.name, t.navtex.mrcc, t.dsc.cs.name], ['Malta', 'RCC MALTA', 'MALTA RADIO']);
});

test('loadArea opens the Mediterranean as each session\'s own area', async () => {
  const a = await loadArea('med', { fetchImpl, voyage: 'free-marseille' });
  const b = await loadArea('med', { fetchImpl, voyage: 'free-portsaid' });
  assert.notEqual(a, b);
  assert.equal(a.basin, b.basin);
  assert.ok(a.chart.kind === 'real' && /not for navigation/i.test(a.chart.notice));
  assert.ok(a.scenario.rebases && a.scenario.terrain && a.chart.land.length > 0 && a.chart.lights.length > 0);
});

test('no coast station hears what its VHF does not reach: off Port Said the casualty\'s alert goes unacknowledged, and naming a station on 16 reports nothing', async () => {
  const area = await loadMed({ fetchImpl, voyage: 'free-portsaid' });
  const s = createSession(area, { seed: 3, dsc: 'receive', density: 'light' });
  assert.equal(s.dsc.cs, null);
  for (let i = 0; i < 4 * 400 && !s.result; i++) s.step();
  const c = s.dsc.casualty;
  assert.ok(c.alerts > 0);
  assert.equal(c.csAckAt, null);
  assert.ok(!s.dsc.rx.some((m) => m.kind === 'ack'), 'no acknowledgement');
  s.dsc.setChannel(16);
  s.dsc.transmit('CYPRUS RADIO CYPRUS RADIO, THIS IS MY SHIP. FISHING VESSEL IN DISTRESS. OVER.');
  assert.equal(c.informedAt, null);
});

test('the services follow her: moved to Malta the DSC watch and the NAVTEX receiver are Malta\'s, and what came before keeps its sender', async () => {
  const area = await loadMed({ fetchImpl, voyage: 'free-gibraltar' });
  const s = createSession(area, { seed: 7, navtex: 'warning', dsc: 'receive', density: 'light' });
  for (let i = 0; i < 4 * 40; i++) s.step();
  const before = s.navtex.messages.length, sign = s.navtex.frame(s.navtex.messages[0]).split('\n')[2];
  assert.equal(s.navtex.home.name, 'Tarifa');
  assert.equal(s.dsc.cs.name, 'TARIFA RADIO');
  // Carried to the Malta Channel (the frame follows her there).
  const p = s.projection, m = metresPerDegree(p.lat0);
  s.own.e = (14.65 - p.lon0) * m.lon; s.own.n = (36.0 - p.lat0) * m.lat;
  for (let i = 0; i < 4 * 35; i++) s.step();
  assert.deepEqual([s.navtex.home.name, s.navtex.mrcc, s.navtex.waters], ['Malta', 'RCC MALTA', 'MALTA CHANNEL']);
  assert.ok(s.navtex.stations.every((x) => x.id !== 'G'), 'Tarifa out of range');
  assert.deepEqual([s.dsc.cs.name, s.dsc.mrcc], ['MALTA RADIO', 'RCC MALTA']);
  // Her drill's messages are still Tarifa's, signed as Tarifa signs.
  assert.ok(s.navtex.messages.length >= before);
  for (const x of s.navtex.messages) assert.equal(s.navtex.frame(x).split('\n')[2], sign);
  assert.equal(sign, 'TARIFA NAVTEX STATION');
});

test('a NAVTEX message is signed by the station that sent it, not by its letter: Cabo de la Nao is X, as the strait\'s is', () => {
  const n = createNavtex({ seed: 2, mode: 'warning', at: { lat: 39.0, lon: 0.6 }, areaId: 'med', hazard: { e: 0, n: 3000 } });
  assert.equal(n.home.name, 'Cabo de la Nao');
  assert.ok(n.messages.length > 0);
  for (const m of n.messages) assert.equal(n.frame(m).split('\n')[2], 'CABO DE LA NAO RADIO');
  const a = createNavtex({ seed: 2, mode: 'warning', at: { lat: 37.2, lon: 3.0 }, areaId: 'med', hazard: { e: 0, n: 3000 } });
  assert.deepEqual([a.home.id, a.home.name, a.mrcc], ['B', 'Ain Taya', 'CNOSS ALGER']);
});
