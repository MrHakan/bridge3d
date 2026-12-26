/* Enclosed wheelhouse. Metres from the conning position; +x port, +z ahead.
   The panes are openings, not tinted quads over the lookout's view. */
import { createPartBuilder } from './colreg/ship-models.js';
import { consoleDisplays, DISPLAY } from './console-displays.js';
import { bridgeGauges, ALARM_MONITOR_SMALL } from './bridge-gauges.js';
import { cabinUniforms, cabinLit, cabinDepth, roundedBox, KIND } from './cabin-light.js';
import { fitOut, paintSheet, SHEET, SHARP, SIDE_PANELS } from './cabin-fittings.js';

const SIDES = [-1, 1];
const GASKET = 0x141b20, EDGE = 0x889399, LINER = 0x68747a, TRIM = 0x37444c;
const PANEL = 0x222c32, CASE = 0x424f56, STEEL = 0xb0b9b8;
// The merchant bridge's own: light panelling, dark round the forward panes and on the console, where a pale face
// would shine in the glass by night; a blue-grey deck covering.
const WALL = 0xc9cdc6, HEADING = 0xd6d9d3, SEAM = 0x9ea6a4, DECK = 0x4a5a63, SKIRT = 0x2a343a, DOOR = 0xb4bcb9;
// Each console display's size and the centre of its face from the sightline (m, before a cabin's scale).
const FACE_W = DISPLAY.outer - DISPLAY.inner, FACE_H = DISPLAY.top - DISPLAY.bottom;
const FACE_X = (DISPLAY.outer + DISPLAY.inner) / 2;

// What each paint is on (js/cabin-light.js KIND); any other is a painted panel.
const MADE_OF = [[GASKET, 'rubber'], [PANEL, 'plastic'], [CASE, 'plastic'], [TRIM, 'plastic'], [STEEL, 'steel'], [EDGE, 'steel'], [0xd4dce0, 'steel'],
  [0x8a5f3a, 'wood'], [0x7b6446, 'wood'], [0xc9b88a, 'wood'], [0x23344f, 'leather'], [DECK, 'deck'], [0x2c4a3d, 'paper'], [0x355848, 'paper'], [0x396558, 'paint']];

function glazing(b, w, aft, lite) {
  const width = w * 2;
  const rake = 0.225, angle = Math.atan(rake);
  const front = (y) => 2.06 + y * rake;
  const frame = (x, y, dx, dy, dz, colour, inset = 0) => {
    b.box(dx, dy, dz, [x, y, front(y) - inset], colour, { rot: [angle, 0, 0] });
  };
  // Deep rubber rebates, with a narrower inboard aluminium reveal.
  for (const side of SIDES) {
    for (let x = 0.86; x < w - 0.24; x += 1.72) {
      frame(side * x, -0.03, 0.067, 1.86, 0.045, GASKET);
      frame(side * x, -0.03, 0.043, 1.86, 0.07, LINER, 0.04);
      if (!lite) frame(side * x, -0.03, 0.031, 1.86, 0.008, TRIM, 0.079);
    }
    frame(side * w, -0.04, 0.115, 1.92, 0.12, LINER);
    // Straight-line marine wiper, parked alongside the centre pane.
    if (!lite) {
      const x = side * 0.788;
      frame(x, 0, 0.015, 1.38, 0.02, GASKET, -0.045);
      frame(x, 0.39, 0.022, 0.92, 0.02, TRIM, -0.07);
      frame(x, 0.805, 0.065, 0.066, 0.16, GASKET, -0.03);
      frame(x, 0.04, 0.033, 0.073, 0.05, GASKET, -0.055);
    }
  }
  for (const y of [-0.855, 0.794]) {
    frame(0, y, width, 0.073, 0.07, GASKET);
    frame(0, y + Math.sign(y) * 0.045, width, 0.106, 0.14, EDGE, 0.048);
  }
  b.box(width, 0.93, 0.14, [0, -1.31, 1.83], LINER);
  b.box(width, 0.055, 0.26, [0, -0.84, 1.784], TRIM);
  // Roller cassette, short lowered sun shades and pull bars.
  b.box(width, 0.24, 0.35, [0, 0.91, 2.1], CASE);
  b.box(width, 0.045, 0.12, [0, 0.781, 2.026], PANEL);
  for (let i = -2; i <= 2; i++) {
    const x = 1.72 * i;
    if (Math.abs(x) > w) continue;
    const span = Math.min(1.69, (w - Math.abs(x)) * 2);
    const y = i ? 0.612 : 0.66;
    b.box(span, 0.84 - y, 0.018, [x, (0.84 + y) / 2, 2.062], 0x203135);
    b.box(span, 0.027, 0.034, [x, y, 2.056], GASKET);
    if (!lite) {
      b.box(span, 0.006, 0.012, [x, y + 0.01, 2.034], LINER);
      b.box(0.106, 0.028, 0.035, [x, y - 0.015, 2.055], PANEL);
    }
  }
  // Aft windows, deckhead and floor.
  b.box(width, 0.88, 0.14, [0, -1.3, -aft], WALL);
  b.box(width, 0.41, 0.2, [0, 0.85, -aft], WALL);
  for (const y of [0.625, -0.84]) b.box(width, 0.049, 0.14, [0, y, -aft], GASKET);
  b.box(width, 0.067, 0.29, [0, -0.879, 0.08 - aft], CASE);
  for (let i = -2; i < 2; i++) {
    const x = (i + 0.5) * width / 5;
    b.box(0.074, 1.6, 0.094, [x, -0.1, -aft], GASKET);
    b.box(0.054, 1.6, 0.06, [x, -0.1, 0.063 - aft], LINER);
  }
  if (!lite) for (const s of SIDES) {
    b.box(w * 0.73, 0.047, 0.054, [s * w * 0.52, -1.025, 0.24 - aft], STEEL);
    for (const x of [0.21, 0.83]) b.box(0.046, 0.04, 0.22, [s * w * x, -1.025, 0.14 - aft], TRIM);
  }
  b.box(width + 0.16, 0.12, aft + 2.42, [0, 1.04, (2.24 - aft) / 2], HEADING);
  b.box(width, 0.1, aft + 2.2, [0, -1.7, (2 - aft) / 2], DECK);
  if (!lite) {
    for (let z = -aft + 0.5; z < 2; z += 0.66) b.box(width, 0.013, 0.023, [0, 0.98, z], SEAM);
    for (const s of SIDES) {
      for (let x = 0.86; x < w; x += 1.72) b.box(0.03, 0.025, aft + 2, [s * x, 0.97, (2 - aft) / 2], SEAM);
      b.box(1.18, 0.05, 0.34, [s * (w - 1.1), 0.958, -0.5], SEAM);
      b.box(1.1, 0.018, 0.26, [s * (w - 1.1), 0.927, -0.5], HEADING);
    }
  }
  return { z: 2.06, rake, bottom: -0.855 + 0.0365, top: 0.794 - 0.0365, halfW: w, bay: 1.72 };
}

