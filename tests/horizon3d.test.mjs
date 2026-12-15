import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { join } from 'node:path';
import { MED_BOX, unpackGrid } from '../js/areas/med.js';
import { createProjection, metresPerDegree } from '../js/chart/geo.js';
import * as THREE from '../vendor/three/three.module.min.js';
import {
  EARTH_RADIUS_M, REFRACTION_K, HORIZON_BUDGET, HORIZON_INNER_START,
  curvatureDrop, horizonClearanceHeight, horizonVisibilityFactor, horizonVisRange,
  buildHorizonGeometryData, createHorizon3d
} from '../js/horizon3d.js';
import { MED_REGIONS, medRegionWeights, medAtmosphereAt, areaAtmosphere } from '../js/terrain3d.js';

const ROOT = new URL('..', import.meta.url).pathname;
const { lat0: LAT0, lon0: LON0, rows: TR, cols: TC, cells: C, overview: OV } = MED_BOX;
const OW = TC * OV;
const OH = TR * OV;

function loadRealOverview() {
  const raw = inflateRawSync(readFileSync(join(ROOT, 'data/med/overview.bin')));
  return unpackGrid(raw, OW, OH);
}

function loadRealTile(r, c) {
  const raw = inflateRawSync(readFileSync(join(ROOT, `data/med/t/${r}-${c}.bin`)));
  return { r, c, h: unpackGrid(raw, C + 1, C + 1) };
}

function makeMedArea(lat0, lon0, overview, tiles = new Map()) {
  const projection = createProjection(lat0, lon0);
  return {
    id: 'med',
    projection,
    chart: { origin: { lat: lat0, lon: lon0 } },
    basin: {
      manifest: { box: MED_BOX },
      overview,
      tiles
    }
  };
}

const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const colorDist = (a, b) => {
  const [r0, g0, b0] = rgb(a), [r1, g1, b1] = rgb(b);
  return Math.hypot(r0 - r1, g0 - g1, b0 - b1);
};

test('curvatureDrop follows d^2 / (2 * 7/6 * R) with standard refraction', () => {
  const denom = 2 * REFRACTION_K * EARTH_RADIUS_M;
  assert.equal(curvatureDrop(0), 0);
  assert.equal(curvatureDrop(-1000), 0);
  for (const d of [40000, 80000, 100000, 120000, 150000]) {
    const expected = (d * d) / denom;
    assert.ok(Math.abs(curvatureDrop(d) - expected) < 1e-6, `drop(${d}): ${curvatureDrop(d)} vs ${expected}`);
  }
  assert.ok(curvatureDrop(40000) > 100 && curvatureDrop(40000) < 115);
  assert.ok(curvatureDrop(120000) > 950 && curvatureDrop(120000) < 990);
});

test('known far peak (Etna seen from 37.0°N 14.5°E) is in the built geometry with curvature drop applied', () => {
  const overview = loadRealOverview();
  const tiles = new Map();
  // Etna sits in degree square (r=7, c=21) -> 37..38°N, 14.5..15.5°E.
  tiles.set(7 * TC + 21, loadRealTile(7, 21));
  const area = makeMedArea(37.0, 14.5, overview, tiles);
  const geo = buildHorizonGeometryData(area, { lite: false });

  assert.ok(geo && geo.triangleCount > 0, 'built geometry has triangles');
  assert.equal(geo.calls, 1);

  // Locate Etna (~37.754°N, 14.996°E) in frame coordinates.
  const m = metresPerDegree(37.0);
  const etnaE = (14.996 - 14.5) * m.lon;
  const etnaN = (37.754 - 37.0) * m.lat;
  const etnaDist = Math.hypot(etnaE, etnaN);
  assert.ok(etnaDist > 85000 && etnaDist < 105000, `Etna distance ~95 km, got ${Math.round(etnaDist)}`);

  // Find highest vertex within 6 km of Etna's summit.
  let bestElev = -Infinity;
  let bestPosY = -Infinity;
  let bestDist = Infinity;
  for (let v = 0; v < geo.vertexCount; v++) {
    const e = -geo.positions[v * 3];
    const y = geo.positions[v * 3 + 1];
    const n = geo.positions[v * 3 + 2];
    const off = Math.hypot(e - etnaE, n - etnaN);
    if (off < 6000 && geo.elevations[v] > bestElev) {
      bestElev = geo.elevations[v];
      bestPosY = y;
      bestDist = Math.hypot(e, n);
    }
  }
  assert.ok(bestElev > 2800, `expected Etna summit (>2800 m) near 37.754°N 14.996°E, got ${bestElev}`);
  const expectedY = bestElev - curvatureDrop(bestDist);
  assert.ok(Math.abs(bestPosY - expectedY) < 0.5, `Etna vertex y=${bestPosY.toFixed(1)} matches rawH - drop (${expectedY.toFixed(1)})`);
  assert.ok(bestPosY > 2000, `Etna stays well above horizon after curvature drop (${bestPosY.toFixed(1)} m)`);

  // Also works with overview alone (no 15" tiles loaded): Sicily's high coastal flanks still appear.
  const ovOnly = buildHorizonGeometryData(makeMedArea(37.0, 14.5, overview), { lite: false });
  assert.ok(ovOnly && ovOnly.triangleCount > 0, 'overview-only build still produces far coasts');
});

