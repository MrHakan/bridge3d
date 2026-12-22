import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startChartLayout, START_CHART, START_CHART_WIDE, START_CHART_LOW, START_COLOURS, START_NIGHT_COLOURS, MED_VOYAGE_HIT_RADIUS, medVoyageGeometry, hitMedVoyage, drawStartChart } from '../js/start-chart.js';
import { AREA_LIST } from '../js/areas/areas.js';
import { MED_VOYAGES } from '../js/areas/med.js';

const previews = JSON.parse(readFileSync(new URL('../data/areas/previews.json', import.meta.url)));

test('the start chart frames every area, the straits where they lie and the open waters beside them', () => {
  const L = startChartLayout(previews);
  assert.deepEqual(Object.keys(L.frames).sort(), AREA_LIST.map((a) => a.id).sort());
  const inside = (r, box) => r.x >= box.x - 0.01 && r.y >= box.y - 0.01 && r.x + r.w <= box.x + box.w + 0.01 && r.y + r.h <= box.y + box.h + 0.01;
  // The straits on the overview, Istanbul north-east of Çanakkale, each big enough to click.
  for (const id of ['istanbul', 'canakkale', 'izmit']) {
    assert.ok(inside(L.frames[id], L.overview), id);
    assert.ok(L.frames[id].w >= 24 && L.frames[id].h >= 24, `${id} ${L.frames[id].w}×${L.frames[id].h}`);
  }
  assert.ok(L.frames.istanbul.x > L.frames.canakkale.x + L.frames.canakkale.w);
  assert.ok(L.frames.istanbul.y < L.frames.canakkale.y);
  // The Gulf of Izmit east of Istanbul's and below it, clear of it though both are stretched to a click target.
  const iz = L.frames.izmit, ist = L.frames.istanbul;
  assert.ok(iz.x + iz.w > ist.x + ist.w && iz.y + iz.h > ist.y + ist.h && iz.y > ist.y + ist.h, 'Izmit under Istanbul, apart');
  // The open waters in their own column, one above the other, never on the overview: the Mediterranean
  // at its own true shape over the Imazu cases.
  for (const id of ['med', 'imazu']) {
    assert.ok(inside(L.frames[id], L.column), id);
    assert.ok(L.frames[id].x > L.overview.x + L.overview.w);
  }
  assert.ok(L.frames.med.y + L.frames.med.h < L.frames.imazu.y);
  const [mw, ms, me, mn] = previews.insets.med.frame;
  const aspect = ((me - mw) * Math.cos(((ms + mn) / 2) * Math.PI / 180)) / (mn - ms);
  assert.ok(Math.abs(L.frames.med.w / L.frames.med.h - aspect) < 1e-9, 'the basin at its own shape');
  assert.ok(L.frames.imazu.h >= L.frames.imazu.w, 'the Imazu cases take the rest');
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
    assert.ok(apart(f, L.frames.canakkale) && apart(f, L.frames.istanbul) && apart(f, L.frames.izmit), id);
    assert.ok(f.w >= 80 && f.h >= 80, `${id} ${f.w}×${f.h}`);
  }
  assert.ok(apart(g, dv) && apart(dv, sg) && apart(g, sg) && apart(zs, sg) && apart(zs, dv) && apart(zs, g));
  // The Mediterranean is the open waters' column's, not on the overview.
  assert.ok(!L.frames.med.far && !inside(L.frames.med, L.overview), 'the Mediterranean off the overview');
  assert.ok(dv.x + dv.w < L.overview.x + L.overview.w - 120, 'clear of the scale bar');
  assert.equal(L.width, START_CHART.width);
});

