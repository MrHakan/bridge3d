import test from 'node:test';
import assert from 'node:assert/strict';
import { loadArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { STEERING_GUIDE } from '../js/steering.js';
import { approach, trialApproach } from '../js/targets.js';
import { ALERT_SOUND } from '../js/bam.js';
import { RUDDER_MAX } from '../js/colreg/sim-core.js';
import { OWN_SHIPS } from '../js/fleet.js';

const area = await loadArea('imazu');
const NM = 1852, KN = NM / 3600;

function underWay(ship = 'container', tel = 3) {
  const s = createSession(area, { seed: 1, ship, drill: 1 });
  s.traffic.ships.length = 0;
  s.setTelegraph(tel);
  for (let i = 0; i < 400; i++) s.step();
  return s;
}

test('the autopilot comes to a new heading without overshooting, for every ship, then holds it', () => {
  for (const ship of Object.keys(OWN_SHIPS)) {
    const s = underWay(ship);
    s.steering.setMode('auto');
    assert.equal(s.steering.setHeading, Math.round(s.own.heading));
    s.steering.turnBy(60);
    let over = 0, maxRudder = 0;
    for (let i = 0; i < 4 * 600; i++) {
      s.step();
      over = Math.max(over, -s.steering.error);
      maxRudder = Math.max(maxRudder, Math.abs(s.own.rudder));
    }
    assert.ok(over < 2, `${ship}: overshoot ${over.toFixed(1)}°`);
    assert.ok(Math.abs(s.steering.error) < 1, `${ship}: ${s.steering.error.toFixed(1)}° off after 10 min`);
    assert.ok(maxRudder <= STEERING_GUIDE.defaultLimit + 1e-9, `${ship}: rudder within the limit (${maxRudder.toFixed(1)}°)`);
    assert.equal(s.steering.offHeading, false);
  }
});

test('a smaller rudder limit turns her more slowly; set heading wraps through north', () => {
  const time = (limit) => {
    const s = underWay('container');
    s.steering.setMode('auto');
    s.steering.setLimit(limit);
    s.steering.turnBy(90);
    let t = 0;
    while (Math.abs(s.steering.error) > 5 && t < 1200) { s.step(); t += 0.25; }
    return t;
  };
  assert.ok(time(10) > time(35), 'limit 10° is slower than 35°');
  const s = underWay('coaster');
  s.steering.setMode('auto');
  s.steering.setTo(355);
  s.steering.turnBy(10);
  assert.equal(s.steering.setHeading, 5);
});

test('the off-heading alert waits for the guide and clears when she comes back', () => {
  const s = underWay('container', 1);
  s.steering.setMode('auto');
  // Hold the rudder hard over against the autopilot: as if the steering gear failed.
  const real = s.steering.step;
  s.steering.step = () => { s.own.helm = RUDDER_MAX; };
  let t = 0;
  while (!s.steering.offHeading && t < 300) { s.step(); real.call(s.steering, 0.25); s.own.helm = RUDDER_MAX; t += 0.25; }
  assert.ok(s.steering.offHeading, 'off heading');
  assert.ok(Math.abs(s.steering.error) > STEERING_GUIDE.offHeadingDeg);
  s.steering.step = real;
  for (let i = 0; i < 4 * 400 && s.steering.offHeading; i++) s.step();
  assert.equal(s.steering.offHeading, false, 'clears once she turns back');
});

test('non-follow-up: the rudder moves only while the tiller is held, and a helm order takes over', () => {
  const s = underWay('ferry');
  s.steering.setMode('nfu');
  const r0 = s.own.rudder;
  s.steering.tiller = 1;
  for (let i = 0; i < 8; i++) s.step();
  const r1 = s.own.rudder;
  assert.ok(r1 > r0 + 5, `rudder moved to starboard (${r0.toFixed(1)} → ${r1.toFixed(1)})`);
  s.steering.tiller = 0;
  for (let i = 0; i < 40; i++) s.step();
  assert.equal(s.own.rudder, r1, 'stays where it was let go');
  s.steering.tiller = -1;
  for (let i = 0; i < 400; i++) s.step();
  assert.equal(s.own.rudder, -RUDDER_MAX, 'stops at hard over');
  s.setHelm(10);
  assert.equal(s.steering.mode, 'hand');
  for (let i = 0; i < 80; i++) s.step();
  assert.equal(s.own.rudder, 10);
  // Back to hand from the autopilot: the helm order takes the rudder she has.
  s.steering.setMode('auto');
  for (let i = 0; i < 4; i++) s.step();
  const r = s.own.rudder;
  s.steering.setMode('hand');
  assert.equal(s.own.helm, Math.round(r));
});

test('sensors report the engine order beside its output, and the steering mode', () => {
  const s = createSession(area, { seed: 1, drill: 1 });
  s.setTelegraph(4);
  s.step();
  const a = s.sensors();
  assert.equal(a.engineOrder, 1);
  assert.ok(a.engine < a.engineOrder, 'the output lags the order');
  assert.equal(a.steerMode, 'hand');
  s.setTelegraph(-1);
  s.step();
  assert.ok(s.sensors().engineOrder < 0);
});

test('trial manoeuvre: no delay is the plain CPA with own ship on the trial motion; a delay counts too', () => {
  const own = { e: 0, n: 0, ve: 0, vn: 6 };
  const tgt = { e: 3000, n: 3000, ve: -6, vn: 0 };   // crossing from starboard, collision course
  const now = approach(own, tgt);
  assert.ok(now.cpa < 1, 'collision course now');
  // Trial: alter 60° to starboard at the same speed.
  const trial = { course: 60, speed: 6 };
  const c = 60 * Math.PI / 180;
  const plain = approach({ e: 0, n: 0, ve: Math.sin(c) * 6, vn: Math.cos(c) * 6 }, tgt);
  const t0 = trialApproach(own, trial, tgt);
  assert.ok(Math.abs(t0.cpa - plain.cpa) < 1e-6 && Math.abs(t0.tcpa - plain.tcpa) < 1e-6);
  assert.ok(t0.cpa > 0.5 * NM, `the alteration opens the CPA (${(t0.cpa / NM).toFixed(2)} NM)`);
  // The same alteration left late does less.
  const late = trialApproach(own, { ...trial, delay: 300 }, tgt);
  assert.ok(late.cpa < t0.cpa, 'a late alteration passes closer');
  // Unchanged course and speed after a delay gives the present CPA.
  const same = trialApproach(own, { course: 0, speed: 6, delay: 120 }, tgt);
  assert.ok(Math.abs(same.cpa - now.cpa) < 1e-6);
  // A target already opening: TCPA 0, the CPA is the range now.
  const away = trialApproach(own, { course: 0, speed: 6 }, { e: 0, n: -2000, ve: 0, vn: -3 });
  assert.equal(away.tcpa, 0);
  assert.equal(away.cpa, 2000);
  assert.ok(KN > 0);
});

test('alert sounds follow the BAM patterns', () => {
  assert.equal(ALERT_SOUND.alarm.pulses, 3);
  assert.ok(ALERT_SOUND.alarm.repeatS >= 7 && ALERT_SOUND.alarm.repeatS <= 10);
  assert.equal(ALERT_SOUND.warning.pulses, 2);
  assert.ok(!('caution' in ALERT_SOUND), 'a caution is silent');
});
