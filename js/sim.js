/* ==========================================================================
   Bridge 3D — Simulation session (no DOM)
   --------------------------------------------------------------------------
   Own ship and traffic run on colreg3d's models (sim-core) in fixed 0.25 s
   steps; the display loop asks for `advance(frameDt)` and reads the state.
   ========================================================================== */

import {
  KN, NM, TELEGRAPH, RUDDER_MAX, telegraphEntry, makeShipSpec, createOwnShip, stepOwnShip, createTraffic, mulberry32, shipName, entity,
  colregEntryId, overGround, groundVelocity, groundingPoints, shipsCollide, closestApproach
} from './colreg/sim-core.js';
import { norm360 } from './colreg/navigation.js';
import { OWN_SHIPS } from './fleet.js';
import { markWarnings } from './chart/iala.js';
import { TOWER_RADIUS } from './chart/geo.js';
import { insideRings } from './chart/grid.js';
import { laneRoute } from './route.js';
import { loadingCondition, keelClearance, RHO_SW, KEEL_GUIDE } from './keel.js';
import { createWindage } from './windage.js';
import { createFenders, FENDER_GUIDE } from './fenders.js';
import { createTugs } from './tugs.js';
import { createBerthing, berthStart } from './berthing.js';
import { berthTakes, dredgedAt, PORT_UKC } from './berths.js';
import { createMmg, mmgApplies } from './mmg.js';
import { createAis, NAV_STATUS } from './ais.js';
import { deepWaterArea, createDwr, DWR_OPTIONS } from './dwr.js';
import { izmitArea, izmitPassageId, izmitBridgeTask } from './areas/izmit.js';
import { suezArea, suezPassageId, suezBridgeTask, createCanalWatch, DUST_WEATHER, CANAL_TARGET_GUIDE } from './areas/suez.js';
import { TARGET_GUIDE } from './targets.js';
import { createTracker, radarPlots, fuseTargets, TT_GUIDE } from './arpa.js';
import { createRecorder } from './exercise.js';
import { createSteering } from './steering.js';
import { createFaults } from './faults.js';
import { createSteerTest } from './steer-test.js';
import { createHandover } from './handover.js';
import { createCompassCheck } from './compass-error.js';
import { createCelestialDrill, eyeHeight } from './celestial-drill.js';
import { createEmergency } from './emergency.js';
import { GALE, STORM } from './sea-waves.js';
import { createHeavyWeather, heavyDrill, HEAVY_START } from './heavy-weather.js';
import { createCyclone, CYCLONE_GUIDE } from './cyclone.js';
import { createSeaTrials, steadyAhead, TRIALS_GUIDE } from './sea-trials.js';
import { createEmergencySteering } from './emergency-steering.js';
import { createIdentifyDrill, identifyMix } from './identify.js';
import { createSignalLog, straitBends, SIGNALS_AREAS, SIGNALS_GUIDE } from './signals.js';
// Parallel indexing (js/pindex.js): the passage plan's index lines kept on the radar with the GNSS lost.
import { createPindexDrill, indexReferences, PINDEX_DRILL_AREAS } from './pindex.js';
// Coastal navigation: fixing her by bearings and radar ranges (js/coastal.js).
import { createCoastal, coastalObjects, COASTAL_AREAS } from './coastal.js';
import { formatLat, formatLon } from './chart/geo.js';
import { createBankWatch } from './bank.js';
import { createEncounterLog, trackEncounters, recordCollision, overtakingView } from './colreg/debrief.js';
import { safeDistance } from './colreg/domain.js';
import { createVisibility, createFogLog, FOG_GUIDE } from './fog.js';
import { createMob } from './mob.js';
import { createSarDrill } from './sar-drill.js';
import { createPilot, PILOT_GUIDE } from './pilot.js';
import { createHeli, heliOptions, rendezvous } from './heli.js';
import { createAnchors, pickBerth, ANCHOR_GUIDE, BERTH_DEPTH, BERTH_SEARCH_NM } from './anchor.js';
import { createSounder, transducers, draughtAt } from './sounder.js';
import { createSatC } from './gmdss/satc.js';
import { createNavtex, hazardAhead, lightAhead, medServiceKey, NAVTEX_GUIDE } from './gmdss/navtex.js';
import { createFlotsamWatch, createAisSarts, cellAt, FLOTSAM_KINDS } from './flotsam.js';
import { medWatch, medWaters } from './gmdss/med-services.js';
import { createVts, vtsChannel } from './vts.js';
import { createFleetRules } from './fleet-rules.js';
import { createFleetAgents, referenceStart, AGENT_GUIDE } from './fleet-agents.js';
import { createDsc } from './gmdss/dsc.js';
import { createTide, TIDE_PERIOD_S } from './tide.js';
import { frameShift } from './chart/geo.js';
import { rebaseFrame, shiftDeep, REBASE_GUIDE } from './rebase.js';
import { createDaylight, duskPlace, lightsLit, DAYLIGHTS } from './daylight.js';

export const STEP = 0.25;
export const WARPS = Object.freeze([1, 2, 4, 8, 16]);
const CYCLONE_WARPS = Object.freeze([...WARPS, 32, 72]);
export const TRACK_INTERVAL = 10;       // s between past-track points
/** Helm changes on one side within this time of the last are one order (s of the trainee's time, so scaled by the time warp); the exercise's guide. */
export const ORDER_SETTLE_S = 1;
export const TRACK_POINTS = 1080;       // three hours

export const VISIBILITY = Object.freeze({
  // nm: meteorological visibility for light ranges (js/chart/lights.js); fog planes for the 3D view.
  clear: { label: 'Clear', nm: 15, fogNear: 1500, fogFar: 14000, restricted: false, haze: 0 },
  haze: { label: 'Haze — about 2 nm', nm: 2, fogNear: 500, fogFar: 4800, restricted: true, haze: 0.6 },
  fog: { label: 'Fog — about 0.3 nm', nm: 0.3, fogNear: 30, fogFar: 750, restricted: true, haze: 1 },
  // Clear at the start; a fog bank closes in to `bank` during the run (js/fog.js).
  bank: { label: 'Fog bank closing in', brief: 'Clear at first; fog expected', nm: 15, fogNear: 1500, fogFar: 14000, restricted: false, haze: 0, bank: 'fog' }
});
export const SEA_STATES = Object.freeze({
  calm: { label: 'Calm', chop: 0.35, clouds: 0.2, windKn: 6 },
  moderate: { label: 'Moderate', chop: 1, clouds: 0.45, windKn: 16 },
  rough: { label: 'Rough', chop: 2, clouds: 0.8, windKn: 28 },
  'very-rough': { label: 'Gale · 35 kn', chop: 2.5, clouds: 0.9, windKn: GALE },
  high: { label: 'Storm · 48 kn', chop: 3, clouds: 1, windKn: STORM }
});
/**
 * Rain: its intensity (0…1) for the radar's rain clutter and the ARPA's plots, and the visibility it allows
 * (the exercise's figures). Heavy rain restricts visibility, as Rule 3(l) counts heavy rainstorms.
 */
export const PRECIP = Object.freeze({
  none: { label: 'None', name: 'None', rain: 0 },
  rain: { label: 'Rain — about 3 nm', name: 'Rain', rain: 0.5, nm: 3, fogNear: 600, fogFar: 6500, haze: 0.35 },
  heavy: { label: 'Heavy rain — about 0.8 nm', name: 'Heavy rain', rain: 1, nm: 0.8, fogNear: 150, fogFar: 2000, haze: 0.8 }
});
export const DENSITIES = Object.freeze(['light', 'moderate', 'heavy']);
/** The exercise's guide (not a COLREG or IMO figure): the run ends after this long off the chart (s). */
/** offChartS: off the chart this long ends the run (s). laneM: this far from a lane line is inside the
 *  traffic scheme (m), as the chart areas' lane rule takes it (js/areas/areas.js). Guide. */
