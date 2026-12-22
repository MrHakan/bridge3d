/* ==========================================================================
   Bridge 3D — Far Mediterranean coasts beyond the 40 km terrain box
   --------------------------------------------------------------------------
   Renders distant mountain massifs and coasts (35–180 km) for the
   Mediterranean basin from `area.basin.overview` (and any loaded 15″ tiles
   in `area.basin.tiles`, which retain inland peaks such as Etna and the
   Sierra Nevada beyond the overview's ~9 km coastal strip).

   Physics & hand-off:
   - Earth curvature with standard refraction: drop = d² / (2 · 7/6 · R).
     Cells that cannot clear the sea horizon (allowing for a 35 m bridge eye
     and 19 km of sailing before the next rebase) are culled at build time.
   - Hands over with the ±40 km terrain box (box distance max(|e|, |n|)): it
     dithers in over 35–37 km, behind the terrain dithering out over 36.5–40 km
     (terrain3d.js), the two kept on the same IGN so small islands never speckle;
     a polygon offset keeps it behind the terrain where both draw.
   - Aerial perspective grades into the active regional haze and day/dusk/night
     sky (night: dark silhouettes against the sky, never white) and vanishes
     when visibility (fog, haze, rain, closing fog bank) is shorter than its
     distance.

   Built once per frame rebase or chart.rev change; per-frame update allocates
   nothing. Non-Mediterranean areas build nothing (0 draw calls).
   Scene frame: x = −east, y = up, z = north.
   ========================================================================== */

import { metresPerDegree } from './chart/geo.js';
import { terrainStyle } from './terrain3d.js';
import { DUSK_GLOW } from './colreg/scene.js';

export const EARTH_RADIUS_M = 6371000;
export const REFRACTION_K = 7 / 6;
export const EFFECTIVE_RADIUS_M = EARTH_RADIUS_M * REFRACTION_K;
export const INV_TWO_EFF_R = 1 / (2 * EFFECTIVE_RADIUS_M);

export const HORIZON_INNER_START = 35000;
export const HORIZON_INNER_END = 40000;
export const HORIZON_OUTER_M = 180000;
export const HORIZON_CURVATURE_RAMP = Object.freeze([16000, 28000]);

