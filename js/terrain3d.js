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

import { ALONGSIDE_M, quayOf } from './berths.js';
import { CLOUD_SHADE_GLSL, DUSK_GLOW } from './colreg/scene.js';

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
  // Gulf of Izmit / Kocaeli: oak and beech on the Samanlı hills, green meadow, grey sandstone and marl.
  izmit: Object.freeze({
    id: 'izmit',
    low: [0.19, 0.30, 0.14],
    high: [0.30, 0.37, 0.18],
    dry: [0.50, 0.43, 0.30],
    rock: [0.52, 0.50, 0.46],
    mix: [0.16, 0.04, 0.90, 0.60],
    offset: [2953.0, 1187.0],
    scale: 1.0
  }),
  // Suez Canal: pale desert sand on the Sinai bank, sparse dry scrub, a little farmland green on the
  // Ismailia side, buff limestone on Jebel Ataqa.
  suez: Object.freeze({
    id: 'suez',
    low: [0.72, 0.63, 0.46],
    high: [0.86, 0.76, 0.57],
    dry: [0.98, 0.86, 0.64],
    rock: [0.77, 0.69, 0.56],
    mix: [0.70, 0.10, 0.80, 0.94],
    offset: [3571.0, 1913.0],
    scale: 1.0,
    // The shared world's vertex colours are grass and forest: none of that on the desert.
    vertexWeight: 0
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

// Mediterranean sub-basin daytime sea and haze presets, blended smoothly by (lat, lon) over ~100 NM.
export const MED_REGIONS = Object.freeze({
  // Alboran & western basin (Gibraltar, Balearics, Marseille): deep sapphire water, turquoise shallows, light summer haze.
  west: Object.freeze({
    id: 'west',
    deep: 0x06275a,
    shallow: 0x26b4b8,
    fog: 0xb4cadb,
    horizon: 0x9ec4df,
    zenith: 0x1e6cbe,
    dayHaze: 0.07
  }),
  // Tyrrhenian & Ionian Sea (Sicily, Malta, Calabria): deeper cobalt open water, cleaner high-clarity blue sky.
  central: Object.freeze({
    id: 'central',
    deep: 0x041e52,
    shallow: 0x1ea8b4,
    fog: 0xa6c5df,
    horizon: 0x8dbce0,
    zenith: 0x145cb4,
    dayHaze: 0.04
  }),
  // Aegean Sea (Cyclades, Crete north, Çanakkale): crisp, high-contrast Meltemi-blue sea and sky.
  aegean: Object.freeze({
    id: 'aegean',
    deep: 0x052062,
    shallow: 0x1cc0cc,
    fog: 0x9ec2e4,
    horizon: 0x7eb3e2,
    zenith: 0x0d4eae,
    dayHaze: 0.025
  }),
  // Levant & Egyptian coast (Port Said, Nile delta, Cyprus, Haifa): warm dusty haze, paler horizon, greener-turquoise shallows.
  levant: Object.freeze({
    id: 'levant',
    deep: 0x0b345c,
    shallow: 0x42a88c,
    fog: 0xd0d0c2,
    horizon: 0xc6cfd0,
    zenith: 0x3a7ec2,
    dayHaze: 0.16
  })
});

// Nile delta shallows tint: blended smoothly onto the Levant shallow colour near the Egyptian coast.
const NILE_SHALLOW_HEX = 0x4da880;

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
  // Suez Canal: the canal's green-blue water and a pale dusty desert haze.
  suez: Object.freeze({
    deep: 0x2f5a5a,
    shallow: 0x4f7f73,
    fog: 0xd6cdb8,
    horizon: 0xd8cfba,
    zenith: 0x7fa0b8,
    dayHaze: 0.26
  }),
  // Its dust transit: the air is the desert's own colour and the sky is lost in it. `dust`: no overcast greys it.
  'suez-dust': Object.freeze({
    deep: 0x4a5a4c,
    shallow: 0x7a7a5c,
    fog: 0xc6b795,
    horizon: 0xc9ba98,
    zenith: 0xb5a887,
    dayHaze: 0.86,
    dust: true
  }),
  // Mediterranean Sea default (Alboran / western basin preset).
  med: MED_REGIONS.west
});

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth01 = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function blendHex4(h0, w0, h1, w1, h2, w2, h3, w3) {
  const r = Math.round(((h0 >> 16) & 255) * w0 + ((h1 >> 16) & 255) * w1 + ((h2 >> 16) & 255) * w2 + ((h3 >> 16) & 255) * w3);
  const g = Math.round(((h0 >> 8) & 255) * w0 + ((h1 >> 8) & 255) * w1 + ((h2 >> 8) & 255) * w2 + ((h3 >> 8) & 255) * w3);
  const b = Math.round((h0 & 255) * w0 + (h1 & 255) * w1 + (h2 & 255) * w2 + (h3 & 255) * w3);
  return (clamp01(r / 255) * 255 + 0.5 | 0) << 16 | (clamp01(g / 255) * 255 + 0.5 | 0) << 8 | (clamp01(b / 255) * 255 + 0.5 | 0);
}

