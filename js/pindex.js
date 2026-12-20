/* ==========================================================================
   Bridge 3D — Parallel indexing: radar index lines in the passage plan
   --------------------------------------------------------------------------
   A fixed object's echo runs across the PPI on the reciprocal of her ground
   track. Drawn at the planning stage, an index line runs parallel to the leg's
   planned track at the cross-index range (CIR): the perpendicular distance
   between the track and a radar-conspicuous fixed object (the UK MCA's
   MGN 379 (M+F) Amendment 1, §3.8.1). While the echo runs along its line she
   is on the track; the echo inside or outside the line says by how much she
   is set off it. A wheel-over mark on the line, where the echo stands when
   she is at the wheel-over position, says when to put the wheel over
   (The Nautical Institute, The Navigator, June 2021: "Parallel Indexing and
   Lines of Position"). Index lines are pre-set from the plan and called up
   on the radar leg by leg, with care that the right lines are shown (MGN 379
   §3.8); the plan holds the "course alteration points" and "the method and
   frequency of position fixing" (IMO A.893(21), annex, section 3).

   - The references: the chart's named lights and fixed beacons, and the
     racons on them; never a buoy (fixed charted objects, good radar
     targets: The Navigator, as above).
   - AUTO: for each leg of a strait passage, the nearest good reference
     abeam of it (its CIR the least, a racon, a major light or a beacon in
     the water a little preferred, and one abeam near the wheel-over).
   - The plan's references paint on the radar as point echoes (js/main.js),
     as a light structure would; the chart's lights are not echoes otherwise.
   - The drill: the GNSS lost, her track kept by the index lines. The
     numbers in PINDEX_GUIDE are this simulator's guides, not IMO values.

   Kept free of the DOM so node tests can run it.
   ========================================================================== */

const RAD = Math.PI / 180;
const NM = 1852;
const norm360 = (a) => ((a % 360) + 360) % 360;
/** Signed smallest turn from course a to course b (°, + to starboard). */
const turnOf = (a, b) => ((b - a + 540) % 360) - 180;
const pad3 = (v) => String(Math.round(norm360(v)) % 360).padStart(3, '0');
const pad2 = (n) => String(n).padStart(2, '0');

/** The strait passages a plan draws index lines for. */
export const PINDEX_AREAS = Object.freeze(['istanbul', 'canakkale', 'gibraltar', 'dover', 'singapore']);
/** The passages the drill runs in: their plans index (nearly) every leg. */
export const PINDEX_DRILL_AREAS = Object.freeze(['istanbul', 'canakkale', 'singapore']);

export const PINDEX_DRILLS = Object.freeze({
  off: 'Off',
  drill: 'Drill: the GNSS lost, her track kept by the radar\'s index lines'
});

export const PINDEX_GUIDE = Object.freeze({
  /** A reference's cross-index range: at least this (NM, its echo clear of her own) and at most this. */
  minCirNm: 0.2, maxCirNm: 3,
  /** Its abeam point within the leg, or this far (NM) beyond either end. */
  alongNm: 0.5,
  /** Within this (NM) of the wheel-over position, so its echo is on the radar for the turn. */
  wopRangeNm: 6,
  /** How much a racon, a major light and a beacon in the water are preferred (NM off the CIR). */
  raconNm: 0.4, majorNm: 0.2, beaconNm: 0.2,
  /** And one abeam near the wheel-over position (NM off the CIR for each NM its mark is from her beam there). */
  woWeight: 0.15,
  /** The echo off its line by more than this (NM) is off the line. */
  offNm: 0.05,
  /** Off the line no longer than this share of the time on the legs. */
  offShare: 0.1,
  /** A wheel-over within this (NM) of the planned point. */
  woNm: 0.1,
  /** The turn looked for from this far (NM) before the wheel-over position to as far past it. */
  woWindowNm: 0.3,
  /** The wheel is over: rudder this far (°) towards the turn, held this long (s). */
  woRudder: 8, woHoldS: 4,
  /** A course change under this (°) is not a turn to wheel over for. */
  minTurnDeg: 10,
  /** The next leg begins with her head within this (°) of its course. */
  newLegDeg: 10,
  /** A line on the radar is the plan's within this bearing (°) and offset (NM). */
  setDeg: 1, setNm: 0.05,
  /** The first leg's lines count as set within this (s) of the start. */
  firstLegS: 120,
  /** The master asks for the deviation first after this (s), then this long after each answer. */
  askFirstS: 180, askEveryS: 300,
  /** An answer within this (s) of the question; right within this (NM). */
  answerS: 90, callNm: 0.05,
  /** No question within this (NM) of the wheel-over position. */
  quietNm: 0.4,
  /** The drill looks at her this often (s of the run). */
  refreshS: 0.5
});

