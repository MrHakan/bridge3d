import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { createPilotVisual, ladderLayout, climberAt, LADDER3D } from '../js/pilot3d.js';
import { buildYardShip } from '../js/ship-yard.js';
import { drawPart } from '../js/yard/kit.js';
import { freeboardM } from '../js/pilot.js';

const spec = { L: 180, B: 30, D: 18, T: 8 };

test('pilot ladder in 3D: on the side asked, from its foot up to her deck, steps 0.33 m apart', () => {
  const stbd = ladderLayout(spec, { side: 1, heightM: 2, arrangement: 'pilot' });
  const port = ladderLayout(spec, { side: -1, heightM: 2, arrangement: 'pilot' });
  assert.equal(stbd.x, -15, 'starboard is -x');
  assert.equal(port.x, 15);
  assert.equal(stbd.top, freeboardM(spec));
  assert.equal(stbd.foot, 2);
  assert.equal(stbd.steps[0], 2);
  assert.ok(stbd.steps.at(-1) <= stbd.top + 1e-6 && stbd.top - stbd.steps.at(-1) < LADDER3D.stepM);
  assert.ok(Math.abs(stbd.steps[1] - stbd.steps[0] - LADDER3D.stepM) < 1e-9);
  assert.equal(stbd.combination, false);
});

test('a combination arrangement: the pilot ladder up to a platform, the accommodation ladder to her deck', () => {
  const tall = { L: 300, B: 50, D: 30, T: 6 };
  const l = ladderLayout(tall, { side: 1, heightM: 2, arrangement: 'combination' });
  assert.equal(l.combination, true);
  assert.ok(l.platform > l.foot && l.platform < l.top && l.platform - l.foot <= 9, JSON.stringify(l));
  assert.ok(l.steps.at(-1) <= l.platform + 1);
  // He climbs to the platform, then up the slope to her deck; always rising.
  let y = -1;
  for (let c = 0; c <= 1.0001; c += 0.05) {
    const a = climberAt(l, c);
    assert.ok(a.y >= y - 1e-9);
    y = a.y;
  }
  assert.ok(Math.abs(climberAt(l, 0).y - l.foot) < 1e-9);
  assert.ok(Math.abs(climberAt(l, 1).y - l.top) < 1e-9);
  assert.ok(Math.abs(climberAt(l, 1).z - l.deckZ) < 1e-9);
  assert.ok(Math.abs(l.deckZ + tall.L * LADDER3D.aftFrac) < 1e-9, 'its head at the gate in her rail');
  // Light, her freeboard is more than the height her deck is drawn at: the ladder goes by the hull that is seen.
  const drawn = ladderLayout(tall, { side: 1, heightM: 2, arrangement: 'combination' }, 12);
  assert.equal(climberAt(drawn, 1).y, 12);
  assert.ok(drawn.platform <= 10);
});

test('the pilot climbing: outboard of her side, from the foot at 0 to her deck at 1', () => {
  const l = ladderLayout(spec, { side: -1, heightM: 2.5, arrangement: 'pilot' });
  const a = climberAt(l, 0), b = climberAt(l, 0.5), c = climberAt(l, 1);
  assert.ok(a.x > l.x, 'outboard of her port side');
  assert.equal(a.y, 2.5);
  assert.ok(Math.abs(b.y - (2.5 + l.top) / 2) < 1e-9);
  assert.equal(c.y, l.top);
});

test('he goes up between the drill\'s steps too, and over her side without a jump', () => {
  const holder = new THREE.Group(), v = createPilotVisual(THREE), STEP = 0.25, rig = { side: 1, heightM: 2, arrangement: 'pilot' };
  const p = { rig, state: 'alongside', climb: 0.9, aboardAt: null, boat: null };
  const hips = () => { const mesh = v.man.children.find((o) => o.isSkinnedMesh); return v.man.localToWorld(mesh.skeleton.bones[0].position.clone()); };
  let time = 100, was = null, most = 0;
  for (let n = 0; n < 60; n++) {
    // A step of the drill, then a dozen pictures between it and the one before.
    time += STEP;
    if (p.state === 'alongside') { p.climb = Math.min(1, p.climb + STEP / 40); if (p.climb >= 1) { p.state = 'aboard'; p.aboardAt = time; } }
    for (let a = 0; a < 12; a++) {
      const lag = STEP * (1 - a / 12);
      v.update(p, { holder }, null, spec, null, time - lag, lag);
      holder.updateMatrixWorld(true);
      const at = hips();
      if (was) most = Math.max(most, at.distanceTo(was) / (STEP / 12));
      was = at;
    }
  }
  assert.ok(most < 1.4, `his hips move at up to ${most.toFixed(2)} m/s`);
  v.dispose();
});

