/* ==========================================================================
   Bridge 3D — The ships a trainee can take command of
   --------------------------------------------------------------------------
   colreg3d's four, and a loaded Suezmax tanker: deep enough (16.4 m) to be
   constrained by her draught on the fictional strait's bank, where only its
   deep-water routes (24 m) carry her.
   ========================================================================== */

import { OWN_SHIPS as COLREG_SHIPS } from './colreg/sim-core.js';

export const OWN_SHIPS = Object.freeze({
  container: COLREG_SHIPS.container,
  tanker: Object.freeze({ type: 'tanker', L: 274, label: 'Suezmax tanker · 274 m' }),
  ferry: COLREG_SHIPS.ferry,
  coaster: COLREG_SHIPS.coaster,
  tug: COLREG_SHIPS.tug
});
