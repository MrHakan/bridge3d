/**
 * Identify the vessels you see: by night her lights, by day her shapes, and in restricted visibility the
 * fog signal she sounds (COLREG Rules 23–30 and 35). The watchkeeper brings a vessel to the middle of the
 * binoculars (or, without the 3D window, picks one in sight and reads her lights in words), says what she
 * is and which side of her she sees, and the drill checks it against what the vessel really is.
 *
 * A vessel's lights and shapes are the shared COLREG data's (data/colreg-rules.json, the entry her status
 * gives in js/colreg/sim-core.js `colregEntryId`), seen as the 3D window draws them: a light in its arc
 * (js/colreg/navigation.js `visibilityAt`) and within its Rule 22 range (`lightRangeNm`) and the
 * visibility. What she shows from where you are is what counts: from right astern a power-driven vessel,
 * a sailing vessel and a tow all show one white light, and any of them is a right answer there.
 *
 * When the drill is on, a few vessels of the statuses an examiner asks about join the traffic round her
 * (fishing and trawling, not under command, restricted in her ability to manoeuvre, towing, a pilot
 * vessel, at anchor, constrained by her draught, sailing, power-driven), made as the traffic makes its
 * own (js/colreg/sim-core.js `entity`, `spawnTow`).
 *
 * Kept free of the DOM so node tests can run it. The ranges, the field and the pass marks are this
 * exercise's guides.
 */

import { NM, KN, SHIP_TYPES, entity, spawnTow, clearOf, between, lightRangeNm, colregEntryId } from './colreg/sim-core.js';
import { resolveLight, visibilityAt, norm360, angleDelta } from './colreg/navigation.js';
import { SIGNALS, sideWords } from './fog.js';

export const IDENTIFY_DRILLS = Object.freeze({ off: 'Off', on: 'On: identify the vessels you see by their lights, shapes and fog signals' });

export const IDENTIFY_GUIDE = Object.freeze({
  /** The binoculars reach this far for a vessel to pick (m): a 50 m vessel's masthead light is 6 nm. */
  binoRangeM: 12000,
  /** A vessel is in the middle of the field within this share of the field's height (each side), or her own length. */
  fieldShare: 0.3,
  /** A light seen out to this share of its Rule 22 range (the 3D window fades it out beyond). */
  lightReach: 1.25,
  /** By day, a hull and her shapes made out to this far (m), within the visibility. */
  dayM: 4 * NM,
  /** The aspect asked: right within this many degrees of where it changes (she may have turned a little). */
  aspectTolDeg: 4,
  /** Head-on: within this many degrees of right ahead (both sidelights, the masthead lights in line). */
  headOnDeg: 3,
  /** Vessels in sight are looked for every this many seconds of the run (for the debrief's "not tried"). */
  scanS: 5,
  /** A fog signal heard stays on the list this long (s). */
  heardKeepS: 600,
  /** The debrief: at least this many vessels tried by sight, and this share of every way right. */
  minTries: 3, passShare: 0.75,
  /** Vessels that join the traffic for the drill, by the run's density. */
  mix: Object.freeze({ light: 5, moderate: 7, heavy: 9 }),
  /** Where they join (nm off her): small craft nearer, for their 1–2 nm sidelights; closer in restricted visibility. */
  nearNm: Object.freeze([1.0, 1.8]), farNm: Object.freeze([1.8, 3.2]), fogNm: Object.freeze([0.5, 1.2]),
  /** None of them is to pass closer than this to her in the next 40 minutes on her course (nm). */
  clearNm: 0.8, fogClearNm: 0.4
});

/**
 * What she may be, as the panel asks it: each answer and the rules database entries it covers. The labels
 * are the panel's; the rule cited in the answer is the entry's own (data/colreg-rules.json).
 */
