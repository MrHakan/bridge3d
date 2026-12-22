/* ==========================================================================
   Bridge 3D — Procedural High-Speed Craft (wave-piercing catamaran)
   --------------------------------------------------------------------------
   Builds a parametric wave-piercing catamaran HSC (default 86 × 24 m,
   draught 3.2 m) for the Strait of Gibraltar crossings. Reuses colreg3d's
   createPartBuilder and shared ship materials (paint + glow, 2 draw calls
   total, no extra textures) and returns the same { group, mounts, spec,
   dispose } shape as buildShip.

   Frame: +Z bow, +Y up, starboard −X, port +X, design waterline y = 0.
   COLREG: Rule 23(a) ordinary power-driven vessel lights; Annex I §13 lets
   a high-speed craft carry its masthead light lower than a conventional
   ship of her length. No flashing yellow light (Rule 23(b) is for
   air-cushion vessels only).
   ========================================================================== */

import { createPartBuilder } from './colreg/ship-models.js';
import { mulberry32, pick } from './colreg/sim-core.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

const HULL_TOP_COLOURS = [0x224470, 0x1d3b62, 0x94272d, 0x822228];
const BOTTOM_COLOUR = 0x7e2e27;
const BOOT_COLOUR = 0x181c21;
const DECK_COLOUR = 0x626970;
const WET_UNDER_COLOUR = 0x2a3139;
const WHITE = 0xf2f2ed;
const WHITE_TRIM = 0xe3e5e0;
const ROOF_COLOUR = 0xc8cdcb;
const WINDOW_SURROUND = 0x1a2028;
const BRIDGE_GLASS = 0x1c2228;
const JET_BODY = 0x7a838c;
const JET_BORE = 0x111519;
const RAMP_DOOR = 0x464d55;
const LIT_PANES = [0xffffff, 0xfff1d6, 0xe4efff];
const DARK_PANE = 0x262c33;

