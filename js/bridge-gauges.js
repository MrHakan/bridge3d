/* The wheelhouse's own instruments in the 3D window, beside the console's two displays
   (js/console-displays.js):

   · overhead, hung from the deckhead ahead of the conning position: the rate-of-turn
     indicator, the rudder angle indicator (the helm order marked), the echo sounder and the
     wind (a ship in its middle, the wind's arrow round her); on a wing to port the fog signal
     controller with the sound reception system, and the speed log over the engine's order and
     output; on a wing to starboard the inclinometer and the draught gauge;
   · on the console, between the ECDIS and the radar: the gyro repeater and the engine
     telegraph, the order she has rung (or the one she is pulling it to) and what the
     engine gives; outboard of the ECDIS the VHF set, its handset off the hook while she
     talks; under the console's rail the wheelhouse poster, with her own trials' figures; outboard of
     the radar the alarm monitor, her machinery's state over the last sixteen alarms.

   What they show is what SOLAS V/19 has a ship carry (rudder, propulsion, rate of turn, speed and
   distance, echo sounder, heading, sound reception) and the inclinometer of MSC.363(92): the
   angle, the largest to either side and the roll period.

   Two canvases, each part painted at most every 0.225 s (0.45 s in Lite), from the same feed as
   the displays. Pure helpers (apparent wind, the dials' scales, the roll's peaks) are exported for
   the checks. */

import { TELEGRAPH, RUDDER_MAX } from './colreg/sim-core.js';
import { PALETTE } from './console-displays.js';
import { PROGRAMMES, PROGRAMME_ORDER } from './fog.js';
import { posterOf } from './poster.js';
import { LOG_ROWS, STATE_TEXT, alarmSystem, clip, isOn, isWaiting, logCounts, machineryTiles, utcClock } from './alarm-log.js';

/** Where the centre unit's two faces are, in the console's frame (as js/console-displays.js DISPLAY; -x to port). */
export const CENTRE_FACES = Object.freeze({
  gyro: Object.freeze({ x0: -0.34, x1: -0.04, y0: -0.29, y1: 0.01 }),
  telegraph: Object.freeze({ x0: 0.04, x1: 0.34, y0: -0.29, y1: 0.01 })
});
/**
 * The VHF set's face, outboard of the ECDIS, in the same frame: `hook` m of its port end is the handset's cradle.
 * On a merchant's console the navigation lights' panel is next outboard (js/cabin-fittings.js).
 */
export const VHF_FACE = Object.freeze({ x0: -1.93, x1: -1.51, y0: -0.17, y1: 0.11, z: 0.03, hook: 0.13 });
/**
 * The alarm monitor, outboard of the radar in the same frame: its near edge, size and turn towards her (rad). A small
 * craft's console has room for a narrow one.
 */
export const ALARM_MONITOR = Object.freeze({ x: 1.62, y: -0.025, z: 0.06, w: 0.74, h: 0.38, toe: 0.36 });
export const ALARM_MONITOR_SMALL = Object.freeze({ x: 1.53, y: -0.01, z: 0.05, w: 0.36, h: 0.34, toe: 0.4 });
/** The wheelhouse poster's board (m, times the console's scale), its foot out towards her (rad from upright). */
export const POSTER_BOARD = Object.freeze({ w: 0.56, h: 0.35, lean: 0.5 });
/** Where they are on the centre unit's canvas (px: x, y, width, height), beside the gyro and the telegraph. */
const MID_H = 1024, VHF_AT = [0, 256, 384, 256], POSTER_AT = [512, 0, 512, 320], HANDSET_AT = [400, 272], ALARMS_AT = [0, 512, 1024, 512];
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
 * @param {{rod?: number, desk?: object, foot?: number[]}} o rod: how long the overhead unit's hangers are (m, before
 *   its scale); desk: the console's matrix in the cabin; foot: where the poster's top edge is on the console's front
 *   there, [y, z]; monitor: the alarm monitor's place (ALARM_MONITOR)
 */
