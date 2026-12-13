import test from 'node:test';
import assert from 'node:assert/strict';
import { pulseName, radarReadouts, cursorReadout } from '../js/radar-readouts.js';
import { RADAR_RANGES } from '../js/radar.js';

const NM = 1852;
const radar = (o = {}) => ({
  range: 4, presentation: 'H UP', gain: 0.6, sea: 0.4, rain: 0, vector: 'T', trails: 0, trailMode: 'T', standby: false,
  ebl: { on: true, bearing: 45 }, vrm: { on: true, range: NM }, ...o
});
const sensors = { hdg: 7.44, stw: 13.04, cog: 359.96, sog: 12.31, set: 36, drift: 0.7 };

test('pulse length by range scale: short to 1.5 NM, medium to 6 NM, long beyond', () => {
  assert.deepEqual(RADAR_RANGES.map((r) => pulseName(r.nm)), ['SP', 'SP', 'SP', 'SP', 'MP', 'MP', 'LP', 'LP']);
});

test('the radar data column reads the radar, own ship\'s sensors and her position', () => {
  const o = radarReadouts(radar(), sensors, [51.31188, 1.8345], 6);
  assert.deepEqual(
    [o.range, o.rings, o.pulse, o.mode, o.vector, o.trails, o.tx, o.gain, o.sea, o.rain],
    ['3 NM', '0.5 NM', 'MP', 'H UP RM', 'T 6 MIN', 'OFF', 'TX', '60', '40', '0']);
  assert.deepEqual([o.hdg, o.stw, o.cog, o.sog, o.set], ['007.4°', '13.0 kn', '000.0°', '12.3 kn', '036.0° 0.7 kn']);
  assert.match(o.lat, /^51°18\.\d{3}'N$/);
  assert.match(o.lon, /^001°50\.\d{3}'E$/);
  assert.deepEqual([o.ebl, o.vrm], ['045.0°T', '1.000 NM']);
  const p = radarReadouts(radar({ range: 7, presentation: 'N UP', trails: 3, trailMode: 'R', standby: true, vector: 'R',
    ebl: { on: false, bearing: 0 }, vrm: { on: false, range: 0 } }), { ...sensors, drift: 0 }, null, 12);
  assert.deepEqual([p.range, p.pulse, p.mode, p.trails, p.tx, p.vector, p.set, p.lat, p.ebl, p.vrm],
    ['24 NM', 'LP', 'N UP RM', 'R 3 MIN', 'STBY', 'R 12 MIN', '***', '***', 'OFF', 'OFF']);
});

test('on a trial manoeuvre the vector readout is relative, whatever is chosen', () => {
  assert.equal(radarReadouts(radar({ vector: 'T' }), sensors, null, 6, true).vector, 'R 6 MIN TRIAL');
  assert.equal(radarReadouts(radar({ vector: 'R' }), sensors, null, 6, true).vector, 'R 6 MIN TRIAL');
  assert.equal(radarReadouts(radar({ vector: 'T' }), sensors, null, 6, false).vector, 'T 6 MIN');
});

test('the cursor box: bearing and range from own ship and the position, stars off the picture', () => {
  assert.deepEqual(cursorReadout(null, null), { cbrg: '***', crng: '***', clat: '***', clon: '***' });
  const c = cursorReadout({ bearing: 123.44, range: 2.5 * NM }, [-33.5, -70.25]);
  assert.deepEqual([c.cbrg, c.crng], ['123.4°T', '2.500 NM']);
  assert.match(c.clat, /S$/);
  assert.match(c.clon, /W$/);
});