for (const [name, W] of [['wide', START_CHART_WIDE], ['low', START_CHART_LOW]]) test(`the long, low chart across a wide dialog frames every area, each clear of the others (${name})`, () => {
  const L = startChartLayout(previews, W.width, W.height, W.overview);
  assert.deepEqual(Object.keys(L.frames).sort(), AREA_LIST.map((a) => a.id).sort());
  assert.equal(L.overview.w, Math.round(W.width * W.overview));
  const inside = (r, box) => r.x >= box.x - 0.01 && r.y >= box.y - 0.01 && r.x + r.w <= box.x + box.w + 0.01 && r.y + r.h <= box.y + box.h + 0.01;
  const apart = (a, b) => a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y;
  const onOverview = Object.entries(L.frames).filter(([, f]) => !f.column && f !== L.frames.imazu);
  for (const [id, f] of onOverview) assert.ok(inside(f, L.overview), id);
  // Every frame and inset clear of every other: on this chart the lower row of insets would reach under
  // Çanakkale's frame, so it starts past it.
  for (const [a, fa] of onOverview) for (const [b, fb] of onOverview) if (a < b) assert.ok(apart(fa, fb), `${a} and ${b}`);
  for (const id of ['med', 'imazu']) assert.ok(inside(L.frames[id], L.column), id);
  // Bigger than the compact chart's: the straits at least as large, the whole chart wider.
  const C = startChartLayout(previews);
  if (W === START_CHART_WIDE) assert.ok(L.frames.izmit.w >= C.frames.izmit.w && L.frames.canakkale.w >= C.frames.canakkale.w);
  // Never under a finger's 24 px, however low the chart.
  for (const [id, f] of Object.entries(L.frames)) assert.ok(f.w >= 24 && f.h >= 24, id);
  assert.ok(L.width > C.width && L.width / L.height > 2.5);
  // Drawn at its own size.
  const r = recordingCanvas();
  const D = drawStartChart(r.canvas, previews, { size: W, night: true });
  assert.equal(r.canvas.width, W.width);
  assert.equal(r.canvas.height, W.height);
  assert.equal(D.width, W.width);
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

test('previews.json stays small and carries each strait\'s own coastline', () => {
  const size = readFileSync(new URL('../data/areas/previews.json', import.meta.url)).length;
  // Three straits' coastlines (Istanbul, Çanakkale, the Gulf of Izmit) and the open waters' insets
  // (the Suez Canal's with the land either side of it).
  assert.ok(size < 52_000, `${size} bytes`);
  assert.ok(previews.straits.istanbul.length > 0 && previews.straits.canakkale.length > 0 && previews.straits.izmit.length > 0);
  for (const id of ['gibraltar', 'dover', 'singapore', 'zhoushan']) {
    assert.ok(previews.insets[id].land.length > 0, id);
    assert.deepEqual(previews.insets[id].lanes.map((l) => l.direction).sort(), ['north', 'south'], id);
  }
  // The Suez Canal: its land either side of the canal, at the inset's scale (no lanes: a canal's convoys).
  assert.ok(previews.insets.suez.land.length > 0, 'suez');
  // Too narrow for an inset of its own: framed wider round its chart, Natural Earth's land either side.
  const z = previews.insets.suez, [w, s, e, n] = z.frame, cos = Math.cos(((s + n) / 2) * Math.PI / 180);
  assert.ok(((e - w) * cos) / (n - s) >= 0.84 && z.area[0] > w && z.area[2] < e && z.area[1] === s && z.area[3] === n);
  assert.ok(z.pad.length > 0);
  assert.equal(previews.fictional, undefined);
  // The Mediterranean: the basin's coast, its frame from Gibraltar to the Levant, and the two passages.
  const med = previews.insets.med;
  assert.ok(med.land.length >= 5 && med.frame[0] <= -5.5 && med.frame[2] >= 36 && med.frame[1] <= 30.5 && med.frame[3] >= 45.5, String(med.frame));
  assert.equal(med.passages.length, 2);
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /'\.\/data\/areas\/previews\.json'/);
  assert.match(sw, /'\.\/js\/start-chart\.js'/);
});

test('Mediterranean voyage geometry and hit-testing on the start chart', () => {
  const L = startChartLayout(previews);
  const r = L.frames.med;
  const inside = (x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const geom = medVoyageGeometry(previews, L);
  assert.equal(geom.length, MED_VOYAGES.length);
  for (const g of geom) {
    assert.ok(inside(g.x, g.y), `${g.id} start inside med frame`);
    if (g.passage) {
      assert.ok(g.route.length >= 2, `${g.id} route`);
      for (const [rx, ry] of g.route) assert.ok(inside(rx, ry), `${g.id} route point inside med frame`);
      assert.equal(g.arrows.length, 2, `${g.id} direction arrows`);
      assert.ok(g.arrows.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.angle)));
    } else {
      assert.equal(g.route, null);
      assert.ok(Array.isArray(g.tip) && g.tip.length === 2);
      assert.ok(Math.abs(Math.hypot(g.tip[0] - g.x, g.tip[1] - g.y) - 17) < 1e-6, `${g.id} heading arrow length`);
    }
  }
  // Malta heads due east (090°), Heraklion due west (270°).
  const malta = geom.find((v) => v.id === 'free-malta');
  const heraklion = geom.find((v) => v.id === 'free-heraklion');
  const marseille = geom.find((v) => v.id === 'free-marseille');
  assert.ok(malta.tip[0] > malta.x && Math.abs(malta.tip[1] - malta.y) < 1e-6);
  assert.ok(heraklion.tip[0] < heraklion.x && Math.abs(heraklion.tip[1] - heraklion.y) < 1e-6);

  // Hit areas are at least 24 px across (radius ≥ 12 px).
  assert.ok(MED_VOYAGE_HIT_RADIUS >= 12);
  assert.equal(hitMedVoyage(previews, L, marseille.x, marseille.y)?.id, 'free-marseille');
  assert.equal(hitMedVoyage(previews, L, marseille.x + 12, marseille.y)?.id, 'free-marseille');
  assert.equal(hitMedVoyage(previews, L, marseille.x - 12, marseille.y)?.id, 'free-marseille');
  assert.equal(hitMedVoyage(previews, L, r.x + r.w - 4, r.y + 4), null, 'empty corner misses');

  // Co-located Gibraltar starts: hover keeps current Gibraltar voyage, click cycles through all three.
  const gib = geom.find((v) => v.id === 'gibraltar-portsaid');
  assert.equal(hitMedVoyage(previews, L, gib.x, gib.y, { currentId: 'free-malta', cycle: false })?.id, 'gibraltar-portsaid');
  assert.equal(hitMedVoyage(previews, L, gib.x, gib.y, { currentId: 'gibraltar-canakkale', cycle: false })?.id, 'gibraltar-canakkale');
  assert.equal(hitMedVoyage(previews, L, gib.x, gib.y, { currentId: 'gibraltar-portsaid', cycle: true })?.id, 'gibraltar-canakkale');
  assert.equal(hitMedVoyage(previews, L, gib.x, gib.y, { currentId: 'gibraltar-canakkale', cycle: true })?.id, 'free-gibraltar');
  assert.equal(hitMedVoyage(previews, L, gib.x, gib.y, { currentId: 'free-gibraltar', cycle: true })?.id, 'gibraltar-portsaid');
});