export function bridgeGauges(THREE, lite, { rod = 0.6, desk = new THREE.Matrix4(), foot = [-1, 1.2], monitor = ALARM_MONITOR } = {}) {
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
  // (port), ROLL and DRAUGHT (starboard). Centre: GYRO and TELEGRAPH, under them the VHF, beside them the poster; the alarm
  // monitor on the lower half.
  const top = surface(1024, 512), mid = surface(1024, MID_H);
  const casing = new THREE.MeshBasicMaterial({ color: 0x424f56, toneMapped: false, fog: false });
  const CASE = new THREE.Color(0x424f56), NIGHT = new THREE.Color(0x242838), DAY = new THREE.Color(0xf7fcff), tint = new THREE.Color();
  const geometries = [];
  const geo = (g) => { geometries.push(g); return g; };

  // The overhead unit: a case hung on two rods, its face square on to the eye (wheelhouse3d sets where).
  const overhead = new THREE.Group();
  overhead.name = 'overhead-gauges';
  const { w: OW, h: OH, wing, gap, toe } = OVERHEAD;
  // Its cases and hangers are one mesh, its eight faces another: two draw calls however many repeaters.
  let parts = [];
  const put = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
  /** The boxes put in `parts`, as one geometry. */
  const merged = () => {
    const g = geo(new THREE.BufferGeometry());
    for (const name of ['position', 'normal']) g.setAttribute(name, new THREE.Float32BufferAttribute(parts.flatMap((p) => Array.from(p.attributes[name].array)), 3));
    for (const p of parts) p.dispose();
    parts = [];
    return g;
  };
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
  const cases = merged(), faces = geo(new THREE.BufferGeometry());
  faces.setAttribute('position', new THREE.Float32BufferAttribute(quads, 3));
  faces.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const face = new THREE.Mesh(faces, top.material);
  face.name = 'overhead-face';
  overhead.add(new THREE.Mesh(cases, casing), face);

  // The centre unit on the console's face (its frame: +z out of the face, towards her).
  const centre = new THREE.Group();
  centre.name = 'centre-gauges';
  const { gyro: G, telegraph: T } = CENTRE_FACES, V = VHF_FACE;
  // One mesh for the cases, one for the faces: the VHF and the poster cost no draw call of their own.
  part(T.x1 - G.x0 + 0.06, G.y1 - G.y0 + 0.05, 0.16, (G.x0 + T.x1) / 2, (G.y0 + G.y1) / 2, -0.092);
  part(V.x1 - V.x0 + 0.024, V.y1 - V.y0 + 0.08, 0.16, (V.x0 + V.x1) / 2, (V.y0 + V.y1) / 2 - 0.028, V.z - 0.082);
  // The alarm monitor on its foot, turned to her.
  const M = monitor, mx = Math.cos(M.toe), mz = Math.sin(M.toe), alarmsAt = [ALARMS_AT[0], ALARMS_AT[1], Math.min(ALARMS_AT[2], Math.round(ALARMS_AT[3] * M.w / M.h)), ALARMS_AT[3]];
  {
    const x = M.x + M.w / 2 * mx, z = M.z + M.w / 2 * mz;
    part(M.w + 0.04, M.h + 0.04, 0.05, x + 0.027 * mz, M.y, z - 0.027 * mx, -M.toe);
    // Its foot ends short of the turned back of it.
    part(M.w * 0.3, M.h * 0.5, z - 0.06, x, M.y, z / 2 - 0.06);
  }
  /** A face's corners in the console's frame, from its foot to port round to its top to port. */
  const corners = ({ x0, x1, y0, y1 }, z = 0) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
  // The poster: from the cabin's frame, where the console's front is, into the console's.
  const board = new THREE.Matrix4(), size = new THREE.Vector3().setFromMatrixScale(desk).x;
  {
    const { w, h, lean } = POSTER_BOARD, up = new THREE.Vector3(0, Math.cos(lean), Math.sin(lean)), right = new THREE.Vector3(-1, 0, 0);
    board.makeBasis(right, up, right.clone().cross(up)).setPosition(0, foot[0] - up.y * size * h / 2, foot[1] - 0.02 - up.z * size * h / 2);
    board.scale(new THREE.Vector3(size, size, size)).premultiply(desk.clone().invert());
    parts.push(new THREE.BoxGeometry(w + 0.03, h + 0.03, 0.02).toNonIndexed().applyMatrix4(put.copy(board).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.012))));
  }
  const reach = { x0: -POSTER_BOARD.w / 2, x1: POSTER_BOARD.w / 2, y0: -POSTER_BOARD.h / 2, y1: POSTER_BOARD.h / 2 };
  /** What a click uses on them (js/view3d.js `displayAt`), each by its corners. */
  const used = Object.freeze({
    telegraph: corners(T),
    handset: corners({ ...V, x1: V.x0 + V.hook }, V.z),
    vhf: corners({ ...V, x0: V.x0 + V.hook }, V.z),
    poster: corners(reach).map((p) => new THREE.Vector3(...p).applyMatrix4(board).toArray()),
    alarms: [[0, -1], [1, -1], [1, 1], [0, 1]].map(([e, u]) => [M.x + e * M.w * mx, M.y + u * M.h / 2, M.z + e * M.w * mz])
  });
  const cpos = [], cuv = [], cidx = [];
  /** A face showing `[x, y, w, h]` of the canvas. */
  const show = ([bl, br, tr, tl], [x, y, w, h]) => {
    const k = cpos.length / 3, u0 = x / 1024, u1 = (x + w) / 1024, v0 = 1 - (y + h) / MID_H, v1 = 1 - y / MID_H;
    cpos.push(...tl, ...bl, ...tr, ...br);
    cuv.push(u0, v1, u0, v0, u1, v1, u1, v0);
    cidx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  };
  show(corners(G), [0, 0, 256, 256]);
  show(used.telegraph, [256, 0, 256, 256]);
  show(corners(V, V.z), VHF_AT);
  show(used.poster, POSTER_AT);
  show(used.alarms, alarmsAt);
  // The handset, solid: its sides are flat patches of the same canvas (its front, its top, its flanks).
  const lifted = { from: cpos.length / 3, on: false };
  const block = (x, y, z, w, h, d) => {
    const X0 = x - w / 2, X1 = x + w / 2, Y0 = y - h / 2, Y1 = y + h / 2, Z0 = z - d / 2, Z1 = z + d / 2;
    const patch = (i) => [HANDSET_AT[0] + i * 32 + 8, HANDSET_AT[1] + 8, 0, 0];
    show([[X0, Y0, Z1], [X1, Y0, Z1], [X1, Y1, Z1], [X0, Y1, Z1]], patch(0));
    show([[X0, Y1, Z1], [X1, Y1, Z1], [X1, Y1, Z0], [X0, Y1, Z0]], patch(1));
    show([[X0, Y0, Z0], [X1, Y0, Z0], [X1, Y0, Z1], [X0, Y0, Z1]], patch(2));
    show([[X1, Y0, Z1], [X1, Y0, Z0], [X1, Y1, Z0], [X1, Y1, Z1]], patch(2));
    show([[X0, Y0, Z0], [X0, Y0, Z1], [X0, Y1, Z1], [X0, Y1, Z0]], patch(2));
  };
  const hx = V.x0 + V.hook / 2, hy = (V.y0 + V.y1) / 2;
  block(hx, hy, V.z + 0.034, 0.042, 0.19, 0.03);
  for (const e of [0.082, -0.082]) block(hx, hy + e, V.z + 0.032, 0.062, 0.054, 0.05);
  const cface = geo(new THREE.BufferGeometry());
  cface.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3));
  cface.setAttribute('uv', new THREE.Float32BufferAttribute(cuv, 2));
  cface.setIndex(cidx);
  /** The handset off its hook (in her hand, towards her) or back on it. */
  function lift(on) {
    if (on === lifted.on) return;
    lifted.on = on;
    const p = cface.attributes.position, k = on ? 1 : -1;
    for (let i = lifted.from; i < p.count; i++) p.setXYZ(i, p.getX(i), p.getY(i) + k * 0.03, p.getZ(i) + k * 0.07);
    p.needsUpdate = true;
  }
  const cmesh = new THREE.Mesh(cface, mid.material);
  cmesh.name = 'centre-face';
  centre.add(new THREE.Mesh(merged(), casing), cmesh);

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
    if (turn === 1 || all) paintCentre(P, f, ship, hdg, time);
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

  /** Draws on the canvas's part `at`, from its own corner. */
  const within = (at, draw) => { c.setTransform(base, 0, 0, base, at[0] * base, at[1] * base); draw(at[2], at[3]); c.setTransform(base, 0, 0, base, 0, 0); };

  /** The VHF set: the handset's cradle, the channel, the power, what is on the air, her position and UTC, the keys. */
  function vhf(P, v) {
    const night = P === PALETTE.night, tx = !!v?.tx, rx = v?.rx ?? null;
    lift(!!v?.lifted || tx);
    ['#20272c', '#39434a', '#12171a'].forEach((day, i) => { c.fillStyle = night ? ['#0c0f11', '#14181b', '#060809'][i] : day; c.fillRect(HANDSET_AT[0] + i * 32, HANDSET_AT[1], 16, 16); });
    within(VHF_AT, (w, h) => {
      c.fillStyle = P.chassis; c.fillRect(0, 0, w, h);
      c.strokeStyle = P.line; c.lineWidth = 3; c.strokeRect(2, 2, w - 4, h - 4);
      // The cradle, and the cord down from it.
      c.fillStyle = P.glass; c.fillRect(16, 22, 88, 206);
      c.strokeStyle = P.line; c.lineWidth = 2; c.strokeRect(17, 23, 86, 204);
      c.lineWidth = 5; c.beginPath(); c.moveTo(60, 200);
      for (let i = 1; i <= 7; i++) c.lineTo(60 + (i % 2 ? 9 : -9), 200 + i * 7);
      c.stroke();
      text(122, 26, 'VHF', 18, P.label);
      // Its lamps: transmitting red, a station heard green.
      const lamp = (x, name, on, colour) => { c.fillStyle = on ? colour : P.glass; c.beginPath(); c.arc(x, 20, 7, 0, Math.PI * 2); c.fill(); text(x + 12, 26, name, 16, on ? P.value : P.unit, 'left', on ? 'bold' : 'normal'); };
      lamp(252, 'TX', tx, '#ff4b3a');
      lamp(318, 'RX', !!rx, '#3fd07a');
      const ink = night ? '#b9702c' : '#2a1207';
      c.fillStyle = night ? '#2c1507' : '#d28a3c'; c.fillRect(120, 38, 250, 114);
      text(132, 104, String(v?.channel ?? 16), 68, ink);
      text(224, 62, 'CH', 18, ink);
      text(358, 66, `${v?.power ?? 25} W`, 24, ink, 'right');
      text(358, 100, tx ? 'TRANSMIT' : rx ? 'RECEIVE' : 'STANDBY', 20, ink, 'right');
      text(132, 126, rx ? rx.slice(0, 22).toUpperCase() : v?.position ?? 'NO POSITION', 16, ink);
      text(132, 145, v?.utc ? `${v.utc} UTC` : '', 15, ink, 'left', 'normal');
      if (v?.unread) text(358, 145, `${v.unread} DSC`, 15, ink, 'right');
      for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
        const red = i === 3 && j === 2;
        c.fillStyle = red ? (night ? '#5e1712' : '#c22a20') : P.head;
        c.fillRect(120 + i * 44, 162 + j * 28, 38, 22);
        if (!red) text(139 + i * 44, 178 + j * 28, ['1', '2', '3', 'HI', '4', '5', '6', 'DW', '7', '8', '9'][i + j * 4], 14, P.unit, 'center', 'normal');
      }
      // The channel knob.
      c.fillStyle = P.glass; c.beginPath(); c.arc(332, 200, 34, 0, Math.PI * 2); c.fill();
      c.fillStyle = P.head; c.beginPath(); c.arc(332, 200, 26, 0, Math.PI * 2); c.fill();
      const a = (v?.turned ?? 0) * 30 * RAD - Math.PI / 2;
      line(332 + Math.cos(a) * 10, 200 + Math.sin(a) * 10, 332 + Math.cos(a) * 24, 200 + Math.sin(a) * 24, P.value, 4);
    });
  }

  let posted = null;
  /** The wheelhouse poster (js/poster.js: the dialog's own figures), painted again only for another ship or light. */
  function poster(P, spec, f) {
    const night = P === PALETTE.night, ready = !!(spec && f), key = `${night}|${ready}|${!!f?.hull?.trial}`;
    if (posted && posted.spec === spec && posted.key === key) return;
    posted = { spec, key };
    const p = ready ? posterOf(spec, f.hull) : null;
    const [paper, ink, faint, bar, port, stbd] = night ? ['#1f2426', '#89939a', '#566066', '#13212f', '#6b302a', '#2b5f39'] : ['#eceee8', '#1d262b', '#6d777b', '#1c4f86', '#b8382c', '#23804a'];
    within(POSTER_AT, (w, h) => {
      c.fillStyle = paper; c.fillRect(0, 0, w, h);
      c.fillStyle = bar; c.fillRect(0, 0, w, 36);
      text(14, 25, 'WHEELHOUSE POSTER', 21, night ? '#9aa8b4' : '#ffffff');
      if (!p) return;
      text(w - 14, 25, `${spec.L.toFixed(0)} × ${spec.B.toFixed(1)} m`, 17, night ? '#9aa8b4' : '#ffffff', 'right', 'normal');
      const heads = [[14, 'SPEED kn'], [176, 'TURNING, FULL'], [366, 'CRASH STOP']];
      for (const [x, t] of heads) { text(x, 58, t, 15, ink); line(x, 65, x + (x === 14 ? 146 : x === 176 ? 174 : 132), 65, faint, 1); }
      [...p.speeds].sort((a, b) => b.order - a.order).forEach((s, i) => {
        const y = 88 + i * 27, t = TELEGRAPH.find((e) => e.order === s.order);
        text(14, y, t.short, 16, s.order > 0 ? stbd : port);
        text(158, y, Math.abs(s.kn).toFixed(1), 17, ink, 'right');
      });
      /** Her tracks ([lateral, ahead] m) in a box on the poster, all on one scale. */
      const plot = (x, y, bw, bh, tracks) => {
        const all = tracks.flatMap((t) => t.points), xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
        const x0 = Math.min(0, ...xs), x1 = Math.max(0, ...xs), y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys);
        const k = Math.min(bw / Math.max(x1 - x0, 1), bh / Math.max(y1 - y0, 1)) * 0.92;
        const X = (v) => x + bw / 2 + (v - (x0 + x1) / 2) * k, Y = (v) => y + bh / 2 - (v - (y0 + y1) / 2) * k;
        for (const t of tracks) {
          c.strokeStyle = t.colour; c.lineWidth = 3; c.beginPath();
          t.points.forEach(([e, n], i) => (i ? c.lineTo(X(e), Y(n)) : c.moveTo(X(e), Y(n))));
          c.stroke();
        }
        c.fillStyle = ink; c.beginPath(); c.arc(X(0), Y(0), 4, 0, Math.PI * 2); c.fill();
      };
      const m = (v) => (v === null ? '—' : `${Math.round(v)} m`);
      const [s, q] = p.turns, stop = p.crash[0];
      plot(176, 72, 174, 158, [{ points: s.track, colour: stbd }, { points: q.track.map(([e, n]) => [-e, n]), colour: port }]);
      text(176, 254, 'ADVANCE', 14, faint, 'left', 'normal'); text(350, 254, m(s.advance), 16, ink, 'right');
      text(176, 276, 'TACT. DIA', 14, faint, 'left', 'normal'); text(350, 276, m(s.tactical), 16, ink, 'right');
      plot(366, 72, 132, 158, [{ points: stop.track, colour: ink }]);
      text(366, 254, 'REACH', 14, faint, 'left', 'normal'); text(498, 254, m(stop.headReach), 16, ink, 'right');
      text(366, 276, 'TIME', 14, faint, 'left', 'normal'); text(498, 276, `${Math.floor(stop.time / 60)}:${String(Math.round(stop.time % 60)).padStart(2, '0')}`, 16, ink, 'right');
      text(14, h - 12, 'Deep, calm water; no wind or current. Not for navigation.', 13, faint, 'left', 'normal');
    });
  }

  let logged = '';
  /** The alarm monitor: her machinery's state, then the last LOG_ROWS alarms, the newest on top; one not acknowledged flashes. */
  function alarms(P, f, time) {
    const night = P === PALETTE.night, a = f?.alarms ?? null, tiles = machineryTiles(f);
    const n = logCounts(a?.journal ?? []), lit = n.waiting > 0 && Math.floor(time * 2) % 2 === 0, clock = a ? utcClock(a.utc0, f.time) : '';
    const key = `${night}|${a?.rev}|${lit}|${clock}|${tiles}`;
    if (key === logged) return;
    logged = key;
    const tones = night ? { alarm: '#a5382d', warning: '#94611f', caution: '#7d6d26', ok: '#2f7048' } : { alarm: '#ff5a48', warning: '#ffa23a', caution: P.caution, ok: '#3fd07a' };
    within(alarmsAt, (w, h) => {
      const wide = w > 800, ch = 10.84;
      c.fillStyle = P.glass; c.fillRect(0, 0, w, h);
      c.fillStyle = P.head; c.fillRect(0, 0, w, 36);
      text(12, 26, wide ? 'ALARM MONITOR' : 'ALARMS', 21, P.label);
      text(w - 12, 26, wide && clock ? `${clock} UTC` : clock.slice(0, 5), 19, P.unit, 'right', 'normal');
      text(wide ? 330 : 128, 26, `ON ${n.on}`, 21, n.on ? P.value : P.unit);
      text(wide ? 450 : 216, 26, `UNACK ${n.waiting}`, 21, n.waiting ? tones.alarm : P.unit);
      const shown = wide ? tiles : tiles.filter(([t]) => t === 'MAIN ENGINE' || t === 'POWER' || t === 'STEERING'), tw = w / (shown.length || 1);
      shown.forEach(([title, value, tone], i) => {
        c.fillStyle = P.box; c.fillRect(i * tw + 2, 40, tw - 4, 46);
        c.fillStyle = tone === 'bad' ? tones.alarm : tone === 'ok' ? tones.ok : P.unit; c.fillRect(i * tw + 2, 40, 6, 46);
        text(i * tw + 16, 56, title, 14, P.label, 'left', 'normal');
        text(i * tw + 16, 78, clip(value, Math.floor((tw - 22) / 11)), 18, tone === 'bad' ? tones.alarm : P.value);
      });
      const rows = a?.journal.slice(0, LOG_ROWS) ?? [], tx = wide ? 226 : 78, ends = wide ? 9 : 1;
      rows.forEach((e, i) => {
        const y = 92 + i * 26, tone = tones[e.level], flash = lit && isWaiting(e);
        c.fillStyle = flash ? tone : i % 2 ? P.chassis : P.glass; c.fillRect(0, y, w, 26);
        c.fillStyle = isOn(e) || isWaiting(e) ? tone : P.line; c.fillRect(0, y + 1, 8, 24);
        const ink = flash ? P.glass : isOn(e) ? tone : P.unit, say = (x, str, align) => text(x, y + 19, str, 18, ink, align, isWaiting(e) ? 'bold' : 'normal');
        say(16, wide ? utcClock(a.utc0, e.raised) : utcClock(a.utc0, e.raised).slice(0, 5));
        if (wide) say(118, alarmSystem(e.id));
        say(tx, clip(e.text, Math.floor((w - tx - 18 - ends * ch) / ch)));
        say(w - 10, wide ? STATE_TEXT[e.state] : STATE_TEXT[e.state][0], 'right');
      });
      if (!rows.length) text(w / 2, 310, a ? 'NO ALARMS' : 'NO DATA', 24, P.unit, 'center', 'normal');
    });
  }

  function paintCentre(P, f, ship, hdg, time) {
    c = mid.c;
    gyro(P, 0, hdg, f?.steerMode ?? 'hand', f?.setHeading);
    telegraph(P, 256, f?.telegraph ?? ship.telegraph ?? 0, f?.pending ?? null, f?.engine ?? 0);
    vhf(P, f?.vhf ?? null);
    poster(P, ship.spec ?? null, f);
    alarms(P, f, time);
    mid.map.needsUpdate = true;
  }

  return {
    overhead, centre, update,
    /** The corners of what a click uses here (the console's frame): telegraph, handset, vhf, poster, alarms. */
    corners: used,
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
