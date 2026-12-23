import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { lifejacketFlash, buildBowWaveGeometry, sampleDrawnSea, sampleSea } from '../js/mob3d.js';
import { approach, handAge, smokeAge } from '../js/sar-pyro.js';
import { createSarVisual, dyeRadius, dyeOpacity, rocketHeight } from '../js/sar3d.js';

test('drill rows have no heading; both they and instructor drops ride the sea with finite transforms', () => {
  const root = new THREE.Group(), camera = new THREE.PerspectiveCamera(42, 2, 1, 20000);
  const s = { seed: 21, time: 20, sea: { chop: 1 }, vis: { fogFar: 14000 }, own: { e: 0, n: 0 }, sarDrill: { alert: { t: 20 } } };
  const sar = createSarVisual(THREE, root, { camera, glowTexture: new THREE.Texture(), lite: false });
  for (const kind of ['sart', 'raft', 'aissart', 'piw', 'boat']) {
    const o = { id: 900001, kind, sar: true, e: 0, n: 100 };
    const g = sar.build(o, s);
    root.add(g);
    sar.begin(true);
    g.userData.sar.update(o, s, 20, 1, 0, 100, true);
    root.updateMatrixWorld();
    g.traverse(obj => assert.ok(obj.matrixWorld.elements.every(Number.isFinite), kind));
    assert.equal(root.children[0].intensity, kind === 'piw' ? 0.75 : kind === 'boat' ? 0 : 4.3);
    o.heading = 90;
    sar.begin(true);
    g.userData.sar.update(o, s, 21, 2, -10, 100, true);
    root.updateMatrixWorld();
    g.traverse(obj => assert.ok(obj.matrixWorld.elements.every(Number.isFinite), kind));
    g.userData.sar.dispose();
    root.remove(g);
    assert.equal(root.children.length, 0);
  }
  sar.dispose();
  assert.equal(root.children.length, 0);
});

test('an instructor drop keeps its own clock; the first rocket waits for a night approach', () => {
  const root = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  const s = { seed: 9, time: 100, sea: { chop: 1 }, vis: { fogFar: 14000, nm: 15 }, own: { e: 0, n: 0 } };
  const row = Object.freeze({ id: 12, kind: 'raft', e: 0, n: 0, heading: 30 });
  for (const lite of [false, true]) {
    s.time = 100;
    const sar = createSarVisual(THREE, root, { camera, glowTexture: new THREE.Texture(), lite });
    const g = sar.build(row, s);
    const [lamp, rocket] = root.children;
    const dye = g.children.find(x => x.isMesh && x.material.map);
    function frame(t, distance, night) {
      s.own.n = camera.position.z = distance;
      s.time = t;
      sar.begin(night);
      g.userData.sar.update(row, s, t, 0, 0, 0, night);
    }
    frame(100, 200, false);
    assert.equal(dye.visible, true);
    assert.equal(lamp.intensity, 0);
    const uv = dye.geometry.attributes.uv;
    const width = uv.getX(1) - uv.getX(0);
    frame(180, 200, false);
    assert.equal(uv.getX(1) - uv.getX(0) === width, lite);
    frame(200, 6500, true);
    assert.equal(dye.visible, false);
    assert.equal(rocket.intensity, 0);
    assert.equal(g.children[0].children.some(x => x.isSprite && x.visible), false);
    frame(256, 1500, true);
    frame(260, 1500, true);
    assert.equal(rocket.position.y, 300);
    assert.ok(rocket.intensity > 0);
    frame(270, 1500, true);
    assert.equal(g.children.filter(x => x.isSprite && x.visible).length, lite ? 2 : 10);
    frame(300, 1500, true);
    assert.equal(rocket.intensity, 0);
    frame(2800, 200, false);
    assert.equal(dye.visible, false);
    g.userData.sar.dispose();
    sar.dispose();
  }
});