/* ── References ───────────────────────────────────────────────────────── */

/**
 * The radar-conspicuous fixed references on a chart: its named lights and beacons, and the racons on
 * beacons, one per place (a beacon's light is the beacon). [{ e, n, name, kind: 'racon'|'light'|'beacon', major }]
 */
export function indexReferences(chart) {
  const out = [];
  const add = (r) => {
    const near = out.find((q) => Math.hypot(q.e - r.e, q.n - r.n) < 40);
    const rank = (q) => (q.kind === 'racon' ? 3 : q.kind === 'beacon' ? 2 : 1) + (q.major ? 0.5 : 0);
    if (!near) out.push(r);
    else if (rank(r) > rank(near)) Object.assign(near, r);
  };
  for (const l of chart?.lights ?? []) if (l.name && Number.isFinite(l.e)) add({ e: l.e, n: l.n, name: l.name, kind: 'light', major: !!l.major });
  for (const b of chart?.beacons ?? []) {
    if (!Number.isFinite(b.e) || !(b.name || b.racon)) continue;
    add({ e: b.e, n: b.n, name: b.name || `Racon ${b.racon}`, kind: b.racon ? 'racon' : 'beacon', major: false });
  }
  return out;
}

/* ── Lines ────────────────────────────────────────────────────────────── */

/**
 * Where a reference lies from leg `k`'s line: `along` (m from the leg's first waypoint, in its direction)
 * and `offset`, its cross-index range signed (m, + to starboard of the track).
 */
export function crossIndex(route, k, ref) {
  const leg = route.legs[k], a = route.waypoints[leg.from];
  const de = ref.e - a.e, dn = ref.n - a.n;
  return { along: de * leg.ue + dn * leg.un, offset: de * leg.un - dn * leg.ue };
}

/**
 * The offset (m, + starboard) of a point `de`, `dn` (m east and north of her) from the line through her on
 * `bearing` (°T): js/radar.js `piOffsetThrough`, the same sum (not imported: radar.js wants a page).
 */
export const offsetFrom = (de, dn, bearing) => de * Math.cos(bearing * RAD) - dn * Math.sin(bearing * RAD);

/**
 * Leg `k`'s index line off `ref`: parallel to the leg at its cross-index range, its ends abreast of the
 * leg's, the foot of the perpendicular from the reference on the track, and the wheel-over mark for the
 * turn at the leg's end: the wheel-over position, the reference's range and bearing from it, and `ahead`,
 * how far (m) ahead of her along the line the echo stands when she is there (− abaft her beam).
 */
