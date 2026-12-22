// Her own structure in the way of a light (js/occlusion-fan.js), against three.js's raycaster.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { buildOcclusionFan } from '../js/occlusion-fan.js';
import { mulberry32 } from '../js/colreg/sim-core.js';

const opaque = (o) => o.isMesh && o.visible && !o.material.transparent;

test('occlusion fan: the same first hit as a ray against the whole ship, in every direction', () => {
  const rng = mulberry32(7), ship = new THREE.Group(), structure = new THREE.Group(), front = new THREE.MeshBasicMaterial();
  ship.position.set(900, 2, -400);
  ship.rotation.set(0.03, 2.2, -0.08, 'YXZ');
  ship.add(structure);
  const add = (g, material, x, y, z, ry = 0) => { const mesh = new THREE.Mesh(g, material); mesh.position.set(x, y, z); mesh.rotation.y = ry; structure.add(mesh); return mesh; };
  add(new THREE.BoxGeometry(30, 12, 180), front, 0, 6, 0);
  add(new THREE.CylinderGeometry(0.6, 0.9, 25, 12), front, 0, 30, 70);
  add(new THREE.PlaneGeometry(14, 9), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 18, 28, -30, 1);
  add(new THREE.PlaneGeometry(60, 60).rotateX(Math.PI / 2), front, 2, 44, -48);           // right over the eye
  add(new THREE.BoxGeometry(4, 90, 4), new THREE.MeshBasicMaterial({ transparent: true }), 5, 30, 20); // a window
  add(new THREE.BoxGeometry(4, 90, 4), front, -9, 30, 20).visible = false;
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 2.6, 6), front, 40);
  for (let i = 0; i < 40; i++) boxes.setMatrixAt(i, new THREE.Matrix4().makeTranslation((i % 10) * 2.6 - 12, 14 + Math.floor(i / 10) * 2.7, 10 + (i % 4) * 14));
  structure.add(boxes);
  const eye = new THREE.Vector3(1.5, 30, -50), fan = buildOcclusionFan(THREE, structure, ship, eye, opaque);
  assert.ok(fan.triangles > 500);
  const ray = new THREE.Raycaster(), turn = ship.getWorldQuaternion(new THREE.Quaternion()), d = new THREE.Vector3();
  let hits = 0;
  for (let i = 0; i < 3000; i++) {
    d.set(rng() - 0.5, (rng() - 0.6) * 0.6, rng() - 0.5).normalize();
    ray.set(ship.localToWorld(eye.clone()), d.clone().applyQuaternion(turn));
    ray.near = 0.3; ray.far = 240;
    const want = ray.intersectObject(structure, true).find((h) => opaque(h.object))?.distance ?? Infinity;
    const got = fan.distance(d.x, d.y, d.z, 0.3, 240);
    if (want === Infinity) assert.equal(got, Infinity, `clear along ${d.toArray()}`);
    else { hits++; assert.ok(Math.abs(got - want) < 0.01, `${got} m, not ${want}`); }
  }
  assert.ok(hits > 500 && hits < 2900, `${hits} of 3000 lines stopped`);
});
