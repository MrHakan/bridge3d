// The host's world (M15): the exercise's traffic, the trainees' ships in it, and the referee.
//
// The host runs the AI traffic for everyone. Each trainee's ship is in that traffic as a helmed vessel
// (colreg3d's `mode: 'helmed'`): her own station steers her and reports her pose (`b3d:own`); between
// reports the host dead-reckons her, and the traffic gives way to her by the rules as to own ship.
// When the instructor also takes a ship, the host's own session steps this traffic (`world.traffic`)
// with her as own ship; an instructor who only watches steps it with none.
import {
  KN, NM, SHIP_TYPES, colregEntryId, createOwnShip, createTraffic, entity, groundingPoints, makeShipSpec, maxRateOfTurn, mulberry32, shipsCollide
} from '../colreg/sim-core.js';
import { angleDelta, norm360 } from '../colreg/navigation.js';
import { OWN_SHIPS } from '../fleet.js';
import { loadingCondition, LOADINGS, RHO_SW } from '../keel.js';
import { staticData, transponderClass } from '../ais.js';
import { STEP } from '../sim.js';
import { encodePose, encodeShips, encodeSnap, seatId, seatOf } from './codec.js';
import { createWireFrame } from './frame.js';
import { createFlotsam, encodeFlotsam } from '../flotsam.js';
import { approach, isRaft } from '../sar-pyro.js';
import { BUBBLE_GUIDE, createBubbles } from './bubbles.js';
import { STALE_S } from './mirror.js';
import { createFleetAgents, referenceStart } from '../fleet-agents.js';
import { lightsLit } from '../daylight.js';

/** The seed of a seat's ship (her build and look): the same on the host and on her station. */
export const seatSpecSeed = (seed, seat) => (seed ^ 0x51f15e ^ Math.imul(seat + 1, 0x9e3779b1)) >>> 0;

const RAD = Math.PI / 180;

/** The referee's guide (the exercise's, not a rule): what a station's report may claim. */
export const REFEREE_GUIDE = Object.freeze({
  speedMargin: 1.15,       // × her full speed through the water
  driftMs: 3,              // m/s of current and leeway on top
  jumpFactor: 1.5,         // × the distance she could have run since her last report…
  jumpM: 30,               // …plus this
  strikes: 10,             // reports refused before the seat is the host's to steer
  leadS: 10                // the furthest a station's report may be ahead of the host's time (s)
});
/** Trainees' ships start this far apart, and this far from any other vessel. */
export const START_SPACING_M = 0.5 * NM;
/** The traffic's reach round a ship: sim-core retires a vessel 16 km off every ship sailing. */
const TRAFFIC_REACH_M = 16000;
/** On a sea whose frame moves (the Mediterranean) a ship starts offshore: no land this near her (m). */
export const OFFSHORE_M = NM;
/**
 * Target ships the instructor puts in the traffic (M15f): at most MAX_TARGETS at once, of these types,
 * placed at least TARGET_SPACING_M from every other vessel (START_SPACING_M from the people's ships, which
 * must have room to act). Each holds the course and speed she is given until the instructor changes them,
 * moves her or takes her out: a drill target, the rules never make her give way (only the traffic's own
 * last-moment action, close to another ship, can turn or slow her). Steered at the shore she stops short
 * of it. She leaves by herself once she is past every ship and more than 6 NM off.
 */
export const MAX_TARGETS = 8, TARGET_SPACING_M = 0.2 * NM;
export const TARGET_TYPES = Object.freeze(['container', 'bulk', 'tanker', 'coaster', 'ferry', 'tug', 'trawler', 'sailboat', 'motorboat']);
/**
 * The signals (lights and shapes, the AIS status) a target can show, by her type: her own first, then
 * not under command, restricted in her ability to manoeuvre, and constrained by her draught for a deep one.
 */
export const TARGET_SIGNALS = Object.freeze({
  container: ['underway', 'nuc', 'ram', 'cbd'], bulk: ['underway', 'nuc', 'ram', 'cbd'], tanker: ['underway', 'nuc', 'ram', 'cbd'],
  coaster: ['underway', 'nuc', 'ram'], ferry: ['underway', 'nuc', 'ram'], tug: ['underway', 'towing', 'nuc', 'ram'],
  trawler: ['trawling', 'fishing', 'nuc'], sailboat: ['sailing'], motorboat: ['underway', 'nuc']
});
const SIGNAL_LABELS = Object.freeze({
  underway: 'Under way', towing: 'Towing', trawling: 'Trawling', fishing: 'Fishing, not trawling', sailing: 'Sailing',
  nuc: 'Not under command (NUC)', ram: 'Restricted (RAM)', cbd: 'Constrained by draught (CBD)'
});
/** A target's signals as the instructor reads them. */
export const signalLabel = (status) => SIGNAL_LABELS[status] ?? status;
/** Not under command or restricted, a target makes no more than this (kn), as one in the traffic. */
export const TARGET_SLOW_KN = 5;
/** A target's top speed (kn): her type's fastest, and a little more; not under command or restricted, slow. */
export const targetMaxKn = (type, status) => (status === 'nuc' || status === 'ram' ? TARGET_SLOW_KN : Math.ceil((SHIP_TYPES[type]?.speed?.[1] ?? 0) * 1.25));
/** A target type as the instructor reads it. */
export const targetLabel = (type) => SHIP_TYPES[type]?.label ?? type;
/** A target's track runs this far ahead of her (m): she keeps on it the whole exercise. */
const TARGET_RUN_M = 60000;
/** A ship the host steers for her trainee keeps to the traffic lane she is in, at no more than this. */
export const BOT_MAX_KN = 10;
/** How far from a lane's centre line she may be for the host to take her along it (m). */
export const BOT_LANE_M = 1500;
/** Within this of a scheme's lane line a start must head with its flow (m). */
const LANE_M = 1200;

