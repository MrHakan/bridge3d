import test from 'node:test';
import assert from 'node:assert/strict';
import { terrainStyle, areaAtmosphere } from '../js/terrain3d.js';
import { buoyStreamLean } from '../js/aids3d.js';

const KN = 1852 / 3600;
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Rodrigues rotation of upright (0, 1, 0) around horizontal unit axis (ax, 0, az) by theta. */
function rotateUp(ax, az, theta) {
  const s = Math.sin(theta), c = Math.cos(theta);
  // axis x up = (ax, 0, az) x (0, 1, 0) = (-az, 0, ax)
  return [-az * s, c, ax * s];
}

test('terrainStyle returns dedicated palettes for dover, gibraltar, singapore and zhoushan', () => {
  for (const id of ['istanbul', 'canakkale', 'coastal', 'dover', 'gibraltar', 'singapore', 'zhoushan']) {
    const style = terrainStyle(id);
    assert.equal(style.id, id);
    assert.equal(style.low.length, 3);
    assert.equal(style.high.length, 3);
    assert.equal(style.dry.length, 3);
    assert.equal(style.rock.length, 3);
    assert.equal(style.mix.length, 4);
  }
  const fallback = terrainStyle('unknown-strait');
  assert.ok(['istanbul', 'canakkale', 'coastal'].includes(fallback.id));
});

test('Dover chalk rock colour is brighter than all other area palettes', () => {
  const dover = terrainStyle('dover');
  const doverLuma = luma(dover.rock);
  assert.ok(dover.rock[0] > 0.78, `expected Dover chalk rock.r > 0.78, got ${dover.rock[0]}`);
  for (const id of ['istanbul', 'canakkale', 'coastal', 'gibraltar', 'singapore', 'zhoushan']) {
    const other = terrainStyle(id);
    assert.ok(doverLuma > luma(other.rock), `expected Dover rock (${doverLuma.toFixed(3)}) brighter than ${id} (${luma(other.rock).toFixed(3)})`);
    assert.ok(other.rock[0] <= 0.78, `expected ${id} not to trigger chalk branch (rock.r=${other.rock[0]})`);
  }
});

test('med terrainStyle and areaAtmosphere give a Mediterranean palette distinct from Gibraltar', () => {
  const med = terrainStyle('med');
  const gib = terrainStyle('gibraltar');
  const dover = terrainStyle('dover');
  assert.equal(med.id, 'med');
  for (const k of ['low', 'high', 'dry', 'rock']) {
    assert.equal(med[k].length, 3);
    assert.ok(med[k].every((c) => c >= 0 && c <= 1), `${k} channels in sRGB 0..1`);
  }
  assert.equal(med.mix.length, 4);
  assert.ok(med.rock[0] <= 0.78, `expected med not to trigger Dover chalk branch (rock.r=${med.rock[0]})`);
  assert.ok(luma(dover.rock) > luma(med.rock), 'Dover chalk stays brighter than med limestone');
  // Distinct from Gibraltar's darker evergreen maquis palette.
  assert.notDeepEqual(med.low, gib.low);
  assert.notDeepEqual(med.high, gib.high);
  assert.notDeepEqual(med.dry, gib.dry);
  assert.notDeepEqual(med.rock, gib.rock);
  assert.ok(luma(med.low) > luma(gib.low) && luma(med.high) > luma(gib.high), 'med garrigue/maquis is drier and sun-bleached');
  assert.ok(med.dry[0] > med.dry[1] && med.dry[1] > med.dry[2], 'med dry soil is warm ochre');

  const atmo = areaAtmosphere('med');
  assert.ok(atmo, 'med defines a sea/haze atmosphere override');
  const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const [dr, dg, db] = rgb(atmo.deep);
  const [sr, sg, sb] = rgb(atmo.shallow);
  assert.ok(db > dg && dg > dr, 'med open water is clear deep blue');
  assert.ok(sg > dg && sb > db && sg > sr && sb > sr, 'med shallows are lighter turquoise');
  assert.ok(atmo.dayHaze > 0 && atmo.dayHaze < 0.2, 'med haze is a light warm summer haze');
  for (const id of ['istanbul', 'canakkale', 'dover', 'gibraltar', 'singapore', 'imazu']) {
    assert.equal(areaAtmosphere(id), null, `${id} keeps default marine palette`);
  }
});

test('buoyStreamLean: angles for 0, 1, 2.6 and 6 kn, sink and down-stream direction', () => {
  const out = {};

  buoyStreamLean(0, 0, out);
  assert.equal(out.angleDeg, 0);
  assert.equal(out.angle, 0);
  assert.equal(out.sink, 0);

  // 1 kn due north: tilts 4.2° north (+z in scene)
  buoyStreamLean(0, 1 * KN, out);
  assert.ok(Math.abs(out.angleDeg - 4.2) < 1e-6);
  assert.ok(Math.abs(out.sink - (-0.06)) < 1e-6);
  const topN = rotateUp(out.axisX, out.axisZ, out.angle);
  assert.ok(Math.abs(topN[0]) < 1e-9 && topN[2] > 0, `expected tilt toward +z (north), got ${topN}`);

  // 2.6 kn south-west (Dover ebb): tilts 10.92° south-west (east < 0 -> +x, north < 0 -> -z)
  const sw = 2.6 * KN / Math.SQRT2;
  buoyStreamLean(-sw, -sw, out);
  assert.ok(Math.abs(out.angleDeg - 10.92) < 1e-6);
  assert.ok(Math.abs(out.sink - (-0.06 * 2.6)) < 1e-6);
  const topSW = rotateUp(out.axisX, out.axisZ, out.angle);
  // Scene x = -east, z = north => east_top = -topSW[0] < 0, north_top = topSW[2] < 0
  assert.ok(-topSW[0] < 0 && topSW[2] < 0, `expected tilt south-west, got scene ${topSW}`);
  assert.ok(Math.abs(Math.hypot(topSW[0], topSW[2]) - Math.sin(out.angle)) < 1e-9);

  // 6 kn due east: clamped at 18°, tilts east (-x in scene)
  buoyStreamLean(6 * KN, 0, out);
  assert.equal(out.angleDeg, 18);
  assert.ok(Math.abs(out.sink - (-0.36)) < 1e-6);
  const topE = rotateUp(out.axisX, out.axisZ, out.angle);
  assert.ok(topE[0] < 0 && Math.abs(topE[2]) < 1e-9, `expected tilt toward -x (east), got ${topE}`);
});

test('the Suez Canal has desert banks: pale sand, and none of the shared world\'s grass in it', () => {
  const suez = terrainStyle('suez');
  assert.equal(suez.id, 'suez');
  assert.equal(suez.vertexWeight, 0);
  for (const key of ['low', 'high', 'dry', 'rock']) {
    const [r, g, b] = suez[key];
    assert.ok(r > g && g > b, `${key} is sand, not green`);
    assert.ok(r >= 0.7, `${key} is pale`);
  }
});

test('the dust transit has air of the desert\'s colour that hides the sky', () => {
  const dust = areaAtmosphere('suez-dust'), clear = areaAtmosphere('suez');
  for (const key of ['fog', 'horizon', 'zenith']) {
    const [r, g, b] = [(dust[key] >> 16) & 255, (dust[key] >> 8) & 255, dust[key] & 255];
    assert.ok(r > g + 10 && g > b + 20, `${key} is the colour of sand`);
  }
  assert.ok(dust.dayHaze > 0.8 && clear.dayHaze < 0.3);
  assert.equal(dust.dust, true);
});
