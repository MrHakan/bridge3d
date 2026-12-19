/* Dover Strait — a loaded tanker bound north-east for the Sandettie deep-water route.
   Chart metres, east and north of Dover's chart origin. The run ends off the bank,
   not at the far end of the route. */
import { KN, NM, entity, mulberry32, spawnTow } from './colreg/sim-core.js';
import { insideRings } from './chart/grid.js';

// IMO SN.1/Circ.263, annex, Strait of Dover, positions (i)–(iv). The end lines
// coincide with two OSM separation_boundaries in data/areas/dover.json. Follow
// the separation line and zone edges between them, not straight chords across
// the bank. Clockwise from Sandettie SW (i). The arrows follow the NE lane.
const limits = [14728, 9178, 12544, 10124, 17537, 15940, 22530, 21749, 26092, 26851,
  29654, 31947, 37012, 25272, 31003, 22140, 24994, 19005, 21058, 13999];
const rings = [limits];
const RAD = Math.PI / 180, course = 37;
const ue = Math.sin(course * RAD), un = Math.cos(course * RAD);
const gateE = (limits[0] + limits[2]) / 2, gateN = (limits[1] + limits[3]) / 2;
const approach = 6.95 * NM, finish = 3.05 * NM;
// Along the exercise track from the middle of the SW gate, positive into the route.
const along = (e, n) => (e - gateE) * ue + (n - gateN) * un;
const across = (e, n) => (e - gateE) * un - (n - gateN) * ue;
const at = (m) => [gateE + m * ue, gateN + m * un];

export const DWR_BRIEF = 'North-east past the Dover–Dunkirk ferries into the deep-water route west of Sandettie Bank. Loaded Suezmax, 16.4 m draught. About 40 minutes at 15 kn. Solo only.';
export const DWR_OPTIONS = Object.freeze({ ship: 'tanker', loading: 'loaded', ais: 'required', mob: 'off', sar: 'off', pilot: 'off', anchor: 'off', berth: 'off', vts: 'off' });

/** A session copy: the cached Dover chart, traffic routes and ordinary SW run stay as they were. */
export function deepWaterArea(area) {
  const lane = area.chart.tss.lanes.find((l) => l.bound === 'north-east-bound');
  const deepWater = { limits, line: lane.line.slice(lane.line.indexOf(gateE)) };
  const tss = { ...area.chart.tss, deepWater };
  const [e, n] = at(-approach);
  const scenario = {
    ...area.scenario, tss, brief: DWR_BRIEF, routeDirection: 'dw',
    objective: 'Follow the north-eastbound lane into the DW limits at Sandettie SW. Finish 3 NM inside the route.',
    start: () => ({ e, n, heading: course, telegraph: 4 }),
    progress: (own) => Math.max(0, Math.min(1, (along(own.e, own.n) + approach) / (approach + finish))),
    done: (own) => along(own.e, own.n) >= finish && insideRings(rings, own.e, own.n)
  };
  return { ...area, label: 'Sandettie DW', scenario, chart: { ...area.chart, tss }, plannedTrack: [e, n, ...at(0), ...at(finish)] };
}

// This exercise's guides, not COLREG figures. Follow a crossing until clear and opening.
export const PASSAGE_GUIDE = Object.freeze({ outsideS: 10, gearM: 185, clearM: 1800 });
export const CBD_TASK = 'Constrained by her draught: we show three all-round reds in a vertical line by night and a black cylinder by day (Rule 28). Except for NUC and RAM vessels, others must avoid impeding us if circumstances admit (Rule 18(d)). We still navigate with particular caution.';

/** Meetings in metres from the gate. Never draw on the area's traffic generator. */
function crossings(rng, ferry) {
  // The Dover–Dunkirk leg between the lanes and off Calais: intersect it with our track.
  const a = ferry[2], b = ferry[3];
  const f = -across(...a) / (across(...b) - across(...a));
  const meet = along(...a) + f * (along(...b) - along(...a));
  const vary = (m) => m + Math.round(400 * rng() - 200);
  const speed = (kn) => kn * (0.9 + 0.2 * rng());
  const lead = (s) => s + Math.round(20 * rng() - 10);
  return [
    { id: 'ferry', label: 'Dover–Dunkirk ferry', meet, trigger: 1600, speedKn: 18 + 4 * rng(), leadS: lead(-30), ferry },
    { id: 'trawler', label: 'Trawler crossing the lane', meet: vary(-5400), trigger: 3400, speedKn: speed(3.5), leadS: lead(100), side: -1 },
    { id: 'tow', label: 'Tug and barge', meet: vary(650), trigger: 3700, speedKn: speed(6.5), leadS: lead(102), side: 1 },
    { id: 'yacht', label: 'Sailing yacht', meet: vary(4100), trigger: 2900, speedKn: speed(6), leadS: lead(65), side: -1 }
  ];
}

