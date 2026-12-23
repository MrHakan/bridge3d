/* Near-field deck seen by the lookout. Use colreg3d's loft and coordinate
   system, but fit out the ship for viewing from metres rather than miles. */
import { createPartBuilder, hullGeometry, hullDeckAt, hullHalfBreadthAt } from './colreg/ship-models.js';
import { mulberry32 } from './colreg/sim-core.js';
import { landingArea, LANDING_AT, LANDING_FROM_M } from './helideck.js';

const SIDES = [-1, 1];
const WHITE = 0xe1e2d8, STEEL = 0x77878a, DARK = 0x253439, RUBBER = 0x151d21;
const OCHRE = 0xd29842, SAFETY = 0xf2c253, GREEN = 0x346b60, RED = 0x894536;
const RUST = 0x7c3e24, RUST_DARK = 0x572b19, TEAK = 0xb89464, CHROME = 0xd8e0e4;
const ORANGE = 0xea6f1b, CRUISE_WHITE = 0xf2f2ee, NAVY = 0x1d2b4d, ACCENT_BLUE = 0x1d4f91;
const GLASS = 0x1e2c38, FIRE = 0xb5392e, DOME_WHITE = 0xecece5, PIPE = 0xc8d0ce;
const AXLE = { rot: [0, 0, Math.PI / 2] };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// A square-section member on the line pq (local Y along the member).
function beam(b, p, q, width, colour, depth = width) {
  const x = q[0] - p[0], y = q[1] - p[1], z = q[2] - p[2];
  b.box(width, Math.hypot(x, y, z), depth, [p[0] + x / 2, p[1] + y / 2, p[2] + z / 2], colour,
    { rot: [Math.atan2(Math.hypot(x, z), y), Math.atan2(x, z), 0] });
}

// Deterministic rust streaking painted into vertex colours for working craft (no textures).
function rustColour(z, y, baseHex) {
  const wave = Math.sin(z * 1.9 + 0.7) * 0.5 + Math.sin(z * 4.7 + y * 2.1) * 0.35 + Math.cos(z * 9.3) * 0.15;
  if (wave > 0.36) return RUST;
  if (wave > 0.14) return RUST_DARK;
  return baseHex;
}

function streakHullRust(THREE, geo, deck) {
  const pos = geo.attributes.position;
  const col = geo.attributes.color;
  const c = new THREE.Color();
  const r1 = new THREE.Color(RUST);
  const r2 = new THREE.Color(RUST_DARK);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const dy = y - deck(z);
    if (dy < -0.55) continue;
    // Stronger vertical rust streaks on the inner/upper bulwark and along scuppers.
    const s = 0.5 + 0.5 * Math.sin(z * 2.3 + Math.sign(x) * 1.4) * Math.cos(z * 5.1 - dy * 1.7);
    const drip = Math.max(0, Math.sin(z * 3.7 + Math.sign(x) * 2.1));
    const mix = clamp((dy > -0.05 ? 0.42 : 0.22) * s * (0.5 + 0.7 * drip), 0, 0.62);
    if (mix < 0.08) continue;
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
    c.lerp(drip > 0.55 ? r1 : r2, mix);
    col.setXYZ(i, c.r, c.g, c.b);
  }
}

function hullParams(spec, lite) {
  const { type, D } = spec;
  const stations = lite ? 32 : 64;
  switch (type) {
    case 'bulk':
      return {
        ...spec, bow: 0.15, stern: 0.09, fine: 2.6, flare: 1.4, rake: 0.025, transom: 0.8, overhang: 0.03,
        sheerFwd: D * 0.12, sheerAft: D * 0.02, bulwark: 1.1, stations,
        colors: { top: 0x243447, deck: GREEN }
      };
    case 'lng':
      return {
        ...spec, bow: 0.18, stern: 0.1, fine: 2, flare: 1.4, rake: 0.025, transom: 0.8, overhang: 0.03,
        sheerFwd: D * 0.12, sheerAft: D * 0.02, bulwark: 1.1, stations,
        colors: { top: 0x1f3a5f, deck: 0x4b5c58 }
      };
    case 'cruise':
      return {
        ...spec, bow: 0.22, stern: 0.12, fine: 1.7, flare: 1.6, rake: 0.04, transom: 0.85, overhang: 0.02,
        sheerFwd: D * 0.08, sheerAft: 0, bulwark: 1.2, stripeHeight: 1.4, stations,
        colors: { top: CRUISE_WHITE, boot: NAVY, stripe: ACCENT_BLUE, deck: 0x9d7c55 }
      };
    case 'trawler':
      return {
        ...spec, bow: 0.3, stern: 0.2, fine: 1.6, flare: 1.7, rake: 0.05, transom: 0.72, overhang: 0.03,
        sheerFwd: D * 0.38, sheerAft: D * 0.06, bilge: 0.35, bulwark: 1, stripeHeight: 0.5, stations: lite ? 28 : 48,
        colors: { top: 0x1f4f8c, stripe: 0xe6e4dc, deck: 0x6f685c }
      };
    case 'pilot':
      return {
        ...spec, bow: 0.4, stern: 0.1, fine: 1.5, flare: 1.3, rake: 0.06, transom: 0.9, overhang: 0,
        sheerFwd: D * 0.3, sheerAft: 0, bilge: 0.45, bulwark: 0.22, stripeAtSheer: true, stripeHeight: 0.55,
        stations: lite ? 24 : 40,
        colors: { top: ORANGE, boot: 0x1b1d20, stripe: 0xf07a1d, deck: 0x55595e }
      };
    case 'motorboat':
      return {
        ...spec, bow: 0.36, stern: 0.08, fine: 1.4, flare: 1.2, rake: 0.1, transom: 0.92, overhang: 0,
        sheerFwd: D * 0.25, sheerAft: 0, bilge: 0.5, bulwark: 0, stripeHeight: 0.25, stations: lite ? 24 : 36,
        colors: { top: 0xf4f4f0, boot: 0x243040, stripe: 0x4f6880, deck: TEAK }
      };
    default: {
      const tug = type === 'tug', ferry = type === 'ferry', coaster = type === 'coaster';
      return {
        ...spec, bow: tug ? 0.36 : coaster || ferry ? 0.2 : 0.17, stern: tug ? 0.26 : coaster || ferry ? 0.12 : 0.1,
        fine: tug ? 1.6 : ferry ? 1.8 : 2, flare: ferry ? 1.3 : 1.4, rake: tug ? 0.05 : ferry ? 0.03 : 0.025,
        transom: tug ? 0.82 : ferry ? 0.85 : coaster ? 0.75 : 0.78, overhang: tug || ferry ? 0.02 : 0.03,
        sheerFwd: D * (tug ? 0.45 : ferry ? 0.1 : coaster ? 0.2 : 0.12), sheerAft: tug || ferry ? 0 : D * 0.02,
        bulwark: tug ? 0.9 : ferry ? 1 : 1.2, stations,
        colors: { top: 0x233646, deck: coaster || tug || type === 'tanker' ? GREEN : RED }
      };
    }
  }
}

