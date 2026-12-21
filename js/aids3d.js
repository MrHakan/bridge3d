/* ==========================================================================
   Bridge 3D — aids to navigation in the 3D window
   --------------------------------------------------------------------------
   Builds every charted buoy, beacon and light of an area to the IALA
   Maritime Buoyage System (Region A): body shape and colours, topmark, and
   a light that shows its charted character, sector colour by the
   observer's bearing, and fades at the smaller of its luminous range in the
   present visibility and its geographic range from the bridge eye.

   The same light records feed the ECDIS (js/chart/lights.js), so a light
   flashes in the window exactly as the chart describes it.

   Draw cost: all mark bodies share a few unit geometries drawn as one
   instanced mesh each; one glow sprite per light.
   ========================================================================== */

import { chartLights, sectorFor, lightLevel, luminousRange, geographicRange, drawnElevation } from './chart/lights.js';
import { markColours, markPattern, markTopmark, topmarkColour } from './chart/iala.js';
import { LIGHT_COLOURS } from './colreg/lights.js';
import { nearGlow } from './near-glow.js';

const NM = 1852;
const KN = NM / 3600;
const RAD = Math.PI / 180;

/**
 * Floating buoy lean and sink in a stream `(ce, cn)` (m/s, east and north).
 * Scene frame: x = -east, y = up, z = north. Writes into `out` (reused per frame).
 * Tilts down-stream by clamp(speedKn * 4.2, 0, 18) deg and pulls down by -0.06 * speedKn m.
 */
export function buoyStreamLean(ce, cn, out = { speedKn: 0, angleDeg: 0, angle: 0, sink: 0, dx: 0, dz: 0, axisX: 0, axisZ: 0 }) {
  const speed = Math.hypot(ce, cn);
  if (!(speed > 1e-6)) {
    out.speedKn = 0; out.angleDeg = 0; out.angle = 0; out.sink = 0;
    out.dx = 0; out.dz = 0; out.axisX = 0; out.axisZ = 0;
    return out;
  }
  const speedKn = speed / KN;
  const angleDeg = Math.min(18, Math.max(0, speedKn * 4.2));
  // Down-stream unit vector in scene XZ (x = -east, z = north); tilt axis = up x dir = (dz, 0, -dx).
  const dx = -ce / speed;
  const dz = cn / speed;
  out.speedKn = speedKn;
  out.angleDeg = angleDeg;
  out.angle = angleDeg * RAD;
  out.sink = -0.06 * speedKn;
  out.dx = dx;
  out.dz = dz;
  out.axisX = dz;
  out.axisZ = -dx;
  return out;
}
// Saturated IALA marine enamel paints (mildly weathered, not neon); charcoal black stays readable out of shadow.
const PAINT = Object.freeze({
  red: 0xb8241e, green: 0x167c3b, yellow: 0xe2ad16, black: 0x2c3238, white: 0xe6e3da,
  blue: 0x1d4ea6, orange: 0xd6681a, grey: 0x7a8188,
  steel: 0x454d56, galv: 0x8d969f, concrete: 0x90928c, fouling: 0x24312b,
  lantern: 0xfff2c4, lanternDim: 0x202932, dome: 0x8e2922
});
const GLOW = { ...LIGHT_COLOURS, violet: 0xb070ff, orange: 0xffa040 };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Deterministic 2D hash in [0, 1] for procedural steel weathering and foam textures. */
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}
function noise2(x, y, px, py) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const wx0 = ((ix % px) + px) % px, wx1 = (wx0 + 1) % px;
  const wy0 = ((iy % py) + py) % py, wy1 = (wy0 + 1) % py;
  const a = hash2(wx0, wy0), b = hash2(wx1, wy0);
  const c = hash2(wx0, wy1), d = hash2(wx1, wy1);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

