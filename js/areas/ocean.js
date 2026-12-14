/* ==========================================================================
   Bridge 3D — The open ocean: a passage with no end
   --------------------------------------------------------------------------
   Deep water with no land and no aids, at a notional position, and traffic
   from every quarter: colreg3d's open-sea encounters (head-on, crossing,
   overtaking), spawned round her as she goes. Nothing ends the run but the
   trainee. Its scenario holds no positions of its own, so the session's
   frame can move with her (js/rebase.js): `rebases`. The position is in
   range of the fictional coast station's NAVTEX (js/gmdss/navtex.js).
   ========================================================================== */

import { SCENARIOS, densityCount } from '../colreg/sim-core.js';

/** The ocean's notional position and depth (m). */
export const OCEAN = Object.freeze({ origin: Object.freeze({ lat: 36, lon: -25 }), depth: 4000, heading: 90 });

const OPEN = SCENARIOS.open;

/**
 * Where colreg3d's open-sea encounter is placed from: far from its islet, which it keeps clear of at a
 * fixed point of the frame. The ocean has no islet, and an encounter must not depend on where the frame is.
 */
const AWAY = Object.freeze({ e: -100000, n: 0 });

/**
 * How far off a helmed ship (a trainee's, the instructor's) every ship of an encounter joins, a tow's barge
 * too (m): sim-core's HELMED_JOIN_CLEAR, which it keeps only for where the first is put.
 */
export const JOIN_CLEAR_M = 2500;

/**
 * colreg3d's open-sea encounter, placed as if she were `AWAY` (the ships with her, for the clearances and
 * the staggered meetings), then carried back to her: every ship it adds, and her route.
 */
function placeEncounter(ctx, own, add, index) {
  const de = AWAY.e - own.e, dn = AWAY.n - own.n;
  const ships = ctx.ships.map((s) => ({ e: s.e + de, n: s.n + dn, mode: s.mode, spec: s.spec, meetAt: s.meetAt }));
  const added = [];
  const s = OPEN.spawnEncounter({ ...ctx, ships }, { ...own, e: AWAY.e, n: AWAY.n }, (x) => { added.push(x); return add(x); }, index);
  for (const x of added) {
    x.e -= de; x.n -= dn;
    for (const p of x.route ?? []) { p[0] -= de; p[1] -= dn; }
  }
  return s;
}

/**
 * An encounter (`placeEncounter`). With helmed ships in the traffic (a shared sea's), a dry run first with
 * the same draws, nothing added: the encounter only if every ship of it is JOIN_CLEAR_M off each of them.
 */
function spawnEncounter(ctx, own, add, index = 0) {
  const helmed = ctx.ships.filter((s) => s.mode === 'helmed');
  if (!helmed.length) return placeEncounter(ctx, own, add, index);
  const draws = [], dry = [];
  const record = () => { const v = ctx.rng(); draws.push(v); return v; };
  if (!placeEncounter({ ...ctx, rng: record }, own, (x) => { dry.push(x); return x; }, index)) return null;
  if (!dry.every((x) => helmed.every((h) => Math.hypot(x.e - h.e, x.n - h.n) >= JOIN_CLEAR_M + h.spec.L / 2))) return null;
  let k = 0;
  return placeEncounter({ ...ctx, rng: () => (k < draws.length ? draws[k++] : ctx.rng()) }, own, add, index);
}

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
  // colreg3d's open-sea encounters: each is placed from own ship's position and heading.
  spawnEncounter,
  maintain: OPEN.maintain
});
