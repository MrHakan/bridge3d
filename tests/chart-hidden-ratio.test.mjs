import test from 'node:test';
import assert from 'node:assert/strict';
import { createChartRenderer } from '../js/chart/render.js';

/** A canvas that takes any drawing, in a window with the pixel ratio given. */
function fakeCanvas(view, clientWidth = 0, clientHeight = 0) {
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'measureText' ? () => ({ width: 10 }) : () => {}, set: (o, k, v) => { o[k] = v; return true; } });
  return { width: 300, height: 150, clientWidth, clientHeight, ownerDocument: { defaultView: view, createElement: () => fakeCanvas(view) }, getContext: () => ctx };
}

test('a hidden chart keeps its size but goes by the screen\'s pixel ratio when that changes', () => {
  const view = { devicePixelRatio: 1 }, canvas = fakeCanvas(view);
  globalThis.document ??= canvas.ownerDocument;
  const r = createChartRenderer(canvas), draw = () => r.drawRhythm({ text: 'Fl', cycle: 2, steps: [{ on: true, d: 1 }, { on: false, d: 1 }] });
  draw();
  const [w, h] = [canvas.width, canvas.height];
  assert.ok(w > 300 && h > 150, `${w}x${h}`);
  view.devicePixelRatio = 2; draw();
  assert.deepEqual([canvas.width, canvas.height], [2 * w, 2 * h], 'zoomed in, or on a finer display: the whole canvas is drawn');
  view.devicePixelRatio = 1; draw();
  assert.deepEqual([canvas.width, canvas.height], [w, h]);
});
