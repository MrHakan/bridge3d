// Unit tests for Zhoushan visual pass: terrain/atmosphere palette, pair-trawl geometry,
// instanced gear pools, and fishing fleet near/far LOD & low-poly hull geometry.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { terrainStyle, areaAtmosphere } from '../js/terrain3d.js';
import {
  pairTrawlGeometry, GEAR_POOLS, DAN_RANGE_M, DAN_FADE_END_M, STOW_RANGE_M, danLanternEligible, createGearVisual
} from '../js/gear3d.js';
import {
  FLEET_LOD, FLEET_HULL_PALETTE, STOW_HULL_PALETTE, WALL_ENVELOPE,
  selectFleetLod, fleetHullColorHex, stowHullColorHex, buildFleetHullGeometry,
  buildStowNetHullGeometry, stowNetMounts, buildStowNet, markerHasNightLight,
  wallCrossfadeWeights, wallFarFade, wallNightIntensity,
  isFarHullVisible, pointSizePxFromDepth, createFishingFleetVisual
} from '../js/fishing3d.js';
import { createShipMaterials } from '../js/colreg/ship-models.js';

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

  // Primitive arguments (zero per-frame allocations) match object form identically
  assert.equal(selectFleetLod(FLEET_LOD.fullM + 10, false, false), true);
  assert.equal(selectFleetLod(FLEET_LOD.fullM - 40, false, true), true);
  assert.equal(selectFleetLod(FLEET_LOD.liteM + 10, true, false), true);
  assert.equal(selectFleetLod(FLEET_LOD.liteM - FLEET_LOD.hysteresisM - 1, true, true), false);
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

/* ── Helpers for headless Three.js visual tests ────────────────────────── */

