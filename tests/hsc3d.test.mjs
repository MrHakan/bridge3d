// Procedural high-speed craft (HSC): triangle budgets, dimensions, draw calls and COLREG mounts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.min.js';
import { buildHsc } from '../js/hsc3d.js';
import { buildShip, createShipMaterials } from '../js/colreg/ship-models.js';
import { makeShipSpec, mountLights, mulberry32 } from '../js/colreg/sim-core.js';

const rules = JSON.parse(readFileSync(new URL('../data/colreg-rules.json', import.meta.url), 'utf8'));
const entry50 = rules.entries.find((e) => e.id === 'power-50m-and-over');

function triangleCount(group) {
  let tris = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  });
  return tris;
}

function drawCalls(group) {
  let n = 0;
  group.traverse((o) => { if (o.isMesh) n++; });
  return n;
}

function bboxSize(group) {
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  box.getSize(size);
  return { box, size };
}

test('buildHsc stays within Full (<= 1300) and Lite (<= 750) triangle budgets and <= 2 draw calls for L 80 and 100', () => {
  const materials = createShipMaterials(THREE);
  try {
    for (const L of [80, 86, 100]) {
      const spec = { type: 'ferry', L, B: Math.round((L / 3.6) * 10) / 10, D: 7.4, T: 3.2, seed: L };
      const full = buildHsc(THREE, spec, materials, { lite: false });
      const lite = buildHsc(THREE, spec, materials, { lite: true });
      const fullTris = triangleCount(full.group);
      const liteTris = triangleCount(lite.group);
      assert.ok(fullTris > 200 && fullTris <= 1300, `L=${L} full triangles ${fullTris} (budget <= 1300)`);
      assert.ok(liteTris > 150 && liteTris <= 750, `L=${L} lite triangles ${liteTris} (budget <= 750)`);
      assert.ok(liteTris < fullTris, `L=${L} lite (${liteTris}) < full (${fullTris})`);
      assert.ok(drawCalls(full.group) <= 2, `L=${L} full draw calls ${drawCalls(full.group)}`);
      assert.ok(drawCalls(lite.group) <= 2, `L=${L} lite draw calls ${drawCalls(lite.group)}`);
      full.dispose();
      lite.dispose();
    }
  } finally {
    materials.dispose();
  }
});

test('no wall or frame lies within 0.3 m of a cabin window, so nothing shows through the glass', () => {
  const materials = createShipMaterials(THREE);
  const ray = new THREE.Raycaster();
  const tri = new THREE.Triangle(), n = new THREE.Vector3(), p = new THREE.Vector3();
  try {
    for (const L of [80, 86, 100]) for (const lite of [false, true]) {
      const { group, dispose } = buildHsc(THREE, { type: 'ferry', L, D: 7.4, T: 3.2, seed: L }, materials, { lite });
      const [paint, glow] = ['paint', 'glow'].map((b) => group.children.find((m) => m.userData.bucket === b));
      const walls = new THREE.Mesh(paint.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const pos = glow.geometry.attributes.position, idx = glow.geometry.index;
      const count = idx ? idx.count : pos.count;
      let panes = 0;
      for (let i = 0; i < count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k));
        tri.setFromAttributeAndIndices(pos, a, b, c);
        tri.getNormal(n); tri.getMidpoint(p);
        ray.set(p.clone().addScaledVector(n, 0.3), n.clone().negate());
        ray.far = 0.6;
        const hit = ray.intersectObject(walls)[0];
        assert.ok(!hit, `L=${L} lite=${lite}: a wall ${hit && (hit.distance - 0.3).toFixed(3)} m behind the pane at ${p.toArray().map((x) => x.toFixed(1))}`);
        panes++;
      }
      assert.ok(panes >= 40, `${panes} pane triangles`);
      dispose();
    }
  } finally {
    materials.dispose();
  }
});

test('buildHsc hull length and beam match spec.L and spec.B within 3 %', () => {
  const materials = createShipMaterials(THREE);
  const rng = mulberry32(42);
  try {
    const specs = [
      { type: 'ferry', L: 80, B: 22.2, D: 7.2, T: 3.2, seed: 1 },
      { type: 'ferry', L: 86, B: 24.0, D: 7.5, T: 3.2, seed: 2 },
      { type: 'ferry', L: 100, B: 27.8, D: 8.2, T: 3.4, seed: 3 },
      makeShipSpec('ferry', rng, { L: 84 }),
      makeShipSpec('ferry', rng, { L: 96 })
    ];
    for (const spec of specs) {
      for (const lite of [false, true]) {
        const built = buildHsc(THREE, spec, materials, { lite });
        const { size } = bboxSize(built.group);
        const errL = Math.abs(size.z - spec.L) / spec.L;
        const errB = Math.abs(size.x - spec.B) / spec.B;
        assert.ok(errL <= 0.03, `L=${spec.L} lite=${lite}: got ${size.z.toFixed(2)} m (${(errL * 100).toFixed(2)} %)`);
        assert.ok(errB <= 0.03, `B=${spec.B} lite=${lite}: got ${size.x.toFixed(2)} m (${(errB * 100).toFixed(2)} %)`);
        built.dispose();
      }
    }
  } finally {
    materials.dispose();
  }
});

test('buildHsc provides every mount key of a ferry, with Rule 23(a) masthead above sidelights', () => {
  const materials = createShipMaterials(THREE);
  const rng = mulberry32(7);
  try {
    const spec = makeShipSpec('ferry', rng, { L: 90 });
    const ferry = buildShip(THREE, spec, materials);
    const hsc = buildHsc(THREE, spec, materials, { lite: false });

    const ferryKeys = Object.keys(ferry.mounts).sort();
    const hscKeys = Object.keys(hsc.mounts).sort();
    assert.deepEqual(hscKeys, ferryKeys, 'HSC mounts carry every key buildShip returns for a ferry');

    const m = hsc.mounts;
    assert.equal(m.mastheadFwd[0], 0, 'forward masthead on centreline');
    assert.ok(m.mastheadFwd[1] > m.side.y, `mastheadFwd (${m.mastheadFwd[1]}) above sidelights (${m.side.y})`);
    assert.ok(m.mastheadAft && m.mastheadAft[0] === 0 && m.mastheadAft[1] > m.mastheadFwd[1], 'after masthead higher and on centreline');
    assert.ok(m.mastheadAft[2] < m.mastheadFwd[2], 'after masthead abaft forward masthead');
    assert.ok(m.side.x > spec.B * 0.3 && m.side.x <= spec.B * 0.5, `sidelight at wheelhouse wing x=${m.side.x}`);
    assert.ok(m.stern[2] <= -spec.L / 2 + 1.5, `sternlight at transom z=${m.stern[2]}`);

    const lights = mountLights(entry50, m);
    assert.ok(lights.length === 5, `Rule 23(a) mounts 5 lights, got ${lights.length}`);
    assert.ok(lights.every((l) => !l.flashing && l.pos.every(Number.isFinite)), 'all lights finite and non-flashing (no yellow Rule 23(b) light)');

    ferry.dispose();
    hsc.dispose();
  } finally {
    materials.dispose();
  }
});