function wing(b, side, w, aft, beam, lite) {
  const box = (dx, dy, dz, x, y, z, c) => b.box(dx, dy, dz, [x * side, y, z], c);
  // Glazed sliding door abaft the beam. The jambs continue down to the track.
  box(0.13, 0.95, aft + 1.88, w, -1.33, (1.88 - aft) / 2, WALL);
  box(0.15, 0.34, aft + 2.32, w, 0.858, (2.32 - aft) / 2, WALL);
  // Match the sill and lintel to the rake at the two different heights.
  for (const y of [0.682, -0.85]) {
    const end = 2.06 + y * 0.225;
    box(0.17, 0.047, aft + end, w, y, (end - aft) / 2, GASKET);
  }
  for (const z of [1.06, -0.78, -2, -aft]) box(0.125, 1.54, 0.068, w, -0.08, z, TRIM);
  box(0.18, 0.12, 1.5, w - 0.085, 0.76, -1.39, TRIM);
  box(0.13, 1.04, 1.2, w - 0.09, -1.184, -1.39, DOOR);
  box(0.036, 0.8, 1, w - 0.17, -1.2, -1.39, WALL);
  for (const z of [-0.84, -1.94]) box(0.175, 2.4, 0.122, w - 0.1, -0.5, z, CASE);
  for (const y of [0.59, -0.664]) box(0.115, 0.109, 1.12, w - 0.1, y, -1.39, CASE);
  box(0.048, 0.52, 0.037, w - 0.28, -0.372, -0.84, STEEL);
  for (const y of [-0.61, -0.13]) box(0.11, 0.042, 0.042, w - 0.235, y, -0.84, STEEL);
  const span = beam / 2 - w;
  box(span, 0.19, 4.05, w + span / 2, -1.8, -0.3, 0x396558);
  box(span, 1.06, 0.11, w + span / 2, -1.18, 1.68, STEEL);
  for (const y of [-1.21, -0.72]) {
    box(0.05, 0.05, 3.98, beam / 2, y, -0.3, STEEL);
    box(span, 0.05, 0.05, w + span / 2, y, -2.29, STEEL);
  }
  for (let z = -2.29; z < 1.7; z += 1.31) box(0.055, 1, 0.055, beam / 2, -1.2, z, STEEL);
  if (lite) return;
  // Door seals, kick plate, runners and stainless grab rail.
  box(0.055, 0.048, 1.67, w - 0.178, -1.69, -1.39, EDGE);
  box(0.025, 0.15, 1.02, w - 0.199, -1.51, -1.39, TRIM);
  for (const y of [-0.593, 0.522]) box(0.143, 0.037, 1.02, w - 0.11, y, -1.39, GASKET);
  for (const z of [-1.868, -0.912]) box(0.111, 1.12, 0.042, w - 0.11, -0.04, z, GASKET);
  for (const z of [-1.88, -0.9]) box(0.079, 0.095, 0.135, w - 0.208, 0.74, z, PANEL);
  for (const z of [-3.4, -2.22]) box(0.1, 0.041, 0.043, w - 0.1, -0.98, Math.max(z, -aft + 0.1), EDGE);
  box(0.041, 0.045, aft - 2.21, w - 0.15, -0.98, -(aft + 2.01) / 2, STEEL);
  // Open wing: stiffeners, deck edge line and lifebuoy on the after rail.
  box(0.079, 0.012, 3.76, beam / 2 - 0.41, -1.699, -0.32, 0xebc15b);
  for (let i = 0.25; i < span; i += 1.15) {
    box(0.063, 1.03, 0.165, w + i, -1.19, 1.56, EDGE);
    box(0.05, 1.04, 0.05, w + i, -1.19, -2.29, STEEL);
  }
  const ring = new b.THREE.TorusGeometry(0.316, 0.075, 6, 24);
  const at = [(beam / 2 - 0.59) * side, -0.8, -2.17];
  b.add(ring, { at, rot: [0, Math.PI / 2, 0], color: 0xf36a28 });
  ring.dispose();
  for (const sign of SIDES) {
    box(0.16, 0.09, 0.152, Math.abs(at[0]), at[1], at[2] + sign * 0.316, STEEL);
    box(0.16, 0.152, 0.09, Math.abs(at[0]), at[1] + sign * 0.316, at[2], STEEL);
  }
  // Pelorus on the open wing and a dark worktop just inside the window.
  const x = (beam / 2 - 0.72) * side;
  b.taper(0.079, 0.14, 1.14, [x, -1.14, 0.54], STEEL);
  for (const [r, y, h, c] of [[0.22, -0.58, 0.13, TRIM], [0.245, -0.502, 0.036, 0xb69c61], [0.19, -0.47, 0.04, PANEL]]) {
    b.cyl(r * 2, h, r * 2, [x, y, 0.54], c);
  }
  for (const z of [0.4, 0.68]) box(0.023, 0.13, 0.02, Math.abs(x), -0.4, z, GASKET);
  box(0.65, 0.81, 1.68, w - 0.35, -1.32, 0.41, CASE);
  box(0.73, 0.063, 1.78, w - 0.37, -0.89, 0.41, GASKET);
  for (let i = 0; i < 10; i++) box(0.016, 0.19, 0.02, w - 0.68, -1.13, 0.58 + i * 0.049, PANEL);
}

