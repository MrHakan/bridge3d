/* Near-field deck seen by the lookout. Use colreg3d's loft and coordinate
   system, but fit out the ship for viewing from metres rather than miles. */
import { createPartBuilder, hullGeometry, hullDeckAt, hullHalfBreadthAt } from './colreg/ship-models.js';
import { mulberry32 } from './colreg/sim-core.js';

const SIDES = [-1, 1];
const WHITE = 0xe1e2d8, STEEL = 0x77878a, DARK = 0x253439, RUBBER = 0x151d21;
const OCHRE = 0xd29842, SAFETY = 0xf2c253, GREEN = 0x346b60, RED = 0x894536;
const AXLE = { rot: [0, 0, Math.PI / 2] };

// A square-section member on the line pq (local Y along the member).
function beam(b, p, q, width, colour, depth = width) {
  const x = q[0] - p[0], y = q[1] - p[1], z = q[2] - p[2];
  b.box(width, Math.hypot(x, y, z), depth, [p[0] + x / 2, p[1] + y / 2, p[2] + z / 2], colour,
    { rot: [Math.atan2(Math.hypot(x, z), y), Math.atan2(x, z), 0] });
}

function shell(b, spec, lite) {
  const { type, L, B, D } = spec;
  const tug = type === 'tug', ferry = type === 'ferry', coaster = type === 'coaster';
  const h = {
    ...spec, bow: tug ? 0.36 : coaster || ferry ? 0.2 : 0.17, stern: tug ? 0.26 : coaster || ferry ? 0.12 : 0.1,
    fine: tug ? 1.6 : ferry ? 1.8 : 2, flare: ferry ? 1.3 : 1.4, rake: tug ? 0.05 : ferry ? 0.03 : 0.025,
    transom: tug ? 0.82 : ferry ? 0.85 : coaster ? 0.75 : 0.78, overhang: tug || ferry ? 0.02 : 0.03,
    sheerFwd: D * (tug ? 0.45 : ferry ? 0.1 : coaster ? 0.2 : 0.12), sheerAft: tug || ferry ? 0 : D * 0.02,
    bulwark: tug ? 0.9 : ferry ? 1 : 1.2, stations: lite ? 32 : 64,
    colors: { top: 0x233646, deck: coaster || tug || type === 'tanker' ? GREEN : RED }
  };
  const hull = hullGeometry(b.THREE, h);
  b.add(hull);
  hull.dispose();
  const deck = (z) => hullDeckAt(h, z);
  // Follow the actual loft stations: the top edge is raked forward of the
  // waterline station used by hullDeckAt and hullHalfBreadthAt.
  for (const side of SIDES) {
    let prev;
    for (let i = 0; i <= h.stations; i++) {
      const u = i / h.stations;
      const z = L * (h.overhang - 0.5 + u * (1 - h.rake - h.overhang));
      const r = Math.max(0, (u - 1 + h.bow) / h.bow), a = Math.max(0, 1 - u / h.stern);
      const topZ = z + L * (h.rake * r * r * (3 - 2 * r) - h.overhang * a * a * (3 - 2 * a));
      const x = side * hullHalfBreadthAt(h, z), y = deck(z) + h.bulwark;
      const p = [x, y, topZ];
      if (prev) {
        beam(b, prev, p, 0.19, tug ? SAFETY : WHITE, 0.088);
        if (!lite || u > 0.7) {
          const lift = ([px, py, pz]) => [px, py + 0.37, pz];
          beam(b, lift(prev), lift(p), 0.043, WHITE);
          beam(b, p, lift(p), 0.043, WHITE);
        }
        if (tug && u > 0.76) {
          const edge = ([px, py, pz]) => [px + side * 0.28, py - 0.46, pz];
          beam(b, edge(prev), edge(p), 0.6, RUBBER, 0.7);
        }
      }
      if (!lite && u > 0.2 && i < h.stations) {
        beam(b, [x - side * 0.32, deck(z), topZ], p, 0.09, STEEL, 0.17);
        if (u < 0.8) b.box(0.085, 0.04, L / h.stations, [side * (B / 2 - 1), deck(z) + 0.045, z], SAFETY);
      }
      prev = p;
    }
  }
  return deck;
}

