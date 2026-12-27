import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SHORT_GUIDE, SHORT_SEA, SEA_DRAWN, createShortSea, shortSea, meanSquareSlope, whitecapShare, tailAt, longFade, hullCalm } from '../js/sea-short.js';
import { seaGrid, wedgesInView, foamTile, seaFragment, SEA_GLSL, SEA3D_GUIDE, BOW_AHEAD } from '../js/sea3d.js';
import { seaSpectrum, pmHs, rideWaves, seaHeight, waveVector, spectrumWaves } from '../js/sea-waves.js';
import { sampleSea, sampleDrawnSea } from '../js/mob3d.js';
import { createSeakeeping } from '../js/seakeeping.js';

const WINDS = [6, 16, 28, 35, 48];
const RAD = Math.PI / 180;
const at = (sea, x, z, t, dist = 0) => shortSea(x, z, t, dist, { h: 0, dhdx: 0, dhdz: 0 }, sea);

test('every short wave has whole crests along its tile, so the tile repeats without a seam', () => {
  const sea = createShortSea();
  for (const band of sea.bands) {
    assert.ok(band.waves.length > 180, `${band.waves.length} waves to pick from`);
    for (const w of band.waves) {
      for (const k of [w.kx, w.kz]) { const n = (k * band.tile) / (2 * Math.PI); assert.ok(Math.abs(n - Math.round(n)) < 1e-9); }
      // Six texels and more to the shortest: the tile can hold it.
      assert.ok(w.len > (5 * band.tile) / SHORT_GUIDE.size, `${w.len} m on ${band.tile} m`);
      assert.ok(Math.abs(w.w ** 2 - 9.81 * w.k) < 1e-9, 'deep water');
    }
  }
});

test('the short waves add to the sea without making it another: height, slope and foam by the wind', () => {
  const sea = createShortSea();
  let slope = 0, foam = 0;
  for (const kn of WINDS) {
    assert.equal(sea.set(kn, 320), true);
    assert.equal(sea.set(kn, 320), false, 'nothing to do for the same wind');
    const hs = 4 * Math.hypot(...sea.bands.map((b) => b.height)), long = pmHs(kn);
    // A calm sea's few centimetres of ripple apart, they raise the whole by no more than a sixth.
    assert.ok(Math.hypot(hs, long) < Math.max(long * 1.17, long + 0.1), `${kn} kn: ${hs.toFixed(2)} m on ${long.toFixed(2)} m`);
    // All of the sea's slope is accounted for, drawn or not.
    assert.ok(sea.slope < meanSquareSlope(kn) && sea.slope > slope, `${kn} kn: ${sea.slope}`);
    assert.ok(Math.abs(sea.slope + sea.rest - meanSquareSlope(kn)) < 1e-9);
    assert.ok(whitecapShare(kn) > foam);
    slope = sea.slope; foam = whitecapShare(kn);
    for (const band of sea.bands) {
      assert.ok(band.n <= band.count && band.n > 30);
      assert.ok(band.foamAt < 1 && band.foamAt > 0.3, `${band.foamAt}`);
      for (let i = 0; i < band.n; i++) assert.ok(Number.isFinite(band.drawn[i].amp) && band.drawn[i].amp > 0);
    }
  }
  assert.ok(Math.abs(whitecapShare(16) - 0.005) < 0.001 && Math.abs(whitecapShare(48) - 0.21) < 0.01);
  assert.ok(Math.abs(tailAt(0.05) - 1.645) < 0.001 && Math.abs(tailAt(0.001) - 3.09) < 0.001);
  for (const kn of [0, 0.4]) { sea.set(kn, 0); assert.ok(Number.isFinite(at(sea, 3, 4, 5).h) && Math.abs(at(sea, 3, 4, 5).h) < 0.1, 'no wind, no sea'); }
});