test('a low coast at 120 km is culled behind the curved horizon, while a high peak at 120 km is kept', () => {
  const oLat = 35.0, oLon = 18.0;
  const m = metresPerDegree(oLat);

  // Synthetic basin: deep sea everywhere except a 20 km wide coast strip at 120 km north.
  const buildWithCoast = (coastHeightM) => {
    const ov = new Int16Array(OW * OH).fill(-1000);
    const targetLat = oLat + 120000 / m.lat;
    const j0 = Math.floor((targetLat - 0.08 - LAT0) * OV);
    const j1 = Math.ceil((targetLat + 0.08 - LAT0) * OV);
    const i0 = Math.floor((oLon - 0.15 - LON0) * OV);
    const i1 = Math.ceil((oLon + 0.15 - LON0) * OV);
    for (let J = j0; J <= j1; J++) {
      for (let I = i0; I <= i1; I++) ov[J * OW + I] = coastHeightM;
    }
    return buildHorizonGeometryData(makeMedArea(oLat, oLon, ov), { lite: false });
  };

  const lowCoast = buildWithCoast(40);
  assert.equal(lowCoast.triangleCount, 0, '40 m low coast at 120 km is below horizon and omitted');
  assert.equal(lowCoast.calls, 0);

  const highPeak = buildWithCoast(2400);
  assert.ok(highPeak.triangleCount > 0, '2400 m peak at 120 km clears horizon and is built');
  let maxY = -Infinity, maxElev = -Infinity;
  for (let v = 0; v < highPeak.vertexCount; v++) {
    if (highPeak.elevations[v] > maxElev) maxElev = highPeak.elevations[v];
    if (highPeak.positions[v * 3 + 1] > maxY) maxY = highPeak.positions[v * 3 + 1];
  }
  assert.ok(maxElev >= 2300, `peak elevation preserved: ${maxElev}`);
  const expectedDrop = curvatureDrop(120000);
  assert.ok(Math.abs((maxElev - maxY) - expectedDrop) < 160, `curvature drop at 120 km (~${expectedDrop.toFixed(0)} m) applied`);
});

test('horizon builder obeys draw-call and triangle budgets at Full and Lite FX (including worst-case mountains)', () => {
  const overview = loadRealOverview();
  const realSpots = [
    [37.0, 15.6],   // Off Sicily / Etna
    [34.65, 24.1],  // Off Crete / Lefka Ori
    [37.2, 24.8],   // Central Aegean
    [36.25, -3.4]   // Alboran / Sierra Nevada
  ];
  for (const [lat, lon] of realSpots) {
    const area = makeMedArea(lat, lon, overview);
    const full = buildHorizonGeometryData(area, { lite: false });
    const lite = buildHorizonGeometryData(area, { lite: true });
    assert.ok(full.calls <= HORIZON_BUDGET.full.maxCalls, `full calls (${full.calls}) <= ${HORIZON_BUDGET.full.maxCalls}`);
    assert.ok(full.triangleCount <= HORIZON_BUDGET.full.maxTriangles, `full tris (${full.triangleCount}) <= ${HORIZON_BUDGET.full.maxTriangles}`);
    assert.ok(lite.calls <= HORIZON_BUDGET.lite.maxCalls, `lite calls (${lite.calls}) <= ${HORIZON_BUDGET.lite.maxCalls}`);
    assert.ok(lite.triangleCount <= HORIZON_BUDGET.lite.maxTriangles, `lite tris (${lite.triangleCount}) <= ${HORIZON_BUDGET.lite.maxTriangles}`);
    assert.ok(lite.triangleCount < full.triangleCount, `lite (${lite.triangleCount}) < full (${full.triangleCount}) at ${lat},${lon}`);
  }

  // Worst-case synthetic: 3000 m mountain plateau everywhere.
  const allHigh = new Int16Array(OW * OH).fill(3000);
  const denseArea = makeMedArea(37.0, 15.0, allHigh);
  const fullMax = buildHorizonGeometryData(denseArea, { lite: false });
  const liteMax = buildHorizonGeometryData(denseArea, { lite: true });
  assert.ok(fullMax.triangleCount <= HORIZON_BUDGET.full.maxTriangles, `worst-case full tris ${fullMax.triangleCount} <= 40000`);
  assert.ok(liteMax.triangleCount <= HORIZON_BUDGET.lite.maxTriangles, `worst-case lite tris ${liteMax.triangleCount} <= 12000`);
});

