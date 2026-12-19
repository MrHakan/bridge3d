import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArea } from '../js/areas/areas.js';
import { createSession, SEA_STATES } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';
import { createSeakeeping } from '../js/seakeeping.js';
import { encounterPeriod, dangerZones, surfForce, addedResistance, SYNC, HALF, SURF, ATTACK } from '../js/heavy-weather.js';
import { waveVector } from '../js/sea-waves.js';
import { createDeckWash } from '../js/weather3d.js';
import * as THREE from '../vendor/three/three.module.min.js';

// A single train right ahead or astern: no transverse slope, just an initial list and varying GM.
// A wave of period 10 s comes by every 8 s at about 7.6 kn ahead, or 12 s at 5 kn following.
test('the crest amidships pumps the roll at half period, not off it', () => {
  const k = (2 * Math.PI / 10) ** 2 / 9.81;
  function ride(tr, speed, dz) {
    const waves = [{ k, w: 2 * Math.PI / 10, len: 2 * Math.PI / k, amp: 3, dx: 0, dz }];
    const ship = createSeakeeping({ L: 155, B: 26, rollT: tr, gm: 1.5, waves });
    ship.state.roll = 0.02;
    let late = 0;
    for (let t = 0; t <= 300; t += 0.25) {
      const m = ship.step(0, speed * t, 0, 1, t, 1);
      if (t > 240) late = Math.max(late, Math.abs(m.roll));
    }
    return late;
  }
  const ahead = (2 * Math.PI / 8 - 2 * Math.PI / 10) / k;
  assert.ok(ride(16, ahead, 1) > 0.1);
  assert.ok(ride(16, 0, 1) < 0.01);
  assert.ok(ride(24, (2 * Math.PI / 10 - 2 * Math.PI / 12) / k, -1) > 0.1);
});

const ocean = await loadArea('ocean');

test('a session in a storm: the rolls build, a course alteration takes her clear, the debrief says when', () => {
  const opts = { seed: 7, heavyweather: 'drill' };
  const s = createSession(ocean, opts), h = s.heavyweather;
  assert.ok(h.drill && (h.zones & SYNC));
  assert.match(briefing(s).tasks.join(' '), /Heavy weather/);
  while (!s.result && s.time < 100) s.step();
  assert.ok(h.maxRoll > 5 && h.seconds[SYNC] > 60 && !h.clear);
  s.steering.turnBy(-55);
  while (!s.result && s.time < 450 && !h.clear) s.step();
  const rows = assess(s), action = rows.find(r => r.id === 'heavy-action');
  assert.equal(action.pass, true, action.value);
  assert.match(action.value, /port.*100 s/);
  assert.match(rows.find(r => r.id === 'heavy-motion').value, /pitch/);
  assert.match(rows.find(r => r.id === 'heavy-seas').value, /slams/);
  assert.match(rows.find(r => r.id === 'heavy-zones').value, /Surf/);
  for (const extra of [{ familiarise: true }, { identify: 'on' }, { celestial: 'sun' }, { steer: 'test' }]) {
    assert.equal(createSession(ocean, { ...opts, ...extra }).heavyweather.drill, false);
  }
});

test('instructor seas: a head sea takes way off, the governor cuts back and she ships water', () => {
  const s = createSession(ocean, { seed: 7, ship: 'coaster', density: 'light' });
  assert.ok(s.setWeather({ sea: 'very-rough' }));
  assert.equal(s.own.env.windKn, SEA_STATES['very-rough'].windKn);
  s.own.env.windFrom = s.own.heading;
  assert.ok(s.setWeather({ sea: 'high' }));
  const start = s.own.speed;
  while (!s.result && s.time < 240) s.step();
  const h = s.heavyweather;
  assert.ok(h.hs > 10 && h.green > 0 && h.slams > 0 && h.races > 0);
  assert.ok(s.own.speed < start && h.drag > 0);
  assert.ok(s.setWeather({ sea: 'calm' }));
  s.step();
  assert.equal(h.drag, 0);
  assert.equal(assess(s).some(r => r.id.startsWith('heavy-')), false);
});

