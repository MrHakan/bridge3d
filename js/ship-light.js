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
  other: Object.freeze({ lit: 0.58, wash: 0.008 })
});
/** The main deck's height (m, in the model's own metres) where the manifest has no deck profile: hull under it. */
const HULL_TOP = Object.freeze({ ferry: 8.6, coaster: 5.4, lng: 16, tug: 2.6, trawler: 2.8, barge: 2.6, pilot: 1.5, motorboat: 1.6, sailboat: 1.3 });
export const hullTop = (entry) => { if (entry?.top) return entry.top; const p = entry?.deck?.profile; return p?.length ? p[p.length >> 1][1] : HULL_TOP[entry?.key] ?? 4; };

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

/* A ship built here (js/ship-yard.js): what each face is of, its vertices say (`vYard`: kind, shade, seed, extra;
   the seed not blended across a face, as a hash of it would flicker). */
const YARD_PARS = /* glsl */`
varying vec4 vYard;
flat varying float vYSeed;
varying vec2 vYuv;
varying vec3 vYT;
// A 5 x 7 letter in two numbers, and the words made of them (Ocean, Cargo, Atlas, Nordic, Orion, Coral, Tidal, Regal).
const int yFont[24] = int[24](476735, 17969, 508432, 16911, 1001009, 17982, 1032734, 16927, 508435, 17967, 1020036, 4255, 541200, 16927, 583349, 20017, 476721, 17966, 1001022, 21073, 508430, 1086, 1020036, 4228);
const int yWords[48] = int[48](8, 1, 3, 0, 7, -1, 1, 0, 9, 4, 8, -1, 0, 11, 6, 0, 10, -1, 7, 8, 9, 2, 5, 1, 8, 9, 5, 8, 7, -1, 1, 8, 9, 0, 6, -1, 11, 5, 2, 0, 6, -1, 9, 3, 4, 0, 6, -1);
float yHash(float s, float k) { return fract(sin(s * 91.7 + k * 47.3) * 4375.85); }
/* Whether the letter of a word is painted at g: x in letters, y from the foot (0) to the head (1). */
float yLetter(int word, vec2 g, float letters) {
  if (g.x <= 0.0 || g.x >= letters || g.y <= 0.0 || g.y >= 1.0) return 0.0;
  int letter = yWords[word * 6 + int(g.x)], cx = int(fract(g.x) * 6.0), cy = int((1.0 - g.y) * 7.0);
  if (letter < 0 || cx > 4) return 0.0;
  return float((cy < 4 ? yFont[letter * 2] >> ((3 - cy) * 5 + 4 - cx) : yFont[letter * 2 + 1] >> ((6 - cy) * 5 + 4 - cx)) & 1);
}
`;
const YARD_PAINT = /* glsl */`
  int yKind = int(vYard.x + 0.5);
  float yLit = 0.0, yWho = vYSeed, yTilt = 0.0, yGloss = -1.0;
  float yPx = max(length(fwidth(vShp)), 1e-4), yAo = vYard.y;
  vec2 yPuv = max(fwidth(vYuv), vec2(1e-4));
  if (yKind == 1) {
    // Antifouling to the load line, a white line over it, the thruster's mark forward.
    float red = 1.0 - smoothstep(1.15 - yPx, 1.15 + yPx, vShp.y);
    float line = smoothstep(1.15 - yPx, 1.15 + yPx, vShp.y) * (1.0 - smoothstep(1.38 - yPx, 1.38 + yPx, vShp.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60), line * 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.175, 0.030, 0.024), red);
  } else if (yKind == 2) {
    // A window: rounded, in an alloy frame and a rubber seal; curtains in most of them.
    float h = 0.92, w = h * vYard.w;
    vec2 p = (vYuv - 0.5) * vec2(w, h);
    vec2 e = abs(p) - vec2(w, h) * 0.5 + 0.13;
    float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.13;
    float px = max(yPx, 0.004);
    float inside = 1.0 - smoothstep(-0.075 - px, -0.075 + px, d), frame = 1.0 - smoothstep(-px, px, d);
    float drawn = yHash(yWho, 1.0) * 0.46, cloth = smoothstep(-0.02, 0.02, abs(p.x) - w * (0.5 - drawn));
    float blind = step(0.72, yHash(yWho, 2.0)) * step(h * (0.5 - 0.75 * yHash(yWho, 3.0)), p.y);
    cloth = max(cloth, blind) * inside;
    vec3 seen = mix(vec3(0.012, 0.018, 0.024), vec3(0.19, 0.17, 0.135) * (0.75 + 0.25 * sin(p.x * 120.0)), cloth * 0.8);
    vec3 rim = mix(vec3(0.012), vec3(0.42, 0.44, 0.45), smoothstep(-0.05 - px, -0.05 + px, d));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(rim, seen, inside), frame);
    yGloss = mix(0.34, 0.94, inside);
    yLit = step(1.0 - uShipOwn.y, yHash(yWho, 4.0)) * inside * (0.75 + 0.95 * yHash(yWho, 5.0)) * (0.62 + 0.5 * (p.y / h + 0.5)) * mix(1.0, 0.55, cloth);
  } else if (yKind == 5) {
    // The bridge's panes: dark glass between slim mullions, a tinted strip along the top.
    float f = min(fract(vYuv.x), 1.0 - fract(vYuv.x)) * 1.35, v = min(vYuv.y, 1.0 - vYuv.y) * 1.46, px = max(yPx, 0.004);
    float glass = smoothstep(0.055 - px, 0.055 + px, f) * smoothstep(0.07 - px, 0.07 + px, v);
    diffuseColor.rgb = mix(diffuseColor.rgb * 0.85, mix(vec3(0.010, 0.016, 0.021), vec3(0.008, 0.024, 0.022), smoothstep(0.72, 0.9, vYuv.y)), glass);
    yGloss = mix(0.3, 0.96, glass);
  } else if (yKind == 3) {
    // A container: corrugated between its posts and rails, doors at its after end, a line's lettering on its side.
    float len = vYard.w < 0.5 || vYard.w > 2.5 ? 12.19 : 2.438, tall = vYard.w > 2.5 ? 2.438 : 2.59;
    float u = vYuv.x, v = vYuv.y, pu = yPuv.x, far = smoothstep(0.05, 0.20, pu);
    float edge = min(min(u, len - u) - 0.13, min(v - 0.15, tall - v - 0.10));
    float panel = smoothstep(-0.012, 0.012 + pu, edge);
    vec3 paint = diffuseColor.rgb * (0.80 + 0.36 * yHash(yWho, 1.0));
    float grime = 0.64;
#ifdef SHIP_FULL
    grime = shpNoise(vec2(u * 1.7, v * 0.45) + yWho * 60.0);
#endif
    paint = mix(paint, vec3(dot(paint, vec3(0.33))), 0.10 + 0.16 * yHash(yWho, 2.0));
    if (vYard.w > 0.5 && vYard.w < 1.5) {
      // Two doors, four locking bars, their handles.
#ifdef SHIP_FULL
      float bars = 1.0;
      for (int i = 0; i < 4; i++) { float at = i == 0 ? 0.42 : i == 1 ? 0.92 : i == 2 ? 1.52 : 2.02; bars = min(bars, smoothstep(0.022, 0.03 + pu, abs(u - at))); }
      float gap = smoothstep(0.010, 0.02 + pu, abs(u - 1.219));
      float grips = step(abs(v - 1.05), 0.03) * step(abs(fract((u - 0.17) / 0.55) - 0.5), 0.32) * (1.0 - far);
      paint *= mix(1.0, 0.45 + 0.55 * gap, panel);
      paint = mix(mix(vec3(0.36, 0.38, 0.39), paint, bars), vec3(0.32), grips * panel);
      paint *= 0.94 + 0.08 * step(0.5, fract(v / 0.52)) * (1.0 - far);
#endif
    } else {
      float ph = fract(u / 0.278) - 0.5, rib = clamp((abs(ph) * 2.0 - 0.5) * 3.2, -1.0, 1.0);
      paint *= 1.0 + (0.14 * rib - 0.05) * panel * (1.0 - far);
      yTilt = (abs(rib) < 0.98 ? -sign(ph) : 0.0) * 0.62 * panel * (1.0 - far);
#ifdef SHIP_FULL
      if (vYard.w < 0.5) {
        // A word a metre high on some of them.
        int word = int(yHash(yWho, 6.0) * 7.99);
        float letters = word == 3 ? 6.0 : 5.0, wide = 0.86, from = yHash(yWho, 7.0) < 0.6 ? 0.8 : len - 0.8 - letters * wide;
        vec2 g = vec2((u - from) / wide, (v - 0.85) / 1.05);
        if (yHash(yWho, 3.0) > 0.66 && g.x > 0.0 && g.x < letters && g.y > 0.0 && g.y < 1.0) {
          // (Four looks across the pixel, so that thin strokes thin out far off instead of breaking up.)
          vec2 px = vec2(yPuv.x / wide, yPuv.y / 1.05) * 0.5;
          float on = 0.25 * (yLetter(word, g + px * vec2(-0.5, -0.5), letters) + yLetter(word, g + px * vec2(0.5, -0.5), letters) + yLetter(word, g + px * vec2(-0.5, 0.5), letters) + yLetter(word, g + px * vec2(0.5, 0.5), letters));
          float pale = step(0.16, dot(paint, vec3(0.33)));
          paint = mix(paint, mix(vec3(0.72), vec3(0.03, 0.05, 0.09), pale), on * 0.9);
        }
        float pale = step(0.16, dot(paint, vec3(0.33)));
        // Its number, top right.
        float id = step(len - 2.3, u) * step(u, len - 0.45) * step(2.12, v) * step(v, 2.28) * step(0.35, shpHash(vec2(floor(u / 0.085), yWho * 50.0)));
        paint = mix(paint, mix(vec3(0.7), vec3(0.05), pale), id * 0.8 * (1.0 - far));
      }
#endif
    }
    // The frame, its corner castings, dirt run down and rust along the lower rail.
    paint *= mix(0.80, 1.0, panel);
    float corner = step(min(u, len - u), 0.17) * step(min(v, tall - v), 0.12);
    paint = mix(paint, vec3(0.10, 0.10, 0.105), corner * 0.7 * (1.0 - far));
    paint *= 0.86 + 0.22 * grime;
#ifdef SHIP_FULL
    float rust = smoothstep(0.66, 0.92, shpNoise(vec2(u * 5.0, v * 2.2) + yWho * 23.0)) * (1.0 - smoothstep(0.0, 0.55, min(edge + 0.13, v))) * step(0.35, yHash(yWho, 8.0));
    paint = mix(paint, vec3(0.13, 0.055, 0.025), 0.65 * rust);
    if (vYard.w > 2.5) paint *= 0.80 + 0.25 * shpNoise(vec2(u, v) * 0.9 + yWho * 9.0);
#endif
    diffuseColor.rgb = paint;
    yGloss = 0.24;
  } else if (yKind == 6) {
    yGloss = 0.04;
#ifdef SHIP_FULL
  } else if (yKind == 0) {
    // Painted steelwork: rain and rust run down from its edges.
    float wall = 1.0 - smoothstep(0.3, 0.6, abs(vShpN.y)), run = shpNoise(vec2((vShp.x + vShp.z) * 2.6, vShp.y * 0.16));
    diffuseColor.rgb *= 1.0 - 0.07 * smoothstep(0.35, 1.0, run) * wall;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.22, 0.10, 0.045), 0.30 * wall * smoothstep(0.84, 0.98, shpNoise(vec2((vShp.x + vShp.z) * 3.7 + 31.0, vShp.y * 0.5))));
#endif
  }
  diffuseColor.rgb *= yAo;
`;