export const IDENTITIES = Object.freeze([
  { id: 'power50', label: 'Power-driven vessel, 50 m or more', entries: ['power-50m-and-over'] },
  { id: 'power', label: 'Power-driven vessel, under 50 m', entries: ['power-under-50m'] },
  { id: 'power12', label: 'Power-driven vessel, under 12 m', entries: ['power-under-12m'] },
  { id: 'towing', label: 'Power-driven vessel towing', entries: ['towing-under-200m', 'towing-over-200m'] },
  { id: 'towed', label: 'Vessel being towed', entries: ['vessel-towed'] },
  { id: 'sailing', label: 'Sailing vessel under way', entries: ['sailing-underway', 'sailing-under-20m-combined'] },
  { id: 'trawling', label: 'Vessel engaged in trawling', entries: ['fishing-trawling'] },
  { id: 'fishing', label: 'Vessel engaged in fishing, other than trawling', entries: ['fishing-other'] },
  { id: 'nuc', label: 'Vessel not under command, making way', entries: ['nuc-making-way'] },
  { id: 'nucStopped', label: 'Vessel not under command, not making way', entries: ['nuc-not-making-way'] },
  { id: 'ram', label: 'Vessel restricted in her ability to manoeuvre, making way', entries: ['ram-making-way'] },
  { id: 'cbd', label: 'Vessel constrained by her draught', entries: ['constrained-by-draught'] },
  { id: 'pilot', label: 'Pilot vessel on pilotage duty', entries: ['pilot-underway'] },
  { id: 'anchored', label: 'Vessel at anchor, under 50 m', entries: ['anchored-under-50m'] },
  { id: 'anchored50', label: 'Vessel at anchor, 50 m or more', entries: ['anchored-50m-and-over'] },
  { id: 'aground', label: 'Vessel aground', entries: ['aground'] }
].map(Object.freeze));

/**
 * By day what tells one from another is her shapes, her length and her sails: an answer that shows the
 * same shapes, fits her length and her rig is right (a pilot vessel and a small power-driven vessel show
 * no shape at all).
 */
const LENGTH_FITS = Object.freeze({ power50: (L) => L >= 50, power: (L) => L >= 12 && L < 50, power12: (L) => L < 12, anchored: (L) => L < 50, anchored50: (L) => L >= 50 });
const shapesKey = (entry) => JSON.stringify((entry?.dayShapes ?? []).map((x) => [x.shape, x.count, x.arrangement]));

/** The side of her you see, from where you are. */
export const ASPECTS = Object.freeze({ ahead: 'Head-on: her bow', stbd: 'Her starboard side', port: 'Her port side', stern: 'Her stern' });

/** The fog signals, as the panel asks what a signal heard means (Rule 35; js/fog.js `SIGNALS`). */
export const SOUND_ANSWERS = Object.freeze(['way', 'stopped', 'restricted', 'towed', 'pilotWay', 'pilotStopped', 'anchor', 'anchorLong']
  .map((id) => Object.freeze({ id, label: `${SIGNALS[id].who[0].toUpperCase()}${SIGNALS[id].who.slice(1)}`, rule: SIGNALS[id].rule, pattern: SIGNALS[id].pattern })));

/** The vessels that join the traffic for the drill: the status, the kind of vessel, her speed (kn). */
export const IDENTIFY_MIX = Object.freeze([
  { status: 'trawling', type: 'trawler', kn: [2.5, 4] },
  { status: 'fishing', type: 'trawler', kn: [1, 3] },
  { status: 'nuc', type: 'coaster', kn: [1.5, 4] },
  { status: 'ram', type: 'coaster', kn: [3, 6] },
  { status: 'towing', type: 'tug', kn: [5, 7] },
  { status: 'pilot', type: 'pilot', kn: [6, 10] },
  { status: 'anchored', type: 'bulk', kn: [0, 0] },
  { status: 'cbd', type: 'tanker', kn: [10, 13] },
  { status: 'sailing', type: 'sailboat', kn: [4, 7] },
  { status: 'underway', type: 'coaster', kn: [10, 13] },
  { status: 'underway', type: 'tug', kn: [8, 11] }
].map(Object.freeze));

const RAD = Math.PI / 180;
const WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
const COLOUR = Object.freeze({ white: 'white', red: 'red', green: 'green', yellow: 'yellow', blue: 'blue' });

/** The identity (the panel's answer) a rules database entry is. */
export const identityOf = (entryId) => IDENTITIES.find((i) => i.entries.includes(entryId)) ?? null;

