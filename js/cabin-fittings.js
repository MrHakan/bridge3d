/* What a merchant ship's wheelhouse is fitted out with (js/wheelhouse3d.js, Full FX): the console's lettered panels
   and its rail, handsets and joystick, the flag locker, the settee, the chart table's curtain and the paper chart
   on it, signs, extinguisher, and the things a watch leaves about.

   The solid parts go into the cabin's one mesh. What has lettering is a quad on one painted sheet (SHEET), in two
   meshes: what the cabin's light falls on, and what shines by itself (lamps, the exit signs). So the whole of it
   costs two draw calls.

   The cabin's frame: metres from the conning position, +x port, +y up, +z ahead. */

import { KIND } from './cabin-light.js';

/** The sheet's size (its canvas is SHARP times that, for lettering read close up), and where each thing is on it: x, y, width, height. */
export const SHEET = Object.freeze({
  size: 1024,
  nav: [0, 0, 420, 210], alarm: [420, 0, 420, 210],
  vhf: [840, 0, 184, 210],
  keys: [0, 210, 300, 120], thruster: [300, 210, 210, 150], socket: [510, 210, 120, 60],
  exit: [840, 210, 184, 74], fire: [630, 210, 100, 100], lifejacket: [730, 210, 100, 100],
  signals: [0, 360, 200, 270], muster: [200, 360, 200, 270], colreg: [400, 360, 200, 270], plan: [600, 360, 424, 270],
  flags: [0, 630, 420, 300],
  chart: [420, 630, 604, 394],
  mat: [0, 930, 200, 94], glow: [200, 930, 32, 32]
});

export const SHARP = 2;
const INK = '#dfe6e8', DIM = '#9fb0b8', FACE = '#1c2429', KEY = '#39464e';

