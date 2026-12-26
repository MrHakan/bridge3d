/* ==========================================================================
   Bridge 3D — 3D weather visuals (rain, bridge glass, whitecaps, bow spray)
   --------------------------------------------------------------------------
   Adds atmospheric and sea-state weather layers to the bridge window without
   modifying colreg3d's locked scene.js:
     1. Sky darkening & far-water dulling in rain (plus cloud-cover boost).
     2. Wind-slanted 3D rain streaks around the camera (GPU-wrapped volume).
     3. Wind-oriented breaking whitecaps conforming to the 4-wave sea surface,
        masked against the seabed texture so none appear on land.
     4. Own-ship bow spray plumes triggered when pitching into rough seas.
     5. Bridge window wet glass with running drops and synchronized wiper
        sweeps (static wet glass under prefers-reduced-motion: reduce).

   All geometry, textures and scratch vectors are built once. The per-frame
   update path performs zero allocations and respects Lite FX (`lite`).
   Scene frame: x = −east, y = up, z = north.
   ========================================================================== */

import { mulberry32, KN } from './colreg/sim-core.js';
import { SEA_WAVES_GLSL, syncWaveVectors } from './sea-waves.js';
import { SEA_DRAWN } from './sea-short.js';

const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wrapMod = (v, m) => ((v % m) + m) % m;

/* ── Shared GLSL wave height & seabed depth (matches colreg/scene.js) ──── */

// The sea's height for the veil and the spray: js/sea-waves.js's live components (uSeaWaves).
const WAVE_HEIGHT_GLSL = SEA_WAVES_GLSL;

const SEABED_DEPTH_GLSL = /* glsl */`
  uniform sampler2D uSeabed;
  uniform vec4 uSeabedBox;
  float seabedDepth(vec2 xz) {
    if (uSeabedBox.x > uSeabedBox.z) return 60.0;
    vec2 uv = (xz - uSeabedBox.xy) / (uSeabedBox.zw - uSeabedBox.xy);
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 60.0;
    return 30.0 - texture2D(uSeabed, uv).r * 40.0;
  }
`;

/* ── Procedural textures (built once at startup) ───────────────────────── */

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function vnoise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}

function fbm2(x, y, octaves = 4) {
  let s = 0, a = 0.5, px = x, py = y;
  for (let i = 0; i < octaves; i++) {
    s += a * vnoise2(px, py);
    px = px * 2.03 + 11.7;
    py = py * 2.03 + 7.3;
    a *= 0.5;
  }
  return s;
}

/**
 * Wind-oriented whitecap foam texture (R = crest + wind-streaked foam shape,
 * G = fine cellular lace used for smooth erosion as each whitecap ages).
 * UV convention: u = across wind (0..1), v = along wind (0 = upwind crest, 1 = downwind tail).
 */