function consoleDesk(b, screens, w, drop, lite) {
  const tilt = -0.77;
  const z = 1.54, y = -0.67 - drop;
  // A slab on the tilted face: `inset` behind it (negative: standing out of it), `up` along it.
  const plate = (x, width, height, depth, inset, colour, up = 0) => {
    b.box(width, height, depth, [x, y + inset * Math.sin(tilt) + up * Math.cos(tilt), z + inset * Math.cos(tilt) - up * Math.sin(tilt)], colour, { rot: [tilt, Math.PI, 0] });
  };
  screens.position.set(0, y, z);
  screens.rotation.set(tilt, Math.PI, 0, 'YXZ');
  b.box(w * 2 - 0.4, 0.83, 0.64, [0, -1.3, 1.53], CASE);
  b.box(w * 2 - 0.36, 0.05, 0.75, [0, -0.873, 1.51], GASKET);
  for (const s of SIDES) {
    plate(s * FACE_X, FACE_W + 0.084, FACE_H + 0.06, 0.19, 0.108, CASE);
    plate(s * FACE_X, FACE_W + 0.03, FACE_H + 0.022, 0.013, 0.007, GASKET);
    // A glare hood seated on the top of each casing, standing out over the face.
    plate(s * FACE_X, FACE_W + 0.098, 0.019, 0.113, -0.0365, PANEL, DISPLAY.top + 0.0395);
    const side = s > 0 ? SIDE_PANELS.nav : SIDE_PANELS.alarm;
    plate(side, 0.83, 0.45, 0.18, 0.104, TRIM);
    // To starboard it carries the alarm monitor (js/bridge-gauges.js).
    if (s < 0) continue;
    plate(side, 0.775, 0.406, 0.02, 0.01, GASKET);
    plate(side, 0.73, 0.37, 0.01, -0.006, PANEL);
    if (lite) continue;
    // Knobs over the lettered panel (js/cabin-fittings.js).
    for (let i = 0; i < 6; i++) {
      const x = side + s * (i * 0.12 - 0.3);
      b.cyl(0.05, 0.04, 0.05, [x, y + 0.152, z + 0.106], GASKET, { rot: [0.8, Math.PI, 0] });
      b.box(0.012, 0.03, 0.021, [x, y + 0.170, z + 0.088], i === 0 ? 0xc0463a : EDGE, { rot: [tilt, Math.PI, 0] });
    }
  }
}

