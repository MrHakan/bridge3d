// Her own ship on the rendered sea: heave, pitch and roll from js/colreg/scene.js's waves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeakeeping, seaHeight, SEA_WAVES, SEAKEEPING_GUIDE } from '../js/seakeeping.js';

/** `s` seconds at 30 frames a second on 000 (world bow +z), at (x, z): the largest |heave|, |pitch| and |roll|. */
function ride(o, { chop = 1, s = 600, x = 0, z = 0, fx = 0, fz = 1 } = {}) {
  const k = createSeakeeping(o);
  const most = { heave: 0, pitch: 0, roll: 0 };
  for (let t = 0; t <= s; t += 1 / 30) {
    const m = k.step(x, z, fx, fz, t, chop);
    for (const key of Object.keys(most)) most[key] = Math.max(most[key], Math.abs(m[key]));
  }
  return most;
}

test('the sea as the shader draws it: four swells, two in Lite FX', () => {
  assert.equal(SEA_WAVES.length, 4);
  assert.equal(seaHeight(10, 20, 3, 0), 0);
  const full = seaHeight(10, 20, 3, 1), lite = seaHeight(10, 20, 3, 1, true);
  assert.notEqual(full, lite);
  assert.ok(Math.abs(seaHeight(10, 20, 3, 2) - 2 * full) < 1e-9, 'heights scale with the chop');
});

test('a flat calm: she lies still', () => {
  const m = ride({ L: 220, B: 32, rollT: 15 }, { chop: 0, s: 60 });
  assert.deepEqual(m, { heave: 0, pitch: 0, roll: 0 });
});

test('a long ship rides through the waves a small craft rides over; the small one pitches more', () => {
  const big = ride({ L: 290, B: 46, rollT: 17 }), small = ride({ L: 17, B: 5, rollT: 4.1 });
  assert.ok(big.heave < small.heave * 0.8, `heave ${big.heave.toFixed(2)} against ${small.heave.toFixed(2)} m`);
  assert.ok(big.pitch < small.pitch / 3, `pitch ${big.pitch.toFixed(3)} against ${small.pitch.toFixed(3)} rad`);
  assert.ok(small.pitch <= SEAKEEPING_GUIDE.pitchMax && small.roll <= SEAKEEPING_GUIDE.rollMax);
});

test('roll: near her own period the waves build it up, far from it they hardly do', () => {
  // The 67 m swell's period is about 6.6 s: a tug rolling at 6.4 s is near it, a ship at 20 s far off.
  const tug = ride({ L: 32, B: 11, rollT: 6.4 }), stiff = ride({ L: 32, B: 11, rollT: 20 });
  assert.ok(tug.roll > 2 * stiff.roll, `${tug.roll.toFixed(3)} against ${stiff.roll.toFixed(3)} rad`);
  assert.ok(tug.roll > 0.03, `she rolls: ${tug.roll.toFixed(3)} rad`);
});

test('roll: let go from 0.1 rad in a calm, she swings at her own period and dies down', () => {
  const k = createSeakeeping({ L: 220, B: 32, rollT: 15 });
  k.step(0, 0, 0, 1, 0, 0);
  k.state.roll = 0.1;
  const ups = [];
  let last = k.state.roll, peak = 0;
  for (let t = 1 / 30; t < 60; t += 1 / 30) {
    const r = k.step(0, 0, 0, 1, t, 0).roll;
    if (last < 0 && r >= 0) ups.push(t);
    last = r;
    if (t > 30) peak = Math.max(peak, Math.abs(r));
  }
  assert.ok(ups.length >= 3);
  const period = (ups.at(-1) - ups[0]) / (ups.length - 1);
  assert.ok(Math.abs(period - 15) < 0.5, `period ${period.toFixed(2)} s`);
  assert.ok(peak < 0.05, `damped: ${peak.toFixed(3)} rad after 30 s`);
});

test('the bow up as a crest comes under it; her port side up as the sea rises to port', () => {
  // A single sample: the sea higher forward than aft at this instant gives a negative pitch (bow up).
  const L = 100, B = 20;
  for (let t = 0; t < 30; t += 0.7) {
    const k = createSeakeeping({ L, B, rollT: 10 });
    const m = k.step(0, 0, 0, 1, t, 1);
    const fwd = seaHeight(0, 0.45 * L, t, 1), aft = seaHeight(0, -0.45 * L, t, 1);
    if (Math.abs(fwd - aft) > 0.2) assert.equal(Math.sign(m.pitch), -Math.sign(fwd - aft), `t ${t}`);
  }
  // Roll's pull: towards the sea's slope across her (port at +x with her bow at +z).
  const k = createSeakeeping({ L, B, rollT: 2 });
  let t = 0;
  while (Math.abs(seaHeight(B / 2, 0, t, 1) - seaHeight(-B / 2, 0, t, 1)) < 0.4) t += 0.05;
  const toPort = Math.sign(seaHeight(B / 2, 0, t, 1) - seaHeight(-B / 2, 0, t, 1));
  const pull = createSeakeeping({ L, B, rollT: 2 });
  pull.step(0, 0, 0, 1, t, 1);
  const after = pull.step(0, 0, 0, 1, t + 0.05, 1).roll;
  assert.equal(Math.sign(after), toPort);
});