/** The nearest point of a polyline of [e, n] points: its index, the distance, and the direction on from it. */
function nearestOf(route, e, n) {
  let best = { i: -1, d: Infinity, heading: 0 };
  for (let i = 0; i < route.length; i++) {
    const d = Math.hypot(route[i][0] - e, route[i][1] - n);
    if (d < best.d) best = { i, d };
  }
  const a = route[Math.min(best.i, route.length - 2)], b = route[Math.min(best.i, route.length - 2) + 1];
  best.heading = norm360(Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD);
  return best;
}

/** The nearest lane line of a scheme (flat [e0, n0, e1, n1, …]) within `max` m: its flow there, or null. */
function laneFlow(tss, e, n, max) {
  let best = null;
  for (const { line } of tss?.lanes ?? []) {
    for (let k = 2; k < line.length; k += 2) {
      const ax = line[k - 2], ay = line[k - 1], ex = line[k] - ax, ey = line[k + 1] - ay, L2 = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, ((e - ax) * ex + (n - ay) * ey) / L2));
      const d = Math.hypot(e - ax - ex * t, n - ay - ey * t);
      if (d <= max && (!best || d < best.d)) best = { d, heading: norm360(Math.atan2(ex, ey) / RAD) };
    }
  }
  return best;
}

/**
 * The traffic retires a vessel on a route far from every trainee, and at her route's end: never a
 * seat's ship the host steers on one. Her `alive` reads true until she is helmed again.
 */
function keepAfloat(ship) {
  Object.defineProperty(ship, 'alive', { configurable: true, enumerable: true, get: () => true, set() {} });
}

/**
 * @param {object} p
 * @param {object} p.area the exercise area (js/areas)
 * @param {number} p.seed the exercise's seed
 * @param {string} [p.density] traffic density
 * @param {number} [p.drill] Imazu case
 * @param {string} [p.daylight] day, dusk or night, for the rafts' signals
 * @param {object} [p.seats] js/net/seats.js
 * @param {object} [p.frame] the wire's frame (js/net/frame.js): every position the stations are sent is
 *   in it, and every one they send; the world's own are in the host's frame
 */
