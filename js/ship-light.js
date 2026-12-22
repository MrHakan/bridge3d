/* What the ships are made of, and their lights by night (js/models3d.js, js/ownship3d.js): a patch on the materials
   their models have, worked out in the shader, with no map and no draw call more.

   · Light from all round: off the sky onto what looks up, off the sea onto what looks down. A side in the shade is
     dark blue or dark red then, not black.
   · What is glossy mirrors the horizon, the sky or the sea, more the flatter it is looked along: topsides, glass.
   · Steel: the plates' weld seams and the slight dishing between their frames, rust run down from the scuppers,
     a wet and weedy band along the waterline that the sea moves.
   · By night the accommodation's windows are lit, some of them, warm and cold. Those that look forward are not: they
     are curtained at sea, for the lookout (COLREG Rule 5 and Rule 20(b): no light that hides a navigation light). A
     passenger ship's decks are lit as well.

   Lite FX has the light from all round and the windows alone. Free of the DOM and of THREE at load. */

/** How much of the windows are lit by night, and how much light lies on the decks (a passenger ship's most). */
export const SHIP_NIGHT = Object.freeze({
  cruise: Object.freeze({ lit: 0.62, wash: 0.075 }), ferry: Object.freeze({ lit: 0.66, wash: 0.05 }),
  other: Object.freeze({ lit: 0.38, wash: 0.006 })
});
/** The main deck's height (m, in the model's own metres) where the manifest has no deck profile: hull under it. */
const HULL_TOP = Object.freeze({ ferry: 8.6, coaster: 5.4, lng: 16, tug: 2.6, trawler: 2.8, barge: 2.6, pilot: 1.5, motorboat: 1.6, sailboat: 1.3 });
export const hullTop = (entry) => { const p = entry?.deck?.profile; return p?.length ? p[p.length >> 1][1] : HULL_TOP[entry?.key] ?? 4; };

/**
 * Where a model's own lit windows are: how far forward (a share of her length from amidships; the house, not the deck), and
 * how far up (of her height): a bridge under way is dark, for the lookout.
 */
const HOUSE = Object.freeze({ lng: [-0.27, 0.8], bulk: [-0.3, 0.8], coaster: [-0.27, 0.62], ferry: [0.45, 0.9], tug: [0.12, 0.36], trawler: [0.5, 0.34] });

const PARS = /* glsl */`
varying vec3 vShp;
varying vec3 vShpN;
uniform float uShipDay;
uniform float uShipTime;
uniform vec3 uShipHorizon;
uniform vec3 uShipZenith;
uniform vec2 uShipHouse;   // the house's fore end (z), and where the bridge begins (y)
uniform vec4 uShipOwn;     // the main deck's height; the windows lit; the light on the decks; how glossy
float shpHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float shpNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(shpHash(i), shpHash(i + vec2(1.0, 0.0)), u.x), mix(shpHash(i + vec2(0.0, 1.0)), shpHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

/* Its colour: seams, rust and the wet band on a hull; the grain and the wear of a painted deck. */
const STEEL = /* glsl */`
  float shpGloss = uShipOwn.w;
  float shpWet = 0.0;
