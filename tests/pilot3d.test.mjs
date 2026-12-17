import test from 'node:test';
import assert from 'node:assert/strict';
import { ladderLayout, climberAt, LADDER3D } from '../js/pilot3d.js';
import { freeboardM } from '../js/pilot.js';

const spec = { L: 180, B: 30, D: 18, T: 8 };

test('pilot ladder in 3D: on the side asked, from its foot up to her deck, steps 0.33 m apart', () => {
  const stbd = ladderLayout(spec, { side: 1, heightM: 2, arrangement: 'pilot' });
  const port = ladderLayout(spec, { side: -1, heightM: 2, arrangement: 'pilot' });
  assert.equal(stbd.x, -15, 'starboard is -x');
  assert.equal(port.x, 15);
  assert.equal(stbd.top, freeboardM(spec));
  assert.equal(stbd.foot, 2);
  assert.equal(stbd.steps[0], 2);
  assert.ok(stbd.steps.at(-1) <= stbd.top + 1e-6 && stbd.top - stbd.steps.at(-1) < LADDER3D.stepM);
  assert.ok(Math.abs(stbd.steps[1] - stbd.steps[0] - LADDER3D.stepM) < 1e-9);
  assert.equal(stbd.combination, false);
});

test('a combination arrangement: the pilot ladder up to a platform, the accommodation ladder to her deck', () => {
  const tall = { L: 300, B: 50, D: 30, T: 6 };
  const l = ladderLayout(tall, { side: 1, heightM: 2, arrangement: 'combination' });
  assert.equal(l.combination, true);
  assert.ok(l.platform > l.foot && l.platform < l.top && l.platform - l.foot <= 9, JSON.stringify(l));
  assert.ok(l.steps.at(-1) <= l.platform + 1);
  // He climbs to the platform, then up the slope to her deck; always rising.
  let y = -1;
  for (let c = 0; c <= 1.0001; c += 0.05) {
    const a = climberAt(l, c);
    assert.ok(a.y >= y - 1e-9);
    y = a.y;
  }
  assert.ok(Math.abs(climberAt(l, 0).y - l.foot) < 1e-9);
  assert.ok(Math.abs(climberAt(l, 1).y - l.top) < 1e-9);
  assert.ok(Math.abs(climberAt(l, 1).z - l.deckZ) < 1e-9);
});

test('the pilot climbing: outboard of her side, from the foot at 0 to her deck at 1', () => {
  const l = ladderLayout(spec, { side: -1, heightM: 2.5, arrangement: 'pilot' });
  const a = climberAt(l, 0), b = climberAt(l, 0.5), c = climberAt(l, 1);
  assert.ok(a.x > l.x, 'outboard of her port side');
  assert.equal(a.y, 2.5);
  assert.ok(Math.abs(b.y - (2.5 + l.top) / 2) < 1e-9);
  assert.equal(c.y, l.top);
});
