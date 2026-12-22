/* The light in the wheelhouse (js/wheelhouse3d.js), worked out in the shader of whatever stands in it:

   · the sky through the windows, stronger near them and on what faces them, less under the console;
   · the sun through the panes: a patch on whatever its ray reaches through one, soft by the way it has come,
     with the mullions' shadows. It goes round as she turns, rolls with her, and climbs the after bulkhead as
     the sun goes down;
   · by night the two displays' glow on what is before them, and a red lamp over the chart table.

   No lamp, no shadow map and no draw call: the windows are the cabin's own (`panes`), so where a ray leaves it
   is a line of arithmetic. In Lite FX the light is baked into the paint instead (js/wheelhouse3d.js).

   Also the cabin's depth: the camera shows nothing nearer than its near plane, 1 m on a voyage, which cut the
   chairs and the steering stand open beside her. What stands in the cabin has a near plane of its own at 0.1 m,
   in the nearest part of the depth range, in front of everything outside.

   Free of the DOM and of THREE at load. */

/**
 * The cabin's near plane (m), and how much of the depth range is its own: what the voyage's camera has within 1.1 m,
 * so that her own hull under the deck of a small wheelhouse stays under it.
 */
export const CABIN_DEPTH = Object.freeze({ near: 0.1, share: 0.1, key: 'cabin-depth-1' });

// Affine in the clip space's w (the distance ahead), so it interpolates and clips as any projection does.
const DEPTH = /* glsl */`
  if (projectionMatrix[2][3] == -1.0) {
    gl_Position.z = gl_Position.w * ${(2 * CABIN_DEPTH.share - 1).toFixed(4)} - ${(2 * CABIN_DEPTH.near * CABIN_DEPTH.share).toFixed(4)};
  }
`;

