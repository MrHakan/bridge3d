// Faults on own ship: steering control failure, a jammed rudder, a blackout, and the GNSS fix lost or spoofed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createOwnShip, stepOwnShip, makeShipSpec, rudderRate } from '../js/colreg/sim-core.js';
import { createSteering } from '../js/steering.js';
import { createFaults, FAULTS, FAULT_GUIDE } from '../js/faults.js';

const KN = 1852 / 3600;

function rig({ telegraph = 3, heading = 0 } = {}) {
  const own = createOwnShip(makeShipSpec('container', () => 0.5), { e: 0, n: 0, heading, telegraph });
  own.helm = 0;
  const steering = createSteering(own);
  const notes = [];
  const faults = createFaults(own, { steering, note: (t) => notes.push(t) });
  const run = (s, dt = 0.25) => {
    for (let t = 0; t < s - 1e-9; t += dt) { faults.mark(); steering.step(dt); faults.before(dt); stepOwnShip(own, dt); faults.after(dt); }
  };
  return { own, steering, faults, notes, run };
}

test('faults: each has a label and a text for the record', () => {
  for (const [k, v] of Object.entries(FAULTS)) assert.ok(v.label && v.short && (v.text || k === 'gnssSpoof' || k === 'gyro'), k);
  const { faults } = rig();
  assert.equal(faults.inject('nonsense'), false);
  assert.deepEqual(faults.active, []);
});

test('steering control failure: HAND and AUTO do not move the rudder, NFU does; cleared, HAND steers again', () => {
  const { own, steering, faults, notes, run } = rig();
  faults.inject('steering');
  assert.deepEqual(faults.active, ['steering']);
  assert.match(notes[0], /NFU/);
  own.helm = 20;
  run(10);
  assert.equal(own.rudder, 0, 'HAND: the rudder stays');
  assert.equal(own.helm, 20, 'the helm order the bridge gave is kept');
  steering.setMode('auto');
  steering.turnBy(40);
  run(10);
  assert.equal(own.rudder, 0, 'AUTO: the rudder stays');
  steering.setMode('nfu');
  steering.tiller = 1;
  run(4);
  assert.ok(own.rudder > 5, `NFU moves it: ${own.rudder}`);
  steering.tiller = 0;
  faults.clear('steering');
  steering.setMode('hand');
  own.helm = -10;
  run(15);
  assert.ok(Math.abs(own.rudder + 10) < 0.5, `HAND again: ${own.rudder}`);
});

test('a jammed rudder stays at its angle whatever the control, until cleared', () => {
  const { own, steering, faults, run } = rig();
  own.helm = 10;
  run(10);
  assert.ok(Math.abs(own.rudder - 10) < 0.1);
  faults.inject('jam');
  own.helm = -25;
  run(20);
  assert.ok(Math.abs(own.rudder - 10) < 1e-9, `${own.rudder}`);
  steering.setMode('nfu');
  steering.tiller = -1;
  run(5);
  assert.ok(Math.abs(own.rudder - 10) < 1e-9, 'NFU does not move it either');
  // An angle the instructor gives.
  faults.inject('jam', { angle: 15 });
  run(1);
  assert.equal(own.rudder, 15);
  faults.clear('jam');
  run(3);
  assert.ok(own.rudder < 10, 'cleared: NFU moves it');
});

test('blackout: the engine stops; no steering until the emergency generator, then on one pump; the engine back after restoreS', () => {
  const { own, faults, notes, run } = rig({ telegraph: 3 });
  run(5);
  const way = own.speed;
  faults.inject('blackout');
  own.telegraph = 4; own.helm = 20;
  run(FAULT_GUIDE.emergencyS - 1);
  assert.equal(own.engine, 0, 'no engine on a dead switchboard');
  assert.equal(own.telegraph, 4, 'the telegraph keeps the order the bridge gave');
  assert.equal(own.rudder, 0, 'no steering pump');
  assert.ok(own.speed < way, 'she loses her way');
  assert.equal(faults.power, 'dead');
  run(2);
  assert.equal(faults.power, 'emergency');
  assert.ok(notes.some((t) => /Emergency generator/.test(t)));
  // One pump: half the rate.
  const r0 = own.rudder;
  run(2);
  const rate = (own.rudder - r0) / 2;
  assert.ok(Math.abs(rate - rudderRate(own.spec.L) * FAULT_GUIDE.onePump) < 1e-6, `${rate} °/s`);
  assert.equal(own.engine, 0, 'the main engine still stopped');
  run(FAULT_GUIDE.restoreS - FAULT_GUIDE.emergencyS);
  assert.equal(faults.power, 'main');
  run(10);
  assert.ok(own.engine > 0, 'the engine answers the telegraph again');
  assert.deepEqual(faults.active, []);
});