test('they run with the wind, and begin below the shortest of the long waves', () => {
  const sea = createShortSea();
  for (const from of [0, 90, 215]) {
    sea.set(28, from);
    const dx = -Math.sin(from * RAD), dz = Math.cos(from * RAD), shortest = Math.min(...seaSpectrum({ windKn: 28, windFrom: from }).map((w) => w.len));
    let east = 0, energy = 0, longer = 0;
    for (const band of sea.bands) for (let i = 0; i < band.n; i++) {
      const w = band.drawn[i], e = w.amp ** 2;
      // sin(k·x + ωt) runs towards −k, so k looks to windward.
      east += (e * (w.kx * dx + w.kz * dz)) / w.k; energy += e;
      if (w.len > shortest) longer += e;
    }
    assert.ok(east / energy > 0.75, `${from}°: ${east / energy}`);
    assert.ok(longer / energy < 0.1);
  }
});

test('a wind that veers a degree moves no wave by more than a little', () => {
  const sea = createShortSea();
  sea.set(35, 200);
  const before = new Map(sea.bands.flatMap((b) => b.drawn.slice(0, b.n).map((w) => [w, w.amp])));
  const top = sea.bands.map((b) => b.drawn[0].amp);
  sea.set(35, 201);
  sea.bands.forEach((b, i) => { for (const w of b.drawn.slice(0, b.n)) assert.ok(Math.abs(w.amp - (before.get(w) ?? 0)) < 0.12 * top[i]); });
});

test('what floats is put on the surface as it is drawn, its crests drawn together', () => {
  const sea = createShortSea();
  sea.set(48, 320);
  const f = sea.floats, t = 41.5;
  assert.ok(sea.floatCount > 20 && sea.floatCount <= SHORT_GUIDE.floatWaves);
  let worst = 0, high = 0;
  for (let i = 0; i < 300; i++) {
    // A point of the sea before it is moved, and where it is moved to (js/sea3d.js, the tiles' shader).
    const px = i * 7.3 - 900, pz = i * 3.1;
    let x = px, z = pz, h = 0;
    for (let j = 0; j < sea.floatCount * 7; j += 7) {
      const p = f[j] * px + f[j + 1] * pz + f[j + 3] * t + f[j + 4], cell = (SEA_DRAWN.cell * f[j + 2]) / (2 * Math.PI);
      const a = f[j + 5] * (Math.sin(Math.PI * cell) / (Math.PI * cell)), c = (a * Math.cos(p) * f[j + 6]) / f[j + 2];
      h += a * Math.sin(p); x += c * f[j]; z += c * f[j + 1];
    }
    worst = Math.max(worst, Math.abs(at(sea, x, z, t).h - h)); high = Math.max(high, Math.abs(h));
  }
  assert.ok(high > 1, `waves of ${high.toFixed(2)} m`);
  assert.ok(worst < 0.12 * high, `${worst.toFixed(3)} m off in ${high.toFixed(2)} m`);
  assert.equal(at(sea, 100, 100, t, 2500).h, 0, 'none where they are not drawn');
});

test('the drawn sea in Full FX: the long waves and the short, as the floats and the wakes take it', () => {
  const a = {}, b = {};
  SHORT_SEA.set(28, 320);
  try {
    sampleSea(30, 40, 12, 2, false, 0, 0, true, a);
    SEA_DRAWN.fine = true;
    sampleSea(30, 40, 12, 2, false, 0, 0, true, b);
    const short = at(SHORT_SEA, 30, 40, 12, 50);
    assert.ok(Math.abs(b.h - a.h - short.h) < 1e-9 && Math.abs(b.dhdx - a.dhdx - short.dhdx) < 1e-9);
    sampleDrawnSea(30, 40, 12, 2, false, 0, 0, true, a);
    assert.equal(a.h, b.h, 'its grid is fine enough to be taken as it is');
    sampleSea(30, 40, 12, 2, true, 0, 0, true, a);
    SEA_DRAWN.fine = false;
    sampleSea(30, 40, 12, 2, true, 0, 0, true, b);
    assert.equal(a.h, b.h, 'Lite FX keeps the old one');
  } finally { SEA_DRAWN.fine = false; SHORT_SEA.set(16, 0); }
  assert.equal(longFade(300, 100), 1);
  assert.equal(longFade(300, 9000), 0);
  assert.ok(longFade(30, 1000) === 0 && longFade(300, 1000) === 1, 'a long wave is seen farther than a short one');
});

