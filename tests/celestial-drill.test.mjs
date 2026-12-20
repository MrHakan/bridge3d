import test from 'node:test';
import assert from 'node:assert/strict';
import { createCelestialDrill, celestialRows, celestialTask, meridianPassage, sunTime, dm, latLonText, ieWords, hms, UNKNOWN } from '../js/celestial-drill.js';
import { altAz } from '../js/celestial.js';
import { mulberry32 } from '../js/colreg/sim-core.js';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess, briefing } from '../js/exercise.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

const RAD = Math.PI / 180;
/** She steams at `kn` on `course` from `p0`: her position `t` s later. */
const sail = (p0, course, kn, t) => ({ lat: p0.lat + kn * t / 3600 * Math.cos(course * RAD) / 60, lon: p0.lon + kn * t / 3600 * Math.sin(course * RAD) / (60 * Math.cos(p0.lat * RAD)) });

/** A trainee who reads the sextant as well as `err` (′) allows: the image on the horizon, rounded to the drum. */
function take(c, time, pos, dr, body, err = 0) {
  c.aim(body);
  c.setReading(c.truth(body, time, pos.lat, pos.lon) * 60 + c.ie + err);
  assert.ok(Math.abs(c.image(time, pos.lat, pos.lon)) <= Math.abs(err) + 0.06, `${body} on the horizon`);
  return c.mark(time, pos, dr);
}