function drum(b, x, y, z, size, colour, lite) {
  const cyl = (offset, d, length, c) => b.cyl(d * size, length * size, d * size, [x + offset * size, y, z], c, AXLE);
  cyl(0, 0.32, 2.54, DARK);
  cyl(0, 0.86, 1.5, 0x837965);
  for (const s of SIDES) {
    cyl(s * 0.77, 1.31, 0.095, colour);
    cyl(s * 1.13, 0.61, 0.36, STEEL);
    b.box(0.16 * size, 0.95 * size, size, [x + s * 0.92 * size, y - size * 0.35, z], colour);
  }
  if (!lite) for (let i = -3; i <= 3; i++) cyl(i * 0.19, 0.9, 0.1, 0xb5a17c);
}

function forecastle(b, spec, deck, lite) {
  const { B, L, type } = spec;
  const tug = type === 'tug', ferry = type === 'ferry';
  const size = Math.min(1.38, B / 17), z = L * (tug ? 0.36 : 0.419);
  const y = deck(z) + 0.09;
  // Raised forecastle landing, twin windlasses and cable runs to the hawse.
  const width = B * (tug ? 0.58 : 0.65);
  b.box(width, 0.65, L * 0.078, [0, y - 0.04, z], tug || ferry ? GREEN : RED);
  for (const s of SIDES) {
    const x = s * width * 0.258;
    if (!tug) {
      drum(b, x, y + 0.99 * size, z, size, GREEN, lite);
      const end = [x * 0.78, deck(L * 0.465) + 0.28, L * 0.465];
      beam(b, [x, y + 0.46, z], end, 0.18 * size, DARK);
      b.cyl(1.05 * size, 0.22, 1.05 * size, end, STEEL);
      b.cyl(0.72 * size, 0.25, 0.72 * size, end, RUBBER);
    }
    const mx = s * B * (tug ? 0.285 : 0.366), mz = z - L * 0.032;
    b.box(1.9 * size, 0.29, 0.96 * size, [mx, deck(mz) + 0.15, mz], DARK);
    for (const k of SIDES) {
      const at = mx + k * 0.46 * size;
      b.cyl(0.48 * size, size, 0.48 * size, [at, deck(mz) + size * 0.56, mz], DARK);
      b.cyl(0.61 * size, 0.1, 0.61 * size, [at, deck(mz) + size * 1.1, mz], SAFETY);
    }
    if (ferry) {
      // Bow visor hinges, hydraulic rams and inboard safety rails.
      const px = s * B * 0.37;
      b.box(1.38, 1.95, 4.6, [px, y + 0.84, z - 6], WHITE);
      b.cyl(1.44, 1.7, 1.44, [px, y + 1.65, z - 4], STEEL, AXLE);
      beam(b, [px, y + 1.9, z - 4], [px, y + 0.5, z - 9], 0.39, OCHRE);
      beam(b, [s * width / 2, y + 1.36, z - 5], [s * width / 2, y + 1.36, z + 2], 0.07, WHITE);
      for (let k = -5; k <= 2; k++) b.box(0.065, 1.32, 0.065, [s * width / 2, y + 0.7, z + k], WHITE);
    }
  }
  if (tug) {
    drum(b, 0, y + 1.04, z - 0.57, 1.02, OCHRE, lite);
    const f = z + 1.82, base = deck(f);
    for (const s of SIDES) {
      const x = s * 0.89;
      b.cyl(0.41, 1.75, 0.41, [x, base + 0.79, f], DARK);
      b.cyl(0.56, 0.14, 0.56, [x, base + 0.07, f], STEEL);
      b.cyl(0.48, 0.21, 0.48, [x, base + 1.65, f], DARK, AXLE);
      if (!lite) {
        b.cyl(0.43, 0.093, 0.43, [x, base + 1.29, f], OCHRE);
        b.cyl(0.52, 0.69, 0.52, [s * 1.79, base + 0.19, f - 0.28], STEEL);
        b.cyl(0.68, 0.12, 0.68, [s * 1.79, base + 0.58, f - 0.28], DARK);
      }
    }
    b.cyl(0.38, 1.7, 0.38, [0, base + 1.65, f], SAFETY, AXLE);
    b.cyl(0.28, 1.7, 0.28, [0, base + 0.66, f], STEEL, AXLE);
    beam(b, [0, y + 1.42, z - 0.57], [0, base + 0.86, f], 0.115, 0xb39970);
  }
}

