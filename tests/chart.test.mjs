// Chart engine: projection, contours, S-52 presentation rules and the view transform.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createProjection, metresPerDegree, formatLat, formatLon } from '../js/chart/geo.js';
import { isoRings, ringArea } from '../js/chart/grid.js';
import { PALETTES, paletteFor, brighten, brillOf, BRILL_FACTORS, layerVisible, scaminVisible, SCAMIN, effectiveSafetyContour, depthToken, soundingToken, soundingParts, DEFAULT_SETTINGS, TOKENS } from '../js/chart/s52.js';
import { worldToScreen, screenToWorld, scaleForRange, scaleRatio, RANGES_NM, SMALL_RANGES_NM, rangesFor } from '../js/chart/render.js';

test('projection round-trips and keeps scale within 0.5 % over the Istanbul area', () => {
  const P = createProjection(41.1, 29.05);
  for (const [lat, lon] of [[40.99, 29.0], [41.24, 29.13], [41.1, 29.05]]) {
    const [e, n] = P.toEN(lat, lon);
    const [la, lo] = P.toLatLon(e, n);
    assert.ok(Math.abs(la - lat) < 1e-9 && Math.abs(lo - lon) < 1e-9);
  }
  // One minute of latitude is about one nautical mile (1852 m) at 41° N: 1849–1854 m on WGS-84.
  const [, n1] = P.toEN(41.1 + 1 / 60, 29.05);
  assert.ok(n1 > 1849 && n1 < 1854, `1' of latitude = ${n1} m`);
  const { lat: mLat, lon: mLon } = metresPerDegree(41.1);
  assert.ok(Math.abs(mLon / mLat - Math.cos(41.1 * Math.PI / 180)) < 0.005);
  assert.match(formatLat(41.0123), /^41°00\.738'N$/);
  assert.match(formatLon(-9.5), /^009°30\.000'W$/);
});

test('iso-rings enclose the region below the level, holes included', () => {
  // A 9×9 basin: depth 30 everywhere, a 3×3 shoal of 5 m in the middle.
  const cols = 9, rows = 9, data = new Float32Array(cols * rows).fill(30);
  for (let j = 3; j < 6; j++) for (let i = 3; i < 6; i++) data[j * cols + i] = 5;
  const rings = isoRings({ e0: 0, n0: 0, step: 10, cols, rows, data }, 10, { outside: 1e6 });
  assert.equal(rings.length, 1);
  const area = Math.abs(ringArea(rings[0]));
  assert.ok(area > 400 && area < 1600, `shoal ring area ${area}`);
});

test('S-52 palettes carry every token in all three palettes', () => {
  for (const id of ['day', 'dusk', 'night']) {
    for (const t of TOKENS) assert.match(PALETTES[id][t], /^#[0-9a-f]{6}$/i, `${id}.${t}`);
  }
  // Night is darker than day for the deep-water fill.
  const lum = (hex) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
  assert.ok(lum(PALETTES.night.DEPDW) < lum(PALETTES.day.DEPDW) / 4);
});

test('brilliance: DUSK and NIGHT brighter by default, DAY as calibrated, hue and order kept, nothing white at night', () => {
  const S = (palette, extra = {}) => ({ ...DEFAULT_SETTINGS, palette, ...extra });
  const lin = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const Y = (hex) => { const [r, g, b] = lin(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  // DAY has no brilliance step and is the table itself.
  assert.equal(brillOf(S('day')), null);
  assert.equal(paletteFor(S('day')), PALETTES.day);
  // Step 1 is the table as calibrated; the default is brighter, and made once.
  assert.equal(paletteFor(S('night', { brillNight: 0 })), PALETTES.night);
  assert.equal(paletteFor(S('night')), paletteFor(S('night')));
  for (const id of ['dusk', 'night']) {
    const P = paletteFor(S(id)), k = BRILL_FACTORS[brillOf(S(id))];
    assert.ok(k >= 4, `${id} brighter by default`);
    for (const t of TOKENS) {
      assert.match(P[t], /^#[0-9a-f]{6}$/, `${id}.${t}`);
      assert.ok(Y(P[t]) >= Y(PALETTES[id][t]) - 1e-9, `${id}.${t} not darker`);
    }
    // Land still lighter than deep water, shallow water than deep (the safety contour reads by it).
    assert.ok(Y(P.LANDA) > Y(P.DEPDW) && Y(P.DEPVS) !== Y(P.DEPDW));
  }
  // Night at its default: dark still, no colour near white (the deep water under 5 % of white).
  const N = paletteFor(S('night'));
  assert.ok(Y(N.DEPDW) < 0.05, `deep water ${N.DEPDW}`);
  for (const t of TOKENS) assert.ok(Y(N[t]) < 0.6, `night.${t} ${N[t]}`);
  // Doubling the light keeps the hue: a red stays red, and a channel past full takes the others down with it.
  assert.equal(brighten('#000000', 8), '#000000');
  assert.equal(brighten('#808080', 1), '#808080');
  const [r, g, b] = lin(brighten('#400000', 4));
  assert.ok(r > 0 && g === 0 && b === 0);
  const sat = lin(brighten('#c06030', 16));
  assert.ok(Math.abs(Math.max(...sat) - 1) < 1e-3 && sat[0] > sat[1] && sat[1] > sat[2]);
});

test('safety contour falls back to the next deeper contour available', () => {
  const levels = [2, 5, 10, 20, 30, 50, 100];
  assert.equal(effectiveSafetyContour(12, levels), 20);
  assert.equal(effectiveSafetyContour(20, levels), 20);
  assert.equal(effectiveSafetyContour(250, levels), 100);
});

test('depth shading follows the four-shade and two-shade rules', () => {
  const s = { ...DEFAULT_SETTINGS, shallowContour: 2, safetyContour: 20, deepContour: 30 };
  assert.equal(depthToken(-1, s, 20), 'DEPIT');
  assert.equal(depthToken(0, s, 20), 'DEPVS');
  assert.equal(depthToken(10, s, 20), 'DEPMS');
  assert.equal(depthToken(20, s, 20), 'DEPMD');
  assert.equal(depthToken(30, s, 20), 'DEPDW');
  const two = { ...s, shades: 2 };
  assert.equal(depthToken(10, two, 20), 'DEPVS');
  assert.equal(depthToken(20, two, 20), 'DEPDW');
  assert.equal(soundingToken(8, { safetyDepth: 12 }), 'SNDG2');
  assert.equal(soundingToken(15, { safetyDepth: 12 }), 'SNDG1');
  assert.deepEqual(soundingParts(7.4), { whole: '7', tenth: '4' });
  assert.deepEqual(soundingParts(45.4), { whole: '45', tenth: '' });
});

test('display categories add layers: Base ⊂ Standard ⊂ All', () => {
  const base = { category: 'base' }, std = { category: 'standard' }, all = { category: 'all' };
  assert.ok(layerVisible('safetyContour', base) && !layerVisible('aids', base));
  assert.ok(layerVisible('aids', std) && !layerVisible('soundings', std));
  assert.ok(layerVisible('soundings', all));
  assert.equal(layerVisible('soundings', { category: 'base', custom: { soundings: true } }), true);
  // Routeing systems are Standard (MSC.232(82) app. 2); Display Base cannot be switched off.
  assert.ok(!layerVisible('tss', base) && layerVisible('tss', std));
  assert.equal(layerVisible('safetyContour', { category: 'all', custom: { safetyContour: false } }), true);
  // The chart opens on IMO ALL.
  assert.equal(DEFAULT_SETTINGS.category, 'all');
  assert.ok(layerVisible('soundings', DEFAULT_SETTINGS));
});

test('SCAMIN: an object leaves the chart zoomed out past its scale, unless SCAMIN is off', () => {
  const S = DEFAULT_SETTINGS;
  assert.equal(S.scamin, true);
  // Cables to the approach scales, buoys to the coastal ones; at 1:120 000 the buoys stay and the cables go.
  assert.ok(scaminVisible('cables', 90000, S) && !scaminVisible('cables', 120000, S));
  assert.ok(scaminVisible('aids', 120000, S) && !scaminVisible('aids', 240000, S));
  // Display Base, the TSS and the soundings (thinned by scale on their own) carry none.
  for (const layer of ['depthAreas', 'coastline', 'safetyContour', 'dangers', 'tss', 'soundings', 'contours']) {
    assert.equal(SCAMIN[layer], undefined, layer);
    assert.ok(scaminVisible(layer, 5e6, S), layer);
  }
  // An object's own SCAMIN wins over its class's; SCAMIN off shows everything.
  assert.ok(scaminVisible('cables', 200000, S, 350000) && !scaminVisible('aids', 50000, S, 45000));
  assert.ok(scaminVisible('cables', 5e6, { ...S, scamin: false }));
  // Each class's value is one of S-65's scales, from the approach scale (1:22 000) out.
  for (const [layer, v] of Object.entries(SCAMIN)) assert.ok([45000, 90000, 180000, 350000, 700000].includes(v), `${layer} ${v}`);
});

test('view transform round-trips in every orientation', () => {
  for (const rot of [0, 37, 180, 300]) {
    const view = { ce: 120, cn: -450, scale: 7.5, rot };
    const [x, y] = worldToScreen(view, 800, 600, 900, 300);
    const [e, n] = screenToWorld(view, 800, 600, x, y);
    assert.ok(Math.abs(e - 900) < 1e-6 && Math.abs(n - 300) < 1e-6);
  }
  // Course-up 090: a point due east of the centre is straight up the screen.
  const [x, y] = worldToScreen({ ce: 0, cn: 0, scale: 1, rot: 90 }, 200, 200, 50, 0);
  assert.ok(Math.abs(x - 100) < 1e-9 && Math.abs(y - 50) < 1e-9);
  assert.equal(scaleForRange(3, 800, 600), (3 * 1852) / 300);
  assert.ok(RANGES_NM.includes(3));
  assert.equal(scaleRatio(10), 37800);
  // A whole sea's chart has the overview ranges too, to the basin at once; a harbour's stops at 24 NM.
  assert.deepEqual(rangesFor({ scenario: {} }), RANGES_NM);
  assert.deepEqual(rangesFor({ scenario: { rebases: true } }), [...RANGES_NM, ...SMALL_RANGES_NM]);
  assert.equal(rangesFor({ scenario: { rebases: true } }).at(-1), 768);
});

test('area files are consistent with their grids', () => {
  for (const id of ['istanbul', 'canakkale', 'gibraltar']) {
    const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
    const bin = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
    assert.equal(bin.length, chart.grid.cols * chart.grid.rows * 2, id);
    assert.ok(chart.notice && chart.attribution.length, `${id} carries its notice and attribution`);
    for (const level of [2, 5, 10, 20, 30, 50]) assert.ok(chart.contours[level]?.length, `${id} has a ${level} m contour`);
  }
});