function lerpHex(a, b, t) {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
}

/**
 * Smooth sub-basin weights `{ west, central, aegean, levant }` summing to 1 for a Mediterranean
 * latitude and longitude, transitioning over ~100–140 NM between neighbouring regions.
 * Writes into `out` when provided (zero allocations).
 */
export function medRegionWeights(lat, lon, out = { west: 1, central: 0, aegean: 0, levant: 0 }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    out.west = 1; out.central = 0; out.aegean = 0; out.levant = 0;
    return out;
  }
  const wEast = smooth01(8.5, 11.5, lon);
  const wWest = 1 - wEast;
  const rawAegean = smooth01(21.5, 23.8, lon) * (1 - smooth01(27.0, 29.5, lon)) * smooth01(34.6, 36.2, lat);
  const rawLevant = smooth01(25.2, 28.2, lon) * (1 - smooth01(36.2, 38.2, lat));
  const eastSpecial = rawAegean + rawLevant;
  const scale = eastSpecial > 1 ? 1 / eastSpecial : 1;
  const wAegean = wEast * rawAegean * scale;
  const wLevant = wEast * rawLevant * scale;
  const wCentral = Math.max(0, 1 - wWest - wAegean - wLevant);
  out.west = wWest;
  out.central = wCentral;
  out.aegean = wAegean;
  out.levant = wLevant;
  return out;
}

const _medWeights = { west: 1, central: 0, aegean: 0, levant: 0 };

/**
 * Position-blended daytime atmosphere for the Mediterranean Sea. Writes into `out` when provided
 * (zero allocations for periodic updates in the render loop).
 */
export function medAtmosphereAt(lat, lon, out = { deep: 0, shallow: 0, fog: 0, horizon: 0, zenith: 0, dayHaze: 0 }) {
  const w = medRegionWeights(lat, lon, _medWeights);
  const { west, central, aegean, levant } = MED_REGIONS;
  out.deep = blendHex4(west.deep, w.west, central.deep, w.central, aegean.deep, w.aegean, levant.deep, w.levant);
  let shallow = blendHex4(west.shallow, w.west, central.shallow, w.central, aegean.shallow, w.aegean, levant.shallow, w.levant);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    const nile = smooth01(28.5, 30.5, lon) * (1 - smooth01(33.2, 35.0, lon)) * (1 - smooth01(31.8, 33.6, lat));
    if (nile > 0.001) shallow = lerpHex(shallow, NILE_SHALLOW_HEX, nile * 0.75);
  }
  out.shallow = shallow;
  out.fog = blendHex4(west.fog, w.west, central.fog, w.central, aegean.fog, w.aegean, levant.fog, w.levant);
  out.horizon = blendHex4(west.horizon, w.west, central.horizon, w.central, aegean.horizon, w.aegean, levant.horizon, w.levant);
  out.zenith = blendHex4(west.zenith, w.west, central.zenith, w.central, aegean.zenith, w.aegean, levant.zenith, w.levant);
  out.dayHaze = west.dayHaze * w.west + central.dayHaze * w.central + aegean.dayHaze * w.aegean + levant.dayHaze * w.levant;
  return out;
}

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

