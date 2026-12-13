/* ==========================================================================
   Bridge 3D — The open ocean: a passage with no end
   --------------------------------------------------------------------------
   Deep water with no land and no aids, at a notional position, and traffic
   from every quarter: colreg3d's open-sea encounters (head-on, crossing,
   overtaking), spawned round her as she goes. Nothing ends the run but the
   trainee. Its scenario holds no positions of its own, so the session's
   frame can move with her (js/rebase.js): `rebases`.
   ========================================================================== */

import { SCENARIOS, densityCount } from '../colreg/sim-core.js';

/** The ocean's notional position and depth (m). */
export const OCEAN = Object.freeze({ origin: Object.freeze({ lat: 36, lon: -20 }), depth: 4000, heading: 90 });

const OPEN = SCENARIOS.open;

export const OCEAN_SCENARIO = Object.freeze({
  id: 'ocean',
  label: 'Open ocean passage',
  brief: 'Deep water with no land in reach: an open-ended passage with traffic from every quarter, head-on, crossing and overtaking.',
  objective: `Steer ${String(OCEAN.heading).padStart(3, '0')}° and keep clear as the rules require, for as long as you like: there is no waypoint to reach.`,
  narrow: false,
  narrowAt: () => false,
  /** The frame moves with her (js/rebase.js): nothing here is fixed to it. */
  rebases: true,
  start: () => ({ e: 0, n: 0, heading: OCEAN.heading, telegraph: 3 }),
  isLand: () => false,
  heightAt: () => -OCEAN.depth,
  terrain: null,
  obstacles: [],
  progress: () => 0,
  done: () => false,
  warnings: () => [],
  aids: () => [],
  houses: () => [],
  populate(ctx, own, add) {
    const want = densityCount(ctx.density, [5, 8, 12]);
    for (let i = 0, tries = 0; i < want && tries < want * 6; tries++) if (this.spawnEncounter(ctx, own, add, i)) i++;
  },
  // colreg3d's open-sea encounters: each is placed from own ship's position and heading, in her frame.
  spawnEncounter: OPEN.spawnEncounter,
  maintain: OPEN.maintain
});
