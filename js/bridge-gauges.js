/* The wheelhouse's own instruments in the 3D window, beside the console's two displays
   (js/console-displays.js):

   · overhead, hung from the deckhead ahead of the conning position: the rate-of-turn
     indicator, the rudder angle indicator (the helm order marked), the echo sounder and the
     wind (a ship in its middle, the wind's arrow round her); on a wing to port the fog signal
     controller with the sound reception system, and the speed log over the engine's order and
     output; on a wing to starboard the inclinometer and the draught gauge;
   · on the console, between the ECDIS and the radar: the gyro repeater and the engine
     telegraph, the order she has rung (or the one she is pulling it to) and what the
     engine gives.

   What they show is what SOLAS V/19 has a ship carry (rudder, propulsion, rate of turn, speed and
   distance, echo sounder, heading, sound reception) and the inclinometer of MSC.363(92): the
   angle, the largest to either side and the roll period.

   Two canvases, each part painted at most every 0.225 s (0.45 s in Lite), from the same feed as
   the displays. Pure helpers (apparent wind, the dials' scales, the roll's peaks) are exported for
   the checks. */

import { TELEGRAPH, RUDDER_MAX } from './colreg/sim-core.js';
import { PALETTE } from './console-displays.js';
import { PROGRAMMES, PROGRAMME_ORDER } from './fog.js';

/** Where the centre unit's two faces are, in the console's frame (as js/console-displays.js DISPLAY; -x to port). */
export const CENTRE_FACES = Object.freeze({
  gyro: Object.freeze({ x0: -0.34, x1: -0.04, y0: -0.29, y1: 0.01 }),
  telegraph: Object.freeze({ x0: 0.04, x1: 0.34, y0: -0.29, y1: 0.01 })
});
/** The overhead unit's face (m): four 0.34 m repeaters side by side, and two on a wing either side, toed in to her (rad). */
export const OVERHEAD = Object.freeze({ w: 1.36, h: 0.34, wing: 0.68, gap: 0.035, toe: 0.49 });

const RAD = Math.PI / 180;
const norm360 = (v) => ((v % 360) + 360) % 360;
const pad3 = (v) => String(Math.round(norm360(v)) % 360).padStart(3, '0');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/**
 * The wind she feels: the true wind (`windFrom` °T, `windKn`) less her own motion over the ground (`cog`,
 * `sog` kn), as the angle off her bow it comes from (`rel`, 0–360, clockwise) and its speed (kn).
 */
export function apparentWind({ windFrom = 0, windKn = 0, cog = 0, sog = 0, hdg = 0 } = {}) {
  return windOverDeck(windFrom, windKn, sog * Math.sin(cog * RAD), sog * Math.cos(cog * RAD), hdg, {});
}

/** Ground velocity in knots. The winch watch reuses its reading on each simulation step. */
export function windOverDeck(windFrom, windKn, east, north, hdg, out) {
  // The air's velocity over the ground (towards), less hers: the air's velocity past her.
  const ax = -windKn * Math.sin(windFrom * RAD) - east;
  const ay = -windKn * Math.cos(windFrom * RAD) - north;
  const kn = Math.hypot(ax, ay);
  out.rel = kn < 0.05 ? 0 : norm360(Math.atan2(-ax, -ay) / RAD - hdg);
  out.kn = kn < 0.05 ? 0 : kn;
  return out;
}

/** The ROT indicator's full scale (°/min) for a ship `L` metres long: 30 for the big ones, 60, 120 for small craft. */
export function rotScale(L) {
  return !(L > 0) || L >= 150 ? 30 : L >= 50 ? 60 : 120;
}

/** The inclinometer's full scale (°) for the largest roll it has to show. */
export const rollScale = (peak) => (peak <= 9 ? 10 : peak <= 18 ? 20 : 40);

/** The inclinometer's marks stay this long (s of the run's time) at the largest roll to either side. */
const PEAK_S = 60;

/** The largest roll (°) to port and to starboard over the last PEAK_S of the run; afresh when it starts again or is rewound. */
export function createRollPeaks() {
  const side = () => ({ v: 0, at: -Infinity });
  let port = side(), stbd = side(), last = -Infinity;
  const hold = (m, v, run) => { if (v >= m.v || run - m.at > PEAK_S) { m.v = v; m.at = run; } };
  return {
    get port() { return port.v; },
    get stbd() { return stbd.v; },
    add(run, roll) {
      if (run < last) { port = side(); stbd = side(); }
      last = run;
      hold(port, Math.max(0, -roll), run);
      hold(stbd, Math.max(0, roll), run);
    }
  };
}

/** Echo sounder trace: one sounding every SOUND_S of the run's time, SOUNDINGS of them. */
const SOUND_S = 2, SOUNDINGS = 64;