export const HORIZON_BUDGET = Object.freeze({
  full: Object.freeze({ maxCalls: 2, maxTriangles: 40000 }),
  lite: Object.freeze({ maxCalls: 1, maxTriangles: 12000 })
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Earth curvature drop (m) at horizontal distance `distM` with standard 7/6 refraction. */
export function curvatureDrop(distM) {
  if (!(distM > 0)) return 0;
  return (distM * distM) * INV_TWO_EFF_R;
}

/**
 * Minimum elevation (m) at `distM` from the frame origin that can clear the curved-earth sea
 * horizon from an eye up to `eyeM` high, accounting for up to `rebaseMarginM` closer approach
 * before the next frame rebase.
 */
export function horizonClearanceHeight(distM, eyeM = 35, rebaseMarginM = 19000) {
  const dEff = distM - rebaseMarginM;
  if (!(dEff > 0)) return 0;
  const dHor = Math.sqrt(2 * EFFECTIVE_RADIUS_M * Math.max(1, eyeM));
  if (dEff <= dHor) return 0;
  const beyond = dEff - dHor;
  return (beyond * beyond) * INV_TWO_EFF_R;
}

/** Clear-air aerial visibility scale (m) from regional daytime haze. */
export function horizonVisRange(dayHaze = 0.07) {
  return clamp(175000 - dayHaze * 650000, 65000, 175000);
}

/** Far-coast visibility factor in [0, 1] from current scene fogFar (m) and weather haze (0..1). */
export function horizonVisibilityFactor(fogFar, weatherHaze = 0) {
  if (!Number.isFinite(fogFar)) return 1;
  return smoothstep(7000, 12500, fogFar) * (1 - smoothstep(0.25, 0.75, weatherHaze));
}

/** Symmetric graded 1D coordinate axis from -maxRangeM to +maxRangeM. */
function gradedAxis(maxRangeM, scale) {
  const pos = [0];
  const pushTo = (end, step) => {
    const start = pos[pos.length - 1];
    if (end <= start) return;
    const n = Math.max(1, Math.round((end - start) / step));
    for (let i = 1; i <= n; i++) pos.push(start + ((end - start) * i) / n);
  };
  pushTo(Math.min(34000, maxRangeM), 2600 * scale);
  pushTo(Math.min(55000, maxRangeM), 1400 * scale);
  pushTo(Math.min(105000, maxRangeM), 2200 * scale);
  pushTo(maxRangeM, 3400 * scale);

  const out = new Float32Array(pos.length * 2 - 1);
  const mid = pos.length - 1;
  out[mid] = 0;
  for (let i = 1; i < pos.length; i++) {
    out[mid - i] = -pos[i];
    out[mid + i] = pos[i];
  }
  return out;
}

/** Bilinear sample of the 1′ overview grid; deep water outside the basin box. */
function sampleOverview(overview, box, lat, lon) {
  const ov = box.overview;
  const ow = box.cols * ov;
  const oh = box.rows * ov;
  const y = (lat - box.lat0) * ov - 0.5;
  const x = (lon - box.lon0) * ov - 0.5;
  if (y < -0.5 || y > oh - 0.5 || x < -0.5 || x > ow - 0.5) return -1000;
  const cy = clamp(y, 0, oh - 1.000001);
  const cx = clamp(x, 0, ow - 1.000001);
  const j = Math.floor(cy), i = Math.floor(cx);
  const fy = cy - j, fx = cx - i;
  const k = j * ow + i;
  return (overview[k] * (1 - fx) + overview[k + 1] * fx) * (1 - fy)
       + (overview[k + ow] * (1 - fx) + overview[k + ow + 1] * fx) * fy;
}

/** Bilinear sample of a loaded 15″ tile, or null if that tile is not loaded. */
function sampleTile(tiles, box, lat, lon) {
  if (!tiles || !tiles.size) return null;
  const C = box.cells;
  const y = (lat - box.lat0) * C - 0.5;
  const x = (lon - box.lon0) * C - 0.5;
  if (y < 0 || y >= box.rows * C - 1 || x < 0 || x >= box.cols * C - 1) return null;
  const r = Math.floor(y / C), c = Math.floor(x / C);
  const t = tiles.get(r * box.cols + c);
  if (!t || !t.h) return null;
  const N = C + 1;
  const ly = y - r * C, lx = x - c * C;
  const j = Math.floor(ly), i = Math.floor(lx);
  const fy = ly - j, fx = lx - i;
  const k = j * N + i, a = t.h;
  return (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy)
       + (a[k + N] * (1 - fx) + a[k + N + 1] * fx) * fy;
}

/** Local peak height within ±halfSpanDeg around (lat, lon) so sharp mountain summits survive coarse grids. */
function samplePeak(overview, tiles, box, lat, lon, halfSpanLat, halfSpanLon) {
  let peak = -1000;
  const ov = box.overview;
  const ow = box.cols * ov;
  const oh = box.rows * ov;
  const j0 = Math.max(0, Math.floor((lat - halfSpanLat - box.lat0) * ov));
  const j1 = Math.min(oh - 1, Math.floor((lat + halfSpanLat - box.lat0) * ov));
  const i0 = Math.max(0, Math.floor((lon - halfSpanLon - box.lon0) * ov));
  const i1 = Math.min(ow - 1, Math.floor((lon + halfSpanLon - box.lon0) * ov));
  for (let J = j0; J <= j1; J++) {
    const row = J * ow;
    for (let I = i0; I <= i1; I++) {
      const h = overview[row + I];
      if (h > peak) peak = h;
    }
  }
  if (tiles && tiles.size) {
    const C = box.cells;
    const N = C + 1;
    const r0 = Math.max(0, Math.floor(lat - halfSpanLat - box.lat0));
    const r1 = Math.min(box.rows - 1, Math.floor(lat + halfSpanLat - box.lat0));
    const c0 = Math.max(0, Math.floor(lon - halfSpanLon - box.lon0));
    const c1 = Math.min(box.cols - 1, Math.floor(lon + halfSpanLon - box.lon0));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const t = tiles.get(r * box.cols + c);
        if (!t || !t.h) continue;
        const a = t.h;
        const tj0 = Math.max(0, Math.floor((lat - halfSpanLat - (box.lat0 + r)) * C));
        const tj1 = Math.min(C, Math.ceil((lat + halfSpanLat - (box.lat0 + r)) * C));
        const ti0 = Math.max(0, Math.floor((lon - halfSpanLon - (box.lon0 + c)) * C));
        const ti1 = Math.min(C, Math.ceil((lon + halfSpanLon - (box.lon0 + c)) * C));
        const stride = Math.max(1, Math.floor(Math.max(tj1 - tj0, ti1 - ti0) / 5));
        for (let j = tj0; j <= tj1; j += stride) {
          const row = j * N;
          for (let i = ti0; i <= ti1; i += stride) {
            const h = a[row + i];
            if (h > peak) peak = h;
          }
        }
      }
    }
  }
  return peak;
}