test('the short waves are held down about a small hull, and nowhere else', () => {
  const hull = { x: 10, z: 20, fx: 0, fz: 1, a: 12, b: 8, keep: 0.2 };
  assert.ok(Math.abs(hullCalm(10, 20, hull) - 0.2) < 1e-9);
  assert.equal(hullCalm(10, 20 + 12 * 2.3, hull), 1);
  assert.ok(hullCalm(10 + 12, 20, hull) > hullCalm(10, 20 + 12, hull), 'closer in on the beam than ahead');
  assert.equal(hullCalm(10, 20, { ...hull, keep: 1 }), 1);
});

test('the grid has no gap: every inner edge is shared by two triangles, all of them face up', () => {
  const { position, core, round, begins } = seaGrid(), edges = new Map(), n = position.length / 3, once = round.length / 2;
  assert.deepEqual(round.slice(0, once), round.slice(once), 'the wedges twice over');
  assert.equal(begins.length, 2 * SEA3D_GUIDE.wedges + 1);
  assert.ok(begins[SEA3D_GUIDE.wedges] === once && begins.at(-1) === round.length);
  const index = new Uint32Array([...core, ...round.slice(0, once)]);
  const x = (i) => position[i * 3] * (position[i * 3 + 1] ? 1 : SEA3D_GUIDE.cell), z = (i) => position[i * 3 + 2] * (position[i * 3 + 1] ? 1 : SEA3D_GUIDE.cell);
  let area = 0;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = index.subarray(t, t + 3);
    const up = (z(b) - z(a)) * (x(c) - x(a)) - (x(b) - x(a)) * (z(c) - z(a));
    assert.ok(up > 0, 'faces up');
    area += up / 2;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) { const k = p * n + q; assert.ok(!edges.has(k)); edges.set(k, 1); }
  }
  let rim = 0;
  for (const k of edges.keys()) { const p = Math.floor(k / n), q = k % n; if (!edges.has(q * n + p)) { rim++; assert.ok(position[p * 3 + 1] && position[q * 3 + 1], 'only the outer rim is open'); } }
  assert.equal(rim, SEA3D_GUIDE.half * 8);
  assert.ok(Math.abs(area / (Math.PI * SEA3D_GUIDE.far ** 2) - 1) < 0.01);
  assert.ok(index.length / 3 <= 72000, `${index.length / 3} triangles`);
});

test('only the wedges of the sea in view are drawn, and none of those is missed', () => {
  const { position, round, begins } = seaGrid(), out = {}, wedges = SEA3D_GUIDE.wedges;
  const tx = 0.95, ty = 0.45;
  let drawn = 0, looks = 0;
  for (let yaw = 0; yaw < 360; yaw += 23) for (const pitch of [-45, -30, -12, 0, 15]) for (const roll of [-14, 0, 14]) {
    // The camera's axes: right, up, back; the eye 13 m off the grid's middle.
    const [cy, sy, cp, sp, cr, sr] = [yaw, pitch, roll].flatMap((a) => [Math.cos(a * RAD), Math.sin(a * RAD)]);
    const back = [-sy * cp, -sp, -cy * cp], right0 = [-cy, 0, sy];
    const up0 = [back[1] * right0[2] - back[2] * right0[1], back[2] * right0[0] - back[0] * right0[2], back[0] * right0[1] - back[1] * right0[0]];
    const right = right0.map((v, i) => v * cr + up0[i] * sr), up = up0.map((v, i) => v * cr - right0[i] * sr);
    const eye = [9, 34, -9];
    wedgesInView(out, [...right, 0, ...up, 0, ...back, 0, ...eye, 1], tx, ty);
    assert.ok(out.first >= 0 && out.first < wedges && out.count > 0 && out.count <= wedges);
    looks++; drawn += out.count / wedges;
    const from = begins[out.first], to = begins[out.first + out.count], shown = new Set();
    for (let t = from; t < to; t++) shown.add(round[t]);
    for (let i = 0; i < position.length / 3; i += 7) {
      if (position[i * 3 + 1] || Math.max(Math.abs(position[i * 3]), Math.abs(position[i * 3 + 2])) <= SEA3D_GUIDE.half) continue;
      const p = [position[i * 3] * SEA3D_GUIDE.cell - eye[0], -eye[1], position[i * 3 + 2] * SEA3D_GUIDE.cell - eye[2]];
      const [x, y, z] = [right, up, back].map((a) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2]);
      if (z < 0 && Math.abs(x) < -z * tx && Math.abs(y) < -z * ty) assert.ok(shown.has(i), `in view and not drawn: yaw ${yaw} pitch ${pitch} roll ${roll}`);
    }
  }
  assert.ok(drawn / looks < 0.6, `${(drawn / looks).toFixed(2)} of the grid drawn`);
});

