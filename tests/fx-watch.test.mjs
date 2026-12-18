import test from 'node:test';
import assert from 'node:assert/strict';
import { createFxWatch, FX_WATCH } from '../js/fx-watch.js';

const feed = (w, dt, seconds) => {
  let fired = 0;
  for (let t = 0; t < seconds * 1000; t += dt) fired = w.frame(dt) || fired;
  return fired;
};

test('a fast machine is never offered Lite: 60 and 31 frames a second for a minute', () => {
  for (const dt of [16.7, 32]) assert.equal(feed(createFxWatch(), dt, 60), 0, `${dt} ms`);
});

test('Full at 22 frames a second fires once, after the 10 s of grace and 5 s of drawing, with the rate it saw', () => {
  const w = createFxWatch();
  assert.equal(feed(w, 45, 14.9), 0, 'not before 15 s');
  const fps = feed(w, 45, 0.2);
  assert.ok(Math.abs(fps - 1000 / 45) < 0.01, `${fps}`);
  assert.equal(w.fired, true);
  assert.equal(feed(w, 45, 30), 0, 'once only');
});

test('the median decides: a few long frames among fast ones do not fire it, most of them slow do', () => {
  const mixed = (slowShare) => {
    const w = createFxWatch({ graceMs: 0 });
    let fired = 0;
    for (let i = 0; i < 400; i++) fired = w.frame((i % 10) < slowShare * 10 ? 60 : 16) || fired;
    return fired;
  };
  assert.equal(mixed(0.3), 0, '3 in 10 frames slow');
  assert.ok(mixed(0.6) > 0, '6 in 10 frames slow');
});

test('a software renderer at 1 frame a second is offered Lite too', () => {
  assert.ok(feed(createFxWatch(), 1100, 16.5) > 0);
});

test('a gap (a stall) or reset() starts the window again', () => {
  const w = createFxWatch({ graceMs: 0 });
  feed(w, 50, 4);
  w.frame(FX_WATCH.gapMs + 1);
  assert.equal(feed(w, 50, 4), 0, 'the 4 s before the gap do not count');
  w.reset();
  assert.equal(feed(w, 50, 4), 0, 'nor the 4 s before reset()');
  assert.ok(feed(w, 50, 1.1) > 0);
  assert.equal(createFxWatch().frame(NaN), 0);
});
