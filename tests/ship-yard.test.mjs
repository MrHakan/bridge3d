// What is built on the page instead of loaded: ships (js/ship-yard.js, js/yard/), the wheelhouse's devices (js/cabin-devices.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.min.js';
import { buildYardShip, YARD_SHIPS, LARGE } from '../js/ship-yard.js';
import { landingArea, LANDING_AT, LANDING_FROM_M, HELI_D } from '../js/helideck.js';
import { YARD, lines } from '../js/yard/kit.js';
import { buildDevice, DEVICES } from '../js/cabin-devices.js';
import { KIND } from '../js/cabin-light.js';
import { makeShipSpec, mulberry32 } from '../js/colreg/sim-core.js';
import { buildShip, createShipMaterials } from '../js/colreg/ship-models.js';

const manifest = JSON.parse(readFileSync(new URL('../models/manifest.json', import.meta.url), 'utf8'));
const made = new Map();
const ship = (key) => made.get(key) ?? made.set(key, buildYardShip(THREE, key)).get(key);

test('every ship the model list has built here has her plans, and stands in for a model of her size', () => {
  const built = manifest.filter((e) => e.built && e.group === 'ships');
  assert.ok(built.length > 0);
  for (const e of built) {
    assert.ok(YARD_SHIPS.includes(e.key), e.key);
    const s = ship(e.key), box = s.geometry.boundingBox;
    assert.ok(Math.abs(s.lengthM / s.widthM - e.lengthM / e.widthM) < 0.6, `${e.key}: ${s.lengthM} x ${s.widthM}`);
    assert.ok(box.max.z - box.min.z < s.lengthM * 1.08 && box.max.z - box.min.z > s.lengthM * 0.95, `${e.key}: ${box.max.z - box.min.z} m long`);
    assert.ok(box.min.y < 0 && box.max.y > s.top, e.key);
  }
  assert.throws(() => buildYardShip(THREE, 'raft'), RangeError);
});

test('sound geometry: finite, wound the way its normals say, the topsides outward, within its budget, the same each time', () => {
  for (const [key, large] of [...YARD_SHIPS.map((k) => [k, false]), ...Object.keys(LARGE).map((k) => [k, true])]) {
    const { geometry: g, triangles } = large ? buildYardShip(THREE, key, true) : ship(key), P = g.attributes.position, N = g.attributes.normal, Y = g.attributes.aYard, I = g.index;
    for (const name of ['position', 'normal', 'color', 'uv', 'aYard']) { assert.equal(g.attributes[name].count, P.count); for (const v of g.attributes[name].array) if (!Number.isFinite(v)) assert.fail(`${key}: ${name}`); }
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    let against = 0, inward = 0, hull = 0;
    for (let i = 0; i < I.count; i += 3) {
      const k = I.getX(i);
      a.fromBufferAttribute(P, k); b.fromBufferAttribute(P, I.getX(i + 1)).sub(a); c.fromBufferAttribute(P, I.getX(i + 2)).sub(a);
      b.cross(c);
      const area = b.length() / 2;
      b.normalize();
      // (But for slivers, where a corner's faces run out.)
      if (area > 0.02 && b.dot(n.fromBufferAttribute(N, k)) < -0.2) against++;
      if (Y.getX(k) === YARD.hull && Math.abs(b.x) > 0.4) { hull++; if (b.x * a.x < 0) inward++; }
    }
    assert.ok(against === 0, `${key}: ${against} faces against their own normal`);
    assert.ok(inward <= hull * 0.01, `${key}: ${inward} of ${hull} hull faces look inward`);
    // What is thin comes last: from far off she is drawn without it, and is still a ship.
    assert.ok(g.userData.far % 3 === 0 && g.userData.far < I.count && g.userData.far > I.count * 0.55, `${key}: ${g.userData.far} of ${I.count} from far off`);
    assert.ok(triangles > 1500 && triangles < 20500, `${key}: ${triangles} triangles`);
    for (let i = 0; i < Y.count; i++) assert.ok(Y.getX(i) >= 0 && Y.getX(i) <= 6 && Y.getY(i) > 0 && Y.getY(i) <= 1, `${key}: kind ${Y.getX(i)}, shade ${Y.getY(i)}`);
    assert.deepEqual(buildYardShip(THREE, key, large).geometry.attributes.position.array, P.array, `${key}: another ship the second time`);
  }
});