/**
 * Pure CPU builder for Mediterranean far-coast mesh data (no WebGL/THREE required).
 * Returns null for non-Mediterranean areas.
 *
 * Vertices store:
 * - `positions`: scene coordinates `(-e, rawH - curvatureDrop(dOrigin), n)`
 * - `elevations`: true elevation `rawH` (m above sea level) for camera-relative curvature & shading
 * - `normals`: smooth world-space surface normals
 * - `indices`: Uint16Array or Uint32Array triangle indices
 */
export function buildHorizonGeometryData(area, {
  lite = false,
  maxRangeM = HORIZON_OUTER_M,
  eyeM = 35,
  rebaseMarginM = 19000
} = {}) {
  if (!area || area.id !== 'med') return null;
  const basin = area.basin;
  const overview = basin?.overview;
  const box = basin?.manifest?.box;
  const origin = area.projection ?? area.chart?.origin;
  const oLat = origin?.lat0 ?? origin?.lat;
  const oLon = origin?.lon0 ?? origin?.lon;
  if (!overview || !box || !Number.isFinite(oLat) || !Number.isFinite(oLon)) return null;

  const budget = lite ? HORIZON_BUDGET.lite : HORIZON_BUDGET.full;
  const m = metresPerDegree(oLat);
  const kLat = 1 / m.lat;
  const kLon = 1 / m.lon;
  const tiles = basin.tiles;
  const innerSkip = HORIZON_INNER_START - 1500;

  function buildAttempt(scale) {
    const es = gradedAxis(maxRangeM, scale);
    const ns = gradedAxis(maxRangeM, scale);
    const nx = es.length;
    const nz = ns.length;
    const total = nx * nz;

    const rawH = new Float32Array(total);
    const distArr = new Float32Array(total);
    const boxArr = new Float32Array(total);
    const visibleMask = new Uint8Array(total);

    for (let j = 0; j < nz; j++) {
      const n = ns[j];
      const lat = oLat + n * kLat;
      const dn = j === 0 ? ns[1] - ns[0] : j === nz - 1 ? ns[nz - 1] - ns[nz - 2] : 0.5 * (ns[j + 1] - ns[j - 1]);
      const halfLat = dn * 0.48 * kLat;
      const absN = Math.abs(n);
      const row = j * nx;

      for (let i = 0; i < nx; i++) {
        const e = es[i];
        const absE = Math.abs(e);
        const boxD = absE > absN ? absE : absN;
        const d = Math.hypot(e, n);
        const idx = row + i;
        distArr[idx] = d;
        boxArr[idx] = boxD;

        if (boxD < innerSkip - 4000 || d > maxRangeM + 8000) {
          rawH[idx] = -40;
          continue;
        }

        const lon = oLon + e * kLon;
        const tH = sampleTile(tiles, box, lat, lon);
        let h = tH !== null ? tH : sampleOverview(overview, box, lat, lon);

        // Past the terrain box (40 km), keep the coastal islands and peaks that fall between coarse vertices:
        // inside it the near terrain still draws, and a lifted coarse slope would poke through it.
        if (boxD > 40000) {
          const de = i === 0 ? es[1] - es[0] : i === nx - 1 ? es[nx - 1] - es[nx - 2] : 0.5 * (es[i + 1] - es[i - 1]);
          const peak = samplePeak(overview, tiles, box, lat, lon, halfLat, de * 0.48 * kLon);
          if (peak > h && peak > 20) {
            const w = smoothstep(40000, 46000, boxD) * smoothstep(20, 120, peak);
            h = h + (peak - h) * w;
          }
        }

        rawH[idx] = h < -40 ? -40 : h;
        if (h > 0.5 && h > horizonClearanceHeight(d, eyeM, rebaseMarginM)) {
          visibleMask[idx] = 1;
        }
      }
    }

    // Collect quads that lie outside the inner near-terrain box, inside maxRangeM, and have visible land.
    const quadIndices = [];
    for (let j = 0; j < nz - 1; j++) {
      const row = j * nx;
      for (let i = 0; i < nx - 1; i++) {
        const a = row + i, b = a + 1, c = a + nx, d = c + 1;
        const maxBox = Math.max(boxArr[a], boxArr[b], boxArr[c], boxArr[d]);
        if (maxBox <= HORIZON_INNER_START) continue;
        const minDist = Math.min(distArr[a], distArr[b], distArr[c], distArr[d]);
        if (minDist > maxRangeM) continue;
        if (!(visibleMask[a] | visibleMask[b] | visibleMask[c] | visibleMask[d])) continue;
        // Scene mirrors east to -x, so (a, b, c) is CCW from above (matching sim-world.js).
        quadIndices.push(a, b, c, b, d, c);
      }
    }

    const triCount = quadIndices.length / 3;
    return { es, ns, nx, nz, rawH, distArr, quadIndices, triCount };
  }

  let scale = lite ? 1.8 : 1.0;
  let attempt = buildAttempt(scale);
  if (attempt.triCount > budget.maxTriangles) {
    scale *= Math.sqrt(attempt.triCount / (budget.maxTriangles * 0.84));
    attempt = buildAttempt(scale);
  }
  if (attempt.triCount > budget.maxTriangles) {
    scale *= Math.sqrt(attempt.triCount / (budget.maxTriangles * 0.78));
    attempt = buildAttempt(scale);
  }

  const { es, ns, nx, nz, rawH, distArr, quadIndices, triCount } = attempt;
  if (triCount === 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      elevations: new Float32Array(0),
      indices: new Uint16Array(0),
      vertexCount: 0,
      triangleCount: 0,
      calls: 0,
      maxRangeM,
      lite: !!lite
    };
  }

  // Compact only vertices referenced by emitted triangles.
  const remap = new Int32Array(nx * nz).fill(-1);
  let vCount = 0;
  for (let k = 0; k < quadIndices.length; k++) {
    const old = quadIndices[k];
    if (remap[old] < 0) remap[old] = vCount++;
  }

  const positions = new Float32Array(vCount * 3);
  const normals = new Float32Array(vCount * 3);
  const elevations = new Float32Array(vCount);
  const indices = vCount > 65535 ? new Uint32Array(quadIndices.length) : new Uint16Array(quadIndices.length);
  for (let k = 0; k < quadIndices.length; k++) indices[k] = remap[quadIndices[k]];

  for (let j = 0; j < nz; j++) {
    const row = j * nx;
    const j0 = j > 0 ? j - 1 : 0;
    const j1 = j < nz - 1 ? j + 1 : nz - 1;
    const dz = Math.max(1, ns[j1] - ns[j0]);
    for (let i = 0; i < nx; i++) {
      const old = row + i;
      const nv = remap[old];
      if (nv < 0) continue;
      const e = es[i], n = ns[j];
      const h = rawH[old];
      const drop = curvatureDrop(distArr[old]);

      positions[nv * 3] = -e;
      positions[nv * 3 + 1] = h - drop;
      positions[nv * 3 + 2] = n;
      elevations[nv] = h;

      // Finite-difference surface normal in scene space (x = -e, y = up, z = n).
      const i0 = i > 0 ? i - 1 : 0;
      const i1 = i < nx - 1 ? i + 1 : nx - 1;
      const de = Math.max(1, es[i1] - es[i0]);
      const dhde = (rawH[row + i1] - rawH[row + i0]) / de;
      const dhdn = (rawH[j1 * nx + i] - rawH[j0 * nx + i]) / dz;
      // dx = -de => dh/dx = -dh/de, so normal = normalize(-dh/dx, 1, -dh/dz) = normalize(dh/de, 1, -dh/dn).
      const len = Math.hypot(dhde, 1, -dhdn) || 1;
      normals[nv * 3] = dhde / len;
      normals[nv * 3 + 1] = 1 / len;
      normals[nv * 3 + 2] = -dhdn / len;
    }
  }

  return {
    positions,
    normals,
    elevations,
    indices,
    vertexCount: vCount,
    triangleCount: triCount,
    calls: 1,
    maxRangeM,
    lite: !!lite
  };
}