/** Lightweight raw-mesh accumulator merged into createPartBuilder per bucket. */
function createMeshCollector(THREE) {
  const pos = [];
  const col = [];
  const idx = [];
  const tmpC = new THREE.Color();

  function vert(p, hex) {
    tmpC.set(hex);
    pos.push(p[0], p[1], p[2]);
    col.push(tmpC.r, tmpC.g, tmpC.b);
    return pos.length / 3 - 1;
  }

  /** Counter-clockwise outward quad [p0, p1, p2, p3] with crisp flat colour. */
  function quad(p0, p1, p2, p3, hex) {
    const a = vert(p0, hex);
    const b = vert(p1, hex);
    const c = vert(p2, hex);
    const d = vert(p3, hex);
    idx.push(a, b, c, a, c, d);
  }

  /** Counter-clockwise outward triangle [p0, p1, p2]. */
  function tri(p0, p1, p2, hex) {
    idx.push(vert(p0, hex), vert(p1, hex), vert(p2, hex));
  }

  function flush(builder, bucket = 'paint') {
    if (!idx.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    builder.add(geo, { bucket });
    geo.dispose();
  }

  return { quad, tri, flush };
}

/**
 * Evaluates a swept/tapered hull or cabin hexahedron (12 triangles) and
 * returns its faces and a point helper for the wraparound window bands.
 * `glazed` leaves the front and both sides out: addWraparoundWindows builds
 * them, wall included.
 */
function addSweptBlock(mc, o) {
  const cx0 = o.cx0 ?? o.cx ?? 0;
  const cx1 = o.cx1 ?? o.cx ?? 0;
  const {
    y0, y1,
    zAft0, zFwd0, zAft1, zFwd1,
    wAft0, wFwd0, wAft1, wFwd1,
    color = WHITE,
    topColor = color,
    bottomColor = color,
    frontColor = color,
    aftColor = color,
    skipBottom = false,
    glazed = false
  } = o;

  // Eight corners: S = starboard (-X), P = port (+X), A = aft, F = fwd, 0 = bottom, 1 = top.
  const SA0 = [cx0 - wAft0, y0, zAft0], PA0 = [cx0 + wAft0, y0, zAft0];
  const SF0 = [cx0 - wFwd0, y0, zFwd0], PF0 = [cx0 + wFwd0, y0, zFwd0];
  const SA1 = [cx1 - wAft1, y1, zAft1], PA1 = [cx1 + wAft1, y1, zAft1];
  const SF1 = [cx1 - wFwd1, y1, zFwd1], PF1 = [cx1 + wFwd1, y1, zFwd1];

  if (!glazed) {
    mc.quad(SF0, PF0, PF1, SF1, frontColor);          // +Z front
    mc.quad(PF0, PA0, PA1, PF1, color);               // +X port
    mc.quad(SA0, SF0, SF1, SA1, color);               // -X starboard
  }
  mc.quad(PA0, SA0, SA1, PA1, aftColor);              // -Z aft
  mc.quad(SA1, SF1, PF1, PA1, topColor);              // +Y roof
  if (!skipBottom) mc.quad(PA0, PF0, SF0, SA0, bottomColor);

  return {
    color,
    front: [SF0, PF0, PF1, SF1],
    port: [PF0, PA0, PA1, PF1],
    stbd: [SA0, SF0, SF1, SA1]
  };
}

/** Bilinear point on a face [a, b, c, d]: u runs a to b, v runs a to d. */
function facePoint([a, b, c, d], u, v) {
  return [0, 1, 2].map((k) => lerp(lerp(a[k], b[k], u), lerp(d[k], c[k], u), v));
}

/**
 * Builds the front and both sides of a `glazed` block as one skin: the wall
 * round the window band, the dark surround (paint) and the panes (glow).
 *
 * The parts share their corners and never lie over one another. The sides are
 * slightly twisted, so panes laid a few centimetres off a flat wall sank into
 * it, and through binoculars the depth buffer can't part such layers at all.
 */
function addWraparoundWindows(mcPaint, mcGlow, block, rng, o) {
  const {
    v0, v1,
    sideU0 = 0.05, sideU1 = 0.94,
    frontU0 = 0.06, frontU1 = 0.94,
    sideSegs = 6, frontSegs = 3,
    litProb = 0.85,
    bridgeDark = false
  } = o;
  const padV = (v1 - v0) * 0.14;

  const glaze = (face, u0, u1, segs) => {
    const at = (u, v) => facePoint(face, u, v);
    const span = u1 - u0;
    const step = span / segs;
    const gap = Math.min(step * 0.14, 0.018);
    const panes = bridgeDark
      ? [[u0 + span * 0.02, u1 - span * 0.02]]
      : Array.from({ length: segs }, (_, i) => [u0 + i * step + gap, u0 + (i + 1) * step - gap]);

    // Wall: four strips from the corners of the face to the corners of the band.
    const [a, b, c, d] = face;
    const bl = at(u0, v0), br = at(u1, v0), tr = at(u1, v1), tl = at(u0, v1);
    mcPaint.quad(a, b, br, bl, block.color);
    mcPaint.quad(b, c, tr, br, block.color);
    mcPaint.quad(c, d, tl, tr, block.color);
    mcPaint.quad(d, a, bl, tl, block.color);

    // Surround: fans from the band's corners to the pane corners, the two ends and the posts.
    const low = panes.flat().map((u) => at(u, v0 + padV));
    const top = panes.flat().map((u) => at(u, v1 - padV));
    const last = low.length - 1, mid = low.length >> 1;
    mcPaint.tri(bl, br, low[mid], WINDOW_SURROUND);
    mcPaint.tri(tr, tl, top[mid], WINDOW_SURROUND);
    for (let k = 0; k < last; k++) {
      mcPaint.tri(k < mid ? bl : br, low[k + 1], low[k], WINDOW_SURROUND);
      mcPaint.tri(k < mid ? tl : tr, top[k], top[k + 1], WINDOW_SURROUND);
      if (k % 2) mcPaint.quad(low[k], low[k + 1], top[k + 1], top[k], WINDOW_SURROUND);
    }
    mcPaint.quad(bl, low[0], top[0], tl, WINDOW_SURROUND);
    mcPaint.quad(low[last], br, tr, top[last], WINDOW_SURROUND);

    for (let k = 0; k < last; k += 2) {
      const colour = bridgeDark ? BRIDGE_GLASS : rng() < litProb ? pick(rng, LIT_PANES) : DARK_PANE;
      mcGlow.quad(low[k], low[k + 1], top[k + 1], top[k], colour);
    }
  };

  for (const face of [block.port, block.stbd]) glaze(face, sideU0, sideU1, sideSegs);
  glaze(block.front, frontU0, frontU1, frontSegs);
}

/**
 * Lofts one slender wave-piercing demihull with a reverse-raked needle bow,
 * crisp antifouling / boot-top / topside / sheer-stripe / deck bands, and a
 * flat transom.
 */
function addDemihull(mc, o) {
  const { L, T, mainDeckY, wetDeckY, cx, halfW, hullColour, lite } = o;
  const stations = lite
    ? [0, 0.25, 0.58, 0.78, 0.91, 1.0]
    : [0, 0.16, 0.42, 0.62, 0.75, 0.85, 0.93, 1.0];

  const zStern = -L / 2 + 0.4;
  const zBow = L / 2;
  const reverseRake = L * 0.062;

  const rings = stations.map((u) => {
    const zb = lerp(zStern, zBow, u);
    // Fine wave-piercing bow tapers over the forward 38 % of length.
    const bowT = u > 0.62 ? (u - 0.62) / 0.38 : 0;
    const sternT = u < 0.14 ? (0.14 - u) / 0.14 : 0;
    const wScale = bowT > 0 ? Math.max(0.025, 1 - Math.pow(bowT, 1.32)) : (1 - 0.08 * sternT * sternT);
    const hw = halfW * wScale;
    const hwTop = hw * (bowT > 0 ? lerp(0.96, 0.62, bowT) : 0.98);
    const hwKeel = hw * (bowT > 0 ? lerp(0.45, 0.14, bowT) : 0.52);

    // Keel rises slightly at transom for waterjet intakes and stays deep to the wave-piercing forefoot.
    const yKeel = -T * (1 - 0.42 * sternT * sternT) + T * 0.25 * Math.pow(bowT, 2.5);
    const yBootBot = Math.max(yKeel + 0.2, -0.35);
    const yBootTop = 0.42;
    // Freeboard dips gracefully forward toward the knife bow (wave-piercer profile).
    const yDeck = mainDeckY - (mainDeckY - wetDeckY * 1.02) * Math.pow(smooth(0.64, 1.0, u), 1.3);
    const yStripe = Math.max(yBootTop + 0.3, yDeck - 0.52);

    // Reverse rake: lower forefoot pushes forward to +L/2 while upper bow stem pulls aft.
    const rakePull = reverseRake * smooth(0.68, 1.0, u);
    const zAt = (y) => {
      const hn = clamp((y - yKeel) / Math.max(0.2, yDeck - yKeel), 0, 1);
      return zb - rakePull * Math.pow(hn, 1.15);
    };

    const pt = (dx, y) => [cx + dx, y, zAt(y)];
    return {
      kS: pt(-hwKeel, yKeel),
      kP: pt(hwKeel, yKeel),
      bS: pt(-hw, yBootBot),
      bP: pt(hw, yBootBot),
      wS: pt(-hw, yBootTop),
      wP: pt(hw, yBootTop),
      sS: pt(-lerp(hw, hwTop, 0.85), yStripe),
      sP: pt(lerp(hw, hwTop, 0.85), yStripe),
      dS: pt(-hwTop, yDeck),
      dP: pt(hwTop, yDeck)
    };
  });

  // Side shell, bottom and deck strips with outward CCW winding and crisp colour bands.
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i];
    const b = rings[i + 1];
    mc.quad(a.kP, b.kP, b.kS, a.kS, BOTTOM_COLOUR); // flat bottom (-Y)
    mc.quad(a.kP, a.bP, b.bP, b.kP, BOTTOM_COLOUR); // port antifouling (+X, -Y)
    mc.quad(a.bP, a.wP, b.wP, b.bP, BOOT_COLOUR);   // port boot-top (+X)
    if (!lite) {
      mc.quad(a.wP, a.sP, b.sP, b.wP, hullColour);  // port topside (+X)
      mc.quad(a.sP, a.dP, b.dP, b.sP, WHITE_TRIM);  // port sheer accent stripe (+X)
      mc.quad(a.dS, a.sS, b.sS, b.dS, WHITE_TRIM);  // starboard sheer accent stripe (-X)
      mc.quad(a.sS, a.wS, b.wS, b.sS, hullColour);  // starboard topside (-X)
    } else {
      mc.quad(a.wP, a.dP, b.dP, b.wP, hullColour);  // port topside (+X)
      mc.quad(a.dS, a.wS, b.wS, b.dS, hullColour);  // starboard topside (-X)
    }
    mc.quad(a.dS, b.dS, b.dP, a.dP, DECK_COLOUR);   // deck top (+Y)
    mc.quad(a.wS, a.bS, b.bS, b.wS, BOOT_COLOUR);   // starboard boot-top (-X)
    mc.quad(a.bS, a.kS, b.kS, b.bS, BOTTOM_COLOUR); // starboard antifouling (-X, -Y)
  }

  // Flat transom cap (-Z outward).
  const t = rings[0];
  mc.quad(t.kP, t.kS, t.bS, t.bP, BOTTOM_COLOUR);
  mc.quad(t.bP, t.bS, t.wS, t.wP, BOOT_COLOUR);
  mc.quad(t.wP, t.wS, t.dS, t.dP, hullColour);
}