/** Paints the sheet on a 2D context. `chart` is the area's chart (js/areas), for the paper one on the table. */
export function paintSheet(c, chart = null) {
  c.scale(SHARP, SHARP);
  const at = (r, fn) => { c.save(); c.translate(r[0], r[1]); c.beginPath(); c.rect(0, 0, r[2], r[3]); c.clip(); fn(r[2], r[3]); c.restore(); };
  const box = (x, y, w, h, fill, line = null) => { c.fillStyle = fill; c.fillRect(x, y, w, h); if (line) { c.strokeStyle = line; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2); } };
  const say = (str, x, y, px, fill = INK, align = 'center', weight = '600') => { c.font = `${weight} ${px}px system-ui, Arial, sans-serif`; c.fillStyle = fill; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(str, x, y); };
  const disc = (x, y, r, fill) => { c.fillStyle = fill; c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill(); };

  // Lettered push buttons, a lamp over each.
  const panel = (title, rows) => (w, h) => {
    box(0, 0, w, h, FACE, '#46545c');
    say(title, w / 2, 17, 17, INK);
    rows.forEach((row, j) => row.forEach(([text, lamp], i) => {
      const kw = (w - 20) / row.length, kh = (h - 42) / rows.length, x = 10 + i * kw, y = 34 + j * kh;
      box(x + 3, y + 3, kw - 6, kh - 6, KEY, '#56656e');
      box(x + kw / 2 - 11, y + 8, 22, 6, lamp ?? '#20282d');
      const words = text.split(' ');
      words.forEach((t, k) => say(t, x + kw / 2, y + 25 + k * 13 + (words.length === 1 ? 6 : 0), 12, INK));
    }));
  };
  const G = '#2fae5c', A = '#c98a1f', R = '#b8382c';
  at(SHEET.nav, panel('NAVIGATION LIGHTS', [
    [['MAST FWD', G], ['MAST AFT', G], ['PORT', R], ['STBD', G], ['STERN', G]],
    [['ANCHOR FWD'], ['ANCHOR AFT'], ['NUC 1'], ['NUC 2'], ['TOWING']],
    [['DECK LTS'], ['SEARCH LT'], ['SUEZ'], ['DIM', A], ['LAMP TEST']]
  ]));
  at(SHEET.alarm, panel('BRIDGE ALARMS', [
    [['BNWAS', G], ['STEER PUMP 1', G], ['STEER PUMP 2'], ['AUTO PILOT', A], ['OFF COURSE']],
    [['GEN ALARM', R], ['FIRE', R], ['FW DOORS'], ['BILGE'], ['ENGINE CALL']],
    [['WIPER 1'], ['WIPER 2'], ['WASH'], ['WINDOW HEAT', G], ['CLEAR VIEW']]
  ]));
  at(SHEET.vhf, (w, h) => {
    box(0, 0, w, h, '#22292e', '#4d5a62');
    say('VHF DSC', 14, 20, 16, DIM, 'left');
    box(14, 36, w - 28, 70, '#c0672a');
    say('16', w / 2 - 20, 72, 54, '#2a1207', 'center', '700');
    say('25 W', w - 24, 56, 14, '#2a1207', 'right');
    say('DW 13', w - 24, 88, 14, '#2a1207', 'right');
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) box(14 + i * 40, 118 + j * 28, 34, 22, KEY, '#5b6a72');
    c.fillStyle = '#c22a20'; c.fillRect(14 + 3 * 40, 118 + 2 * 28, 34, 22);
  });
  at(SHEET.keys, (w, h) => {
    box(0, 0, w, h, '#2b343a', '#4a5860');
    for (let j = 0; j < 4; j++) for (let i = 0; i < 9; i++) box(10 + i * 23, 12 + j * 25, 19, 20, KEY, '#5b6a72');
    disc(w - 42, h / 2, 26, '#161b1f'); disc(w - 42, h / 2, 20, '#8d9aa2'); disc(w - 48, h / 2 - 7, 7, '#c9d2d6');
  });
  at(SHEET.thruster, (w, h) => {
    box(0, 0, w, h, FACE, '#46545c');
    say('BOW THRUSTER', w / 2, 17, 15);
    c.strokeStyle = DIM; c.lineWidth = 3; c.beginPath(); c.arc(w / 2, 104, 62, Math.PI * 1.08, Math.PI * 1.92); c.stroke();
    for (let k = -4; k <= 4; k++) { const a = -Math.PI / 2 + k * 0.32; c.beginPath(); c.moveTo(w / 2 + 54 * Math.cos(a), 104 + 54 * Math.sin(a)); c.lineTo(w / 2 + 68 * Math.cos(a), 104 + 68 * Math.sin(a)); c.stroke(); }
    say('P', 22, 74, 18, '#d86a5e'); say('S', w - 22, 74, 18, '#5cc07f');
    say('READY', w / 2, 134, 13, '#6cc48a');
  });
  at(SHEET.socket, (w, h) => { box(0, 0, w, h, '#e8eae6', '#b7bcb8'); for (const x of [30, 90]) { disc(x, h / 2, 20, '#d2d6d2'); disc(x - 7, h / 2, 3.5, '#41484c'); disc(x + 7, h / 2, 3.5, '#41484c'); } });
  // Signs (ISO 24409 / ISO 7010): a way out, an extinguisher, lifejackets.
  at(SHEET.exit, (w, h) => {
    box(0, 0, w, h, '#0c7a43');
    c.fillStyle = '#f2f7f3'; c.fillRect(120, 12, 44, 50); c.fillStyle = '#0c7a43'; c.fillRect(126, 18, 32, 44);
    c.strokeStyle = c.fillStyle = '#f2f7f3'; c.lineWidth = 7; c.lineCap = 'round';
    disc(92, 18, 7, '#f2f7f3');
    c.beginPath(); c.moveTo(88, 28); c.lineTo(82, 42); c.lineTo(94, 50); c.lineTo(88, 63); c.moveTo(82, 42); c.lineTo(68, 56); c.moveTo(88, 30); c.lineTo(104, 38); c.moveTo(86, 30); c.lineTo(72, 34); c.stroke();
    c.beginPath(); c.moveTo(52, 37); c.lineTo(16, 37); c.moveTo(28, 25); c.lineTo(16, 37); c.lineTo(28, 49); c.stroke();
  });
  at(SHEET.fire, (w, h) => { box(0, 0, w, h, '#b7241c'); c.fillStyle = '#f5f2ee'; c.fillRect(36, 30, 24, 54); c.fillRect(42, 20, 12, 12); c.strokeStyle = '#f5f2ee'; c.lineWidth = 5; c.beginPath(); c.moveTo(54, 24); c.lineTo(72, 32); c.lineTo(72, 50); c.stroke(); });
  at(SHEET.lifejacket, (w, h) => { box(0, 0, w, h, '#0c7a43'); c.fillStyle = '#f2f7f3'; c.fillRect(28, 22, 18, 58); c.fillRect(54, 22, 18, 58); c.fillRect(28, 60, 44, 9); disc(50, 16, 8, '#f2f7f3'); });

  // Notices, their small print as lines: no one reads them at three metres.
  const notice = (head, bar, body) => (w, h) => {
    box(0, 0, w, h, '#eceee8', '#8c9492');
    box(0, 0, w, 30, bar); say(head, w / 2, 16, 14, '#ffffff', 'center', '700');
    body(w, h);
  };
  const lines = (x, y, w, n, step = 9) => { c.fillStyle = '#7b8486'; for (let i = 0; i < n; i++) c.fillRect(x, y + i * step, w * (0.7 + 0.3 * Math.abs(Math.sin(i * 2.3 + x))), 3); };
  at(SHEET.signals, notice('LIFE-SAVING SIGNALS', '#1c4f86', (w) => {
    for (let j = 0; j < 5; j++) {
      const y = 42 + j * 45;
      box(10, y, 46, 38, ['#f2c230', '#d8532c', '#2d6fb0', '#e8e8e4', '#d8532c'][j], '#5c6668');
      disc(33, y + 15, 6, '#222'); c.fillStyle = '#222'; c.fillRect(30, y + 20, 6, 14);
      c.strokeStyle = '#222'; c.lineWidth = 3; c.beginPath(); c.moveTo(18, y + 12 + 14 * (j % 2)); c.lineTo(48, y + 26 - 14 * (j % 2)); c.stroke();
      lines(66, y + 4, w - 78, 4);
    }
  }));
  at(SHEET.muster, notice('MUSTER LIST', '#8a2a22', (w, h) => {
    for (let j = 0; j < 9; j++) { box(10, 40 + j * 24, w - 20, 21, j % 2 ? '#f6f7f2' : '#dfe3dd'); lines(16, 48 + j * 24, 40, 1); lines(72, 48 + j * 24, w - 90, 1); }
    c.strokeStyle = '#8c9492'; c.lineWidth = 2; c.beginPath(); c.moveTo(64, 40); c.lineTo(64, h - 14); c.stroke();
  }));
  at(SHEET.colreg, notice('LIGHTS & SHAPES', '#233038', (w) => {
    const marks = [['#fff', '#d8382c'], ['#d8382c', '#d8382c'], ['#d8382c', '#fff'], ['#2fae5c', '#fff'], ['#d8382c', '#d8382c', '#d8382c']];
    marks.forEach((m, j) => { const y = 40 + j * 45; box(10, y, 38, 40, '#141b22'); m.forEach((k, i) => disc(29, y + 9 + i * 11, 4, k)); c.fillStyle = '#222'; if (j % 2) disc(66, y + 20, 8, '#222'); else c.fillRect(58, y + 12, 16, 16); lines(86, y + 6, w - 98, 4); });
  }));
  at(SHEET.plan, notice('FIRE CONTROL AND SAFETY PLAN', '#b7241c', (w) => {
    for (let j = 0; j < 4; j++) {
      const y = 44 + j * 55, n = w - 40;
      c.strokeStyle = '#39454a'; c.lineWidth = 2; c.beginPath(); c.moveTo(20, y); c.lineTo(20 + n * 0.88, y); c.lineTo(20 + n, y + 20); c.lineTo(20 + n * 0.88, y + 40); c.lineTo(20, y + 40); c.closePath(); c.stroke();
      for (let i = 1; i < 11 - j; i++) { c.beginPath(); c.moveTo(20 + i * 32, y); c.lineTo(20 + i * 32, y + 40); c.stroke(); }
      for (let i = 0; i < 12; i++) box(28 + ((i * 53 + j * 31) % 330), y + 8 + ((i * 17) % 22), 8, 8, ['#c8372c', '#2e8a4d', '#2d6fb0', '#e0a92a'][i % 4]);
    }
  }));

  // The flag locker's pigeonholes: the code flags rolled in them, each under its letter.
  at(SHEET.flags, (w, h) => {
    box(0, 0, w, h, '#7a5636');
    const C = [['#fff', '#1f5fa8'], ['#c8372c'], ['#1f5fa8', '#fff', '#c8372c'], ['#e6c22e', '#1f5fa8'], ['#1f5fa8', '#c8372c'], ['#fff', '#c8372c'], ['#e6c22e', '#1f5fa8'], ['#fff', '#c8372c'], ['#e6c22e', '#111'], ['#1f5fa8', '#fff'], ['#e6c22e', '#1f5fa8'], ['#e6c22e', '#111'], ['#1f5fa8', '#fff']];
    for (let k = 0; k < 28; k++) {
      const kw = w / 7, kh = h / 4, x = (k % 7) * kw, y = Math.floor(k / 7) * kh, m = C[(k * 5) % C.length];
      box(x + 5, y + 5, kw - 10, kh - 10, '#2b1f14');
      m.forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.ellipse(x + kw / 2 + (i - (m.length - 1) / 2) * 12, y + kh / 2 + 6, 13, 19, 0.3, 0, 2 * Math.PI); c.fill(); });
      box(x + kw / 2 - 9, y + 7, 18, 14, '#e8e4d6'); say(k < 26 ? String.fromCharCode(65 + k) : String(k - 25), x + kw / 2, y + 14.5, 12, '#222', 'center', '700');
    }
  });

  // The paper chart: her own waters, off the chart she sails by, with a course laid off on it.
  at(SHEET.chart, (w, h) => {
    box(0, 0, w, h, '#eef1ea');
    box(12, 12, w - 24, h - 24, '#dcebf0', '#5a6a70');
    const land = Array.isArray(chart?.land) ? chart.land : [], b = chart?.bounds;
    c.save(); c.beginPath(); c.rect(14, 14, w - 28, h - 28); c.clip();
    if (b && land.length) {
      // North to the left on the table, as a long strait lies on the sheet.
      const tall = b.n1 - b.n0 > b.e1 - b.e0, k = tall ? Math.max(w / (b.n1 - b.n0), h / (b.e1 - b.e0)) : Math.max(w / (b.e1 - b.e0), h / (b.n1 - b.n0));
      const me = (b.e0 + b.e1) / 2, mn = (b.n0 + b.n1) / 2;
      const put = tall ? (e, n) => [w / 2 + (mn - n) * k, h / 2 - (e - me) * k] : (e, n) => [w / 2 + (e - me) * k, h / 2 - (n - mn) * k];
      c.fillStyle = '#efe0b0'; c.strokeStyle = '#7a7352'; c.lineWidth = 1.5;
      c.beginPath();
      for (const ring of land) { for (let i = 0; i + 1 < ring.length; i += 2) { const [x, y] = put(ring[i], ring[i + 1]); if (i) c.lineTo(x, y); else c.moveTo(x, y); } c.closePath(); }
      c.fill('evenodd'); c.stroke();
      c.font = '9px system-ui, Arial, sans-serif'; c.fillStyle = '#5c6d78'; c.textAlign = 'center';
      (chart.soundings ?? []).forEach((s, i) => { if (i % 23) return; const [x, y] = put(s.e ?? s[0], s.n ?? s[1]), d = s.depth ?? s.d ?? s[2]; if (Number.isFinite(d) && Number.isFinite(x)) c.fillText(String(Math.round(Math.abs(d))), x, y); });
      const track = (chart.axis ?? []).map((p) => put(p.e ?? p[0], p.n ?? p[1])).filter((p) => p.every(Number.isFinite));
      if (track.length > 1) { c.strokeStyle = '#3a4248'; c.lineWidth = 2; c.beginPath(); track.forEach(([x, y], i) => (i % 9 && i < track.length - 1 ? null : i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
    } else {
      c.strokeStyle = '#9db4bd'; c.lineWidth = 1; for (let i = 1; i < 8; i++) { c.beginPath(); c.moveTo(i * w / 8, 0); c.lineTo(i * w / 8, h); c.moveTo(0, i * h / 6); c.lineTo(w, i * h / 6); c.stroke(); }
      c.strokeStyle = '#3a4248'; c.lineWidth = 2; c.beginPath(); c.moveTo(40, h - 60); c.lineTo(w * 0.45, h * 0.52); c.lineTo(w - 50, 70); c.stroke();
    }
    // The compass rose.
    c.strokeStyle = '#a03a86'; c.lineWidth = 1.5; const x = w * 0.80, y = h * 0.72;
    for (const r of [44, 36]) { c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.stroke(); }
    for (let i = 0; i < 36; i++) { const a = i * Math.PI / 18; c.beginPath(); c.moveTo(x + 36 * Math.cos(a), y + 36 * Math.sin(a)); c.lineTo(x + (i % 9 ? 41 : 52) * Math.cos(a), y + (i % 9 ? 41 : 52) * Math.sin(a)); c.stroke(); }
    c.restore();
  });
  at(SHEET.mat, (w, h) => { box(0, 0, w, h, '#20282d'); c.fillStyle = '#2d373d'; for (let x = 4; x < w; x += 10) c.fillRect(x, 0, 5, h); box(0, 0, w, 6, '#b99a3a'); box(0, h - 6, w, 6, '#b99a3a'); });
  at(SHEET.glow, (w, h) => box(0, 0, w, h, '#ffffff'));
}

const PLASTIC = new Set(['nav', 'alarm', 'vhf', 'keys', 'thruster', 'socket', 'exit'].map((k) => SHEET[k]));

/** Quads on the sheet, gathered into one geometry. */
function quads(THREE) {
  const pos = [], nor = [], uv = [], col = [], kind = [], idx = [], tint = new THREE.Color();
  return {
    /** Middle `at`, `right` and `up` its directions (unit), `w` × `h` m, showing `r` of the sheet, tinted. */
    add(at, right, up, w, h, r, colour = 0xffffff) {
      const n = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]], base = pos.length / 3, S = SHEET.size;
      tint.set(colour);
      for (const [a, b] of [[-1, 1], [-1, -1], [1, 1], [1, -1]]) {
        pos.push(...[0, 1, 2].map((k) => at[k] + right[k] * a * w / 2 + up[k] * b * h / 2));
        nor.push(...n);
        uv.push((r[0] + (a > 0 ? r[2] - 0.5 : 0.5)) / S, 1 - (r[1] + (b > 0 ? 0.5 : r[3] - 0.5)) / S);
        col.push(tint.r, tint.g, tint.b);
        kind.push(PLASTIC.has(r) ? KIND.plastic : r === SHEET.mat ? KIND.rubber : KIND.paper);
      }
      idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
      g.setIndex(idx);
      return g;
    }
  };
}

