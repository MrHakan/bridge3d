// Bank effect (worked in js/colreg/sim-core.js, noted by js/bank.js): the stern drawn to the nearer bank and
// the bow sheered away, growing with the square of the speed; noted in the record once when it holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KN, createOwnShip, stepOwnShip, makeShipSpec, mulberry32, OWN_SHIPS, BANK_SHEER } from '../js/colreg/sim-core.js';
import { createBankWatch, bankSheer, bankRows, BANK_GUIDE } from '../js/bank.js';

/** Own ship heading north in 25 m of water, a vertical bank `off` metres beyond her starboard side (none if null). */
function bench({ off = null, kn = 12, ship = 'container' } = {}) {
  const def = OWN_SHIPS[ship];
  const spec = makeShipSpec(def.type, mulberry32(1), { L: def.L });
  spec.designT = spec.T;
  const own = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 0 });
  const wall = off == null ? Infinity : spec.B / 2 + off;
  own.env = { windFrom: 0, windKn: 0, leeway: false, current: null, depthAt: (e) => (e >= wall ? 2 : -25), isLand: (e) => e >= wall };
  own.speed = kn * KN;
  own.rudder = 0;
  const notes = [];
  const record = { event: (t, kind, text, extra) => notes.push({ t, kind, text, extra }) };
  const watch = createBankWatch({ record });
  let t = 0;
  const run = (secs, quiet = false) => { for (let i = 0; i < secs / 0.25; i++) { own.speed = kn * KN; stepOwnShip(own, 0.25); t += 0.25; watch.step(0.25, own, t, { quiet }); } };
  return { own, spec, notes, watch, run };
}

test('with a bank close to starboard she sheers to port; in open water she does not', () => {
  const open = bench();
  open.run(60);
  assert.equal(open.own.bank, 0);
  assert.ok(Math.abs(open.own.heading) < 0.5 || Math.abs(open.own.heading - 360) < 0.5, `${open.own.heading}`);
  assert.equal(open.notes.length, 0);

  const b = bench({ off: 0 });
  b.run(1);
  assert.ok(b.own.bank > 0.5, `bank ${b.own.bank}`);
  assert.ok(bankSheer(b.own) < 0, 'the sheer is to port');
  b.run(60);
  assert.ok(b.own.heading > 180 && b.own.heading < 359, `heading ${b.own.heading}`);
});

test('noted once when it holds, again only after it has eased; quiet in familiarisation', () => {
  const b = bench({ off: 0, kn: 12 });
  b.run(BANK_GUIDE.holdS - 1);
  assert.equal(b.notes.length, 0, 'not before it has held');
  b.run(30);
  assert.equal(b.notes.length, 1);
  assert.match(b.notes[0].text, /^Bank effect off the starboard bank at 12\.0 kn: the stern drawn towards it, the bow sheered to port/);
  assert.equal(b.notes[0].kind, 'note');
  assert.equal(b.watch.state.episodes, 1);
  assert.equal(b.watch.state.worst.side, 'starboard');
  const [row] = bankRows(b.watch);
  assert.equal(row.pass, null);
  assert.match(row.value, /^1 time; strongest 0\.\d\d°\/s off the starboard bank at 12\.0 kn$/);
  assert.deepEqual(bankRows(bench().watch), []);

  // Slow (the effect goes with the square of the speed): under the threshold, not noted.
  const slow = bench({ off: 0, kn: 5 });
  slow.run(60);
  assert.ok(Math.abs(bankSheer(slow.own)) < BANK_GUIDE.noteDegS, `${bankSheer(slow.own)}`);
  assert.ok(Math.abs(bankSheer(slow.own)) <= BANK_SHEER * (5 / 10) ** 2 + 1e-9);
  assert.equal(slow.notes.length, 0);

  const q = bench({ off: 0 });
  q.run(30, true);
  assert.equal(q.notes.length, 0);
  assert.equal(q.watch.state.on, true);
});
