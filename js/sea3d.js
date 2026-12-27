/* The sea of Full FX. It takes the place of colreg3d's water (js/colreg/scene.js, which stays as it is and is drawn in
   Lite FX, or where the GPU cannot draw into a float texture), and shares its uniforms: what sets the one's light,
   depth, lamps and ships sets the other's.

   · The four long waves are the same, metre for metre (js/sea-waves.js): what the ships do is what the sea shows. They
     are now followed out to where the grid can no longer hold them, not flat from a kilometre off.
   · Between them run the short waves (js/sea-short.js), in three bands, each worked out once a frame into a tile: how
     far each point of the sea is moved, its slope and how much slopes vary within it, and its foam. The crests are
     drawn together, so they are sharp and the troughs wide. Where they crowd so that they break, foam is left, and it
     lingers and dissolves in the tile from frame to frame. How much there is goes by the wind.
   · One grid whose cells double with the distance, in two draw calls: about the eye, and the way it looks.
   · The light: the slopes too fine for a pixel are not lost but kept as roughness, which widens the sun's path and
     darkens the far sea as it does at sea; light through the backs of the waves; wakes that smooth the ripples.

   The wakes, clouds, sky and depth are colreg3d's own functions, taken out of its shader as it is loaded. */

import { LONG_REACH, SEA_DRAWN, SHORT_GUIDE, SHORT_SEA } from './sea-short.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const SEA3D_GUIDE = Object.freeze({
  /** The grid: cells from its middle to the edge of each level, levels, and the finest cell (m) for a high bridge and
   *  for an eye under `lowEye` m. */
  half: SHORT_GUIDE.half, levels: 7, cell: 2.34375, cellLow: 1.171875, lowEye: 12,
  /** All but the finest level is cut into this many wedges, and only those in view are drawn; `spare` (°) to each side
   *  is for the eye off the grid's middle and the waves that lean in. */
  wedges: 32, spare: 10,
  /** The flat sea's edge (m). */
  far: 32000,
  /** How long foam lingers (s) in each band's tile; the ripples leave none. */
  linger: Object.freeze([4.5, 1.6, 0]),
  /** The seconds before the first picture worked out for the foam that lies there, and in how many steps. */
  before: 5, steps: 5,
  /** Texels along the side of the foam's own pattern. */
  foamSize: 256
});

/**
 * The grid: x, z in cells from its middle, y 0; and the flat ring round it out to `far`, x, z in metres, y 1. Each
 * level's cells are twice the last one's. Where two levels meet, the coarser cell takes the finer one's middle point
 * in, so there is no gap between them. `core` is the finest level's triangles, `round` the others' by wedges about the
 * middle, from +x towards +z, twice over, so that any run of wedges is one piece; wedge w begins at `begins[w]`.
 */
export function seaGrid({ half = SEA3D_GUIDE.half, levels = SEA3D_GUIDE.levels, far = SEA3D_GUIDE.far, wedges = SEA3D_GUIDE.wedges } = {}) {
  const pos = [], at = new Map(), hole = half / 2;
  let index = [];
  const point = (x, z) => {
    const key = (x + 65536) * 262144 + (z + 65536);
    let i = at.get(key);
    if (i === undefined) { i = pos.length / 3; pos.push(x, 0, z); at.set(key, i); }
    return i;
  };
  let core = null;
  for (let l = 0; l < levels; l++) {
    const s = 2 ** l;
    if (l === 1) { core = index; index = []; }
    for (let j = -half; j < half; j++) {
      for (let i = -half; i < half; i++) {
        if (l && i >= -hole && i < hole && j >= -hole && j < hole) continue;
        const x0 = i * s, x1 = x0 + s, z0 = j * s, z1 = z0 + s, m = s / 2;
        const inRow = j >= -hole && j < hole, inColumn = i >= -hole && i < hole;
        // Round the cell from one corner, begun so that the middle point, if it has one, is the third.
        let ring;
        if (l && inRow && i === -hole - 1) ring = [[x0, z1], [x1, z1], [x1, z0 + m], [x1, z0], [x0, z0]];
        else if (l && inRow && i === hole) ring = [[x1, z0], [x0, z0], [x0, z0 + m], [x0, z1], [x1, z1]];
        else if (l && inColumn && j === -hole - 1) ring = [[x0, z0], [x0, z1], [x0 + m, z1], [x1, z1], [x1, z0]];
        else if (l && inColumn && j === hole) ring = [[x1, z1], [x1, z0], [x0 + m, z0], [x0, z0], [x0, z1]];
        else ring = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
        const p = ring.map(([x, z]) => point(x, z));
        for (let k = 2; k < p.length; k++) index.push(p[0], p[k - 1], p[k]);
      }
    }
  }
  // The flat ring, from every point of the edge straight outwards.
  const s = 2 ** (levels - 1), edge = [];
  for (let k = -half; k < half; k++) edge.push([k * s, -half * s]);
  for (let k = -half; k < half; k++) edge.push([half * s, k * s]);
  for (let k = half; k > -half; k--) edge.push([k * s, half * s]);
  for (let k = half; k > -half; k--) edge.push([-half * s, k * s]);
  const first = pos.length / 3;
  for (const [x, z] of edge) { const r = far / Math.hypot(x, z); pos.push(x * r, 1, z * r); }
  for (let k = 0; k < edge.length; k++) {
    const n = (k + 1) % edge.length, a = point(...edge[k]), b = point(...edge[n]);
    index.push(a, b, first + k, b, first + n, first + k);
  }
  const cut = Array.from({ length: wedges }, () => []);
  for (let t = 0; t < index.length; t += 3) {
    let x = 0, z = 0;
    // (The ring's outer points stand in metres: only which way they lie is asked.)
    for (let k = 0; k < 3; k++) { const i = index[t + k] * 3, r = Math.hypot(pos[i], pos[i + 2]); x += pos[i] / r; z += pos[i + 2] / r; }
    cut[Math.floor(((Math.atan2(z, x) / TAU + 1) % 1) * wedges) % wedges].push(index[t], index[t + 1], index[t + 2]);
  }
  const begins = [0];
  for (let w = 0; w < 2 * wedges; w++) begins.push(begins[w] + cut[w % wedges].length);
  const once = cut.flat();
  return { position: new Float32Array(pos), core: new Uint32Array(core), round: new Uint32Array([...once, ...once]), begins };
}

