/* ==========================================================================
   Bridge 3D — 3D bridge view
   --------------------------------------------------------------------------
   The out-of-the-window view from own ship's bridge, on colreg3d's render
   engine (scene.js), world builder (sim-world.js), hull models and the
   COLREG light configurations. Ship poses are drawn between the last two
   simulation steps so motion is smooth at any frame rate.

   Scene frame (see js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { initScene } from './colreg/scene.js';
import { buildWorld } from './colreg/sim-world.js';
import { buildAids } from './aids3d.js';
import { nearGlow } from './near-glow.js';
import { buildWheelhouse } from './wheelhouse3d.js';
import { DISPLAY } from './console-displays.js';
import { buildOwnShip, NEAR_DECKS } from './ownship3d.js';
import { createBerthVisual } from './berth3d.js';
import { createModels, shipMesh, buildShore } from './models3d.js';
import { createInstanceCells, instancesOf } from './cull3d.js';
import { buildOcclusionFan } from './occlusion-fan.js';
import { lightAt, lightsLit, sunUp } from './daylight.js';
import { createShipLight } from './ship-light.js';
import { createTerrainMaterial, areaAtmosphere, medAtmosphereAt } from './terrain3d.js';
import { buildCover, coverTexture } from './cover3d.js';
import { createHorizon3d, horizonVisRange, horizonVisibilityFactor } from './horizon3d.js';
import { createDeckWash, createWeather3d, rainClouds } from './weather3d.js';
import { createFishingFleetVisual, selectFleetLod, buildStowNet, stowNetMounts } from './fishing3d.js';
import { createShipMaterials, buildShip, createPartBuilder } from './colreg/ship-models.js';
import { makeGlowTexture, LIGHT_COLOURS } from './colreg/lights.js';
import { mountLights, lightRangeNm, mulberry32, NM, KN } from './colreg/sim-core.js';
import { visibilityAt, bearingOfLocal, angleDelta, norm360 } from './colreg/navigation.js';
import { STEP } from './sim.js';
import { createMobVisual, between, sampleDrawnSea } from './mob3d.js';
import { BODIES } from './almanac.js';
import { altAz } from './celestial.js';
import { createSextantProp } from './sextant3d.js';
import { createSarVisual } from './sar3d.js';
import { createMobCinematic } from './mob-cinematic.js';
import { createGearVisual, DAN_FADE_END_M } from './gear3d.js';
import { createLamp3d } from './lamp3d.js';
import { createSignalLights3d } from './signals3d.js';
import { createPilotVisual } from './pilot3d.js';
import { createHeliVisual } from './heli3d.js';
import { ewmbLight, FLOTSAM_KINDS } from './flotsam.js';
import { buildHsc } from './hsc3d.js';
import { TOWER_RADIUS, metresPerDegree } from './chart/geo.js';
import { SEA_WAVES, syncWaveVectors, rideWaves } from './sea-waves.js';
import { SEA_DRAWN, longFade } from './sea-short.js';
import { createSea3d } from './sea3d.js';

const RAD = Math.PI / 180;
const DEFAULT_FOV = 42;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * The look's limits. A field narrowed to 20° or less is the binoculars' unless she looks down further than
 * `console` (°): then it is a close look at the console's displays, in the wheelhouse.
 */
export const LOOK_LIMITS = Object.freeze({ pitchMin: -45, pitchMax: 20, fovMin: 6, fovMax: 75, binocular: 9, console: -10 });
/** Narrow and not down at the console: through the binoculars. */
export const binocularLook = (l) => l.fov <= 20 && l.pitch > LOOK_LIMITS.console;
/** A field this narrow (°) on one of the console's displays paints it in detail. */
const CLOSE_FOV = 32;
/** A close-up's field (°), and the nearest (m) the eye comes to the display's face. */
const LEAN_FOV = 28, LEAN_MIN_M = 1.25;
/** The most a close-up raises her eye (m): under every wheelhouse's deckhead (0.78 m above it on the yacht). */
const LEAN_RISE_M = 0.45;
/** The least height (m) of her own eye over the sea as drawn below it: her wheelhouse's floor, 1.75 m under it at the most, stays dry. */
const EYE_OVER_SEA = 1.9;
const FACE_X = (DISPLAY.inner + DISPLAY.outer) / 2, FACE_Y = (DISPLAY.top + DISPLAY.bottom) / 2;
const DISPLAYS = Object.freeze(['ecdis', 'radar']);
/** What on the console a click uses: the displays, the telegraph's handle, the VHF's handset and the set, the poster, the alarm monitor. */
const AIMABLE = Object.freeze(['ecdis', 'radar', 'telegraph', 'handset', 'vhf', 'poster', 'alarms']);
/** The displays' corners in the console's frame, round from the foot to port; the rest are js/bridge-gauges.js `corners`. */
const DISPLAY_CORNERS = Object.freeze(Object.fromEntries([['ecdis', -DISPLAY.outer, -DISPLAY.inner], ['radar', DISPLAY.inner, DISPLAY.outer]]
  .map(([k, x0, x1]) => [k, [[x0, DISPLAY.bottom, 0], [x1, DISPLAY.bottom, 0], [x1, DISPLAY.top, 0], [x0, DISPLAY.top, 0]]])));

/**
 * @param {{host: HTMLElement, entries: object[], lite?: boolean}} opts
 */
/** True on a software WebGL renderer (SwiftShader, llvmpipe): no GPU to spare for big textures. */
function softwareRenderer(renderer) {
  try {
    const gl = renderer.getContext();
    let name = String(gl.getParameter(gl.RENDERER) ?? '');
    if (/^WebKit WebGL$/i.test(name)) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) name = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    }
    return /swiftshader|llvmpipe|softpipe|software/i.test(name);
  } catch { return false; }
}