#ifdef SHIP_FULL
  {
    float shpPx = max(length(fwidth(vShp)), 1e-4);
#ifdef SHIP_HULL
    float side = 1.0 - smoothstep(0.55, 0.8, abs(vShpN.y));
    float below = 1.0 - smoothstep(uShipOwn.x - 0.4, uShipOwn.x + 0.1, vShp.y);
    // Plates 2.4 m deep and 9.6 m long, each strake's butts half a plate along from the last's.
    float row = floor(vShp.y / 2.4);
    vec2 plate = vec2(vShp.z / 9.6 + 0.5 * mod(row, 2.0), vShp.y / 2.4);
    vec2 edge = abs(fract(plate) - vec2(0.5)) - 0.5;
    float seam = 1.0 - smoothstep(0.012, 0.03 + shpPx * 1.2, min(-edge.x * 9.6, -edge.y * 2.4));
    diffuseColor.rgb *= 1.0 - 0.30 * seam * side * (1.0 - smoothstep(0.10, 0.6, shpPx));
    diffuseColor.rgb *= 0.95 + 0.10 * shpHash(floor(plate) + 7.0) * side;
    // Rust run down from the scuppers and the hawse, thin and broken, more on one ship's side than the other's.
    float along = vShp.z / 5.2 + sign(vShp.x) * 17.0, cell = floor(along);
    float from = uShipOwn.x * (0.62 + 0.38 * shpHash(vec2(cell, 3.0)));
    float drop = clamp((from - vShp.y) / max(0.6, uShipOwn.x), 0.0, 1.0);
    float off = abs(fract(along) - 0.5 - 0.5 * (shpHash(vec2(cell, 9.0)) - 0.5)) * 5.2;
    float run = 1.0 - smoothstep(0.0, 0.16 + 0.22 * drop + shpPx, off);
    run *= step(vShp.y, from) * smoothstep(1.0, 0.0, drop) * step(0.62, shpHash(vec2(cell, 5.0))) * (0.25 + 0.75 * shpNoise(vShp.zy * vec2(14.0, 0.8)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.066, 0.030), 0.50 * run * side * below);
    // Along the water: wet as high as the last wave, and weed under it.
    float wave = 0.45 + 0.35 * sin(vShp.z * 0.21 + uShipTime * 0.9) + 0.22 * sin(vShp.z * 0.63 - uShipTime * 1.4) + 0.3 * shpNoise(vShp.zz * 0.8);
    shpWet = (1.0 - smoothstep(wave - 0.1, wave + 0.55, vShp.y)) * side;
    diffuseColor.rgb *= 1.0 - 0.42 * shpWet;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030, 0.050, 0.022), 0.45 * (1.0 - smoothstep(0.05, 0.5, vShp.y)) * side * shpNoise(vShp.zy * vec2(2.2, 5.0)));
    shpGloss = mix(shpGloss, 0.85, shpWet);
#endif
#ifdef SHIP_DECK
    // Deck paint: grit in it, scuffed where they walk and rusted where it chips; plates' welds across.
    float flat_ = smoothstep(0.6, 0.9, abs(vShpN.y));
    float grit = shpNoise(vShp.xz * 28.0) * (1.0 - smoothstep(0.012, 0.05, shpPx));
    float wear = shpNoise(vShp.xz * 0.55) * 0.6 + shpNoise(vShp.xz * 2.1) * 0.4;
    diffuseColor.rgb *= mix(1.0, 0.86 + 0.16 * wear + 0.16 * (grit - 0.3), flat_);
    vec2 weld = abs(fract(vShp.xz / vec2(2.4, 8.0)) - 0.5);
    float line = 1.0 - smoothstep(0.015, 0.04 + shpPx, min((0.5 - weld.x) * 2.4, (0.5 - weld.y) * 8.0));
    diffuseColor.rgb *= 1.0 - 0.22 * line * flat_ * (1.0 - smoothstep(0.06, 0.3, shpPx));
    float chip = smoothstep(0.80, 0.90, shpNoise(vShp.xz * 1.3 + 40.0) * 0.75 + 0.25 * shpNoise(vShp.xz * 11.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.070, 0.030), 0.55 * chip * flat_);
#endif
  }
#endif
`;

/* How it lies: plates dished between their frames, so that what they mirror wavers. */
const DISHED = /* glsl */`
#if defined(SHIP_FULL) && defined(SHIP_HULL)
  {
    float a = shpNoise(vShp.zy * vec2(0.42, 0.9)) - 0.5, b = shpNoise(vShp.zy * vec2(1.25, 1.25) + 9.0) - 0.5;
    normal = normalize(normal + (viewMatrix * vec4(0.0, 0.050 * a + 0.022 * b, 0.0, 0.0)).xyz + 0.016 * b * vec3(1.0, 0.0, 0.0));
  }
