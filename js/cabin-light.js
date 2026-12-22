/* The light in the wheelhouse (js/wheelhouse3d.js), worked out in the shader of whatever stands in it:

   · the sky through the windows, stronger near them and on what faces them, less under the console;
   · the sun through the panes: a patch on whatever its ray reaches through one, soft by the way it has come,
     with the mullions' shadows. It goes round as she turns, rolls with her, and climbs the after bulkhead as
     the sun goes down;
   · by night the two displays' glow on what is before them, and a red lamp over the chart table;
   · what each thing is made of (KIND): brushed steel, wood along its grain, rubber, leather, the deck's covering,
     its fine grain fading out where it would shimmer, and in what shines the windows' own reflection. The
     furniture's models bring their normal and roughness maps for it.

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

/** What a thing in the cabin is made of: its `aKind`. */
export const KIND = Object.freeze({ paint: 0, rubber: 1, steel: 2, wood: 3, leather: 4, deck: 5, plastic: 6, paper: 7, model: 8 });

const LIGHT_PARS = /* glsl */`
varying vec3 vCabP;
varying vec3 vCabN;
varying float vCabK;
uniform vec3 uCabHorizon;  // the sky outside, for what mirrors it
uniform vec3 uCabZenith;
uniform vec4 uCabStand[5]; // what stands on the deck: x, z, how far its shade reaches, how deep it is
uniform vec3 uCabSun;      // towards the sun, in the ship: +x port, +y up, +z ahead
uniform vec3 uCabSunCol;
uniform vec3 uCabSky;
uniform vec3 uCabGlow;     // the displays' light by night; x port (ECDIS), y starboard (radar), z the chart lamp
uniform vec4 uCabFront;    // the forward panes: z at eye height, rake (z a metre up), sill, head
uniform vec4 uCabSides;    // half breadth, the after bulkhead's z, the side panes' sill and head
uniform vec4 uCabDesk;     // the console: its top's height, its after edge's z, the displays' height and z
uniform vec4 uCabLamp;     // the chart lamp: place, reach
uniform float uCabBay;     // the forward panes' breadth

/* 1 where a ray that has come so many metres (way) passes between lo and hi: its edge is as soft as the sun is broad. */
float cabGap(float x, float lo, float hi, float way) {
  float s = 0.006 + 0.0065 * way;
  return smoothstep(lo - s, lo + s, x) * (1.0 - smoothstep(hi - s, hi + s, x));
}

/* Where the ray from p along L leaves the cabin: 1 through a pane … 0 into something. A rough mirror blurs its edges. */
float cabOut(vec3 p, vec3 L, float rough) {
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
  float way = t + rough * 30.0 * min(t, 2.5), open;
  if (t == tFront) {
    // Mullions half a bay either side of the middle, and every bay from there.
    float bay = abs(fract(h.x / uCabBay) - 0.5) * uCabBay;
    open = cabGap(h.y, uCabFront.z, uCabFront.w, way) * smoothstep(0.02, 0.05 + 0.0065 * way, bay);
  } else if (t == tSide) {
    // The sliding door abaft the beam is glazed above its waist; a post at each end of it.
    float post = min(abs(h.z - 1.06), min(abs(h.z + 0.84), abs(h.z + 1.94)));
    open = cabGap(h.y, h.z < -0.84 && h.z > -1.94 ? -0.61 : uCabSides.z, uCabSides.w, way) * smoothstep(0.03, 0.07 + 0.0065 * way, post);
  } else {
    float bay = abs(fract(h.x / (uCabSides.x * 0.4)) - 0.5) * uCabSides.x * 0.4;
    open = cabGap(h.y, uCabSides.z, uCabSides.w, way) * smoothstep(0.03, 0.06 + 0.0065 * way, bay);
  }
  // The console stands between the forward panes and the deck behind it.
  if (L.z > 1e-3 && p.z < uCabDesk.y) {
    float y = p.y + L.y * (uCabDesk.y - p.z) / L.z;
    open *= smoothstep(uCabDesk.x - 0.02 - rough * 0.2, uCabDesk.x + 0.03 + rough * 0.2, y);
  }
  return open;
}

float cabHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float cabNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(cabHash(i), cabHash(i + vec2(1.0, 0.0)), u.x), mix(cabHash(i + vec2(0.0, 1.0)), cabHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
/* A grain's share left at this distance: none where its cell is under a pixel. */
float cabFine(vec2 q) { vec2 w = fwidth(q); return 1.0 - smoothstep(0.35, 1.1, max(w.x, w.y)); }

/* The stuff of kind k at p: its colour, how its face lies, how it shines (x how sharp, y straight on, z as metal). */
vec3 cabStuff(float k, vec3 p, inout vec3 col, inout vec3 n) {
  vec3 a = abs(n);
  // Laid flat on the face it is on, along the longest way of what it mostly makes: athwartships, or up.
  vec2 q = a.y > 0.6 ? p.xz : a.x > 0.6 ? p.zy : p.xy;
  vec3 shine = vec3(0.30, 0.035, 0.0);
  if (k > 7.5) return shine;
  if (k > 6.5) return vec3(0.12, 0.03, 0.0);                       // paper
  if (k > 5.5) {                                                    // powder-coated and moulded plastic
    col *= 1.0 + 0.10 * (cabNoise(q * 420.0) - 0.5) * cabFine(q * 420.0);
    return vec3(0.52, 0.045, 0.0);
  }
  if (k > 4.5) {                                                    // the deck: flecked sheets, welded at the seams, worn
    vec2 f = q * 260.0;
    float fleck = cabNoise(f) * cabFine(f);
    col *= 0.94 + 0.20 * smoothstep(0.62, 0.9, fleck) - 0.12 * smoothstep(0.35, 0.1, fleck) * cabFine(f);
    vec2 seam = abs(fract(p.xz / vec2(1.52, 9.0) + vec2(0.5, 0.0)) - 0.5) * vec2(1.52, 9.0);
    col *= 1.0 - 0.32 * (1.0 - smoothstep(0.002, 0.005, min(seam.x, 1.0)));
    float worn = cabNoise(p.xz * 2.3) * 0.6 + cabNoise(p.xz * 6.1) * 0.4;
    col *= 0.93 + 0.13 * worn;
    return vec3(0.34 + 0.22 * worn, 0.03, 0.0);
  }
  if (k > 3.5) {                                                    // leather: a pebbled grain, its folds darker
    vec2 f = q * 310.0;
    float g = cabNoise(f), w = cabFine(f);
    n = normalize(n + (vec3(cabNoise(f + 3.7), g, cabNoise(f + 9.1)) - 0.5) * 0.05 * w);
    col *= 1.0 + 0.20 * (g - 0.5) * w;
    return vec3(0.24, 0.035, 0.0);
  }
  if (k > 2.5) {                                                    // wood: long wavering grain, and pores
    vec2 g = a.y > 0.6 ? p.zx : q.yx;
    float wave = cabNoise(vec2(g.x * 9.0, g.y * 0.9)) * 2.4 + cabNoise(vec2(g.x * 34.0, g.y * 2.0)) * 0.7;
    float ring = 0.5 + 0.5 * sin((g.x * 46.0 + wave * 3.2));
    vec2 f = vec2(g.x * 700.0, g.y * 26.0);
    float pore = smoothstep(0.72, 0.95, cabNoise(f)) * cabFine(f);
    col *= 0.80 + 0.30 * ring;
    col *= 1.0 - 0.35 * pore;
    return vec3(0.62, 0.045, 0.0);
  }
  if (k > 1.5) {                                                    // steel, brushed along its length
    vec2 f = a.y > 0.6 || a.z > 0.6 ? vec2(q.x * 5.0, q.y * 900.0) : vec2(q.x * 900.0, q.y * 5.0);
    float b = (cabNoise(f) - 0.5) * cabFine(f);
    col *= 1.0 + 0.22 * b;
    n = normalize(n + vec3(0.0, 0.10 * b, 0.10 * b));
    return vec3(0.72, 0.50, 1.0);
  }
  if (k > 0.5) {                                                    // rubber and matt black
    col *= 1.0 + 0.24 * (cabNoise(q * 330.0) - 0.5) * cabFine(q * 330.0);
    return vec3(0.26, 0.03, 0.0);
  }
  // Painted panels: the roller's orange peel, a little uneven with the years.
  vec2 f = q * 150.0;
  float w = cabFine(f);
  n = normalize(n + (vec3(cabNoise(f + 5.0), cabNoise(f), cabNoise(f + 11.0)) - 0.5) * 0.05 * w);
  col *= 0.975 + 0.05 * cabNoise(q * 1.7);
  return shine;
}

/* The sky through one side's panes: from so many metres off (way), onto a face so turned to it (turn: 1 square on). */
float cabPane(float way, float turn) { return (0.42 + 0.58 * turn) / (1.0 + way * way * 0.11); }

vec3 cabLight(vec3 p, vec3 n, vec3 col, vec3 shine) {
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
  outside = clamp(outside, 0.0, 1.0);
  // The furniture's shade on the deck round its foot.
  if (n.y > 0.8 && p.y < -1.58) {
    for (int i = 0; i < 5; i++) { float d = distance(p.xz, uCabStand[i].xy); sky *= 1.0 - uCabStand[i].w * smoothstep(uCabStand[i].z, uCabStand[i].z * 0.25, d); }
  }
  float facing = max(dot(n, uCabSun), 0.0), sun = 0.0;
  if (facing > 0.0 && uCabSunCol.r > 0.004) sun = mix(cabOut(p, uCabSun, 0.0), 1.0, outside);
  vec3 light = uCabSky * mix(sky, 1.05, outside) + uCabSunCol * facing * sun;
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
  // What it mirrors: out through a pane the sky or the sea, else the cabin; more of it the flatter it is looked along.
  vec3 I = normalize(p), R = reflect(I, n);
  float seen = clamp(-dot(I, n), 0.0, 1.0), rough = 1.0 - shine.x;
  float low = 1.0 - seen;
  float f = shine.y + (max(shine.x * 0.75, shine.y) - shine.y) * low * low * low * low * low;
  vec3 room = uCabSky * (0.16 + 0.14 * smoothstep(-0.2, 0.7, R.y));
  // (The horizon's own line is only for what is polished.)
  float over = smoothstep(-0.02 - 0.8 * rough, 0.02 + 0.8 * rough, R.y);
  vec3 view = mix(uCabHorizon * vec3(0.30, 0.38, 0.46), mix(uCabHorizon, uCabZenith, smoothstep(0.0, 0.7, R.y)), over);
  float through = outside > 0.5 ? 1.0 : cabOut(p, R, rough);
  vec3 mirrored = mix(room, view, through);
  float glint = pow(max(dot(R, uCabSun), 0.0), mix(6.0, 260.0, shine.x * shine.x)) * shine.x * sun;
  vec3 lit = col * light * (1.0 - shine.z * 0.62) * (1.0 - f * (1.0 - shine.z));
  return lit + mirrored * mix(vec3(f), col * 1.15, shine.z * 0.75) * mix(1.0, 0.8, shine.z) + uCabSunCol * glint * mix(0.35, 1.4, shine.z);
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
    uCabBay: { value: glass.bay },
    uCabHorizon: { value: new THREE.Color(0.4, 0.6, 0.77) },
    uCabZenith: { value: new THREE.Color(0.03, 0.21, 0.55) },
    uCabStand: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0.001, 0)) }
  };
}

/**
 * Lights a MeshBasicMaterial as something in the cabin of `uniforms`, and gives it the cabin's depth. `at` is the
 * matrix from the mesh's own frame to the cabin's (none: it is in it). `kind` is what it is made of (KIND), where its
 * geometry does not say (`aKind`). `maps`, for a textured model: { normalMap, roughnessMap } (metalness in blue).
 */
export function cabinLit(THREE, material, uniforms, at = null, { kind = null, maps = null } = {}) {
  const place = { value: at ?? new THREE.Matrix4() }, fine = maps?.normalMap && maps?.roughnessMap ? { uCabNormal: { value: maps.normalMap }, uCabRough: { value: maps.roughnessMap } } : null;
  cabinDepth(material);
  return patched(material, `cabin-light-2:${kind ?? ''}:${fine ? 1 : 0}`, (shader) => {
    Object.assign(shader.uniforms, uniforms, { uCabAt: place }, fine);
    // A basic material has a normal only where its environment asks for one.
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `uniform mat4 uCabAt;
${kind === null ? 'attribute float aKind;' : ''}
varying vec3 vCabP;
varying vec3 vCabN;
varying float vCabK;
void main() {`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
	vCabP = (uCabAt * vec4(transformed, 1.0)).xyz;
	vCabN = mat3(uCabAt) * normal;
	vCabK = ${kind === null ? 'aKind' : kind.toFixed(1)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `${LIGHT_PARS}
${fine ? 'uniform sampler2D uCabNormal;\nuniform sampler2D uCabRough;' : ''}
void main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
	vec3 cabN = normalize(vCabN);
	vec3 cabShine = cabStuff(floor(vCabK + 0.5), vCabP, diffuseColor.rgb, cabN);
${fine ? `	{
		// The model's own relief, on axes from how its picture lies on the screen.
		vec3 px = dFdx(vCabP), py = dFdy(vCabP);
		vec2 ux = dFdx(vMapUv), uy = dFdy(vMapUv);
		vec3 T = cross(py, cabN) * ux.x + cross(cabN, px) * uy.x, B = cross(py, cabN) * ux.y + cross(cabN, px) * uy.y;
		float k = inversesqrt(max(1e-20, max(dot(T, T), dot(B, B))));
		vec3 m = texture2D(uCabNormal, vMapUv).xyz * 2.0 - 1.0;
		cabN = normalize(T * k * m.x + B * k * m.y + cabN * max(m.z, 0.2));
		vec3 rm = texture2D(uCabRough, vMapUv).xyz;
		cabShine = vec3(clamp(1.05 - rm.g, 0.1, 0.85), 0.04, rm.b);
	}` : ''}
	diffuseColor.rgb = cabLight(vCabP, cabN, diffuseColor.rgb, cabShine);`);
  });
}

/**
 * A box w × h × d m with its edges rounded over (`r` m, less on a thin one), 44 triangles, its normals turning
 * smoothly over them; a plain one where it is too thin for that.
 */
export function roundedBox(THREE, w, h, d, r = 0.007) {
  const half = [w / 2, h / 2, d / 2], k = Math.min(r, 0.28 * Math.min(w, h, d));
  if (k < 0.0012) return new THREE.BoxGeometry(w, h, d);
  const pos = [], nor = [], idx = [], at = (c, axis) => c * 3 + axis, sign = (c, axis) => (c >> axis & 1 ? 1 : -1);
  for (let c = 0; c < 8; c++) for (let a = 0; a < 3; a++) for (let i = 0; i < 3; i++) { pos.push(sign(c, i) * (half[i] - (i === a ? 0 : k))); nor.push(i === a ? sign(c, i) : 0); }
  /** A polygon by its corners, wound so that it faces the way `out` says. */
  const face = (v, out) => {
    const p = v.slice(0, 3).map((j) => pos.slice(j * 3, j * 3 + 3)), u = p[1].map((x, i) => x - p[0][i]), q = p[2].map((x, i) => x - p[0][i]);
    const n = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
    const f = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] > 0 ? v : [...v].reverse();
    for (let i = 2; i < f.length; i++) idx.push(f[0], f[i - 1], f[i]);
  };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, e = (a + 2) % 3, bit = (x, y, z) => (x << a) | (y << b) | (z << e);
    for (const s of [0, 1]) {
      const n = [0, 0, 0]; n[a] = s * 2 - 1;
      face([bit(s, 0, 0), bit(s, 1, 0), bit(s, 1, 1), bit(s, 0, 1)].map((c) => at(c, a)), n);
      // The edge it shares with the next axis's face.
      for (const t of [0, 1]) { const m = [...n]; m[b] = t * 2 - 1; face([at(bit(s, t, 0), a), at(bit(s, t, 1), a), at(bit(s, t, 1), b), at(bit(s, t, 0), b)], m); }
    }
  }
  for (let c = 0; c < 8; c++) face([at(c, 0), at(c, 1), at(c, 2)], [sign(c, 0), sign(c, 1), sign(c, 2)]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}