// Bring each into the traffic at speed. Aim at her present offset in the lane, not
// a fixed centre line. The ferry stays on her charted leg and can give way.
function send(w, own, ahead, traffic, rng) {
  const h = own.heading * RAD;
  const v = own.speed * Math.cos(h - course * RAD) + own.drift[0] * ue + own.drift[1] * un;
  if (v < 1 || ahead <= 0) return;
  const [e, n] = at(w.meet);
  const offset = across(own.e, own.n);
  let x, y;
  if (w.ferry) {
    const a = w.ferry[2], b = w.ferry[3], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    x = (b[0] - a[0]) / len; y = (b[1] - a[1]) / len;
  } else { x = -w.side * un; y = w.side * ue; }
  const shift = offset / (x * un - y * ue);
  const seconds = (ahead + shift * (x * ue + y * un)) / v - w.leadS;
  let back = Math.max(300, Math.min(5000, seconds * w.speedKn * KN)) - shift;
  // Do not materialise a ship on top of passing traffic. Move her back along her track.
  for (let i = 0; i < 8 && traffic.ships.some((t) => Math.hypot(t.e - e + back * x, t.n - n + back * y) < 450); i++) back += 250;
  const start = [e - back * x, n - back * y];
  const route = w.ferry ? [start, ...w.ferry.slice(3)] : [start, [e + x * (shift + 3500), n + y * (shift + 3500)]];
  let ship;
  if (w.id === 'tow') {
    ship = spawnTow({ rng }, traffic.add, route, 0, 'crossing', w.speedKn);
    w.barge = traffic.byId(ship.tow.barge);
  } else {
    const fishing = w.id === 'trawler';
    ship = traffic.add(entity(w.ferry ? 'ferry' : fishing ? 'trawler' : 'sailboat', rng, {
      L: w.ferry ? 180 + 35 * rng() : fishing ? 21 : 12,
      status: w.ferry ? 'underway' : fishing ? 'trawling' : 'sailing',
      route, speedKn: w.speedKn, yields: !!w.ferry
    }));
    if (fishing) ship.gear = { kind: 'trawl', length: 260 };
    // Already at sea: don't set the engine's `ferry` flag. It waits for a gap
    // at the slip before committing to the crossing, even if given way on.
  }
  ship.crossing = w.id;
  ship.holdsCourse = !w.ferry;
  w.ship = ship;
  w.heading = own.heading;
  w.closest = w.minKn = Infinity;
  w.gear = ship.gear || w.barge ? Infinity : null;
  w.alter = 0;
}

/** From own centre to the trawl astern, or to the whole tow from tug's stern to barge's stern. */
function gearDistance(own, s, barge) {
  const h = s.heading * RAD, x = Math.sin(h), y = Math.cos(h);
  const e = s.e - x * s.spec.L / 2, n = s.n - y * s.spec.L / 2;
  const dx = barge ? barge.e - Math.sin(barge.heading * RAD) * barge.spec.L / 2 - e : -x * s.gear.length;
  const dy = barge ? barge.n - Math.cos(barge.heading * RAD) * barge.spec.L / 2 - n : -y * s.gear.length;
  const t = Math.max(0, Math.min(1, ((own.e - e) * dx + (own.n - n) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(own.e - e - t * dx, own.n - n - t * dy);
}

// Right of each directed end line (i → ii and iii → iv). Don't count the approach.
const past = (i, e, n) => (e - limits[i]) * (limits[i + 3] - limits[i + 1]) > (n - limits[i + 1]) * (limits[i + 2] - limits[i]);

export function createDwr(seed, scenario, traffic, familiarise) {
  const rng = mulberry32(seed ^ 0xc205);
  const waves = familiarise ? [] : crossings(rng, scenario.ferryRoutes[1]);
  const log = {
    crossings: waves, outsideS: 0, outsideAt: null, onLeg: false,
    step(dt, own, time) {
      const { e, n } = own;
      if (past(0, e, n) && past(10, e, n)) {
        log.onLeg = true;
        if (!insideRings(rings, e, n)) { log.outsideS += dt; log.outsideAt ??= time; }
      }
      const m = along(e, n);
      for (let i = 0; i < waves.length; i++) {
        const w = waves[i], ahead = w.meet - m;
        if (!w.ship && ahead > 0 && ahead <= w.trigger) send(w, own, ahead, traffic, rng);
        const s = w.ship;
        if (!s || w.done || !s.alive) continue;
        const d = Math.hypot(e - s.e, n - s.n);
        if (d < w.closest) { w.closest = d; w.closestAt = time; }
        let clear = d;
        if (w.gear !== null) {
          clear = gearDistance(own, s, w.barge);
          if (clear < w.gear) { w.gear = clear; w.gearAt = time; }
        }
        const alter = (own.heading - w.heading + 540) % 360 - 180;
        if (Math.abs(alter) > Math.abs(w.alter)) w.alter = alter;
        w.minKn = Math.min(w.minKn, Math.abs(own.speed) / KN);
        const range = Math.min(clear, d);
        w.done = range > PASSAGE_GUIDE.clearM && range > w.last && (ahead < 0 || w.closest < PASSAGE_GUIDE.clearM);
        w.last = range;
      }
    }
  };
  return log;
}

export function dwrRows(log) {
  const rows = [{
    id: 'dw', label: `Deep-water route (exercise guide: at most ${PASSAGE_GUIDE.outsideS} s outside)`,
    pass: log.onLeg ? log.outsideS <= PASSAGE_GUIDE.outsideS : null,
    value: log.onLeg ? `${log.outsideS} s outside the DW limits` : 'Still on the approach', at: log.outsideAt
  }];
  for (const w of log.crossings) {
    if (!Number.isFinite(w.closest)) continue;
    const gear = w.gear !== null, kind = w.barge ? 'tow' : 'trawl';
    rows.push({
      id: `crossing-${w.id}`, label: w.label + (gear ? ` (exercise guide: keep ${PASSAGE_GUIDE.gearM} m off the ${kind})` : ''),
      pass: gear ? w.gear >= PASSAGE_GUIDE.gearM : null,
      value: `${w.ship.spec.name}: closest ${(w.closest / NM).toFixed(2)} NM` + (gear ? `, ${kind} ${Math.round(w.gear)} m` : '')
        + `; largest alteration ${Math.abs(w.alter).toFixed(1)}°${Math.abs(w.alter) < 0.05 ? '' : w.alter < 0 ? ' port' : ' starboard'}; lowest STW ${w.minKn.toFixed(1)} kn`,
      at: gear && w.gear < PASSAGE_GUIDE.gearM ? w.gearAt : w.closestAt
    });
  }
  return rows;
}
