/* ==========================================================================
   Man overboard in the 3D view: the person in the water (head and lifejacket,
   with its light), the lifebuoy with its self-igniting light, and the rescue
   boat from its davit to the person and back. Plain shapes that read at a
   distance; js/mob.js holds the state.
   Scene frame (js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { MOB_GUIDE } from './mob.js';

const RAD = Math.PI / 180;

/**
 * @param {typeof import('three')} THREE
 * @param {import('three').Object3D} parent
 */
export function createMobVisual(THREE, parent) {
  const group = new THREE.Group();
  group.name = 'mob';
  group.visible = false;
  parent.add(group);
  const disposables = [];
  const mat = (o) => { const m = new THREE.MeshStandardMaterial(o); disposables.push(m); return m; };
  const geo = (g) => { disposables.push(g); return g; };
  const orange = mat({ color: 0xff5a14, roughness: 0.6, emissive: 0x401000 });
  const white = mat({ color: 0xf2f2f2, roughness: 0.7 });
  const skin = mat({ color: 0xc89070, roughness: 0.8 });
  const grey = mat({ color: 0x30343a, roughness: 0.8 });
  const lamp = mat({ color: 0xffffff, emissive: 0xfff4cc, emissiveIntensity: 2 });

  // The person: a head above a lifejacket collar, low in the water.
  const person = new THREE.Group();
  const head = new THREE.Mesh(geo(new THREE.SphereGeometry(0.12, 14, 10)), skin);
  head.position.y = 0.2;
  const jacket = new THREE.Mesh(geo(new THREE.TorusGeometry(0.2, 0.09, 8, 18)), orange);
  jacket.rotation.x = Math.PI / 2;
  jacket.position.y = 0.04;
  const personLight = new THREE.Mesh(geo(new THREE.SphereGeometry(0.035, 8, 6)), lamp);
  personLight.position.set(0.16, 0.14, 0);
  person.add(head, jacket, personLight);

  // The lifebuoy: orange and white quarters, with its light on a short pole.
  const buoy = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const q = new THREE.Mesh(geo(new THREE.TorusGeometry(0.33, 0.07, 8, 10, Math.PI / 2)), i % 2 ? white : orange);
    q.rotation.set(Math.PI / 2, 0, (i * Math.PI) / 2);
    buoy.add(q);
  }
  const pole = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6)), grey);
  pole.position.set(0.55, 0.2, 0);
  const buoyLight = new THREE.Mesh(geo(new THREE.SphereGeometry(0.06, 8, 6)), lamp);
  buoyLight.position.set(0.55, 0.48, 0);
  buoy.add(pole, buoyLight);

  // The rescue boat: about 6 m, an orange hull with a grey tube and a small console.
  const boat = new THREE.Group();
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-1.1, -3); hullShape.lineTo(1.1, -3); hullShape.lineTo(1.1, 1.4);
  hullShape.quadraticCurveTo(0.9, 2.7, 0, 3.1); hullShape.quadraticCurveTo(-0.9, 2.7, -1.1, 1.4); hullShape.closePath();
  const hullGeo = geo(new THREE.ExtrudeGeometry(hullShape, { depth: 0.8, bevelEnabled: false }));
  hullGeo.rotateX(Math.PI / 2);   // the bow (+y in the shape) to +z, the depth downwards
  const hull = new THREE.Mesh(hullGeo, orange);
  hull.position.y = 0.5;
  const consoleBox = new THREE.Mesh(geo(new THREE.BoxGeometry(0.9, 0.9, 0.7)), white);
  consoleBox.position.set(0, 0.9, -0.4);
  const crew = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.22, 0.6, 4, 8)), orange);
  crew.position.set(0, 1.0, -1.4);
  const rescued = new THREE.Mesh(geo(new THREE.CapsuleGeometry(0.22, 0.6, 4, 8)), orange);
  rescued.position.set(0.4, 0.75, 1.2);
  rescued.rotation.x = Math.PI / 2.4;
  boat.add(hull, consoleBox, crew, rescued);

  group.add(person, buoy, boat);

  const toScene = (o, e, n, y) => o.position.set(-e, y, n);
  const bob = (t, k, chop) => Math.sin(t * 1.3 + k) * 0.12 * (0.5 + chop);

  return {
    group,
    /**
     * @param {object|null} mob session.mob
     * @param {number} t continuous simulation time (s)
     * @param {{chop:number, deckY:number}} o chop: the sea state's; deckY: own ship's deck height (m)
     */
    update(mob, t, { chop = 0.35, deckY = 12, night = false } = {}) {
      const on = !!mob && mob.state !== 'idle';
      group.visible = on;
      if (!on) return;
      const p = mob.person;
      person.visible = !p.inBoat && !p.aboard;
      toScene(person, p.e, p.n, bob(t, 0, chop) - 0.05);
      person.rotation.y = -p.heading * RAD;
      toScene(buoy, mob.lifebuoy.e, mob.lifebuoy.n, bob(t, 1.7, chop));
      // Lights show at night: the lifejacket's and the lifebuoy's (both flash with the drill time).
      personLight.visible = night && Math.floor(t * 1.2) % 2 === 0;
      buoyLight.visible = night && Math.floor(t) % 2 === 0;
      const b = mob.boat;
      boat.visible = b.state !== 'stowed' && b.state !== 'aboard';
      if (!boat.visible) return;
      // On the falls: lowered over a minute, and hoisted back up.
      let y = bob(t, 3.1, chop) * 0.6;
      // Lowered to just clear of the water, and let go from there; holding on the falls (the ship too
      // fast to let go), it stays there.
      if (b.state === 'lowering') y = Math.max(0.12, Math.min(1, (b.launchAt - t) / MOB_GUIDE.lowerS)) * deckY;
      if (b.state === 'hoisting') y = Math.max(0, Math.min(1, 1 - (b.at - t) / MOB_GUIDE.hoistS)) * deckY;
      toScene(boat, b.e, b.n, y);
      boat.rotation.y = -b.heading * RAD;
      rescued.visible = p.inBoat || b.state === 'hoisting';
    },
    dispose() {
      parent.remove(group);
      for (const d of disposables) d.dispose();
    }
  };
}
