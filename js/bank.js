/* Bank effect, noted (js/colreg/sim-core.js works it: `stepOwnShip` draws the stern towards the nearer
   bank and sheers the bow away, with the square of the speed through the water, fading out two beams
   off her side; `own.bank` is +1 with a bank right alongside to starboard, −1 to port).

   This module tells the trainee when it is working on her: a note in the record each time the sheer
   it puts on her passes `noteDegS` for `holdS` (again only once it has eased under `clearDegS` for
   `clearS`), and the worst of the run for the debrief. No DOM. */

import { BANK_SHEER, KN } from './colreg/sim-core.js';

export const BANK_GUIDE = Object.freeze({
  /** A sheer this strong (deg/s of yaw the bank puts on her) held this long is noted. */
  noteDegS: 0.025,
  holdS: 4,
  /** …and the next only once it has stayed under this for this long. */
  clearDegS: 0.012,
  clearS: 30
});

/** The yaw (deg/s, + to starboard) the bank effect puts on her now: as sim-core works it. */
export function bankSheer(own) {
  const v2 = (Math.max(0, own.speed) / (10 * KN)) ** 2;
  return -(own.bank ?? 0) * BANK_SHEER * v2;
}

/**
 * @param {{ record?: { event(t: number, kind: string, text: string, extra?: object): void } }} [o]
 */
export function createBankWatch({ record = null, guide = BANK_GUIDE } = {}) {
  const st = { held: 0, calm: Infinity, on: false, episodes: 0, worst: null };
  return {
    state: st,
    /** After her step: `time` is the run time (s), `quiet` true where nothing is noted (familiarisation). */
    step(dt, own, time, { quiet = false } = {}) {
      const sheer = bankSheer(own), mag = Math.abs(sheer);
      if (mag > (st.worst?.sheer ?? 0)) {
        st.worst = { sheer: mag, t: time, side: own.bank > 0 ? 'starboard' : 'port', kn: own.speed / KN };
      }
      if (mag >= guide.noteDegS) { st.held += dt; st.calm = 0; } else { st.held = 0; if (mag < guide.clearDegS) st.calm += dt; else st.calm = 0; }
      if (!st.on && st.held >= guide.holdS) {
        st.on = true;
        st.episodes++;
        if (!quiet) {
          const side = own.bank > 0 ? 'starboard' : 'port', away = own.bank > 0 ? 'port' : 'starboard';
          record?.event(time, 'note', `Bank effect off the ${side} bank at ${(own.speed / KN).toFixed(1)} kn: the stern drawn towards it, the bow sheered to ${away} (${mag.toFixed(2)}°/s). It goes with the square of the speed through the water.`, { id: 'bank' });
        }
      }
      if (st.on && st.calm >= guide.clearS) st.on = false;
      return sheer;
    }
  };
}

/** The debrief's row once it has sheered her noticeably: how often and the worst of it (no pass or fail). */
export function bankRows(watch) {
  const st = watch?.state;
  if (!st?.episodes) return [];
  const w = st.worst;
  return [{
    id: 'bank', label: 'Bank effect felt (keep to the middle and ease the speed in narrows)',
    pass: null,
    value: `${st.episodes} time${st.episodes > 1 ? 's' : ''}; strongest ${w.sheer.toFixed(2)}°/s off the ${w.side} bank at ${w.kn.toFixed(1)} kn`,
    at: w.t
  }];
}