const STEEL = 0xb0b9b8, CASE = 0x424f56, PANEL = 0x222c32, GASKET = 0x141b20, NAVY = 0x23344f, TEAK = 0x8a5f3a, WHITE = 0xe9ebe6, RED = 0xb7241c;
// Up the console's tilted faces (js/wheelhouse3d.js consoleDesk), and out of them.
const TILT = -0.77, UP = [0, Math.cos(TILT), -Math.sin(TILT)], OUT = [0, -Math.sin(TILT), -Math.cos(TILT)];
const STBD = [-1, 0, 0], PORT = [1, 0, 0], RISE = [0, 1, 0], AHEAD = [0, 0, 1], AFT = [0, 0, -1];

/**
 * Fits out a merchant wheelhouse `w` m to each side and `aft` m deep, its solid parts into the part builder `b`.
 * `desk` is the height of the console's faces (m). Returns the lettered things' geometries, { lit, lamps }.
 */
export function fitOut(b, { w, aft, desk }) {
  const { THREE } = b, q = quads(THREE), g = quads(THREE);
  const S = SHEET, floor = -1.65, z0 = 1.54;
  /** On the console's tilted face: `up` along it from its middle, `out` of it. */
  const onDesk = (x, up, out) => [x, desk + up * UP[1] + out * OUT[1], z0 + up * UP[2] + out * OUT[2]];
  const tube = (r, len, at, axis, colour) => b.cyl(r * 2, len, r * 2, at, colour, { rot: axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0], seg: 6 });

  // The side consoles: navigation lights to port, alarms and window gear to starboard.
  q.add(onDesk(2, -0.035, 0.02), STBD, UP, 0.7, 0.35, S.nav);
  q.add(onDesk(-2, -0.035, 0.02), STBD, UP, 0.7, 0.35, S.alarm);
  // Keys and a trackball under each display, on the edge of the desk.
  for (const s of [1, -1]) {
    b.box(0.46, 0.022, 0.13, [s * 0.94, desk - 0.168, 1.185], PANEL);
    q.add([s * 0.94, desk - 0.156, 1.185], STBD, AHEAD, 0.34, 0.12, S.keys);
  }
  // A rail along the console to hold on by in a seaway.
  const reach = w - 0.42;
  tube(0.017, reach * 2, [0, desk - 0.215, 1.085], 'x', STEEL);
  for (let x = -Math.floor(reach); x <= reach; x += 1) b.box(0.022, 0.022, 0.13, [x, desk - 0.22, 1.15], CASE);
  // The console's doors: seams, louvres and turn locks.
  for (let x = -w + 0.6; x < w - 0.3; x += 0.86) {
    b.box(0.012, 0.74, 0.006, [x, -1.29, 1.207], GASKET);
    b.cyl(0.03, 0.014, 0.03, [x + 0.08, -1.0, 1.205], STEEL, { rot: [Math.PI / 2, 0, 0], seg: 6 });
    for (let i = 0; i < 4; i++) b.box(0.42, 0.012, 0.008, [x + 0.43, -1.52 - i * 0.032, 1.206], GASKET);
  }
  b.box(w * 2 - 0.5, 0.09, 0.02, [0, -1.67, 1.21], GASKET);

  // Farther out on the desk, where the bridge is broad enough: the VHF with its handset, the bow thruster's joystick.
  if (w > 3.1) {
    for (const [s, r] of [[1, S.vhf], [-1, S.thruster]]) {
      const x = s * Math.min(2.85, w - 0.42);
      b.box(0.44, 0.31, 0.16, onDesk(x, -0.05, -0.05), CASE, { rot: [TILT, Math.PI, 0] });
      q.add(onDesk(x + (s > 0 ? 0.075 : 0), -0.05, 0.034), STBD, UP, s > 0 ? 0.23 : 0.38, s > 0 ? 0.262 : 0.271, r);
      if (s > 0) {
        // The handset in its cradle, and its cord.
        const at = onDesk(x - 0.135, -0.03, 0.055);
        b.box(0.05, 0.2, 0.035, at, GASKET, { rot: [TILT, Math.PI, 0] });
        for (const e of [0.085, -0.085]) b.box(0.062, 0.05, 0.05, onDesk(x - 0.135, -0.03 + e, 0.066), GASKET, { rot: [TILT, Math.PI, 0] });
        for (let i = 0; i < 9; i++) b.sphere(0.017, 0.017, 0.017, onDesk(x - 0.135 + 0.018 * Math.sin(i * 1.9), -0.145 - i * 0.013, 0.05), GASKET);
      } else {
        b.cyl(0.075, 0.05, 0.075, onDesk(x, -0.085, 0.05), GASKET, { rot: [TILT + Math.PI / 2, 0, 0] });
        b.cyl(0.02, 0.11, 0.02, onDesk(x, -0.085, 0.11), STEEL, { rot: [TILT + Math.PI / 2, 0, 0], seg: 6 });
        b.sphere(0.045, 0.045, 0.045, onDesk(x, -0.085, 0.17), GASKET);
      }
    }
  }
  // Left about: a mug, and the binoculars in their box by the forward pane.
  const mug = [1.52, desk - 0.13, 1.2];
  b.taper(0.041, 0.037, 0.095, mug, WHITE);
  b.cyl(0.07, 0.004, 0.07, [mug[0], mug[1] + 0.0475, mug[2]], 0x2c1a10);
  b.box(0.012, 0.055, 0.03, [mug[0] - 0.052, mug[1], mug[2]], WHITE);
  if (w > 3.6) {
    const x = -(w - 0.5), y = desk + 0.13, z = 1.72;
    for (const [dx, dz, bw, bd] of [[0, -0.09, 0.26, 0.012], [0, 0.09, 0.26, 0.012], [-0.125, 0, 0.012, 0.18], [0.125, 0, 0.012, 0.18]]) b.box(bw, 0.15, bd, [x + dx, y, z + dz], TEAK);
    for (const dx of [-0.045, 0.045]) { b.cyl(0.062, 0.17, 0.062, [x + dx, y + 0.045, z], GASKET); b.cyl(0.044, 0.05, 0.044, [x + dx, y + 0.15, z], PANEL); }
  }

  // The deckhead: strip lights let into it, a rail to walk by, the detector and the speaker.
  for (const s of [-1, 1]) {
    b.box(0.2, 0.016, 1.54, [s * w * 0.42, 0.974, -aft * 0.42], 0x87918f);
    b.box(0.15, 0.02, 1.48, [s * w * 0.42, 0.971, -aft * 0.42], 0xf6f7f2);
  }
  tube(0.016, w * 1.5, [0, 0.79, 0.62], 'x', STEEL);
  for (const x of [-w * 0.7, -w * 0.25, w * 0.25, w * 0.7]) tube(0.011, 0.19, [x, 0.885, 0.62], 'y', STEEL);
  b.cyl(0.11, 0.035, 0.11, [0.35, 0.965, -1.5], WHITE);
  b.cyl(0.05, 0.03, 0.05, [0.35, 0.935, -1.5], WHITE);
  b.cyl(0.24, 0.014, 0.24, [-0.6, 0.974, -1.9], 0xb9c0bd);
  // Ribbed rubber to stand on behind the console.
  b.box(2.4, 0.012, 0.86, [0, -1.644, 0.52], PANEL);
  q.add([0, -1.6365, 0.52], STBD, AHEAD, 2.4, 0.86, S.mat);

  // The after bulkhead: the flag locker to starboard of the middle, notices either side of it, an extinguisher.
  const back = -aft + 0.07;
  const fx = -w * 0.30;
  b.box(1.06, 0.76, 0.24, [fx, -1.27, back + 0.12], TEAK);
  q.add([fx, -1.27, back + 0.243], PORT, RISE, 1.0, 0.71, S.flags);
  b.box(1.1, 0.03, 0.28, [fx, -0.877, back + 0.13], TEAK);
  // Between the panes and the table there is room for the notices above the after windows and beside the doors.
  q.add([w * 0.30, -1.23, back + 0.004], PORT, RISE, 0.55, 0.35, S.plan);
  q.add([0.12, -1.23, back + 0.004], PORT, RISE, 0.27, 0.36, S.muster);
  const ex = fx - 0.82;
  if (ex > -w + 0.25) {
    b.cyl(0.15, 0.44, 0.15, [ex, -1.3, back + 0.1], RED);
    b.cyl(0.05, 0.07, 0.05, [ex, -1.05, back + 0.1], GASKET);
    b.box(0.13, 0.025, 0.025, [ex + 0.03, -1.02, back + 0.1], GASKET);
    b.box(0.03, 0.3, 0.03, [ex - 0.09, -1.18, back + 0.12], GASKET);
  }
  // Ship's side: signs over the doors, sockets, the signals by them.
  for (const s of [1, -1]) {
    const x = s * (w - 0.1), inward = s > 0 ? AHEAD : AFT;
    g.add([s * (w - 0.182), 0.79, -1.39], inward, RISE, 0.34, 0.137, S.exit, 0xffffff);
    q.add([x + s * 0.03, -1.28, -2.52], inward, RISE, 0.2, 0.27, s > 0 ? S.signals : S.colreg);
    q.add([x + s * 0.03, -1.38, -0.42], inward, RISE, 0.12, 0.06, S.socket);
    q.add([x + s * 0.03, -1.0, -2.2], inward, RISE, 0.1, 0.1, s > 0 ? S.lifejacket : S.fire);
  }
  // A settee along the starboard side, abaft the door.
  if (aft > 3.3) {
    const x = -(w - 0.38), z = -aft + 0.86, len = 1.16;
    b.box(0.6, 0.3, len, [x, -1.5, z], TEAK);
    for (const dz of [-0.29, 0.29]) b.box(0.6, 0.13, len / 2 - 0.02, [x, -1.29, z + dz], NAVY);
    b.box(0.13, 0.4, len, [x - 0.24, -1.06, z], NAVY);
  }
  // Round the chart table to port: the curtain that keeps its lamp off the lookout, drawn back on its rail.
  const cx = w - 2.12, cz = -aft + 1.24;
  tube(0.012, 1.98, [w - 1.1, 0.88, cz], 'x', STEEL);
  tube(0.012, 1.2, [cx, 0.88, -aft + 0.66], 'z', STEEL);
  for (let i = 0; i < 9; i++) b.cyl(0.075, 2.36, 0.085, [cx + (i % 2 ? 0.016 : -0.016), -0.31, -aft + 0.16 + i * 0.042], i % 2 ? 0x2c4a3d : 0x355848, { seg: 6 });
  for (let i = 0; i < 7; i++) b.cyl(0.085, 2.36, 0.075, [w - 0.2 - i * 0.042, -0.31, cz + (i % 2 ? 0.016 : -0.016)], i % 2 ? 0x2c4a3d : 0x355848, { seg: 6 });
  // On the table: the chart of these waters, a parallel rule, dividers, a pencil.
  const top = floor + 0.935, tx = w - 1.15, tz = 0.55 - aft;
  q.add([tx + 0.14, top, tz], PORT, AFT, 1.02, 0.66, S.chart);
  b.box(0.42, 0.008, 0.045, [tx + 0.16, top + 0.006, tz + 0.05], 0xc9b88a, { rot: [0, 0.5, 0] });
  b.box(0.42, 0.008, 0.045, [tx + 0.19, top + 0.006, tz - 0.02], 0xc9b88a, { rot: [0, 0.5, 0] });
  for (const a of [0.12, -0.12]) b.box(0.007, 0.007, 0.17, [tx + 0.44 + a * 0.35, top + 0.008, tz + 0.14], STEEL, { rot: [0, a, 0] });
  b.box(0.006, 0.006, 0.17, [tx - 0.06, top + 0.007, tz + 0.2], 0xd9a531, { rot: [0, 1.1, 0] });

  // What shines by itself: the panels' lamps, the radio's face.
  const lamp = (x, up, colour, dw = 0.034) => g.add(onDesk(x, up, 0.0225), STBD, UP, dw, 0.009, S.glow, colour);
  const GREEN = 0x3fd07a, AMBER = 0xe09a2c, REDL = 0xe0463a, key = (i) => 0.2667 - i * 0.1333;
  [GREEN, GREEN, REDL, GREEN, GREEN].forEach((col, i) => lamp(2 + key(i), 0.0655, col));
  lamp(2 + key(3), -0.122, AMBER);
  [GREEN, GREEN, null, AMBER, null].forEach((col, i) => col && lamp(-2 + key(i), 0.0655, col));
  lamp(-2 + key(3), -0.122, GREEN);
  return { lit: q.geometry(), lamps: g.geometry() };
}
