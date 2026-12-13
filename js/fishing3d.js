/* ==========================================================================
   Bridge 3D — instanced distant fishing fleet & night horizon wall of lights
   --------------------------------------------------------------------------
   Keeps a dense fishing fleet (100+ vessels, e.g. Zhoushan) inside the draw
   call and triangle budget:
     · Fleet vessels (`ship.fleet === true`) beyond the LOD cutoff (1.5 NM
       Full FX, 1.0 NM Lite FX, with hysteresis) hide their individual models
       and day shapes and are drawn by ONE InstancedMesh (~176 tris/hull)
       with per-instance maritime hull colours and frustum culling.
     · Near fleet vessels keep their full individual models and day shapes.
     · At night, ONE THREE.Points buffer (updated in place, zero per-frame
       allocations, no bloom/composer) renders the East China Sea "wall of
       lights" crossfading smoothly from Rule 26 mast lights and fading out
       before 11 km traffic retirement, and in Lite FX also batches far fleet
       Rule 26 navigation lights so every vessel keeps its lights at any range
       without burning per-sprite draw calls.

   Scene frame (js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { NM } from './colreg/sim-core.js';
import { bearingOfLocal, visibilityAt } from './colreg/navigation.js';

const RAD = Math.PI / 180;
const REF_L = 30;
const REF_B = 7.8;

/** Distance thresholds (m) for switching fleet hulls between full models and instanced far hulls. */
export const FLEET_LOD = Object.freeze({
  fullM: 1.5 * NM,
  liteM: 1.0 * NM,
  hysteresisM: 80
});

/** Per-instance hull colour palette: steel blue, oxide, teal, slate, cream. */
export const FLEET_HULL_PALETTE = Object.freeze([
  0x2a4f6e,
  0x8e3c2e,
  0x2c5e52,
  0x5e666c,
  0xc9c5b4
]);

// The fleet's craft on their tracks (js/fleet-agents.js) as well as those in the traffic: up to 400 shown.
const MAX_FLEET_HULLS = 448;
const MAX_LIGHT_POINTS = 1024;
const WALL_NEAR_M = 2.5 * NM;