export function createWorld({ area, seed, density = 'moderate', drill = 1, daylight = 'day', seats, frame = createWireFrame() }) {
  const scenario = area.scenario;
  // The instructor's drifting objects: afloat wherever it is not land.
  const flotsam = createFlotsam({ water: (e, n) => !scenario.isLand(e, n) });
  const rho = area.waterDensity ?? scenario.waterDensity ?? RHO_SW;
  // The traffic is placed for a ship at the area's start, as a single-ship exercise places it.
  const refSpec = makeShipSpec('container', mulberry32(seed ^ 0x51f15e), { L: OWN_SHIPS.container.L, name: 'Own ship' });
  const ref = createOwnShip(refSpec, scenario.start(refSpec));
  // Where the area has a fishing fleet out to the horizon (js/fleet-agents.js), its nearest craft join
  // the traffic round every seat's ship, instead of the traffic placing the fleet itself.
  const fleetOn = !!(scenario.fleet && scenario.fleetWater);
  // On a sea whose frame moves (the Mediterranean) the people's ships may be hundreds of miles apart:
  // the traffic is topped up round each bubble of them (js/net/bubbles.js), not round one ship.
  const bubbles = scenario.rebases ? createBubbles() : null;
  const props = {};
  if (fleetOn) props.fleetAgents = { value: true };
  if (bubbles) props.maintain = { value: maintainBubbles };
  const inner = createTraffic(Object.keys(props).length ? Object.create(scenario, props) : scenario, { seed, density, own: ref, drillCase: Number(drill) || 1 });
  // Every station draws the same fleet: clear of where the traffic is placed from, and of no ship in
  // particular (the stations do not know the traffic's ships as it begins).
  const agents = fleetOn ? createFleetAgents({ seed, water: scenario.fleetWater, density, keep: [referenceStart(scenario, seed)], localMid: area.chart?.mid ?? 412 }) : null;
  const seatShips = [];
  const aisRng = mulberry32((seed ^ 0xa15a15) >>> 0);
  // Its own stream: the traffic's draws (and so its geometry for a seed) are the same with targets or none.
  const targetRng = mulberry32((seed ^ 0x7a6e75) >>> 0);
  const targets = new Map();       // id → the instructor's target ship
  const localMid = area.chart?.mid ?? 271;
  const helmed = new Map();        // seat → ship in the traffic
  let host = null;                 // { seat, own } when the instructor has a ship
  const known = new Map();         // id → whether she lay still (anchored, moored) when the stations were told of her
  let rev = 0;
  const hits = new Set();          // collision pairs already judged

  const aisFor = (ship, rng = aisRng) => {
    const cls = transponderClass(ship.spec.type, ship.spec.L, rng);
    return cls ? staticData(ship, cls, rng, localMid) : null;
  };
  /** A trainee's ship carries class A under the local flag, with the seat's MMSI, call sign and name. */
  const seatAis = (ship, seat) => ({ ...staticData(ship, 'A', aisRng, localMid), mmsi: seat.mmsi, callsign: seat.call, name: seat.name });

  function specFor(seat) {
    const def = Object.hasOwn(OWN_SHIPS, seat.ship) ? OWN_SHIPS[seat.ship] : OWN_SHIPS.container;
    const spec = makeShipSpec(def.type, mulberry32(seatSpecSeed(seed, seat.seat)), { L: def.L, name: seat.name });
    spec.designT = spec.T;
    spec.T = Math.round(loadingCondition(spec, Object.hasOwn(LOADINGS, seat.loading) ? seat.loading : 'loaded', rho).mean * 100) / 100;
    return spec;
  }

  const humans = () => [...helmed.values(), ...(host ? [host.own] : [])];
  /** The people's ships still on their runs (a ship out lies stopped: no traffic is made for her). */
  const sailing = () => humans().filter((s) => seats.get(s.seat)?.state !== 'out');

  /**
   * The scenario's top-up (sim-core calls it every few seconds round `centre`, own ship or the first
   * helmed one), once for each bubble: round the bubble's own ship (`centre` where it is in it, else its
   * lowest seat's), counting only the vessels that are for that bubble, and seeing only the ships
   * within BUBBLE_GUIDE.interestOutM of it: the meetings a bubble staggers are its own (another's, far
   * off, would leave it no time to meet in), and a vessel keeps clear of every ship near where she is put,
   * the instructor's too. A vessel left far from every bubble (round a ship whose run is over) is no
   * bubble's to count. With nobody sailing, none is made.
   */
  function maintainBubbles(ctx, centre, add, ships) {
    const groups = bubbles.update(sailing());
    for (const s of ships) if (s.seat === undefined && s.alive !== false && !s.target) bubbles.assign(s);
    // The host's chart round each bubble (its own window of tiles: js/areas/med.js `want`), so its traffic
    // is put on the sea's real depths; a bubble gone gives its window up.
    for (const [id, owner] of windows) if (!groups.some((g) => g.id === id)) { area.basin?.release?.(owner); windows.delete(id); }
    for (const id of topped) if (!groups.some((g) => g.id === id)) topped.delete(id);
    const leadOf = (g) => (g.ships.includes(centre) ? centre : g.lead);
    if (area.basin?.want && area.latLon) {
      for (const g of groups) {
        if (!windows.has(g.id)) windows.set(g.id, {});
        const lead = leadOf(g);
        area.basin.want(...area.latLon(lead.e, lead.n), undefined, windows.get(g.id))?.catch?.(() => {});
      }
    }
    for (const g of groups) {
      const lead = leadOf(g);
      const within = (s) => g.ships.some((h) => Math.hypot(s.e - h.e, s.n - h.n) < BUBBLE_GUIDE.interestOutM);
      // Its own: the vessels within the traffic's reach of its ships (sim-core retires one 16 km off every
      // ship sailing), not those left round a ship whose run is over a little farther off.
      const mine = ships.filter((s) => s.cell === g.id && g.ships.some((h) => Math.hypot(s.e - h.e, s.n - h.n) < TRAFFIC_REACH_M));
      const near = ships.filter(within)
        .map((s) => (s.cell === g.id || s.seat !== undefined || s.meetAt === undefined ? s : { e: s.e, n: s.n, mode: s.mode, spec: s.spec }));
      // The instructor's ship is not among the traffic's: a vessel joins clear of her as of any helmed ship.
      if (host && within(host.own)) near.push({ e: host.own.e, n: host.own.n, mode: 'helmed', spec: host.own.spec });
      const put = (x) => { const s = add(x); if (s) { s.cell = g.id; mine.push(s); near.push(s); } return s; };
      // A new bubble with no traffic of its own has its sea at once, as a run's start has; then the top-up.
      const fresh = !topped.has(g.id) && !mine.length;
      topped.add(g.id);
      if (fresh && scenario.populate) scenario.populate.call(this, { ...ctx, ships: near }, lead, put);
      else scenario.maintain.call(this, { ...ctx, ships: near }, lead, put, mine);
    }
  }
  const windows = new Map();       // bubble id → the owner of its window of the host's chart tiles
  const topped = new Set();        // the bubbles whose traffic has been made
  const lastSent = new Map();      // id → the host step a traffic vessel was last in a snapshot
  const noticed = new Map();       // id → the host step a vessel never yet in one was first left out
  // A vessel unnamed this long (host steps, half the time a station keeps one unnamed) goes in whatever the budget.
  const OVERDUE_K = Math.round(STALE_S / 2 / STEP);
  const still = (s) => s.mode === 'anchored' || s.mode === 'moored';
  /** A ship as the stations know her: a trainee's under her seat's id, the instructor's as helmed; in the wire's frame. */
  const wire = (s) => frame.out(s.seat === undefined ? s : { ...s, id: seatId(s.seat), mode: 'helmed' });

  /**
   * Land, or (on a sea whose frame moves) off the chart: the chart's heights are clamped at its edge, so
   * a start there would be sampled as the edge's water.
   */
  const offChart = scenario.rebases && typeof area.covers === 'function' ? (e, n) => !area.covers(e, n) : () => false;
  const landAt = (e, n) => scenario.isLand(e, n) || offChart(e, n);
  /** Afloat with water under her keel, on the chart. */
  function afloatAt(spec, pose) {
    if (offChart(pose.e, pose.n)) return false;
    if (groundingPoints({ ...pose, spec }, landAt).length) return false;
    const depthAt = scenario.seabedAt ?? scenario.heightAt;
    return !(depthAt && -depthAt.call(scenario, pose.e, pose.n) < spec.T + 2);
  }
  /** Clear of every other vessel (but `self`) by `spacing` (m), and of the people's ships by `seats` (m). */
  const clearOf = (pose, spacing, self = null, seats = spacing) => {
    const off = (o, d) => o === self || o.alive === false || Math.hypot(o.e - pose.e, o.n - pose.n) >= d;
    return inner.ships.every((o) => off(o, spacing)) && humans().every((o) => off(o, seats));
  };
  /**
   * No land (nor the chart's edge) found within OFFSHORE_M of her: sampled on four rings out to that
   * distance, every 10° (some 320 m apart on the outer ring). A sample, not a proof: a rock smaller than
   * that between the samples may slip through.
   */
  const offshore = (pose) => {
    for (const k of [0.25, 0.5, 0.75, 1]) {
      const r = OFFSHORE_M * k;
      for (let b = 0; b < 360; b += 10) if (landAt(pose.e + Math.sin(b * RAD) * r, pose.n + Math.cos(b * RAD) * r)) return false;
    }
    return true;
  };
  /** Afloat with water under her keel, clear of every other vessel, and on a sea whose frame moves offshore too. */
  const clearAt = (spec, pose) => afloatAt(spec, pose) && clearOf(pose, START_SPACING_M) && (!scenario.rebases || offshore(pose));
  /**
   * On a sea whose frame moves, the ship a newcomer starts near once the fleet is under way (the
   * instructor's, or else the first trainee's still on her run): she joins her friends, not the voyage's
   * start, which they may have left hundreds of miles astern. Null elsewhere, or with no such ship.
   */
  function fleetLead() {
    if (!scenario.rebases) return null;
    if (host && seats.get(host.seat.seat)?.state !== 'out') return host.own;
    for (const [no, ship] of helmed) if (seats.get(no)?.state === 'human') return ship;
    return null;
  }
  /** A target's track from where she is, on `course` at `kn`. */
  function setTrack(s, course, kn) {
    const h = course * RAD;
    s.course = course;
    s.route = [[s.e, s.n], [s.e + Math.sin(h) * TARGET_RUN_M, s.n + Math.cos(h) * TARGET_RUN_M]];
    s.wp = 1;
    s.targetSpeed = s.cruiseSpeed = kn * KN;
    s.avoid = null;
  }
  /** A target's course (°) and speed (kn), or a word why not. */
  function targetOrder(type, course, kn, status) {
    if (!Number.isFinite(course) || course < 0 || course >= 360) return 'Give a course from 0 to 359°.';
    const max = targetMaxKn(type, status);
    if (!Number.isFinite(kn) || kn < 0 || kn > max) return `Give a speed from 0 to ${max} kn for her.`;
    return null;
  }

  /**
   * Where a seat's ship starts: the area's start, or back from it half a mile at a time (and half a mile
   * to either side, never into a lane against its flow), clear of every vessel and seat already placed.
   * Place the instructor's ship first (`setHostShip`), then each trainee's in turn. Null if the water
   * is full.
   */
  function startFor(spec) {
    const lead = fleetLead();
    // Beside her and astern, stopped: she sails on clear ahead of the newcomer. Where there is no room
    // there (she is in a narrow passage), the voyage's start.
    if (lead) return startNear(spec, { e: lead.e, n: lead.n, heading: lead.heading, speed: 0, telegraph: 0 }) ?? startNear(spec, scenario.start(spec));
    return startNear(spec, scenario.start(spec));
  }

  /** The first clear start astern of `base` and either side, a START_SPACING_M step at a time; or null. */
  function startNear(spec, base) {
    const h = base.heading * RAD;
    for (let k = 0; k <= 40; k++) {
      for (const side of k ? [0, 1, -1] : [0]) {
        const back = k * START_SPACING_M, across = side * START_SPACING_M;
        const pose = { ...base, e: base.e - Math.sin(h) * back + Math.cos(h) * across, n: base.n - Math.cos(h) * back - Math.sin(h) * across };
        const lane = side ? laneFlow(scenario.tss, pose.e, pose.n, LANE_M) : null;
        if (lane && Math.abs(angleDelta(base.heading, lane.heading)) > 90) continue;
        if (clearAt(spec, pose)) return pose;
      }
    }
    return null;
  }

  /** The lane a ship the host now steers keeps to: on with its flow from the nearest point, or null. */
  function laneFor(ship) {
    if (typeof scenario.chartLane !== 'function') return null;
    let best = null;
    for (const dir of ['north', 'south']) {
      const route = scenario.chartLane(dir, 0);
      if (route.length < 2) continue;
      const at = nearestOf(route, ship.e, ship.n);
      if (at.d > BOT_LANE_M || Math.abs(angleDelta(ship.heading, at.heading)) > 90) continue;
      if (!best || at.d < best.d) best = { route, wp: Math.min(at.i + 1, route.length - 1), d: at.d };
    }
    return best;
  }

  /** A seat's ship the host steered on a lane is helmed again (her trainee's, or lying stopped). */
  function toHelmed(ship) {
    if (ship.mode !== 'route') return;
    delete ship.alive;
    ship.alive = true;
    Object.assign(ship, { mode: 'helmed', route: null, avoid: null, rot: 0, drift: [0, 0] });
  }

  /** Dead-reckons a helmed ship by dt: her trainee's last report, or the host's bot, or stopped when out. */
  function reckon(ship, dt) {
    if (ship.mode !== 'helmed') return;   // on a lane: the traffic steers her
    const seat = seats.get(ship.seat);
    if (seat?.state === 'out') { ship.speed = 0; ship.rot = 0; return; }
    if (seat?.state === 'bot') ship.rot *= Math.max(0, 1 - dt / 20);
    ship.heading = norm360(ship.heading + (ship.rot ?? 0) * dt);
    const hd = ship.heading * RAD;
    ship.e += (Math.sin(hd) * ship.speed + (ship.drift?.[0] ?? 0)) * dt;
    ship.n += (Math.cos(hd) * ship.speed + (ship.drift?.[1] ?? 0)) * dt;
  }

  /** The traffic as the host's session (or the world alone) steps it. */
  const traffic = {
    ships: inner.ships,
    // Seat ids too: the host's verdicts name a trainee's ship by her seat's id.
    byId: (id) => helmed.get(seatOf(id)) ?? inner.byId(id),
    add: inner.add,
    remove: inner.remove,
    get time() { return inner.time; },
    step(dt, own = null, overtaking = null) {
      // (The wind and current where the instructor is: his ship's, or the shore's.)
      const env = (host?.own ?? own)?.env;
      flotsam.step(dt, { current: env?.current ?? scenario.current ?? null, windFrom: env?.windFrom ?? 0, windKn: env?.windKn ?? 0 });
      for (const ship of helmed.values()) reckon(ship, dt);
      for (const s of targets.values()) { s.held.e = s.e; s.held.n = s.n; }
      inner.step(dt, own, overtaking);
      // Only a trainee still at the helm triggers signals, not the instructor, bots or traffic.
      for (const raft of flotsam.list) {
        if (!isRaft(raft.kind) || raft.handAt != null || raft.smokeAt != null) continue;
        for (const ship of helmed.values()) {
          if (seats.get(ship.seat)?.state !== 'human') continue;
          approach(raft, inner.time, Math.hypot(ship.e - raft.e, ship.n - raft.n), lightsLit(daylight));
        }
      }
      if (agents) {
        // Tier A round every seat's ship, the instructor's too.
        seatShips.length = 0;
        for (const ship of helmed.values()) seatShips.push(ship);
        if (host) seatShips.push(host.own);
        agents.step(inner.time, seatShips, inner, dt);
      }
      // A target steered at the shore stops short of it, with no way on, until she is turned off it.
      for (const s of targets.values()) {
        if (s.alive === false || (s.e === s.held.e && s.n === s.held.n) || afloatAt(s.spec, s)) continue;
        s.e = s.held.e; s.n = s.held.n; s.speed = 0;
      }
      // A lane's end (the chart's edge): she lies stopped there.
      for (const ship of helmed.values()) {
        if (ship.mode !== 'route') continue;
        const end = ship.route[ship.route.length - 1];
        if (ship.wp === ship.route.length - 1 && Math.hypot(end[0] - ship.e, end[1] - ship.n) < Math.max(70, ship.spec.L * 0.7)) {
          toHelmed(ship);
          ship.speed = 0;
        }
      }
      // Every vessel's AIS particulars are the host's, so all stations see the same MMSI for her.
      for (const s of inner.ships) if (s.ais === undefined) s.ais = aisFor(s);
    }
  };
  for (const s of inner.ships) s.ais = aisFor(s);

  /**
   * The traffic a snapshot of `room` bytes has: the core's (within BUBBLE_GUIDE.coreM of a person's
   * ship, measured in the host's frame: the wire's may be hundreds of miles off and scaled) and any
   * vessel unnamed for OVERDUE_K steps, then the rest, the one longest unsent first. Each row costs its
   * JSON in the wire's frame and a comma.
   */
  function withinBudget(k, people, ai, room) {
    const near = (s) => people.reduce((d, h) => Math.min(d, Math.hypot(s.e - h.e, s.n - h.n)), Infinity);
    const cost = (s) => JSON.stringify([s.id, ...encodePose(frame.out(s))]).length + 1;
    for (const s of ai) if (!lastSent.has(s.id) && !noticed.has(s.id)) noticed.set(s.id, k);
    const all = ai.map((s) => ({ s, d: near(s), at: lastSent.get(s.id) ?? -1, since: lastSent.get(s.id) ?? noticed.get(s.id) }));
    const must = (x) => x.d <= BUBBLE_GUIDE.coreM || k - x.since >= OVERDUE_K;
    const core = all.filter(must).sort((a, b) => a.d - b.d);
    const rest = all.filter((x) => !must(x)).sort((a, b) => a.at - b.at || a.d - b.d);
    const out = [];
    for (const x of core) { out.push(x.s); room -= cost(x.s); }
    for (const x of rest) {
      const c = cost(x.s);
      if (c > room) continue;
      out.push(x.s);
      room -= c;
    }
    for (const s of out) { lastSent.set(s.id, k); noticed.delete(s.id); }
    for (const map of [lastSent, noticed]) {
      if (map.size > 2 * ai.length + 32) { const ids = new Set(ai.map((s) => s.id)); for (const id of map.keys()) if (!ids.has(id)) map.delete(id); }
    }
    return out;
  }

  /** A helmed ship's state as a take carries it (codec encodeCmd), in the wire's frame. */
  const stateOf = (ship) => frame.out({
    k: Math.round(inner.time / STEP), e: ship.e, n: ship.n, heading: ship.heading, speed: ship.speed, rot: ship.rot ?? 0,
    drift: [...(ship.drift ?? [0, 0])], telegraph: ship.controls?.telegraph ?? null
  });

  const world = {
    traffic,
    seats,
    /** The fishing fleet's agents, whose nearest the host puts in the traffic (null where there is none). */
    agents,
    get time() { return inner.time; },
    get rev() { return rev; },
    /** The wire's frame (js/net/frame.js). */
    frame,
    /** The room is closed: the host's chart gives up the bubbles' windows of tiles. */
    close() {
      for (const owner of windows.values()) area.basin?.release?.(owner);
      windows.clear();
    },
    /**
     * What the host's session carries into its new frame besides her own ship and the traffic's (sim.js
     * `rebase`): the seats' starts, the seats' and targets' ships wherever they are, and the reference ship.
     */
    rebaseRoots: () => [ref, seats.list, [...helmed.values()], [...targets.values()], seatShips, flotsam.list],
    /** The instructor's drifting objects (js/flotsam.js): the list itself, in the host's frame. */
    get flotsam() { return flotsam.list; },
    /** A drifting object in at (e, n): {ok, obj} or {ok: false, why}. Clear of every ship. */
    addObject(o) {
      const ships = [...inner.ships.filter((s) => s.alive !== false), ...(host ? [host.own] : [])];
      return flotsam.add(o ?? {}, ships);
    },
    removeObject: (id) => flotsam.remove(id),
    setHostShip(seat, own) {
      host = { seat, own };
      own.seat = seat.seat;
      own.ais = seatAis(own, seat);
    },
    /** The particulars and start of a seat's ship. */
    seatSpec: specFor,
    startFor,
    /** Puts a seat's ship in the traffic at `pose` ({e, n, heading, speed?}). */
    addSeat(seat, pose) {
      const spec = specFor(seat);
      const ship = createOwnShip(spec, { ...pose, telegraph: pose.telegraph ?? 0 });
      // The traffic gives her its own id; on the wire she is her seat's.
      Object.assign(ship, { seat: seat.seat, mode: 'helmed', status: 'underway', rot: 0, drift: [0, 0], net: { n: -1, t: inner.time, at: inner.time, strikes: 0 } });
      if (pose.speed !== undefined) ship.speed = pose.speed;
      ship.entryId = colregEntryId(spec, 'underway');
      ship.ais = seatAis(ship, seat);
      inner.add(ship);
      helmed.set(seat.seat, ship);
      return ship;
    },
    shipOf: (seat) => helmed.get(seat) ?? null,
    /** The instructor's target ships still in the exercise (one gone by herself is forgotten). */
    targets() {
      for (const [id, s] of targets) if (s.alive === false || inner.byId(id) !== s) targets.delete(id);
      return [...targets.values()];
    },
    /**
     * Puts a target ship in the traffic at (e, n) on `course` (°) at `kn`. Returns {ok, ship} or {ok: false,
     * why} (a sentence for the instructor).
     */
    addTarget({ type, e, n, course, kn, status }) {
      if (!TARGET_TYPES.includes(type)) return { ok: false, why: 'No such target type.' };
      status ??= TARGET_SIGNALS[type][0];
      if (!TARGET_SIGNALS[type].includes(status)) return { ok: false, why: `A ${targetLabel(type).toLowerCase()} does not show that.` };
      const why = targetOrder(type, course, kn, status);
      if (why) return { ok: false, why };
      if (world.targets().length >= MAX_TARGETS) return { ok: false, why: `At most ${MAX_TARGETS} targets at once: take one out first.` };
      if (!Number.isFinite(e) || !Number.isFinite(n)) return { ok: false, why: 'Choose a spot on the overview.' };
      const s = entity(type, targetRng, { status, mode: 'route', loop: 'once', route: [[e, n], [e, n + 1]], speedKn: kn, heading: course });
      if (!afloatAt(s.spec, s)) return { ok: false, why: 'Not there: that is land or water too shallow for her.' };
      if (!clearOf(s, TARGET_SPACING_M, null, START_SPACING_M)) return { ok: false, why: 'Not there: too close to another ship (0.5 NM from a trainee\'s, 0.2 NM from the rest).' };
      setTrack(s, course, kn);
      s.speed = s.targetSpeed;
      s.drill = true;      // holds her course and speed: she gives way to no one
      s.target = true;
      inner.add(s);
      s.ais = aisFor(s, targetRng);   // her own stream: the traffic's AIS draws are unchanged
      s.held = { e: s.e, n: s.n };
      targets.set(s.id, s);
      return { ok: true, ship: s };
    },
    /** A target on a new course (°) and speed (kn), from where she is; she turns and changes speed as a ship does. */
    steerTarget(id, { course, kn }) {
      const s = targets.get(id);
      if (!s || s.alive === false) return { ok: false, why: 'That target has left the exercise.' };
      const why = targetOrder(s.spec.type, course, kn, s.status);
      if (why) return { ok: false, why };
      setTrack(s, course, kn);
      return { ok: true, ship: s };
    },
    /** A target moved to (e, n), on the course and speed she had. */
    moveTarget(id, { e, n }) {
      const s = targets.get(id);
      if (!s || s.alive === false) return { ok: false, why: 'That target has left the exercise.' };
      if (!Number.isFinite(e) || !Number.isFinite(n)) return { ok: false, why: 'Choose a spot on the overview.' };
      const to = { e, n, heading: s.heading };
      if (!afloatAt(s.spec, to)) return { ok: false, why: 'Not there: that is land or water too shallow for her.' };
      if (!clearOf(to, TARGET_SPACING_M, s, START_SPACING_M)) return { ok: false, why: 'Not there: too close to another ship (0.5 NM from a trainee\'s, 0.2 NM from the rest).' };
      s.e = e; s.n = n;
      setTrack(s, s.course, s.cruiseSpeed / KN);
      return { ok: true, ship: s };
    },
    /**
     * The instructor moves a seat's ship (the instructor's own too) to `pose` ({e, n, heading, speed,
     * telegraph}): afloat there and clear of every other vessel, as a target is placed. `revive`: her run
     * was over (a respawn): her seat sails again, under way. Returns {ok, state} (the take's state for her
     * station; null for the instructor's own, moved on her own session) or {ok: false, why}.
     */
    moveSeat(seat, pose, { revive = false } = {}) {
      const ownShip = host?.seat === seat ? host.own : null;
      const ship = ownShip ?? helmed.get(seat.seat);
      if (!ship) return { ok: false, why: `${seat.name} is not in the exercise.` };
      if (![pose.e, pose.n, pose.heading].every(Number.isFinite)) return { ok: false, why: 'Choose a spot on the overview.' };
      if (!afloatAt(ship.spec, pose)) return { ok: false, why: 'Not there: that is land or water too shallow for her.' };
      if (!clearOf(pose, TARGET_SPACING_M, ship, START_SPACING_M)) return { ok: false, why: 'Not there: too close to another ship (0.5 NM from a trainee\'s, 0.2 NM from the rest).' };
      if (revive) {
        seat.state = 'human';
        ship.status = 'underway';
        ship.entryId = colregEntryId(ship.spec, 'underway');
      }
      if (ownShip) return { ok: true, state: null };
      Object.assign(ship, { e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed ?? ship.speed, rot: 0, drift: [0, 0] });
      if (Number.isInteger(pose.telegraph)) ship.telegraph = pose.telegraph;
      return { ok: true, state: world.take(seat) };
    },
    /** A target out of the exercise. */
    removeTarget(id) {
      if (!targets.has(id)) return false;
      targets.delete(id);
      return inner.remove(id);
    },
    /**
     * A station's report (decoded `b3d:own`) for its seat. Returns 'ok', 'stale' (an older report),
     * 'refused' (beyond what her ship can do: kept out) or 'bot' (refused too often: the seat is the
     * host's to steer from now).
     */
    report(seat, msg) {
      const ship = helmed.get(seat.seat);
      if (!ship || seat.state !== 'human' || ship.mode !== 'helmed') return 'stale';
      if (msg.n <= ship.net.n) return 'stale';
      const t = msg.k * STEP;
      // Her report is in the wire's frame: the referee judges it in the host's.
      const p = frame.in(msg.pose), g = REFEREE_GUIDE;
      const vmax = ship.spec.maxSpeedKn * KN * g.speedMargin;
      // Her station's time is her word: the host bounds it by its own (no report from far ahead of the
      // host, none older than the last taken) and by the host time gone since the last one.
      const timeOk = t <= inner.time + g.leadS && t >= ship.net.t;
      const since = Math.max(0, Math.min(t - ship.net.t, inner.time - ship.net.at + 2));
      const reach = (Math.max(Math.abs(ship.net.v ?? ship.speed), Math.abs(p.speed)) + g.driftMs) * since * g.jumpFactor + g.jumpM;
      const from = ship.net.fix ?? ship;
      // Under way, or at anchor and all but stopped: not under command and the like are the host's to say.
      const statusOk = p.status === 'underway' || (p.status === 'anchored' && Math.abs(p.speed) < 1);
      const ok = timeOk && statusOk && Math.abs(p.speed) <= vmax && Math.hypot(p.drift[0], p.drift[1]) <= g.driftMs && Math.hypot(p.e - from.e, p.n - from.n) <= reach;
      if (!ok) {
        // Nothing taken from her since the take: she never had it (it was lost), and reports from where
        // she was. The take again, not a strike.
        if (ship.net.took && ship.net.n === -1) return 'retake';
        ship.net.strikes++;
        if (ship.net.strikes >= g.strikes) { seats.release(seat.peer, { refused: true }); world.bot(seat); return 'bot'; }
        return 'refused';
      }
      ship.net.n = msg.n;
      ship.net.t = t;
      ship.net.at = inner.time;
      ship.net.v = p.speed;
      ship.net.fix = { e: p.e, n: p.n };
      Object.assign(ship, { e: p.e, n: p.n, heading: p.heading, speed: p.speed, rot: p.rot, drift: p.drift });
      if (ship.status !== p.status) { ship.status = p.status; ship.entryId = colregEntryId(ship.spec, p.status); }
      ship.controls = msg.controls;
      // Her report is of station time `t`, behind the host's or ahead of it: carried on (or back) to now.
      const ahead = inner.time - t;
      if (ahead !== 0 && ahead < 10) reckon(ship, ahead);
      return 'ok';
    },
    /**
     * Her trainee has gone: the host steers her ship. In a traffic lane she keeps to it with the flow at
     * no more than BOT_MAX_KN, and gives way by the rules as the traffic does; elsewhere she holds her
     * course and speed.
     */
    bot(seat) {
      const ship = helmed.get(seat.seat);
      if (!ship || ship.mode !== 'helmed') return ship ?? null;
      const lane = laneFor(ship);
      if (!lane) return ship;
      const v = Math.min(Math.max(ship.speed, 0), BOT_MAX_KN * KN);
      Object.assign(ship, {
        mode: 'route', route: lane.route, wp: lane.wp, loop: 'once', routeKey: 'bot', dwell: 0, waitUntil: 0, avoid: null,
        speed: v, targetSpeed: v, cruiseSpeed: v, rotMax: maxRateOfTurn(ship.spec.L) * 0.7, slowZone: null, yields: false, rot: 0, drift: [0, 0]
      });
      keepAfloat(ship);
      return ship;
    },
    /**
     * A trainee takes the seat's ship as the host has her now (her own back, or a newcomer's): helmed
     * again, her referee's count started afresh. Returns her state for `b3d:cmd` take.
     */
    take(seat) {
      const ship = helmed.get(seat.seat);
      if (!ship) return null;
      toHelmed(ship);
      ship.net = { n: -1, t: -Infinity, at: inner.time, strikes: 0, took: true };
      return stateOf(ship);
    },
    /** The take's state again (as the host has her now), for a station that never had it. */
    takeState(seat) {
      const ship = helmed.get(seat.seat);
      return ship && ship.mode === 'helmed' ? stateOf(ship) : null;
    },
    /** Whether her station has sent nothing the host took since the take. */
    awaitingTake(seat) {
      const ship = helmed.get(seat.seat);
      return !!ship && ship.mode === 'helmed' && !!ship.net?.took && ship.net.n === -1;
    },
    /**
     * The snapshot at host step `k`. With a budget (`bytes`, its JSON's length: the relays'), the traffic
     * within BUBBLE_GUIDE.coreM of a person's ship always, nearest first, and the rest as the budget
     * allows, the one longest unsent first: each is named every few snapshots, and none in an encounter
     * is ever left out. `t`: the host's own clock it was sent at (js/net/session.js).
     */
    snapshot(k, w, p, { bytes = Infinity, t } = {}) {
      const rows = [];
      for (const ship of helmed.values()) rows.push(wire(ship));
      if (host) rows.push(wire(host.own));
      // A seat's ship the host steers on a lane is still hers: among the seats' rows, never the traffic's.
      let ai = inner.ships.filter((s) => s.seat === undefined && s.alive !== false && s.mode !== 'helmed' && s.mode !== 'anchored' && s.mode !== 'moored');
      const o = flotsam.list.length ? encodeFlotsam(flotsam.list.map(frame.out)) : undefined;
      if (Number.isFinite(bytes)) ai = withinBudget(k, humans(), ai, bytes - JSON.stringify(encodeSnap({ k, w, p, r: rev, t, humans: rows, ai: [], o })).length);
      return encodeSnap({ k, w, p, r: rev, t, humans: rows, ai: ai.map(frame.out), o });
    },
    /** The bubbles of the people's ships as the traffic was last topped up (null where there are none). */
    get bubbles() { return bubbles; },
    /** Every vessel the stations should know, as ships (the host's own ship under her seat id). */
    all() {
      const list = inner.ships.filter((s) => s.alive !== false).map(wire);
      if (host) list.push(wire(host.own));
      return list;
    },
    /** Steps the world when the instructor only watches (her own ship's session steps it otherwise). */
    step(dt) { traffic.step(dt, null); },
    /**
     * What changed in the list since the last call (null for nothing), as a `b3d:ships` message. A
     * vessel that weighs anchor (or comes to one) goes as gone and added again: the stations place a
     * still vessel from the list, and move one under way on the snapshots.
     */
    shipsDelta() {
      const list = world.all();
      const ids = new Set(list.map((s) => s.id));
      const turned = list.filter((s) => known.has(s.id) && known.get(s.id) !== still(s));
      const add = [...list.filter((s) => !known.has(s.id)), ...turned];
      const del = [...[...known.keys()].filter((id) => !ids.has(id)), ...turned.map((s) => s.id)];
      if (!add.length && !del.length) return null;
      for (const s of add) known.set(s.id, still(s));
      for (const id of del) if (!ids.has(id)) known.delete(id);
      rev++;
      return encodeShips({ r: rev, add, del });
    },
    /**
     * The whole list at the present revision, for a station that joins or missed one: the ships every
     * station has been told of (one added since comes to all of them in the next delta).
     */
    shipsFull() {
      return encodeShips({ r: rev, full: true, add: world.all().filter((s) => known.has(s.id)) });
    },
    /**
     * Collisions the host judges for every seat's ship (the trainees' and the instructor's): with the
     * traffic and with each other. Each pair once. Returns [{seat, with, text}], one per seat hit.
     */
    collisions() {
      const out = [];
      const others = [...inner.ships, ...(host ? [host.own] : [])];
      for (const ship of humans()) {
        const seat = seats.get(ship.seat);
        if (!seat || seat.state === 'out') continue;
        for (const o of others) {
          if (o === ship || o.alive === false) continue;
          const a = wire(ship).id, b = wire(o).id;
          const key = a < b ? `${a}:${b}` : `${b}:${a}`;
          if (hits.has(key)) continue;
          if (Math.abs(o.e - ship.e) > 600 || Math.abs(o.n - ship.n) > 600) continue;
          if (!shipsCollide(ship, o)) continue;
          hits.add(key);
          out.push({ seat: seat.seat, with: b, text: `Collision with ${o.spec.name}.` });
          const os = o.seat !== undefined ? seats.get(o.seat) : null;
          if (os && os.state !== 'out') out.push({ seat: os.seat, with: a, text: `Collision with ${ship.spec.name}.` });
        }
      }
      return out;
    },
    /** A seat's run is over: her ship lies stopped where she is, not under command. */
    out(seat) {
      seats.out(seat.seat);
      const ship = helmed.get(seat.seat) ?? (host?.seat === seat ? host.own : null);
      if (ship) toHelmed(ship);
      if (ship) { ship.speed = 0; ship.rot = 0; ship.drift = [0, 0]; ship.status = 'nuc'; ship.entryId = colregEntryId(ship.spec, 'nuc'); }
    }
  };
  // Revision 0 is the traffic as the world begins; every ship after it comes to all stations in a delta.
  for (const s of world.all()) known.set(s.id, still(s));
  return world;
}
