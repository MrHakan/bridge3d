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
       lights" for fleet vessels 2.5–12 NM out, and in Lite FX also batches
       far fleet Rule 26 navigation lights so every vessel keeps its lights
       at any range without burning per-sprite draw calls.

   Scene frame (js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { NM } from './colreg/sim-core.js';
import { LIGHT_COLOURS } from './colreg/lights.js';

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

const MAX_FLEET_HULLS = 256;
const MAX_LIGHT_POINTS = 768;
const WALL_NEAR_M = 2.5 * NM;
const WALL_FAR_M = 12 * NM;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Pure near/far LOD decision with hysteresis so a vessel cruising near the
 * cutoff never pops back and forth.
 * @param {number} distM distance from camera in metres
 * @param {{ lite?: boolean, wasFar?: boolean }} [opts]
 * @returns {boolean} true if the vessel should use the instanced far hull
 */
export function selectFleetLod(distM, { lite = false, wasFar = false } = {}) {
  const cutoff = lite ? FLEET_LOD.liteM : FLEET_LOD.fullM;
  if (wasFar) return distM >= cutoff - FLEET_LOD.hysteresisM;
  return distM > cutoff;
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
  attribute vec3 aColor;
  uniform float uPixelRatio;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(aSize * uPixelRatio, 1.5, 42.0);
  }
`;

const WALL_FRAG = /* glsl */`
  precision mediump float;
  uniform sampler2D uMap;
  varying vec3 vColor;
  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    gl_FragColor = vec4(vColor * tex.rgb, tex.a);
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
  const ptCol = new Float32Array(MAX_LIGHT_POINTS * 3);
  const ptSize = new Float32Array(MAX_LIGHT_POINTS);
  const ptGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(ptPos, 3);
  const colAttr = new THREE.BufferAttribute(ptCol, 3);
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
  const _fwd = new THREE.Vector3();
  const _tmp = new THREE.Vector3();
  const _col = new THREE.Color();
  const _cGreen = new THREE.Color(LIGHT_COLOURS.green);
  const _cRed = new THREE.Color(LIGHT_COLOURS.red);
  const _cWhite = new THREE.Color(LIGHT_COLOURS.white);
  const _cDeck = new THREE.Color(0xfff0cc);
  const _palette = FLEET_HULL_PALETTE.map((hex) => new THREE.Color(hex));

  let farCount = 0;
  let nearCount = 0;
  let pointCount = 0;

  function emitPoint(x, y, z, r, g, b, sizePx) {
    if (pointCount >= MAX_LIGHT_POINTS) return;
    const i3 = pointCount * 3;
    ptPos[i3] = x;
    ptPos[i3 + 1] = y;
    ptPos[i3 + 2] = z;
    ptCol[i3] = r;
    ptCol[i3 + 1] = g;
    ptCol[i3 + 2] = b;
    ptSize[pointCount] = sizePx;
    pointCount++;
  }

  function clear() {
    farCount = 0;
    nearCount = 0;
    pointCount = 0;
    hullMesh.count = 0;
    hullMesh.visible = false;
    ptGeo.setDrawRange(0, 0);
    wallPoints.visible = false;
  }

  return {
    group,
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

      const camX = cam.position.x;
      const camZ = cam.position.z;
      cam.getWorldDirection(_fwd);
      let fLen = Math.hypot(_fwd.x, _fwd.z);
      const fx = fLen > 1e-4 ? _fwd.x / fLen : 0;
      const fz = fLen > 1e-4 ? _fwd.z / fLen : 1;
      // Right vector in XZ: (-fz, fx). Generous horizontal frustum margin to avoid edge pop.
      const halfFovRad = (cam.fov * 0.5) * RAD;
      const tanHalfV = Math.tan(halfFovRad);
      const tanHalfH = tanHalfV * (cam.aspect || 1.77) * 1.18 + 0.14;
      // World-space glow sprite height -> screen pixels multiplier (matches THREE.Sprite).
      const pxPerUnit = viewHeight / (2 * Math.max(0.05, tanHalfV));
      const fovBoost = Math.tan(21 * RAD) / Math.max(0.05, tanHalfV);

      const lit = restricted ? 1 : 1 - smooth(0.3, 0.9, dayMix);
      const showWall = lit > 0.01;
      const showShapes = dayMix > 0.35;

      let instIdx = 0;
      farCount = 0;
      nearCount = 0;
      pointCount = 0;

      for (const v of visuals.values()) {
        const s = v.ship;
        if (!s.fleet || s.alive === false) continue;

        const px = v.holder.position.x;
        const py = v.holder.position.y;
        const pz = v.holder.position.z;
        const dx = px - camX;
        const dz = pz - camZ;
        const d = Math.hypot(dx, dz);

        const isFar = selectFleetLod(d, { lite: isLite, wasFar: !!v.fleetFar });
        v.fleetFar = isFar;

        // Toggle individual hull & day shapes vs instanced far hull.
        v.built.group.visible = !isFar;
        if (v.shapes) v.shapes.visible = !isFar && showShapes;

        // Horizontal frustum cull for instanced hulls and horizon points.
        const ahead = dx * fx + dz * fz;
        const lat = Math.abs(-dx * fz + dz * fx);
        const inView = ahead > -60 && lat <= Math.max(0, ahead) * tanHalfH + 70;

        if (isFar) {
          farCount++;
          if (inView && instIdx < MAX_FLEET_HULLS && d <= fogFar * 1.15) {
            _scl.set(s.spec.B / REF_B, s.spec.L / REF_L, s.spec.L / REF_L);
            _m4.compose(v.holder.position, v.holder.quaternion, _scl);
            hullMesh.setMatrixAt(instIdx, _m4);
            const seed = Math.abs((s.spec.seed ?? s.id ?? 0) | 0);
            hullMesh.setColorAt(instIdx, _palette[seed % _palette.length]);
            instIdx++;
          }

          // In Lite FX at night, batch far fleet Rule 26 sprites into the 1-DC Points layer
          // so Rule 26 lights stay visible at any range while saving ~40 sprite draw calls.
          if (isLite && showWall) {
            v.holder.updateMatrixWorld(false);
            for (let li = 0; li < v.lights.length; li++) {
              const l = v.lights[li];
              if (!l.sprite.visible) continue;
              const o = l.sprite.material.opacity;
              l.sprite.visible = false;
              if (!inView || o <= 0.01) continue;
              l.sprite.getWorldPosition(_tmp);
              const ld = Math.max(10, cam.position.distanceTo(_tmp));
              const sizePx = clamp((l.sprite.scale.x / ld) * pxPerUnit, 2.5, 36);
              _col.copy(l.sprite.material.color);
              emitPoint(_tmp.x, _tmp.y, _tmp.z, _col.r * o, _col.g * o, _col.b * o, sizePx);
            }
          }
        } else {
          nearCount++;
        }

        // Night "wall of lights" (2.5–12 NM): iconic East China Sea fishing-fleet band on the horizon.
        if (showWall && inView && d >= WALL_NEAR_M * 0.85 && d <= WALL_FAR_M) {
          const nearFade = smooth(WALL_NEAR_M * 0.85, WALL_NEAR_M * 1.12, d);
          const farFade = 1 - smooth(WALL_FAR_M * 0.72, WALL_FAR_M, d);
          const fogFade = Number.isFinite(fogFar) ? 1 - smooth(fogFar * 0.65, fogFar * 1.35, d) : 1;
          const intensity = lit * nearFade * farFade * fogFade;
          if (intensity > 0.015) {
            const topC = s.status === 'trawling' ? _cGreen : _cRed;
            const scaleY = s.spec.L / REF_L;
            const topY = py + 11.2 * scaleY;
            const midY = py + 8.6 * scaleY;
            const deckY = py + 5.2 * scaleY;
            const distGain = 1 - 0.55 * smooth(WALL_NEAR_M, WALL_FAR_M, d);
            const basePx = clamp((3.4 + 2.4 * distGain) * Math.sqrt(clamp(fovBoost, 0.7, 5.5)), 2.4, 15.0);
            const br = intensity * (0.48 + 0.42 * distGain);
            // Rule 26 vertical pair (green-over-white or red-over-white) + warm working deck glow.
            emitPoint(px, topY, pz, topC.r * br, topC.g * br, topC.b * br, basePx);
            emitPoint(px, midY, pz, _cWhite.r * br * 0.92, _cWhite.g * br * 0.92, _cWhite.b * br * 0.92, basePx * 0.92);
            if (!isLite) {
              emitPoint(px, deckY, pz, _cDeck.r * br * 0.55, _cDeck.g * br * 0.55, _cDeck.b * br * 0.55, basePx * 1.15);
            }
          }
        }
      }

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
