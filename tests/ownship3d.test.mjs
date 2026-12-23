// Near-deck builds for every own ship: triangle budgets, draw calls, eye clearance and SOLAS V/22 sightlines.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { makeShipSpec, mulberry32 } from '../js/colreg/sim-core.js';
import { buildShip, createShipMaterials } from '../js/colreg/ship-models.js';
import { buildOwnShip, NEAR_DECKS } from '../js/ownship3d.js';
import { landingArea, HELI_D } from '../js/helideck.js';
import { winchArea } from '../js/heli3d.js';
import { buildWheelhouse } from '../js/wheelhouse3d.js';
import { consoleDisplays, DISPLAY } from '../js/console-displays.js';

const NEW_SHIPS = ['bulk', 'lng', 'cruise', 'trawler', 'pilot', 'motorboat'];

// Minimal 2D canvas shim so containerMaterial and wheelhouse repeaters build in Node without a DOM.
function withMockCanvas(fn) {
  const prev = globalThis.document;
  globalThis.document = {
    createElement() {
      return {
        width: 0, height: 0,
        getContext() {
          return { scale() {}, setTransform() {}, fillRect() {}, fillText() {}, fillStyle: '', font: '', textAlign: '' };
        }
      };
    }
  };
  try { return fn(); } finally { globalThis.document = prev; }
}

function stats(group) {
  let tris = 0, meshes = 0;
  group.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
  });
  return { tris, meshes };
}

test('NEAR_DECKS covers every own ship in the fleet', () => {
  for (const id of Object.keys(OWN_SHIPS)) {
    assert.ok(NEAR_DECKS.has(id), `${id} is in NEAR_DECKS`);
  }
  assert.equal(NEAR_DECKS.size, Object.keys(OWN_SHIPS).length);
});

test('every own ship near deck stays within Full and Lite triangle budgets and material count', () => withMockCanvas(() => {
  const materials = createShipMaterials(THREE);
  try {
    // Measure the container and tanker baselines directly.
    const measure = (id, lite) => {
      const spec = makeShipSpec(id, mulberry32(3), { L: OWN_SHIPS[id].L });
      const built = buildShip(THREE, spec, materials);
      const near = buildOwnShip(THREE, spec, built.mounts, lite);
      const res = stats(near.group);
      near.dispose();
      built.dispose();
      return res;
    };
    const maxFull = Math.max(measure('container', false).tris, measure('tanker', false).tris);
    const maxLite = Math.max(measure('container', true).tris, measure('tanker', true).tris);

    for (const id of NEW_SHIPS) {
      const full = measure(id, false);
      const lite = measure(id, true);
      assert.ok(full.meshes >= 1 && full.meshes <= 2, `${id} full meshes ${full.meshes}`);
      assert.ok(lite.meshes >= 1 && lite.meshes <= 2, `${id} lite meshes ${lite.meshes}`);
      assert.ok(full.tris >= 3000 && full.tris <= maxFull, `${id} full triangles ${full.tris} (baseline max ${maxFull})`);
      assert.ok(lite.tris >= 1500 && lite.tris <= maxLite, `${id} lite triangles ${lite.tris} (baseline max ${maxLite})`);
      assert.ok(lite.tris < full.tris, `${id} lite (${lite.tris}) < full (${full.tris})`);
    }
  } finally {
    materials.dispose();
  }
}));

test('no near-deck vertex lies inside a 1 m sphere round the conning eye', () => withMockCanvas(() => {
  const materials = createShipMaterials(THREE);
  const v = new THREE.Vector3();
  try {
    for (const id of Object.keys(OWN_SHIPS)) {
      const spec = makeShipSpec(id, mulberry32(3), { L: OWN_SHIPS[id].L });
      const built = buildShip(THREE, spec, materials);
      const eye = new THREE.Vector3(...built.mounts.eye);
      for (const lite of [false, true]) {
        const near = buildOwnShip(THREE, spec, built.mounts, lite);
        let minD = Infinity;
        near.group.traverse((o) => {
          if (!o.isMesh) return;
          const pos = o.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            const d = v.distanceTo(eye);
            if (d < minD) minD = d;
          }
        });
        assert.ok(minD >= 1.0, `${id} (lite=${lite}): closest vertex to eye is ${minD.toFixed(3)} m (< 1 m)`);
        near.dispose();
      }
      built.dispose();
    }
  } finally {
    materials.dispose();
  }
}));

