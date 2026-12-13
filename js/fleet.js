/* ==========================================================================
   Bridge 3D — The ships a trainee can take command of
   --------------------------------------------------------------------------
   colreg3d's four, a loaded Suezmax tanker (deep enough, at 16.4 m, to be
   constrained by her draught on the fictional strait's bank, where only its
   deep-water routes of 24 m carry her), and the rest of the traffic's
   self-propelled types: a bulk carrier, a Moss LNG carrier, a cruise ship, a
   stern trawler, a pilot boat and a motor yacht. Their sizes are the
   exercise's; their form and handling follow from the type
   (js/colreg/sim-core.js SHIP_TYPES and handlingOf).
   ========================================================================== */

import { OWN_SHIPS as COLREG_SHIPS } from './colreg/sim-core.js';

const ship = (type, L, label, group) => Object.freeze({ type, L, label, group });
const colreg = (id, group) => Object.freeze({ ...COLREG_SHIPS[id], group });

export const OWN_SHIPS = Object.freeze({
  container: colreg('container', 'cargo'),
  tanker: ship('tanker', 274, 'Suezmax tanker · 274 m', 'cargo'),
  bulk: ship('bulk', 229, 'Kamsarmax bulk carrier · 229 m', 'cargo'),
  lng: ship('lng', 290, 'Moss LNG carrier · 290 m', 'cargo'),
  coaster: colreg('coaster', 'cargo'),
  cruise: ship('cruise', 294, 'Cruise ship · 294 m', 'passenger'),
  ferry: colreg('ferry', 'passenger'),
  tug: colreg('tug', 'small'),
  trawler: ship('trawler', 38, 'Stern trawler · 38 m', 'small'),
  pilot: ship('pilot', 17, 'Pilot boat · 17 m', 'small'),
  motorboat: ship('motorboat', 12, 'Motor yacht · 12 m', 'small')
});

/** The groups the set-up's ship list shows them in, in order. */
export const OWN_SHIP_GROUPS = Object.freeze([
  ['cargo', 'Cargo ships'], ['passenger', 'Passenger ships'], ['small', 'Tugs and small craft']
]);

/**
 * Ships whose draught hardly changes with what they carry: a tug, a cruise ship and the small craft
 * keep at least 90 % of their design draught in any loading condition.
 */
export const WORKING_DRAUGHT = new Set(['tug', 'cruise', 'trawler', 'pilot', 'motorboat']);
