import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layerVisible } from '../js/chart/s52.js';
import { CHART_OBJECTS } from '../scripts/build-areas.mjs';

const AREAS = ['istanbul', 'canakkale', 'dover', 'gibraltar', 'singapore', 'zhoushan'];
const load = (id) => JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url), 'utf8'));

test('chart objects: cables and pipelines are Other (ALL); restricted areas, routeing, pilots and obstructions Standard', () => {
  const base = { category: 'base' }, std = { category: 'standard' }, all = { category: 'all' };
  for (const l of ['restricted', 'routeing', 'pilots', 'obstructions']) assert.ok(!layerVisible(l, base) && layerVisible(l, std), l);
  assert.ok(!layerVisible('cables', std) && layerVisible('cables', all));
});

test('chart objects: every one in its area, of its kind\'s shape, with what the pick report says', () => {
  const shapeOf = Object.fromEntries(Object.values(CHART_OBJECTS).map(([key, , shape]) => [key, shape]));
  const seen = {};
  for (const id of AREAS) {
    const a = load(id), { e0, n0, step, cols, rows } = a.grid;
    const inGrid = (e, n) => e >= e0 - step && n >= n0 - step && e <= e0 + cols * step + step && n <= n0 + rows * step + step;
    for (const [key, list] of Object.entries(a.objects ?? {})) {
      assert.ok(shapeOf[key], `${id}: an unknown kind ${key}`);
      assert.ok(list.length, `${id}: ${key} listed with none`);
      for (const o of list) {
        assert.ok(o.name === null || typeof o.name === 'string', `${id} ${key}: name`);
        if (shapeOf[key] === 'point') { assert.ok(inGrid(o.e, o.n), `${id} ${key} ${o.name} off the chart`); continue; }
        const pts = shapeOf[key] === 'line' ? o.line : o.ring;
        assert.ok(pts.length % 2 === 0 && pts.length >= (shapeOf[key] === 'line' ? 4 : 6), `${id} ${key}: ${pts.length} numbers`);
        assert.ok(pts.every(Number.isFinite), `${id} ${key}: a coordinate not a number`);
        let any = false;
        for (let i = 0; i < pts.length && !any; i += 2) any = inGrid(pts[i], pts[i + 1]);
        assert.ok(any, `${id} ${key} ${o.name}: no point of it on the chart`);
      }
      seen[`${id}.${key}`] = list.length;
    }
  }
  // What OSM charts (fetch-*.sh, scripts/build-areas.mjs): pinned so a rebuild that loses a kind is noticed.
  assert.ok(seen['dover.pipelines'] >= 10 && seen['dover.cables'] >= 10, JSON.stringify(seen));
  assert.ok(seen['singapore.pilots'] >= 4 && seen['singapore.dredged'] >= 100 && seen['singapore.restricted'] >= 4, JSON.stringify(seen));
  assert.ok(seen['zhoushan.pilots'] >= 4 && seen['gibraltar.cables'] >= 4, JSON.stringify(seen));
  const pilot = load('singapore').objects.pilots.find((p) => /Southern Boarding Ground/.test(p.name));
  assert.ok(pilot, 'Singapore: the Southern Boarding Ground');
});