export async function createView3d({ host, entries, lite = false, models: modelsWanted = null }) {
  const scene = await initScene({ host, prefs: { perf: lite ? 'lite' : 'full' } });
  if (!scene || scene.pending) {
    return { failed: true, setSession() {}, setVisible() {}, setDaylight() {}, setConditions() {}, playRecovery() { return Promise.resolve(); }, closeUp() { return false; }, watch() {}, watching: null, binocular: false, look: { yaw: 0, pitch: 0, fov: DEFAULT_FOV }, dispose() {} };
  }
  const { THREE, camera, renderer } = scene;
  scene.vesselAnchor.visible = false;
  scene.targetAnchor.visible = false;
  scene.setRangeProfile('voyage');
  scene.setControlsDriven(false);

  const entryById = new Map(entries.map((e) => [e.id, e]));
  const glowTexture = makeGlowTexture(THREE);
  const dotTexture = makeSoftDotTexture(THREE);
  const materials = createShipMaterials(THREE);
  const terrainMat = createTerrainMaterial(THREE, { renderer, lite: !!scene.lite, clouds: scene.clouds });

  // Locate colreg3d's sky, stars and water meshes/uniforms once so per-area sea/haze overrides
  // and Mediterranean far-horizon range flow in with zero draw calls or allocs.
  let skyUniforms = null;
  let waterUniforms = null;
  let skyMesh = null;
  let starsMesh = null;
  for (const child of scene.scene.children) {
    const u = child.material?.uniforms;
    if (!u) continue;
    if (u.uZenith && u.uHorizon && !skyUniforms) { skyUniforms = u; skyMesh = child; }
    if (u.uOpacity && u.uSize && !starsMesh) starsMesh = child;
    if (u.uDeep && u.uShallow && !waterUniforms) waterUniforms = u;
  }
  // The sea of Full FX in place of colreg3d's water (js/sea3d.js), drawn with the renderer's own `render`: the
  // counting one (`renders`) is for the pictures.
  const drawFrame = renderer.render.bind(renderer);
  const sea3d = createSea3d({ THREE, scene, render: drawFrame, software: softwareRenderer(renderer) });
  // The sun where it is, in a run at dusk (js/daylight.js) and in the compass error and celestial navigation drills:
  // from the date, the run's UTC and her position, once a second, and the light with its altitude. Otherwise
  // colreg3d's fixed sun (by night its moon), and the light as it was set.
  const SUN_FIXED = skyUniforms?.uSunDir.value.clone() ?? null;
  // The same sun through the wheelhouse's windows (js/cabin-light.js).
  const cabinSun = skyUniforms ? { dir: skyUniforms.uSunDir.value, color: skyUniforms.uSunColor.value, horizon: skyUniforms.uHorizon.value, zenith: skyUniforms.uZenith.value, dull: 0 } : null;
  const sunNow = new THREE.Vector3();
  let sunPlacedAt = -Infinity, sunMoved = false, sunFor = null;
  /** The light of the sun at `alt` (°). Well under, with no `real` sky over her, colreg3d's moon takes its place. */
  function lightBySun(alt, real) {
    scene.setDaylight(lightAt(alt));
    if (real || alt > -10) scene.setSun(sunNow, sunUp(alt));
    else scene.setSun(SUN_FIXED, Math.min(1, (-10 - alt) / 3));
  }
  function placeSun(elapsed) {
    const k = session?.celestial?.on ? session.celestial : null;
    const c = session?.compass?.drill ? session.compass : k;
    // The real sky (the stars, the planets and the moon where they stand): celestial navigation, and the
    // compass error by amplitude or by Polaris.
    const sky = k ?? (c && c.mode !== 'sun' ? c : null);
    const by = c ?? (session?.daylight?.dusk ? session.daylight : null);
    if (!by || !SUN_FIXED || !session.projection) {
      if (sunMoved && SUN_FIXED) { scene.setSun(SUN_FIXED, 1); sunMoved = false; }
      if (skyReal) unplaceStars();
      return;
    }
    if (elapsed - sunPlacedAt < 1 && sunFor === session) return;
    sunPlacedAt = elapsed;
    sunFor = session;
    const [lat, lon] = session.projection.toLatLon(session.own.e, session.own.n);
    const p = by.sunAt(session.time, session.utc0, lat, lon), ca = Math.cos(p.alt * RAD);
    // The scene's x runs west and its z north (worldX, worldZ).
    sunNow.set(-Math.sin(p.az * RAD) * ca, Math.sin(p.alt * RAD), Math.cos(p.az * RAD) * ca);
    lightBySun(p.alt, !!sky);
    sunMoved = true;
    if (sky) { placeStars(sky, lat, lon, p.alt); placeSunDisc(p.alt); }
    else if (skyReal) unplaceStars();
    // The sextant on the chart table, once the wheelhouse is furnished.
    if (k && !sextant.placed && ownVisual?.cabin?.props && elapsed - sextantTried > 5) { sextantTried = elapsed; sextant.place(ownVisual.cabin); }
    else if (!k && sextant.placed) sextant.place(null);
  }
  const sextant = createSextantProp(THREE);
  let sextantTried = -Infinity;
  // Celestial navigation (js/celestial-drill.js): colreg3d's starfield gives way to the navigational stars and
  // planets where the almanac has them, from her position at the run's UTC, once a second; the stars come out as
  // the sun goes down.
  const starAttr = starsMesh?.geometry.getAttribute('position') ?? null;
  const STARS_RANDOM = starAttr ? starAttr.array.slice() : null;
  const SKY_BODIES = BODIES.filter((b) => b !== 'Sun' && b !== 'Moon');
  let skyReal = false;
  /** How far the stars are out, set with them; held every frame, as the scene has its own by the light. */
  let starsOut = 0;
  function holdStars() {
    if (!skyReal || !starsMesh) return;
    starsMesh.material.uniforms.uOpacity.value = starsOut;
    starsMesh.visible = starsOut > 0.02;
  }
  function placeStars(k, lat, lon, sunAlt) {
    if (!starAttr || !skyUniforms) return;
    skyReal = true;
    const a = starAttr.array, ms = k.msAt(session.time);
    let n = 0;
    for (const name of SKY_BODIES) {
      const q = altAz(name, ms, lat, lon);
      if (q.hc < 0.5 || n >= starAttr.count) continue;
      const cq = Math.cos(q.hc * RAD);
      a[n * 3] = -Math.sin(q.zn * RAD) * cq * 2200;
      a[n * 3 + 1] = Math.sin(q.hc * RAD) * 2200;
      a[n * 3 + 2] = Math.cos(q.zn * RAD) * cq * 2200;
      n++;
    }
    starsMesh.geometry.setDrawRange(0, n);
    starAttr.needsUpdate = true;
    placeMoon(k, lat, lon, ms);
    // The stars show from the sun 3° under.
    starsOut = sunAlt < 0 ? Math.min(1, Math.max(0, (-sunAlt - 3) / 5)) : 0;
    holdStars();
  }
  // The moon where it stands, lit on the sun's side (its phase), in the real sky: a small sphere at the
  // stars' distance inside the sky dome (it follows the eye with it), its real size (0.52°).
  let moon = null;
  function placeMoon(k, lat, lon, ms) {
    if (!skyMesh || !skyUniforms) return;
    if (!moon) {
      moon = new THREE.Mesh(
        new THREE.SphereGeometry(2100 * Math.tan(0.26 * RAD), 24, 12),
        new THREE.ShaderMaterial({
          uniforms: { uSunDir: skyUniforms.uSunDir },
          vertexShader: 'varying vec3 vN; void main() { vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          // The sunlit half only: the dark limb shows the sky behind it.
          fragmentShader: 'uniform vec3 uSunDir; varying vec3 vN; void main() { float l = dot(normalize(vN), normalize(uSunDir)); if (l < 0.0) discard; gl_FragColor = vec4(vec3(0.86, 0.84, 0.76) * (0.75 + 0.25 * l), 1.0); }',
          fog: false
        })
      );
      moon.name = 'sky-moon';
      skyMesh.add(moon);
    }
    const q = altAz('Moon', ms, lat, lon), cq = Math.cos(q.hc * RAD);
    moon.visible = q.hc > -1;
    moon.position.set(-Math.sin(q.zn * RAD) * cq * 2100, Math.sin(q.hc * RAD) * 2100, Math.cos(q.zn * RAD) * cq * 2100);
  }
  // The sun's disc in the real sky, its real size (0.53°), where she sees it: rising or setting, its lower limb
  // against the sea horizon (the compass error by amplitude).
  let sunDisc = null;
  function placeSunDisc(alt) {
    if (!skyMesh) return;
    if (!sunDisc) {
      sunDisc = new THREE.Mesh(new THREE.SphereGeometry(2100 * Math.tan(0.267 * RAD), 24, 12), new THREE.MeshBasicMaterial({ color: 0xffefb8, fog: false, toneMapped: false }));
      sunDisc.name = 'sky-sun';
      skyMesh.add(sunDisc);
    }
    sunDisc.visible = alt > -1;
    sunDisc.position.copy(sunNow).multiplyScalar(2100);
  }
  function unplaceStars() {
    skyReal = false;
    if (moon) moon.visible = false;
    if (sunDisc) sunDisc.visible = false;
    starAttr.array.set(STARS_RANDOM);
    starAttr.needsUpdate = true;
    starsMesh.geometry.setDrawRange(0, Infinity);
  }
  // The sea horizon on screen where she looks, for the sextant's horizon glass (js/main.js).
  const hzAt = new THREE.Vector3(), hzDir = new THREE.Vector3();
  function horizonY() {
    camera.getWorldDirection(hzDir);
    hzDir.y = 0;
    if (hzDir.lengthSq() < 1e-9) return null;
    hzDir.normalize();
    camera.getWorldPosition(hzAt).addScaledVector(hzDir, 40000);
    hzAt.y = 0;
    hzAt.project(camera);
    return (1 - (hzAt.y + 1) / 2) * renderer.domElement.clientHeight;
  }
  const VOYAGE_FAR = camera.far;
  const VOYAGE_SKY_SCALE = skyMesh?.scale.x ?? 11;
  let horizonRangeOn = false;
  function setHorizonRange(on) {
    if (horizonRangeOn === on) return;
    horizonRangeOn = on;
    // Stars inside the sky (231 km, the sky's faces at 232.6 km), both inside far, as colreg/scene.js has them;
    // the far coasts (to 180 km) well in front of the stars' depth.
    camera.far = on ? 250000 : VOYAGE_FAR;
    camera.updateProjectionMatrix();
    if (skyMesh) skyMesh.scale.setScalar(on ? 92 : VOYAGE_SKY_SCALE);
    if (starsMesh) starsMesh.scale.setScalar(on ? 105 : VOYAGE_SKY_SCALE);
  }
  const NIGHT_ATMO = {
    deep: new THREE.Color(0x020509),
    shallow: new THREE.Color(0x0b2a2e),
    fog: new THREE.Color(0x060d18),
    horizon: new THREE.Color(0x0a1c2e),
    zenith: new THREE.Color(0x030711)
  };
  const dayAtmo = {
    deep: new THREE.Color(),
    shallow: new THREE.Color(),
    fog: new THREE.Color(),
    horizon: new THREE.Color(),
    zenith: new THREE.Color()
  };
  const medAtmo = { deep: 0, shallow: 0, fog: 0, horizon: 0, zenith: 0, dayHaze: 0.07 };
  let activeAtmo = null;
  let atmoIsMed = false;
  let atmoLastUpdate = -Infinity;
  let atmoOriginLat = 0, atmoOriginLon = 0, atmoKLat = 0, atmoKLon = 0;
  function syncMedOrigin(area) {
    const origin = area?.projection ?? area?.chart?.origin;
    const oLat = origin?.lat0 ?? origin?.lat;
    const oLon = origin?.lon0 ?? origin?.lon;
    if (!Number.isFinite(oLat) || !Number.isFinite(oLon)) return false;
    atmoOriginLat = oLat;
    atmoOriginLon = oLon;
    const m = metresPerDegree(oLat);
    atmoKLat = 1 / m.lat;
    atmoKLon = 1 / m.lon;
    return true;
  }
  function updateMedAtmosphere(e = 0, n = 0) {
    const lat = atmoOriginLat + n * atmoKLat;
    const lon = atmoOriginLon + e * atmoKLon;
    medAtmosphereAt(lat, lon, medAtmo);
    dayAtmo.deep.setHex(medAtmo.deep);
    dayAtmo.shallow.setHex(medAtmo.shallow);
    dayAtmo.fog.setHex(medAtmo.fog);
    dayAtmo.horizon.setHex(medAtmo.horizon);
    dayAtmo.zenith.setHex(medAtmo.zenith);
  }
  function setAreaAtmosphere(area) {
    const prev = activeAtmo;
    atmoLastUpdate = -Infinity;
    if (area?.id === 'med') {
      atmoIsMed = true;
      activeAtmo = medAtmo;
      if (syncMedOrigin(area)) updateMedAtmosphere(session?.own?.e ?? 0, session?.own?.n ?? 0);
      else updateMedAtmosphere(0, 0);
      return;
    }
    atmoIsMed = false;
    activeAtmo = areaAtmosphere(area?.scenario?.voyage?.dust ? 'suez-dust' : area?.id);
    if (activeAtmo) {
      dayAtmo.deep.setHex(activeAtmo.deep);
      dayAtmo.shallow.setHex(activeAtmo.shallow);
      dayAtmo.fog.setHex(activeAtmo.fog);
      dayAtmo.horizon.setHex(activeAtmo.horizon);
      dayAtmo.zenith.setHex(activeAtmo.zenith);
    } else if (prev) {
      scene.setHaze?.(scene.haze ?? 0);
    }
  }
  const asItIs = (color) => color;
  function applyAreaAtmosphere(dayMix) {
    if (!activeAtmo) return;
    // Dust keeps its own colour under any sky.
    const air = activeAtmo.dust ? asItIs : scene.overcast;
    if (waterUniforms) {
      scene.light(waterUniforms.uDeep.value, 'deep', NIGHT_ATMO, dayAtmo, dayMix);
      scene.light(waterUniforms.uShallow.value, 'shallow', NIGHT_ATMO, dayAtmo, dayMix);
      air(scene.light(waterUniforms.uFogColor.value, 'fog', NIGHT_ATMO, dayAtmo, dayMix));
      air(scene.light(waterUniforms.uHorizon.value, 'horizon', NIGHT_ATMO, dayAtmo, dayMix));
    }
    if (skyUniforms) {
      air(scene.light(skyUniforms.uFogColor.value, 'fog', NIGHT_ATMO, dayAtmo, dayMix));
      air(scene.light(skyUniforms.uHorizon.value, 'horizon', NIGHT_ATMO, dayAtmo, dayMix));
      scene.light(skyUniforms.uZenith.value, 'zenith', NIGHT_ATMO, dayAtmo, dayMix);
      if (activeAtmo.dayHaze) {
        const baseHaze = (scene.haze ?? 0) * 0.92;
        skyUniforms.uHaze.value = Math.max(baseHaze, activeAtmo.dayHaze * dayMix);
      }
    }
    if (scene.scene.fog) {
      air(scene.light(scene.scene.fog.color, 'fog', NIGHT_ATMO, dayAtmo, dayMix));
      renderer.setClearColor(scene.scene.fog.color, 1);
    }
  }
  const shapeMat = new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.92 });
  const shapeGeo = { ball: new THREE.SphereGeometry(0.5, 14, 10), cone: new THREE.ConeGeometry(0.5, 1, 14), cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 14) };
  const root = new THREE.Group();
  root.name = 'bridge3d';
  scene.scene.add(root);
  const horizon = createHorizon3d(THREE, root, { lite: !!scene.lite || softwareRenderer(renderer) });

  const look = { yaw: 0, pitch: -1.5, fov: 48 };
  const visuals = new Map();
  // The console's display centres and the view's direction, for its close-ups.
  const faceAt = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], viewDir = new THREE.Vector3();
  // Stepped up to a display (closeUp): which, and where the eye is (in the ship's frame).
  let lean = null;
  let wing = 0;
  const tmp = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  let world = null;
  let fadingWorld = null;
  let fadeInUniform = null;
  let fadeOutUniform = null;
  let fadeStart = NaN;
  const TERRAIN_FADE_S = 0.38;
  let deferRev = -1;
  let deferSince = -1;
  const seabedView = { texture: null, x0: 1, z0: 0, x1: 0, z1: 0 };
  let aids = null;
  let worldArea = null;
  let chartBridges = null;
  let cityLights = null;
  let shore = null;
  let woods = null;
  let cover = null;
  // What the ships are made of and their light (js/ship-light.js), in the sky's own colours.
  const shipLight = createShipLight(THREE, { horizon: skyUniforms?.uHorizon.value, zenith: skyUniforms?.uZenith.value, lite: !!scene.lite });
  shipLight.patch(materials.paint);
  // Textured ships, shore buildings and wheelhouse furniture: the HD set in full FX, the standard
  // one in Lite FX, where the ship in the binoculars wears its HD file (focusHd). A software
  // renderer (no GPU) gets a step less: the standard set in full FX, none in Lite. `?models=hd|std|none`
  // sets it.
  const modelTier = ['hd', 'std', 'none'].includes(modelsWanted) ? modelsWanted
    : softwareRenderer(renderer) ? (scene.lite ? 'none' : 'std') : (scene.lite ? 'std' : 'hd');
  const models = modelTier === 'none' ? null : createModels(THREE, { hd: modelTier === 'hd', lite: !!scene.lite, shipLight });
  models?.ready.then(() => {
    if (!models.size) return;
    for (const v of visuals.values()) fitModel(v);
    if (ownVisual) { fitModel(ownVisual); ownVisual.cabin?.furnish(models); }
    if (worldArea && !shore) addShore(worldArea);
  });
  let session = null;
  let ownVisual = null;
  let visible = true;
  let paused = false;
  // What the console's ECDIS and radar displays show (main.js): asked only when they repaint.
  let consoleFeed = null;

  // World translation added to session (e, n) so a frame rebase (js/rebase.js) leaves own ship,
  // the camera and the world-space water shader stationary. Bound to 400 km (~22 moves, roughly a
  // day of passage) and reset to zero on the next move so shader world coordinates stay well
  // within float32 precision; a single sea-pattern pop a day of passage is acceptable.
  const RENDER_OFFSET_MAX = 400_000;
  const renderOffset = { e: 0, n: 0 };
  const worldX = (e) => -(e + renderOffset.e);
  const worldZ = (n) => n + renderOffset.n;

  function onSessionRebase(T) {
    if (!session) return;
    const oldE = (session.own.e - T.tx) / T.sx;
    const oldN = (session.own.n - T.ty) / T.sy;
    const prevE = renderOffset.e;
    const prevN = renderOffset.n;
    let nextE = prevE + (oldE - session.own.e);
    let nextN = prevN + (oldN - session.own.n);
    if (Math.hypot(nextE, nextN) > RENDER_OFFSET_MAX) {
      nextE = 0;
      nextN = 0;
    }
    renderOffset.e = nextE;
    renderOffset.n = nextN;
    // Own ship's render-space delta (zero on ordinary rebases; ~400 km when the bound resets).
    const shiftX = -(session.own.e + nextE) - (-(oldE + prevE));
    const shiftZ = (session.own.n + nextN) - (oldN + prevN);
    if (Math.abs(shiftX) > 1e-3 || Math.abs(shiftZ) > 1e-3) weather.shift(shiftX, shiftZ);
  }

  function detachRebase() {
    if (!session?.onRebase) return;
    const idx = session.onRebase.indexOf(onSessionRebase);
    if (idx >= 0) session.onRebase.splice(idx, 1);
  }

  /* ── Ships ─────────────────────────────────────────────────────────── */

  function buildShapes(defs, mounts, spec) {
    if (!defs?.length) return null;
    const m = mounts.shapes ?? mounts.stack;
    const d = m.diameter ?? clamp(spec.L / 60, 0.6, 1.5) * 1.7;
    const group = new THREE.Group();
    let y = m.top;
    const gap = Math.max(m.step ?? 1.5, d * 1.55);
    const put = (geo, sy, flip, dy = 0) => {
      const mesh = new THREE.Mesh(geo, shapeMat);
      mesh.scale.set(d, d * sy, d);
      mesh.position.set(m.x ?? 0, y + dy, m.z);
      if (flip) mesh.rotation.x = Math.PI;
      group.add(mesh);
    };
    for (const def of defs) {
      for (let i = 0; i < (def.count ?? 1); i++) {
        if (def.shape === 'ball') put(shapeGeo.ball, 1, false);
        else if (def.shape === 'cylinder') put(shapeGeo.cylinder, m.diameter ? 2 : 1.6, false);
        else if (def.shape === 'diamond') { put(shapeGeo.cone, 0.8, false, d * 0.4); put(shapeGeo.cone, 0.8, true, -d * 0.4); }
        else if (def.shape === 'cone') {
          const together = def.arrangement === 'apexes-together';
          put(shapeGeo.cone, 1, def.arrangement === 'apex downwards' || (together && i === 0));
          if (together && i === 0) { y -= d * 1.05; continue; }
        } else continue;
        y -= gap;
      }
    }
    return group;
  }

  function disposeConfiguration(v) {
    for (const l of v.lights) { l.sprite.removeFromParent(); l.sprite.material.dispose(); }
    v.lights = [];
    v.shapes?.removeFromParent();
    v.shapes = null;
  }

  function setConfiguration(v, entryId) {
    disposeConfiguration(v);
    v.entryId = entryId;
    const entry = entryId ? entryById.get(entryId) : null;
    if (!entry) return;
    const L = v.ship.spec.L;
    for (const def of mountLights(entry, v.built.mounts)) {
      const mat = nearGlow(new THREE.SpriteMaterial({
        map: glowTexture, color: LIGHT_COLOURS[def.colour] ?? LIGHT_COLOURS.white, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0
      }));
      const sprite = new THREE.Sprite(mat);
      sprite.position.fromArray(def.pos);
      sprite.renderOrder = 11;
      sprite.visible = false;
      v.holder.add(sprite);
      v.lights.push({ def, sprite, range: lightRangeNm(def.id, L) * NM, base: L >= 50 ? 1.9 : L >= 20 ? 1.4 : 0.9, sight: 1 });
    }
    v.shapes = buildShapes(entry.dayShapes, v.built.mounts, v.ship.spec);
    if (v.shapes) v.holder.add(v.shapes);
  }

  /** Anchored stow-net boats show Rule 30 anchor light(s) and ball, never fishing lights. */
  function visualEntryId(s) {
    if (s.gear?.kind === 'stow' && (s.status === 'anchored' || s.speed === 0)) {
      return s.spec.L >= 50 ? 'anchored-50m-and-over' : 'anchored-under-50m';
    }
    return s.entryId;
  }

  /** Swaps a ship's procedural hull for its textured model; lights and shapes keep their mounts. */
  function fitModel(v) {
    // Her bridge looks out over her own procedural model: a textured hull is closed around the eye.
    if (v.ship.hsc || v.ship.gear?.kind === 'stow' || v.model || !models?.size || (v.isOwn && !v.decked)) return;
    const m = models.get(v.ship.spec.type);
    if (!m) return;
    for (const child of v.built.group.children) child.visible = false;
    v.model = shipMesh(THREE, m, v.ship.spec);
    v.built.group.add(v.model);
  }

  /*
   * Lite FX: the ship nearest the middle of the binoculars, within HD_RANGE, swaps to its HD
   * file; it goes back to the standard one when the binoculars come down or move off it.
   */
  const HD_RANGE = 6000;
  let hdFocus = null;
  let hdCheck = 0;
  function wearHd(v, on) {
    if (!v?.model) return;
    const key = v.model.userData.model;
    if (on) {
      if (v.hdWanted) return;
      v.hdWanted = true;
      // A ship built here (js/ship-yard.js) has the one look, her best.
      if (models.get(key)?.built) { v.hdOn = true; return; }
      models.hd(key).then((m) => {
        if (!m || !v.hdWanted || !v.model) return;
        v.model.geometry = m.geometry;
        v.model.material = m.material;
        v.hdOn = true;
      });
    } else if (v.hdWanted) {
      v.hdWanted = false;
      const std = models.get(key);
      if (v.hdOn && std && !std.built) { v.model.geometry = std.geometry; v.model.material = std.material; }
      v.hdOn = false;
      models.release(key);
    }
  }
  function focusHd(elapsed) {
    if (!models || models.hdSet || !models.size) return;
    if (!binocularLook(look)) { if (hdFocus) { wearHd(hdFocus, false); hdFocus = null; } return; }
    if (elapsed - hdCheck < 0.4) return;
    hdCheck = elapsed;
    camera.getWorldDirection(tmpDir);
    let best = null, bestScore = Infinity;
    const limit = Math.cos(Math.min(look.fov, 20) * RAD * 0.6);
    for (const v of visuals.values()) {
      if (!v.model || v.fleetFar) continue;
      v.holder.getWorldPosition(tmpPos).sub(camera.position);
      const d = tmpPos.length();
      if (d > HD_RANGE || d < 1) continue;
      const c = tmpPos.dot(tmpDir) / d;
      if (c < limit) continue;
      const score = (1 - c) * 1e4 + d * 1e-3;
      if (score < bestScore) { bestScore = score; best = v; }
    }
    if (best === hdFocus) return;
    if (hdFocus) wearHd(hdFocus, false);
    hdFocus = best;
    if (best) wearHd(best, true);
  }

  function addShore(area) {
    // Among a town's own blocks (js/cover3d.js) the models are for what she passes close by.
    shore = buildShore(THREE, models, area, world.group.getObjectByName('town'), area.cover ? { near: 1200 } : {});
    world.group.add(shore.group);
  }

  function createVisual(ship, isOwn = false) {
    const built = ship.hsc ? buildHsc(THREE, ship.spec, materials, { lite: scene.lite })
      : ship.gear?.kind === 'stow' ? buildStowNet(THREE, ship.spec, materials)
      : buildShip(THREE, ship.spec, materials);
    const holder = new THREE.Group();
    holder.add(built.group);
    root.add(holder);
    const v = {
      ship, built, holder, isOwn, lights: [], shapes: null, entryId: undefined,
      phase: (ship.spec.seed % 1000) / 159, prevHeading: ship.heading, rot: 0, roll: 0,
      at: { e: ship.e, n: ship.n, heading: ship.heading }
    };
    if (isOwn) {
      // Hoist the Rule 28 signals on the foremast yard, in sight of the bridge.
      // The ordinary masthead lights are screened aft; leave those dark here.
      if (ship.underwayStatus === 'cbd') {
        const [, top, z] = built.mounts.mastheadFwd;
        built.mounts.stack = { x: 1.47, z, top: top - 2.1, step: 2.4 };
        built.mounts.shapes = { x: -1.47, z, top: top - 3.8, diameter: 1.2 };
      }
      // Keep the original exterior for the recovery camera. The cabin is a sibling
      // of the near hull, never a child of the light-occluding geometry.
      v.decked = NEAR_DECKS.has(ship.spec.type);
      v.near = v.decked ? buildOwnShip(THREE, ship.spec, built.mounts, scene.lite, shipLight)
        : { group: new THREE.Group(), setDaylight() {}, dispose() { this.group.removeFromParent(); } };
      v.cabin = buildWheelhouse(THREE, ship.spec, built.mounts.eye, scene.lite, session?.area?.chart ?? null);
      if (v.near.deck) v.wash = createDeckWash(THREE, v.near, ship.spec, scene.lite);
      holder.add(v.near.group, v.cabin.group);
      built.group.visible = !v.decked;
      if (models?.size) v.cabin.furnish(models);
    }
    fitModel(v);
    setConfiguration(v, visualEntryId(ship));
    return v;
  }

  function disposeVisual(v) {
    if (v === hdFocus) hdFocus = null;
    wearHd(v, false);
    disposeConfiguration(v);
    v.cabin?.dispose();
    v.wash?.dispose();
    v.near?.dispose();
    v.built.dispose();
    v.holder.removeFromParent();
  }

  /** Pose between the previous simulation step and the latest one. */
  function poseOf(s, alpha, out) {
    const p = s.pose0;
    if (!p || Math.abs(s.e - p.e) + Math.abs(s.n - p.n) > 60) {
      out.e = s.e; out.n = s.n; out.heading = s.heading;
      return out;
    }
    out.e = p.e + (s.e - p.e) * alpha;
    out.n = p.n + (s.n - p.n) * alpha;
    out.heading = norm360(p.heading + angleDelta(p.heading, s.heading) * alpha);
    return out;
  }

  // Agent trawlers of the same length have the same dimensions and mounts. Keep
  // just the light layout for an instanced hull, not a model or a set of sprites.
  const trawlerMounts = new Map();
  const trawlLights = new Map(), netLights = new Map(), stowLights = new Map();
  function agentLights(s) {
    const L = s.spec.L;
    const kind = s.gear?.kind;
    const isStow = kind === 'stow';
    const layouts = isStow ? stowLights : (kind === 'nets' ? netLights : trawlLights);
    let lights = layouts.get(L);
    if (lights) return lights;
    let mounts;
    if (isStow) {
      mounts = stowNetMounts(s.spec);
    } else {
      mounts = trawlerMounts.get(L);
      if (!mounts) {
        const built = buildShip(THREE, s.spec, materials);
        mounts = built.mounts;
        trawlerMounts.set(L, mounts);
        built.dispose();
      }
    }
    lights = [];
    const entry = entryById.get(visualEntryId(s));
    for (const def of mountLights(entry, mounts)) {
      lights.push({ def, range: lightRangeNm(def.id, L) * NM, color: new THREE.Color(LIGHT_COLOURS[def.colour]) });
    }
    layouts.set(L, lights);
    return lights;
  }

  const agentProxies = new Map();
  const agentList = [];
  const gearVisuals = new Map();
  function pruneAgent(v, id) {
    if (v.mark === mark) return;
    gearVisuals.delete(id);
    agentProxies.delete(id);
  }
  function pruneVisual(v, id) {
    if (v.mark === mark) return;
    disposeVisual(v);
    visuals.delete(id);
    if (gearVisuals.get(id) === v) gearVisuals.delete(id);
  }

  function placeAgents(list, t, dt, alpha) {
    let count = 0;
    for (let i = 0, n = list?.length ?? 0; i < n; i++) {
      const s = list[i];
      const dx = worldX(s.e) - camera.position.x, dz = worldZ(s.n) - camera.position.z;
      const d2 = dx * dx + dz * dz;
      let v = agentProxies.get(s.id);
      const far = selectFleetLod(Math.sqrt(d2), scene.lite, v?.fleetFar);
      if (!v || far !== v.fleetFar) {
        if (far) {
          v = { holder: new THREE.Object3D(), lights: agentLights(s), fleetFar: true, proxy: true,
            phase: (s.spec.seed % 1000) / 159, prevHeading: s.heading, rot: 0, roll: 0,
            at: { e: s.e, n: s.n, heading: s.heading } };
        } else {
          // A near agent joins the ordinary ship, day-shape and light passes, not the traffic.
          v = createVisual(s);
          v.fleetFar = false;
          visuals.set(s.id, v);
        }
        agentProxies.set(s.id, v);
      }
      v.ship = s;
      v.mark = mark;
      place(v, s, t, dt, alpha);
      if (far) agentList[count++] = v;
      // Keep both partners and the entire possible reach of a drift net. gear3d
      // tests the vessel, midpoint and net end, including the lantern fade tail.
      const reach = DAN_FADE_END_M + (s.gear?.length ?? 0);
      if (s.gear && d2 <= reach * reach) gearVisuals.set(s.id, v);
      else gearVisuals.delete(s.id);
    }
    agentList.length = count;
    agentProxies.forEach(pruneAgent);
    return agentList;
  }

  // The traffic on the long waves (js/sea-waves.js `rideWaves`), at the water's time.
  const ride = { heave: 0, pitch: 0, roll: 0 };
  let rideDist = 0, seaClock = 0;
  const rideFade = (len) => longFade(len, rideDist);
  // Her own bridge's sea motion (roll, pitch, heave and heel): 1, or less for those it upsets.
  let ownMotion = 1;
  function place(v, s, t, dt, alpha) {
    const L = s.spec.L;
    const chop = session.sea.chop;
    const size = clamp(70 / L, 0.12, 1.6);
    const at = poseOf(s, alpha, v.at);
    if (dt > 0) {
      const turn = angleDelta(v.prevHeading, at.heading) / dt;
      v.rot += (turn - v.rot) * Math.min(1, dt * 1.5);
      v.prevHeading = at.heading;
    }
    const kn = Math.max(0, s.speed / KN);
    const heel = -clamp(v.rot * kn * 0.0035, -0.08, 0.08);
    const heave = Math.sin((t * Math.PI * 2) / (5 + L * 0.02) + v.phase) * 0.35 * chop * size;
    if (s === session.own) {
      // Same fixed ticks as the log and inclinometer. Steady bridge and Lite FX never alter the drill.
      const h = session.heavyweather, p = h.prev, m = h.m, k = ownMotion;
      const r = (p.incline + alpha * (m.incline - p.incline)) * k;
      v.holder.position.set(worldX(at.e), (p.heave + alpha * (m.heave - p.heave)) * k, worldZ(at.n));
      v.holder.rotation.set((p.pitch + alpha * (m.pitch - p.pitch)) * k, -at.heading * RAD, r, 'YXZ');
      // A small craft's wheelhouse is near the water: she rides up on the sea as it is drawn, never with it over her floor.
      if (v.built.mounts.eye) {
        v.holder.localToWorld(tmp.fromArray(v.built.mounts.eye));
        sampleDrawnSea(tmp.x, tmp.z, seaClock, chop, !!scene.lite, camera.position.x, camera.position.z, true, floatSea);
        v.holder.position.y += Math.max(0, floatSea.h + EYE_OVER_SEA - tmp.y);
      }
      v.roll = r;
      v.wash?.update(h.wash, t, scene.dayMix);
      return;
    }
    const rollT = 6 + L * 0.035;
    let roll = Math.sin((t * Math.PI * 2) / rollT + v.phase * 1.3) * 0.05 * chop * size + heel;
    let pitch = Math.sin((t * Math.PI * 2) / (4.5 + L * 0.02) + v.phase * 0.7) * 0.014 * chop * size;
    const x = worldX(at.e), z = worldZ(at.n);
    let y = heave;
    if (SEA_DRAWN.fine) {
      // The long waves are drawn out to where she is: she rides them, and less of a swing of her own.
      rideDist = Math.hypot(x - camera.position.x, z - camera.position.z);
      const h = at.heading * RAD, r = rideWaves(ride, x, z, -Math.sin(h), Math.cos(h), L, s.spec.B, seaClock, chop, rideFade);
      y = heave * 0.4 + r.heave; pitch = pitch * 0.4 + r.pitch * 0.8; roll = roll * 0.6 + r.roll * 0.6;
    }
    v.holder.position.set(x, y, z);
    v.holder.rotation.set(pitch, -at.heading * RAD, roll, 'YXZ');
    v.roll = roll;
  }

  /* ── Light visibility ──────────────────────────────────────────────── */

  const tanRef = Math.tan((DEFAULT_FOV / 2) * RAD);
  const glowScale = (d) => d * 0.0095 * (Math.tan((camera.fov / 2) * RAD) / tanRef);

  function lineOfSight(to, exclude = null) {
    const a = camera.position;
    const dx = to[0] - a.x, dy = to[1] - a.y, dz = to[2] - a.z;
    if (world) {
      const wx = world.group.position.x, wz = world.group.position.z;
      for (let k = 1; k < 16; k++) {
        const t = k / 16;
        const y = a.y + dy * t;
        if (y < 300 && world.groundAt(wx - (a.x + dx * t), (a.z + dz * t) - wz) > y + 0.5) return false;
      }
    }
    const len2 = dx * dx + dz * dz;
    if (len2 < 1) return true;
    const check = (v) => {
      if (v.ship === exclude || v.isOwn) return false;
      const at = v.at ?? v.ship;
      const cx = worldX(at.e), cz = worldZ(at.n);
      const t = ((cx - a.x) * dx + (cz - a.z) * dz) / len2;
      if (t <= 0.02 || t >= 0.98) return false;
      const px = a.x + dx * t, pz = a.z + dz * t;
      const off = Math.hypot(cx - px, cz - pz);
      const along = Math.abs(Math.sin(Math.atan2(dx, dz) + at.heading * RAD));
      const half = Math.max(v.ship.spec.B / 2, (v.ship.spec.L / 2) * along);
      if (off > half) return false;
      const top = v.ship.spec.D - v.ship.spec.T + Math.min(32, v.ship.spec.L * 0.09);
      return a.y + dy * t < top;
    };
    for (const v of visuals.values()) if (check(v)) return false;
    return !ownStructureBlocks(to);
  }

  /**
   * Own ship's superstructure, masts and cargo hide lights behind them. Her
   * near decks hide a glow by depth too (js/near-glow.js), but not a light
   * past half its distance (a long ship's bow) and not its reflection or its
   * lantern's lens: this test does. Transparent parts such as
   * wheelhouse windows do not. The eye is fixed in the ship, so what blocks a
   * direction is cached per 1° of relative bearing and 0.5° of elevation and
   * worked out the first time that direction is asked (js/occlusion-fan.js).
   */
  const rayDir = new THREE.Vector3(), eyeLocal = new THREE.Vector3(), shipTurn = new THREE.Quaternion();
  const occlusion = { key: '', near: new Map(), fan: null };
  const opaque = (o) => o.isMesh && o.visible && !(Array.isArray(o.material) ? o.material.every((m) => m.transparent) : o.material?.transparent);
  function ownStructureBlocks(to) {
    if (!ownVisual) return false;
    rayDir.set(to[0], to[1], to[2]).sub(camera.position);
    const dist = rayDir.length();
    if (dist < 1) return false;
    rayDir.divideScalar(dist);
    const holder = ownVisual.holder;
    // place() has moved the holder since the last render; bring its matrix up to date.
    holder.updateWorldMatrix(true, false);
    eyeLocal.copy(camera.position);
    holder.worldToLocal(eyeLocal);
    // A new visual (another ship or configuration) or another eye position starts a new cache.
    const structure = ownVisual.decked && ownVisual.near.group.visible ? ownVisual.near.group : ownVisual.built.group;
    const key = `${structure.uuid}:${Math.round(eyeLocal.x)},${Math.round(eyeLocal.y)},${Math.round(eyeLocal.z)}`;
    if (key !== occlusion.key) { occlusion.key = key; occlusion.near.clear(); occlusion.fan = null; }
    holder.getWorldQuaternion(shipTurn).invert();
    const local = tmp.copy(rayDir).applyQuaternion(shipTurn);
    const az = Math.round(Math.atan2(local.x, local.z) / RAD) & 511;
    const el = Math.round(Math.asin(Math.max(-1, Math.min(1, local.y))) / RAD * 2) + 180;
    const bucket = az * 1000 + el;
    let near = occlusion.near.get(bucket);
    if (near === undefined) {
      occlusion.fan ??= buildOcclusionFan(THREE, structure, holder, eyeLocal, opaque);
      near = occlusion.fan.distance(local.x, local.y, local.z, 0.3, ownVisual.ship.spec.L * 1.2);
      occlusion.near.set(bucket, near);
    }
    return near < dist;
  }

  // The fog as last set: a fog bank (js/fog.js) changes it during the run.
  let shownFogFar = NaN, shownWeather = 0;
  let sightCursor = 0;
  const sightPoint = [0, 0, 0];
  const owners = [];
  // ── Suez Canal: her searchlight on the bow in her axis (Rules of Navigation Art. 28: a single beam
  // reaching 1,800 m ahead at about 1 lux, which can be split into two beams of at least 5° each with a
  // dark sector of 0–10° between them). Here split: two 6° beams 6° either side of her head, which light
  // the banks ahead and leave the ship ahead in the dark sector. Lit at night and in restricted
  // visibility. Built once for her ship; nothing allocated per frame. ──
  const SEARCHLIGHT = Object.freeze({ splitDeg: 6, beamDeg: 6, rangeM: 1800, heightM: 12, decay: 1.3 });
  // About 1 (lux) at 1,800 m with a fall-off of d^1.3: 1800^1.3 ≈ 17,000.
  const SEARCHLIGHT_INTENSITY = SEARCHLIGHT.rangeM ** SEARCHLIGHT.decay;
  let searchlight = null;
  function updateSearchlight(dayMix) {
    const want = session.area.id === 'suez' && ownVisual ? ownVisual : null;
    if (searchlight && searchlight.visual !== want) {
      searchlight.group.removeFromParent();
      for (const l of searchlight.lights) l.dispose();
      searchlight = null;
    }
    if (!want) return;
    if (!searchlight) {
      const group = new THREE.Group(), lights = [], L = want.ship.spec.L;
      group.name = 'searchlight';
      for (const side of [-1, 1]) {
        const a = side * SEARCHLIGHT.splitDeg * RAD;
        const l = new THREE.SpotLight(0xfff4e0, 0, SEARCHLIGHT.rangeM * 1.6, (SEARCHLIGHT.beamDeg / 2) * RAD, 0.45, SEARCHLIGHT.decay);
        l.position.set(0, SEARCHLIGHT.heightM, L / 2 - 2);
        // Local +z is her head; x = −e, so a beam to starboard has a negative x.
        l.target.position.set(-Math.sin(a) * SEARCHLIGHT.rangeM, 0, L / 2 + Math.cos(a) * SEARCHLIGHT.rangeM);
        group.add(l, l.target);
        lights.push(l);
      }
      want.holder.add(group);
      searchlight = { visual: want, group, lights, lit: -1, laid: false, ready: false };
      for (const l of lights) l.visible = false;
    }
    const lit = session.vis.restricted ? 1 : 1 - smooth(0.3, 0.9, dayMix);
    // Two lights more change every lit material's shader. They are built once ahead, in the background where the
    // browser can, and the beams come on when they are ready: no frame waits for them at dusk.
    if (lit > 0 && !searchlight.ready) {
      if (!searchlight.laid) {
        searchlight.laid = true;
        for (const l of searchlight.lights) l.visible = true;
        renderer.compile(scene.scene, camera);
        for (const l of searchlight.lights) l.visible = false;
      } else if (renderer.info.programs.every((p) => p.isReady())) { searchlight.ready = true; searchlight.lit = -1; }
    }
    if (Math.abs(lit - searchlight.lit) > 0.01) {
      searchlight.lit = lit;
      for (const l of searchlight.lights) { l.intensity = SEARCHLIGHT_INTENSITY * lit; l.visible = searchlight.ready && lit > 0.01; }
    }
  }
  // ── end Suez Canal ──

  function updateShipLights() {
    const day = scene.dayMix ?? 0;
    const lit = session.vis.restricted ? 1 : 1 - smooth(0.3, 0.9, day);
    const fogFar = session.vis.fogFar;
    let count = 0;
    for (const v of visuals.values()) owners[count++] = v;
    owners.length = count;
    let total = 0;
    for (const v of owners) total += v.lights.length;
    for (let k = 0; k < Math.min(28, total); k++) {
      let i = sightCursor++ % total;
      let owner = 0;
      while (i >= owners[owner].lights.length) i -= owners[owner++].lights.length;
      const v = owners[owner], l = v.lights[i];
      l.sprite.getWorldPosition(tmp);
      sightPoint[0] = tmp.x; sightPoint[1] = tmp.y; sightPoint[2] = tmp.z;
      l.sight = lineOfSight(sightPoint, v.ship) ? 1 : 0;
    }
    const showShapes = day > 0.35;
    camera.getWorldDirection(tmpDir);
    for (const v of owners) {
      // A hull wholly in the fog (which runs with the depth into the picture) is the fog's own colour: not drawn.
      tmp.copy(v.holder.position).sub(camera.position);
      const clear = tmp.dot(tmpDir) - v.ship.spec.L < fogFar;
      v.built.group.visible = clear;
      tmp.copy(camera.position);
      v.holder.worldToLocal(tmp);
      const bearing = bearingOfLocal(tmp.x, tmp.z);
      const d = camera.position.distanceTo(v.holder.position);
      const fog = 1 - smooth(fogFar * 0.6, fogFar * 1.25, d);
      for (const l of v.lights) {
        let o = visibilityAt(l.def, bearing) * (1 - smooth(l.range * 1.05, l.range * 1.6, d)) * fog * lit * l.sight;
        if (l.def.flashing) o *= (session.time * 2) % 1 < 0.5 ? 1 : 0.05;
        l.sprite.material.opacity = o;
        l.sprite.visible = o > 0.01;
        if (l.sprite.visible) l.sprite.scale.setScalar(Math.max(l.base, glowScale(d)));
      }
      if (v.shapes) v.shapes.visible = showShapes && clear;
    }
    if (ownVisual) {
      const cbd = ownVisual.ship.status === 'cbd';
      for (const l of ownVisual.lights) {
        const show = cbd && l.def.id.startsWith('allround-red') && lit > 0.01;
        l.sprite.visible = show;
        if (show) { l.sprite.material.opacity = lit; l.sprite.scale.setScalar(l.base); }
      }
      if (ownVisual.shapes) ownVisual.shapes.visible = cbd && showShapes;
    }
  }

  /* Water shader: nearest lit lights as reflections, moving hulls as wakes. */
  const reflections = [];
  const reflectPool = [];
  const lookDir = new THREE.Vector3();
  function reflectLights() {
    if (!scene.setWaterLamps) return;
    camera.getWorldDirection(lookDir);
    let n = 0;
    const take = (sprite) => {
      if (!sprite.visible || sprite.material.opacity < 0.05) return;
      sprite.getWorldPosition(tmp);
      if (tmp.y < 0.5) return;
      const ahead = (tmp.x - camera.position.x) * lookDir.x + (tmp.z - camera.position.z) * lookDir.z;
      if (ahead < -50) return;
      const r = reflectPool[n] ?? (reflectPool[n] = { x: 0, y: 0, z: 0, d: 0, level: 0, color: null });
      n++;
      r.x = tmp.x; r.y = tmp.y; r.z = tmp.z;
      r.d = tmp.distanceTo(camera.position);
      r.level = sprite.material.opacity;
      r.color = sprite.material.color;
    };
    for (const v of visuals.values()) for (const l of v.lights) take(l.sprite);
    if (world?.beacons) for (const b of world.beacons) take(b.sprite);
    if (aids) for (const sp of aids.sprites) take(sp);
    for (const sp of gear.sprites) take(sp);
    for (const sp of fishing.sprites) take(sp);
    for (const sp of lamps3d.sprites) take(sp);
    for (const sp of signalLights.sprites) take(sp);
    reflections.length = 0;
    for (let i = 0; i < n; i++) reflections.push(reflectPool[i]);
    reflections.sort((a, b) => a.d - b.d);
    scene.setWaterLamps(reflections.slice(0, scene.lite ? 4 : 8));
  }

  const wakeShips = [];
  const wakePool = [];
  function updateWaterShips() {
    if (!scene.setWaterShips) return;
    let n = 0;
    const take = (s, v) => {
      const kn = s.speed / KN;
      const engine = s.engine ?? 0;
      if (s.status === 'moored' || (kn < 0.5 && engine > -0.1)) return;
      const item = wakePool[n] ?? (wakePool[n] = { x: 0, z: 0, heading: 0, speed: 0, length: 0, beam: 0, rot: 0, engine: 0 });
      const at = v?.at ?? s;
      item.x = worldX(at.e); item.z = worldZ(at.n); item.heading = at.heading * RAD;
      item.speed = Math.max(0, kn); item.length = s.spec.L;
      item.beam = s.spec.B * (s.hsc ? 1 + 0.45 * smooth(12, 32, kn) : 1);
      item.rot = (v?.rot ?? 0) * RAD; item.engine = engine;
      n++;
    };
    take(session.own, ownVisual);
    for (const v of visuals.values()) if (v.ship.alive !== false) take(v.ship, v);
    for (let i = 0; i < n; i++) wakeShips[i] = wakePool[i];
    wakeShips.length = berthVisual ? berthVisual.wakes(wakeShips, n) : n;
    scene.setWaterShips(wakeShips);
  }

  /* ── Camera ────────────────────────────────────────────────────────── */

  /** The console display a narrow view is on ('ecdis', 'radar'), or none. */
  function displayInView() {
    if (look.fov > CLOSE_FOV || look.pitch > LOOK_LIMITS.console) return null;
    const m = ownVisual.cabin.instruments.mesh;
    camera.getWorldDirection(viewDir);
    let best = null, bestDot = Math.cos(look.fov * 0.5 * RAD);
    for (let i = 0; i < 2; i++) {
      const d = m.localToWorld(faceAt[i].set(i ? FACE_X : -FACE_X, FACE_Y, 0)).sub(camera.position).normalize().dot(viewDir);
      if (d > bestDot) { bestDot = d; best = i ? 'radar' : 'ecdis'; }
    }
    return best;
  }

  /** Each display's outline on the window (CSS px, the host's box), for the FPS view's aim (js/main.js). */
  // (`q`: its corners there, x and y in turn.)
  const rects = Object.fromEntries(AIMABLE.map((k) => [k, { x: 0, y: 0, w: 0, h: 0, on: false, q: new Float64Array(8) }]));
  /**
   * Where the console display `which` is on the window: its bounding box in CSS px of the host, `on`
   * false when it is not on screen (behind her, the wheelhouse hidden). The same object every call.
   */
  function displayRect(which) {
    const r = rects[which];
    if (!r) return null;
    r.on = false;
    if (!session || !visible || !ownVisual?.cabin?.group.visible || mobCinematic?.active || binocularLook(look)) return r;
    const m = ownVisual.cabin.instruments.mesh;
    m.updateWorldMatrix(true, false);
    const F = DISPLAY_CORNERS[which] ?? ownVisual.cabin.gauges.corners[which], w = host.clientWidth, h = host.clientHeight;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      const p = m.localToWorld(faceAt[i].fromArray(F[i])).project(camera);
      if (p.z > 1 || p.z < -1) return r;
      const px = (p.x + 1) / 2 * w, py = (1 - p.y) / 2 * h;
      r.q[i * 2] = px; r.q[i * 2 + 1] = py;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;
    }
    if (x1 < 0 || y1 < 0 || x0 > w || y0 > h) return r;
    r.x = x0; r.y = y0; r.w = x1 - x0; r.h = y1 - y0; r.on = true;
    return r;
  }

  /** Whether (x, y) is within the four corners `q`: a face seen aslant fills much less than its box. */
  function onFace(q, x, y) {
    let side = 0;
    for (let i = 0; i < 4; i++) {
      const a = i * 2, b = (i + 1) % 4 * 2, s = Math.sign((q[b] - q[a]) * (y - q[a + 1]) - (q[b + 1] - q[a + 1]) * (x - q[a]));
      if (s && side && s !== side) return false;
      side ||= s;
    }
    return true;
  }

  /** What on the console is at (x, y) on the window (CSS px of the host), by its name in AIMABLE, or null. */
  function displayAt(x, y) {
    for (const which of AIMABLE) {
      const r = displayRect(which);
      if (r.on && onFace(r.q, x, y)) return which;
    }
    return null;
  }

  /**
   * A close-up on one of the console's displays ('ecdis' to port, 'radar' to starboard): she steps up to
   * it and looks square on, the field narrowed until it fills the window. The eye stays LEAN_MIN_M off
   * the face (the camera's near plane is 1 m); looking off it, or wider, she steps back. False without a
   * wheelhouse to look round.
   */
  function closeUp(which) {
    if (!session || !ownVisual?.cabin || mobCinematic?.active || watchedVisual() || (which !== 'ecdis' && which !== 'radar')) return false;
    const v = ownVisual, m = v.cabin.instruments.mesh;
    const x = which === 'ecdis' ? -FACE_X : FACE_X;
    wing = 0;
    lean = null;
    updateCamera();
    m.updateWorldMatrix(true, false);
    const centre = m.localToWorld(faceAt[0].set(x, FACE_Y, 0));
    // The face's normal, towards the eye.
    const normal = m.localToWorld(faceAt[1].set(x, FACE_Y, 1)).sub(centre).normalize();
    if (normal.dot(tmpDir.copy(camera.position).sub(centre)) < 0) normal.negate();
    // Far enough for the face's height and width to fit (the small craft's console is scaled), with a little margin.
    const s = faceAt[2].setFromMatrixScale(m.matrixWorld).x;
    const h = (DISPLAY.top - DISPLAY.bottom) / 2 * 1.08 * s, w = (DISPLAY.outer - DISPLAY.inner) / 2 * 1.08 * s;
    const fit = Math.max(h / Math.tan(LEAN_FOV * 0.5 * RAD), w / (Math.tan(LEAN_FOV * 0.5 * RAD) * camera.aspect));
    // Never up through the deckhead: on a narrow window, the face's sides cropped instead (LEAN_RISE_M).
    const cabin = v.cabin.group, c = cabin.worldToLocal(faceAt[2].copy(centre)).y;
    const up = cabin.worldToLocal(faceAt[3].copy(centre).add(normal)).y - c;
    const dist = Math.max(Math.min(fit, up > 0 ? (LEAN_RISE_M - c) / up : Infinity), LEAN_MIN_M);
    const at = tmpPos.copy(centre).addScaledVector(normal, dist);
    lean = { which, at: v.holder.worldToLocal(at.clone()) };
    look.fov = clamp(2 * Math.atan(Math.max(h, w / camera.aspect) / dist) / RAD, LOOK_LIMITS.fovMin, CLOSE_FOV);
    // Aim in the same ship-fixed frame as the camera, even well heeled over.
    const d = v.holder.worldToLocal(tmpDir.copy(centre)).sub(lean.at);
    look.yaw = Math.atan2(-d.x, d.z) / RAD;
    look.pitch = clamp(Math.asin(d.y / d.length()) / RAD, LOOK_LIMITS.pitchMin, LOOK_LIMITS.pitchMax);
    updateCamera();
    return true;
  }

  /** The ship whose bridge the window is from (the instructor's view, `watch`): her visual, or null for own ship's. */
  function watchedVisual() {
    if (watched === null) return null;
    const v = visuals.get(watched);
    return v && v.mark === mark ? v : null;
  }

  /**
   * The camera at the pilot ladder (the panel's Watch), as the embarkation station's: off her side a little
   * forward of the ladder, up and down with the pilot. Null when it is not in use or there is no ladder.
   */
  const ladderEye = { on: false, side: 1, x: 0, y: 0, z: 0 };
  const ladderView = () => (ladderEye.on && !watchedVisual() && ownVisual && pilotVisual?.focus(ladderEye)) || null;

  /** How high her own eye is (m), when the view is from her wheelhouse. */
  let eyeY = Infinity;
  function updateCamera() {
    eyeY = Infinity;
    if (mobCinematic?.active) {
      mobCinematic.applyCamera(camera, ownVisual, session);
      return;
    }
    const ladder = ladderView();
    if (ladder) {
      camera.position.set(ladder.x + ladder.side * 6.2, Math.max(2.6, ladder.y + 0.9), ladder.z + 5.2);
      ownVisual.holder.localToWorld(camera.position);
      ownVisual.holder.localToWorld(tmp.set(ladder.x, ladder.y, ladder.z));
      camera.up.set(0, 1, 0);
      camera.lookAt(tmp);
      if (Math.abs(camera.fov - 40) > 0.01) { camera.fov = 40; camera.updateProjectionMatrix(); }
      return;
    }
    const away = watchedVisual();
    const v = away ?? ownVisual;
    if (lean && !away) tmp.copy(lean.at);
    else tmp.fromArray(v.built.mounts.eye ?? [0, (v.ship?.spec ?? session.own.spec).D + 10, 0]);
    if (wing && !away) tmp.x = -wing * (v.ship.spec.B / 2 + 0.22);
    v.holder.localToWorld(tmp);
    camera.position.copy(tmp);
    eyeY = away ? Infinity : tmp.y;
    camera.rotation.order = 'YXZ';
    // Look out along the deck (+z), then take the bridge's complete attitude. Adding
    // Euler angles in world axes made the deck swing instead of the horizon.
    camera.rotation.set(look.pitch * RAD, Math.PI - look.yaw * RAD, 0);
    camera.quaternion.premultiply(v.holder.quaternion);
    if (Math.abs(camera.fov - look.fov) > 0.01) { camera.fov = look.fov; camera.updateProjectionMatrix(); }
  }

  /* ── Frame ─────────────────────────────────────────────────────────── */

  let mark = 0;
  let lastSimTime = 0;
  const weather = createWeather3d({ THREE, scene, camera, lite: !!scene.lite });
  const weatherFrame = {
    dt: 0, elapsed: 0, rain: 0, chop: 0, clouds: 0.4, windFrom: 0, windKn: 0,
    heading: 0, speed: 0, dayMix: 0, fogNear: 1500, fogFar: 14000, haze: 0,
    restricted: false, lookYaw: 0, lookPitch: 0, lookFov: DEFAULT_FOV, ownVisual: null
  };
  let mobVisual = null;
  /** The pilot ladder on her side and the pilot (js/pilot3d.js): built when a ladder is first rigged. */
  let pilotVisual = null, pilotBoatVis = null;
  let heliVisual = null;
  let berthVisual = null;
  const pilotWater = { x: 0, z: 0 };
  let container = null;
  /** A 40 ft box, dented and faded, most of it under water. */
  function buildContainer() {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.44, 2.59, 12.19), new THREE.MeshStandardMaterial({ color: 0x8a3b26, roughness: 0.82, metalness: 0.25 }));
    const ribs = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.4, 0.12), new THREE.MeshStandardMaterial({ color: 0x6d2d1d, roughness: 0.9 }));
    g.add(box);
    for (let k = -5; k <= 5; k++) { const r = ribs.clone(); r.position.z = k * 1.1; g.add(r); }
    root.add(g);
    return g;
  }
  /** The instructor's drifting objects (js/flotsam.js), one group each by id, built once. */
  const flotsamVis = new Map();
  // A soft round puff (made once, at the first weather cell) for fog banks and squalls.
  let puffTex = null;
  function puffTexture() {
    if (puffTex) return puffTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.8)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    puffTex = new THREE.CanvasTexture(c);
    return puffTex;
  }
  let sarVisual = null;
  function buildFlotsam(o) {
    const kind = o.kind;
    if (kind === 'container') return buildContainer();
    if (kind === 'raft' || kind === 'sart' || kind === 'aissart' || kind === 'piw' || kind === 'boat') {
      if (!sarVisual) {
        sarVisual = createSarVisual(THREE, root, { camera, glowTexture, lite: !!scene.lite });
        sarVisual.begin(flotsamNight);
      }
      const g = sarVisual.build(o, session);
      root.add(g);
      return g;
    }
    const g = new THREE.Group();
    if (kind === 'oil') {
      // An oil slick: a thin dark sheen, long downwind, its edge broken (a flat ellipse of uneven radius).
      const sh = new THREE.Shape(), n = 40;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, r = 1 + 0.12 * Math.sin(a * 5 + 1) + 0.07 * Math.sin(a * 9);
        const x = Math.cos(a) * 70 * r, z = Math.sin(a) * 180 * r;
        if (i) sh.lineTo(x, z); else sh.moveTo(x, z);
      }
      const geo = new THREE.ShapeGeometry(sh);
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x17130d, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.renderOrder = 2;
      g.add(m);
      g.userData.flat = true;
    } else if (FLOTSAM_KINDS[kind]?.cell) {
      // A weather cell seen from outside, in soft puffs the colour of the fog: a fog bank low on the sea
      // round its edge; a squall's dark cloud with its rain shafts under it.
      const k = FLOTSAM_KINDS[kind], fog = kind === 'fogbank', mats = [];
      const ring = (n, at, y, w, h, opacity, shade) => {
        const mat = new THREE.SpriteMaterial({ map: puffTexture(), transparent: true, depthWrite: false, opacity });
        mats.push([mat, shade]);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2, r = at * (0.85 + 0.15 * Math.sin(i * 2.3));
          const p = new THREE.Sprite(mat);
          p.scale.set(w * (0.8 + 0.4 * ((i * 0.618) % 1)), h, 1);
          p.position.set(Math.cos(a) * r * k.B / 2, y, Math.sin(a) * r * k.L / 2);
          g.add(p);
        }
      };
      if (fog) { ring(26, 0.9, 60, 1000, 170, 1, 1.35); ring(16, 0.6, 90, 1300, 230, 1, 1.35); ring(8, 0.25, 100, 1500, 240, 1, 1.35); }
      else { ring(10, 0.55, 250, 1000, 520, 0.65, 0.55); ring(5, 0.2, 250, 1100, 520, 0.65, 0.55); ring(14, 0.7, 560, 1700, 380, 0.95, 0.42); ring(6, 0.3, 600, 1800, 360, 0.95, 0.42); }
      g.userData.flat = true;
      g.userData.cellMats = mats;
    } else if (kind === 'wreck') {
      // On the bottom, 6 m down: nothing shows above the water.
    } else if (kind === 'ewmb') {
      // An emergency wreck marking buoy: a float, a pillar in blue and yellow vertical stripes, a yellow
      // upright cross on top and its light (Al.Bu.Y, switched in placeFlotsam).
      const pillar = new THREE.CylinderGeometry(0.45, 0.6, 2.6, 8, 1).toNonIndexed();
      const pos = pillar.attributes.position, col = new Float32Array(pos.count * 3);
      const blue = new THREE.Color(0x1d4fb8), yellow = new THREE.Color(0xf0c419);
      for (let i = 0; i < pos.count; i += 3) {
        const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3, z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
        const c = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8) % 2 ? yellow : blue;
        for (let j = 0; j < 3; j++) c.toArray(col, (i + j) * 3);
      }
      pillar.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const striped = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
      const yel = new THREE.MeshStandardMaterial({ color: 0xf0c419, roughness: 0.6 });
      const float = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.1, 1.0, 16), striped.clone());
      float.material.vertexColors = false; float.material.color.setHex(0x1d4fb8);
      float.position.y = 0.2;
      const p = new THREE.Mesh(pillar, striped);
      p.position.y = 2.0;
      const bar = new THREE.BoxGeometry(0.9, 0.16, 0.16);
      const c1 = new THREE.Mesh(bar, yel), c2 = new THREE.Mesh(bar, yel);
      c1.position.y = c2.position.y = 3.75; c2.rotation.z = Math.PI / 2;
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0x3b6cff }));
      light.position.y = 3.35;
      const glow = new THREE.Sprite(nearGlow(new THREE.SpriteMaterial({ map: glowTexture, color: 0x3b6cff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
      glow.renderOrder = 11;
      glow.scale.setScalar(6);
      glow.position.y = 3.35;
      g.add(float, p, c1, c2, light, glow);
      g.userData.light = light; g.userData.glow = glow; g.userData.lit = '';
    } else {
      // Wreckage: a few dark planks and a hatch board, awash.
      const wood = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.95 });
      const spots = [[0, 0, 0, 6, 0.3], [1.4, 0.4, 2, 4, -0.6], [-1.2, 0.1, -1.6, 5, 1.1], [0.6, -0.2, -3, 2.5, 0.2]];
      for (const [x, yy, z, len, rot] of spots) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, len), wood);
        p.position.set(x, yy * 0.2, z); p.rotation.y = rot;
        g.add(p);
      }
    }
    root.add(g);
    return g;
  }
  let flotsamStamp = 0, flotsamNight = false;
  /** Out of the scene, its geometries and materials given back (a sprite's geometry and every map are shared). */
  const freeFloating = (g) => {
    root.remove(g);
    g.traverse((o) => { if (!o.isSprite) o.geometry?.dispose(); o.material?.dispose(); });
  };
  const freeFlotsam = (g) => {
    if (!g.userData.sar) { freeFloating(g); return; }
    root.remove(g);
    g.userData.sar.dispose();
  };
  const dropFlotsam = (g, id) => {
    if (g.userData.stamp === flotsamStamp) return;
    freeFlotsam(g);
    flotsamVis.delete(id);
  };
  const floatAt = { e: 0, n: 0, heading: 0 }, floatSea = { h: 0, dhdx: 0, dhdz: 0 };
  /** Something afloat at world (x, z), `h` m up on it: on the sea of Full FX as it is drawn (js/sea3d.js), else bobbing about its level. */
  function floating(g, x, h, z, bob, elapsed, chop) {
    if (SEA_DRAWN.fine) {
      sampleDrawnSea(x, z, elapsed, chop, false, camera.position.x, camera.position.z, true, floatSea);
      g.position.set(x, h + floatSea.h, z);
    } else g.position.set(x, h + bob, z);
  }
  function placeFlotsam(list, t, chop, elapsed, alpha = 1) {
    if (!list?.length && !flotsamVis.size) return;
    flotsamStamp++;
    sarVisual?.begin(flotsamNight);
    for (let i = 0; i < (list?.length ?? 0); i++) {
      const o = list[i];
      let g = flotsamVis.get(o.id);
      if (!g) { g = buildFlotsam(o); flotsamVis.set(o.id, g); }
      g.userData.stamp = flotsamStamp;
      if (g.userData.sar) {
        between(o, alpha, floatAt);
        g.userData.sar.update(o, session, t, elapsed, worldX(floatAt.e), worldZ(floatAt.n), flotsamNight, lightsLit(session.options.daylight));
        continue;
      }
      const k = o.id * 1.7, h = o.kind === 'container' ? -1.0 : o.kind === 'ewmb' ? 0 : -0.05;
      if (g.userData.light) {
        // Al.Bu.Y; the glow by night only (by day the lantern alone).
        const lit = ewmbLight(t, o.id * 0.37) ?? '';
        if (lit !== g.userData.lit) {
          g.userData.lit = lit;
          g.userData.light.visible = !!lit;
          if (lit) { g.userData.light.material.color.setHex(lit === 'blue' ? 0x3b6cff : 0xffd21f); g.userData.glow.material.color.setHex(lit === 'blue' ? 0x3b6cff : 0xffd21f); }
        }
        g.userData.glow.visible = !!lit && flotsamNight;
      }
      const cm = g.userData.cellMats;
      if (cm && scene.scene.fog) for (let j = 0; j < cm.length; j++) cm[j][0].color.copy(scene.scene.fog.color).multiplyScalar(cm[j][1]);
      if (g.userData.flat) {
        // On the water as it is, not rocked: a sheen lies on the surface, a weather cell stands on it.
        g.position.set(worldX(o.e), 0.12, worldZ(o.n));
        g.rotation.set(0, o.heading * RAD, 0);
        continue;
      }
      floating(g, worldX(o.e), h, worldZ(o.n), Math.sin(t * 0.9 + k) * 0.25 * chop, elapsed, chop);
      g.rotation.set(0.05 * Math.sin(t * 0.7 + k) * chop, o.heading * RAD, 0.08 * Math.sin(t * 0.83 + 1 + k) * chop);
    }
    // Taken out of the sea: gone from the scene.
    flotsamVis.forEach(dropFlotsam);
  }
  let mobCinematic = null;
  /** The id of the ship the instructor sees from (her traffic's), or null: own ship's bridge. */
  let watched = null;
  /** A search and rescue drill's rescue boat as the man overboard visual takes it: no person in the sea of its own. */
  const sarView = { state: 'overboard', side: 1, person: { inBoat: false }, lifebuoy: null, fallTime: null, boat: null, seated: null };
  function sarBoatView(d) {
    sarView.boat = d.boat;
    sarView.side = d.boat.side;
    sarView.person.inBoat = d.boat.aboard > 0;
    sarView.seated = d.sc.persons > 1 ? d.boat.aboard : null;
    return sarView;
  }
  const mobOpts = {
    chop: 0.35, deckY: 12, night: false, dayMix: 1, elapsed: 0, dt: 0, lite: false,
    camera: null, fogFar: 14000, own: null, ownVisual: null, windFrom: 0, windKn: 0, cinematic: null,
    offsetE: 0, offsetN: 0, alpha: 1
  };
  const gear = createGearVisual(THREE, root, { glowTexture, lite: !!scene.lite });
  const gearOpts = {
    elapsed: 0, chop: 0.35, dayMix: 0, restricted: false, fogFar: 14000,
    camera, lineOfSight, glowScale, windFrom: 0, lite: !!scene.lite,
    markers: null, markerStamp: 0, offsetE: 0, offsetN: 0
  };
  const fishing = createFishingFleetVisual(THREE, root, { glowTexture, lite: !!scene.lite });
  const lamps3d = createLamp3d(THREE, root, { glowTexture, dotTexture, lite: !!scene.lite });
  // Rule 34(b): the traffic's manoeuvring lights (js/signals3d.js).
  const signalLights = createSignalLights3d(THREE, { glowTexture, nearGlow, glowScale });
  const lampOpts = {
    camera, dayMix: 0, dt: 0, lineOfSight, glowScale, ownVisual: null
  };
  const fishingOpts = {
    camera, lite: !!scene.lite, dayMix: 0, restricted: false, fogFar: 14000,
    pixelRatio: 1, viewHeight: 768, lineOfSight, glowScale, elapsed: 0,
    markers: null, markerStamp: 0, offsetE: 0, offsetN: 0
  };
  const aidsOpts = {
    camera, dayMix: 0, visNm: 10, fogFar: 14000, restricted: false, chop: 0.35,
    lineOfSight, glowScale, frameDt: 0, unlit: null, streamScale: 0
  };
  const unFrame = scene.onFrame((f) => {
    if (!session || paused) return;
    const alpha = clamp(session.acc / STEP, 0, 1);
    const seaTime = Math.max(0, session.time - STEP + alpha * STEP);
    if (shownSea !== session.heavyweather.rev) syncSea();
    if (waterUniforms) waterUniforms.uTime.value = seaTime;
    seaClock = seaTime;
    const simDt = Math.max(0, session.time - lastSimTime);
    lastSimTime = session.time;
    const dayMix = scene.dayMix ?? 0;
    renderer.toneMappingExposure = 1.06 - 0.12 * dayMix;
    materials.setDaylight(dayMix);
    shipLight.update(dayMix, f.elapsed);
    mark++;
    for (const s of session.traffic.ships) {
      if (s.alive === false) continue;
      let v = visuals.get(s.id);
      if (!v) { v = createVisual(s); visuals.set(s.id, v); gearVisuals.set(s.id, v); }
      const eid = visualEntryId(s);
      if (v.entryId !== eid) setConfiguration(v, eid);
      v.mark = mark;
      place(v, s, f.elapsed, simDt, alpha);
      if (s.pilotBoat) pilotBoatVis = v;
    }
    place(ownVisual, session.own, seaTime, simDt, alpha);
    heliVisual?.update(session.heli, session.time + session.acc, dayMix, camera);
    mobCinematic?.step(f.dt, session);
    // Where the frame moves, the camera goes with own ship before anything is placed from it (a reset of the
    // render offset moves both a long way); on a fixed chart, after the agents, as it always was (their LOD
    // and the MOB's smoke read the camera of the frame before).
    const movingFrame = !!session.movingFrame;
    if (movingFrame) updateCamera();
    if (fadingWorld) {
      if (!Number.isFinite(fadeStart)) fadeStart = f.elapsed;
      const t = (f.elapsed - fadeStart) / TERRAIN_FADE_S;
      if (t >= 1) {
        finishTerrainFade();
      } else {
        const v = clamp(t, 0.001, 0.998);
        if (fadeInUniform) fadeInUniform.value = v;
        if (fadeOutUniform) fadeOutUniform.value = -v;
      }
    }
    // A chart drawn again in a new frame (or with tiles come): its ground and aids with it.
    if (worldRev !== worldRevOf(session.area)) ensureWorld(session.area, f.elapsed);
    // Built at the first fall (or cinematic); until then a run without a drill pays nothing for it.
    // The same boat goes to what a search and rescue drill found (js/sar-drill.js `boat`).
    const sarBoat = session.mob?.state === 'idle' && session.sarDrill?.boat && session.sarDrill.boat.state !== 'stowed' ? sarBoatView(session.sarDrill) : null;
    if (session.mob && (session.mob.state !== 'idle' || sarBoat || mobVisual || mobCinematic?.override)) {
      mobVisual ??= createMobVisual(THREE, root, { lite: !!scene.lite });
      const sp = session.own.spec;
      mobOpts.chop = session.sea.chop;
      mobOpts.deckY = Math.max(4, sp.D - sp.T + 3);
      mobOpts.night = dayMix < 0.5;
      mobOpts.dayMix = dayMix;
      mobOpts.elapsed = seaTime;
      mobOpts.dt = f.dt;
      mobOpts.lite = !!scene.lite;
      mobOpts.camera = camera;
      mobOpts.fogFar = session.vis.fogFar;
      mobOpts.own = session.own;
      mobOpts.ownVisual = ownVisual;
      mobOpts.windFrom = session.own.env?.windFrom ?? 0;
      mobOpts.windKn = session.own.env?.windKn ?? 0;
      mobOpts.cinematic = mobCinematic?.override ?? null;
      mobOpts.offsetE = renderOffset.e;
      mobOpts.offsetN = renderOffset.n;
      mobOpts.alpha = alpha;
      mobVisual.update(sarBoat ?? session.mob, session.time - STEP * (1 - alpha), mobOpts);
    }
    // The pilot drill: the ladder the bridge rigged, and the pilot on the boat or on the ladder.
    const pd = session.pilot;
    if (pd?.rig || pilotVisual) {
      pilotVisual ??= createPilotVisual(THREE, root, { lite: !!scene.lite });
      const bv = pilotBoatVis?.mark === mark ? pilotBoatVis : null;
      if (pd.man) { pilotWater.x = worldX(pd.man.e); pilotWater.z = worldZ(pd.man.n); }
      pilotVisual.update(pd, ownVisual, bv, session.own.spec, pd.man ? pilotWater : null, session.time - STEP * (1 - alpha), STEP * (1 - alpha), camera.position);
    }
    // The drifting container a NAVTEX warning reported: awash, rolling in the swell.
    const hz = session.navtex?.hazard;
    if (container) container.visible = !!hz;
    if (hz) {
      container ??= buildContainer();
      const t = session.time + session.acc, chop = session.sea.chop;
      floating(container, worldX(hz.e), -1.0, worldZ(hz.n), Math.sin(t * 0.9) * 0.25 * chop, seaTime, chop);
      container.rotation.set(0.05 * Math.sin(t * 0.7) * chop, 0.6, 0.08 * Math.sin(t * 0.83 + 1) * chop);
    }
    flotsamNight = dayMix < 0.5;
    fishingOpts.agents = placeAgents(session.agents?.visible, f.elapsed, simDt, alpha);
    visuals.forEach(pruneVisual);
    if (!movingFrame) updateCamera();
    placeFlotsam(session.flotsam, session.time + session.acc, session.sea.chop, seaTime, alpha);
    berthVisual?.update(camera.position, visuals, renderOffset);
    // From another ship's bridge (the instructor's view) own ship is seen from outside, like any other.
    const outside = !!mobCinematic?.active || !!watchedVisual() || !!ladderView();
    // (The VTS's shore seat has no ship of her own: only the bridge she looks from is drawn.)
    ownVisual.built.group.visible = !session.shore && (outside || !ownVisual.decked);
    ownVisual.near.group.visible = !outside;
    ownVisual.cabin.group.visible = !outside && !wing && !binocularLook(look);
    if (!outside) ownVisual.near.setDaylight(dayMix);
    const inView = ownVisual.cabin.group.visible ? displayInView() : null;
    // Looked off the display she stepped up to, or out of the wheelhouse: back to her place.
    if (lean && inView !== lean.which) { lean = null; updateCamera(); }
    // Out of the wheelhouse (binoculars, the MOB cinematic) too: no display is looked at, none kept large.
    ownVisual.cabin.instruments.setDetail(inView);
    if (ownVisual.cabin.group.visible) {
      cabinSun.dull = smooth(0.55, 1, scene.clouds.uCloud.value);
      ownVisual.cabin.update(dayMix, session.own, f.elapsed, consoleFeed, cabinSun);
    }
    focusHd(f.elapsed);
    // A change of weather in the run (session.setWeather): sea, clouds, fog and haze anew.
    if ((session.weather?.rev ?? 0) !== shownWeather) setConditions();
    else if (session.vis.fogFar !== shownFogFar) {
      shownFogFar = session.vis.fogFar;
      scene.setFog(session.vis.fogNear, session.vis.fogFar);
      scene.setHaze?.(session.vis.haze ?? 0);
    }
    if (atmoIsMed && (f.elapsed - atmoLastUpdate >= 1.0)) {
      atmoLastUpdate = f.elapsed;
      updateMedAtmosphere(session.own.e, session.own.n);
    }
    // (The sun first: it sets the scene's own colours, which an area's then replace.)
    placeSun(f.elapsed);
    applyAreaAtmosphere(dayMix);
    holdStars();
    const isMed = worldArea?.id === 'med';
    // In clear weather the land stands in a haze of its own, hills seen farther off than the fog on the water ends.
    const landVisFactor = horizonVisibilityFactor(session.vis.fogFar, session.vis.haze ?? 0);
    const landVisRange = isMed ? horizonVisRange(medAtmo.dayHaze) : 17000;
    terrainMat.update(
      camera.position,
      landVisFactor,
      landVisRange,
      dayMix,
      skyUniforms?.uHorizon.value ?? null,
      skyUniforms?.uSunDir.value ?? null,
      scene.dusk, scene.ember
    );
    if (isMed) {
      horizon.update(
        camera.position,
        dayMix,
        session.vis.fogFar,
        session.vis.haze ?? 0,
        medAtmo.dayHaze,
        scene.scene.fog?.color ?? null,
        skyUniforms?.uHorizon.value ?? null,
        skyUniforms?.uSunDir.value ?? null,
        skyUniforms?.uSunColor.value ?? null,
        scene.dusk, scene.ember
      );
    }
    updateShipLights();
    updateSearchlight(dayMix);
    signalLights.update(session, visuals, camera, session.vis.restricted ? 1 : 1 - smooth(0.3, 0.9, dayMix), session.vis.fogFar);
    lampOpts.dayMix = dayMix;
    lampOpts.dt = f.dt;
    lampOpts.ownVisual = ownVisual;
    lamps3d.update(session, visuals, lampOpts);
    fishingOpts.lite = !!scene.lite;
    fishingOpts.dayMix = dayMix;
    fishingOpts.restricted = !!session.vis.restricted;
    fishingOpts.fogFar = session.vis.fogFar;
    fishingOpts.pixelRatio = renderer.getPixelRatio();
    fishingOpts.viewHeight = host.clientHeight || 768;
    fishingOpts.elapsed = seaTime;
    fishingOpts.markers = session.agents?.markers ?? null;
    fishingOpts.markerStamp = session.agents?.markerStamp ?? 0;
    fishingOpts.offsetE = renderOffset.e;
    fishingOpts.offsetN = renderOffset.n;
    fishing.update(visuals, fishingOpts);
    gearOpts.elapsed = seaTime;
    gearOpts.chop = session.sea.chop;
    gearOpts.dayMix = dayMix;
    gearOpts.restricted = !!session.vis.restricted;
    gearOpts.fogFar = session.vis.fogFar;
    gearOpts.windFrom = session.own.env?.windFrom ?? 0;
    gearOpts.lite = !!scene.lite;
    gearOpts.markers = session.agents?.markers ?? null;
    gearOpts.markerStamp = session.agents?.markerStamp ?? 0;
    gearOpts.offsetE = renderOffset.e;
    gearOpts.offsetN = renderOffset.n;
    gear.update(gearVisuals, session.time + session.acc, gearOpts);
    world?.update(session.time, {
      camera, dayMix, fogFar: session.vis.fogFar, restricted: session.vis.restricted,
      chop: session.sea.chop, lineOfSight, glowScale, frameDt: f.dt, lite: !!scene.lite
    });
    // The aids' lights read the continuous simulation clock, not the 0.25 s physics steps.
    if (aids) {
      aidsOpts.dayMix = dayMix;
      aidsOpts.visNm = session.vis.nm ?? 10;
      aidsOpts.fogFar = session.vis.fogFar;
      aidsOpts.restricted = session.vis.restricted;
      aidsOpts.chop = session.sea.chop;
      aidsOpts.frameDt = f.dt;
      aidsOpts.focalPx = ((host.clientHeight || 768) * renderer.getPixelRatio()) / 2 / Math.tan((camera.fov / 2) * RAD);
      aidsOpts.unlit = session.navtex?.unlit ?? null;
      aidsOpts.streamScale = !session.own.env?.current ? 0 : session.tide ? -session.tide.stream(session.tideClock.t) : 1;
      aids.update(session.time + session.acc, aidsOpts);
    }
    chartBridges?.update(session.time, dayMix, session.vis.fogFar);
    cityLights?.update(dayMix, session.vis.fogFar);
    woods?.update(camera, session.vis.fogFar, world.group.position);
    cover?.update(camera, session.vis.fogFar, world.group.position, dayMix);
    shore?.update(camera, session.vis.fogFar, world.group.position);
    reflectLights();
    updateWaterShips();
    weatherFrame.dt = f.dt;
    weatherFrame.elapsed = seaTime;
    weatherFrame.wash = session.heavyweather.wash;
    weatherFrame.impact = session.heavyweather.impact;
    weatherFrame.rain = session.weather?.rain ?? 0;
    weatherFrame.chop = session.sea.chop;
    weatherFrame.clouds = session.sea.clouds ?? 0.4;
    weatherFrame.windFrom = session.own.env?.windFrom ?? 0;
    weatherFrame.windKn = session.own.env?.windKn ?? 0;
    weatherFrame.heading = ownVisual.at?.heading ?? session.own.heading;
    weatherFrame.speed = session.own.speed;
    weatherFrame.dayMix = dayMix;
    weatherFrame.fogNear = session.vis.fogNear;
    weatherFrame.fogFar = session.vis.fogFar;
    weatherFrame.haze = session.vis.haze ?? 0;
    weatherFrame.restricted = !!session.vis.restricted;
    weatherFrame.lookYaw = look.yaw;
    weatherFrame.lookPitch = look.pitch;
    weatherFrame.lookFov = look.fov;
    weatherFrame.outside = !!mobCinematic?.active || !!watchedVisual() || !!ladderView();
    weatherFrame.ownVisual = ownVisual;
    weather.update(weatherFrame);
    if (sea3d) {
      const at = ownVisual.at, sp = session.own.spec;
      sea3d.setWeather(session.sea.windKn, session.own.env?.windFrom ?? 0, weatherFrame.rain);
      sea3d.setHull(worldX(at.e), worldZ(at.n), at.heading * RAD, sp.L, sp.B, sp.D - sp.T, camera.position.y);
      sea3d.update(seaTime);
    }
  });

  function finishTerrainFade() {
    if (fadeInUniform) fadeInUniform.value = 1.0;
    fadingWorld?.dispose();
    fadingWorld = null;
    fadeInUniform = null;
    fadeOutUniform = null;
    fadeStart = NaN;
  }

  /** Keep water and weather seabed textures bound to the installed world group's position. */
  function syncSeabed() {
    const s = world?.seabed;
    if (!s) {
      scene.setSeabed?.(null);
      weather.setSeabed(null);
      return;
    }
    const wx = world.group.position.x, wz = world.group.position.z;
    seabedView.texture = s.texture;
    seabedView.x0 = s.x0 + wx;
    seabedView.z0 = s.z0 + wz;
    seabedView.x1 = s.x1 + wx;
    seabedView.z1 = s.z1 + wz;
    scene.setSeabed?.(seabedView);
    weather.setSeabed(seabedView);
  }

  /** True when any 15″ tile in the 3×3 window round the frame origin has not arrived yet. */
  function basinTilesPending(area) {
    const data = area?.basin;
    const box = data?.manifest?.box;
    const origin = area?.chart?.origin;
    if (!data?.squares || !data.tiles || !box || !origin) return false;
    const r0 = Math.floor(origin.lat - box.lat0);
    const c0 = Math.floor(origin.lon - box.lon0);
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      for (let c = c0 - 1; c <= c0 + 1; c++) {
        if (r < 0 || r >= box.rows || c < 0 || c >= box.cols) continue;
        const key = r * box.cols + c;
        if (data.squares[key] === 2 && !data.tiles.has(key)) return true;
      }
    }
    return false;
  }

  /**
   * Smooths dry land height transitions where a loaded 15″ basin tile meets an unloaded or out-of-folio
   * overview square (which sits at a flat 50 m inland), preventing sheer vertical cliffs at tile borders.
   * Water and shoreline vertices (<= 0) keep their exact physics height so wet/dry classification and
   * shallow safety bands are never altered, and land only blends with dry tile-edge samples (> 0).
   */
  function basinHeightAt(area) {
    const data = area?.basin;
    const box = data?.manifest?.box;
    const base = area?.scenario?.heightAt;
    const origin = area?.projection ?? area?.chart?.origin;
    const oLat = origin?.lat0 ?? origin?.lat;
    const oLon = origin?.lon0 ?? origin?.lon;
    if (!data?.tiles || !box || !base || !Number.isFinite(oLat) || !Number.isFinite(oLon)) return base;
    const { lat0, lon0, rows, cols, cells: C } = box;
    const H = rows * C, W = cols * C;
    const m = metresPerDegree(oLat);
    const kLat = 1 / m.lat, kLon = 1 / m.lon;
    const eps = 1e-4;
    const BLEND_DEG = 0.08;
    return (e, n) => {
      const hOv = base(e, n);
      if (hOv <= 0) return hOv;
      const lat = oLat + n * kLat;
      const lon = oLon + e * kLon;
      const y = clamp((lat - lat0) * C - 0.5, 0, H - 1.000001);
      const x = clamp((lon - lon0) * C - 0.5, 0, W - 1.000001);
      const r = Math.floor(y / C), c = Math.floor(x / C);
      if (data.tiles.has(r * cols + c)) return hOv;
      let bestD = BLEND_DEG, bestNy = y, bestNx = x;
      for (let dr = -1; dr <= 1; dr++) {
        const nr = r + dr;
        if (nr < 0 || nr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const nc = c + dc;
          if (nc < 0 || nc >= cols || !data.tiles.has(nr * cols + nc)) continue;
          const ny = clamp(y, nr * C + eps, (nr + 1) * C - eps);
          const nx = clamp(x, nc * C + eps, (nc + 1) * C - eps);
          const d = Math.hypot((y - ny) / C, (x - nx) / C);
          if (d < bestD) { bestD = d; bestNy = ny; bestNx = nx; }
        }
      }
      if (bestD >= BLEND_DEG) return hOv;
      const hEdge = data.heightLL(lat0 + (bestNy + 0.5) / C, lon0 + (bestNx + 0.5) / C);
      if (hEdge <= 0) return hOv;
      return hEdge + (hOv - hEdge) * smooth(0, BLEND_DEG, bestD);
    };
  }

  /**
   * The world for an area: its ground, aids and bridges. An area whose chart is drawn again as the frame
   * moves (js/areas/med.js, its `chart.rev`) has them built again in each frame, placed by the render offset.
   */
  let worldRev;
  // ── Suez Canal: its 3D ground is a fine window that moves with her (`scenario.terrainRev`, js/areas/suez.js) ──
  const worldRevOf = (area) => (area.chart.rev ?? 0) + (area.scenario.terrainRev ?? 0) * 1e6;
  // ── end Suez Canal ──
  function ensureWorld(area, elapsed = NaN) {
    if (worldArea === area && worldRev === worldRevOf(area)) return;
    const sameArea = worldArea === area && !!world;
    const oldCentreX = world ? world.group.position.x : 0;
    const oldCentreZ = world ? world.group.position.z : 0;
    const nextCentreX = -renderOffset.e;
    const nextCentreZ = renderOffset.n;
    // On an ordinary rebase where the existing 15″ mesh still covers the view, hold it briefly while the
    // new frame's tiles arrive instead of flashing the coarser 1′ overview and popping back a moment later.
    if (sameArea && Number.isFinite(elapsed) && basinTilesPending(area)) {
      const camToOld = Math.hypot(camera.position.x - oldCentreX, camera.position.z - oldCentreZ);
      if (camToOld < 24000) {
        if (deferRev !== area.chart.rev) { deferRev = area.chart.rev; deferSince = elapsed; }
        if (elapsed - deferSince < 1.2) return;
      }
    }
    deferRev = -1;
    deferSince = -1;
    worldRev = worldRevOf(area);

    const prevWorld = world;
    const canCrossFade = sameArea
      && Math.hypot(oldCentreX - nextCentreX, oldCentreZ - nextCentreZ) < 35000
      && Math.hypot(camera.position.x - oldCentreX, camera.position.z - oldCentreZ) < 38000;
    finishTerrainFade();
    if (!canCrossFade) prevWorld?.dispose();

    chartBridges?.dispose();
    aids?.dispose();
    cityLights?.dispose();
    shore?.dispose();
    shore = null;
    cover?.dispose();
    // Buoys, beacons and lights come from the area's chart (aids3d.js), not from colreg3d's scenario aids.
    const smoothHeightAt = basinHeightAt(area);
    const scenario = Object.create(area.scenario, {
      aids: { value: () => [] },
      ...(smoothHeightAt !== area.scenario.heightAt ? {
        heightAt: { value: smoothHeightAt },
        ...(!area.scenario.seabedAt ? { seabedAt: { value: area.scenario.heightAt } } : {})
      } : {})
    });
    world = buildWorld(THREE, scenario, { lite: scene.lite, glowTexture, materials });
    // The shared world's beacon glows, hidden by the wheelhouse like the rest (js/near-glow.js).
    for (const b of world.beacons ?? []) if (b.sprite) nearGlow(b.sprite.material);
    const newTerrain = world.group.getObjectByName('terrain');
    // ── Suez Canal: no woods on the desert ──
    if (area.scenario.noTrees) world.group.getObjectByName('trees')?.removeFromParent();
    // ── end Suez Canal ──
    // Her trees by the kilometre: those in the view are drawn, not the whole area's (js/cull3d.js).
    const trees = world.group.getObjectByName('trees');
    woods = trees ? createInstanceCells(THREE, 1200) : null;
    for (const mesh of trees?.children ?? []) if (mesh.isInstancedMesh) woods.add({ mesh, items: instancesOf(THREE, mesh) });
    cover = buildCover(THREE, area, world.groundAt, { lite: scene.lite, town: world.group.getObjectByName('town'), haze: terrainMat.haze });
    if (cover) world.group.add(cover.group);
    // The world's own houses and trees stand in the same haze as the ground under them.
    for (const name of ['town', 'trees']) for (const mesh of world.group.getObjectByName(name)?.children ?? []) if (mesh.isInstancedMesh) terrainMat.haze(mesh.material);
    // The Mediterranean's ground is laid anew as she sails: no hollows are worked out for it.
    terrainMat.apply(newTerrain, area, area.id === 'med' ? {} : { groundAt: world.groundAt, cover: area.cover && coverTexture(THREE, area.cover) });
    if (worldArea !== area) setAreaAtmosphere(area);
    else if (area.id === 'med' && syncMedOrigin(area)) {
      updateMedAtmosphere(session?.own?.e ?? 0, session?.own?.n ?? 0);
      atmoLastUpdate = Number.isFinite(elapsed) ? elapsed : -Infinity;
    }
    worldArea = area;
    world.group.position.set(nextCentreX, 0, nextCentreZ);
    root.add(world.group);
    if (area.id === 'med') {
      setHorizonRange(true);
      horizon.rebuild(area, nextCentreX, nextCentreZ);
    } else {
      setHorizonRange(false);
      horizon.clear();
    }
    syncSeabed();

    if (canCrossFade && prevWorld) {
      const prevTerrain = prevWorld.group.getObjectByName('terrain');
      const inU = newTerrain?.userData?.terrainMaterial?.fade ?? null;
      const outU = prevTerrain?.userData?.terrainMaterial?.fade ?? null;
      if (inU && outU) {
        // Hide non-terrain children on the outgoing world so trees do not double up during the cross-fade.
        for (const ch of prevWorld.group.children) if (ch !== prevTerrain) ch.visible = false;
        fadingWorld = prevWorld;
        fadeInUniform = inU;
        fadeOutUniform = outU;
        fadeStart = NaN;
        fadeInUniform.value = 0.001;
        fadeOutUniform.value = -0.001;
      } else {
        prevWorld.dispose();
      }
    }

    aids = buildAids(THREE, area, {
      glowTexture, lite: scene.lite,
      groundAt: (e, n) => Math.max(world.groundAt(e, n), area.scenario.heightAt?.(e, n) ?? -Infinity)
    });
    aids.group.position.set(nextCentreX, 0, nextCentreZ);
    root.add(aids.group);
    // colreg3d's world builds its own east–west bridge; charted bridges at any angle are built here.
    chartBridges = area.scenario.bridge ? null : buildChartBridges(area);
    if (chartBridges) root.add(chartBridges.group);
    cityLights = area.id === 'istanbul' ? buildCityLights(area, world) : null;
    if (cityLights) root.add(cityLights.group);
    if (models?.size) addShore(area);
  }

  /** Soft radial glow texture shared by shore and bridge night points. */
  function makeSoftDotTexture(T) {
    const S = 16;
    const data = new Uint8Array(S * S * 4);
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        const r = Math.hypot(i + 0.5 - S / 2, j + 0.5 - S / 2) / (S / 2);
        const a = Math.round(Math.pow(clamp(1 - r, 0, 1), 1.45) * 255);
        data.set([255, 255, 255, a], (j * S + i) * 4);
      }
    }
    const tex = new T.DataTexture(data, S, S);
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  /** Additive night-only point layer with distance fog fade (no per-frame allocs). */
  function createNightPoints(pos, col, size) {
    if (!pos.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeBoundingSphere();
    const reach = { value: 1e9 };
    const mat = new THREE.PointsMaterial({
      size, sizeAttenuation: false, vertexColors: true, transparent: true, map: dotTexture,
      depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uReach = reach;
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'uniform float uReach;\nvarying float vReach;\nvoid main() {')
        .replace('#include <project_vertex>', '#include <project_vertex>\n\tvReach = 1.0 - smoothstep(uReach * 0.42, uReach, length(mvPosition.xyz));');
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'varying float vReach;\nvoid main() {')
        .replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.a *= vReach;');
    };
    mat.customProgramCacheKey = () => 'bridge3d-night-points-v1';
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.visible = false;
    return { points, material: mat, reach, dispose() { geo.dispose(); mat.dispose(); } };
  }

  /** Thin 3D cylindrical member between two arbitrary world points p and q. */
  function bridgeMember(b, p, q, r, color) {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return;
    const horiz = Math.hypot(dx, dz);
    b.rod(r, len, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], color, {
      rot: [Math.atan2(horiz, dy), Math.atan2(dx, dz), 0]
    });
  }

  /**
   * Charted bridges: slim aerodynamic box-girder deck with darker underside,
   * tapered suspension towers with portal cross-beams, 3D parabolic main cables,
   * back-stays, vertical hangers, and deck/cable night lights. All solid parts
   * merge into one mesh per material to keep draw calls minimal.
   */
  function buildChartBridges(area) {
    const list = area.chart.bridges ?? [];
    if (!list.length) return null;
    const isLite = !!scene.lite;
    const group = new THREE.Group();
    group.name = 'chart-bridges';
    const b = createPartBuilder(THREE);
    const bridgeMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.72, metalness: 0.22, emissive: 0x070b12
    });
    const beacons = [];
    const lampPos = [];
    const lampCol = [];
    const addLamp = (x, y, z, r, g, bl) => { lampPos.push(x, y, z); lampCol.push(r, g, bl); };
    const at = (e, n) => area.sample(e, n);
    const deckTopC = 0x5c646d;
    const deckUnderC = 0x2a3139;
    const fairingC = 0xc5ccd2;
    const towerC = 0xc9cfd5;
    const beamC = 0xb5bcc4;
    const cableC = 0x9ea6ae;
    const hangerC = 0x879098;
    const concreteC = 0x8a8f94;

    for (const br of list) {
      const L = br.line;
      if (L.length < 4) continue;
      // The two farthest-apart points of the outline give the bridge axis.
      let p0 = [L[0], L[1]], p1 = [L[2], L[3]], best = 0;
      for (let i = 0; i < L.length; i += 2) {
        for (let j = i + 2; j < L.length; j += 2) {
          const d = Math.hypot(L[i] - L[j], L[i + 1] - L[j + 1]);
          if (d > best) { best = d; p0 = [L[i], L[i + 1]]; p1 = [L[j], L[j + 1]]; }
        }
      }
      const len = best;
      if (len < 20) continue;
      const ue = (p1[0] - p0[0]) / len, un = (p1[1] - p0[1]) / len;
      const ax = -ue, az = un;         // unit vector along bridge in scene (x, z)
      const cx = un, cz = ue;          // unit vector across bridge width in scene (x, z)
      const yaw = Math.atan2(ax, az);
      const pt = (dist, lat = 0) => [-p0[0] + ax * dist + cx * lat, p0[1] + az * dist + cz * lat];
      const isHigh = br.clearance > 30;
      const deck = br.clearance > 0 ? br.clearance + 3 : 5;
      const width = isHigh ? 31 : 22;
      const halfW = width / 2;

      // Slim box-girder deck: roadway top, darker structural underside, light steel edge fairings.
      const [mx, mz] = pt(len / 2, 0);
      b.box(width, 1.05, len, [mx, deck + 0.35, mz], deckTopC, { rot: [0, yaw, 0] });
      b.box(width * 0.76, 1.4, len, [mx, deck - 0.85, mz], deckUnderC, { rot: [0, yaw, 0] });
      for (const side of [-1, 1]) {
        const [ex, ez] = pt(len / 2, side * (halfW - 0.25));
        b.box(0.85, 1.5, len, [ex, deck + 0.5, ez], fairingC, { rot: [0, yaw, 0] });
      }
      if (isHigh) b.box(1.0, 0.65, len, [mx, deck + 1.1, mz], 0x9aa2aa, { rot: [0, yaw, 0] });

      // Locate water crossing at 20 m resolution to place towers on the banks.
      let dFirst = -1, dLast = -1;
      for (let d = 10; d < len; d += 20) {
        const [wx, wz] = pt(d, 0);
        if (at(-wx, wz) < 0) {
          if (dFirst < 0) dFirst = d;
          dLast = d;
        }
      }

      if (isHigh && dFirst >= 0 && dLast - dFirst > 120) {
        // Charted towers (the suspension bridges with published spans) stand where the chart puts them;
        // otherwise on the banks either side of the water.
        const along = ([e, n]) => (e - p0[0]) * ue + (n - p0[1]) * un;
        const charted = br.towers?.length === 2 ? br.towers.map(along).sort((a, c) => a - c) : null;
        const d0 = charted ? charted[0] : clamp(dFirst - 18, 30, len * 0.44);
        const d1 = charted ? charted[1] : clamp(dLast + 18, len * 0.56, len - 30);
        const mainSpan = d1 - d0;
        const towerH = br.towerTop > deck + 20 ? br.towerTop : deck + clamp(mainSpan * 0.095, 58, 106);
        // Legs and plinths grow with the tower (the formula's towers are about 170 m).
        const k = Math.max(1, towerH / 170);
        const cableLat = halfW + 1.4;
        const cableY = (t) => deck + 3.0 + (towerH - deck - 3.0) * (2 * t - 1) ** 2;

        // Approach viaduct twin piers on land outside the main span.
        for (let d = 55; d < len - 35; d += 95) {
          if (d > d0 - 30 && d < d1 + 30) continue;
          const [px, pz] = pt(d, 0);
          const g = Math.max(-1, at(-px, pz));
          if (g < 0 || deck - g < 5) continue;
          const ph = deck - 1.5 - g;
          for (const side of [-1, 1]) {
            const [lx, lz] = pt(d, side * (halfW * 0.62));
            b.box(3.8, ph, 3.8, [lx, g + ph / 2, lz], concreteC, { rot: [0, yaw, 0] });
          }
          b.box(width * 0.78, 2.2, 4.2, [px, deck - 2.4, pz], concreteC, { rot: [0, yaw, 0] });
        }

        // Two suspension towers with tapered steel legs, plinths and three portal cross-beams.
        for (const td of [d0, d1]) {
          const [tx, tz] = pt(td, 0);
          for (const side of [-1, 1]) {
            const [lx, lz] = pt(td, side * cableLat);
            const g = Math.max(-2, at(-lx, lz));
            const plinthH = Math.max(4, 4 - g);
            b.box(7.2 * k, plinthH, 7.6 * k, [lx, g + plinthH / 2, lz], concreteC, { rot: [0, yaw, 0] });
            const hLeg = towerH - g;
            b.taper(2.0 * k, 3.5 * k, hLeg, [lx, g + hLeg / 2, lz], towerC, { seg: 4, rot: [0, yaw + Math.PI / 4, 0] });
            b.box(4.4 * k, 2.4, 4.8 * k, [lx, towerH + 0.6, lz], beamC, { rot: [0, yaw, 0] });
            beacons.push([lx, towerH + 3.2, lz]);
          }
          const spanW = cableLat * 2;
          // A tower in the water stands on one round caisson cap joining both legs: the footprint the chart,
          // the radar and the collision check use.
          if (at(-tx, tz) < -2) b.cyl(TOWER_RADIUS * 2, 8, TOWER_RADIUS * 2, [tx, 2, tz], concreteC);
          b.box(spanW, 4.2, 4.0, [tx, deck - 4.0, tz], beamC, { rot: [0, yaw, 0] });
          b.box(spanW, 3.6, 3.4, [tx, deck + 0.48 * (towerH - deck), tz], beamC, { rot: [0, yaw, 0] });
          b.box(spanW, 4.5, 3.8, [tx, towerH - 4.4, tz], towerC, { rot: [0, yaw, 0] });
        }

        // Main parabolic cables, vertical hangers, back-stays and cable necklace lights.
        const segs = isLite ? 18 : 32;
        const hangerStep = isLite ? 84 : 42;
        const cableLampEvery = isLite ? 4 : 2;
        const backSpan = br.sideSpan > 0 ? br.sideSpan : clamp(mainSpan * 0.24, 175, 320);

        for (const side of [-1, 1]) {
          const lat = side * cableLat;
          let [prevX, prevZ] = pt(d0, lat);
          let prev = [prevX, cableY(0), prevZ];
          for (let i = 1; i <= segs; i++) {
            const t = i / segs;
            const [qx, qz] = pt(d0 + mainSpan * t, lat);
            const cur = [qx, cableY(t), qz];
            bridgeMember(b, prev, cur, 0.66, cableC);
            if (i < segs && i % cableLampEvery === 0) addLamp(qx, cur[1] + 0.9, qz, 1.0, 0.90, 0.68);
            prev = cur;
          }
          // Vertical hangers along the main span anchored onto transverse edge brackets.
          const bracketIn = halfW - 0.6;
          const bracketOut = cableLat + 0.25;
          const bracketLen = bracketOut - bracketIn;
          const bracketMidLat = side * ((bracketIn + bracketOut) * 0.5);
          for (let hd = d0 + hangerStep; hd < d1 - hangerStep * 0.45; hd += hangerStep) {
            const t = (hd - d0) / mainSpan;
            const [hx, hz] = pt(hd, lat);
            const [bx, bz] = pt(hd, bracketMidLat);
            b.box(bracketLen, 0.75, 0.75, [bx, deck + 0.45, bz], fairingC, { rot: [0, yaw, 0] });
            bridgeMember(b, [hx, deck + 0.45, hz], [hx, cableY(t), hz], 0.19, hangerC);
          }
          // Back-stay cables sloping down from tower tops to shore anchorages.
          for (const [td, dir] of [[d0, -1], [d1, 1]]) {
            const [tx, tz] = pt(td, lat);
            const ad = td + dir * backSpan;
            const [axp, azp] = pt(ad, lat);
            const ag = Math.max(0, at(-axp, azp));
            const anchorY = clamp(ag + 5, 6, deck + 0.5);
            bridgeMember(b, [tx, towerH - 0.8, tz], [axp, anchorY, azp], 0.6, cableC);
            b.box(9, 8, 16, [axp, anchorY - 3, azp], concreteC, { rot: [0, yaw, 0] });
          }
        }
      } else {
        // Low / opening bridges: piers beneath the deck across the channel.
        for (let d = 40; d < len - 20; d += 70) {
          const [px, pz] = pt(d, 0);
          const g = Math.max(-4, at(-px, pz));
          const h = deck - g;
          if (h > 2) b.box(width * 0.72, h, 3.6, [px, g + h / 2, pz], concreteC, { rot: [0, yaw, 0] });
        }
      }

      // Row of warm roadway deck lights along both sides of the bridge at night.
      const lampStep = isLite ? 95 : 46;
      for (let d = 20; d < len - 15; d += lampStep) {
        for (const side of [-1, 1]) {
          const [lx, lz] = pt(d, side * (halfW - 0.8));
          addLamp(lx, deck + 3.8, lz, 1.0, 0.66, 0.28);
        }
      }
    }

    const merged = b.finish();
    const geos = Object.values(merged);
    for (const g of geos) group.add(new THREE.Mesh(g, bridgeMat));

    const deckLamps = createNightPoints(lampPos, lampCol, isLite ? 4.2 : 5.2);
    if (deckLamps) group.add(deckLamps.points);

    // Flashing red aviation obstruction lights on tower tops.
    const sprites = beacons.map((pos) => {
      const m = new THREE.SpriteMaterial({
        map: glowTexture, color: LIGHT_COLOURS.red, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false
      });
      const sp = new THREE.Sprite(m);
      sp.position.fromArray(pos);
      sp.scale.setScalar(6);
      group.add(sp);
      return sp;
    });

    return {
      group, sprites,
      update(t, day, fogFar = 14000) {
        const night = 1 - smooth(0.22, 0.78, day);
        const flash = ((t * 0.5) % 1) < 0.5 ? 1 : 0.15;
        const reach = Number.isFinite(fogFar) ? fogFar * 1.15 : 1e9;
        const beaconBase = (0.18 + 0.82 * night) * flash;
        for (const sp of sprites) {
          const d = camera.position.distanceTo(sp.position);
          const fog = 1 - smooth(reach * 0.42, reach, d);
          const o = beaconBase * fog;
          sp.material.opacity = o;
          sp.visible = o > 0.01;
          if (sp.visible) sp.scale.setScalar(Math.max(5.5, glowScale(d)));
        }
        if (deckLamps) {
          deckLamps.points.visible = night > 0.01;
          deckLamps.material.opacity = night;
          deckLamps.reach.value = reach;
        }
      },
      dispose() {
        group.removeFromParent();
        geos.forEach((g) => g.dispose());
        bridgeMat.dispose();
        deckLamps?.dispose();
        sprites.forEach((sp) => sp.material.dispose());
      }
    };
  }

  /**
   * Istanbul night shore & city lights: follows both European and Asian
   * coastlines from `area.chart.land` and fans inland up the hillsides, denser
   * near the water and fading inland. Visible only at dusk/night.
   */
  function buildCityLights(area, worldRef) {
    const rings = area.chart.land ?? [];
    const bounds = area.chart.bounds;
    if (!rings.length || !bounds) return null;
    const isLite = !!scene.lite;
    const rng = mulberry32(0x157a4b01);
    const margin = 120;
    const onBorder = (e, n) =>
      Math.abs(e - bounds.e0) < margin || Math.abs(e - bounds.e1) < margin ||
      Math.abs(n - bounds.n0) < margin || Math.abs(n - bounds.n1) < margin;
    const groundY = (e, n) => Math.max(area.sample(e, n), worldRef?.groundAt?.(e, n) ?? -40);
    // Main urban corridor runs from Marmara past the second bridge, thinning toward the Black Sea.
    const urbanWeight = (n) => 1 - 0.62 * smooth(5500, 14500, n);

    // Measure interior coastline length so spacing adapts cleanly.
    let totalCoast = 0;
    for (const ring of rings) {
      if (ring.length < 12) continue;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const e0 = ring[i], n0 = ring[i + 1], e1 = ring[j], n1 = ring[j + 1];
        if (onBorder(e0, n0) && onBorder(e1, n1)) continue;
        totalCoast += Math.hypot(e1 - e0, n1 - n0);
      }
    }
    const coastStep = Math.max(isLite ? 105 : 50, totalCoast / (isLite ? 950 : 2400));

    const shorePos = [], shoreCol = [];
    const hillPos = [], hillCol = [];
    const TINTS = [
      [1.0, 0.78, 0.45],   // warm apartment window
      [1.0, 0.61, 0.23],   // sodium streetlamp
      [0.85, 0.91, 1.0],   // cool modern avenue / facade
      [1.0, 0.93, 0.76]    // warm-white promenade
    ];
    const pushHill = (e, n, dist) => {
      if (e <= bounds.e0 + 60 || e >= bounds.e1 - 60 || n <= bounds.n0 + 60 || n >= bounds.n1 - 60) return;
      const sh = area.sample(e, n);
      if (sh <= 0.4 || sh > 220) return;
      // Gentle district clustering inland while keeping the waterfront continuous.
      const cluster = 0.5 + 0.5 * Math.sin(e * 0.0042 + Math.cos(n * 0.0036) * 1.6) * Math.cos(n * 0.0049 - e * 0.0021);
      if (dist > 240 && rng() > 0.38 + 0.62 * cluster) return;
      const y = groundY(e, n) + 4.5 + rng() * (dist < 380 ? 11 : 7.5);
      const pick = rng();
      const tint = pick < 0.46 ? TINTS[0] : pick < 0.74 ? TINTS[1] : pick < 0.92 ? TINTS[2] : TINTS[3];
      const br = (1 - 0.34 * smooth(240, 1450, dist)) * (0.58 + 0.42 * rng());
      hillPos.push(-e, y, n);
      hillCol.push(tint[0] * br, tint[1] * br, tint[2] * br);
    };

    const inlandPerSample = isLite ? 1.05 : 2.35;
    for (const ring of rings) {
      if (ring.length < 12) continue;
      let carry = rng() * coastStep;
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const e0 = ring[i], n0 = ring[i + 1], e1 = ring[j], n1 = ring[j + 1];
        if (onBorder(e0, n0) && onBorder(e1, n1)) continue;
        const de = e1 - e0, dn = n1 - n0;
        const segLen = Math.hypot(de, dn);
        if (segLen < 1) continue;
        const tanE = de / segLen, tanN = dn / segLen;
        let inE = -tanN, inN = tanE;
        const me = (e0 + e1) * 0.5, mn = (n0 + n1) * 0.5;
        if (area.sample(me + inE * 35, mn + inN * 35) < area.sample(me - inE * 35, mn - inN * 35)) {
          inE = -inE; inN = -inN;
        }
        while (carry < segLen) {
          const ce = e0 + tanE * carry, cn = n0 + tanN * carry;
          carry += coastStep;
          const uw = urbanWeight(cn);
          if (rng() > 0.22 + 0.78 * uw) continue;
          // Waterfront promenade / coastal road lamp just inside the shoreline.
          let inD = 14 + rng() * 26;
          let pe = ce + inE * inD, pn = cn + inN * inD;
          if (area.sample(pe, pn) <= 0.2) {
            inD += 38;
            pe = ce + inE * inD; pn = cn + inN * inD;
          }
          if (area.sample(pe, pn) > 0.2) {
            const y = groundY(pe, pn) + 4.5 + rng() * 3.5;
            const tint = rng() < 0.7 ? TINTS[1] : TINTS[3];
            const br = 0.76 + 0.26 * rng();
            shorePos.push(-pe, y, pn);
            shoreCol.push(tint[0] * br, tint[1] * br, tint[2] * br);
          }
          // Fan inland hillside lights from this coastal point, denser near water.
          const target = inlandPerSample * uw;
          const nSpawn = Math.floor(target) + (rng() < target - Math.floor(target) ? 1 : 0);
          for (let k = 0; k < nSpawn; k++) {
            const dist = 35 + 1500 * rng() ** 1.85;
            const spread = (rng() - 0.5) * 1.1;
            const cs = Math.cos(spread), sn = Math.sin(spread);
            const dirE = inE * cs - inN * sn, dirN = inE * sn + inN * cs;
            const lat = (rng() - 0.5) * coastStep * 1.2;
            pushHill(ce + dirE * dist + tanE * lat, cn + dirN * dist + tanN * lat, dist);
          }
        }
        carry -= segLen;
      }
    }

    // Supplement both strait banks along the Bosphorus axis so upper slopes on both shores stay richly lit.
    const axis = area.scenario.axis;
    if (axis) {
      const extraCount = isLite ? 260 : 850;
      for (let k = 0; k < extraCount; k++) {
        const p = axis.at(rng() * axis.length);
        const uw = urbanWeight(p.n);
        if (rng() > 0.25 + 0.75 * uw) continue;
        const side = rng() < 0.5 ? -1 : 1;
        const inland = 45 + 1650 * rng() ** 1.75;
        const d = p.half + inland;
        pushHill(p.e + side * p.un * d, p.n - side * p.ue * d, inland);
      }
    }

    const group = new THREE.Group();
    group.name = 'city-lights';
    const shoreLayer = createNightPoints(shorePos, shoreCol, isLite ? 4.2 : 5.2);
    const hillLayer = createNightPoints(hillPos, hillCol, isLite ? 3.2 : 4.1);
    if (shoreLayer) group.add(shoreLayer.points);
    if (hillLayer) group.add(hillLayer.points);

    return {
      group,
      update(day, fogFar = 14000) {
        const night = 1 - smooth(0.22, 0.78, day);
        const show = night > 0.01;
        const reach = Number.isFinite(fogFar) ? fogFar * 1.15 : 1e9;
        group.visible = show;
        if (shoreLayer) {
          shoreLayer.points.visible = show;
          shoreLayer.material.opacity = night;
          shoreLayer.reach.value = reach;
        }
        if (hillLayer) {
          hillLayer.points.visible = show;
          hillLayer.material.opacity = night * 0.92;
          hillLayer.reach.value = reach;
        }
      },
      dispose() {
        group.removeFromParent();
        shoreLayer?.dispose();
        hillLayer?.dispose();
      }
    };
  }

  function clearShips() {
    // The next drill can reuse the same id for a different object.
    flotsamStamp++;
    flotsamVis.forEach(dropFlotsam);
    sarVisual?.dispose();
    sarVisual = null;
    lamps3d.clear();
    gear.clear();
    fishing.clear();
    for (const v of visuals.values()) disposeVisual(v);
    visuals.clear();
    gearVisuals.clear();
    agentProxies.clear();
    agentList.length = 0;
    owners.length = 0;
    pilotVisual?.dispose();
    heliVisual?.dispose();
    heliVisual = null;
    pilotVisual = null; pilotBoatVis = null;
    berthVisual?.dispose();
    berthVisual = null;
    wing = 0;
    if (ownVisual) disposeVisual(ownVisual);
    ownVisual = null;
  }

  let shownSea = -1;
  function syncSea() {
    const h = session.heavyweather;
    shownSea = h.rev;
    for (let i = 0; i < SEA_WAVES.length; i++) {
      const w = h.waves[i];
      Object.assign(SEA_WAVES[i], w);
      SEA_WAVES[i].amp = w.amp / session.sea.chop;
    }
    if (waterUniforms?.uWaves) syncWaveVectors(waterUniforms.uWaves.value);
  }

  function setConditions() {
    if (!session) return;
    shownFogFar = session.vis.fogFar;
    shownWeather = session.weather?.rev ?? 0;
    const rain = session.weather?.rain ?? 0;
    scene.setFog(session.vis.fogNear, session.vis.fogFar);
    scene.setSeaState(session.sea.chop);
    // The sea from the wind (js/sea-waves.js): the water, her motion, the floats and the spray ride it.
    syncSea();
    scene.setHaze?.(session.vis.haze ?? 0);
    scene.setClouds?.(rainClouds(session.sea.clouds, rain));
    syncSeabed();
  }

  // colreg3d's scene owns the animation loop; while the window is hidden the
  // frame callbacks return early and the GPU draw is skipped.
  let renders = 0;
  renderer.render = (sc, cam) => {
    if (paused) return;
    // colreg3d holds the eye 1.5 m over the sea's level, but a small craft's goes under that in a trough, and her
    // wheelhouse with it.
    if (cam === camera && camera.position.y === 1.5 && eyeY < 1.5) camera.position.y = eyeY;
    renders++;
    drawFrame(sc, cam);
  };

  function setRunning(on) {
    paused = !(on && visible);
  }

  return {
    failed: false,
    scene, look,
    /** Her own ship's roll now (rad), for tests. */
    get ownRoll() { return ownVisual?.roll ?? 0; },
    /** Her own bridge's sea motion: 1 as the sea gives it, down to 0 (level). */
    get motion() { return ownMotion; },
    setMotion(k) { ownMotion = clamp(Number(k) || 0, 0, 1); },
    get fps() { return scene.fps; },
    get world() { return world; },
    get aids() { return aids; },
    /** Visual count and frames drawn, for tests. */
    get ships() { return visuals.size; },
    /** The textured models in use, for tests: loaded files, fitted ships, shore buildings, cabin props. */
    get models() {
      if (!models) return null;
      const fitted = [...visuals.values(), ownVisual].filter((v) => v?.model).length;
      const hd = [...visuals.values()].filter((v) => v.hdOn).map((v) => v.model.userData.model);
      return { loaded: models.size, built: models.built, hdSet: models.hdSet, hdLoaded: models.hdLoaded, hd, ships: fitted, shore: shore?.count ?? 0, props: ownVisual?.cabin?.props ?? 0, decks: models.decks };
    },
    get renders() { return renders; },
    /** One step of the sea's tiles, for the probe (tests/frame-time.mjs). */
    seaTiles() { if (sea3d?.on) sea3d.update((seaClock += 1e-3)); },
    /** The sea of Full FX (js/sea3d.js) is what is drawn. */
    get fineSea() { return !!sea3d?.on; },
    /** The traffic's manoeuvring lights showing now (Rule 34(b), js/signals3d.js). */
    get signalLightsLit() { return signalLights.lit; },
    get renderInfo() { return renderer.info.render; },
    get fleet() {
      return {
        near: fishing.nearCount, far: fishing.farCount, stowFar: fishing.stowFarCount,
        lightPoints: fishing.lightPoints, markerLightPoints: fishing.markerLightPoints
      };
    },
    get gear() {
      return {
        wires: gear.wireCount, floats: gear.floatCount, dans: gear.danCount,
        stowStakes: gear.stowStakeCount, stowFlags: gear.stowFlagCount, markers: gear.markerCount
      };
    },
    get lamps() {
      return { active: lamps3d.activeCount, ownLit: lamps3d.ownLit };
    },
    get mobCinematic() { return mobCinematic; },
    /** The id of the ship the window is from (the instructor's view), when she is in sight; else null. */
    get watching() { return watchedVisual() ? watched : null; },
    /** The drifting objects in the window (for tests): [{id, lit, glow}] (lit: a buoy's light now, glow: its glow shown). */
    get objects() {
      const out = [];
      flotsamVis.forEach((g, id) => out.push({ id, lit: g.userData.lit ?? null, glow: !!g.userData.glow?.visible, night: flotsamNight }));
      return out;
    },
    /** The pilot drill in the window (for tests): {ladder, man} shown, and the pilot's parent ('own', 'boat', 'sea'). */
    get pilot() {
      if (!pilotVisual) return null;
      const m = pilotVisual.man, at = !m.visible ? null : m.parent === ownVisual?.holder ? 'own' : m.parent === root ? 'sea' : 'boat';
      return { ladder: pilotVisual.ladder.visible && !!pilotVisual.ladder.parent, man: at, ladderObj: pilotVisual.ladder };
    },
    /** The window from the bridge of traffic ship `id` (the instructor's view of a trainee's), or null: own ship's. */
    watch(id) {
      watched = id ?? null;
      wing = 0;
      lean = null;
      if (session) updateCamera();
    },
    get renderOffset() { return { e: renderOffset.e, n: renderOffset.n }; },
    get horizon() {
      return {
        calls: horizon.calls,
        triangles: horizon.triangles,
        builtTriangles: horizon.builtTriangles,
        visible: horizon.visible,
        lite: horizon.lite
      };
    },
    get atmosphere() { return activeAtmo ? { ...activeAtmo } : null; },
    playRecovery(info) {
      // Only where it can be seen: on the ECDIS or radar layout the debrief comes straight away.
      if (!visible) return Promise.resolve({ skipped: true, cancelled: false });
      mobCinematic ??= createMobCinematic(THREE, {
        onStateChange: (on) => { paused = on ? false : !visible; }
      });
      return mobCinematic.play(info ?? session);
    },
    /** Fetches the textured models ahead of the first run, once somebody is choosing one (js/main.js). */
    preload() { models?.start(); },
    setSession(s) {
      mobCinematic?.cancel();
      lean = null;
      watched = null;
      finishTerrainFade();
      deferRev = -1;
      deferSince = -1;
      detachRebase();
      clearShips();
      // A world drawn at a rebased origin, or cleared with no session, is built again for the next one.
      const hadOffset = renderOffset.e !== 0 || renderOffset.n !== 0;
      renderOffset.e = 0;
      renderOffset.n = 0;
      session = s;
      if (!s) { horizon.clear(); setHorizonRange(false); weather.reset(); worldRev = undefined; return; }
      if (hadOffset) worldRev = undefined;
      models?.start();
      s.onRebase?.push(onSessionRebase);
      ensureWorld(s.area);
      ownVisual = createVisual(s.own, true);
      if (s.heli) heliVisual = createHeliVisual(THREE, ownVisual, !!scene.lite);
      if (s.area?.chart?.berths?.length || s.tugs?.tugs.length || s.options?.net) {
        berthVisual = createBerthVisual(THREE, s, ownVisual, materials, scene.lite);
        root.add(berthVisual.group);
      }
      lamps3d.attachOwn(ownVisual.cabin?.group, s.own.spec);
      lastSimTime = s.time;
      look.yaw = 0; look.pitch = -1.5; look.fov = 48;
      weather.reset();
      setConditions();
    },
    setConditions,
    setDaylight(mode) { scene.setDaylight(mode); },
    setVisible(on) {
      visible = on;
      // Leaving the window (a layout key) ends the cinematic: hidden, its clock would stop and the
      // debrief never come.
      if (!on) mobCinematic?.cancel();
      setRunning(true);
    },
    setConsoleFeed(fn) { consoleFeed = fn; },
    /** The overhead repeaters and the console's gyro and telegraph repainted at the next frame (a pulled handle). */
    touchGauges() { ownVisual?.cabin?.gauges?.touch(); },
    closeUp,
    displayRect,
    displayAt,
    /** Back from a console's close-up to where she stood, the field as wide as at the start. */
    stepBack() {
      lean = null;
      look.fov = 48;
      if (session) updateCamera();
    },
    /** Through the binoculars: the narrow field out of the window (the wheelhouse hidden). */
    get binocular() { return !this.failed && binocularLook(look); },
    /** Whether the sextant on the chart table is at x, y (px of the 3D window): it is taken up with a click. */
    sextantAt(x, y) { return visible && !this.failed && !!ownVisual?.cabin?.group.visible && sextant.at(x, y, camera, renderer.domElement); },
    /** The sea horizon's height on the 3D window where she looks (px from its top), for the sextant. */
    get horizonY() { return horizonY(); },
    /** Px of the 3D window a degree of arc at its middle. */
    get pxPerDeg() { return renderer.domElement.clientHeight / 2 / Math.tan(camera.fov / 2 * RAD) * RAD; },
    /** The console display painted in detail ('ecdis', 'radar'), or none. */
    get consoleDetail() { return ownVisual?.cabin?.instruments.detail ?? null; },
    /** The console's displays are on screen: the window is shown, from the wheelhouse, not through the binoculars. */
    get consoleShown() { return visible && !this.failed && !!ownVisual?.cabin.group.visible && !mobCinematic?.active; },
    /** The camera at the pilot ladder on or off; whether it shows (there is a ladder over her side). */
    setLadderView(on) { ladderEye.on = !!on; if (on) { wing = 0; lean = null; } return !!ladderView(); },
    get ladderView() { return !!ladderView(); },
    /** Look down the side from a bridge wing, or step back to the centre. */
    setWing(side) {
      if (!session?.berthing || (!wing && !side) || watchedVisual() || mobCinematic?.active) return;
      wing = side === wing ? 0 : side;
      lean = null;
      this.setLook({ yaw: wing * 60, pitch: wing ? -22 : -1.5, fov: 48 });
    },
    setLook({ yaw = look.yaw, pitch = look.pitch, fov = look.fov } = {}) {
      look.yaw = norm360(yaw + 180) - 180;
      look.pitch = clamp(pitch, LOOK_LIMITS.pitchMin, LOOK_LIMITS.pitchMax);
      look.fov = clamp(fov, LOOK_LIMITS.fovMin, LOOK_LIMITS.fovMax);
    },
    dispose() {
      detachRebase();
      unFrame();
      sea3d?.dispose();
      sextant.dispose();
      weather.dispose();
      clearShips();
      finishTerrainFade();
      horizon.dispose();
      world?.dispose();
      chartBridges?.dispose();
      mobVisual?.dispose();
      if (container) freeFloating(container);
      flotsamVis.forEach(freeFlotsam);
      flotsamVis.clear();
      sarVisual?.dispose();
      puffTex?.dispose();
      mobCinematic?.dispose();
      gear.dispose();
      lamps3d.dispose();
      fishing.dispose();
      aids?.dispose();
      cityLights?.dispose();
      shore?.dispose();
      cover?.dispose();
      models?.dispose();
      dotTexture.dispose();
      glowTexture.dispose();
      materials.dispose();
      terrainMat.dispose();
      shapeMat.dispose();
      Object.values(shapeGeo).forEach((g) => g.dispose());
      scene.dispose();
    }
  };
}