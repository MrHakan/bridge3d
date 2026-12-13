/* Enclosed wheelhouse. Metres from the conning position; +x port, +z ahead.
   The panes are openings, not tinted quads over the lookout's view. */
import { createPartBuilder } from './colreg/ship-models.js';
import { KN } from './colreg/sim-core.js';

const SIDES = [-1, 1];
const GASKET = 0x141b20, EDGE = 0x889399, LINER = 0x68747a, TRIM = 0x37444c;
const PANEL = 0x222c32, CASE = 0x424f56, STEEL = 0xb0b9b8;

// A single tilted faceplate. Keep these repeaters in step with conning, even
// when the exercise is paused or sped up. No simulated targets or alarms.
function repeaters(THREE, lite) {
  const canvas = document.createElement('canvas');
  canvas.width = lite ? 768 : 1536;
  canvas.height = canvas.width / 8;
  const c = canvas.getContext('2d');
  if (lite) c.scale(0.5, 0.5);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
  // Two banks on one texture, leaving a clear sightline down the centre.
  const face = new THREE.BufferGeometry();
  face.setAttribute('position', new THREE.Float32BufferAttribute([
    -1.52, 0.14, 0, -1.52, -0.14, 0, -0.44, 0.14, 0, -0.44, -0.14, 0,
    0.44, 0.14, 0, 0.44, -0.14, 0, 1.52, 0.14, 0, 1.52, -0.14, 0
  ], 3));
  face.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 0, 0, 0.5, 1, 0.5, 0, 0.5, 1, 0.5, 0, 1, 1, 1, 0], 2));
  face.setIndex([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7]);
  const mesh = new THREE.Mesh(face, material);
  let previous = '', next = 0;
  function update(day, ship, time) {
    if (time < next) return;
    next = time + (lite ? 0.4 : 0.2);
    const heading = (Math.round(ship.heading * 10) % 3600 / 10).toFixed(1).padStart(5, '0');
    const speed = (ship.speed / KN).toFixed(1), rudder = Math.round(ship.rudder);
    const key = `${heading}:${speed}:${rudder}:${day > 0.45}`;
    if (key === previous) return;
    previous = key;
    const night = day <= 0.45;
    const ink = night ? '#a54926' : '#cad7d6', label = night ? '#6e341f' : '#92a2a8';
    const rect = (x, y, w, h, colour) => { c.fillStyle = colour; c.fillRect(x, y, w, h); };
    const text = (x, y, str, size, colour) => {
      c.font = `bold ${size}px monospace`; c.fillStyle = colour; c.textAlign = 'center'; c.fillText(str, x, y);
    };
    rect(0, 0, 1536, 192, night ? '#05070a' : '#11181e');
    for (let i = 0; i < 6; i++) {
      const x = i * 256;
      rect(x + 5, 4, 246, 184, night ? '#0a0b0e' : '#303c43');
      rect(x + 7, 6, 242, 2, night ? '#141319' : '#59666d');
      for (const dx of [16, 240]) for (const y of [17, 175]) {
        rect(x + dx - 3, y - 3, 6, 6, night ? '#17191b' : '#758187');
        rect(x + dx - 3, y, 6, 1, '#090b0c');
      }
      text(x + 128, 26, ['WIPER CONTROL', 'SPEED LOG   /   kn', 'GYRO   /   HDG', 'RUDDER ANGLE', 'NAV LIGHTS', 'PANEL DIMMER'][i], 15, label);
      if (i === 1 || i === 2) {
        rect(x + 25, 37, 206, 85, '#03090d');
        text(x + 128, 100, i === 1 ? speed : heading + '°', 48, night ? ink : '#90e3c6');
      } else if (i === 3) {
        rect(x + 25, 37, 206, 85, '#03090d');
        for (let a = -35; a <= 35; a += 5) rect(x + 127 + a * 2.6, 52, 2, a % 10 ? 8 : 14, night ? label : a < 0 ? '#e06650' : '#63c28d');
        rect(x + 126 + rudder * 2.6, 50, 4, 24, ink);
        text(x + 128, 108, `${Math.abs(rudder)}° ${rudder < 0 ? 'P' : rudder > 0 ? 'S' : 'MID'}`, 30, ink);
      } else {
        for (let j = 0; j < 4; j++) {
          const u = x + 47 + j * 54;
          rect(u - 20, 44, 40, 47, '#080d10');
          rect(u - 17, 47, 34, 38, night ? '#21130d' : '#45565e');
          rect(u - 10, 53, 20, 4, ink);
          text(u, 111, ['PORT', 'CTR', 'STBD', 'AFT'][j], 11, label);
        }
      }
      for (let j = 0; j < 6; j++) rect(x + 29 + j * 34, 140, 26, 25, night ? '#121214' : '#172129');
    }
    map.needsUpdate = true;
  }
  return { mesh, update, dispose() { mesh.geometry.dispose(); material.dispose(); map.dispose(); } };
}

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
  b.box(width, 0.88, 0.14, [0, -1.3, -aft], LINER);
  b.box(width, 0.41, 0.2, [0, 0.85, -aft], TRIM);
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
  b.box(width + 0.16, 0.12, aft + 2.42, [0, 1.04, (2.24 - aft) / 2], LINER);
  b.box(width, 0.1, aft + 2.2, [0, -1.7, (2 - aft) / 2], PANEL);
  if (!lite) {
    for (let z = -aft + 0.5; z < 2; z += 0.66) b.box(width, 0.013, 0.023, [0, 0.98, z], TRIM);
    for (const s of SIDES) {
      for (let x = 0.86; x < w; x += 1.72) b.box(0.03, 0.025, aft + 2, [s * x, 0.97, (2 - aft) / 2], TRIM);
      b.box(1.18, 0.05, 0.34, [s * (w - 1.1), 0.958, -0.5], CASE);
      b.box(1.1, 0.018, 0.26, [s * (w - 1.1), 0.927, -0.5], EDGE);
    }
  }
}

