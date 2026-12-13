import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTide, DOVER_TIDE, TIDE_PERIOD_S } from '../js/tide.js';

test('the tide: HW and LW at the port\'s mean levels, half a period apart', () => {
  const sp = createTide(DOVER_TIDE, { range: 'springs', hwS: 3600 });
  assert.ok(Math.abs(sp.height(3600) - 6.8) < 1e-9);
  assert.ok(Math.abs(sp.height(3600 + TIDE_PERIOD_S / 2) - 0.8) < 1e-9);
  const np = createTide(DOVER_TIDE, { range: 'neaps', hwS: 0 });
  assert.ok(Math.abs(np.height(0) - 5.3) < 1e-9 && Math.abs(np.height(TIDE_PERIOD_S / 2) - 2.1) < 1e-9);
  assert.ok(Math.abs(sp.fromHw(3600 + 2 * 3600) - 2) < 1e-9);
  assert.ok(Math.abs(sp.fromHw(3600 - 4 * 3600) + 4) < 1e-9);
});

test('the stream: north-east-going at its fastest at HW +2, south-west-going at HW −4, slack between', () => {
  const sp = createTide(DOVER_TIDE, { range: 'springs', hwS: 0 });
  assert.ok(Math.abs(sp.stream(2 * 3600) - 2.6) < 1e-9);
  const ebb = sp.stream(2 * 3600 - TIDE_PERIOD_S / 2);
  assert.ok(Math.abs(ebb + 2.9) < 1e-9, `${ebb}`);
  // Slack a quarter period from each peak (about HW −1 and HW +5).
  assert.ok(Math.abs(sp.stream(2 * 3600 - TIDE_PERIOD_S / 4)) < 1e-9);
  const np = createTide(DOVER_TIDE, { range: 'neaps', hwS: 0 });
  assert.ok(Math.abs(np.stream(2 * 3600) - 1.8) < 1e-9);
  // The briefing's line.
  assert.match(sp.describe(2 * 3600), /^Springs: HW Dover 0000 UTC \(6\.8 m\), LW 0\.8 m\. Now HW \+2\.0 h: height of tide \d\.\d m, the stream in the narrows 2\.6 kn north-east-going\.$/);
});