/**
 * Builds one waterjet duct/nozzle housing at a demihull transom.
 * Protrudes from zStern back to -L/2 so overall hull length stays exact.
 */
function addWaterjetDuct(mc, { x, y, zAft, zFwd, r, lite }) {
  const segs = lite ? 4 : 6;
  const rAft = r * 0.86;
  const ringFwd = [];
  const ringAft = [];
  const ringIn = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2 + Math.PI / segs;
    const ca = Math.cos(a), sa = Math.sin(a);
    ringFwd.push([x + ca * r, y + sa * r, zFwd]);
    ringAft.push([x + ca * rAft, y + sa * rAft, zAft]);
    ringIn.push([x + ca * rAft * 0.64, y + sa * rAft * 0.64, zAft]);
  }
  const centre = [x, y, zAft + 0.05];
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs;
    // Outer shroud barrel (outward radial normal)
    mc.quad(ringFwd[i], ringAft[i], ringAft[j], ringFwd[j], JET_BODY);
    // Nozzle rim (-Z outward)
    mc.quad(ringAft[j], ringAft[i], ringIn[i], ringIn[j], JET_BODY);
    // Dark recessed nozzle bore (-Z outward)
    mc.tri(centre, ringIn[j], ringIn[i], JET_BORE);
  }
}

