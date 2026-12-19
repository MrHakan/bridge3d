/* The sextant on the chart table in the celestial navigation drill (js/celestial-drill.js): a textured model
   (models/bridge/sextant.glb, made with Meshy AI) loaded when the drill starts, not with the model library,
   lying on its side by the chart table's lamp, unlit and tinted with the wheelhouse like the other furniture. */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FILE = new URL('../models/bridge/sextant.glb', import.meta.url).href;
/** Its frame's height, arc to index mirror (m). */
const SIZE = 0.3;
/** The chart table's top above the wheelhouse deck (m), and where on it: to port of the middle, aft. */
const TOP = 0.93;
const ON_TABLE = Object.freeze([-0.22, -0.12]);

export function createSextantProp(THREE) {
  let mesh = null, loading = null, table = null, gone = false;
  const load = () => (loading ??= new GLTFLoader().loadAsync(FILE).then((gltf) => {
    let src = null;
    gltf.scene.traverse((o) => { if (!src && o.isMesh) src = o; });
    if (!src || gone) return null;
    src.updateWorldMatrix(true, false);
    const geometry = src.geometry.clone().applyMatrix4(src.matrixWorld);
    geometry.computeBoundingBox();
    const b = geometry.boundingBox, k = SIZE / (b.max.y - b.min.y);
    // Centred, scaled to her size, laid flat on its side (the frame's back down).
    geometry.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -b.min.z);
    geometry.scale(k, k, k);
    geometry.rotateX(-Math.PI / 2);
    const map = src.material.map ?? null;
    src.geometry.dispose();
    src.material.dispose();
    mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false }));
    mesh.name = 'prop-sextant';
    mesh.rotation.y = 0.5;
    return mesh;
  }).catch(() => null));

  return {
    get placed() { return !!mesh?.parent; },
    /** Lays it on the chart table of `cabin` (js/wheelhouse3d.js), or (null) takes it away. */
    async place(cabin) {
      const at = cabin?.group.getObjectByName('prop-chart_table') ?? null;
      if (!at) { mesh?.removeFromParent(); table = null; return false; }
      const m = await load();
      if (!m || gone) return false;
      table = at;
      m.position.set(at.position.x + ON_TABLE[0], at.position.y + TOP, at.position.z + ON_TABLE[1]);
      at.parent.add(m);
      return true;
    },
    /** The wheelhouse's light on it, as on the table under it. */
    tint() { if (mesh?.parent && table) mesh.material.color.copy(table.material.color); },
    dispose() {
      gone = true;
      if (!mesh) return;
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
  };
}
