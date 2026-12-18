import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { quayOf } from '../js/berths.js';
import { createFenders, hullOutline, FENDER_GUIDE } from '../js/fenders.js';

const RAD = Math.PI / 180;
// A 300 m quay running north from the origin, the water to its east.
const berth = { name: 'Test', quay: [0, 0, 0, 300], depth: 12, bollards: 25 };
const spec = { L: 200, B: 30 };
const MASS = 6e7;

function istanbul() {
  const chart = JSON.parse(readFileSync(new URL('../data/areas/istanbul.json', import.meta.url)));
  const bin = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length)));
}

/**
 * A session at Haydarpaşa: she lies parallel to the quay (or `angle`° to it, bow in), `gap` m off the
 * fenders, coming on at `across` m/s, with the wind (kn) onto the quay (+) or off it (−).
 */
function alongside(area, { hull = 'mmg', ship = 'container', across = 0.1, angle = 0, gap = 4, windKn = 0 } = {}) {
  const q = quayOf(area.chart.berths[0]);
  const s = createSession(area, { seed: 3, density: 'light', sea: 'calm', ship, hull, familiarise: true });
  const own = s.own, { L, B } = own.spec;
  own.heading = (Math.atan2(q.ue, q.un) / RAD - angle + 360) % 360;
  const off = FENDER_GUIDE.depth + B / 2 + (L / 2) * Math.sin(angle * RAD) + gap;
  own.e = q.ae + q.ue * 0.45 * q.L + q.we * off; own.n = q.an + q.un * 0.45 * q.L + q.wn * off;
  own.telegraph = 0; own.engine = 0; own.rot = 0; own.drift = [0, 0];
  if (s.hull.mmg) { own.speed = 0; s.hull.mmg.state.v = -across; } else own.speed = across / Math.sin(angle * RAD);
  if (windKn) { own.env.windKn = Math.abs(windKn); own.env.windFrom = (Math.atan2(q.we * Math.sign(windKn), q.wn * Math.sign(windKn)) / RAD + 360) % 360; }
  const sideOff = () => (own.e - q.ae) * q.we + (own.n - q.an) * q.wn - B / 2;
  return { s, own, sideOff };
}

function run(c, seconds) {
  let least = Infinity;
  for (let i = 0; i < seconds * 4 && !c.s.result; i++) { c.s.step(0.25); least = Math.min(least, c.sideOff()); }
  return least;
}

test('fenders: her waterline outline lies within her length and beam, the same both sides', () => {
  const pts = hullOutline(spec);
  assert.ok(pts.every(([x, y]) => Math.abs(x) <= spec.L / 2 && Math.abs(y) <= spec.B / 2));
  assert.deepEqual(pts[0], [100, 0]);
  const side = (s) => pts.filter(([, y]) => Math.sign(y) === s).map(([x, y]) => [x, Math.abs(y)]);
  assert.deepEqual(side(1), side(-1));
  assert.ok(pts.filter(([, y]) => y === spec.B / 2).length >= 5, 'her parallel body is on the fenders');
});

test('fenders: they push her off the quay, square to it, and only when she is in them', () => {
  const f = createFenders([berth], spec, MASS);
  // Parallel, her side 1.0 m off the quay: 0.2 m into the fenders. Heading north, the quay to port.
  const own = { e: 16, n: 150, heading: 0, rot: 0 };
  const F = f.forces(own, [0, 0], 0);
  assert.ok(F.Y > 0, 'pushed to starboard, off the quay');
  assert.ok(Math.abs(F.X) < 1e-6 * F.Y && Math.abs(F.N) < 1e-3 * F.Y * spec.L, 'square to her, no turning');
  // The spring's stiffness gives her the guide's period on the fenders.
  const k = F.Y / (0.2 * pts(spec));
  assert.ok(Math.abs(2 * Math.PI * Math.sqrt(MASS / (k * pts(spec))) - FENDER_GUIDE.periodS) < 0.01);
  // Clear of them, or past the quay's ends, nothing; beyond reach, not near.
  assert.equal(f.forces({ ...own, e: 17.5 }, [0, 0], 1), null);
  assert.equal(f.forces({ ...own, n: 500 }, [0, 0], 2), null);
  assert.equal(f.near({ e: 600, n: 150 }), false);
  assert.equal(f.near(own), true);
  // Bow in, only her bow touches: she is turned off the quay.
  const bow = f.forces({ e: 16 + 64 * Math.sin(5 * RAD), n: 150, heading: -5, rot: 0 }, [0, 0], 10);
  assert.ok(bow && bow.N > 0, 'her bow is turned to starboard, off the quay');
  // Moving along the quay, the fenders' friction holds her back.
  assert.ok(f.forces(own, [0, 0.5], 20).X < 0);
  function pts(sp) { return hullOutline(sp).filter(([, y]) => y === -sp.B / 2).length; }
});

