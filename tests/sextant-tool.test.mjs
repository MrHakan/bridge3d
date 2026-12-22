import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOL, armTurn, readingAt, rocked } from '../js/sextant-tool.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? ''} ${a} ≈ ${b}`);

test('sextant: the arm turns half the angle it reads, and a drag to a place on the arc sets what stands there', () => {
  assert.equal(armTurn(0), -30);
  assert.equal(armTurn(120 * 60), 30);
  for (const deg of [0, 36.5, 60, 119]) {
    // Straight down from the pivot, turned as the arm is (clockwise on the screen).
    const a = armTurn(deg * 60) * Math.PI / 180, x = TOOL.px - Math.sin(a) * TOOL.r, y = TOOL.py + Math.cos(a) * TOOL.r;
    near(readingAt(x, y), deg * 60, 1e-6, `${deg}°`);
  }
});

test('sextant: rocked, the image swings to the side and up, the same both ways, and is lowest upright', () => {
  assert.equal(rocked(36 * 60, 0).up, 0);
  let last = 0;
  for (const r of [1, 2, 4, 8]) {
    const a = rocked(36 * 60, r), b = rocked(36 * 60, -r);
    assert.ok(a.up > last, `higher at ${r}°`);
    near(a.up, b.up, 1e-9);
    near(a.side, -b.side, 1e-9);
    last = a.up;
  }
  near(rocked(36 * 60, 5).up * 60, 9.2, 0.3, 'minutes at 5°');
});