/**
 * Builds a procedural wave-piercing catamaran HSC matching buildShip's return
 * contract: { group, mounts, spec, dispose }.
 *
 * @param {object} THREE
 * @param {{L?:number, B?:number, D?:number, T?:number, seed?:number, type?:string}} spec
 * @param {{paint:object, glow:object}} materials shared ship materials
 * @param {{lite?:boolean}} [opts]
 */
export function buildHsc(THREE, spec = {}, materials, { lite = false } = {}) {
  const L = spec.L ?? 86;
  const B = spec.B ?? Math.round((L / 3.6) * 10) / 10;
  const T = clamp(spec.T ?? 3.2, 1.4, 5.2);
  const D = spec.D ?? T + Math.max(4.0, L * 0.055);
  const s = { type: 'ferry', ...spec, L, B, D, T };
  const rng = mulberry32((s.seed ?? 17) ^ 0x51a7c3);

  const b = createPartBuilder(THREE);
  const mcPaint = createMeshCollector(THREE);
  const mcGlow = createMeshCollector(THREE);

  const hullColour = pick(rng, HULL_TOP_COLOURS);
  // Key vertical stations (waterline y = 0).
  const wetDeckY = clamp(L * 0.034, 2.5, 3.5);
  const mainDeckY = wetDeckY + clamp(L * 0.031, 2.4, 3.1);
  const bridgeDeckY = mainDeckY + 0.14;      // slightly above demihull top so zero z-fighting
  const h1 = clamp(L * 0.034, 2.7, 3.3);     // Tier 1 main cabin
  const h2 = clamp(L * 0.029, 2.3, 2.8);     // Tier 2 upper lounge
  const hW = clamp(L * 0.026, 2.1, 2.5);     // Raked wheelhouse

  // 1. Twin wave-piercing demihulls: outer edge at ±B/2, clear 54 % tunnel gap under wet deck.
  const demiHalfW = B * 0.115;
  const demiX = B / 2 - demiHalfW;
  for (const sign of [-1, 1]) {
    addDemihull(mcPaint, {
      L, T, mainDeckY, wetDeckY,
      cx: sign * demiX,
      halfW: demiHalfW,
      hullColour,
      lite
    });
  }

  // 2. Bridging wet-deck cross-structure (leaves clear daylight tunnel underneath).
  const zStern = -L / 2 + 0.4;
  const zWetFwd = L * 0.25;
  addSweptBlock(mcPaint, {
    y0: wetDeckY, y1: bridgeDeckY,
    zAft0: zStern, zFwd0: zWetFwd,
    zAft1: zStern, zFwd1: zWetFwd + L * 0.035,
    wAft0: demiX - demiHalfW * 0.55, wFwd0: demiX - demiHalfW * 0.65,
    wAft1: B * 0.48, wFwd1: B * 0.45,
    color: hullColour,
    topColor: DECK_COLOUR,
    bottomColor: WET_UNDER_COLOUR,
    frontColor: hullColour,
    aftColor: hullColour
  });

  // 3. Short wave-piercing centre bow jutting forward from the wet deck, well clear of the sea.
  const zCentreAft = zWetFwd - 0.5;
  const zCentreTip = L * 0.41;
  const centreW = Math.min(B * 0.14, demiX - demiHalfW * 1.3);
  const centreKeelAft = wetDeckY * 0.80;
  const centreKeelFwd = wetDeckY * 1.18;
  const centreTopAft = bridgeDeckY + 0.05;
  const centreTopFwd = wetDeckY * 1.50;
  const cMidZ = lerp(zCentreAft, zCentreTip, 0.55);
  const cMidW = centreW * 0.56;
  const cMidK = lerp(centreKeelAft, centreKeelFwd, 0.48);
  const cMidT = lerp(centreTopAft, centreTopFwd, 0.45);

  const cAftK = [0, centreKeelAft, zCentreAft];
  const cAftS = [-centreW, centreTopAft, zCentreAft];
  const cAftP = [centreW, centreTopAft, zCentreAft];
  const cMidKP = [0, cMidK, cMidZ];
  const cMidS = [-cMidW, cMidT, cMidZ];
  const cMidP = [cMidW, cMidT, cMidZ];
  const cTipK = [0, centreKeelFwd, zCentreTip];
  const cTipT = [0, centreTopFwd, zCentreTip - L * 0.02];

  mcPaint.quad(cAftP, cMidP, cMidKP, cAftK, hullColour);     // port aft wedge (+X, -Y)
  mcPaint.quad(cMidS, cAftS, cAftK, cMidKP, hullColour);     // stbd aft wedge (-X, -Y)
  mcPaint.quad(cAftS, cMidS, cMidP, cAftP, WHITE_TRIM);      // aft foredeck top (+Y)
  mcPaint.quad(cMidP, cTipT, cTipK, cMidKP, hullColour);     // port forward prow (+X, +Z)
  mcPaint.quad(cTipT, cMidS, cMidKP, cTipK, hullColour);     // stbd forward prow (-X, +Z)
  mcPaint.tri(cMidS, cTipT, cMidP, WHITE_TRIM);              // forward foredeck nose (+Y)

  // 4. Four waterjet ducts at the transoms (two per demihull, near waterline) + stern vehicle ramp door.
  const jetR = clamp(demiHalfW * 0.4, 0.52, 1.05);
  const jetY = clamp(wetDeckY * 0.24, 0.55, 0.9);
  for (const hullSign of [-1, 1]) {
    for (const pairSign of [-1, 1]) {
      addWaterjetDuct(mcPaint, {
        x: hullSign * demiX + pairSign * demiHalfW * 0.44,
        y: jetY,
        zAft: -L / 2,
        zFwd: zStern + 0.35,
        r: jetR,
        lite
      });
    }
    // Small jet-guard transom step above each demihull's waterjet pair (Full only).
    if (!lite) {
      b.box(demiHalfW * 1.75, 0.22, 0.55, [hullSign * demiX, jetY + jetR + 0.22, zStern - 0.15], WHITE_TRIM);
    }
  }
  // Stern vehicle-deck ramp door inset on the bridging transom between the demihulls.
  b.box(B * 0.36, (bridgeDeckY - wetDeckY) * 0.72, 0.18, [0, lerp(wetDeckY, bridgeDeckY, 0.52), zStern - 0.04], RAMP_DOOR);

  // 5. Tier 1 white superstructure with swept wraparound dark window band.
  const y1 = bridgeDeckY + h1;
  const tier1 = addSweptBlock(mcPaint, {
    y0: bridgeDeckY, y1,
    zAft0: -L * 0.43, zFwd0: L * 0.27,
    zAft1: -L * 0.40, zFwd1: L * 0.225,
    wAft0: B * 0.47, wFwd0: B * 0.43,
    wAft1: B * 0.44, wFwd1: B * 0.385,
    color: WHITE,
    glazed: true,
    topColor: ROOF_COLOUR,
    skipBottom: true
  });
  addWraparoundWindows(mcPaint, mcGlow, tier1, rng, {
    v0: 0.30, v1: 0.78,
    sideU0: 0.05, sideU1: 0.93,
    frontU0: 0.07, frontU1: 0.93,
    sideSegs: lite ? 5 : 8,
    frontSegs: lite ? 2 : 3,
    litProb: 0.88
  });

  // 6. Tier 2 white superstructure (upper lounge), stepped cleanly inside Tier 1 roof.
  const y2 = y1 + h2;
  const tier2 = addSweptBlock(mcPaint, {
    y0: y1, y1: y2,
    zAft0: -L * 0.36, zFwd0: L * 0.20,
    zAft1: -L * 0.31, zFwd1: L * 0.16,
    wAft0: B * 0.39, wFwd0: B * 0.355,
    wAft1: B * 0.355, wFwd1: B * 0.32,
    color: WHITE,
    glazed: true,
    topColor: ROOF_COLOUR,
    skipBottom: true
  });
  addWraparoundWindows(mcPaint, mcGlow, tier2, rng, {
    v0: 0.28, v1: 0.78,
    sideU0: 0.06, sideU1: 0.92,
    frontU0: 0.08, frontU1: 0.92,
    sideSegs: lite ? 4 : 6,
    frontSegs: lite ? 2 : 3,
    litProb: 0.84
  });

  // Sleek aerodynamic aft styling buttresses tying Tier 2 down into Tier 1 (Full only).
  if (!lite) {
    for (const sign of [-1, 1]) {
      addSweptBlock(mcPaint, {
        cx0: sign * B * 0.40, cx1: sign * B * 0.355,
        y0: y1, y1: y2 - 0.15,
        zAft0: -L * 0.40, zFwd0: -L * 0.32,
        zAft1: -L * 0.33, zFwd1: -L * 0.28,
        wAft0: 0.32, wFwd0: 0.32,
        wAft1: 0.26, wFwd1: 0.26,
        color: hullColour,
        topColor: WHITE,
        skipBottom: true
      });
    }
  }

  // 7. Raked wheelhouse forward on Tier 2 + faired bridge wings for sidelights.
  const wheelRoof = y2 + hW;
  const zWheelAft = L * 0.02;
  const zWheelFwdBot = L * 0.155;   // sits cleanly on Tier 2 roof (zFwd1 = 0.16 L)
  const zWheelFwdTop = L * 0.12;
  const wheelhouse = addSweptBlock(mcPaint, {
    y0: y2, y1: wheelRoof,
    zAft0: zWheelAft, zFwd0: zWheelFwdBot,
    zAft1: zWheelAft + L * 0.015, zFwd1: zWheelFwdTop,
    wAft0: B * 0.31, wFwd0: B * 0.285,
    wAft1: B * 0.28, wFwd1: B * 0.255,
    color: WHITE,
    glazed: true,
    topColor: ROOF_COLOUR,
    skipBottom: true
  });
  // Dark wraparound panoramic bridge glazing (stays dark at night).
  addWraparoundWindows(mcPaint, mcGlow, wheelhouse, rng, {
    v0: 0.34, v1: 0.84,
    sideU0: 0.08, sideU1: 0.86,
    frontU0: 0.05, frontU1: 0.95,
    bridgeDark: true
  });
  // Subtle wheelhouse roof visor brow forward.
  addSweptBlock(mcPaint, {
    y0: wheelRoof, y1: wheelRoof + 0.28,
    zAft0: zWheelAft + L * 0.015, zFwd0: zWheelFwdTop + 0.85,
    zAft1: zWheelAft + L * 0.02, zFwd1: zWheelFwdTop + 0.6,
    wAft0: B * 0.29, wFwd0: B * 0.265,
    wAft1: B * 0.27, wFwd1: B * 0.245,
    color: WHITE_TRIM,
    topColor: ROOF_COLOUR
  });

  // Faired wheelhouse wings rising from Tier 2 deck edge out to ±B*0.47 (staying within ±B/2).
  const wingZ = lerp(zWheelAft, zWheelFwdBot, 0.56);
  const wingHalfW = B * 0.47;
  const wingTopY = y2 + hW * 0.46;
  addSweptBlock(mcPaint, {
    y0: y2 + 0.02, y1: wingTopY,
    zAft0: wingZ - 1.5, zFwd0: wingZ + 1.35,
    zAft1: wingZ - 1.35, zFwd1: wingZ + 1.15,
    wAft0: B * 0.34, wFwd0: B * 0.32,
    wAft1: wingHalfW, wFwd1: wingHalfW * 0.96,
    color: WHITE,
    topColor: WHITE_TRIM,
    skipBottom: true
  });
  const sideX = wingHalfW - 0.14;
  const sideZ = wingZ + 0.45;
  const sideY = wingTopY + 0.42;
  for (const sign of [-1, 1]) {
    b.box(0.22, 0.9, 1.05, [sign * (sideX + 0.1), sideY, sideZ - 0.15], 0x0b0c0e);
  }

  // 8. Small swept radar arch / mast aft of wheelhouse (carries forward masthead light on centreline).
  const archZ = zWheelAft - L * 0.025;
  const archFootW = B * 0.25;
  const archTopW = B * 0.16;
  const archBarY = wheelRoof + 2.0;
  for (const sign of [-1, 1]) {
    addSweptBlock(mcPaint, {
      cx0: sign * archFootW, cx1: sign * archTopW,
      y0: y2, y1: archBarY,
      zAft0: archZ - 0.45, zFwd0: archZ + 0.9,
      zAft1: archZ - 1.4, zFwd1: archZ - 0.25,
      wAft0: 0.42, wFwd0: 0.42,
      wAft1: 0.30, wFwd1: 0.30,
      color: WHITE,
      skipBottom: true
    });
  }
  const archTopZ = archZ - 0.82;
  b.box(archTopW * 2 + 0.7, 0.36, 1.05, [0, archBarY, archTopZ], WHITE);
  // Short centre mast on the radar arch: Annex I §13 lets HSC masthead light sit lower.
  const mastheadFwdY = archBarY + 1.65;
  b.rod(0.16, mastheadFwdY - archBarY + 0.35, [0, (archBarY + mastheadFwdY) * 0.5 + 0.1, archTopZ], 0xd8d6ce);
  // Radar scanners on the arch.
  b.box(3.4, 0.22, 0.32, [0, archBarY + 0.38, archTopZ + 0.3], 0x262a2f);
  if (!lite) {
    b.box(2.2, 0.2, 0.28, [0, archBarY + 0.85, archTopZ - 0.25], 0x262a2f);
    // Compact white satcom radome on the upper lounge roof aft of the arch.
    b.cyl(1.4, 1.15, 1.4, [0, y2 + 0.58, archZ - 4.2], WHITE, { seg: 6 });
  }

  // 9. Slim raked aft centreline mast for after masthead light (Rule 23(a)(ii), L >= 50 m).
  const aftMastZ = -L * 0.25;
  const mastheadAftY = mastheadFwdY + 3.4;
  if (L >= 50) {
    b.rod(0.14, mastheadAftY - y2 + 0.4, [0, (y2 + mastheadAftY) * 0.5 + 0.15, aftMastZ], 0xd8d6ce, { rot: [-0.14, 0, 0] });
    if (!lite) {
      b.box(2.4, 0.14, 0.2, [0, mastheadAftY - 1.1, aftMastZ - 0.25], 0xd8d6ce);
    }
  }

  // 10. Subtle Full-FX deck details: liferaft canisters along aft deck & stern taffrail.
  if (!lite) {
    for (const sign of [-1, 1]) {
      for (let k = 0; k < 2; k++) {
        b.box(0.85, 0.75, 1.6, [sign * (B * 0.44), bridgeDeckY + 0.42, -L * 0.455 + k * 2.1], WHITE_TRIM);
      }
    }
    b.box(B * 0.88, 0.75, 0.3, [0, bridgeDeckY + 0.38, zStern + 0.2], WHITE_TRIM);
  }

  mcPaint.flush(b, 'paint');
  mcGlow.flush(b, 'glow');

  const geometries = b.finish();
  const group = new THREE.Group();
  group.name = 'hsc';
  for (const [bucket, geometry] of Object.entries(geometries)) {
    const mesh = new THREE.Mesh(geometry, materials[bucket] ?? materials.paint);
    mesh.userData.bucket = bucket;
    group.add(mesh);
  }

  const step = L < 60 ? 1 : 2;
  const stern = [0, bridgeDeckY + 0.9, zStern + 0.15];
  const stack = { x: 0, z: archTopZ, top: mastheadFwdY - 1.2, step };
  const mounts = {
    mastheadFwd: [0, mastheadFwdY, archTopZ],
    mastheadAft: L >= 50 ? [0, mastheadAftY, aftMastZ - (mastheadAftY - y2) * 0.07] : null,
    side: { x: sideX, y: sideY, z: sideZ },
    stern,
    towing: [stern[0], stern[1] + step, stern[2]],
    stack,
    anchorFwd: [0, centreTopFwd + 2.4, zCentreTip - 1.6],
    anchorAft: [0, bridgeDeckY + 1.8, zStern + 1.2],
    combined: null,
    shapes: stack,
    eye: [0, y2 + hW * 0.65, zWheelFwdBot + 0.25],
    vertStep: step
  };

  return {
    group,
    mounts,
    spec: s,
    dispose() {
      for (const geometry of Object.values(geometries)) geometry.dispose();
      group.removeFromParent();
    }
  };
}
