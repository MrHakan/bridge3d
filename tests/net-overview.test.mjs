// The instructor's overview (js/net/overview.js): the ships' names written clear of one another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createOverview, placeEdgeMarker, formatDistanceNm, MED_NEAR_M } from '../js/net/overview.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

/** A canvas whose 2D context writes down each name and where it went (6 px a character). */
function fakeCanvas(w = 600, h = 400) {
  const texts = [];
  let measured = 0;
  const state = { textAlign: 'left', font: '' };
  const ctx = new Proxy(state, {
    get(o, k) {
      if (k === 'measureText') return (t) => { measured++; return { width: 6 * t.length }; };
      if (k === 'fillText') return (t, x, y) => texts.push({ t, x, y, align: o.textAlign });
      return k in o ? o[k] : () => {};
    },
    set(o, k, v) { o[k] = v; return true; }
  });
  const canvas = { clientWidth: w, clientHeight: h, width: 0, height: 0, getContext: () => ctx, ownerDocument: { createElement: () => ({ getContext: () => ctx }) } };
  return { canvas, texts, measuredCount: () => measured };
}

test('overview: names of ships and targets close together do not overlap, a second draw measures nothing new, a target is no pick', () => {
  globalThis.document ??= { documentElement: { dataset: {}, className: '' } };
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' });
  const area = load('istanbul');
  const { canvas, texts, measuredCount } = fakeCanvas();
  const ov = createOverview(canvas);
  const names = ['INSTRUCTOR', 'SEA CAT', 'NORTHERN LIGHT', 'BLUE MARLIN'];
  const cards = names.map((name, i) => ({ seat: i, name, e: 1000 + i * 60, n: 2000 + (i % 2) * 40, heading: 0, sog: 8, cog: 0, state: 'human', mine: i === 0 }));
  cards.push({ seat: 9, name: 'FAR AWAY', e: 9000, n: -4000, heading: 90, sog: 5, cog: 90, state: 'human' });
  // The instructor's targets: named with the ships, clear of them, and never a pick.
  const targets = [
    { id: 31, name: 'LEVANT TRADER', e: 1100, n: 2150, heading: 90, sog: 8, L: 120, B: 18 },
    { id: 32, name: 'TAURUS BRIDGE', e: 2600, n: 1500, heading: 240, sog: 12, L: 180, B: 30 }
  ];
  names.push(...targets.map((t) => t.name));
  assert.ok(ov.draw({ area, cards, targets }));
  const boxes = texts.filter((x) => names.includes(x.t)).map((x) => {
    const w = 6 * x.t.length, x0 = x.align === 'right' ? x.x - w : x.align === 'center' ? x.x - w / 2 : x.x;
    return { t: x.t, x0, x1: x0 + w, y0: x.y - 5.5, y1: x.y + 5.5 };   // an 11 px font's glyphs
  });
  assert.equal(boxes.length, names.length);
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const overlap = a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
      assert.ok(!overlap, `${a.t} and ${b.t} overlap`);
    }
  }
  const m = measuredCount();
  texts.length = 0;
  assert.ok(ov.draw({ area, cards, targets }));
  assert.equal(measuredCount(), m, 'widths are kept');
  const v = ov.view, far = targets[1];
  const tx = (far.e - v.e0) * v.scale, ty = v.h - (far.n - v.n0) * v.scale;
  const seatNear = cards.some((c) => Math.hypot((c.e - v.e0) * v.scale - tx, v.h - (c.n - v.n0) * v.scale - ty) < 18);
  assert.ok(!seatNear, 'the target stands clear of the seats');
  assert.equal(ov.pick(tx, ty), null, 'a target is no seat to pick');
});