function wing(b, side, w, aft, beam, lite) {
  const box = (dx, dy, dz, x, y, z, c) => b.box(dx, dy, dz, [x * side, y, z], c);
  // Glazed sliding door abaft the beam. The jambs continue down to the track.
  box(0.13, 0.95, aft + 1.88, w, -1.33, (1.88 - aft) / 2, LINER);
  box(0.15, 0.34, aft + 2.32, w, 0.858, (2.32 - aft) / 2, LINER);
  // Match the sill and lintel to the rake at the two different heights.
  for (const y of [0.682, -0.85]) {
    const end = 2.06 + y * 0.225;
    box(0.17, 0.047, aft + end, w, y, (end - aft) / 2, GASKET);
  }
  for (const z of [1.06, -0.78, -2, -aft]) box(0.125, 1.54, 0.068, w, -0.08, z, TRIM);
  box(0.18, 0.12, 1.5, w - 0.085, 0.76, -1.39, TRIM);
  box(0.13, 1.04, 1.2, w - 0.09, -1.184, -1.39, CASE);
  box(0.036, 0.8, 1, w - 0.17, -1.2, -1.39, LINER);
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
  const plate = (x, width, height, depth, inset, colour) => {
    b.box(width, height, depth, [x, y + inset * Math.sin(tilt), z + inset * Math.cos(tilt)], colour, { rot: [tilt, Math.PI, 0] });
  };
  screens.position.set(0, y, z);
  screens.rotation.set(tilt, Math.PI, 0, 'YXZ');
  b.box(w * 2 - 0.4, 0.83, 0.64, [0, -1.3, 1.53], CASE);
  b.box(w * 2 - 0.36, 0.05, 0.75, [0, -0.873, 1.51], GASKET);
  for (const s of SIDES) {
    plate(s * 0.98, 1.164, 0.341, 0.19, 0.108, CASE);
    plate(s * 0.98, 1.11, 0.303, 0.013, 0.007, GASKET);
    b.box(1.178, 0.019, 0.113, [s * 0.98, y + 0.12, 1.69], PANEL);
    plate(s * 2, 0.83, 0.45, 0.18, 0.104, TRIM);
    plate(s * 2, 0.775, 0.406, 0.02, 0.01, GASKET);
    plate(s * 2, 0.73, 0.37, 0.01, -0.006, PANEL);
    if (lite) continue;
    for (let i = 0; i < 6; i++) {
      const x = s * (1.7 + i * 0.115);
      b.cyl(0.065, 0.052, 0.065, [x, y + 0.097, z + 0.045], GASKET, { rot: [0.8, Math.PI, 0] });
      b.box(0.049, 0.018, 0.021, [x, y + 0.138, z + 0.106], i === 0 ? 0x994231 : EDGE, { rot: [tilt, Math.PI, 0] });
      b.box(0.076, 0.018, 0.007, [x, y + 0.028, z + 0.006], TRIM, { rot: [tilt, Math.PI, 0] });
      for (let j = 0; j < 3; j++) {
        const t = 0.075 * j + 0.033;
        b.box(0.073, 0.047, 0.026, [x, y - t * Math.cos(tilt) + 0.019, z + t * Math.sin(tilt) - 0.019],
          j ? CASE : TRIM, { rot: [tilt, Math.PI, 0] });
      }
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
  const cz = front(sillY) - 0.18, cy = sillY + 0.12;
  const deskW = width - 0.06;
  screens.scale.setScalar(sc);
  screens.position.set(0, cy, cz);
  screens.rotation.set(tilt, Math.PI, 0, 'YXZ');
  b.box(deskW, lowerH - 0.04, 0.44, [0, floorY + (lowerH - 0.04) / 2, cz + 0.05], CASE);
  b.box(deskW + 0.02, 0.045, 0.50, [0, sillY - 0.02, cz + 0.04], GASKET);
  for (const s of SIDES) {
    const px = s * 0.98 * sc;
    b.box(1.164 * sc, 0.341 * sc, 0.16 * sc, [px, cy + 0.10 * sc * Math.sin(tilt), cz + 0.10 * sc * Math.cos(tilt)], CASE, { rot: [tilt, Math.PI, 0] });
    b.box(1.11 * sc, 0.303 * sc, 0.012, [px, cy + 0.008 * Math.sin(tilt), cz + 0.008 * Math.cos(tilt)], GASKET, { rot: [tilt, Math.PI, 0] });
  }
  // Compact helm wheel and twin throttle levers on the pilot launch dash (z >= 1.12 > near).
  if (pilot) {
    const wheel = new b.THREE.TorusGeometry(0.17, 0.018, 6, 18);
    b.add(wheel, { at: [-0.40, cy - 0.12, cz - 0.12], rot: [0.42, 0, 0], color: GASKET });
    wheel.dispose();
    b.cyl(0.06, 0.14, 0.06, [-0.40, cy - 0.10, cz - 0.06], STEEL, { rot: [Math.PI / 2 + 0.42, 0, 0] });
    for (const dx of [-0.03, 0.03]) {
      b.cyl(0.016, 0.16, 0.016, [-0.10 + dx, cy + 0.06, cz - 0.02], STEEL, { rot: [-0.25, 0, 0] });
      b.cyl(0.036, 0.036, 0.036, [-0.10 + dx, cy + 0.14, cz - 0.05], GASKET);
    }
  }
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
  const sc = 0.56;
  const cz = 1.48, cy = -0.62;
  screens.scale.setScalar(sc);
  screens.position.set(0, cy, cz);
  screens.rotation.set(tilt, Math.PI, 0, 'YXZ');
  b.box(width - 0.08, lowerH - 0.02, 0.44, [0, floorY + (lowerH - 0.02) / 2, cz + 0.08], CASE);
  b.box(width - 0.06, 0.05, 0.50, [0, sillY - 0.01, cz + 0.06], DARK_TRIM);
  for (const s of SIDES) {
    const px = s * 0.98 * sc;
    b.box(1.16 * sc, 0.34 * sc, 0.14 * sc, [px, cy + 0.08 * sc * Math.sin(tilt), cz + 0.08 * sc * Math.cos(tilt)], DARK_TRIM, { rot: [tilt, Math.PI, 0] });
  }
  const wx = -0.34, wy = -0.76, wz = 1.24;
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
  b.box(0.14, 0.06, 0.18, [-0.66, -0.70, 1.32], DARK_TRIM);
  for (const dx of [-0.032, 0.032]) {
    b.cyl(0.014, 0.16, 0.014, [-0.66 + dx, -0.62, 1.29], CHROME, { rot: [-0.28, 0, 0] });
    b.cyl(0.032, 0.034, 0.032, [-0.66 + dx, -0.54, 1.27], DARK_TRIM);
  }
}

/** Ship-fixed interior. Only the repeater texture changes with the instruments. */
export function buildWheelhouse(THREE, spec, eye, lite) {
  const group = new THREE.Group();
  group.name = 'wheelhouse';
  group.position.fromArray(eye);
  const b = createPartBuilder(THREE);
  const { type } = spec;
  const yacht = type === 'motorboat', pilot = type === 'pilot', trawler = type === 'trawler';
  const w = yacht ? 1.38 : pilot ? 1.54 : trawler ? 2.45 : Math.min(4.3, spec.B * 0.29);
  const aft = yacht ? 1.95 : pilot ? 2.25 : trawler ? 2.55 : type === 'tug' ? 2.72 : 3.68;
  const instruments = repeaters(THREE, lite);
  if (yacht) {
    yachtHelm(b, instruments.mesh, w, aft, lite);
  } else if (pilot || trawler) {
    compactCabin(b, instruments.mesh, spec, w, aft, lite);
  } else {
    const wingBeam = type === 'cruise' ? spec.B + 4.4 : spec.B;
    glazing(b, w, aft, lite);
    for (const side of SIDES) wing(b, side, w, aft, wingBeam, lite);
    consoleDesk(b, instruments.mesh, w, type === 'ferry' ? 0.008 : -0.026, lite);
  }
  const { paint } = b.finish();
  // Bake diffuse skylight, including the falloff under the sill and deckhead.
  // Outside sun directions must not light up a shaded console at night.
  const { color, position, normal } = paint.attributes;
  for (let i = 0; i < color.count; i++) {
    const y = position.getY(i);
    const shade = (0.66 + 0.33 * normal.getY(i) + 0.14 * normal.getX(i)) *
      (0.52 + 0.48 * Math.max(0, 1 - Math.abs(y + 0.25) / 1.4));
    color.setXYZ(i, color.getX(i) * shade, color.getY(i) * shade, color.getZ(i) * shade);
  }
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
  const night = new THREE.Color(0x242838), day = new THREE.Color(0xf7fcff);
  group.add(new THREE.Mesh(paint, material), instruments.mesh);
  const props = [];
  return {
    group,
    get props() { return props.length; },
    /**
     * Textured furniture from the model library (models3d.js), unlit like the cabin and
     * tinted with it: the steering stand behind the conning position, two chairs, the
     * telegraph to starboard, the chart table aft to port and the overhead repeaters.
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
        ['chart_table', w - 1.05, floor, 0.55 - aft, 0],
        ['overhead_panel', 0, 0.68, 1.62, Math.PI]
      ] : [
        ['helm_stand', 0, floor, -0.8, Math.PI],
        ['bridge_chair', 1.3, floor, 0.45, 0],
        ['bridge_chair', -1.3, floor, 0.45, 0],
        ['engine_telegraph', -side, floor, 0.8, Math.PI],
        ['chart_table', w - 1.15, floor, 0.55 - aft, 0],
        ['overhead_panel', 0, 0.58, 1.82, Math.PI]
      ];
      for (const [key, x, y, z, rot] of place) {
        const m = models.get(key);
        if (!m) continue;
        const mat = new THREE.MeshBasicMaterial({ map: m.material.map ?? null, toneMapped: false, fog: false });
        mat.color.copy(material.color);
        const mesh = new THREE.Mesh(m.geometry, mat);
        mesh.name = `prop-${key}`;
        mesh.position.set(x, y, z);
        mesh.rotation.y = rot;
        group.add(mesh);
        props.push(mesh);
      }
    },
    update(t, ship, elapsed) {
      material.color.copy(night).lerp(day, t);
      for (const p of props) p.material.color.copy(material.color);
      instruments.update(t, ship, elapsed);
    },
    dispose() {
      paint.dispose(); material.dispose(); instruments.dispose();
      for (const p of props) p.material.dispose();
      group.removeFromParent();
    }
  };
}