/**
 * The trace's soundings, by the run's time: none while the run is paused; under time warp every one that fell
 * due since the last call, at the depth now; afresh when the run starts again or is rewound.
 * `at(k)` is the k-th kept, oldest first (NaN: none yet, or no bottom).
 */
export function createSoundings() {
  const depths = new Float32Array(SOUNDINGS).fill(NaN);
  let head = 0, last = NaN;
  return {
    size: SOUNDINGS,
    at: (k) => depths[(head + k) % SOUNDINGS],
    add(run, depth) {
      if (run < last) { depths.fill(NaN); head = 0; last = NaN; }
      const due = Number.isNaN(last) ? 1 : Math.floor((run - last) / SOUND_S);
      if (due < 1) return;
      for (let i = Math.min(due, SOUNDINGS); i > 0; i--) { depths[head] = depth ?? NaN; head = (head + 1) % SOUNDINGS; }
      last = Number.isNaN(last) ? run : last + due * SOUND_S;
    }
  };
}

/**
 * @param {object} THREE
 * @param {boolean} lite half the textures and half the repaint rate
 * @param {{rod?: number}} o rod: how long the overhead unit's hangers are (m, before its scale)
 */
export function bridgeGauges(THREE, lite, { rod = 0.6 } = {}) {
  const base = lite ? 0.5 : 1;
  function surface(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * base);
    canvas.height = Math.round(h * base);
    const c = canvas.getContext('2d');
    c.setTransform(base, 0, 0, base, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return { canvas, c, map, material: new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false }) };
  }
  // Overhead, 256 px each: ROT, RUDDER, DEPTH, WIND; under them on the canvas the wings' FOG SIGNAL and SPEED
  // (port), ROLL and DRAUGHT (starboard). Centre: GYRO and TELEGRAPH.
  const top = surface(1024, 512), mid = surface(512, 256);
  const casing = new THREE.MeshBasicMaterial({ color: 0x424f56, toneMapped: false, fog: false });
  const CASE = new THREE.Color(0x424f56), NIGHT = new THREE.Color(0x242838), DAY = new THREE.Color(0xf7fcff), tint = new THREE.Color();
  const geometries = [];
  const geo = (g) => { geometries.push(g); return g; };

  // The overhead unit: a case hung on two rods, its face square on to the eye (wheelhouse3d sets where).
  const overhead = new THREE.Group();
  overhead.name = 'overhead-gauges';
  const { w: OW, h: OH, wing, gap, toe } = OVERHEAD;
  // Its cases and hangers are one mesh, its eight faces another: two draw calls however many repeaters.
  const parts = [], put = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
  const part = (dx, dy, dz, x, y, z, turned = 0) => parts.push(new THREE.BoxGeometry(dx, dy, dz).toNonIndexed().applyMatrix4(put.makeRotationAxis(UP, turned).setPosition(x, y, z)));
  const hanger = (x, z) => part(0.03, rod, 0.03, x, OH / 2 + rod / 2, z);
  part(OW + 0.08, OH + 0.06, 0.14, 0, 0, -0.075);
  for (const x of [-0.55, 0.55]) hanger(x, -0.075);
  const quads = [], uvs = [];
  /** A face from (x0, z0) to (x1, z1), port to starboard, showing the canvas from (u0, v0) to (u1, v1). */
  const quad = (x0, z0, x1, z1, u0, u1, v0, v1) => {
    const y = OH / 2;
    quads.push(x0, y, z0, x0, -y, z0, x1, y, z1, x1, y, z1, x0, -y, z0, x1, -y, z1);
    uvs.push(u0, v1, u0, v0, u1, v1, u1, v1, u0, v0, u1, v0);
  };
  quad(-OW / 2, 0, OW / 2, 0, 0, 1, 0.5, 1);
  const hinge = OW / 2 + gap, along = Math.cos(toe), out = Math.sin(toe);
  for (const s of [-1, 1]) {
    const end = [s * (hinge + wing * along), wing * out], near = [s * hinge, 0];
    quad(...(s < 0 ? [...end, ...near] : [...near, ...end]), s < 0 ? 0 : 0.5, s < 0 ? 0.5 : 1, 0, 0.5);
    const x = s * (hinge + wing / 2 * along + 0.075 * out), z = wing / 2 * out - 0.075 * along;
    part(wing + 0.05, OH + 0.06, 0.14, x, 0, z, -s * toe);
    hanger(x, z);
  }
  const cases = geo(new THREE.BufferGeometry()), faces = geo(new THREE.BufferGeometry());
  for (const name of ['position', 'normal']) cases.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((g) => Array.from(g.attributes[name].array)), 3));
  for (const g of parts) g.dispose();
  faces.setAttribute('position', new THREE.Float32BufferAttribute(quads, 3));
  faces.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const face = new THREE.Mesh(faces, top.material);
  face.name = 'overhead-face';
  overhead.add(new THREE.Mesh(cases, casing), face);

  // The centre unit on the console's face (its frame: +z out of the face, towards her).
  const centre = new THREE.Group();
  centre.name = 'centre-gauges';
  const { gyro: G, telegraph: T } = CENTRE_FACES;
  const cw = T.x1 - G.x0, ch = G.y1 - G.y0;
  const cbox = new THREE.Mesh(geo(new THREE.BoxGeometry(cw + 0.06, ch + 0.05, 0.16)), casing);
  cbox.position.set((G.x0 + T.x1) / 2, (G.y0 + G.y1) / 2, -0.092);
  const cface = new THREE.BufferGeometry();
  // Two quads sharing the one texture: its left half the gyro's, its right the telegraph's.
  cface.setAttribute('position', new THREE.Float32BufferAttribute([
    G.x0, G.y1, 0, G.x0, G.y0, 0, G.x1, G.y1, 0, G.x1, G.y0, 0,
    T.x0, T.y1, 0, T.x0, T.y0, 0, T.x1, T.y1, 0, T.x1, T.y0, 0
  ], 3));
  cface.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 0.5, 1, 0.5, 0, 0.5, 1, 0.5, 0, 1, 1, 1, 0], 2));
  cface.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  const cmesh = new THREE.Mesh(geo(cface), mid.material);
  cmesh.name = 'centre-face';
  centre.add(cbox, cmesh);

  const soundings = createSoundings(), peaks = createRollPeaks();
  let next = 0, c = top.c, all = true, turn = 0;

  const text = (x, y, str, size, colour, align = 'left', weight = 'bold') => {
    c.font = `${weight} ${size}px ui-monospace, Menlo, Consolas, monospace`;
    c.fillStyle = colour; c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillText(str, x, y);
  };
  const line = (x0, y0, x1, y1, colour, w = 2) => { c.strokeStyle = colour; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
  /** A repeater's bezel: the chassis, the glass and its title. */
  function bezel(P, ox, title) {
    c.fillStyle = P.chassis; c.fillRect(ox, 0, 256, 256);
    c.fillStyle = P.box; c.fillRect(ox + 6, 6, 244, 244);
    c.strokeStyle = P.line; c.lineWidth = 2; c.strokeRect(ox + 7, 7, 242, 242);
    text(ox + 16, 32, title, 20, P.label);
  }
  // Port red and starboard green, dimmed at night with the rest.
  const sideColours = (P) => (P === PALETTE.night ? ['#5a2a26', '#24502f'] : ['#c2453b', '#3aa35a']);

  /** A centre-zero dial over the top (ROT, rudder): ±`fs` across ±75°, `v` the needle, `order` a mark. */
  function zeroDial(P, ox, title, v, fs, unit, order = null) {
    bezel(P, ox, title);
    const cx = ox + 128, cy = 176, r = 112, sweep = 75 * RAD;
    const [port, stbd] = sideColours(P);
    c.lineWidth = 10;
    c.strokeStyle = port; c.beginPath(); c.arc(cx, cy, r - 6, -Math.PI / 2 - sweep, -Math.PI / 2 - 0.02); c.stroke();
    c.strokeStyle = stbd; c.beginPath(); c.arc(cx, cy, r - 6, -Math.PI / 2 + 0.02, -Math.PI / 2 + sweep); c.stroke();
    for (let k = -6; k <= 6; k++) {
      const a = -Math.PI / 2 + (k / 6) * sweep, long = k % 3 === 0;
      line(cx + Math.cos(a) * (r - (long ? 30 : 20)), cy + Math.sin(a) * (r - (long ? 30 : 20)), cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12), P.unit, long ? 3 : 2);
    }
    text(cx - Math.sin(sweep) * (r - 46), cy - Math.cos(sweep) * (r - 46) + 6, String(fs), 16, P.unit, 'center', 'normal');
    text(cx + Math.sin(sweep) * (r - 46), cy - Math.cos(sweep) * (r - 46) + 6, String(fs), 16, P.unit, 'center', 'normal');
    if (order !== null) {
      const a = -Math.PI / 2 + clamp(order / fs, -1.05, 1.05) * sweep;
      c.fillStyle = P.caution; c.beginPath();
      c.moveTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14));
      c.lineTo(cx + Math.cos(a + 0.06) * (r + 2), cy + Math.sin(a + 0.06) * (r + 2));
      c.lineTo(cx + Math.cos(a - 0.06) * (r + 2), cy + Math.sin(a - 0.06) * (r + 2));
      c.fill();
    }
    const a = -Math.PI / 2 + clamp(v / fs, -1.08, 1.08) * sweep;
    line(cx, cy, cx + Math.cos(a) * (r - 22), cy + Math.sin(a) * (r - 22), P.value, 5);
    c.fillStyle = P.head; c.beginPath(); c.arc(cx, cy, 12, 0, Math.PI * 2); c.fill();
    const n = Math.abs(v) < 0.5 ? '0' : `${Math.round(Math.abs(v))} ${v < 0 ? 'P' : 'S'}`;
    text(cx, 236, n, 34, P.value, 'center');
    text(ox + 240, 32, unit, 16, P.unit, 'right', 'normal');
  }

  function sounder(P, ox, depth, ukc) {
    bezel(P, ox, 'DEPTH');
    text(ox + 240, 32, 'm', 16, P.unit, 'right', 'normal');
    text(ox + 236, 96, depth == null ? '***' : depth.toFixed(1), 54, P.value, 'right');
    text(ox + 18, 124, `UKC ${ukc == null ? '—' : ukc.toFixed(1)}`, 18, ukc != null && ukc < 2 ? P.caution : P.unit, 'left', 'normal');
    // The trace: the last soundings, the newest at the right, the bottom drawn under the water.
    const x0 = ox + 16, x1 = ox + 240, y0 = 138, y1 = 238;
    c.fillStyle = P.glass; c.fillRect(x0, y0, x1 - x0, y1 - y0);
    let deep = 0;
    for (let k = 0; k < SOUNDINGS; k++) if (soundings.at(k) > deep) deep = soundings.at(k);
    if (deep > 0) {
      const scale = (y1 - y0 - 8) / (deep * 1.15);
      c.fillStyle = P.unit;
      const w = (x1 - x0) / SOUNDINGS;
      for (let k = 0; k < SOUNDINGS; k++) {
        const d = soundings.at(k);
        if (!(d >= 0)) continue;
        const y = y0 + 4 + d * scale;
        c.fillRect(x0 + k * w, y, w + 0.5, y1 - y);
      }
    }
    c.strokeStyle = P.line; c.lineWidth = 2; c.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }

  function wind(P, ox, rel, kn, trueFrom, trueKn) {
    bezel(P, ox, 'WIND');
    const cx = ox + 128, cy = 140, r = 82;
    c.strokeStyle = P.line; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    for (let b = 0; b < 360; b += 10) {
      const a = b * RAD - Math.PI / 2, long = b % 30 === 0;
      line(cx + Math.cos(a) * (r - (long ? 12 : 6)), cy + Math.sin(a) * (r - (long ? 12 : 6)), cx + Math.cos(a) * r, cy + Math.sin(a) * r, P.unit, long ? 3 : 1.5);
    }
    // Her, bow up.
    c.fillStyle = P.head; c.strokeStyle = P.label; c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx, cy - 40); c.quadraticCurveTo(cx + 16, cy - 16, cx + 14, cy + 30); c.lineTo(cx - 14, cy + 30); c.quadraticCurveTo(cx - 16, cy - 16, cx, cy - 40); c.closePath(); c.fill(); c.stroke();
    if (kn > 0.05) {
      // The arrow from where the wind comes, at the ring, to her.
      const a = rel * RAD - Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
      line(cx + ca * (r - 4), cy + sa * (r - 4), cx + ca * 50, cy + sa * 50, P.value, 5);
      c.fillStyle = P.value; c.beginPath();
      c.moveTo(cx + ca * 44, cy + sa * 44);
      c.lineTo(cx + ca * 60 - sa * 10, cy + sa * 60 + ca * 10);
      c.lineTo(cx + ca * 60 + sa * 10, cy + sa * 60 - ca * 10);
      c.fill();
    }
    text(ox + 240, 32, `${Math.round(kn)} kn`, 22, P.value, 'right');
    const side = kn < 0.05 ? '' : rel > 180.5 ? ' P' : rel > 0.5 && rel < 179.5 ? ' S' : '';
    text(ox + 16, 246, `R ${String(Math.round(rel > 180 ? 360 - rel : rel)).padStart(3, '0')}°${side}`, 17, P.label, 'left', 'normal');
    text(ox + 240, 246, `T ${pad3(trueFrom)}° ${Math.round(trueKn)}`, 17, P.unit, 'right', 'normal');
  }

  function gyro(P, ox, hdg, mode, set) {
    bezel(P, ox, 'GYRO');
    const cx = ox + 128, cy = 142, r = 96;
    c.fillStyle = P.glass; c.beginPath(); c.arc(cx, cy, r + 4, 0, Math.PI * 2); c.fill();
    for (let b = 0; b < 360; b += 5) {
      const a = (b - hdg) * RAD - Math.PI / 2, long = b % 10 === 0;
      line(cx + Math.cos(a) * (r - (long ? 14 : 8)), cy + Math.sin(a) * (r - (long ? 14 : 8)), cx + Math.cos(a) * r, cy + Math.sin(a) * r, P.unit, long ? 2.5 : 1.5);
      if (b % 30 === 0) {
        const t = b === 0 ? 'N' : b === 90 ? 'E' : b === 180 ? 'S' : b === 270 ? 'W' : String(b / 10);
        text(cx + Math.cos(a) * (r - 30), cy + Math.sin(a) * (r - 30) + 7, t, b % 90 ? 17 : 21, b === 0 ? P.caution : P.label, 'center');
      }
    }
    if (mode === 'auto' && Number.isFinite(set)) {
      const a = (set - hdg) * RAD - Math.PI / 2;
      c.fillStyle = P.caution; c.beginPath();
      c.moveTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      c.lineTo(cx + Math.cos(a + 0.07) * (r + 10), cy + Math.sin(a + 0.07) * (r + 10));
      c.lineTo(cx + Math.cos(a - 0.07) * (r + 10), cy + Math.sin(a - 0.07) * (r + 10));
      c.fill();
    }
    // The lubber line, and the heading in its box.
    c.fillStyle = P.value; c.beginPath(); c.moveTo(cx, cy - r + 2); c.lineTo(cx - 8, cy - r - 12); c.lineTo(cx + 8, cy - r - 12); c.fill();
    c.fillStyle = P.head; c.fillRect(cx - 54, cy - 20, 108, 40);
    c.strokeStyle = P.line; c.lineWidth = 2; c.strokeRect(cx - 54, cy - 20, 108, 40);
    text(cx, cy + 13, `${(Math.round(norm360(hdg) * 10) / 10 % 360).toFixed(1).padStart(5, '0')}`, 30, P.value, 'center');
    text(ox + 240, 32, mode === 'auto' ? `AUTO ${pad3(set)}°` : mode === 'nfu' ? 'NFU' : 'HAND', 16, mode === 'auto' ? P.caution : P.unit, 'right', 'normal');
  }

  function telegraph(P, ox, order, pending, engine) {
    bezel(P, ox, 'TELEGRAPH');
    const n = TELEGRAPH.length, y0 = 46, row = (246 - y0) / n;
    const yOf = (i) => y0 + (n - 1 - i) * row;
    const idx = (o) => Math.max(0, TELEGRAPH.findIndex((t) => t.order === o));
    const [astern, ahead] = sideColours(P);
    const at = idx(order), want = pending === null || pending === undefined ? at : idx(pending);
    for (let i = 0; i < n; i++) {
      const t = TELEGRAPH[i], y = yOf(i);
      if (i === at) { c.fillStyle = P.head; c.fillRect(ox + 12, y + 1, 164, row - 2); }
      c.fillStyle = t.order > 0 ? ahead : t.order < 0 ? astern : P.line;
      c.fillRect(ox + 12, y + 3, 5, row - 6);
      text(ox + 26, y + row * 0.7, t.short, 17, i === at ? P.value : P.unit, 'left', i === at ? 'bold' : 'normal');
    }
    // The handle, in the detent she has pulled it to: the slot on the right of the orders.
    const sx = ox + 150;
    c.fillStyle = P.glass; c.fillRect(sx - 4, y0 + 4, 8, row * n - 8);
    const hy = yOf(want) + row / 2;
    c.fillStyle = want !== at ? P.caution : P.value;
    c.fillRect(sx - 18, hy - 6, 36, 12);
    if (want !== at) { c.strokeStyle = P.caution; c.lineWidth = 2; c.strokeRect(ox + 12, yOf(want) + 1, 164, row - 2); }
    // What the engine gives: a bar from the stop line, ahead up, astern down.
    const bx = ox + 196, stopY = yOf(idx(0)) + row / 2;
    c.fillStyle = P.glass; c.fillRect(bx, y0 + 2, 40, 246 - y0 - 4);
    const e = clamp(engine ?? 0, -1, 1), h = Math.abs(e) * (e >= 0 ? stopY - y0 - 4 : 246 - stopY - 4);
    c.fillStyle = e >= 0 ? ahead : astern;
    c.fillRect(bx + 6, e >= 0 ? stopY - h : stopY, 28, h);
    line(bx, stopY, bx + 40, stopY, P.label, 2);
    text(bx + 20, y0 - 4, 'ENG', 14, P.unit, 'center', 'normal');
  }

  const pct = (v) => `${v < 0 ? '−' : ''}${Math.round(Math.abs(v) * 100)}%`;
  const fig = (v, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : '—');
  /** Degrees to a side: 2.4° S, upright without one. */
  const heeled = (v) => (Number.isFinite(v) ? `${Math.abs(v).toFixed(1)}°${v < -0.05 ? ' P' : v > 0.05 ? ' S' : ''}` : '—');

  /** The speed log's figures, over the engine: the order rung, and a bar from stop with what is ordered marked on what she gives. */
  function speed(P, ox, f) {
    bezel(P, ox, 'SPEED');
    text(ox + 240, 32, 'kn', 16, P.unit, 'right', 'normal');
    text(ox + 16, 78, 'SOG', 18, P.label, 'left', 'normal');
    text(ox + 236, 86, fig(f?.sog), 50, P.value, 'right');
    text(ox + 16, 120, 'STW', 18, P.label, 'left', 'normal');
    text(ox + 236, 122, fig(f?.stw), 30, P.value, 'right');
    line(ox + 14, 136, ox + 242, 136, P.line);
    const pending = f?.pending ?? null, rung = TELEGRAPH.find((t) => t.order === (pending ?? f?.telegraph ?? 0));
    text(ox + 16, 160, 'ENG', 18, P.label, 'left', 'normal');
    text(ox + 240, 160, `${(rung?.label ?? '—').toUpperCase()}${pending === null ? '' : '?'}`, 17, pending === null ? P.value : P.caution, 'right');
    const x0 = ox + 16, x1 = ox + 240, cx = ox + 128, half = 108, y = 178, h = 26;
    const [astern, ahead] = sideColours(P), given = clamp(f?.engine ?? 0, -1, 1), order = clamp(f?.engineOrder ?? 0, -1, 1);
    c.fillStyle = P.glass; c.fillRect(x0, y, x1 - x0, h);
    c.fillStyle = given < 0 ? astern : ahead;
    c.fillRect(Math.min(cx, cx + given * half), y + 4, Math.abs(given) * half, h - 8);
    line(cx, y - 2, cx, y + h + 2, P.label, 2);
    const mx = cx + order * half;
    c.fillStyle = P.caution; c.beginPath(); c.moveTo(mx, y + 6); c.lineTo(mx - 8, y - 9); c.lineTo(mx + 8, y - 9); c.fill();
    text(ox + 16, 236, `ORD ${pct(order)}`, 20, P.caution);
    text(ox + 240, 236, `OUT ${pct(given)}`, 20, P.value, 'right');
  }

  /** The inclinometer: a pendulum over its arc, the largest roll to either side marked, the roll and encounter periods. */
  function inclinometer(P, ox, f) {
    bezel(P, ox, 'ROLL');
    const roll = f?.roll ?? 0, fs = rollScale(Math.max(peaks.port, peaks.stbd));
    const cx = ox + 128, cy = 40, r = 126, sweep = 48 * RAD;
    const at = (v, k) => { const a = clamp(v / fs, -1.06, 1.06) * sweep; return [cx + Math.sin(a) * k, cy + Math.cos(a) * k]; };
    const [port, stbd] = sideColours(P);
    c.lineWidth = 8;
    c.strokeStyle = port; c.beginPath(); c.arc(cx, cy, r, Math.PI / 2 + 0.015, Math.PI / 2 + sweep); c.stroke();
    c.strokeStyle = stbd; c.beginPath(); c.arc(cx, cy, r, Math.PI / 2 - sweep, Math.PI / 2 - 0.015); c.stroke();
    for (let k = -4; k <= 4; k++) line(...at(k / 4 * fs, r - (k % 2 ? 14 : 20)), ...at(k / 4 * fs, r - 6), P.unit, k % 2 ? 2 : 3);
    for (const k of [-1, -0.5, 0.5, 1]) { const [x, y] = at(k * fs, r - 34); text(x, y + 6, String(Math.abs(k) * fs), 16, P.unit, 'center', 'normal'); }
    for (const v of [-peaks.port, peaks.stbd]) if (Math.abs(v) >= 0.05) line(...at(v, r - 8), ...at(v, r + 12), P.caution, 4);
    line(cx, cy, ...at(roll, r - 10), P.value, 4);
    c.fillStyle = P.value; c.beginPath(); c.arc(...at(roll, r - 22), 9, 0, Math.PI * 2); c.fill();
    text(ox + 240, 32, `${fig(peaks.port, 0)}P ${fig(peaks.stbd, 0)}S`, 16, P.caution, 'right', 'normal');
    text(cx, 212, heeled(roll), 34, P.value, 'center');
    // A period with no end: she never meets the crests, or has none of her own.
    const period = (v) => (f && !Number.isFinite(v) ? '∞' : fig(v));
    text(ox + 14, 241, `ROLL ${period(f?.rollPeriod)}s`, 16, P.unit, 'left', 'normal');
    text(ox + 242, 241, `ENC ${period(f?.encounterPeriod)}s`, 16, P.unit, 'right', 'normal');
  }

  /** The draught gauge: her side with the marks aft and forward, and how she sits: heel, squat, the depth over her draught. */
  function draught(P, ox, f) {
    bezel(P, ox, 'DRAUGHT');
    text(ox + 240, 32, 'm', 16, P.unit, 'right', 'normal');
    c.fillStyle = P.head; c.strokeStyle = P.label; c.lineWidth = 2;
    c.beginPath(); c.moveTo(ox + 28, 88); c.lineTo(ox + 228, 88); c.lineTo(ox + 214, 124); c.lineTo(ox + 44, 124); c.lineTo(ox + 28, 108); c.closePath(); c.fill(); c.stroke();
    c.fillRect(ox + 44, 64, 26, 24); c.strokeRect(ox + 44, 64, 26, 24);
    line(ox + 14, 104, ox + 242, 104, P.unit, 2);
    text(ox + 16, 158, fig(f?.draftAft), 32, P.value);
    text(ox + 240, 158, fig(f?.draftFwd), 32, P.value, 'right');
    text(ox + 98, 157, 'A', 17, P.label, 'left', 'normal');
    text(ox + 158, 157, 'F', 17, P.label, 'right', 'normal');
    line(ox + 14, 170, ox + 242, 170, P.line);
    const row = (y, name, v, colour = P.value) => { text(ox + 16, y, name, 18, P.label, 'left', 'normal'); text(ox + 240, y, v, 18, colour, 'right'); };
    row(191, 'HEEL', heeled(f?.heel));
    row(215, 'SQUAT', fig(f?.squat, 2));
    const ratio = f?.depthRatio;
    row(239, 'h/T', ratio > 0 && Number.isFinite(ratio) ? `${ratio.toFixed(2)} ${(f.depthClass ?? '').toUpperCase()}` : '—', ratio < 1.5 ? P.caution : P.value);
  }

  /** The fog signal controller (the programme lit, its signal and the time to the next, the whistle's lamp) over the sound reception's eight sectors. */
  function fogSignal(P, ox, fog) {
    bezel(P, ox, 'FOG SIGNAL');
    c.fillStyle = fog?.sounding ? P.caution : P.glass; c.strokeStyle = P.unit; c.lineWidth = 2;
    c.beginPath(); c.arc(ox + 226, 26, 9, 0, Math.PI * 2); c.fill(); c.stroke();
    PROGRAMME_ORDER.forEach((id, i) => {
      const x = ox + 14 + i * 57, on = id === (fog?.programme ?? 'off');
      c.fillStyle = on ? (id === 'off' ? P.line : P.caution) : P.head; c.fillRect(x, 44, 54, 30);
      text(x + 27, 65, PROGRAMMES[id].short, 17, on && id !== 'off' ? P.glass : on ? P.value : P.unit, 'center');
    });
    const wait = fog?.next;
    text(ox + 16, 100, fog?.marks || 'NO PROGRAMME', 17, fog?.marks ? P.value : P.unit, 'left', 'normal');
    if (fog?.marks && Number.isFinite(wait)) text(ox + 240, 100, `NEXT ${Math.max(0, Math.ceil(wait))}s`, 17, P.label, 'right', 'normal');
    line(ox + 14, 112, ox + 242, 112, P.line);
    // Eight sectors round her, bow up: the one a signal came from is lit (js/fog.js sectorOf).
    const cx = ox + 70, cy = 182, r = 47;
    for (let k = 0; k < 8; k++) {
      const a = k * 45 * RAD - Math.PI / 2, on = !!fog?.sectors?.[k];
      c.fillStyle = on ? P.caution : P.glass; c.strokeStyle = on ? P.caution : P.unit; c.lineWidth = 2;
      c.beginPath(); c.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 9, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    c.fillStyle = P.head; c.strokeStyle = P.label;
    c.beginPath(); c.moveTo(cx, cy - 24); c.lineTo(cx + 9, cy - 8); c.lineTo(cx + 9, cy + 22); c.lineTo(cx - 9, cy + 22); c.lineTo(cx - 9, cy - 8); c.closePath(); c.fill(); c.stroke();
    text(ox + 136, 140, 'SOUND RX', 17, P.label, 'left', 'normal');
    const heard = fog?.heard;
    if (!heard) { text(ox + 136, 172, 'NOTHING', 17, P.unit, 'left', 'normal'); text(ox + 136, 194, 'HEARD', 17, P.unit, 'left', 'normal'); return; }
    // "Fwd of / stbd beam": two short lines beside the dial.
    const words = heard.side.toUpperCase().split(' '), cut = words.length > 2 ? words.length - 2 : 1;
    text(ox + 136, 166, words.slice(0, cut).join(' '), 17, P.value);
    text(ox + 136, 187, words.slice(cut).join(' '), 17, P.value);
    text(ox + 136, 212, heard.marks, 17, P.caution, 'left', 'normal');
    text(ox + 136, 238, `${heard.age}s AGO`, 16, P.unit, 'left', 'normal');
  }

  /** What the helm is given, beside the rudder's own angle: the order, or who has the wheel. */
  const helmWords = (f) => (!f ? 'deg' : f.steerMode === 'auto' ? `AUTO ${pad3(f.setHeading)}°`
    : f.steerMode === 'nfu' ? `NFU${f.tiller < 0 ? ' ◀' : f.tiller > 0 ? ' ▶' : ''}`
      : `ORDER ${Math.abs(f.helm ?? 0).toFixed(0)}${f.helm > 0 ? ' S' : f.helm < 0 ? ' P' : ''}`);

  /**
   * Repaint when due (each part every 0.225 s; 0.45 s in Lite), in turn, so that no frame uploads both canvases, and
   * every second and a half while the run is paused; tint the cases with the light (`day` 0–1) every frame. `feed()` gives
   * the readouts (js/main.js consoleFeed); without one, own ship's (`ship`) are used.
   */
  function update(day, ship, time, feed) {
    casing.color.copy(CASE).multiply(tint.copy(NIGHT).lerp(DAY, day));
    if (time < next && next - time <= 1) return;
    const f = feed?.() ?? null;
    next = time + (f?.paused ? 0.5 : lite ? 0.15 : 0.075);
    turn = (turn + 1) % 3;
    const P = day <= 0.45 ? PALETTE.night : PALETTE.day;
    const hdg = f?.hdg ?? ship.heading ?? 0;
    const depth = f?.depth ?? null;
    // By the run's time, not the window's: that goes on while the run is paused.
    soundings.add(f?.time ?? time, depth);
    peaks.add(f?.time ?? time, f?.roll ?? 0);
    if (turn === 0 || all) paintOverhead(P, f, ship, hdg, depth);
    if (turn === 1 || all) paintCentre(P, f, ship, hdg);
    if (turn === 2 || all) paintWings(P, f);
    all = false;
  }

  function paintOverhead(P, f, ship, hdg, depth) {
    c = top.c;
    zeroDial(P, 0, 'ROT', f?.rot ?? (ship.rot ?? 0) * 60, f?.rotFs ?? 30, '°/min');
    zeroDial(P, 256, 'RUDDER', f?.rudder ?? ship.rudder ?? 0, f?.rudderMax ?? RUDDER_MAX, helmWords(f), f?.steerMode === 'nfu' ? null : f?.helm ?? null);
    sounder(P, 512, depth, f?.ukc ?? null);
    const w = apparentWind({ windFrom: f?.windFrom ?? 0, windKn: f?.windKn ?? 0, cog: f?.cog ?? hdg, sog: f?.sog ?? 0, hdg });
    wind(P, 768, w.rel, w.kn, f?.windFrom ?? 0, f?.windKn ?? 0);
    top.map.needsUpdate = true;
  }

  /** The wings, on the canvas's lower half. */
  function paintWings(P, f) {
    c = top.c;
    c.setTransform(base, 0, 0, base, 0, 256 * base);
    fogSignal(P, 0, f?.fog ?? null);
    speed(P, 256, f);
    inclinometer(P, 512, f);
    draught(P, 768, f);
    c.setTransform(base, 0, 0, base, 0, 0);
    top.map.needsUpdate = true;
  }

  function paintCentre(P, f, ship, hdg) {
    c = mid.c;
    gyro(P, 0, hdg, f?.steerMode ?? 'hand', f?.setHeading);
    telegraph(P, 256, f?.telegraph ?? ship.telegraph ?? 0, f?.pending ?? null, f?.engine ?? 0);
    mid.map.needsUpdate = true;
  }

  return {
    overhead, centre, update,
    /** The casings' paint: tinted with the light here (Lite), or put in the cabin's own by js/wheelhouse3d.js. */
    casing,
    /** Repaint at the next update (a new feed, a pulled handle). */
    touch() { next = 0; all = true; },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const s of [top, mid]) { s.material.dispose(); s.map.dispose(); }
      casing.dispose();
      overhead.removeFromParent(); centre.removeFromParent();
    }
  };
}