// Compact wheelhouse for working small craft (trawler and pilot boat).
// Every interior wall and console stays > 1.15 m from the eye so voyage's camera.near = 1 m never clips it.
function compactCabin(b, screens, spec, w, aft, lite) {
  const pilot = spec.type === 'pilot';
  const width = w * 2;
  const frontZ = pilot ? 1.62 : 1.84;
  const rake = pilot ? 0.16 : 0.20, angle = Math.atan(rake);
  const sillY = pilot ? -0.76 : -0.82;
  const topY = pilot ? 0.74 : 0.80;
  const floorY = pilot ? -1.50 : -1.70;
  const ceilY = pilot ? 0.92 : 1.00;
  const front = (y) => frontZ + y * rake;
  const frame = (x, y, dx, dy, dz, colour, inset = 0) => {
    b.box(dx, dy, dz, [x, y, front(y) - inset], colour, { rot: [angle, 0, 0] });
  };
  const winH = topY - sillY + 0.12;
  const winMid = (topY + sillY) / 2;

  // Front raked windscreen mullions, sills, headers and corner posts.
  const mullionStep = pilot ? 1.02 : 1.25;
  for (const s of SIDES) {
    for (let x = mullionStep * 0.56; x < w - 0.22; x += mullionStep) {
      frame(s * x, winMid, 0.055, winH, 0.04, GASKET);
      frame(s * x, winMid, 0.036, winH, 0.06, LINER, 0.035);
    }
    frame(s * w, winMid, 0.095, winH + 0.08, 0.10, LINER);
    if (!lite) {
      const wx = s * (mullionStep * 0.50);
      frame(wx, winMid + 0.06, 0.014, winH * 0.65, 0.018, GASKET, -0.04);
      frame(wx, topY - 0.02, 0.055, 0.055, 0.12, GASKET, -0.025);
    }
  }
  for (const y of [sillY, topY]) {
    frame(0, y, width, 0.065, 0.065, GASKET);
    frame(0, y + Math.sign(y) * 0.04, width, 0.09, 0.12, EDGE, 0.04);
  }
  const lowerH = sillY - floorY;
  b.box(width, lowerH, 0.12, [0, floorY + lowerH / 2, front(sillY) - 0.10], LINER);
  b.box(width, 0.048, 0.22, [0, sillY + 0.01, front(sillY) - 0.14], TRIM);
  b.box(width, ceilY - topY, 0.28, [0, (ceilY + topY) / 2, front(topY) - 0.02], CASE);

  // Side walls with wide panoramic glazing and dark rubber rebates (no merchant bridge wings on pilot).
  for (const s of SIDES) {
    const x = s * w;
    const fLow = front(sillY), fTop = front(topY);
    b.box(0.11, lowerH, aft + fLow, [x, floorY + lowerH / 2, (fLow - aft) / 2], LINER);
    b.box(0.13, ceilY - topY, aft + fTop, [x, (ceilY + topY) / 2, (fTop - aft) / 2], LINER);
    for (const [y, end] of [[sillY, fLow], [topY, fTop]]) {
      b.box(0.14, 0.045, aft + end, [x, y, (end - aft) / 2], GASKET);
    }
    const posts = pilot ? [0.45, -0.85, -aft] : [0.65, -0.65, -1.65, -aft];
    for (const z of posts) b.box(0.095, winH, 0.06, [x, winMid, z], TRIM);
    if (!lite) {
      b.box(0.036, 0.038, aft + fLow - 0.5, [x - s * 0.11, sillY - 0.14, (fLow - aft) / 2], STEEL);
    }
    if (!pilot) {
      const span = Math.max(0.6, spec.B * 0.45 - w);
      b.box(span, 0.14, aft + 1.2, [s * (w + span / 2), floorY - 0.08, (1.2 - aft) / 2], 0x5c625e);
      b.box(0.045, 0.045, aft + 1.2, [s * (w + span), floorY + 0.96, (1.2 - aft) / 2], STEEL);
      if (!lite) {
        for (let z = -aft; z <= 1.2; z += 1.25) b.box(0.045, 0.96, 0.045, [s * (w + span), floorY + 0.48, z], STEEL);
      }
    }
  }

  // Aft bulkhead with wide viewing windows (critical on the trawler for the working deck & gantry).
  b.box(width, lowerH, 0.12, [0, floorY + lowerH / 2, -aft], LINER);
  b.box(width, ceilY - topY + 0.06, 0.16, [0, (ceilY + topY) / 2, -aft], TRIM);
  for (const y of [sillY, topY]) b.box(width, 0.045, 0.12, [0, y, -aft], GASKET);
  for (const s of SIDES) {
    const mx = s * (w * 0.42);
    b.box(0.062, winH, 0.08, [mx, winMid, -aft], GASKET);
    b.box(0.044, winH, 0.05, [mx, winMid, 0.05 - aft], LINER);
  }
  b.box(width + 0.14, 0.10, aft + front(topY) + 0.25, [0, ceilY + 0.05, (front(topY) - aft) / 2], LINER);
  b.box(width, 0.09, aft + front(sillY) + 0.10, [0, floorY - 0.04, (front(sillY) - aft) / 2], PANEL);

  // Compact helm console kept strictly outside camera.near = 1 m (cz >= 1.24).
  const tilt = -0.76;
  const sc = pilot ? 0.68 : 0.86;
  // The displays' lower bezels just clear the desk top (sillY), their casings inside the glass.
  const cz = front(sillY) - 0.20, cy = sillY + 0.012 + sc * (0.31 * Math.cos(tilt) - 0.02 * Math.sin(tilt));
  const deskW = width - 0.06;
  screens.scale.setScalar(sc);
  screens.position.set(0, cy, cz);
  screens.rotation.set(tilt, Math.PI, 0, 'YXZ');
  b.box(deskW, lowerH - 0.04, 0.44, [0, floorY + (lowerH - 0.04) / 2, cz + 0.05], CASE);
  b.box(deskW + 0.02, 0.045, 0.50, [0, sillY - 0.02, cz + 0.04], GASKET);
  for (const s of SIDES) {
    const px = s * FACE_X * sc;
    b.box((FACE_W + 0.084) * sc, (FACE_H + 0.06) * sc, 0.10 * sc, [px, cy + 0.07 * sc * Math.sin(tilt), cz + 0.07 * sc * Math.cos(tilt)], CASE, { rot: [tilt, Math.PI, 0] });
    b.box((FACE_W + 0.03) * sc, (FACE_H + 0.022) * sc, 0.012, [px, cy + 0.008 * Math.sin(tilt), cz + 0.008 * Math.cos(tilt)], GASKET, { rot: [tilt, Math.PI, 0] });
  }
  // Compact helm wheel ahead of the helmsman, between the displays, and twin throttle levers outboard of
  // the radar (z >= 1.12 > near).
  if (pilot) {
    const wheel = new b.THREE.TorusGeometry(0.17, 0.018, 6, 18);
    b.add(wheel, { at: [0, cy - 0.12, cz - 0.12], rot: [0.42, 0, 0], color: GASKET });
    wheel.dispose();
    b.cyl(0.06, 0.14, 0.06, [0, cy - 0.10, cz - 0.06], STEEL, { rot: [Math.PI / 2 + 0.42, 0, 0] });
    for (const dx of [-0.03, 0.03]) {
      b.cyl(0.016, 0.16, 0.016, [-1.12 + dx, sillY + 0.08, cz - 0.02], STEEL, { rot: [-0.25, 0, 0] });
      b.cyl(0.036, 0.036, 0.036, [-1.12 + dx, sillY + 0.16, cz - 0.05], GASKET);
    }
  }
  return { z: frontZ, rake, bottom: sillY + 0.0325, top: topY - 0.0325, halfW: w, bay: mullionStep };
}

