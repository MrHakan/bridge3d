import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { lifejacketFlash } from '../js/mob3d.js';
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
