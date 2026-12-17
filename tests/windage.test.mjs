// Wind and the stream's shear as forces on her own ship (js/windage.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWindage, WINDAGE_GUIDE } from '../js/windage.js';
import { loadingCondition } from '../js/keel.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { KN, makeShipSpec, mulberry32, handlingOf } from '../js/colreg/sim-core.js';

const specOf = (id) => makeShipSpec(OWN_SHIPS[id].type, mulberry32(7), { L: OWN_SHIPS[id].L });
/** Hold her at `kn` on heading 000 for `s` seconds in wind from `windFrom`: the windage state at the end. */
function hold(type, { kn = 0, windFrom = 90, windKn = 28, s = 1200, loading = 'loaded', current = null, heading = 0 } = {}) {
  const spec = specOf(type), keel = loadingCondition(spec, loading);
  const w = createWindage(spec, keel);
  const own = { e: 0, n: 0, heading, speed: kn * KN, rot: 0, drift: [0, 0] };
  let rot = 0;
  for (let t = 0; t < s; t += 0.5) {
    own.speed = kn * KN; own.rot = 0; own.heading = heading; own.drift[0] = 0; own.drift[1] = 0;
    w.step(0.5, own, { windFrom, windKn, current }, { yawTau: 1e-6, rotMax: handlingOf(spec).rotMax });
    rot = own.rot;
  }
  return { ...w.state, rot, keel, w };
}

test('calm, no stream: nothing', () => {
  const r = hold('container', { kn: 16, windKn: 0 });
  assert.equal(r.vLat, 0);
  assert.equal(r.rot, 0);
});

test('beam wind of 28 kn: a loaded container ship makes a degree or two of leeway at full speed, drifts 3–6 % of the wind stopped', () => {
  const fast = hold('container', { kn: 16 }), stopped = hold('container', { kn: 0, s: 3000 });
  const leeway = Math.atan2(-fast.vLat, 16 * KN) / (Math.PI / 180);
  assert.ok(leeway > 0.5 && leeway < 3, `leeway ${leeway.toFixed(2)}°`);
  assert.ok(fast.vLat < 0, 'wind from starboard sets her to port');
  const share = -stopped.vLat / (28 * KN);
  assert.ok(share > 0.03 && share < 0.06, `drift ${(share * 100).toFixed(1)} % of the wind`);
});

test('in ballast, with more of her out of the water, she makes more leeway than loaded', () => {
  const loaded = hold('container', { kn: 8 }), ballast = hold('container', { kn: 8, loading: 'ballast' });
  assert.ok(-ballast.vLat > -loaded.vLat * 1.3, `${ballast.vLat.toFixed(3)} against ${loaded.vLat.toFixed(3)} m/s`);
});

test('accommodation aft: with way on her bow comes up into the wind; going astern her stern seeks it', () => {
  const ahead = hold('tanker', { kn: 10, windFrom: 60, s: 1 }), astern = hold('tanker', { kn: -3, windFrom: 60, s: 1 });
  assert.ok(ahead.w.state.rot > 0, `ahead, wind on the starboard bow: bow to starboard (${ahead.w.state.rot.toFixed(3)} °/s)`);
  assert.ok(astern.w.state.rot < 0, `astern: the bow falls off to port, the stern comes up to the wind (${astern.w.state.rot.toFixed(3)} °/s)`);
  // Held by a few degrees of rudder at speed: well under her rate of turn at full rudder.
  const full = hold('container', { kn: 16, windFrom: 90, s: 1 });
  assert.ok(full.w.state.rot > 0.02 && full.w.state.rot < 0.15, `${full.w.state.rot.toFixed(3)} °/s`);
});

test('a head wind takes way off her, a following wind adds a little', () => {
  const spec = specOf('container'), keel = loadingCondition(spec, 'loaded');
  for (const [from, sign] of [[0, -1], [180, 1]]) {
    const w = createWindage(spec, keel);
    const own = { e: 0, n: 0, heading: 0, speed: 8 * KN, rot: 0 };
    w.step(1, own, { windFrom: from, windKn: 28 });
    assert.equal(Math.sign(own.speed - 8 * KN), sign);
  }
});

test("the stream's shear turns her: more set to starboard at the bow than at the stern swings her bow to starboard", () => {
  // Heading north: the stream sets east, stronger to the north (0.5 kn more over 200 m).
  const current = (e, n) => [(1 + n / 200 * 0.5) * KN, 0];
  const r = hold('container', { kn: 8, windKn: 0, current, s: 1 });
  assert.ok(r.w.state.shear > 0, `${r.w.state.shear}`);
  assert.ok(Math.abs(r.w.state.shear - (0.5 * KN / 200) / (Math.PI / 180)) < 1e-6);
});

test('the turn the wind and the stream give her is held within the guide', () => {
  for (const id of ['motorboat', 'pilot', 'tug', 'container']) {
    const r = hold(id, { kn: 6, windKn: 60, windFrom: 45, s: 1 });
    const most = Math.min(WINDAGE_GUIDE.rotMax, WINDAGE_GUIDE.rotShare * handlingOf(specOf(id)).rotMax);
    assert.ok(Math.abs(r.w.state.rot) <= most + 1e-9, `${id}: ${r.w.state.rot.toFixed(3)} of ${most.toFixed(3)} °/s`);
  }
});
