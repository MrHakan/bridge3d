// The marks drawn in the 3D window (js/aids3d.js): which of them, and which of their parts, each frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { buildAids, inView, partSize, PART_MIN_PX } from '../js/aids3d.js';

const RAD = Math.PI / 180;
const chart = {
  buoys: [
    { id: 1, e: 0, n: 400, colours: ['red'], shape: 'pillar', category: 'lateral', light: null },
    { id: 2, e: 0, n: 5000, colours: ['green'], shape: 'pillar', category: 'lateral', light: null },
    { id: 3, e: 0, n: -400, colours: ['yellow'], shape: 'pillar', category: 'special', light: null }
  ],
  beacons: [{ id: 4, e: 60, n: 600, colours: ['green'], shape: 'pile', light: null }],
  lights: []
};
const camera = (o = {}) => {
  const c = new THREE.PerspectiveCamera(o.fov ?? 50, 16 / 9, 0.3, 32000);
  // Scene x is west, z north: she looks north from 30 m up.
  c.position.set(0, 30, 0);
  c.lookAt(0, 30, o.south ? -1000 : 1000);
  c.updateMatrixWorld(true);
  return c;
};
const view = (c, o = {}) => ({
  camera: c, dayMix: 1, visNm: 10, fogFar: 14000, restricted: false, chop: 0.3, frameDt: 0.016,
  lineOfSight: () => true, glowScale: (d) => d * 0.01, unlit: null, streamScale: 0,
  focalPx: 384 / Math.tan((c.fov / 2) * RAD), ...o
});
const build = (lite = false) => buildAids(THREE, { chart }, { glowTexture: null, lite, groundAt: () => -10 });
const drawn = (aids) => aids.group.children.filter((m) => m.isInstancedMesh && m.visible && m.name !== 'aids-wash').reduce((n, m) => n + m.count, 0);
const shown = (aids) => aids.owners.filter((o) => o.shown).map((o) => o.src.id);

test('aids: only the marks inside the view and short of the fog are laid out for drawing', () => {
  const aids = build();
  assert.equal(drawn(aids), 0, 'none before the first frame');
  aids.update(1, view(camera()));
  assert.deepEqual(shown(aids), [1, 2, 4], 'the one astern is not');
  aids.update(2, view(camera(), { fogFar: 700 }));
  assert.deepEqual(shown(aids), [1, 4], 'nor the one past the fog');
  aids.update(3, view(camera({ south: true })));
  assert.deepEqual(shown(aids), [3]);
  aids.dispose();
});

test('aids: the parts too small to see are left out, and the binoculars bring them back', () => {
  const aids = build(), at = (z, fov) => {
    const c = camera({ fov });
    c.position.z = z;
    c.updateMatrixWorld(true);
    aids.update(1, view(c, { fogFar: 2500 }));
    assert.deepEqual(shown(aids), z > -400 ? [1, 4] : [1, 3, 4]);
    return drawn(aids);
  };
  // From 2 km off by eye, then at 8x, then with the naked eye close to two of the three.
  const far = at(-1600), glasses = at(-1600, 6), close = at(300);
  assert.ok(far > 0 && glasses > far * 1.5, `${far} parts by eye, ${glasses} in the binoculars`);
  assert.ok(close > far * 0.8, `${close} parts of two marks close to, ${far} of three far off`);
  aids.dispose();
});

test('aids: what is drawn is each part in its place and its colour, whichever others are drawn', () => {
  const aids = build(), m = new THREE.Matrix4(), c = new THREE.Color(), p = new THREE.Vector3();
  const partsOf = (id) => {
    // The beacon's parts lie round its own foot (x = −60, z = 600), in green, steel or concrete, never the buoys' red.
    const out = [];
    for (const mesh of aids.group.children) {
      if (!mesh.isInstancedMesh || !mesh.visible || mesh.name === 'aids-wash') continue;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m); mesh.getColorAt(i, c); p.setFromMatrixPosition(m);
        const o = aids.owners.find((x) => x.src.id === id);
        if (Math.hypot(p.x + o.e, p.z - o.n) < 3) out.push(`${mesh.name} ${p.x.toFixed(1)} ${p.z.toFixed(1)} ${c.getHexString()}`);
      }
    }
    return out.sort();
  };
  aids.update(1, view(camera(), { chop: 0 }));
  const all = partsOf(4);
  assert.ok(all.length >= 4, `${all.length} parts`);
  // The red buoy ahead of it in the buffers gone from the view: the beacon's parts are the same ones.
  const c2 = camera();
  c2.position.set(0, 30, 420);
  c2.lookAt(-60, 30, 600);
  c2.updateMatrixWorld(true);
  aids.update(2, view(c2, { chop: 0 }));
  assert.deepEqual(shown(aids).includes(1), false);
  const now = partsOf(4);
  assert.ok(all.every((x) => now.includes(x)), 'the same parts, places and colours');
  aids.dispose();
});

test('aids: the cone test is on the safe side, and a part counts by its breadth and height', () => {
  const f = { x: 0, y: 0, z: 1 }, half = 40 * RAD, cos = Math.cos(half), sin = Math.sin(half);
  assert.equal(inView(0, 0, 1000, f, cos, sin, 5, 2000), true);
  assert.equal(inView(0, 0, -1000, f, cos, sin, 5, 2000), false);
  assert.equal(inView(0, 0, -3, f, cos, sin, 5, 2000), true, 'she is alongside it');
  assert.equal(inView(0, 0, 2100, f, cos, sin, 5, 2000), false);
  // On the cone's side, a mark that reaches into it is drawn; one just outside is not.
  const edge = 1000 * Math.tan(half);
  assert.equal(inView(edge + 5, 0, 1000, f, cos, sin, 5, 5000), true);
  assert.equal(inView(edge + 20, 0, 1000, f, cos, sin, 5, 5000), false);
  assert.ok(partSize('box', 0.035, 3, 0.035) < 0.35, 'a ladder rail');
  assert.ok(partSize('cyl', 1.3, 1.05, 1.3) > 1.6, 'a float');
  assert.ok(partSize('ring', 1.3, 1.3, 1.3) < 0.7, 'a rub rail');
  assert.ok(PART_MIN_PX < 0.5);
});
