/* ==========================================================================
   Bridge 3D — aids to navigation in the 3D window
   --------------------------------------------------------------------------
   Builds every charted buoy, beacon and light of an area to the IALA
   Maritime Buoyage System (Region A): body shape and colours, topmark, and
   a light that shows its charted character, sector colour by the
   observer's bearing, and fades at the smaller of its luminous range in the
   present visibility and its geographic range from the bridge eye.

   The same light records feed the ECDIS (js/chart/lights.js), so a light
   flashes in the window exactly as the chart describes it.

   Draw cost: all mark bodies share five unit geometries drawn as one
   instanced mesh each; one glow sprite per light.
   ========================================================================== */

import { chartLights, sectorFor, colourAt, luminousRange, geographicRange } from './chart/lights.js';
import { markColours, markPattern, markTopmark, topmarkColour } from './chart/iala.js';
import { LIGHT_COLOURS } from './colreg/lights.js';

const NM = 1852;
const RAD = Math.PI / 180;
const PAINT = Object.freeze({
  red: 0xc4231b, green: 0x138a3c, yellow: 0xf2c20f, black: 0x1d1f21, white: 0xf1efe8,
  blue: 0x1f4fb4, orange: 0xe2701c, grey: 0x8a8d8f, lantern: 0xfff2c4, dome: 0x9b2b22
});
const GLOW = { ...LIGHT_COLOURS, violet: 0xb070ff, orange: 0xffa040 };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * @param {object} THREE
 * @param {{chart:object}} area
 * @param {{glowTexture:object, lite?:boolean, groundAt(e:number, n:number):number}} o
 */
