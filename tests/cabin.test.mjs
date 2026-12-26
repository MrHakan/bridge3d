// The wheelhouse's light and fittings (js/cabin-light.js, js/cabin-fittings.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { CABIN_DEPTH, cabinDepth, cabinDepthShader } from '../js/cabin-light.js';
import { paintSheet, SHEET } from '../js/cabin-fittings.js';
import { buildWheelhouse } from '../js/wheelhouse3d.js';
import { ALARM_MONITOR_SMALL, bridgeGauges, VHF_FACE } from '../js/bridge-gauges.js';
import { createAlertManager } from '../js/bam.js';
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

test('the overhead repeaters: two draw calls in every wheelhouse, every face towards the eye, hung within the cabin and over the sightline', () => {
  const was = globalThis.document;
  globalThis.document = canvasShim().document;
  try {
    for (const id of ['container', 'coaster', 'tug', 'pilot', 'trawler', 'motorboat']) for (const lite of [false, true]) {
      const spec = makeShipSpec(id, mulberry32(3), { L: OWN_SHIPS[id]?.L, B: OWN_SHIPS[id]?.B });
      const house = buildWheelhouse(THREE, spec, [0, 20, 0], lite), face = house.group.getObjectByName('overhead-face');
      assert.ok(face, id);
      const meshes = [];
      face.parent.traverse((o) => { if (o.isMesh) meshes.push(o); });
      assert.equal(meshes.length, 2, `${id}: its cases and its faces`);
      face.parent.updateWorldMatrix(true, true);
      house.group.updateWorldMatrix(true, true);
      const eye = house.group.getWorldPosition(new THREE.Vector3()), P = face.geometry.attributes.position, tri = new THREE.Triangle(), n = new THREE.Vector3(), mid = new THREE.Vector3();
      assert.equal(P.count, 18, 'the middle and a wing either side');
      for (let i = 0; i < P.count; i += 3) {
        for (const [j, k] of ['a', 'b', 'c'].entries()) {
          tri[k].fromBufferAttribute(P, i + j).applyMatrix4(face.matrixWorld);
          assert.ok(Math.abs(tri[k].x - eye.x) < house.glass.halfW, `${id}: within her sides`);
          assert.ok(tri[k].y > eye.y + 0.1, `${id}: over the sightline`);
        }
        tri.getNormal(n);
        assert.ok(n.dot(tri.getMidpoint(mid).sub(eye)) < 0, `${id}: face ${i / 6 | 0} looks at the eye`);
      }
      house.dispose();
    }
  } finally { globalThis.document = was; }
});

test('the repeaters paint what they are fed, and with nothing fed yet', () => {
  const was = globalThis.document, words = [];
  const { c, document } = canvasShim();
  c.fillText = (s, x, y) => { assert.ok(Number.isFinite(x) && Number.isFinite(y), s); words.push(s); };
  globalThis.document = document;
  try {
    const gauges = bridgeGauges(THREE, false), ship = { heading: 5 };
    const paint = (feed) => { words.length = 0; gauges.touch(); gauges.update(0, ship, 0, feed && (() => feed)); return words.join(' | '); };
    assert.match(paint(null), /NOTHING/);
    const feed = { hdg: 5, rot: 3, rotFs: 30, rudder: 8, rudderMax: 35, helm: 10, tiller: 0, steerMode: 'hand', setHeading: 5, depth: 31, ukc: 20, windFrom: 90, windKn: 10, cog: 5, sog: 11.9, stw: 13, telegraph: 3, pending: null,
      engine: 0.5, engineOrder: 0.62, roll: -2.44, rollPeriod: 15.2, encounterPeriod: Infinity, draftFwd: 9.9, draftAft: 10.1, heel: 0.1, squat: 0.4, depthRatio: 3.14, depthClass: 'deep', time: 1,
      fog: { programme: 'way', marks: '▬', next: 92.3, sounding: true, sectors: [true, false, false, false, false, false, false, false], heard: { side: 'Fwd of stbd beam', marks: '▬', age: 8 } } };
    const shown = paint(feed);
    for (const s of ['ORDER 10 S', '11.9', '13.0', 'ORD 62%', 'OUT 50%', '2.4° P', 'ROLL 15.2s', 'ENC ∞s', '10.1', '9.9', '0.40', '3.14 DEEP', 'NEXT 93s', 'FWD OF', 'STBD BEAM', '8s AGO']) assert.ok(shown.includes(s), `${s} in ${shown}`);
    assert.match(paint({ ...feed, steerMode: 'auto', setHeading: 42 }), /AUTO 042°/);
    assert.match(paint({ ...feed, steerMode: 'nfu', tiller: -1 }), /NFU ◀/);
    gauges.dispose?.();
  } finally { globalThis.document = was; }
});