function foremast(b, spec, mounts, deck, lite) {
  // The tug's mast is on the roof; the ferry's catalogue light is at the
  // eye itself. Put the ferry's bow post at the forward anchor station.
  const tug = spec.type === 'tug', ferry = spec.type === 'ferry';
  const [, lightY, lightZ] = mounts.mastheadFwd;
  const z = ferry ? mounts.anchorFwd[2] : lightZ;
  const base = tug ? mounts.eye[1] + 1 : deck(z), top = ferry ? lightY - 0.9 : lightY;
  const radius = tug ? 0.12 : ferry ? 0.16 : 0.235;
  b.taper(radius * 0.46, radius, top - base, [0, (top + base) / 2, z], WHITE);
  b.cyl(radius * 4, 1.2, radius * 4, [0, base + 0.6, z], STEEL);
  for (const dy of [0, -1.48]) {
    b.box(dy ? 3.25 : 0.58, 0.105, 0.61, [0, top + dy - 0.17, z], WHITE);
    // The forward-facing lanterns are screened on the bridge side.
    for (const x of dy ? [-1.47, 1.47] : [0]) {
      b.cyl(0.26, 0.39, 0.26, [x, top + dy, z], DARK);
      b.cyl(0.27, 0.14, 0.27, [x, top + dy + 0.02, z + 0.058], 0xffe2a6);
    }
  }
  if (lite || tug) return;
  for (const s of SIDES) {
    beam(b, [s * 1.42, top - 1.65, z], [0, top - 2.62, z], 0.065, WHITE);
    beam(b, [s * spec.B * 0.22, base + 0.25, z - 3], [0, top - 2.2, z], 0.031, STEEL);
    b.box(0.041, top - base - 1.5, 0.042, [s * 0.205, (top + base - 1.5) / 2, z - radius], DARK);
  }
  for (let y = base + 0.5; y < top - 1.5; y += 0.36) b.box(0.43, 0.036, 0.042, [0, y, z - radius], STEEL);
}

function crane(b, x, y, z, lite) {
  const base = y + 4.65;
  b.taper(0.93, 1.17, 4.9, [x, y + 2.45, z], WHITE);
  b.cyl(2.42, 0.46, 2.42, [x, base, z], DARK);
  b.cyl(2.56, 0.19, 2.56, [x, base + 0.29, z], OCHRE);
  b.box(2.24, 2.53, 3.28, [x, base + 1.62, z - 0.36], OCHRE);
  b.box(2.38, 0.19, 3.46, [x, base + 2.93, z - 0.36], SAFETY);
  b.box(1.12, 1.81, 1.69, [x - 1.23, base + 1.86, z + 0.4], WHITE);
  b.box(1.18, 1.04, 1.74, [x - 1.23, base + 2.08, z + 0.4], 0x234053);
  b.box(1.25, 0.12, 1.84, [x - 1.23, base + 2.83, z + 0.4], WHITE);
  // Stowed jib on its crutch, luffing wires over a braced A-frame.
  const tip = [x, base + 0.18, z + 18.5];
  beam(b, [x, base + 1.59, z + 1], tip, 0.79, OCHRE, 0.98);
  b.cyl(0.84, 1.05, 0.84, tip, DARK, AXLE);
  b.box(0.29, 4.58, 0.29, [x, y + 2.29, tip[2]], WHITE);
  for (const s of SIDES) {
    const peak = [x + s * 0.52, base + 5.84, z - 0.61];
    beam(b, [x + s * 0.93, base + 2.9, z - 1.73], peak, 0.24, OCHRE);
    beam(b, [x + s * 0.93, base + 2.9, z + 0.83], peak, 0.24, SAFETY);
    beam(b, peak, [x + s * 0.38, tip[1] + 0.3, tip[2]], 0.046, DARK);
    if (!lite) beam(b, peak, [x + s * 0.38, tip[1] + 0.59, tip[2] - 2.1], 0.033, DARK);
  }
  b.cyl(0.49, 1.45, 0.49, [x, base + 5.84, z - 0.61], DARK, AXLE);
  if (lite) return;
  for (let i = 0; i < 9; i++) b.box(1.41, 0.062, 0.05, [x, base + 0.92 + i * 0.14, z - 2.018], 0x624e35);
  for (const s of SIDES) b.box(0.06, 4.58, 0.09, [x + s * 0.24, y + 2.3, z - 1.13], STEEL);
  for (let i = 0; i < 14; i++) b.box(0.52, 0.04, 0.08, [x, y + i * 0.32, z - 1.13], DARK);
}

