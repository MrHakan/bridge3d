/* ==========================================================================
   Bridge 3D — IALA Maritime Buoyage System (Region A)
   --------------------------------------------------------------------------
   What a charted buoy or beacon is, in the terms of IALA R1001 (Ed. 2.0,
   2023): its default colours and topmark when the chart leaves them out, a
   plain description, which side of it is safe, and the exercise's warnings
   when own ship is on the wrong side of a cardinal mark or close to an
   isolated danger mark.

   The distances in the warnings are this exercise's guides, not IALA
   numbers: IALA says which side is safe, not how far off to pass.
   ========================================================================== */

/** Exercise guides (m): how near a mark the warnings start. */
export const MARK_GUIDE = Object.freeze({ cardinalM: 300, isolatedM: 150 });


/** IALA Region A colours (top first) where the chart gives a mark's kind but not its colours. */
export function markColours(aid) {
  if (aid.colours) return String(aid.colours).split(';');
  const k = aid.kind, c = aid.category;
  if (k === 'lateral') {
    if (c === 'port') return ['red'];
    if (c === 'starboard') return ['green'];
    if (c === 'preferred_channel_starboard') return ['red', 'green', 'red'];
    if (c === 'preferred_channel_port') return ['green', 'red', 'green'];
  }
  if (k === 'cardinal') return { north: ['black', 'yellow'], south: ['yellow', 'black'], east: ['black', 'yellow', 'black'], west: ['yellow', 'black', 'yellow'] }[c] ?? ['yellow', 'black'];
  if (k === 'isolated_danger') return ['black', 'red', 'black'];
  if (k === 'safe_water') return ['red', 'white'];
  if (k === 'emergency_wreck') return ['blue', 'yellow'];
  return ['yellow'];
}

/** Colour pattern: the charted one, else vertical stripes for safe water and emergency wreck marks. */
export const markPattern = (aid) => aid.pattern ?? (aid.kind === 'safe_water' || aid.kind === 'emergency_wreck' ? 'vertical' : 'horizontal');

/** Topmark: the charted one, else the one IALA prescribes for the mark (OSM shape names). */
export function markTopmark(aid) {
  if (aid.topmark) return aid.topmark;
  const k = aid.kind, c = aid.category;
  if (k === 'cardinal') return { north: '2 cones up', south: '2 cones down', east: '2 cones base together', west: '2 cones point together' }[c] ?? null;
  if (k === 'isolated_danger') return '2 spheres';
  if (k === 'safe_water') return 'sphere';
  if (k === 'special_purpose' || k === 'special') return 'x-shape';
  if (k === 'emergency_wreck') return 'cross';
  if (k === 'lateral') return c === 'port' || c === 'preferred_channel_starboard' ? 'cylinder' : 'cone, point up';
  return null;
}

/** Topmark colour: black on cardinal and isolated danger marks, red on safe water, else the mark's own. */
export function topmarkColour(aid) {
  if (aid.kind === 'cardinal' || aid.kind === 'isolated_danger') return 'black';
  if (aid.kind === 'safe_water') return 'red';
  if (aid.kind === 'emergency_wreck') return 'yellow';
  const c = markColours(aid);
  return c[0] === 'white' ? (c[1] ?? 'white') : c[0];
}

/** One-line description, e.g. "North cardinal mark (pillar buoy): pass north of it". */
export function describeMark(aid, platform) {
  const k = aid.kind, c = aid.category;
  const body = `${aid.shape ?? (platform === 'beacon' ? 'pile' : 'pillar')} ${platform}`;
  let what, advice = null;
  if (k === 'cardinal') { what = `${c[0].toUpperCase()}${c.slice(1)} cardinal mark`; advice = `the safe water lies to the ${c} of it`; }
  else if (k === 'isolated_danger') { what = 'Isolated danger mark'; advice = 'a danger of limited size lies at the mark, with navigable water all round'; }
  else if (k === 'safe_water') { what = 'Safe water mark'; advice = 'navigable water all round; mid-channel or landfall'; }
  else if (k === 'lateral') {
    const side = { port: 'Port hand', starboard: 'Starboard hand', preferred_channel_starboard: 'Preferred channel to starboard', preferred_channel_port: 'Preferred channel to port' }[c] ?? 'Lateral';
    what = `${side} lateral mark (Region A)`;
    advice = c === 'port' ? 'leave it to port going with the conventional direction of buoyage'
      : c === 'starboard' ? 'leave it to starboard going with the conventional direction of buoyage' : null;
  } else if (k === 'emergency_wreck') { what = 'Emergency wreck marking buoy'; advice = 'a new wreck, not yet charted'; }
  else if (k === 'special_purpose' || k === 'special') {
    what = `Special mark${c ? ` (${String(c).replace(/_/g, ' ')})` : ''}`;
    advice = 'not a navigational danger mark';
  } else what = `${String(k).replace(/_/g, ' ')} mark`;
  return `${what} (${body})${advice ? `: ${advice}` : ''}`;
}

/** Unit vector (e, n) towards the side a cardinal mark is named after. */
const SIDE = Object.freeze({ north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] });

/**
 * Exercise warnings for marks near own ship: on the wrong side of a cardinal
 * mark, or close to an isolated danger mark.
 * @param {{buoys?:object[], beacons?:object[]}} chart
 * @param {{e:number, n:number}} own
 */
export function markWarnings(chart, own) {
  const out = [];
  for (const [list, platform] of [[chart.buoys ?? [], 'buoy'], [chart.beacons ?? [], 'beacon']]) {
    for (const m of list) {
      const de = own.e - m.e, dn = own.n - m.n;
      const d = Math.hypot(de, dn);
      const name = m.name ? ` ${m.name}` : '';
      if (m.kind === 'cardinal' && d < MARK_GUIDE.cardinalM && SIDE[m.category]) {
        // The exercise's simple test: own ship is not on the named side of the mark. The
        // quadrants of IALA R1001 are drawn from the danger, which the chart does not model.
        const [ue, un] = SIDE[m.category];
        if (de * ue + dn * un < 0) {
          out.push({ id: 'mark', rule: 'IALA', text: `Wrong side of the ${m.category} cardinal${name} — pass ${m.category} of it (exercise guide: within ${MARK_GUIDE.cardinalM} m of the ${platform}).` });
        }
      } else if (m.kind === 'isolated_danger' && d < MARK_GUIDE.isolatedM) {
        out.push({ id: 'mark', rule: 'IALA', text: `Close to the isolated danger mark${name} — the danger is at the mark (exercise guide: ${MARK_GUIDE.isolatedM} m).` });
      }
    }
  }
  return out;
}

/** IALA kinds this simulator draws; anything else is drawn as a special mark. */
export const MARK_KINDS = Object.freeze(['lateral', 'cardinal', 'isolated_danger', 'safe_water', 'special_purpose', 'emergency_wreck']);