test('SOLAS V/22 sightline from the eye to min(2L, 500 m) ahead of the bow and at ±10° clears the near deck', () => withMockCanvas(() => {
  const materials = createShipMaterials(THREE);
  const ray = new THREE.Raycaster();
  try {
    for (const id of NEW_SHIPS) {
      const spec = makeShipSpec(id, mulberry32(3), { L: OWN_SHIPS[id].L });
      const built = buildShip(THREE, spec, materials);
      const eye = new THREE.Vector3(...built.mounts.eye);
      const blind = Math.min(2 * spec.L, 500);
      const targetZ = spec.L / 2 + blind;
      const distZ = targetZ - eye.z;
      const fwdMast = built.mounts.mastheadFwd;
      const hasForwardMast = !!(fwdMast && fwdMast[2] > eye.z + 5);

      for (const lite of [false, true]) {
        const near = buildOwnShip(THREE, spec, built.mounts, lite);
        near.group.updateMatrixWorld(true);
        for (const deg of [-10, -2, 0, 2, 10]) {
          const target = new THREE.Vector3(Math.tan((deg * Math.PI) / 180) * distZ, 0, targetZ);
          const dir = target.clone().sub(eye);
          const len = dir.length();
          dir.divideScalar(len);
          ray.set(eye, dir);
          ray.near = 0.01;
          ray.far = len;
          const hits = ray.intersectObject(near.group, true);
          if (deg === 0 && hasForwardMast && hits.length) {
            // SOLAS V/22 permits a narrow (< 2°) centreline foremast pole; verify no cargo/dome/hull is hit.
            for (const h of hits) {
              assert.ok(
                Math.abs(h.point.z - fwdMast[2]) < 1.2 && Math.abs(h.point.x) < 0.6,
                `${id} (lite=${lite}) 0° hit non-mast geometry at (${h.point.x.toFixed(2)}, ${h.point.y.toFixed(2)}, ${h.point.z.toFixed(2)})`
              );
            }
          } else {
            assert.equal(
              hits.length, 0,
              `${id} (lite=${lite}) ${deg}° ray hit near deck at ${hits[0] ? hits[0].point.toArray().map((n) => n.toFixed(2)).join(', ') : ''}`
            );
          }
        }
        near.dispose();
      }
      built.dispose();
    }
  } finally {
    materials.dispose();
  }
}));

test('small-craft wheelhouses fit within their boats and Lite reduces geometry', () => withMockCanvas(() => {
  const materials = createShipMaterials(THREE);
  try {
    for (const id of ['trawler', 'pilot', 'motorboat']) {
      const spec = makeShipSpec(id, mulberry32(3), { L: OWN_SHIPS[id].L });
      const built = buildShip(THREE, spec, materials);
      const full = buildWheelhouse(THREE, spec, built.mounts.eye, false);
      const lite = buildWheelhouse(THREE, spec, built.mounts.eye, true);
      const box = new THREE.Box3().setFromObject(full.group);
      const size = new THREE.Vector3();
      box.getSize(size);
      assert.ok(size.x <= spec.B + 0.2, `${id} wheelhouse width ${size.x.toFixed(2)} m fits beam ${spec.B} m`);
      assert.ok(stats(lite.group).tris < stats(full.group).tris, `${id} wheelhouse lite < full`);
      full.dispose();
      lite.dispose();
      built.dispose();
    }
  } finally {
    materials.dispose();
  }
}));