export function buildAids(THREE, area, { glowTexture, lite = false, groundAt }) {
  const group = new THREE.Group();
  group.name = 'aids';
  const seg = lite ? 10 : 16;
  // Unit primitives; frustums and stripe segments are keyed by their top/bottom radius ratio.
  const geos = new Map();
  function geometry(key) {
    let g = geos.get(key);
    if (g) return g;
    const [kind, arg] = key.split(':');
    const ratio = Number(arg);
    if (kind === 'cyl' || kind === 'glass') g = new THREE.CylinderGeometry(1, 1, 1, seg);
    else if (kind === 'frustum') g = new THREE.CylinderGeometry(ratio, 1, 1, seg);
    else if (kind === 'stripe') g = new THREE.CylinderGeometry(ratio * 1.01, 1.01, 1, 3, 1, false, 0, Math.PI / 4);
    else if (kind === 'cone') g = new THREE.ConeGeometry(1, 1, seg);
    else if (kind === 'sphere') g = new THREE.SphereGeometry(1, seg, lite ? 8 : 12);
    else g = new THREE.BoxGeometry(1, 1, 1);
    geos.set(key, g);
    return g;
  }
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const glassMaterial = new THREE.MeshBasicMaterial({ color: PAINT.lantern });
  const parts = new Map();

  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  /** Adds one primitive in the mark's frame (y up, metres from the waterline or the ground). */
  function part(owner, key, colour, [x, y, z], [sx, sy, sz], rot = null) {
    const local = new THREE.Matrix4();
    e.set(rot?.[0] ?? 0, rot?.[1] ?? 0, rot?.[2] ?? 0);
    q.setFromEuler(e);
    local.compose(v.set(x, y, z), q, s.set(sx, sy, sz));
    if (!parts.has(key)) parts.set(key, []);
    parts.get(key).push({ owner, local, colour: key === 'glass' ? PAINT.lantern : PAINT[colour] ?? PAINT.yellow });
  }
  const ratioKey = (top, bottom) => (Math.abs(top - bottom) < 1e-3 ? 'cyl' : `frustum:${(top / bottom).toFixed(2)}`);
  /**
   * A round body from y0 up h metres, bottom radius rb and top radius rt, in
   * horizontal colour bands (top colour first, as charted) or vertical stripes.
   */
  function banded(owner, colours, pattern, y0, h, rb, rt = rb) {
    if (pattern === 'vertical' && colours.length > 1) {
      part(owner, ratioKey(rt, rb), colours[1], [0, y0 + h / 2, 0], [rb, h, rb]);
      const key = `stripe:${(rt / rb).toFixed(2)}`;
      for (let k = 0; k < 8; k += 2) part(owner, key, colours[0], [0, y0 + h / 2, 0], [rb, h, rb], [0, (k * Math.PI) / 4, 0]);
      return;
    }
    const n = colours.length;
    for (let i = 0; i < n; i++) {
      const f0 = 1 - (i + 1) / n, f1 = 1 - i / n;
      const r0 = rb + (rt - rb) * f0, r1 = rb + (rt - rb) * f1;
      part(owner, ratioKey(r1, r0), colours[i], [0, y0 + h * (f0 + f1) / 2, 0], [r0, h / n, r0]);
    }
  }
  function topmark(owner, shape, colour, y) {
    if (!shape) return y;
    const up = (cy) => part(owner, 'cone', colour, [0, cy, 0], [0.5, 0.8, 0.5]);
    const down = (cy) => part(owner, 'cone', colour, [0, cy, 0], [0.5, 0.8, 0.5], [Math.PI, 0, 0]);
    part(owner, 'cyl', 'black', [0, y + 0.4, 0], [0.06, 0.8, 0.06]);
    const b = y + 0.8;
    if (shape === '2 cones up') { up(b + 0.4); up(b + 1.4); return b + 1.9; }
    if (shape === '2 cones down') { down(b + 0.4); down(b + 1.4); return b + 1.9; }
    if (shape === '2 cones base together') { down(b + 0.4); up(b + 1.2); return b + 1.7; }
    if (shape === '2 cones point together') { up(b + 0.4); down(b + 1.2); return b + 1.7; }
    if (shape === '2 spheres') { part(owner, 'sphere', colour, [0, b + 0.4, 0], [0.4, 0.4, 0.4]); part(owner, 'sphere', colour, [0, b + 1.3, 0], [0.4, 0.4, 0.4]); return b + 1.8; }
    if (shape === 'sphere') { part(owner, 'sphere', colour, [0, b + 0.45, 0], [0.45, 0.45, 0.45]); return b + 1; }
    if (shape === 'x-shape') { for (const a of [Math.PI / 4, -Math.PI / 4]) part(owner, 'box', colour, [0, b + 0.5, 0], [0.16, 1.1, 0.16], [0, 0, a]); return b + 1.1; }
    if (shape === 'cross') { part(owner, 'box', colour, [0, b + 0.55, 0], [0.16, 1.1, 0.16]); part(owner, 'box', colour, [0, b + 0.7, 0], [0.8, 0.16, 0.16]); return b + 1.1; }
    if (shape === 'cylinder') { part(owner, 'cyl', colour, [0, b + 0.45, 0], [0.45, 0.9, 0.45]); return b + 0.9; }
    if (/^cone/.test(shape)) { up(b + 0.45); return b + 0.9; }
    return y;
  }

  /** A floating mark: hull at the waterline, body, topmark; returns the light's height. */
  function buoy(owner, aid) {
    const colours = markColours(aid), pattern = markPattern(aid);
    const shape = aid.shape ?? 'pillar';
    let top;
    if (shape === 'can' || shape === 'barrel') { banded(owner, colours, pattern, -0.6, 2.6, 1.1); top = 2; }
    else if (shape === 'conical') { part(owner, 'cyl', colours[colours.length - 1], [0, -0.2, 0], [1.3, 0.8, 1.3]); part(owner, 'cone', colours[0], [0, 1.5, 0], [1.3, 2.6, 1.3]); top = 2.8; }
    else if (shape === 'spherical') { part(owner, 'sphere', colours[0], [0, 0.6, 0], [1.4, 1.4, 1.4]); if (colours.length > 1) banded(owner, colours, pattern, -0.6, 2.4, 1.0, 0.9); top = 2; }
    else if (shape === 'spar') { banded(owner, colours, pattern, -0.5, 6, 0.3); top = 5.5; }
    else if (shape === 'super-buoy') { part(owner, 'cyl', colours[0], [0, 0.4, 0], [3.2, 1.6, 3.2]); banded(owner, colours, pattern, 1.2, 3, 1.3, 0.9); top = 4.2; }
    else {
      part(owner, 'cyl', colours[colours.length - 1], [0, 0.2, 0], [1.3, 1.4, 1.3]);   // float
      banded(owner, colours, pattern, 0.9, 3.2, 0.95, 0.62);
      top = 4.1;
    }
    const tm = markTopmark(aid);
    const lightY = top + 0.35;
    if (aid.light) { part(owner, 'cyl', 'black', [0, top + 0.1, 0], [0.18, 0.2, 0.18]); part(owner, 'glass', null, [0, lightY, 0], [0.2, 0.5, 0.2]); }
    const tmTop = topmark(owner, tm, topmarkColour(aid), aid.light ? top + 0.6 : top);
    return { lightY: aid.light ? lightY : tmTop };
  }

  /** A fixed mark: pile, stake or tower standing on the bottom or a rock. */
  function beacon(owner, aid, ground) {
    const colours = markColours(aid), pattern = markPattern(aid);
    const shape = aid.shape ?? 'pile';
    const base = Math.max(-1, ground);
    const height = Math.max(3, (aid.light?.height ?? 6) - base);
    if (shape === 'tower' || shape === 'lattice') banded(owner, colours, pattern, base, height, 1.4, 0.9);
    else if (shape === 'stake' || shape === 'withy' || shape === 'perch') banded(owner, colours, pattern, base, height, 0.15);
    else banded(owner, colours, pattern, base, height, 0.4);
    const top = base + height;
    if (aid.light) part(owner, 'glass', null, [0, top + 0.3, 0], [0.22, 0.6, 0.22]);
    const tmTop = topmark(owner, markTopmark(aid), topmarkColour(aid), aid.light ? top + 0.6 : top);
    return { lightY: aid.light ? top + 0.3 : tmTop };
  }

  /** A charted light on land or a mole: lighthouse for major lights, a small tower otherwise. */
  function lightStructure(owner, l, ground) {
    const focal = l.light.heightUsed;
    const base = Math.max(0, ground);
    if (l.major || l.structure === 'lighthouse') {
      const H = Math.max(10, focal - base - 2);
      part(owner, 'cyl', 'grey', [0, base + 0.6, 0], [3.4, 1.2, 3.4]);
      part(owner, 'frustum:0.70', 'white', [0, base + 1.2 + H / 2, 0], [2.4, H, 2.4]);
      part(owner, 'cyl', 'black', [0, base + 1.4 + H, 0], [2.3, 0.4, 2.3]);
      part(owner, 'glass', null, [0, base + 2.6 + H, 0], [1.3, 2.2, 1.3]);
      part(owner, 'cone', 'dome', [0, base + 4.4 + H, 0], [1.1, 1.4, 1.1]);
      return { lightY: base + 2.6 + H };
    }
    const colour = l.light.colour === 'red' ? 'red' : l.light.colour === 'green' ? 'green' : 'white';
    const H = Math.max(4, Math.min(30, focal - base - 0.8));
    part(owner, 'cyl', 'grey', [0, base + 0.4, 0], [1.4, 0.8, 1.4]);
    part(owner, 'frustum:0.70', colour, [0, base + 0.8 + H / 2, 0], [0.8, H, 0.8]);
    part(owner, 'glass', null, [0, base + 1.4 + H, 0], [0.5, 1, 0.5]);
    part(owner, 'cone', 'black', [0, base + 2.2 + H, 0], [0.55, 0.6, 0.55]);
    return { lightY: base + 1.4 + H };
  }

  const owners = [];
  const lit = chartLights(area.chart);
  const byAid = new Map(lit.filter((x) => x.aid).map((x) => [x.aid, x]));
  const mk = (src, kind, light) => {
    const ground = Math.max(groundAt(src.e, src.n), -60);
    // A stable per-mark phase so lights of the same character do not flash in step.
    const owner = { e: src.e, n: src.n, kind, src, floating: kind === 'buoy', matrix: new THREE.Matrix4(), phase: (((src.e * 0.137 + src.n * 0.071) % 7) + 7) % 7 };
    owner.matrix.makeTranslation(-src.e, 0, src.n);
    const { lightY } = kind === 'buoy' ? buoy(owner, src) : kind === 'beacon' ? beacon(owner, src, ground) : lightStructure(owner, src, ground);
    owner.lightY = lightY;
    owner.lit = light ?? null;
    owners.push(owner);
  };
  for (const b of area.chart.buoys ?? []) mk(b, 'buoy', byAid.get(b));
  for (const b of area.chart.beacons ?? []) mk(b, 'beacon', byAid.get(b));
  for (const x of lit) if (x.kind === 'light') mk(x, 'light', x);

  // One instanced mesh per primitive.
  const meshes = [];
  const world = new THREE.Matrix4(), tint = new THREE.Color();
  for (const [key, list] of parts) {
    const mesh = new THREE.InstancedMesh(geometry(key), key === 'glass' ? glassMaterial : material, list.length);
    mesh.name = `aids-${key}`;
    mesh.frustumCulled = false;
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, world.multiplyMatrices(p.owner.matrix, p.local));
      if (key !== 'glass') mesh.setColorAt(i, tint.setHex(p.colour));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    meshes.push({ mesh, list });
  }

  // Glow sprites, one per lit aid.
  const lights = [];
  for (const o of owners) {
    if (!o.lit) continue;
    const mat = new THREE.SpriteMaterial({ map: glowTexture, color: GLOW[o.lit.light.colour] ?? GLOW.white, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, opacity: 0 });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(-o.e, o.lightY, o.n);
    sprite.renderOrder = 10;
    sprite.visible = false;
    group.add(sprite);
    lights.push({ owner: o, light: o.lit.light, sprite, level: 0, sight: 1, shown: null, rangeNm: o.lit.light.rangeUsed, visNm: -1,
      size: o.kind === 'light' ? (o.lit.major ? 4.5 : 2.6) : 2.2 });
  }
  const sprites = lights.map((l) => l.sprite);

  let cursor = 0;
  const cam = new THREE.Vector3();
  const floatMeshes = meshes.filter((m) => m.list.some((p) => p.owner.floating));
  return {
    group, sprites, owners, lights,
    /**
     * @param {number} t simulation time (s)
     * @param {{camera, dayMix:number, visNm:number, restricted:boolean, chop:number, frameDt:number,
     *   lineOfSight(to:number[]):boolean, glowScale(d:number):number}} view
     */
    update(t, view) {
      // Floating marks ride the swell.
      for (const o of owners) {
        if (!o.floating) continue;
        const ph = o.phase;
        e.set(Math.sin(t * 0.7 + ph * 1.3) * 0.05 * view.chop, 0, Math.sin(t * 0.9 + ph) * 0.06 * view.chop);
        q.setFromEuler(e);
        o.matrix.compose(v.set(-o.e, Math.sin(t * 1.1 + ph) * 0.35 * view.chop - 0.3, o.n), q, s.set(1, 1, 1));
      }
      for (const { mesh, list } of floatMeshes) {
        list.forEach((p, i) => { if (p.owner.floating) mesh.setMatrixAt(i, world.multiplyMatrices(p.owner.matrix, p.local)); });
        mesh.instanceMatrix.needsUpdate = true;
      }
      cam.copy(view.camera.position);
      const eye = Math.max(1, cam.y);
      const night = 1 - smooth(0.25, 0.85, view.dayMix);
      const shine = Math.max(night, view.restricted ? 1 - 0.85 * view.dayMix : 0);
      // Line of sight to a few lights per frame.
      for (let k = 0; k < Math.min(lights.length, 6); k++) {
        const l = lights[cursor++ % lights.length];
        const p = l.sprite.position;
        if (l.owner.floating) p.set(-l.owner.e, l.owner.lightY + Math.sin(t * 1.1 + l.owner.phase) * 0.35 * view.chop - 0.3, l.owner.n);
        l.sight = view.lineOfSight([p.x, p.y, p.z]) ? 1 : 0;
      }
      for (const l of lights) {
        const p = l.sprite.position;
        if (l.owner.floating) p.y = l.owner.lightY + Math.sin(t * 1.1 + l.owner.phase) * 0.35 * view.chop - 0.3;
        const dx = p.x - cam.x, dz = p.z - cam.z;
        const d = Math.hypot(dx, dz);
        // Bearing from the observer to the light (scene x is west).
        const bearing = ((Math.atan2(-dx, dz) / RAD) + 360) % 360;
        const sector = sectorFor(l.light, bearing);
        let on = 0;
        let c = null;
        if (sector && shine > 0) {
          c = colourAt(sector.character, t + l.owner.phase);
          if (c) on = 1;
          if (l.visNm !== view.visNm || l.sector !== sector) {
            l.visNm = view.visNm; l.sector = sector;
            l.luminousNm = luminousRange(sector.range ?? l.rangeNm, view.visNm);
          }
        }
        if (c && c !== l.shown) { l.sprite.material.color.setHex(GLOW[c] ?? GLOW.white); l.shown = c; }
        l.level += (on - l.level) * Math.min(1, view.frameDt * 14);
        const reach = Math.min(l.luminousNm ?? 0, geographicRange(l.owner.lightY, eye)) * NM;
        const fade = (1 - smooth(reach * 0.8, reach, d)) * l.sight * shine;
        const o = l.level * fade;
        l.sprite.material.opacity = o;
        l.sprite.visible = o > 0.01;
        if (l.sprite.visible) l.sprite.scale.setScalar(Math.max(l.size, view.glowScale(d) * (l.owner.kind === 'light' && l.owner.src.major ? 1.35 : 1)));
      }
    },
    dispose() {
      group.removeFromParent();
      for (const { mesh } of meshes) mesh.dispose();
      for (const g of geos.values()) g.dispose();
      material.dispose();
      glassMaterial.dispose();
      for (const l of lights) l.sprite.material.dispose();
    }
  };
}
