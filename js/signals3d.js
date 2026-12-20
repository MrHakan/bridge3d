/**
 * The traffic's manoeuvring lights in the 3D view (COLREG Rule 34(b)): an all-round white light that
 * flashes with the whistle's signal, placed as Annex I section 12 has it, at least 2 m above the forward
 * masthead light, in the same fore-and-aft plane. A small pool of sprites, lent to the ships whose light is
 * flashing (js/signals.js keeps the flashes); nothing is allocated per frame.
 */

import { MANOEUVRING_LIGHT } from './signals.js';

const POOL = 6;

export function createSignalLights3d(THREE, { glowTexture, nearGlow, glowScale }) {
  const pool = [];
  for (let i = 0; i < POOL; i++) {
    const mat = nearGlow(new THREE.SpriteMaterial({
      map: glowTexture, color: 0xfff6e8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0
    }));
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 11;
    sprite.visible = false;
    pool.push({ sprite, id: null });
  }
  const ids = [];
  const range = MANOEUVRING_LIGHT.rangeNm * 1852;

  /**
   * @param {object} session the run (its `signals` log and clock)
   * @param {Map} visuals the ships' visuals by id
   * @param {object} camera
   * @param {number} lit 0 by day … 1 at night (as the ships' lights)
   * @param {number} fogFar
   */
  function update(session, visuals, camera, lit, fogFar) {
    const log = session.signals;
    api.lit = 0;
    const n = log ? log.flashing(session.time, ids) : 0;
    let used = 0;
    for (let k = 0; k < n && used < POOL; k++) {
      const v = visuals.get(ids[k]);
      const m = v?.built?.mounts?.mastheadFwd;
      if (!v || !m || v.proxy) continue;
      const p = pool[used++];
      if (p.id !== ids[k] || p.sprite.parent !== v.holder) {
        v.holder.add(p.sprite);
        // Annex I 12: not less than 2 m vertically above the forward masthead light.
        p.sprite.position.set(m[0], m[1] + MANOEUVRING_LIGHT.aboveMastheadM, m[2]);
        p.id = ids[k];
      }
      const on = log.lightOn(ids[k], session.time);
      const d = camera.position.distanceTo(v.holder.position);
      // A daylight signal light is seen close to: some of it by day.
      const o = on ? Math.max(lit, 0.3) * (1 - Math.min(1, Math.max(0, (d - range) / (range * 0.5)))) * (d < fogFar * 1.25 ? 1 : 0) : 0;
      p.sprite.material.opacity = o;
      p.sprite.visible = o > 0.01;
      if (p.sprite.visible) { p.sprite.scale.setScalar(Math.max(1.9, glowScale(d))); api.lit++; }
    }
    for (let i = used; i < POOL; i++) {
      const p = pool[i];
      if (p.id !== null) { p.sprite.removeFromParent(); p.sprite.visible = false; p.id = null; }
    }
  }

  /** `lit`: how many manoeuvring lights show this frame. */
  const api = { update, sprites: pool.map((p) => p.sprite), lit: 0 };
  return api;
}