test('the raft waits for the approach, then spends at most six hand flares or two smoke signals', () => {
  const raft = {};
  approach(raft, 12, 5600, true);
  approach(raft, 13, 4700, false);
  assert.deepEqual(raft, {});
  approach(raft, 20, 5500, true);
  approach(raft, 80, 3400, true);
  assert.deepEqual(raft, { rocketAt: 20 });
  approach(raft, 90, 3200, true);
  approach(raft, 120, 200, true);
  assert.deepEqual(raft, { rocketAt: 20, handAt: 90 });
  const close = {};
  approach(close, 0, 200, true);
  assert.ok(close.handAt > 44, 'finish the rocket first');
  const day = {};
  approach(day, 0, 4600, false);
  approach(day, 30, 200, false);
  assert.deepEqual(day, { smokeAt: 0 });
  for (const [age, duration, count] of [[handAge, 60, 6], [smokeAge, 180, 2]]) {
    assert.equal(age(-1, 9), -1);
    const starts = seed => Array.from({ length: 3600 }, (_, i) => i).filter(i => age(i, seed) === 0);
    const times = starts(9);
    assert.equal(times.length, count);
    assert.equal(times[0], 0);
    assert.deepEqual(times, starts(9));
    assert.notDeepEqual(times, starts(10));
    for (const t of times) {
      assert.equal(age(t + duration - 0.25, 9), duration - 0.25);
      assert.equal(age(t + duration, 9), -1);
    }
  }
});

test('two bridges draw the host burn at the same age, not on their own approach or join', () => {
  function station(offset, distance, kind = 'raft') {
    const root = new THREE.Group(), camera = new THREE.PerspectiveCamera();
    const s = { seed: 21, time: 0, sea: { chop: 0, windKn: 6 }, vis: { fogFar: 14000 },
      options: { net: { hostOffset: offset } }, own: { e: distance, n: 0, env: { windFrom: 90 } } };
    const row = { id: 1, kind, e: 0, n: 0 };
    const sar = createSarVisual(THREE, root, { camera, glowTexture: new THREE.Texture(), lite: false });
    const g = sar.build(row, s);
    return (t, events) => {
      s.time = t - offset;
      sar.begin(true);
      g.userData.sar.update({ ...row, ...events }, s, s.time, 0, 0, 0, true);
      const lights = root.children.filter(x => x.isPointLight);
      assert.equal(lights.length, 2);
      return [lights[1].intensity, ...lights[1].position.toArray()];
    };
  }
  const near = station(0, 100), far = station(22, 7000);
  near(1, {});
  assert.equal(near(5, {})[0], 0);
  const events = { rocketAt: 20, handAt: 68 };
  for (const t of [24, 35, 76, 127.75]) {
    const a = near(t, events);
    assert.ok(a[0] > 0);
    assert.deepEqual(a, far(t, events));
    if (t === 24) assert.equal(a[2], 300);
    if (t === 76) assert.ok(a[2] > 2 && a[2] < 2.8);
  }
  assert.equal(near(128, events)[0], 0);
  const piw = station(0, 100, 'piw');
  assert.equal(piw(24, events)[0], 0);
  assert.equal(piw(76, events)[0], 0);
});

test('orange smoke travels downwind in scene coordinates; the pool is reused and clears at expiry', () => {
  for (const lite of [false, true]) {
    const root = new THREE.Group(), camera = new THREE.PerspectiveCamera();
    const s = { seed: 21, time: 0, sea: { chop: 0, windKn: 6 }, vis: { fogFar: 14000 }, own: { e: 0, n: 0, env: {} } };
    const sar = createSarVisual(THREE, root, { camera, glowTexture: new THREE.Texture(), lite });
    const row = { id: 1, kind: 'aissart', e: 0, n: 0 }, g = sar.build(row, s);
    const frame = (t, from) => {
      s.time = t;
      s.own.env.windFrom = from;
      sar.begin(false);
      g.userData.sar.update(row, s, t, 0, 0, 0, false);
      return root.getObjectByName('sar-smoke');
    };
    frame(0, 0);
    const smoke = frame(12, 0);
    assert.ok(smoke?.visible);
    const { position } = smoke.geometry.attributes;
    assert.ok(position.getZ(0) < -2, 'north wind blows south');
    assert.equal(frame(12, 90), smoke);
    assert.ok(position.getX(0) > 1, 'east wind blows west');
    assert.equal(frame(180, 90).visible, false);
    g.userData.sar.dispose();
    sar.dispose();
    assert.equal(root.children.length, 0);
  }
});

