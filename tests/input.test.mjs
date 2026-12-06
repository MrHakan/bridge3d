import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, RESERVED, createInput, axisValue, helmFromAxis, telegraphFromAxis, keyLabel } from '../js/input.js';

test('the default map gives every order, and no key twice', () => {
  const input = createInput();
  const seen = new Map();
  for (const a of ACTIONS) {
    for (const k of input.keysOf(a.id).filter(Boolean)) {
      assert.ok(!seen.has(k), `${k} on ${a.id} and ${seen.get(k)}`);
      seen.set(k, a.id);
      assert.equal(input.actionOf(k), a.id);
    }
  }
  assert.equal(input.actionOf('A'), 'port', 'Shift+A is still A');
  assert.equal(input.actionOf('F1'), 'help');
  assert.equal(input.actionOf('z'), null);
});

test('a key moved to another order leaves the first, and reserved keys are refused', () => {
  const input = createInput();
  const r = input.bindKey('ack', 1, 'X');
  assert.equal(r.moved, 'midships');
  assert.equal(input.actionOf('x'), 'ack');
  assert.deepEqual(input.keysOf('midships'), [null, null]);
  assert.deepEqual(input.keysOf('ack'), ['k', 'x']);
  for (const k of RESERVED) assert.ok(input.bindKey('ack', 0, k).error, k);
  assert.equal(input.bindKey('nothing', 0, 'z').error, 'no such order');
  input.bindKey('ack', 0, null);
  assert.equal(input.actionOf('k'), null);
  input.reset();
  assert.equal(input.actionOf('k'), 'ack');
  assert.equal(input.actionOf('x'), 'midships');
});

test('controller buttons: one order each, moved like keys', () => {
  const input = createInput();
  input.bindButton('ack', 3);
  assert.equal(input.actionOfButton(3), 'ack');
  assert.equal(input.bindButton('silence', 3).moved, 'ack');
  assert.equal(input.buttonOf('ack'), null);
  assert.equal(input.actionOfButton(3), 'silence');
  input.bindButton('silence', null);
  assert.equal(input.actionOfButton(3), null);
});

test('the map survives a round trip through storage, and bad stored values fall back', () => {
  const a = createInput();
  a.bindKey('pause', 0, 'G');
  a.bindButton('ahead', 5);
  a.setPad({ enabled: true, helmAxis: 2, helmInvert: true, engineAxis: 3, deadZone: 0.15 });
  const b = createInput(JSON.parse(JSON.stringify(a)));
  assert.equal(b.actionOf('g'), 'pause');
  assert.equal(b.actionOfButton(5), 'ahead');
  assert.deepEqual(b.pad, { enabled: true, helmAxis: 2, helmInvert: true, engineAxis: 3, engineInvert: true, deadZone: 0.15 });

  const c = createInput({ keys: { port: ['Tab', 42], stbd: ['q'], lookPort: ['q', 'r'] }, buttons: { ack: -2 }, pad: { helmAxis: 99, deadZone: 7 } });
  assert.deepEqual(c.keysOf('port'), [null, null]);
  assert.equal(c.actionOf('q'), 'stbd', 'a key stored twice stays on the first order');
  assert.deepEqual(c.keysOf('lookPort'), [null, 'r']);
  assert.equal(c.buttonOf('ack'), null);
  assert.equal(c.pad.helmAxis, 0);
  assert.equal(c.pad.deadZone, 0.5);
  assert.equal(createInput('nonsense').actionOf('k'), 'ack');
});

test('axes: dead zone, rescale, inversion', () => {
  assert.equal(axisValue(0.05, 0.1), 0);
  assert.equal(axisValue(-0.1, 0.1), 0);
  assert.equal(axisValue(1, 0.1), 1);
  assert.equal(axisValue(-1, 0.1), -1);
  assert.ok(Math.abs(axisValue(0.55, 0.1) - 0.5) < 1e-12);
  assert.equal(axisValue(0.55, 0.1, true), -axisValue(0.55, 0.1));
  assert.equal(axisValue(3, 0), 1);
  assert.equal(axisValue(NaN, 0.1), 0);
});

test('a wheel gives helm orders to hard over, a lever the telegraph orders', () => {
  assert.equal(helmFromAxis(0), 0);
  assert.equal(helmFromAxis(1), 35);
  assert.equal(helmFromAxis(-1), -35);
  assert.equal(helmFromAxis(0.5), 18);
  assert.ok(Object.is(helmFromAxis(-0.001), 0), 'no negative zero');
  assert.equal(telegraphFromAxis(0), 0);
  assert.equal(telegraphFromAxis(0.01), 1, 'just out of the dead zone: dead slow ahead');
  assert.equal(telegraphFromAxis(0.25), 1);
  assert.equal(telegraphFromAxis(0.26), 2);
  assert.equal(telegraphFromAxis(0.5), 2);
  assert.equal(telegraphFromAxis(1), 4);
  assert.equal(telegraphFromAxis(-0.01), -1);
  assert.equal(telegraphFromAxis(-0.34), -2);
  assert.equal(telegraphFromAxis(-1), -3);
});

test('key labels', () => {
  assert.equal(keyLabel(' '), 'Space');
  assert.equal(keyLabel('ArrowLeft'), '←');
  assert.equal(keyLabel('q'), 'Q');
  assert.equal(keyLabel(null), '—');
});