test('star sights at evening twilight: index error, three stars, the fix within a mile of her', () => {
  const p0 = { lat: 37.6, lon: 24.2 };
  const c = createCelestialDrill({ mode: 'stars', rng: mulberry32(11), date0: '2026-09-15', ...p0, eyeM: 24 });
  assert.ok(c.on && c.mode === 'stars');
  const sun0 = altAz('Sun', c.msAt(0), p0.lat, p0.lon).hc;
  assert.ok(Math.abs(sun0 - (-4)) < 0.3, `the sun ${sun0}° at the start`);
  assert.ok(celestialTask(c).includes('three stars'));
  // The index error: the reflected horizon on the direct one when the sextant reads it.
  c.aim('Horizon');
  c.setReading(0);
  assert.equal(c.image(0, p0.lat, p0.lon), -(0 - c.ie));
  c.setReading(c.ie);
  assert.ok(Math.abs(c.image(0, p0.lat, p0.lon)) < 1e-9);
  assert.ok(c.enterIe(30, c.ie));
  // Twilight a few minutes on: the stars are up and spread round the sky.
  const drOf = (pos) => ({ lat: pos.lat + c.drOff.dn / 60, lon: pos.lon + c.drOff.de / (60 * Math.cos(pos.lat * RAD)) });
  let t = 600;
  const seen = c.bodies(t, p0.lat, p0.lon);
  assert.ok(seen.length >= 8, `${seen.length} bodies`);
  assert.ok(seen.every((b) => b.body !== 'Sun'));
  const named = seen.filter((b) => b.body !== UNKNOWN);
  const picks = [named[0]];
  for (const b of named) if (picks.length < 3 && picks.every((p) => Math.abs(((p.zn - b.zn + 540) % 360) - 180) > 50)) picks.push(b);
  assert.equal(picks.length, 3);
  for (const b of picks) {
    const pos = sail(p0, 90, 14, t);
    const s = take(c, t, pos, drOf(pos), b.body, 0.4);
    assert.ok(!s.why, s.why);
    t += 180;
  }
  assert.match(c.fix().why ?? '', /^$/);
  const f = c.fix();
  assert.ok(f.offNm <= 1, `the fix ${f.offNm} nm off; DR ${c.drOff.nm} nm out`);
  assert.ok(c.plot(f));
  assert.equal(c.chart.lines.length, 3);
  assert.match(c.chart.fix.label, /^FIX \d\d:\d\d$/);
  const rows = celestialRows(c, { over: true });
  assert.deepEqual(rows.slice(0, 3).map((r) => r.pass), [true, true, true]);
  assert.match(rows[0].value, /the sextant's \d\.\d′ (ON|OFF) the arc/);
});

test('the sun: a morning sight run up to the noon sight; the noon latitude; the index error not applied shows', () => {
  const p0 = { lat: 41.0, lon: 18.0 };
  const c = createCelestialDrill({ mode: 'sun', rng: mulberry32(5), date0: '2026-06-10', ...p0, eyeM: 18 });
  assert.ok(c.on);
  const a0 = altAz('Sun', c.msAt(0), p0.lat, p0.lon);
  assert.ok(a0.hc >= 11 && a0.zn < 180, `morning sun ${a0.hc}° at ${a0.zn}°`);
  const away = (c.merPass - c.utc0) / 3600;
  assert.ok(away > 2.5 && away < 3.6, `noon ${away} h away`);
  assert.match(celestialTask(c), /meridian \(about \d\d:\d\d UTC\)/);
  const drOf = (pos) => ({ lat: pos.lat + c.drOff.dn / 60, lon: pos.lon + c.drOff.de / (60 * Math.cos(pos.lat * RAD)) });
  // No index error found: the sights carry it.
  const p1 = sail(p0, 200, 12, 300);
  take(c, 300, p1, drOf(p1), 'Sun');
  assert.match(c.fix().why, /run the first one up/);
  // On the meridian: a few sights about the passage, the highest one taken for the latitude.
  const tNoon = c.merPass - c.utc0;
  for (const dt of [-240, -60, 0, 120]) {
    const p = sail(p0, 200, 12, tNoon + dt);
    take(c, tNoon + dt, p, drOf(p), 'Sun');
  }
  const noon = c.noonLat();
  assert.ok(noon, 'a noon latitude');
  // The index error not applied: the latitude is out by about it.
  assert.ok(Math.abs(noon.offNm - Math.abs(c.ie)) < 0.6, `noon latitude ${noon.offNm} nm off with IE ${c.ie}′`);
  c.enterIe(tNoon + 200, c.ie);
  const n2 = c.noonLat();
  assert.ok(n2.offNm < 0.4, `with the index error applied: ${n2.offNm} nm`);
  const f = c.fix();
  assert.ok(!f.why && f.offNm < 1, `running fix ${f.offNm} nm off`);
  c.plot(f);
  const rows = celestialRows(c, { over: true });
  assert.equal(rows.length, 4);
  assert.equal(rows[0].pass, true);
  assert.equal(rows.at(-1).pass, true);
});

test('drill off, a sight too low, a bad cut; the words', () => {
  assert.equal(createCelestialDrill({ mode: 'off' }).on, false);
  assert.deepEqual(celestialRows(createCelestialDrill({ mode: 'off' })), []);
  const c = createCelestialDrill({ mode: 'stars', rng: mulberry32(3), date0: '2026-03-01', lat: 36, lon: 28 });
  assert.match(c.mark(0, { lat: 36, lon: 28 }, { lat: 36, lon: 28 }).why, /Bring a body/);
  const rows = celestialRows(c, { over: true });
  assert.ok(rows.length >= 3 && rows.every((r) => r.pass === false));
  assert.equal(celestialRows(c).every((r) => r.pass === null), true);
  assert.equal(dm(35.2066), '35°12.4′');
  assert.equal(dm(9.9999), '10°00.0′');
  assert.equal(latLonText({ lat: 38.3567, lon: -5.17 }), '38°21.4′N 005°10.2′W');
  assert.equal(ieWords(1.5), '1.5′ ON the arc');
  assert.equal(ieWords(-0.8), '0.8′ OFF the arc');
  assert.equal(hms(3723.4), '01:02:03');
  // Meridian passage at 0° about 12:00 UTC give or take the equation of time (under 17 min).
  assert.ok(Math.abs(meridianPassage('2026-11-03', 40, 0) - 43200) < 17 * 60);
  assert.ok(Math.abs(meridianPassage('2026-11-03', 40, 30) - (43200 - 7200)) < 17 * 60);
  assert.equal(sunTime('2026-06-21', 80, 0, -4, false), null, 'no twilight in the midnight sun');
});

test('in a run: the GNSS lost and her DR out, the sky at the run\'s UTC, a fix plotted puts the DR on it', () => {
  const area = load('istanbul');
  const s = createSession(area, { seed: 9, celestial: 'stars', date0: '2026-10-02' });
  const c = s.celestial;
  assert.ok(c.on);
  assert.equal(s.utc0, c.utc0, 'the run\'s UTC is the drill\'s');
  assert.equal(s.faults.dr, true, 'the ECDIS on dead reckoning');
  const [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n);
  const [dlat, dlon] = s.projection.toLatLon(s.faults.fix[0], s.faults.fix[1]);
  const off = Math.hypot((dlat - lat) * 60, (dlon - lon) * 60 * Math.cos(lat * RAD));
  assert.ok(Math.abs(off - c.drOff.nm) < 0.2, `DR ${off} nm out, ${c.drOff.nm} meant`);
  assert.ok(c.eyeM >= 8 && c.eyeM <= 40, `height of eye ${c.eyeM} m`);
  assert.ok(Math.abs(altAz('Sun', c.msAt(0), lat, lon).hc + 4) < 0.5);
  // Ten minutes on: three stars, the fix plotted, the DR from it.
  while (s.time < 600) s.step();
  const pos = () => { const [a, b] = s.projection.toLatLon(s.own.e, s.own.n); return { lat: a, lon: b }; };
  const dr = () => { const [a, b] = s.projection.toLatLon(s.faults.fix[0], s.faults.fix[1]); return { lat: a, lon: b }; };
  c.enterIe(s.time, c.ie);
  const seen = c.bodies(s.time, pos().lat, pos().lon).filter((b) => b.body !== UNKNOWN);
  const picks = [seen[0]];
  for (const b of seen) if (picks.length < 3 && picks.every((p) => Math.abs(((p.zn - b.zn + 540) % 360) - 180) > 45)) picks.push(b);
  for (const b of picks) {
    assert.ok(!take(c, s.time, pos(), dr(), b.body).why);
    for (let k = 0; k < 600; k++) s.step();
  }
  const f = c.fix();
  assert.ok(!f.why && f.offNm < 1.5, `fix ${f.offNm} nm off`);
  c.plot(f);
  const [e, n] = s.projection.toEN(f.lat, f.lon);
  s.faults.setFix(e, n);
  const after = Math.hypot(s.faults.fix[0] - s.own.e, s.faults.fix[1] - s.own.n) / 1852;
  assert.ok(after < 2, `the DR ${after} nm from her after the fix`);
  const rows = assess(s).rows ?? assess(s);
  assert.equal(rows.find((r) => r.id === 'celestial-fix')?.pass, true);
  assert.match(JSON.stringify(briefing(s)), /three stars/);
  // Not with the compass error drill, nor in a familiarisation.
  assert.equal(createSession(area, { seed: 9, celestial: 'stars', compass: 'sun' }).celestial.on, false);
  assert.equal(createSession(area, { seed: 9, celestial: 'sun', familiarise: true }).celestial.on, false);
});

test('the moon by its lower and upper limb, and the planets: worked like the stars, the line through her', () => {
  // 2026-09-15 evening off the Cyclades: Jupiter and Saturn up at twilight; the moon (a few days old) too.
  const p0 = { lat: 37.6, lon: 24.2 };
  const c = createCelestialDrill({ mode: 'stars', rng: mulberry32(11), date0: '2026-09-15', ...p0, eyeM: 24 });
  c.enterIe(0, c.ie);
  // Within the hour of twilight, every body the pick list offers: each worked from her true position, its
  // intercept under 0.3′ (the moon by either limb, its parallax and semi-diameter of the second).
  const taken = new Set();
  for (let t = 300; t <= 3000; t += 300) {
    for (const b of c.bodies(t, p0.lat, p0.lon)) {
      if (b.body === UNKNOWN || taken.has(b.body) || !(b.body === 'Moon' || ['Venus', 'Mars', 'Jupiter', 'Saturn'].includes(b.body))) continue;
      for (const limb of b.body === 'Moon' ? ['lower', 'upper'] : ['lower']) {
        c.limb = limb;
        const s = take(c, t, p0, p0, b.body);
        assert.ok(!s.why, s.why);
        assert.equal(s.limb, b.body === 'Moon' ? limb : 'centre');
        const w = c.work(s);
        assert.ok(Math.abs(w.intercept) < 0.3, `${b.body} ${limb}: intercept ${w.intercept}′`);
        if (b.body === 'Moon') assert.ok(w.hp > 53 && w.hp < 62, `the moon's HP ${w.hp}′`);
      }
      taken.add(b.body);
    }
  }
  assert.ok(taken.has('Moon') && taken.has('Venus'), `bodies taken: ${[...taken]}`);
  // The moon's upper limb reads its diameter (about 30′) over its lower limb.
  const [ll, ul] = c.sights.filter((s) => s.body === 'Moon');
  assert.ok(Math.abs((ul.hs - ll.hs) * 60 - 2 * 0.2724 * c.work(ll).hp) < 0.6, `${(ul.hs - ll.hs) * 60}′ between the limbs`);
});

test('the latitude by Polaris; the unknown star named by the star identifier from its altitude and azimuth', () => {
  const p0 = { lat: 37.6, lon: 24.2 };
  const c = createCelestialDrill({ mode: 'stars', rng: mulberry32(11), date0: '2026-09-15', ...p0, eyeM: 24 });
  assert.ok(c.polarisUp && c.unknown, `Polaris ${c.polarisUp}, the unknown star ${c.unknown}`);
  assert.match(celestialTask(c), /Polaris.*unknown star/);
  c.enterIe(0, c.ie);
  const dr = { lat: p0.lat + c.drOff.dn / 60, lon: p0.lon + c.drOff.de / (60 * Math.cos(p0.lat * RAD)) };
  assert.equal(c.polarisLat(), null);
  // The unknown star in the pick list, unnamed; its real name kept from her.
  const seen = c.bodies(600, p0.lat, p0.lon);
  assert.ok(seen.some((b) => b.body === UNKNOWN) && !seen.some((b) => b.body === c.unknown));
  take(c, 600, p0, dr, 'Polaris', 0.3);
  const pl = c.polarisLat();
  // From her DR (some miles out in longitude too): within a mile of her latitude.
  assert.ok(pl.offNm < 1, `Polaris latitude ${pl.offNm} nm off`);
  const s = take(c, 780, p0, dr, UNKNOWN, 0.4);
  assert.equal(s.star, c.unknown);
  assert.ok(Number.isInteger(s.zn * 2), `azimuth ${s.zn} to the half degree`);
  assert.match(c.fix().why ?? 'one', /./, 'the unknown star is not worked before it is named');
  const f = c.identify();
  assert.equal(f.name, c.unknown);
  assert.ok(f.right && f.off < 1, `${f.name}, ${f.off}° off its place`);
  assert.equal(c.label(s), `${UNKNOWN} (${c.unknown})`);
  const rows = celestialRows(c, { over: true });
  assert.equal(rows.find((r) => r.id === 'celestial-polaris').pass, true);
  const id = rows.find((r) => r.id === 'celestial-identify');
  assert.equal(id.pass, true);
  assert.match(id.value, /^Dec [NS] \d+°\d\d\.\d′, SHA \d+°\d\d\.\d′: named /);
});

test('the moon by day with the sun: a second line for the fix', () => {
  // 2026-06-24 off Sardinia: the moon (first quarter about 06-21) in the afternoon sky east of the sun.
  const p0 = { lat: 39.5, lon: 8.0 };
  for (let seed = 1; seed < 40; seed++) {
    const c = createCelestialDrill({ mode: 'sun', rng: mulberry32(seed), date0: '2026-06-24', ...p0, eyeM: 20 });
    if (!c.on) continue;
    const tNoon = c.merPass - c.utc0;
    for (let t = 0; t < tNoon + 6 * 3600; t += 600) {
      const names = c.bodies(t, p0.lat, p0.lon).map((b) => b.body);
      if (!names.includes('Moon') || !names.includes('Sun')) continue;
      assert.ok(names.every((n) => n === 'Sun' || n === 'Moon'), String(names));
      c.enterIe(t, c.ie);
      take(c, t, p0, p0, 'Sun');
      take(c, t + 60, p0, p0, 'Moon');
      const f = c.fix();
      assert.ok(!f.why, f.why);
      assert.ok(f.offNm < 0.5, `sun and moon fix ${f.offNm} nm off`);
      return;
    }
  }
  assert.fail('no sun and moon in the sky together');
});
