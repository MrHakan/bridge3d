/* The wheelhouse's own instruments in the 3D window, beside the console's two displays
   (js/console-displays.js):

   · overhead, hung from the deckhead ahead of the conning position: the rate-of-turn
     indicator, the rudder angle indicator, the echo sounder and the wind (a ship in its
     middle, the wind's arrow round her);
   · on the console, between the ECDIS and the radar: the gyro repeater and the engine
     telegraph, the order she has rung (or the one she is pulling it to) and what the
     engine gives.

   Each is a canvas painted at most every 0.15 s (0.3 s in Lite), from the same feed as the
   displays. Pure helpers (apparent wind, the ROT dial's scale) are exported for the checks. */

import { TELEGRAPH, RUDDER_MAX } from './colreg/sim-core.js';
import { PALETTE } from './console-displays.js';

/** Where the centre unit's two faces are, in the console's frame (as js/console-displays.js DISPLAY; -x to port). */
export const CENTRE_FACES = Object.freeze({
  gyro: Object.freeze({ x0: -0.34, x1: -0.04, y0: -0.29, y1: 0.01 }),
  telegraph: Object.freeze({ x0: 0.04, x1: 0.34, y0: -0.29, y1: 0.01 })
});
/** The overhead unit's face (m): four 0.34 m repeaters side by side. */
export const OVERHEAD = Object.freeze({ w: 1.36, h: 0.34 });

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
 */
export function bridgeGauges(THREE, lite) {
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
  // Overhead: ROT, RUDDER, DEPTH, WIND at 256 px each. Centre: GYRO and TELEGRAPH.
  const top = surface(1024, 256), mid = surface(512, 256);
  const casing = new THREE.MeshBasicMaterial({ color: 0x424f56, toneMapped: false, fog: false });
  const CASE = new THREE.Color(0x424f56), NIGHT = new THREE.Color(0x242838), DAY = new THREE.Color(0xf7fcff), tint = new THREE.Color();
  const geometries = [];
  const geo = (g) => { geometries.push(g); return g; };

  // The overhead unit: a case hung on two rods, its face square on to the eye (wheelhouse3d sets where).
  const overhead = new THREE.Group();
  overhead.name = 'overhead-gauges';
  const box = new THREE.Mesh(geo(new THREE.BoxGeometry(OVERHEAD.w + 0.08, OVERHEAD.h + 0.06, 0.14)), casing);
  box.position.z = -0.075;
  const face = new THREE.Mesh(geo(new THREE.PlaneGeometry(OVERHEAD.w, OVERHEAD.h)), top.material);
  face.name = 'overhead-face';
  overhead.add(box, face);
  for (const x of [-0.55, 0.55]) {
    const rod = new THREE.Mesh(geo(new THREE.BoxGeometry(0.03, 0.6, 0.03)), casing);
    rod.position.set(x, OVERHEAD.h / 2 + 0.3, -0.075);
    overhead.add(rod);
  }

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

  const soundings = createSoundings();
  let next = 0, c = top.c, both = true, turn = mid;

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

  /**
   * Repaint when due (each unit every 0.15 s; 0.3 s in Lite), in turn, so that no frame uploads both, and once
   * a second while the run is paused; tint the cases with the light (`day` 0–1) every frame. `feed()` gives
   * the readouts (js/main.js consoleFeed); without one, own ship's (`ship`) are used.
   */
  function update(day, ship, time, feed) {
    casing.color.copy(CASE).multiply(tint.copy(NIGHT).lerp(DAY, day));
    if (time < next && next - time <= 1) return;
    const f = feed?.() ?? null;
    next = time + (f?.paused ? 0.5 : lite ? 0.15 : 0.075);
    turn = turn === top ? mid : top;
    const P = day <= 0.45 ? PALETTE.night : PALETTE.day;
    const hdg = f?.hdg ?? ship.heading ?? 0;
    const depth = f?.depth ?? null;
    // By the run's time, not the window's: that goes on while the run is paused.
    soundings.add(f?.time ?? time, depth);
    if (turn === top || both) paintOverhead(P, f, ship, hdg, depth);
    if (turn === mid || both) paintCentre(P, f, ship, hdg);
    both = false;
  }

  function paintOverhead(P, f, ship, hdg, depth) {
    c = top.c;
    zeroDial(P, 0, 'ROT', f?.rot ?? (ship.rot ?? 0) * 60, f?.rotFs ?? 30, '°/min');
    zeroDial(P, 256, 'RUDDER', f?.rudder ?? ship.rudder ?? 0, f?.rudderMax ?? RUDDER_MAX, 'deg', f ? f.helm ?? null : null);
    sounder(P, 512, depth, f?.ukc ?? null);
    const w = apparentWind({ windFrom: f?.windFrom ?? 0, windKn: f?.windKn ?? 0, cog: f?.cog ?? hdg, sog: f?.sog ?? 0, hdg });
    wind(P, 768, w.rel, w.kn, f?.windFrom ?? 0, f?.windKn ?? 0);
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
    touch() { next = 0; both = true; },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const s of [top, mid]) { s.material.dispose(); s.map.dispose(); }
      casing.dispose();
      overhead.removeFromParent(); centre.removeFromParent();
    }
  };
}