/** Distance envelope (m) for the night horizon wall: fades out before traffic retires opening vessels at 11 km. */
export const WALL_ENVELOPE = Object.freeze({
  fadeStartM: 8500,
  farM: 10800
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Pure near/far LOD decision with hysteresis so a vessel cruising near the
 * cutoff never pops back and forth. Accepts either primitive `(distM, lite, wasFar)`
 * (zero allocations in per-frame loops) or `{ lite, wasFar }` options.
 * @param {number} distM distance from camera in metres
 * @param {boolean | { lite?: boolean, wasFar?: boolean }} [liteOrOpts]
 * @param {boolean} [wasFar]
 * @returns {boolean} true if the vessel should use the instanced far hull
 */
export function selectFleetLod(distM, liteOrOpts = false, wasFar = false) {
  let isLite = false;
  let prevFar = false;
  if (liteOrOpts && typeof liteOrOpts === 'object') {
    isLite = !!liteOrOpts.lite;
    prevFar = !!liteOrOpts.wasFar;
  } else {
    isLite = !!liteOrOpts;
    prevFar = !!wasFar;
  }
  const cutoff = isLite ? FLEET_LOD.liteM : FLEET_LOD.fullM;
  if (prevFar) return distM >= cutoff - FLEET_LOD.hysteresisM;
  return distM > cutoff;
}

/**
 * Complementary crossfade weights between a Rule 26 light's real sprite and its
 * distant horizon-wall point (`real + wall === 1` at every distance).
 */
export function wallCrossfadeWeights(distM, lightRangeM = 2 * NM) {
  const wall = smooth(lightRangeM * 1.05, lightRangeM * 1.6, distM);
  return { real: 1 - wall, wall };
}

/** Far distance fade for the horizon wall (1 up to 8.5 km, 0 by 10.8 km before 11 km retirement). */
export function wallFarFade(distM) {
  return 1 - smooth(WALL_ENVELOPE.fadeStartM, WALL_ENVELOPE.farM, distM);
}

/** Night-only intensity for the horizon wall and deck glow (depends only on darkness, not restricted vis). */
export function wallNightIntensity(dayMix) {
  return 1 - smooth(0.3, 0.9, dayMix);
}

/**
 * Camera-space depth cutoff for far instanced hulls, matching Three.js linear fog
 * (`vFogDepth = -mvPosition.z`) so hulls near screen edges do not vanish early.
 */
export function isFarHullVisible(viewDepth, fogFar, marginM = 60) {
  if (!Number.isFinite(fogFar)) return true;
  return viewDepth <= fogFar + marginM;
}

/** Projected CSS pixel size of a world-scale billboard at camera-space depth `viewDepth`. */
export function pointSizePxFromDepth(worldScale, viewDepth, pxPerUnit) {
  return clamp((worldScale / Math.max(1, viewDepth)) * pxPerUnit, 2.0, 64.0);
}

/** Deterministic hull palette colour for a fleet vessel. */
export function fleetHullColorHex(ship) {
  const seed = Math.abs((ship?.spec?.seed ?? ship?.id ?? 0) | 0);
  return FLEET_HULL_PALETTE[seed % FLEET_HULL_PALETTE.length];
}

/**
 * Builds the ~176-triangle low-poly trawler hull, wheelhouse, mast and aft
 * gantry at reference dimensions (L = 30 m, B = 7.8 m, waterline y = 0).
 * Stores `uv.x = 1` on hull sides (tinted by per-instance hull colour) and
 * `uv.x = 0` on superstructure/deck/mast/gantry (keeps vertex colours).
 */
export function buildFleetHullGeometry(THREE) {
  const pos = [];
  const nrm = [];
  const col = [];
  const uv = [];
  const tmpC = new THREE.Color();

  function addTri(a, b, c, hex, tint) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    tmpC.setHex(hex);
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    col.push(tmpC.r, tmpC.g, tmpC.b, tmpC.r, tmpC.g, tmpC.b, tmpC.r, tmpC.g, tmpC.b);
    uv.push(tint, 0, tint, 0, tint, 0);
  }

  function addQuad(a, b, c, d, hex, tint) {
    addTri(a, b, c, hex, tint);
    addTri(a, c, d, hex, tint);
  }

  function addBox(w, h, l, cx, cy, cz, hex, tint) {
    const hx = w * 0.5, hy = h * 0.5, hz = l * 0.5;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    // +Z (bow), -Z (stern), +X (port), -X (stbd), +Y (top), -Y (bottom)
    addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], hex, tint);
    addQuad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], hex, tint);
    addQuad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], hex, tint);
    addQuad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], hex, tint);
    addQuad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], hex, tint);
    addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], hex, tint);
  }

  // Lofted trawler hull: 5 stations from transom (-15 m) to flared bow stem (+15 m).
  // Each station: [z, halfBeam, keelHalfW, yKeel, yDeck, ySheer].
  const stations = [
    [-15.0, 2.95, 0.85, -1.6, 2.0, 2.85],
    [-10.5, 3.70, 1.60, -2.1, 2.0, 2.85],
    [-1.5,  3.90, 2.00, -2.2, 2.0, 2.95],
    [8.5,   3.15, 1.10, -1.9, 2.3, 3.45],
    [15.0,  0.08, 0.05, -1.2, 2.8, 4.20]
  ];
  const HULL_WHITE = 0xffffff;
  const HULL_LOWER = 0xd6d6d6;
  const DECK_COL = 0x766e60;

  for (let i = 0; i < stations.length - 1; i++) {
    const [za, hba, ka, yka, yda, ysa] = stations[i];
    const [zb, hbb, kb, ykb, ydb, ysb] = stations[i + 1];
    // Port (+X) side: outward normal points +X (CCW looking from +X: aft-low -> bow-low -> bow-hi -> aft-hi)
    addQuad([kb, ykb, zb], [ka, yka, za], [hba, yda, za], [hbb, ydb, zb], HULL_LOWER, 1);
    addQuad([hbb, ydb, zb], [hba, yda, za], [hba, ysa, za], [hbb, ysb, zb], HULL_WHITE, 1);
    // Starboard (-X) side: outward normal points -X
    addQuad([-ka, yka, za], [-kb, ykb, zb], [-hbb, ydb, zb], [-hba, yda, za], HULL_LOWER, 1);
    addQuad([-hba, yda, za], [-hbb, ydb, zb], [-hbb, ysb, zb], [-hba, ysa, za], HULL_WHITE, 1);
    // Main working deck (+Y normal)
    addQuad([-hba, yda, za], [-hbb, ydb, zb], [hbb, ydb, zb], [hba, yda, za], DECK_COL, 0);
  }
  // Transom stern (-Z normal)
  {
    const [z0, hb0, k0, yk0, yd0, ys0] = stations[0];
    addQuad([k0, yk0, z0], [-k0, yk0, z0], [-hb0, yd0, z0], [hb0, yd0, z0], HULL_LOWER, 1);
    addQuad([hb0, yd0, z0], [-hb0, yd0, z0], [-hb0, ys0, z0], [hb0, ys0, z0], HULL_WHITE, 1);
  }

  // Forecastle whaleback shelter, forward wheelhouse, bridge glass, funnel, mast, aft gantry and net drum.
  addBox(5.2, 1.5, 4.4, 0, 3.05, 10.2, 0xe6e4dc, 0);
  addBox(5.1, 2.3, 6.4, 0, 3.15, 2.6, 0xe6e4dc, 0);
  addBox(4.4, 2.2, 3.8, 0, 5.40, 4.0, 0xf0efe8, 0);
  addBox(4.52, 0.85, 3.92, 0, 5.75, 4.05, 0x1b242c, 0);
  addBox(1.5, 2.6, 1.8, 0, 5.50, 0.5, 0x38414a, 0);
  addBox(0.26, 6.8, 0.26, 0, 9.90, 4.0, 0xd4d2ca, 0);
  addBox(3.2, 0.18, 0.18, 0, 11.40, 4.0, 0xd4d2ca, 0);
  addBox(0.42, 5.8, 0.42, 2.8, 4.90, -13.4, 0xc89a34, 0);
  addBox(0.42, 5.8, 0.42, -2.8, 4.90, -13.4, 0xc89a34, 0);
  addBox(6.1, 0.48, 0.48, 0, 7.90, -13.4, 0xc89a34, 0);
  addBox(3.4, 1.5, 1.6, 0, 2.75, -6.8, 0x344862, 0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}