test('a Suezmax tanker\'s landing area: its measures, and nothing in the way of a helicopter on it', () => {
  assert.deepEqual({ ...LARGE }, { tanker: LANDING_FROM_M });
  const scale = 274 / 180, f = lines({ L: 180, B: 32.4, fb: 6.3 }), area = landingArea(f.breadth(180 * LANDING_AT, 6.3) - 0.18, 180 * LANDING_AT, { scale });
  // ICS Guide to Helicopter/Ship Operations, fig. 2.1: D across, 1.5D and 2D at the rail.
  assert.ok(Math.abs(area.clear.r * 2 * scale - HELI_D) < 1e-9);
  const rail = area.x + area.D / 2 - 1e-6;
  assert.ok(Math.abs(area.reach(rail, area.clear) * 2 * scale - 1.5 * HELI_D) < 0.01);
  assert.ok(Math.abs(area.reach(rail) * 2 * scale - 2 * HELI_D) < 0.01);
  const over = (geometry, what, limit) => {
    // Each face's own spots, not its corners only: a pipe across has none of them there.
    const P = geometry.attributes.position, I = geometry.index, p = [0, 1, 2].map(() => new THREE.Vector3());
    let worst = 0;
    for (let i = 0; i < I.count; i += 3) {
      p.forEach((v, k) => v.fromBufferAttribute(P, I.getX(i + k)));
      if (Math.max(...p.map((v) => v.y)) < 6.3 + limit || Math.min(...p.map((v) => Math.abs(v.z - area.z))) > 40) continue;
      for (let a = 0; a <= 12; a++) for (let b = 0; a + b <= 12; b++) {
        const c = 12 - a - b, at = (k) => (p[0][k] * a + p[1][k] * b + p[2][k] * c) / 12;
        if (at('y') > 6.3 + limit && area.covers(at('x'), at('z'), -0.02, what)) worst = Math.max(worst, at('y') - 6.3);
      }
    }
    return worst * scale;
  };
  const large = buildYardShip(THREE, 'tanker', true).geometry;
  assert.equal(over(large, area.clear, 0.035), 0, 'clear zone');
  assert.equal(over(large, area.outer, 0.25 / scale), 0, 'manoeuvring zone');
  assert.ok(over(ship('tanker').geometry, area.clear, 0.035) > 1, 'a smaller tanker has her gear there');
});

test('her lights stand on her: something of hers within reach of each masthead light, sidelight and stern light', () => {
  const doc = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({}) }) };
  const materials = createShipMaterials(THREE);
  try {
    for (const key of YARD_SHIPS) {
      const s = ship(key), spec = makeShipSpec(key, mulberry32(3), { L: s.lengthM }), { mounts, dispose } = buildShip(THREE, spec, materials), P = s.geometry.attributes.position;
      const near = ([x, y, z]) => { let d = Infinity; for (let i = 0; i < P.count; i++) d = Math.min(d, Math.hypot(P.getX(i) * spec.B / s.widthM - x, P.getY(i) - y, P.getZ(i) - z)); return d; };
      const reach = Math.max(1.6, s.lengthM * 0.022);
      for (const [name, at] of [['masthead forward', mounts.mastheadFwd], ['masthead aft', mounts.mastheadAft], ['stern', mounts.stern], ['port side', mounts.side && [mounts.side.x, mounts.side.y, mounts.side.z]]]) {
        if (at) assert.ok(near(at) < reach, `${key}, ${name}: ${near(at).toFixed(2)} m from anything`);
      }
      dispose();
    }
  } finally { materials.dispose(); globalThis.document = doc; }
});

test('a merchant hull\'s lines: full amidships, fine at the water forward, flared over it, drawn in aft', () => {
  const f = lines({ L: 220, B: 30.8, fb: 8.1 });
  assert.ok(Math.abs(f.breadth(0, 1) - 15.4) < 0.05 && Math.abs(f.breadth(0, 8) - 15.4) < 0.05);
  for (const z of [80, 95, 104]) assert.ok(f.breadth(z, 9) > f.breadth(z, 0.5) + 0.5, `flare at ${z}`);
  assert.ok(f.breadth(f.stem(0), 0) < 0.01 && f.breadth(-109, 8) > 11 && f.stem(8) > f.stem(0));
  assert.ok(f.deck(105) > f.deck(0) + 2 && f.top(105) > f.deck(105) + 1);
});

test('the wheelhouse\'s devices: each where the model list has it built here, its size, on the deck, and of known stuff', () => {
  assert.deepEqual(manifest.filter((e) => e.built && e.group === 'bridge').map((e) => e.key).sort(), [...DEVICES].sort());
  for (const key of DEVICES) {
    const { geometry: g, triangles } = buildDevice(THREE, key), e = manifest.find((m) => m.key === key), size = g.boundingBox.getSize(new THREE.Vector3());
    for (const [name, is, was] of [['long', size.z, e.lengthM], ['wide', size.x, e.widthM], ['high', size.y, e.heightM]]) assert.ok(Math.abs(is - was) < 0.09, `${key}: ${is.toFixed(2)} m ${name}, ${was} on the list`);
    assert.ok(Math.abs(g.boundingBox.min.y) < 0.012, `${key} stands at ${g.boundingBox.min.y}`);
    assert.ok(triangles > 2000 && triangles < 7000, `${key}: ${triangles} triangles`);
    const kinds = new Set(Object.values(KIND));
    for (const k of g.attributes.aKind.array) assert.ok(kinds.has(k), `${key}: kind ${k}`);
    for (const name of ['position', 'normal', 'color']) for (const v of g.attributes[name].array) if (!Number.isFinite(v)) assert.fail(`${key}: ${name}`);
  }
  // The chart and the sextant lie on the table's top.
  const P = buildDevice(THREE, 'chart_table').geometry.attributes.position;
  let top = 0;
  for (let i = 0; i < P.count; i++) if (Math.abs(P.getX(i)) < 0.8 && Math.abs(P.getZ(i)) < 0.44 && P.getY(i) < 0.94) top = Math.max(top, P.getY(i));
  assert.ok(Math.abs(top - 0.93) < 0.006, `top at ${top}`);
  assert.equal(buildDevice(THREE, 'samovar'), null);
});