/* Its colour: seams, rust and the wet band on a hull; the grain and the wear of a painted deck. */
const STEEL = /* glsl */`
  float shpGloss = uShipOwn.w;
  float shpWet = 0.0;
#ifdef SHIP_FULL
  {
    float shpPx = max(length(fwidth(vShp)), 1e-4);
#ifdef SHIP_HULL
    float side = (1.0 - smoothstep(0.55, 0.8, abs(vShpN.y))) * SHIP_IS_HULL;
    float below = 1.0 - smoothstep(uShipOwn.x - 0.4, uShipOwn.x + 0.1, vShp.y);
    // Plates 2.4 m deep and 11 m long, their butts in line (a hull is put together from blocks): faint, as welds are.
    vec2 plate = vec2(vShp.z / 11.0, vShp.y / 2.4);
    vec2 edge = abs(fract(plate) - vec2(0.5)) - 0.5;
    float seam = 1.0 - smoothstep(0.012, 0.03 + shpPx * 1.2, min(-edge.x * 11.0, -edge.y * 2.4));
    diffuseColor.rgb *= 1.0 - 0.13 * seam * side * (1.0 - smoothstep(0.08, 0.35, shpPx));
    diffuseColor.rgb *= 0.97 + 0.06 * shpHash(floor(plate) + 7.0) * side;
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
    float flat_ = smoothstep(0.6, 0.9, abs(vShpN.y)) * SHIP_IS_DECK;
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
    float a = (shpNoise(vShp.zy * vec2(0.42, 0.9)) - 0.5) * SHIP_IS_HULL, b = (shpNoise(vShp.zy * vec2(1.25, 1.25) + 9.0) - 0.5) * SHIP_IS_HULL;
    normal = normalize(normal + (viewMatrix * vec4(0.0, 0.050 * a + 0.022 * b, 0.0, 0.0)).xyz + 0.016 * b * vec3(1.0, 0.0, 0.0));
  }
#endif
#ifdef SHIP_YARD
  normal = normalize(normal + normalize(vYT) * yTilt);
#endif
`;