test('overview edge markers: placement, direction, distance, corner clearance and slot reuse', () => {
  const NM = 1852;
  // View centred at (0, 0), 800 × 600 px, 100 px per NM (8 × 6 NM across).
  const scale = 100 / NM;
  const view = { e0: -4 * NM, n0: -3 * NM, scale, w: 800, h: 600 };

  assert.equal(placeEdgeMarker(view, 0, 0), null, 'centre ship is in view');
  assert.equal(placeEdgeMarker(view, 3.9 * NM, -2.9 * NM), null, 'near-corner in-view ship needs no marker');

  const east = placeEdgeMarker(view, 120 * NM, 0);
  assert.equal(east.edge, 'right');
  assert.ok(Math.abs(east.angle) < 1e-9, `east angle ${east.angle}`);
  assert.ok(Math.abs(east.distNm - 120) < 1e-6);
  assert.ok(east.x > view.w - 20 && east.x < view.w && Math.abs(east.y - view.h / 2) < 1e-6);

  const west = placeEdgeMarker(view, -45 * NM, 0);
  assert.equal(west.edge, 'left');
  assert.ok(Math.abs(Math.abs(west.angle) - Math.PI) < 1e-9);
  assert.ok(Math.abs(west.distNm - 45) < 1e-6);

  const north = placeEdgeMarker(view, 0, 80 * NM);
  assert.equal(north.edge, 'top');
  assert.ok(Math.abs(north.angle + Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(north.distNm - 80) < 1e-6);

  const south = placeEdgeMarker(view, 0, -60 * NM);
  assert.equal(south.edge, 'bottom');
  assert.ok(Math.abs(south.angle - Math.PI / 2) < 1e-9);
  assert.ok(south.y <= view.h - 38, 'stays clear of bottom HUD');

  // North-west corner clears the top-left North arrow box.
  const nw = placeEdgeMarker(view, -100 * NM, 100 * NM);
  assert.ok(!(nw.x < 44 && nw.y < 52), `clear of North arrow: (${nw.x}, ${nw.y})`);

  // Reusing `out` allocates nothing and returns the same object.
  const slot = { x: 0, y: 0, angle: 0, distNm: 0, edge: '' };
  assert.equal(placeEdgeMarker(view, 30 * NM, 40 * NM, slot), slot);
  assert.ok(Math.abs(slot.distNm - 50) < 1e-6);

  assert.equal(formatDistanceNm(4.26), '4.3 NM');
  assert.equal(formatDistanceNm(184.4), '184 NM');
});

test('overview on the Mediterranean: distant ship gets an edge marker, clicking focuses on her, steady draw measures nothing new; other areas unchanged', () => {
  globalThis.document ??= { documentElement: { dataset: {}, className: '' } };
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' });
  const NM = 1852;
  const medArea = { id: 'med', chart: { rev: 1, land: [], coast: [], contours: {}, contourLines: {} } };
  const { canvas, texts, measuredCount } = fakeCanvas(800, 560);
  const ov = createOverview(canvas);
  const cards = [
    { seat: 1, name: 'INSTRUCTOR', e: 0, n: 0, heading: 90, sog: 12, cog: 90, state: 'human', mine: true },
    { seat: 2, name: 'SEA CAT', e: 150 * NM, n: 20 * NM, heading: 270, sog: 14, cog: 270, state: 'human' }
  ];
  assert.ok(ov.draw({ area: medArea, cards }));
  // View stays focused on Instructor's local area instead of zooming out 150 NM.
  const spanNm = (ov.view.w / ov.view.scale) / NM;
  assert.ok(spanNm < 20, `local tactical span (${spanNm.toFixed(1)} NM)`);
  assert.equal(ov.markerCount, 1);
  const m = ov.markerAt(0);
  assert.equal(m.seat, 2);
  assert.equal(m.edge, 'right');
  assert.ok(Math.abs(m.distNm - Math.hypot(150, 20)) < 1, `distance ${m.distNm}`);
  assert.ok(texts.some((t) => t.t === 'SEA CAT'), 'distant ship name drawn');
  assert.ok(texts.some((t) => t.t === `${Math.round(m.distNm)} NM`), 'distant ship distance drawn');

  // Second draw with unchanged positions measures nothing new.
  const beforeMeasure = measuredCount();
  texts.length = 0;
  assert.ok(ov.draw({ area: medArea, cards }));
  assert.equal(measuredCount(), beforeMeasure, 'no new measureText calls in steady-state draw');

  // Picking the edge marker identifies seat 2; focusing brings her into view and puts Instructor on the left edge.
  const mx = (m.hitX0 + m.hitX1) / 2, my = (m.hitY0 + m.hitY1) / 2;
  assert.equal(ov.pickMarker(mx, my), 2);
  assert.equal(ov.pick(mx, my), 2);
  ov.focus(2);
  texts.length = 0;
  assert.ok(ov.draw({ area: medArea, cards }));
  assert.equal(ov.markerCount, 1);
  const mBack = ov.markerAt(0);
  assert.equal(mBack.seat, 1);
  assert.equal(mBack.edge, 'left');
  const v2 = ov.view;
  const sx2 = (cards[1].e - v2.e0) * v2.scale, sy2 = v2.h - (cards[1].n - v2.n0) * v2.scale;
  assert.ok(sx2 > 100 && sx2 < v2.w - 100 && sy2 > 100 && sy2 < v2.h - 100, 'SEA CAT centred in view');

  // Other areas remain unchanged: ships > MED_NEAR_M apart still fit together with no edge markers.
  const istanbul = load('istanbul');
  const { canvas: c2 } = fakeCanvas(800, 560);
  const ov2 = createOverview(c2);
  const farIstanbul = [
    { seat: 1, name: 'A', e: 0, n: 0, heading: 0, sog: 5, cog: 0, state: 'human', mine: true },
    { seat: 2, name: 'B', e: MED_NEAR_M + 10 * NM, n: 0, heading: 0, sog: 5, cog: 0, state: 'human' }
  ];
  assert.ok(ov2.draw({ area: istanbul, cards: farIstanbul }));
  assert.equal(ov2.markerCount, 0, 'non-Mediterranean areas never draw edge markers');
});

test('overview on the Mediterranean: five distant ships bunched off one corner of a short overview get badges clear of each other, each picking her own', () => {
  globalThis.document ??= { documentElement: { dataset: {}, className: '' } };
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' });
  const NM = 1852;
  const medArea = { id: 'med', chart: { rev: 1, land: [], coast: [], contours: {}, contourLines: {} } };
  const { canvas } = fakeCanvas(420, 300);
  const ov = createOverview(canvas);
  // The instructor in seat 0 (js/net/seats.js), five trainees far off to the east-south-east.
  const cards = [{ seat: 0, name: 'INSTRUCTOR', e: 0, n: 0, heading: 90, sog: 12, cog: 90, state: 'human', mine: true }];
  for (let i = 1; i <= 5; i++) cards.push({ seat: i, name: `SHIP ${i}`, e: (120 + i * 3) * NM, n: (-40 - i * 4) * NM, heading: 120, sog: 14, cog: 120, state: 'human' });
  assert.ok(ov.draw({ area: medArea, cards }));
  assert.equal(ov.markerCount, 5);
  const ms = Array.from({ length: 5 }, (_, i) => ov.markerAt(i));
  for (let i = 0; i < ms.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = ms[i], b = ms[j];
      const overlap = a.bx < b.bx + b.bw && a.bx + a.bw > b.bx && a.by < b.by + b.bh && a.by + a.bh > b.by;
      assert.ok(!overlap, `badges ${a.seat} (${a.bx}, ${a.by}) and ${b.seat} (${b.bx}, ${b.by}) apart`);
    }
    assert.ok(ms[i].by >= 0 && ms[i].by + ms[i].bh <= 300 && ms[i].bx >= 0 && ms[i].bx + ms[i].bw <= 420, `badge ${ms[i].seat} on the canvas`);
    assert.equal(ov.pickMarker(ms[i].bx + ms[i].bw / 2, ms[i].by + ms[i].bh / 2), ms[i].seat);
  }
  // Seat 0 is a seat like any: off screen she is focused on, in view she is not.
  assert.equal(ov.focusIfOffscreen(0), false, 'the instructor is in view');
  assert.equal(ov.focusIfOffscreen(3), true, 'a distant ship is brought into view');
});

test('overview on the Mediterranean: none or one ship draws no edge marker', () => {
  globalThis.document ??= { documentElement: { dataset: {}, className: '' } };
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' });
  const medArea = { id: 'med', chart: { rev: 1, land: [], coast: [], contours: {}, contourLines: {} } };
  const ov = createOverview(fakeCanvas(800, 560).canvas);
  ov.draw({ area: medArea, cards: [] });
  assert.equal(ov.markerCount, 0);
  ov.draw({ area: medArea, cards: [{ seat: 0, name: 'INSTRUCTOR', e: 0, n: 0, heading: 0, sog: 0, cog: 0, state: 'human', mine: true }] });
  assert.equal(ov.markerCount, 0);
});
