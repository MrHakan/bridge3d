import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { buildShip, createShipMaterials } from '../js/colreg/ship-models.js';
import { buildOwnShip } from '../js/ownship3d.js';
import { winchArea, createHeliVisual } from '../js/heli3d.js';
import { recordInputs, replayInputs, stepIndex } from '../js/rewind.js';
import { loadArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess } from '../js/exercise.js';
import { HELI_GUIDE as G, heliLimit, heliOptions, heliRows, flight } from '../js/heli.js';

const sea = await loadArea('imazu');
const session = (extra) => createSession(sea, { seed: 21, heli: 'drill', ...extra });
function until(s, phase, seconds = 200) {
  const end = s.time + seconds;
  while (!s.result && s.time < end && s.heli.phase !== phase) s.step();
  assert.equal(s.heli.phase, phase, s.result?.text ?? s.heli.reason);
}
function ready(s) {
  until(s, 'inbound');
  const h = s.heli;
  h.items.forEach((_, i) => h.check(i, true));
  h.report();
  s.own.heading = h.course;
}

test('MEDEVAC is solo, opt-in, with a clear hatch, an RT call, a night check and a real reply', () => {
  assert.ok(!createSession(sea).heli && !session({ familiarise: true }).heli);
  const s = session({ daylight: 'night', ship: 'tug', sar: 'raft' });
  assert.equal(s.own.spec.type, 'bulk');
  assert.equal(s.sarDrill.state, 'off');
  assert.equal(s.heli.items.length, session().heli.items.length + 1);
  assert.ok(s.heli.range > G.radiusM);
  ready(s);
  assert.match(s.dsc.rtLog[0].text, /MEDEVAC.*N.*W.*ETA/);
  assert.ok(s.dsc.rtLog.some(m => m.own && m.ch === 6 && /COURSE.*SPEED.*WIND/.test(m.text)));
  assert.equal(heliRows(s.heli, false).at(-1).pass, null);
});

test('the yellow circle fits a single hatch half in Full and Lite, loaded and in ballast', () => {
  for (const loading of ['loaded', 'ballast']) {
    const { spec } = session({ loading }).own, materials = createShipMaterials(THREE);
    const ship = buildShip(THREE, spec, materials);
    for (const lite of [false, true]) {
      const near = buildOwnShip(THREE, spec, ship.mounts, lite);
      const a = winchArea(spec, ship.mounts.eye[2], near.deck);
      assert.ok(a.x - 2.5 > 0 && a.x + 2.5 < a.width / 2 && a.length > 5);
      assert.ok(a.z > 0 && a.z < a.pitch && a.z - ship.mounts.eye[2] > 18);
      const ray = new THREE.Raycaster(new THREE.Vector3(a.x, a.y + 20, a.z), new THREE.Vector3(0, -1, 0));
      const top = ray.intersectObject(near.group)[0].point.y;
      assert.ok(top <= a.y && a.y - top < 0.1);
      near.dispose();
    }
    ship.dispose(); materials.dispose();
  }
});

test('no approach before the ETA, rendezvous, deck checks and report', () => {
  const s = session(), h = s.heli;
  s.own.heading = h.course;
  while (s.time < G.etaS + 1) s.step();
  assert.equal(h.phase, 'inbound');
  assert.ok(h.range < G.radiusM);
  h.items.forEach((_, i) => h.check(i, true));
  for (let i = 0; i < 50; i++) s.step();
  assert.equal(h.phase, 'inbound');
  h.report();
  until(s, 'approach');
  assert.ok(s.time >= G.etaS + G.steadyS);
});

test('approach clears the house to port, wire reaches the deck and the stretcher rises', () => {
  const s = session(), h = s.heli, f = {};
  ready(s);
  until(s, 'approach');
  flight(h, s.time, f);
  assert.ok(f.z < -200 && f.x > 30);
  until(s, 'lower');
  flight(h, s.time, f);
  assert.ok(Math.abs(f.x) < 0.01 && Math.abs(f.z) < 0.01 && f.height === G.heightM);
  until(s, 'deck');
  flight(h, s.time, f);
  assert.equal(f.down, 1);
  until(s, 'lift');
  const t = s.time + G.liftS / 2;
  while (s.time < t) s.step();
  flight(h, s.time, f);
  assert.ok(f.down > 0.4 && f.down < 0.6 && f.loaded);
  until(s, 'clear');
  assert.equal(s.result.kind, 'success');
  assert.equal(assess(s).find(r => r.id === 'heli-result').pass, true);
});

