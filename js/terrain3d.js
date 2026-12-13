/* ==========================================================================
   Bridge 3D — Textured coastal terrain material
   --------------------------------------------------------------------------
   Ported from MrHakan/orienteering (same author, GPL-3.0 here), adapted for
   30–40 km coastal maps seen from a ship's bridge at 100 m to 15 km:
   - Patches colreg3d's terrain MeshStandardMaterial with onBeforeCompile so
     Three.js lights, fog, ACES tone mapping and day/night handle the scene.
   - Uses an exact WebGL2 integer hash (no fp32 sin banding at 30+ km).
   - Caps mip footprint only within ~300 m to avoid grazing-angle shimmer.
   - Adds a 1–3 km macro variation layer so distant hills read naturally.
   - Adds a wet, darkened shoreline band below ~2 m using the mud atlas slot.
   - Falls back to a procedural surface until atlases load, on error, or in
     Lite FX (which skips downloading the atlases altogether).

   Scene frame: x = −east, y = up, z = north.
   ========================================================================== */

// Hand-picked coastal palettes (sRGB 0..1); mix = [soil coverage, base rock, slope->rock, tint strength].
const TERRAIN_TEXTURES = Object.freeze({
  // Mediterranean Bosphorus: pine/maquis slopes, dry summer grass, Anatolian limestone.
  istanbul: Object.freeze({
    id: 'istanbul',
    low: [0.23, 0.32, 0.15],
    high: [0.38, 0.41, 0.22],
    dry: [0.54, 0.44, 0.29],
    rock: [0.56, 0.54, 0.48],
    mix: [0.18, 0.04, 0.92, 0.58],
    offset: [613.0, 1429.0],
    scale: 1.0
  }),
  // Dardanelles / Gallipoli: sun-baked dry grass, golden maquis scrub, pale limestone cliffs.
  canakkale: Object.freeze({
    id: 'canakkale',
    low: [0.33, 0.35, 0.19],
    high: [0.47, 0.44, 0.26],
    dry: [0.59, 0.48, 0.32],
    rock: [0.60, 0.57, 0.50],
    mix: [0.32, 0.08, 0.96, 0.66],
    offset: [1847.0, 733.0],
    scale: 1.05
  }),
  // A temperate coast (areas without a style of their own): lush coastal meadow, upland scrub, grey coastal granite.
  coastal: Object.freeze({
    id: 'coastal',
    low: [0.22, 0.33, 0.15],
    high: [0.35, 0.40, 0.20],
    dry: [0.50, 0.42, 0.28],
    rock: [0.52, 0.51, 0.47],
    mix: [0.14, 0.03, 0.90, 0.54],
    offset: [2311.0, 977.0],
    scale: 0.96
  }),
  // Dover Strait: downland green turf on top, grey-green chalk scrub on gentle slopes, bright white chalk cliffs.
  dover: Object.freeze({
    id: 'dover',
    low: [0.24, 0.34, 0.17],
    high: [0.32, 0.40, 0.21],
    dry: [0.46, 0.48, 0.37],
    rock: [0.90, 0.91, 0.87],
    mix: [0.12, 0.01, 0.98, 0.66],
    offset: [3119.0, 1621.0],
    scale: 1.0
  }),
  // Strait of Gibraltar: karst pale limestone on the Rock and Jebel Musa, dark Mediterranean maquis, dry ochre.
  gibraltar: Object.freeze({
    id: 'gibraltar',
    low: [0.16, 0.23, 0.12],
    high: [0.28, 0.33, 0.19],
    dry: [0.58, 0.46, 0.28],
    rock: [0.75, 0.72, 0.65],
    mix: [0.26, 0.10, 0.98, 0.70],
    offset: [4271.0, 2153.0],
    scale: 1.08
  }),
  // Singapore Strait: deep tropical rainforest greens, red laterite earth, sparse exposed rock.
  singapore: Object.freeze({
    id: 'singapore',
    low: [0.12, 0.23, 0.10],
    high: [0.18, 0.31, 0.13],
    dry: [0.56, 0.36, 0.24],
    rock: [0.42, 0.39, 0.35],
    mix: [0.20, 0.01, 0.42, 0.70],
    offset: [5381.0, 2749.0],
    scale: 0.92
  }),
  // Zhoushan archipelago: subtropical coastal hills, loess/clay soil, weathered grey volcanic rock.
  zhoushan: Object.freeze({
    id: 'zhoushan',
    low: [0.15, 0.24, 0.13],
    high: [0.23, 0.32, 0.16],
    dry: [0.46, 0.42, 0.30],
    rock: [0.49, 0.48, 0.45],
    mix: [0.20, 0.05, 0.85, 0.64],
    offset: [6491.0, 3217.0],
    scale: 1.0
  }),
  // Mediterranean basin: dry olive-grey garrigue and maquis, pale limestone rock, sun-baked ochre soil.
  med: Object.freeze({
    id: 'med',
    low: [0.24, 0.29, 0.15],
    high: [0.42, 0.39, 0.23],
    dry: [0.63, 0.47, 0.27],
    rock: [0.71, 0.66, 0.56],
    mix: [0.38, 0.07, 0.76, 0.68],
    offset: [7603.0, 3821.0],
    scale: 1.04,
    heightScale: 520,
    vertexWeight: 0.22
  })
});