// 12 m motor yacht helm station: swept-back raked windscreen frame, compact helm dash with spoked
// stainless steering wheel & throttle levers, slim hardtop brow and open aft cockpit view.
// Kept strictly outside camera.near = 1 m (frontZ = 1.56, w = 1.38) so nothing clips at wide FOV.
function yachtHelm(b, screens, w, aft, lite) {
  const width = w * 2;
  const GRP = 0xe8e9e4, DARK_TRIM = 0x1a2229, CHROME = 0xd4dce0;
  const frontZ = 1.60, rake = -0.22, angle = Math.atan(rake);
  const sillY = -0.74, topY = 0.62, floorY = -1.45, ceilY = 0.78;
  const front = (y) => frontZ + y * rake;
  const frame = (x, y, dx, dy, dz, colour, inset = 0) => {
    b.box(dx, dy, dz, [x, y, front(y) - inset], colour, { rot: [angle, 0, 0] });
  };
  const winH = (topY - sillY) / Math.cos(angle) + 0.06;
  const winMid = (topY + sillY) / 2;

  // Raked-back yacht windscreen frame (slim corner pillars + fine mullions, wide clear centre view).
  for (const s of SIDES) {
    frame(s * w, winMid, 0.075, winH, 0.075, DARK_TRIM);
    frame(s * w, winMid, 0.035, winH, 0.082, CHROME, -0.008);
    frame(s * w * 0.56, winMid, 0.036, winH, 0.042, DARK_TRIM);
  }
  frame(0, sillY, width + 0.06, 0.055, 0.07, DARK_TRIM);
  frame(0, topY, width + 0.08, 0.065, 0.08, DARK_TRIM);
  frame(0, topY + 0.01, width + 0.08, 0.025, 0.085, CHROME);

  // Sleek side coamings, swept side windscreen mullions and open aft hardtop stanchions.
  const lowerH = sillY - floorY;
  for (const s of SIDES) {
    const x = s * w;
    b.box(0.11, lowerH, aft + front(sillY), [x, floorY + lowerH / 2, (front(sillY) - aft) / 2], GRP);
    b.box(0.14, 0.06, aft + front(sillY), [x, sillY, (front(sillY) - aft) / 2], DARK_TRIM);
    b.box(0.065, 0.065, aft + front(topY), [x, topY, (front(topY) - aft) / 2], DARK_TRIM);
    b.box(0.085, ceilY - topY + 0.02, aft + front(topY), [x, (ceilY + topY) / 2, (front(topY) - aft) / 2], GRP);
    b.box(0.065, topY - sillY, 0.085, [x, winMid, -aft], GRP);
    if (!lite) {
      b.box(0.032, 0.032, aft + front(sillY) - 0.3, [x - s * 0.09, sillY - 0.14, (front(sillY) - aft) / 2], CHROME);
    }
  }
  // Open-aft hardtop canopy overhead and teak-toned helm sole beneath (no solid aft wall!).
  b.box(width + 0.14, 0.08, aft + front(topY) + 0.16, [0, ceilY + 0.04, (front(topY) - aft) / 2], GRP);
  b.box(width, 0.08, aft + front(sillY) + 0.08, [0, floorY - 0.04, (front(sillY) - aft) / 2], 0x7b6446);
  b.box(width, lowerH, 0.12, [0, floorY + lowerH / 2, front(sillY) - 0.04], GRP);

  // Compact yacht helm console, repeater binnacle, spoked stainless wheel and twin throttles (all > 1.15 m from eye).
  const tilt = -0.74;
  const sc = 0.64;
  const cz = 1.48, cy = -0.565;
  screens.scale.setScalar(sc);
  screens.position.set(0, cy, cz);
  screens.rotation.set(tilt, Math.PI, 0, 'YXZ');
  b.box(width - 0.08, lowerH - 0.02, 0.44, [0, floorY + (lowerH - 0.02) / 2, cz + 0.08], CASE);
  b.box(width - 0.06, 0.05, 0.50, [0, sillY - 0.01, cz + 0.06], DARK_TRIM);
  for (const s of SIDES) {
    const px = s * FACE_X * sc;
    b.box((FACE_W + 0.08) * sc, (FACE_H + 0.06) * sc, 0.14 * sc, [px, cy + 0.08 * sc * Math.sin(tilt), cz + 0.08 * sc * Math.cos(tilt)], DARK_TRIM, { rot: [tilt, Math.PI, 0] });
  }
  // The wheel ahead of the helmsman between the displays; the throttles outboard of the alarm monitor, clear of its face from the wheel.
  const wx = 0, wy = -0.76, wz = 1.24;
  const rim = new b.THREE.TorusGeometry(0.18, 0.017, 6, 20);
  b.add(rim, { at: [wx, wy, wz], rot: [0.46, 0, 0], color: CHROME });
  rim.dispose();
  b.cyl(0.065, 0.16, 0.065, [wx, wy + 0.02, wz + 0.07], DARK_TRIM, { rot: [Math.PI / 2 + 0.46, 0, 0] });
  if (!lite) {
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5;
      b.box(0.016, 0.175, 0.012, [wx + Math.sin(a) * 0.088, wy + Math.cos(a) * 0.088 * Math.cos(0.46), wz - Math.cos(a) * 0.088 * Math.sin(0.46)],
        CHROME, { rot: [0.46, 0, -a] });
    }
  }
  const tx = -1.2;
  b.box(0.14, 0.06, 0.18, [tx, -0.70, 1.32], DARK_TRIM);
  for (const dx of [-0.032, 0.032]) {
    b.cyl(0.014, 0.16, 0.014, [tx + dx, -0.62, 1.29], CHROME, { rot: [-0.28, 0, 0] });
    b.cyl(0.032, 0.034, 0.032, [tx + dx, -0.54, 1.27], DARK_TRIM);
  }
  return { z: frontZ, rake, bottom: sillY + 0.0275, top: topY - 0.0325, halfW: w, bay: w * 1.12 };
}