test('hold limits are inclusive; heading crosses north, wind is relative, roll counts either way', () => {
  const ok = { heading: 1, speed: 5, port: 30, wind: 20, rot: 0, roll: 0 };
  const ref = { heading: 359, speed: 5 };
  assert.equal(heliLimit(ok, ref), null);
  for (const [k, v, reason] of [['heading', 4, /heading/], ['speed', 5.6, /speed/], ['port', -30, /wind/], ['wind', 0, /wind/], ['roll', -5, /roll/], ['rot', 12, /turn/]]) {
    assert.match(heliLimit({ ...ok, [k]: v }, ref), reason);
  }
  assert.equal(heliLimit({ ...ok, heading: 2, speed: 5.5, port: 20, roll: 4 }, ref), null);
});

test('a swing breaks off by radio, the aircraft stands off and retries; the first attempt still counts', () => {
  const s = session(), h = s.heli;
  ready(s);
  until(s, 'deck');
  s.own.heading += 5;
  s.step();
  assert.equal(h.phase, 'abort');
  assert.match(s.dsc.rtLog.at(-1).text, /Break off.*heading/);
  s.own.heading -= 5;
  until(s, 'approach');
  until(s, 'clear');
  const rows = heliRows(h, true);
  assert.equal(rows.at(-1).pass, false);
  assert.ok(rows.some(r => /heading/.test(r.value) && r.at === h.breaks[0].at));
});

test('no contact outside the circle; late contact and an unfinished lift fail the debrief', () => {
  const s = session(), h = s.heli;
  ready(s);
  s.own.e += 800;
  while (s.time <= G.dueS) s.step();
  assert.equal(h.phase, 'inbound');
  assert.equal(h.arrived, null);
  s.own.e = h.rv.e; s.own.n = h.rv.n;
  until(s, 'lower');
  assert.equal(heliRows(h, true).at(-1).pass, false);
  until(s, 'clear');
  assert.equal(heliRows(h, true).at(-1).pass, false);
});

test('rough water and the autopilot: rewind reproduces the radio, roll break-off and retry', () => {
  const s = session({ sea: 'rough' }), h = s.heli, inputs = recordInputs(s);
  until(s, 'inbound');
  s.steering.setMode('auto'); s.steering.setTo(h.course);
  h.items.forEach((_, i) => h.check(i, true));
  h.report();
  until(s, 'clear', 400);
  assert.match(h.breaks[0].why, /roll/);
  const again = session({ sea: 'rough' });
  replayInputs(again, inputs.log, stepIndex(s));
  assert.deepEqual(again.dsc.rtLog, s.dsc.rtLog);
  assert.deepEqual(again.heli.holds, h.holds);
  assert.deepEqual(again.heli.breaks, h.breaks);
});

test('the drill keeps a Suezmax tanker, and gives any other ship up for the bulk carrier', () => {
  assert.equal(heliOptions('tanker').ship, 'tanker');
  for (const ship of ['bulk', 'container', 'cruise', undefined]) assert.equal(heliOptions(ship).ship, 'bulk');
  assert.equal(session({ ship: 'tanker' }).own.spec.type, 'tanker');
  assert.equal(session({ ship: 'container' }).own.spec.type, 'bulk');
});

test('on the tanker: the winchman, the casualty and the deck party on her landing area, the stretcher from deck to wire', () => {
  const s = session({ ship: 'tanker' }), spec = s.own.spec, document = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) };
  try {
    for (const lite of [false, true]) {
      const materials = createShipMaterials(THREE), built = buildShip(THREE, spec, materials), near = buildOwnShip(THREE, spec, built.mounts, lite);
      const holder = new THREE.Group(), v = { ship: s.own, built, near, holder }, visual = createHeliVisual(THREE, v, lite);
      const party = holder.getObjectByName('deck-party'), hung = holder.getObjectByName('winch-load'), litter = holder.getObjectByName('stretcher');
      const h = { phase: 'inbound', since: 0, joined: false, readyAt: null, motion: s.heli.motion }, show = (set, t) => visual.update(Object.assign(h, set), t, 1);
      assert.equal(holder.getObjectByName('winch-only'), undefined, 'her landing area is painted, no winching circle over it');
      assert.deepEqual([party.position.x, party.position.z], [near.deck.landing.x, near.deck.landing.z]);
      show({}, 5);
      assert.ok(!party.visible && !hung.visible, 'nobody there before the report');
      show({ readyAt: 6 }, 8);
      assert.ok(party.visible && litter.visible && litter.parent === party);
      show({ joined: true, phase: 'deck', since: 100 }, 105);
      assert.ok(hung.visible && litter.parent === party, 'on deck beside him while he hooks on');
      show({ phase: 'lift', since: 118 }, 130);
      assert.ok(litter.visible && litter.parent === hung && litter.position.y > 0.5, 'up with him');
      show({ phase: 'leave', since: 142 }, 145);
      assert.ok(party.visible && !litter.visible, 'aboard the aircraft');
      visual.dispose();
      assert.equal(holder.children.length, 0);
      for (const d of [near, built, materials]) d.dispose();
    }
  } finally { globalThis.document = document; }
});