test('non-Mediterranean areas build nothing', () => {
  const overview = loadRealOverview();
  for (const id of ['istanbul', 'canakkale', 'gibraltar', 'dover', 'singapore', 'zhoushan', 'imazu', 'ocean']) {
    const fake = { id, projection: createProjection(41, 29), basin: { manifest: { box: MED_BOX }, overview } };
    assert.equal(buildHorizonGeometryData(fake, { lite: false }), null, `${id} builds nothing`);
    assert.equal(buildHorizonGeometryData(fake, { lite: true }), null, `${id} lite builds nothing`);
  }
  assert.equal(buildHorizonGeometryData(null), null);
});

test('far-coast visibility vanishes in fog, haze and rain and grades smoothly in a closing fog bank', () => {
  assert.equal(horizonVisibilityFactor(14000, 0), 1);
  assert.equal(horizonVisibilityFactor(750, 1), 0);
  assert.equal(horizonVisibilityFactor(4800, 0.6), 0);
  assert.equal(horizonVisibilityFactor(6500, 0.35), 0);
  assert.equal(horizonVisibilityFactor(2000, 0.8), 0);
  // Closing fog bank: fogFar drops 14000 -> 750, haze rises 0 -> 1.
  let prev = 1;
  for (let k = 1; k <= 10; k++) {
    const p = k / 10;
    const fogFar = Math.exp(Math.log(14000) + (Math.log(750) - Math.log(14000)) * p);
    const v = horizonVisibilityFactor(fogFar, p);
    assert.ok(v <= prev + 1e-9, `visibility monotonically drops at step ${k}`);
    prev = v;
  }
  assert.equal(prev, 0);
  assert.ok(horizonVisRange(MED_REGIONS.aegean.dayHaze) > horizonVisRange(MED_REGIONS.levant.dayHaze));
});

test('Mediterranean sub-basin atmospheres differ from neighbours and blend continuously', () => {
  const samples = {
    west: medAtmosphereAt(36.25, -3.4),      // Alboran
    central: medAtmosphereAt(37.0, 15.6),    // Ionian / Sicily
    aegean: medAtmosphereAt(37.2, 24.8),     // Cyclades / Aegean
    levant: medAtmosphereAt(31.8, 32.35)     // Port Said / Levant
  };

  // Every region differs visibly from every other region.
  const keys = Object.keys(samples);
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const a = samples[keys[i]], b = samples[keys[j]];
      const diff = colorDist(a.deep, b.deep) + colorDist(a.shallow, b.shallow)
        + colorDist(a.fog, b.fog) + colorDist(a.horizon, b.horizon) + colorDist(a.zenith, b.zenith);
      assert.ok(diff > 30, `${keys[i]} vs ${keys[j]} differ clearly (diff=${diff.toFixed(1)})`);
    }
  }

  // Character checks: Aegean is crispest (lowest haze, richest blue zenith); Levant is haziest with greener Nile shallows.
  assert.ok(samples.aegean.dayHaze < samples.central.dayHaze);
  assert.ok(samples.central.dayHaze < samples.west.dayHaze);
  assert.ok(samples.west.dayHaze < samples.levant.dayHaze);
  const [lr, lg, lb] = rgb(samples.levant.shallow);
  const [ar, ag, ab] = rgb(samples.aegean.shallow);
  assert.ok(lg - lb > ag - ab, 'Levant/Nile shallows are greener relative to blue than Aegean shallows');
  assert.ok(rgb(samples.levant.fog)[0] > rgb(samples.aegean.fog)[0], 'Levant horizon haze is warmer/paler than Aegean');

  // Continuous blending along neighbour transects (~100+ NM transitions, no jumps).
  const transects = [
    [[37.0, 6.0], [37.0, 14.0]],     // West -> Central
    [[37.0, 18.0], [37.0, 25.0]],    // Central -> Aegean
    [[34.0, 21.0], [32.0, 32.0]],    // Central -> Levant
    [[38.0, 25.5], [33.5, 31.0]]     // Aegean -> Levant
  ];
  const wOut = { west: 0, central: 0, aegean: 0, levant: 0 };
  const aOut = { deep: 0, shallow: 0, fog: 0, horizon: 0, zenith: 0, dayHaze: 0 };
  for (const [[la0, lo0], [la1, lo1]] of transects) {
    let prev = null;
    const steps = 60;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const lat = la0 + (la1 - la0) * t;
      const lon = lo0 + (lo1 - lo0) * t;
      const w = medRegionWeights(lat, lon, wOut);
      const sum = w.west + w.central + w.aegean + w.levant;
      assert.ok(Math.abs(sum - 1) < 1e-9, `weights sum to 1 at (${lat},${lon}): ${sum}`);
      const cur = medAtmosphereAt(lat, lon, aOut);
      assert.equal(cur, aOut, 'reuses out object with zero allocation');
      if (prev) {
        for (const ch of ['deep', 'shallow', 'fog', 'horizon', 'zenith']) {
          assert.ok(colorDist(prev[ch], cur[ch]) < 12, `smooth ${ch} step along transect (${prev[ch].toString(16)} -> ${cur[ch].toString(16)})`);
        }
        assert.ok(Math.abs(prev.dayHaze - cur.dayHaze) < 0.015, 'smooth dayHaze step');
      }
      prev = { ...cur };
    }
  }

  // Backward compatibility: areaAtmosphere('med') without coords returns west preset; other areas untouched.
  assert.deepEqual(areaAtmosphere('med'), MED_REGIONS.west);
  assert.ok(areaAtmosphere('zhoushan'));
  for (const id of ['istanbul', 'canakkale', 'dover', 'gibraltar', 'singapore', 'imazu']) {
    assert.equal(areaAtmosphere(id), null);
    assert.equal(areaAtmosphere(id, 37, 25), null);
  }
});

