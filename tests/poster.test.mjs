import test from 'node:test';
import assert from 'node:assert/strict';
import { makeShipSpec, mulberry32, OWN_SHIPS, handlingOf, KN } from '../js/colreg/sim-core.js';
import { wheelhousePoster, turningTrial, stoppingTrial, cables } from '../js/poster.js';

const spec = (k) => makeShipSpec(OWN_SHIPS[k].type, mulberry32(3), { L: OWN_SHIPS[k].L });

test('the wheelhouse poster: her turning circles and crash stop are her ship model\'s handling figures', () => {
  for (const k of Object.keys(OWN_SHIPS)) {
    const s = spec(k), h = handlingOf(s);
    const p = wheelhousePoster(s);
    const [full] = p.turns;
    // The model's turning circle and crash stop are fixed in ship lengths (sim-core HANDLING).
    assert.ok(Math.abs(full.tactical / s.L - h.tacticalL) < 0.15 * h.tacticalL, `${k} tactical ${full.tactical / s.L} L, model ${h.tacticalL}`);
    assert.ok(Math.abs(p.crash[0].headReach / s.L - h.stopL) < 0.1 * h.stopL, `${k} crash stop ${p.crash[0].headReach / s.L} L, model ${h.stopL}`);
    assert.ok(full.advance > full.transfer && full.tactical > full.transfer, `${k}: advance, transfer and tactical diameter in order`);
    assert.ok(full.t90 < full.t180 && full.t180 < full.t360, k);
    assert.ok(full.speedKn < full.speed0, `${k} loses speed in the turn`);
    // From half ahead the circle is about the same size (rate of turn goes with speed), and slower to make.
    assert.ok(p.turns[2].t360 > full.t360, k);
    // A half-ahead crash stop is shorter; with the engine stopped she runs on further than either.
    assert.ok(p.crash[1].headReach < p.crash[0].headReach && p.coast.headReach > p.crash[0].headReach, k);
    assert.ok(p.crash.every((c) => c.done) && p.coast.done && p.accel.done, k);
    assert.ok(p.steering.hardOverS <= p.steering.limitS, `${k}: SOLAS II-1/29 steering gear`);
    // The telegraph's steady speeds are her full speed's fractions.
    assert.equal(p.speeds.find((v) => v.order === 4).kn, s.maxSpeedKn);
    assert.ok(p.speeds.every((v) => Math.sign(v.kn) === Math.sign(v.order)), k);
  }
});

test('the wheelhouse poster: to port and starboard alike, prop walk astern for a single screw', () => {
  const s = spec('container');
  const stbd = turningTrial(s, 4, 1), port = turningTrial(s, 4, -1);
  assert.ok(Math.abs(stbd.tactical - port.tactical) < 1);
  assert.ok(stbd.track.every(([x]) => x >= -s.B), 'the track to starboard positive');
  // A right-hand single screw going astern walks her stern to port: her head goes to starboard.
  const crash = stoppingTrial(s, 4, -3);
  assert.ok(crash.headingChange > 1 && crash.lateral > 0, JSON.stringify({ h: crash.headingChange, lat: crash.lateral }));
  const twin = stoppingTrial(spec('ferry'), 4, -3);
  assert.ok(Math.abs(twin.headingChange) < 0.5, 'twin screws: no walk');
  assert.equal(stoppingTrial(s, 4, 0).done, true);
  assert.ok(Math.abs(cables(1852) - 10) < 1e-9);
  assert.ok(stbd.speed0 > 0 && Math.abs(stbd.speed0 - s.maxSpeedKn) < 1e-6 && KN > 0);
});