// Per-area daytime sea and haze overrides (null elsewhere: default colreg3d palette stays untouched).
const AREA_ATMOSPHERE = Object.freeze({
  // East China Sea / Yangtze plume: turbid yellow-grey shelf water and warm-grey coastal haze.
  zhoushan: Object.freeze({
    deep: 0x3a4c45,
    shallow: 0x6b6a4e,
    fog: 0xc7c8bf,
    horizon: 0xc7c8bf,
    zenith: 0x7693a3,
    dayHaze: 0.22
  }),
  // Mediterranean Sea: clear deep sapphire-blue open water, lighter turquoise over shallows, light warm summer haze.
  med: Object.freeze({
    deep: 0x06275a,
    shallow: 0x26b4b8,
    fog: 0xb4cadb,
    horizon: 0x9ec4df,
    zenith: 0x1e6cbe,
    dayHaze: 0.07
  })
});

const FALLBACK_STYLES = Object.freeze([
  TERRAIN_TEXTURES.istanbul,
  TERRAIN_TEXTURES.canakkale,
  TERRAIN_TEXTURES.coastal
]);

const ALBEDO_URL = new URL('../assets/environment/surface-albedo-roughness.webp', import.meta.url).href;
const NORMAL_URL = new URL('../assets/environment/surface-normal-ao.webp', import.meta.url).href;