test('the far-coast mesh: built into the scene, its old geometry freed on a rebuild, hidden in fog, all freed on dispose', () => {
  const overview = loadRealOverview();
  const root = new THREE.Group();
  const horizon = createHorizon3d(THREE, root, { lite: false });
  const area = makeMedArea(37.0, 15.6, overview);
  horizon.rebuild(area, 100, -200);
  const first = horizon.mesh;
  assert.ok(first && first.parent === root && horizon.builtTriangles > 0, 'Etna\'s coasts built');
  assert.deepEqual([first.position.x, first.position.z], [100, -200]);
  let freed = 0;
  first.geometry.addEventListener('dispose', () => freed++);
  horizon.rebuild(area, 0, 0);
  assert.equal(freed, 1, 'the old geometry freed');
  assert.equal(first.parent, null);
  assert.equal(root.children.length, 1);
  const eye = new THREE.Vector3(0, 30, 0);
  horizon.update(eye, 1, 14000, 0, 0.07);
  assert.ok(horizon.visible && horizon.calls === 1 && horizon.triangles === horizon.builtTriangles, 'clear: drawn');
  horizon.update(eye, 1, 400, 0, 0.07);
  assert.ok(!horizon.visible && horizon.calls === 0 && horizon.triangles === 0, 'fog: hidden, no draw call');
  let materialFreed = 0;
  const second = horizon.mesh;
  second.geometry.addEventListener('dispose', () => freed++);
  second.material.addEventListener('dispose', () => materialFreed++);
  horizon.dispose();
  assert.equal(freed, 2);
  assert.equal(materialFreed, 1);
  assert.equal(root.children.length, 0);
  assert.equal(horizon.mesh, null);
});

test('far coasts at the basin\'s edges (Gibraltar, Port Said, Çanakkale): in budget, sound normals and indices, nothing inside the terrain box', () => {
  const overview = loadRealOverview();
  for (const [name, lat, lon] of [['Gibraltar', 36.0, -5.25], ['Port Said', 31.8, 32.35], ['Çanakkale', 39.75, 25.8]]) {
    for (const lite of [false, true]) {
      const data = buildHorizonGeometryData(makeMedArea(lat, lon, overview), { lite });
      assert.ok(data, `${name}: a Med area builds`);
      const budget = lite ? HORIZON_BUDGET.lite : HORIZON_BUDGET.full;
      assert.ok(data.calls <= budget.maxCalls && data.triangleCount <= budget.maxTriangles, `${name} ${lite ? 'lite' : 'full'}: ${data.triangleCount} tris`);
      const n = data.positions.length / 3;
      assert.equal(data.normals.length, data.positions.length);
      assert.equal(data.indices.length, data.triangleCount * 3);
      for (let i = 0; i < n; i++) {
        const len = Math.hypot(data.normals[i * 3], data.normals[i * 3 + 1], data.normals[i * 3 + 2]);
        assert.ok(Math.abs(len - 1) < 1e-3, `${name}: a unit normal (${len})`);
      }
      for (let t = 0; t < data.indices.length; t += 3) {
        let far = 0;
        for (let k = 0; k < 3; k++) {
          const v = data.indices[t + k];
          assert.ok(v >= 0 && v < n, `${name}: index ${v} of ${n}`);
          far = Math.max(far, Math.abs(data.positions[v * 3]), Math.abs(data.positions[v * 3 + 2]));
        }
        assert.ok(far >= HORIZON_INNER_START, `${name}: a triangle wholly inside ${HORIZON_INNER_START} m (${far})`);
      }
    }
  }
});
