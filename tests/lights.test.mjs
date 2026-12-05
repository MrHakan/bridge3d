import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseLight, colourAt, inSector, sectorFor, luminousRange, geographicRange, lightRecord, chartLights, chartLabel, describeLight
} from '../js/chart/lights.js';
import { markColours, markTopmark, topmarkColour, markWarnings, describeMark, MARK_GUIDE } from '../js/chart/iala.js';
import { chart1Catalogue } from '../js/chart/chart1.js';

const area = (id) => JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
const lit = (c) => c.steps.filter((s) => s.on);
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

test('light characters parse into one cycle of the charted period', () => {
  for (const [text, flashes, period] of [
    ['Fl(2) G 10s', 2, 10], ['Fl(2)G.10s', 2, 10], ['Fl R 5s', 1, 5], ['LFl W 10s', 1, 10], ['Fl(2+1) R 10s', 3, 10],
    ['Q(3) W 10s', 3, 10], ['VQ(3) W 5s', 3, 5], ['Q(6)+LFl W 15s', 7, 15], ['VQ(6)+LFl W 10s', 7, 10],
    ['Q(9) W 15s', 9, 15], ['VQ(9) W 10s', 9, 10], ['Iso Y 2s', 1, 2], ['IQ W 10s', 6, 10],
    // Oc(2): two occultations, so two lit periods (between them and after)
    ['Oc(2) W 8s', 2, 8]
  ]) {
    const c = parseLight(text);
    assert.ok(near(c.cycle, period, 1e-9), `${text}: cycle ${c.cycle}`);
    assert.equal(lit(c).length, flashes, `${text}: ${lit(c).length} lit steps`);
  }
});

test('IALA rhythms: quick 60/min, very quick 120/min, long flash at least 2 s, composite groups apart', () => {
  const q = parseLight('Q W'), vq = parseLight('VQ W');
  assert.ok(near(60 / q.cycle, 60)); assert.ok(near(60 / vq.cycle, 120));
  const s = parseLight('Q(6)+LFl W 15s');
  assert.ok(lit(s).at(-1).d >= 2, 'south cardinal ends with a long flash');
  assert.ok(lit(s).slice(0, 6).every((p) => p.d < 1));
  const pc = parseLight('Fl(2+1) G 10s');
  const gaps = pc.steps.filter((p) => !p.on).map((p) => p.d);
  assert.ok(gaps[1] > gaps[0], 'the gap between the 2 and the 1 is longer than within the group');
  const mo = parseLight('Mo(A) W 8s');
  assert.deepEqual(lit(mo).map((p) => p.d), [0.5, 1.5], 'Morse A is a dot and a dash');
  assert.ok(lit(parseLight('LFl W 10s'))[0].d >= 2);
  const oc = parseLight('Oc W 4s');
  assert.ok(lit(oc)[0].d > oc.steps.find((p) => !p.on).d, 'an occulting light is lit longer than eclipsed');
  const iso = parseLight('Iso W 4s');
  assert.equal(iso.steps[0].d, iso.steps[1].d);
});

test('fixed, alternating and sequenced lights', () => {
  const f = parseLight('F R');
  assert.equal(colourAt(f, 0), 'red'); assert.equal(colourAt(f, 123.4), 'red');
  const al = parseLight('Al.Fl WR 5s');
  const shown = new Set();
  for (let t = 0; t < al.cycle; t += 0.05) { const c = colourAt(al, t); if (c) shown.add(c); }
  assert.deepEqual([...shown].sort(), ['red', 'white']);
  const seq = parseLight('Fl W 3s', '0.3+(2.7)');
  assert.deepEqual(seq.steps.map((p) => [p.on, p.d]), [[true, 0.3], [false, 2.7]]);
  assert.equal(parseLight('Fl W 3s', '0.3+(9)').steps[0].d, 0.5, 'a sequence that does not add up to the period is ignored');
  assert.throws(() => parseLight('Blink W 3s'), SyntaxError);
  assert.throws(() => parseLight('Mo W 8s'), SyntaxError);
});

test('sectors are bearings from seaward and wrap through north', () => {
  assert.ok(inSector(10, 0, 30)); assert.ok(!inSector(40, 0, 30));
  assert.ok(inSector(200, 30, 0)); assert.ok(!inSector(15, 30, 0));
  assert.ok(inSector(123, 50, 50), 'equal limits are all round');
  const rec = lightRecord({ chart: 'Fl W 3s', height: 11, sectors: [
    { chart: 'Fl W 3s', colour: 'white', range: 14, from: 0, to: 30 }, { chart: 'Fl R 3s', colour: 'red', range: 11, from: 30, to: 0 }] }, 'minor');
  assert.equal(sectorFor(rec, 15).colour, 'white');
  assert.equal(sectorFor(rec, 90).colour, 'red');
  const partial = lightRecord({ chart: 'Fl G 4s', sectors: [{ chart: 'Fl G 4s', colour: 'green', from: 90, to: 180 }] }, 'minor');
  assert.equal(sectorFor(partial, 270), null, 'outside every sector the light is obscured');
  assert.equal(chartLabel(rec), 'Fl.WR.3s11m14/11M');
  assert.match(describeLight(rec), /sectors \(from seaward\): W 0°–30° 14 M, R 30°–0° 11 M/);
});

