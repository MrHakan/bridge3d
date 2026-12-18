// A trainee's tug's line to another ship (#120 step 7, js/net/towline.js): passed within reach at her
// speed, its pull on both ends when taut, parted when snatched, let go by either.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTowlines, bodyForce, fairleads, hookX, pointOn, TOWLINE_GUIDE, LINE_TEXT } from '../js/net/towline.js';

const SHIP = { L: 220, B: 32, type: 'container', name: 'Delta' };
const TUG = { L: 32, B: 11, type: 'tug', name: 'Kuvvet' };
const ship = (over = {}) => ({ e: 0, n: 0, heading: 0, speed: 0, drift: [0, 0], spec: SHIP, ...over });
/** A tug ahead of her bow, heading away from it, her hook `gap` metres off the fairlead. */
const tugAhead = (gap, over = {}) => ({ e: 0, n: fairleads(SHIP)[0].x + gap - hookX(TUG), heading: 0, speed: 0, drift: [0, 0], spec: TUG, ...over });

test('towline: a force in her own frame, ahead, to starboard and turning her', () => {
  const north = ship({ heading: 0 }), east = ship({ heading: 90 });
  assert.deepEqual(Object.values(bodyForce(north, 0, 1000, 100)).map(Math.round), [1000, 0, 0]);
  const f = bodyForce(north, 1000, 0, 100);
  assert.equal(Math.round(f.X), 0); assert.equal(Math.round(f.Y), 1000); assert.equal(Math.round(f.N), 100000, 'a pull to starboard at her bow turns her bow to starboard');
  assert.equal(Math.round(bodyForce(east, 0, 1000, 0).Y), -1000, 'heading east, a pull to the north is to port');
  assert.deepEqual(pointOn(east, 100).map(Math.round), [100, 0]);
});

test('towline: passed only by a tug, within reach of a free fairlead, at her speed', () => {
  const t = createTowlines();
  const ships = [{ seat: 1, ship: ship() }];
  assert.match(t.fast(2, { ...tugAhead(5), spec: { ...TUG, type: 'ferry' } }, ships).why, /Only a tug/);
  assert.match(t.fast(2, tugAhead(TOWLINE_GUIDE.reachM + 5), ships).why, /No ship's fairlead within 80 m/);
  assert.match(t.fast(2, tugAhead(10, { speed: 3 }), ships).why, /Match her speed first: you are 3\.0 m\/s off/);
  const r = t.fast(2, tugAhead(10), ships);
  assert.equal(r.line.at, 'bow');
  assert.equal(r.line.len, 10 + TOWLINE_GUIDE.slackM);
  assert.deepEqual(LINE_TEXT.fast(r.line), { tug: "Your line is fast on Delta's bow.", ship: "Kuvvet's line is fast on your bow." });
  assert.match(t.fast(2, tugAhead(10), ships).why, /already fast/);
  assert.match(t.fast(3, tugAhead(8), ships).why, /Delta has a tug on her bow already/);
  // Her stern's fairlead is free.
  const aft = { e: 0, n: fairleads(SHIP)[1].x - 8 - hookX(TUG), heading: 180, speed: 0, drift: [0, 0], spec: TUG };
  assert.equal(t.fast(3, aft, ships).line.at, 'stern');
  assert.equal(t.of(1).length, 2);
});

test('towline: slack, no pull; taut, she is pulled toward the tug and the tug back toward her; snatched, it parts', () => {
  const t = createTowlines();
  const s = ship(), g = tugAhead(10);
  t.fast(2, g, [{ seat: 1, ship: s }]);
  const pose = (seat) => (seat === 1 ? s : seat === 2 ? g : null);
  assert.equal(t.step(0.1, pose).forces.size, 0, 'slack');
  g.n += TOWLINE_GUIDE.slackM + 3;    // three metres of stretch
  t.step(0.1, pose);
  const { forces } = t.step(0.1, pose);
  const bpN = TOWLINE_GUIDE.bpT * 1000 * 9.80665, want = bpN * 3 / TOWLINE_GUIDE.stretchM;
  assert.ok(Math.abs(forces.get(1).X - want) < 1, `she is pulled ahead: ${forces.get(1).X}`);
  assert.ok(Math.abs(forces.get(1).Y) < 1e-6 && Math.abs(forces.get(1).N) < 1e-3);
  assert.ok(Math.abs(forces.get(2).X + want) < 1, 'the tug is held back');
  assert.ok(Math.abs(t.list[0].tension - 30) < 0.1, `half her bollard pull: ${t.list[0].tension}`);
  // The tug off her bow to starboard: the pull turns her bow to starboard.
  g.e += 20;
  const f = t.step(0.1, pose).forces.get(1);
  assert.ok(f.Y > 0 && f.N > 0);
  // A snatch past 2.5 times her bollard pull parts it.
  g.n += 20;
  const { ended } = t.step(0.1, pose);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].why, 'parted');
  assert.match(LINE_TEXT.parted(ended[0]).ship, /^Kuvvet's line on your bow parted at \d+ t\.$/);
  assert.equal(t.size, 0);
});

test('towline: either master lets go; a ship gone takes her lines with her', () => {
  const t = createTowlines();
  const s = ship();
  t.fast(2, tugAhead(10), [{ seat: 1, ship: s }]);
  assert.equal(t.letGo(1).length, 1, 'the ship lets go the tug\'s line');
  assert.equal(t.size, 0);
  t.fast(2, tugAhead(10), [{ seat: 1, ship: s }]);
  assert.equal(t.letGo(2)[0].ship, 1);
  t.fast(2, tugAhead(10), [{ seat: 1, ship: s }]);
  const { ended } = t.step(0.1, (seat) => (seat === 2 ? tugAhead(10) : null));
  assert.equal(ended[0].why, 'gone');
  assert.equal(t.size, 0);
});
