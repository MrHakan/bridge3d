import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, RESERVED, createInput, axisValue, helmFromAxis, telegraphFromAxis, keyLabel, keyOf, shiftModifies, steadyStep, plainKey } from '../js/input.js';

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
  assert.equal(input.actionOf('r'), 'sound');
  assert.equal(input.actionOf(';'), null);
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

test('the keypad keys are their own keys, not the ones above the letters', () => {
  assert.equal(keyOf({ key: '1', code: 'Numpad1', location: 3 }), 'Numpad1');
  assert.equal(keyOf({ key: '1', code: 'Digit1', location: 0 }), '1');
  assert.equal(keyOf({ key: 'G', code: 'KeyG', location: 0 }), 'g');
  const input = createInput();
  input.bindKey('ack', 1, 'Numpad1');
  assert.equal(input.actionOf('Numpad1'), 'ack');
  assert.equal(input.actionOf('1'), 'layoutBridge', 'the top-row 1 keeps its order');
  assert.equal(keyLabel('Numpad1'), 'Num 1');
  assert.equal(keyLabel('NumpadAdd'), 'Num +');
});

test('Shift is a modifier for letters and named keys, not for a character typed with it', () => {
  assert.equal(shiftModifies('a'), true);
  assert.equal(shiftModifies('A'), true);
  assert.equal(shiftModifies('ArrowLeft'), true);
  assert.equal(shiftModifies('Delete'), true);
  assert.equal(shiftModifies('?'), false);
  assert.equal(shiftModifies('+'), false);
});

test('an axis resting on a step boundary holds its order; a real move gives the next', () => {
  const at = (raw) => axisValue(raw, 0.1);
  let h = steadyStep(helmFromAxis, at(0.549), null, 0.5 / 35);
  const first = h;
  for (const raw of [0.551, 0.549, 0.551, 0.549, 0.551]) h = steadyStep(helmFromAxis, at(raw), h, 0.5 / 35);
  assert.equal(h, first, 'no flicker between 17° and 18°');
  h = steadyStep(helmFromAxis, at(0.58), h, 0.5 / 35);
  assert.equal(h, helmFromAxis(at(0.58)));
  let e = steadyStep(telegraphFromAxis, at(-0.549), null, 0.03);
  const e0 = e;
  for (const raw of [-0.551, -0.549, -0.551]) e = steadyStep(telegraphFromAxis, at(raw), e, 0.03);
  assert.equal(e, e0);
  assert.equal(steadyStep(telegraphFromAxis, at(1), e, 0.03), 4, 'full ahead when the lever is right forward');
});

test('a button stored on two orders stays on the first; the controller settings are read without copying', () => {
  const input = createInput({ buttons: { port: 0, ack: 0, stbd: 1 } });
  assert.equal(input.buttonOf('port'), 0);
  assert.equal(input.buttonOf('ack'), null);
  assert.equal(input.buttonOf('stbd'), 1);
  assert.equal(input.pad, input.pad);
  assert.ok(Object.isFrozen(input.pad));
  input.setPad({ enabled: true });
  assert.equal(input.pad.enabled, true);
});

test('every order on the screen can be put on a key: hard over, stop, the rudder limit', () => {
  for (const id of ['hardPort', 'hardStbd', 'stop', 'rudderLimit']) assert.ok(ACTIONS.some((a) => a.id === id), id);
});

test('the lever back at the centre rings STOP; the wheel at the centre and the ends gives midships and hard over', () => {
  const ramp = (step, from, to, margin) => {
    let last = null;
    for (let i = 0; i <= 60; i++) last = steadyStep(step, axisValue(from + (to - from) * i / 60, 0.1), last, margin);
    return last;
  };
  let e = ramp(telegraphFromAxis, 0, 1, 0.03);
  assert.equal(e, 4);
  let last = e;
  for (let i = 0; i <= 60; i++) last = steadyStep(telegraphFromAxis, axisValue(1 - i / 60, 0.1), last, 0.03);
  assert.equal(last, 0, 'ahead and back: STOP');
  last = ramp(telegraphFromAxis, 0, -1, 0.03);
  for (let i = 0; i <= 60; i++) last = steadyStep(telegraphFromAxis, axisValue(-1 + i / 60, 0.1), last, 0.03);
  assert.equal(last, 0, 'astern and back: STOP');
  let h = ramp(helmFromAxis, 0, 1, 0.5 / 35);
  assert.equal(h, 35);
  for (let i = 0; i <= 60; i++) h = steadyStep(helmFromAxis, axisValue(1 - i / 60, 0.1), h, 0.5 / 35);
  assert.equal(h, 0, 'hard a-starboard and back: midships');
  assert.equal(ramp(helmFromAxis, 0, -1, 0.5 / 35), -35, 'full port travel is hard a-port');
  // Just past the dead zone's edge is still the centre.
  assert.equal(steadyStep(telegraphFromAxis, 0.01, 0, 0.03), 0);
});

test('a character typed with Option or AltGr is a key of its own; Ctrl, Cmd and Alt with letters are not orders', () => {
  assert.equal(plainKey({ key: 'g' }), true);
  assert.equal(plainKey({ key: 'g', ctrlKey: true }), false);
  assert.equal(plainKey({ key: 'g', metaKey: true }), false);
  assert.equal(plainKey({ key: 'g', altKey: true }), false);
  assert.equal(plainKey({ key: 'ArrowLeft', altKey: true }), false);
  assert.equal(plainKey({ key: '[', altKey: true }), true, 'Option+8 on a Turkish Mac');
  assert.equal(plainKey({ key: '[', altKey: true, ctrlKey: true }), true, 'AltGr on Windows');
  assert.equal(shiftModifies(keyOf({ key: '4', code: 'Numpad4', location: 3 })), true, 'Shift with a keypad key is the modifier');
});

test('an order added since the map was stored does not take a key the stored map uses', () => {
  const input = createInput({ keys: { pause: ['f', null], binoculars: ['g', null] } });
  assert.equal(input.actionOf('f'), 'pause');
  assert.equal(input.actionOf('g'), 'binoculars');
  assert.deepEqual(input.keysOf('fogProgramme').filter(Boolean), []);
  assert.deepEqual(input.keysOf('whistle').filter(Boolean), []);
});
