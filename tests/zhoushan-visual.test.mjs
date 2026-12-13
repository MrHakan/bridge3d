// Unit tests for Zhoushan visual pass: terrain/atmosphere palette, pair-trawl geometry,
// instanced gear pools, and fishing fleet near/far LOD & low-poly hull geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { terrainStyle, areaAtmosphere } from '../js/terrain3d.js';
import { pairTrawlGeometry, GEAR_POOLS } from '../js/gear3d.js';
import {
  FLEET_LOD, FLEET_HULL_PALETTE, selectFleetLod, fleetHullColorHex, buildFleetHullGeometry
} from '../js/fishing3d.js';

const NM = 1852;

test('zhoushan terrainStyle and areaAtmosphere match East China Sea palette without altering other areas', () => {
  const style = terrainStyle('zhoushan');
  assert.equal(style.id, 'zhoushan');
  for (const k of ['low', 'high', 'dry', 'rock']) {
    assert.equal(style[k].length, 3);
    assert.ok(style[k].every((c) => c >= 0 && c <= 1), `${k} channels in sRGB 0..1`);
  }
  assert.ok(style.rock[0] <= 0.78, 'zhoushan rock does not trigger Dover chalk branch');

  const atmo = areaAtmosphere('zhoushan');
  assert.ok(atmo, 'zhoushan defines a sea/haze atmosphere override');
  assert.equal(atmo.deep, 0x3a4c45);
  assert.equal(atmo.shallow, 0x6b6a4e);
  assert.equal(atmo.fog, 0xc7c8bf);

  for (const id of ['istanbul', 'canakkale', 'fictional', 'dover', 'gibraltar', 'singapore', 'imazu']) {
    assert.equal(areaAtmosphere(id), null, `${id} keeps default marine palette`);
  }
});

test('pairTrawlGeometry places shared cod-end astern of pair midpoint and handles heading wrap', () => {
  const out = {};
  // Pair heading due north, 200 m abeam, 450 m trawl.
  const a = { e: -100, n: 1000, heading: 0, spec: { L: 34 }, gear: { kind: 'trawl', length: 450 } };
  const b = { e: 100, n: 1000, heading: 0, spec: { L: 34 }, gear: { kind: 'trawl', length: 450 } };
  const res = pairTrawlGeometry(a, b, out);
  assert.equal(res, out, 'reuses output object without allocating');
  assert.ok(Math.abs(res.midE - 0) < 1e-6);
  assert.ok(Math.abs(res.midN - 1000) < 1e-6);
  assert.ok(Math.abs(res.sep - 200) < 1e-6);
  assert.ok(Math.abs(res.codE - 0) < 1e-6);
  assert.ok(Math.abs(res.codN - 550) < 1e-6, `expected codN=550, got ${res.codN}`);
  assert.ok(res.sternAN < a.n && res.sternBN < b.n, 'sterns lie astern of vessel centres');

  // Heading wrap across 0/360: 358° and 2° average to due north (0°), NOT south (180°).
  pairTrawlGeometry(
    { e: -100, n: 500, heading: 358, L: 30, length: 420 },
    { e: 100, n: 500, heading: 2, L: 30, length: 480 },
    out
  );
  assert.ok(Math.abs(out.codE) < 1e-6, `expected codE≈0 across wrap, got ${out.codE}`);
  assert.ok(Math.abs(out.codN - (500 - 450)) < 1e-6, `expected codN=50 across wrap, got ${out.codN}`);

  // Heading due east (90°): cod-end lies west of midpoint by netLength.
  pairTrawlGeometry(
    { e: 2000, n: 100, heading: 90, L: 36, length: 460 },
    { e: 2000, n: -100, heading: 90, L: 36, length: 460 },
    out
  );
  assert.ok(Math.abs(out.codE - (2000 - 460)) < 1e-6);
  assert.ok(Math.abs(out.codN - 0) < 1e-6);
});

