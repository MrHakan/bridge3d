import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyAt, BODIES, STARS } from '../js/almanac.js';
import { altAz, reduceSight, sextantAltitude, refraction, dip, noonLatitude, fixFrom, advanceLine, offNm, visibleBodies } from '../js/celestial.js';
import { sunPosition } from '../js/compass-error.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (±${tol})`);
const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('almanac: the sun agrees with the NOAA position; the stars\' SHA and declination with the almanac', () => {
  assert.equal(BODIES.length, 6 + 58);
  // The sun, from Istanbul through a day in June and one in December: the two methods agree.
  for (const iso of ['2026-06-21T05:00:00Z', '2026-06-21T13:30:00Z', '2026-12-19T09:00:00Z', '2027-03-20T15:00:00Z']) {
    const ms = Date.parse(iso);
    const a = altAz('Sun', ms, 41.1, 29.05), b = sunPosition(ms, 41.1, 29.05);
    near(a.hc, b.alt, 0.03, `sun altitude ${iso}`);
    assert.ok(angle(a.zn, b.az) < 0.05, `sun azimuth ${iso}: ${a.zn} vs ${b.az}`);
  }
  // Stars on 2026-01-01 (Nautical Almanac: Sirius SHA 258°26′ S16°45′, Vega 80°34′ N38°48′, Canopus 263°52′
  // S52°43′, Kochab 137°21′ N74°03′; Polaris's SHA moves fast, 1° of it is under 1′ on her sky).
  const ms = Date.parse('2026-01-01T00:00:00Z');
  for (const [name, sha, dec, tol] of [['Sirius', 258.43, -16.75, 0.05], ['Vega', 80.57, 38.80, 0.05], ['Canopus', 263.87, -52.72, 0.05], ['Kochab', 137.35, 74.05, 0.05], ['Polaris', 314.7, 89.37, 1]]) {
    const s = bodyAt(name, ms);
    assert.ok(angle(s.sha, sha) < tol, `${name} SHA ${s.sha}`);
    near(s.dec, dec, 0.05, `${name} dec`);
  }
  // The moon and the planets keep to the ecliptic's band.
  for (const b of ['Moon', 'Venus', 'Mars', 'Jupiter', 'Saturn']) assert.ok(Math.abs(bodyAt(b, ms).dec) < 29.5, b);
  assert.ok(STARS.Sirius.mag < STARS.Vega.mag);
});

test('sight: the sextant altitude worked back gives no intercept from her true position; 1′ of altitude is 1 nm', () => {
  const ms = Date.parse('2026-06-21T18:20:00Z'), lat = 40.0, lon = 26.0;
  assert.ok(refraction(10) > 5 && refraction(10) < 5.5, 'refraction at 10° is about 5.3′');
  near(dip(16), 7.04, 0.01, 'dip from 16 m');
  for (const body of ['Sun', 'Vega', 'Arcturus', 'Moon']) {
    const { hc } = altAz(body, ms, lat, lon);
    if (hc < 5) continue;
    const hs = sextantAltitude(body, hc, { eyeM: 18, ie: 1.5 });
    const s = reduceSight({ body, ms, hs, at: { lat, lon }, eyeM: 18, ie: 1.5 });
    near(s.intercept, 0, 0.05, `${body} intercept from her position`);
    // Worked from a position 5 nm towards the body, the intercept is 5 nm away (−5).
    const z = s.zn * Math.PI / 180;
    const off = reduceSight({ body, ms, hs, at: { lat: lat + 5 * Math.cos(z) / 60, lon: lon + 5 * Math.sin(z) / (60 * Math.cos(lat * Math.PI / 180)) }, eyeM: 18, ie: 1.5 });
    near(off.intercept, -5, 0.15, `${body} intercept from 5 nm towards it`);
  }
});

test('noon latitude, the fix from three stars and a running fix', () => {
  // Noon: the sun bears south at 60° with declination N20°: she is in 50° N.
  near(noonLatitude(60, 20, true), 50, 1e-9, 'noon latitude');
  near(noonLatitude(70, 23, false), -(90 - 70 - 23), 1e-9, 'sun bearing north');
  // Three stars at evening twilight from 38° 30′ N 25° 10′ E, worked from a DR 8 nm off.
  const truth = { lat: 38.5, lon: 25.1667 }, dr = { lat: 38.6, lon: 25.0 };
  const ms = Date.parse('2026-09-15T17:05:00Z');
  const seen = visibleBodies(ms, truth.lat, truth.lon).filter((b) => !['Sun', 'Moon'].includes(b.body));
  assert.ok(seen.length >= 6, `stars in the twilight: ${seen.length}`);
  // Three spread round the sky.
  const picks = [seen[0]];
  for (const b of seen) if (picks.length < 3 && picks.every((p) => angle(p.zn, b.zn) > 50)) picks.push(b);
  assert.equal(picks.length, 3);
  const lines = picks.map((b) => reduceSight({ body: b.body, ms, hs: sextantAltitude(b.body, altAz(b.body, ms, truth.lat, truth.lon).hc, { eyeM: 20 }), at: dr, eyeM: 20 }));
  const fix = fixFrom(lines);
  assert.ok(fix && offNm(fix, truth) < 0.3, `fix ${JSON.stringify(fix)} off ${fix && offNm(fix, truth)} nm`);
  // Two lines nearly parallel give no fix.
  assert.equal(fixFrom([lines[0], { ...lines[0], intercept: lines[0].intercept + 2 }]), null);
  // Sun-run-sun: a morning line advanced by her run to the noon line.
  const am = Date.parse('2026-09-15T07:00:00Z'), noon = Date.parse('2026-09-15T10:20:00Z');
  const run = { de: 0, dn: 40 };   // 40 nm north in 3 h 20 min
  const at0 = { lat: 38.0, lon: 25.0 }, at1 = { lat: 38 + 40 / 60, lon: 25.0 };
  const l1 = reduceSight({ body: 'Sun', ms: am, hs: sextantAltitude('Sun', altAz('Sun', am, at0.lat, at0.lon).hc), at: at0 });
  const l2 = reduceSight({ body: 'Sun', ms: noon, hs: sextantAltitude('Sun', altAz('Sun', noon, at1.lat, at1.lon).hc), at: { lat: 38.5, lon: 25.2 } });
  const rf = fixFrom([advanceLine(l1, run), l2]);
  assert.ok(rf && offNm(rf, at1) < 0.5, `running fix off ${rf && offNm(rf, at1)} nm`);
});