test('start chart palettes: day and night both define voyage colours, with no white in night', () => {
  for (const key of ['voyageRoute', 'voyageActive', 'voyageDot', 'voyageRing', 'voyageFaint', 'voyageHover']) {
    assert.equal(typeof START_COLOURS[key], 'string', `day ${key}`);
    assert.equal(typeof START_NIGHT_COLOURS[key], 'string', `night ${key}`);
  }
  for (const [k, val] of Object.entries(START_NIGHT_COLOURS)) {
    const hex = val.match(/^#([0-9a-f]{6})$/i);
    if (hex) {
      const r = parseInt(hex[1].slice(0, 2), 16), g = parseInt(hex[1].slice(2, 4), 16), b = parseInt(hex[1].slice(4, 6), 16);
      assert.ok(Math.max(r, g, b) < 225, `night ${k} (${val}) is not white`);
    }
    assert.doesNotMatch(val, /^#fff(?:fff)?$/i, `night ${k}`);
  }
});

/** A canvas whose 2D context does nothing but keep the styles it is given and count its calls. */
function recordingCanvas() {
  const styles = new Set();
  let calls = 0;
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'measureText') return (txt) => ({ width: String(txt).length * 6 });
      if (k in t) return t[k];
      return () => { calls++; return { addColorStop() {} }; };
    },
    set(t, k, v) { t[k] = v; if (k === 'fillStyle' || k === 'strokeStyle') styles.add(String(v).toLowerCase()); return true; }
  });
  return { canvas: { width: 0, height: 0, getContext: () => ctx }, styles, calls: () => calls };
}

test('the start chart draws by day and night, with a voyage chosen, none, and one hovered; no white at night', () => {
  const voyage = MED_VOYAGES[0]?.id ?? null;
  for (const night of [false, true]) {
    for (const opts of [{ medVoyage: voyage }, { medVoyage: null }, { medVoyage: voyage, hoveredMedVoyage: MED_VOYAGES.at(-1)?.id }]) {
      const r = recordingCanvas();
      drawStartChart(r.canvas, previews, { ...opts, night });
      assert.ok(r.calls() > 50, `drawn (${r.calls()} calls)`);
      assert.equal(r.canvas.width, START_CHART.width);
      if (night) for (const c of r.styles) assert.ok(!/^(#fff(fff)?|white|rgba?\(255, ?255, ?255)/.test(c), `no white at night: ${c}`);
    }
  }
});
