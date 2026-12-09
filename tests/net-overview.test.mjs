// The instructor's overview (js/net/overview.js): the ships' names written clear of one another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createOverview } from '../js/net/overview.js';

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
