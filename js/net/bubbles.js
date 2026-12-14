// Traffic bubbles on a shared sea (M4): the trainees' ships in groups, and which group each of the
// traffic's vessels is for.
//
// The host still runs every vessel (one ferry, one owner: never six versions of her). What a bubble has
// is the traffic's quota: the scenario tops each bubble's own traffic up round it, as a single ship's
// exercise tops up round own ship, so six ships hundreds of miles apart each have a sea of their own.
// Ships close together share a bubble (and its traffic); a vessel is for the bubble whose ship is
// nearest her, and changes bubble only once another's is nearer by the guide's margin.
import { NM } from '../colreg/sim-core.js';

export const BUBBLE_GUIDE = Object.freeze({
  /** Ships this close share a bubble… */
  joinM: 6 * NM,
  /** …until they are this far apart. */
  splitM: 8 * NM,
  /** A vessel changes bubble once another's ship is this much nearer her than her own bubble's. */
  handoverM: NM,
  /** A station draws the traffic within this of her ship… */
  interestM: 24 * NM,
  /** …and lets it go beyond this. */
  interestOutM: 26 * NM,
  /** The traffic within this of any trainee's ship is in every snapshot, whatever the budget. */
  coreM: 3 * NM
});

const dist = (a, b) => Math.hypot(a.e - b.e, a.n - b.n);

/**
 * The bubbles of a shared sea. `update(ships)` groups the people's ships (each with her `seat`); a
 * bubble's id is the lowest seat number in it, so it never depends on who joined first. `assign(vessel)`
 * gives a traffic vessel her bubble (her `cell`), keeping the one she has unless another's is nearer by
 * `handoverM`; one whose bubble has gone (split, merged, or its ships out) takes the nearest.
 */
export function createBubbles(guide = BUBBLE_GUIDE) {
  let groups = [];
  const joined = new Set();     // seat pairs ('a:b', a < b) in one bubble at the last update
  let handovers = 0;

  const key = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  /** The bubble nearest a position: {group, d}, d the distance to its nearest ship. */
  function nearest(p) {
    let best = null;
    for (const g of groups) {
      for (const s of g.ships) {
        const d = dist(p, s);
        if (!best || d < best.d) best = { group: g, d };
      }
    }
    return best;
  }
  const distTo = (g, p) => Math.min(...g.ships.map((s) => dist(p, s)));

  return {
    get groups() { return groups; },
    /** How many vessels have changed bubble. */
    get handovers() { return handovers; },
    /** Groups the people's ships: one pair this close joins, one that was joined stays so until splitM. */
    update(ships) {
      const list = [...ships].sort((a, b) => a.seat - b.seat);
      const up = list.map((_, i) => i);
      const find = (i) => (up[i] === i ? i : (up[i] = find(up[i])));
      const was = new Set(joined);
      joined.clear();
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const d = dist(list[i], list[j]), k = key(list[i].seat, list[j].seat);
          if (d < guide.joinM || (was.has(k) && d < guide.splitM)) { joined.add(k); up[find(j)] = find(i); }
        }
      }
      const by = new Map();
      list.forEach((s, i) => {
        const r = find(i);
        if (!by.has(r)) by.set(r, []);
        by.get(r).push(s);
      });
      groups = [...by.values()].map((g) => ({ id: g[0].seat, ships: g, lead: g[0] }));
      return groups;
    },
    /** The bubble a vessel is for (sets her `cell`): her own while near enough, else the nearest. */
    assign(vessel) {
      const best = nearest(vessel);
      if (!best) return null;
      const own = vessel.cell === undefined ? null : groups.find((g) => g.id === vessel.cell);
      if (own && (own === best.group || distTo(own, vessel) <= best.d + guide.handoverM)) return own;
      if (vessel.cell !== undefined && vessel.cell !== best.group.id) handovers++;
      vessel.cell = best.group.id;
      return best.group;
    },
    /** The distance from a position to the nearest of the people's ships (Infinity with none). */
    nearestShip(p) {
      return nearest(p)?.d ?? Infinity;
    }
  };
}
