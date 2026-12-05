// Radar echo model: land and shadows, radar horizon, targets, bridges, gain and sea clutter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { echoRay, radarHorizon, shipEcho, CELLS, RADAR_RANGES } from '../js/radar.js';

const NM = 1852;
const quiet = { rng: () => 0.5, sea: 0, gain: 0.6, stc: 0, targets: [], bridges: [], buoys: [], antenna: 30, own: { e: 0, n: 0 } };
const ray = () => new Float32Array(CELLS);
const cellOf = (m, rangeM) => Math.floor(m / (rangeM / CELLS));

test('radar horizon follows 2.21 (√ha + √ht) nautical miles', () => {
  assert.ok(Math.abs(radarHorizon(30) / NM - 2.21 * Math.sqrt(30)) < 0.25);
  assert.ok(Math.abs(radarHorizon(30, 25) / NM - 2.21 * (Math.sqrt(30) + 5)) < 0.4);
});

test('a coast paints its face; the lower hill behind it is in shadow', () => {
  const rangeM = 6 * NM;
  // Coast 4 km north rising to 60 m, a 40 m hill 7 km north behind a valley.
  const heightAt = (e, n) => (n > 4000 && n < 5500 ? 60 : n >= 5500 && n < 6500 ? 0.8 : n >= 6500 && n < 8000 ? 40 : -30);
  const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt });
  // Only the face is lit: the plateau top is above the antenna and hidden behind its own edge.
  assert.ok(out.slice(cellOf(4000, rangeM), cellOf(4200, rangeM)).some((v) => v > 0.5), 'coast face');
  assert.equal(out[cellOf(5000, rangeM)], 0, 'plateau top behind the face');
  assert.equal(out[cellOf(2000, rangeM)], 0, 'open water before it');
  assert.equal(out[cellOf(7200, rangeM)], 0, 'hill behind the coast is shadowed');
  const due = echoRay(ray(), 180, rangeM, { ...quiet, heightAt });
  assert.ok(due.every((v) => v === 0), 'nothing to the south');
});

test('ship echoes appear at their range, within the beam, and not beyond the horizon', () => {
  const rangeM = 12 * NM;
  const heightAt = () => -50;
  const near = { e: 0, n: 5000, ...shipEcho({ L: 200, D: 20, T: 10 }) };
  const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt, targets: [near] });
  assert.ok(out[cellOf(5000, rangeM)] > 0.5);
  const off = echoRay(ray(), 10, rangeM, { ...quiet, heightAt, targets: [near] });
  assert.ok(off.every((v) => v === 0), 'a 10° miss is outside the beam');
  // A small craft 20 NM away with a 4 m echo height is below a 15 m antenna's horizon.
  const far = { e: 0, n: 20 * NM, rcs: 0.6, size: 12, height: 4 };
  const beyond = echoRay(ray(), 0, 24 * NM, { ...quiet, antenna: 15, heightAt, targets: [far] });
  assert.ok(beyond.every((v) => v === 0));
});

test('bridges return a line where the ray crosses them', () => {
  const rangeM = 3 * NM;
  const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt: () => -40, bridges: [[-500, 2000, 500, 2000]] });
  assert.ok(out[cellOf(2000, rangeM)] > 0.8);
});

test('gain and anti-clutter sea', () => {
  const rangeM = 1.5 * NM;
  const heightAt = () => -40;
  const target = [{ e: 0, n: 1500, rcs: 0.3, size: 10, height: 3 }];
  const low = echoRay(ray(), 0, rangeM, { ...quiet, gain: 0, heightAt, targets: target });
  const high = echoRay(ray(), 0, rangeM, { ...quiet, gain: 0.6, heightAt, targets: target });
  assert.ok(low.every((v) => v === 0) && high[cellOf(1500, rangeM)] > 0, 'a weak echo needs gain');
  const rough = { ...quiet, sea: 1, rng: () => 0.9, heightAt };
  const clutter = echoRay(ray(), 0, rangeM, { ...rough, stc: 0 }).slice(0, 40).filter((v) => v > 0).length;
  const reduced = echoRay(ray(), 0, rangeM, { ...rough, stc: 1 }).slice(0, 40).filter((v) => v > 0).length;
  assert.ok(clutter > 20 && reduced < clutter / 2, `clutter cells ${clutter} → ${reduced}`);
});

test('range scales carry ring intervals that divide them', () => {
  for (const r of RADAR_RANGES) assert.ok(Math.abs(r.nm / r.rings - Math.round(r.nm / r.rings)) < 1e-9, `${r.nm}`);
});

test('land and targets below the radar horizon or behind a ridge are not painted', () => {
  const rangeM = 24 * NM;
  // Low coast (7 m echo top) 30 km off: beyond the 10 m antenna's horizon for that height.
  const far = echoRay(ray(), 0, rangeM, { ...quiet, antenna: 10, heightAt: (e, n) => (n > 30000 ? 1 : -30) });
  assert.ok(far.every((v) => v === 0), 'low coast beyond the horizon');
  // The same coast at 15 km is within it.
  const near = echoRay(ray(), 0, rangeM, { ...quiet, antenna: 10, heightAt: (e, n) => (n > 15000 ? 1 : -30) });
  assert.ok(near.some((v) => v > 0.5), 'low coast inside the horizon');
  // An 8 m target 2 km off, behind a 100 m ridge at 400–600 m, is hidden; without the ridge it shows.
  const r2 = 3 * NM, target = { e: 0, n: 2000, rcs: 1, size: 60, height: 8 };
  const ridge = (e, n) => (n > 400 && n < 600 ? 100 : -30);
  const hidden = echoRay(ray(), 0, r2, { ...quiet, antenna: 10, heightAt: ridge, targets: [target] });
  assert.equal(hidden[cellOf(2000, r2)], 0, 'target in the ridge shadow');
  const open = echoRay(ray(), 0, r2, { ...quiet, antenna: 10, heightAt: () => -30, targets: [target] });
  assert.ok(open[cellOf(2000, r2)] > 0.5, 'target in the open');
});

test('a buoy close aboard is painted at every range scale', () => {
  for (const nm of [1.5, 6, 12]) {
    const rangeM = nm * NM;
    const out = echoRay(ray(), 0, rangeM, { ...quiet, heightAt: () => -30, buoys: [{ e: 0, n: 40, rcs: 0.45, size: 4, height: 4 }] });
    assert.ok(out[cellOf(40, rangeM)] > 0, `buoy at 40 m on the ${nm} NM scale`);
  }
});