const LIGHT = /* glsl */`
  vec3 shpN = inverseTransformDirection(normal, viewMatrix);
  {
    float up = 0.5 + 0.5 * shpN.y;
    totalEmissiveRadiance += diffuseColor.rgb * mix(uShipHorizon * vec3(0.13, 0.17, 0.20), uShipHorizon * 0.30, up) * smoothstep(0.05, 0.9, uShipDay) * SHIP_FILL;
    float night = 1.0 - smoothstep(0.15, 0.62, uShipDay);
    if (night > 0.0) {
#if defined(SHIP_YARD)
      float win = yLit, who = yHash(yWho, 9.0);
#elif defined(SHIP_HOUSE) && defined(USE_MAP)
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
  yard: { gloss: 0.42, def: '#define SHIP_YARD\n#define SHIP_HULL\n#define SHIP_DECK\n#define SHIP_IS_HULL (yKind == 1 ? 1.0 : 0.0)\n#define SHIP_IS_DECK (yKind == 4 ? 1.0 : 0.0)' },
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
      const built = part === 'yard';
      if (built) shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute vec4 aYard;\nvarying vec4 vYard;\nflat varying float vYSeed;\nvarying vec2 vYuv;\nvarying vec3 vYT;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvYard = aYard;\n\tvYSeed = aYard.z;\n\tvYuv = uv;\n\tvYT = normalMatrix * (abs(normal.z) > 0.7 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0));')
        // A window stands 25 mm proud of its wall: far off that is less than a depth step, so it is held four steps nearer.
        .replace('#include <project_vertex>', '#include <project_vertex>\n\tif (abs(aYard.x - 2.0) < 0.5) gl_Position.z -= 5e-7 * gl_Position.w;');
      shader.fragmentShader = `${lite ? '' : '#define SHIP_FULL\n'}${def.includes('SHIP_IS_HULL') ? def : `${def}\n#define SHIP_IS_HULL 1.0\n#define SHIP_IS_DECK 1.0`}\n#define SHIP_FILL ${entry || part === 'plain' ? '1.0' : '0.35'}\n${shader.fragmentShader}`
        .replace('void main() {', `${PARS}${built ? YARD_PARS : ''}\nvoid main() {`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${built ? YARD_PAINT : ''}${STEEL}${built ? '\tif (yGloss >= 0.0) shpGloss = yGloss;\n' : ''}`)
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