test('luminous range equals the nominal range in 10 NM visibility and shrinks in fog', () => {
  for (const nominal of [3, 8, 15, 18]) {
    assert.ok(near(luminousRange(nominal, 10), nominal, 0.02), `${nominal} M`);
    assert.ok(luminousRange(nominal, 2) < nominal);
    assert.ok(luminousRange(nominal, 0.3) < luminousRange(nominal, 2));
    assert.ok(luminousRange(nominal, 20) > nominal);
  }
  assert.ok(luminousRange(15, 0.3) < 1.5, 'a 15 M light in 0.3 NM fog is seen only close to');
  assert.ok(near(geographicRange(25, 16), 2.08 * (5 + 4), 1e-9));
});

test('IALA Region A marks: colours, topmarks and the side to pass', () => {
  assert.deepEqual(markColours({ kind: 'cardinal', category: 'north' }), ['black', 'yellow']);
  assert.deepEqual(markColours({ kind: 'cardinal', category: 'west' }), ['yellow', 'black', 'yellow']);
  assert.deepEqual(markColours({ kind: 'lateral', category: 'port' }), ['red']);
  assert.deepEqual(markColours({ kind: 'lateral', category: 'preferred_channel_starboard' }), ['red', 'green', 'red']);
  assert.equal(markTopmark({ kind: 'cardinal', category: 'east' }), '2 cones base together');
  assert.equal(markTopmark({ kind: 'lateral', category: 'port' }), 'cylinder');
  assert.equal(markTopmark({ kind: 'lateral', category: 'starboard' }), 'cone, point up');
  assert.equal(markTopmark({ kind: 'isolated_danger' }), '2 spheres');
  assert.equal(topmarkColour({ kind: 'safe_water' }), 'red');
  assert.match(describeMark({ kind: 'cardinal', category: 'south', shape: 'pillar' }, 'buoy'), /South cardinal mark \(pillar buoy\): the safe water lies to the south/);

  const chart = { buoys: [{ kind: 'cardinal', category: 'north', e: 0, n: 0 }, { kind: 'isolated_danger', e: 5000, n: 0 }] };
  assert.equal(markWarnings(chart, { e: 0, n: 200 }).length, 0, 'north of a north cardinal is safe');
  const wrong = markWarnings(chart, { e: 0, n: -200 });
  assert.equal(wrong.length, 1);
  assert.match(wrong[0].text, /Wrong side of the north cardinal.*exercise guide/);
  assert.equal(markWarnings(chart, { e: 0, n: -MARK_GUIDE.cardinalM - 10 }).length, 0);
  assert.match(markWarnings(chart, { e: 5000, n: 100 })[0].text, /isolated danger/);
});

test('every charted light in both areas parses, and the 3D and the ECDIS share one record', () => {
  for (const id of ['fictional', 'istanbul']) {
    const c = area(id);
    const lights = chartLights(c);
    const expected = c.lights.length + c.buoys.filter((b) => b.light).length + (c.beacons ?? []).filter((b) => b.light).length;
    assert.equal(lights.length, expected, id);
    for (const l of lights) {
      assert.ok(l.light.character.cycle > 0, `${id} ${l.name} ${l.light.chart}`);
      assert.ok(l.light.rangeUsed > 0 && l.light.heightUsed > 0);
      assert.ok(chartLabel(l.light).length > 2);
    }
    assert.ok(lights.some((l) => l.kind !== 'light'), `${id} has lit buoys or beacons`);
  }
});

test('Istanbul: sector light, cardinal characters and topmarks follow IALA', () => {
  const c = area('istanbul');
  const sectored = c.lights.find((l) => l.reference === 'E 4903.8');
  assert.deepEqual(sectored.sectors.map((s) => [s.colour, s.from, s.to]), [['white', 0, 30], ['red', 30, 0]]);
  const south = c.beacons.find((b) => b.kind === 'cardinal' && b.category === 'south');
  assert.equal(south.light.chart, 'Q(6)+LFl W 15s');
  assert.ok(south.notes?.length, 'the added long flash is noted');
  const east = c.beacons.find((b) => b.kind === 'cardinal' && b.category === 'east');
  assert.match(east.light.chart, /^V?Q\(3\) W/);
  for (const m of [...c.buoys, ...c.beacons]) {
    if (m.kind === 'cardinal') assert.deepEqual(markColours(m), markColours({ kind: 'cardinal', category: m.category }), `${m.name} colours`);
    assert.ok(markTopmark(m), `${m.kind} ${m.name ?? ''} has a topmark`);
  }
});

test('Chart 1 browser: every entry resolves, cardinal samples carry the IALA characters', () => {
  const cat = chart1Catalogue();
  const items = cat.flatMap((s) => s.items);
  assert.ok(items.length >= 30, `entries: ${items.length}`);
  for (const it of items) {
    assert.ok(it.title && it.text, `title and text for ${JSON.stringify(it.aid ?? it.light)}`);
    if (it.record) assert.ok(it.record.character.cycle > 0 && it.label, `rhythm and label for ${it.title}`);
  }
  const card = cat.find((s) => s.id === 'Q-cardinal').items;
  const want = { north: /^VQ\.W$/, east: /^VQ\(3\)\.W\.5s$/, south: /^VQ\(6\)\+LFl\.W\.10s$/, west: /^VQ\(9\)\.W\.10s$/ };
  for (const it of card.filter((i) => i.draw === 'buoy')) assert.match(it.label, want[it.aid.category], it.title);
  // A continuous quick light has no charted period; its rate is given instead.
  const q = items.find((i) => i.label === 'Q.W');
  assert.match(q.text, /60 flashes a minute/);
  const sector = cat.find((s) => s.id === 'P-sectors').items[0];
  assert.equal(sector.label, 'Fl.WR.3s11m14/11M');
});