/** The entry her lights and shapes are drawn from (js/view3d.js `visualEntryId`: an anchored stow-net boat shows Rule 30's). */
export function shownEntryId(ship) {
  if (ship.gear?.kind === 'stow' && (ship.status === 'anchored' || ship.speed === 0)) return ship.spec.L >= 50 ? 'anchored-50m-and-over' : 'anchored-under-50m';
  return ship.entryId ?? colregEntryId(ship.spec, ship.status);
}

/** The bearing of `b` from `a` (°, true). */
const bearing = (a, b) => norm360(Math.atan2(b.e - a.e, b.n - a.n) / RAD);

/**
 * The side of her seen from a relative bearing (°, from her bow, clockwise to starboard): head-on within
 * `IDENTIFY_GUIDE.headOnDeg` of right ahead, her stern within the sternlight's 135° (Rule 21(c)).
 */
export function aspectOf(rel) {
  const r = norm360(rel), a = Math.abs(angleDelta(0, r));
  if (a <= IDENTIFY_GUIDE.headOnDeg) return 'ahead';
  if (a > 112.5) return 'stern';
  return r < 180 ? 'stbd' : 'port';
}

/** The aspects right from this relative bearing, give or take `tol` degrees. */
export function aspectsNear(rel, tol = IDENTIFY_GUIDE.aspectTolDeg) {
  return new Set([aspectOf(rel - tol), aspectOf(rel), aspectOf(rel + tol)]);
}

const lightKind = (id) => (/^(allround|anchor-fwd|gear)/.test(id) ? 'stack' : /^anchor-aft/.test(id) ? 'aft'
  : /^masthead-vert/.test(id) ? 'vert' : /^masthead/.test(id) ? 'masthead'
  : /stbd$/.test(id) ? 'stbd' : /port$/.test(id) ? 'port' : /^towing/.test(id) ? 'towing' : 'stern');

/**
 * The lights of `entry` seen from `rel` (her relative bearing of the eye) at `range` (m) for a vessel of
 * length `L`, within the visibility `visM` (m): in their arcs (Annex I's cut-off counted to half) and
 * ranges.
 */
export function lightsSeen(entry, rel, range, L, visM = Infinity) {
  const out = [];
  if (!entry) return out;
  for (const l of entry.lights) {
    const r = resolveLight(l);
    if (visibilityAt(r, rel) < 0.5) continue;
    if (range > Math.min(visM, lightRangeNm(l.id, L) * NM * IDENTIFY_GUIDE.lightReach)) continue;
    out.push(l);
  }
  return out;
}

/**
 * What the eye makes of a set of lights: the all-round lights in their vertical line (top first), the
 * masthead lights, the sidelights, the sternlight and the towing light. One white light alone is one
 * white light, whatever it is.
 */
export function lightsKey(lights) {
  if (lights.length === 1 && lights[0].colour === 'white') return 'W';
  const stack = [], rest = [];
  for (const l of lights) {
    const k = lightKind(l.id);
    if (k === 'stack') stack.push(l.colour[0]);
    else rest.push(`${k}:${l.colour[0]}`);
  }
  return `${stack.join('/')}|${rest.sort().join(',')}`;
}

