import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseLight, colourAt, lightLevel, inSector, sectorFor, luminousRange, geographicRange, lightRecord, chartLights, chartLabel, describeLight, TIMING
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
  // Diagonals: north-east of a north cardinal is on its north side; south-east is not.
  assert.equal(markWarnings(chart, { e: 200, n: 100 }).length, 0, 'north-east of a north cardinal');
  assert.equal(markWarnings(chart, { e: 200, n: -100 }).length, 1, 'south-east of a north cardinal');
  assert.match(markWarnings(chart, { e: 5000, n: 100 })[0].text, /isolated danger/);
});

test('every charted light in every area parses, and the 3D and the ECDIS share one record', () => {
  for (const id of ['fictional', 'istanbul', 'canakkale']) {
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

test('Chart 1 words the paint as it is drawn: bands over, stripes side by side', () => {
  const items = chart1Catalogue().flatMap((s) => s.items);
  assert.match(items.find((it) => it.aid?.kind === 'safe_water').text, /Red and white vertical stripes/);
  assert.match(items.find((it) => it.aid?.kind === 'emergency_wreck').text, /Blue and yellow vertical stripes/);
  assert.match(items.find((it) => it.aid?.kind === 'cardinal' && it.aid.category === 'west').text, /Colours yellow over black over yellow/);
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

test('modelled timing fits the charted period and keeps the group apart', () => {
  // Every shipped light without a light-list sequence: one cycle is the charted period,
  // and the eclipse closing a group is longer than any eclipse inside it.
  for (const id of ['fictional', 'istanbul', 'canakkale']) {
    for (const x of chartLights(area(id))) {
      for (const rec of [x.light, ...x.light.sectors]) {
        const c = rec.character, src = rec.chart ?? x.light.chart;
        if (c.periodCharted) assert.ok(near(c.cycle, c.period, 1e-6), `${id} ${src}: cycle ${c.cycle} for ${c.period} s`);
        const offs = c.steps.filter((p) => !p.on).map((p) => p.d);
        if (lit(c).length > 1 && offs.length > 1 && !/^(Mo|Oc|IQ|IVQ|IUQ)$/.test(c.kind) && !c.alternating) {
          assert.ok(offs.at(-1) > Math.max(...offs.slice(0, -1)), `${id} ${src}: group gap ${offs.at(-1)} vs ${offs.slice(0, -1)}`);
        }
      }
    }
  }
  // Kabataş Ferry Pier: four flashes in 4 s, then a group gap twice the inner eclipse.
  const k = parseLight('Fl(4) Y 4s');
  assert.equal(lit(k).length, 4);
  assert.ok(near(k.cycle, 4));
  const offs = k.steps.filter((p) => !p.on).map((p) => p.d);
  assert.ok(near(offs.at(-1), offs[0] * TIMING.groupGap, 1e-9));
  // A quick rhythm has a fixed rate: one that cannot fit its period is refused, not slowed.
  assert.throws(() => parseLight('Q(9) W 5s'), SyntaxError);
});

test('alternating lights: the period is the whole colour cycle, in order', () => {
  const wreck = chart1Catalogue().flatMap((s) => s.items).find((it) => it.aid?.kind === 'emergency_wreck').record.character;
  assert.deepEqual(wreck.steps.map((p) => [p.on ? p.colour : null, p.d]), [['blue', 1], [null, 0.5], ['yellow', 1], [null, 0.5]]);
  assert.equal(wreck.cycle, 3);
  const al = parseLight('Al.WR 8s');
  assert.deepEqual(al.steps.map((p) => [p.colour, p.d]), [['white', 4], ['red', 4]]);
  const alfl = parseLight('Al.Fl WR 4s');
  assert.equal(alfl.cycle, 4);
  assert.deepEqual(lit(alfl).map((p) => p.colour), ['white', 'red']);
  assert.equal(colourAt(alfl, 0.2), 'white');
  assert.equal(colourAt(alfl, 2.2), 'red');
});

test('unsupported characters are refused; Morse and fixed-and-flashing are shown as charted', () => {
  for (const bad of ['OcAl BuY 3s', 'Fl G 3s 12m', 'Fl+LFl W 10s', 'Mo W 8s', 'Fl(2a) W 5s']) assert.throws(() => parseLight(bad), SyntaxError, bad);
  const j = parseLight('Mo(J) W 8s');
  assert.deepEqual(lit(j).map((p) => p.d), [TIMING.dot, TIMING.dash, TIMING.dash, TIMING.dash]);
  assert.ok(near(j.cycle, 8));
  const ffl = parseLight('FFl G 5s');
  assert.ok(ffl.steps.every((p) => p.on), 'never dark');
  assert.deepEqual(ffl.steps.map((p) => p.level), [1, TIMING.fixedPart]);
  assert.ok(near(ffl.cycle, 5));
  assert.match(describeLight(lightRecord({ chart: 'FFl G 5s' }, 'minor')), /fixed and flashing/);
});

test('a light sampled once a frame neither drops flashes nor bridges eclipses', () => {
  // Ultra quick at 4 frames a second: every frame shows the share of time it was lit.
  const uq = parseLight('UQ W');
  for (const phase of [0, 0.05, 0.12, 0.2]) {
    for (let k = 1; k < 9; k++) {
      const v = lightLevel(uq, phase + (k - 1) * 0.25, phase + k * 0.25).level;
      assert.ok(near(v, 0.4, 1e-9), `phase ${phase}: ${v}`);
    }
  }
  // A 0.5 s flash every 4 s at 10 frames a second: lit frames only while the flash lasts (plus the frame it ends in).
  const fl = parseLight('Fl Y 4s');
  for (const phase of [0, 0.03, 0.07]) {
    let litFrames = 0;
    for (let k = 1; phase + k * 0.1 <= 4; k++) {
      const t0 = phase + (k - 1) * 0.1, t1 = phase + k * 0.1;
      const v = lightLevel(fl, t0, t1).level;
      if (v > 0) litFrames++;
      if (t0 >= 0.5 + 1e-9) assert.equal(v, 0, `dark at ${t0}`);
    }
    assert.ok(litFrames >= 5 && litFrames <= 6, `phase ${phase}: ${litFrames}`);
  }
  // No interval: the state at that instant.
  assert.deepEqual(lightLevel(fl, 0.2), { level: 1, colour: 'yellow' });
  assert.deepEqual(lightLevel(fl, 2), { level: 0, colour: null });
});

test('sector labels: longest-range colour first, charted ranges only', () => {
  const rec = lightRecord({ chart: 'Oc WRG 6s', height: 9, sectors: [
    { from: 160, to: 175, colour: 'green', chart: 'Oc G 6s', range: 9 }, { from: 175, to: 185, colour: 'white', chart: 'Oc W 6s', range: 12 },
    { from: 185, to: 200, colour: 'red', chart: 'Oc R 6s', range: 9 }] }, 'minor');
  assert.equal(chartLabel(rec), 'Oc.WRG.6s9m12/9M');
  const assumed = lightRecord({ chart: 'Fl WR 3s', sectors: [{ from: 0, to: 30, colour: 'white', chart: 'Fl W 3s' }, { from: 30, to: 0, colour: 'red', chart: 'Fl R 3s' }] }, 'minor');
  assert.equal(chartLabel(assumed), 'Fl.WR.3s', 'no range is charted, so none is printed');
  assert.ok(assumed.sectors.every((s) => s.range === null && s.rangeUsed > 0));
});


test('review: rhythms keep their class, their groups and their colours within the charted period', () => {
  const steps = (t, seq) => parseLight(t, seq).steps;
  // A long flash stays at least 2 s, and dark for longer than it is lit: a 3 s or 4 s period is refused.
  assert.ok(steps('LFl W 5s')[0].d >= 2 - 1e-9);
  for (const short of ['LFl W 3s', 'LFl W 4s']) assert.throws(() => parseLight(short), /dark for longer than it is lit/, short);
  // Every flashing class: less light than dark in the period.
  for (const ok of ['Fl W 2.5s', 'Fl(2) G 5s', 'Fl(3) R 10s', 'LFl W 10s', 'Fl(2+1) R 4s']) {
    const p = steps(ok), lit = p.reduce((a, x) => a + (x.on ? x.d : 0), 0), all = p.reduce((a, x) => a + x.d, 0);
    assert.ok(lit < all - lit, `${ok}: ${lit} s lit in ${all} s`);
  }
  // A continuous quick light has no long period.
  assert.throws(() => parseLight('Q W 5s'), /no 5 s period/);
  // Composite groups: a longer light between the occulting subgroups, the longest at the end.
  const oc = steps('Oc(2+1) W 12s').filter((p) => p.on);
  assert.ok(oc[1].d > oc[0].d && oc[2].d > oc[1].d, JSON.stringify(oc));
  // Fl(2+1) R 4s: the closing eclipse is longer than the gap between the subgroups.
  const fl = steps('Fl(2+1) R 4s').filter((p) => !p.on).map((p) => p.d);
  assert.ok(fl[2] > fl[1] && fl[1] > fl[0], JSON.stringify(fl));
  // Grouped fixed and flashing: two flashes over a steady light; a listed sequence stays steady.
  const ffl = steps('FFl(2) R 5s');
  assert.equal(ffl.filter((p) => p.on && (p.level ?? 1) === 1).length, 2);
  assert.ok(ffl.every((p) => p.on), 'never dark');
  assert.ok(steps('FFl W 5s', '0.5+(4.5)').every((p) => p.on));
  // Colours that cannot repeat within the charted period are refused.
  assert.throws(() => parseLight('Al.IQ WR 8s'), /cannot repeat/);
  const al = parseLight('Al.Fl(2) WR 10s');
  assert.ok(near(al.cycle, 10));
});

test('review: a light seen over a long frame counts whole cycles and the remainder', () => {
  assert.ok(near(lightLevel(parseLight('UQ W'), 0, 0.35).level, 4 / 7, 0.02));
  const fl = parseLight('Fl W 5s');
  // 12.5 s: two whole cycles (0.5 s lit each) and 2.5 s more starting with a flash.
  assert.ok(near(lightLevel(fl, 0, 12.5).level, 1.5 / 12.5));
});