/** Deterministic area style lookup. */
export function terrainStyle(areaId) {
  if (areaId && TERRAIN_TEXTURES[areaId]) return TERRAIN_TEXTURES[areaId];
  let h = 2166136261 >>> 0;
  for (const ch of String(areaId ?? '')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return FALLBACK_STYLES[h % FALLBACK_STYLES.length];
}

/** Optional per-area daytime sea/haze override, or null for the default marine palette. */
export function areaAtmosphere(areaId) {
  return (areaId && AREA_ATMOSPHERE[areaId]) || null;
}

// Four Poly Haven materials packed into two 1024² atlases (four 512² cells with 4 px gutters).
// Slots (col, row): (0,0) grass_ground, (1,0) rock_boulder_dry, (0,1) brown_mud_rocks_01, (1,1) rocky_terrain_02.
const TERRAIN_GLSL_PARS = /* glsl */`
uniform sampler2D uTerrainAlbedo;
uniform sampler2D uTerrainNormalMap;
uniform vec3 uTerrainEye;
uniform vec2 uTerrainHeightRange;
uniform vec3 uTerrainGrassLow;
uniform vec3 uTerrainGrassHigh;
uniform vec3 uTerrainDry;
uniform vec3 uTerrainRock;
uniform vec4 uTerrainMix;
uniform vec2 uTerrainOffset;
uniform float uTerrainScale;
uniform float uTerrainHD;
uniform float uTerrainVertexWeight;
uniform float uTerrainFade;

varying vec3 vTerrainWorld;
varying vec3 vTerrainWorldNormal;

// Exact WebGL2 integer lattice hash: avoids fp32 sin() banding across 30–40 km maps.
float tHash(vec2 p) {
  uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334673u;
  return float(n) * (1.0 / 4294967295.0);
}

float tVnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
    mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

vec3 tTextureTint(vec3 color, vec3 tint) {
  // Keep strong micro/meso texture contrast while steering hue toward the area palette.
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  float detail = 0.42 + 1.65 * luma;
  return mix(color, tint * detail, uTerrainMix.w);
}

vec3 tMaterialDX, tMaterialDY;

vec4 tSampleMaterial(sampler2D atlas, vec2 uv, vec2 slot, vec2 dx, vec2 dy, float nearCap) {
  // Derivatives are taken before fract() so tile seams never jump to the coarsest mip.
  dx *= 0.4921875;
  dy *= 0.4921875;
  // Mip cap keeps close shores sharp within ~300 m; beyond that hardware mips prevent
  // grazing-angle shimmer, with an outer cap (0.06) on the footprint.
  float footprint = max(length(dx), length(dy));
  float maxFoot = mix(0.06, 0.025, nearCap);
  float cap = min(1.0, maxFoot / max(0.000001, footprint));
  dx *= cap;
  dy *= cap;
  vec2 f = fract(uv);
  vec2 mapped = slot * 0.5 + 0.00390625 + f * 0.4921875;
  vec4 c = textureGrad(atlas, mapped, dx, dy);
  // The 4-texel gutter holds the filter to about mip 2. Past that, near a tile edge the filter reaches
  // the neighbour slot, so there the sample fades into its own slot's average instead: the 2×2 mip 9
  // has one texel per slot. Reach is in mip-0 texels, conservative (the coarser trilinear mip, the
  // major axis); edge is the distance to the slot edge.
  float reach = 2.0 * max(length(dx), length(dy)) * 1024.0;
  float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 504.0;
  float w = clamp((reach - 4.0 - edge) / max(reach, 1.0), 0.0, 1.0);
  if (w > 0.0) c = mix(c, textureLod(atlas, slot * 0.5 + 0.25, 9.0), w);
  return c;
}

vec4 tColorXZ(vec3 p, float scale, vec2 slot, float nearCap) { return tSampleMaterial(uTerrainAlbedo, p.xz / scale, slot, tMaterialDX.xz / scale, tMaterialDY.xz / scale, nearCap); }
vec4 tColorXY(vec3 p, float scale, vec2 slot, float nearCap) { return tSampleMaterial(uTerrainAlbedo, p.xy / scale, slot, tMaterialDX.xy / scale, tMaterialDY.xy / scale, nearCap); }
vec4 tColorZY(vec3 p, float scale, vec2 slot, float nearCap) { return tSampleMaterial(uTerrainAlbedo, p.zy / scale, slot, tMaterialDX.zy / scale, tMaterialDY.zy / scale, nearCap); }
vec4 tNormalXZ(vec3 p, float scale, vec2 slot, float nearCap) { return tSampleMaterial(uTerrainNormalMap, p.xz / scale, slot, tMaterialDX.xz / scale, tMaterialDY.xz / scale, nearCap); }
vec4 tNormalXY(vec3 p, float scale, vec2 slot, float nearCap) { return tSampleMaterial(uTerrainNormalMap, p.xy / scale, slot, tMaterialDX.xy / scale, tMaterialDY.xy / scale, nearCap); }
vec4 tNormalZY(vec3 p, float scale, vec2 slot, float nearCap) { return tSampleMaterial(uTerrainNormalMap, p.zy / scale, slot, tMaterialDX.zy / scale, tMaterialDY.zy / scale, nearCap); }

// Rotated 2D sample for the secondary broad tile so large hills show no grid repetition.
vec4 tColorXZRot(vec3 p, float scale, vec2 slot, float nearCap) {
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  vec2 uv = (rot * p.xz) / scale;
  vec2 dx = (rot * tMaterialDX.xz) / scale;
  vec2 dy = (rot * tMaterialDY.xz) / scale;
  return tSampleMaterial(uTerrainAlbedo, uv, slot, dx, dy, nearCap);
}

struct SurfaceMaterial {
  vec3 color;
  vec3 normal;
  float roughness;
  float ao;
};

SurfaceMaterial surfaceMaterial(vec3 worldPos, vec3 n, float dist, float h, vec3 vertexLinear) {
  // Fixed world-space coordinates: moving or zooming never slides textures.
  vec3 p = worldPos / uTerrainScale + vec3(uTerrainOffset.x, 0.0, uTerrainOffset.y);
  vec3 detailPos = p + vec3(tVnoise(p.xz / 42.0), tVnoise(p.xy / 47.0), tVnoise(p.zy / 44.0)) * 9.0;
  // Compute derivatives once in uniform control flow before any branches.
  tMaterialDX = dFdx(detailPos);
  tMaterialDY = dFdy(detailPos);

  float nearCap = 1.0 - smoothstep(140.0, 320.0, dist);
  // Coastal 175–220 m heightfield grids have gentler vertex slopes (5–20 deg => sin = 0.09..0.34),
  // so use sin(angle) = length(n.xz) rather than 1 - n.y to place rock naturally on coastal bluffs.
  float steep = length(n.xz);
  float patchNoise = tVnoise(p.xz / 48.0);
  float broad = tVnoise(p.xz / 190.0);
  // 1–3 km macro layer so distant hillsides vary in vegetation, dry earth and exposed rock.
  float macro1 = tVnoise(p.xz / 1250.0);
  float macro2 = tVnoise(p.xz / 2600.0 + vec2(37.2, 19.8));
  float macro = macro1 * 0.60 + macro2 * 0.40;

  // Bright rock palettes (e.g. Dover chalk, rock.r > 0.78) trigger a steep coastal cliff
  // branch with faint horizontal flint strata, leaving flat downland tops in turf.
  float isChalk = step(0.78, uTerrainRock.r);
  float bare = clamp(
    uTerrainMix.x
      + (1.0 - uTerrainMix.x) * (
          smoothstep(0.46, 0.78, patchNoise) * (0.24 + 0.34 * smoothstep(0.25, 0.75, h))
          + smoothstep(0.40, 0.78, macro1) * 0.42
        )
      + isChalk * smoothstep(0.045, 0.10, steep) * 0.42,
    0.0, 0.92
  );
  float chalkMask = isChalk
    * smoothstep(0.066, 0.132, steep + (patchNoise - 0.5) * 0.025 + (macro2 - 0.5) * 0.015)
    * smoothstep(1.8, 6.5, worldPos.y);
  float rock = mix(
    clamp(
      uTerrainMix.y
        + smoothstep(0.08, 0.26, steep + (patchNoise - 0.5) * 0.07 + (macro2 - 0.5) * 0.08) * uTerrainMix.z
        + smoothstep(0.58, 0.94, h + (macro2 - 0.5) * 0.22) * 0.34,
      0.0, 0.94
    ),
    chalkMask,
    isChalk
  );
  float flintBand = 1.0;
  if (chalkMask > 0.01) {
    float wave = tVnoise(p.xz / 220.0) * 3.5;
    float s1 = sin(worldPos.y * 0.55 + wave);
    float s2 = sin(worldPos.y * 1.45 + wave * 1.7 + 1.3);
    float seam = smoothstep(0.74, 0.98, s1) * 0.09 + smoothstep(0.80, 0.99, s2) * 0.045;
    flintBand = 1.0 - seam + s1 * 0.025;
  }
  // Narrow shoreline band below ~2.2 m (mud/pebble wet edge fading into dry coastal verge).
  float shore = 1.0 - smoothstep(0.05, 2.3, worldPos.y);
  float wetLine = 1.0 - smoothstep(-0.15, 1.25, worldPos.y);

  vec3 albedoSrgb;
  vec3 outNormal = n;
  float outRoughness = 0.92;
  float outAO = 1.0;

  if (uTerrainHD > 0.5) {
    // Ship-bridge scales: 58 m rocky_terrain_02 + 230 m rotated layer read clearly from 200 m to 12 km,
    // while 11 m grass/soil adds close-range grain within ~700 m and through binoculars.
    vec4 midVeg = tColorXZ(detailPos, 58.0, vec2(1.0, 1.0), nearCap);
    vec4 farVeg = tColorXZRot(p, 230.0, vec2(1.0, 1.0), nearCap);
    vec4 broadVeg = mix(midVeg, farVeg, 0.38 + 0.32 * smoothstep(700.0, 4500.0, dist));

    float closeWeight = 1.0 - smoothstep(180.0, 950.0, dist);
    vec4 grass = broadVeg;
    if (closeWeight > 0.01) {
      vec4 closeG = tColorXZ(detailPos, 11.0, vec2(0.0, 0.0), nearCap);
      if (bare > 0.01) closeG = mix(closeG, tColorXZ(detailPos, 13.0, vec2(0.0, 1.0), nearCap), bare * 0.85);
      grass = mix(broadVeg, closeG, closeWeight * 0.42);
    }
    vec3 vegetation = grass.rgb;
    vec3 groundTint = mix(uTerrainGrassLow, uTerrainGrassHigh, smoothstep(0.05, 0.78, h + (broad - 0.5) * 0.30 + (macro - 0.5) * 0.38));
    vegetation = tTextureTint(vegetation, mix(groundTint, uTerrainDry, bare * 0.85));
    // Multi-scale tonal variation so hills break into sun-dappled scrub, grass and earth patches.
    vegetation *= (0.84 + 0.32 * broad) * (0.82 + 0.36 * macro);

    // Normal relief: strong close+mid relief so slopes catch cross-light even at 500 m–5 km.
    float closeNStr = 0.65 * (1.0 - smoothstep(220.0, 1100.0, dist));
    float broadNStr = 0.62 * (1.0 - smoothstep(2500.0, 10000.0, dist));
    vec3 groundN = n;
    float groundAO = 1.0;
    if (broadNStr > 0.005) {
      vec4 bn = tNormalXZ(detailPos, 58.0, vec2(1.0, 1.0), nearCap);
      groundN = normalize(n + vec3(bn.r * 2.0 - 1.0, 0.0, -(bn.g * 2.0 - 1.0)) * 0.78);
      groundAO = bn.a;
    }
    if (closeNStr > 0.005) {
      vec4 gn = tNormalXZ(detailPos, 11.0, vec2(0.0, 0.0), nearCap);
      if (bare > 0.01) gn = mix(gn, tNormalXZ(detailPos, 13.0, vec2(0.0, 1.0), nearCap), bare * 0.85);
      vec3 cWorld = normalize(n + vec3(gn.r * 2.0 - 1.0, 0.0, -(gn.g * 2.0 - 1.0)) * 0.70);
      groundN = normalize(mix(groundN, cWorld, closeNStr * 0.55));
      groundAO = mix(groundAO, gn.a, closeNStr * 0.5);
    }

    vec4 stone = grass;
    vec3 rockN = groundN;
    float rockAO = groundAO;
    if (rock > 0.01) {
      vec3 weights = pow(abs(n), vec3(4.0));
      weights /= weights.x + weights.y + weights.z;
      float distant = smoothstep(140.0, 1100.0, dist);
      vec4 closeStone = vec4(0.0), broadStone = vec4(0.0);
      if (distant < 0.999) {
        closeStone = tColorZY(detailPos, 14.0, vec2(1.0, 0.0), nearCap) * weights.x
                   + tColorXZ(detailPos, 14.0, vec2(1.0, 0.0), nearCap) * weights.y
                   + tColorXY(detailPos, 14.0, vec2(1.0, 0.0), nearCap) * weights.z;
      }
      if (distant > 0.001) {
        broadStone = tColorZY(detailPos, 85.0, vec2(1.0, 0.0), nearCap) * weights.x
                   + tColorXZ(detailPos, 85.0, vec2(1.0, 0.0), nearCap) * weights.y
                   + tColorXY(detailPos, 85.0, vec2(1.0, 0.0), nearCap) * weights.z;
      }
      stone = mix(closeStone, broadStone, distant);
      if (closeNStr > 0.005) {
        vec4 nx = tNormalZY(detailPos, 14.0, vec2(1.0, 0.0), nearCap);
        vec4 ny = tNormalXZ(detailPos, 14.0, vec2(1.0, 0.0), nearCap);
        vec4 nz = tNormalXY(detailPos, 14.0, vec2(1.0, 0.0), nearCap);
        vec3 dx = nx.xyz * 2.0 - 1.0, dy = ny.xyz * 2.0 - 1.0, dz = nz.xyz * 2.0 - 1.0;
        rockN = normalize(
          vec3(dx.z * sign(n.x), dx.y, dx.x) * weights.x
          + vec3(dy.x, dy.z, -dy.y) * weights.y
          + vec3(dz.x, dz.y, dz.z * sign(n.z)) * weights.z
        );
        rockAO = nx.a * weights.x + ny.a * weights.y + nz.a * weights.z;
      } else if (broadNStr > 0.005) {
        vec4 bnR = tNormalXZ(detailPos, 85.0, vec2(1.0, 0.0), nearCap);
        rockN = normalize(n + vec3(bnR.r * 2.0 - 1.0, 0.0, -(bnR.g * 2.0 - 1.0)) * 0.85);
        rockAO = bnR.a;
      }
    }

    vec3 rockCol = tTextureTint(stone.rgb, uTerrainRock) * (0.86 + 0.28 * broad) * (0.86 + 0.28 * macro2);
    if (isChalk > 0.5) {
      float stoneLuma = dot(stone.rgb, vec3(0.2126, 0.7152, 0.0722));
      rockCol = uTerrainRock * (0.94 + 0.20 * stoneLuma) * (0.95 + 0.10 * broad) * flintBand;
    }
    albedoSrgb = mix(vegetation, rockCol, rock);
    float nStr = max(closeNStr, broadNStr);
    outNormal = normalize(mix(n, normalize(mix(groundN, rockN, rock)), nStr));
    outRoughness = mix(grass.a, stone.a, rock);
    outAO = mix(mix(groundAO, rockAO, rock), 1.0, chalkMask * 0.7);

    if (shore > 0.005) {
      float shoreFar = smoothstep(220.0, 1800.0, dist);
      vec4 mud = mix(
        tColorXZ(detailPos, 9.0, vec2(0.0, 1.0), nearCap),
        tColorXZ(p, 42.0, vec2(0.0, 1.0), nearCap),
        shoreFar
      );
      vec3 shoreCol = mud.rgb * mix(0.76, 0.36, wetLine);
      albedoSrgb = mix(albedoSrgb, shoreCol, shore * 0.88);
      outRoughness = mix(outRoughness, mix(0.42, 0.18, wetLine), shore);
    }
  } else {
    // Procedural fallback (before atlases load, on error, or in Lite FX).
    vec2 ground = p.xz;
    float patchN = broad - 0.5;
    albedoSrgb = mix(uTerrainGrassLow, uTerrainGrassHigh, smoothstep(0.05, 0.72, h + patchN * 0.28 + (macro - 0.5) * 0.36));
    albedoSrgb = mix(albedoSrgb, uTerrainDry, clamp(bare * 0.82, 0.0, 0.90));
    albedoSrgb = mix(albedoSrgb, uTerrainRock * mix(1.0, flintBand * 1.04, isChalk), rock);
    float fine = 1.0 - smoothstep(180.0, 1100.0, dist);
    float tex = (tVnoise(ground / 12.0) - 0.5) * 0.30 * fine
              + (tVnoise(ground / 48.0) - 0.5) * 0.28 * (1.0 - smoothstep(600.0, 3200.0, dist))
              + (tVnoise(ground / 160.0) - 0.5) * 0.24
              + (macro - 0.5) * 0.30;
    albedoSrgb *= 1.0 + tex * (1.0 - 0.55 * chalkMask);
    if (shore > 0.005) {
      vec3 shoreCol = uTerrainDry * mix(0.72, 0.34, wetLine);
      albedoSrgb = mix(albedoSrgb, shoreCol, shore * 0.85);
      outRoughness = mix(outRoughness, mix(0.45, 0.20, wetLine), shore);
    }
  }

  // Multiply with vertex colour as a biome tint (beaches, wet sand, forest, towns)
  // around the sim-world mid-tone (0.36 sRGB) so beaches brighten, forest deepens,
  // towns warm slightly, and the scanned terrain contrast stays crisp.
  vec3 vSrgb = pow(max(vertexLinear, vec3(0.0001)), vec3(1.0 / 2.2));
  vec3 vTint = clamp(vSrgb / 0.36, vec3(0.66), vec3(1.32));
  float grain = 0.52 + 1.38 * dot(albedoSrgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 tinted = mix(albedoSrgb * mix(vec3(1.0), vTint, 0.46 * uTerrainVertexWeight), vSrgb * grain, 0.18 * uTerrainVertexWeight);
  if (chalkMask > 0.01) tinted = mix(tinted, albedoSrgb, chalkMask * 0.90);

  SurfaceMaterial m;
  m.color = pow(clamp(tinted, vec3(0.0), vec3(1.0)), vec3(2.2));
  m.normal = outNormal;
  m.roughness = clamp(outRoughness, 0.18, 1.0);
  m.ao = clamp(outAO, 0.35, 1.0);
  return m;
}
`;

function makePlaceholder(THREE, rgba) {
  const tex = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.premultiplyAlpha = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** 90th-percentile land elevation so coastal hills span the full 0..1 biome gradient. */
function measureLandScale(geometry) {
  const pos = geometry?.attributes?.position;
  if (!pos) return 180;
  const sample = [];
  const stride = Math.max(1, Math.floor(pos.count / 4000));
  for (let i = 0; i < pos.count; i += stride) {
    const y = pos.getY(i);
    if (y > 0.5) sample.push(y);
  }
  if (!sample.length) return 180;
  sample.sort((a, b) => a - b);
  const p90 = sample[Math.floor(sample.length * 0.9)];
  return Math.max(70, Math.min(260, p90));
}

/**
 * Shared terrain material controller. Loads the two Poly Haven atlases once
 * (unless `lite` is true), patches each area's terrain MeshStandardMaterial
 * via onBeforeCompile, updates camera position per frame without allocations,
 * and disposes every texture on teardown.
 *
 * @param {*} THREE
 * @param {{ renderer: *, lite?: boolean }} opts
 */
export function createTerrainMaterial(THREE, { renderer, lite = false } = {}) {
  let disposed = false;
  let loaded = false;
  let albedoAtlas = null;
  let normalAtlas = null;

  const placeholderAlbedo = makePlaceholder(THREE, [108, 118, 86, 235]);
  const placeholderNormal = makePlaceholder(THREE, [128, 128, 255, 255]);

  const uniforms = {
    uTerrainAlbedo: { value: placeholderAlbedo },
    uTerrainNormalMap: { value: placeholderNormal },
    uTerrainEye: { value: new THREE.Vector3() },
    uTerrainHeightRange: { value: new THREE.Vector2(0, 180) },
    uTerrainGrassLow: { value: new THREE.Vector3(0.30, 0.40, 0.20) },
    uTerrainGrassHigh: { value: new THREE.Vector3(0.47, 0.49, 0.28) },
    uTerrainDry: { value: new THREE.Vector3(0.64, 0.53, 0.36) },
    uTerrainRock: { value: new THREE.Vector3(0.68, 0.65, 0.58) },
    uTerrainMix: { value: new THREE.Vector4(0.18, 0.05, 0.95, 0.56) },
    uTerrainOffset: { value: new THREE.Vector2(613.0, 1429.0) },
    uTerrainScale: { value: 1.0 },
    uTerrainHD: { value: 0.0 },
    uTerrainVertexWeight: { value: 1.0 }
  };

  function configureAtlas(tex) {
    tex.colorSpace = THREE.NoColorSpace;
    tex.flipY = false;
    tex.premultiplyAlpha = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const maxAniso = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;
    tex.anisotropy = Math.min(8, maxAniso);
    tex.needsUpdate = true;
    return tex;
  }

  let ready;
  if (lite) {
    ready = Promise.resolve(false);
  } else {
    const loader = new THREE.TextureLoader();
    const loadOne = (url) => new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });
    ready = Promise.all([loadOne(ALBEDO_URL), loadOne(NORMAL_URL)]).then(
      ([albedo, normal]) => {
        if (disposed) {
          albedo.dispose();
          normal.dispose();
          return false;
        }
        albedoAtlas = configureAtlas(albedo);
        normalAtlas = configureAtlas(normal);
        uniforms.uTerrainAlbedo.value = albedoAtlas;
        uniforms.uTerrainNormalMap.value = normalAtlas;
        uniforms.uTerrainHD.value = 1.0;
        loaded = true;
        return true;
      },
      () => false
    );
  }

  function applyStyle(style) {
    uniforms.uTerrainGrassLow.value.set(style.low[0], style.low[1], style.low[2]);
    uniforms.uTerrainGrassHigh.value.set(style.high[0], style.high[1], style.high[2]);
    uniforms.uTerrainDry.value.set(style.dry[0], style.dry[1], style.dry[2]);
    uniforms.uTerrainRock.value.set(style.rock[0], style.rock[1], style.rock[2]);
    uniforms.uTerrainMix.value.set(style.mix[0], style.mix[1], style.mix[2], style.mix[3]);
    uniforms.uTerrainOffset.value.set(style.offset[0], style.offset[1]);
    uniforms.uTerrainScale.value = style.scale;
    uniforms.uTerrainVertexWeight.value = style.vertexWeight ?? 1.0;
  }

  function apply(mesh, area) {
    if (!mesh || !mesh.material) return;
    const style = terrainStyle(area?.id);
    applyStyle(style);
    uniforms.uTerrainHeightRange.value.set(0, style.heightScale ?? measureLandScale(mesh.geometry));

    const mat = mesh.material;
    const fadeUniform = mat.userData.terrainFadeUniform ?? (mat.userData.terrainFadeUniform = { value: 1.0 });
    fadeUniform.value = 1.0;
    // Slight depth bias stops flat near-zero coastal triangles z-fighting the water plane at grazing angles.
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1.0;
    mat.polygonOffsetUnits = 2.0;
    if (!mat.userData.terrainPatched) {
      mat.userData.terrainPatched = true;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.uniforms.uTerrainFade = fadeUniform;
        shader.vertexShader = shader.vertexShader
          .replace(
            'void main() {',
            'varying vec3 vTerrainWorld;\nvarying vec3 vTerrainWorldNormal;\nvoid main() {'
          )
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n\tvTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n\tvTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);'
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', `${TERRAIN_GLSL_PARS}\nvoid main() {`)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
\tvec3 tWorldN = normalize(vTerrainWorldNormal);
\tfloat tDist = length(vTerrainWorld - uTerrainEye);
\t// Beyond the near wave grid the sea is flat at y = 0; discard submerged shore triangles so depth-buffer precision never leaks mud through the sea.
\tif (tDist > 1100.0 && vTerrainWorld.y < -0.02) discard;
\t// Complementary screen-door cross-fade during a moving-frame rebuild (uTerrainFade in (0,1) fades in; (-1,0) fades out).
\tif (uTerrainFade < 0.999) {
\t\tfloat tIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
\t\tif (uTerrainFade >= 0.0) { if (tIgn >= uTerrainFade) discard; }
\t\telse { if (tIgn < -uTerrainFade) discard; }
\t}
\tfloat tH = clamp((vTerrainWorld.y - uTerrainHeightRange.x) / max(1.0, uTerrainHeightRange.y - uTerrainHeightRange.x), 0.0, 1.0);
\tSurfaceMaterial tMat = surfaceMaterial(vTerrainWorld, tWorldN, tDist, tH, diffuseColor.rgb);
\tdiffuseColor.rgb = tMat.color;`
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
\troughnessFactor = tMat.roughness;`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
\tnormal = normalize(mat3(viewMatrix) * tMat.normal);`
          )
          .replace(
            '#include <aomap_fragment>',
            `#include <aomap_fragment>
\treflectedLight.indirectDiffuse *= mix(1.0, tMat.ao, 0.45);`
          );
      };
      mat.customProgramCacheKey = () => 'bridge3d-terrain-v2';
      mat.needsUpdate = true;
    }

    mesh.userData.terrainMaterial = {
      ready,
      style: style.id,
      fade: fadeUniform,
      get loaded() { return loaded; },
      get hd() { return uniforms.uTerrainHD.value > 0.5; }
    };
  }

  function update(eye) {
    if (eye) uniforms.uTerrainEye.value.copy(eye);
  }

  function dispose() {
    disposed = true;
    loaded = false;
    uniforms.uTerrainHD.value = 0.0;
    placeholderAlbedo.dispose();
    placeholderNormal.dispose();
    albedoAtlas?.dispose();
    normalAtlas?.dispose();
    albedoAtlas = null;
    normalAtlas = null;
  }

  return {
    apply,
    update,
    dispose,
    ready,
    get loaded() { return loaded; },
    get hd() { return uniforms.uTerrainHD.value > 0.5; }
  };
}