test('the foam pattern has every brightness alike, and joins at its sides', () => {
  const size = 64, tile = foamTile(size), count = new Array(8).fill(0);
  for (const v of tile) count[v >> 5]++;
  for (const c of count) assert.ok(Math.abs(c - (size * size) / 8) <= 16, `${count}`);
  let step = 0, seam = 0;
  for (let y = 0; y < size; y++) { step += Math.abs(tile[y * size + 20] - tile[y * size + 21]); seam += Math.abs(tile[y * size] - tile[y * size + size - 1]); }
  assert.ok(seam < step * 1.6, `${seam} at the seam, ${step} within`);
});

test('colreg3d\'s water shader still has what the new sea takes from it', () => {
  const src = readFileSync(new URL('../js/colreg/scene.js', import.meta.url), 'utf8');
  const from = src.indexOf('const WATER_FRAG'), water = src.slice(src.indexOf('`', from) + 1, src.indexOf('`;', from));
  // (The clouds and the sky are put in as the module loads.)
  const whole = water.replace('${CLOUD_SHADE_GLSL}', 'cloudShade( heapFrom(').replace('${SKY_GRADIENT_GLSL}', 'skyGradient( airTowards( ember(');
  const out = seaFragment(whole);
  assert.equal(whole.split(BOW_AHEAD).length, 2, 'the bow wave\'s shoulders, once');
  assert.ok(out.includes(`${BOW_AHEAD} * (1.0 - smoothstep(`));
  assert.equal(out.split('void main()').length, 2);
  assert.throws(() => seaFragment(whole.replaceAll('depthAt(', 'other(')), /no depthAt/);
  assert.match(SEA_GLSL.tile, new RegExp(`uWave\\[${Math.max(...SHORT_GUIDE.bands.map((b) => b.count))}\\]`));
});

test('a long wave shorter than a pixel is out of the height too, not only out of the slope', () => {
  // The foam goes by the height: unfaded, it was noise from pixel to pixel along the horizon.
  const loop = SEA_GLSL.main.slice(SEA_GLSL.main.indexOf('float seen ='), SEA_GLSL.main.indexOf('float crest ='));
  assert.match(loop, /slope \+= [^;]*\* seen \* dir;/);
  assert.match(loop, /\bh \+= [^;]*\* seen;/);
});

test('the traffic rides the long waves: a boat climbs them, a ship lies across them', () => {
  const waves = spectrumWaves(seaSpectrum({ windKn: 28, windFrom: 0 }), 1).map(waveVector), out = {}, all = () => 1;
  let boat = 0, ship = 0;
  for (let t = 0; t < 60; t += 0.7) {
    rideWaves(out, 40, -30, 0, 1, 10, 4, t, 1, all, waves);
    assert.ok(Math.abs(out.heave - seaHeight(40, -30, t, 1, false, waves)) < 0.25);
    boat = Math.max(boat, Math.abs(out.heave));
    // Her bow goes up and her side over the way js/seakeeping.js has them.
    const own = createSeakeeping({ L: 10, B: 4, rollT: 4, waves }).step(40, -30, 0, 1, t, 1);
    assert.ok(Math.abs(out.pitch - own.pitch) < 0.03, `${out.pitch} ${own.pitch}`);
    rideWaves(out, 40, -30, 0, 1, 300, 45, t, 1, all, waves);
    ship = Math.max(ship, Math.abs(out.heave));
  }
  assert.ok(boat > 1.5 && ship < boat / 3, `${boat} ${ship}`);
  const side = [waveVector([1, 0, 1, 80])];
  rideWaves(out, 0, 0, 0, 1, 10, 4, 0, 1, all, side);
  assert.ok(out.roll > 0, 'the sea higher to port heels her to starboard');
});