export function indexLine(route, k, ref, { id = `PI${k + 1}`, auto = true } = {}) {
  const leg = route.legs[k];
  if (!leg) return null;
  const a = route.waypoints[leg.from], b = route.waypoints[leg.to];
  const { along, offset } = crossIndex(route, k, ref);
  const pe = leg.un * offset, pn = -leg.ue * offset;   // from the track to the line
  const turn = route.turns[k] ?? null;
  let wo = null;
  if (turn && turn.wo > 0) {
    const wopAlong = leg.length - turn.wo, de = ref.e - turn.start.e, dn = ref.n - turn.start.n;
    wo = {
      e: turn.start.e, n: turn.start.n, along: wopAlong, ahead: along - wopAlong,
      range: Math.hypot(de, dn), bearing: norm360(Math.atan2(de, dn) / RAD),
      turnDeg: turn.delta, big: Math.abs(turn.delta) >= PINDEX_GUIDE.minTurnDeg
    };
  }
  return {
    kind: 'pindex', id, auto, leg: k, course: leg.course,
    ref: { e: ref.e, n: ref.n, name: ref.name ?? 'mark', kind: ref.kind ?? 'mark' },
    offset, cir: Math.abs(offset), along,
    line: { a: { e: a.e + pe, n: a.n + pn }, b: { e: b.e + pe, n: b.n + pn } },
    abeam: { e: a.e + leg.ue * along, n: a.n + leg.un * along },
    wo
  };
}

/**
 * AUTO: for each leg the nearest good reference abeam of it (see PINDEX_GUIDE), as an index line; a leg
 * with none has no line. `refs` from `indexReferences`.
 */
export function autoIndexLines(route, refs, { guide = PINDEX_GUIDE } = {}) {
  const out = [];
  if (!route?.legs?.length || !refs?.length) return out;
  const G = guide;
  route.legs.forEach((leg, k) => {
    const turn = route.turns[k] ?? null;
    const end = turn ? turn.start : route.waypoints[leg.to];
    let best = null, bestScore = Infinity;
    for (const r of refs) {
      const { along, offset } = crossIndex(route, k, r);
      const cir = Math.abs(offset) / NM;
      if (cir < G.minCirNm || cir > G.maxCirNm) continue;
      if (along < -G.alongNm * NM || along > leg.length + G.alongNm * NM) continue;
      if (Math.hypot(r.e - end.e, r.n - end.n) > G.wopRangeNm * NM) continue;
      const fromWo = Math.abs(along - (leg.length - (turn?.wo ?? 0))) / NM;
      const score = cir - (r.kind === 'racon' ? G.raconNm : r.kind === 'beacon' ? G.beaconNm : 0) - (r.major ? G.majorNm : 0) + G.woWeight * fromWo;
      if (score < bestScore) { bestScore = score; best = r; }
    }
    if (best) out.push(indexLine(route, k, best, { id: `PI${k + 1}`, auto: true }));
  });
  return out;
}

/** A line drawn again on a changed route (its reference and leg kept), or null when the leg is gone. */
export function reindex(route, o) {
  if (!route?.legs[o.leg]) return null;
  return indexLine(route, o.leg, o.ref, { id: o.id, auto: o.auto });
}

/** The radar's index line for a planned one: its bearing (0.1°), its offset (m) and the wheel-over mark (m ahead). */
export function radarLine(o) {
  return { bearing: Math.round(norm360(o.course) * 10) / 10 % 360, offset: o.offset, mark: o.wo ? o.wo.ahead : null };
}

/**
 * The reference's echo against its line with her at `e`, `n`: its offset from the line through her
 * (`measured`, m + starboard), the deviation from the planned (`dev`: + the echo outside the line on the
 * starboard side), her cross-track error by the index (`xte`, m + to starboard of the track), and how far
 * ahead of her the echo stands (`ahead`, m) and from the wheel-over mark (`toMark`, m; + not reached).
 */
export function indexReading(o, e, n) {
  const de = o.ref.e - e, dn = o.ref.n - n;
  const measured = offsetFrom(de, dn, o.course);
  const ahead = de * Math.sin(o.course * RAD) + dn * Math.cos(o.course * RAD);
  return { measured, dev: measured - o.offset, xte: o.offset - measured, ahead, toMark: o.wo ? ahead - o.wo.ahead : null };
}

/**
 * The leg she is on for the radar's planned lines (`from`: the one she was on, or null to look): she
 * steps on to the next at its wheel-over position.
 */