/** Ship-fixed interior. Only the console displays' texture changes with the instruments. `chart` is the area's, for the paper one. */
export function buildWheelhouse(THREE, spec, eye, lite, chart = null) {
  const group = new THREE.Group();
  group.name = 'wheelhouse';
  group.position.fromArray(eye);
  const b = createPartBuilder(THREE);
  if (!lite) {
    // Close to, a sharp edge is what says it is drawn: every box has its edges rounded over.
    b.box = (dx, dy, dz, at, color, o = {}) => { const g = roundedBox(THREE, dx, dy, dz); b.add(g, { ...o, at, color }); g.dispose(); };
  }
  const { type } = spec;
  const yacht = type === 'motorboat', pilot = type === 'pilot', trawler = type === 'trawler';
  const w = yacht ? 1.38 : pilot ? 1.54 : trawler ? 2.45 : Math.min(4.3, spec.B * 0.29);
  const aft = yacht ? 1.95 : pilot ? 2.25 : trawler ? 2.55 : type === 'tug' ? 2.72 : 3.68;
  const instruments = consoleDisplays(THREE, lite);
  // The forward windows' pane (metres in the cabin; +z ahead): where rain and wipers show (js/weather3d.js).
  let glass, fit = null;
  if (yacht) {
    glass = yachtHelm(b, instruments.mesh, w, aft, lite);
  } else if (pilot || trawler) {
    glass = compactCabin(b, instruments.mesh, spec, w, aft, lite);
  } else {
    const wingBeam = type === 'cruise' ? spec.B + 4.4 : spec.B;
    glass = glazing(b, w, aft, lite);
    for (const side of SIDES) wing(b, side, w, aft, wingBeam, lite);
    const drop = type === 'ferry' ? 0.008 : -0.026;
    consoleDesk(b, instruments.mesh, w, drop, lite);
    if (!lite) fit = fitOut(b, { w, aft, desk: -0.67 - drop });
  }
  // The overhead repeaters and the console's gyro, telegraph, VHF, poster and alarm monitor (js/bridge-gauges.js): the centre unit
  // in the console's frame, between and beside its displays, the poster on its front under the rail (or the wheel);
  // the overhead one hung ahead of her eye, square on to it. (The motor yacht's under her low hardtop, on short hangers.)
  instruments.mesh.updateMatrix();
  const foot = yacht ? [-1.09, 1.34] : pilot ? [-0.96, 1.128] : trawler ? [-0.95, 1.306] : [-1.0, 1.205];
  const gauges = bridgeGauges(THREE, lite, { desk: instruments.mesh.matrix, foot, ...(yacht ? { rod: 0.36 } : {}), ...(yacht || pilot || trawler ? { monitor: ALARM_MONITOR_SMALL } : {}) });
  instruments.mesh.add(gauges.centre);
  const hang = yacht ? [0.43, 1.3, 0.62] : pilot ? [0.44, 1.42, 0.82] : trawler ? [0.48, 1.62, 0.92] : [0.5, 1.74, 1];
  gauges.overhead.position.set(0, hang[0], hang[1]);
  gauges.overhead.rotation.set(Math.atan2(hang[0], hang[1]), Math.PI, 0, 'YXZ');
  gauges.overhead.scale.setScalar(hang[2]);
  const { paint } = b.finish();
  // Lite FX bakes a diffuse skylight into the paint, with its falloff under the sill and the deckhead; Full FX
  // has the light in the shader (js/cabin-light.js).
  const { color, position, normal } = paint.attributes;
  for (let i = 0; lite && i < color.count; i++) {
    const y = position.getY(i);
    const shade = (0.66 + 0.33 * normal.getY(i) + 0.14 * normal.getX(i)) *
      (0.52 + 0.48 * Math.max(0, 1 - Math.abs(y + 0.25) / 1.4));
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade);
  }
  if (!lite) {
    const tint = new THREE.Color(), made = new Map(MADE_OF.map(([hex, kind]) => { tint.set(hex); return [`${tint.r.toFixed(4)},${tint.g.toFixed(4)},${tint.b.toFixed(4)}`, KIND[kind]]; }));
    paint.setAttribute('aKind', new THREE.Float32BufferAttribute(Float32Array.from({ length: color.count }, (_, i) => made.get(`${color.getX(i).toFixed(4)},${color.getY(i).toFixed(4)},${color.getZ(i).toFixed(4)}`) ?? KIND.paint), 1));
  }
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  const night = new THREE.Color(0x242838), dusk = new THREE.Color(0xa294a4), day = new THREE.Color(0xf7fcff);
  const merchant = !(yacht || pilot || trawler), tableAt = [w - 1.15, 0.55 - aft];
  const shared = lite ? null : cabinUniforms(THREE, {
    glass, aft,
    ...(merchant ? { lamp: [tableAt[0], 0.15, tableAt[1], 1] } : { sill: glass.bottom, head: glass.top, desk: [glass.bottom - 0.02, glass.z - 0.55, glass.bottom + 0.1, glass.z - 0.35] })
  });
  /**
   * Puts something in the cabin's light (Full FX) and depth: `mesh`, a textured model going into it where it now stands,
   * with its own relief from `maps`, or one that says itself what it is made of (`says`: it has `aKind`); or (null) what
   * is built in the cabin's frame, which does too.
   */
  function dress(mesh, material, maps = null, says = !mesh) {
    if (lite) return cabinDepth(material);
    mesh?.updateMatrix();
    return cabinLit(THREE, material, shared, mesh ? mesh.matrix : null, says ? {} : { kind: KIND.model, maps });
  }
  dress(null, material);
  // Everything else hung in it: the displays, the repeaters and their casings.
  const own = (o) => { for (const m of [o.material].flat()) if (m) cabinDepth(m); };
  instruments.mesh.traverse(own);
  gauges.overhead.traverse(own);
  // The repeaters' casings in the cabin's light, each where it hangs.
  const cases = [];
  if (!lite) {
    group.add(gauges.overhead, instruments.mesh);
    const home = group.position.clone();
    group.position.set(0, 0, 0);
    group.updateMatrixWorld(true);
    for (const o of [gauges.overhead, gauges.centre]) o.traverse((m) => {
      if (!m.isMesh || m.material !== gauges.casing) return;
      m.material = cabinLit(THREE, new THREE.MeshBasicMaterial({ color: CASE, toneMapped: false, fog: false }), shared, m.matrixWorld.clone(), { kind: KIND.plastic });
      cases.push(m.material);
    });
    group.position.copy(home);
  }
  group.add(new THREE.Mesh(paint, material), instruments.mesh);
  // The lettered things on their one painted sheet, and the lamps, which shine by themselves.
  const sheet = fit ? new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: SHEET.size * SHARP, height: SHEET.size * SHARP })) : null;
  let lamps = null, letters = null;
  if (fit) {
    paintSheet(sheet.image.getContext('2d'), chart);
    sheet.colorSpace = THREE.SRGBColorSpace;
    sheet.anisotropy = 8;
    letters = dress(null, new THREE.MeshBasicMaterial({ map: sheet, vertexColors: true, toneMapped: false, fog: false }));
    lamps = cabinDepth(new THREE.MeshBasicMaterial({ map: sheet, vertexColors: true, toneMapped: false, fog: false }));
    const mesh = new THREE.Mesh(fit.lit, letters), glow = new THREE.Mesh(fit.lamps, lamps);
    mesh.name = 'cabin-letters';
    glow.name = 'cabin-lamps';
    group.add(mesh, glow);
  }
  group.add(gauges.overhead);
  const props = [], toCabin = new THREE.Matrix4();
  return {
    group,
    /** The console's displays (js/console-displays.js): a close-up paints the one looked at in detail. */
    instruments,
    /** The overhead repeaters and the console's gyro and telegraph (js/bridge-gauges.js). */
    gauges,
    glass: Object.freeze(glass),
    get props() { return props.length; },
    /**
     * The furniture, in the cabin's light: the steering stand behind the conning position, two chairs, the
     * telegraph to starboard and the chart table aft to port (the overhead repeaters are live: js/bridge-gauges.js).
     * They come from the library (`models`, js/models3d.js), which builds them (js/cabin-devices.js) or loads them.
     */
    furnish(models) {
      if (lite || props.length || yacht) return;
      const floor = pilot ? -1.48 : -1.65;
      const side = Math.min(w - 0.9, 2.3);
      const place = pilot ? [
        ['helm_stand', 0, floor, -1.15, Math.PI]
      ] : trawler ? [
        ['helm_stand', 0, floor, -0.85, Math.PI],
        ['bridge_chair', 1.15, floor, 0.25, 0],
        ['bridge_chair', -1.15, floor, 0.25, 0],
        ['engine_telegraph', -1.65, floor, 0.55, Math.PI],
        ['chart_table', w - 1.05, floor, 0.55 - aft, 0]
      ] : [
        ['helm_stand', 0, floor, -0.8, Math.PI],
        ['bridge_chair', 1.3, floor, 0.45, 0],
        ['bridge_chair', -1.3, floor, 0.45, 0],
        ['engine_telegraph', -side, floor, 0.8, Math.PI],
        ['chart_table', w - 1.15, floor, 0.55 - aft, 0]
      ];
      for (const [key, x, y, z, rot] of place) {
        const m = models.get(key);
        if (!m) continue;
        const mesh = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ map: m.material.map ?? null, vertexColors: !!m.built, toneMapped: false, fog: false }));
        mesh.name = `prop-${key}`;
        mesh.position.set(x, y, z);
        mesh.rotation.y = rot;
        dress(mesh, mesh.material, m.material, !!m.built);
        // Its shade on the deck round it.
        const spread = key === 'chart_table' ? 1.15 : key === 'bridge_chair' ? 0.6 : 0.52;
        shared.uCabStand.value[Math.min(4, props.length)].set(x, z, spread, key === 'bridge_chair' ? 0.45 : 0.6);
        group.add(mesh);
        props.push(mesh);
      }
    },
    /** The cabin's light and depth for something laid in it later (js/sextant3d.js). */
    dress,
    /**
     * `t` is the day (1) or night (0), `feed` gives the console displays the stations' pictures
     * (js/console-displays.js), `sun` what falls in: { dir (in the world), color, dull }, and the sky's `horizon` and `zenith`.
     */
    update(t, ship, elapsed, feed, sun = null) {
      if (lite) material.color.copy(night).lerp(day, t);
      else {
        // Dimmed for a dark bridge.
        lamps?.color.setScalar(0.34 + 0.66 * t);
        const sky = shared.uCabSky.value;
        if (t < 0.5) sky.copy(night).lerp(dusk, t * 2); else sky.copy(dusk).lerp(day, t * 2 - 1);
        sky.multiplyScalar(1 - 0.25 * (sun?.dull ?? 0) * t);
        if (sun) {
          shared.uCabSun.value.copy(sun.dir).transformDirection(toCabin.copy(group.matrixWorld).invert());
          shared.uCabHorizon.value.copy(sun.horizon);
          shared.uCabZenith.value.copy(sun.zenith);
          shared.uCabSunCol.value.copy(sun.color).multiplyScalar(0.05 + 1.05 * Math.min(1, t * 2));
        }
        const dark = 1 - Math.min(1, t / 0.45);
        shared.uCabGlow.value.set(0.16 * dark, 0.10 * dark, 0.10 * dark);
      }
      instruments.update(t, ship, elapsed, feed);
      gauges.update(t, ship, elapsed, feed);
    },
    dispose() {
      paint.dispose(); material.dispose(); instruments.dispose(); gauges.dispose();
      for (const x of [fit?.lit, fit?.lamps, letters, lamps, sheet, ...cases]) x?.dispose();
      for (const p of props) p.material.dispose();
      group.removeFromParent();
    }
  };
}
