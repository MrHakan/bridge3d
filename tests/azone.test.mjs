import test from 'node:test';
import assert from 'node:assert/strict';
import { createTracker, inZone, zoneFrom, zoneSpan, startZones, TT_GUIDE } from '../js/arpa.js';

const NM = 1852;
const at = (brgT, nm) => [Math.sin(brgT * Math.PI / 180) * nm * NM, Math.cos(brgT * Math.PI / 180) * nm * NM];

test('acquisition zones: a run starts with the guide\'s ring, the second off', () => {
  const [a, b] = startZones();
  assert.deepEqual([a.on, a.inner / NM, a.outer / NM, zoneSpan(a)], [true, TT_GUIDE.autoInnerNm, TT_GUIDE.autoOuterNm, 360]);
  assert.equal(b.on, false);
  assert.ok(inZone(a, ...at(200, 4), 0));
  assert.ok(!inZone(a, ...at(200, 2.9), 0) && !inZone(a, ...at(200, 6.1), 0));
  assert.ok(!inZone(b, ...at(200, 4), 0));
});

test('acquisition zones: a sector is relative to her head, clockwise, and may cross dead ahead', () => {
  const z = { on: true, inner: 1 * NM, outer: 4 * NM, from: 330, to: 30 };
  assert.equal(zoneSpan(z), 60);
  // Heading 090: the sector runs 060°T to 120°T.
  assert.ok(inZone(z, ...at(90, 2), 90));
  assert.ok(inZone(z, ...at(61, 2), 90) && inZone(z, ...at(119, 2), 90));
  assert.ok(!inZone(z, ...at(59, 2), 90) && !inZone(z, ...at(121, 2), 90));
  // She turns to 000: the sector turns with her.
  assert.ok(inZone(z, ...at(350, 2), 0) && !inZone(z, ...at(90, 2), 0));
});

test('acquisition zones: two corners make one, clockwise from the first; the same bearing twice is a ring', () => {
  const { zone } = zoneFrom({ range: 5 * NM, bearing: -40 }, { range: 2 * NM, bearing: 40 });
  assert.deepEqual([zone.inner / NM, zone.outer / NM, zone.from, zone.to, zoneSpan(zone)], [2, 5, 320, 40, 80]);
  // The other way round is the rest of the circle.
  assert.equal(zoneSpan(zoneFrom({ range: 2 * NM, bearing: 40 }, { range: 5 * NM, bearing: -40 }).zone), 280);
  assert.equal(zoneSpan(zoneFrom({ range: 2 * NM, bearing: 100 }, { range: 5 * NM, bearing: 101.5 }).zone), 360);
  assert.match(zoneFrom({ range: 2 * NM, bearing: 0 }, { range: 2.1 * NM, bearing: 90 }).error, /0\.2 NM deep/);
  assert.equal(zoneFrom({ range: 1 * NM, bearing: 0 }, { range: 40 * NM, bearing: 90 }).zone.outer, TT_GUIDE.maxNm * NM);
});

test('acquisition zones: AUTO ACQ takes an echo seen twice in a zone, not one outside them', () => {
  const tt = createTracker();
  tt.auto = true;
  // The first zone: ahead only, 1 to 5 NM; the second: astern, 8 to 10 NM.
  tt.setZone(0, { on: true, inner: 1 * NM, outer: 5 * NM, from: 315, to: 45 });
  tt.setZone(1, { on: true, inner: 8 * NM, outer: 10 * NM, from: 135, to: 225 });
  const own = { e: 0, n: 0, heading: 0, cog: 0, sog: 0 };
  const plots = [at(10, 3), at(90, 3), at(180, 9), at(180, 4)].map(([e, n]) => ({ e, n }));
  for (let i = 0; i < 3; i++) tt.scan(i * TT_GUIDE.scanS, plots.map((p) => ({ ...p })), own);
  const took = tt.tracks.map((t) => Math.round(Math.atan2(t.e, t.n) * 180 / Math.PI + 360) % 360).sort((a, b) => a - b);
  assert.deepEqual(took, [10, 180]);
  assert.ok(tt.tracks.every((t) => t.auto));
  // A zone switched off acquires no more.
  const tt2 = createTracker();
  tt2.auto = true;
  tt2.setZone(0, { on: false });
  for (let i = 0; i < 3; i++) tt2.scan(i * TT_GUIDE.scanS, plots.map((p) => ({ ...p })), own);
  assert.equal(tt2.tracks.length, 0);
});