/**
 * The wedges a camera sees: the first and how many, in `out`. `e` is its world matrix's elements, tx and ty the
 * tangents of half its fields. The sea in view lies between the directions of its corners, unless the point under
 * the eye is in view too: then it is all of it.
 */
export function wedgesInView(out, e, tx, ty, wedges = SEA3D_GUIDE.wedges, spare = SEA3D_GUIDE.spare) {
  out.first = 0; out.count = wedges;
  // The point under the eye, in the camera's own axes: it looks along −z.
  const z = -e[9], x = -e[1], y = -e[5];
  if (z < 0 && Math.abs(x) <= -z * tx * 1.1 && Math.abs(y) <= -z * ty * 1.1) return out;
  const ahead = Math.atan2(-e[10], -e[8]);
  let least = 0, most = 0;
  for (let k = 0; k < 4; k++) {
    const u = k & 1 ? tx : -tx, v = k & 2 ? ty : -ty;
    let a = Math.atan2(e[2] * u + e[6] * v - e[10], e[0] * u + e[4] * v - e[8]) - ahead;
    a -= TAU * Math.round(a / TAU);
    least = Math.min(least, a); most = Math.max(most, a);
  }
  const more = (spare / 360) * TAU, from = Math.floor(((ahead + least - more) / TAU) * wedges), to = Math.floor(((ahead + most + more) / TAU) * wedges);
  if (most - least > 0.7 * Math.PI || to - from + 1 >= wedges) return out;
  out.first = ((from % wedges) + wedges) % wedges; out.count = to - from + 1;
  return out;
}

/**
 * The foam's pattern, one byte a texel: walls between bubbles of three sizes, the lace foam dissolves into. Every
 * brightness is as common as every other, so the share of it over 1 − f is f, whatever the share f wanted.
 */
export function foamTile(size = SEA3D_GUIDE.foamSize) {
  let seed = 0xf0a;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const n = size * size, field = new Float32Array(n);
  for (const [cells, share] of [[7, 0.5], [17, 0.32], [41, 0.18]]) {
    const px = new Float32Array(cells * cells), pz = new Float32Array(cells * cells);
    for (let i = 0; i < px.length; i++) { px[i] = rnd(); pz[i] = rnd(); }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * cells, v = (y / size) * cells, cx = Math.floor(u), cy = Math.floor(v);
        let near = 9, next = 9;
        for (let b = -1; b <= 1; b++) {
          for (let a = -1; a <= 1; a++) {
            const k = ((cy + b + cells) % cells) * cells + ((cx + a + cells) % cells);
            const d = Math.hypot(cx + a + px[k] - u, cy + b + pz[k] - v);
            if (d < near) { next = near; near = d; } else if (d < next) next = d;
          }
        }
        // Brightest on the wall between two bubbles; now and then a whole bubble is full of froth.
        field[y * size + x] += share * (1 - Math.min(1, (next - near) * 1.6)) + share * 0.35 * (1 - near);
      }
    }
  }
  const order = Uint32Array.from(field, (_, i) => i).sort((a, b) => field[a] - field[b]);
  const out = new Uint8Array(n);
  for (let r = 0; r < n; r++) out[order[r]] = Math.floor((r / n) * 256);
  return out;
}

/* ── A band's tile ─────────────────────────────────────────────────────── */

