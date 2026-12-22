// What the 3D window leaves out (js/cull3d.js): the view's cone, and the instances drawn by the cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { createViewCone, createInstanceCells, instancesOf } from '../js/cull3d.js';

const camera = (x = 0, z = 0, tx = 0, tz = 1000) => {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.3, 32000);
  c.position.set(x, 30, z);
  c.lookAt(tx, 30, tz);
  c.updateMatrixWorld(true);
  return c;
};

test('cull: the cone holds everything in the picture, and ends with the fog', () => {
  const cone = createViewCone(THREE).set(camera(), 2000);
  assert.equal(cone.sees(0, 30, 1000, 5), true);
  assert.equal(cone.sees(0, 30, -1000, 5), false, 'astern');
  assert.equal(cone.sees(0, 30, -3, 5), true, 'she is alongside it');
  assert.equal(cone.sees(0, 30, 2100, 5), false, 'past the fog');
  // The fog runs with the depth into the picture: off to one side the same distance is not yet in it.
  assert.equal(cone.sees(1300, 30, 1900, 5), true);
  // Every point of the picture itself, corners and all, is inside the cone.
  const c = camera(), v = new THREE.Vector3();
  cone.set(c, 5000);
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
    v.set(x, y, 0.5).unproject(c).sub(c.position).normalize().multiplyScalar(3000).add(c.position);
    assert.equal(cone.sees(v.x, v.y, v.z, 0), true, `corner ${x}, ${y}`);
  }
  // Where the things tested are placed by an offset (a frame moved with her, js/rebase.js).
  assert.equal(createViewCone(THREE).set(camera(5000, 0, 5000), 2000, new THREE.Vector3(5000, 0, 0)).sees(0, 30, 1000, 5), true);
});

/** A 9 km square of posts every 300 m, each its own colour. */
const field = () => {
  const items = [];
  for (let x = -4500; x < 4500; x += 300) {
    for (let z = -4500; z < 4500; z += 300) items.push([new THREE.Matrix4().makeTranslation(x + 10, 0, z + 10), new THREE.Color((x + 4500) / 9000, (z + 4500) / 9000, 0)]);
  }
  return items;
};

test('cull: the cells in view are drawn, each instance where it stood and in its colour', () => {
  const cells = createInstanceCells(THREE, 1200), items = field(), cam = camera();
  const mesh = cells.add({ geometry: new THREE.BoxGeometry(1, 1, 1), material: new THREE.MeshBasicMaterial(), items });
  assert.equal(mesh.visible, false, 'none before the first frame');
  cells.update(cam, 14000);
  assert.ok(mesh.count > 100 && mesh.count < items.length / 2, `${mesh.count} of ${items.length}`);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), c = new THREE.Color(), at = new Set(), v = new THREE.Vector3();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m); mesh.getColorAt(i, c); p.setFromMatrixPosition(m);
    at.add(`${Math.round(p.x)},${Math.round(p.z)}`);
    assert.ok(Math.abs(c.r - (p.x - 10 + 4500) / 9000) < 1e-6 && Math.abs(c.g - (p.z - 10 + 4500) / 9000) < 1e-6, 'its own colour');
  }
  assert.equal(at.size, mesh.count, 'none twice');
  for (const [matrix] of items) {
    v.setFromMatrixPosition(matrix);
    const id = `${Math.round(v.x)},${Math.round(v.z)}`;
    v.project(cam);
    if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1) assert.ok(at.has(id), `${id} is in the picture`);
  }
  // Nothing moved: the buffers are left alone.
  const version = mesh.instanceMatrix.version;
  cells.update(cam, 14000);
  assert.equal(mesh.instanceMatrix.version, version);
  const before = mesh.count;
  cells.update(cam, 700);
  assert.ok(mesh.count > 0 && mesh.count < before / 2, `${mesh.count} in the fog`);
  cells.dispose();
});

test('cull: near cells wear one layer and the far ones the other, never both and never neither', () => {
  const cells = createInstanceCells(THREE, 1200, { near: 2200 }), items = field();
  const o = { geometry: new THREE.BoxGeometry(1, 1, 1), material: new THREE.MeshBasicMaterial(), items };
  const all = cells.add(o), near = cells.add({ ...o, when: 'near' }), far = cells.add({ ...o, when: 'far' });
  for (const cam of [camera(), camera(0, -9000, 0, 0), camera(300, 300, 5000, 300)]) {
    cells.update(cam, 14000);
    assert.equal(near.count + far.count, all.count);
    assert.ok(far.count > 0);
  }
  cells.dispose();
});

test('cull: a mesh taken over keeps its instances', () => {
  const src = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 3);
  [[0, 500], [40, 900], [0, -4000]].forEach(([x, z], i) => { src.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z)); src.setColorAt(i, new THREE.Color(0x102030 * (i + 1))); });
  const cells = createInstanceCells(THREE, 1200);
  assert.equal(cells.add({ mesh: src, items: instancesOf(THREE, src) }), src);
  cells.update(camera(), 14000);
  assert.equal(src.count, 2, 'the two ahead of her');
  cells.update(camera(0, 0, 0, -1000), 14000);
  assert.ok(src.count >= 1);
});
