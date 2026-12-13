import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startChartLayout, START_CHART } from '../js/start-chart.js';
import { AREA_LIST } from '../js/areas/areas.js';

const previews = JSON.parse(readFileSync(new URL('../data/areas/previews.json', import.meta.url)));

test('the start chart frames every area, the straits where they lie and the training waters beside them', () => {
  const L = startChartLayout(previews);
  assert.deepEqual(Object.keys(L.frames).sort(), AREA_LIST.map((a) => a.id).sort());
  const inside = (r, box) => r.x >= box.x - 0.01 && r.y >= box.y - 0.01 && r.x + r.w <= box.x + box.w + 0.01 && r.y + r.h <= box.y + box.h + 0.01;
  // The straits on the overview, Istanbul north-east of Çanakkale, each big enough to click.
  for (const id of ['istanbul', 'canakkale']) {
    assert.ok(inside(L.frames[id], L.overview), id);
    assert.ok(L.frames[id].w >= 24 && L.frames[id].h >= 24, `${id} ${L.frames[id].w}×${L.frames[id].h}`);
  }
  assert.ok(L.frames.istanbul.x > L.frames.canakkale.x + L.frames.canakkale.w);
  assert.ok(L.frames.istanbul.y < L.frames.canakkale.y);
  // The training waters in their own column, one above the other, never on the overview.
  for (const id of ['fictional', 'imazu']) {
    assert.ok(inside(L.frames[id], L.column), id);
    assert.ok(L.frames[id].x > L.overview.x + L.overview.w);
  }
  assert.ok(L.frames.fictional.y + L.frames.fictional.h < L.frames.imazu.y);
  // The Straits of Gibraltar and Dover in insets along the overview's lower-left corner, Singapore's and
  // Zhoushan's along its upper-left, each at its own true shape, clear of each other, the straits' frames
  // and the scale bar.
  const apart = (a, b) => a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y;
  const g = L.frames.gibraltar, dv = L.frames.dover, sg = L.frames.singapore, zs = L.frames.zhoushan;
  assert.ok(g.x - L.overview.x < 10 && L.overview.y + L.overview.h - (g.y + g.h) < 10, 'lower-left corner');
  assert.ok(dv.x > g.x + g.w && dv.y === g.y, 'Dover beside Gibraltar');
  assert.ok(sg.x - L.overview.x < 10 && sg.y - L.overview.y < 10, 'Singapore in the upper-left corner');
  assert.ok(zs.x > sg.x + sg.w && zs.y === sg.y, 'Zhoushan beside Singapore');
  for (const id of ['gibraltar', 'dover', 'singapore', 'zhoushan']) {
    const f = L.frames[id], [fw, fs, fe, fn] = previews.insets[id].frame;
    assert.ok(f.far && inside(f, L.overview), id);
    assert.ok(Math.abs(f.w / f.h - ((fe - fw) * Math.cos(((fs + fn) / 2) * Math.PI / 180)) / (fn - fs)) < 1e-9, id);
    assert.ok(apart(f, L.frames.canakkale) && apart(f, L.frames.istanbul), id);
    assert.ok(f.w >= 80 && f.h >= 80, `${id} ${f.w}×${f.h}`);
  }
  assert.ok(apart(g, dv) && apart(dv, sg) && apart(g, sg) && apart(zs, sg) && apart(zs, dv) && apart(zs, g));
  // The Mediterranean's, as wide as two, beside Zhoushan: shrunk to the top row's width, not below 80 px high.
  const md = L.frames.med, [mw, ms, me, mn] = previews.insets.med.frame;
  assert.ok(md.far && inside(md, L.overview) && md.x > zs.x + zs.w && md.y === zs.y, 'the Mediterranean beside Zhoushan');
  assert.ok(md.h >= 80 && Math.abs(md.w / md.h - ((me - mw) * Math.cos(((ms + mn) / 2) * Math.PI / 180)) / (mn - ms)) < 1e-9);
  for (const id of ['istanbul', 'canakkale', 'singapore', 'zhoushan', 'gibraltar', 'dover']) assert.ok(apart(md, L.frames[id]), id);
  assert.ok(dv.x + dv.w < L.overview.x + L.overview.w - 120, 'clear of the scale bar');
  assert.equal(L.width, START_CHART.width);
});

test('the overview keeps the true shape: one scale both ways at the overview\'s latitude', () => {
  const L = startChartLayout(previews);
  const [w0, s0, e0, n0] = L.overview.bbox;
  const cos = Math.cos(40.65 * Math.PI / 180);
  assert.ok(Math.abs((e0 - w0) * cos * L.overview.k - L.overview.w) < 0.01);
  assert.ok(Math.abs((n0 - s0) * L.overview.k - L.overview.h) < 0.01);
  // The land covers the whole overview (the build clips it wider than any layout shows).
  const [lw, ls, le, ln] = previews.overview.bbox;
  assert.ok(lw <= w0 && ls <= s0 && le >= e0 && ln >= n0, `${previews.overview.bbox} covers ${L.overview.bbox}`);
});

test('previews.json stays small and carries each strait\'s own coastline and the fictional routes', () => {
  const size = readFileSync(new URL('../data/areas/previews.json', import.meta.url)).length;
  assert.ok(size < 43_500, `${size} bytes`);
  assert.ok(previews.straits.istanbul.length > 0 && previews.straits.canakkale.length > 0);
  for (const id of ['gibraltar', 'dover', 'singapore', 'zhoushan']) {
    assert.ok(previews.insets[id].land.length > 0, id);
    assert.deepEqual(previews.insets[id].lanes.map((l) => l.direction).sort(), ['north', 'south'], id);
  }
  assert.equal(previews.fictional.tss.deepWater.length, 2);
  // The Mediterranean: the basin's coast, its frame from Gibraltar to the Levant, and the two passages.
  const med = previews.insets.med;
  assert.ok(med.land.length >= 5 && med.frame[0] <= -5.5 && med.frame[2] >= 36 && med.frame[1] <= 30.5 && med.frame[3] >= 45.5, String(med.frame));
  assert.equal(med.passages.length, 2);
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /'\.\/data\/areas\/previews\.json'/);
  assert.match(sw, /'\.\/js\/start-chart\.js'/);
});