function shell(b, spec, lite) {
  const { type, L, B } = spec;
  const tug = type === 'tug', cruise = type === 'cruise';
  const trawler = type === 'trawler', pilot = type === 'pilot', yacht = type === 'motorboat';
  const h = hullParams(spec, lite);
  const hull = hullGeometry(b.THREE, h);
  const deck = (z) => hullDeckAt(h, z);
  deck.halfAt = (z) => hullHalfBreadthAt(h, z);
  /** The deck itself a way in from her side: it is cambered. */
  deck.at = (x, z) => deck(z) + B * 0.008 * Math.max(0, 1 - Math.abs(x) / deck.halfAt(z));
  // A big tanker's helicopter landing area: her side is open along it, bulwark and rails.
  const landing = deck.landing = type === 'tanker' && L >= LANDING_FROM_M ? landingArea(deck.halfAt(L * LANDING_AT), L * LANDING_AT) : null;
  const open = (side, z, more = 0) => !!landing && side === landing.side && Math.abs(z - landing.z) < landing.outer.open + L / h.stations + more;
  if (landing) {
    const P = hull.attributes.position;
    for (let i = 0; i < P.count; i++) if (open(Math.sign(P.getX(i)), P.getZ(i)) && P.getY(i) > deck(P.getZ(i)) + 0.05) P.setY(i, deck(P.getZ(i)) + 0.05);
  }
  if (trawler) streakHullRust(b.THREE, hull, deck);
  b.add(hull);
  hull.dispose();
  // Follow the actual loft stations: the top edge is raked forward of the
  // waterline station used by hullDeckAt and hullHalfBreadthAt.
  for (const side of SIDES) {
    let prev, prevRail;
    for (let i = 0; i <= h.stations; i++) {
      const u = i / h.stations;
      const z = L * (h.overhang - 0.5 + u * (1 - h.rake - h.overhang));
      const r = Math.max(0, (u - 1 + h.bow) / h.bow), a = Math.max(0, 1 - u / h.stern);
      const topZ = z + L * (h.rake * r * r * (3 - 2 * r) - h.overhang * a * a * (3 - 2 * a));
      const x = side * hullHalfBreadthAt(h, z), y = deck(z) + h.bulwark;
      const p = [x, y, topZ];
      if (pilot) {
        // Thick black rubber D-fender collar all round the hull sheer, plus rubbing strakes forward.
        if (prev) {
          const f0 = [prev[0] + side * 0.26, prev[1] - 0.14, prev[2]];
          const f1 = [p[0] + side * 0.26, p[1] - 0.14, p[2]];
          beam(b, f0, f1, 0.38, RUBBER, 0.42);
          beam(b, prev, p, 0.14, ORANGE, 0.09);
          // Slim side-deck safety handrail aft of the foredeck boarding zone.
          if (u > 0.06 && u < 0.72) {
            const lift = ([px, py, pz]) => [px - side * 0.14, py + 0.52, pz];
            beam(b, lift(prev), lift(p), 0.036, CHROME);
            if (!lite && i % 2 === 0) beam(b, [p[0] - side * 0.14, p[1], p[2]], lift(p), 0.032, CHROME);
          }
        }
        if (!lite && u > 0.52 && u < 0.94 && i % 2 === 0) {
          beam(b, [x + side * 0.30, y - 0.85, topZ], [x + side * 0.30, y - 0.14, topZ], 0.12, RUBBER, 0.16);
        }
      } else if (yacht) {
        // White GRP toe-rail, stainless rub rail, and stainless bow pulpit rail forward.
        if (prev) {
          beam(b, [prev[0] + side * 0.04, prev[1] - 0.06, prev[2]], [p[0] + side * 0.04, p[1] - 0.06, p[2]], 0.06, CHROME, 0.06);
          beam(b, [prev[0] - side * 0.03, prev[1] + 0.04, prev[2]], [p[0] - side * 0.03, p[1] + 0.04, p[2]], 0.07, 0xf4f4f0, 0.07);
        }
        if (u >= 0.44 && u <= 0.97) {
          const rh = 0.48 + 0.10 * clamp((u - 0.44) / 0.53, 0, 1);
          const rp = [x - side * 0.07, y + rh, topZ];
          if (prevRail) {
            beam(b, prevRail, rp, 0.032, CHROME);
            if (!lite) {
              const mid0 = [prevRail[0], prevRail[1] - rh * 0.46, prevRail[2]];
              const mid1 = [rp[0], rp[1] - rh * 0.46, rp[2]];
              beam(b, mid0, mid1, 0.018, CHROME);
            }
          }
          if ((!lite && i % 2 === 0) || (lite && i % 4 === 0) || i === h.stations - 1) {
            beam(b, [x - side * 0.07, y + 0.03, topZ], rp, 0.026, CHROME);
          }
          prevRail = rp;
        }
      } else if (cruise) {
        // Open bow mooring deck and stern deck rails; avoid hidden knees inside the accommodation block.
        if (prev && (u > 0.77 || u < 0.09)) {
          beam(b, prev, p, 0.18, CRUISE_WHITE, 0.09);
          if (!lite || u > 0.82) {
            const lift = ([px, py, pz]) => [px, py + 0.36, pz];
            beam(b, lift(prev), lift(p), 0.045, CRUISE_WHITE);
            beam(b, p, lift(p), 0.045, CRUISE_WHITE);
          }
        }
        if (!lite && u > 0.79 && i < h.stations) {
          beam(b, [x - side * 0.28, deck(z), topZ], p, 0.08, CRUISE_WHITE, 0.14);
        }
      } else if (open(side, topZ) || (prev && open(side, prev[2]))) {
        // The sockets the stanchions stand in.
        if (!lite && open(side, topZ)) b.box(0.12, 0.04, 0.12, [x - side * 0.02, deck(z) + 0.015, topZ], STEEL);
      } else {
        if (prev) {
          const capCol = tug ? SAFETY : trawler ? rustColour(z, y, STEEL) : WHITE;
          beam(b, prev, p, trawler ? 0.16 : 0.19, capCol, 0.088);
          if (!lite || u > 0.7) {
            const lift = ([px, py, pz]) => [px, py + (trawler ? 0.28 : 0.37), pz];
            const railCol = trawler ? rustColour(z + 2, y, 0xb8bdb8) : WHITE;
            beam(b, lift(prev), lift(p), 0.043, railCol);
            beam(b, p, lift(p), 0.043, railCol);
          }
          if (tug && u > 0.76) {
            const edge = ([px, py, pz]) => [px + side * 0.28, py - 0.46, pz];
            beam(b, edge(prev), edge(p), 0.6, RUBBER, 0.7);
          }
        }
        if (!lite && u > (trawler ? 0.06 : 0.2) && i < h.stations) {
          const kneeCol = trawler ? rustColour(z, deck(z), STEEL) : STEEL;
          beam(b, [x - side * (trawler ? 0.24 : 0.32), deck(z), topZ], p, 0.09, kneeCol, 0.17);
          if (!trawler && u < 0.8) b.box(0.085, 0.04, L / h.stations, [side * (B / 2 - 1), deck(z) + 0.045, z], SAFETY);
        }
      }
      prev = p;
    }
  }
  if (pilot) {
    // Wrap the black rubber fender across the transom corners and stem nose.
    const zStern = -L / 2;
    const hwStern = hullHalfBreadthAt(h, zStern) + 0.22;
    b.box(hwStern * 2, 0.36, 0.28, [0, deck(zStern) - 0.12, zStern - 0.08], RUBBER);
    b.cyl(0.46, 0.44, 0.46, [0, deck(L / 2) - 0.12, L / 2 - 0.06], RUBBER);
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
  const deckCol = type === 'lng' ? 0x4b5c58 : tug || ferry || type === 'tanker' || type === 'bulk' ? GREEN : RED;
  b.box(width, 0.65, L * 0.078, [0, y - 0.04, z], deckCol);
  for (const s of SIDES) {
    const x = s * width * 0.258;
    if (!tug) {
      drum(b, x, y + 0.99 * size, z, size, GREEN, lite);
      if (type === 'bulk') drum(b, s * width * 0.42, y + 0.72 * size, z - L * 0.028, size * 0.72, DARK, lite);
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
  // The CBD tanker's signal halyards and three lamp housings. The glows
  // and the day shape ride the same mounts in view3d.js.
  if (mounts.stack.z === z && spec.type === 'tanker') {
    const m = mounts.stack;
    for (const x of [m.x, mounts.shapes.x]) beam(b, [x, base, z], [x, top - 1.65, z], 0.04, DARK);
    for (let i = 0; i < 3; i++) b.cyl(0.22, 0.28, 0.22, [m.x, m.top - i * m.step, z], DARK);
  }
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

/** Her landing area's paint, on the deck as it is cambered, in the deck's own mesh. */
function landingPaint(b, area, deck) {
  const pos = [], nor = [], col = [], idx = [], c = new b.THREE.Color();
  for (const { p, color, up } of area.paint()) {
    const n = pos.length / 3;
    c.setHex(color);
    for (const [x, z] of p) { pos.push(x, deck.at(x, z) + 0.025 + 0.012 * up, z); nor.push(0, 1, 0); col.push(c.r, c.g, c.b); }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const g = new b.THREE.BufferGeometry();
  for (const [name, data] of [['position', pos], ['normal', nor], ['color', col]]) g.setAttribute(name, new b.THREE.Float32BufferAttribute(data, 3));
  g.setIndex(idx);
  b.add(g);
  g.dispose();
}

// A tanker's main deck from her bridge: the catwalk a little to port of the centre line, cargo,
// inert-gas and fire lines on pipe-rack sleepers, the manifold amidships with hose cranes each
// side, mast risers, cargo tank hatches, and foam monitors on railed platforms along the deck.
function tankerDeck(b, spec, eyeZ, deck, lite) {
  const { L, B } = spec;
  const z0 = eyeZ + 5, z1 = L * 0.375, mid = (z0 + z1) / 2;
  const PIPE = 0xa6b0ac, PIPE_ALT = 0x8f9b98, CATWALK = 0x586664, FIRE = 0xb5392e, TRAY = 0x33403e;
  const run = (from, to, fn) => {
    // In lengths of at most 24 m, so each follows the deck's sheer.
    for (let z = from; z < to - 0.01; z += 24) { const e = Math.min(to, z + 24); fn((z + e) / 2, e - z); }
  };
  // Where a helicopter lands nothing stands: what would is a little ahead or astern of it.
  const area = deck.landing, free = (x, z) => area?.settle(x, z) ?? z;
  if (area) landingPaint(b, area, deck);
  const cx = -B * 0.045;
  // Fore-and-aft catwalk: grating deck, dark side stringers, white handrails on stanchions.
  run(z0, z1, (zm, len) => {
    const y = deck(zm) + 2.3;
    b.box(1.26, 0.10, len, [cx, y, zm], CATWALK);
    for (const s of SIDES) {
      b.box(0.06, 0.16, len, [cx + s * 0.64, y + 0.04, zm], DARK);
      if (lite) continue;
      b.box(0.05, 0.05, len, [cx + s * 0.62, y + 1.06, zm], WHITE);
      b.box(0.04, 0.04, len, [cx + s * 0.62, y + 0.56, zm], WHITE);
    }
  });
  for (let z = z0; z <= z1; z += 6) {
    const y = deck(z);
    for (const s of SIDES) {
      b.box(0.14, 2.3, 0.14, [cx + s * 0.52, y + 1.15, z], STEEL);
      if (!lite) b.box(0.045, 1.08, 0.045, [cx + s * 0.62, y + 2.84, z], WHITE);
    }
    b.box(1.24, 0.12, 0.16, [cx, y + 2.20, z], STEEL);
    // Pipe-rack sleeper bent across the cargo and vapour lines every 6 m.
    b.box(4.3, 0.18, 0.28, [cx + 3.05, y + 0.36, z], DARK);
    if (!lite) {
      for (const px of [cx + 1.05, cx + 5.05]) b.box(0.16, 0.42, 0.24, [px, y + 0.21, z], DARK);
    }
  }
  // Longitudinal lines: red fire/foam main to port of catwalk; cargo mains and yellow IG line to starboard.
  run(z0, z1, (zm, len) => b.cyl(0.28, len, 0.28, [cx - 0.96, deck(zm) + 0.55, zm], FIRE, { rot: [Math.PI / 2, 0, 0] }));
  const lines = [
    [0.95, 0.64, PIPE],
    [1.75, 0.64, PIPE_ALT],
    [2.55, 0.58, PIPE],
    [3.35, 0.48, OCHRE],
    [4.05, 0.36, PIPE_ALT]
  ];
  for (const [dx, d, col] of lines) {
    run(z0, z1, (zm, len) => b.cyl(d, len, d, [cx + 0.6 + dx, deck(zm) + 0.46 + d / 2, zm], col, { rot: [Math.PI / 2, 0, 0] }));
  }

  // Midships cargo manifold: drip tray with coaming, athwartships headers, valves, flanges & risers.
  const mz = mid + L * 0.02, my = deck(mz);
  const trayW = B * 0.88, trayL = 12.8;
  b.box(trayW, 0.10, trayL, [0, my + 0.06, mz], TRAY);
  for (const s of SIDES) {
    b.box(trayW, 0.34, 0.14, [0, my + 0.22, mz + s * (trayL / 2)], DARK);
    b.box(0.14, 0.34, trayL, [s * (trayW / 2), my + 0.22, mz], DARK);
    // Yellow safety walkway strips fore and aft of the manifold.
    if (!lite) b.box(trayW * 0.94, 0.04, 0.72, [0, my + 0.05, mz + s * (trayL / 2 + 1.0)], 0x455853);
    if (!lite) b.box(trayW * 0.94, 0.045, 0.10, [0, my + 0.055, mz + s * (trayL / 2 + 1.42)], SAFETY);
  }
  const manifoldHeaders = [
    [-3.6, 0.54, PIPE, 0x3b6e62],
    [-1.2, 0.54, PIPE_ALT, 0x3b6e62],
    [1.2, 0.54, PIPE, 0x3b6e62],
    [3.6, 0.46, OCHRE, OCHRE]
  ];
  for (const [dz, diam, col, valveCol] of manifoldHeaders) {
    const z = mz + dz;
    b.cyl(diam, B * 0.86, diam, [0, my + 1.12, z], col, AXLE);
    // Vertical branch risers tying longitudinal mains into the transverse headers.
    b.cyl(diam * 0.85, 0.78, diam * 0.85, [cx + 2.35, my + 0.78, z], col);
    for (const s of SIDES) {
      // Presentation flange, support stool and manifold valve body with handwheel.
      b.cyl(diam * 1.7, 0.18, diam * 1.7, [s * B * 0.43, my + 1.12, z], DARK, AXLE);
      b.box(0.24, 1.0, 0.32, [s * B * 0.37, my + 0.55, z], DARK);
      if (lite) continue;
      b.box(0.58, 0.96, 0.58, [s * B * 0.31, my + 1.38, z], valveCol);
      b.cyl(0.14, 0.56, 0.14, [s * B * 0.31, my + 2.08, z], STEEL);
      b.cyl(0.54, 0.08, 0.54, [s * B * 0.31, my + 2.36, z], SAFETY);
    }
  }

  // Hose-handling cranes abaft the manifold (port and starboard).
  for (const s of SIDES) {
    const x = s * B * 0.35, z = mz - 10.5, y = deck(z);
    const top = y + 5.6;
    b.taper(0.82, 1.15, 5.6, [x, y + 2.8, z], WHITE);
    b.cyl(2.15, 0.42, 2.15, [x, top, z], DARK);
    b.cyl(2.26, 0.18, 2.26, [x, top + 0.28, z], OCHRE);
    b.box(2.05, 2.25, 2.95, [x, top + 1.48, z - 0.35], OCHRE);
    b.box(2.18, 0.18, 3.10, [x, top + 2.66, z - 0.35], SAFETY);
    // Side operator cab facing forward toward the manifold.
    b.box(0.95, 1.55, 1.45, [x - s * 1.18, top + 1.62, z + 0.32], WHITE);
    b.box(1.00, 0.86, 1.50, [x - s * 1.18, top + 1.82, z + 0.32], 0x234053);
    // Box-section ochre jib angled forward and slightly inboard over the manifold, with luffing stay & hook.
    const heel = [x, top + 1.85, z + 0.95];
    const tip = [x - s * B * 0.13, top + 6.4, z + 15.2];
    const peak = [x, top + 4.9, z - 0.6];
    beam(b, heel, tip, 0.68, OCHRE, 0.84);
    b.cyl(0.74, 0.92, 0.74, tip, DARK, AXLE);
    beam(b, [x, top + 2.6, z - 1.3], peak, 0.24, OCHRE);
    beam(b, [x, top + 2.6, z + 0.7], peak, 0.24, SAFETY);
    beam(b, peak, tip, 0.055, DARK);
    // Hydraulic luffing ram & stowed hook block hanging cleanly beneath the jib head.
    if (!lite) beam(b, [x, top + 0.6, z + 1.0], [x - s * B * 0.04, top + 3.4, z + 5.6], 0.26, STEEL);
    const hookY = top + 2.4;
    beam(b, tip, [tip[0], hookY, tip[2]], 0.05, DARK);
    b.box(0.46, 0.68, 0.38, [tip[0], hookY - 0.34, tip[2]], SAFETY);
    b.box(0.50, 0.16, 0.42, [tip[0], hookY - 0.18, tip[2]], DARK);
  }

  // Mast risers (cargo tank / inert-gas vent stacks) forward of the manifold, clear of the dead-ahead line.
  for (const [rx, rz, h] of [[-B * 0.15, mz + 24, 10.5], [B * 0.16, free(B * 0.16, mz + 62), 9.6]]) {
    const y = deck(rz);
    b.cyl(1.15, 0.35, 1.15, [rx, y + 0.18, rz], DARK);
    b.cyl(0.56, h, 0.56, [rx, y + h / 2, rz], WHITE);
    b.cyl(0.62, 0.75, 0.62, [rx, y + h * 0.78, rz], FIRE);
    // Flame-arrestor vent head and angled base stays.
    b.cyl(0.86, 0.72, 0.86, [rx, y + h + 0.36, rz], DARK);
    b.cyl(1.04, 0.14, 1.04, [rx, y + h + 0.74, rz], WHITE);
    if (!lite) {
      for (const s of SIDES) beam(b, [rx + s * 1.4, y + 0.1, rz], [rx, y + h * 0.45, rz], 0.08, STEEL);
    }
  }

  // Cargo tank access hatches, Butterworth plates and P/V valves over each of the 6 tank pairs.
  const tanks = 6, tankLen = (z1 - z0) / tanks;
  for (let k = 0; k < tanks; k++) {
    const middle = z0 + tankLen * (k + 0.5);
    for (const s of SIDES) {
      const hx = s * B * 0.27, z = free(hx, middle), y = deck(z), wx = s * B * 0.18, wz = free(wx, middle + tankLen * 0.28);
      b.cyl(1.45, 0.56, 1.45, [hx, y + 0.28, z], STEEL);
      b.cyl(1.56, 0.14, 1.56, [hx, y + 0.62, z], WHITE);
      if (!lite) {
        b.cyl(0.68, 0.92, 0.68, [wx, deck(wz) + 0.46, wz], DARK);
        b.cyl(0.32, 0.78, 0.32, [wx, deck(wz) + 1.16, wz], WHITE);
      }
    }
  }

  // Deck foam monitors on railed platforms flanking the catwalk and pipe rack along the cargo deck.
  const monitorStations = [z0 + 30, mz - 17, mz + 36];
  for (let mi = 0; mi < monitorStations.length; mi++) {
    const z = monitorStations[mi];
    if (z < z0 + 4 || z > z1 - 8) continue;
    const y = deck(z);
    const sides = mi === 1 ? [cx - 1.95, cx + 6.1] : [mi === 0 ? cx - 1.95 : cx + 6.1];
    for (const x of sides) {
      b.box(2.1, 0.12, 2.1, [x, y + 2.45, z], DARK);
      for (const sx of SIDES) {
        for (const sz of SIDES) {
          b.box(0.11, 2.45, 0.11, [x + sx * 0.92, y + 1.22, z + sz * 0.92], STEEL);
          if (!lite) b.box(0.045, 1.02, 0.045, [x + sx * 0.98, y + 2.98, z + sz * 0.98], WHITE);
        }
      }
      if (!lite) {
        for (const s of SIDES) {
          b.box(2.02, 0.045, 0.045, [x, y + 3.46, z + s * 0.98], WHITE);
          b.box(0.045, 0.045, 2.02, [x + s * 0.98, y + 3.46, z], WHITE);
        }
      }
      b.cyl(0.30, 3.05, 0.30, [x, y + 1.52, z], FIRE);
      b.cyl(0.40, 0.56, 0.40, [x, y + 3.10, z], FIRE);
      beam(b, [x, y + 3.35, z], [x, y + 3.85, z + 1.75], 0.22, FIRE);
      b.cyl(0.28, 0.22, 0.28, [x, y + 3.88, z + 1.82], SAFETY, { rot: [Math.PI / 2, 0, 0] });
    }
  }
}

// Bulk carrier: seven holds (scaled by length) with raised coamings, side-rolling hatch covers
// (centre seam, panel ribs, cleats, coaming top rails, outboard rolling tracks), optional deck
// cranes matching her traffic model (L < 220), plus deck-edge air pipes and fire stations.
export function bulkHatches({ L }, eyeZ) {
  const holdCount = clamp(Math.round(L / 30), 5, 9);
  const z0 = eyeZ + 3.2, z1 = L / 2 - L * 0.12;
  const pitch = (z1 - z0) / holdCount;
  return { holdCount, z0, pitch, coamH: 1.95, coverH: 0.56 };
}

function bulkDeck(b, spec, eyeZ, deck, lite) {
  const { L, B } = spec;
  const { holdCount, z0, pitch, coamH, coverH } = bulkHatches(spec, eyeZ);
  const hasCranes = L < 220;
  const COAMING = 0x566064, COVER = RED, COVER_ALT = 0x994e3a;

  for (let i = 0; i < holdCount; i++) {
    const zc = z0 + pitch * (i + 0.5);
    const yd = deck(zc);
    const w = Math.min(B * 0.58, deck.halfAt(zc) * 1.46);
    const hLen = pitch * 0.68;

    // Raised hatch coaming and heavy side-rolling track girders projecting outboard.
    b.box(w, coamH, hLen, [0, yd + coamH / 2, zc], COAMING);
    for (const s of SIDES) {
      const tx = s * (w / 2 + 1.35);
      for (const dz of [-hLen * 0.44, hLen * 0.44]) {
        b.box(2.7, 0.24, 0.26, [tx, yd + coamH - 0.14, zc + dz], STEEL);
        b.box(0.18, coamH - 0.1, 0.22, [s * (w / 2 + 2.55), yd + (coamH - 0.1) / 2, zc + dz], DARK);
      }
    }

    // Two side-rolling hatch cover halves meeting on a dark centreline seam.
    const halfW = w / 2 - 0.08;
    const coverY = yd + coamH + coverH / 2;
    for (const s of SIDES) {
      b.box(halfW, coverH, hLen + 0.28, [s * (halfW / 2 + 0.09), coverY, zc], i % 2 ? COVER : COVER_ALT);
    }
    b.box(0.16, 0.58, hLen + 0.30, [0, coverY + 0.02, zc], DARK);

    // Transverse panel seams across the hatch covers and cleats along the coaming edges.
    const seams = lite ? 3 : 5;
    for (let k = 0; k < seams; k++) {
      const pz = zc + ((k + 0.5) / seams - 0.5) * hLen;
      b.box(w + 0.12, 0.08, 0.12, [0, coverY + 0.30, pz], DARK);
      for (const s of SIDES) {
        b.box(0.24, 0.16, 0.36, [s * (w / 2 + 0.06), yd + coamH + 0.12, pz], OCHRE);
        if (!lite) b.box(0.24, coamH * 0.9, 0.14, [s * (w / 2 + 0.08), yd + coamH * 0.45, pz], WHITE);
      }
    }

    // Safety rails along the fore and aft coaming tops (cross-deck walkway protection).
    for (const end of SIDES) {
      const rz = zc + end * (hLen / 2 + 0.26);
      b.box(w + 0.3, 0.06, 0.06, [0, yd + coamH + 1.05, rz], WHITE);
      if (!lite) b.box(w + 0.3, 0.045, 0.045, [0, yd + coamH + 0.55, rz], WHITE);
      const posts = lite ? 4 : 6;
      for (let p = 0; p <= posts; p++) {
        const px = (p / posts - 0.5) * (w + 0.2);
        b.box(0.055, 1.05, 0.055, [px, yd + coamH + 0.52, rz], WHITE);
      }
    }

    // Cross-deck access hatch and optional deck crane (matched to traffic model: L < 220).
    if (i < holdCount - 1) {
      const zk = z0 + pitch * (i + 1);
      const yk = deck(zk);
      b.box(2.2, 0.85, 1.8, [B * 0.18, yk + 0.42, zk], WHITE);
      b.box(2.35, 0.14, 1.95, [B * 0.18, yk + 0.88, zk], DARK);
      if (hasCranes && i % 2 === 0) crane(b, 0, yk, zk, lite);
    }

    // Full FX: air pipes (ballast tank vents) and red fire stations along both deck edges.
    if (!lite) {
      for (const s of SIDES) {
        const ex = s * (deck.halfAt(zc) - 1.35);
        // Gooseneck air pipe standpipe + bent vent head.
        b.cyl(0.22, 1.25, 0.22, [ex, yd + 0.62, zc - hLen * 0.36], WHITE);
        b.box(0.26, 0.26, 0.48, [ex, yd + 1.28, zc - hLen * 0.36 + 0.14], DARK);
        b.cyl(0.26, 0.16, 0.26, [ex, yd + 0.88, zc - hLen * 0.36], ACCENT_BLUE);
        // Fire hydrant & hose station every second hold.
        if (i % 2 === 0) {
          const fz = zc + hLen * 0.42;
          b.box(0.75, 1.05, 0.52, [ex, yd + 0.52, fz], FIRE);
          b.box(0.62, 0.62, 0.08, [ex - s * 0.36, yd + 0.56, fz], WHITE);
          b.cyl(0.14, 1.15, 0.14, [ex, yd + 0.58, fz + 0.46], FIRE);
          b.cyl(0.28, 0.08, 0.28, [ex, yd + 1.16, fz + 0.46], SAFETY);
        }
      }
    }
  }
}

// Moss LNG carrier: spherical tank covers (half-domes matching her traffic model's count and
// SOLAS V/22 sightline clearance), elevated fore-and-aft trunk deck / cryogenic pipe bridge and
// raised walkway along the dome shoulders, midships cargo manifold, and forecastle/foremast.
function lngDeck(b, spec, eye, deck, lite) {
  const { L, B } = spec;
  const [, eyeY, eyeZ] = eye;
  const tanks = L > 270 ? 5 : 4;
  const blind = Math.min(2 * L, 500);
  const z0 = eyeZ + 2.6, z1 = L / 2 - L * 0.12;
  const pitch = (z1 - z0) / tanks;
  const R = Math.min(B * 0.44, pitch * 0.48);
  const CATWALK = 0x586664, TRAY = 0x33403e, PIPE_CRYO = 0xdce2e0;
  const hemi = new b.THREE.SphereGeometry(1, lite ? 14 : 22, lite ? 6 : 10, 0, Math.PI * 2, 0, Math.PI * 0.54);
  const kSlope = eyeY / (L / 2 + blind - eyeZ);
  const sightAt = (z) => eyeY - kSlope * (z - eyeZ);

  const run = (from, to, fn) => {
    for (let z = from; z < to - 0.01; z += 24) { const e = Math.min(to, z + 24); fn((z + e) / 2, e - z); }
  };

  // Spherical tank skirts and half-domes under the SOLAS V/22 sightline.
  const domes = [];
  for (let i = 0; i < tanks; i++) {
    const zc = z0 + pitch * (i + 0.5);
    const yd = deck(zc);
    const yc = yd + R * 0.3;
    const room = sightAt(zc) - yc - 0.85;
    const h = clamp(Math.sqrt(Math.max(0, room * room - (kSlope * R) ** 2)), R * 0.45, R);
    domes.push({ zc, yd, yc, h });

    // Cylindrical steel skirt & base coaming collar.
    b.cyl(R * 1.9, R * 0.48, R * 1.9, [0, yd + R * 0.24, zc], 0xd2d6d0);
    b.cyl(R * 1.94, 0.55, R * 1.94, [0, yd + 0.28, zc], DARK);
    b.cyl(R * 1.95, 0.38, R * 1.95, [0, yd + R * 0.46, zc], STEEL);
    // Upper half-dome cover.
    b.add(hemi, { at: [0, yc, zc], scale: [R, h, R], color: DOME_WHITE });

    // Polar pipe-tower cap, cryogenic dome manifold header & inspection railing (strictly below sightline).
    const capY = yc + h - 0.16;
    b.cyl(4.4, 0.36, 4.4, [0, capY, zc], STEEL);
    b.cyl(2.8, 0.32, 2.8, [0, capY + 0.22, zc], WHITE);
    b.cyl(0.45, 3.6, 0.45, [-2.0, capY + 0.08, zc], PIPE_CRYO, AXLE);
    b.cyl(0.36, 3.6, 0.36, [-2.0, capY + 0.06, zc + 0.7], OCHRE, AXLE);
    if (!lite) {
      // Raised polar ring handrail & subtle dome insulation rib bands.
      for (const s of SIDES) {
        b.box(4.2, 0.06, 0.06, [0, capY + 0.58, zc + s * 2.1], WHITE);
        b.box(0.06, 0.06, 4.2, [s * 2.1, capY + 0.58, zc], WHITE);
      }
      b.cyl(R * 1.48, 0.22, R * 1.48, [0, yc + h * 0.68, zc], 0xd2d6d0);
    }
  }
  hemi.dispose();

  // Elevated fore-and-aft trunk deck / cryogenic pipe rack & raised walkway running between and
  // alongside the dome shoulders, clearly visible from the bridge while staying under SOLAS V/22.
  const bridgeX = -B * 0.32;
  const walkX = B * 0.33;
  for (let i = 0; i < domes.length; i++) {
    const d = domes[i];
    const zA = i === 0 ? z0 : (domes[i - 1].zc + d.zc) / 2;
    const zB = i === domes.length - 1 ? z1 : (d.zc + domes[i + 1].zc) / 2;
    const zm = (zA + zB) / 2, len = zB - zA;
    // Keep trunk height safely 1.8 m under the sightline over this span.
    const yMax = Math.min(sightAt(zA), sightAt(zB)) - 2.2;
    const ty = Math.min(yMax, d.yc + d.h * 0.74);
    // Starboard elevated trunk deck, 3 cryogenic headers & railed catwalk.
    b.box(3.4, 0.28, len, [bridgeX, ty, zm], STEEL);
    b.cyl(0.56, len, 0.56, [bridgeX - 0.85, ty + 0.46, zm], PIPE_CRYO, { rot: [Math.PI / 2, 0, 0] });
    b.cyl(0.56, len, 0.56, [bridgeX - 0.05, ty + 0.46, zm], PIPE, { rot: [Math.PI / 2, 0, 0] });
    b.cyl(0.44, len, 0.44, [bridgeX + 0.75, ty + 0.42, zm], OCHRE, { rot: [Math.PI / 2, 0, 0] });
    b.box(1.2, 0.14, len, [bridgeX + 1.55, ty + 0.15, zm], CATWALK);
    // Port elevated service walkway & fire main along the opposite shoulder.
    b.box(1.3, 0.16, len, [walkX, ty - 0.4, zm], CATWALK);
    b.cyl(0.32, len, 0.32, [walkX - 0.85, ty - 0.12, zm], FIRE, { rot: [Math.PI / 2, 0, 0] });
    if (!lite) {
      for (const s of SIDES) {
        b.box(0.06, 0.06, len, [bridgeX + 1.55 + s * 0.58, ty + 1.15, zm], WHITE);
        b.box(0.06, 0.06, len, [walkX + s * 0.62, ty + 0.62, zm], WHITE);
      }
    }
    // Branch cryogenic header connecting the trunk bridge to each dome's polar cap.
    const capY = d.yc + d.h - 0.16;
    beam(b, [bridgeX + 0.4, ty + 0.4, d.zc], [-2.0, capY + 0.1, d.zc], 0.42, PIPE_CRYO);
    beam(b, [bridgeX + 0.4, ty + 0.35, d.zc + 0.8], [-2.0, capY + 0.06, d.zc + 0.8], 0.32, OCHRE);
    if (!lite) beam(b, [bridgeX + 1.5, ty + 0.2, d.zc - 1.2], [-2.1, capY + 0.1, d.zc - 1.2], 0.9, CATWALK, 0.14);

    // Steel truss legs & cross-deck pipe valley bridge between adjacent domes.
    if (i < domes.length - 1) {
      const zv = zB, yv = deck(zv);
      const legH = ty - yv;
      for (const lx of [bridgeX - 1.2, bridgeX + 1.4, walkX]) {
        b.box(0.34, legH, 0.34, [lx, yv + legH / 2, zv], STEEL);
      }
      b.box(walkX - bridgeX + 2.6, 0.24, 2.2, [(bridgeX + walkX) / 2, ty - 0.2, zv], CATWALK);
      b.cyl(0.50, walkX - bridgeX + 1.2, 0.50, [(bridgeX + walkX) / 2, ty - 0.72, zv - 0.5], PIPE_CRYO, AXLE);
      if (!lite) {
        for (const s of SIDES) {
          b.box(walkX - bridgeX + 2.6, 0.06, 0.06, [(bridgeX + walkX) / 2, ty + 0.82, zv + s * 1.05], WHITE);
        }
      }
    }
  }

  // Lower weather-deck longitudinal pipe rack and walkways along the hull sides.
  const px = -B * 0.445, wx = B * 0.445;
  run(z0, z1, (zm, len) => {
    const ym = deck(zm);
    b.box(1.2, 0.12, len, [px, ym + 1.45, zm], CATWALK);
    b.box(1.2, 0.12, len, [wx, ym + 1.45, zm], CATWALK);
  });

  // Midships cargo manifold & compressor platform (in the valley between domes 2 and 3, visible from bridge).
  const mi = Math.floor(tanks / 2);
  const mz = z0 + pitch * mi;
  const my = deck(mz);
  const mTop = Math.min(sightAt(mz) - 2.6, my + 12.5);
  b.box(B * 0.92, 0.20, 9.6, [0, my + 0.14, mz], TRAY);
  for (const s of SIDES) {
    const mx = s * (B * 0.39);
    // Raised manifold house/frame rising toward the trunk bridge level so valves & arms show clearly.
    b.box(5.4, mTop - my, 8.8, [mx, my + (mTop - my) / 2, mz], 0x4b585c);
    b.box(5.8, 0.24, 9.2, [mx, mTop + 0.12, mz], STEEL);
    for (const [dz, d, col] of [[-2.7, 0.56, PIPE_CRYO], [-0.9, 0.56, PIPE_CRYO], [0.9, 0.48, OCHRE], [2.7, 0.56, PIPE_CRYO]]) {
      b.cyl(d, 7.6, d, [s * (B * 0.40), mTop + 0.92, mz + dz], col, AXLE);
      b.cyl(d * 1.65, 0.20, d * 1.65, [s * (B * 0.48), mTop + 0.92, mz + dz], DARK, AXLE);
      if (!lite) {
        b.box(0.62, 0.92, 0.62, [s * (B * 0.38), mTop + 1.25, mz + dz], FIRE);
        b.cyl(0.48, 0.09, 0.48, [s * (B * 0.38), mTop + 1.88, mz + dz], SAFETY);
      }
    }
    // Hose-handling crane beside the midships manifold (strictly under sightline).
    const cx = s * (B * 0.43), cz = mz - 5.8;
    const cTop = Math.min(sightAt(cz) - 2.8, mTop + 3.8);
    b.taper(0.55, 0.78, cTop - my, [cx, my + (cTop - my) / 2, cz], WHITE);
    b.box(1.6, 1.5, 2.1, [cx, cTop + 0.75, cz], OCHRE);
    beam(b, [cx, cTop + 1.0, cz + 0.7], [cx, cTop + 1.4, cz + 9.2], 0.44, OCHRE, 0.54);
  }
}

// Cruise ship: high forward bridge with overhanging wings, stepped forward superstructure faces,
// side balconies (dark panels + white rails), open bow mooring deck with windlasses & bollards,
// bridge-top radar mast, funnel, and lifeboats in davits along the promenade (Full FX).
function cruiseDeck(b, spec, mounts, deck, lite) {
  const { L, B, D, T } = spec;
  const fb = D - T;
  const [, eyeY, eyeZ] = mounts.eye;
  const levels = Math.round(clamp(L / 26, 7, 14));
  const hL = 2.9;
  const z0 = -L / 2 + L * 0.07;
  const z1 = L / 2 - L * 0.2;
  const bridgeFloor = eyeY - 1.75;
  const bridgeFront = eyeZ - 0.3;
  const top = fb + levels * hL;

  // Lower accommodation decks (k = 0..levels-4, strictly below bridgeFloor) with stepped forward terraces.
  for (let k = 0; k <= levels - 4; k++) {
    // Stepped forward facade below the bridge so the terraced decks & bow mooring deck show clearly ahead.
    const step = k === levels - 4 ? 5.6 : k === levels - 5 ? 2.4 : 0;
    const front = z1 - step;
    const aft = z0 + Math.max(0, k - levels + 4) * L * 0.035;
    const w = B * (k < levels - 2 ? 0.98 : 0.86);
    const y = fb + k * hL;
    b.box(w, hL, front - aft, [0, y + hL / 2, (front + aft) / 2], CRUISE_WHITE);

    // Forward-facing panoramic window band and open white terrace handrail (never blocking sightline).
    b.box(w * 0.86, hL * 0.48, 0.14, [0, y + hL * 0.56, front + 0.04], GLASS);
    b.box(w * 0.98, 0.12, 0.22, [0, y + hL + 0.04, front + 0.08], CRUISE_WHITE);
    if (k >= levels - 6) {
      // Sleek open terrace rail + warm teak deck strip on the stepped forward observation decks.
      b.box(w * 0.92, 0.06, 2.8, [0, y + hL + 0.04, front - 1.4], TEAK);
      b.box(w * 0.94, 0.055, 0.055, [0, y + hL + 0.92, front - 0.10], CRUISE_WHITE);
      const posts = lite ? 6 : 12;
      for (let p = 0; p <= posts; p++) {
        const px = (p / posts - 0.5) * w * 0.94;
        b.box(0.045, 0.90, 0.045, [px, y + hL + 0.46, front - 0.10], CRUISE_WHITE);
      }
    }

    // Side balcony bands: dark recessed cabin glazing, white deck slab edge and white rails.
    for (const s of SIDES) {
      const sx = s * (w / 2 + 0.05);
      b.box(0.14, hL * 0.54, front - aft - 2, [sx, y + hL * 0.56, (front + aft) / 2], GLASS);
      b.box(0.36, 0.18, front - aft, [sx + s * 0.14, y + 0.09, (front + aft) / 2], CRUISE_WHITE);
      b.box(0.06, 0.08, front - aft - 1, [sx + s * 0.26, y + 1.04, (front + aft) / 2], CRUISE_WHITE);
      if (!lite && k >= 2) {
        const stepZ = 9;
        for (let bz = aft + 6; bz < front - 4; bz += stepZ) {
          b.box(0.32, hL * 0.88, 0.12, [sx + s * 0.14, y + hL * 0.46, bz], CRUISE_WHITE);
        }
      }
    }
  }

  // Open sun-deck promenade behind the bridge, with upper decks (k = levels-2, levels-1) stepped aft
  // so looking aft/quarter shows the white cruise superstructure and blue funnel instead of a close wall.
  b.box(B * 0.86, 0.08, 13, [0, bridgeFloor + 0.04, eyeZ - 10.6], TEAK);
  for (let k = levels - 2; k < levels; k++) {
    const front = Math.min(eyeZ - 16 - (k - (levels - 2)) * 5, z1 - Math.max(0, k - levels + 5) * L * 0.012);
    const aft = z0 + Math.max(0, k - levels + 4) * L * 0.035;
    const w = B * 0.84;
    const y = fb + k * hL;
    b.box(w, hL, front - aft, [0, y + hL / 2, (front + aft) / 2], CRUISE_WHITE);
    b.box(w * 0.82, hL * 0.46, 0.14, [0, y + hL * 0.56, front + 0.04], GLASS);
    for (const s of SIDES) {
      b.box(0.14, hL * 0.50, front - aft - 2, [s * (w / 2 + 0.05), y + hL * 0.56, (front + aft) / 2], GLASS);
    }
  }

  // Cantilevered bridge wings reaching well past the hull sides (under-wing fairing + docking stand).
  const wingSpan = B + 4.4;
  b.box(wingSpan, 0.55, 3.8, [0, bridgeFloor - 0.36, bridgeFront - 1.7], CRUISE_WHITE);
  for (const s of SIDES) {
    beam(b, [s * (B * 0.48), bridgeFloor - 2.6, bridgeFront - 1.7], [s * (wingSpan / 2 - 0.4), bridgeFloor - 0.4, bridgeFront - 1.7], 0.36, CRUISE_WHITE, 0.55);
    // Sleek white-and-charcoal wing-end docking conning console.
    const wx = s * (wingSpan / 2 - 0.72);
    b.box(0.88, 0.92, 0.68, [wx, bridgeFloor + 0.46, bridgeFront - 0.90], CRUISE_WHITE);
    b.box(0.92, 0.16, 0.74, [wx, bridgeFloor + 0.98, bridgeFront - 0.90], 0x2a363e);
  }

  // Lifeboats / tenders in davits along the promenade deck (Full FX), visible looking aft from the wings.
  if (!lite) {
    const boatCount = Math.round(L / 28);
    const bz0 = z0 + L * 0.12, bz1 = z1 - L * 0.06;
    const bStep = (bz1 - bz0) / boatCount;
    const boatY = fb + 4.4 * hL;
    for (let i = 0; i < boatCount; i++) {
      const bz = bz0 + bStep * (i + 0.5);
      for (const s of SIDES) {
        const bx = s * (B * 0.50 + 1.25);
        b.box(2.2, 1.4, bStep * 0.72, [bx, boatY, bz], ORANGE);
        b.box(2.0, 0.68, bStep * 0.62, [bx, boatY + 0.88, bz], CRUISE_WHITE);
        b.box(2.05, 0.34, bStep * 0.38, [bx, boatY + 0.90, bz], GLASS);
        for (const end of SIDES) {
          const dz = bz + end * bStep * 0.38;
          b.box(1.5, 0.24, 0.24, [s * (B * 0.49 + 0.45), boatY + 1.62, dz], CRUISE_WHITE);
          b.box(0.24, 2.3, 0.24, [s * (B * 0.49 - 0.12), boatY + 0.58, dz], CRUISE_WHITE);
          beam(b, [s * (B * 0.49 + 1.10), boatY + 1.62, dz], [bx, boatY + 0.72, dz], 0.06, DARK);
        }
      }
    }
  }

  // Open bow mooring deck forward of the superstructure (z = z1..L/2): windlasses, bollards, helipad, bow post.
  const wz = L * 0.425, wy = deck(wz);
  const wSpan = deck.halfAt(wz) * 1.45;
  for (const s of SIDES) {
    const wx = s * wSpan * 0.34;
    drum(b, wx, wy + 1.15, wz, 1.15, CRUISE_WHITE, lite);
    const hawse = [wx * 0.74, deck(L * 0.468) + 0.22, L * 0.468];
    beam(b, [wx, wy + 0.52, wz], hawse, 0.22, DARK);
    b.cyl(1.15, 0.24, 1.15, hawse, STEEL);
    b.cyl(0.75, 0.28, 0.75, hawse, RUBBER);
    for (const bz of [z1 + 10, z1 + 22, wz - 6, wz + 6]) {
      const bx = s * (deck.halfAt(bz) - 1.65);
      const by = deck(bz);
      b.box(1.6, 0.22, 0.9, [bx, by + 0.11, bz], DARK);
      for (const k of SIDES) {
        b.cyl(0.42, 0.85, 0.42, [bx + k * 0.38, by + 0.48, bz], DARK);
        b.cyl(0.52, 0.09, 0.52, [bx + k * 0.38, by + 0.92, bz], SAFETY);
      }
    }
  }
  const hz = (z1 + wz) / 2 - 2, hy = deck(hz) + 0.06;
  b.cyl(12.5, 0.08, 12.5, [0, hy, hz], 0x2f5f52);
  b.cyl(11.4, 0.10, 11.4, [0, hy + 0.01, hz], SAFETY);
  b.cyl(10.7, 0.11, 10.7, [0, hy + 0.02, hz], 0x2f5f52);
  b.box(0.6, 0.13, 5.2, [-1.5, hy + 0.03, hz], CRUISE_WHITE);
  b.box(0.6, 0.13, 5.2, [1.5, hy + 0.03, hz], CRUISE_WHITE);
  b.box(3.4, 0.13, 0.6, [0, hy + 0.03, hz], CRUISE_WHITE);
  const [, ancY, ancZ] = mounts.anchorFwd;
  const ancBase = deck(ancZ);
  b.taper(0.08, 0.16, ancY - ancBase, [0, (ancY + ancBase) / 2, ancZ], CRUISE_WHITE);
  b.cyl(0.24, 0.34, 0.24, [0, ancY, ancZ], DARK);

  // Bridge-top mast with radar scanners at mounts.mastheadFwd (rising from bridge roof, clear of eye).
  const [, fwdY, mastZ] = mounts.mastheadFwd;
  const bridgeRoof = eyeY + 1.15;
  b.taper(0.18, 0.36, fwdY + 0.6 - bridgeRoof, [0, (fwdY + 0.6 + bridgeRoof) / 2, mastZ], CRUISE_WHITE);
  b.box(6.2, 0.18, 0.26, [0, fwdY - 1.4, mastZ], CRUISE_WHITE);
  b.box(5.0, 0.24, 0.36, [0, fwdY - 2.2, mastZ + 1.0], DARK);
  b.box(3.6, 0.22, 0.32, [0, fwdY - 3.6, mastZ - 0.9], DARK);
  for (const s of SIDES) b.sphere(2.2, 2.2, 2.2, [s * 3.8, bridgeRoof + 1.2, mastZ - 1.5], CRUISE_WHITE);

  // Iconic funnel and aft mast.
  const funnelZ = z0 + L * 0.16;
  b.cyl(B * 0.28, 12, L * 0.06, [0, top + 6, funnelZ], ACCENT_BLUE);
  b.cyl(B * 0.285, 2.4, L * 0.061, [0, top + 7.4, funnelZ], CRUISE_WHITE);
  b.cyl(B * 0.29, 1.2, L * 0.062, [0, top + 11.4, funnelZ], DARK);
  if (mounts.mastheadAft) {
    const [, aftY, aftZ] = mounts.mastheadAft;
    b.taper(0.16, 0.30, aftY + 0.5 - top, [0, (aftY + 0.5 + top) / 2, aftZ], CRUISE_WHITE);
  }
}

// Stern trawler: forward whaleback shelter deck, lower house under the wheelhouse, working aft
// deck with twin trawl winches, net drum, stern ramp, rust-streaked gallows & bulwark fittings,
// tall ochre A-frame stern gantry, and Rule 26 light masts matching her mounts.
function trawlerDeck(b, spec, mounts, deck, lite) {
  const { L, B } = spec;
  const [, eyeY, eyeZ] = mounts.eye;
  const wz = mounts.mastheadFwd[2];
  const floor = eyeY - 1.75;

  // Forward whaleback / shelter deck forecastle: stepped white shelter crown with anti-slip walkway,
  // hatch, vents, windlass & weathered grab rails (kept well below SOLAS V/22 sightline).
  const wbZ = L * 0.365, wbLen = L * 0.165;
  const wbY = deck(wbZ), wbH = 1.12;
  const wbW = Math.min(B * 0.76, deck.halfAt(wbZ) * 1.84);
  b.box(wbW, wbH, wbLen, [0, wbY + wbH / 2, wbZ], 0xdcdbd4);
  b.box(wbW * 0.86, 0.14, wbLen * 0.90, [0, wbY + wbH + 0.07, wbZ], 0x5c6662);
  // Forward deck hatch, gooseneck vents and safety rail on the whaleback roof.
  b.box(1.35, 0.26, 1.25, [0, wbY + wbH + 0.24, wbZ - 0.6], RUST);
  b.box(1.45, 0.08, 1.35, [0, wbY + wbH + 0.40, wbZ - 0.6], DARK);
  for (const s of SIDES) {
    b.cyl(0.24, 0.75, 0.24, [s * (wbW * 0.34), wbY + wbH + 0.40, wbZ - wbLen * 0.32], WHITE);
    b.cyl(0.36, 0.14, 0.36, [s * (wbW * 0.34), wbY + wbH + 0.78, wbZ - wbLen * 0.32], RUST);
    b.box(0.05, 0.05, wbLen * 0.88, [s * (wbW * 0.44), wbY + wbH + 0.56, wbZ], WHITE);
    if (!lite) {
      for (const dz of [-wbLen * 0.4, 0, wbLen * 0.4]) {
        b.box(0.045, 0.56, 0.045, [s * (wbW * 0.44), wbY + wbH + 0.28, wbZ + dz], WHITE);
      }
    }
  }
  // Anchor windlass & mooring bollards on the whaleback bow.
  const bowZ = L * 0.42, bowY = deck(bowZ) + wbH;
  drum(b, 0, bowY + 0.36, bowZ - 0.5, 0.42, DARK, lite);
  for (const s of SIDES) {
    b.cyl(0.22, 0.44, 0.22, [s * 1.1, deck(L * 0.455) + 0.22, L * 0.455], DARK);
    b.cyl(0.28, 0.08, 0.28, [s * 1.1, deck(L * 0.455) + 0.46, L * 0.455], RUST);
  }

  // Lower accommodation house directly beneath the wheelhouse (ending cleanly at eyeZ - 2.9 so
  // looking aft shows the twin split trawl winches and full working deck).
  const houseZ0 = eyeZ - 2.95, houseZ1 = eyeZ + 1.25;
  const houseH = floor - deck((houseZ0 + houseZ1) / 2);
  const houseW = B * 0.64;
  b.box(houseW, houseH, houseZ1 - houseZ0, [0, floor - houseH / 2, (houseZ0 + houseZ1) / 2], 0xe2e1d8);
  // Off-centre exhaust uptake casing to port, keeping the direct astern sightline open.
  const stX = B * 0.28, stZ = houseZ0 + 0.4;
  b.cyl(0.64, 3.8, 0.78, [stX, floor + 1.9, stZ], 0x2a4562);
  b.cyl(0.68, 0.45, 0.82, [stX, floor + 3.5, stZ], DARK);
  b.cyl(0.34, 0.55, 0.34, [stX, floor + 3.9, stZ], RUBBER);

  // Working trawl deck aft (z = -L/2..houseZ0): twin split trawl winches, net drum, stern ramp.
  const winZ = houseZ0 - 3.6, winY = deck(winZ);
  for (const s of SIDES) {
    drum(b, s * B * 0.25, winY + 1.05, winZ, 1.02, 0x2b4b6e, lite);
    // Warp guide bollard & hydraulic guard frame aft of each winch.
    b.box(0.22, 1.1, 0.22, [s * B * 0.26, winY + 0.55, winZ - 1.9], RUST);
    b.cyl(0.34, 0.9, 0.34, [s * B * 0.26, winY + 0.48, winZ - 1.9], STEEL);
  }
  // Large central net drum wound with green-brown trawl net.
  const netZ = -L * 0.22, netY = deck(netZ);
  const netW = B * 0.50;
  b.cyl(1.75, netW, 1.75, [0, netY + 1.32, netZ], 0x3b5244, AXLE);
  for (const s of SIDES) {
    b.cyl(2.25, 0.15, 2.25, [s * (netW / 2 + 0.08), netY + 1.32, netZ], 0x2b4b6e, AXLE);
    b.box(0.28, 1.52, 1.55, [s * (netW / 2 + 0.32), netY + 0.76, netZ], rustColour(netZ, netY, 0x2b4b6e));
    // Warp cable running aft from trawl winches to stern gantry blocks.
    beam(b, [s * B * 0.25, winY + 1.15, winZ - 0.6], [s * B * 0.33, deck(-L * 0.45) + 2.8, -L / 2 + 1.6], 0.055, DARK);
  }
  if (!lite) {
    for (let x = -B * 0.28; x <= B * 0.28; x += 0.9) {
      b.box(0.22, 0.05, Math.abs(houseZ0 - (-L * 0.36)), [x, netY + 0.04, (houseZ0 - L * 0.36) / 2], 0x5c5346);
    }
  }

  // Stern ramp sloping down to the transom, with heavy flared ramp coamings.
  const rZ0 = -L * 0.34, rZ1 = -L / 2 + 0.25;
  const rY0 = deck(rZ0), rY1 = Math.max(0.25, deck(rZ1) - 1.35);
  const rampW = B * 0.36;
  beam(b, [0, rY0 + 0.05, rZ0], [0, rY1, rZ1], rampW, 0x4b4a48, 0.16);
  for (const s of SIDES) {
    b.box(0.32, 1.15, Math.abs(rZ0 - rZ1), [s * (rampW / 2 + 0.16), (rY0 + rY1) / 2 + 0.55, (rZ0 + rZ1) / 2], rustColour(rZ0, rY0, 0x394b58));
    const gx = s * (deck.halfAt(-L * 0.32) - 0.35);
    b.box(0.18, 1.55, 2.4, [gx, deck(-L * 0.32) + 0.85, -L * 0.32], RUST);
    b.box(0.24, 0.18, 2.45, [gx, deck(-L * 0.32) + 1.62, -L * 0.32], RUST_DARK);
    if (!lite) {
      for (const dz of [-0.9, 0, 0.9]) {
        b.box(0.28, 1.5, 0.14, [gx, deck(-L * 0.32) + 0.85, -L * 0.32 + dz], DARK);
      }
    }
  }

  // Heavy ochre A-frame stern gantry at mounts.mastheadAft (gz = -L/2 + 1.6).
  const [, gLightY, gz] = mounts.mastheadAft;
  const gy = deck(gz);
  const gTop = gLightY - 0.4;
  const legX = B * 0.37;
  for (const s of SIDES) {
    beam(b, [s * legX, gy, gz + 1.8], [s * legX * 0.92, gTop, gz], 0.42, OCHRE, 0.42);
    beam(b, [s * legX, gy, gz - 1.2], [s * legX * 0.92, gTop, gz], 0.42, rustColour(gz + s, gy, OCHRE), 0.42);
    b.box(0.65, 0.55, 0.65, [s * legX, gy + 0.28, gz + 1.8], RUST);
    b.box(0.65, 0.55, 0.65, [s * legX, gy + 0.28, gz - 1.2], RUST_DARK);
    beam(b, [s * legX * 0.92, gTop - 2.2, gz], [s * legX * 0.56, gTop, gz], 0.24, OCHRE);
    b.box(0.45, 0.72, 0.36, [s * legX * 0.86, gTop - 0.85, gz], DARK);
    if (!lite) beam(b, [s * legX, gy + 3.2, gz + 1.3], [s * legX, gy + 3.2, gz - 0.9], 0.20, OCHRE);
  }
  b.box(legX * 1.96, 0.52, 0.54, [0, gTop, gz], OCHRE);
  b.box(0.55, 0.85, 0.45, [0, gTop - 0.68, gz], SAFETY);
  b.cyl(0.16, 0.55, 0.16, [0, gLightY - 0.12, gz], WHITE);
  b.cyl(0.22, 0.28, 0.22, [0, gLightY, gz], DARK);

  // Wheelhouse-roof mast for Rule 26 lights & radar at mounts.mastheadFwd (z = wz).
  const [, fwdY] = mounts.mastheadFwd;
  const mastBase = eyeY + 1.06;
  b.taper(0.08, 0.15, fwdY + 0.2 - mastBase, [0, (fwdY + 0.2 + mastBase) / 2, wz], WHITE);
  b.box(1.9, 0.12, 0.16, [0, fwdY - 1.2, wz], WHITE);
  b.box(1.7, 0.18, 0.26, [0, mastBase + 1.4, wz + 0.55], DARK);
  for (let k = 0; k < 2; k++) {
    const ly = mounts.stack.top - k * mounts.stack.step;
    b.box(0.55, 0.08, 0.14, [0.22, ly - 0.12, wz], WHITE);
    b.cyl(0.20, 0.32, 0.20, [0.42, ly, wz], k === 0 ? 0x2f8f5b : WHITE);
  }
  b.cyl(0.20, 0.30, 0.20, [0, fwdY, wz], DARK);
}

// Pilot boat: high-visibility orange hull with thick black rubber fender collar (in shell),
// foredeck boarding platform and safety handrails, aft rescue deck, and short roof mast with
// radar radome and Rule 29 white-over-red pilot lights.
function pilotDeck(b, spec, mounts, deck, lite) {
  const { L, B } = spec;
  const [, eyeY, eyeZ] = mounts.eye;
  const floor = eyeY - 1.52;

  // Lower orange cabin trunk cleanly below eyeY - 1.52 and forward brow clear of 1 m sphere.
  const cabZ0 = -L * 0.12, cabZ1 = eyeZ + 1.45;
  const cabH = Math.max(0.12, floor - deck((cabZ0 + cabZ1) / 2));
  b.box(B * 0.62, cabH, cabZ1 - cabZ0, [0, floor - cabH / 2, (cabZ0 + cabZ1) / 2], ORANGE);
  const browZ = eyeZ + 1.72, browY = deck(browZ);
  b.box(B * 0.56, 0.30, 0.52, [0, browY + 0.15, browZ], ORANGE);

  // Foredeck non-skid boarding platform (z = 4.8..7.4) with yellow safety edge and twin handrails.
  const pZ0 = eyeZ + 1.92, pZ1 = L * 0.435;
  const pZm = (pZ0 + pZ1) / 2, pLen = pZ1 - pZ0;
  const pY = deck(pZm);
  b.box(B * 0.44, 0.10, pLen, [0, pY + 0.05, pZm], 0x3a4044);
  for (const s of SIDES) {
    b.box(0.08, 0.12, pLen, [s * B * 0.22, pY + 0.06, pZm], SAFETY);
    const r0 = [s * 0.80, deck(pZ0) + 0.70, pZ0];
    const r1 = [s * 0.64, deck(pZ1) + 0.54, pZ1];
    beam(b, r0, r1, 0.045, CHROME);
    const mid0 = [r0[0], r0[1] - 0.30, r0[2]];
    const mid1 = [r1[0], r1[1] - 0.24, r1[2]];
    if (!lite) beam(b, mid0, mid1, 0.028, CHROME);
    const stanchions = lite ? 3 : 5;
    for (let k = 0; k < stanchions; k++) {
      const t = k / (stanchions - 1);
      const sx = r0[0] + (r1[0] - r0[0]) * t;
      const sz = r0[2] + (r1[2] - r0[2]) * t;
      const sy = r0[1] + (r1[1] - r0[1]) * t;
      beam(b, [sx, deck(sz) + 0.04, sz], [sx, sy, sz], 0.038, CHROME);
    }
    b.cyl(0.14, 0.28, 0.14, [s * 1.12, deck(pZ0 + 0.5) + 0.14, pZ0 + 0.5], DARK);
  }
  b.box(0.75, 0.14, 0.75, [0, deck(pZ0 + 0.65) + 0.12, pZ0 + 0.65], DARK);
  const bittZ = L * 0.455, bittY = deck(bittZ);
  b.cyl(0.18, 0.36, 0.18, [0, bittY + 0.18, bittZ], DARK);
  b.cyl(0.10, 0.58, 0.10, [0, bittY + 0.28, bittZ], STEEL, AXLE);

  // Aft working / rescue deck (z = -L/2..cabZ0): engine hatches, MOB recovery rail, bollards.
  const aZ = -L * 0.28, aY = deck(aZ);
  for (const s of SIDES) {
    b.box(1.1, 0.12, 1.8, [s * 0.85, aY + 0.08, aZ], 0x454a4f);
    b.cyl(0.16, 0.36, 0.16, [s * 1.75, deck(-L * 0.44) + 0.18, -L * 0.44], DARK);
    beam(b, [s * 1.1, deck(-L * 0.48), -L * 0.48], [s * 1.1, deck(-L * 0.48) + 0.82, -L * 0.48], 0.045, CHROME);
  }
  beam(b, [-1.1, deck(-L * 0.48) + 0.82, -L * 0.48], [1.1, deck(-L * 0.48) + 0.82, -L * 0.48], 0.045, CHROME);

  // Short roof mast with radar radome and Rule 29 lights at mounts.mastheadFwd / mounts.stack.
  const [, fwdY, mastZ] = mounts.mastheadFwd;
  const mastBase = eyeY + 0.92;
  const mastTop = mounts.stack.top + 0.22;
  for (const s of SIDES) {
    beam(b, [s * 0.58, mastBase, mastZ - 0.35], [s * 0.18, mastBase + 1.45, mastZ], 0.09, WHITE);
  }
  b.box(0.55, 0.10, 0.45, [0, mastBase + 1.48, mastZ + 0.12], WHITE);
  b.taper(0.055, 0.09, mastTop - (mastBase + 1.4), [0, (mastTop + mastBase + 1.4) / 2, mastZ], WHITE);
  b.cyl(0.68, 0.28, 0.68, [0, mastBase + 1.68, mastZ + 0.22], WHITE);
  b.cyl(0.70, 0.06, 0.70, [0, mastBase + 1.66, mastZ + 0.22], ORANGE);
  b.box(1.8, 0.08, 0.10, [0, fwdY - 0.35, mastZ], WHITE);
  b.cyl(0.14, 0.22, 0.14, [0, fwdY, mastZ], DARK);
  b.cyl(0.16, 0.24, 0.16, [0, mounts.stack.top, mastZ], WHITE);
  b.cyl(0.16, 0.24, 0.16, [0, mounts.stack.top - mounts.stack.step, mastZ], FIRE);
}

// Motor yacht (12 m): white GRP hull, teak-coloured side decks, foredeck sun pad, stainless bow
// rail (in shell), bow roller with plough anchor, raked helm brow, aft cockpit and small radar arch.
function motorboatDeck(b, spec, mounts, deck, lite) {
  const { L, B } = spec;
  const [, eyeY, eyeZ] = mounts.eye;
  const GRP = 0xf4f4f0, CUSHION = 0xefeae0, BOLSTER = 0x3b4d63, TEAK_SEAM = 0x7c5f3a;

  // Raised white GRP foredeck coachroof leaving warm teak side decks exposed on port & starboard.
  const fZ0 = eyeZ + 1.68, fZ1 = L * 0.42;
  const fZm = (fZ0 + fZ1) / 2, fLen = fZ1 - fZ0;
  const fY = deck(fZm);
  b.box(B * 0.56, 0.26, fLen, [0, fY + 0.10, fZm], GRP);

  // Foredeck tufted sun pad cushion & dark-navy bolster headrest (prominent through windscreen).
  const padZ = fZ0 + fLen * 0.42, padLen = fLen * 0.58, padW = B * 0.48;
  const padY = deck(padZ) + 0.28;
  b.box(padW, 0.16, padLen, [0, padY, padZ], CUSHION);
  b.cyl(0.22, padW * 0.96, 0.22, [0, padY + 0.09, padZ - padLen * 0.42], BOLSTER, AXLE);
  if (!lite) {
    for (const s of [-0.33, 0, 0.33]) {
      b.box(0.025, 0.17, padLen * 0.96, [s * padW, padY + 0.01, padZ], 0xd4cebe);
    }
    const hatchZ = fZ1 - 0.36;
    b.box(0.62, 0.07, 0.56, [0, deck(hatchZ) + 0.26, hatchZ], CHROME);
    b.box(0.52, 0.08, 0.46, [0, deck(hatchZ) + 0.27, hatchZ], GLASS);
    for (const s of SIDES) {
      for (const off of [0.16, 0.30, 0.44]) {
        const tz = 1.8, tLen = 6.2;
        const tx = s * (B * 0.47 - off);
        b.box(0.018, 0.02, tLen, [tx, deck(tz) + 0.03, tz], TEAK_SEAM);
      }
      for (const cz of [4.2, 0.6, -4.6]) {
        b.box(0.08, 0.06, 0.26, [s * (deck.halfAt(cz) - 0.14), deck(cz) + 0.05, cz], CHROME);
      }
    }
  }

  // Bow roller, windlass and stainless plough/Delta anchor at the stem.
  const bowZ = L * 0.485, bowY = deck(bowZ);
  b.box(0.18, 0.10, 0.72, [0, bowY + 0.07, bowZ + 0.18], CHROME);
  for (const s of SIDES) b.box(0.03, 0.16, 0.66, [s * 0.09, bowY + 0.10, bowZ + 0.18], CHROME);
  b.cyl(0.12, 0.18, 0.12, [0, bowY + 0.10, bowZ + 0.44], RUBBER, AXLE);
  b.cyl(0.22, 0.16, 0.22, [0, deck(bowZ - 0.55) + 0.12, bowZ - 0.55], CHROME);
  b.cyl(0.12, 0.22, 0.12, [0, deck(bowZ - 0.55) + 0.16, bowZ - 0.55], DARK);
  beam(b, [0, bowY + 0.14, bowZ - 0.05], [0, bowY + 0.04, bowZ + 0.62], 0.055, CHROME);
  b.cone(0.22, 0.48, [0, bowY - 0.06, bowZ + 0.66], CHROME, { rot: [2.15, 0, 0] });
  beam(b, [-0.14, bowY - 0.16, bowZ + 0.55], [0.14, bowY - 0.16, bowZ + 0.55], 0.04, CHROME);

  // Aft cockpit sole, wrap-around cream lounge seating and teak swim platform.
  const cZ0 = -L * 0.44, cZ1 = eyeZ - 1.45;
  const cY = deck((cZ0 + cZ1) / 2);
  b.box(B * 0.68, 0.45, 0.62, [0, cY + 0.24, cZ0 + 0.35], CUSHION);
  b.box(B * 0.68, 0.36, 0.18, [0, cY + 0.62, cZ0 + 0.08], CUSHION);
  for (const s of SIDES) {
    b.box(0.52, 0.42, Math.abs(cZ1 - cZ0) * 0.65, [s * B * 0.30, cY + 0.22, (cZ0 + cZ1) / 2], CUSHION);
  }
  b.box(B * 0.86, 0.16, 0.82, [0, deck(-L / 2) - 0.52, -L / 2 - 0.32], TEAK);

  // Small swept-back white GRP radar arch aft at mounts.mastheadFwd (z = -1.92).
  const [, topY, archZ] = mounts.mastheadFwd;
  const archY = topY - 0.9;
  const archBaseY = deck(archZ) + 0.15;
  const legX = B * 0.35;
  for (const s of SIDES) {
    beam(b, [s * legX, archBaseY, archZ + 0.55], [s * legX * 0.84, archY, archZ], 0.22, GRP, 0.38);
    if (!lite) beam(b, [s * (legX - 0.08), archBaseY + 0.8, archZ + 0.42], [s * legX * 0.86, archY - 0.15, archZ + 0.04], 0.06, 0x4f6880, 0.12);
  }
  b.box(legX * 1.72, 0.24, 0.48, [0, archY, archZ], GRP);
  b.cyl(0.56, 0.24, 0.56, [0, archY + 0.24, archZ + 0.04], GRP);
  b.cyl(0.58, 0.05, 0.58, [0, archY + 0.22, archZ + 0.04], 0x4f6880);
  b.taper(0.025, 0.04, topY - archY, [0, (topY + archY) / 2, archZ - 0.12], CHROME);
  b.cyl(0.09, 0.14, 0.09, [0, topY, archZ - 0.12], WHITE);
  if (!lite) {
    b.cyl(0.14, 0.08, 0.14, [0.75, archY + 0.16, archZ], GRP);
    b.taper(0.008, 0.014, 1.4, [-0.82, archY + 0.78, archZ], GRP);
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

/**
 * The ships with a near deck of their own (every own ship in js/fleet.js). Any type outside this
 * set falls back in view3d.js to its traffic model.
 */
export const NEAR_DECKS = new Set([
  'container', 'tanker', 'bulk', 'lng', 'coaster', 'cruise', 'ferry', 'tug', 'trawler', 'pilot', 'motorboat'
]);

/** Build the lookout's hull and opaque light occluders, merged by material. */
/** `shipLight` (js/ship-light.js), if any, gives her deck its paint and its light. */
export function buildOwnShip(THREE, spec, mounts, lite, shipLight = null) {
  const group = new THREE.Group();
  group.name = 'ownship-near';
  const b = createPartBuilder(THREE);
  const deck = shell(b, spec, lite);
  const { type, B, L } = spec;
  const [, eyeY, eyeZ] = mounts.eye;
  if (type === 'cruise') {
    cruiseDeck(b, spec, mounts, deck, lite);
  } else if (type === 'trawler') {
    trawlerDeck(b, spec, mounts, deck, lite);
  } else if (type === 'pilot') {
    pilotDeck(b, spec, mounts, deck, lite);
  } else if (type === 'motorboat') {
    motorboatDeck(b, spec, mounts, deck, lite);
  } else {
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
    if (type === 'bulk') bulkDeck(b, spec, eyeZ, deck, lite);
    if (type === 'lng') lngDeck(b, spec, mounts.eye, deck, lite);
  }
  const { paint, cargo } = b.finish();
  const enamel = new THREE.MeshLambertMaterial({ vertexColors: true });
  group.add(new THREE.Mesh(paint, enamel));
  const freight = cargo && containerMaterial(THREE, cargo, lite);
  if (freight) group.add(new THREE.Mesh(cargo, freight));
  // Keep shadow detail under moonlight: ACES crushes the dark end of
  // diffuse paint to black, especially after the corrugation map.
  enamel.toneMapped = false;
  if (freight) freight.toneMapped = false;
  shipLight?.patch(enamel, 'deck');
  if (freight) shipLight?.patch(freight, 'box');
  const moon = new THREE.Color(0x9daecc), sun = new THREE.Color(1.36, 1.36, 1.36);
  return {
    group, deck,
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
