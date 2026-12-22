/* ==========================================================================
   Bridge 3D — what of her own structure is in the way of a light
   --------------------------------------------------------------------------
   The eye is fixed in the ship, so her structure's triangles are sorted once
   by the bearing they lie on from it, in slices of 5°. A sight line is then
   tried against its own slice only, not against the whole ship (28,000
   triangles for a container ship: 2 ms a line with three.js's raycaster).
   ========================================================================== */

const SLICES = 72;
const TURN = Math.PI * 2;
const sliceOf = (a) => Math.floor((a / TURN) * SLICES);

/**
 * @param {object} THREE
 * @param {object} structure what may be in the way: its opaque, visible meshes
 * @param {object} frame the object the eye and the directions are given in; its scale is 1
 * @param {{x:number, y:number, z:number}} eye
 * @param {(mesh:object)=>boolean} opaque
 */
export function buildOcclusionFan(THREE, structure, frame, eye, opaque) {
  const toEye = new THREE.Matrix4().makeTranslation(-eye.x, -eye.y, -eye.z), m = new THREE.Matrix4(), inst = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  frame.updateWorldMatrix(true, false);
  structure.updateMatrixWorld(true);
  toEye.multiply(inst.copy(frame.matrixWorld).invert());
  const meshes = [];
  let total = 0;
  structure.traverse((o) => {
    const p = o.geometry?.attributes?.position;
    if (!p || !opaque(o)) return;
    const copies = o.isInstancedMesh ? o.count : 1, corners = o.geometry.index?.count ?? p.count;
    meshes.push({ o, p, index: o.geometry.index, copies, corners });
    total += Math.floor(corners / 3) * copies;
  });
  // Each triangle as its first corner and two edges from the eye, and which of its sides stop a line.
  const tri = new Float32Array(total * 9), side = new Int8Array(total), from = new Int16Array(total), to = new Int16Array(total);
  const start = new Uint32Array(SLICES + 1);
  let n = 0;
  for (const { o, p, index, copies, corners } of meshes) {
    const material = Array.isArray(o.material) ? o.material[0] : o.material;
    for (let k = 0; k < copies; k++) {
      m.multiplyMatrices(toEye, o.matrixWorld);
      if (o.isInstancedMesh) { o.getMatrixAt(k, inst); m.multiply(inst); }
      const face = material.side === THREE.DoubleSide ? 0 : (material.side === THREE.BackSide ? -1 : 1) * Math.sign(m.determinant());
      for (let i = 0; i + 2 < corners; i += 3) {
        a.fromBufferAttribute(p, index ? index.getX(i) : i).applyMatrix4(m);
        b.fromBufferAttribute(p, index ? index.getX(i + 1) : i + 1).applyMatrix4(m);
        c.fromBufferAttribute(p, index ? index.getX(i + 2) : i + 2).applyMatrix4(m);
        // The bearings it spans, from the first corner's: over half a turn, it lies over or under the eye.
        const at = Math.atan2(a.x, a.z), turn = (v) => { const d = Math.atan2(v.x, v.z) - at; return d > Math.PI ? d - TURN : d < -Math.PI ? d + TURN : d; };
        const db = turn(b), dc = turn(c), lo = Math.min(0, db, dc), hi = Math.max(0, db, dc);
        if (hi - lo > Math.PI) { from[n] = 0; to[n] = SLICES - 1; } else { from[n] = sliceOf(at + lo - 1e-4); to[n] = sliceOf(at + hi + 1e-4); }
        for (let s = from[n]; s <= to[n]; s++) start[((s + SLICES) % SLICES) + 1]++;
        const f = n * 9;
        tri[f] = a.x; tri[f + 1] = a.y; tri[f + 2] = a.z;
        tri[f + 3] = b.x - a.x; tri[f + 4] = b.y - a.y; tri[f + 5] = b.z - a.z;
        tri[f + 6] = c.x - a.x; tri[f + 7] = c.y - a.y; tri[f + 8] = c.z - a.z;
        side[n++] = face;
      }
    }
  }
  for (let s = 0; s < SLICES; s++) start[s + 1] += start[s];
  const list = new Uint32Array(start[SLICES]), fill = start.slice(0, SLICES);
  for (let i = 0; i < n; i++) for (let s = from[i]; s <= to[i]; s++) list[fill[(s + SLICES) % SLICES]++] = i;
  return {
    triangles: n,
    /** How far off (m) the nearest part of her lies along a unit direction, between `near` and `far`; Infinity for none. */
    distance(x, y, z, near, far) {
      const s = (sliceOf(Math.atan2(x, z)) + SLICES) % SLICES;
      let best = Infinity;
      for (let k = start[s]; k < start[s + 1]; k++) {
        const f = list[k] * 9;
        const e1x = tri[f + 3], e1y = tri[f + 4], e1z = tri[f + 5], e2x = tri[f + 6], e2y = tri[f + 7], e2z = tri[f + 8];
        const px = y * e2z - z * e2y, py = z * e2x - x * e2z, pz = x * e2y - y * e2x;
        const det = e1x * px + e1y * py + e1z * pz, face = side[list[k]];
        if (det === 0 || det * face < 0) continue;
        const sx = -tri[f], sy = -tri[f + 1], sz = -tri[f + 2];
        const u = (sx * px + sy * py + sz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (x * qx + y * qy + z * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (t >= near && t <= far && t < best) best = t;
      }
      return best;
    }
  };
}