export function legAt(route, e, n, from = null) {
  if (!route?.legs?.length) return null;
  let k = from;
  if (k === null || k >= route.legs.length) {
    // The leg nearest her.
    let bestD = Infinity;
    k = 0;
    route.legs.forEach((leg, i) => {
      const a = route.waypoints[leg.from], de = e - a.e, dn = n - a.n;
      const s = Math.max(0, Math.min(leg.length, de * leg.ue + dn * leg.un));
      const d = Math.hypot(de - leg.ue * s, dn - leg.un * s);
      if (d < bestD - 1) { bestD = d; k = i; }
    });
  }
  while (k < route.legs.length - 1) {
    const leg = route.legs[k], a = route.waypoints[leg.from], turn = route.turns[k];
    const along = (e - a.e) * leg.ue + (n - a.n) * leg.un;
    if (along < leg.length - (turn?.wo ?? 0)) break;
    k++;
  }
  return k;
}

/** The radar's line `l` ({on, bearing, offset}) is the planned line `o`'s, within the guide. */
export function lineMatches(l, o, guide = PINDEX_GUIDE) {
  return !!l?.on && Math.abs(turnOf(o.course, l.bearing)) <= guide.setDeg && Math.abs(l.offset - o.offset) <= guide.setNm * NM;
}

/** Words for a planned line: its reference, CIR and side, and the wheel-over range. */
export function lineWords(o) {
  const side = o.offset >= 0 ? 'starboard' : 'port';
  const wo = o.wo ? `; wheel over with it ${(o.wo.range / NM).toFixed(2)} NM off, bearing ${pad3(o.wo.bearing)}°` : '';
  return `${o.ref.name}: ${pad3(o.course)}°T, CIR ${(o.cir / NM).toFixed(2)} NM to ${side}${wo}`;
}

/** A short line for the ECDIS's object list. */
export function indexLabel(o) {
  return `${o.id} ${o.ref.name} ${pad3(o.course)}° CIR ${(o.cir / NM).toFixed(2)} NM ${o.offset >= 0 ? 'S' : 'P'}`;
}

/** The planned lines of leg `k`, in the plan's order. */
export const linesOf = (lines, k) => (lines ?? []).filter((o) => o.kind === 'pindex' && o.leg === k);

/**
 * What the radar's four index lines show from the plan with her on leg `k`: this leg's lines and then
 * the next leg's (indexing the present and the next course), up to four; each { id, leg, bearing,
 * offset, mark }. The next leg's are on before it begins.
 */
export function radarPlan(lines, k, slots = 4) {
  const now = linesOf(lines, k), next = linesOf(lines, k + 1);
  const pick = now.slice(0, Math.max(slots - Math.min(next.length, slots >> 1), 0));
  const out = pick.concat(next.slice(0, slots - pick.length));
  return out.map((o) => ({ id: o.id, leg: o.leg, ...radarLine(o) }));
}

/** A hand-placed line's reference moved with a rebase of the frame (js/rebase.js `frameShift` T); the line is drawn again with the route. */
export function shiftIndex(o, T) {
  return o.kind === 'pindex' ? { ...o, ref: { ...o.ref, e: T.e(o.ref.e), n: T.n(o.ref.n) } } : o;
}

/** The leg a hand-placed reference indexes: the one it lies abeam of, nearest; else the nearest leg. */
export function legFor(route, ref) {
  let k = -1, best = Infinity, near = 0, nearD = Infinity;
  route?.legs.forEach((leg, i) => {
    const { along, offset } = crossIndex(route, i, ref);
    const d = Math.abs(offset);
    if (along >= 0 && along <= leg.length && d < best) { best = d; k = i; }
    const over = along < 0 ? -along : along > leg.length ? along - leg.length : 0;
    if (Math.hypot(over, d) < nearD) { nearD = Math.hypot(over, d); near = i; }
  });
  return route?.legs.length ? (k >= 0 ? k : near) : -1;
}

/* ── The drill ────────────────────────────────────────────────────────── */