test('the lifejacket flashes 50–70 times a minute', () => {
  let count = 0;
  for (let i = 1; i <= 6000; i++) if (lifejacketFlash(i / 100) && !lifejacketFlash((i - 1) / 100)) count++;
  assert.equal(count, 63);
});

test('the sea marker spreads for the first minutes and fades in 45 min', () => {
  assert.ok(dyeRadius(0) < dyeRadius(60) && dyeRadius(60) < dyeRadius(180));
  assert.equal(dyeRadius(180), dyeRadius(900));
  assert.ok(dyeOpacity(60) > dyeOpacity(1200) && dyeOpacity(1200) > dyeOpacity(2400));
  assert.equal(dyeOpacity(2700), 0);
  assert.equal(dyeOpacity(7200), 0);
  assert.equal(dyeOpacity(-1), 0);
});

test('the rocket climbs to 300 m, burns for 40 s on the parachute and repeats on a seeded interval', () => {
  assert.equal(rocketHeight(-1, 21), 0);
  assert.ok(rocketHeight(1, 21) < rocketHeight(2, 21));
  assert.equal(rocketHeight(4, 21), 300);
  assert.ok(rocketHeight(24, 21) < 300 && rocketHeight(43, 21) > 0);
  assert.equal(rocketHeight(44, 21), 0);
  const launches = seed => Array.from({ length: 1800 }, (_, t) => t).filter(t => rocketHeight(t, seed) === 300);
  assert.ok(launches(21).length > 2);
  assert.deepEqual(launches(21), launches(21));
  assert.notDeepEqual(launches(21), launches(22));
});

test('at dusk the night\'s signals are used from sunset, while there is light in the sky', () => {
  const root = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  const s = { seed: 9, time: 100, sea: { chop: 1 }, vis: { fogFar: 14000, nm: 15 }, own: { e: 0, n: 1500 } };
  const sar = createSarVisual(THREE, root, { camera, glowTexture: new THREE.Texture(), lite: false });
  const row = Object.freeze({ id: 12, kind: 'raft', e: 0, n: 0, heading: 30 });
  const g = sar.build(row, s), rocket = root.children[1];
  camera.position.z = 1500;
  let seen = 0;
  for (let t = 100; t < 200; t += 1) {
    s.time = t;
    sar.begin(false);
    g.userData.sar.update(row, s, t, 0, 0, 0, false, true);
    if (rocket.intensity > 0) seen++;
  }
  assert.ok(seen > 30, `a red signal for ${seen} s`);
  g.userData.sar.dispose();
  sar.dispose();
});

test('the rescue boat\'s bow wave has no hard edge: clear at its outer edge and at both ends', () => {
  const g = buildBowWaveGeometry(THREE), c = g.attributes.color, uv = g.attributes.uv, n = c.count / 2;
  for (const base of [0, n]) for (const i of [base, base + 1, base + n - 2, base + n - 1]) assert.equal(c.getW(i), 0);
  for (let i = 1; i < c.count; i += 2) assert.equal(uv.getX(i), 1);
  assert.ok(Math.max(...Array.from({ length: c.count }, (_, i) => c.getW(i))) > 0.9);
});

test('what lies on the water goes by the sea as drawn: the waves at the grid\'s points, flat between them', () => {
  const a = {}, b = {}, h = (f, x, z, o) => { f(x, z, 12, 1.4, false, 0, 0, true, o); return o.h; };
  const cell = 2400 / 128;
  for (const [i, j] of [[0, 0], [3, -2], [-5, 7]]) assert.ok(Math.abs(h(sampleDrawnSea, i * cell, j * cell, a) - h(sampleSea, i * cell, j * cell, b)) < 1e-9);
  // Along the cell's diagonal, half way: the mean of its ends.
  const mid = (h(sampleSea, 3 * cell, 4 * cell, a) + h(sampleSea, 4 * cell, 3 * cell, b)) / 2;
  assert.ok(Math.abs(h(sampleDrawnSea, 3.5 * cell, 3.5 * cell, a) - mid) < 1e-9);
  // And no step from one triangle, or one cell, to the next.
  for (let x = 0; x < 60; x += 0.25) assert.ok(Math.abs(h(sampleDrawnSea, x, 21, a) - h(sampleDrawnSea, x + 0.01, 21, b)) < 0.01);
});
