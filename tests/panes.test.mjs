import test from 'node:test';
import assert from 'node:assert/strict';
import { paneGrid, windowGrid, SPLIT_DEFAULT, PAIR } from '../js/panes.js';
import { orderScreens, screenPlan, windowSteps, pageSteps, SCREEN_LAYOUTS } from '../js/screens.js';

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
  assert.equal(g.rows, 'minmax(min(560px, 64vh), 1fr) max-content');
  assert.equal(paneGrid('window', none, SPLIT_DEFAULT, true).rows, 'minmax(min(420px, 40vh), 1fr) max-content');
  // Wide, it shares the height as before.
  assert.equal(paneGrid('radar', none, SPLIT_DEFAULT, false).rows, 'minmax(0, 1fr) auto');
});

test('the two-screen window puts the ECDIS and the radar side by side at the chart share', () => {
  const g = windowGrid(['ecdis', 'radar'], { col: 0.6 });
  assert.equal(g.areas, '"ecdis radar"');
  assert.equal(g.cols, 'minmax(0, 0.6000fr) minmax(0, 0.4000fr)');
  assert.equal(g.rows, 'minmax(0, 1fr)');
  // Once one of them is docked, the other fills the window.
  assert.deepEqual(windowGrid(['radar'], { col: 0.6 }), { areas: '"radar"', rows: 'minmax(0, 1fr)', cols: 'minmax(0, 1fr)' });
});

const scr = (left, top = 0, w = 1920, h = 1080) => ({ left, top, width: w, height: h, availLeft: left, availTop: top + 25, availWidth: w, availHeight: h - 25 });

test('screens: the page\'s screen is screen 1, the others follow left to right', () => {
  const a = scr(-1920), b = scr(0), c = scr(1920), d = scr(1920, -1080);
  // The page on the middle screen: it is 1, then the left one, then those on the right (top first).
  assert.deepEqual(orderScreens([c, a, b, d], b), [b, a, d, c]);
  // A current screen given as a copy is still found.
  assert.deepEqual(orderScreens([a, b], { ...a }), [a, b]);
  assert.deepEqual(orderScreens([c, a], null), [a, c]);
});

test('screens: each layout\'s windows go on screens 2 and 3, in their usable area', () => {
  assert.deepEqual(SCREEN_LAYOUTS[1], []);
  const ordered = [scr(0), scr(1920), scr(3840)];
  const two = screenPlan(2, ordered);
  assert.equal(two.length, 1);
  assert.equal(two[0].key, PAIR);
  assert.deepEqual(two[0].names, ['ecdis', 'radar']);
  assert.deepEqual(two[0].at, { left: 1920, top: 25, width: 1920, height: 1055 });
  const three = screenPlan(3, ordered);
  assert.deepEqual(three.map((p) => [p.key, p.screen, p.at.left]), [['ecdis', 2, 1920], ['radar', 3, 3840]]);
  // Without the API (or a screen too few) a window has no place, and its steps say how to finish.
  const loose = screenPlan(3, [scr(0), scr(1920)]);
  assert.equal(loose[1].at, null);
  assert.match(windowSteps(screenPlan(3)[0], 'none'), /^Drag this window to screen 2, then press Go full screen \(or F11/);
  assert.match(windowSteps(three[1], ''), /^On screen 3: press Go full screen/);
  assert.match(pageSteps(3, screenPlan(3), 'none'), /Drag the ECDIS window to screen 2 and the radar window to screen 3, then press Go full screen or F11 in each/);
  assert.match(pageSteps(2, screenPlan(2), 'refused'), /Window placement was not allowed, so drag the radar and ECDIS window to screen 2/);
  assert.match(pageSteps(3, loose, '', 2), /the browser found 2: the ECDIS is on screen 2; place the radar window/);
  assert.match(pageSteps(3, three, ''), /the ECDIS is on screen 2 and the radar is on screen 3/);
});