test('the console displays: the ECDIS to port and the radar to starboard, the stations\' pictures copied when due', () => {
  const drawn = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : k === 'drawImage' ? (src) => drawn.push(src.id) : () => {}),
    set: (o, k, v) => { o[k] = v; return true; }
  });
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    for (const lite of [false, true]) {
      drawn.length = 0;
      const d = consoleDisplays(THREE, lite);
      const pos = d.mesh.geometry.attributes.position, index = d.mesh.geometry.index;
      // A clear sightline down the centre; the ECDIS's texture (the first material) on the console's -x,
      // which the console's half turn puts to port, the radar's on +x.
      assert.deepEqual(d.mesh.geometry.groups.map((g) => [g.start, g.count, g.materialIndex]), [[0, 6, 0], [6, 6, 1]]);
      for (let k = 0; k < index.count; k++) {
        const x = pos.getX(index.getX(k));
        assert.ok(Math.abs(x) >= DISPLAY.inner - 1e-6 && Math.abs(x) <= DISPLAY.outer + 1e-6, `vertex x ${x}`);
        assert.ok(k < 6 ? x < 0 : x > 0, `index ${k} on its own display`);
      }
      assert.deepEqual(d.sizes, lite ? [512, 512] : [1024, 1024]);
      let asked = 0;
      const feed = () => {
        asked++;
        return { ecdis: { id: 'ecdis', width: 900, height: 600 }, radar: { id: 'radar', width: 640, height: 700 }, hdg: 10, cog: 12, sog: 9, stw: 9.2, depth: null, range: '6', rings: '1', mode: 'H UP', tracks: 2 };
      };
      const ship = { heading: 10 };
      const step = lite ? 0.4 : 0.2;
      // Both at first; then in turn, each once a step, so that no frame uploads both.
      for (const t of [0, step / 4, step / 2 + 0.01, step * 0.75, step + 0.02]) d.update(1, ship, t, feed);
      assert.equal(asked, 3, 'the feed asked only when a repaint is due');
      assert.deepEqual(drawn, ['ecdis', 'radar', 'radar', 'ecdis']);
      // Without a feed (no stations yet) the faces still paint, and leave out the pictures.
      d.update(0.2, ship, 5);
      assert.equal(drawn.length, 4);
      // A close-up on the radar: its texture twice the size, painted at once, the ECDIS's left alone.
      d.setDetail('radar');
      assert.equal(d.detail, 'radar');
      assert.deepEqual(d.sizes, lite ? [512, 1024] : [1024, 2048]);
      d.update(1, ship, 5.01, feed);
      assert.deepEqual(drawn.slice(4), ['radar']);
      d.update(1, ship, 5.5, feed);
      assert.deepEqual(drawn.slice(5), ['radar'], 'the ECDIS left alone meanwhile');
      d.setDetail('ecdis');
      assert.deepEqual(d.sizes, lite ? [1024, 512] : [2048, 1024]);
      d.update(1, ship, 6, feed);
      assert.deepEqual(drawn.slice(6), ['ecdis', 'radar'], 'the radar, back to its size (blank), painted once');
      d.update(1, ship, 6.5, feed);
      assert.deepEqual(drawn.slice(8), ['ecdis']);
      // Paused, with none looked at: each once a second.
      d.setDetail(null);
      const held = () => ({ ...feed(), paused: true }), n0 = drawn.length;
      for (let t = 7; t < 11; t += 0.05) d.update(1, ship, t, held);
      assert.ok(drawn.length - n0 >= 7 && drawn.length - n0 <= 10, `${drawn.length - n0} pictures in 4 s of a paused run`);
      d.setDetail('nothing');
      assert.equal(d.detail, null);
      assert.deepEqual(d.sizes, lite ? [512, 512] : [1024, 1024]);
      d.dispose();
    }
  } finally { globalThis.document = prev; }
});

test('the console ECDIS: the route to the next waypoint where the notice was, the XTD over its limit in caution', () => {
  const texts = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : k === 'fillText' ? (t) => texts.push({ t: String(t), c: o.fillStyle }) : () => {}),
    set: (o, k, v) => { o[k] = v; return true; }
  });
  const prev = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
    const d = consoleDisplays(THREE, false);
    const base = { ecdis: null, radar: null, hdg: 10, cog: 12, sog: 9, stw: 9.2, depth: 31.4, range: '6', rings: '1', mode: 'H UP', tracks: 0 };
    const route = { no: 3, of: 7, name: 'Kadikoy anchorage', dist: 4.21 * 1852, ttg: 23 * 60 + 5, xtd: -140, limit: 100, cts: 47.4, next: 92, end: false };
    d.update(1, { heading: 10 }, 0, () => ({ ...base, route }));
    const all = texts.map((x) => x.t);
    assert.ok(!all.some((t) => /NOT FOR NAVIGATION/.test(t)), 'no notice');
    for (const want of ['CTS 047°   NEXT 092°', 'WPT 3/7', 'KADIKOY…', '4.21', 'NM', '23:05', 'm P', 'DEPTH', '31.4']) assert.ok(all.includes(want), `${want} in ${all.join(' | ')}`);
    const xtd = texts.find((x) => x.t === '140');
    assert.ok(xtd && xtd.c !== texts.find((x) => x.t === '23:05').c, 'the XTD over its limit in another colour');
    // No route: said so, and the boxes starred; an hour and more to go as h:mm:ss.
    texts.length = 0;
    // (The two displays take turns: both are painted within 0.2 s.)
    for (const at of [5, 5.15]) d.update(1, { heading: 10 }, at, () => ({ ...base, route: null }));
    assert.ok(texts.some((x) => x.t === 'NO ROUTE MONITORED'));
    texts.length = 0;
    for (const at of [10, 10.15]) d.update(1, { heading: 10 }, at, () => ({ ...base, route: { ...route, ttg: 3 * 3600 + 62, xtd: 20, end: true } }));
    assert.ok(texts.some((x) => x.t === '3:01:02') && texts.some((x) => x.t === 'ROUTE END'));
    d.dispose();
  } finally {
    globalThis.document = prev;
  }
});

