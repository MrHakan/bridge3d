// The wheelhouse's light and fittings (js/cabin-light.js, js/cabin-fittings.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { CABIN_DEPTH, cabinDepth, cabinDepthShader } from '../js/cabin-light.js';
import { paintSheet, SHEET } from '../js/cabin-fittings.js';
import { buildWheelhouse } from '../js/wheelhouse3d.js';
import { makeShipSpec, mulberry32 } from '../js/colreg/sim-core.js';
import { OWN_SHIPS } from '../js/fleet.js';

/** A canvas and its 2D context that take any call, and count the calls. */
function canvasShim() {
  const calls = {};
  const c = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => { calls[k] = (calls[k] ?? 0) + 1; if (k === 'arc' || k === 'moveTo' || k === 'lineTo') assert.ok(a.every(Number.isFinite), `${k}(${a})`); }), set: (o, k, v) => { o[k] = v; return true; } });
  return { calls, c, document: { createElement: () => ({ width: 0, height: 0, getContext: () => c }) } };
}

test('what stands in the cabin has a near plane at 0.1 m and lies in front of everything the camera shows beyond 1.1 m', () => {
  const camera = new THREE.PerspectiveCamera(60, 1.5, 1, 32000);
  const outside = (v) => { const p = new THREE.Vector4(0, 0, -v, 1).applyMatrix4(camera.projectionMatrix); return p.z / p.w; };
  // As the shader has it: affine in w, the distance ahead.
  const { near, share } = CABIN_DEPTH, inside = (v) => (v * (2 * share - 1) - 2 * near * share) / v;
  assert.ok(Math.abs(inside(near) + 1) < 1e-12, 'the near plane');
  let last = -1.0001;
  for (let v = near; v < 60; v *= 1.1) { const z = inside(v); assert.ok(z > last && z < outside(1.12), `${v.toFixed(2)} m: ${z}`); last = z; }
  const src = cabinDepthShader('void main() { gl_Position = vec4(0.0); }');
  assert.match(src, /gl_Position\.z = gl_Position\.w \* -0\.8000 - 0\.0200;/);
  assert.throws(() => cabinDepthShader('void main() { }'));
  const m = new THREE.MeshBasicMaterial();
  assert.equal(cabinDepth(cabinDepth(m)), m);
  assert.equal(m.customProgramCacheKey().split(CABIN_DEPTH.key).length, 2, 'patched once');
});

test('the painted sheet: nothing lies on another, all of it on the sheet, with a chart, a poor one or none', () => {
  const all = Object.entries(SHEET).filter(([k]) => k !== 'size');
  for (const [k, [x, y, w, h]] of all) {
    assert.ok(x >= 0 && y >= 0 && x + w <= SHEET.size && y + h <= SHEET.size, k);
    for (const [j, [u, v, p, q]] of all) if (j > k) assert.ok(x + w <= u || u + p <= x || y + h <= v || v + q <= y, `${k} and ${j}`);
  }
  for (const chart of [null, {}, { land: [], bounds: null }, { land: [[0, 0, 100, 0, 50, 80]], bounds: { e0: -500, e1: 500, n0: -900, n1: 900 }, soundings: [[1, 2, 3]], axis: [[0, 0], [10, 400]] }]) {
    const { c, calls } = canvasShim();
    paintSheet(c, chart);
    assert.equal(calls.save, calls.restore);
    assert.ok(calls.fillText > 60);
  }
});

test('a merchant wheelhouse: its fittings within it, two draw calls more in Full, none of them in Lite', () => {
  const was = globalThis.document;
  globalThis.document = canvasShim().document;
  try {
    for (const id of ['container', 'coaster', 'tug', 'ferry', 'cruise']) {
      const spec = makeShipSpec(id, mulberry32(3), { L: OWN_SHIPS[id].L, B: OWN_SHIPS[id].B });
      const full = buildWheelhouse(THREE, spec, [0, 20, 0], false), lite = buildWheelhouse(THREE, spec, [0, 20, 0], true);
      const letters = full.group.getObjectByName('cabin-letters'), lamps = full.group.getObjectByName('cabin-lamps');
      assert.ok(letters && lamps && !lite.group.getObjectByName('cabin-letters'), id);
      const w = full.glass.halfW, box = new THREE.Box3();
      for (const m of [letters, lamps]) {
        m.geometry.computeBoundingBox();
        box.copy(m.geometry.boundingBox);
        assert.ok(box.min.x > -w && box.max.x < w && box.min.y > -1.66 && box.max.y < 0.98 && box.max.z < full.glass.z, `${id}: ${JSON.stringify(box)}`);
        // Each is read from inside: its face looks towards the middle of the cabin.
        const P = m.geometry.attributes.position, N = m.geometry.attributes.normal;
        for (let i = 0; i < P.count; i += 4) assert.ok(N.getX(i) * -P.getX(i) + N.getY(i) * -P.getY(i) + N.getZ(i) * (-1 - P.getZ(i)) > 0, `${id} ${m.name} ${i / 4}`);
      }
      // By night the lamps are dimmed and the displays throw their light; by day neither.
      const sun = { dir: new THREE.Vector3(0, 0.5, 1).normalize(), color: new THREE.Color(1, 1, 1), horizon: new THREE.Color(0.4, 0.6, 0.8), zenith: new THREE.Color(0, 0.2, 0.5), dull: 0 };
      full.group.updateMatrixWorld(true);
      full.update(0, { heading: 0 }, 0, null, sun);
      const night = lamps.material.color.r;
      full.update(1, { heading: 0 }, 1, null, sun);
      assert.ok(night < 0.5 && lamps.material.color.r === 1);
      full.dispose();
      lite.dispose();
    }
  } finally { globalThis.document = was; }
});