const TILE_VERT = /* glsl */`
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const TILE_FRAG = /* glsl */`
  precision highp float;
  uniform vec4 uWave[64];     // kx, kz, the phase now, the height
  uniform int uCount;
  uniform float uSide;        // the tile's side (m)
  uniform float uChoppy;
  uniform vec2 uBreak;        // the crowding at which crests break, and over how much of it they come to
  uniform float uKeep;        // how much of the foam is left since the last frame; under 0 the band leaves none
  uniform sampler2D uPast;
  in vec2 vUv;
  layout(location = 0) out vec4 oMove;    // how far the point is moved (x, y, z), and its crowding
  layout(location = 1) out vec4 oSlope;   // its slope (x, z), the slope's square, the foam

  void main() {
    vec2 p = vUv * uSide;
    vec2 side = vec2(0.0), slope = vec2(0.0);
    vec3 crowd = vec3(0.0);
    float h = 0.0;
    for (int i = 0; i < 64; i++) {
      if (i >= uCount) break;
      vec4 w = uWave[i];
      float phase = dot(w.xy, p) + w.z, s = w.w * sin(phase), c = w.w * cos(phase), k = length(w.xy);
      vec2 n = w.xy / k;
      h += s;
      side += c * n;
      slope += c * w.xy;
      crowd += s * k * vec3(n.x * n.x, n.y * n.y, n.x * n.y);
    }
    crowd *= uChoppy;
    vec2 j = 1.0 - crowd.xy;
    float meet = j.x * j.y - crowd.z * crowd.z;
    // Drawn together sideways, the faces stand the steeper towards the crest.
    slope /= max(j, vec2(0.4));
    float foam = 0.0;
    if (uKeep >= 0.0) {
      // What was there spreads a little as it dies away.
      vec2 d = vec2(1.0 / ${SHORT_GUIDE.size}.0, 0.0);
      float past = texture(uPast, vUv).a * 0.6 + 0.1 * (texture(uPast, vUv + d.xy).a + texture(uPast, vUv - d.xy).a + texture(uPast, vUv + d.yx).a + texture(uPast, vUv - d.yx).a);
      foam = max(past * uKeep, smoothstep(uBreak.x + uBreak.y * 0.5, uBreak.x - uBreak.y, meet));
    }
    oMove = vec4(side.x * uChoppy, h, side.y * uChoppy, meet);
    oSlope = vec4(slope, dot(slope, slope), foam);
  }
`;

/* ── The sea ───────────────────────────────────────────────────────────── */

const SEA_VERT = /* glsl */`
  uniform float uTime;
  uniform float uChop;
  uniform vec4  uWaves[4];     // the long waves: direction, height, length
  uniform float uCell;         // the finest cell (m)
  uniform vec2  uMiddle;       // the grid's middle, on whole cells
  uniform float uReach;        // the grid's edge, near enough (m)
  uniform vec3  uTile;
  uniform sampler2D uMove0;
  uniform sampler2D uMove1;
  uniform sampler2D uSeabed;
  uniform vec4  uSeabedBox;
  uniform vec4  uHull;         // her own hull: x, z, and her bow's direction
  uniform vec3  uHullCalm;     // how far along and across it the short waves are held down, and to how much
  uniform vec4  uShipA[8];
  uniform vec4  uShipB[8];
  uniform int   uShipCount;

  varying vec3  vWorld;
  varying vec3  vNormal;
  varying float vDist;
  varying float vCrest;
  varying vec2  vWind;
  varying vec2  vBase;         // the point before the short waves move it: where the tiles are read
  varying float vCalm;
  varying float vLift;         // how high the short waves stand here (m)

  float calmBy(vec2 at, vec2 fwd, vec2 size, float keep) {
    return mix(keep, 1.0, smoothstep(0.8, 2.2, length(vec2(dot(at, fwd), dot(at, vec2(fwd.y, -fwd.x))) / size)));
  }

  void main() {
    vec2 p = position.xz * (position.y > 0.5 ? 1.0 : uCell) + uMiddle;
    float d = length(p - cameraPosition.xz);

    float h = 0.0;
    if (d < uReach) {
      for (int i = 0; i < 4; i++) {
        float len = uWaves[i].w, k = 6.2831853 / len, end = min(uReach, ${LONG_REACH.toFixed(1)} * len);
        h += uWaves[i].z * uChop * (1.0 - smoothstep(end * 0.62, end, d)) * sin(k * dot(normalize(uWaves[i].xy), p) + uTime * sqrt(9.81 * k));
      }
    }

    // The short waves, held down about a small hull and in the last of the depth.
    float calm = calmBy(p - uHull.xy, uHull.zw, uHullCalm.xy, uHullCalm.z);
    for (int i = 0; i < 8; i++) {
      if (i >= uShipCount) break;
      float len = uShipB[i].x;
      if (len < 90.0) calm = min(calm, calmBy(p - uShipA[i].xy, vec2(-sin(uShipA[i].z), cos(uShipA[i].z)), vec2(0.5 * len + 6.0, 0.5 * uShipB[i].y + 6.0), 0.25 + 0.75 * smoothstep(20.0, 90.0, len)));
    }
    if (uSeabedBox.x < uSeabedBox.z) {
      vec2 at = (p - uSeabedBox.xy) / (uSeabedBox.zw - uSeabedBox.xy);
      if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) calm *= smoothstep(0.2, 5.0, 30.0 - textureLod(uSeabed, at, 0.0).r * 40.0);
    }
    vec3 move = vec3(0.0);
    float cell = max(uCell, d * ${(2 / SHORT_GUIDE.half).toFixed(4)});
    float share = (1.0 - smoothstep(${SHORT_GUIDE.fade[0]}.0, ${SHORT_GUIDE.fade[1]}.0, d)) * calm;
    if (share > 0.001) {
      move = textureLod(uMove0, p / uTile.x, max(0.0, log2(cell * ${SHORT_GUIDE.size}.0 / uTile.x))).xyz;
      if (cell < 14.0) move += textureLod(uMove1, p / uTile.y, max(0.0, log2(cell * ${SHORT_GUIDE.size}.0 / uTile.y))).xyz;
      move *= share;
    }

    vec4 world = vec4(p.x + move.x, h + move.y, p.y + move.z, 1.0);
    vBase = p;
    vCalm = calm;
    vLift = move.y;
    vWorld = world.xyz;
    vNormal = vec3(0.0, 1.0, 0.0);
    vCrest = 0.5;
    vDist = length(world.xyz - cameraPosition);
    vWind = normalize(uWaves[0].xy);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const SEA_PARS = /* glsl */`
  uniform vec4  uWaves[4];
  uniform vec3  uTile;
  uniform sampler2D uSlope0;
  uniform sampler2D uSlope1;
  uniform sampler2D uSlope2;
  uniform sampler2D uFoam;
  uniform float uRest;         // the slopes too small for any tile (mean square)
  uniform float uWindKn;
  uniform float uRain;
  uniform float uHeight0;      // the long band's height (its deviation, m)
  varying vec2  vBase;
  varying float vCalm;
  varying float vLift;

  /* How much of what lies within a slope's spread faces the half-way direction: Beckmann's, of mean square m. */
  float facing(float c, float m) {
    float c2 = max(c * c, 1e-4);
    return exp(-(1.0 - c2) / (c2 * m)) / (3.14159 * m * c2 * c2);
  }
  /* The share f of a pattern laid over the sea, thinning at its edges; far off, where it is less than a pixel, f itself. */
  float lace(float pattern, float f, float fine) {
    return mix(f, smoothstep(1.0 - f - 0.06, 1.0 - f + 0.34, pattern) * smoothstep(0.0, 0.08, f), fine);
  }
`;

