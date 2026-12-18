import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { buildLine, buildQuay, createBerthVisual } from '../js/berth3d.js';
import { createShipMaterials } from '../js/colreg/ship-models.js';
import { createTugs } from '../js/tugs.js';
import { createBerthing, BERTHING_GUIDE } from '../js/berthing.js';
import { seatId } from '../js/net/codec.js';
import { bollardsOf, quayOf } from '../js/berths.js';
import { createFenders, FENDER_GUIDE } from '../js/fenders.js';

const berth = { name: 'Pier', quay: [100, 50, 340, 230], bollards: 24, side: 'port' };
const spec = { L: 150, B: 24, D: 12, T: 8 };

function fixture() {
  const own = { spec, speed: 0 }, tugs = createTugs(spec, 20000);
  const s = { own, tugs, tow: [], options: {}, area: { chart: { berths: [berth] } }, time: 0,
    vis: { fogFar: 500 }, traffic: { ships: [] }, fenders: createFenders([berth], spec, 1e7) };
  const v = { ship: own, holder: new THREE.Group(), at: { heading: 0 } };
  const visuals = new Map(), materials = createShipMaterials(THREE);
  const build = (lite) => createBerthVisual(THREE, s, v, materials, lite);
  const update = (view) => view.update(new THREE.Vector3(), visuals, { e: 0, n: 0 });
  return { s, v, build, update, visuals };
}

test('the tug lies on her station, turns bow in to push and clears her line and wash', () => {
  const { s, build, update } = fixture();
  const [t] = s.tugs.assign([{ station: 'fore', side: 'port' }]);
  const view = build(false), lite = build(true), wake = [];
  const tug = view.group.getObjectByName(t.name), line = view.group.getObjectByName('towline');
  update(view);
  assert.equal(line.visible, false);
  Object.assign(t, { status: 'fast', mode: 'pull', power: 1 });
  update(view); update(lite);
  assert.equal(line.visible, true);
  assert.equal(tug.position.x, s.tugs.off(t));
  assert.equal(tug.position.z, t.x);
  assert.ok(Math.sin(tug.rotation.y) > 0.99);
  lite.wakes(wake);
  assert.equal(wake.length, 0);
  view.wakes(wake);
  assert.equal(wake.length, 1);
  t.mode = 'push';
  update(view);
  assert.ok(Math.sin(tug.rotation.y) < -0.99);
  assert.ok(Math.abs(new THREE.Box3().setFromObject(tug).min.x - spec.B / 2) < 0.1);
  assert.equal(line.visible, false);
  Object.assign(t, { status: 'standby', mode: null, power: 0 });
  update(view);
  wake.length = 0; view.wakes(wake);
  assert.equal(wake.length, 0);
  view.dispose(); lite.dispose();
});

test('only a live seat carries the other end, on both bridges', () => {
  const { s, v, build, update, visuals } = fixture();
  s.options.net = {};
  const tug = { id: 81, seat: 1, spec: { type: 'tug', L: 32, D: 5, T: 3, name: 'TUG' } };
  const holder = new THREE.Group();
  holder.position.set(40, 0, 90);
  const traffic = { id: 5, spec: tug.spec };
  s.traffic.ships.push(traffic, tug);
  visuals.set(traffic.id, { ship: traffic, holder: new THREE.Group() });
  visuals.set(tug.id, { ship: tug, holder });
  s.tow = [{ end: 'ship', with: 'TUG', at: 'bow', t: 20 }];
  const view = build(false), line = view.group.getObjectByName('towline');
  update(view);
  assert.equal(line.visible, true);
  assert.equal(line.position.z, 0.45 * spec.L);
  assert.ok(Math.abs(line.rotation.y - Math.atan2(40, 90 - 3.2 - 0.45 * spec.L)) < 1e-6);
  const ship = { id: seatId(0), spec: { ...spec, name: 'OTHER' } };
  s.traffic.ships[1] = ship;
  visuals.set(ship.id, { ship, holder: v.holder });
  v.holder = holder;
  v.ship = tug;
  s.tow[0] = { end: 'tug', with: 'OTHER', at: 'stern', t: 40 };
  update(view);
  assert.equal(line.position.z, -0.45 * spec.L);
  visuals.clear(); update(view);
  assert.equal(line.visible, false);
  view.dispose();
});