/** Lights in plain words, as a lookout reports them: "Red over white all-round; her green sidelight." */
export function lightsWords(lights) {
  if (!lights.length) return 'No lights seen.';
  const by = (k) => lights.filter((l) => lightKind(l.id) === k);
  const stack = by('stack'), aft = by('aft'), mast = by('masthead'), vert = by('vert');
  const stbd = by('stbd'), port = by('port'), stern = by('stern'), tow = by('towing');
  const parts = [];
  if (stack.length) {
    const cols = stack.map((l) => COLOUR[l.colour] ?? l.colour);
    if (stack.length === 1 && aft.length) parts.push('two white all-round lights, the forward one higher');
    else parts.push(stack.length === 1 ? `one ${cols[0]} all-round light` : `${cols.join(' over ')} all-round, in a vertical line`);
  } else if (aft.length) parts.push('one white all-round light, low');
  if (vert.length) parts.push(`${WORD[vert.length]} white masthead lights in a vertical line`);
  if (mast.length === 2) parts.push('two white masthead lights, the after one higher');
  else if (mast.length === 1) parts.push('one white masthead light');
  if (stbd.length && port.length) parts.push('both sidelights, green and red');
  else if (stbd.length) parts.push('her green sidelight');
  else if (port.length) parts.push('her red sidelight');
  if (tow.length && stern.length) parts.push('a yellow towing light over a white sternlight');
  else if (stern.length) parts.push('a white sternlight');
  else if (tow.length) parts.push('a yellow towing light');
  const s = parts.join('; ');
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

const SHAPE_ARR = Object.freeze({ 'apexes-together': ', apexes together, in a vertical line', 'vertical line': ' in a vertical line', 'in the fore part': ' forward', 'apex downwards': ', apex down' });

/** Day shapes in plain words: "Two cones, apexes together, in a vertical line." */
export function shapesWords(shapes) {
  if (!shapes?.length) return 'No day shape.';
  let s;
  if (shapes.every((x) => /of three/.test(x.arrangement ?? ''))) s = `${shapes.map((x) => `a ${x.shape}`).join(' over ').replace(/^a /, 'A ')}, in a vertical line`;
  else s = shapes.map((x) => `${WORD[x.count] ?? x.count} ${x.shape}${x.count > 1 ? 's' : ''}${SHAPE_ARR[x.arrangement] ?? ''}`).join('; ');
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}

/** A fog signal in words, as heard, without its meaning: "one prolonged and two short blasts". */
export function soundWords(pattern) {
  if (pattern === 'B') return 'a bell rung rapidly';
  if (pattern === 'BG') return 'a bell rung rapidly forward, then a gong aft';
  const runs = (pattern.match(/P+|S+/g) ?? []).map((r) => `${WORD[r.length] ?? r.length} ${r[0] === 'P' ? 'prolonged' : 'short'}`);
  return `${runs.join(' and ')} blast${pattern.length === 1 ? '' : 's'}`;
}

/**
 * Vessels of the statuses an examiner asks about join the traffic round her, in sight (small craft
 * nearer), none passing close: as the traffic makes its own. `depthAt(e, n)` is the height of the
 * seabed (negative under water); a vessel anchors only in 12–80 m.
 * @returns {object[]} the vessels added
 */
export function identifyMix(traffic, own, { rng, isLand = () => false, depthAt = null, density = 'moderate', restricted = false } = {}) {
  const G = IDENTIFY_GUIDE;
  const ctx = { rng, ships: traffic.ships };
  const want = G.mix[density] ?? G.mix.moderate;
  // Statuses already in sight are not doubled; the rest in the seed's order.
  const near = new Set(traffic.ships.filter((t) => Math.hypot(t.e - own.e, t.n - own.n) < 6 * NM).map((t) => t.status));
  const order = IDENTIFY_MIX.map((m, i) => ({ m, k: rng() + (near.has(m.status) && m.status !== 'underway' ? 1 : 0), i })).sort((a, b) => a.k - b.k).map((x) => x.m);
  const deep = (e, n, min) => !depthAt || -depthAt(e, n) >= min;
  const v0 = [Math.sin(own.heading * RAD) * own.speed, Math.cos(own.heading * RAD) * own.speed];
  const added = [];
  for (const m of order) {
    if (added.length >= want) break;
    const L = SHIP_TYPES[m.type].L;
    const band = restricted ? G.fogNm : L[1] < 50 ? G.nearNm : G.farNm;
    const clearM = (restricted ? G.fogClearNm : G.clearNm) * NM;
    for (let tries = 0; tries < 24; tries++) {
      const b = (own.heading + between(rng, -150, 150)) * RAD, r = between(rng, band[0], band[1]) * NM;
      const e = own.e + Math.sin(b) * r, n = own.n + Math.cos(b) * r;
      if (isLand(e, n) || !clearOf(ctx, e, n, 700)) continue;
      if (m.status === 'anchored') {
        const d = depthAt ? -depthAt(e, n) : NaN;
        if (!(d >= 12 && d <= 80)) break;
        added.push(traffic.add(entity(m.type, rng, { status: 'anchored', mode: 'anchored', speedKn: 0, e, n, heading: rng() * 360 })));
        break;
      }
      const kn = between(rng, m.kn[0], m.kn[1]), course = rng() * 360, c = course * RAD;
      const v = [Math.sin(c) * kn * KN, Math.cos(c) * kn * KN];
      // Clear of her in the next 40 minutes, on her course and speed as now.
      const pe = e - own.e, pn = n - own.n, ve = v[0] - v0[0], vn = v[1] - v0[1], v2 = ve * ve + vn * vn;
      const t = v2 > 1e-6 ? Math.min(2400, Math.max(0, -(pe * ve + pn * vn) / v2)) : 0;
      if (Math.hypot(pe + ve * t, pn + vn * t) < clearM) continue;
      // Open water on her way: not over land, and deep enough.
      const draught = SHIP_TYPES[m.type].T * L[1];
      if ([0, 2000, 5000, 10000].some((k) => isLand(e + Math.sin(c) * k, n + Math.cos(c) * k) || !deep(e + Math.sin(c) * k, n + Math.cos(c) * k, Math.max(8, 2 * draught)))) continue;
      const route = [[e, n], [e + Math.sin(c) * 60000, n + Math.cos(c) * 60000]];
      if (m.status === 'towing') { added.push(spawnTow(ctx, traffic.add, route, 0, 'open', kn)); break; }
      const s = traffic.add(entity(m.type, rng, { status: m.status, mode: 'route', loop: 'once', route, speedKn: kn, routeKey: 'identify' }));
      s.e = e; s.n = n; s.wp = 1; s.heading = course;
      added.push(s);
      break;
    }
  }
  return added;
}

/**
 * The identification drill.
 * @param {{on?: boolean, night?: boolean, record?: object|null, entries?: object[]|null}} o night: the run is at
 *   night (lights; else shapes); record: the exercise recorder; entries: data/colreg-rules.json's entries
 */
export function createIdentifyDrill({ on = false, night = false, record = null, entries = null } = {}) {
  const byId = new Map();
  const d = {
    on, night,
    /** Every answer: {key, t, id, name, method, pick, aspect, truth:{identity, entryId, aspects}, right, aspectRight, range, brg, why}. */
    tries: [],
    /** Vessels in sight (or heard) during the run, by `${id}:${method}`: {id, method, t}. */
    seen: new Map(),
    next: 0, heardCursor: 0,
    /** The rules database's entries (data/colreg-rules.json): the lights and shapes, the rules cited. */
    useEntries(list) {
      byId.clear();
      for (const e of list ?? []) byId.set(e.id, e);
    },
    entry: (id) => byId.get(id) ?? null,
    /** Already answered: by sight ('sight') or by her fog signal ('sound'). */
    tried: (id, kind = 'sight') => d.tries.find((x) => x.key === `${id}:${kind}`) ?? null,

    /**
     * What is seen of `ship` from her bridge: in sight or not, by lights or shapes, which lights, the shapes,
     * her range and bearing, the side of her seen and whether her lights (or hull) show it.
     */
    sightOf(s, ship) {
      const own = s.own, entryId = ship ? shownEntryId(ship) : null;
      if (!entryId || ship.alive === false) return null;
      const range = Math.hypot(ship.e - own.e, ship.n - own.n);
      const brg = bearing(own, ship), rel = norm360(brg + 180 - ship.heading);
      const visM = s.vis?.fogFar ?? (s.vis?.nm ?? 15) * NM;
      const entry = byId.get(entryId) ?? null;
      const method = d.night ? 'lights' : 'shapes';
      let lights = [], shapes = null, inSight;
      if (d.night) {
        lights = lightsSeen(entry, rel, range, ship.spec.L, visM);
        inSight = entry ? lights.length > 0 : range <= Math.min(visM, 3 * NM);
      } else {
        inSight = range <= Math.min(visM, IDENTIFY_GUIDE.dayM);
        shapes = entry?.dayShapes ?? [];
      }
      // The side of her, asked when she shows it: by night her sidelights, sternlight or masthead lights;
      // by day a vessel with them (not at anchor).
      const showsSide = d.night ? lights.some((l) => /^(sidelight|sternlight|combined|masthead|towing)/.test(l.id))
        : !!entry?.lights.some((l) => /^(sidelight|sternlight|combined)/.test(l.id));
      return { ship, entryId, entry, method, inSight, range, brg, rel, visM, aspect: aspectOf(rel), showsSide, lights, shapes };
    },

    /**
     * The vessel in the middle of the binoculars: looking at `brg` (° true) with a field `fov` (° high),
     * the traffic vessel nearest the middle within `IDENTIFY_GUIDE.fieldShare` of it (or her own length), or null.
     */
    centred(s, brg, fov) {
      let best = null, bestScore = Infinity;
      const own = s.own;
      for (const t of s.traffic.ships) {
        if (t.alive === false || !shownEntryId(t)) continue;
        const r = Math.hypot(t.e - own.e, t.n - own.n);
        if (r > IDENTIFY_GUIDE.binoRangeM || r < 20) continue;
        const off = Math.abs(angleDelta(brg, bearing(own, t)));
        const half = Math.max(fov * IDENTIFY_GUIDE.fieldShare, Math.atan2(t.spec.L / 2, r) / RAD);
        if (off > half) continue;
        const score = off + r * 1e-5;
        if (score < bestScore) { bestScore = score; best = t; }
      }
      return best;
    },

    /** The vessels in sight now, nearest first (without the 3D window: the list to pick from). */
    inSight(s) {
      const out = [];
      for (const t of s.traffic.ships) {
        const v = d.sightOf(s, t);
        if (v?.inSight) out.push(v);
      }
      return out.sort((a, b) => a.range - b.range);
    },

    /** The fog signals heard and not yet answered, one per vessel, the latest first: {id, t, pattern, rel, words}. */
    heard(s) {
      const by = new Map();
      for (const h of s.fog?.heard ?? []) {
        if (h.whistle || !h.pattern || s.time - h.t > IDENTIFY_GUIDE.heardKeepS || d.tried(h.id, 'sound')) continue;
        by.set(h.id, h);
      }
      return [...by.values()].sort((a, b) => b.t - a.t).map((h) => ({ id: h.id, t: h.t, pattern: h.pattern, rel: h.rel, words: soundWords(h.pattern) }));
    },

    /**
     * Her answer for `ship` by sight: `pick` an IDENTITIES id, `aspect` an ASPECTS id (or null when not
     * asked). Checked against what the vessel is and what she shows from here; recorded once a vessel.
     * @returns {{why: string, try?: object}} why: the reason it was refused, or the answer's words
     */
    identify(s, ship, { pick, aspect = null }) {
      const v = d.sightOf(s, ship);
      if (!v) return { why: 'No vessel to identify there.' };
      if (d.tried(ship.id)) return { why: 'That vessel is identified already.' };
      if (!v.inSight) return { why: d.night ? 'Her lights are not seen from here.' : 'She is not made out from here.' };
      const want = identityOf(v.entryId), said = IDENTITIES.find((i) => i.id === pick);
      if (!said) return { why: 'Say what she is first.' };
      let right = said.id === want?.id;
      if (!right && d.night) {
        // What she shows from here is what the answer would show from here: right.
        const alt = byId.get(said.entries[0]);
        right = !!alt && lightsKey(lightsSeen(alt, v.rel, v.range, ship.spec.L, v.visM)) === lightsKey(v.lights) && v.lights.length > 0;
      }
      if (!right && !d.night) {
        right = shapesKey(byId.get(said.entries[0])) === shapesKey(v.entry) && (LENGTH_FITS[said.id]?.(ship.spec.L) ?? true)
          && (said.id === 'sailing') === (want?.id === 'sailing');
      }
      const asked = v.showsSide;
      const near = aspectsNear(v.rel);
      const aspectRight = asked ? near.has(aspect) : null;
      const t = {
        key: `${ship.id}:sight`, t: s.time, id: ship.id, name: ship.spec.name, method: v.method, pick: said.id, aspect: asked ? aspect : null,
        truth: { identity: want?.id ?? null, entryId: v.entryId, aspect: v.aspect }, right, aspectRight,
        range: v.range, brg: v.brg, seen: d.night ? lightsWords(v.lights) : shapesWords(v.shapes)
      };
      t.why = answerWords(t, v.entry, said);
      d.tries.push(t);
      record?.event(s.time, 'note', `Identified by her ${v.method}: the vessel bearing ${pad3(v.brg)}°, ${(v.range / NM).toFixed(1)} nm, as ${said.label.toLowerCase()}${asked && aspect ? ` (${ASPECTS[aspect].toLowerCase()})` : ''}: ${right && aspectRight !== false ? 'right' : 'wrong'}. ${t.why}`, right && aspectRight !== false ? {} : { level: 'warning' });
      return { why: t.why, try: t };
    },

    /** Her answer for a vessel heard (`id` her id): `answer` a SOUND_ANSWERS id. */
    identifySound(s, id, answer) {
      const h = [...(s.fog?.heard ?? [])].reverse().find((x) => x.id === id && !x.whistle);
      if (!h) return { why: 'No signal heard from her.' };
      if (d.tried(id, 'sound')) return { why: 'That signal is identified already.' };
      const said = SOUND_ANSWERS.find((a) => a.id === answer);
      if (!said) return { why: 'Say what the signal means first.' };
      const meant = SOUND_ANSWERS.find((a) => a.pattern === h.pattern) ?? null;
      const ship = s.traffic.byId?.(id) ?? s.traffic.ships.find((x) => x.id === id) ?? null;
      const want = ship ? identityOf(shownEntryId(ship)) : null;
      const right = said.pattern === h.pattern;
      const t = {
        key: `${id}:sound`, t: s.time, id, name: ship?.spec.name ?? null, method: 'sound', pick: said.id, aspect: null,
        truth: { identity: want?.id ?? null, entryId: ship ? shownEntryId(ship) : null, aspect: null, signal: meant?.id ?? null }, right, aspectRight: null,
        range: h.range, brg: null, rel: h.rel, seen: soundWords(h.pattern)
      };
      const what = want ? `; she is ${article(want.label.toLowerCase())}` : '';
      t.why = `${right ? 'Right' : `Wrong, not ${said.label.toLowerCase()}`}: ${t.seen}, ${meant ? `${meant.rule}: ${meant.label.toLowerCase()}` : 'no fog signal under Rule 35'}${what}.`;
      d.tries.push(t);
      record?.event(s.time, 'note', `Identified by her fog signal, ${sideWords(h.rel)}: ${said.label.toLowerCase()}: ${right ? 'right' : 'wrong'}. ${t.why}`, right ? {} : { level: 'warning' });
      return { why: t.why, try: t };
    },

    /** Every step: the vessels in sight (each `IDENTIFY_GUIDE.scanS`) and the fog signals heard, for the debrief. */
    step(time, s) {
      if (!d.on) return;
      const fog = s.fog;
      if (fog && fog.heardTotal > d.heardCursor) {
        const fresh = Math.min(fog.heard.length, fog.heardTotal - d.heardCursor);
        for (let i = fog.heard.length - fresh; i < fog.heard.length; i++) {
          const h = fog.heard[i];
          if (!h.whistle && !d.seen.has(`${h.id}:sound`)) d.seen.set(`${h.id}:sound`, { id: h.id, method: 'sound', t: h.t });
        }
        d.heardCursor = fog.heardTotal;
      }
      if (time < d.next) return;
      d.next = time + IDENTIFY_GUIDE.scanS;
      for (const t of s.traffic.ships) {
        const key = `${t.id}:${d.night ? 'lights' : 'shapes'}`;
        if (d.seen.has(key)) continue;
        if (d.sightOf(s, t)?.inSight) d.seen.set(key, { id: t.id, method: d.night ? 'lights' : 'shapes', t: time });
      }
    }
  };
  if (entries) d.useEntries(entries);
  return d;
}

const pad3 = (x) => String(Math.round(norm360(x)) % 360).padStart(3, '0');
const article = (w) => `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}`;

/** The answer in words: right or wrong and why, with the rule from the shared data. */
function answerWords(t, entry, said) {
  const truth = identityOf(t.truth.entryId);
  const rule = entry?.rule?.citation ? `, ${entry.rule.citation}` : '';
  const seen = t.seen.replace(/\.$/, '');
  const is = (truth?.label ?? entry?.name ?? 'unknown').toLowerCase();
  const head = !t.right ? `Wrong, not ${article(said.label.toLowerCase())}`
    : t.aspectRight === false ? 'Right vessel, wrong side'
    : truth?.id === said.id ? 'Right' : t.method === 'shapes' ? `Right: by day she shows what ${article(said.label.toLowerCase())} shows`
    : `Right: from here she shows what ${article(said.label.toLowerCase())} shows`;
  let s = `${head}. ${seen}: ${article(is)}${rule}.`;
  if (!t.right && entry?.quizHints?.keySignature) s += ` ${entry.quizHints.keySignature}`;
  if (t.aspectRight === false) s += ` You see ${ASPECTS[t.truth.aspect].toLowerCase()}.`;
  else if (t.aspectRight === true && t.right) s += ` ${ASPECTS[t.aspect]}: right.`;
  return s;
}

/** The briefing's task. */
export function identifyTask(d) {
  if (!d?.on) return '';
  const how = d.night ? 'her lights' : 'her day shapes';
  return `Identify the vessels you see: bring one to the middle of the binoculars and say what she is by ${how}, and which side of her you see (Identify panel; without the 3D window pick her there). In restricted visibility identify the fog signals you hear (Rule 35). Guide: ${IDENTIFY_GUIDE.minTries} or more, ${Math.round(IDENTIFY_GUIDE.passShare * 100)}% right.`;
}

/** The debrief's rows: by lights (night), by shapes (day) and by sound (heard), each right, wrong and not tried. */
export function identifyRows(d, { over = false } = {}) {
  if (!d?.on) return [];
  const G = IDENTIFY_GUIDE;
  const rows = [];
  const label = { lights: 'Vessels identified by their lights, Rules 23–30', shapes: 'Vessels identified by their day shapes, Rules 24–30', sound: 'Vessels identified by their fog signals, Rule 35' };
  const sight = d.night ? 'lights' : 'shapes';
  const has = (m) => d.tries.some((x) => x.method === m) || [...d.seen.values()].some((x) => x.method === m);
  // In fog she may see none of them and hear them all: then the row by sight is left out.
  const methods = has(sight) || !has('sound') ? [sight] : [];
  if (has('sound')) methods.push('sound');
  for (const m of methods) {
    const tries = d.tries.filter((x) => x.method === m);
    const ok = (x) => x.right && x.aspectRight !== false;
    const right = tries.filter(ok), wrong = tries.filter((x) => !ok(x));
    const tried = new Set(tries.map((x) => x.id));
    const missed = [...d.seen.values()].filter((x) => x.method === m && !tried.has(x.id)).length;
    const min = m === 'sound' ? 1 : G.minTries;
    const share = tries.length ? right.length / tries.length : 0;
    const wrongWords = wrong.slice(0, 3).map((x) => {
      const truth = IDENTITIES.find((i) => i.id === x.truth.identity)?.label.toLowerCase() ?? 'unknown';
      if (m === 'sound') return `${x.seen} taken as ${SOUND_ANSWERS.find((a) => a.id === x.pick)?.label.toLowerCase()}`;
      const as = IDENTITIES.find((i) => i.id === x.pick)?.label.toLowerCase();
      return x.right ? `${truth}: the wrong side of her` : `${truth} taken as ${as}`;
    });
    rows.push({
      id: `identify-${m}`, label: `${label[m]} (guide: ${min} or more, ${Math.round(G.passShare * 100)}% right)`,
      pass: tries.length >= min ? share >= G.passShare : tries.length && share < G.passShare ? false : over ? false : null,
      value: `${right.length} right, ${wrong.length} wrong${wrongWords.length ? ` (${wrongWords.join('; ')})` : ''}; ${missed} ${m === 'sound' ? 'heard' : 'in sight'} not tried`,
      at: tries[0]?.t ?? null
    });
  }
  return rows;
}
