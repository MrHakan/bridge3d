/* ==========================================================================
   Bridge 3D — what the 3D window leaves out
   --------------------------------------------------------------------------
   An area has thousands of parts of buoys, trees and houses, drawn as a few
   instanced meshes. Three.js can only draw such a mesh whole or not at all,
   so the ones worth drawing are laid at the front of its buffers here and
   its count set to them: not past the fog, and not outside the view.

   Nothing is allocated per frame.
   ========================================================================== */

const RAD = Math.PI / 180;
/** A camera may still turn a little after the frame's marks are chosen (rad). */
const TURN = 3 * RAD;

/**
 * The view as a cone round the picture's corners, ending where the fog hides everything. The fog runs with the depth
 * into the picture, not the distance (three.js's linear fog), so the end of the cone is a plane too.
 */
export function createViewCone(THREE) {
  const eye = new THREE.Vector3(), look = new THREE.Vector3();
  let cosHalf = 0, sinHalf = 1, limit = Infinity;
  return {
    eye,
    /** `origin` is where the things tested have their (0, 0, 0) in the scene. */
    set(camera, depth, origin = null) {
      eye.copy(camera.position);
      if (origin) eye.sub(origin);
      camera.getWorldDirection(look);
      const half = Math.min(Math.PI / 2, Math.atan(Math.tan((camera.fov / 2) * RAD) * Math.hypot(1, camera.aspect ?? 1)) + TURN);
      cosHalf = Math.cos(half);
      sinHalf = Math.sin(half);
      limit = depth;
      return this;
    },
    /** Whether any of a ball of radius r at (x, y, z) may be in the picture; on the safe side. */
    sees(x, y, z, r) {
      const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
      const along = dx * look.x + dy * look.y + dz * look.z;
      if (along > limit + r || along < -r) return false;
      const across = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
      return across * cosHalf - along * sinHalf <= r;
    }
  };
}

/** Marks the first `n` instances of a buffer for the GPU. `range` is the caller's to keep: { start, count }. */
export function uploadFirst(attribute, n, range) {
  range.start = 0;
  range.count = n * attribute.itemSize;
  attribute.updateRanges.length = 0;
  attribute.updateRanges.push(range);
  attribute.needsUpdate = true;
}

/**
 * Instances on the ground in square cells of `size` metres: each layer is one instanced mesh, and of it only the
 * cells in the view are drawn. A layer may be for the cells near the eye only (`when: 'near'`) or for the others
 * (`'far'`), so a town can change its boxes for models.
 */