const SEA_MAIN = /* glsl */`
  void main() {
    float sea = clamp(uChop, 0.0, 2.5);
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 L = normalize(uSunDir);
    vec2 across = vec2(-vWind.y, vWind.x);
    vec2 w = vec2(dot(vBase, vWind), dot(vBase, across));
    float gust = ripple(w, 433.0, 6.0).a;               // cat's paws: darker, rougher patches of wind
    float depth = depthAt(vWorld.xz);

    // The long waves, worked out here for every pixel, so that they run on to the horizon where the grid is flat.
    vec2 px = dFdx(vBase), pz = dFdy(vBase);
    vec2 slope = vec2(0.0);
    float lost = 0.0, h = 0.0, total = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 dir = normalize(uWaves[i].xy);
      float k = 6.2831853 / uWaves[i].w, a = uWaves[i].z * uChop, phase = k * dot(dir, vBase) + uTime * sqrt(9.81 * k);
      float seen = 1.0 - smoothstep(0.7, 2.6, k * (abs(dot(dir, px)) + abs(dot(dir, pz))));
      slope += a * k * cos(phase) * seen * dir;
      lost += 0.5 * a * a * k * k * (1.0 - seen);
      h += a * sin(phase) * seen;                       // (or the foam on the crests is grain along the horizon)
      total += a;
    }
    float crest = total > 0.001 ? clamp(0.5 + 0.5 * h / total, 0.0, 1.0) : 0.5;

    // The short ones: each tile's slope, and what its own average over the pixel has lost of it.
    // (Read a little sharp, for the relief of the middle distance.)
    vec4 g0 = texture2D(uSlope0, vBase / uTile.x, -0.5), g1 = texture2D(uSlope1, vBase / uTile.y, -0.4), g2 = texture2D(uSlope2, vBase / uTile.z);
    float blow = 0.7 + 0.6 * gust;                      // the wind's patches show in the small waves
    float calm = mix(0.45, 1.0, vCalm);
    float wakeNear = 1.0 - smoothstep(700.0, 2600.0, vDist);
    float wakeWhite = 0.0, wakeAero = 0.0;
    vec2 wakeSlope = vec2(0.0);
    if (uShipCount > 0 && wakeNear > 0.001 && depth > 0.01) {
      evalShipWakes(vWorld.xz, uTime, false, wakeWhite, wakeAero, wakeSlope);
      float depthMask = smoothstep(0.0, 0.8, depth) * wakeNear;
      wakeSlope *= depthMask;
      float wakeVis = depthMask * mix(0.32, 1.0, uDayMix);
      wakeWhite *= wakeVis;
      wakeAero *= wakeVis;
    }
    // Churned water lies smooth: no ripples in a wake.
    float small = blow * calm * (1.0 - 0.65 * min(1.0, wakeAero * 1.4));
    slope += g0.rg * calm + (g1.rg + g2.rg) * small + wakeSlope;
    lost += max(0.0, g0.b - dot(g0.rg, g0.rg)) * calm * calm;
    lost += (max(0.0, g1.b - dot(g1.rg, g1.rg)) + max(0.0, g2.b - dot(g2.rg, g2.rg)) + 0.6 * uRest) * small * small;
    lost += uRain * 0.02;

    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
    // A slope that faces away is hid by the one before it: what is seen in its place looks at the eye edgeways.
    float nv = dot(N, V);
    if (nv < 0.03) { N = normalize(N + V * (0.03 - nv)); nv = 0.03; }
    float sigma = sqrt(clamp(lost * 0.5, 0.0004, 0.12)); // one way

    // Schlick's fresnel over the unseen slopes (Bruneton, Neyret & Holzschuch 2010): a rough sea mirrors less at the horizon.
    float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.0 * sigma)) / (1.0 + 26.0 * pow(sigma, 1.5));

    float sunlit = 1.0 - uDayMix * cloudShade(vWorld - cameraPosition, L);

    /* The light that comes up out of the water: from the shallows green-blue, less out of the troughs, more through
       the thin tops of the waves and most through those that stand against the sun. */
    float shoal = (1.0 - smoothstep(1.0, 12.0, depth)) * (1.0 - fres);
    // Under a closed sky the blue goes out of it: slate, and darker.
    float slate = smoothstep(0.55, 1.0, uCloud) * uDayMix;
    vec3 body = mix(uDeep, dot(uDeep, vec3(0.25, 0.55, 0.20)) * vec3(0.62, 1.0, 1.12), 0.62 * slate) * (1.0 - 0.18 * slate);
    vec3 green = mix(uShallow, dot(uShallow, vec3(0.25, 0.55, 0.20)) * vec3(0.72, 1.0, 0.95), 0.5 * slate);
    vec3 deep = mix(body, green, shoal * mix(0.25, 0.7, uDayMix));
    deep *= 0.62 + 0.38 * sunlit;
    float top = clamp(vLift / max(0.12, 2.2 * uHeight0), -1.0, 1.0);
    deep *= max(0.3, 0.92 + (crest - 0.5) * 0.55 * min(sea, 1.6) + top * 0.36);
    float against = max(dot(-V.xz, normalize(L.xz + 1e-4)), 0.0);
    float thin = clamp(0.35 * smoothstep(0.5, 1.0, crest) * min(sea, 1.5) + 0.8 * max(top, 0.0), 0.0, 1.0);
    float stands = clamp(1.6 * length(g0.rg + g1.rg), 0.0, 1.0);
    deep += green * uDayMix * sunlit * thin * (0.05 + 0.30 * against * against * stands + 0.10 * stands * nv);

    // The sky the wavelets face, unseen ones too: towards the horizon their near faces, so a higher part of it.
    vec3 R = reflect(-V, N);
    R.y = abs(R.y) + 1.2 * sigma * (1.0 - 0.6 * nv);
    R = normalize(R);
    float dusk;
    vec3 sky = skyGradient(R, L, uZenith, uHorizon, uDayMix, dusk);
    float over = 0.0;
    if (uCloud > 0.0) over = 0.6 * smoothstep(-0.15, 0.45, heapFrom(textureLod(uClouds, R.xz / max(R.y, 0.08) * CLOUD_BASE / CLOUD_TILE + cloudDrift(), 3.0 + sigma * 14.0), 0.6));
    vec3 pale = mix(mix(vec3(0.03, 0.04, 0.06), vec3(0.52, 0.65, 0.80) * (1.0 - 0.18 * uCloud), uDayMix), vec3(0.74, 0.47, 0.38) * ember(uDayMix), dusk * 0.6);
    sky = mix(sky, pale, over * smoothstep(0.0, 0.3, R.y));
    sky = mix(airTowards(uFogColor, R, L, dusk, uHaze), sky, smoothstep(-0.02, 0.16, R.y));
    float toSun = max(dot(R, L), 0.0);
    sky += uSunColor * pow(toSun, mix(60.0, 14.0, uDayMix)) * mix(0.10, 0.16, uDayMix) * (1.0 - uCloud * 0.5);
    sky = mix(sky, airTowards(uFogColor, R, L, dusk, uHaze), uHaze);

    vec3 col = mix(deep, sky, fres);

    // The sun's path (the moon's by night): sparks close by, a broad sheen where the wavelets are lost.
    vec3 H = normalize(L + V);
    float m = 2.0 * sigma * sigma;
    float lh = 1.0 - max(dot(V, H), 0.0), lh2 = lh * lh;
    float glint = facing(max(dot(N, H), 0.0), m) * (0.02 + 0.98 * lh2 * lh2 * lh) / (4.0 * max(nv, 0.12));
    col += uSunColor * min(glint * uSpecular * mix(1.0, 1.35, uDayMix) * (1.0 - 0.5 * dusk), 1.4) * (0.15 + 0.85 * sunlit);

    // The lights laid on the water, each a wavering column towards the eye, broader the rougher the sea.
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      if (i >= uLampCount) break;
      vec3 toLamp = uLamp[i].xyz - vWorld;
      float dLamp = length(toLamp);
      float ndh = dot(N, normalize(toLamp / max(0.001, dLamp) + V));
      if (ndh > 0.80) {
        float c2 = ndh * ndh, spread = clamp(m * 0.5, 0.007, 0.02);
        glow += uLampCol[i] * exp(-(1.0 - c2) / (c2 * spread)) * (0.009 / spread) * uLamp[i].w / (1.0 + dLamp / 400.0);
      }
    }
    col += glow / (1.0 + max(max(glow.r, glow.g), glow.b)) * (1.0 - uDayMix * 0.8);

    col += uHorizon * max(dot(N, L), 0.0) * 0.05 * uDayMix * sunlit;

    /* Foam: what the breaking crests have left (the tiles), more of it on the tops of the long waves; torn into rows
       down the wind in a gale; surf in the last metres of depth; the wakes. Its pattern is read only where there is
       some, with the slopes of the lookup worked out before the branch. */
    float pixel = max(length(px), length(pz));
    float fine = 1.0 - smoothstep(0.25, 1.6, pixel);
    float left = clamp(g0.a * (0.35 + 1.1 * crest) + g1.a * 0.6 * (0.4 + 0.9 * gust), 0.0, 1.0) * calm;
    float gale = smoothstep(26.0, 54.0, uWindKn);
    float foam = 0.0, laceA = 0.5, pattern = 0.5;
    if (left > 0.004 || depth < 2.8 || gale > 0.0 || wakeAero + wakeWhite > 0.001) {
      vec2 f = vBase + 0.35 * g1.rg;
      laceA = textureGrad(uFoam, f / 13.1, px / 13.1, pz / 13.1).r;
      float laceB = textureGrad(uFoam, vec2(f.y, -f.x) / 37.7 + 0.37, vec2(px.y, -px.x) / 37.7, vec2(pz.y, -pz.x) / 37.7).r;
      float froth = textureGrad(uFoam, f.yx / 4.3 + 0.61, px.yx / 4.3, pz.yx / 4.3).r;
      pattern = laceA * 0.40 + laceB * 0.34 + froth * 0.26;
      // Fresh, it is thick and white; as it dies away it thins to a lace the water shows through.
      foam = lace(pattern, left * 0.84, fine) * mix(0.40, 0.95, left * left) * mix(1.0, 0.70 + 0.40 * froth, fine);
      if (gale > 0.0) {
        vec2 wx = vec2(dot(px, vWind), dot(px, across)), wz = vec2(dot(pz, vWind), dot(pz, across));
        const vec2 LONG = vec2(260.0, 41.0), SHORT = vec2(97.0, 19.0);
        float row = textureGrad(uFoam, w / LONG + 0.06 * gust + 0.004 * slope, wx / LONG, wz / LONG).r * 0.6 + textureGrad(uFoam, w / SHORT, wx / SHORT, wz / SHORT).r * 0.4;
        // (Thin, so greener than a crest's.)
        col = mix(col, mix(green, vec3(0.80, 0.86, 0.88), 0.45) * mix(0.10, 1.0, uDayMix), lace(row, gale * (0.12 + 0.34 * gust), fine) * 0.26 * (0.25 + 0.75 * laceA));
      }
    }
    if (depth < 2.8) {
      float surf = (1.0 - smoothstep(0.2, 2.6, depth)) * smoothstep(0.35, 0.75, laceA * 0.6 + 0.4 * (0.5 + 0.5 * sin(uTime * 1.3 - depth * 2.4)));
      foam = max(foam, surf * 0.85 * (1.0 - smoothstep(250.0, 1400.0, vDist)));
    }
    vec3 foamCol = mix(vec3(0.07, 0.09, 0.12), vec3(0.92, 0.95, 0.96) * (0.70 + 0.18 * sunlit + 0.20 * sunlit * max(dot(N, L), 0.0)), uDayMix);
    vec3 aeroCol = mix(green, foamCol, 0.55);
    if (wakeAero > 0.001) col = mix(col, aeroCol, clamp(wakeAero * (0.75 + 0.5 * pattern), 0.0, 0.78));
    foam = max(foam, wakeWhite * (0.72 + 0.5 * laceA));
    // Under and about it the water is full of air, green.
    col = mix(col, mix(green, foamCol, 0.22), 0.24 * smoothstep(0.05, 0.9, left) * uDayMix);
    // (By night a white horse is a paler patch, never a glimmer that a lookout would take for a light.)
    col = mix(col, foamCol, clamp(foam, 0.0, 1.0) * mix(0.45, 1.0, uDayMix));

    // Rain dulls the sea from a little way off.
    if (uRain > 0.12) {
      float dull = smoothstep(55.0, 210.0, vDist) * smoothstep(0.12, 1.0, uRain) * mix(0.24, 0.44, uDayMix) * smoothstep(0.5, 4.0, depth);
      col = mix(col, mix(vec3(0.022, 0.032, 0.046), vec3(0.24, 0.30, 0.36), uDayMix), dull);
    }

    float fog = smoothstep(uFogNear, uFogFar, vDist);
    col = mix(col, airTowards(uFogColor, -V, L, dusk, uHaze), fog);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/** The shaders by themselves, for the tests. */
export const SEA_GLSL = Object.freeze({ vertex: SEA_VERT, main: SEA_MAIN, tile: TILE_FRAG });

/** How strong the bow wave's shoulders are along the hull, in colreg3d's `evalShipWakes`. */
export const BOW_AHEAD = 'float shEnv = smoothstep(-1.5, max(1.5, 0.03 * L), aftBow)';

/** colreg3d's water shader with its `main` replaced: its uniforms, sky, clouds, wakes and depth are kept as they are. */
export function seaFragment(water) {
  const at = water.lastIndexOf('void main()');
  if (at < 0) throw new Error('sea: no main in the water shader');
  const head = water.slice(0, at);
  for (const name of ['evalShipWakes(', 'depthAt(', 'ripple(', 'skyGradient(', 'airTowards(', 'cloudShade(', 'heapFrom(', 'ember(']) {
    if (!head.includes(name)) throw new Error(`sea: the water shader has no ${name})`);
  }
  // The bow wave's shoulders ran on ahead of the stem to a straight edge: they end at it here.
  return head.replace(BOW_AHEAD, `$& * (1.0 - smoothstep(0.0, 0.35 * bowPad, along - halfL))`) + SEA_PARS + SEA_MAIN;
}

/**
 * The sea in `scene` (js/colreg/scene.js), in place of its water while Full FX is on.
 * @param {{THREE: object, scene: object, render: Function, software?: boolean}} o `render` draws a scene with a camera, as the renderer's
 *   own does (js/view3d.js counts the frames of the other); `software`: there is no GPU.
 * @returns {null | {update: Function, setWeather: Function, setHull: Function, dispose: Function}} null where the GPU
 *   cannot draw into a float texture: the water stays.
 */
export function createSea3d({ THREE, scene, render, software = false }) {
  const { renderer } = scene;
  const old = scene.scene.children.filter((o) => o.isMesh && o.material?.uniforms?.uDeep && o.material.uniforms.uWaves);
  const can = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  if (!old.length || !can) return null;
  const water = old[0].material, size = SHORT_GUIDE.size;

  // (Dear without a GPU.)
  const edgeways = software ? 1 : Math.min(4, renderer.capabilities.getMaxAnisotropy());

  /* The tiles: each band's two textures, twice over for those that keep foam, one read while the other is drawn. */
  const target = () => {
    const t = new THREE.WebGLRenderTarget(size, size, {
      count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true
    });
    // Seen nearly edgeways from a bridge, the slopes would blur all ways without it.
    t.textures[1].anisotropy = edgeways;
    return t;
  };
  const tiles = SHORT_SEA.bands.map((band, i) => {
    const linger = SEA3D_GUIDE.linger[i];
    const pair = linger ? [target(), target()] : [target()];
    return {
      band, linger, pair, now: 0,
      uniforms: {
        uWave: { value: Array.from({ length: 64 }, () => new THREE.Vector4()) }, uCount: { value: 0 },
        uSide: { value: band.tile }, uChoppy: { value: band.choppy }, uBreak: { value: new THREE.Vector2(-1, 0.1) },
        uKeep: { value: -1 }, uPast: { value: null }
      }
    };
  });
  const tileGeo = new THREE.PlaneGeometry(2, 2);
  const tileMat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: TILE_VERT, fragmentShader: TILE_FRAG, depthTest: false, depthWrite: false });
  const tileMats = tiles.map((t) => { const m = tileMat.clone(); m.uniforms = t.uniforms; return m; });
  const tileMesh = new THREE.Mesh(tileGeo, tileMats[0]);
  tileMesh.frustumCulled = false;
  const tileScene = new THREE.Scene(), tileCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  tileScene.add(tileMesh);

  const foam = new THREE.DataTexture(foamTile(), SEA3D_GUIDE.foamSize, SEA3D_GUIDE.foamSize, THREE.RedFormat);
  foam.wrapS = foam.wrapT = THREE.RepeatWrapping;
  foam.magFilter = THREE.LinearFilter;
  foam.minFilter = THREE.LinearMipmapLinearFilter;
  foam.generateMipmaps = true;
  foam.anisotropy = edgeways;
  foam.needsUpdate = true;

  const uniforms = {
    ...water.uniforms,
    uCell: { value: SEA3D_GUIDE.cell }, uMiddle: { value: new THREE.Vector2() }, uReach: { value: SEA_DRAWN.reach },
    uTile: { value: new THREE.Vector3(...SHORT_SEA.bands.map((b) => b.tile)) },
    uMove0: { value: null }, uMove1: { value: null }, uSlope0: { value: null }, uSlope1: { value: null }, uSlope2: { value: null },
    uFoam: { value: foam }, uRest: { value: 0.02 }, uWindKn: { value: 0 }, uRain: { value: 0 }, uHeight0: { value: 0.1 },
    uHull: { value: new THREE.Vector4(0, 0, 0, 1) }, uHullCalm: { value: new THREE.Vector3(1, 1, 1) }
  };
  const grid = seaGrid(), points = new THREE.BufferAttribute(grid.position, 3);
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: SEA_VERT, fragmentShader: seaFragment(water.fragmentShader), fog: false });
  const [mesh, round] = [['sea', grid.core], ['sea-round', grid.round]].map(([name, index]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', points);
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const m = new THREE.Mesh(geometry, material);
    m.name = name;
    m.frustumCulled = false;
    m.renderOrder = old[0].renderOrder;
    m.visible = false;
    scene.scene.add(m);
    return m;
  });
  // Set by whatever camera the picture is taken with, as it is taken.
  const view = { first: 0, count: 0 };
  const middle = (camera) => {
    // On whole cells of the first four levels, so that their points do not swim with the eye.
    const snap = uniforms.uCell.value * 8, e = camera.matrixWorld.elements;
    uniforms.uMiddle.value.set(Math.round(e[12] / snap) * snap, Math.round(e[14] / snap) * snap);
  };
  mesh.onBeforeRender = (_r, _s, camera) => middle(camera);
  round.onBeforeRender = (_r, _s, camera) => {
    middle(camera);
    const p = camera.projectionMatrix.elements;
    wedgesInView(view, camera.matrixWorld.elements, 1 / p[0], 1 / p[5]);
    const from = grid.begins[view.first];
    round.geometry.setDrawRange(from, grid.begins[view.first + view.count] - from);
  };

  let last = null, stale = true;

  /** Each band's tile at the water's time `t`, `dt` after the last. */
  function drawTiles(t, dt) {
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i], u = tile.uniforms, band = tile.band;
      for (let k = 0; k < band.n; k++) {
        const w = band.drawn[k];
        u.uWave.value[k].set(w.kx, w.kz, (w.phase + w.w * t) % TAU, w.amp);
      }
      u.uCount.value = band.n;
      u.uBreak.value.set(band.foamAt, band.foamWidth);
      const past = tile.pair[tile.now];
      tile.now = (tile.now + 1) % tile.pair.length;
      const next = tile.pair[tile.now];
      u.uKeep.value = tile.linger ? Math.exp(-dt / tile.linger) : -1;
      u.uPast.value = tile.linger ? past.textures[1] : null;
      tileMesh.material = tileMats[i];
      renderer.setRenderTarget(next);
      render(tileScene, tileCamera);
    }
    renderer.setRenderTarget(null);
    uniforms.uMove0.value = tiles[0].pair[tiles[0].now].textures[0];
    uniforms.uMove1.value = tiles[1].pair[tiles[1].now].textures[0];
    for (let i = 0; i < 3; i++) uniforms[`uSlope${i}`].value = tiles[i].pair[tiles[i].now].textures[1];
  }

  function show(fine) {
    mesh.visible = round.visible = fine;
    for (const o of old) o.visible = !fine;
    SEA_DRAWN.fine = fine;
  }

  return {
    mesh,
    get on() { return mesh.visible; },
    /** The wind the sea was raised by (kn, from °true), and the rain on it (0 … 1). */
    setWeather(windKn, windFrom, rain = 0) {
      uniforms.uRain.value = rain;
      if (!SHORT_SEA.set(windKn, windFrom)) return;
      uniforms.uRest.value = SHORT_SEA.rest;
      uniforms.uWindKn.value = windKn;
      uniforms.uHeight0.value = Math.hypot(SHORT_SEA.bands[0].height, SHORT_SEA.bands[1].height);
      if (last === null) stale = true;
      else last = NaN;      // the same moment, another sea
    },
    /**
     * Her own hull at world (x, z), heading (rad), length, beam and freeboard (m), and the height of the eye. The waves
     * that would stand over the side of a small one are held down about it.
     */
    setHull(x, z, heading, L, B, freeboard, eye) {
      const hull = SEA_DRAWN.hull, high = Math.hypot(SHORT_SEA.bands[0].height, SHORT_SEA.bands[1].height);
      hull.x = x; hull.z = z; hull.fx = -Math.sin(heading); hull.fz = Math.cos(heading);
      hull.a = L / 2 + 6; hull.b = B / 2 + 6;
      hull.keep = clamp(freeboard / Math.max(0.01, 6 * high), 0.12, 1);
      uniforms.uHull.value.set(hull.x, hull.z, hull.fx, hull.fz);
      uniforms.uHullCalm.value.set(hull.a, hull.b, hull.keep);
      const cell = eye < SEA3D_GUIDE.lowEye ? SEA3D_GUIDE.cellLow : SEA3D_GUIDE.cell;
      if (cell === SEA_DRAWN.cell && uniforms.uCell.value === cell) return;
      SEA_DRAWN.cell = uniforms.uCell.value = cell;
      SEA_DRAWN.reach = uniforms.uReach.value = 0.9 * SEA3D_GUIDE.half * 2 ** (SEA3D_GUIDE.levels - 1) * cell;
    },
    /** Before each picture: `t` the water's time (s). */
    update(t) {
      const fine = !scene.lite;
      if (mesh.visible !== fine) { show(fine); last = null; stale = true; }
      if (!fine) return;
      if (stale) {
        // The foam that lies there as the run begins: from the crests of the seconds before.
        const { before, steps } = SEA3D_GUIDE;
        for (let i = 0; i < steps; i++) drawTiles(t - before + (before * i) / steps, i ? before / steps : 1e3);
        stale = false;
        last = t - before / steps;
      }
      if (t === last) return;
      const dt = Number.isFinite(last) ? clamp(t - last, 0, 30) : 0;
      last = t;
      drawTiles(t, dt);
    },
    dispose() {
      show(false);
      for (const m of [mesh, round]) { m.removeFromParent(); m.geometry.dispose(); }
      material.dispose();
      tileGeo.dispose();
      tileMat.dispose();
      for (const m of tileMats) m.dispose();
      for (const t of tiles) for (const p of t.pair) p.dispose();
      foam.dispose();
    }
  };
}