export const AREA_GUIDE = Object.freeze({ offChartS: 180, laneM: 1200 });
/** The ends of a run the instructor can put her back from, at a start (a multiplayer respawn). */
export const RESPAWN_KINDS = Object.freeze(['collision', 'grounding', 'left']);
/** The pilot boat's water: this deep (m) and more, this far (m) off land and shallows (a launch's draught and room). */
export const PILOT_BOAT_DEPTH_M = 3, PILOT_BOAT_CLEAR_M = 30;
/** The sea area's name in the NAVTEX messages. */
const NAVTEX_WATERS = Object.freeze({ istanbul: 'ISTANBUL STRAIT', canakkale: 'CANAKKALE STRAIT', gibraltar: 'GIBRALTAR STRAIT', singapore: 'SINGAPORE STRAIT', dover: 'DOVER STRAIT', zhoushan: 'EAST CHINA SEA OFF ZHOUSHAN', izmit: 'GULF OF IZMIT', suez: 'SUEZ CANAL', imazu: 'SEA AREA EAST OF THE STRAIT', ocean: 'OPEN SEA SOUTH OF THE STRAIT' });
export const SESSION_DEFAULTS = Object.freeze({ ship: 'container', density: 'moderate', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', drill: 1, loading: 'loaded', mob: 'off', sar: 'off', dwr: 'off', pilot: 'off', heli: 'off', anchor: 'off', berth: 'off', sounder: 'off', steer: 'off', emsteer: 'off', handover: 'off', compass: 'off', celestial: 'off', trials: 'off', satc: 'off', navtex: 'off', dsc: 'off', vts: 'off', identify: 'off', heavyweather: 'off', hull: 'steering', cyclone: 'off', signals: 'off', coastal: 'off', emergency: 'off' });
/** How her own ship answers the helm and the engine: the steering model (js/colreg/sim-core.js), or hull, screw and
 *  rudder forces (js/mmg.js) for ships of MMG_MIN_L and over (smaller craft keep the steering model). */
export const HULL_MODELS = Object.freeze({ steering: 'Steering model: how she answers the helm, as she does on the poster', mmg: 'MMG: hull, screw and rudder forces, with drift in a turn (ships of 80 m and over)' });
/** The man overboard drill: off, or someone goes over the side during the run (js/mob.js). */
export const MOB_DRILLS = Object.freeze({ off: 'Off', drill: 'On: someone goes over the side during the run' });
/** The anchoring drill: off (the anchors are still there to use), or bring her up in a berth (js/anchor.js). */
export const ANCHOR_DRILLS = Object.freeze({ off: 'Off', drill: 'On: anchor in a berth' });
/** Who carries AIS: vessels as the exercise fits them, or nobody (radar only). */
export const AIS_FITS = Object.freeze({ required: 'Carried as required', none: 'None (radar only)' });

const RAD = Math.PI / 180;

/** Distance (m) from (e, n) to a flat polyline. */
function nearLine(line, e, n) {
  let d = Infinity;
  for (let k = 2; k < line.length; k += 2) {
    const ax = line[k - 2], ay = line[k - 1], ex = line[k] - ax, ey = line[k + 1] - ay, L2 = ex * ex + ey * ey || 1;
    const t = Math.min(1, Math.max(0, ((e - ax) * ex + (n - ay) * ey) / L2));
    d = Math.min(d, Math.hypot(e - ax - ex * t, n - ay - ey * t));
  }
  return d;
}

/**
 * The reported container beside the passage plan the exercise loads (`laneRoute`): to port of the
 * leg where that is clear of the separation line and zones and in deep water, else to starboard.
 * Far enough off that a berth of the guide's 150 m (hull to box) stays inside the leg's XTD limit,
 * near enough that holding the plan passes it inside that berth.
 */
function besideRoute(area, scenario, own, p, seed) {
  const chart = area.chart, route = laneRoute(area, own, { direction: scenario.routeDirection ?? 'north' });
  let foot = null, ue = 0, un = 1, xtd = 110, best = Infinity;
  for (const leg of route?.legs ?? []) {
    const a = route.waypoints[leg.from];
    const t = Math.min(leg.length, Math.max(0, (p.e - a.e) * leg.ue + (p.n - a.n) * leg.un));
    const fe = a.e + leg.ue * t, fn = a.n + leg.un * t, d = Math.hypot(p.e - fe, p.n - fn);
    if (d < best) { best = d; foot = { e: fe, n: fn }; ue = leg.ue; un = leg.un; xtd = leg.xtdM; }
  }
  if (!foot) {
    ue = Math.sin(own.heading * RAD); un = Math.cos(own.heading * RAD);
    const a = (p.e - own.e) * ue + (p.n - own.n) * un;
    foot = { e: own.e + ue * a, n: own.n + un * a };
  }
  const B = own.spec.B ?? own.spec.L * 0.16, need = NAVTEX_GUIDE.clearM + B / 2 + 4;
  const off = Math.min(need - 30, Math.max(95 + mulberry32((seed ^ 0xb0c5) >>> 0)() * 20, need - xtd + 8));
  const seps = chart.tss?.lines ?? [], zones = chart.tss?.zones ?? [];
  for (const side of [1, -1]) {
    // Port of the line is its left: (-un, ue).
    const q = { e: foot.e - un * off * side, n: foot.n + ue * off * side };
    if (scenario.isLand(q.e, q.n) || !(area.depthAt(q.e, q.n) > own.spec.T + 4)) continue;
    if (seps.some((l) => nearLine(l, q.e, q.n) < 60) || zones.some((z) => insideRings([z], q.e, q.n) || nearLine([...z, z[0], z[1]], q.e, q.n) < 60)) continue;
    return q;
  }
  return p;
}

/** A position at sea on the chart, 5 to 18 km from her: where the SAR message puts the casualty. */
function seaPositionNear(area, scenario, own, seed) {
  const r = mulberry32((seed ^ 0x5a7) >>> 0);
  for (let i = 0; i < 600; i++) {
    const b = r() * 2 * Math.PI, d = 5000 + r() * 13000;
    const e = own.e + Math.sin(b) * d, n = own.n + Math.cos(b) * d;
    if (!area.covers(e, n) || scenario.isLand(e, n) || !(area.depthAt(e, n) > 20)) continue;
    const [lat, lon] = area.projection.toLatLon(e, n);
    return { lat, lon };
  }
  return null;
}
const distance = (a, b) => Math.hypot(a.e - b.e, a.n - b.n);

/** A visibility as rain leaves it: no farther than the rain allows (a fog thicker than the rain keeps its own). */
export function inRain(def, precip) {
  if (!def || !precip?.nm || def.nm <= precip.nm) return def;
  return {
    ...def, label: precip.label, ...(def.bank ? { brief: `${precip.label}; fog expected` } : {}), nm: precip.nm,
    fogNear: Math.min(def.fogNear, precip.fogNear), fogFar: Math.min(def.fogFar, precip.fogFar),
    haze: Math.max(def.haze, precip.haze), restricted: def.restricted || precip.nm < FOG_GUIDE.restrictedNm
  };
}

/** A fog bank's visibility at this point of its approach, capped by the rain where the rain is thicker. */
function capRain(v, precip) {
  if (!precip?.nm || v.nm <= precip.nm) return;
  v.nm = precip.nm;
  v.fogNear = Math.min(v.fogNear, precip.fogNear);
  v.fogFar = Math.min(v.fogFar, precip.fogFar);
  v.haze = Math.max(v.haze, precip.haze);
  v.restricted = precip.nm < FOG_GUIDE.restrictedNm;
  v.label = v.progress > 0 ? precip.label : `${precip.label}; fog expected`;
}

/** The weather's set-up ids, each with its table. */
const WEATHER_IDS = [['visibility', VISIBILITY], ['sea', SEA_STATES], ['precip', PRECIP]];

// A growing or dying wind sea: take the state nearest its equivalent wind.
const seas = Object.keys(SEA_STATES);
export function seaForWind(kn) {
  return seas.reduce((a, b) => Math.abs(SEA_STATES[a].windKn - kn) < Math.abs(SEA_STATES[b].windKn - kn) ? a : b);
}

/** Height of the ship's highest point above the waterline (m): an estimate from her dimensions. */
export const airDraught = (spec) => spec.air ?? Math.max(6, spec.D - spec.T + Math.min(45, spec.L * 0.2));

/** Least distance between segments p1–p2 and q1–q2. */
export function segmentGap(ax, ay, bx, by, cx, cy, dx, dy) {
  const cross = (ux, uy, vx, vy) => ux * vy - uy * vx;
  const d1 = cross(bx - ax, by - ay, cx - ax, cy - ay), d2 = cross(bx - ax, by - ay, dx - ax, dy - ay);
  const d3 = cross(dx - cx, dy - cy, ax - cx, ay - cy), d4 = cross(dx - cx, dy - cy, bx - cx, by - cy);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
  const toSeg = (px, py, x0, y0, x1, y1) => {
    const ex = x1 - x0, ey = y1 - y0, L2 = ex * ex + ey * ey || 1;
    const t = Math.min(1, Math.max(0, ((px - x0) * ex + (py - y0) * ey) / L2));
    return Math.hypot(px - x0 - ex * t, py - y0 - ey * t);
  };
  return Math.min(toSeg(ax, ay, cx, cy, dx, dy), toSeg(bx, by, cx, cy, dx, dy), toSeg(cx, cy, ax, ay, bx, by), toSeg(dx, dy, ax, ay, bx, by));
}

/**
 * @param {{scenario, id:string, label:string}} area from areas.js
 * @param {{ship?:string, density?:string, visibility?:string, sea?:string, seed?:number}} opts
 */
export function createSession(area, opts = {}) {
  const o = { ...SESSION_DEFAULTS, ...opts };
  // In a multiplayer exercise her ship and its loading are her seat's (js/net), and there is no
  // familiarisation run.
  if (o.net?.seat) Object.assign(o, { ship: o.net.seat.ship, loading: o.net.seat.loading, familiarise: false });
  // An unknown weather id falls back to the default, here and for setWeather after it.
  for (const [k, table] of WEATHER_IDS) if (!Object.hasOwn(table, o[k])) o[k] = SESSION_DEFAULTS[k];
  if (!Object.hasOwn(HULL_MODELS, o.hull)) o.hull = SESSION_DEFAULTS.hull;
  if (!DAYLIGHTS.includes(o.daylight)) o.daylight = 'day';
  const seed = (o.seed ?? (Math.random() * 2 ** 31)) >>> 0;
  // Only one drill panel. Decide before moving the chart or setting the weather.
  const solo = !o.net && !o.familiarise;
  const heavyweatherDrill = heavyDrill(area.id, o);
  if (heavyweatherDrill) Object.assign(o, HEAVY_START);
  else o.heavyweather = 'off';
  const cycloneDrill = solo && !heavyweatherDrill && area.id === 'ocean' && ['atlantic', 'pacific'].includes(o.cyclone)
    && o.steer !== 'test' && o.heli !== 'drill' && o.compass !== 'sun' && o.trials !== 'on'
    && !['sun', 'stars'].includes(o.celestial) && o.emsteer !== 'drill' && o.handover !== 'on' && o.identify !== 'on';
  const cyclone = cycloneDrill ? createCyclone(o.cyclone, seed, new Date(o.date0 ?? Date.now()), o.daylight === 'night') : null;
  if (cyclone) {
    // Her warnings are at the synoptic hours, 0000 or 1200 UTC: day or night there, no dusk.
    if (o.daylight === 'dusk') o.daylight = 'day';
    area = { ...area, projection: cyclone.projection, chart: { ...area.chart, origin: cyclone.origin } };
    Object.assign(o, { visibility: 'clear', precip: 'none', sea: seaForWind(cyclone.seaKn), satc: 'off', navtex: 'off', mob: 'off', sar: 'off', anchor: 'off', pilot: 'off' });
  } else o.cyclone = 'off';
  const freePanel = solo && !cyclone && !heavyweatherDrill;
  const heli = freePanel && o.heli === 'drill';
  if (heli) Object.assign(o, heliOptions(o.ship));
  else o.heli = 'off';
  const dwr = !o.net && area.id === 'dover' && o.dwr === 'drill';
  if (dwr) {
    Object.assign(o, DWR_OPTIONS);
    area = deepWaterArea(area);
  } else o.dwr = 'off';
  // ── Gulf of Izmit: the passage's own start, plan and end (js/areas/izmit.js); the passage in for a shared exercise ──
  if (area.id === 'izmit') {
    o.passage = izmitPassageId(o.passage, o.net);
    area = izmitArea(area, o.passage);
  } else if (area.id !== 'suez') delete o.passage;
  // ── end Gulf of Izmit ──
  // ── Suez Canal: the transit's own start, plan, convoys and end (js/areas/suez.js); the first for a shared exercise ──
  if (area.id === 'suez') {
    o.passage = suezPassageId(o.passage, o.net);
    area = suezArea(area, o.passage);
    // The dust transit's weather: a rough sea's wind, gusting (below), and the visibility closed in.
    if (area.scenario.voyage?.dust) Object.assign(o, { sea: DUST_WEATHER.sea, visibility: DUST_WEATHER.visibility, precip: 'none' });
  }
  // ── end Suez Canal ──
  const scenario = area.scenario;
  const shipDef = Object.hasOwn(OWN_SHIPS, o.ship) ? OWN_SHIPS[o.ship] : OWN_SHIPS.container;
  const precip = PRECIP[o.precip] ?? PRECIP.none;
  // The visibility of a set-up id in this rain, with a fog bank's approach counted from `from` (s).
  let visFrom = 0;
  const visibilityOf = (id, p, from) => {
    const def = VISIBILITY[id] ?? VISIBILITY.clear, to = VISIBILITY[def.bank];
    if (!to) return createVisibility(inRain(def, p), null, seed, from);
    // A fog bank closes on its own curve, and the rain caps it wherever the rain is the thicker.
    const v = createVisibility(def, to, seed, from), fog = v.step;
    v.step = (time) => fog(time) && (capRain(v, p), true);
    capRain(v, p);
    return v;
  };
  // A multiplayer exercise (js/net): the traffic is the host's (`net.traffic`: the host's world, or a
  // station's mirror of it), and own ship is the seat's, with its name, its build and its start.
  const net = o.net ?? null;
  // A station's fog bank closes in on the host's clock: from where its visibility began (`net.visFrom`,
  // her own time), else from the host's time 0.
  visFrom = net?.visFrom ?? -(net?.t0 ?? 0);
  const spec = makeShipSpec(shipDef.type, mulberry32(net?.specSeed ?? (seed ^ 0x51f15e)), { L: shipDef.L, name: net?.name ?? 'Own ship' });
  // The loading condition sets her draughts in this area's water before the ship is built,
  // so handling, air draught and the keel all see the same ship.
  const keel = loadingCondition(spec, o.loading, area.waterDensity ?? scenario.waterDensity ?? RHO_SW);
  spec.designT = spec.T;
  spec.T = Math.round(keel.mean * 100) / 100;
  // On a shared sea whose frame moves (js/net/frame.js) the host's positions are in the room's frame:
  // hers, from her start on, in her own.
  net?.frame?.follow(area.projection);
  // The berthing drill (js/berthing.js): the area's berth, if it takes her, and her start on the way in
  // to it, at dead slow. One drill a run: the berthing drill is the run's.
  const berthDrill = o.berth === 'drill' && !heavyweatherDrill && !net && !o.familiarise;
  const berthOf = berthDrill ? area.chart?.berths?.[0] ?? null : null;
  let berthFrom = null, berthNote = null;
  if (berthOf) {
    const takes = berthTakes(berthOf, { L: spec.L, draught: spec.T });
    if (takes.ok) berthFrom = berthStart(berthOf, (e, n) => (scenario.seabedAt ?? scenario.heightAt).call(scenario, e, n), spec.T);
    berthNote = !takes.ok ? `${berthOf.name} does not take her: ${takes.why}. No berthing drill in this run.`
      : !berthFrom ? `No way in to ${berthOf.name} with her draught. No berthing drill in this run.` : null;
  } else if (berthDrill) berthNote = `No berth on the ${area.label} chart. No berthing drill in this run.`;
  if (berthFrom) Object.assign(o, { mob: 'off', anchor: 'off', sar: 'off', pilot: 'off', steer: 'off', emsteer: 'off', handover: 'off', compass: 'off', celestial: 'off', trials: 'off', identify: 'off', signals: 'off', coastal: 'off' });
  // The steering gear test (js/steer-test.js): solo, and she lies stopped for it.
  const steerDrill = freePanel && o.steer === 'test' && !heli;
  // Taking over the watch (js/handover.js): solo, under way; her start is as handed over, but for the one
  // thing that may not agree.
  // The compass error by the sun (js/compass-error.js): solo; it sets the run's time for the sun. By the sun's
  // amplitude at sunrise or sunset, or by Polaris at night, it takes the standard compass's error too.
  const compassDrill = freePanel && (o.compass === 'sun' || o.compass === 'amplitude' || o.compass === 'polaris');
  // Sea trials (js/sea-trials.js): solo, at full ahead with nobody about, in calm water.
  const trialsDrill = freePanel && o.trials === 'on' && !steerDrill && !heli && !compassDrill;
  // Celestial navigation (js/celestial-drill.js): solo, under way; it sets the run's time for the sky.
  const celestialDrill = freePanel && (o.celestial === 'sun' || o.celestial === 'stars') && !steerDrill && !heli && !compassDrill && !trialsDrill;
  // The emergency steering drill (js/emergency-steering.js): solo, under way (not with the steering gear test);
  // its panel is the run's one drill panel (not with the compass error, the sea trials, celestial navigation or the handover).
  const emsteerDrill = freePanel && o.emsteer === 'drill' && !steerDrill && !heli && !compassDrill && !trialsDrill && !celestialDrill && o.handover !== 'on';
  const handover = createHandover({ drill: freePanel && o.handover === 'on' && !steerDrill && !heli && !compassDrill && !celestialDrill && !trialsDrill, night: lightsLit(o.daylight), rng: mulberry32((seed ^ 0x4a7d0) >>> 0) });
  // Identifying the vessels in sight (js/identify.js): solo, with the traffic; its panel is the run's one drill
  // panel (not with the compass error, the sea trials, celestial navigation, emergency steering or the handover).
  const identifyDrill = freePanel && o.identify === 'on' && !steerDrill && !heli && !compassDrill && !trialsDrill && !celestialDrill && !emsteerDrill && !handover.drill;
  // Manoeuvring and warning signals (js/signals.js): solo, in a narrow strait with the traffic; its panel is the
  // run's one drill panel (not with the compass error, the sea trials, celestial navigation, emergency steering,
  // the handover or identify).
  const signalsDrill = freePanel && o.signals === 'drill' && SIGNALS_AREAS.includes(area.id) && !!scenario.axis && !steerDrill && !heli && !compassDrill && !trialsDrill && !celestialDrill && !emsteerDrill && !handover.drill && !identifyDrill;
  // Parallel indexing (js/pindex.js): solo, under way on a strait passage's plan; its panel is the run's one
  // drill panel (not with the steering gear test, the compass error, the sea trials, celestial navigation,
  // emergency steering, the handover or Identify).
  const pindexDrill = freePanel && o.pindex === 'drill' && PINDEX_DRILL_AREAS.includes(area.id) && !berthFrom && !steerDrill && !heli && !compassDrill && !trialsDrill && !celestialDrill && !emsteerDrill && !handover.drill && !identifyDrill && !signalsDrill;
  // ── Coastal navigation (js/coastal.js): solo, in a strait with charted lights and landmarks; its panel is the
  // run's one drill panel (not with the steering gear test, the compass error, the sea trials, celestial
  // navigation, emergency steering, the handover or Identify).
  const coastalDrill = freePanel && o.coastal === 'drill' && COASTAL_AREAS.includes(area.id) && !steerDrill && !heli && !compassDrill && !trialsDrill && !celestialDrill && !emsteerDrill && !handover.drill && !identifyDrill && !signalsDrill && !pindexDrill;
  // ── (end coastal navigation)
  // Fire or flooding takes the remaining solo panel. Keep the VHF clear of scripted DSC traffic.
  const emergencyDrill = freePanel && ['fire', 'flooding'].includes(o.emergency) && !berthFrom && !dwr && !steerDrill && !heli && !compassDrill && !trialsDrill && !celestialDrill && !emsteerDrill && !handover.drill && !identifyDrill && !signalsDrill && !pindexDrill && !coastalDrill;
  if (emergencyDrill) Object.assign(o, { mob: 'off', sar: 'off', anchor: 'off', pilot: 'off', dsc: 'off' });
  else o.emergency = 'off';
  const start = net?.start ? (net.frame?.in(net.start) ?? net.start) : berthFrom ?? scenario.start(spec);
  const own = createOwnShip(spec, heavyweatherDrill ? { ...start, telegraph: 4 } : steerDrill || cyclone ? { ...start, telegraph: 0 } : trialsDrill ? { ...start, telegraph: TRIALS_GUIDE.ahead } : heli ? { ...start, telegraph: 2 } : handover.start(start));
  own.id = -1;
  own.status = dwr ? 'cbd' : 'underway';
  if (dwr) own.underwayStatus = own.status;
  own.entryId = colregEntryId(spec, own.status);
  // The tide where the area has one (the Dover Strait): springs or neaps and the time of HW from the
  // seed, on the host's clock in a multiplayer run. Its stream scales and turns the scenario's current,
  // and the height of tide is added to the charted depths (to chart datum) under her keel.
  const tideClock = { t: net?.t0 ?? 0 };
  // Her light, and with it the hour the run begins (UTC): at dusk the sun's own.
  const [duskLat, duskLon] = o.daylight === 'dusk' ? duskPlace(area, own, net) : [0, 0];
  const daylight = createDaylight(o.daylight, { date0: net?.date0 ?? o.date0 ?? undefined, lat: duskLat, lon: duskLon });
  const tide = scenario.tide ? (() => {
    const r = mulberry32(seed ^ 0x71de);
    return createTide(scenario.tide, { range: r() < 0.5 ? 'springs' : 'neaps', hwS: Math.round((2 * r() - 1) * TIDE_PERIOD_S / 2), utc0: daylight.utc0 });
  })() : null;
  const charted = (e, n) => (scenario.seabedAt ?? scenario.heightAt).call(scenario, e, n);
  const seabed = tide ? (e, n) => { const h = charted(e, n); return h < 0 ? h - tide.height(tideClock.t) : h; } : charted;
  own.env = {
    current: tide ? (e, n) => { const [ce, cn] = scenario.current(e, n), k = -tide.stream(tideClock.t); return [ce * k, cn * k]; } : scenario.current ?? null,
    windFrom: scenario.voyage?.dust ? DUST_WEATHER.windFrom : Math.round(mulberry32(seed ^ 0x3d1)() * 36) * 10 % 360,
    windKn: SEA_STATES[o.sea]?.windKn ?? 0,
    // The steering model's own leeway only at anchor (js/anchor.js models the rest there); under way
    // js/windage.js puts the wind and the stream's shear on her as forces.
    leeway: false,
    depthAt: seabed,
    isLand: (e, n) => scenario.isLand(e, n)
  };
  const rv = heli ? rendezvous(own, area) : null;
  // The trial ground has no wind on her at all, as on her poster's (js/poster.js): not even her own way's.
  const windOn = scenario.leeway !== false && !trialsDrill;
  const windage = createWindage(spec, keel);
  // Her hull model (HULL_MODELS); `trial` makes a fresh one for a trial on a copy of her (the poster, the
  // stopping distance).
  const mmg = o.hull === 'mmg' && mmgApplies(spec) ? createMmg(spec, keel) : null;
  const hull = { model: mmg ? 'mmg' : 'steering', mmg, trial: mmg ? () => createMmg(spec, keel).step : null };
  // Sea trials: no wind, and her approach run done before the run starts (her test speed, steady).
  if (trialsDrill) { own.env.windKn = 0; steadyAhead(own, mmg ? mmg.step : stepOwnShip); }
  if (cyclone) {
    own.env.windKn = cyclone.now.kn; own.env.windFrom = cyclone.now.from;
    cyclone.maxSea = SEA_STATES[o.sea];
  }
  // The fenders of the area's berths against her (js/fenders.js): her mass across, with the water that moves with her.
  const fenders = createFenders(area.chart?.berths, spec, mmg ? mmg.coefficients.m + mmg.coefficients.my : keel.disp * 1000 * 1.8);
  // The tugs that may work on her (js/tugs.js), none until they are sent (`tugs.assign`).
  const tugs = createTugs(spec, keel.disp, { now: () => s.time });
  // A towline's pull from the multiplayer host (js/net/towline.js): a trainee's tug's line, at either end.
  let towF = null;
  // The fishing fleet out to the horizon (js/fleet-agents.js): its nearest vessels join the traffic as
  // she closes them, instead of the traffic placing the fleet round her itself. In a multiplayer
  // exercise the host's traffic takes them in (js/net/world.js); each station draws the same fleet on
  // the host's clock and leaves out those.
  const agentsOn = !!(scenario.fleet && scenario.fleetWater && !o.familiarise);
  const traffic = net?.traffic ?? createTraffic(agentsOn ? Object.create(scenario, { fleetAgents: { value: true } }) : scenario, { seed, density: o.density, own, drillCase: Number(o.drill) || 1 });
  // ── Suez Canal: the convoys' timetable runs on the traffic's clock (js/areas/suez.js) ──
  const convoys = scenario.convoyState?.(traffic.ships);
  if (convoys) convoys.clock = () => traffic.time;
  // ── end Suez Canal ──
  const agents = agentsOn ? createFleetAgents({
    seed, water: scenario.fleetWater, density: o.density, cap: o.fleetCap ?? AGENT_GUIDE.caps.desktop, localMid: area.chart?.mid ?? 412,
    // The host's fleet, on every station alike (js/net/world.js).
    keep: net ? [referenceStart(scenario, seed)] : [[own.e, own.n]], remote: !!net,
    // No craft of the fleet starts on a ship of the traffic.
    avoid: net ? [] : traffic.ships.map((t) => ({ e: t.e, n: t.n, L: t.spec.L }))
  }) : null;
  /** The fleet's clock: the host's time on a multiplayer station. */
  const fleetT0 = net?.t0 ?? 0;
  agents?.step(fleetT0, own, traffic, 1);
  // Familiarisation: the same ship in the same waters, with nobody else about and nothing scored.
  if (o.familiarise && !net) { traffic.ships.length = 0; traffic.step = () => {}; }
  // Sea trials: the sea to herself.
  if (trialsDrill || cyclone) { traffic.ships.length = 0; traffic.step = () => {}; }
  // Identifying the vessels in sight: a few of the statuses an examiner asks about join the traffic round her.
  if (identifyDrill) {
    identifyMix(traffic, own, {
      rng: mulberry32((seed ^ 0x1de47) >>> 0), isLand: (e, n) => scenario.isLand(e, n), depthAt: seabed,
      density: o.density, restricted: !!VISIBILITY[o.visibility]?.restricted
    });
  }
  // Two ships in sight under one name would read as one on AIS and in the alerts: a newcomer
  // whose name is taken gets another (the shared traffic draws names from a short list).
  const named = new WeakSet(), nameRng = mulberry32(seed ^ 0x5a3e);
  const nameShips = () => {
    // The host names every ship in a multiplayer exercise, the same on every station.
    if (net) return;
    let taken = null;
    for (const t of traffic.ships) {
      if (named.has(t)) continue;
      named.add(t);
      taken ??= new Set(traffic.ships.filter((x) => x !== t && named.has(x)).map((x) => x.spec.name));
      for (let k = 0; taken.has(t.spec.name) && k < 12; k++) t.spec.name = shipName(t.spec.type, nameRng);
      if (taken.has(t.spec.name)) t.spec.name += ` ${2 + Math.floor(nameRng() * 8)}`;
      taken.add(t.spec.name);
    }
  };
  nameShips();
  // Own ship's AIS receiver and radar target tracking, on simulation time.
  const ais = createAis({ seed, fit: o.ais === 'none' ? 'none' : 'required', localMid: area.chart?.mid ?? 271 });
  const tt = createTracker();
  const plotRng = mulberry32(seed ^ 0x7a7);
  const marks = [...(area.chart?.buoys ?? []), ...(area.chart?.beacons ?? [])].map((b) => ({ e: b.e, n: b.n, height: 4, id: 'mark' }));

  const s = {
    cyclone, warps: cyclone ? CYCLONE_WARPS : WARPS,
    /** The fishing fleet's two tiers (js/fleet-agents.js), where the area has one; else null. */
    agents,
    seed, area, scenario, own, traffic, options: o, shipLabel: shipDef.label, ais, tt, plots: [], scanClock: 0, radarTx: true, keel, windage, hull, fenders, tugs, tow: [],
    dwr: dwr ? createDwr(seed, scenario, traffic, o.familiarise) : null,
    /** The VTS's shore seat (a multiplayer exercise's, js/net/vts-seat.js): no ship of her own to steer. */
    shore: !!net?.shore,
    // The frame every position is in (js/chart/geo.js): the area's, until a passage moves it with her
    // (js/rebase.js). `frameRev` counts the moves; `onRebase` are told of each with its map.
    projection: area.projection, frameRev: 0, onRebase: [],
    // The tide (js/tide.js) and its clock, where the area has one.
    tide, tideClock,
    time: 0, acc: 0, warpIndex: 0, paused: false, result: null, familiarise: !!o.familiarise,
    // The replay's samples and events, and the encounter log for the debrief (colreg3d's rubric).
    record: createRecorder(), encounters: createEncounterLog(), encounterClock: 0,
    // A change of mode: what the old mode was given is noted first, then the new one's baseline.
    steering: createSteering(own, { beforeMode: () => noteTraineeOrders(), onMode: (mode) => baseline(mode), onOrder: () => noteTraineeOrders() }),
    // A station that joins a multiplayer exercise under way starts its run at the host's time `net.t0`:
    // a fog bank closes on the host's clock, the same for every ship.
    vis: visibilityOf(o.visibility, precip, visFrom),
    sea: SEA_STATES[o.sea] ?? SEA_STATES.moderate,
    // The rain (0 none, 0.5 rain, 1 heavy rain): the radar's rain clutter and the ARPA's plots.
    // `rev` counts changes of weather in the run, for the views to redraw.
    weather: { precip: PRECIP[o.precip] ? o.precip : 'none', rain: precip.rain, label: precip.name, rev: 0 },
    track: [], trackClock: 0, ukc: null, warnings: [], warnClock: 0,
    stats: { distance: 0, closest: Infinity, closestAt: null, closestName: '', minUkc: Infinity, minNet: Infinity, minNetAt: null, minMargin: Infinity, minMarginGuide: null },
    seabed,
    /** Advance by real elapsed seconds × warp; returns the number of steps run. */
    advance(frameDt) {
      if (s.paused || s.result) return 0;
      s.acc += frameDt * s.warps[s.warpIndex];
      let steps = 0;
      while (s.acc >= STEP && steps < 64) {
        stepOnce(STEP);
        s.acc -= STEP;
        steps++;
        if (s.result) break;
      }
      if (steps >= 64) s.acc = 0;
      return steps;
    },
    step: (dt = STEP) => stepOnce(dt),
    /**
     * A change of weather in the run (an instructor's inject): any of `visibility`, `sea` and `precip`, by
     * the set-up's ids. A new visibility starts now (a fog bank its approach); a change of sea or rain, or
     * the same visibility named again, keeps a fog bank where it is (`fresh`: it starts again from
     * `visFrom`). `quiet`: not an inject (a run's weather as it began), so not in her record. Returns
     * false, changing nothing, for an unknown id or once the run has a result.
     */
    setWeather(patch = {}, { visFrom: from, fresh = false, quiet = false } = {}) {
      if (s.result) return false;
      const next = { visibility: o.visibility, sea: o.sea, precip: (cellBase?.weather ?? s.weather).precip, ...patch };
      if (!WEATHER_IDS.every(([k, table]) => Object.hasOwn(table, next[k]))) return false;
      const newVisibility = next.visibility !== o.visibility || fresh;
      Object.assign(o, next);
      const p = PRECIP[next.precip];
      if (newVisibility) visFrom = Number.isFinite(from) ? from : s.time;
      s.vis = visibilityOf(next.visibility, p, visFrom);
      s.vis.step(s.time);
      wasRestricted = s.vis.restricted;
      // In a weather cell: its weather again over the new, at the next step.
      cellBase = null; s.cell = null;
      s.sea = SEA_STATES[next.sea];
      own.env.windKn = s.sea.windKn;
      s.heavyweather?.weather();
      s.anchors?.setSea(next.sea);
      s.weather = { precip: next.precip, rain: p.rain, label: p.name, rev: s.weather.rev + 1 };
      if (!s.familiarise && !quiet) s.record.event(s.time, 'note', `Weather changed: ${s.vis.label}; sea ${s.sea.label.toLowerCase()}; ${p.rain > 0 ? p.name.toLowerCase() : 'no rain'}.`);
      return true;
    },
    /** A helm order: in NFU or on the autopilot it takes over in hand steering, as a helm override does. */
    setHelm(deg) {
      if (s.result) return;
      if (s.steering.mode !== 'hand') s.steering.setMode('hand');
      own.helm = Math.max(-RUDDER_MAX, Math.min(RUDDER_MAX, Math.round(deg)));
      noteTraineeOrders();
    },
    setTelegraph(order) {
      if (s.result) return;
      own.telegraph = Math.max(TELEGRAPH[0].order, Math.min(TELEGRAPH[TELEGRAPH.length - 1].order, order));
      noteTraineeOrders();
    },
    setThruster(v) { if (s.result) return; own.thruster = Math.max(-1, Math.min(1, v)); },
    /**
     * A towline's pull on her ({ X, Y, N } in her frame, N and N·m) as the multiplayer host has it, and the
     * lines she has (js/net/towline.js); null, no pull.
     */
    setTow(f, lines = []) {
      towF = f && [f.X, f.Y, f.N].every(Number.isFinite) ? { X: f.X, Y: f.Y, N: f.N } : null;
      s.tow = Array.isArray(lines) ? lines : [];
    },
    /** Own ship's fog signal programme: 'off', 'way' (making way) or 'stopped' (js/fog.js). */
    setFogProgramme(id) { if (!s.result) s.fog.setProgramme(id, s.time); },
    /** One blast on the whistle: 'P' prolonged or 'S' short. */
    whistle(kind = 'P') { if (!s.result) s.fog.whistle(kind === 'S' ? 'S' : 'P', s.time); },
    /** A whole whistle signal ('PSPS', …), blast by blast (js/signals.js). */
    whistleSignal(pattern) { if (!s.result && /^[PS]{1,8}$/.test(pattern)) for (const k of pattern) s.fog.whistle(k, s.time); },
    /** Her manoeuvring light with the whistle (Rule 34(b)): only a ship fitted with one (js/signals.js). */
    setManoeuvringLight(on) { s.signals.ownLight = !!on && own.spec.L >= SIGNALS_GUIDE.lightFromL; return s.signals.ownLight; },
    setWarp(i) { if (s.result) return; s.warpIndex = Math.max(0, Math.min(s.warps.length - 1, i)); },
    /** Sensor values as the ECDIS would receive them. */
    sensors() {
      const [cog, sog] = overGround(own);
      const [ce, cn] = own.env.current?.(own.e, own.n) ?? [0, 0];
      return {
        hdg: norm360(own.heading + (own.gyroErr ?? 0)), cog, sog: sog / KN, stw: own.speed / KN, rot: (own.rot ?? 0) * 60,
        aisNav: NAV_STATUS[own.status]?.[0] ?? 15,
        rudder: own.rudder ?? 0, helm: own.helm ?? 0, telegraph: own.telegraph, engine: own.engine ?? 0,
        engineOrder: telegraphEntry(own.telegraph).frac, steerMode: s.steering.mode, setHeading: s.steering.setHeading,
        depth: area.covers?.(own.e, own.n) === false ? null : -seabed(own.e, own.n), ukc: s.ukc?.ukc ?? null,
        squat: s.ukc?.squat ?? null, heel: s.ukc?.heel.total ?? null, draftFwd: keel.fwd, draftAft: keel.aft,
        set: norm360(Math.atan2(ce, cn) * 180 / Math.PI), drift: Math.hypot(ce, cn) / KN,
        windFrom: own.env.windFrom, windKn: own.env.windKn
      };
    },
    /** Own ship's position and motion over the ground (COG deg, SOG m/s), for target data. */
    ownNow() {
      const [cog, sog] = overGround(own);
      return { e: own.e, n: own.n, cog, sog };
    },
    /** What own ship's sensors report: AIS targets and radar tracks, dead-reckoned to now. */
    /** The CPA/TCPA guide the target alarms use now: the canal's while she is inside the Suez Canal, else the exercise's. */
    targetGuide: () => (s.canal?.state.inside ? CANAL_TARGET_GUIDE : TARGET_GUIDE),
    aisTargets: () => ais.list(s.time, s.ownNow(), s.targetGuide()),
    /** Received and presented AIS targets at the last list, against the display's capacity. */
    aisLoad: ais.load,
    tracks: () => tt.list(s.time, s.ownNow(), s.targetGuide()),
    /** AIS and radar tracks as one picture (associated pairs once). */
    sensorTargets: () => { const g = s.targetGuide(); return fuseTargets(tt.list(s.time, s.ownNow(), g), ais.list(s.time, s.ownNow(), g)); },
    /** Acquires the radar echo nearest (e, n) for tracking. */
    // On standby the last scan's echoes are gone from the screen: nothing can be acquired from them.
    acquire: (e, n, pickM) => (s.radarTx ? tt.acquire(e, n, s.time, pickM) : { error: 'Radar on standby: no echoes to acquire' }),
    /** CPA/TCPA of every live target against own ship (the truth, for the debrief). */
    targets() {
      return traffic.ships.filter((t) => t.alive !== false).map((t) => {
        const { cpa, tcpa } = closestApproach(own, t);
        const [cog, sog] = overGround(t);
        return { id: t.id, ship: t, e: t.e, n: t.n, heading: t.heading, cog, sog: sog / KN, range: distance(own, t), cpa, tcpa };
      });
    }
  };

  // The trainee's orders, as the encounter log reads them (js/colreg/debrief.js knows helm and
  // engine orders): in HAND the helm order; in NFU the rudder angle, from when the tiller has
  // moved it (kept up to date while it is held, so a hold through the end of the run still
  // counts); on the autopilot a new set heading, as a helm order to that side (`label` names it
  // for the debrief). The autopilot's own rudder orders are not the trainee's. Orders are noted
  // as they are given (helm, telegraph, set heading, a change of mode), in that order, and once
  // more each step for what moves on its own (the NFU rudder).
  const trainee = { helm: 0, telegraph: own.telegraph, set: 0, nfu: null, hand: null };
  const nfuLabel = (h) => `NFU, rudder ${h === 0 ? 'midships' : `${Math.abs(h)}° ${h > 0 ? 'starboard' : 'port'}`}`;
  function baseline(mode) {
    trainee.nfu = null;
    if (mode === 'hand') trainee.helm = Math.round(own.helm ?? 0);
    else if (mode === 'nfu') trainee.helm = Math.round(own.rudder ?? 0);
    else trainee.set = s.steering.setHeading;
  }
  function noteTraineeOrders() {
    const log = s.encounters, st = s.steering, time = s.time;
    const push = (kind, value, from, label) => {
      const o = { index: log.orders.length, time, kind, value, from };
      if (label) o.label = label;
      log.orders.push(o);
      return o;
    };
    if (own.telegraph !== trainee.telegraph) { push('engine', own.telegraph, trainee.telegraph); trainee.telegraph = own.telegraph; }
    if (st.mode === 'hand') {
      const h = Math.round(own.helm ?? 0);
      if (h !== trainee.helm) {
        // A wheel turned (or the helm stepped) on one side within a moment of the last change
        // is one order, to where it stopped: not one order per degree swept.
        const o = trainee.hand, side = Math.sign(h);
        if (o && log.orders[log.orders.length - 1] === o && time - o.lastAt <= ORDER_SETTLE_S * s.warps[s.warpIndex] && side !== 0
          && side === Math.sign(o.value) && Math.sign(h - trainee.helm) === Math.sign(o.value - o.from)) {
          o.value = h; o.lastAt = time;
          o.label = `${side > 0 ? 'Starboard' : 'Port'} ${Math.abs(h)}°`;
        } else {
          trainee.hand = push('helm', h, trainee.helm);
          trainee.hand.lastAt = time;
        }
        trainee.helm = h;
      }
    } else if (st.mode === 'nfu') {
      // An order once the rudder has moved (a tap that does not move it is none), never withdrawn.
      const h = Math.round(own.rudder ?? 0);
      // The tiller put the other way while held is a new order: the rudder's side is what is graded.
      if (trainee.nfu && st.tiller && Math.sign(st.tiller) !== trainee.nfu.tiller) { trainee.helm = trainee.nfu.value; trainee.nfu = null; }
      if (st.tiller && !trainee.nfu && h !== trainee.helm) { trainee.nfu = push('helm', h, trainee.helm, nfuLabel(h)); trainee.nfu.tiller = Math.sign(st.tiller); }
      else if (trainee.nfu && trainee.nfu.value !== h) { trainee.nfu.value = h; trainee.nfu.label = nfuLabel(h); }
      if (!st.tiller && trainee.nfu) { trainee.helm = trainee.nfu.value; trainee.nfu = null; }
    } else {
      const d = Math.round(((st.setHeading - trainee.set) % 360 + 540) % 360 - 180);
      if (d) {
        const h = Math.max(-RUDDER_MAX, Math.min(RUDDER_MAX, d));
        push('helm', h, trainee.helm, `Autopilot to ${String(Math.round(st.setHeading)).padStart(3, '0')}° (${Math.abs(d)}° to ${d > 0 ? 'starboard' : 'port'})`);
        trainee.helm = h;
        trainee.set = st.setHeading;
      }
    }
    const last = log.last ?? (log.last = { helm: 0, telegraph: 0 });
    last.helm = trainee.nfu ? trainee.nfu.value : trainee.helm;
    last.telegraph = own.telegraph;
  }
  baseline(s.steering.mode);
  if (s.steering.mode !== 'hand') trainee.helm = Math.round(own.rudder ?? 0);
  // Fog signals given and heard, judged against Rules 35 and 19(e) for the debrief.
  s.fog = createFogLog({ seed, cbd: dwr, record: s.familiarise ? null : s.record });
  // Rule 34's signals between vessels in sight, heard and given (js/signals.js); the strait's bends from its chart.
  s.signals = createSignalLog({ drill: signalsDrill, seed, record: s.familiarise ? null : s.record, bends: SIGNALS_AREAS.includes(area.id) ? straitBends(scenario) : [] });
  const sigCtx = { time: 0, own, ships: traffic.ships, visM: Infinity, fog: s.fog, narrow: false, axis: scenario.axis ?? null, isLand: (e, n) => scenario.isLand(e, n), traffic, bridged: net?.bridged };
  // Man overboard: the drill (when chosen) or an instructor's inject (`s.mob.start({side})`). One drill
  // a run: with the anchoring drill chosen too, the anchoring drill is the run's (the setup offers one).
  // Faults the instructor injects (or the set-up's random fault): steering, power and the GNSS fix. The
  // ECDIS's position is its `fix`.
  // Bank effect (sim-core works it): noted when it sheers her noticeably (js/bank.js).
  s.bank = createBankWatch({ record: s.record });
  s.faults = createFaults(own, { steering: s.steering, note: (text) => { if (!s.familiarise) s.record.event(s.time, 'note', text); } });
  s.steerTest = createSteerTest({ drill: steerDrill, rng: mulberry32((seed ^ 0x57ee7) >>> 0) });
  s.faults.pumpHealth = s.steerTest.health;
  s.handover = handover;
  handover.begin(s, { formatLat, formatLon });
  if (handover.drill) baseline(s.steering.mode);
  // Sea motion runs with the hull, with or without a window or a drill.
  s.heavyweather = createHeavyWeather(s, heavyweatherDrill);
  s.mob = createMob({ seed, drill: o.mob === 'drill' && o.anchor !== 'drill' && !s.familiarise, own, record: s.familiarise ? null : s.record, clock: () => s.time, steerMode: () => s.steering.mode });
  // Anchors: both bowers are there to clear away in any run; the drill gives a berth to bring her up in.
  // The forecastle's reports keep the latest few for the conning panel.
  s.forecastle = [];
  // Her way through the fishing fleet, where the area has one (js/fleet-rules.js).
  s.fleetRules = s.familiarise || !scenario.fleet ? null : createFleetRules({ record: s.record });
  s.anchors = createAnchors({
    own, spec, disp: keel.disp, cb: keel.cb, depthAt: seabed, sea: o.sea, seabed: area.seabed ?? scenario.seabed ?? 'mud',
    record: s.familiarise ? null : s.record, clock: () => s.time,
    say: (text) => { s.forecastle.push({ t: s.time, text }); if (s.forecastle.length > 6) s.forecastle.shift(); }
  });
  // The berth: clear of the traffic lanes and narrow channels (Rules 9(g), 10(g)), in water her cable suits.
  const maxDepth = berthDepthFor(s.anchors);
  s.anchorBerth = o.anchor === 'drill' && !s.familiarise
    ? pickBerth(area, own, seabed, (e, n) => scenario.isLand(e, n), {
      inLanes: lanesAt(scenario), maxDepth, onChart: area.covers,
      swing: (d) => swingRadius(s.anchors, spec, d), keel: Math.max(spec.T + 2, spec.T * (1 + ANCHOR_GUIDE.swingUkc))
    }) : null;
  if (s.anchorBerth) s.record.event(0, 'note', `Anchor in ${s.anchorBerth.name}: ${s.anchorBerth.depth} m of water, within ${s.anchorBerth.r} m of its centre.`);
  else if (o.anchor === 'drill' && !s.familiarise) {
    s.anchorDrillNote = `No anchor berth for her here: no water of ${BERTH_DEPTH[0]}–${Math.round(maxDepth)} m within ${BERTH_SEARCH_NM} NM with room to swing, clear of any traffic lane or narrow channel. No anchoring drill in this run; the anchors are still there to use.`;
    s.record.event(0, 'note', s.anchorDrillNote);
  }
  s.berthing = berthFrom ? createBerthing({ berth: berthOf, spec, start: 0 }) : null;
  if (s.berthing) {
    tugs.assign(s.berthing.tugs());
    s.record.event(0, 'note', `Berth her ${s.berthing.state.side} side to at ${berthOf.name}: ${berthOf.depth} m alongside.`);
  } else if (berthNote) {
    s.berthDrillNote = berthNote;
    s.record.event(0, 'note', berthNote);
  }
  // The echo sounder: two transducers under the hull; the drill starts it as the last watch left it.
  const xdcr = transducers(spec, seed);
  s.sounder = createSounder({
    seed, xdcr, static: { fwd: draughtAt(keel, xdcr.fwd.x), aft: draughtAt(keel, xdcr.aft.x) },
    seabed: area.seabed ?? scenario.seabed ?? 'mud', drill: o.sounder === 'drill',
    record: s.familiarise ? null : s.record, clock: () => s.time
  });
  // The GMDSS station's Inmarsat-C terminal, where she is; the drill starts it as the last passage left it.
  const [lat0, lon0] = area.projection.toLatLon(own.e, own.n);
  // The GMDSS sets' UTC as her run began: the exercise's, at the host's time `net.t0` for a station that
  // joins under way (her session's time 0 lies there), so every station's clocks read alike.
  s.compass = createCompassCheck({ drill: compassDrill, mode: o.compass, rng: mulberry32((seed ^ 0x5a1e7) >>> 0), date0: o.date0 ?? new Date().toISOString().slice(0, 10), lat: lat0, lon: lon0, eyeM: eyeHeight(spec) });
  s.faults.setGyro(s.compass.err, 0);
  s.trials = createSeaTrials({ drill: trialsDrill, spec, model: hull.trial, testSpeed: own.speed, note: (at, text) => s.record.event(at, 'note', text) });
  if (s.trials.drill) s.onRebase.push((T) => s.trials.rebase(T));
  s.celestial = createCelestialDrill({
    mode: celestialDrill ? o.celestial : 'off', rng: mulberry32((seed ^ 0xce1e5) >>> 0),
    date0: o.date0 ?? new Date().toISOString().slice(0, 10), lat: lat0, lon: lon0, eyeM: eyeHeight(spec)
  });
  if (s.celestial.on) {
    // The GNSS lost, and her DR some miles out (as after a day on it): the ECDIS on dead reckoning from there.
    s.faults.inject('gnssLost');
    s.faults.setFix(own.e + s.celestial.drOff.de * 1852, own.n + s.celestial.drOff.dn * 1852);
  }
  const gmdssUtc0 = cyclone?.utc0 ?? s.compass.utc0 ?? s.celestial.utc0 ?? daylight.utc0 + (net?.t0 ?? 0);
  /** The run's start, seconds of the day UTC (the GMDSS clock): the VDR's and the bell book's times. */
  s.utc0 = gmdssUtc0;
  /** Her light (js/daylight.js): at dusk with the sun going down. */
  s.daylight = daylight;
  // The emergency steering drill: the bridge's steering lost some minutes in, and steered from aft.
  s.emsteer = createEmergencySteering({ drill: emsteerDrill, rng: mulberry32((seed ^ 0xe5e7e) >>> 0), utc0: s.utc0, record: s.familiarise ? null : s.record });
  // Identifying the vessels in sight: the rules database's lights and shapes come with `useEntries` (the page's).
  s.identify = createIdentifyDrill({ on: identifyDrill, night: lightsLit(o.daylight), record: s.familiarise ? null : s.record });
  // Parallel indexing: the lane's passage plan (the ECDIS's, which the page gives the drill as it changes) and
  // its index lines; the GNSS lost from the start, the ECDIS on dead reckoning from where she is.
  s.pindex = createPindexDrill({
    on: pindexDrill, route: pindexDrill ? laneRoute(area, own, { direction: scenario.routeDirection ?? 'north' }) : null,
    refs: pindexDrill ? indexReferences(area.chart) : [], record: s.record
  });
  if (s.pindex.on) {
    s.faults.inject('gnssLost');
    s.onRebase.push((T) => s.pindex.rebase(T));
  }
  // ── Coastal navigation: the GNSS lost a few minutes before the start, the ECDIS on dead reckoning from a
  // DR a few cables out; the chart's lights and landmarks to fix her by.
  s.coastal = createCoastal({
    on: coastalDrill, objects: coastalDrill ? coastalObjects(area.chart) : [], night: lightsLit(o.daylight), utc0: s.utc0,
    rng: mulberry32((seed ^ 0xc0a57) >>> 0), isLand: (e, n) => scenario.isLand(e, n)
  });
  if (s.coastal.on) {
    s.faults.inject('gnssLost');
    s.faults.setFix(own.e + s.coastal.drOff.de * 1852, own.n + s.coastal.drOff.dn * 1852);
  }
  // ── (end coastal navigation)
  // In the Mediterranean basin its EGC traffic is her waters': their MRCC, and positions at sea near her.
  const basinEgc = area.id === 'med' ? (() => {
    const near = (k) => { const p = seaPositionNear(area, scenario, own, seed ^ k); return p ? [p.lat, p.lon] : [lat0, lon0]; };
    return { mrcc: medWatch(lat0, lon0, medServiceKey(lat0, lon0)).mrcc, waters: medWaters(lat0, lon0), derelict: near(0xe9c), relay: near(0xe9d) };
  })() : null;
  s.satc = createSatC({
    cyclone,
    seed, at: { lat: lat0, lon: lon0 }, drill: o.satc === 'drill' && !s.familiarise, utc0: gmdssUtc0,
    record: s.familiarise ? null : s.record, clock: () => s.time, over: () => !!s.result,
    identity: { name: o.net?.seat?.name ?? o.net?.name ?? null, callSign: o.net?.seat?.call ?? null, mmsi: o.net?.seat?.mmsi ?? null }, basin: basinEgc
  });
  // The NAVTEX receiver; with the warning set up, the run's container on her passage and the unlit light.
  const navWarn = o.navtex === 'warning' && !s.familiarise;
  // In open water the container lies ahead on her heading.
  const navAhead = navWarn ? hazardAhead({ scenario, own, seed })
    ?? { e: own.e + Math.sin(own.heading * RAD) * NAVTEX_GUIDE.aheadM, n: own.n + Math.cos(own.heading * RAD) * NAVTEX_GUIDE.aheadM } : null;
  // Drifting objects the instructor put in the sea (js/flotsam.js): the list a station has from the host's
  // snapshots, or the host's own world's; her watch on her hull.
  s.flotsam = [];
  s.flotsamWatch = createFlotsamWatch({ record: s.familiarise ? null : s.record });
  // The search and rescue drill (js/sar-drill.js): solo, and one drill a run (not with the MOB or the
  // anchoring drill). Its object is her flotsam: the radar, AIS, the 3D view and her watch take it.
  s.sarDrill = createSarDrill({
    seed, scenario: !net && !s.familiarise && o.mob !== 'drill' && o.anchor !== 'drill' ? o.sar ?? 'off' : 'off', own,
    water: (e, n) => !scenario.isLand(e, n), current: own.env.current,
    env: () => ({ windKn: own.env.windKn ?? 0, windFrom: own.env.windFrom ?? 0, visNm: s.vis?.nm ?? 10, day: !lightsLit(o.daylight) })
  });
  const aisSarts = createAisSarts();
  s.navtex = createNavtex({
    cyclone,
    seed, mode: navWarn ? 'warning' : 'off', at: { lat: lat0, lon: lon0 }, areaId: area.id, waters: NAVTEX_WATERS[area.id] ?? 'THE STRAIT',
    hazard: navWarn ? besideRoute(area, scenario, own, navAhead, seed) : null,
    unlit: navWarn ? lightAhead({ scenario, chart: area.chart, own, seed }) : null,
    sarAt: navWarn ? seaPositionNear(area, scenario, own, seed) : null,
    current: own.env.current, water: (e, n) => !scenario.isLand(e, n),
    toLatLon: (e, n) => s.projection.toLatLon(e, n),
    weather: { windFrom: own.env.windFrom, windKn: s.sea.windKn, sea: o.sea, visibility: o.visibility },
    // Its date-time groups on the exercise's day (the host's, on a shared sea), not this page's.
    date: cyclone?.date ?? (net?.date0 ? new Date(`${net.date0}T00:00:00Z`) : new Date()),
    utc0: gmdssUtc0,
    record: s.familiarise ? null : s.record, clock: () => s.time
  });
  // The VHF DSC set; in the receive drill a fishing vessel in distress some 4 NM ahead.
  const dscMode = ['receive', 'false', 'position'].includes(o.dsc) && !s.familiarise ? o.dsc : 'off';
  const casualtyAt = (() => {
    if (dscMode !== 'receive') return null;
    const h = hazardAhead({ scenario, own, seed: seed ^ 0xd5c, ahead: 7400 });
    const e = h?.e ?? own.e + Math.sin(own.heading * RAD) * 7400, n = h?.n ?? own.n + Math.cos(own.heading * RAD) * 7400;
    const [lat, lon] = area.projection.toLatLon(e, n);
    return { lat, lon };
  })();
  s.dsc = createDsc({
    seed, mode: dscMode, at: { lat: lat0, lon: lon0 }, areaId: area.id, casualtyAt, workCh: vtsChannel(area.id, lat0, lon0) ?? 12,
    utc0: gmdssUtc0,
    record: s.familiarise ? null : s.record, clock: () => s.time, over: () => !!s.result,
    identity: { name: o.net?.seat?.name ?? o.net?.name ?? null, callSign: o.net?.seat?.call ?? null, mmsi: o.net?.seat?.mmsi ?? null },
    // Her VHF antennas are at the top of her mast: the higher she stands, the further she is heard.
    antennaM: airDraught(own.spec),
    // The weather as it is now: rain's static, the sea's troughs and roll, a fog's inversion.
    weather: () => ({ sea: o.sea, precip: s.weather.precip, visibility: o.visibility, foggy: !!s.vis?.restricted })
  });
  s.emergency = createEmergency(o.emergency, s);
  // The VTS's sectors and the reports she gives them, on the VHF set's RT (the Turkish Straits).
  s.vts = createVts({
    areaId: area.id, mode: o.vts === 'reports' && !s.familiarise ? 'reports' : 'off', at: { lat: lat0, lon: lon0 }, dsc: s.dsc, seed,
    record: s.familiarise ? null : s.record, clock: () => s.time, over: () => !!s.result
  });
  if (rv) s.heli = createHeli(s, rv);
  // Pilot boarding: the pilot boat comes out to her (the drill) and calls on the channel her set is on.
  // The boat finds its way through water this deep (m) and more, this far (m) off land and shallows.
  const boatWet = (e, n) => !scenario.isLand(e, n) && seabed(e, n) < -PILOT_BOAT_DEPTH_M;
  const R = PILOT_BOAT_CLEAR_M;
  s.pilot = createPilot({
    seed, drill: o.pilot === 'drill' && !s.familiarise, own, record: s.familiarise ? null : s.record, clock: () => s.time,
    say: (text) => { s.dsc.hear('PILOT BOAT', text, { ch: s.dsc.channel }); },
    water: (e, n) => boatWet(e, n) && boatWet(e + R, n) && boatWet(e - R, n) && boatWet(e, n + R) && boatWet(e, n - R),
    // The bridge rigs the ladder (its side, its height, the arrangement her freeboard asks for).
    crew: false
  });
  // The pilot boat in the traffic while it is out, so the radar, the AIS and the 3D window have it: a
  // vessel the drill steers ('helmed'). (In a multiplayer exercise the host's traffic is everyone's: the
  // boat stays the drill's own there.)
  let pilotShip = null;
  function pilotBoatSync() {
    const b = s.pilot.boat;
    if (net || !b.shown) {
      if (pilotShip) { traffic.remove(pilotShip.id); pilotShip = null; }
      return;
    }
    if (!pilotShip) {
      pilotShip = traffic.add(entity('pilot', mulberry32(seed ^ 0x9b07), { mode: 'helmed', status: 'pilot', e: b.e, n: b.n, heading: b.heading, speedKn: b.speed / KN }));
      Object.assign(pilotShip, { route: null, avoid: null, rot: 0, drift: [0, 0], pilotBoat: true });
    }
    pilotShip.rot = (((b.heading - pilotShip.heading) % 360 + 540) % 360 - 180) / Math.max(dtLast, 1e-3);
    pilotShip.e = b.e; pilotShip.n = b.n; pilotShip.heading = b.heading;
    pilotShip.speed = pilotShip.targetSpeed = b.speed;
  }
  let dtLast = 0.1;
  /** The pilot boat by her side (standing by, closing or alongside, casting off, or by the pilot in the water): not a collision. */
  const boatWorking = (t) => {
    if (!t.pilotBoat) return false;
    const { boat, state } = s.pilot;
    return boat.by || state === 'alongside' || state === 'fell' || (boat.leaving !== null && s.time - boat.leaving < PILOT_GUIDE.sheerS);
  };
  let wasRestricted = s.vis.restricted;
  function stepCyclone() {
    const [lat, lon] = s.projection.toLatLon(own.e, own.n);
    const hadFall = cyclone.firstFall, warning = cyclone.warning;
    cyclone.step(cyclone.next, lat, lon, own);
    const { kn, from, precip } = cyclone.now, sea = seaForWind(cyclone.seaKn);
    if (sea !== o.sea || precip !== s.weather.precip || o.visibility !== 'clear') {
      s.setWeather({ visibility: 'clear', sea, precip }, { quiet: true });
    } else s.weather.rev++;
    own.env.windKn = kn; own.env.windFrom = from;
    if (s.sea.windKn > cyclone.maxSea.windKn) cyclone.maxSea = s.sea;
    if (!hadFall && cyclone.firstFall) s.record.event(s.time, 'warning', 'The glass is 3 hPa or more below normal for the hour.');
    if (warning !== cyclone.warning) s.record.event(s.time, 'warning', `${cyclone.title}: warning ${cyclone.warning.nr} issued.`);
  }
  // A weather cell's weather over the exercise's (`cellBase`: the exercise's, while she is in one).
  let cellBase = null;
  s.cell = null;
  function inCell(kind) {
    const c = kind ? FLOTSAM_KINDS[kind].cell : null, was = s.cell;
    if (c && !cellBase) cellBase = { vis: s.vis, weather: s.weather, windKn: own.env.windKn };
    if (cellBase) {
      s.vis = cellBase.vis; s.weather = { ...cellBase.weather, rev: s.weather.rev + 1 }; own.env.windKn = cellBase.windKn;
    }
    if (c) {
      const p = PRECIP[c.precip ?? s.weather.precip] ?? PRECIP.none;
      s.vis = createVisibility(inRain({ ...(VISIBILITY[c.visibility] ?? s.vis), bank: undefined }, p));
      if (c.visibility) s.vis.label = `In ${c.name}: ${VISIBILITY[c.visibility].label.toLowerCase()}`;
      else s.vis.label = `In ${c.name}: ${p.label.toLowerCase()}`;
      if (c.precip) s.weather = { ...s.weather, precip: c.precip, rain: p.rain, label: p.name };
      own.env.windKn = cellBase.windKn + (c.gustKn ?? 0);
    } else cellBase = null;
    s.cell = kind;
    wasRestricted = s.vis.restricted;
    if (s.familiarise) return;
    if (c) s.record.event(s.time, 'note', `${s.vis.label}${c.gustKn ? `, wind gusting ${Math.round(own.env.windKn)} kn` : ''}.`);
    else if (was) s.record.event(s.time, 'note', `Out of ${FLOTSAM_KINDS[was].cell.name}: ${s.vis.label.toLowerCase()}.`);
  }

  // The pose before the latest step, for the 3D view's interpolation. colreg3d
  // keeps its own `ship.prev`, so this lives in a field of its own.
  function remember(ship) {
    const p = ship.pose0 ?? (ship.pose0 = { e: 0, n: 0, heading: 0 });
    p.e = ship.e; p.n = ship.n; p.heading = ship.heading;
  }

  // Charted bridges the ship cannot pass under: closed opening bridges, and
  // fixed ones lower than her air draught. Each with a bounding box for a quick reject.
  const air = airDraught(own.spec);
  const lowBridges = (area.chart?.bridges ?? [])
    .filter((b) => (b.opening ? 0 : b.clearance ?? 0) < air && b.line?.length >= 4)
    .map((b) => {
      const xs = b.line.filter((_, k) => k % 2 === 0), ys = b.line.filter((_, k) => k % 2 === 1);
      return { name: b.name ?? 'a bridge', line: b.line, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
    });
  // ── Gulf of Izmit: her air draught against the Osmangazi Bridge's clearance, for the briefing (js/areas/izmit.js) ──
  s.izmitBridge = area.id === 'izmit' ? izmitBridgeTask(area, air, o.passage) : null;
  // ── end Gulf of Izmit ──
  // ── Suez Canal: the El Qantara bridge for the briefing, and her transit against the canal's figures (js/areas/suez.js) ──
  s.suezBridge = area.id === 'suez' ? suezBridgeTask(area, air, o.passage) : null;
  s.canal = area.id === 'suez' && !net ? createCanalWatch(area, { spec, draughtM: spec.T, air, at: own }) : null;
  if (s.canal && scenario.voyage?.dust) s.vis.label = 'Dust — about 2 nm';
  // ── end Suez Canal ──

  // Bridge towers standing in the water (a suspension bridge's charted `foundations`; the towers ashore
  // are land already): a ship whose hull comes within TOWER_RADIUS of one has struck its foundation,
  // whatever her air draught.
  const towers = (area.chart?.bridges ?? []).flatMap((b) => (b.foundations ?? []).map(([e, n]) => ({ name: b.name ?? 'a bridge', e, n })));

  function towerStruck(ship) {
    // The hull as a capsule: a centreline (L − B) long with round ends of half the beam, so bow and stern
    // reach no farther than her length.
    const h = ship.heading * RAD, L = Math.max(0, ship.spec.L - ship.spec.B) / 2, reach = ship.spec.L / 2 + TOWER_RADIUS + ship.spec.B;
    const be = ship.e + Math.sin(h) * L, bn = ship.n + Math.cos(h) * L;
    const se = ship.e - Math.sin(h) * L, sn = ship.n - Math.cos(h) * L;
    for (const t of towers) {
      if (Math.abs(t.e - ship.e) > reach || Math.abs(t.n - ship.n) > reach) continue;
      if (segmentGap(se, sn, be, bn, t.e, t.n, t.e, t.n) < TOWER_RADIUS + ship.spec.B / 2) return t;
    }
    return null;
  }

  function bridgeStruck(ship) {
    const h = ship.heading * RAD, L = ship.spec.L / 2, reach = ship.spec.L / 2 + ship.spec.B;
    const be = ship.e + Math.sin(h) * L, bn = ship.n + Math.cos(h) * L;
    const se = ship.e - Math.sin(h) * L, sn = ship.n - Math.cos(h) * L;
    for (const b of lowBridges) {
      const [x0, y0, x1, y1] = b.box;
      if (ship.e < x0 - reach || ship.e > x1 + reach || ship.n < y0 - reach || ship.n > y1 + reach) continue;
      for (let k = 2; k < b.line.length; k += 2) {
        if (segmentGap(se, sn, be, bn, b.line[k - 2], b.line[k - 1], b.line[k], b.line[k + 1]) < ship.spec.B / 2) return b;
      }
    }
    return null;
  }

  function stepOnce(dt) {
    // The instructor's drifting objects (a multiplayer exercise's): the host's world drifts them.
    if (net?.flotsam) s.flotsam = net.flotsam();
    else if (s.sarDrill.state !== 'off') s.flotsam = s.sarDrill.flotsam();
    if (s.shore) return stepShore(dt);
    if (rebaseM && Math.hypot(own.e, own.n) > rebaseM) s.rebase(...s.projection.toLatLon(own.e, own.n));
    const e0 = own.e, n0 = own.n;
    remember(own);
    for (const t of traffic.ships) remember(t);
    noteTraineeOrders();
    s.faults.mark();
    s.steering.step(dt);
    s.faults.before(dt);
    // Fuel isolated for the fire: restoring a blackout cannot restart the engine.
    if (s.emergency.at?.isolate) own.telegraph = own.engine = 0;
    s.trials.before(s.time, own, s.steering.mode);
    const anchored = s.anchors.anchors.port.state !== 'stowed' || s.anchors.anchors.stbd.state !== 'stowed';
    own.env.leeway = windOn && anchored;
    // The tugs: orders answered, their pull built up (js/tugs.js).
    tugs.step(dt, s.time);
    const waveF = anchored || trialsDrill ? null : s.heavyweather.forces(dt);
    const tugF = anchored ? null : withForces(withForces(tugs.forces(own.speed), towF), waveF);
    if (mmg) {
      // The wind and the stream's shear as forces on the hull model (at anchor js/anchor.js has her), and the tugs'.
      const ext = withForces(windOn && !anchored ? windage.forces(own, own.env, mmg.state.v) : null, tugF);
      if (fenders.near(own)) {
        // By a quay, in the fenders' short contact steps.
        const parts = Math.ceil(dt / FENDER_GUIDE.stepS - 1e-9), h = dt / parts;
        for (let i = 0; i < parts; i++) {
          own.external = withForces(ext, fenders.forces(own, groundVelocity(own), s.time + i * h));
          mmg.step(own, h);
        }
      } else {
        own.external = ext;
        mmg.step(own, dt);
      }
    } else {
      stepOwnShip(own, dt);
      if (windOn && !anchored) windage.step(dt, own, own.env, own.handling, tugF);
      else if (tugF) windage.step(dt, own, { windKn: 0, windFrom: 0, current: null }, own.handling, tugF);
      if (fenders.near(own)) fenders.settle(own, groundVelocity(own), s.time + dt);
    }
    // The master's orders to the tugs and their answers, on the VHF: in her record as said.
    for (const ev of tugs.take()) s.record.event(ev.at, 'note', ev.kind === 'order' ? `To the tugs: ${ev.text}` : ev.text, { id: `tug-${ev.kind}` });
    const landed = fenders.take();
    if (landed.length && landedOn(landed)) return s.result;
    s.faults.after(dt);
    const fl = s.faults;
    s.handover.step(s.time + dt, s);
    s.steerTest.step(s.time + dt, { rudder: own.rudder ?? 0, pumps: fl.pumps, mode: s.steering.mode, held: !!fl.jam || fl.power !== 'main' || (!!fl.steering && s.steering.mode !== 'nfu') });
    s.trials.step(s.time + dt, own, s.steering.mode);
    s.emsteer.step(s.time + dt, { faults: fl, own, steering: s.steering, ships: traffic.ships, dt });
    s.bank.step(dt, own, s.time + dt, { quiet: s.familiarise });
    s.anchors.step(dt, own.env);
    // At anchor she shows the anchor lights and ball, and the traffic sees a vessel at anchor (Rule 30).
    const entry = colregEntryId(spec, own.status);
    if (own.entryId !== entry) own.entryId = entry;
    traffic.step(dt, own, overtakingView(s.encounters));
    if (s.identify.on) s.identify.step(s.time + dt, s);
    if (s.pindex.on) s.pindex.step(s.time + dt, s);
    s.dwr?.step(dt, own, s.time + dt);
    // ── Suez Canal: her transit against the canal's figures; the dust transit's wind gusting from a rough sea's 28 kn to over 40 ──
    if (s.canal) {
      s.canal.step(dt, own, traffic.ships, s.time + dt, s.ukc);
      if (scenario.voyage?.dust && !cellBase) own.env.windKn = s.sea.windKn + DUST_WEATHER.gustKn * Math.max(0, Math.sin((2 * Math.PI * s.time) / DUST_WEATHER.gustPeriodS));
    }
    // ── end Suez Canal ──
    agents?.step(fleetT0 + s.time + dt, own, traffic, dt);
    // A ship that joined in this step has no earlier pose; she is drawn where she is.
    for (const t of traffic.ships) if (!t.pose0) remember(t);
    nameShips();
    s.time += dt;
    if (s.emergency.on) s.emergency.step(dt);
    tideClock.t = s.time + (net?.t0 ?? 0);
    if (cyclone && s.time >= cyclone.next) stepCyclone();
    // A fog bank or a squall the instructor put in (js/flotsam.js): her weather while she is in it.
    const cell = s.flotsam.length || s.cell ? cellAt(s.flotsam, own.e, own.n) : null;
    if ((cell?.kind ?? null) !== s.cell) inCell(cell?.kind ?? null);
    if (s.vis.step(s.time) && s.vis.restricted !== wasRestricted) {
      wasRestricted = s.vis.restricted;
      if (!s.familiarise) s.record.event(s.time, 'note', s.vis.restricted ? `Visibility closing in: under ${FOG_GUIDE.restrictedNm} nm.` : 'Visibility clear again.');
    }
    s.fog.step(dt, {
      time: s.time, own, trial: hull.trial, ships: traffic.ships, restricted: s.vis.restricted, visM: s.vis.nm * NM, bridged: net?.bridged,
      riskCpa: s.vis.restricted && (scenario.narrowAt ? scenario.narrowAt(own.e, own.n) : scenario.narrow) ? 250 : 926
    });
    // Rule 34's signals: the traffic's heard, hers judged (js/signals.js).
    sigCtx.time = s.time; sigCtx.visM = s.vis.nm * NM; sigCtx.ships = traffic.ships;
    sigCtx.narrow = !!(scenario.narrowAt ? scenario.narrowAt(own.e, own.n) : scenario.narrow);
    s.signals.step(dt, sigCtx);
    // The fleet's craft beyond the traffic (Tier B) carry AIS and show on the radar like any other.
    const seen = agents ? agents.withTraffic(traffic.ships) : traffic.ships;
    // The stow nets' marker buoys on AIS show as craft: Class B, no hull; the AIS-SARTs in the sea after them.
    ais.step(s.time, own, aisSarts.with(agents ? agents.withMarkers(seen) : seen, s.flotsam, s.time));
    s.scanClock += dt;
    if (s.scanClock >= TT_GUIDE.scanS) {
      s.scanClock -= TT_GUIDE.scanS;
      // On standby the radar transmits nothing: no plots, so tracks go lost and nothing can be acquired.
      s.plots = s.radarTx ? radarPlots(own, [...seen, ...marks, ...(agents?.markers ?? [])], { heightAt: area.sampleCovered, rng: plotRng, seaState: s.sea.chop / 2.4, rain: s.weather.rain }) : [];
      tt.scan(s.time, s.plots, own);
    }
    s.stats.distance += Math.hypot(own.e - e0, own.n - n0);
    s.trackClock += dt;
    if (s.trackClock >= TRACK_INTERVAL || !s.track.length) {
      s.trackClock = 0;
      s.track.push({ e: own.e, n: own.n, t: s.time });
      if (s.track.length > TRACK_POINTS) s.track.shift();
    }
    s.encounterClock += dt;
    if (s.encounterClock >= 1) {
      s.encounterClock = 0;
      // At anchor she is neither the give-way nor the stand-on vessel: no encounter opens, and those
      // open when she was brought up close ungraded.
      if (own.status === 'anchored') closeAtAnchor(s.encounters, s.record, s.time);
      // (The pilot boat works with her: no encounter.)
      else trackEncounters(s.encounters, own, pilotShip ? traffic.ships.filter((t) => t !== pilotShip) : traffic.ships, s.time, assessContext());
    }
    s.record.sample(s, overGround(own)[1] / KN);
    s.fleetRules?.step(dt, own, seen, s.time, { restricted: s.vis.restricted });
    for (const t of traffic.ships) {
      // The pilot boat comes alongside on purpose: no closest approach, and no collision while it works by her.
      if (t.pilotBoat && (boatWorking(t) || !shipsCollide(own, t))) continue;
      const d = distance(own, t);
      if (d < s.stats.closest) { s.stats.closest = d; s.stats.closestAt = s.time; s.stats.closestName = t.spec.name; }
      // In a multiplayer exercise the host judges collisions between ships (s.strike), so two stations
      // a snapshot apart never disagree on who hit whom.
      if (!net && d < (own.spec.L + t.spec.L) / 2 + 30 && shipsCollide(own, t)) {
        recordCollision(s.encounters, own, t, s.time, assessContext());
        return finish('collision', `Collision with ${t.spec.name}.`);
      }
    }
    // A craft of the fleet still on its track (the traffic full of the fleet's nearer vessels) is as
    // solid as any other.
    if (agents) {
      for (const t of agents.visible) {
        const c = s.stats.closest;
        if (Math.abs(t.e - own.e) > Math.max(400, c) || Math.abs(t.n - own.n) > Math.max(400, c)) continue;
        const d = distance(own, t);
        if (d < c) { s.stats.closest = d; s.stats.closestAt = s.time; s.stats.closestName = t.spec.name; }
        if (Math.abs(t.e - own.e) > 400 || Math.abs(t.n - own.n) > 400) continue;
        if (d < (own.spec.L + t.spec.L) / 2 + 30 && shipsCollide(own, t)) {
          recordCollision(s.encounters, own, t, s.time, assessContext());
          return finish('collision', `Collision with ${t.spec.name}.`);
        }
      }
    }
    const struck = bridgeStruck(own);
    if (struck) return finish('collision', `Struck ${struck.name} — no clearance for her air draught of ${air.toFixed(0)} m.`);
    const tower = towerStruck(own);
    if (tower) return finish('collision', `Struck a tower of ${tower.name}.`);
    const charted = (e, n) => area.covers?.(e, n) !== false;
    const aground = groundingPoints(own, (e, n) => charted(e, n) && scenario.isLand(e, n));
    if (aground.length) return finish('grounding', `Aground — ${aground.join(' and ')} on the shore.`);
    // Off the chart's coverage the depth is unknown: no clearance reading while any of the hull
    // points it is worked out at (bow, stern, both bilges, amidships) is off the chart, but the
    // bottom where the chart is known still counts.
    const k = keelClearance(own, keel, seabed, { windFrom: own.env.windFrom, windKn: own.env.windKn, sea: o.sea, covers: charted });
    // Off the chart there is no exercise: warned (main.js), and over after AREA_GUIDE.offChartS.
    s.offChartS = charted(own.e, own.n) ? 0 : (s.offChartS ?? 0) + dt;
    if (s.offChartS >= AREA_GUIDE.offChartS) return finish('left', `Left the exercise area: off the chart for ${AREA_GUIDE.offChartS / 60} minutes.`);
    // In a berth's dredged water the port's clearance is the guide (a tenth of her draught), else the exercise's.
    k.guide = area.chart?.berths?.some((b) => dredgedAt(b, own.e, own.n) > 0) ? Math.round(spec.T * PORT_UKC * 10) / 10 : KEEL_GUIDE.ukcM;
    s.ukc = k.known ? k : null;
    s.heavyweather.step(dt);
    // The least clearance at the charted points is one she had (the least of all is no more), so
    // it counts for the run's least UKC even while another point is off the chart.
    if (k.ukc !== null) {
      s.stats.minUkc = Math.min(s.stats.minUkc, k.ukc);
      if (k.net < s.stats.minNet) { s.stats.minNet = k.net; s.stats.minNetAt = s.time; }
      if (k.net - k.guide < s.stats.minMargin) { s.stats.minMargin = k.net - k.guide; s.stats.minMarginGuide = k.guide; }
    }
    if (k.ukc !== null && k.ukc <= 0) {
      const p = k.points.find((x) => x.at === k.at);
      return finish('grounding', `Touched bottom at the ${k.at} in ${p.depth.toFixed(1)} m of water (draught ${p.draft.toFixed(1)} m, squat ${p.squat.toFixed(1)} m${p.heel > 0.05 ? `, heel ${p.heel.toFixed(1)} m` : ''}).`);
    }
    stepSounder(dt, k, charted);
    stepSatC(dt);
    s.navtex.step(dt, { own, current: own.env.current });
    s.flotsamWatch.step(s.flotsam, own, s.time);
    s.warnClock += dt;
    if (s.warnClock >= 1) { s.warnClock = 0; s.warnings = [...(scenario.warnings(own) ?? []), ...markWarnings(area.chart, own)]; }
    // Man overboard: the drill ends the run with the person recovered or lost; no transit ends it meanwhile.
    s.pilot.step(dt, s.time, { windFrom: own.env.windFrom, sea: o.sea });
    dtLast = dt;
    pilotBoatSync();
    const mob = s.mob.step(dt, s.time, own.env);
    if (mob) return finish(mob.kind, mob.text);
    const sar = s.sarDrill.step(dt, s.time);
    if (sar) return finish(sar.kind, sar.text);
    const lift = s.heli?.step(dt);
    if (lift) return finish(lift.kind, lift.text);
    // The anchoring drill: over once the anchor has held for the guide's time, or when one is lost; not
    // while someone is in the water.
    if (s.anchorBerth && s.mob.state !== 'overboard') {
      const up = s.anchors.log.broughtUp;
      if (s.anchors.log.lost.length) return finish('anchor-lost', `${s.anchors.log.lost[0].side < 0 ? 'Port' : 'Starboard'} anchor and cable lost.`);
      if (up && s.anchors.broughtUp && !s.anchors.dragging && s.time - up.t >= ANCHOR_GUIDE.holdS) {
        return finish('success', `Brought up at anchor, ${Math.round(Math.hypot(up.e - s.anchorBerth.e, up.n - s.anchorBerth.n))} m from the centre of ${s.anchorBerth.name}; the anchor held ${ANCHOR_GUIDE.holdS / 60} minutes.`);
      }
    }
    // The berthing drill: over once she has lain alongside, stopped, the guide's time.
    if (s.berthing) {
      const [ve, vn] = groundVelocity(own), end = s.berthing.step(dt, s.time, own, Math.hypot(ve, vn), tugs);
      if (end) return finish(end.kind, end.text);
    }
    // (`passage`: her run ended by the passage made, not by a person recovered or an anchor brought up.)
    if (cyclone && s.time >= CYCLONE_GUIDE.hours * 3600) return finish('ended', `${cyclone.title}: the watch is over. ${cyclone.insideS ? 'She entered the 34 kt wind field.' : 'She kept clear of the 34 kt wind field.'}`);
    if (!s.heli && s.mob.state === 'idle' && !s.mob.drill && !s.anchorBerth && !s.berthing && s.sarDrill.state === 'off' && scenario.done(own)) { const r = finish('success', `${area.label}: transit complete.`); if (r) r.passage = true; }
    return null;
  }

  /**
   * The VTS's watch from the shore (a multiplayer exercise's shore seat, `net.shore`): her ship stands
   * where the VTS is, out of the traffic's world and of every rule; the traffic, her AIS and her radar
   * picture run on, and the run ends only with the exercise.
   */
  function stepShore(dt) {
    remember(own);
    for (const t of traffic.ships) remember(t);
    own.speed = 0; own.rot = 0;
    // (No ship of hers for the traffic to keep clear of: only the trainees' helmed ships.)
    traffic.step(dt, null, null);
    agents?.step(fleetT0 + s.time + dt, own, traffic, dt);
    for (const t of traffic.ships) if (!t.pose0) remember(t);
    nameShips();
    s.time += dt;
    tideClock.t = s.time + (net?.t0 ?? 0);
    s.vis.step(s.time);
    const seen = agents ? agents.withTraffic(traffic.ships) : traffic.ships;
    ais.step(s.time, own, aisSarts.with(agents ? agents.withMarkers(seen) : seen, s.flotsam, s.time));
    s.scanClock += dt;
    if (s.scanClock >= TT_GUIDE.scanS) {
      s.scanClock -= TT_GUIDE.scanS;
      s.plots = s.radarTx ? radarPlots(own, [...seen, ...marks, ...(agents?.markers ?? [])], { heightAt: area.sampleCovered, rng: plotRng, seaState: s.sea.chop / 2.4, rain: s.weather.rain }) : [];
      tt.scan(s.time, s.plots, own);
    }
    s.record.sample(s, 0);
    return null;
  }

  /** The Inmarsat-C terminal, with the GNSS fix: her position and her course and speed over the ground. */
  function stepSatC(dt) {
    const [lat, lon] = s.projection.toLatLon(s.faults.fix[0], s.faults.fix[1]);
    const [cog, sog] = overGround(own);
    s.satc.step(dt, { lat, lon, cog, sog: sog / KN });
    s.dsc.step(dt, { lat, lon });
    // The VTS sees her on its radar: where she is, whatever her GNSS says.
    if (s.vts) { const [vlat, vlon] = s.projection.toLatLon(own.e, own.n); s.vts.step(dt, { lat: vlat, lon: vlon }); }
  }

  /**
   * The soundings under each transducer: the water there less the transducer's depth now (her draught
   * there and her squat, less its height above the keel).
   */
  function stepSounder(dt, k, charted) {
    const h = own.heading * RAD, L = spec.L;
    const under = (x) => {
      const e = own.e + Math.sin(h) * x, n = own.n + Math.cos(h) * x;
      if (!charted(e, n)) return null;
      const sq = k.squatStern + (k.squatBow - k.squatStern) * (x / L + 0.5);
      return -seabed(e, n) - draughtAt(keel, x) - sq + xdcr.keel;
    };
    s.sounder.step(dt, {
      fwd: under(xdcr.fwd.x), aft: under(xdcr.aft.x), stwKn: own.speed / KN, engine: own.engine ?? 0, sea: o.sea, loading: o.loading
    });
  }

  // As colreg3d judges encounters: narrow water shrinks the risk CPA and own ship's domain.
  function assessContext() {
    const narrow = scenario.narrowAt ? !!scenario.narrowAt(own.e, own.n) : !!scenario.narrow;
    const narrowness = scenario.narrowness ? scenario.narrowness(own.e, own.n) : narrow;
    return {
      // In restricted visibility, or in rain that hides a ship beyond its range, a ship further off than
      // the visibility is not in sight (Rule 19 for her, not the steering and sailing rules of Section II).
      narrow, visualRange: s.vis.restricted || s.weather.rain > 0 ? s.vis.nm * NM : 0, riskCpa: narrow ? 250 : 926,
      safeDistance: safeDistance(own.spec, { narrow: narrowness, fixed: scenario.safeDistance }),
      pickup: scenario.pickup, overtaking: overtakingView(s.encounters)
    };
  }

  /**
   * The host's verdict in a multiplayer exercise: a collision with the ship `withId` (wire id). `late`:
   * one that came before her run's end and reached her after it, her run's end then the collision.
   */
  s.strike = (withId, text, { late = false } = {}) => {
    if (s.result && !(late && s.result.kind !== 'collision')) return s.result;
    s.result = null;
    const live = traffic.byId?.(withId) ?? traffic.ships.find((x) => x.id === withId);
    // A ship gone from her traffic before the verdict reached her (taken out of the exercise after the
    // impact): as she last had her, and her contact with her the one struck, not a track lost.
    const t = live ?? traffic.departed?.(withId);
    if (t) {
      const c = live ? null : s.encounters.contacts.get(withId);
      if (c?.lost && !c.collided) c.lost = false;
      recordCollision(s.encounters, own, t, s.time, assessContext());
    }
    return finish('collision', text);
  };
  /**
   * A crew's bridge (js/net/crew.js): her ship as her master's station has her (his report `p`, `c` its
   * controls). Her own wheel (`keepWheel`: a helmsman's order he has not had yet) stands over his.
   */
  s.follow = (p, c, { keepWheel = false } = {}) => {
    if (s.result || !p || ![p.e, p.n, p.heading, p.speed].every(Number.isFinite)) return false;
    const jump = Math.hypot(p.e - own.e, p.n - own.n);
    Object.assign(own, { e: p.e, n: p.n, heading: p.heading, speed: p.speed, rot: p.rot ?? 0 });
    if (p.drift) own.drift = [p.drift[0], p.drift[1]];
    if (c) {
      own.telegraph = c.telegraph;
      own.engine = c.engine;
      if (!keepWheel) {
        // Counted, so her wheel as her master's report put it is not taken for her own order (js/main.js).
        s.followN = (s.followN ?? 0) + 1;
        own.rudder = c.rudder;
        if (c.steerMode !== s.steering.mode) followMode(c.steerMode);
        if (c.steerMode === 'auto') s.steering.setHeading = c.setHeading;
        else if (c.steerMode === 'hand') own.helm = c.helm;
      }
    }
    // A jump, not a passage (a first report, or one after a stall): no streak in the 3D view.
    if (jump > 50) remember(own);
    return true;
  };
  const followMode = s.steering.setMode;

  /**
   * Takes her back from the host, which steered her while her station was away: her pose and engine as
   * the host left them, and the autopilot on her present heading. `note`: her log's word for it.
   */
  s.adopt = ({ e, n, heading, speed, rot = 0, drift = [0, 0], telegraph }, note = 'Taken over from the host, on the autopilot.') => {
    if (s.result) return false;
    if (![e, n, heading, speed, rot, drift[0], drift[1]].every(Number.isFinite)) return false;
    Object.assign(own, { e, n, heading, speed, rot, drift: [drift[0], drift[1]] });
    if (Number.isInteger(telegraph)) own.telegraph = telegraph;
    own.rudder = 0;
    // A jump, not a passage: the 3D view draws her where she is now, and her track starts afresh here.
    remember(own);
    s.steering.setMode('auto');
    s.record.sample(s, overGround(own)[1] / KN, true);
    s.record.event(s.time, 'note', note);
    // (How many times: her voyage log breaks her track at each, however short the jump.)
    s.adopted = (s.adopted ?? 0) + 1;
    return true;
  };

  /**
   * The instructor moves her (a multiplayer exercise): to `pose` as `s.adopt` takes it, her wheel
   * amidships and the autopilot on her heading there. `revive`: a run over by a grounding, a collision or
   * leaving the area goes on from there (a respawn; RESPAWN_KINDS). False for a run over otherwise, or a
   * pose not all numbers.
   */
  s.relocate = (pose, { revive = false, note = 'Moved by the instructor, on the autopilot.' } = {}) => {
    const was = s.result;
    if (was && (!revive || !RESPAWN_KINDS.includes(was.kind))) return false;
    s.result = null;
    if (was) s.offChartS = 0;
    if (!s.adopt(pose, note)) { s.result = was; return false; }
    if (was) {
      // Her run goes on; the times she was put back are counted.
      s.revived = (s.revived ?? 0) + 1;
    }
    return true;
  };

  /**
   * Moves the frame to an origin near (lat, lon) on the guide's grid (a set-up's `rebaseGridDeg`),
   * carrying every position the session holds into it (js/rebase.js); then the scenario and `onRebase`
   * are told. Returns the map, or null where that is the frame already or the frame cannot move.
   *
   * Between latitudes a degree of longitude is not the same number of metres, so the move scales east
   * distances by the ratio (`T.sx`, about 0.2% for 10′ of latitude at 36°N): the new frame's are the truer
   * near her, and a pair of ships exactly at a threshold of the rules (a mile's CPA) can fall either side.
   */
  s.rebase = (lat, lon) => {
    // Only where the frame can move (below), and to a frame there is.
    const to = rebases ? rebaseFrame(lat, lon, o.rebaseGridDeg) : null;
    // Still the frame she is in (the grid's cell): nothing to move.
    if (!to || (to.lat0 === s.projection.lat0 && to.lon0 === s.projection.lon0)) return null;
    const T = frameShift(s.projection, to);
    // A map that is not all numbers (a longitude far past the date line) would move nothing well: refuse it
    // before the first position is touched.
    if (![T.sx, T.sy, T.tx, T.ty].every(Number.isFinite)) return null;
    const seen = new WeakSet();
    if (s.heli) shiftDeep(s.heli.rv, T, seen);
    // A multiplayer host's world besides (js/net/world.js `rebaseRoots`): the seats' ships and starts.
    for (const root of [own, traffic.ships, s.track, s.plots, ais.targets, tt.tracks, s.mob, s.pilot, s.anchors, s.navtex.hazard, s.anchorBerth, s.flotsam, aisSarts.units, s.sarDrill, ...(net?.rebaseRoots?.() ?? [])]) shiftDeep(root, T, seen);
    s.record.shift(T, seen);
    s.faults.rebase(T);
    scenario.rebase?.(T, to);
    s.projection = to;
    net?.frame?.follow(to);
    s.frameRev++;
    for (const f of s.onRebase) f(T, to);
    return T;
  };
  // A rebasing area (its scenario's `rebases`: nothing of it fixed to the frame) moves the frame once she
  // is the guide's distance from its origin, or a set-up's `rebaseM`. In a multiplayer exercise only on a
  // sea whose wire is in the room's frame (js/net/frame.js), each station moving its own; never with a
  // fishing fleet, whose agents keep their own.
  const rebases = (!net || !!net.frame?.moves) && !agents && !!scenario.rebases;
  const rebaseM = rebases ? o.rebaseM ?? REBASE_GUIDE.radiusM : 0;
  /** Whether this session's frame can move (the 3D window places the camera first where it does). */
  s.movingFrame = rebases;

  /** A multiplayer exercise ends her run from outside: the host has ended it, or has gone. */
  s.end = (text) => s.result ?? finish('ended', text);

  /** Two sets of forces on her (the MMG frame's, with the stream's shear), either of which may be null. */
  function withForces(a, b) {
    if (!a || !b) return a ?? b;
    return { X: a.X + b.X, Y: a.Y + b.Y, N: a.N + b.N, shear: a.shear ?? b.shear ?? 0 };
  }

  /**
   * Her landings on a berth's fenders (js/fenders.js): each in the record, a heavy one as a caution, and
   * fenders squeezed past their rating end the run as damage. True when the run ended.
   */
  function landedOn(events) {
    const G = FENDER_GUIDE.landing;
    for (const ev of events) {
      if (ev.kind === 'damage') {
        const d = ev.damage;
        return !!finish('collision', d.fast ? `Struck the quay at ${d.berth}: landed at ${d.across.toFixed(2)} m/s, more than the fenders take (${d.limit.toFixed(2)} m/s).`
          : `Struck the quay at ${d.berth}: the fenders squeezed ${d.squeeze.toFixed(2)} m, past their ${FENDER_GUIDE.rated} m (landing at ${d.across.toFixed(2)} m/s).`);
      }
      const l = ev.landing, how = `${l.across.toFixed(2)} m/s onto the fenders, ${l.along.toFixed(2)} m/s along, ${l.angle.toFixed(0)}° to the quay`;
      if (l.heavy) s.record.event(s.time, 'note', `Heavy landing at ${l.berth}: ${how} (land at under ${G.across} m/s).`, { level: 'caution' });
      else s.record.event(s.time, 'note', `Alongside ${l.berth}: ${how}${l.good ? '' : ` (a good landing: under ${G.along} m/s along, ${G.angle}° to the quay)`}.`);
    }
    return false;
  }

  function finish(kind, text) {
    // A crew's bridge (js/net/crew.js): her ship's verdicts are her master's station's (and the host's), not
    // this one's, which shows her a report behind.
    if (net?.crew && kind !== 'ended') return null;
    s.result = { kind, text, time: s.time };
    s.record.sample(s, overGround(own)[1] / KN, true);
    s.record.event(s.time, 'result', text, { level: kind === 'success' || kind === 'ended' ? 'info' : 'alarm' });
    if (kind !== 'success' && kind !== 'mob-lost' && kind !== 'sar-lost' && kind !== 'anchor-lost' && kind !== 'ended') { own.speed = 0; own.rot = 0; }
    return s.result;
  }

  return s;
}

/** Encounters open when she was brought up: closed and taken out of the grading (at anchor she has no
 *  give-way or stand-on part to play). */
function closeAtAnchor(log, record, time) {
  const open = [...log.contacts.values()].filter((c) => c.passedAt == null && !c.lost && !c.collided);
  if (!open.length) return;
  for (const c of open) log.contacts.delete(c.id);
  log.list = log.list.filter((c) => !open.includes(c));
  record?.event(time, 'note', `At anchor: ${open.length} open encounter${open.length > 1 ? 's' : ''} closed, not graded.`);
}

/** Where the traffic lanes run, for the anchor berth: a test (e, n) → true inside the scheme or the
 *  narrow channel. Chart areas give their lanes; the open sea none. */
function lanesAt(scenario) {
  const tss = scenario.tss;
  if (tss?.lanes?.length || tss?.lines?.length) {
    const lines = [...(tss.lanes ?? []).map((l) => l.line), ...(tss.lines ?? [])];
    return (e, n) => (scenario.narrowAt?.(e, n) ?? false) || lines.some((l) => polylineDistance(l, e, n) < AREA_GUIDE.laneM);
  }
  return scenario.narrowAt ? (e, n) => !!scenario.narrowAt(e, n) : () => false;
}

function polylineDistance(line, e, n) {
  let best = Infinity;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const ax = line[i], ay = line[i + 1], bx = line[i + 2], by = line[i + 3];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((e - ax) * dx + (n - ay) * dy) / L2));
    best = Math.min(best, Math.hypot(e - ax - k * dx, n - ay - k * dy));
  }
  return best;
}

/** The deepest berth her cable suits: all of it gives at least the guide's berth scope there. */
function berthDepthFor(anchors) {
  return Math.max(BERTH_DEPTH[0], Math.min(BERTH_DEPTH[1], anchors.gear.cableM / ANCHOR_GUIDE.berthScope));
}

/** How far from the berth's centre she may swing in `depth` m: the berth itself, the cable the guide
 *  gives there (at most all she has) laid out on the bottom, and her length. */
function swingRadius(anchors, spec, depth) {
  const cable = anchors.scopeGuide(depth);
  return ANCHOR_GUIDE.berthM + Math.sqrt(Math.max(0, cable * cable - depth * depth)) + spec.L;
}