test('fenders: a landing is graded on her speed onto them, along the quay and her angle to it', () => {
  const f = createFenders([berth], spec, MASS);
  f.forces({ e: 16.1, n: 150, heading: 0, rot: 0 }, [-0.08, 0.02], 0);
  let [ev] = f.take();
  assert.equal(ev.kind, 'landing');
  assert.deepEqual([ev.landing.good, ev.landing.heavy, +ev.landing.across.toFixed(2), +ev.landing.along.toFixed(2)], [true, false, 0.08, 0.02]);
  // Still on them: the same landing.
  f.forces({ e: 16.1, n: 150, heading: 0, rot: 0 }, [-0.3, 0], 1);
  assert.deepEqual(f.take(), []);
  // Apart for longer than the guide's, a new one: heavy.
  f.forces({ e: 16.1, n: 150, heading: 0, rot: 0 }, [-0.3, 0], 1 + FENDER_GUIDE.apartS + 1);
  [ev] = f.take();
  assert.equal(ev.kind, 'heavy');
  assert.equal(f.state.landings.length, 2);
  // Faster than they take: damage.
  const g = createFenders([berth], spec, MASS);
  g.forces({ e: 16.1, n: 150, heading: 0, rot: 0 }, [-0.6, 0], 0);
  assert.deepEqual(g.take().map((e) => e.kind), ['heavy', 'damage']);
  assert.ok(g.state.damage.fast);
});

test('fenders: on the MMG hull a slow landing lies her alongside, a fast one is heavy, a faster one strikes the quay', () => {
  const area = istanbul();
  const slow = alongside(area, { across: 0.1 });
  const least = run(slow, 60);
  assert.equal(slow.s.result, null);
  assert.ok(least > FENDER_GUIDE.depth - FENDER_GUIDE.rated && least < FENDER_GUIDE.depth, `side ${least.toFixed(2)} m off the quay`);
  assert.deepEqual(slow.s.fenders.state.landings.map((l) => [l.good, l.heavy]), [[true, false]]);
  assert.ok(slow.s.record.events.some((e) => /^Alongside Haydarpaşa: 0\.\d\d m\/s onto the fenders/.test(e.text)));
  const heavy = alongside(area, { across: 0.3 });
  run(heavy, 60);
  assert.equal(heavy.s.result, null);
  assert.ok(heavy.s.record.events.some((e) => /^Heavy landing at Haydarpaşa/.test(e.text) && e.level === 'caution'));
  const fast = alongside(area, { across: 0.7 });
  run(fast, 60);
  assert.equal(fast.s.result?.kind, 'collision');
  assert.match(fast.s.result.text, /^Struck the quay at Haydarpaşa/);
});

test('fenders: the wind onto the quay holds her on the fenders without damage; off it, she drifts away', () => {
  const area = istanbul();
  const on = alongside(area, { across: 0.02, windKn: 25 });
  const least = run(on, 240);
  assert.equal(on.s.result, null);
  assert.ok(least > FENDER_GUIDE.depth - FENDER_GUIDE.rated, `${least.toFixed(2)} m`);
  assert.ok(on.sideOff() < FENDER_GUIDE.depth, 'still on the fenders after four minutes');
  const off = alongside(area, { across: 0.02, windKn: -25 });
  run(off, 240);
  assert.ok(off.sideOff() > 20, `${off.sideOff().toFixed(1)} m off`);
});

test('fenders: on the steering model she is set back onto their face, never through it', () => {
  const area = istanbul();
  const tug = alongside(area, { hull: 'steering', ship: 'tug', across: 0.3, angle: 20 });
  const least = run(tug, 120);
  assert.equal(tug.s.result, null);
  assert.ok(least > 0, `${least.toFixed(2)} m`);
  assert.equal(tug.s.fenders.state.landings[0]?.heavy, true);
  const ship = alongside(area, { hull: 'steering', across: 0.05, angle: 4 });
  assert.ok(run(ship, 120) > 0);
});
