import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyAt, BODIES, STARS } from '../js/almanac.js';
import { altAz, reduceSight, sextantAltitude, refraction, dip, noonLatitude, fixFrom, advanceLine, offNm, visibleBodies, amplitude, amplitudeBearing, amplitudeWords, abcAzimuth, polarisLatitude, identifyStar, horizontalParallax, semiDiameter, moonElongation } from '../js/celestial.js';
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
    const hs = sextantAltitude(body, hc, { eyeM: 18, ie: 1.5, ms });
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

test('amplitude: Bowditch\'s worked example, and the owner\'s compass observation app at sunrise and sunset', () => {
  // Bowditch, The American Practical Navigator (1995), §1704: DR 51°24.6′N, the setting sun's declination
  // N 19°40.4′: amplitude W 32.6° N (by Table 22 and by sin A = sin d / cos L, §1706).
  // (Its 32.6° is the table's, interpolated to the tenth; the formula gives 32.65°.)
  const a = amplitude(51 + 24.6 / 60, 19 + 40.4 / 60);
  near(a, 32.6, 0.07, 'amplitude');
  assert.match(amplitudeWords(a, false), /^W 32\.[67]° N$/);
  near(amplitudeBearing(51 + 24.6 / 60, 19 + 40.4 / 60, false), 302.6, 0.07, 'its true bearing');
  assert.equal(amplitudeWords(amplitude(36, -23.43), true), 'E 29.4° S');
  assert.equal(amplitude(70, 23.4), null, 'the midnight sun neither rises nor sets');
  // The SHIP-STUFF calculator (COMPASS ERROR CALCULATOR, public/almanac.js and script.js calcABC), run on
  // these dates at the instant the sun's centre is on the celestial horizon: its A, B, C true azimuth.
  for (const [lat, dec, rising, abc] of [
    [41.0, 23.4357, true, 58.20], [41.0, 23.4353, false, 301.80], [36.0, -23.4253, true, 119.43], [36.0, -23.4298, false, 240.56],
    [38.5, -0.1561, true, 90.20], [-33.9, 2.8367, false, 273.42], [51.0, -21.9703, true, 126.47], [51.0, -21.9203, false, 233.61]
  ]) near(amplitudeBearing(lat, dec, rising), abc, 0.015, `amplitude ${lat} ${dec}`);
});

test('the A, B, C azimuth: Bowditch\'s worked example; it agrees with the almanac\'s azimuth', () => {
  // Bowditch (1995) §1701: DR 33°24.0′N, the sun's declination 20°13.8′N, LHA 316°41.2′: Zn 097.7°.
  const r = abcAzimuth(33.4, 20 + 13.8 / 60, 316 + 41.2 / 60);
  near(r.zn, 97.7, 0.06, 'Zn by A, B, C');
  for (const [body, iso, lat, lon] of [['Sun', '2026-06-21T05:00:00Z', 41.1, 29.05], ['Arcturus', '2026-09-15T17:30:00Z', -20, 40], ['Sun', '2026-12-20T14:00:00Z', 60, -5]]) {
    const p = altAz(body, Date.parse(iso), lat, lon);
    assert.ok(angle(abcAzimuth(lat, p.dec, p.lha).zn, p.zn) < 0.01, `${body} ${iso}`);
  }
  assert.equal(abcAzimuth(40, 10, 0), null, 'on the meridian');
});

test('Polaris: its azimuth as in Bowditch\'s example; the latitude by it from her DR', () => {
  // Bowditch (1995) §1702: 17 March 1994, 02-00-00 GMT, 33°15.0′N 045°00.0′W: Polaris's azimuth 359.3° (the
  // Nautical Almanac's Polaris table).
  const z = altAz('Polaris', Date.parse('1994-03-17T02:00:00Z'), 33.25, -45).zn;
  assert.ok(angle(z, 359.3) < 0.15, `Polaris ${z}`);
  // The latitude: Ho from her true position, worked with the LHA from a DR 10′ out in longitude.
  for (const [iso, lat, lon] of [['2026-09-15T17:30:00Z', 37.6, 24.2], ['2026-12-20T03:00:00Z', 12.0, -60], ['2027-04-01T20:00:00Z', 55.0, 5]]) {
    const ms = Date.parse(iso), p = altAz('Polaris', ms, lat, lon), q = altAz('Polaris', ms, lat, lon + 10 / 60);
    near(polarisLatitude(p.hc, p.dec, p.lha), lat, 1e-9, `latitude ${iso}`);
    near(polarisLatitude(p.hc, q.dec, q.lha), lat, 0.5 / 60, `latitude from the DR ${iso}`);
  }
});

test('a star found from its altitude and azimuth names it; the moon\'s parallax and semi-diameter', () => {
  const ms = Date.parse('2026-09-15T17:40:00Z'), lat = 37.6, lon = 24.2;
  for (const b of visibleBodies(ms, lat, lon, { minAlt: 10, maxAlt: 80 }).filter((x) => x.body !== 'Moon').slice(0, 12)) {
    const p = altAz(b.body, ms, lat, lon);
    // A DR 6′ out, the bearing to the half degree: still the star.
    const f = identifyStar(p.hc, Math.round(p.zn * 2) / 2, lat + 0.1, lon, ms);
    assert.equal(f.name, b.body, `${b.body}: ${f.name} ${f.off}°`);
    near(f.dec, p.dec, 0.5, `${b.body} dec`);
  }
  // The moon's HP between perigee's 61.5′ and apogee's 54′; its semi-diameter 0.2724 of it, grown as it climbs.
  for (let d = 0; d < 28; d += 3) {
    const hp = horizontalParallax('Moon', Date.parse('2026-01-01T00:00:00Z') + d * 86400000);
    assert.ok(hp > 53.5 && hp < 61.6, `HP ${hp}`);
  }
  near(semiDiameter('Moon', 57, 0), 15.53, 0.01, 'the moon\'s SD on the horizon');
  near(semiDiameter('Moon', 57, 90) - semiDiameter('Moon', 57, 0), 0.26, 0.02, 'its augmentation overhead');
  assert.equal(semiDiameter('Venus', 0.3, 20), 0);
  // Venus's parallax a few tenths of a minute at most; the moon full is 180° from the sun.
  assert.ok(horizontalParallax('Venus', ms) < 0.6 && horizontalParallax('Jupiter', ms) < 0.05);
  assert.ok(moonElongation(Date.parse('2026-03-03T11:38:00Z'), 0, 0) > 175, 'the full moon of 2026-03-03');
});