test('GEAR_POOLS meet fleet capacity budgets for Full and Lite FX', () => {
  assert.ok(GEAR_POOLS.full.trawls >= 24);
  assert.ok(GEAR_POOLS.full.dans >= 32);
  assert.ok(GEAR_POOLS.full.rangeM <= 2 * NM);
  assert.ok(GEAR_POOLS.full.floats >= 1200);
  assert.ok(GEAR_POOLS.full.wires >= 400);

  assert.ok(GEAR_POOLS.lite.trawls >= 24);
  assert.ok(GEAR_POOLS.lite.dans >= 32);
  assert.ok(GEAR_POOLS.lite.rangeM <= GEAR_POOLS.full.rangeM);
  assert.ok(GEAR_POOLS.lite.floats <= GEAR_POOLS.full.floats);
  assert.ok(GEAR_POOLS.lite.wires <= GEAR_POOLS.full.wires);
});

test('selectFleetLod switches at 1.5 NM (Full) and 1.0 NM (Lite) with hysteresis', () => {
  // Full FX: cutoff 1.5 NM (2778 m)
  assert.equal(selectFleetLod(2500, { lite: false, wasFar: false }), false);
  assert.equal(selectFleetLod(FLEET_LOD.fullM, { lite: false, wasFar: false }), false);
  assert.equal(selectFleetLod(FLEET_LOD.fullM + 10, { lite: false, wasFar: false }), true);
  // Hysteresis keeps a far vessel far inside [cutoff - hysteresis, cutoff]
  assert.equal(selectFleetLod(FLEET_LOD.fullM - 40, { lite: false, wasFar: true }), true);
  assert.equal(selectFleetLod(FLEET_LOD.fullM - FLEET_LOD.hysteresisM - 1, { lite: false, wasFar: true }), false);

  // Lite FX: cutoff 1.0 NM (1852 m)
  assert.equal(selectFleetLod(1600, { lite: true, wasFar: false }), false);
  assert.equal(selectFleetLod(FLEET_LOD.liteM + 10, { lite: true, wasFar: false }), true);
  assert.equal(selectFleetLod(FLEET_LOD.liteM - 40, { lite: true, wasFar: true }), true);
  assert.equal(selectFleetLod(FLEET_LOD.liteM - FLEET_LOD.hysteresisM - 1, { lite: true, wasFar: true }), false);
});

test('fleetHullColorHex deterministically picks from the 5-colour palette', () => {
  assert.equal(FLEET_HULL_PALETTE.length, 5);
  const seen = new Set();
  for (let seed = 0; seed < 25; seed++) {
    const hex = fleetHullColorHex({ id: seed, spec: { seed } });
    assert.ok(FLEET_HULL_PALETTE.includes(hex));
    assert.equal(hex, fleetHullColorHex({ id: seed, spec: { seed } }));
    seen.add(hex);
  }
  assert.equal(seen.size, 5, 'all 5 hull colours used');
});

test('buildFleetHullGeometry stays within 150-250 triangles and matches reference trawler proportions', () => {
  const geo = buildFleetHullGeometry(THREE);
  try {
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    const tris = pos.count / 3;
    assert.ok(tris >= 150 && tris <= 250, `expected 150..250 tris, got ${tris}`);

    geo.computeBoundingBox();
    const size = new THREE.Vector3();
    geo.boundingBox.getSize(size);
    assert.ok(Math.abs(size.z - 30) < 0.5, `reference length ≈ 30 m, got ${size.z}`);
    assert.ok(Math.abs(size.x - 7.8) < 0.5, `reference beam ≈ 7.8 m, got ${size.x}`);

    let hasHullTint = false, hasUntinted = false;
    for (let i = 0; i < uv.count; i++) {
      if (uv.getX(i) > 0.5) hasHullTint = true;
      else hasUntinted = true;
    }
    assert.ok(hasHullTint && hasUntinted, 'geometry separates hull tint (uv.x=1) from superstructure (uv.x=0)');
  } finally {
    geo.dispose();
  }
});