/**
 * The parallel indexing drill (when `on`): with the GNSS lost she keeps each leg's reference echo on its
 * index line, wheels over as the echo reaches the wheel-over mark, and says the cross-index deviation when
 * the master asks. `route`: the passage plan; `lines`: its index lines (AUTO's from `refs` if not given).
 */
export function createPindexDrill({ on = false, route = null, refs = [], lines = null, record = null, guide = PINDEX_GUIDE } = {}) {
  const G = guide;
  const d = {
    on: !!(on && route?.legs?.length),
    plan: { route: null, lines: [] },
    /** The leg she is on, and whether she is on it ('leg') or turning off it onto the next ('turn'). */
    leg: 0, phase: 'leg',
    /** The leg she began on (found at the first step). */
    first: null,
    /** Each leg's record: {leg, began, set ({at}|false|null), onS, offS, max, maxAt, xte, limit, wo}. */
    legs: [],
    /** The deviations asked for: {at, leg, id, name, answeredAt, said, truth, ok, missed}. */
    calls: [],
    /** The question waiting: {at, leg, id, name}, or null. */
    ask: null,
    nextAsk: G.askFirstS,
    /** The radar's index lines (js/radar.js `state.pi`), read live: the page hands them over once. */
    radar: null,
    lastT: -Infinity,
    /** The wheel coming over for the turn: since when (s) and where (m along the leg). */
    pending: null,

    /** The plan (the ECDIS's): its legs and lines. A changed route looks for her leg again. */
    setPlan(r, ls) {
      if (!d.on || !r?.legs?.length) return;
      const changed = d.plan.route && d.plan.route.legs.length !== r.legs.length;
      d.plan = { route: r, lines: (ls ?? []).filter((o) => o?.kind === 'pindex') };
      for (let k = 0; k < r.legs.length; k++) legRec(k);
      if (changed) { d.leg = Math.min(d.leg, r.legs.length - 1); d.phase = 'leg'; d.pending = null; }
    },
    /** The radar's index lines (js/radar.js `state.pi`: {on, lines: [{on, bearing, offset}]}), kept and read as they change. */
    seeRadar(pi) {
      if (d.on && pi) d.radar = pi;
    },
    /** Some line on the radar is one of leg `k`'s planned lines. */
    radarHas(k) {
      const R = d.radar;
      if (!R?.on) return false;
      const ls = linesOf(d.plan.lines, k);
      return ls.some((o) => R.lines.some((l) => lineMatches(l, o, G)));
    },
    /** The first planned line of leg `k`, or null. */
    lineOf(k) { return linesOf(d.plan.lines, k)[0] ?? null; },
    /** Her cross-track error (m, + starboard) on leg `k` by its index line (by the track itself when it has none). */
    xteOn(k, e, n) {
      const o = d.lineOf(k);
      if (o) return indexReading(o, e, n).xte;
      const r = d.plan.route, leg = r.legs[k], a = r.waypoints[leg.from];
      return (e - a.e) * leg.un - (n - a.n) * leg.ue;
    },

    step(time, s) {
      if (!d.on || time - d.lastT < G.refreshS) return;
      const h = Number.isFinite(d.lastT) ? Math.min(time - d.lastT, 5) : 0;
      d.lastT = time;
      const r = d.plan.route, own = s.own;
      if (!r) return;
      if (d.first === null) {
        // Her leg at the start (the plan may begin astern of her): its lines are the ones to set first.
        d.first = d.leg = legAt(r, own.e, own.n, null) ?? 0;
        const F = legRec(d.first);
        F.began = time;
        for (let i = 0; i < d.first; i++) d.legs[i] = null;
      }
      const k = d.leg, leg = r.legs[k], a = r.waypoints[leg.from], L = legRec(k);
      const along = (own.e - a.e) * leg.ue + (own.n - a.n) * leg.un;
      const turn = r.turns[k] ?? null;
      if (d.phase === 'leg') {
        // Her cross-track error as the index line shows it, on the legs with a line.
        if (d.lineOf(k)) {
          const xte = d.xteOn(k, own.e, own.n);
          L.onS += h;
          if (Math.abs(xte) > G.offNm * NM) L.offS += h;
          if (Math.abs(xte) > L.max) { L.max = Math.abs(xte); L.maxAt = time; L.xte = xte; }
        }
        // The first leg's lines: on the radar within the guide of the start.
        if (k === d.first && L.set === null) {
          if (d.radarHas(k)) L.set = { at: time };
          else if (time - L.began > G.firstLegS) L.set = false;
        }
        if (turn) {
          const wopAlong = leg.length - turn.wo, big = Math.abs(turn.delta) >= G.minTurnDeg;
          if (big && along >= wopAlong - G.woWindowNm * NM) {
            // The wheel over towards the turn, held: the turn began where it first came over.
            const rud = (own.rudder ?? 0) * Math.sign(turn.delta);
            if (rud >= G.woRudder) {
              if (!d.pending) d.pending = { at: time, along };
              else if (time - d.pending.at >= G.woHoldS) {
                L.wo = { at: d.pending.at, dM: d.pending.along - wopAlong, wop: r.waypoints[leg.to].name };
                d.pending = null;
                toTurn(time, `Wheel over for ${r.waypoints[leg.to].name}: ${woWords(L.wo)}.`);
              }
            } else d.pending = null;
          }
          const next = r.legs[k + 1];
          const headed = big && next && Math.abs(turnOf(own.heading, next.course)) <= G.newLegDeg && along >= wopAlong - G.woWindowNm * NM;
          if (d.phase === 'leg' && (along >= wopAlong + (big ? G.woWindowNm * NM : 0) || headed)) {
            // Past the wheel-over and its window, or round onto the next course without the wheel seen over.
            if (big) L.wo = { at: null, dM: null, missed: true, wop: r.waypoints[leg.to].name };
            d.pending = null;
            toTurn(time, big ? `No wheel-over seen for ${r.waypoints[leg.to].name} within ${G.woWindowNm} NM of its position.` : null);
          }
        }
        // The master's question, on a leg with a line, clear of the wheel-over.
        const o = d.lineOf(k);
        if (d.ask && time - d.ask.at > G.answerS) {
          d.calls.push({ at: d.ask.at, leg: d.ask.leg, id: d.ask.id, name: d.ask.name, answeredAt: null, said: null, truth: null, ok: false, missed: true });
          record?.event(time, 'note', `Cross-index deviation off ${d.ask.name} not given.`);
          d.ask = null;
          d.nextAsk = time + G.askEveryS;
        }
        if (!d.ask && o && d.phase === 'leg' && time >= d.nextAsk && (!turn || along < leg.length - turn.wo - G.quietNm * NM)) {
          d.ask = { at: time, leg: k, id: o.id, name: o.ref.name };
          record?.event(time, 'note', `Master: "What is your cross-index deviation off ${o.ref.name}?"`);
        }
      } else {
        // In the turn: the next leg begins with her head near its course, or once past the turn's end.
        const nk = k + 1, next = r.legs[nk], b = r.waypoints[next.from];
        const along2 = (own.e - b.e) * next.ue + (own.n - b.n) * next.un;
        if (Math.abs(turnOf(own.heading, next.course)) <= G.newLegDeg || along2 >= (turn?.wo ?? 0) + 0.25 * NM) {
          d.leg = nk; d.phase = 'leg';
          const N = legRec(nk);
          N.began = time;
          N.set = linesOf(d.plan.lines, nk).length ? (d.radarHas(nk) ? { at: time } : false) : null;
          if (d.ask) d.ask = null;
          d.nextAsk = Math.max(d.nextAsk, time + 60);
        }
      }
    },

    /**
     * Her answer to the master: how far off the track she is (`nm`) and to which side (`side`: 'port',
     * 'stbd' or 'on'), by the index; judged against her cross-track error by the index then.
     */
    callOut(time, own, nm, side) {
      if (!d.on) return { why: 'No parallel indexing drill in this run.' };
      if (!d.ask) return { why: 'The master has not asked yet.' };
      const v = side === 'on' ? 0 : Number(nm);
      if (!Number.isFinite(v) || v < 0 || v > 5) return { why: 'Say how far off the track she is, in miles.' };
      const said = side === 'on' ? 0 : (side === 'stbd' ? 1 : -1) * v * NM;
      const o = d.plan.lines.find((x) => x.id === d.ask.id) ?? d.lineOf(d.ask.leg);
      const truth = o ? indexReading(o, own.e, own.n).xte : d.xteOn(d.ask.leg, own.e, own.n);
      const ok = Math.abs(said - truth) <= G.callNm * NM;
      const c = { at: d.ask.at, leg: d.ask.leg, id: d.ask.id, name: d.ask.name, answeredAt: time, said, truth, ok, missed: false };
      d.calls.push(c);
      record?.event(time, 'note', `Cross-index deviation off ${c.name}: ${xteWords(said)} (by the index ${xteWords(truth)}).`);
      d.ask = null;
      d.nextAsk = time + G.askEveryS;
      return { call: c, why: `${ok ? 'Right' : 'Not right'}: by the index she was ${xteWords(truth)}.` };
    },

    /** Moves the plan with a rebase of the frame (js/rebase.js `frameShift` T). */
    rebase(T) {
      const r = d.plan.route;
      if (!r) return;
      const P = (p) => ({ ...p, e: T.e(p.e), n: T.n(p.n) });
      const route = {
        ...r, waypoints: r.waypoints.map(P),
        turns: r.turns.map((t) => ({ ...t, start: P(t.start), end: P(t.end), centre: P(t.centre) })),
        elements: r.elements.map((el) => (el.type === 'leg' ? { ...el, a: P(el.a), b: P(el.b) } : el))
      };
      d.plan = { route, lines: d.plan.lines.map((o) => ({ ...o, ref: P(o.ref), line: { a: P(o.line.a), b: P(o.line.b) }, abeam: P(o.abeam), wo: o.wo ? P(o.wo) : null })) };
    }
  };

  function legRec(k) {
    if (!d.legs[k]) d.legs[k] = { leg: k, began: null, set: null, onS: 0, offS: 0, max: 0, maxAt: null, xte: 0, limit: d.plan.route?.legs[k]?.xtdM ?? null, wo: null };
    d.legs[k].limit = d.plan.route?.legs[k]?.xtdM ?? d.legs[k].limit;
    return d.legs[k];
  }
  function toTurn(time, text) {
    d.phase = 'turn';
    d.ask = null;
    if (text) record?.event(time, 'note', text);
  }

  if (d.on) d.setPlan(route, lines ?? autoIndexLines(route, refs, { guide: G }));
  return d;
}