/**
 * Optional per-area daytime sea/haze override, or null for the default marine palette.
 * For `'med'`, supplying `(lat, lon)` returns the position-blended sub-basin atmosphere
 * (writing into `out` when provided); omitting coordinates returns the default western preset.
 */
export function areaAtmosphere(areaId, lat, lon, out) {
  if (areaId === 'med' && Number.isFinite(lat) && Number.isFinite(lon)) {
    return medAtmosphereAt(lat, lon, out);
  }
  return (areaId && AREA_ATMOSPHERE[areaId]) || null;
}

// The haze between her and the land, the same for the ground and all that stands on it (`haze` below). The land
// takes the horizon's colour with distance, and is gone by uTerrainHazeEnd: hills are seen farther off than the fog
// of the sea's surface lets a buoy be.
const HAZE_PARS = /* glsl */`
uniform vec3 uTerrainEye;
uniform float uTerrainAerial;
uniform float uTerrainVisRange;
uniform vec2 uTerrainHazeEnd;
uniform float uTerrainDayMix;
uniform vec3 uTerrainHorizonColor;
uniform vec3 uTerrainSunDir;
uniform vec4 uTerrainGlow;
varying vec3 vTerrainWorld;
`;
// The clouds' shade on the ground and all that stands on it, before the haze: as on the sea (colreg/scene.js). Full FX.
const SHADE_FRAGMENT = 'gl_FragColor.rgb *= 1.0 - 0.36 * uTerrainDayMix * cloudShade(vTerrainWorld - uTerrainEye, normalize(uTerrainSunDir));\n';
const HAZE_FRAGMENT = /* glsl */`#ifdef USE_FOG
	float tStdFog = smoothstep(fogNear, fogFar, vFogDepth);
	if (uTerrainAerial > 0.001) {
		vec3 tVDir = normalize(vTerrainWorld - uTerrainEye);
		vec3 tLD = normalize(uTerrainSunDir);
		float tSide = length(tVDir.xz) > 1e-3 && length(tLD.xz) > 1e-3
			? pow(max(dot(normalize(tVDir.xz), normalize(tLD.xz)), 0.0), 2.0) : 0.0;
		// At dusk the air on the sun's side glows, as the sky behind the land does (airTowards in colreg/scene.js).
		float tGlow = uTerrainGlow.a * (0.05 + 0.77 * tSide);
		vec3 tAir = mix(fogColor, uTerrainGlow.rgb, tGlow);
		vec3 tDayHaze = mix(mix(fogColor, uTerrainHorizonColor, 0.38), uTerrainGlow.rgb, tGlow);
		vec3 tHazeCol = mix(fogColor * 0.72, tDayHaze, smoothstep(0.05, 0.35, uTerrainDayMix));
		float tAerial = 1.0 - exp(-vFogDepth / max(1000.0, uTerrainVisRange));
		float tMaxAtmos = mix(0.68, 0.94, smoothstep(0.05, 0.40, uTerrainDayMix));
		float tEnd = smoothstep(uTerrainHazeEnd.x, uTerrainHazeEnd.y, vFogDepth);
		float tFogF = mix(tStdFog, max(min(tAerial, tMaxAtmos), tEnd), uTerrainAerial);
		vec3 tFogC = mix(fogColor, mix(tHazeCol, tAir, tEnd), uTerrainAerial);
		gl_FragColor.rgb = mix(gl_FragColor.rgb, tFogC, tFogF);
	} else {
		gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, tStdFog);
	}
#endif`;
// Light off the sky and the ground round about, which the scene's one hemisphere lamp gives too little of on land.
const FILL_FRAGMENT = /* glsl */`#include <emissivemap_fragment>
	totalEmissiveRadiance += diffuseColor.rgb * vec3(0.80, 0.92, 1.08) * (0.22 * smoothstep(0.1, 0.9, uTerrainDayMix));`;

