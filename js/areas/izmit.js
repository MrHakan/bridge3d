/* ==========================================================================
   Bridge 3D — Gulf of Izmit passages
   --------------------------------------------------------------------------
   The gulf's area (js/areas/areas.js, STRAITS.izmit) is the passage in from
   the Marmara. Two more start from the same chart: the passage out, and a
   free start in the Hereke–Karamürsel basin with no plan. A session copy,
   as js/dwr.js makes Dover's: the cached area is left as it was.
   ========================================================================== */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The passages offered in the set-up (solo only: a shared exercise takes the passage in). */
export const IZMIT_PASSAGES = Object.freeze({
  inbound: 'Inbound: in from the Marmara under the bridge to the Hereke and Yarımca anchorages',
  outbound: 'Outbound: from off Yarımca under the bridge out to the Marmara',
  free: 'Free: a free start in the gulf off Hereke, no passage plan'
});

/** The passage of a session's set-up: the passage in unless she sails alone and chose another. */
export const izmitPassageId = (id, net) => (!net && Object.hasOwn(IZMIT_PASSAGES, id) ? id : 'inbound');

/**
 * The exercise's own notes on what the chart does not carry, for the briefing. Labelled as the
 * exercise's: none of them is from a chart or a regulation.
 */
export const IZMIT_NOTES = Object.freeze([
  'Exercise note (not charted): no traffic separation scheme is charted in the gulf. The traffic keeps to the starboard side of the gulf on the exercise\'s own tracks; so does her plan.',
  'Exercise note (not charted): in the Dil narrows keep to the starboard side and pass under the main span, between the bridge\'s towers. The chart gives 64 m under the span: check her air draught against it.',
  'Exercise note (not charted): the Eskihisar–Topçular car ferries cross the gulf west of the narrows, the Hereke–Karamürsel boats east of it. Their tracks are OpenStreetMap\'s, their timetable the exercise\'s.'
]);

/**
 * Her air draught against the clearance the chart gives under the Osmangazi Bridge, for the briefing:
 * a warning where she cannot pass under it on a passage through the narrows (the gas carrier in part load or
 * ballast may not), else null.
 */
export function izmitBridgeTask(area, air, id) {
  const b = (area.chart?.bridges ?? []).find((x) => x.clearance && !x.opening);
  if (!b || air < b.clearance || id === 'free') return null;
  return `Her air draught is ${air.toFixed(1)} m: the chart gives ${b.clearance} m under the Osmangazi Bridge. She cannot pass under it: hold short of the narrows. Choose another ship or loading to make the passage.`;
}

// The passage out: from off the Yarımca anchorage on the westbound track, to past the Yalova pilot
// landing place in the Marmara (lat, lon).
const OUT = { from: [40.735, 29.70], to: [40.735, 29.34] };
// The free start, in the Hereke–Karamürsel basin south of the anchorages, heading east.
const FREE = { at: [40.727, 29.60], heading: 95 };

/** A session copy of the gulf's area for passage `id`; the passage in is the area itself. */
export function izmitArea(area, id) {
  if (area.id !== 'izmit' || id === 'inbound' || !Object.hasOwn(IZMIT_PASSAGES, id)) return area;
  const sc = area.scenario, axis = sc.axis;
  if (id === 'outbound') {
    const line = sc.tracks.south, s0 = sc.alongAt(OUT.from), s1 = sc.alongAt(OUT.to);
    const scenario = {
      ...sc, routeDirection: 'south', plannedTrack: line,
      objective: 'Make the passage west from off the Yarımca anchorage through the Dil narrows under the Osmangazi Bridge to the Marmara, past the Yalova pilot station.',
      start: (spec) => sc.startOn(line, OUT.from, spec),
      progress: (own) => clamp((s0 - axis.locate(own.e, own.n).dist) / (s0 - s1), 0, 1),
      done: (own) => axis.locate(own.e, own.n).dist < s1
    };
    return { ...area, scenario, plannedTrack: line };
  }
  const [e, n] = area.projection.toEN(...FREE.at);
  const scenario = {
    ...sc, plannedTrack: null,
    objective: 'Free start in the gulf off Hereke: no passage plan is set. Make your own, and keep clear of the traffic on its tracks and at anchor.',
    start: (spec) => ({ e, n, heading: FREE.heading, telegraph: spec.L > 60 ? 3 : 2 }),
    progress: () => 0,
    done: () => false
  };
  return { ...area, scenario, plannedTrack: null };
}
