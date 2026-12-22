/* ==========================================================================
   Bridge 3D — towns and woods in the 3D window
   --------------------------------------------------------------------------
   Draws what js/land-cover.js lays on an area's land: walls, roofs and tree
   crowns, one instanced mesh of each near the ship and one farther off, where
   fewer and larger ones stand for them; only the squares in the view
   (js/cull3d.js). The windows are in the walls' shader, lit by night, so they
   cost no points and no texture. Also the raster the ground's own colour
   follows (js/terrain3d.js).
   ========================================================================== */

import { createInstanceCells } from './cull3d.js';
import { layCover, COVER_CELL, HOMES, WORKS, WOODS } from './land-cover.js';

/** A box on the ground, 1 m each way, its foot at y = 0: the two walls towards +x and +z, which `facade` turns to the eye, and its top. */
function boxGeometry(THREE) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.translate(0, 0.5, 0);
  // Its faces are +x, −x, +y, −y, +z and −z, six corners each. The far walls and the floor are never seen.
  const index = [...geo.index.array];
  geo.setIndex([...index.slice(0, 6), ...index.slice(12, 18), ...index.slice(24, 30)]);
  geo.clearGroups();
  return geo;
}

/** A gable roof 1 m each way, its ridge along x. */
function roofGeometry(THREE) {
  const geo = new THREE.BufferGeometry();
  const p = [
    [-0.5, 0, -0.5], [-0.5, 1, 0], [0.5, 1, 0], [-0.5, 0, -0.5], [0.5, 1, 0], [0.5, 0, -0.5],
    [0.5, 0, 0.5], [0.5, 1, 0], [-0.5, 1, 0], [0.5, 0, 0.5], [-0.5, 1, 0], [-0.5, 0, 0.5],
    [-0.5, 0, 0.5], [-0.5, 1, 0], [-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 1, 0], [0.5, 0, 0.5]
  ];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3));
  geo.computeVertexNormals();
  return geo;
}

/** A tree's crown, or a clump of them, 1 m in radius on the ground: its rings of so many corners, and a top. */
function crownGeometry(THREE, corners, rings) {
  const p = [], normal = [], index = [];
  rings.forEach(([r, y], k) => {
    for (let i = 0; i < corners; i++) {
      // Not quite round, or a wood is a tray of eggs.
      const a = ((i + k * 0.5) / corners) * 2 * Math.PI, w = r * (1 + 0.16 * Math.sin(i * 2.4 + k * 1.7));
      p.push(Math.cos(a) * w, y, Math.sin(a) * w);
      normal.push(Math.cos(a) * r, 0.25 + y * 0.9, Math.sin(a) * r);
    }
  });
  p.push(0.08, 1, 0.05);
  normal.push(0, 1, 0);
  const top = p.length / 3 - 1, last = (rings.length - 1) * corners;
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < corners; i++) {
      const a = k * corners + i, b = k * corners + (i + 1) % corners;
      index.push(a, a + corners, b, b, a + corners, b + corners);
    }
  }
  for (let i = 0; i < corners; i++) index.push(last + i, top, last + (i + 1) % corners);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.normalizeNormals();
  geo.setIndex(index);
  return geo;
}