/** `src` (a vertex shader or a built-in's template) with the cabin's depth at the end of main. */
export function cabinDepthShader(src) {
  const at = src.lastIndexOf('}');
  if (at < 0 || !/gl_Position\s*=|#include\s*<project_vertex>/.test(src)) throw new Error('cabin depth: no vertex position to set');
  return src.slice(0, at) + DEPTH + src.slice(at);
}

/** Adds `patch(shader)` to a built-in material, under the program key `key`. Returns the material. */
function patched(material, key, patch) {
  const before = material.onBeforeCompile, own = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : null;
  const had = own ? () => own.call(material) : () => (before ? before.toString() : '');
  material.onBeforeCompile = (shader, renderer) => { before?.call(material, shader, renderer); patch(shader); };
  material.customProgramCacheKey = () => `${had()}|${key}`;
  material.needsUpdate = true;
  return material;
}

/** Gives something in the cabin its depth. Once a material. */
export function cabinDepth(material) {
  if (material.userData.cabinDepth) return material;
  material.userData.cabinDepth = true;
  return patched(material, CABIN_DEPTH.key, (shader) => { shader.vertexShader = cabinDepthShader(shader.vertexShader); });
}

const LIGHT_PARS = /* glsl */`
varying vec3 vCabP;
varying vec3 vCabN;
uniform vec3 uCabSun;      // towards the sun, in the ship: +x port, +y up, +z ahead
uniform vec3 uCabSunCol;
uniform vec3 uCabSky;
uniform vec3 uCabGlow;     // the displays' light by night; x port (ECDIS), y starboard (radar), z the chart lamp
uniform vec4 uCabFront;    // the forward panes: z at eye height, rake (z a metre up), sill, head
uniform vec4 uCabSides;    // half breadth, the after bulkhead's z, the side panes' sill and head
uniform vec4 uCabDesk;     // the console: its top's height, its after edge's z, the displays' height and z
uniform vec4 uCabLamp;     // the chart lamp: place, reach
uniform float uCabBay;     // the forward panes' breadth

/* 1 where a ray that has come \`way\` metres passes between lo and hi: its edge is as soft as the sun is broad. */
float cabGap(float x, float lo, float hi, float way) {
  float s = 0.006 + 0.0065 * way;
  return smoothstep(lo - s, lo + s, x) * (1.0 - smoothstep(hi - s, hi + s, x));
}

/* How much of the sun comes in through a pane onto p. */
float cabSun(vec3 p, vec3 L) {
  float far = 1e3;
  float across = L.z - L.y * uCabFront.y;
  float tFront = across > 1e-3 ? (uCabFront.x + p.y * uCabFront.y - p.z) / across : far;
  float tSide = abs(L.x) > 1e-3 ? (sign(L.x) * uCabSides.x - p.x) / L.x : far;
  float tAft = L.z < -1e-3 ? (uCabSides.y - p.z) / L.z : far;
  tFront = tFront < 0.0 ? far : tFront;
  tSide = tSide < 0.0 ? far : tSide;
  tAft = tAft < 0.0 ? far : tAft;
  float t = min(tFront, min(tSide, tAft));
  if (t >= far) return 0.0;
  vec3 h = p + L * t;
  float open;
  if (t == tFront) {
    // Mullions half a bay either side of the middle, and every bay from there.
    float bay = abs(fract(h.x / uCabBay) - 0.5) * uCabBay;
    open = cabGap(h.y, uCabFront.z, uCabFront.w, t) * smoothstep(0.02, 0.05 + 0.0065 * t, bay);
  } else if (t == tSide) {
    // The sliding door abaft the beam is glazed above its waist; a post at each end of it.
    float post = min(abs(h.z - 1.06), min(abs(h.z + 0.84), abs(h.z + 1.94)));
    open = cabGap(h.y, h.z < -0.84 && h.z > -1.94 ? -0.61 : uCabSides.z, uCabSides.w, t) * smoothstep(0.03, 0.07 + 0.0065 * t, post);
  } else {
    float bay = abs(fract(h.x / (uCabSides.x * 0.4)) - 0.5) * uCabSides.x * 0.4;
    open = cabGap(h.y, uCabSides.z, uCabSides.w, t) * smoothstep(0.03, 0.06 + 0.0065 * t, bay);
  }
  // The console stands between the forward panes and the deck behind it.
  if (L.z > 1e-3 && p.z < uCabDesk.y) {
    float y = p.y + L.y * (uCabDesk.y - p.z) / L.z;
    open *= smoothstep(uCabDesk.x - 0.02, uCabDesk.x + 0.03, y);
  }
  return open;
}

/* The sky through one side's panes: from \`way\` metres off, onto a face turned \`turn\` to it (1 square on). */
float cabPane(float way, float turn) { return (0.42 + 0.58 * turn) / (1.0 + way * way * 0.11); }

vec3 cabLight(vec3 p, vec3 n) {
  // Out on the open wing it is the day itself.
  float outside = smoothstep(uCabSides.x + 0.02, uCabSides.x + 0.08, abs(p.x)) + smoothstep(0.0, 0.1, p.z - uCabFront.x - p.y * uCabFront.y - 0.1);
  float down = clamp(-0.55 - p.y, 0.0, 1.0);
  float sky = 0.62 * cabPane(max(0.0, uCabFront.x - p.z), max(n.z, 0.0))
    + 0.34 * cabPane(max(0.0, uCabSides.x - p.x), max(n.x, 0.0)) + 0.34 * cabPane(max(0.0, uCabSides.x + p.x), max(-n.x, 0.0))
    + 0.30 * cabPane(max(0.0, p.z - uCabSides.y), max(-n.z, 0.0));
  // Up from the sea onto the deckhead, down from the sky onto the deck; dim in the corners and under the console.
  sky *= 0.80 + 0.26 * n.y * n.y;
  sky *= 1.0 - 0.45 * smoothstep(0.35, 0.0, p.y + 1.65) * (1.0 - max(n.y, 0.0));
  float under = smoothstep(uCabDesk.y - 0.5, uCabDesk.y + 0.1, p.z) * smoothstep(uCabDesk.x, uCabDesk.x - 0.25, p.y);
  sky *= 1.0 - 0.60 * under;
  sky *= 1.0 - 0.22 * down;
  float facing = max(dot(n, uCabSun), 0.0);
  vec3 light = uCabSky * mix(sky, 1.05, clamp(outside, 0.0, 1.0));
  if (facing > 0.0 && uCabSunCol.r > 0.004) light += uCabSunCol * facing * mix(cabSun(p, uCabSun), 1.0, clamp(outside, 0.0, 1.0));
  if (uCabGlow.x > 0.0) {
    // The displays look up and aft; each lights the hands, the chairs and the deckhead before it.
    vec3 face = normalize(vec3(0.0, 0.70, -0.72));
    for (int i = 0; i < 2; i++) {
      vec3 v = vec3(i == 0 ? 0.94 : -0.94, uCabDesk.z, uCabDesk.w) - p;
      float d2 = dot(v, v);
      vec3 u = v / sqrt(d2);
      float g = max(dot(face, -u), 0.0) * max(dot(n, u), 0.0) / (0.12 + d2);
      light += (i == 0 ? vec3(0.42, 0.62, 1.0) * uCabGlow.x : vec3(1.0, 0.66, 0.25) * uCabGlow.y) * g;
    }
    vec3 v = uCabLamp.xyz - p;
    float d2 = dot(v, v);
    light += vec3(1.0, 0.10, 0.03) * uCabGlow.z * max(dot(n, v / sqrt(d2)), 0.0) * smoothstep(0.45, 0.85, v.y / sqrt(d2)) / (0.08 + d2);
  }
  return light;
}
`;

/** The light's values, shared by everything in one cabin. `panes` is what buildWheelhouse returns as `glass`. */
export function cabinUniforms(THREE, { glass, aft, sill = -0.84, head = 0.62, desk = [-0.85, 1.15, -0.67, 1.5], lamp = [0, -0.2, 0, 0] }) {
  return {
    uCabSun: { value: new THREE.Vector3(0, 1, 0) },
    uCabSunCol: { value: new THREE.Color(0, 0, 0) },
    uCabSky: { value: new THREE.Color(1, 1, 1) },
    uCabGlow: { value: new THREE.Vector3() },
    uCabFront: { value: new THREE.Vector4(glass.z, glass.rake, glass.bottom, Math.min(glass.top, 0.62)) },
    uCabSides: { value: new THREE.Vector4(glass.halfW, -aft, sill, head) },
    uCabDesk: { value: new THREE.Vector4(...desk) },
    uCabLamp: { value: new THREE.Vector4(...lamp) },
    uCabBay: { value: glass.bay }
  };
}

/**
 * Lights a MeshBasicMaterial as something in the cabin of `uniforms`, and gives it the cabin's depth. `at` is the
 * matrix from the mesh's own frame to the cabin's (none: it is in it). What a material's `userData.lit` says shines
 * by itself (a colour, or its map with `litMap`) is added on top.
 */
export function cabinLit(THREE, material, uniforms, at = null) {
  const place = { value: at ?? new THREE.Matrix4() };
  cabinDepth(material);
  return patched(material, 'cabin-light-1', (shader) => {
    Object.assign(shader.uniforms, uniforms, { uCabAt: place });
    // A basic material has a normal only where its environment asks for one.
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform mat4 uCabAt;\nvarying vec3 vCabP;\nvarying vec3 vCabN;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvCabP = (uCabAt * vec4(transformed, 1.0)).xyz;\n\tvCabN = mat3(uCabAt) * normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${LIGHT_PARS}\nvoid main() {`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= cabLight(vCabP, normalize(vCabN));');
  });
}