test('the console\'s VHF and poster: the channel, what is on the air, the handset lifted while she talks, her own trials once', () => {
  const was = globalThis.document, words = [];
  const { c, document } = canvasShim();
  c.fillText = (s, x, y) => { assert.ok(Number.isFinite(x) && Number.isFinite(y), s); words.push(s); };
  globalThis.document = document;
  try {
    const spec = makeShipSpec('container', mulberry32(3), {}), ship = { heading: 5, spec };
    const gauges = bridgeGauges(THREE, false), face = gauges.centre.getObjectByName('centre-face').geometry.attributes.position;
    const front = () => { let z = -Infinity; for (let i = 0; i < face.count; i++) if (face.getX(i) < VHF_FACE.x0 + VHF_FACE.hook) z = Math.max(z, face.getZ(i)); return z; };
    const set = { channel: 12, power: 25, turned: 5, lifted: false, tx: false, rx: null, position: "41°04'N 028°57'E", utc: '1204', unread: 0 };
    const paint = (vhf) => { words.length = 0; gauges.touch(); gauges.update(0, ship, 0, () => ({ hdg: 5, telegraph: 3, engine: 0.5, fog: { programme: 'off', marks: '', next: 0, sectors: [], heard: null }, hull: null, vhf })); return words.join(' | '); };
    const hung = front(), first = paint(set);
    for (const w of ['VHF', '12', '25 W', 'STANDBY', "41°04'N 028°57'E", '1204 UTC', 'WHEELHOUSE POSTER', 'CRASH STOP']) assert.ok(first.includes(w), `${w} in ${first}`);
    assert.equal(front(), hung);
    const talking = paint({ ...set, lifted: true, tx: true });
    assert.match(talking, /TRANSMIT/);
    assert.ok(!talking.includes('WHEELHOUSE POSTER'), 'the poster is painted once');
    assert.ok(front() > hung + 0.05, 'off the hook');
    assert.match(paint({ ...set, rx: 'Sea Cat' }), /RECEIVE \| SEA CAT/);
    assert.ok(Math.abs(front() - hung) < 1e-6, 'back on it');
    // What a click uses, each a face of four corners; the handset and the set share an edge.
    assert.deepEqual(Object.keys(gauges.corners), ['telegraph', 'handset', 'vhf', 'poster', 'alarms']);
    for (const [k, q] of Object.entries(gauges.corners)) assert.ok(q.length === 4 && q.flat().every(Number.isFinite), k);
    assert.equal(gauges.corners.handset[1][0], gauges.corners.vhf[0][0]);
    gauges.dispose();
  } finally { globalThis.document = was; }
});

test('the console\'s alarm monitor: the last sixteen alarms, one not acknowledged flashing, painted only when it changes; within every wheelhouse', () => {
  const was = globalThis.document, words = [];
  const { c, document } = canvasShim();
  c.fillText = (s, x, y) => { assert.ok(Number.isFinite(x) && Number.isFinite(y), s); words.push(s); };
  globalThis.document = document;
  try {
    let bam;
    const ship = { heading: 5, spec: makeShipSpec('container', mulberry32(3), {}) };
    const fill = () => { bam = createAlertManager(); for (let i = 1; i <= 20; i++) { bam.update([{ id: `new-${i}`, level: 'warning', text: `Target ${i} is new` }], i); bam.acknowledge(null, i); } };
    const feed = () => ({ hdg: 5, telegraph: 3, engine: 0.5, steerMode: 'hand', time: 30, fog: { programme: 'off', marks: '', next: 0, sectors: [], heard: null }, hull: null, alarms: { journal: bam.journal, rev: bam.rev, utc0: 34200 }, machinery: { order: 'Half ahead', power: 'main', steering: null, gnss: 'ok', dr: false } });
    for (const monitor of [undefined, ALARM_MONITOR_SMALL]) {
      fill();
      const gauges = bridgeGauges(THREE, false, monitor && { monitor });
      const paint = (t) => { words.length = 0; gauges.touch(); gauges.update(1, ship, t, feed); return [...words]; };
      const shown = paint(0), rows = shown.filter((w) => /^Target \d+/.test(w));
      assert.deepEqual(rows.map((w) => +w.match(/\d+/)[0]), Array.from({ length: 16 }, (_, i) => 20 - i), 'the newest on top');
      for (const w of ['MAIN ENGINE', 'AHEAD', 'POWER', 'STEERING', 'ON 1', 'UNACK 0']) assert.ok(shown.includes(w), w);
      assert.ok(!paint(0.25).some((w) => /^Target/.test(w)), 'nothing new: not painted again');
      // One not acknowledged is painted twice a second, the ground on and off.
      bam.update([{ id: 'blackout', level: 'alarm', text: 'Blackout' }], 31);
      assert.ok(paint(1).includes('UNACK 1'));
      assert.ok(paint(1.5).includes('Blackout') && !paint(1.7).includes('Blackout'));
      bam.acknowledge(null, 32);
      bam.update([], 33);
      gauges.dispose();
    }
    // Its corners, and its case with them, stand inside the glass of every wheelhouse, over the desk and clear of the radar.
    for (const id of ['container', 'coaster', 'tug', 'ferry', 'cruise', 'pilot', 'trawler', 'motorboat']) {
      const house = buildWheelhouse(THREE, makeShipSpec(id, mulberry32(3), { L: OWN_SHIPS[id]?.L, B: OWN_SHIPS[id]?.B }), [0, 20, 0], true);
      house.group.updateWorldMatrix(true, true);
      const eye = house.group.getWorldPosition(new THREE.Vector3()), centre = house.group.getObjectByName('centre-face');
      const q = house.gauges.corners.alarms.map((p) => new THREE.Vector3(...p));
      assert.ok(q.every((p) => p.x > 1.5), `${id}: outboard of the radar`);
      for (const p of q) { p.applyMatrix4(centre.matrixWorld); assert.ok(Math.abs(p.x - eye.x) < house.glass.halfW - 0.02 && p.z - eye.z < house.glass.z, `${id}: ${p.toArray().map((v) => v.toFixed(2))} in ${house.glass.halfW}`); }
      house.dispose();
    }
  } finally { globalThis.document = was; }
});