test('GNSS spoofed: the fix walks off at the guide\'s rate to its offset and stays; a jump is at once; noted only at its end', () => {
  const { own, faults, notes, run } = rig({ telegraph: 2 });
  run(1);
  assert.ok(Math.abs(faults.fix[0] - own.e) < 1e-9 && Math.abs(faults.fix[1] - own.n) < 1e-9, 'the fix is her position');
  faults.inject('gnssSpoof', { offset: [1000, 0] });
  run(10);
  const walked = faults.fix[0] - own.e;
  assert.ok(Math.abs(walked - FAULT_GUIDE.spoofKn * KN * 10) < 1e-6, `${walked} m`);
  assert.equal(faults.dr, false, 'nothing says it is not a GNSS fix');
  run(300);
  assert.ok(Math.abs(faults.fix[0] - own.e - 1000) < 1e-9 && Math.abs(faults.fix[1] - own.n) < 1e-9);
  faults.inject('gnssSpoof', { offset: [0, -2000], jump: true });
  run(0.25);
  assert.ok(Math.abs(faults.fix[1] - own.n + 2000) < 1e-9);
  assert.deepEqual(notes, [], 'nothing on her bridge says so');
  faults.clear('gnssSpoof');
  assert.match(notes[0], /spoofing stopped.*1\.08 NM/);
  run(0.25);
  assert.ok(Math.abs(faults.fix[0] - own.e) < 1e-9 && Math.abs(faults.fix[1] - own.n) < 1e-9);
});

test('GNSS lost: dead reckoning from the last fix on heading and speed through the water; a plotted fix resets it', () => {
  const { own, faults, run } = rig({ telegraph: 3, heading: 90 });
  run(5);
  faults.inject('gnssLost');
  assert.equal(faults.dr, true);
  const at = [...faults.fix], e0 = own.e;
  // A current setting her north: DR does not know it.
  own.drift = [0, 1];
  const was = own.env;
  own.env = { ...(was ?? {}), current: () => [0, 1] };
  run(60);
  const truthN = own.n;
  assert.ok(Math.abs(faults.fix[1] - at[1]) < 1, 'DR keeps her heading: no northing');
  assert.ok(Math.abs((faults.fix[0] - at[0]) - (own.e - e0)) < 0.05 * (own.e - e0), 'DR eastings follow her speed through the water');
  // A fix the mariner plots: DR goes on from it.
  faults.setFix(own.e, truthN);
  run(1);
  assert.ok(Math.abs(faults.fix[1] - truthN) < 1e-9);
  faults.clear('gnssLost');
  run(0.25);
  assert.equal(faults.dr, false);
  assert.ok(Math.abs(faults.fix[0] - own.e) < 1e-9 && Math.abs(faults.fix[1] - own.n) < 1e-9, 'the GNSS fix again');
});

test('the mariner\'s DR: from the position shown, also with a good fix; back to GNSS', () => {
  const { own, faults, run } = rig({ telegraph: 2 });
  run(2);
  faults.setSource('dr');
  assert.equal(faults.dr, true);
  own.env = { ...(own.env ?? {}), current: () => [0.8, 0] };
  run(30);
  assert.ok(faults.fix[0] < own.e - 1, 'DR misses the current');
  faults.setSource('gnss');
  assert.ok(Math.abs(faults.fix[0] - own.e) < 1e-9, 'at once, not at the next step');
  faults.setSource('nonsense');
  assert.equal(faults.source, 'gnss');
});

test('a rebase moves the fix and DR with the frame, and scales the spoofed offset', () => {
  const { faults, run } = rig({ telegraph: 1 });
  faults.inject('gnssSpoof', { offset: [100, 200], jump: true });
  run(0.25);
  const fix = [...faults.fix];
  faults.rebase({ e: (e) => e - 5000, n: (n) => n + 3000, sx: 1.01, sy: 0.99 });
  assert.deepEqual(faults.fix, [fix[0] - 5000, fix[1] + 3000]);
  assert.deepEqual(faults.offset, [101, 198]);
});

test('a wandering gyro: drifts at its rate to its error and stays; the autopilot steers by it, so she turns off by it; DR and the readout follow it', () => {
  const { own, steering, faults, notes, run } = rig({ heading: 90 });
  steering.setMode('auto');
  steering.setTo(90);
  run(60);
  faults.inject('gyro');
  assert.deepEqual(faults.active, ['gyro']);
  assert.equal(notes.length, 0, 'a slow drift trips no alarm');
  run(120);
  assert.ok(Math.abs(faults.gyroErr - 4) < 0.05, `2°/min for 2 min: ${faults.gyroErr}`);
  run(600);
  assert.equal(faults.gyroErr, FAULT_GUIDE.gyroMax);
  // The gyro says 090: she heads 080.
  assert.ok(Math.abs(own.heading - (90 - FAULT_GUIDE.gyroMax)) < 0.5, `heading ${own.heading}`);
  assert.ok(Math.abs(steering.error) < 0.5);
  faults.clear('gyro');
  assert.equal(faults.gyroErr, 0);
  assert.match(notes.at(-1), /^Gyro: settled again\. Its heading had wandered up to 10\.0° off hers\.$/);
  run(300);
  assert.ok(Math.abs(own.heading - 90) < 0.5, `back on 090: ${own.heading}`);
  // To port, and DR on the gyro heading: a DR from a gyro 20° off goes off her track.
  faults.inject('gyro', { to: -20 });
  faults.setSource('dr');
  run(900);
  const across = faults.fix[1] - own.n;
  assert.ok(across > 200, `DR runs to port of her track (north of an easterly one): ${across.toFixed(0)} m`);
});