test('the rail opens at the ladder\'s head, on that side only, and closes again', () => {
  const ship = buildYardShip(THREE, 'container'), g = ship.geometry, s = { L: ship.lengthM, B: ship.widthM, D: 20, T: 10 };
  const [port, stbd] = g.userData.gates;
  assert.ok(port > 0 && port === stbd);
  // The gate's bars are at the ladder's place along her, at her rail.
  const P = g.attributes.position, z = -s.L * LADDER3D.aftFrac;
  for (let i = 0; i < port; i++) { const k = g.index.getX(i); assert.ok(P.getX(k) > s.B * 0.45 && Math.abs(P.getZ(k) - z) < 0.7); }
  for (let i = g.index.count - stbd; i < g.index.count; i++) assert.ok(P.getX(g.index.getX(i)) < -s.B * 0.45);
  const model = { userData: {} }, holder = new THREE.Group(), v = createPilotVisual(THREE);
  const drawn = (far = false) => { drawPart(g, far, model.userData.gate); return [g.drawRange.start, g.drawRange.count]; };
  const all = g.index.count, p = { rig: null, state: 'coming', climb: 0, boat: null };
  v.update(p, { holder, model }, null, s);
  assert.deepEqual(drawn(), [0, all]);
  p.rig = { side: 1, heightM: 2, arrangement: 'pilot' };
  v.update(p, { holder, model }, null, s);
  assert.deepEqual(drawn(), [0, all - stbd], 'starboard open');
  p.rig = { side: -1, heightM: 2, arrangement: 'pilot' };
  v.update(p, { holder, model }, null, s);
  assert.deepEqual(drawn(), [port, all - port], 'port open');
  assert.deepEqual(drawn(true), [port, g.userData.far], 'far off, neither gate nor rail');
  p.rig = null;
  v.update(p, { holder, model }, null, s);
  assert.deepEqual(drawn(), [0, all], 'closed');
  v.dispose();
});

test('the camera at the ladder goes up with the pilot, and an officer meets him at her rail and takes him aft', () => {
  const root = new THREE.Group(), holder = new THREE.Group();
  root.add(holder);
  const v = createPilotVisual(THREE, root), eye = {}, rig = { side: -1, heightM: 2, arrangement: 'pilot' };
  const p = { rig: null, state: 'coming', climb: 0, boat: null, aboardAt: null };
  const draw = (time) => v.update(p, { holder }, null, spec, null, time);
  draw(0);
  assert.equal(v.focus(eye), null, 'no ladder, no camera');
  p.rig = rig;
  draw(1);
  assert.ok(v.focus(eye).y < 4 && eye.side === 1, 'the ladder\'s foot, to port');
  assert.ok(v.officer.visible && !v.man.visible, 'the officer waits at the rail');
  p.state = 'alongside';
  let last = -1;
  for (const c of [0.1, 0.5, 0.9]) { p.climb = c; draw(2 + c); assert.ok(v.focus(eye).y > last); last = eye.y; }
  Object.assign(p, { state: 'aboard', climb: 1, aboardAt: 10 });
  draw(11);
  const z = v.man.position.z;
  assert.ok(Math.abs(v.man.position.z - v.officer.position.z) > 0.8, 'face to face, apart');
  assert.ok(Math.abs(v.officer.position.x) > spec.B / 2 - 1, 'the officer by the rail, clear of the cargo over the side deck');
  // The ladder's steps lie along her side: none into it, a spreader no further off it than the others.
  const box = new THREE.Box3();
  v.ladder.children.find((o) => o.isInstancedMesh).computeBoundingBox();
  box.copy(v.ladder.children.find((o) => o.isInstancedMesh).boundingBox);
  assert.ok(box.max.x - box.min.x < 0.2 && Math.abs(box.max.z - box.min.z - LADDER3D.spreaderM) < 0.01, JSON.stringify(box));
  draw(30);
  assert.ok(v.man.position.z < z - 10 && v.officer.position.z < z - 10, 'both aft');
  p.state = 'bridge';
  draw(31);
  assert.ok(!v.man.visible && !v.officer.visible);
  v.dispose();
});