function holds(b, spec, deck, lite) {
  const width = spec.B * 0.62;
  for (const z of [-14, 17.8]) {
    const y = deck(z);
    b.box(width, 1.79, 27.8, [0, y + 0.9, z], 0x522f29);
    for (let i = 0; i < 8; i++) {
      const p = z + (i - 3.5) * 3.48;
      b.box(width + 0.14, 0.29, 3.405, [0, y + 1.91, p], i % 3 ? RED : 0x994f3a);
      for (const s of SIDES) {
        const x = s * (width / 2 - 0.15);
        b.box(0.21, 0.13, 0.49, [x, y + 2.06, p - 1.48], OCHRE);
        if (lite) continue;
        b.box(0.069, 0.049, 3.34, [x * 0.88, y + 2.068, p], 0xbd7051);
        for (let k = 1; k < 4; k++) b.box(0.047, 0.044, 3.34, [x * 0.21 * k, y + 2.062, p], 0x6b382f);
        b.box(0.38, 1.88, 0.19, [s * width / 2, y + 0.96, p], RED);
      }
    }
  }
  for (const z of [-11.5, 12]) crane(b, spec.B * 0.39, deck(z), z, lite);
}

// Mipmapped steel ribs, locking bars, corner castings and door markings. One
// greyscale atlas modulates every box's paint, including in the night watch.
function containerMaterial(THREE, geo, lite) {
  const canvas = document.createElement('canvas');
  canvas.width = lite ? 512 : 1024;
  canvas.height = canvas.width / 2;
  const c = canvas.getContext('2d');
  if (lite) c.scale(0.5, 0.5);
  const rect = (x, y, w, h, v) => { c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(x, y, w, h); };
  for (const y of [0, 256]) {
    rect(0, y, 1024, 256, 114);
    rect(6, y + 7, 1012, 242, 221);
    for (let x = 18; x < 1000; x += 24) {
      rect(x, y + 13, 12, 230, 178);
      rect(x, y + 13, 3, 230, 133);
      rect(x + 12, y + 13, 3, 230, 255);
    }
  }
  // End doors occupy the first quarter of the bottom strip.
  rect(0, 256, 256, 256, 104);
  for (const x of [7, 131]) {
    rect(x, 264, 117, 236, 214);
    for (let i = 0; i < 5; i++) {
      rect(x + 7, 273 + i * 44, 103, 32, 162);
      rect(x + 7, 273 + i * 44, 103, 4, 107);
    }
    for (const dx of [20, 89]) {
      rect(x + dx, 262, 8, 241, 78);
      rect(x + dx, 262, 4, 241, 238);
      rect(x + dx - 8, 440, 29, 5, 240);
    }
    rect(x + 43, 279, 36, 12, 239);
    for (let i = 0; i < 4; i++) rect(x + 49, 299 + i * 5, 30, 2, 245);
  }
  const { position, normal, aBoxMin, aBoxSize } = geo.attributes;
  const uv = [];
  for (let i = 0; i < position.count; i++) {
    const x = (position.getX(i) - aBoxMin.getX(i)) / aBoxSize.getX(i);
    const y = (position.getY(i) - aBoxMin.getY(i)) / aBoxSize.getY(i);
    const z = (position.getZ(i) - aBoxMin.getZ(i)) / aBoxSize.getZ(i);
    if (normal.getZ(i)) uv.push(x * 0.25, y * 0.5);
    else uv.push(z, 0.5 + (normal.getY(i) ? x : y) * 0.5);
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.deleteAttribute('aBoxMin'); geo.deleteAttribute('aBoxSize');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = lite ? 1 : 4;
  return new THREE.MeshLambertMaterial({ map, vertexColors: true });
}

function bays(b, spec, eye, deck, lite) {
  const { L, B } = spec;
  const rng = mulberry32(spec.seed);
  const paints = [0xb6553c, 0x226178, 0x426b8b, 0xc6c4b9, 0x963529, 0x248075, 0xd19342, 0x8d4238, 0x395073];
  const rows = Math.floor(B * 0.9 / 2.48), span = rows * 2.48;
  const limit = L / 2 + Math.min(2 * L, 500);
  for (let z = eye[2] + 10; z + 6.5 < L * 0.39; z += 13.45) {
    const y = deck(z) + 1.41;
    b.box(span + 0.51, 1.35, 12.54, [0, y - 0.68, z], DARK);
    const clear = eye[1] * (limit - z - 6.1) / (limit - eye[2]);
    const cap = Math.min(5, Math.floor((clear - y) / 2.61));
    for (let i = 0; i < rows; i++) {
      const x = (i - rows / 2 + 0.5) * 2.48;
      const tiers = Math.max(1, cap - (rng() < 0.38 ? 1 : 0) - (Math.abs(x) > 11 ? 1 : 0));
      for (let k = 0; k < tiers; k++) {
        const paint = paints[Math.floor(rng() * paints.length)];
        if (lite && k < tiers - 1) continue;
        const height = lite ? tiers * 2.61 - 0.025 : 2.585;
        b.cargo(2.435, height, 12.19, [x, y + (k + 1) * 2.61 - height / 2, z], paint);
      }
    }
    // Lashing bridge with an access walk, stanchions and diagonal braces.
    const p = z - 6.73, walk = Math.min(4 * 2.61, clear - y - 1.1), top = y + walk;
    b.box(span + 0.54, 0.21, 0.82, [0, top, p], STEEL);
    b.box(span + 0.54, 0.07, 0.064, [0, top + 0.98, p - 0.38], WHITE);
    for (let i = 0; i <= rows; i += lite ? 2 : 1) {
      const x = i * 2.48 - span / 2;
      b.box(0.16, walk + 1.4, 0.28, [x, y + walk / 2 - 0.66, p], STEEL);
      b.box(0.049, 0.98, 0.055, [x, top + 0.49, p - 0.38], WHITE);
      if (!lite && i < rows) {
        beam(b, [x, y, p], [x + 2.48, top, p], 0.096, STEEL);
        for (const s of SIDES) beam(b, [x + 1.24 + s * 1.15, top - 2.6, p + 0.36], [x + 1.24 - s * 1.15, top, p + 0.61], 0.043, DARK);
      }
    }
  }
  for (const s of SIDES) {
    const z = L * 0.391, y = deck(z);
    beam(b, [0, y + 1.57, z], [s * B * 0.44, y + 1.57, z - 2.1], 0.44, WHITE, 3.12);
    if (!lite) for (let i = 1; i <= 6; i++) {
      const x = s * i * 2.09;
      beam(b, [x, y, z - i * 0.32 - 2], [x, y + 3, z - i * 0.32], 0.2, STEEL);
    }
  }
}

// A tanker's main deck from her bridge: the catwalk a little to port of the centre line, the cargo
// and vapour lines to starboard of it on their supports, the manifold amidships with a hose crane
// each side, mast risers, tank-cleaning hatches, and foam monitors on their platforms before the house.
function tankerDeck(b, spec, eyeZ, deck, lite) {
  const { L, B } = spec;
  const z0 = eyeZ + 5, z1 = L * 0.375, mid = (z0 + z1) / 2;
  const PIPE = 0x8f9d92, CATWALK = 0x2f4a44;
  const run = (from, to, fn) => {
    // In lengths of at most 24 m, so each follows the deck's sheer.
    for (let z = from; z < to - 0.01; z += 24) { const e = Math.min(to, z + 24); fn((z + e) / 2, e - z); }
  };
  const cx = -B * 0.045;
  run(z0, z1, (zm, len) => {
    const y = deck(zm) + 2.3;
    b.box(1.25, 0.09, len, [cx, y, zm], CATWALK);
    if (lite) return;
    for (const s of SIDES) {
      b.box(0.05, 0.05, len, [cx + s * 0.62, y + 1.05, zm], WHITE);
      b.box(0.04, 0.04, len, [cx + s * 0.62, y + 0.55, zm], WHITE);
    }
  });
  for (let z = z0; z <= z1; z += 6) {
    const y = deck(z);
    for (const s of SIDES) b.box(0.14, 2.3, 0.14, [cx + s * 0.5, y + 1.15, z], STEEL);
    // A pipe support every 6 m: a low bent across the lines.
    b.box(B * 0.16, 0.12, 0.25, [cx + 0.9 + B * 0.08, y + 0.35, z], DARK);
  }
  const lines = [[0.8, 0.62], [1.55, 0.62], [2.3, 0.56], [3.0, 0.42], [3.6, 0.3]];
  for (const [dx, d] of lines) {
    run(z0, z1, (zm, len) => b.cyl(d, len, d, [cx + 0.6 + dx, deck(zm) + 0.42 + d / 2, zm], PIPE, { rot: [Math.PI / 2, 0, 0] }));
  }
  // The manifold: the lines turned athwartships to the ship's side each way, with their valves.
  const mz = mid + L * 0.02, my = deck(mz);
  for (let i = 0; i < 4; i++) {
    const z = mz + (i - 1.5) * 2.4;
    b.cyl(0.5, B * 0.86, 0.5, [0, my + 1.0, z], PIPE, AXLE);
    if (lite) continue;
    for (const s of SIDES) {
      b.cyl(0.9, 0.18, 0.9, [s * B * 0.43, my + 1.0, z], DARK, AXLE);
      b.box(0.5, 0.9, 0.5, [s * B * 0.3, my + 1.5, z], 0x3f6f63);
    }
  }
  b.box(B * 0.88, 0.1, 11, [0, my + 0.08, mz], 0x3b4a45);
  for (const s of SIDES) {
    // The hose-handling crane abaft the manifold.
    const x = s * B * 0.36, z = mz - 9, y = deck(z);
    b.cyl(1.2, 7.5, 1.2, [x, y + 3.75, z], WHITE);
    beam(b, [x, y + 7.2, z], [x - s * B * 0.2, y + 11.5, z + 12], 0.6, WHITE);
    beam(b, [x - s * B * 0.2, y + 11.5, z + 12], [x - s * B * 0.21, y + 6, z + 12.5], 0.06, DARK);
  }
  // Mast risers (vapour vents) and the tank-cleaning hatches over each tank.
  for (const s of SIDES) {
    const z = z0 + (z1 - z0) * 0.08, y = deck(z);
    b.cyl(0.55, 9, 0.55, [s * B * 0.12, y + 4.5, z], WHITE);
    b.cyl(0.9, 0.9, 0.9, [s * B * 0.12, y + 9.3, z], DARK);
  }
  const tanks = 6, tankLen = (z1 - z0) / tanks;
  for (let k = 0; k < tanks; k++) {
    const z = z0 + tankLen * (k + 0.5), y = deck(z);
    for (const s of SIDES) {
      b.cyl(1.1, 0.5, 1.1, [s * B * 0.28, y + 0.25, z], 0x3f6f63);
      if (!lite) b.cyl(0.7, 0.9, 0.7, [s * B * 0.18, y + 0.45, z + tankLen * 0.3], DARK);
    }
  }
  // Foam monitors on their platforms either side before the house.
  for (const s of SIDES) {
    const z = z0 + 3, y = deck(z), x = s * B * 0.33;
    b.box(2.2, 0.12, 2.2, [x, y + 2.6, z], DARK);
    for (const k of SIDES) b.box(0.12, 2.6, 0.12, [x + k * 0.9, y + 1.3, z], STEEL);
    b.cyl(0.35, 1.0, 0.35, [x, y + 3.1, z], RED);
    beam(b, [x, y + 3.5, z], [x, y + 3.9, z + 1.6], 0.22, RED);
  }
}

// Keep a clear sector directly astern between the uptake and the railings.
function afterDeck(b, spec, eyeZ, floor, depth, lite) {
  const { B, type } = spec;
  const tug = type === 'tug', ferry = type === 'ferry';
  const width = B * (ferry ? 0.91 : 0.7);
  b.box(width, 0.07, depth, [0, floor, eyeZ - depth / 2], GREEN);
  const aft = eyeZ - depth + 0.16;
  for (const dy of [0.59, 1.08]) b.box(width, 0.051, 0.051, [0, floor + dy, aft], WHITE);
  for (let i = 0; i <= 8; i++) b.box(0.06, 1.1, 0.06, [width * (i / 8 - 0.5), floor + 0.55, aft], WHITE);
  const size = tug ? 0.46 : ferry ? 2.2 : 1;
  for (const side of tug || ferry ? SIDES : [1]) {
    const x = side * width * 0.324, z = aft + size * (ferry ? 5 : 1.6);
    const h = size * 4.6;
    b.cyl(2 * size, h, 3 * size, [x, floor + h / 2, z], ferry ? WHITE : 0x254559);
    for (const [dy, colour] of [[0.68, RED], [0.79, WHITE], [0.96, DARK]]) {
      b.cyl(2.05 * size, 0.11 * h, 3.05 * size, [x, floor + h * dy, z], colour);
    }
    if (!lite) for (const sign of SIDES) b.cyl(0.7 * size, size, 0.7 * size, [x, floor + h, z + sign * 0.52 * size], RUBBER);
  }
  if (lite) return;
  for (const s of SIDES) {
    const x = s * (width / 2 - 0.1);
    b.box(0.056, 0.062, depth - 2.35, [x, floor + 1.08, eyeZ - (depth + 2.35) / 2], WHITE);
    for (let z = aft; z < eyeZ - 2.35; z += 2) b.box(0.049, 1.08, 0.049, [x, floor + 0.54, z], WHITE);
  }
}

/** Build the lookout's hull and opaque light occluders, merged by material. */
export function buildOwnShip(THREE, spec, mounts, lite) {
  const group = new THREE.Group();
  group.name = 'ownship-near';
  const b = createPartBuilder(THREE);
  const deck = shell(b, spec, lite);
  const { type, B, L } = spec;
  const [, eyeY, eyeZ] = mounts.eye;
  const depth = type === 'ferry' ? L * 0.64 : type === 'tug' ? 10 : L * 0.073;
  const floor = eyeY - (type === 'tug' || type === 'ferry' ? 1.7 : 1.75);
  const height = floor - (spec.D - spec.T);
  b.box(B * (type === 'ferry' ? 0.91 : 0.7), height, depth, [0, floor - height / 2, eyeZ - depth / 2], WHITE);
  afterDeck(b, spec, eyeZ, floor, depth, lite);
  forecastle(b, spec, deck, lite);
  foremast(b, spec, mounts, deck, lite);
  if (type === 'coaster') holds(b, spec, deck, lite);
  if (type === 'container') bays(b, spec, mounts.eye, deck, lite);
  if (type === 'tanker') tankerDeck(b, spec, eyeZ, deck, lite);
  const { paint, cargo } = b.finish();
  const enamel = new THREE.MeshLambertMaterial({ vertexColors: true });
  group.add(new THREE.Mesh(paint, enamel));
  const freight = cargo && containerMaterial(THREE, cargo, lite);
  if (freight) group.add(new THREE.Mesh(cargo, freight));
  // Keep shadow detail under moonlight: ACES crushes the dark end of
  // diffuse paint to black, especially after the corrugation map.
  enamel.toneMapped = false;
  if (freight) freight.toneMapped = false;
  const moon = new THREE.Color(0x9daecc), sun = new THREE.Color(1.36, 1.36, 1.36);
  return {
    group,
    setDaylight(t) {
      enamel.color.copy(moon).lerp(sun, t);
      if (freight) freight.color.copy(enamel.color);
    },
    dispose() {
      paint.dispose(); enamel.dispose();
      if (freight) { cargo.dispose(); freight.map.dispose(); freight.dispose(); }
      group.removeFromParent();
    }
  };
}