export function createInstanceCells(THREE, size, { near = 0 } = {}) {
  const cells = new Map(), list = [], layers = [];
  const cone = createViewCone(THREE), p = new THREE.Vector3(), c = new THREE.Color();
  const cellAt = (x, z) => {
    const i = Math.floor(x / size), k = Math.floor(z / size), id = `${i},${k}`;
    let cell = cells.get(id);
    if (!cell) {
      cell = { index: list.length, x: (i + 0.5) * size, z: (k + 0.5) * size, y0: Infinity, y1: -Infinity, y: 0, r: 0, state: 0 };
      cells.set(id, cell);
      list.push(cell);
    }
    return cell;
  };
  /** A layer of the mesh and its instances, sorted by cell: none is drawn before the first `update`. */
  const lay = (m, matrices, colours, runs, when, reach) => {
    const n = matrices.length / 16;
    // Each cell's stretch of the arrays, so a frame that copies it allocates nothing.
    for (const run of runs) {
      run.matrices = matrices.subarray(run.from * 16, (run.from + run.n) * 16);
      run.colours = colours ? colours.subarray(run.from * 3, (run.from + run.n) * 3) : null;
    }
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (colours) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    m.visible = false;
    layers.push({ mesh: m, runs, when, ranges: [{ start: 0, count: 0 }, { start: 0, count: 0 }] });
    for (const cell of list) {
      cell.y = (cell.y0 + cell.y1) / 2;
      cell.r = Math.max(cell.r, Math.hypot(size * Math.SQRT1_2 + reach, (cell.y1 - cell.y0) / 2));
    }
    return m;
  };
  return {
    layers,
    /** The cells' own list (tests). */
    list,
    /**
     * Adds a layer of instances: `items` as [matrix, colour or null], each reaching `reach` metres from its place.
     * `mesh` is a mesh to take over instead of a new one (its instances must be the items).
     */
    add({ geometry, material, items, name, when = 'any', reach = 40, mesh = null }) {
      const n = items.length;
      const m = mesh ?? new THREE.InstancedMesh(geometry, material, n);
      if (name) m.name = name;
      m.frustumCulled = false;
      const sorted = items.map(([matrix, colour], i) => { p.setFromMatrixPosition(matrix); return { matrix, colour, i, y: p.y, cell: cellAt(p.x, p.z) }; })
        .sort((a, b) => a.cell.index - b.cell.index || a.i - b.i);
      const matrices = new Float32Array(n * 16), coloured = sorted.some((x) => x.colour), colours = coloured ? new Float32Array(n * 3) : null;
      const runs = [];
      sorted.forEach((x, i) => {
        x.matrix.toArray(matrices, i * 16);
        if (coloured) (x.colour ?? c.setHex(0xffffff)).toArray(colours, i * 3);
        x.cell.y0 = Math.min(x.cell.y0, x.y - reach);
        x.cell.y1 = Math.max(x.cell.y1, x.y + reach);
        const run = runs.at(-1);
        if (run?.cell === x.cell) run.n++;
        else runs.push({ cell: x.cell, from: i, n: 1, matrices: null, colours: null });
      });
      return lay(m, matrices, colours, runs, when, reach);
    },
    /**
     * A layer whose instances are packed already, cell by cell: `matrices` and `colours` (or null) of them all, and
     * `runs` of { x, z, from, n, y0, y1 }, a place in the cell, its stretch of the arrays and their lowest and highest.
     */
    addPacked({ geometry, material, name, matrices, colours = null, runs, when = 'any', reach = 40 }) {
      const m = new THREE.InstancedMesh(geometry, material, Math.max(1, matrices.length / 16));
      if (name) m.name = name;
      m.frustumCulled = false;
      return lay(m, matrices, colours, runs.map(({ x, z, from, n, y0, y1 }) => {
        const cell = cellAt(x, z);
        cell.y0 = Math.min(cell.y0, y0 - reach);
        cell.y1 = Math.max(cell.y1, y1 + reach);
        return { cell, from, n, matrices: null, colours: null };
      }), when, reach);
    },
    /** `depth`: how far into the picture anything is still seen (m). */
    update(camera, depth, origin = null) {
      cone.set(camera, depth, origin);
      let changed = false;
      for (let i = 0; i < list.length; i++) {
        const cell = list[i];
        let state = 0;
        if (cone.sees(cell.x, cell.y, cell.z, cell.r)) {
          state = Math.hypot(cell.x - cone.eye.x, cell.z - cone.eye.z) - size * Math.SQRT1_2 < near ? 2 : 1;
        }
        if (state !== cell.state) { cell.state = state; changed = true; }
      }
      if (!changed) return;
      for (let l = 0; l < layers.length; l++) {
        const { mesh, runs, when, ranges } = layers[l];
        let n = 0;
        for (let i = 0; i < runs.length; i++) {
          const run = runs[i], state = run.cell.state;
          if (!state || (when === 'near' && state !== 2) || (when === 'far' && state !== 1)) continue;
          mesh.instanceMatrix.array.set(run.matrices, n * 16);
          if (run.colours) mesh.instanceColor.array.set(run.colours, n * 3);
          n += run.n;
        }
        mesh.count = n;
        mesh.visible = n > 0;
        if (!n) continue;
        uploadFirst(mesh.instanceMatrix, n, ranges[0]);
        if (mesh.instanceColor) uploadFirst(mesh.instanceColor, n, ranges[1]);
      }
    },
    dispose() { for (const { mesh } of layers) mesh.dispose(); }
  };
}

/** Every instance of a mesh as items for `add`. */
export function instancesOf(THREE, mesh) {
  const items = [];
  for (let i = 0; i < mesh.count; i++) {
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(i, m);
    let colour = null;
    if (mesh.instanceColor) mesh.getColorAt(i, (colour = new THREE.Color()));
    items.push([m, colour]);
  }
  return items;
}
