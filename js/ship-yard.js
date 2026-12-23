/* Ships built here, plate by plate, instead of loaded: a hull lofted from its own lines, an accommodation block with
   every window in its place, stairs, funnel, masts, winches, cargo. One mesh and one material each, so a ship is one draw
   call, and nothing to download.

   The model's metres: +x to port, +y up from the waterline, +z ahead, amidships at z = 0. The proportions are the traffic
   spec's (js/colreg/sim-core.js) and the masts, the bridge and the wings stand where js/colreg/ship-models.js puts her
   lights, so each lamp is on something.

   Each vertex says what it is of (`aYard`: kind, shade, seed, extra); js/ship-light.js paints it: plates and welds,
   window frames and curtains, corrugated sides. What one ship cannot see is left out: the containers' inner faces. */

import { mulberry32 } from './colreg/sim-core.js';
import { yard, lines, hull, house, funnel, forward, sternAndSides } from './yard/kit.js';
import { container } from './yard/container.js';
import { tanker } from './yard/tanker.js';
import { bulk } from './yard/bulk.js';
import { lng } from './yard/lng.js';
import { coaster } from './yard/coaster.js';
import { cruise } from './yard/cruise.js';
import { ferry } from './yard/ferry.js';
import { tug } from './yard/tug.js';
import { trawler } from './yard/trawler.js';
import { pilot } from './yard/pilot.js';
import { barge } from './yard/barge.js';

/**
 * The ships there are plans for, in the traffic spec's proportions for their length; the lights' places from
 * js/colreg/ship-models.js, at the plan's length. A plan has `L`, `B`, `fb` (the main deck's height), `height`, `seed` and either `fill`, its own
 * parts after a merchant ship's usual ones, or `build(y, s, f, rng)`, all of it its own.
 */
const PLANS = Object.freeze({ container, tanker, bulk, lng, coaster, cruise, ferry, tug, trawler, pilot, barge });
export const YARD_SHIPS = Object.freeze(Object.keys(PLANS));

/** What a plan has another build for, from a length (m) on: { key: from }. */
export const LARGE = Object.freeze(Object.fromEntries(Object.entries(PLANS).filter(([, s]) => s.large).map(([key, s]) => [key, s.largeFrom])));

/** Builds one (`large`: as her sisters from LARGE metres on are): { key, lengthM, widthM, heightM, top, geometry, triangles }, in the shape of a library model (js/models3d.js). */
export function buildYardShip(THREE, key, large = false) {
  const plan = PLANS[key];
  if (!plan) throw new RangeError(`No plans for ${key}`);
  const y = yard(THREE), f = lines(plan), s = large ? { ...plan, ...plan.large(plan, f) } : plan, rng = mulberry32(s.seed);
  if (s.build) s.build(y, s, f, rng);
  else {
    hull(y, s, f);
    house(y, s, f, rng);
    funnel(y, s, f);
    forward(y, s, f);
    sternAndSides(y, s, f);
    for (const part of s.fill) part(y, s, f, rng);
  }
  return { key, group: 'ships', lengthM: s.L, widthM: s.B, heightM: s.height, top: s.fb, geometry: y.geometry(), triangles: y.triangles };
}