test('head and stern lines go ashore only when the drill records all fast', () => {
  const { s, v, build, update } = fixture();
  const q = quayOf(berth), off = spec.B / 2 + FENDER_GUIDE.depth;
  Object.assign(s.own, { e: 220 + q.we * off, n: 140 + q.wn * off, heading: Math.atan2(q.ue, q.un) * 180 / Math.PI });
  v.holder.position.set(-s.own.e, 0, s.own.n);
  v.holder.rotation.y = -Math.atan2(q.ue, q.un);
  s.berthing = createBerthing({ berth, spec });
  const view = build(false), lines = view.group.children.filter((o) => o.name === 'mooring');
  assert.equal(lines.length, 2);
  s.berthing.step(0.25, 1, s.own, 0, s.tugs);
  update(view);
  assert.ok(lines.every((l) => !l.visible));
  s.berthing.step(0.25, 1 + BERTHING_GUIDE.holdS, s.own, 0, s.tugs);
  update(view);
  assert.ok(lines.every((l) => l.visible));
  view.dispose();
});

test('quay follows A to B, with bollards on the apron and the fenders on the water side', () => {
  const q = quayOf(berth), quay = buildQuay(THREE, berth, new THREE.MeshLambertMaterial(), false);
  const { group, posts, pads } = quay;
  const b = bollardsOf(berth);
  assert.equal(posts.length, b.length);
  for (let i = 0; i < b.length; i++) {
    const at = group.localToWorld(posts[i].clone());
    assert.ok(Math.abs((-at.x - b[i].e) * q.ue + (at.z - b[i].n) * q.un) < 1e-6);
    assert.ok(at.y > 2 && at.y < 6);
  }
  const wall = group.children[0].geometry;
  wall.computeBoundingBox();
  assert.equal(wall.boundingBox.min.z, 0);
  assert.equal(wall.boundingBox.max.z, q.L);
  const f = createFenders([berth], spec, 1e7);
  const off = spec.B / 2 + FENDER_GUIDE.depth - 0.4;
  const own = { e: 220 + q.we * off, n: 140 + q.wn * off, heading: Math.atan2(q.ue, q.un) * 180 / Math.PI };
  const eye = new THREE.Vector3(-own.e, 30, own.n);
  f.forces(own, [0, 0], 1);
  quay.update(eye, 500, f, 1);
  const face = (i) => {
    const m = new THREE.Matrix4();
    pads.getMatrixAt(i, m);
    return -new THREE.Vector3(-FENDER_GUIDE.depth, 0, 0).applyMatrix4(m).x;
  };
  assert.ok(Math.abs(face(0) - FENDER_GUIDE.depth) < 1e-5);
  assert.ok(Math.abs(face(Math.floor(pads.count / 2)) - (FENDER_GUIDE.depth - 0.4)) < 1e-5);
  quay.update(eye, 500, f, 2);
  assert.ok(Math.abs(face(Math.floor(pads.count / 2)) - FENDER_GUIDE.depth) < 1e-5, 'not the peak for the landing');
  quay.update(eye.set(1000, 0, 1000), 500, f, 3);
  assert.equal(group.visible, false);
});

test('a towline hangs between unequal heights and straightens under load, in the same buffer', () => {
  const a = new THREE.Vector3(-3000, 10, 12000), b = new THREE.Vector3(-3024, 3, 12032);
  for (const lite of [false, true]) {
    const line = buildLine(THREE, new THREE.MeshLambertMaterial(), lite);
    const p = line.geometry.attributes.position;
    const at = (i) => {
      const v = new THREE.Vector3();
      const sides = line.geometry.parameters.radialSegments;
      for (let k = 0; k < sides; k++) v.add(new THREE.Vector3().fromBufferAttribute(p, i * (sides + 1) + k));
      return line.localToWorld(v.divideScalar(sides));
    };
    const n = line.geometry.parameters.heightSegments;
    assert.ok(lite ? n <= 6 : n >= 12);
    const sag = (pull) => {
      line.span(a, b, pull);
      assert.equal(p, line.geometry.attributes.position);
      assert.ok(at(0).distanceTo(a) < 1e-5 && at(n).distanceTo(b) < 1e-5);
      return (a.y + b.y) / 2 - at(n / 2).y;
    };
    const slack = sag(0), half = sag(0.5), taut = sag(1);
    assert.ok(slack > 3 && slack > half && half > taut && taut > 0 && taut < 0.25);
    assert.equal(sag(2), taut);
    line.span(a, b, 0);
    for (let i = Math.ceil(n * 0.68); i <= n; i++) assert.ok(at(i).y > b.y - 1.6, 'clear of the tug deck');
    line.span(a, a, 0);
    assert.ok(p.array.every(Number.isFinite));
  }
});