#endif
`;

const LIGHT = /* glsl */`
  vec3 shpN = inverseTransformDirection(normal, viewMatrix);
  {
    float up = 0.5 + 0.5 * shpN.y;
    totalEmissiveRadiance += diffuseColor.rgb * mix(uShipHorizon * vec3(0.13, 0.17, 0.20), uShipHorizon * 0.30, up) * smoothstep(0.05, 0.9, uShipDay) * SHIP_FILL;
    float night = 1.0 - smoothstep(0.15, 0.62, uShipDay);
    if (night > 0.0) {
#if defined(SHIP_HOUSE) && defined(USE_MAP)
      // A cabin to a square of the picture: its window is what is dark in it.
      vec2 cab = floor(vMapUv);
      vec2 step_ = fwidth(vMapUv);
      float far = smoothstep(0.25, 0.8, max(step_.x, step_.y));
      float dark = 1.0 - smoothstep(0.045, 0.16, dot(sampledDiffuseColor.rgb, vec3(0.33)));
      float who = shpHash(cab + floor(vec2(vShp.x * 0.03, vShp.z * 0.03 + sign(vShp.x) * 5.0)));
      float on = step(1.0 - uShipOwn.y, who) * (0.45 + 0.75 * fract(who * 31.0));
      float win = mix(dark * on, uShipOwn.y * SHIP_HOUSE, far);
      win *= step(0.02, step_.x + step_.y + abs(vMapUv.x - 0.05));
#elif defined(SHIP_HULL) && defined(USE_MAP)
      // A model's own paint: a window is a dark spot in what is white round about it, above the main deck.
      // (Glass is grey: a dark blue bow beside a white deck is not a window.)
      float most = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), least = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
      float dark = (1.0 - smoothstep(0.04, 0.16, dot(diffuseColor.rgb, vec3(0.33)))) * smoothstep(0.22, 0.42, (least + 0.004) / (most + 0.004));
      float round_ = dot(texture2D(map, vMapUv, 4.5).rgb, vec3(0.33));
      vec2 cab = floor(vec2((vShp.z + vShp.x) / 2.6, vShp.y / 2.8));
      float who = shpHash(cab + sign(vShp.x) * 5.0);
      float on = step(1.0 - uShipOwn.y, who) * (0.45 + 0.75 * fract(who * 31.0));
      float win = dark * on * smoothstep(0.12, 0.28, round_) * smoothstep(uShipOwn.x + 0.4, uShipOwn.x + 1.0, vShp.y) * step(vShp.z, uShipHouse.x) * step(vShp.y, uShipHouse.y) * (1.0 - smoothstep(0.45, 0.7, abs(vShpN.y)));
#else
      float win = 0.0, who = 0.0;
#endif
      // Curtained where they look forward.
      win *= 1.0 - smoothstep(0.35, 0.7, vShpN.z);
      vec3 lamp = mix(vec3(1.0, 0.56, 0.22), vec3(0.95, 0.82, 0.62), smoothstep(0.45, 0.95, fract(who * 7.0)));
      totalEmissiveRadiance += lamp * win * night * 0.62;
      // The light on her own decks and sides, strongest just above the main deck.
      float wash = uShipOwn.z * smoothstep(uShipOwn.x - 0.5, uShipOwn.x + 2.0, vShp.y) * (0.6 + 0.4 * shpNoise(vShp.zy * vec2(0.12, 0.35)));
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.80, 0.55) * wash * night;
    }
  }
`;

/* What it mirrors. */
const MIRROR = /* glsl */`
#ifdef SHIP_FULL
  {
    vec3 I = -inverseTransformDirection(normalize(vViewPosition), viewMatrix);
    vec3 R = reflect(I, shpN);
    float low = 1.0 - clamp(-dot(I, shpN), 0.0, 1.0), rough = 1.0 - shpGloss;
    float f = 0.04 + (max(shpGloss, 0.04) * 0.85 - 0.04) * low * low * low * low * low;
    float over = smoothstep(-0.03 - 0.7 * rough, 0.03 + 0.7 * rough, R.y);
    vec3 sky = mix(uShipHorizon, uShipZenith, smoothstep(0.0, 0.75, R.y) * 0.8);
    vec3 sea = uShipHorizon * vec3(0.20, 0.29, 0.36);
    outgoingLight = outgoingLight * (1.0 - 0.8 * f) + mix(sea, sky, over) * f * smoothstep(0.0, 0.12, shpGloss) * SHIP_FILL;
  }