/* ── Shaders ───────────────────────────────────────────────────────────── */

const HORIZON_VERT = /* glsl */`
  attribute float aElev;

  uniform vec3 uEye;
  uniform float uCurvature;
  uniform vec2 uCurvRamp;

  varying vec2 vLocalXZ;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vElev;
  varying float vDist;

  void main() {
    vec4 baseWorld = modelMatrix * vec4(position.x, 0.0, position.z, 1.0);
    float dCam = length(baseWorld.xz - uEye.xz);
    float curvW = smoothstep(uCurvRamp.x, uCurvRamp.y, dCam);
    float y = aElev - curvW * (dCam * dCam) * uCurvature;
    vec4 worldPos = vec4(baseWorld.x, y, baseWorld.z, 1.0);

    vLocalXZ = position.xz;
    vWorld = worldPos.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vElev = aElev;
    vDist = length(worldPos.xyz - uEye);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const HORIZON_FRAG = /* glsl */`
  precision highp float;

  uniform vec3 uEye;
  uniform vec2 uEdgeFade;
  uniform vec2 uOuterFade;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform vec3 uDry;
  uniform vec3 uRock;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec4 uGlow;           // dusk's glow towards the sun: its colour, and how much of it
  uniform vec3 uHemiSky;
  uniform vec3 uHemiGround;
  uniform float uHemiIntensity;
  uniform vec3 uFogColor;
  uniform vec3 uHorizonColor;
  uniform float uDayMix;
  uniform float uVisRange;
  uniform float uVisFactor;
  uniform float uFogFar;

  varying vec2 vLocalXZ;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vElev;
  varying float vDist;

  float hHash(vec2 p) {
    uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673u, 3812015801u);
    uint n = (q.x ^ q.y) * 1597334673u;
    return float(n) * (1.0 / 4294967295.0);
  }

  float hNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hHash(i), hHash(i + vec2(1.0, 0.0)), u.x),
      mix(hHash(i + vec2(0.0, 1.0)), hHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    if (vElev < -0.02) discard;

    // Cross-fade in over 35–37 km behind the near terrain (which fades out over 36.5–40 km), so no gap or speckle ever shows on small islands at the box edge.
    float boxDist = max(abs(vLocalXZ.x), abs(vLocalXZ.y));
    if (boxDist <= uEdgeFade.x) discard;
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (boxDist < uEdgeFade.y) {
      float edgeShow = smoothstep(uEdgeFade.x, uEdgeFade.y, boxDist);
      if (ign >= edgeShow) discard;
    }

    // Dissolve cleanly at outer range or as fog/rain closes in.
    float outerKeep = 1.0 - smoothstep(uOuterFade.x, uOuterFade.y, vDist);
    float visKeep = smoothstep(0.02, 0.30, uVisFactor);
    float keep = outerKeep * visKeep;
    if (keep < 0.999 && ign >= keep) discard;

    vec3 N = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    float steep = length(N.xz);
    float h = clamp(vElev / 520.0, 0.0, 1.0);

    float macro1 = hNoise(vWorld.xz / 1600.0);
    float macro2 = hNoise(vWorld.xz / 3400.0 + vec2(37.2, 19.8));
    float macro = macro1 * 0.60 + macro2 * 0.40;

    // Mediterranean garrigue/maquis -> ochre -> pale limestone mountain ridges.
    vec3 veg = mix(uLow, uHigh, smoothstep(0.05, 0.78, h + (macro - 0.5) * 0.36));
    float bare = clamp(0.38 + 0.62 * smoothstep(0.40, 0.78, macro1) * 0.42, 0.0, 0.92);
    veg = mix(veg, uDry, bare * 0.80);
    float rock = clamp(0.07 + smoothstep(0.06, 0.24, steep + (macro2 - 0.5) * 0.08) * 0.78 + smoothstep(0.55, 0.95, h) * 0.38, 0.0, 0.95);
    vec3 albedoSrgb = mix(veg, uRock, rock);
    // High alpine limestone / volcanic upper slopes (> 1100 m) lighten modestly in daylight.
    float alpine = smoothstep(1050.0, 2400.0, vElev);
    albedoSrgb = mix(albedoSrgb, uRock * 1.08, alpine * 0.42);
    albedoSrgb *= 0.84 + 0.32 * macro;

    vec3 albedo = pow(clamp(albedoSrgb, vec3(0.0), vec3(1.0)), vec3(2.2));

    // Diffuse illumination matching colreg3d's DirectionalLight + HemisphereLight (Lambert / PI).
    float ndotl = max(dot(N, L), 0.0);
    vec3 direct = uSunColor * (uSunIntensity * 0.31830989) * ndotl;
    vec3 indirect = mix(uHemiGround, uHemiSky, 0.5 * N.y + 0.5) * (uHemiIntensity * 0.31830989);
    vec3 lit = albedo * (direct + indirect);

    // Aerial perspective haze matching the sky behind the coast across day, dusk and night.
    vec3 viewDir = normalize(vWorld - uEye);
    float sunSide = length(viewDir.xz) > 1e-3 && length(L.xz) > 1e-3
      ? pow(max(dot(normalize(viewDir.xz), normalize(L.xz)), 0.0), 2.0) : 0.0;

    vec3 dayHazeCol = mix(uFogColor, uHorizonColor, 0.38);
    // Warm on the sun's side at dusk, a little less than the glowing sky behind so that ridges read clearly.
    dayHazeCol = mix(dayHazeCol, uGlow.rgb, uGlow.a * (0.05 + 0.65 * sunSide));
    // Night: dark silhouette against the slightly lighter night horizon sky, never white.
    vec3 nightHazeCol = uFogColor * 0.72;
    vec3 hazeCol = mix(nightHazeCol, dayHazeCol, smoothstep(0.05, 0.35, uDayMix));

    float aerial = 1.0 - exp(-vDist / max(1000.0, uVisRange));
    // At night, keep far peaks as darker silhouettes rather than washing out into horizon haze.
    float maxAtmos = mix(0.68, 0.94, smoothstep(0.05, 0.40, uDayMix));
    float atmos = mix(1.0, min(aerial, maxAtmos), uVisFactor);
    vec3 col = mix(lit, hazeCol, atmos);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Three.js far-coast controller for the Mediterranean.
 * Builds geometry only when `rebuild(area)` is called (on frame rebase or `chart.rev`);
 * `update(...)` updates uniforms with zero allocations.
 */
export function createHorizon3d(THREE, root, { lite = false } = {}) {
  const medStyle = terrainStyle('med');
  const uniforms = {
    uEye: { value: new THREE.Vector3() },
    uCurvature: { value: INV_TWO_EFF_R },
    uCurvRamp: { value: new THREE.Vector2(HORIZON_CURVATURE_RAMP[0], HORIZON_CURVATURE_RAMP[1]) },
    uEdgeFade: { value: new THREE.Vector2(HORIZON_INNER_START, HORIZON_INNER_START + 2000) },
    uOuterFade: { value: new THREE.Vector2(HORIZON_OUTER_M - 15000, HORIZON_OUTER_M) },
    uLow: { value: new THREE.Vector3(medStyle.low[0], medStyle.low[1], medStyle.low[2]) },
    uHigh: { value: new THREE.Vector3(medStyle.high[0], medStyle.high[1], medStyle.high[2]) },
    uDry: { value: new THREE.Vector3(medStyle.dry[0], medStyle.dry[1], medStyle.dry[2]) },
    uRock: { value: new THREE.Vector3(medStyle.rock[0], medStyle.rock[1], medStyle.rock[2]) },
    uSunDir: { value: new THREE.Vector3(-0.45, 0.42, -0.78).normalize() },
    uSunColor: { value: new THREE.Color(0xfff3dd) },
    uSunIntensity: { value: 1.55 },
    uGlow: { value: new THREE.Vector4(0, 0, 0, 0) },
    uHemiSky: { value: new THREE.Color(0x9fc4e8) },
    uHemiGround: { value: new THREE.Color(0x0a1622) },
    uHemiIntensity: { value: 0.55 },
    uFogColor: { value: new THREE.Color(0xb4cadb) },
    uHorizonColor: { value: new THREE.Color(0x9ec4df) },
    uDayMix: { value: 1 },
    uVisRange: { value: 130000 },
    uVisFactor: { value: 1 },
    uFogFar: { value: 14000 }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: HORIZON_VERT,
    fragmentShader: HORIZON_FRAG,
    fog: false,
    depthWrite: true,
    depthTest: true,
    polygonOffset: true,
    // Behind the near terrain (1, 2) where both draw; little enough that far ridges stay in front of the stars.
    polygonOffsetFactor: 1.2,
    polygonOffsetUnits: 2.5
  });

  let mesh = null;
  let geo = null;
  let triangleCount = 0;
  let active = false;

  function clear() {
    if (mesh) {
      mesh.removeFromParent();
      mesh = null;
    }
    if (geo) {
      geo.dispose();
      geo = null;
    }
    triangleCount = 0;
    active = false;
  }

  function rebuild(area, centreX = 0, centreZ = 0) {
    clear();
    const data = buildHorizonGeometryData(area, { lite });
    if (!data || data.triangleCount === 0) return;

    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
    geo.setAttribute('aElev', new THREE.BufferAttribute(data.elevations, 1));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.computeBoundingSphere();

    mesh = new THREE.Mesh(geo, material);
    mesh.name = 'med-horizon';
    mesh.position.set(centreX, 0, centreZ);
    mesh.frustumCulled = false;
    root.add(mesh);

    triangleCount = data.triangleCount;
    active = true;
  }

  function setPosition(centreX, centreZ) {
    if (mesh) mesh.position.set(centreX, 0, centreZ);
  }

  function update(eye, dayMix, fogFar, weatherHaze, regionalDayHaze, fogColor, horizonColor, sunDir, sunColor, dusk = 0, ember = 1) {
    if (!active || !mesh) return;
    const visFactor = horizonVisibilityFactor(fogFar, weatherHaze);
    mesh.visible = visFactor > 0.005;
    if (!mesh.visible) return;

    uniforms.uEye.value.copy(eye);
    uniforms.uDayMix.value = dayMix;
    uniforms.uFogFar.value = fogFar;
    uniforms.uVisFactor.value = visFactor;
    uniforms.uVisRange.value = horizonVisRange(regionalDayHaze);
    uniforms.uSunIntensity.value = 0.22 + (1.55 - 0.22) * dayMix;
    uniforms.uHemiIntensity.value = 0.17 + (0.55 - 0.17) * dayMix;
    if (fogColor) uniforms.uFogColor.value.copy(fogColor);
    if (horizonColor) uniforms.uHorizonColor.value.copy(horizonColor);
    if (sunDir) uniforms.uSunDir.value.copy(sunDir);
    if (sunColor) uniforms.uSunColor.value.copy(sunColor);
    uniforms.uGlow.value.set(DUSK_GLOW[0] * ember, DUSK_GLOW[1] * ember, DUSK_GLOW[2] * ember, dusk);
  }

  function dispose() {
    clear();
    material.dispose();
  }

  return {
    rebuild,
    setPosition,
    update,
    clear,
    dispose,
    get mesh() { return mesh; },
    get visible() { return !!(mesh && mesh.visible); },
    get triangles() { return mesh && mesh.visible ? triangleCount : 0; },
    get builtTriangles() { return triangleCount; },
    get calls() { return mesh && mesh.visible ? 1 : 0; },
    get lite() { return !!lite; }
  };
}