// Four Poly Haven materials packed into two 1024² atlases (four 512² cells with 4 px gutters).
// Slots (col, row): (0,0) grass_ground, (1,0) rock_boulder_dry, (0,1) brown_mud_rocks_01, (1,1) rocky_terrain_02.
const TERRAIN_GLSL_PARS = /* glsl */`
uniform sampler2D uTerrainAlbedo;
uniform sampler2D uTerrainNormalMap;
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
uniform vec2 uTerrainEdgeFade;
uniform sampler2D uTerrainCover;
uniform vec4 uTerrainCoverBox;

varying vec3 vTerrainWorldNormal;
varying float vTerrainHollow;
varying vec2 vTerrainLocalXZ;
varying float vTerrainRawY;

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

  // What stands there, by the land cover's raster (js/cover3d.js): streets and yards between the houses, a quay or
  // a sea wall at the water; under trees the wood's own green. Its cells are 100 m: their edges are worn uneven.
  vec2 worn = vec2(tVnoise(p.xz / 34.0), tVnoise(p.zx / 34.0 + 19.0)) - 0.5;
  vec2 cover = texture2D(uTerrainCover, (vTerrainLocalXZ + worn * 90.0 - uTerrainCoverBox.xy) * uTerrainCoverBox.zw).rg;
  if (cover.r + cover.g > 0.004) {
    float lum = dot(albedoSrgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 paved = mix(vec3(0.50, 0.48, 0.44), vec3(0.42, 0.42, 0.40), broad) * (0.78 + 0.6 * lum);
    float built = smoothstep(0.25, 0.75, cover.r);
    albedoSrgb = mix(albedoSrgb, paved, built * (0.50 + 0.40 * smoothstep(0.35, 0.65, patchNoise)));
    albedoSrgb = mix(albedoSrgb, vec3(0.56, 0.55, 0.52) * mix(0.96, 0.52, wetLine), built * (1.0 - smoothstep(2.2, 3.4, worldPos.y)));
    float canopy = 0.62 + 0.36 * tVnoise(p.xz / 13.0) + 0.30 * tVnoise(p.xz / 31.0);
    float wooded = smoothstep(0.25, 0.70, cover.g) * (1.0 - wetLine);
    albedoSrgb = mix(albedoSrgb, uTerrainGrassLow * vec3(0.80, 0.86, 0.80) * canopy, wooded * 0.88);
    outRoughness = mix(outRoughness, 0.95, max(built, wooded));
  }
  // Hollows are darker and moister than ridges.
  albedoSrgb *= 1.0 - 0.34 * clamp(vTerrainHollow, -0.45, 1.0);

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
 * @param {{ renderer: *, lite?: boolean, clouds?: * }} opts `clouds`: the scene's own (`scene.clouds`), for their shade
 */
export function createTerrainMaterial(THREE, { renderer, lite = false, clouds = null } = {}) {
  const shaded = !lite && !!clouds, hazePars = shaded ? CLOUD_SHADE_GLSL + HAZE_PARS : HAZE_PARS, hazeFragment = shaded ? SHADE_FRAGMENT + HAZE_FRAGMENT : HAZE_FRAGMENT;
  let disposed = false;
  let loaded = false;
  let albedoAtlas = null;
  let normalAtlas = null;
  let coverRaster = null;

  const placeholderAlbedo = makePlaceholder(THREE, [108, 118, 86, 235]);
  const placeholderNormal = makePlaceholder(THREE, [128, 128, 255, 255]);

  const bareCover = makePlaceholder(THREE, [0, 0, 0, 255]);
  const glow = new THREE.Color();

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
    uTerrainVertexWeight: { value: 1.0 },
    uTerrainCurvature: { value: 0.0 },
    uTerrainCurvRamp: { value: new THREE.Vector2(16000.0, 28000.0) },
    uTerrainEdgeFade: { value: new THREE.Vector2(1e9, 1e9) },
    uTerrainAerial: { value: 0.0 },
    uTerrainHazeEnd: { value: new THREE.Vector2(1e9, 2e9) },
    uTerrainCover: { value: bareCover },
    uTerrainCoverBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uTerrainVisRange: { value: 130000.0 },
    uTerrainDayMix: { value: 1.0 },
    uTerrainHorizonColor: { value: new THREE.Color(0x9ec4df) },
    uTerrainSunDir: { value: new THREE.Vector3(-0.45, 0.42, -0.78).normalize() },
    uTerrainGlow: { value: new THREE.Vector4(0, 0, 0, 0) },
    ...(shaded ? clouds : null)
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

  // The atlases are fetched with the first ground they are for, not with the start page.
  let ready = null;
  const load = () => {
    if (lite) return Promise.resolve(false);
    const loader = new THREE.TextureLoader();
    const loadOne = (url) => new Promise((resolve, reject) => {
      loader.load(url, resolve, undefined, reject);
    });
    return Promise.all([loadOne(ALBEDO_URL), loadOne(NORMAL_URL)]).then(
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
  };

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

  /** The haze and the fill light on a material of what stands on the land (instanced or not), before its first use. */
  function haze(material) {
    if (material.userData.terrainHaze) return material;
    material.userData.terrainHaze = true;
    const before = material.onBeforeCompile, key = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : null;
    material.onBeforeCompile = (shader, r) => {
      before?.call(material, shader, r);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec3 vTerrainWorld;\nvoid main() {')
        .replace('#include <project_vertex>', `#include <project_vertex>
