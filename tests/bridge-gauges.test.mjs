import test from 'node:test';
import assert from 'node:assert/strict';
import { apparentWind, rotScale, CENTRE_FACES } from '../js/bridge-gauges.js';
import { DISPLAY } from '../js/console-displays.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test('gauges: the wind she feels, off her bow, from the true wind less her own way', () => {
  // Stopped: the true wind, off the bow.
  let w = apparentWind({ windFrom: 90, windKn: 20, cog: 0, sog: 0, hdg: 0 });
  near(w.rel, 90, 1e-9, 'rel'); near(w.kn, 20, 1e-9, 'kn');
  // Calm, making 12 kn: 12 kn dead ahead.
  w = apparentWind({ windFrom: 0, windKn: 0, cog: 45, sog: 12, hdg: 45 });
  near(w.rel, 0, 1e-9, 'ahead'); near(w.kn, 12, 1e-9, 'own way');
  // 10 kn on the starboard beam at 10 kn: 45° on the bow, 14.1 kn.
  w = apparentWind({ windFrom: 90, windKn: 10, cog: 0, sog: 10, hdg: 0 });
  near(w.rel, 45, 1e-9, 'rel'); near(w.kn, Math.SQRT2 * 10, 1e-9, 'kn');
  // A following wind as fast as she goes: none.
  assert.deepEqual(apparentWind({ windFrom: 180, windKn: 8, cog: 0, sog: 8, hdg: 0 }), { rel: 0, kn: 0 });
  // From port: over 180.
  near(apparentWind({ windFrom: 300, windKn: 15, cog: 30, sog: 0, hdg: 30 }).rel, 270, 1e-9, 'port beam');
});

test('gauges: the ROT dial\'s scale by her length; the centre unit clear of the displays and the sightline', () => {
  assert.deepEqual([rotScale(300), rotScale(150), rotScale(120), rotScale(50), rotScale(20), rotScale(undefined)], [30, 30, 60, 60, 120, 30]);
  const { gyro, telegraph } = CENTRE_FACES;
  assert.ok(gyro.x1 < telegraph.x0, 'gyro to port of the telegraph');
  for (const f of [gyro, telegraph]) {
    assert.ok(Math.abs(f.x0) < DISPLAY.inner - 0.04 && Math.abs(f.x1) < DISPLAY.inner - 0.04, 'between the displays\' casings');
    assert.ok(f.y0 >= DISPLAY.bottom - 0.02 && f.y1 <= 0.05, 'low on the face, under the sightline');
    near(f.x1 - f.x0, f.y1 - f.y0, 1e-9, 'square');
  }
});
