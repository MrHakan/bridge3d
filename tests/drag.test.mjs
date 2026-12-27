import test from 'node:test';
import assert from 'node:assert/strict';
import { dragSurface, wheelSteps, wheelTurn, SLOP, PINCH_STEP, WHEEL } from '../js/drag.js';

/** A surface in Node: its gestures as a list, and events sent to it by hand. */
function surface() {
  const on = {}, log = [];
  const el = { addEventListener: (t, f) => (on[t] ??= []).push(f), setPointerCapture() {} };
  dragSurface(el, {
    start: (x, y, again) => log.push(['start', x, y, again]),
    move: (dx, dy) => log.push(['move', dx, dy]),
    pinch: (dir) => log.push(['pinch', dir]),
    end: ({ click }) => log.push(['end', click])
  });
  let stopped = false;
  const send = (type, x = 0, y = 0, id = 1, extra = {}) => {
    stopped = false;
    for (const f of on[type] ?? []) f({ type, clientX: x, clientY: y, pointerId: id, button: 0, isPrimary: id === 1, pointerType: 'touch', isTrusted: true, timeStamp: 0, stopImmediatePropagation() { stopped = true; }, ...extra });
    return stopped;
  };
  return { log, send };
}

test('a press that hardly moves is a click; one that goes further is a drag from where it began', () => {
  const a = surface();
  a.send('pointerdown', 100, 100);
  a.send('pointermove', 100 + SLOP.touch - 1, 100);
  a.send('pointerup', 100 + SLOP.touch - 1, 100);
  assert.deepEqual(a.log, [['start', 100, 100, false], ['end', true]]);
  assert.equal(a.send('click'), false);
  const b = surface();
  b.send('pointerdown', 100, 100);
  b.send('pointermove', 130, 80);
  b.send('pointermove', 101, 100);
  b.send('pointerup', 101, 100);
  assert.deepEqual(b.log, [['start', 100, 100, false], ['move', 30, -20], ['move', 1, 0], ['end', false]]);
  assert.equal(b.send('click', 101, 100), true, "the browser's click after a drag is dropped");
  assert.equal(b.send('click', 101, 100), false, 'and only that one');
});

test("the browser makes no fling of a drag, or it drops the click of the next tap", () => {
  const s = surface();
  let prevented = 0;
  const preventDefault = () => { prevented++; };
  s.send('touchmove', 0, 0, 1, { cancelable: true, preventDefault });
  assert.equal(prevented, 1);
  s.send('touchmove', 0, 0, 1, { cancelable: false, preventDefault });
  assert.equal(prevented, 1, 'one that can not be is left');
});

test('a gesture the browser takes away, and another button, are no click', () => {
  const s = surface();
  s.send('pointerdown', 10, 10, 1, { button: 2 });
  assert.deepEqual(s.log, []);
  s.send('pointerdown', 10, 10);
  s.send('pointercancel', 10, 10);
  s.send('lostpointercapture', 10, 10);
  assert.deepEqual(s.log, [['start', 10, 10, false], ['end', false]]);
});

test('two fingers step the range without dragging, then drag together, and one carries on alone', () => {
  const s = surface();
  s.send('pointerdown', 100, 100, 1);
  s.send('pointerdown', 200, 100, 2);
  s.log.length = 0;
  // Opened evenly: the middle stays where it was.
  const by = 100 * (PINCH_STEP - 1) / 2 + 1;
  s.send('pointermove', 100 - by, 100, 1);
  s.send('pointermove', 200 + by, 100, 2);
  assert.deepEqual(s.log.map((l) => l[0]), ['pinch', 'start']);
  assert.equal(s.log[0][1], -1, 'opened: a smaller range');
  s.log.length = 0;
  // Closed: a larger one.
  s.send('pointermove', 125, 100, 1);
  s.send('pointermove', 175, 100, 2);
  assert.ok(s.log.some((l) => l[0] === 'pinch' && l[1] === 1), JSON.stringify(s.log));
  s.log.length = 0;
  s.send('pointermove', 125, 180, 1);
  s.send('pointermove', 175, 180, 2);
  assert.ok(s.log.some((l) => l[0] === 'move' && l[2] > 30), JSON.stringify(s.log));
  s.send('pointerup', 175, 180, 2);
  s.log.length = 0;
  s.send('pointermove', 135, 180, 1);
  assert.deepEqual(s.log, [['move', 10, 0]]);
  s.send('pointerup', 135, 180, 1);
  assert.deepEqual(s.log.at(-1), ['end', false]);
});

test('the wheel: a notch is a step, a stroke on a trackpad a few, and a turn back counts at once', () => {
  const ev = (timeStamp, deltaY, extra) => ({ timeStamp, deltaY, deltaX: 0, deltaMode: 0, ctrlKey: false, ...extra });
  const notch = wheelSteps();
  assert.deepEqual([0, 400, 800, 900].map((t, i) => notch(ev(t, i === 3 ? -120 : 120))), [1, 1, 1, -1]);
  // Sixty small turns in a second: 6 px each.
  const pad = wheelSteps();
  let n = 0;
  for (let i = 0; i < 60; i++) n += pad(ev(i * 16, 6));
  assert.ok(n >= 3 && n <= 5, `${n} steps`);
  // A flick: large turns packed together are held to one step a gap.
  const flick = wheelSteps();
  let f = 0;
  for (let i = 0; i < 30; i++) f += flick(ev(i * 16, 150));
  assert.ok(f <= Math.ceil(30 * 16 / WHEEL.gapMs), `${f} steps`);
  assert.equal(wheelSteps()(ev(0, 3, { deltaX: 40 })), 0, 'a sideways stroke');
  assert.equal(wheelTurn({ deltaY: 0, deltaX: 5, shiftKey: true }), 5);
  assert.equal(wheelTurn({ deltaY: 0, deltaX: 5, shiftKey: false }), 0);
});
