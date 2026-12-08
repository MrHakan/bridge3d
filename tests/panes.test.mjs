import test from 'node:test';
import assert from 'node:assert/strict';
import { paneGrid, SPLIT_DEFAULT } from '../js/panes.js';

const none = new Set();

test('the bridge layout puts the window over the chart and radar, conning below', () => {
  const g = paneGrid('bridge', none, SPLIT_DEFAULT, false);
  assert.equal(g.areas, '"window window" "ecdis radar" "conning conning"');
  assert.equal(g.rows.split(' minmax').length, 2);
  assert.match(g.rows, / auto$/);
  assert.match(g.cols, /^minmax\(0, 0\.5556fr\) minmax\(0, 0\.4444fr\)$/);
  assert.equal(g.note, false);
});

test('a panel in its own window leaves its place to the others', () => {
  assert.equal(paneGrid('bridge', new Set(['radar']), SPLIT_DEFAULT, false).areas, '"window" "ecdis" "conning"');
  assert.equal(paneGrid('bridge', new Set(['ecdis', 'radar']), SPLIT_DEFAULT, false).areas, '"window" "conning"');
  const g = paneGrid('bridge', new Set(['ecdis', 'radar', 'conning']), SPLIT_DEFAULT, false);
  assert.equal(g.areas, '"window"');
  assert.equal(g.rows, 'minmax(0, 1.0000fr)');
});

test('a station layout whose panel is away shows a note in its place', () => {
  const g = paneGrid('radar', new Set(['radar']), SPLIT_DEFAULT, false);
  assert.equal(g.areas, '"note" "conning"');
  assert.equal(g.note, true);
  assert.equal(paneGrid('ecdis', new Set(['conning']), SPLIT_DEFAULT, false).areas, '"ecdis"');
});

test('the split sets the shares; a narrow page stacks the panes', () => {
  const g = paneGrid('bridge', none, { col: 0.3, row: 0.6 }, false);
  assert.match(g.cols, /0\.3000fr.*0\.7000fr/);
  assert.match(g.rows, /^minmax\(0, 0\.6000fr\) minmax\(0, 0\.4000fr\) auto$/);
  const n = paneGrid('bridge', new Set(['ecdis']), SPLIT_DEFAULT, true);
  assert.equal(n.areas, '"window" "conning" "radar"', 'the conning right under the window');
  assert.equal(n.rows, '260px max-content 420px', 'the conning at its full height');
  const c = paneGrid('bridge', new Set(['conning']), SPLIT_DEFAULT, true);
  assert.equal(c.areas, '"window" "ecdis" "radar"');
  assert.equal(c.rows, '260px 420px 420px');
});

test('on a narrow page a single station keeps a usable height over the conning', () => {
  const g = paneGrid('ecdis', none, SPLIT_DEFAULT, true);
  assert.equal(g.areas, '"ecdis" "conning"');
  assert.equal(g.rows, 'minmax(min(420px, 40vh), 1fr) max-content');
  // Wide, it shares the height as before.
  assert.equal(paneGrid('radar', none, SPLIT_DEFAULT, false).rows, 'minmax(0, 1fr) auto');
});