test('the Suezmax tanker\'s landing area from her bridge: clear, open at the side, in the port bow of midships', () => withMockCanvas(() => {
  const materials = createShipMaterials(THREE), build = (L) => {
    const spec = makeShipSpec('tanker', mulberry32(3), { L }), built = buildShip(THREE, spec, materials);
    return { spec, built, near: buildOwnShip(THREE, spec, built.mounts, false) };
  };
  const { spec, built, near } = build(OWN_SHIPS.tanker.L), { deck } = near, area = deck.landing;
  assert.ok(area.x > 0 && area.z > spec.L * 0.2 && area.z < spec.L * 0.3);
  assert.ok(Math.abs(area.x + HELI_D / 2 - deck.halfAt(area.z)) < 0.2, 'out to her side');
  const p = [0, 1, 2].map(() => new THREE.Vector3());
  near.group.traverse((o) => {
    if (!o.isMesh) return;
    const P = o.geometry.attributes.position, I = o.geometry.index;
    for (let i = 0; i < I.count; i += 3) {
      p.forEach((v, k) => v.fromBufferAttribute(P, I.getX(i + k)));
      if (Math.min(...p.map((v) => Math.abs(v.z - area.z))) > 40) continue;
      for (let a = 0; a <= 10; a++) for (let b = 0; a + b <= 10; b++) {
        const c = 10 - a - b, at = (k) => (p[0][k] * a + p[1][k] * b + p[2][k] * c) / 10, x = at('x'), z = at('z'), h = at('y') - deck.at(x, z);
        if (h > 0.07 && Math.abs(x) < deck.halfAt(z) - 0.02) {
          assert.ok(!area.covers(x, z, -0.05, area.clear), `${h.toFixed(2)} m high in the clear zone at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          assert.ok(h < 0.25 || !area.covers(x, z, -0.05), `${h.toFixed(2)} m high in the manoeuvring zone at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        }
      }
    }
  });
  const w = winchArea(spec, built.mounts.eye[2], deck);
  assert.ok(w.landing && w.x === area.x && w.z === area.z && Math.abs(w.y - deck.at(w.x, w.z)) < 0.06);
  const small = build(180);
  assert.equal(small.near.deck.landing, null);
  for (const s of [near, built, small.near, small.built, materials]) s.dispose();
}));

test('the landing area moves what would stand in it to its nearest edge, and paints 18, H and its circles in their own size', () => {
  const area = landingArea(24, 60), z = area.settle(area.x, 58);
  assert.ok(z < 60 - area.outer.r && !area.covers(area.x, z));
  assert.equal(area.settle(-20, 58), 58);
  for (const scale of [1, 1.5]) {
    const a = landingArea(24 / scale, 60 / scale, { scale }), quads = a.paint(), white = quads.filter((q) => q.color === 0xeeeee8 && q.up === 1).flatMap((q) => q.p);
    const span = (k) => (Math.max(...white.map((p) => p[k])) - Math.min(...white.map((p) => p[k]))) * scale;
    assert.ok(Math.abs(span(0) - 4) < 1e-6 && Math.abs(span(1) - 3) < 1e-6, 'an H 4 m by 3 m');
    for (const { p } of quads) {
      const area2 = (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]);
      assert.ok(area2 > -1e-9, 'face up');
    }
  }
});
