import test from 'node:test';
import assert from 'node:assert/strict';
import { createCyclone, cycloneRows, onCourse, CYCLONE_GUIDE } from '../js/cyclone.js';
import { createSession, SEA_STATES, seaForWind } from '../js/sim.js';
import { loadArea } from '../js/areas/areas.js';
import { assess, briefing } from '../js/exercise.js';
import { windAt, semicircle, centreBearing, dangerRadius, normalPressure, degrees } from '../js/cyclone.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} against ${b}`);

test('Holland at the four cardinal points, with 20° of inflow and opposite circulations', () => {
  // At Rm = 24 NM, x = 1. p = 950 + 63/e = 973.18 hPa. At 18°, |f|r/2 = 1.001 m/s.
  // 0.9 (sqrt(1.4 × 6300 / (1.15 e) + 1.001²) − 1.001) / (1852/3600) = 91.19 kn.
  // North of the eye in the north: blowing west and 20° south, hence FROM 070°.
  // In the south: blowing east and 20° south, FROM 290°. Rotate each by 90° round the eye.
  for (const lat of [18, -18]) {
    for (const az of [0, 90, 180, 270]) {
      const w = windAt({ lat, course: 0, speed: 0 }, 24, az);
      near(w.pressure, 973.18); near(w.kn, 91.19);
      near(w.from, (az + (lat > 0 ? 70 : 290)) % 360);
      near(centreBearing(w.from, lat), (az + 180) % 360);
    }
    // A north-going storm. At Rm Chen's multiplier is one. On the right (N) or left (S),
    // N = 91.19 cos 20° + 12, |E| = 91.19 sin 20°; opposite, subtract the 12 instead.
    const eye = { lat, course: 0, speed: 12 };
    const a = windAt(eye, 24, lat > 0 ? 90 : 270);
    near(a.kn, 102.55); near(a.from, lat > 0 ? 162.29 : 197.71);
    near(windAt(eye, 24, lat > 0 ? 270 : 90).kn, 80.02);
    near(windAt(eye, 0, 0).kn, 0); near(windAt(eye, 0, 0).pressure, 950);
    near(windAt({ ...eye, speed: 0 }, 100, 0).kn, 45.93);
  }
});

test('a shift through north, a steady wind in the path, and the pressure tide in local time', () => {
  assert.equal(degrees(359.96), '000°');
  for (const lat of [18, -18]) {
    assert.equal(semicircle(355, 5, lat), lat > 0 ? 'dangerous' : 'navigable');
    assert.equal(semicircle(5, 355, lat), lat > 0 ? 'navigable' : 'dangerous');
    assert.equal(semicircle(180, 180, lat), 'path');
  }
  near(normalPressure(14, -60), normalPressure(2, -60));
  assert.ok(normalPressure(14, -60) > normalPressure(8, -60));
});

test('1-2-3 widens the largest 34 kt radius at each forecast time, not the one at issue', () => {
  assert.deepEqual([0, 24, 48, 72].map((h, i) => dangerRadius(h, 160 - 10 * i)), [160, 250, 340, 430]);
});

test('the wind on the bow or quarter, mirrored south; not the wrong side', () => {
  for (const sign of [1, -1]) {
    assert.ok(onCourse('dangerous', sign, 355, 355 + sign * 25));
    assert.ok(!onCourse('dangerous', sign, 355, 355 - sign * 25));
    for (const side of ['path', 'navigable']) {
      assert.ok(onCourse(side, sign, 10, 10 + sign * 135));
      assert.ok(!onCourse(side, sign, 10, 10 + sign * 25));
    }
  }
});

test('on watch lying stopped: swell before the glass falls, bands of rain, the eye still inside R34', () => {
  for (const mode of ['atlantic', 'pacific']) {
    for (const seed of [1, 2, 5]) {
      const c = createCyclone(mode, seed), p = c.origin;
      const side = seed === 1 ? 'dangerous' : seed === 2 ? 'navigable' : 'path';
      assert.equal(c.watch.side, side);
      assert.equal(c.now.side, side);
      assert.ok(c.now.swell.period > 12 && c.now.deficit < 3);
      assert.ok(c.now.swell.height > 0 && c.trace.length > 12);
      c.answer(0, side, centreBearing(c.watch.from, p.lat));
      c.plot(0);
      const initial = c.chart;
      assert.deepEqual(initial.points.map((f) => f.radius - f.r34), [0, 100, 200, 300]);
      assert.ok(initial.points[3].lat * Math.sign(p.lat) > 20);
      let rain = false;
      for (let t = 30; t <= 30 * 3600; t += 30) {
        c.step(t, p.lat, p.lon, { telegraph: 0 });
        if (c.now.precip === 'heavy') rain = true;
        if (seed === 5 && t === 24 * 3600) { near(c.now.kn, 0); assert.ok(c.now.inside); }
      }
      assert.ok(rain && c.firstFall < c.firstEntry && c.insideS > 3600);
      assert.equal(c.chart, initial, 'the old plot stays until she updates it');
      assert.notEqual(c.warning, initial);
      const rows = cycloneRows(c, { over: true });
      const passed = (id) => rows.find((r) => r.id === `cyclone-${id}`).pass;
      assert.ok(passed('side') && passed('bearing') && passed('plot'));
      assert.equal(passed('clear'), false); assert.equal(passed('action'), false);
    }
  }
});

test('session: new origin, radio warnings, rebase, time warp and an early alteration in the south', async () => {
  const area = await loadArea('ocean'), opts = { seed: 1, cyclone: 'pacific' };
  const s = createSession(area, opts), c = s.cyclone;
  assert.ok(c?.on && s.projection.lat0 < 0 && area.projection.lat0 === 36);
  assert.match(JSON.stringify(briefing(s)), /semicircle/);
  assert.equal(s.traffic.ships.length, 0);
  assert.equal(s.own.env.windKn, c.now.kn);
  assert.equal(seaForWind(120), Object.keys(SEA_STATES).sort((a, b) => SEA_STATES[b].windKn - SEA_STATES[a].windKn)[0]);
  s.setWarp(99); s.advance(0.1); assert.ok(s.time >= 7 && s.time <= 7.2);
  assert.match(s.satc.egc[0].text, /64 KT/);
  assert.equal(s.navtex.messages[0].text, s.satc.egc[0].text);
  c.answer(s.time, 'navigable', 1);
  c.plot(s.time);
  s.steering.setMode('auto'); s.steering.setTo(c.now.from + 25); s.setTelegraph(4);
  while (s.time < 3600 && !s.result) s.step();
  assert.ok(c.action && c.action.at > 0);
  const rows = assess(s);
  assert.equal(rows.find((r) => r.id === 'cyclone-side').pass, false);
  assert.equal(rows.find((r) => r.id === 'cyclone-bearing').pass, false);
  assert.equal(rows.find((r) => r.id === 'cyclone-action').pass, true);
  assert.ok(s.frameRev > 0 || s.rebase(-18, 157.5));
  assert.ok(c.now.range > 240 && c.now.range < 340);
  for (const other of [{ familiarise: true }, { steer: 'test' }, { identify: 'on' }, { trials: 'on' }, { heli: 'drill' }, { celestial: 'stars' }, { compass: 'sun' }, { emsteer: 'drill' }, { handover: 'on' }]) {
    assert.ok(!createSession(area, { ...opts, ...other }).cyclone?.on);
  }
  assert.ok(!createSession(await loadArea('imazu'), opts).cyclone?.on);
  assert.equal(CYCLONE_GUIDE.hours * 60 / s.warps.at(-1), 25);
});