/** Leaves on the crowns: clumps of them, light and shade, and darker underneath. */
function foliage(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vLeaf;\nvarying float vLeafUp;\nvoid main() {')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
\tvLeaf = position * length(instanceMatrix[0].xyz) + instanceMatrix[3].xyz * 0.37;
\tvLeafUp = position.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying vec3 vLeaf;\nvarying float vLeafUp;\nvoid main() {')
      .replace('#include <color_fragment>', `#include <color_fragment>
\tvec3 leafAt = vLeaf * 1.25 + sin(vLeaf.yzx * 0.71) * 1.3;
\tfloat leafFine = 1.0 - smoothstep(0.6, 2.4, length(fwidth(leafAt)));
\tfloat leaf = sin(leafAt.x) * sin(leafAt.y + 1.1) + sin(leafAt.z) * sin(leafAt.x * 0.63 + 2.0);
\tdiffuseColor.rgb *= (0.50 + 0.55 * smoothstep(0.0, 0.75, vLeafUp)) * (1.0 + 0.34 * leaf * leafFine);`);
  };
  material.customProgramCacheKey = () => 'bridge3d-foliage-v1';
  return material;
}

/** Windows on the walls, 3.4 m apart and a storey high; by night (`uNight`) one in four is lit. A block's two walls stand on the eye's sides of it. */
function facade(material, uNight) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uNight;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vWall;\nvarying vec3 vWallN;\nvarying float vWallSeed;\nvoid main() {')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
\tmat4 wallM = modelMatrix * instanceMatrix;
\tvec3 wallEye = cameraPosition - wallM[3].xyz;
\tvec2 wallTo = vec2(dot(wallEye, wallM[0].xyz) < 0.0 ? -1.0 : 1.0, dot(wallEye, wallM[2].xyz) < 0.0 ? -1.0 : 1.0);
\t// A quarter turn or two of the unit box about its height, so that its sides stay its sides.
\tmat2 wallTurn = 0.5 * mat2(wallTo.x + wallTo.y, wallTo.y - wallTo.x, wallTo.x - wallTo.y, wallTo.x + wallTo.y);
\tobjectNormal.xz = wallTurn * objectNormal.xz;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
\ttransformed.xz = wallTurn * transformed.xz;
\tvWall = transformed * vec3(length(instanceMatrix[0].xyz), instanceMatrix[1].y, length(instanceMatrix[2].xyz));
\tvWall.y = instanceMatrix[1].y - vWall.y;
\tvWallN = objectNormal;
\tvWallSeed = fract(instanceMatrix[3].x * 0.1371 + instanceMatrix[3].z * 0.0713) * 61.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform float uNight;
varying vec3 vWall;
varying vec3 vWallN;
varying float vWallSeed;
float wallHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
\tfloat wallSide = 1.0 - step(0.5, abs(vWallN.y));
\tvec2 wallAt = vec2(abs(vWallN.x) > 0.5 ? vWall.z : vWall.x, vWall.y - 0.9) / vec2(3.4, 3.1);
\tvec2 wallStep = fwidth(wallAt);
\tvec2 wallIn = abs(fract(wallAt) - 0.5);
\t// Farther off than a window is a pixel wide, their mean.
\tfloat wallFine = 1.0 - smoothstep(0.3, 0.8, max(wallStep.x, wallStep.y));
\tfloat pane = (1.0 - smoothstep(0.24, 0.24 + wallStep.x, wallIn.x)) * (1.0 - smoothstep(0.23, 0.23 + wallStep.y, wallIn.y));
\tpane = mix(0.23, pane, wallFine) * wallSide * step(0.0, wallAt.y);
\tdiffuseColor.rgb *= 1.0 - 0.62 * pane;
\t// A roof is greyer than the walls under it.
\tdiffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.34))) * 0.85, diffuseColor.rgb, wallSide);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
\tif (uNight > 0.01) {
\t\tfloat wallOn = wallHash(floor(wallAt) + floor(vWallSeed));
\t\twallOn = mix(0.22, step(0.72, wallOn) * (0.45 + 0.75 * fract(wallOn * 17.0)), wallFine);
\t\ttotalEmissiveRadiance += mix(vec3(1.0, 0.62, 0.28), vec3(0.95, 0.86, 0.7), fract(vWallSeed)) * pane * wallOn * uNight * 0.42;
\t}`);
  };
  material.customProgramCacheKey = () => 'bridge3d-facade-v2';
  return material;
}

/** The raster for the ground's colour: R built up, G wooded, in world space (x = −e, z = n), as { texture, box }. */
export function coverTexture(THREE, cover) {
  const { cols, rows, cells, step, e0, n0 } = cover;
  const data = new Uint8Array(cols * rows * 2);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const kind = cells[j * cols + i], at = (j * cols + (cols - 1 - i)) * 2;
      data[at] = kind === HOMES || kind === WORKS ? 255 : 0;
      data[at + 1] = kind === WOODS ? 255 : 0;
    }
  }
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RGFormat, THREE.UnsignedByteType);
  texture.unpackAlignment = 1;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { texture, box: [-(e0 + cols * step), n0, 1 / (cols * step), 1 / (rows * step)] };
}

/**
 * The towns and woods of an area with a land cover (`area.cover`), or null. `near` is how far the whole of them
 * stands (m).
 * @param {(e:number, n:number) => number} groundAt the 3D ground's height
 * @param {{ haze?: (m:*) => * }} opts `haze` gives a material the land's haze (js/terrain3d.js)
 */
export function buildCover(THREE, area, groundAt, { lite = false, town = null, haze = (m) => m, near = lite ? 1500 : 2800 } = {}) {
  if (!area.cover) return null;
  // Where the world's own houses stand (`town`, colreg3d's), which js/models3d.js draws as models near her.
  const own = town?.children.find((c) => c.isInstancedMesh), houses = [];
  for (let i = 0; i < (own?.count ?? 0); i++) houses.push(-own.instanceMatrix.array[i * 16 + 12], own.instanceMatrix.array[i * 16 + 14]);
  const laid = layCover(area, area.cover, groundAt, { lite, houses });
  const group = new THREE.Group();
  group.name = 'land-cover';
  const uNight = { value: 0 };
  const walls = boxGeometry(THREE), roofs = roofGeometry(THREE);
  const shapes = {
    near: { walls, roofs, crowns: lite ? crownGeometry(THREE, 5, [[0.95, 0], [0.8, 0.62]]) : crownGeometry(THREE, 7, [[0.92, 0], [0.85, 0.62]]) },
    // Farther off a crown is a few pixels.
    far: { walls, roofs, crowns: crownGeometry(THREE, 5, [[1, 0]]) }
  };
  const paints = {
    walls: haze(facade(new THREE.MeshLambertMaterial(), uNight)),
    roofs: haze(new THREE.MeshLambertMaterial()),
    crowns: haze(foliage(new THREE.MeshLambertMaterial()))
  };
  const cells = createInstanceCells(THREE, COVER_CELL, { near });
  let count = 0;
  for (const when of ['near', 'far']) {
    for (const [part, packed] of Object.entries(laid[when])) {
      if (!packed.runs.length) continue;
      group.add(cells.addPacked({ ...packed, geometry: shapes[when][part], material: paints[part], name: `cover-${part}-${when}`, when, reach: 90 }));
      if (when === 'near') count += packed.matrices.length / 16;
    }
  }
  return {
    group, count,
    /** `depth` as in js/cull3d.js, `origin` the world's place, `dayMix` 0 by night to 1 by day. */
    update(camera, depth, origin, dayMix) {
      const night = 1 - Math.min(1, Math.max(0, (dayMix - 0.15) / 0.5));
      uNight.value = night;
      cells.update(camera, lite ? Math.min(depth, 10000) : depth, origin);
    },
    dispose() {
      cells.dispose();
      for (const x of [walls, roofs, shapes.near.crowns, shapes.far.crowns, ...Object.values(paints)]) x.dispose();
      group.removeFromParent();
    }
  };
}