\tvec4 tHazeAt = vec4(transformed, 1.0);
\t#ifdef USE_INSTANCING
\t\ttHazeAt = instanceMatrix * tHazeAt;
\t#endif
\tvTerrainWorld = (modelMatrix * tHazeAt).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${hazePars}void main() {`)
        .replace('#include <emissivemap_fragment>', FILL_FRAGMENT)
        .replace('#include <fog_fragment>', hazeFragment);
    };
    material.customProgramCacheKey = () => `${key ? key.call(material) : before?.toString() ?? ''}|bridge3d-haze-v3${shaded ? '-shade' : ''}`;
    material.needsUpdate = true;
    return material;
  }

  /** How far each corner of the ground lies under the ground round it, −1 on a ridge to 1 in a gully. */
  function layHollows(geometry, groundAt) {
    const pos = geometry.attributes.position, out = new Float32Array(pos.count), R = 320, D = R * Math.SQRT1_2;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < -1) continue;
      const e = -pos.getX(i), n = pos.getZ(i);
      const round = (Math.max(0, groundAt(e + R, n)) + Math.max(0, groundAt(e - R, n)) + Math.max(0, groundAt(e, n + R)) + Math.max(0, groundAt(e, n - R))
        + Math.max(0, groundAt(e + D, n + D)) + Math.max(0, groundAt(e - D, n + D)) + Math.max(0, groundAt(e + D, n - D)) + Math.max(0, groundAt(e - D, n - D))) / 8;
      out[i] = Math.max(-1, Math.min(1, (round - Math.max(0, y)) / 28));
    }
    geometry.setAttribute('aHollow', new THREE.BufferAttribute(out, 1));
  }

  /**
   * Dresses an area's ground. `groundAt(e, n)` is its height for the hollows' shade (none without it), `cover` the
   * raster of what stands on it (js/cover3d.js `coverTexture`), which this controller then owns.
   */
  function apply(mesh, area, { groundAt = null, cover = null } = {}) {
    coverRaster?.dispose();
    coverRaster = cover?.texture ?? null;
    uniforms.uTerrainCover.value = coverRaster ?? bareCover;
    if (cover) uniforms.uTerrainCoverBox.value.fromArray(cover.box);
    if (!mesh || !mesh.material) return;
    if (groundAt && !mesh.geometry.attributes.aHollow) layHollows(mesh.geometry, groundAt);
    ready ??= load();
    const style = terrainStyle(area?.id);
    applyStyle(style);
    uniforms.uTerrainHeightRange.value.set(0, style.heightScale ?? measureLandScale(mesh.geometry));
    const isMed = area?.id === 'med';
    uniforms.uTerrainCurvature.value = isMed ? 1 / (2 * 6371000 * (7 / 6)) : 0.0;
    if (isMed) uniforms.uTerrainEdgeFade.value.set(36500.0, 40000.0);
    else uniforms.uTerrainEdgeFade.value.set(1e9, 1e9);
    if (isMed) uniforms.uTerrainHazeEnd.value.set(1e9, 2e9);
    else uniforms.uTerrainHazeEnd.value.set(15000, 26000);

    const mat = mesh.material;
    const fadeUniform = mat.userData.terrainFadeUniform ?? (mat.userData.terrainFadeUniform = { value: 1.0 });
    fadeUniform.value = 1.0;
    // Slight depth bias stops flat near-zero coastal triangles z-fighting the water plane at grazing angles.
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = 1.0;
    mat.polygonOffsetUnits = 2.0;
    if (!mat.userData.terrainPatched) {
      mat.userData.terrainPatched = true;
      // The coarse triangles can cross the quay and show dry land in the dredged pocket.
      // Cut that rectangle out of the terrain only. Charts without berths keep the same shader.
      const quays = (area?.chart?.berths ?? []).map(quayOf);
      const count = quays.length;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.uniforms.uTerrainFade = fadeUniform;
        if (count) {
          shader.uniforms.uQuays = { value: quays.map((q) => new THREE.Vector4(-q.ae, q.an, -q.ue, q.un)) };
          shader.uniforms.uQuayLengths = { value: quays.map((q) => q.L) };
          shader.fragmentShader = `uniform vec4 uQuays[${count}];\nuniform float uQuayLengths[${count}];\n` + shader.fragmentShader;
        }
        shader.vertexShader = shader.vertexShader
          .replace(
            'void main() {',
            'uniform vec3 uTerrainEye;\nuniform float uTerrainCurvature;\nuniform vec2 uTerrainCurvRamp;\nvarying vec3 vTerrainWorld;\nvarying vec3 vTerrainWorldNormal;\nvarying vec2 vTerrainLocalXZ;\nvarying float vTerrainRawY;\nattribute float aHollow;\nvarying float vTerrainHollow;\nvoid main() {'
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
\tvTerrainLocalXZ = transformed.xz;
\tvTerrainHollow = aHollow;
\tvec4 tBaseWorld = modelMatrix * vec4(transformed, 1.0);
\tvTerrainRawY = tBaseWorld.y;
\tif (uTerrainCurvature > 0.0) {
\t\tfloat tHorizD = length(tBaseWorld.xz - uTerrainEye.xz);
\t\tfloat tCurvW = smoothstep(uTerrainCurvRamp.x, uTerrainCurvRamp.y, tHorizD);
\t\ttransformed.y -= tCurvW * (tHorizD * tHorizD) * uTerrainCurvature;
\t}
\tvTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
\tvTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', `${hazePars}${TERRAIN_GLSL_PARS}\nvoid main() {`)
          .replace('#include <emissivemap_fragment>', FILL_FRAGMENT)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
${count ? `\tfor (int i = 0; i < ${count}; i++) {
\t\tvec2 d = vTerrainLocalXZ - uQuays[i].xy, along = uQuays[i].zw;
\t\tfloat s = dot(d, along), off = dot(d, vec2(-along.y, along.x));
\t\tif (s >= 0.0 && s <= uQuayLengths[i] && off >= -0.1 && off <= ${ALONGSIDE_M.toFixed(1)}) discard;
\t}` : ''}
\tvec3 tWorldN = normalize(vTerrainWorldNormal);
\tfloat tDist = length(vTerrainWorld - uTerrainEye);
\t// Beyond the near wave grid the sea is flat at y = 0; discard submerged shore triangles using true elevation so curvature drop never hides islands.
\tif (tDist > 1100.0 && vTerrainRawY < -0.02) discard;
\tfloat tIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
\t// Mediterranean box edge: dithers out over 36.5–40 km, in front of horizon3d.js dithering in over 35–37 km; trims the coarse outer apron.
\tfloat tBoxD = max(abs(vTerrainLocalXZ.x), abs(vTerrainLocalXZ.y));
\tif (tBoxD >= uTerrainEdgeFade.y) discard;
\tif (tBoxD > uTerrainEdgeFade.x) {
\t\tfloat tEdgeKeep = 1.0 - smoothstep(uTerrainEdgeFade.x, uTerrainEdgeFade.y, tBoxD);
\t\tif (tIgn >= tEdgeKeep) discard;
\t}
\t// Complementary screen-door cross-fade during a moving-frame rebuild (uTerrainFade in (0,1) fades in; (-1,0) fades out).
\tif (uTerrainFade < 0.999) {
\t\tif (uTerrainFade >= 0.0) { if (tIgn >= uTerrainFade) discard; }
\t\telse { if (tIgn < -uTerrainFade) discard; }
\t}
\tvec3 tMatWorld = vec3(vTerrainWorld.x, vTerrainRawY, vTerrainWorld.z);
\tfloat tH = clamp((vTerrainRawY - uTerrainHeightRange.x) / max(1.0, uTerrainHeightRange.y - uTerrainHeightRange.x), 0.0, 1.0);
\tSurfaceMaterial tMat = surfaceMaterial(tMatWorld, tWorldN, tDist, tH, diffuseColor.rgb);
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
          )
          .replace(
            '#include <fog_fragment>',
            hazeFragment
          );
      };
      mat.customProgramCacheKey = () => `bridge3d-terrain-v6${shaded ? '-shade' : ''}:${count}`;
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

  function update(eye, aerial = 0, visRange = 130000, dayMix = 1, horizonColor = null, sunDir = null, dusk = 0, ember = 1) {
    if (eye) uniforms.uTerrainEye.value.copy(eye);
    uniforms.uTerrainAerial.value = aerial;
    uniforms.uTerrainVisRange.value = visRange;
    uniforms.uTerrainDayMix.value = dayMix;
    if (horizonColor) uniforms.uTerrainHorizonColor.value.copy(horizonColor);
    if (sunDir) uniforms.uTerrainSunDir.value.copy(sunDir);
    // Its colour as shown: the haze is laid after the colours are made the screen's.
    glow.setRGB(DUSK_GLOW[0] * ember, DUSK_GLOW[1] * ember, DUSK_GLOW[2] * ember).convertLinearToSRGB();
    uniforms.uTerrainGlow.value.set(glow.r, glow.g, glow.b, dusk);
  }

  function dispose() {
    disposed = true;
    loaded = false;
    uniforms.uTerrainHD.value = 0.0;
    placeholderAlbedo.dispose();
    placeholderNormal.dispose();
    albedoAtlas?.dispose();
    normalAtlas?.dispose();
    coverRaster?.dispose();
    bareCover.dispose();
    albedoAtlas = null;
    normalAtlas = null;
  }

  return {
    apply,
    haze,
    update,
    dispose,
    get ready() { return ready; },
    get loaded() { return loaded; },
    get hd() { return uniforms.uTerrainHD.value > 0.5; }
  };
}