#endif
`;

/** How glossy each part is, and what else it has: SHIP_HULL, SHIP_DECK, SHIP_HOUSE (the share of its wall that is window). */
const PARTS = Object.freeze({
  hull: { gloss: 0.42, def: '#define SHIP_HULL' }, deck: { gloss: 0.16, def: '#define SHIP_DECK' },
  house: { gloss: 0.34, def: '#define SHIP_HOUSE 0.10' }, balcony: { gloss: 0.5, def: '#define SHIP_HOUSE 0.40' },
  glass: { gloss: 0.92, def: '' }, box: { gloss: 0.22, def: '' }, plain: { gloss: 0.3, def: '' }
});

/**
 * The ships' light in a scene. `sky` has the colours the sky is painted with ({ horizon, zenith }, kept, not copied).
 * `patch(material, part, entry)` gives a Standard or Lambert material it: `part` as in PARTS, `entry` the model's
 * manifest entry (its key and deck). `update(dayMix, time)` once a frame.
 */
export function createShipLight(THREE, { horizon, zenith, lite = false } = {}) {
  const shared = {
    uShipDay: { value: 1 }, uShipTime: { value: 0 },
    uShipHorizon: { value: horizon ?? new THREE.Color(0.4, 0.6, 0.77) }, uShipZenith: { value: zenith ?? new THREE.Color(0.03, 0.21, 0.55) }
  };
  function patch(material, part = 'plain', entry = null) {
    if (material.userData.shipLight) return material;
    material.userData.shipLight = part;
    const { gloss, def } = PARTS[part] ?? PARTS.plain, night = SHIP_NIGHT[entry?.key] ?? SHIP_NIGHT.other;
    // (Where the house is built on the model's hull, js/models3d.js, the hull's own paint has no windows.)
    const bare = part === 'hull' && ['cruise', 'container', 'tanker'].includes(entry?.deck?.gear);
    const own = { value: new THREE.Vector4(entry ? hullTop(entry) : 1e4, bare ? 0 : night.lit, entry ? night.wash : 0, gloss) };
    const [fore, up] = HOUSE[entry?.key] ?? [0, 0], house = { value: new THREE.Vector2(fore * (entry?.lengthM ?? 0), up * (entry?.heightM ?? 0)) };
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before?.call(material, shader, renderer);
      Object.assign(shader.uniforms, shared, { uShipOwn: own, uShipHouse: house });
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'varying vec3 vShp;\nvarying vec3 vShpN;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvShp = transformed;\n\tvShpN = normal;');
      shader.fragmentShader = `${lite ? '' : '#define SHIP_FULL\n'}${def}\n#define SHIP_FILL ${entry || part === 'plain' ? '1.0' : '0.35'}\n${shader.fragmentShader}`
        .replace('void main() {', `${PARS}\nvoid main() {`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${STEEL}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = mix(roughnessFactor, 0.2, shpWet);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${DISHED}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LIGHT}`)
        .replace('#include <opaque_fragment>', `${MIRROR}\n#include <opaque_fragment>`);
    };
    // (Her own deck is not tone mapped, js/ownship3d.js: what is added to it counts for more.)
    material.customProgramCacheKey = () => `ship-light-1:${part}:${lite ? 0 : 1}${entry ? 1 : 0}`;
    material.needsUpdate = true;
    return material;
  }
  return {
    patch,
    update(dayMix, time) { shared.uShipDay.value = dayMix; shared.uShipTime.value = time % 6283.185; }
  };
}