function makeFakeGlowTexture() {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

function makeFakeCamera({ x = 0, y = 18, z = 0, fov = 42, aspect = 16 / 9, lookZ = 1000 } = {}) {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 1, 32000);
  cam.position.set(x, y, z);
  cam.lookAt(x, y, z + lookZ);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

function makeFakeVisual(id, {
  e = 0, n = 0, heading = 0, L = 32, B = 8, D = 4.8, T = 2.9,
  fleet = true, status = 'trawling', gear = null, pair = null, lights = []
} = {}) {
  const holder = new THREE.Group();
  holder.position.set(-e, 0, n);
  holder.rotation.set(0, -heading * Math.PI / 180, 0, 'YXZ');
  const builtGroup = new THREE.Group();
  holder.add(builtGroup);
  const ship = {
    id, alive: true, fleet, status, e, n, heading, gear, pair,
    spec: { L, B, D, T, seed: id * 17 + 3 }
  };
  const mounted = lights.map((ld) => {
    const mat = new THREE.SpriteMaterial({
      color: ld.color ?? 0x12e06a, transparent: true, opacity: ld.opacity ?? 1
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(ld.pos[0], ld.pos[1], ld.pos[2]);
    sprite.scale.setScalar(ld.scale ?? 20);
    sprite.visible = ld.visible ?? true;
    holder.add(sprite);
    return {
      def: { id: ld.id, colour: ld.colour ?? 'green' },
      sprite,
      range: ld.range ?? (2 * NM),
      base: 1.4,
      sight: ld.sight ?? 1
    };
  });
  holder.updateMatrixWorld(true);
  return { ship, at: { e, n, heading }, holder, built: { group: builtGroup }, lights: mounted, shapes: null };
}

function wireEndpointsFromInstance(mesh, index, extend = 1.02) {
  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  mesh.getMatrixAt(index, m);
  m.decompose(pos, q, scl);
  const halfLen = (scl.y / extend) * 0.5;
  const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  return {
    start: pos.clone().addScaledVector(dir, -halfLen),
    end: pos.clone().addScaledVector(dir, halfLen)
  };
}

test('addWire warp segments meet within 1 cm for both pair and single trawls', () => {
  const parent = new THREE.Group();
  const tex = makeFakeGlowTexture();
  const gear = createGearVisual(THREE, parent, { glowTexture: tex, lite: false });
  const cam = makeFakeCamera({ x: 0, y: 18, z: 0 });
  const wireMesh = gear.group.getObjectByName('gear-wires');
  try {
    // 1. Pair trawl: two partner vessels 200 m abeam towing a 450 m shared net.
    const vA = makeFakeVisual(1, { e: -100, n: 600, heading: 0, gear: { kind: 'trawl', length: 450 }, pair: 2 });
    const vB = makeFakeVisual(2, { e: 100, n: 600, heading: 0, gear: { kind: 'trawl', length: 450 }, pair: 1 });
    const visuals = new Map([[1, vA], [2, vB]]);
    gear.update(visuals, 0, { camera: cam, chop: 0, dayMix: 1 });

    assert.equal(gear.wireCount, 4, 'pair trawl emits 2 segments per vessel');
    for (let k = 0; k < 2; k++) {
      const seg0 = wireEndpointsFromInstance(wireMesh, k * 2, 1.02);
      const seg1 = wireEndpointsFromInstance(wireMesh, k * 2 + 1, 1.02);
      const gap = seg0.end.distanceTo(seg1.start);
      assert.ok(gap < 0.01, `pair trawl vessel ${k} warp joint gap ${gap.toFixed(4)} m should be < 1 cm`);
    }

    // 2. Single trawl: two warps (port & starboard), two segments each.
    const vS = makeFakeVisual(3, { e: 0, n: 500, heading: 0, gear: { kind: 'trawl', length: 300 } });
    gear.update(new Map([[3, vS]]), 0, { camera: cam, chop: 0, dayMix: 1 });

    assert.equal(gear.wireCount, 4, 'single trawl emits 2 segments per side');
    for (let side = 0; side < 2; side++) {
      const seg0 = wireEndpointsFromInstance(wireMesh, side * 2, 1.02);
      const seg1 = wireEndpointsFromInstance(wireMesh, side * 2 + 1, 1.02);
      const gap = seg0.end.distanceTo(seg1.start);
      assert.ok(gap < 0.01, `single trawl side ${side} warp joint gap ${gap.toFixed(4)} m should be < 1 cm`);
    }
  } finally {
    gear.dispose();
    tex.dispose();
  }
});

test('dan-buoy lanterns stay eligible and fade smoothly beyond the physical gear cutoff', () => {
  assert.equal(danLanternEligible(GEAR_POOLS.lite.rangeM + 50, 1), true);
  assert.equal(danLanternEligible(GEAR_POOLS.full.rangeM + 50, 1), true);
  assert.equal(danLanternEligible(DAN_FADE_END_M - 1, 1), true);
  assert.equal(danLanternEligible(DAN_FADE_END_M + 1, 1), false);
  assert.equal(danLanternEligible(1000, 0), false);

  const tex = makeFakeGlowTexture();
  const cam = makeFakeCamera({ x: 0, y: 18, z: 0 });
  const testFade = (isLite, boundaryM) => {
    const parent = new THREE.Group();
    const gear = createGearVisual(THREE, parent, { glowTexture: tex, lite: isLite });
    try {
      // Place netter so her dan buoy sits right at `dist` north of camera (vessel is further north so dGear === dDan).
      const atDist = (danDist) => {
        const netLen = 1000;
        const v = makeFakeVisual(10, {
          e: 0, n: danDist + netLen, heading: 0, status: 'fishing',
          gear: { kind: 'nets', length: netLen, bearing: 180 }
        });
        gear.update(new Map([[10, v]]), 0, { camera: cam, chop: 0, dayMix: 0, fogFar: 14000, lite: isLite });
        return {
          floats: gear.floatCount,
          dans: gear.danCount,
          glows: gear.danGlowCount,
          opacity: gear.sprites[0]?.material.opacity ?? 0
        };
      };

      const inside = atDist(boundaryM - 1);
      const outside = atDist(boundaryM + 1);
      const pastFade = atDist(DAN_FADE_END_M + 10);

      assert.ok(inside.floats > 0 && inside.dans === 1, 'physical gear drawn inside cutoff');
      assert.equal(outside.floats, 0, 'floats culled past physical gear cutoff');
      assert.equal(outside.dans, 0, 'physical dan body culled past physical gear cutoff');
      assert.equal(outside.glows, 1, 'lantern glow stays active past physical gear cutoff');
      assert.ok(
        Math.abs(inside.opacity - outside.opacity) < 0.02,
        `lantern opacity continuous across cutoff (${inside.opacity.toFixed(3)} -> ${outside.opacity.toFixed(3)})`
      );
      assert.equal(pastFade.glows, 0, 'lantern fades out completely past DAN_FADE_END_M');
    } finally {
      gear.dispose();
    }
  };

  try {
    testFade(true, GEAR_POOLS.lite.rangeM);
    testFade(false, GEAR_POOLS.full.rangeM);
  } finally {
    tex.dispose();
  }
});

test('horizon wall crossfade weights sum to 1, never duplicate Rule 26 lights, respect occlusion & daylight, and fade before retirement', () => {
  // Complementary crossfade weights sum to 1 at every distance.
  for (const d of [0, 2000, 3889, 4400, 4800, 5200, 5926, 8000, 11000]) {
    const w = wallCrossfadeWeights(d, 2 * NM);
    assert.ok(Math.abs(w.real + w.wall - 1) < 1e-12, `weights at ${d} m must sum to 1`);
    assert.ok(w.real >= 0 && w.real <= 1 && w.wall >= 0 && w.wall <= 1);
  }
  assert.equal(wallCrossfadeWeights(3000, 2 * NM).wall, 0);
  assert.equal(wallCrossfadeWeights(6000, 2 * NM).real, 0);

  // Far envelope fades out completely before 11 km traffic retirement.
  assert.equal(wallFarFade(6000), 1);
  assert.equal(wallFarFade(WALL_ENVELOPE.fadeStartM), 1);
  assert.ok(wallFarFade(9600) > 0 && wallFarFade(9600) < 1);
  assert.equal(wallFarFade(WALL_ENVELOPE.farM), 0);
  assert.equal(wallFarFade(11000), 0);

  // Wall darkness intensity stays 0 in daytime regardless of restricted visibility.
  assert.equal(wallNightIntensity(0), 1);
  assert.equal(wallNightIntensity(1), 0);

  const parent = new THREE.Group();
  const tex = makeFakeGlowTexture();
  const fleet = createFishingFleetVisual(THREE, parent, { glowTexture: tex, lite: false });
  const cam = makeFakeCamera({ x: 0, y: 18, z: 0, fov: 42, aspect: 16 / 9 });
  const wallPoints = fleet.group.getObjectByName('fishing-wall-lights');
  try {
    // 1. Hand-off at 4800 m: 2-light trawler must never draw sprites + wall points twice.
    const make4800 = (sight = 1) => {
      const w = wallCrossfadeWeights(4800, 2 * NM);
      return makeFakeVisual(20, {
        e: 0, n: 4800, heading: 0, L: 30,
        lights: [
          { id: 'allround-green', colour: 'green', color: 0x12e06a, pos: [0, 11.78, 4.2], opacity: w.real, scale: 45, sight },
          { id: 'allround-white', colour: 'white', color: 0xfff4e2, pos: [0, 9.78, 4.2], opacity: w.real, scale: 45, sight }
        ]
      });
    };

    // Lite FX at 4800 m: 0 sprites + 2 points at exact real mast heights.
    const vLite = make4800(1);
    fleet.update(new Map([[20, vLite]]), { camera: cam, lite: true, dayMix: 0, restricted: false, fogFar: 14000, viewHeight: 768 });
    assert.equal(vLite.lights.filter((l) => l.sprite.visible).length, 0, 'Lite hides sprites during hand-off');
    assert.equal(fleet.lightPoints, 2, 'Lite emits exactly 2 points for 2 Rule 26 lights (no duplication)');
    const posArr = wallPoints.geometry.getAttribute('position').array;
    assert.ok(Math.abs(posArr[1] - 11.78) < 1e-3 && Math.abs(posArr[4] - 9.78) < 1e-3, 'wall points sit at real mast heights');
    assert.equal(fleet.sprites.length, 2, 'Lite retains reflection proxies for handed-off lights');

    // Full FX at 4800 m: 0 sprites + 2 mast points + 1 deck glow (3 points total, never 2 sprites + 3 points).
    const vFull = make4800(1);
    fleet.update(new Map([[20, vFull]]), { camera: cam, lite: false, dayMix: 0, restricted: false, fogFar: 14000, viewHeight: 768 });
    assert.equal(vFull.lights.filter((l) => l.sprite.visible).length, 0, 'Full hands off Rule 26 pair cleanly');
    assert.equal(fleet.lightPoints, 3, 'Full emits 2 mast points + 1 deck glow (no duplicate sprites)');

    // Occlusion (#3): hidden vessel (sight = 0) emits 0 wall points and 0 deck glow.
    const vBlocked = make4800(0);
    fleet.update(new Map([[20, vBlocked]]), { camera: cam, lite: false, dayMix: 0, restricted: false, fogFar: 14000, viewHeight: 768 });
    assert.equal(fleet.lightPoints, 0, 'occluded vessel emits zero wall points and zero deck glow');

    // Daytime restricted visibility (#6): wall & deck glow must stay off in daytime fog.
    const vFogDay = make4800(1);
    fleet.update(new Map([[20, vFogDay]]), { camera: cam, lite: false, dayMix: 1, restricted: true, fogFar: 3000, viewHeight: 768 });
    assert.equal(fleet.lightPoints, 0, 'no wall of lights or deck glow during daytime restricted visibility');
    assert.equal(vFogDay.lights.filter((l) => l.sprite.visible).length, 2, 'real nav sprites stay on in daytime fog');

    // Retirement envelope (#7): vessel at 10.9 km / 11 km produces 0 wall points.
    const vFar = makeFakeVisual(21, {
      e: 0, n: 10900, heading: 0, L: 30,
      lights: [
        { id: 'allround-green', colour: 'green', color: 0x12e06a, pos: [0, 11.78, 4.2], opacity: 0, visible: false, sight: 1 },
        { id: 'allround-white', colour: 'white', color: 0xfff4e2, pos: [0, 9.78, 4.2], opacity: 0, visible: false, sight: 1 }
      ]
    });
    fleet.update(new Map([[21, vFar]]), { camera: cam, lite: false, dayMix: 0, restricted: false, fogFar: 14000, viewHeight: 768 });
    assert.equal(fleet.lightPoints, 0, 'wall faded to zero before 11 km traffic retirement');

    // Shader colour pipeline (#11): toneMapped enabled with tonemapping and colorspace chunks.
    assert.equal(wallPoints.material.toneMapped, true);
    assert.ok(wallPoints.material.fragmentShader.includes('#include <tonemapping_fragment>'));
    assert.ok(wallPoints.material.fragmentShader.includes('#include <colorspace_fragment>'));
  } finally {
    fleet.dispose();
    tex.dispose();
  }
});

test('far hull fog cutoff and Lite point size use camera-space depth near screen edges', () => {
  // 75° FOV, 16:9 aspect, fogFar = 4800 m, vessel 5600 m away at 50° relative bearing.
  const bearingRad = 50 * Math.PI / 180;
  const dist = 5600;
  const viewDepth = dist * Math.cos(bearingRad); // ≈ 3599.6 m < 4800 m
  assert.equal(isFarHullVisible(viewDepth, 4800), true, 'edge vessel inside fogFar depth stays visible');
  assert.equal(isFarHullVisible(4900, 4800), false, 'vessel past fogFar + margin is culled');

  const parent = new THREE.Group();
  const tex = makeFakeGlowTexture();
  const fleet = createFishingFleetVisual(THREE, parent, { glowTexture: tex, lite: true });
  const hullMesh = fleet.group.getObjectByName('fishing-fleet-far');
  const wallPoints = fleet.group.getObjectByName('fishing-wall-lights');
  const cam = makeFakeCamera({ x: 0, y: 18, z: 0, fov: 75, aspect: 16 / 9 });
  try {
    // Place vessel at 50° to starboard (x = -sin(50°)*d, z = cos(50°)*d) -> e = sin(50°)*d, n = cos(50°)*d.
    const vEdge = makeFakeVisual(30, {
      e: Math.sin(bearingRad) * dist,
      n: Math.cos(bearingRad) * dist,
      heading: 0, L: 32,
      lights: []
    });
    fleet.update(new Map([[30, vEdge]]), { camera: cam, lite: true, dayMix: 1, restricted: false, fogFar: 4800, viewHeight: 1080 });
    assert.equal(hullMesh.count, 1, 'hull at 5600 m / 50° bearing (depth ≈ 3600 m) is submitted under 4800 m fogFar');

    // Lite batched point size at 2200 m / 50° bearing matches THREE.Sprite projected pixel height.
    const dLite = 2200;
    const scale = 38;
    const vLite = makeFakeVisual(31, {
      e: Math.sin(bearingRad) * dLite,
      n: Math.cos(bearingRad) * dLite,
      heading: 0, L: 32,
      lights: [{ id: 'allround-green', colour: 'green', color: 0x12e06a, pos: [0, 12, 0], opacity: 0.9, scale, sight: 1 }]
    });
    fleet.update(new Map([[31, vLite]]), { camera: cam, lite: true, dayMix: 0, restricted: false, fogFar: 14000, viewHeight: 1080 });
    assert.equal(fleet.lightPoints, 1);
    const ptSize = wallPoints.geometry.getAttribute('aSize').array[0];
    const pxPerUnit = 1080 / (2 * Math.tan((75 * 0.5) * Math.PI / 180));
    const expectedPx = pointSizePxFromDepth(scale, dLite * Math.cos(bearingRad), pxPerUnit);
    assert.ok(Math.abs(ptSize - expectedPx) < 0.15, `Lite point size ${ptSize.toFixed(2)} px matches sprite ${expectedPx.toFixed(2)} px`);
  } finally {
    fleet.dispose();
    tex.dispose();
  }
});

test('gear pools clear session references, prune retired sight records, and do not grow over 200 frames', () => {
  const parent = new THREE.Group();
  const tex = makeFakeGlowTexture();
  const gear = createGearVisual(THREE, parent, { glowTexture: tex, lite: false });
  const fleet = createFishingFleetVisual(THREE, parent, { glowTexture: tex, lite: false });
  const cam = makeFakeCamera({ x: 0, y: 18, z: 0 });
  try {
    // Build a mixed fleet of pair trawlers, single trawlers and drift-netters.
    const visuals = new Map();
    for (let i = 0; i < 6; i++) {
      const idA = 100 + i * 2, idB = idA + 1;
      visuals.set(idA, makeFakeVisual(idA, { e: -100 + i * 350, n: 900 + i * 250, gear: { kind: 'trawl', length: 450 }, pair: idB }));
      visuals.set(idB, makeFakeVisual(idB, { e: 100 + i * 350, n: 900 + i * 250, gear: { kind: 'trawl', length: 450 }, pair: idA }));
    }
    for (let i = 0; i < 6; i++) {
      const id = 200 + i;
      visuals.set(id, makeFakeVisual(id, {
        e: -800 + i * 300, n: 1200 + i * 300, status: 'fishing',
        gear: { kind: 'nets', length: 900, bearing: 90 },
        lights: [
          { id: 'allround-red', colour: 'red', color: 0xff2233, pos: [0, 11.78, 4.2], opacity: 0.8, scale: 24, sight: 1 },
          { id: 'allround-white', colour: 'white', color: 0xfff4e2, pos: [0, 9.78, 4.2], opacity: 0.8, scale: 24, sight: 1 }
        ]
      }));
    }

    const gearOpts = { camera: cam, chop: 0.35, dayMix: 0, fogFar: 14000, lineOfSight: () => true };
    const fleetOpts = { camera: cam, lite: false, dayMix: 0, restricted: false, fogFar: 14000, viewHeight: 768, lineOfSight: () => true, elapsed: 0 };

    // Warm-up frame establishes steady-state pool sizes.
    gear.update(visuals, 0, gearOpts);
    fleet.update(visuals, fleetOpts);
    const poolLen0 = gear.candidatePoolLength;
    const sightCount0 = gear.danSightCount;
    assert.ok(sightCount0 > 0, 'danSightCache populated for active netters');
    assert.equal(gear.hasRetainedVisuals(), false, 'candidatePool releases visual refs at end of frame');

    // Allocation guard: 200 consecutive frames must not grow scratch pools or sight cache.
    for (let f = 1; f <= 200; f++) {
      gearOpts.elapsed = f * 0.05;
      fleetOpts.elapsed = f * 0.05;
      gear.update(visuals, f * 0.05, gearOpts);
      fleet.update(visuals, fleetOpts);
    }
    assert.equal(gear.candidatePoolLength, poolLen0, 'candidatePool did not grow over 200 frames');
    assert.equal(gear.danSightCount, sightCount0, 'danSightCache did not grow over 200 frames');
    assert.equal(gear.hasRetainedVisuals(), false, 'candidatePool retains no visuals after 200 frames');

    // Retiring vessels prunes their danSightCache records on the next update.
    visuals.delete(200);
    visuals.delete(201);
    gear.update(visuals, 11, gearOpts);
    assert.equal(gear.danSightCount, sightCount0 - 2, 'retired netters pruned from danSightCache');

    // clear() releases everything cleanly.
    gear.clear();
    assert.equal(gear.danSightCount, 0, 'clear() empties danSightCache');
    assert.equal(gear.activeCandidateCount, 0, 'clear() resets active candidates');
    assert.equal(gear.hasRetainedVisuals(), false, 'clear() retains no session visual references');
  } finally {
    gear.dispose();
    fleet.dispose();
    tex.dispose();
  }
});

test('buildStowNetHullGeometry and buildStowNet stay around 210 tris with wooden hull, twin derricks and Rule 30 mounts', () => {
  const geo = buildStowNetHullGeometry(THREE);
  const materials = createShipMaterials(THREE);
  try {
    const pos = geo.getAttribute('position');
    const uv = geo.getAttribute('uv');
    const tris = pos.count / 3;
    assert.ok(tris >= 180 && tris <= 240, `expected ~210 tris (180..240), got ${tris}`);

    geo.computeBoundingBox();
    const size = new THREE.Vector3();
    geo.boundingBox.getSize(size);
    assert.ok(Math.abs(size.z - 30) < 0.5, `reference length ≈ 30 m, got ${size.z}`);
    assert.ok(Math.abs(size.x - 7.8) < 0.5, `reference beam ≈ 7.8 m, got ${size.x}`);
    assert.ok(geo.boundingBox.max.y > 9.5, `twin stowing derricks rise high forward (max y=${geo.boundingBox.max.y})`);

    let hasTint = false, hasUntinted = false;
    for (let i = 0; i < uv.count; i++) {
      if (uv.getX(i) > 0.5) hasTint = true;
      else hasUntinted = true;
    }
    assert.ok(hasTint && hasUntinted, 'separates tinted wooden hull sides (uv.x=1) from superstructure/derricks (uv.x=0)');

    assert.equal(STOW_HULL_PALETTE.length, 5);
    assert.ok(STOW_HULL_PALETTE.includes(stowHullColorHex({ id: 7, spec: { seed: 7 } })));

    const spec = { type: 'trawler', L: 38, B: 9.8, D: 5.7, T: 3.4, seed: 11 };
    const built = buildStowNet(THREE, spec, materials);
    assert.equal(built.group.name, 'stow_net');
    let meshCount = 0;
    built.group.traverse((o) => { if (o.isMesh) meshCount++; });
    assert.equal(meshCount, 1, 'near stow_net uses 1 draw call');
    assert.ok(built.mounts.anchorFwd[2] > 0, 'anchor light mounted in the fore part');
    assert.ok(built.mounts.shapes.z > 0, 'anchor ball mounted in the fore part');
    assert.deepEqual(built.mounts, stowNetMounts(spec));
    built.dispose();
  } finally {
    geo.dispose();
    materials.dispose();
  }
});

test('stow-net strings, marker buoys (rebuilt only on markerStamp change), far stow hulls and night strobe lights', () => {
  const parent = new THREE.Group();
  const tex = makeFakeGlowTexture();
  const gear = createGearVisual(THREE, parent, { glowTexture: tex, lite: false });
  const fleet = createFishingFleetVisual(THREE, parent, { glowTexture: tex, lite: false });
  const cam = makeFakeCamera({ x: 0, y: 18, z: 0 });
  const hullMesh = fleet.group.getObjectByName('fishing-fleet-far');
  const stowHullMesh = fleet.group.getObjectByName('fishing-fleet-stow-far');
  const stakeMesh = gear.group.getObjectByName('gear-stow-stakes');
  const flagMesh = gear.group.getObjectByName('gear-stow-flags');
  try {
    // Near stow-net boat at 800 m with 9 nets over 600 m; far stow-net boat at 3200 m (beyond 1.5 NM hull LOD).
    const vNear = makeFakeVisual(501, {
      e: 0, n: 800, heading: 225, L: 36, status: 'anchored',
      gear: { kind: 'stow', length: 600, bearing: 45, nets: 9 },
      lights: [{ id: 'anchor-fwd', colour: 'white', color: 0xfff4e2, pos: [0, 12, 13], opacity: 0.9, scale: 18, sight: 1 }]
    });
    const vFar = makeFakeVisual(502, {
      e: 0, n: 3600, heading: 225, L: 38, status: 'anchored',
      gear: { kind: 'stow', length: 640, bearing: 45, nets: 8 },
      lights: [{ id: 'anchor-fwd', colour: 'white', color: 0xfff4e2, pos: [0, 12.6, 14], opacity: 0.6, scale: 28, sight: 1 }]
    });
    const vTrawlerFar = makeFakeVisual(503, {
      e: 200, n: 3600, heading: 0, L: 30, status: 'trawling',
      gear: { kind: 'trawl', length: 300 },
      lights: []
    });
    const visuals = new Map([[501, vNear], [502, vFar], [503, vTrawlerFar]]);

    // 9 markers along the near string (4 on AIS, 5 without) + 1 out of 1.8 NM range.
    const markers = [];
    for (let j = 0; j < 9; j++) {
      markers.push({
        id: 3e9 + j, e: j * 45, n: 840 + j * 45, range: 850 + j * 50,
        spec: { type: 'buoy', name: `NET MARK ${j + 1}` },
        ais: j % 2 === 0 ? { cls: 'B', mmsi: 41200001 + j } : null
      });
    }
    markers.push({
      id: 3e9 + 99, e: 0, n: STOW_RANGE_M + 400, range: STOW_RANGE_M + 400,
      spec: { type: 'buoy', name: 'FAR MARK' }, ais: null
    });

    const gearOpts = { camera: cam, chop: 0.25, dayMix: 1, fogFar: 14000, windFrom: 45, markers, markerStamp: 1 };
    gear.update(visuals, 0, gearOpts);

    assert.equal(gear.stowStakeCount, 9, '9 net stake+float clusters for the in-range string (far string culled past 1.8 NM)');
    assert.equal(stakeMesh.count, 9);
    assert.equal(gear.markerCount, 9, '9 in-range marker buoys (10th culled past 1.8 NM)');
    assert.equal(gear.stowFlagCount, 9);
    assert.equal(flagMesh.count, 9);
    assert.equal(gear.markerBuildCount, 1, 'markers built once on first stamp');
    const wiresWithAis = gear.wireCount;
    assert.ok(wiresWithAis > 9 * 2, 'corkline segments + marker poles + AIS whip antennas emitted');

    // 40 frames with unchanged markerStamp must NOT rebuild marker instances.
    for (let f = 1; f <= 40; f++) {
      gearOpts.elapsed = f * 0.05;
      gear.update(visuals, f * 0.05, gearOpts);
    }
    assert.equal(gear.markerBuildCount, 1, 'markers are NOT rebuilt while markerStamp is unchanged');

    // Removing AIS from markers reduces wire count (whip antennas removed) on next markerStamp: the same
    // array, regathered in place, so only the stamp tells.
    markers.length = 9;
    for (const m of markers) m.ais = null;
    gearOpts.markerStamp = 2;
    gear.update(visuals, 2.1, gearOpts);
    assert.equal(gear.markerBuildCount, 2, 'markers rebuild when markerStamp increments');
    assert.equal(gear.wireCount, wiresWithAis - 5, 'removing 5 AIS markers removes 5 whip antennas');

    // Far stow boat goes into stowHullMesh (not trawler hullMesh); trawler goes into hullMesh.
    const fleetOpts = {
      camera: cam, lite: false, dayMix: 1, restricted: false, fogFar: 14000,
      viewHeight: 768, elapsed: 0, markers, markerStamp: 1
    };
    fleet.update(visuals, fleetOpts);
    assert.equal(fleet.stowFarCount, 1, 'far stow-net boat counted in stowFarCount');
    assert.equal(stowHullMesh.count, 1, 'far stow-net boat rendered in fishing-fleet-stow-far');
    assert.equal(hullMesh.count, 1, 'far trawler rendered in fishing-fleet-far');
    assert.equal(fleet.markerLightPoints, 0, 'no marker buoy lights in daytime');

    // At night, a subset of markers flash weak white point sprites in wallPoints (not every marker).
    let litIds = 0;
    for (let j = 0; j < 9; j++) if (markerHasNightLight(markers[j].id)) litIds++;
    assert.ok(litIds > 0 && litIds < 9, `only a subset of markers carry night lights (${litIds}/9)`);

    let maxMarkerLights = 0;
    fleetOpts.dayMix = 0;
    for (let step = 0; step < 40; step++) {
      fleetOpts.elapsed = step * 0.1;
      fleet.update(visuals, fleetOpts);
      if (fleet.markerLightPoints > maxMarkerLights) maxMarkerLights = fleet.markerLightPoints;
    }
    assert.ok(maxMarkerLights > 0 && maxMarkerLights <= litIds, `night marker strobes fire (${maxMarkerLights} / ${litIds})`);
  } finally {
    gear.dispose();
    fleet.dispose();
    tex.dispose();
  }
});