/** A cross-track error (m, + starboard) in words. */
export function xteWords(m) {
  if (Math.abs(m) < 0.005 * NM) return 'on the track';
  return `${(Math.abs(m) / NM).toFixed(2)} NM to ${m > 0 ? 'starboard' : 'port'} of the track`;
}

/** A wheel-over against its planned position, in words. */
export function woWords(wo) {
  if (!wo || wo.missed) return 'not seen';
  const m = Math.round(Math.abs(wo.dM));
  return m < 10 ? 'at the planned position' : `${m} m ${wo.dM < 0 ? 'early' : 'late'}`;
}

/** The briefing's task for the drill. */
export function pindexTask(d) {
  if (!d?.on) return '';
  return 'The GNSS is lost: the ECDIS is on dead reckoning. Keep her on the planned track by parallel indexing: '
    + 'put the passage plan\'s index lines on the radar before each leg begins (PI, then PLAN; or set them by hand), '
    + 'keep each reference echo on its line, put the wheel over as the echo reaches the wheel-over mark, '
    + 'and say the cross-index deviation when the master asks (Parallel indexing panel).';
}

/** The debrief's rows. */
export function pindexRows(d, { over = false } = {}) {
  if (!d?.on) return [];
  const G = PINDEX_GUIDE;
  const mmss = (s) => `${Math.floor(s / 60)} min ${pad2(Math.round(s % 60))} s`;
  const legs = d.legs.filter((L) => L && L.onS > 0);
  const name = (k) => `leg ${k + 1}`;
  // Largest cross-track error by the index, against each leg's limit.
  const worst = legs.length ? legs.reduce((x, y) => ((y.limit ? y.max / y.limit : 0) > (x.limit ? x.max / x.limit : 0) ? y : x)) : null;
  const biggest = legs.length ? legs.reduce((x, y) => (y.max > x.max ? y : x)) : null;
  const breach = worst && worst.limit && worst.max > worst.limit ? worst : null;
  const on = legs.reduce((t, L) => t + L.onS, 0), off = legs.reduce((t, L) => t + L.offS, 0);
  const share = on > 0 ? off / on : 0;
  const wos = d.legs.filter((L) => L?.wo);
  const woOk = (L) => !L.wo.missed && Math.abs(L.wo.dM) <= G.woNm * NM;
  const sets = d.legs.filter((L) => L && L.set !== null && L.set !== undefined);
  const answered = d.calls.filter((c) => !c.missed), right = d.calls.filter((c) => c.ok);
  return [
    {
      id: 'pindex-xte', label: 'Largest cross-track error by the index (each leg\'s limit)',
      pass: biggest ? !breach : over ? false : null,
      value: !biggest ? 'No leg measured'
        : breach ? `${Math.round(breach.max)} m on ${name(breach.leg)} (limit ${breach.limit} m), ${xteWords(breach.xte)}`
          : `Largest ${Math.round(biggest.max)} m on ${name(biggest.leg)}, inside each leg's limit`,
      at: breach ? breach.maxAt : biggest?.maxAt ?? null
    },
    {
      id: 'pindex-off', label: `Time off the index line by more than ${G.offNm} NM (guide: under ${Math.round(G.offShare * 100)}% of the time on the legs)`,
      pass: on > 0 ? share <= G.offShare : over ? false : null,
      value: on > 0 ? `${mmss(off)} of ${mmss(on)} (${Math.round(share * 100)}%)` : 'No leg measured',
      at: null
    },
    {
      id: 'pindex-wo', label: `Each wheel-over within ${G.woNm} NM of the planned position, as the echo reached its mark`,
      pass: wos.length ? wos.every(woOk) : null,
      value: wos.length ? `${wos.filter(woOk).length} of ${wos.length}: ${wos.map((L) => `${L.wo.wop} ${woWords(L.wo)}`).join(', ')}` : 'No turn reached',
      at: wos.find((L) => !woOk(L))?.wo.at ?? wos[0]?.wo.at ?? null
    },
    {
      id: 'pindex-set', label: 'The leg\'s index lines on the radar before it began',
      pass: sets.length ? sets.every((L) => L.set) : over ? false : null,
      value: sets.length ? `${sets.filter((L) => L.set).length} of ${sets.length} legs${sets.some((L) => !L.set) ? `; not for ${sets.filter((L) => !L.set).map((L) => name(L.leg)).join(', ')}` : ''}` : 'No leg begun',
      at: sets.find((L) => !L.set)?.began ?? null
    },
    {
      id: 'pindex-call', label: `Cross-index deviation said when asked, within ${G.callNm} NM`,
      pass: d.calls.length ? right.length === d.calls.length : null,
      value: d.calls.length ? `${right.length} of ${d.calls.length} right${d.calls.length > answered.length ? `; ${d.calls.length - answered.length} not answered` : ''}` : 'Not asked',
      at: d.calls.find((c) => !c.ok)?.at ?? d.calls[0]?.at ?? null
    }
  ];
}