function makeWhitecapTexture(THREE, lite) {
  const S = lite ? 64 : 128;
  const data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) {
    const v = (j + 0.5) / S;
    for (let i = 0; i < S; i++) {
      const u = (i + 0.5) / S;
      const du = (u - 0.5) * 2; // -1 .. +1 across wind
      // Irregular ragged breaking crest line leaning back toward the tips.
      const jag = (vnoise2(u * 7.5 + 1.2, 2.4) - 0.5) * 0.18 + (vnoise2(u * 16.0, 5.1) - 0.5) * 0.08;
      const crestLine = 0.25 + 0.14 * du * du + jag;
      const edgeU = 1 - smoothstep(0.45, 0.98, Math.abs(du));
      const edgeV = smoothstep(0.02, 0.15, v) * (1 - smoothstep(0.72, 0.99, v));

      const streaks = fbm2(u * 18 + 2.1, v * 3.4 + 1.3, 4);
      const fine = fbm2(u * 26 + 9.4, v * 22 + 4.7, 4);
      const micro = vnoise2(u * 42 + 3.1, v * 36 + 6.8);

      // Broken frothy breaking crest (varied density, never a flat solid oval).
      const dvCrest = (v - crestLine) / (0.075 + 0.055 * fine);
      const lipShape = Math.exp(-dvCrest * dvCrest) * (1 - smoothstep(0.42, 0.94, Math.abs(du)));
      const lip = lipShape * smoothstep(0.18, 0.82, fine * 0.72 + micro * 0.35);

      // Lacy wind-aligned foam filaments trailing behind the crest with open water gaps.
      const behind = smoothstep(crestLine - 0.02, crestLine + 0.09, v) * (1 - smoothstep(0.35, 0.96, v));
      const web = streaks * 0.58 + fine * 0.42;
      const tail = behind * smoothstep(0.38, 0.78, web) * (0.45 + 0.55 * micro) * 0.72;

      const body = clamp((lip * 0.92 + tail) * edgeU * edgeV, 0, 1);
      const lace = clamp(fine * 0.55 + streaks * 0.25 + micro * 0.20, 0, 1);
      const idx = (j * S + i) * 4;
      data[idx] = Math.round(body * 255);
      data[idx + 1] = Math.round(lace * 255);
      data[idx + 2] = Math.round(clamp(lip * edgeU, 0, 1) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Irregular sea-spray plume texture (clustered mist droplets, soft edges). */
function makeSprayTexture(THREE) {
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) {
    const ny = ((j + 0.5) / S) * 2 - 1;
    for (let i = 0; i < S; i++) {
      const nx = ((i + 0.5) / S) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const falloff = 1 - smoothstep(0.18, 0.98, r);
      const n1 = fbm2((nx + 1.5) * 3.6, (ny + 1.5) * 3.6, 3);
      const n2 = fbm2((nx + 4.2) * 8.5, (ny + 2.1) * 8.5, 3);
      const droplets = smoothstep(0.46, 0.82, n2) * 0.55;
      const mist = falloff * (0.42 + 0.58 * n1);
      const a = clamp((mist + droplets * falloff) * (1 - smoothstep(0.7, 1.0, r)), 0, 1);
      const idx = (j * S + i) * 4;
      data[idx] = data[idx + 1] = data[idx + 2] = 255;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/* ── Layer 1: Storm sky darkening & far-water dulling ──────────────────── */

function createSkyAndWaterVeil(THREE, lite, fallbackSeabed) {
  const group = new THREE.Group();
  group.name = 'weather-atmosphere';

  // Brooding overcast dome rendered behind terrain/ships/water (radius 24 km < sky 28.6 km).
  const stormGeo = new THREE.SphereGeometry(24000, lite ? 16 : 22, lite ? 10 : 14);
  const stormUniforms = {
    uTime: { value: 0 },
    uRain: { value: 0 },
    uDayMix: { value: 0 },
    uHaze: { value: 0 },
    uFogColor: { value: new THREE.Color(0x060d18) },
    uLite: { value: lite ? 1 : 0 }
  };
  const stormMat = new THREE.ShaderMaterial({
    uniforms: stormUniforms,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uTime;
      uniform float uRain;
      uniform float uDayMix;
      uniform float uHaze;
      uniform vec3 uFogColor;
      uniform float uLite;
      varying vec3 vDir;

      float hash12(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
                   mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        vec3 d = normalize(vDir);
        if (d.y <= -0.01) discard;
        // Smooth blend from horizon up into heavy storm cloud deck (covers bridge-window elevation band).
        float skyMask = smoothstep(-0.005, 0.10, d.y);
        float cloudVar = 0.5;
        if (uLite < 0.5) {
          vec2 uv = d.xz / (d.y + 0.20) * 1.15 + vec2(uTime * 0.008, uTime * 0.003);
          float n1 = vnoise(uv);
          float n2 = vnoise(uv * 2.3 + vec2(5.4, 3.1));
          cloudVar = n1 * 0.62 + n2 * 0.38;
        }
        vec3 dayDark = mix(vec3(0.14, 0.18, 0.23), vec3(0.29, 0.34, 0.40), cloudVar);
        vec3 nightDark = mix(vec3(0.010, 0.015, 0.025), vec3(0.024, 0.034, 0.052), cloudVar);
        vec3 stormCol = mix(nightDark, dayDark, uDayMix);
        // Never lighter than the fog the land fades into: at night the rain would lighten the sky and
        // land beyond the visual range would stand out against it.
        stormCol = min(stormCol, uFogColor * 1.1);
        // Slightly darkened mist near the horizon line so sky meets sea smoothly.
        stormCol = mix(uFogColor * mix(0.84, 0.58, uDayMix), stormCol, smoothstep(0.01, 0.18, d.y));
        // Heavy rain darkens the sky clearly; thick fog softens contrast.
        float fogSoft = 1.0 - smoothstep(0.85, 1.0, uHaze) * 0.45;
        float strength = smoothstep(0.10, 1.0, uRain);
        float alpha = skyMask * (0.20 + 0.52 * strength) * smoothstep(0.0, 0.30, uRain) * fogSoft;
        gl_FragColor = vec4(stormCol, alpha);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false
  });
  const stormDome = new THREE.Mesh(stormGeo, stormMat);
  stormDome.frustumCulled = false;
  // Before the additive lamps (renderOrder 0, no depth write), so it does not dim them against the sky.
  stormDome.renderOrder = -1;
  stormDome.visible = false;
  group.add(stormDome);

  // Far-water dulling veil: conforms to sea waves and softens far water glare in rain.
  const segR = lite ? 16 : 24;
  const segD = lite ? 8 : 14;
  const veilGeo = buildPolarDiscGeometry(THREE, 45, 2800, segR, segD);
  const veilUniforms = {
    uTime: { value: 0 },
    uChop: { value: 1 },
    uSeaWaves: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uRain: { value: 0 },
    uDayMix: { value: 0 },
    uFogNear: { value: 1500 },
    uFogFar: { value: 14000 },
    uFogColor: { value: new THREE.Color(0x060d18) },
    uCamXZ: { value: new THREE.Vector2() },
    uLite: { value: lite ? 1 : 0 },
    uSeabed: { value: fallbackSeabed },
    uSeabedBox: { value: new THREE.Vector4(1, 0, 0, 0) }
  };
  const veilMat = new THREE.ShaderMaterial({
    uniforms: veilUniforms,
    vertexShader: /* glsl */`
      uniform float uTime;
      uniform float uChop;
      uniform vec2 uCamXZ;
      uniform float uLite;
      varying vec2 vWorldXZ;
      varying float vDist;
      ${WAVE_HEIGHT_GLSL}
      void main() {
        vec2 wxz = position.xz + uCamXZ;
        float dist = length(position.xz);
        float wy = seaWaveHeight(wxz, uCamXZ, uTime, uChop, uLite);
        // Tiny upward bias avoids depth-fighting with the water grid while staying beneath ships.
        vec3 wpos = vec3(wxz.x, wy + 0.14 + dist * 0.00055, wxz.y);
        vWorldXZ = wxz;
        vDist = length(wpos - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * vec4(wpos, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uRain;
      uniform float uDayMix;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform vec3 uFogColor;
      varying vec2 vWorldXZ;
      varying float vDist;
      ${SEABED_DEPTH_GLSL}
      void main() {
        float depth = seabedDepth(vWorldXZ);
        float waterMask = smoothstep(0.5, 4.0, depth);
        if (waterMask <= 0.005) discard;
        float nearIn = smoothstep(55.0, 210.0, vDist);
        float farOut = 1.0 - smoothstep(min(uFogFar * 0.96, 2500.0), min(uFogFar * 1.05, 2800.0), vDist);
        float fogMix = smoothstep(uFogNear, uFogFar, vDist);
        vec3 dullCol = mix(vec3(0.022, 0.032, 0.046), vec3(0.24, 0.30, 0.36), uDayMix);
        dullCol = mix(dullCol, uFogColor * mix(0.92, 0.78, uDayMix), fogMix * 0.80);
        float alpha = waterMask * nearIn * farOut * smoothstep(0.12, 1.0, uRain) * mix(0.24, 0.44, uDayMix);
        gl_FragColor = vec4(dullCol, alpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    fog: false
  });
  const waterVeil = new THREE.Mesh(veilGeo, veilMat);
  waterVeil.frustumCulled = false;
  waterVeil.renderOrder = 2;
  waterVeil.visible = false;
  group.add(waterVeil);

  return {
    group,
    setSeabed(seabed) {
      if (!seabed) {
        veilUniforms.uSeabed.value = fallbackSeabed;
        veilUniforms.uSeabedBox.value.set(1, 0, 0, 0);
        return;
      }
      veilUniforms.uSeabed.value = seabed.texture;
      veilUniforms.uSeabedBox.value.set(seabed.x0, seabed.z0, seabed.x1, seabed.z1);
    },
    update(info, camPos, fogColor) {
      const show = info.rain > 0.01;
      stormDome.visible = show;
      // (The sea of Full FX dulls itself in rain: js/sea3d.js.)
      waterVeil.visible = show && info.rain > 0.15 && !SEA_DRAWN.fine;
      if (!show) return;
      stormDome.position.copy(camPos);
      stormUniforms.uTime.value = info.elapsed;
      stormUniforms.uRain.value = info.rain;
      stormUniforms.uDayMix.value = info.dayMix;
      stormUniforms.uHaze.value = info.haze;
      stormUniforms.uFogColor.value.copy(fogColor);

      if (waterVeil.visible) {
        veilUniforms.uTime.value = info.elapsed;
        veilUniforms.uChop.value = info.chop;
        syncWaveVectors(veilUniforms.uSeaWaves.value);
        veilUniforms.uRain.value = info.rain;
        veilUniforms.uDayMix.value = info.dayMix;
        veilUniforms.uFogNear.value = info.fogNear;
        veilUniforms.uFogFar.value = info.fogFar;
        veilUniforms.uFogColor.value.copy(fogColor);
        veilUniforms.uCamXZ.value.set(camPos.x, camPos.z);
      }
    },
    dispose() {
      group.removeFromParent();
      stormGeo.dispose();
      stormMat.dispose();
      veilGeo.dispose();
      veilMat.dispose();
    }
  };
}

/** Polar ring disc in XZ with exponential radial spacing (dense near camera, sparse far). */
function buildPolarDiscGeometry(THREE, rMin, rMax, angSegs, radSegs) {
  const verts = [];
  const indices = [];
  for (let ir = 0; ir <= radSegs; ir++) {
    const t = ir / radSegs;
    const r = rMin * Math.pow(rMax / rMin, t);
    for (let ia = 0; ia <= angSegs; ia++) {
      const a = (ia / angSegs) * Math.PI * 2;
      verts.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
  }
  const stride = angSegs + 1;
  for (let ir = 0; ir < radSegs; ir++) {
    for (let ia = 0; ia < angSegs; ia++) {
      const a = ir * stride + ia;
      const b = a + 1;
      const c = (ir + 1) * stride + ia;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  return geo;
}

/* ── Layer 2: 3D wind-slanted rain streaks (GPU-wrapped camera volume) ─── */

/** A rain shell's phase in its box (0–1 per axis): its travel less the camera's position, wrapped in doubles. */
export const rainPhase = (out, travel, camPos, box) => out.set(wrapMod(travel.x - camPos.x, box.x) / box.x,
  wrapMod(travel.y - camPos.y, box.y) / box.y, wrapMod(travel.z - camPos.z, box.z) / box.z);

/**
 * Rain streaks in two shells round the camera. Drawn camera-relative: with the frame's render offset the
 * camera can be hundreds of kilometres from the scene's origin, where a float32 is a few centimetres coarse
 * and a near streak is narrower than that. The shells' phase (their travel less the camera's position, over
 * the box) is wrapped here in doubles for the same reason. Exported for tests.
 */
export function createRainLayer(THREE, lite) {
  const count = lite ? 720 : 2800;
  const nearFrac = lite ? 0.70 : 0.62;
  const rng = mulberry32(0x52a14f03);

  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.attributes.position = base.attributes.position;
  geo.attributes.uv = base.attributes.uv;
  base.dispose();

  const origins = new Float32Array(count * 3);
  const params = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    origins[i * 3] = rng();
    origins[i * 3 + 1] = rng();
    origins[i * 3 + 2] = rng();
    // Interleave near and mid shells so changing instanceCount scales both evenly.
    const isMid = rng() >= nearFrac ? 1 : 0;
    params[i * 4] = isMid;
    params[i * 4 + 1] = 0.8 + rng() * 0.4;       // speed phase variation
    params[i * 4 + 2] = 0.72 + rng() * 0.65;     // streak length variation
    params[i * 4 + 3] = 0.55 + rng() * 0.45;     // brightness variation
  }
  geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origins, 3));
  geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 4));
  geo.instanceCount = 0;

  const BOX_NEAR = new THREE.Vector3(30, 18, 30);
  const BOX_MID = new THREE.Vector3(88, 38, 88);
  const travelNear = new THREE.Vector3();
  const travelMid = new THREE.Vector3();
  const rainVel = new THREE.Vector3(0, -16, 0);

  const uniforms = {
    uCamPos: { value: new THREE.Vector3() },
    uRainVel: { value: rainVel },
    uPhaseNear: { value: new THREE.Vector3() },
    uPhaseMid: { value: new THREE.Vector3() },
    uBoxNear: { value: BOX_NEAR },
    uBoxMid: { value: BOX_MID },
    uRain: { value: 0 },
    uDayMix: { value: 0 },
    uFogNear: { value: 1500 },
    uFogFar: { value: 14000 },
    uFogColor: { value: new THREE.Color(0x060d18) },
    uPixelScale: { value: 0.001 },
    uFovScale: { value: 1 }
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec3 aOrigin;
      attribute vec4 aParams; // x: shell (0 near, 1 mid), y: phase, z: lenScale, w: bright

      uniform vec3 uCamPos;
      uniform vec3 uRainVel;
      uniform vec3 uPhaseNear; // fract((travel - camera) / box), from JS
      uniform vec3 uPhaseMid;
      uniform vec3 uBoxNear;
      uniform vec3 uBoxMid;
      uniform float uRain;
      uniform float uDayMix;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uPixelScale;
      uniform float uFovScale;

      varying vec2 vUv;
      varying float vAlpha;
      varying float vFog;

      void main() {
        vUv = uv;
        float isMid = aParams.x;
        vec3 box = mix(uBoxNear, uBoxMid, isMid);
        vec3 rel = fract(aOrigin + mix(uPhaseNear, uPhaseMid, isMid)) - 0.5;
        // From the camera: small numbers wherever the camera is.
        vec3 offset = rel * box;
        float centerY = uCamPos.y + offset.y;

        vec3 toCam = -offset;
        float dist = length(toCam);
        vec3 viewDir = toCam / max(0.001, dist);
        vec3 streakDir = normalize(uRainVel);
        vec3 sideRaw = cross(viewDir, streakDir);
        float sideLen = length(sideRaw);
        vec3 side = sideLen > 0.001 ? (sideRaw / sideLen) : vec3(1.0, 0.0, 0.0);

        float len = mix(1.15, 2.75, isMid) * mix(0.68, 1.42, uRain) * aParams.z;
        float worldW = mix(0.018, 0.040, isMid) * mix(0.88, 1.22, uRain) * uFovScale;
        float screenW = min(dist * uPixelScale * 1.75, mix(0.075, 0.16, isMid) * uFovScale);
        float w = max(worldW, screenW);

        vec3 rpos = offset + side * (position.x * w) + streakDir * (position.y * len);

        float nearFade = isMid < 0.5
          ? smoothstep(2.6, 5.8, dist)
          : smoothstep(10.0, 22.0, dist);
        float boxEdge = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
        float boxFade = 1.0 - smoothstep(0.32, 0.49, boxEdge);
        float seaFade = smoothstep(-0.4, 1.8, centerY);
        float fogAmt = smoothstep(uFogNear * 0.25, uFogFar * 0.85, dist);

        float dayAlpha = mix(0.28, 0.56, uRain) * mix(1.0, 0.66, isMid);
        float nightAlpha = mix(0.18, 0.36, uRain) * mix(1.0, 0.60, isMid);
        vAlpha = mix(nightAlpha, dayAlpha, uDayMix) * aParams.w * nearFade * boxFade * seaFade * (1.0 - fogAmt);
        vFog = fogAmt;

        // The view's rotation only: the camera is at rpos's origin.
        gl_Position = projectionMatrix * vec4((viewMatrix * vec4(rpos, 0.0)).xyz, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uDayMix;
      uniform vec3 uFogColor;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vFog;

      void main() {
        if (vAlpha <= 0.003) discard;
        // Soft across-width profile and droplet head/tail taper along streak.
        float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
        across *= across;
        // vUv.y = 1 is bottom (head along downward uRainVel), 0 is feathered tail above.
        float along = smoothstep(0.0, 0.72, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
        float a = vAlpha * across * along;
        if (a <= 0.003) discard;

        // Faint grey-blue at night (lit only by scene), cool pale silver-white by day.
        vec3 col = mix(vec3(0.34, 0.45, 0.60), vec3(0.88, 0.91, 0.95), uDayMix);
        col = mix(col, uFogColor, vFog * 0.45);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    fog: false
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'weather-rain';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.visible = false;

  return {
    mesh,
    reset() {
      travelNear.set(0, 0, 0);
      travelMid.set(0, 0, 0);
    },
    /** The camera is about to jump by (dx, dz) with the scene (the render offset's reset): the rain stays put. */
    shift(dx, dz) {
      travelNear.x = wrapMod(travelNear.x + dx, BOX_NEAR.x); travelNear.z = wrapMod(travelNear.z + dz, BOX_NEAR.z);
      travelMid.x = wrapMod(travelMid.x + dx, BOX_MID.x); travelMid.z = wrapMod(travelMid.z + dz, BOX_MID.z);
    },
    update(info, camPos, fogColor, pixelScale, fovScale) {
      const rain = info.rain;
      if (rain <= 0.005) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      // Scale streak count with intensity (never 0 while raining).
      const frac = clamp(0.18 + 0.82 * rain, 0, 1);
      geo.instanceCount = Math.max(1, Math.round(count * frac));

      // Wind blows FROM windFrom -> velocity TOWARD (+sin, -cos) in scene frame (x=-east, z=north).
      const windRad = info.windFrom * RAD;
      const windMs = info.windKn * KN;
      const airX = Math.sin(windRad) * windMs;
      const airZ = -Math.cos(windRad) * windMs;
      // Own ship velocity in scene frame: bow is (-sin(hdg), cos(hdg)).
      const hdgRad = info.heading * RAD;
      const shipX = -Math.sin(hdgRad) * info.speed;
      const shipZ = Math.cos(hdgRad) * info.speed;

      const fallSpeed = 14.5 + rain * 7.5;
      let hx = (airX - shipX) * 0.42;
      let hz = (airZ - shipZ) * 0.42;
      const hMag = Math.hypot(hx, hz);
      const maxH = fallSpeed * 0.72;
      if (hMag > maxH) {
        const s = maxH / hMag;
        hx *= s;
        hz *= s;
      }
      rainVel.set(hx, -fallSpeed, hz);

      const dt = clamp(info.dt, 0, 0.1);
      travelNear.set(
        wrapMod(travelNear.x + rainVel.x * dt, BOX_NEAR.x),
        wrapMod(travelNear.y + rainVel.y * dt, BOX_NEAR.y),
        wrapMod(travelNear.z + rainVel.z * dt, BOX_NEAR.z)
      );
      travelMid.set(
        wrapMod(travelMid.x + rainVel.x * dt, BOX_MID.x),
        wrapMod(travelMid.y + rainVel.y * dt, BOX_MID.y),
        wrapMod(travelMid.z + rainVel.z * dt, BOX_MID.z)
      );

      uniforms.uCamPos.value.copy(camPos);
      rainPhase(uniforms.uPhaseNear.value, travelNear, camPos, BOX_NEAR);
      rainPhase(uniforms.uPhaseMid.value, travelMid, camPos, BOX_MID);
      uniforms.uRain.value = rain;
      uniforms.uDayMix.value = info.dayMix;
      uniforms.uFogNear.value = info.fogNear;
      uniforms.uFogFar.value = info.fogFar;
      uniforms.uFogColor.value.copy(fogColor);
      uniforms.uPixelScale.value = pixelScale;
      uniforms.uFovScale.value = fovScale;
    },
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
    }
  };
}

/* ── Layer 3: Wind-oriented sea whitecaps ──────────────────────────────── */

function createWhitecapsLayer(THREE, lite, fallbackSeabed) {
  const count = lite ? 140 : 460;
  const SPAN = 820;
  const rng = mulberry32(0x7c1a9042);

  const foamTex = makeWhitecapTexture(THREE, lite);
  const base = new THREE.PlaneGeometry(1, 1);
  base.rotateX(-Math.PI / 2); // XZ plane: x in [-0.5, 0.5], z in [-0.5, 0.5]
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.attributes.position = base.attributes.position;
  geo.attributes.uv = base.attributes.uv;
  base.dispose();

  const offsets = new Float32Array(count * 2);
  const randAttr = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    offsets[i * 2] = rng();
    offsets[i * 2 + 1] = rng();
    randAttr[i * 4] = rng();                  // lifecycle phase offset
    randAttr[i * 4 + 1] = 0.68 + rng() * 0.72; // width/length scale
    randAttr[i * 4 + 2] = 5.5 + rng() * 4.5;  // lifecycle period (s)
    randAttr[i * 4 + 3] = (rng() - 0.5) * 0.34; // small yaw jitter (rad)
  }
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 2));
  geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(randAttr, 4));
  geo.instanceCount = 0;

  const drift = new THREE.Vector2();
  const windDir = new THREE.Vector2(0, -1);

  const uniforms = {
    uTime: { value: 0 },
    uSeaWaves: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uChop: { value: 1 },
    uRain: { value: 0 },
    uDayMix: { value: 0 },
    uFogNear: { value: 1500 },
    uFogFar: { value: 14000 },
    uCamXZ: { value: new THREE.Vector2() },
    uDrift: { value: drift },
    uWindDir: { value: windDir },
    uSpan: { value: SPAN },
    uLite: { value: lite ? 1 : 0 },
    uFoamTex: { value: foamTex },
    uSeabed: { value: fallbackSeabed },
    uSeabedBox: { value: new THREE.Vector4(1, 0, 0, 0) }
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec2 aOffset;
      attribute vec4 aRand; // x: phase, y: sizeScale, z: period, w: yawJitter

      uniform float uTime;
      uniform float uChop;
      uniform vec2 uCamXZ;
      uniform vec2 uDrift;
      uniform vec2 uWindDir;
      uniform float uSpan;
      uniform float uLite;

      varying vec2 vUv;
      varying vec2 vWorldXZ;
      varying float vDist;
      varying float vHorizDist;
      varying float vLife;
      varying float vAlpha;

      ${WAVE_HEIGHT_GLSL}

      void main() {
        vUv = uv;
        float life = fract(uTime / aRand.z + aRand.x);
        vLife = life;
        // Lifecycle envelope: quick crest break, sustained foaming, smooth dissipation.
        float lifeEnv = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.45, 0.98, life));

        vec2 rel = fract(aOffset + (uDrift - uCamXZ) / uSpan) - 0.5;
        vec2 centerXZ = uCamXZ + rel * uSpan;

        // Orient quad with wind direction (+v / +z downwind) using right-handed XZ basis (+Y normal).
        float cj = cos(aRand.w), sj = sin(aRand.w);
        vec2 wDir = vec2(uWindDir.x * cj - uWindDir.y * sj, uWindDir.x * sj + uWindDir.y * cj);
        vec2 pDir = vec2(wDir.y, -wDir.x);

        float chopScale = mix(0.55, 1.12, smoothstep(0.6, 2.0, uChop));
        float spread = 0.82 + 0.32 * life;
        float width = 12.5 * aRand.y * chopScale * spread;
        float lengthW = 10.5 * aRand.y * chopScale * (0.76 + 0.42 * life);

        vec2 wxz = centerXZ + pDir * (position.x * width) + wDir * (position.z * lengthW);
        float distH = length(wxz - uCamXZ);
        float wy = seaWaveHeight(wxz, uCamXZ, uTime, uChop, uLite);
        // Clear the 18.75 m water grid chord height so crests stay cleanly above wave facets.
        vec3 wpos = vec3(wxz.x, wy + 0.24 + distH * 0.0010, wxz.y);

        vWorldXZ = wxz;
        vHorizDist = distH;
        vDist = length(wpos - cameraPosition);

        float edgeFade = 1.0 - smoothstep(uSpan * 0.36, uSpan * 0.49, max(abs(rel.x), abs(rel.y)) * uSpan);
        float nearFade = smoothstep(12.0, 32.0, vDist);
        float chopAlpha = smoothstep(0.45, 1.95, uChop);
        vAlpha = lifeEnv * edgeFade * nearFade * mix(0.48, 0.88, chopAlpha);

        gl_Position = projectionMatrix * viewMatrix * vec4(wpos, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform sampler2D uFoamTex;
      uniform float uDayMix;
      uniform float uRain;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec2 vUv;
      varying vec2 vWorldXZ;
      varying float vDist;
      varying float vHorizDist;
      varying float vLife;
      varying float vAlpha;
      ${SEABED_DEPTH_GLSL}

      void main() {
        if (vAlpha <= 0.005) discard;
        float depth = seabedDepth(vWorldXZ);
        float waterMask = smoothstep(1.0, 4.0, depth);
        if (waterMask <= 0.01) discard;

        float fogFade = 1.0 - smoothstep(uFogNear * 0.45, uFogFar * 0.82, vDist);
        if (fogFade <= 0.01) discard;

        vec3 tex = texture2D(uFoamTex, vUv).rgb;
        // Soft lacy erosion so foam dissolves into broken streaks rather than hard ovals.
        float erode = smoothstep(0.22, 0.96, vLife) * 0.48;
        float foam = smoothstep(erode + 0.08, erode + 0.64, tex.r * 0.78 + tex.g * 0.38) * smoothstep(0.03, 0.45, tex.r);
        float a = clamp(foam * vAlpha * waterMask * fogFade * mix(0.38, 0.74, uDayMix), 0.0, 0.78);
        if (a <= 0.008) discard;

        vec3 dayCol = mix(vec3(0.93, 0.96, 0.99), vec3(0.78, 0.83, 0.88), uRain * 0.35);
        // Crest lip is brightest white; trailing lacy foam mixes slightly cooler.
        dayCol = mix(dayCol * 0.86, dayCol * 1.02, tex.b);
        vec3 nightCol = vec3(0.16, 0.22, 0.29) * (0.85 + 0.28 * tex.b);
        vec3 col = mix(nightCol, dayCol, uDayMix);
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -3,
    fog: false
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'weather-whitecaps';
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;

  return {
    mesh,
    setSeabed(seabed) {
      if (!seabed) {
        uniforms.uSeabed.value = fallbackSeabed;
        uniforms.uSeabedBox.value.set(1, 0, 0, 0);
        return;
      }
      uniforms.uSeabed.value = seabed.texture;
      uniforms.uSeabedBox.value.set(seabed.x0, seabed.z0, seabed.x1, seabed.z1);
    },
    reset() {
      drift.set(0, 0);
    },
    update(info, camPos) {
      // None when calm (0.35), few at moderate (1.0), many when rough (2.0).
      const density = smoothstep(0.45, 2.0, info.chop);
      // (The sea of Full FX has its own foam: js/sea3d.js.)
      if (density <= 0.005 || SEA_DRAWN.fine) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      // Nonlinear curve: moderate (chop 1.0 -> density ~0.29) gives ~22% count; rough gives 100%.
      const countFrac = density * (0.55 + 0.45 * density);
      geo.instanceCount = Math.max(1, Math.round(count * countFrac));

      const windRad = info.windFrom * RAD;
      const wx = Math.sin(windRad);
      const wz = -Math.cos(windRad);
      windDir.set(wx, wz);

      const dt = clamp(info.dt, 0, 0.1);
      const driftSpeed = 0.45 + info.windKn * 0.085;
      drift.set(
        wrapMod(drift.x + wx * driftSpeed * dt, SPAN),
        wrapMod(drift.y + wz * driftSpeed * dt, SPAN)
      );

      uniforms.uTime.value = info.elapsed;
      uniforms.uChop.value = info.chop;
      syncWaveVectors(uniforms.uSeaWaves.value);
      uniforms.uRain.value = info.rain;
      uniforms.uDayMix.value = info.dayMix;
      uniforms.uFogNear.value = info.fogNear;
      uniforms.uFogFar.value = info.fogFar;
      uniforms.uCamXZ.value.set(camPos.x, camPos.z);
    },
    dispose() {
      mesh.removeFromParent();
      foamTex.dispose();
      geo.dispose();
      mat.dispose();
    }
  };
}

// One sheet over the actual loft of the forecastle, with a broken white edge
// running aft. No draw while dry; reuse both buffers through successive seas.
export function createDeckWash(THREE, { group, deck }, { L, B }, lite) {
  const nx = lite ? 6 : 16, nz = lite ? 8 : 24;
  const geo = new THREE.PlaneGeometry(1, 1, nx, nz), pos = geo.attributes.position;
  const base = new Float32Array(pos.count), colour = new THREE.BufferAttribute(new Float32Array(3 * pos.count), 3);
  geo.setAttribute('color', colour);
  for (let j = 0; j <= nz; j++) {
    const z = L * (0.495 - 0.15 * j / nz), half = Math.min(B / 2, deck.halfAt(z));
    const y = deck(z);
    for (let i = 0; i <= nx; i++) {
      const k = j * (nx + 1) + i;
      pos.setXYZ(k, half * (2 * i / nx - 1), y, z);
      base[k] = y;
    }
  }
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.forceSinglePass = true;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'weather-green-water';
  mesh.visible = false;
  group.add(mesh);
  return {
    update(wash, t, day = 1) {
      mesh.visible = wash > 0;
      if (!mesh.visible) return;
      const light = 0.09 + 0.91 * day;
      mat.opacity = Math.min(0.9, wash * 1.6);
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k), z = pos.getZ(k);
        const crest = Math.sin(z * 0.85 + t * 5 + 0.9 * Math.cos(x * 1.2 + t));
        const foam = Math.max(0, crest) ** 4;
        pos.setY(k, base[k] + wash * (0.64 + 0.36 * crest + 0.24 * foam));
        colour.setXYZ(k, (0.02 + 0.61 * foam) * light, (0.28 + 0.5 * foam) * light, (0.29 + 0.55 * foam) * light);
      }
      pos.needsUpdate = colour.needsUpdate = true;
    },
    dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose(); }
  };
}

/* ── Layer 4: Own-ship bow spray in rough seas at speed ────────────────── */

/** The bow spray seen from outside her, against what the wheelhouse sees: the size of its puffs, how thick. */
const PUFF_OUTSIDE = 0.62;
const THICK_OUTSIDE = 0.3;

function createBowSprayLayer(THREE, lite) {
  const MAX = lite ? 48 : 140;
  const sprayTex = makeSprayTexture(THREE);
  const rng = mulberry32(0xb053a719);

  // Fixed pool of particle state arrays (zero per-frame allocations).
  const px = new Float32Array(MAX);
  const py = new Float32Array(MAX);
  const pz = new Float32Array(MAX);
  const vx = new Float32Array(MAX);
  const vy = new Float32Array(MAX);
  const vz = new Float32Array(MAX);
  const age = new Float32Array(MAX);
  const life = new Float32Array(MAX);
  const size0 = new Float32Array(MAX);
  const size1 = new Float32Array(MAX);
  const rot = new Float32Array(MAX);
  const alive = new Uint8Array(MAX);

  // GPU instanced buffers updated in place.
  const posSizeArr = new Float32Array(MAX * 4);
  const styleArr = new Float32Array(MAX * 4);
  const posSizeAttr = new THREE.InstancedBufferAttribute(posSizeArr, 4);
  const styleAttr = new THREE.InstancedBufferAttribute(styleArr, 4);
  posSizeAttr.setUsage(THREE.DynamicDrawUsage);
  styleAttr.setUsage(THREE.DynamicDrawUsage);

  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.attributes.position = base.attributes.position;
  geo.attributes.uv = base.attributes.uv;
  base.dispose();
  geo.setAttribute('aPosSize', posSizeAttr);
  geo.setAttribute('aStyle', styleAttr);
  geo.instanceCount = 0;

  const uniforms = {
    uSprayTex: { value: sprayTex },
    uPuff: { value: 1 },
    uThick: { value: 1 },
    uDayMix: { value: 0 },
    uRain: { value: 0 },
    uFogNear: { value: 1500 },
    uFogFar: { value: 14000 }
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      attribute vec4 aPosSize; // xyz = world pos, w = size
      attribute vec4 aStyle;   // x = alpha, y = rot, z = age01, w = unused
      uniform float uPuff;

      varying vec2 vUv;
      varying float vAlpha;
      varying float vDist;

      void main() {
        vUv = uv;
        vAlpha = aStyle.x;

        // Camera-facing billboard quad with per-particle roll angle.
        float c = cos(aStyle.y), s = sin(aStyle.y);
        vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * aPosSize.w * uPuff;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wpos = aPosSize.xyz + right * p.x + up * p.y;

        vDist = length(wpos - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * vec4(wpos, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform sampler2D uSprayTex;
      uniform float uThick;
      uniform float uDayMix;
      uniform float uRain;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vDist;

      void main() {
        if (vAlpha <= 0.005) discard;
        float fogFade = 1.0 - smoothstep(uFogNear * 0.4, uFogFar * 0.85, vDist);
        if (fogFade <= 0.01) discard;
        float texA = texture2D(uSprayTex, vUv).a;
        float a = texA * vAlpha * uThick * fogFade * mix(0.45, 0.85, uDayMix);
        if (a <= 0.006) discard;
        vec3 dayCol = mix(vec3(0.92, 0.96, 0.99), vec3(0.78, 0.83, 0.88), uRain * 0.35);
        vec3 nightCol = vec3(0.18, 0.24, 0.31);
        gl_FragColor = vec4(mix(nightCol, dayCol, uDayMix), a);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'weather-bow-spray';
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  mesh.visible = false;

  let cursor = 0;
  let emitAcc = 0;
  let prevPitch = 0;
  let hasPrevPitch = false;

  function reset() {
    alive.fill(0);
    geo.instanceCount = 0;
    mesh.visible = false;
    cursor = 0;
    emitAcc = 0;
    hasPrevPitch = false;
  }

  function shift(dx, dz) {
    for (let i = 0; i < MAX; i++) {
      if (!alive[i]) continue;
      px[i] += dx;
      pz[i] += dz;
    }
  }

  return {
    mesh,
    reset,
    shift,
    update(info) {
      const ownVisual = info.ownVisual;
      if (!ownVisual) {
        mesh.visible = false;
        return;
      }
      const dt = clamp(info.dt, 0, 0.1);
      const spec = ownVisual.ship.spec;
      const L = spec.L;
      const B = spec.B;
      const fb = Math.max(1.8, spec.D - spec.T);
      const chop = info.chop;
      const speedKn = Math.max(0, info.speed / KN);

      // Spray triggers in rough seas at speed when pitching into waves.
      const seaFactor = smoothstep(1.15, 1.85, chop);
      const speedFactor = smoothstep(3.0, 10.0, speedKn);
      // A heavy sea: the spray flies higher on impact and as green water comes aboard.
      const blow = Math.max(info.wash ?? 0, info.impact ?? 0);
      const intensity = seaFactor * Math.max(speedFactor, blow);

      const pitch = ownVisual.holder.rotation.x;
      const pitchRate = hasPrevPitch && dt > 0.001 ? (pitch - prevPitch) / dt : 0;
      prevPitch = pitch;
      hasPrevPitch = true;

      // Normalize pitch by ship's expected pitch amplitude so large and small hulls both spray cleanly.
      const sizeScale = clamp(70 / L, 0.12, 1.6);
      const maxPitch = Math.max(0.003, 0.014 * Math.max(chop, 1) * sizeScale);
      const normPitch = pitch / maxPitch;
      const plunge = clamp(normPitch * 0.65 + (pitchRate / (maxPitch * 0.9)) * 0.55, 0, 1.4);

      const windRad = info.windFrom * RAD;
      const windMs = info.windKn * KN;
      const airX = Math.sin(windRad) * windMs;
      const airZ = -Math.cos(windRad) * windMs;

      const hdgRad = info.heading * RAD;
      const fwdX = -Math.sin(hdgRad);
      const fwdZ = Math.cos(hdgRad);
      // Port = (+cos(hdg), +sin(hdg)), Starboard = (-cos(hdg), -sin(hdg)).
      const portX = Math.cos(hdgRad);
      const portZ = Math.sin(hdgRad);

      if (intensity > 0.01 && dt > 0) {
        const hullScale = clamp(B / 20, 0.55, 1.65);
        const lenScale = clamp(L / 150, 0.55, 1.55);
        const burst = 0.28 + 0.72 * smoothstep(0.08, 0.92, plunge) + blow * 0.8;
        const rate = (lite ? 22 : 64) * intensity * burst;
        emitAcc = Math.min(emitAcc + rate * dt, lite ? 8 : 18);

        const shipX = ownVisual.holder.position.x;
        const shipY = ownVisual.holder.position.y;
        const shipZ = ownVisual.holder.position.z;
        const heelSin = Math.sin(ownVisual.holder.rotation.z);
        const shipVx = fwdX * info.speed;
        const shipVz = fwdZ * info.speed;

        while (emitAcc >= 1) {
          emitAcc -= 1;
          const idx = cursor;
          cursor = (cursor + 1) % MAX;

          // Emit from port & starboard bow flare shoulders so plumes erupt clear of deck cargo.
          const side = rng() < 0.5 ? -1 : 1;
          const along = L * (0.37 + rng() * 0.125);
          const lat = side * B * (0.34 + rng() * 0.24);
          const bowDip = -along * Math.sin(pitch);

          px[idx] = shipX + fwdX * along + portX * lat;
          py[idx] = Math.max(0.8, shipY + bowDip + lat * heelSin + fb * (0.55 + rng() * 0.65));
          pz[idx] = shipZ + fwdZ * along + portZ * lat;

          const outSpd = (5.8 + rng() * 7.8) * hullScale;
          const upSpd = (7.2 + rng() * 9.5) * (0.55 + 0.45 * burst) * lenScale;
          const fwdCarry = 0.22 + rng() * 0.22;
          vx[idx] = shipVx * fwdCarry + portX * (side * outSpd) + airX * 0.25;
          vy[idx] = upSpd;
          vz[idx] = shipVz * fwdCarry + portZ * (side * outSpd) + airZ * 0.25;

          age[idx] = 0;
          life[idx] = 1.45 + rng() * 1.55;
          size0[idx] = (4.0 + rng() * 3.0) * hullScale;
          size1[idx] = (11.5 + rng() * 8.5) * hullScale;
          rot[idx] = rng() * Math.PI * 2;
          alive[idx] = 1;
        }
      }

      // Integrate live spray puffs and pack into instanced GPU buffers.
      const drag = Math.min(1, dt * 1.15);
      let liveCount = 0;
      for (let i = 0; i < MAX; i++) {
        if (!alive[i]) continue;
        age[i] += dt;
        const u = age[i] / life[i];
        if (u >= 1 || py[i] < -1.5) {
          alive[i] = 0;
          continue;
        }
        vx[i] += (airX - vx[i]) * drag;
        vz[i] += (airZ - vz[i]) * drag;
        vy[i] -= 7.8 * dt;
        px[i] += vx[i] * dt;
        py[i] += vy[i] * dt;
        pz[i] += vz[i] * dt;
        rot[i] += 0.35 * dt;

        const env = smoothstep(0.0, 0.14, u) * (1 - smoothstep(0.30, 1.0, u));
        const sz = size0[i] + (size1[i] - size0[i]) * Math.sqrt(u);
        const o = liveCount * 4;
        posSizeArr[o] = px[i];
        posSizeArr[o + 1] = py[i];
        posSizeArr[o + 2] = pz[i];
        posSizeArr[o + 3] = sz;
        styleArr[o] = env * 0.72;
        styleArr[o + 1] = rot[i];
        styleArr[o + 2] = u;
        styleArr[o + 3] = 0;
        liveCount++;
      }

      geo.instanceCount = liveCount;
      mesh.visible = liveCount > 0;
      if (liveCount > 0) {
        posSizeAttr.needsUpdate = true;
        styleAttr.needsUpdate = true;
        // The puffs are sized for the wheelhouse, her length away. From outside (the man overboard camera) that
        // is a cloud over her deck: a finer, thinner veil there.
        uniforms.uPuff.value = info.outside ? PUFF_OUTSIDE : 1;
        uniforms.uThick.value = info.outside ? THICK_OUTSIDE : 1;
        uniforms.uDayMix.value = info.dayMix;
        uniforms.uRain.value = info.rain;
        uniforms.uFogNear.value = info.fogNear;
        uniforms.uFogFar.value = info.fogFar;
      }
    },
    dispose() {
      mesh.removeFromParent();
      sprayTex.dispose();
      geo.dispose();
      mat.dispose();
    }
  };
}

/* ── Layer 5: Bridge window glass (drops, rivulets, synchronized wipers) ─ */

// On the wheelhouse's forward windows (js/wheelhouse3d.js gives their pane), not on the screen: looking
// round, aft or down at the console, the drops and wipers stay on the glass and the cabin hides them.
function createGlassLayer(THREE, lite) {
  const geo = new THREE.PlaneGeometry(1, 1);

  const uniforms = {
    uTime: { value: 0 },
    uRain: { value: 0 },
    uDayMix: { value: 0 },
    uSize: { value: new THREE.Vector2(4, 1.6) },
    uBay: { value: 1.72 },
    uWiperPhase: { value: 0 },
    uZoomSoft: { value: 1 },
    uWindSlide: { value: 0 },
    uReduced: { value: 0 },
    uLite: { value: lite ? 1 : 0 }
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */`
      uniform vec2 uSize;
      uniform float uBay;
      varying vec2 vP;
      void main() {
        // The pane in wiper units: one bay 2.05 wide (x as seen from inside, the cabin's -x), its height 2.
        vP = vec2(-position.x * uSize.x * 2.05 / uBay, position.y * 2.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uTime;
      uniform float uRain;
      uniform float uDayMix;
      uniform float uWiperPhase;
      uniform float uZoomSoft;
      uniform float uWindSlide;
      uniform float uReduced;
      uniform float uLite;

      varying vec2 vP;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      vec2 hash22(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.xx + p3.yz) * p3.zy);
      }

      // Static / beaded glass droplets on a jittered grid; returns (mask, bottomHighlight).
      vec2 staticDrops(vec2 uv, float density, float wet) {
        vec2 id = floor(uv);
        vec2 gv = fract(uv) - 0.5;
        vec2 rnd = hash22(id);
        float thresh = rnd.x * 0.82;
        float present = smoothstep(thresh, thresh + 0.16, wet * density);
        if (present <= 0.005) return vec2(0.0);

        vec2 pos = (rnd - 0.5) * 0.62;
        vec2 d = gv - pos;
        // Slight vertical elongation as water beads cling to glass.
        d.y *= 0.82;
        float r = mix(0.055, 0.145, rnd.y) * (0.68 + 0.32 * uRain);
        float dist = length(d);
        float drop = smoothstep(r, r * 0.38, dist) * present;
        // Crisp lower-rim refraction highlight + faint dark upper meniscus.
        float hi = smoothstep(-r * 0.1, r * 0.85, -d.y) * smoothstep(r * 0.2, r * 0.85, dist) * drop;
        return vec2(drop, hi);
      }

      // Running drops that meander down the glass and leave a fine trailing bead track.
      vec2 runningDrops(vec2 uv, float t, float wet) {
        vec2 scale = vec2(7.5, 2.2);
        vec2 st = uv * scale;
        st.x += uv.y * uWindSlide * 0.25;
        // Scroll downward with slight per-column speed variation.
        float colId = floor(st.x);
        float colRnd = hash21(vec2(colId, 17.3));
        float speed = (0.48 + 0.55 * colRnd) * (0.72 + 0.55 * uRain);
        st.y += t * speed + colRnd * 9.7;

        vec2 id = floor(st);
        vec2 gv = fract(st) - 0.5;
        vec2 rnd = hash22(id + vec2(3.1, 7.7));

        float onDrop = step(1.0 - (0.28 + 0.55 * uRain), rnd.x) * smoothstep(0.18, 0.65, wet);
        if (onDrop <= 0.005) return vec2(0.0);

        // Organic horizontal wiggle and gentle stick-slip speed as the drop runs down.
        float wig = sin(uv.y * 14.0 + rnd.y * 6.2831 + colId * 2.1) * 0.14;
        float x = (rnd.y - 0.5) * 0.46 + wig;
        float y = -0.12 + sin(t * speed * 1.5 + rnd.x * 6.2831) * 0.16;

        vec2 d = (gv - vec2(x, y)) / vec2(1.0, 2.9);
        float rad = mix(0.045, 0.085, rnd.y);
        float head = smoothstep(rad, rad * 0.35, length(d));
        float hi = smoothstep(0.0, rad * 0.8, -d.y) * head;

        // Fine fading trail above the running head.
        float trailX = abs(gv.x - x);
        float above = smoothstep(y, y + 0.08, gv.y) * (1.0 - smoothstep(y + 0.12, 0.5, gv.y));
        float trail = smoothstep(rad * 0.52, rad * 0.12, trailX) * above * 0.38;
        // Tiny micro-beads left along the trail.
        float beadY = fract((gv.y - y) * 6.0) - 0.5;
        float beads = (1.0 - smoothstep(0.012, 0.036, length(vec2(trailX, beadY * 0.16)))) * above * 0.55;

        return vec2(max(head, max(trail, beads)) * onDrop, (hi + beads * 0.45) * onDrop);
      }

      void main() {
        // y in [-1, 1] up the pane; x across it, 0 at the centre pane's middle.
        vec2 p = vP;
        // The lookout's part of the glass: the centre pane ahead.
        vec2 ahead = vec2(p.x * 0.5, p.y);

        // Tile synchronized wiper bays across wide panoramic bridge windows (center bay at x = 0).
        float bayW = 2.05;
        float bayX = mod(p.x + bayW * 0.5, bayW) - bayW * 0.5;
        vec2 bp = vec2(bayX, p.y);

        // Wiper arc geometry (pivoted just below the bottom frame of each window bay).
        vec2 pivot = vec2(0.0, -1.16);
        vec2 rel = bp - pivot;
        float rad = length(rel);
        float ang = atan(rel.x, rel.y); // 0 = straight up, - left, + right
        const float ANG_LIM = 0.78;
        const float R_IN = 0.24;
        const float R_OUT = 1.96;

        float inArc = smoothstep(R_IN, R_IN + 0.05, rad) * (1.0 - smoothstep(R_OUT - 0.04, R_OUT + 0.02, rad))
                    * smoothstep(-ANG_LIM - 0.04, -ANG_LIM + 0.02, ang)
                    * (1.0 - smoothstep(ANG_LIM - 0.02, ANG_LIM + 0.04, ang));

        float wet = 1.0;
        float bladeMask = 0.0;
        float bladeSheen = 0.0;

        if (uReduced < 0.5) {
          // Sweep cycle: [0..0.34] forward (-lim -> +lim), [0.34..0.42] pause,
          // [0.42..0.76] return (+lim -> -lim), [0.76..1.0] parked at -lim.
          float ph = uWiperPhase;
          float uAng = clamp((ang + ANG_LIM) / (2.0 * ANG_LIM), 0.0, 1.0);
          // Exact phase instants when forward and return passes cross this pixel's angle.
          float phFwd = 0.34 * uAng;
          float phRet = 0.42 + 0.34 * (1.0 - uAng);
          float dtFwd = fract(ph - phFwd);
          float dtRet = fract(ph - phRet);
          float sinceWipe = min(dtFwd, dtRet);

          // Cleared right behind the blade, re-accumulating smoothly until the next sweep.
          float wipedWet = smoothstep(0.02, 0.52, sinceWipe);
          wet = mix(1.0, wipedWet, inArc);

          // Current wiper blade angle & subtle visual sweep while moving.
          float sFwd = smoothstep(0.0, 1.0, clamp(ph / 0.34, 0.0, 1.0));
          float sRet = 1.0 - smoothstep(0.0, 1.0, clamp((ph - 0.42) / 0.34, 0.0, 1.0));
          float sNow = ph < 0.42 ? sFwd : sRet;
          float wiperAng = mix(-ANG_LIM, ANG_LIM, sNow);
          float moving = (ph < 0.36 || (ph > 0.40 && ph < 0.78)) ? 1.0 : 0.0;
          float parkFade = smoothstep(0.0, 0.08, sNow) * (1.0 - smoothstep(0.95, 1.0, sNow) * 0.4);

          if (moving > 0.5 && rad > R_IN && rad < R_OUT) {
            float dAng = ang - wiperAng;
            float arcDist = abs(dAng) * rad;
            float tipFade = smoothstep(R_IN, R_IN + 0.04, rad) * (1.0 - smoothstep(R_OUT - 0.03, R_OUT, rad));
            bladeMask = (1.0 - smoothstep(0.004, 0.011, arcDist)) * parkFade * tipFade;
            // Subtle pushed-water highlight on the blade's leading edge.
            float dirSign = ph < 0.42 ? 1.0 : -1.0;
            float lead = dAng * dirSign * rad;
            bladeSheen = smoothstep(0.0, 0.010, lead) * (1.0 - smoothstep(0.010, 0.034, lead)) * parkFade * tipFade;
          }
        } else {
          // prefers-reduced-motion: static wet glass, clearer in the centre for lookout.
          float centreClear = smoothstep(0.25, 1.15, length(vec2(ahead.x * 0.85, ahead.y)));
          wet = mix(0.42, 0.95, centreClear);
        }

        // Droplet layers (keep center subtle so a ship 3 nm away remains clearly visible).
        vec2 glassUv = p * 6.8;
        vec2 d1 = staticDrops(glassUv * 1.45, 0.55 + 0.45 * uRain, wet);
        vec2 d2 = vec2(0.0);
        vec2 run = vec2(0.0);
        if (uLite < 0.5) {
          d2 = staticDrops(glassUv * 0.85 + vec2(13.7, 5.9), 0.42 + 0.52 * uRain, wet);
          if (uReduced < 0.5) {
            run = runningDrops(p * 1.35, uTime, wet);
          }
        }

        float dropMask = clamp(max(max(d1.x * 0.72, d2.x * 0.90), run.x), 0.0, 1.0);
        float dropHi = clamp(max(max(d1.y * 0.85, d2.y), run.y), 0.0, 1.0);

        // Very faint wet film outside the swept arc so the wiped sector reads subtly.
        float unwipedFilm = (1.0 - inArc) * smoothstep(0.15, 1.0, uRain) * mix(0.030, 0.062, uDayMix);
        // Keep central lookout corridor extra subtle even before a wipe completes.
        float centreEase = mix(0.66, 1.0, smoothstep(0.15, 0.85, length(ahead)));
        float rainScale = smoothstep(0.0, 0.35, uRain) * (0.68 + 0.32 * uRain) * uZoomSoft * centreEase;

        // Droplet colour: crisp sky-refracted sheen by day, faint slate-blue glint at night.
        vec3 baseDrop = mix(vec3(0.08, 0.13, 0.19), vec3(0.32, 0.38, 0.46), uDayMix);
        vec3 hiDrop = mix(vec3(0.38, 0.52, 0.68), vec3(0.96, 0.98, 1.0), uDayMix);
        vec3 col = mix(baseDrop, hiDrop, dropHi);
        float dropAlpha = dropMask * mix(0.18, 0.34, uDayMix) * rainScale;

        // Combine subtle unwiped corner film, droplets, pushed water sheen and dark wiper blade.
        vec3 filmCol = mix(vec3(0.04, 0.07, 0.11), vec3(0.55, 0.62, 0.70), uDayMix);
        vec3 outCol = mix(filmCol, col, smoothstep(0.0, 0.05, dropAlpha));
        float outAlpha = clamp(unwipedFilm * uZoomSoft + dropAlpha, 0.0, 0.44);

        if (bladeSheen > 0.005) {
          vec3 sheenCol = mix(vec3(0.32, 0.42, 0.55), vec3(0.90, 0.95, 1.0), uDayMix);
          float sA = bladeSheen * mix(0.10, 0.20, uDayMix) * smoothstep(0.0, 0.3, uRain) * uZoomSoft;
          outCol = mix(outCol, sheenCol, clamp(sA * 2.5, 0.0, 1.0));
          outAlpha = clamp(outAlpha + sA, 0.0, 0.52);
        }
        if (bladeMask > 0.005) {
          vec3 bladeCol = mix(vec3(0.02, 0.03, 0.05), vec3(0.10, 0.12, 0.15), uDayMix);
          float bA = bladeMask * mix(0.24, 0.36, uDayMix) * smoothstep(0.0, 0.25, uRain) * uZoomSoft;
          outCol = mix(outCol, bladeCol, clamp(bA * 2.2, 0.0, 1.0));
          outAlpha = max(outAlpha, bA);
        }

        if (outAlpha <= 0.003) discard;
        gl_FragColor = vec4(outCol, outAlpha);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'weather-glass';
  mesh.renderOrder = 20;
  mesh.visible = false;
  let onCabin = null;

  /** Onto the own ship's wheelhouse (its forward pane, `cabin.glass`), off when there is none. */
  function fit(cabin) {
    if (cabin === onCabin) return;
    onCabin = cabin;
    mesh.removeFromParent();
    const g = cabin?.glass;
    if (!g) return;
    const angle = Math.atan(g.rake), mid = (g.bottom + g.top) / 2;
    const h = (g.top - g.bottom) / Math.cos(angle);
    mesh.position.set(0, mid, g.z + mid * g.rake);
    mesh.rotation.set(angle, 0, 0);
    mesh.scale.set(g.halfW * 2, h, 1);
    uniforms.uSize.value.set(g.halfW * 2, h);
    uniforms.uBay.value = g.bay;
    cabin.group.add(mesh);
  }

  // Respect prefers-reduced-motion: reduce (static wet glass, no wiper sweep or running drops).
  let reducedMotion = false;
  const mq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  const syncMotion = () => { reducedMotion = !!mq?.matches; };
  syncMotion();
  mq?.addEventListener?.('change', syncMotion);

  let wiperPhase = 0.08; // start just into a sweep so rain reads quickly after start
  let glassTime = 0;

  return {
    mesh,
    reset() {
      wiperPhase = 0.08;
      glassTime = 0;
    },
    update(info) {
      fit(info.ownVisual?.cabin ?? null);
      if (info.rain <= 0.01 || !onCabin) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      const dt = clamp(info.dt, 0, 0.1);
      if (!reducedMotion) {
        glassTime += dt;
        const cycleS = 5.2 - info.rain * 2.3; // ~4.0 s in rain, ~2.9 s in heavy rain
        wiperPhase = (wiperPhase + dt / cycleS) % 1;
      }

      // Wind across the forward windows subtly tilts running drops left or right.
      const relWindRad = (info.windFrom - info.heading) * RAD;
      const windSlide = Math.sin(relWindRad) * clamp(info.windKn / 25, 0, 1.2);

      // Soften slightly under binoculars so distant ships remain sharp at 3 nm.
      const zoomSoft = mixNum(0.62, 1.0, smoothstep(9, 42, info.lookFov));

      uniforms.uTime.value = glassTime;
      uniforms.uRain.value = info.rain;
      uniforms.uDayMix.value = info.dayMix;
      uniforms.uWiperPhase.value = wiperPhase;
      uniforms.uZoomSoft.value = zoomSoft;
      uniforms.uWindSlide.value = windSlide;
      uniforms.uReduced.value = reducedMotion ? 1 : 0;
    },
    dispose() {
      mq?.removeEventListener?.('change', syncMotion);
      mesh.removeFromParent();
      geo.dispose();
      mat.dispose();
    }
  };
}

function mixNum(a, b, t) { return a + (b - a) * t; }

/* ── Entry point ───────────────────────────────────────────────────────── */

/**
 * Creates the 3D weather visual layer attached to `scene.scene`.
 * @param {{THREE: object, scene: object, camera: object, lite?: boolean}} opts
 */
/** The cloud cover the sky shows: the sea state's, more in rain (one place for the view and the rain layer). */
export const rainClouds = (clouds = 0.4, rain = 0) => Math.min(1, (clouds ?? 0.4) + (rain ?? 0) * 0.65);

export function createWeather3d({ THREE, scene, camera, lite = false }) {
  const threeScene = scene.scene;
  const renderer = scene.renderer;
  const root = new THREE.Group();
  root.name = 'weather3d';
  threeScene.add(root);

  // 1x1 deep-water fallback seabed texture until a chart area supplies its seabed.
  const fallbackSeabed = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackSeabed.needsUpdate = true;

  const atmosphere = createSkyAndWaterVeil(THREE, lite, fallbackSeabed);
  const rainLayer = createRainLayer(THREE, lite);
  const whitecaps = createWhitecapsLayer(THREE, lite, fallbackSeabed);
  const bowSpray = createBowSprayLayer(THREE, lite);
  const glass = createGlassLayer(THREE, lite);

  root.add(atmosphere.group);
  root.add(whitecaps.mesh);
  root.add(rainLayer.mesh);
  root.add(bowSpray.mesh);
  root.add(glass.mesh);

  const fogColor = new THREE.Color(0x060d18);
  let lastCloudTarget = NaN;

  return {
    group: root,
    setSeabed(seabed) {
      atmosphere.setSeabed(seabed);
      whitecaps.setSeabed(seabed);
    },
    reset() {
      rainLayer.reset();
      whitecaps.reset();
      bowSpray.reset();
      glass.reset();
      lastCloudTarget = NaN;
    },
    shift(dx, dz) {
      bowSpray.shift(dx, dz);
      rainLayer.shift(dx, dz);
    },
    update(info) {
      if (!info) return;
      // Keep sky cloud cover tracking rain even if session.weather.rain changes mid-run.
      const cloudTarget = rainClouds(info.clouds, info.rain);
      if (cloudTarget !== lastCloudTarget) {
        lastCloudTarget = cloudTarget;
        scene.setClouds?.(cloudTarget);
      }

      if (threeScene.fog?.color) fogColor.copy(threeScene.fog.color);
      const camPos = camera.position;
      // CSS pixels from the drawing buffer (no layout read each frame).
      const viewH = Math.max(1, renderer ? renderer.domElement.height / renderer.getPixelRatio() : 600);
      const tanHalfFov = Math.tan((camera.fov * 0.5) * RAD);
      const pixelScale = (2 * tanHalfFov) / viewH;
      const fovScale = clamp(tanHalfFov / 0.4452287, 0.26, 1.25);

      atmosphere.update(info, camPos, fogColor);
      whitecaps.update(info, camPos);
      rainLayer.update(info, camPos, fogColor, pixelScale, fovScale);
      bowSpray.update(info);
      glass.update(info);
    },
    dispose() {
      atmosphere.dispose();
      rainLayer.dispose();
      whitecaps.dispose();
      bowSpray.dispose();
      glass.dispose();
      fallbackSeabed.dispose();
      root.removeFromParent();
    }
  };
}