test('a following crest carries her on its face and slews her on either quarter, not at slow ahead', () => {
  const keel = { L: 100, disp: 8000 };
  const w = waveVector([0, -1, 2, 110]), c = w.w / w.k;
  const at = (angle, speed, t = 0) => surfForce({}, [w], 0, 0, t, -Math.sin(angle), Math.cos(angle), speed, keel);
  assert.ok(at(0, 0.9 * c).X > 0);
  assert.equal(at(0, c).X, 0);
  assert.equal(at(0, 0.9 * c, Math.PI / w.w).X, 0);
  assert.ok(at(0.35, c).N > 0 && at(-0.35, c).N < 0);
  assert.equal(at(0.35, c * 0.5).N, 0);
  assert.equal(at(Math.PI, c).X, 0);
});

test('Kreitner head-sea force in N: quadratic in height, no drag astern or stopped', () => {
  const c = { cb: 0.7, rho: 1.025, L: 200, B: 30 };
  assert.ok(Math.abs(addedResistance(c, 4, 1, 7) - 0.64 * 9.81 * 16 * 0.7 * 1025 * 900 / 200) < 1e-6);
  assert.equal(addedResistance(c, 4, -1, 7), 0);
  assert.equal(addedResistance(c, 4, 1, 0), 0);
});

test('the wash follows the forecastle, drains and disposes, with less mesh in Lite', () => {
  let full;
  for (const lite of [false, true]) {
    const group = new THREE.Group(), deck = Object.assign(z => 4 + z / 50, { halfAt: () => 6 });
    const wash = createDeckWash(THREE, { group, deck }, { L: 95, B: 15 }, lite);
    const mesh = group.children[0];
    wash.update(1, 11, 0.5);
    group.updateMatrixWorld();
    assert.ok(mesh.visible && mesh.matrixWorld.elements.every(Number.isFinite));
    const p = mesh.geometry.attributes.position;
    assert.ok(p.array.every(Number.isFinite));
    if (lite) assert.ok(p.count < full); else full = p.count;
    wash.update(0, 13, 0);
    assert.ok(!mesh.visible);
    wash.dispose();
    assert.equal(group.children.length, 0);
  }
});

// MSC.1/Circ.1228 annex 1.6, fig 1: TW 10 s, 15 kn. 300/(30 + 15 cos α).
test('the encounter clock: sea from ahead, abeam, astern, running with a crest and overtaking it', () => {
  assert.equal(encounterPeriod(10, 15, 0), 300 / 45);
  assert.equal(encounterPeriod(10, 15, 90), 10);
  assert.equal(encounterPeriod(10, 15, 180), 20);
  assert.equal(encounterPeriod(10, 30, 180), Infinity);
  assert.equal(encounterPeriod(10, 45, 180), 20);
});

test('Circ.1228 roll coincidences, surf-riding bounds and successive high seas are separate tests', () => {
  const sea = { tw: 10, tr: 20, L: 100, hs: 5, meanLength: 156, signs: true };
  // 4.2.3: 20 s at 15 kn astern, 10 s abeam. No numerical width is specified for either coincidence.
  assert.ok(dangerZones(sea, 15, 180) & SYNC);
  assert.equal(dangerZones(sea, 15, 270), HALF);
  assert.equal(dangerZones(sea, 15, 0), 0);
  // Fig 2: 1.8 √100 = 18 kn, rising to 18/cos 30° = 20.785… on either quarter. Strict limits.
  const surf = (v, a) => !!(dangerZones(sea, v, a) & SURF);
  assert.equal(surf(18, 180), false);
  assert.equal(surf(18.01, 180), true);
  for (const a of [150, 210, -150]) { assert.equal(surf(20.78, a), false); assert.equal(surf(20.79, a), true); }
  for (const a of [135, 225]) assert.equal(surf(35, a), false);
  // Fig 3: 1.8–3 TW (not TR): 13⅓ to 20 kn astern; 4.2.2.1 also requires λ > 80 m, Hs > 4 m and signs.
  const attack = (v, patch) => !!(dangerZones({ ...sea, ...patch }, v, 180) & ATTACK);
  assert.equal(attack(13), false);
  assert.equal(attack(14), true);
  assert.equal(attack(20), true);
  assert.equal(attack(21), false);
  for (const patch of [{ signs: false }, { meanLength: 80 }, { hs: 4 }]) assert.equal(attack(14, patch), false);
});