/** Tileable mild steel-paint weathering albedo & roughness maps (neutral greyscale so IALA hues stay true). */
function makePaintTextures(THREE) {
  const S = 64;
  const albedo = new Uint8Array(S * S * 4);
  const rough = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = i / S, v = j / S;
      const mottle = 0.6 * noise2(u * 8, v * 8, 8, 8) + 0.4 * noise2(u * 16, v * 16, 16, 16);
      const streak = noise2(u * 24, v * 4, 24, 4);
      const tone = 0.90 + 0.09 * mottle - 0.03 * (1 - streak);
      const c = Math.max(0, Math.min(255, Math.round(tone * 255)));
      const r = Math.max(0, Math.min(255, Math.round((0.46 + 0.34 * (1 - mottle) + 0.08 * (1 - streak)) * 255)));
      const idx = (j * S + i) * 4;
      albedo[idx] = albedo[idx + 1] = albedo[idx + 2] = c; albedo[idx + 3] = 255;
      rough[idx] = rough[idx + 1] = rough[idx + 2] = r; rough[idx + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(albedo, S, S);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const roughnessMap = new THREE.DataTexture(rough, S, S);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.magFilter = roughnessMap.minFilter = THREE.LinearFilter;
  roughnessMap.needsUpdate = true;
  return { map, roughnessMap };
}

/** Tight bright core + soft atmospheric halo texture for navigation lights. */
function makeAidGlowTexture(THREE, lite) {
  const S = lite ? 64 : 128;
  const data = new Uint8Array(S * S * 4);
  const half = S / 2;
  for (let j = 0; j < S; j++) {
    const ny = (j + 0.5 - half) / half;
    for (let i = 0; i < S; i++) {
      const nx = (i + 0.5 - half) / half;
      const r = Math.hypot(nx, ny);
      const edge = 1 - smooth(0.86, 1.0, r);
      const core = Math.exp(-((r / 0.115) ** 2));
      const inner = 0.52 * Math.exp(-((r / 0.27) ** 2));
      const outer = 0.18 * Math.pow(Math.max(0, 1 - r), 2.4);
      const spike = lite ? 0 : 0.07 * Math.exp(-r * 3.8) * (Math.exp(-((ny / 0.042) ** 2)) + Math.exp(-((nx / 0.042) ** 2)));
      const a = Math.min(1, (core + inner + outer + spike) * edge);
      const idx = (j * S + i) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = 255;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Soft broken-foam waterline wash ring texture for floating buoys (Full FX). */
function makeWashTexture(THREE) {
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  const half = S / 2;
  for (let j = 0; j < S; j++) {
    const ny = (j + 0.5 - half) / half;
    for (let i = 0; i < S; i++) {
      const nx = (i + 0.5 - half) / half;
      const r = Math.hypot(nx, ny);
      const ang = Math.atan2(ny, nx);
      const band = smooth(0.34, 0.50, r) * (1 - smooth(0.62, 0.98, r));
      const crest = 0.68 + 0.32 * Math.sin(ang * 5 + r * 8) * Math.cos(ang * 3 - r * 6);
      const innerRim = 0.45 * Math.exp(-(((r - 0.48) / 0.07) ** 2));
      const a = Math.min(1, (band * crest * 0.72 + innerRim * (0.75 + 0.25 * Math.cos(ang * 7))));
      const idx = (j * S + i) * 4;
      data[idx] = 236; data[idx + 1] = 246; data[idx + 2] = 252;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Soft vertical shimmer streak texture for water reflections beneath lit aids. */
function makeStreakTexture(THREE, lite) {
  const W = lite ? 16 : 32, H = lite ? 64 : 128;
  const data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    // j = H - 1 maps to v = 1 (at the mark base); j = 0 maps to v = 0 (tail toward camera).
    const t = 1 - (j + 0.5) / H;
    const env = smooth(0.0, 0.08, t) * Math.pow(Math.max(0, 1 - t), 1.45);
    for (let i = 0; i < W; i++) {
      const u = ((i + 0.5) / W) * 2 - 1;
      const horiz = Math.exp(-((u / 0.36) ** 2));
      const ripple = lite ? 0.85 : 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(t * 36 + u * 2.2) * Math.cos(t * 17 - 0.7));
      const a = Math.min(1, env * horiz * ripple);
      const idx = (j * W + i) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = 255;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** A part of a mark covering less than this many pixels across is left out (js/view3d.js gives the focal length). */
export const PART_MIN_PX = 0.4;

/**
 * How large a part looks from a bridge, near enough level with it: the side (m) of a square of its breadth by its
 * height. A ladder's rail is tall but thin, a cap's plate broad but flat, and neither is seen far off. `sx, sy, sz`
 * are its scales; every primitive but the box has a radius for sx and sz, and a sphere for its height too.
 */
export function partSize(kind, sx, sy, sz) {
  const breadth = Math.max(Math.abs(sx), Math.abs(sz)) * (kind === 'box' ? 1 : 2);
  const height = Math.abs(sy) * (kind === 'ring' ? 0.11 : kind.startsWith('sph') ? 2 : 1);
  return Math.sqrt(breadth * height);
}

/**
 * Whether a mark is worth drawing: near enough for the fog, and inside the cone of the view. (dx, dy, dz) runs from
 * the eye to the mark's foot, `f` is the way the eye looks, `cosHalf` and `sinHalf` the cone's half angle, `r` how
 * far the mark reaches from its foot (m).
 */
export function inView(dx, dy, dz, f, cosHalf, sinHalf, r, limit) {
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 > (limit + r) * (limit + r)) return false;
  const along = dx * f.x + dy * f.y + dz * f.z;
  const across = Math.sqrt(Math.max(0, d2 - along * along));
  // The foot's distance outside the cone's side, against the mark's reach (a sphere against a cone).
  return across * cosHalf - along * sinHalf <= r;
}

/**
 * @param {object} THREE
 * @param {{chart:object}} area
 * @param {{glowTexture:object, lite?:boolean, groundAt(e:number, n:number):number}} o
 */
export function buildAids(THREE, area, { glowTexture, lite = false, groundAt }) {
  const group = new THREE.Group();
  /** A phase in [0, 7) s from a mark's id (FNV-1a). */
  const idPhase = (id) => {
    let h = 0x811c9dc5;
    for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
    return ((h >>> 0) % 7000) / 1000;
  };
  group.name = 'aids';
  const seg = lite ? 10 : 18;
  // Unit primitives; frustums and stripe segments are keyed by their top/bottom radius ratio.
  const geos = new Map();
  function bevelFrustum(ratio) {
    const pts = [
      new THREE.Vector2(0, -0.5),
      new THREE.Vector2(0.92, -0.5),
      new THREE.Vector2(0.975, -0.488),
      new THREE.Vector2(1.0, -0.455),
      new THREE.Vector2(ratio, 0.455),
      new THREE.Vector2(ratio * 0.975, 0.488),
      new THREE.Vector2(ratio * 0.92, 0.5),
      new THREE.Vector2(0, 0.5)
    ];
    return new THREE.LatheGeometry(pts, seg);
  }
  function geometry(key) {
    let g = geos.get(key);
    if (g) return g;
    const [kind, arg] = key.split(':');
    const ratio = Number(arg);
    if (kind === 'cyl') g = lite ? new THREE.CylinderGeometry(1, 1, 1, seg) : bevelFrustum(1);
    else if (kind === 'frustum') g = lite ? new THREE.CylinderGeometry(ratio, 1, 1, seg) : bevelFrustum(ratio);
    else if (kind === 'glass') {
      if (lite) g = new THREE.CylinderGeometry(1, 1, 1, seg);
      else {
        const pts = [
          new THREE.Vector2(0, -0.5), new THREE.Vector2(0.88, -0.5), new THREE.Vector2(1.0, -0.34),
          new THREE.Vector2(1.04, 0), new THREE.Vector2(1.0, 0.34), new THREE.Vector2(0.88, 0.5), new THREE.Vector2(0, 0.5)
        ];
        g = new THREE.LatheGeometry(pts, seg);
      }
    } else if (kind === 'stripe') g = new THREE.CylinderGeometry(ratio * 1.015, 1.015, 0.92, 3, 1, true, 0, Math.PI / 4);
    else if (kind === 'sphBand') {
      // Band i of n, top first, on the outside of a spherical buoy.
      const [i, n] = arg.split('/').map(Number);
      g = new THREE.SphereGeometry(1.012, seg, lite ? 3 : 5, 0, Math.PI * 2, (i / n) * Math.PI, Math.PI / n);
    } else if (kind === 'sphStripe') g = new THREE.SphereGeometry(1.015, 4, lite ? 8 : 12, 0, Math.PI / 4);
    else if (kind === 'ring') {
      g = new THREE.TorusGeometry(1, 0.055, lite ? 6 : 8, seg);
      g.rotateX(Math.PI / 2);
    } else if (kind === 'cone') {
      if (lite) g = new THREE.ConeGeometry(1, 1, seg);
      else {
        const pts = [
          new THREE.Vector2(0, -0.5), new THREE.Vector2(0.92, -0.5), new THREE.Vector2(0.98, -0.48),
          new THREE.Vector2(1.0, -0.44), new THREE.Vector2(0.05, 0.48), new THREE.Vector2(0, 0.5)
        ];
        g = new THREE.LatheGeometry(pts, seg);
      }
    } else if (kind === 'sphere') g = new THREE.SphereGeometry(1, seg, lite ? 8 : 12);
    else g = new THREE.BoxGeometry(1, 1, 1);
    geos.set(key, g);
    return g;
  }

  const paintTex = lite ? null : makePaintTextures(THREE);
  const aidGlowTex = makeAidGlowTexture(THREE, lite);
  const washTex = lite ? null : makeWashTexture(THREE);
  const streakTex = makeStreakTexture(THREE, lite);
  void glowTexture;

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: paintTex ? 0.85 : 0.64,
    metalness: 0.22,
    emissive: 0x0b1018,
    map: paintTex?.map ?? null,
    roughnessMap: paintTex?.roughnessMap ?? null
  });
  const glassMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const parts = new Map();

  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  /** Adds one primitive in the mark's frame (y up, metres from the waterline or the ground). */
  function part(owner, key, colour, [x, y, z], [sx, sy, sz], rot = null) {
    const local = new THREE.Matrix4();
    e.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0);
    q.setFromEuler(e);
    local.compose(v.set(x, y, z), q, s.set(sx, sy, sz));
    if (!parts.has(key)) parts.set(key, []);
    const list = parts.get(key);
    const idx = list.length;
const size = partSize(key.split(':')[0], sx, sy, sz);
    list.push({ owner, local, size, colour: key === 'glass' ? PAINT.lanternDim : PAINT[colour] ?? PAINT.yellow });
    owner.reach = Math.max(owner.reach, Math.hypot(x, y, z) + Math.max(sx, sy, sz));
    return idx;
  }
  const ratioKey = (top, bottom) => (Math.abs(top - bottom) < 1e-3 ? 'cyl' : `frustum:${(top / bottom).toFixed(2)}`);
  /**
   * A round body from y0 up h metres, bottom radius rb and top radius rt, in
   * horizontal colour bands (top colour first, as charted) or vertical stripes.
   */
  function banded(owner, colours, pattern, y0, h, rb, rt = rb) {
    if (pattern === 'vertical' && colours.length > 1) {
      part(owner, ratioKey(rt, rb), colours[1], [0, y0 + h / 2, 0], [rb, h, rb]);
      const key = `stripe:${(rt / rb).toFixed(2)}`;
      for (let k = 0; k < 8; k += 2) part(owner, key, colours[0], [0, y0 + h / 2, 0], [rb, h, rb], [0, (k * Math.PI) / 4, 0]);
      return;
    }
    const n = colours.length;
    for (let i = 0; i < n; i++) {
      const f0 = 1 - (i + 1) / n, f1 = 1 - i / n;
      const r0 = rb + (rt - rb) * f0, r1 = rb + (rt - rb) * f1;
      part(owner, ratioKey(r1, r0), colours[i], [0, y0 + h * (f0 + f1) / 2, 0], [r0, h / n, r0]);
    }
  }
  /** Lantern housing with dark steel pedestal, lens drum, guard struts (Full FX) and hood. */
  function lantern(owner, y, r = 0.21, h = 0.46, hasTopmark = false) {
    part(owner, 'cyl', 'steel', [0, y + 0.08, 0], [r * 1.28, 0.16, r * 1.28]);
    const lensY = y + 0.16 + h * 0.5;
    owner.glassIndex = part(owner, 'glass', null, [0, lensY, 0], [r, h, r]);
    const hoodY = y + 0.16 + h + 0.07;
    part(owner, 'cyl', 'steel', [0, hoodY, 0], [r * 1.32, 0.12, r * 1.32]);
    if (!hasTopmark) part(owner, 'cone', 'steel', [0, hoodY + 0.14, 0], [r * 1.05, 0.18, r * 1.05]);
    if (!lite) {
      const guardR = r * 1.18;
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        part(owner, 'cyl', 'steel', [Math.cos(a) * guardR, lensY, Math.sin(a) * guardR], [0.026, h + 0.08, 0.026]);
      }
    }
    return { lightY: lensY, topY: hoodY + 0.08 };
  }
  /** Octahedral steel radar reflector mounted near a pillar/super-buoy upper structure. */
  function radarReflector(owner, y, size = 0.58) {
    if (lite) return;
    const t = 0.032;
    part(owner, 'box', 'galv', [0, y, 0], [size, size, t], [0, Math.PI / 4, Math.PI / 4]);
    part(owner, 'box', 'galv', [0, y, 0], [t, size, size], [Math.PI / 4, Math.PI / 4, 0]);
    part(owner, 'box', 'galv', [0, y, 0], [size, t, size], [Math.PI / 4, 0, Math.PI / 4]);
  }
  /** Subtle steel ladder rails & rungs along one face of a pillar/super-buoy tower (Full FX). */
  function ladderHint(owner, y0, y1, rb, rt) {
    if (lite) return;
    const h = y1 - y0;
    const rm = (rb + rt) * 0.5 + 0.06;
    const tilt = Math.atan2(rb - rt, h);
    const len = Math.hypot(h, rb - rt);
    const cy = (y0 + y1) * 0.5;
    for (const dx of [-0.15, 0.15]) part(owner, 'box', 'steel', [dx, cy, rm], [0.035, len, 0.035], [-tilt, 0, 0]);
    const rungs = 4;
    for (let i = 1; i <= rungs; i++) {
      const f = i / (rungs + 1);
      const ry = y0 + h * f;
      const rz = rb + (rt - rb) * f + 0.07;
      part(owner, 'box', 'steel', [0, ry, rz], [0.32, 0.028, 0.028]);
    }
  }
  function topmark(owner, shape, colour, y) {
    if (!shape) return y;
    const up = (cy) => part(owner, 'cone', colour, [0, cy, 0], [0.5, 0.8, 0.5]);
    const down = (cy) => part(owner, 'cone', colour, [0, cy, 0], [0.5, 0.8, 0.5], [Math.PI, 0, 0]);
    part(owner, 'cyl', 'steel', [0, y + 0.06, 0], [0.14, 0.12, 0.14]);
    part(owner, 'cyl', 'black', [0, y + 0.42, 0], [0.055, 0.84, 0.055]);
    const b = y + 0.8;
    if (shape === '2 cones up') { up(b + 0.4); up(b + 1.4); return b + 1.9; }
    if (shape === '2 cones down') { down(b + 0.4); down(b + 1.4); return b + 1.9; }
    if (shape === '2 cones base together') { down(b + 0.4); up(b + 1.2); return b + 1.7; }
    if (shape === '2 cones point together') { up(b + 0.4); down(b + 1.2); return b + 1.7; }
    if (shape === '2 spheres') { part(owner, 'sphere', colour, [0, b + 0.4, 0], [0.4, 0.4, 0.4]); part(owner, 'sphere', colour, [0, b + 1.3, 0], [0.4, 0.4, 0.4]); return b + 1.8; }
    if (shape === 'sphere') { part(owner, 'sphere', colour, [0, b + 0.45, 0], [0.45, 0.45, 0.45]); return b + 1; }
    if (shape === 'x-shape') {
      for (const a of [Math.PI / 4, -Math.PI / 4]) {
        part(owner, 'box', colour, [0, b + 0.5, 0], [0.16, 1.1, 0.12], [0, 0, a]);
        if (!lite) part(owner, 'box', colour, [0, b + 0.5, 0], [0.12, 1.1, 0.16], [a, 0, 0]);
      }
      return b + 1.1;
    }
    if (shape === 'cross') {
      part(owner, 'box', colour, [0, b + 0.55, 0], [0.16, 1.1, 0.16]);
      part(owner, 'box', colour, [0, b + 0.68, 0], [0.84, 0.16, 0.14]);
      if (!lite) part(owner, 'box', colour, [0, b + 0.68, 0], [0.14, 0.16, 0.84]);
      return b + 1.1;
    }
    if (shape === 'cylinder') { part(owner, 'cyl', colour, [0, b + 0.45, 0], [0.45, 0.9, 0.45]); return b + 0.9; }
    if (/^cone/.test(shape)) { up(b + 0.45); return b + 0.9; }
    return y;
  }

  /** A floating mark: hull at the waterline, body, topmark; returns the light's height and float radius. */
  function buoy(owner, aid) {
    const colours = markColours(aid), pattern = markPattern(aid);
    const shape = aid.shape ?? 'pillar';
    let top, washR = 2.0;
    if (shape === 'can' || shape === 'barrel') {
      part(owner, 'cyl', 'fouling', [0, -0.42, 0], [1.14, 0.45, 1.14]);
      banded(owner, colours, pattern, -0.2, 2.2, 1.1);
      if (!lite) part(owner, 'ring', 'steel', [0, 0.15, 0], [1.13, 1.13, 1.13]);
      part(owner, 'cyl', 'steel', [0, 2.03, 0], [0.96, 0.08, 0.96]);
      top = 2.07; washR = 1.95;
    } else if (shape === 'conical') {
      part(owner, 'cyl', 'fouling', [0, -0.45, 0], [1.34, 0.42, 1.34]);
      part(owner, 'cyl', colours[colours.length - 1], [0, -0.05, 0], [1.3, 0.5, 1.3]);
      if (!lite) part(owner, 'ring', 'steel', [0, 0.2, 0], [1.32, 1.32, 1.32]);
      if (colours.length > 1) banded(owner, colours, pattern, 0.2, 2.6, 1.28, 0.16);
      else part(owner, 'cone', colours[0], [0, 1.5, 0], [1.28, 2.6, 1.28]);
      top = 2.8; washR = 2.2;
    } else if (shape === 'spherical') {
      part(owner, 'cyl', 'fouling', [0, -0.35, 0], [1.26, 0.5, 1.26]);
      if (pattern === 'vertical' && colours.length > 1) {
        part(owner, 'sphere', colours[1], [0, 0.6, 0], [1.4, 1.4, 1.4]);
        for (let k = 0; k < 8; k += 2) part(owner, 'sphStripe', colours[0], [0, 0.6, 0], [1.4, 1.4, 1.4], [0, (k * Math.PI) / 4, 0]);
      } else if (colours.length > 1) {
        // Horizontal bands on the sphere's own surface, top colour first.
        for (let i = 0; i < colours.length; i++) part(owner, `sphBand:${i}/${colours.length}`, colours[i], [0, 0.6, 0], [1.4, 1.4, 1.4]);
      } else part(owner, 'sphere', colours[0], [0, 0.6, 0], [1.4, 1.4, 1.4]);
      if (!lite) part(owner, 'ring', 'steel', [0, 0.28, 0], [1.39, 1.39, 1.39]);
      top = 2.02; washR = 2.2;
    } else if (shape === 'spar') {
      part(owner, 'cyl', 'fouling', [0, -0.35, 0], [0.33, 0.6, 0.33]);
      banded(owner, colours, pattern, -0.1, 5.6, 0.31, 0.26);
      part(owner, 'cyl', 'steel', [0, 5.53, 0], [0.28, 0.08, 0.28]);
      top = 5.57; washR = 0.95;
    } else if (shape === 'super-buoy') {
      part(owner, 'cyl', 'fouling', [0, -0.25, 0], [3.26, 0.55, 3.26]);
      part(owner, 'cyl', colours[0], [0, 0.55, 0], [3.2, 1.25, 3.2]);
      if (!lite) part(owner, 'ring', 'steel', [0, 1.12, 0], [3.22, 1.6, 3.22]);
      banded(owner, colours, pattern, 1.2, 3.0, 1.3, 0.9);
      part(owner, 'cyl', 'steel', [0, 4.24, 0], [1.05, 0.1, 1.05]);
      radarReflector(owner, 3.45, 0.72);
      ladderHint(owner, 1.25, 4.15, 1.3, 0.9);
      top = 4.29; washR = 4.8;
    } else {
      // Pillar buoy: stepped steel float with rub-rail, tapered banded tower, radar reflector & ladder hint.
      part(owner, 'cyl', 'fouling', [0, -0.38, 0], [1.34, 0.48, 1.34]);
      part(owner, 'cyl', colours[colours.length - 1], [0, 0.35, 0], [1.3, 1.05, 1.3]);
      if (!lite) part(owner, 'ring', 'steel', [0, 0.84, 0], [1.32, 1.32, 1.32]);
      part(owner, 'cyl', 'steel', [0, 0.92, 0], [1.06, 0.08, 1.06]);
      banded(owner, colours, pattern, 0.95, 3.15, 0.94, 0.6);
      part(owner, 'cyl', 'steel', [0, 4.14, 0], [0.74, 0.1, 0.74]);
      if (!lite) part(owner, 'ring', 'galv', [0, 4.38, 0], [0.7, 0.7, 0.7]);
      radarReflector(owner, 3.35, 0.58);
      ladderHint(owner, 1.0, 4.08, 0.94, 0.6);
      top = 4.19; washR = 2.25;
    }
    const tm = markTopmark(aid);
    let lightY = top + 0.35, tmBase = top;
    if (aid.light) {
      const lt = lantern(owner, top, 0.2, 0.46, !!tm);
      lightY = lt.lightY;
      tmBase = lt.topY;
    }
    const tmTop = topmark(owner, tm, topmarkColour(aid), tmBase);
    return { lightY: aid.light ? lightY : tmTop, washR };
  }

  /** A fixed mark: pile, stake or tower standing on the bottom or a rock, with concrete/steel pile cap. */
  function beacon(owner, aid, ground) {
    const colours = markColours(aid), pattern = markPattern(aid);
    const shape = aid.shape ?? 'pile';
    const base = Math.max(-1, ground);
    const height = Math.max(3, (aid.light?.height ?? 6) - base);
    const capY = Math.max(0.25, base + 0.45);
    let topR = 0.42;
    if (shape === 'tower' || shape === 'lattice') {
      // Concrete foundation plinth + tapered banded tower + upper service gallery cap.
      const plinthH = Math.max(1.2, capY - base + 0.9);
      part(owner, 'cyl', 'concrete', [0, base + plinthH * 0.5, 0], [1.85, plinthH, 1.85]);
      part(owner, 'cyl', 'steel', [0, base + plinthH + 0.08, 0], [1.55, 0.16, 1.55]);
      banded(owner, colours, pattern, base + plinthH * 0.6, height - plinthH * 0.6, 1.38, 0.88);
      topR = 1.06;
    } else if (shape === 'stake' || shape === 'withy' || shape === 'perch') {
      part(owner, 'cyl', 'concrete', [0, capY, 0], [0.38, 0.65, 0.38]);
      banded(owner, colours, pattern, base, height, 0.16);
      topR = 0.24;
    } else {
      // Driven pile with weathered concrete/steel pile cap collar at waterline and crown cap.
      part(owner, 'cyl', 'concrete', [0, capY, 0], [0.76, 0.85, 0.76]);
      part(owner, 'cyl', 'steel', [0, capY + 0.48, 0], [0.62, 0.14, 0.62]);
      banded(owner, colours, pattern, base, height, 0.42);
      topR = 0.56;
    }
    const top = base + height;
    // Steel/concrete pile cap plate at crown.
    part(owner, 'cyl', 'concrete', [0, top + 0.07, 0], [topR, 0.14, topR]);
    if (!lite && topR > 0.5) part(owner, 'ring', 'steel', [0, top + 0.32, 0], [topR * 0.95, topR * 0.95, topR * 0.95]);
    const tm = markTopmark(aid);
    let lightY = top + 0.35, tmBase = top + 0.14;
    if (aid.light) {
      const lt = lantern(owner, top + 0.14, 0.22, 0.52, !!tm);
      lightY = lt.lightY;
      tmBase = lt.topY;
    }
    const tmTop = topmark(owner, tm, topmarkColour(aid), tmBase);
    return { lightY: aid.light ? lightY : tmTop, washR: 0 };
  }

  /** A charted light on land or a mole: lighthouse for major lights, a small tower otherwise. */
  function lightStructure(owner, l, ground) {
    const focal = l.light.heightUsed;
    const base = Math.max(0, ground);
    if (l.major || l.structure === 'lighthouse') {
      const H = Math.max(10, focal - base - 2);
      part(owner, 'cyl', 'concrete', [0, base + 0.75, 0], [3.5, 1.5, 3.5]);
      part(owner, 'cyl', 'steel', [0, base + 1.58, 0], [2.7, 0.22, 2.7]);
      part(owner, 'frustum:0.68', 'white', [0, base + 1.4 + H / 2, 0], [2.4, H, 2.4]);
      part(owner, 'cyl', 'concrete', [0, base + 1.5 + H, 0], [2.35, 0.36, 2.35]);
      part(owner, 'cyl', 'black', [0, base + 1.82 + H, 0], [1.65, 0.52, 1.65]);
      if (!lite) part(owner, 'ring', 'black', [0, base + 2.35 + H, 0], [2.25, 1.2, 2.25]);
      const lensY = base + 2.95 + H;
      owner.glassIndex = part(owner, 'glass', null, [0, lensY, 0], [1.28, 1.9, 1.28]);
      if (!lite) {
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + Math.PI / 4;
          part(owner, 'cyl', 'black', [Math.cos(a) * 1.38, lensY, Math.sin(a) * 1.38], [0.06, 2.0, 0.06]);
        }
      }
      part(owner, 'cyl', 'black', [0, base + 4.0 + H, 0], [1.48, 0.22, 1.48]);
      part(owner, 'cone', 'dome', [0, base + 4.8 + H, 0], [1.35, 1.45, 1.35]);
      part(owner, 'cyl', 'steel', [0, base + 5.75 + H, 0], [0.05, 0.75, 0.05]);
      return { lightY: lensY, washR: 0 };
    }
    const colour = l.light.colour === 'red' ? 'red' : l.light.colour === 'green' ? 'green' : 'white';
    const H = Math.max(4, Math.min(30, focal - base - 0.8));
    part(owner, 'cyl', 'concrete', [0, base + 0.48, 0], [1.45, 0.96, 1.45]);
    part(owner, 'frustum:0.70', colour, [0, base + 0.9 + H / 2, 0], [0.82, H, 0.82]);
    part(owner, 'cyl', 'steel', [0, base + 0.98 + H, 0], [0.76, 0.16, 0.76]);
    const lensY = base + 1.52 + H;
    owner.glassIndex = part(owner, 'glass', null, [0, lensY, 0], [0.46, 0.92, 0.46]);
    if (!lite) {
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        part(owner, 'cyl', 'steel', [Math.cos(a) * 0.52, lensY, Math.sin(a) * 0.52], [0.035, 0.98, 0.035]);
      }
    }
    part(owner, 'cone', 'black', [0, base + 2.28 + H, 0], [0.58, 0.62, 0.58]);
    return { lightY: lensY, washR: 0 };
  }

  const owners = [];
  const lit = chartLights(area.chart);
  const byAid = new Map(lit.filter((x) => x.aid).map((x) => [x.aid, x]));
  const areaCurrent = typeof area.scenario?.current === 'function' ? area.scenario.current : null;
  const mk = (src, kind, light) => {
    const ground = Math.max(groundAt(src.e, src.n), -60);
    const cur = kind === 'buoy' && areaCurrent ? areaCurrent(src.e, src.n) : null;
    // A stable per-mark phase so lights of the same character do not flash in step: of the mark's id
    // where it has one (a rebasing area's, whose metres change as the frame moves).
    const id = src.src?.id ?? src.aid?.id;
    const owner = {
      e: src.e, n: src.n, kind, src, ground, floating: kind === 'buoy', glassIndex: -1, washR: 0, reach: 0, shown: false, pxPerM: 0,
      baseCe: cur?.[0] ?? 0, baseCn: cur?.[1] ?? 0, leanKn: 0, leanDx: 0, leanDz: 0,
      matrix: new THREE.Matrix4(), phase: id !== undefined ? idPhase(id) : (((src.e * 0.137 + src.n * 0.071) % 7) + 7) % 7
    };
    owner.matrix.makeTranslation(-src.e, 0, src.n);
    const built = kind === 'buoy' ? buoy(owner, src) : kind === 'beacon' ? beacon(owner, src, ground) : lightStructure(owner, src, ground);
    owner.lightY = built.lightY;
    owner.washR = built.washR ?? 0;
    // A charted elevation far above the drawn lamp (a coarse terrain model, or a source
    // error) is reported rather than drawn as a tower of that height.
    const charted = kind === 'light' ? src.light.height : null;
    if (charted !== null && Math.abs(built.lightY - charted) > 10) {
      drawnElevation.set(src.src, { charted, drawn: built.lightY, ground });
    }
    owner.lit = light ?? null;
    owners.push(owner);
  };
  for (const b of area.chart.buoys ?? []) mk(b, 'buoy', byAid.get(b));
  for (const b of area.chart.beacons ?? []) mk(b, 'beacon', byAid.get(b));
  for (const x of lit) if (x.kind === 'light') mk(x, 'light', x);

  // One instanced mesh per primitive. Each frame the parts worth drawing are laid at the front of its buffers and
  // its count set to them: a harbour approach has thousands of parts, few of them in view and large enough to see.
  const meshes = [];
  let glass = null;
  const world = new THREE.Matrix4(), tint = new THREE.Color();
  for (const [key, list] of parts) {
    const n = list.length;
    const mesh = new THREE.InstancedMesh(geometry(key), key === 'glass' ? glassMaterial : material, n);
    mesh.name = `aids-${key}`;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.count = 0;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    // Every part as built: where a fixed mark's stand, and every part's colour.
    const fixed = new Float32Array(n * 16), colours = new Float32Array(n * 3);
    list.forEach((p, i) => {
      world.multiplyMatrices(p.owner.matrix, p.local).toArray(fixed, i * 16);
      tint.setHex(p.colour).toArray(colours, i * 3);
    });
    group.add(mesh);
    const m = { mesh, list, fixed, colours, order: new Int32Array(n).fill(-1), ranges: [{ start: 0, count: 0 }, { start: 0, count: 0 }], floats: list.some((p) => p.owner.floating) };
    meshes.push(m);
    if (key === 'glass') glass = m;
  }
  /** The first `n` instances of a buffer to the GPU; `range` is kept by the caller, so nothing is allocated. */
  const upload = (attribute, n, range) => {
    range.start = 0;
    range.count = n * attribute.itemSize;
    attribute.updateRanges.length = 0;
    attribute.updateRanges.push(range);
    attribute.needsUpdate = true;
  };
  const copyColours = (m) => {
    const to = m.mesh.instanceColor.array, n = m.mesh.count;
    for (let k = 0; k < n; k++) {
      const a = m.order[k] * 3, b = k * 3;
      to[b] = m.colours[a]; to[b + 1] = m.colours[a + 1]; to[b + 2] = m.colours[a + 2];
    }
    upload(m.mesh.instanceColor, n, m.ranges[1]);
  };

  // Waterline wash rings for floating buoys (Full FX only — single instanced draw call).
  const floatOwners = owners.filter((o) => o.floating && o.washR > 0);
  let washGeo = null, washMat = null, washMesh = null;
  const washRange = { start: 0, count: 0 };
  if (!lite && floatOwners.length) {
    washGeo = new THREE.PlaneGeometry(2, 2);
    washGeo.rotateX(-Math.PI / 2);
    washMat = new THREE.MeshBasicMaterial({
      map: washTex, color: 0xffffff, transparent: true, opacity: 0.45,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    washMesh = new THREE.InstancedMesh(washGeo, washMat, floatOwners.length);
    washMesh.name = 'aids-wash';
    washMesh.frustumCulled = false;
    washMesh.renderOrder = 2;
    washMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(washMesh);
  }

  // Glow sprites, one per lit aid, plus a single instanced mesh for faint water reflection streaks.
  const lights = [];
  for (const o of owners) {
    if (!o.lit) continue;
    const mat = nearGlow(new THREE.SpriteMaterial({
      map: aidGlowTex, color: GLOW[o.lit.light.colour] ?? GLOW.white, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0
    }));
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(-o.e, o.lightY, o.n);
    sprite.renderOrder = 10;
    sprite.visible = false;
    group.add(sprite);
    const nomNm = o.lit.light.rangeUsed;
    lights.push({
      owner: o, light: o.lit.light, sprite, level: 0, sight: 1, shown: null,
      rangeNm: nomNm, visNm: -1, glassIndex: o.glassIndex,
      streakIndex: o.floating || o.ground <= 5 ? -2 : -1,
      size: o.kind === 'light' ? (o.lit.major ? 4.2 : 2.4) : 1.75
    });
  }
  const sprites = lights.map((l) => l.sprite);

  const streakLights = lights.filter((l) => l.streakIndex === -2);
  let streakGeo = null, streakMat = null, streakMesh = null;
  const streakRanges = [{ start: 0, count: 0 }, { start: 0, count: 0 }];
  if (streakLights.length) {
    streakGeo = new THREE.PlaneGeometry(1, 1);
    streakGeo.rotateX(-Math.PI / 2);
    streakGeo.translate(0, 0, 0.5);
    streakMat = new THREE.MeshBasicMaterial({
      map: streakTex, color: 0xffffff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, fog: false, side: THREE.DoubleSide
    });
    streakMesh = new THREE.InstancedMesh(streakGeo, streakMat, streakLights.length);
    streakMesh.name = 'aids-reflections';
    streakMesh.frustumCulled = false;
    streakMesh.renderOrder = 3;
    streakMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    streakLights.forEach((l, i) => {
      l.streakIndex = i;
      streakMesh.setColorAt(i, tint.setHex(0x000000));
    });
    streakMesh.count = 0;
    group.add(streakMesh);
  }

  let cursor = 0, lastT = null;
  const cam = new THREE.Vector3();
  const losPt = [0, 0, 0];
  const leanAxis = new THREE.Vector3(), leanQ = new THREE.Quaternion();
  const lean = buoyStreamLean(0, 0);
  const dimCol = new THREE.Color(), litCol = new THREE.Color(), reflCol = new THREE.Color(), lensTint = new THREE.Color();
  const look = new THREE.Vector3();
  return {
    group, sprites, owners, lights,
    /**
     * @param {number} t simulation time (s)
     * @param {{camera, dayMix:number, visNm:number, restricted:boolean, chop:number, frameDt:number,
     *   lineOfSight(to:number[]):boolean, glowScale(d:number):number, focalPx?:number,
     *   stream?:{e:number,n:number}|((e:number,n:number)=>number[]), streamScale?:number}} view
     */
    update(t, view) {
      // Each light shows what it did over the simulation time since the last frame, so a
      // flash shorter than a frame is not missed, at any time warp; a pause, a restart (time
      // going back) or a jump of more than a minute gives the instant.
      const span = lastT === null ? 0 : t - lastT;
      const t0 = span > 0 && span <= 60 ? lastT : t;
      lastT = t;
      const streamObj = view.stream && typeof view.stream === 'object' ? view.stream : null;
      const streamFn = typeof view.stream === 'function' ? view.stream : null;
      const streamScale = view.streamScale ?? 0;
      // The camera in the group's own space: a rebasing area's group is placed by the render offset
      // (js/view3d.js), and the marks' positions, ranges and bearings are the group's.
      cam.copy(view.camera.position).sub(group.position);
      // The marks worth drawing: not past the fog, not outside the view, and each part of one large enough to
      // see (js/view3d.js gives the focal length in pixels, so the binoculars bring the small parts back).
      const limit = Math.min(view.camera.far ?? 32000, 22000, Math.max(300, Number.isFinite(view.fogFar) ? view.fogFar * 1.25 : 22000));
      const tanHalf = Math.tan((view.camera.fov / 2) * RAD);
      // The cone round the picture's corners, and 3° for a camera still turning after this.
      const half = Math.min(Math.PI / 2, Math.atan(tanHalf * Math.hypot(1, view.camera.aspect ?? 1)) + 3 * RAD);
      const cosHalf = Math.cos(half), sinHalf = Math.sin(half);
      const focalPx = view.focalPx ?? 384 / tanHalf;
      view.camera.getWorldDirection(look);
      let anyShown = false;
      for (let oi = 0; oi < owners.length; oi++) {
        const o = owners[oi];
        const dx = -o.e - cam.x, dz = o.n - cam.z;
        o.shown = inView(dx, -cam.y, dz, look, cosHalf, sinHalf, o.reach, limit);
        if (!o.shown) continue;
        anyShown = true;
        o.pxPerM = focalPx / Math.max(1, Math.hypot(dx, cam.y, dz) - o.reach);
        // Floating marks ride the swell and lean down-stream in a current or tidal stream.
        if (!o.floating) continue;
        let ce = 0, cn = 0;
        if (streamObj) { ce = streamObj.e ?? 0; cn = streamObj.n ?? 0; }
        else if (streamFn) { const cur = streamFn(o.e, o.n); if (cur) { ce = cur[0]; cn = cur[1]; } }
        else if (streamScale) { ce = o.baseCe * streamScale; cn = o.baseCn * streamScale; }
        buoyStreamLean(ce, cn, lean);
        o.leanKn = lean.speedKn;
        o.leanDx = lean.dx;
        o.leanDz = lean.dz;
        const ph = o.phase;
        e.set(Math.sin(t * 0.7 + ph * 1.3) * 0.05 * view.chop, 0, Math.sin(t * 0.9 + ph) * 0.06 * view.chop);
        q.setFromEuler(e);
        if (lean.angle > 0) {
          leanAxis.set(lean.axisX, 0, lean.axisZ);
          leanQ.setFromAxisAngle(leanAxis, lean.angle);
          q.premultiply(leanQ);
        }
        o.matrix.compose(v.set(-o.e, Math.sin(t * 1.1 + ph) * 0.35 * view.chop - 0.3 + lean.sink, o.n), q, s.set(1, 1, 1));
      }
      for (let mi = 0; mi < meshes.length; mi++) {
        const m = meshes[mi], { mesh, list, order, fixed } = m, to = mesh.instanceMatrix.array;
        let n = 0, changed = false;
        if (anyShown) {
          for (let i = 0; i < list.length; i++) {
            const p = list[i], o = p.owner;
            if (!o.shown || p.size * o.pxPerM < PART_MIN_PX) continue;
            if (order[n] !== i) { order[n] = i; changed = true; }
            n++;
          }
        }
        if (n !== mesh.count) { mesh.count = n; changed = true; }
        mesh.visible = n > 0;
        if (!n || !(changed || m.floats)) continue;
        for (let k = 0; k < n; k++) {
          const i = order[k], p = list[i];
          if (p.owner.floating) world.multiplyMatrices(p.owner.matrix, p.local).toArray(to, k * 16);
          else for (let a = i * 16, b = k * 16, end = a + 16; a < end; a++, b++) to[b] = fixed[a];
        }
        upload(mesh.instanceMatrix, n, m.ranges[0]);
        if (changed && m !== glass) copyColours(m);
      }
      if (washMesh) {
        let n = 0;
        washMat.opacity = (0.14 + 0.42 * view.dayMix) * (0.72 + 0.28 * Math.min(1.4, view.chop));
        for (let i = 0; i < floatOwners.length; i++) {
          const o = floatOwners[i], ph = o.phase;
          if (!o.shown || o.washR * o.pxPerM < 1) continue;
          const r = o.washR * (1 + 0.07 * Math.sin(t * 1.6 + ph) * Math.min(1.4, view.chop));
          const heave = Math.sin(t * 1.1 + ph) * 0.35 * view.chop + 0.06;
          if (o.leanKn > 0.05) {
            const stretch = 1 + Math.min(2.2, o.leanKn * 0.65);
            const off = r * (stretch - 1) * 0.72;
            e.set(0, Math.atan2(o.leanDx, o.leanDz), 0);
            q.setFromEuler(e);
            world.compose(v.set(-o.e + o.leanDx * off, heave, o.n + o.leanDz * off), q, s.set(r, 1, r * stretch));
          } else {
            e.set(0, ph + t * 0.08, 0);
            q.setFromEuler(e);
            world.compose(v.set(-o.e, heave, o.n), q, s.set(r, 1, r));
          }
          washMesh.setMatrixAt(n++, world);
        }
        washMesh.count = n;
        washMesh.visible = n > 0;
        if (n) upload(washMesh.instanceMatrix, n, washRange);
      }
      const eye = Math.max(1, cam.y);
      const night = 1 - smooth(0.25, 0.85, view.dayMix);
      const shine = Math.max(night, view.restricted ? 1 - 0.85 * view.dayMix : 0);
      // Line of sight to a few lights per frame.
      for (let k = 0; k < Math.min(lights.length, 6); k++) {
        const l = lights[cursor++ % lights.length];
        const p = l.sprite.position;
        if (l.owner.floating) p.set(0, l.owner.lightY, 0).applyMatrix4(l.owner.matrix);
        // The sight line is in the scene's space.
        losPt[0] = p.x + group.position.x; losPt[1] = p.y + group.position.y; losPt[2] = p.z + group.position.z;
        l.sight = view.lineOfSight(losPt) ? 1 : 0;
      }
      let streaks = 0;
      for (let li = 0; li < lights.length; li++) {
        const l = lights[li];
        const p = l.sprite.position;
        if (l.owner.floating) p.set(0, l.owner.lightY, 0).applyMatrix4(l.owner.matrix);
        const dx = p.x - cam.x, dz = p.z - cam.z;
        const d = Math.hypot(dx, dz);
        // Bearing from the observer to the light (scene x is west).
        const bearing = ((Math.atan2(-dx, dz) / RAD) + 360) % 360;
        const sector = sectorFor(l.light, bearing);
        let on = 0;
        let c = null;
        // A light reported unlit by NAVTEX is dark (the chart still shows it).
        const out = view.unlit && l.owner.kind === 'light' && (view.unlit.id !== undefined ? l.owner.src.src?.id === view.unlit.id : l.owner.e === view.unlit.e && l.owner.n === view.unlit.n);
        if (sector && shine > 0 && !out) {
          const lv = lightLevel(sector.character, t0 + l.owner.phase, t + l.owner.phase);
          on = lv.level;
          c = lv.colour;
          if (l.visNm !== view.visNm || l.sector !== sector) {
            l.visNm = view.visNm; l.sector = sector;
            l.luminousNm = luminousRange(sector.rangeUsed ?? l.rangeNm, view.visNm);
          }
        }
        if (c && c !== l.shown) { l.sprite.material.color.setHex(GLOW[c] ?? GLOW.white); l.shown = c; }
        l.level = on;
        // The geographic range runs from the light's charted (or assumed) focal height.
        const reach = Math.min(l.luminousNm ?? 0, geographicRange(l.light.heightUsed, eye)) * NM;
        const fade = (1 - smooth(reach * 0.8, reach, d)) * l.sight * shine;
        const o = l.level * fade;
        const vis = o > 0.01;
        l.sprite.visible = vis;
        const nomRange = sector?.rangeUsed ?? l.rangeNm;
        if (vis) {
          // Brighter lights (larger nominal range) get a slightly larger halo; far lights get a gentle twinkle (Full FX).
          const rangeBoost = 0.88 + 0.56 * smooth(3, 18, nomRange);
          const farMix = lite ? 0 : smooth(800, 2800, d);
          const ph = l.owner.phase;
          const tw = farMix > 0 ? 1 + farMix * (0.09 * Math.sin(t * 7.3 + ph * 11.1) + 0.055 * Math.sin(t * 13.7 + ph * 5.3)) : 1;
          l.sprite.material.opacity = Math.min(1, o * tw);
          const majorMul = l.owner.kind === 'light' && l.owner.src.major ? 1.25 : 1;
          const sc = Math.max(l.size * (0.88 + 0.22 * rangeBoost), view.glowScale(d) * rangeBoost * majorMul);
          l.sprite.scale.setScalar(sc * (1 + (tw - 1) * 0.4));
        } else {
          l.sprite.material.opacity = o;
        }
        // Brighten the physical lantern lens when the light is lit (visible up close in binoculars).
        if (glass && l.glassIndex >= 0 && l.owner.shown) {
          const hex = GLOW[l.shown ?? l.light.colour] ?? GLOW.white;
          dimCol.setHex(0x161d24).lerp(lensTint.setHex(0x55646e), view.dayMix);
          litCol.setHex(hex);
          dimCol.lerp(litCol, 0.16 * view.dayMix);
          litCol.lerp(lensTint.setHex(0xffffff), 0.35);
          dimCol.lerp(litCol, Math.min(1, l.level * l.sight * (0.35 + 0.65 * shine)));
          dimCol.toArray(glass.colours, l.glassIndex * 3);
        }
        // Faint shimmering water reflection streak below the light at night (reduced in Lite FX).
        if (streakMesh && l.streakIndex >= 0) {
          const reflMaxD = lite ? 2800 : 8500;
          const showRefl = vis && night > 0.02 && d < reflMaxD && d > 12;
          if (showRefl) {
            const yaw = Math.atan2(cam.x - p.x, cam.z - p.z);
            const chop = Math.min(1.5, view.chop);
            const lenBase = (16 + l.owner.lightY * 2.6 + nomRange * 1.6) * (0.85 + 0.25 * chop);
            const len = Math.min(d * 0.42, lite ? lenBase * 0.55 : lenBase);
            const wid = (1.1 + 0.07 * nomRange + 0.42 * chop) * (1 + 0.00045 * Math.min(d, 3500));
            const yRefl = 0.28 + 0.16 * chop;
            e.set(0, yaw, 0);
            q.setFromEuler(e);
            world.compose(v.set(p.x, yRefl, p.z), q, s.set(wid, 1, len));
            streakMesh.setMatrixAt(streaks, world);
            const shimmer = lite ? 1 : 0.86 + 0.14 * Math.sin(t * 4.4 + l.owner.phase * 3.7);
            const distFade = 1 - smooth(reflMaxD * 0.65, reflMaxD, d);
            const strength = (lite ? 0.16 : 0.28) * o * night * distFade * shimmer;
            reflCol.setHex(GLOW[l.shown ?? l.light.colour] ?? GLOW.white).multiplyScalar(strength);
            streakMesh.setColorAt(streaks++, reflCol);
          }
        }
      }
      if (glass?.mesh.count) copyColours(glass);
      if (streakMesh) {
        streakMesh.count = streaks;
        streakMesh.visible = streaks > 0;
        if (streaks) {
          upload(streakMesh.instanceMatrix, streaks, streakRanges[0]);
          upload(streakMesh.instanceColor, streaks, streakRanges[1]);
        }
      }
    },
    dispose() {
      group.removeFromParent();
      for (const { mesh } of meshes) mesh.dispose();
      for (const g of geos.values()) g.dispose();
      material.dispose();
      glassMaterial.dispose();
      paintTex?.map.dispose();
      paintTex?.roughnessMap.dispose();
      aidGlowTex.dispose();
      washMesh?.dispose();
      washGeo?.dispose();
      washMat?.dispose();
      washTex?.dispose();
      streakMesh?.dispose();
      streakGeo?.dispose();
      streakMat?.dispose();
      streakTex.dispose();
      for (const l of lights) l.sprite.material.dispose();
    }
  };
}