const WALL_VERT = /* glsl */`
  attribute float aSize;
  attribute vec4 aColor;
  uniform float uPixelRatio;
  varying vec4 vColor;
  void main() {
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * uPixelRatio, 1.5, 64.0 * uPixelRatio);
  }
`;

const WALL_FRAG = /* glsl */`
  uniform sampler2D uMap;
  varying vec4 vColor;
  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    gl_FragColor = vec4(vColor.rgb * tex.rgb, vColor.a * tex.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Builds the instanced fishing-fleet LOD manager and single-draw-call night
 * horizon "wall of lights".
 * @param {typeof import('three')} THREE
 * @param {import('three').Object3D} parent
 * @param {{ glowTexture: import('three').Texture, lite?: boolean }} opts
 */
export function createFishingFleetVisual(THREE, parent, { glowTexture, lite = false } = {}) {
  const group = new THREE.Group();
  group.name = 'fishing-fleet';
  parent.add(group);

  /* ── 1. Instanced far fishing-boat hulls (1 DC) ─────────────────────── */

  const hullGeo = buildFleetHullGeometry(THREE);
  const hullMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.08
  });
  hullMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR )
\tvColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR
\tvColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
\tvColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, uv.x );
#endif`
    );
  };
  hullMat.customProgramCacheKey = () => 'bridge3d-fishing-hull-v1';

  const hullMesh = new THREE.InstancedMesh(hullGeo, hullMat, MAX_FLEET_HULLS);
  hullMesh.name = 'fishing-fleet-far';
  hullMesh.frustumCulled = false;
  hullMesh.count = 0;
  hullMesh.visible = false;
  hullMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const _initCol = new THREE.Color(FLEET_HULL_PALETTE[0]);
  for (let i = 0; i < MAX_FLEET_HULLS; i++) hullMesh.setColorAt(i, _initCol);
  if (hullMesh.instanceColor) hullMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(hullMesh);

  /* ── 2. Night "wall of lights" + Lite far Rule 26 batch (1 DC) ──────── */

  const ptPos = new Float32Array(MAX_LIGHT_POINTS * 3);
  const ptCol = new Float32Array(MAX_LIGHT_POINTS * 4);
  const ptSize = new Float32Array(MAX_LIGHT_POINTS);
  const ptGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(ptPos, 3);
  const colAttr = new THREE.BufferAttribute(ptCol, 4);
  const sizeAttr = new THREE.BufferAttribute(ptSize, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  ptGeo.setAttribute('position', posAttr);
  ptGeo.setAttribute('aColor', colAttr);
  ptGeo.setAttribute('aSize', sizeAttr);
  ptGeo.setDrawRange(0, 0);

  const ptUniforms = {
    uMap: { value: glowTexture },
    uPixelRatio: { value: 1 }
  };
  const ptMat = new THREE.ShaderMaterial({
    uniforms: ptUniforms,
    vertexShader: WALL_VERT,
    fragmentShader: WALL_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    toneMapped: true,
    fog: false
  });
  const wallPoints = new THREE.Points(ptGeo, ptMat);
  wallPoints.name = 'fishing-wall-lights';
  wallPoints.frustumCulled = false;
  wallPoints.renderOrder = 11;
  wallPoints.visible = false;
  group.add(wallPoints);

  /* ── Scratch objects (zero per-frame allocations) ───────────────────── */

  const _m4 = new THREE.Matrix4();
  const _scl = new THREE.Vector3();
  /** The traffic's fleet visuals and the agents' proxies, one list (kept, not made anew). */
  const _all = [];
  let allCount = 0;
  function collect(v) { if (v.ship.fleet) _all[allCount++] = v; }
  const _fwd = new THREE.Vector3();
  const _tmp = new THREE.Vector3();
  const _col = new THREE.Color();
  const _losPt = [0, 0, 0];
  const _cDeck = new THREE.Color(0xfff0cc);
  const _palette = FLEET_HULL_PALETTE.map((hex) => new THREE.Color(hex));

  // Pre-allocated reflection proxies for batched / handed-off Rule 26 lights (zero per-frame allocs).
  const sprites = [];
  const reflectProxies = Array.from({ length: MAX_LIGHT_POINTS }, () => {
    const p = {
      visible: true,
      _x: 0, _y: 0, _z: 0,
      material: { opacity: 0, color: new THREE.Color() },
      getWorldPosition(target) { return target.set(p._x, p._y, p._z); }
    };
    return p;
  });

  let farCount = 0;
  let nearCount = 0;
  let pointCount = 0;
  let reflectCount = 0;

  function emitPoint(x, y, z, r, g, b, a, sizePx) {
    if (pointCount >= MAX_LIGHT_POINTS) return;
    const i3 = pointCount * 3;
    const i4 = pointCount * 4;
    ptPos[i3] = x;
    ptPos[i3 + 1] = y;
    ptPos[i3 + 2] = z;
    ptCol[i4] = r;
    ptCol[i4 + 1] = g;
    ptCol[i4 + 2] = b;
    ptCol[i4 + 3] = a;
    ptSize[pointCount] = sizePx;
    pointCount++;
  }

  function emitReflectProxy(x, y, z, opacity, color) {
    if (reflectCount >= MAX_LIGHT_POINTS) return;
    const proxy = reflectProxies[reflectCount++];
    proxy._x = x;
    proxy._y = y;
    proxy._z = z;
    proxy.material.opacity = opacity;
    proxy.material.color.copy(color);
    sprites[reflectCount - 1] = proxy;
  }

  function clear() {
    farCount = 0;
    nearCount = 0;
    pointCount = 0;
    reflectCount = 0;
    sprites.length = 0;
    _all.length = 0;
    hullMesh.count = 0;
    hullMesh.visible = false;
    ptGeo.setDrawRange(0, 0);
    wallPoints.visible = false;
  }

  return {
    group,
    sprites,
    get farCount() { return farCount; },
    get nearCount() { return nearCount; },
    get lightPoints() { return pointCount; },
    /**
     * Updates fleet hull LODs (near full model vs far instanced hull) and the
     * 1-DC night horizon light layer. Must run after `place()` and
     * `updateShipLights()`.
     */
    update(visuals, opts) {
      const cam = opts.camera;
      const isLite = !!(opts.lite ?? lite);
      const dayMix = opts.dayMix ?? 0;
      const restricted = !!opts.restricted;
      const fogFar = opts.fogFar ?? 14000;
      const pixelRatio = opts.pixelRatio ?? 1;
      const viewHeight = opts.viewHeight ?? 768;
      const lineOfSight = opts.lineOfSight ?? null;
      const elapsed = opts.elapsed ?? 0;

      const camX = cam.position.x;
      const camY = cam.position.y;
      const camZ = cam.position.z;
      cam.getWorldDirection(_fwd);
      const fLen = Math.sqrt(_fwd.x * _fwd.x + _fwd.z * _fwd.z);
      const fx = fLen > 1e-4 ? _fwd.x / fLen : 0;
      const fz = fLen > 1e-4 ? _fwd.z / fLen : 1;
      // Right vector in XZ: (-fz, fx). Generous horizontal frustum margin to avoid edge pop.
      const halfFovRad = (cam.fov * 0.5) * RAD;
      const tanHalfV = Math.tan(halfFovRad);
      const tanHalfH = tanHalfV * (cam.aspect || 1.77) * 1.18 + 0.14;
      // World-space glow sprite height -> screen CSS pixels multiplier (matches THREE.Sprite).
      const pxPerUnit = viewHeight / (2 * Math.max(0.05, tanHalfV));
      const fovBoost = Math.tan(21 * RAD) / Math.max(0.05, tanHalfV);

      const navLit = restricted ? 1 : 1 - smooth(0.3, 0.9, dayMix);
      const wallLit = wallNightIntensity(dayMix);
      const showNav = navLit > 0.01;
      const showWall = wallLit > 0.01;
      const showShapes = dayMix > 0.35;

      let instIdx = 0;
      let deckChecks = 0;
      farCount = 0;
      nearCount = 0;
      pointCount = 0;
      reflectCount = 0;
      allCount = 0;
      visuals.forEach(collect);
      const agents = opts.agents;
      for (let i = 0, n = agents?.length ?? 0; i < n; i++) _all[allCount++] = agents[i];
      _all.length = allCount;
      for (let i = 0; i < allCount; i++) {
        const v = _all[i];
        const s = v.ship;
        if (s.alive === false) continue;

        const px = v.holder.position.x;
        const py = v.holder.position.y;
        const pz = v.holder.position.z;
        const dx = px - camX;
        const dy = py - camY;
        const dz = pz - camZ;
        const d2 = dx * dx + dz * dz;
        const d = Math.sqrt(d2);
        const isFar = selectFleetLod(d, isLite, !!v.fleetFar);
        v.fleetFar = isFar;

        // Toggle individual hull & day shapes vs instanced far hull.
        if (v.built) v.built.group.visible = !isFar;
        if (v.shapes) v.shapes.visible = !isFar && showShapes;

        // Horizontal frustum cull and camera-space depth (matches Three.js r185 linear fog).
        const ahead = dx * fx + dz * fz;
        const lat = Math.abs(-dx * fz + dz * fx);
        const inView = ahead > -60 && lat <= Math.max(0, ahead) * tanHalfH + 70;
        const viewDepth = dx * _fwd.x + dy * _fwd.y + dz * _fwd.z;

        if (isFar) {
          farCount++;
          if (inView && instIdx < MAX_FLEET_HULLS && isFarHullVisible(viewDepth, fogFar)) {
            _scl.set(s.spec.B / REF_B, s.spec.L / REF_L, s.spec.L / REF_L);
            _m4.compose(v.holder.position, v.holder.quaternion, _scl);
            hullMesh.setMatrixAt(instIdx, _m4);
            const seed = Math.abs((s.spec.seed ?? s.id ?? 0) | 0);
            hullMesh.setColorAt(instIdx, _palette[seed % _palette.length]);
            instIdx++;
          }
        } else {
          nearCount++;
        }

        if (!showNav && !showWall) continue;
        const d3 = Math.sqrt(d2 + dy * dy);
        const farFade = showWall ? wallFarFade(d) : 0;
        const fogFade = Number.isFinite(fogFar) ? 1 - smooth(fogFar * 0.6, fogFar * 1.25, d3) : 1;
        const distGain = 1 - 0.55 * smooth(WALL_NEAR_M, WALL_ENVELOPE.farM, d);
        const basePx = clamp((3.4 + 2.4 * distGain) * Math.sqrt(clamp(fovBoost, 0.7, 5.5)), 2.4, 15.0);
        const wallGain = wallLit * farFade * fogFade * (0.48 + 0.42 * distGain);

        // No Sprite objects on distant proxies. Use the same relative bearing,
        // Rule 22 ranges and Rule 26 mounts as updateShipLights, then hand off
        // to the very same point and reflection buffers as promoted vessels.
        let bearing = 0;
        if (v.proxy) {
          if (!inView || fogFade <= 0 || d3 >= 1.6 * 5 * NM) continue;
          _tmp.copy(cam.position);
          v.holder.worldToLocal(_tmp);
          bearing = bearingOfLocal(_tmp.x, _tmp.z);
          if (lineOfSight && (v.mastSight === undefined || elapsed >= v.mastSightNext)) {
            _tmp.fromArray(v.lights[0].def.pos).applyMatrix4(v.holder.matrixWorld);
            _losPt[0] = _tmp.x; _losPt[1] = _tmp.y; _losPt[2] = _tmp.z;
            v.mastSight = lineOfSight(_losPt, s) ? 1 : 0;
            v.mastSightNext = elapsed + 0.35 + (s.id & 7) * 0.03;
          }
          if (v.mastSight === 0) continue;
        }
        let topLight = null;
        let midLight = null;
        let holderUpdated = false;
        const lights = v.lights;

        for (let li = 0; li < lights.length; li++) {
          const l = lights[li];
          const id = l.def?.id;
          const isTop = id === 'allround-green' || id === 'allround-red';
          const isMid = id === 'allround-white';
          if (isTop) topLight = l;
          else if (isMid) midLight = l;

          const isPair = isTop || isMid;
          const lRange = l.range || (2 * NM);
          const rangeFade = smooth(lRange * 1.05, lRange * 1.6, d3);
          const wallW = isPair && showWall ? rangeFade : 0;
          const realW = 1 - wallW;
          const sight = l.sight ?? 1;
          let realA;
          if (v.proxy) {
            realA = visibilityAt(l.def, bearing) * (1 - rangeFade) * fogFade * navLit;
            if (realA <= 0.01) realA = 0;
          } else {
            const batchReal = isFar && (isLite || s.agent != null) && l.sprite.visible;
            if (!batchReal && wallW <= 0) continue;
            realA = l.sprite.visible ? l.sprite.material.opacity * sight : 0;
            l.sprite.visible = false;
          }

          const wallA = (isPair && wallW > 0 && farFade > 0)
            ? wallGain * wallW * sight * (isMid ? 0.92 : 1.0)
            : 0;
          const totalA = Math.min(1, realA + wallA);
          if (totalA <= 0.015) continue;

          if (v.proxy) {
            _tmp.fromArray(l.def.pos).applyMatrix4(v.holder.matrixWorld);
            _col.copy(l.color);
          } else {
            if (!holderUpdated) {
              v.holder.updateMatrixWorld(false);
              holderUpdated = true;
            }
            l.sprite.getWorldPosition(_tmp);
            _col.copy(l.sprite.material.color);
          }

          if (inView) {
            const vz = (_tmp.x - camX) * _fwd.x + (_tmp.y - camY) * _fwd.y + (_tmp.z - camZ) * _fwd.z;
            if (vz > 0.5) {
              const pairBasePx = isMid ? basePx * 0.92 : basePx;
              let sizePx;
              if (realA <= 0.01) {
                sizePx = pairBasePx;
              } else {
                const scale = v.proxy ? opts.glowScale(d3) : l.sprite.scale.x;
                const realPx = pointSizePxFromDepth(scale, vz, pxPerUnit);
                sizePx = wallA <= 0.001 ? realPx : realPx * realW + pairBasePx * wallW;
              }
              emitPoint(_tmp.x, _tmp.y, _tmp.z, _col.r, _col.g, _col.b, totalA, sizePx);
            }
          }

          if (realA >= 0.05) {
            emitReflectProxy(_tmp.x, _tmp.y, _tmp.z, realA, _col);
          }
        }

        // Warm working deck glow (Full FX, night-only, line-of-sight occluded).
        if (!isLite && showWall && inView && farFade > 0) {
          const pairRange = topLight?.range || midLight?.range || (2 * NM);
          const pairWallW = smooth(pairRange * 1.05, pairRange * 1.6, d3);
          if (pairWallW > 0.01) {
            const scaleY = s.spec.L / REF_L;
            const deckY = py + 5.2 * scaleY;
            const topSight = topLight ? (topLight.sight ?? 1) : 1;
            const midSight = midLight ? (midLight.sight ?? 1) : topSight;
            let deckSight;
            if (lineOfSight) {
              if (v.deckSight === undefined || (elapsed >= v.deckSightNext && deckChecks < 8)) {
                if (v.deckSight !== undefined || deckChecks < 8) {
                  _losPt[0] = px; _losPt[1] = deckY; _losPt[2] = pz;
                  v.deckSight = lineOfSight(_losPt, s) ? 1 : 0;
                  v.deckSightNext = elapsed + 0.35 + ((s.id ?? 0) & 7) * 0.03;
                  deckChecks++;
                }
              }
              deckSight = v.deckSight !== undefined ? v.deckSight : midSight;
            } else {
              deckSight = topSight < midSight ? topSight : midSight;
            }
            if (topLight && midLight && topSight === 0 && midSight === 0) deckSight = 0;
            const deckA = wallGain * pairWallW * deckSight * 0.55;
            if (deckA > 0.015) {
              const vzDeck = dx * _fwd.x + (deckY - camY) * _fwd.y + dz * _fwd.z;
              if (vzDeck > 0.5) {
                emitPoint(px, deckY, pz, _cDeck.r, _cDeck.g, _cDeck.b, deckA, basePx * 1.15);
              }
            }
          }
        }
      }

      sprites.length = reflectCount;
      hullMesh.count = instIdx;
      hullMesh.visible = instIdx > 0;
      if (instIdx > 0) {
        hullMesh.instanceMatrix.needsUpdate = true;
        if (hullMesh.instanceColor) hullMesh.instanceColor.needsUpdate = true;
      }

      ptUniforms.uPixelRatio.value = pixelRatio;
      ptGeo.setDrawRange(0, pointCount);
      wallPoints.visible = pointCount > 0;
      if (pointCount > 0) {
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
      }
    },
    clear,
    dispose() {
      clear();
      group.removeFromParent();
      hullMesh.dispose();
      hullGeo.dispose();
      hullMat.dispose();
      ptGeo.dispose();
      ptMat.dispose();
    }
  };
}