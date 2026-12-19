/* ==========================================================================
   Bridge 3D — Target tracking, TT / ARPA (no DOM)
   --------------------------------------------------------------------------
   Each antenna revolution the radar extracts plots: the echoes of ships and
   marks it can see, with range and bearing noise and the glint of a long
   hull. Acquired targets are tracked by an alpha-beta filter over the
   ground: a growing-memory start that settles to fixed gains, a gate around
   the predicted position, and a lost target after a run of missed scans.
   A trend shows after the first minute and the steady-state vector after
   three, the times IEC 62388 sets for the tracking performance.

   The filter, the noise and the counts are the exercise's guides.
   ========================================================================== */

import { KN, NM, TARGET_GUIDE, approach, courseSpeed, isDangerous, velocity } from './targets.js';
import { RAIN_GUIDE } from './radar.js';

const RAD = Math.PI / 180;
const EARTH_K = 4 / 3 * 6371000;

/** The exercise's guides for target tracking. */
export const TT_GUIDE = Object.freeze({
  /** One antenna revolution at 24 rpm (s). */
  scanS: 2.5,
  /** Plot noise: range sigma (m) plus a share of the range, bearing sigma (deg). */
  rangeSigmaM: 12, rangeSigmaShare: 0.002, bearingSigmaDeg: 0.3,
  /** Chance of a plot from a ship's echo per scan; small craft are weaker and sea clutter hides them close in. */
  pdShip: 0.96, pdSmall: 0.82, clutterNm: 1.5,
  /** Furthest a plot is extracted (NM). */
  maxNm: 24,
  /** Fixed gains the filter settles to (critically damped: beta = alpha^2 / (2 - alpha)). */
  alpha: 0.06,
  /** Gate radius (m): a floor, a share of the range, and wider while acquiring. */
  gateM: 120, gateShare: 0.012, acquireGateM: 350,
  /** Missed scans that make a track lost; a lost track stays, at its last position, until its loss is acknowledged. */
  lostScans: 5,
  /** Trend after this time, steady-state vector after that (s). */
  trendS: 60, steadyS: 180,
  /** A track restarts its gains after this many scans with the plot far off the prediction. */
  manoeuvreScans: 2, manoeuvreSigma: 3.5,
  /**
   * A slower manoeuvre shows in the filtered vector instead: from shortly
   * before the track is steady, a course change over this (deg) or a speed
   * change over this (kn) within `historyS` restarts the steady clock. The
   * vector is compared at every past-position tick, and is steady only once a
   * comparison in that last stretch has found it unchanged.
   */
  steadyCourseDeg: 5, steadySpeedKn: 1,
  /** Past positions: one every `historyS`, `historyN` kept. */
  historyS: 30, historyN: 6,
  /** Tracks at once (IEC 62388, category 1 ships: 40). */
  capacity: 40,
  /** A click acquires the nearest plot within this (m, and a share of the display range). */
  pickM: 250,
  /** The first automatic acquisition zone as a run starts: a ring round own ship (NM). */
  autoInnerNm: 3, autoOuterNm: 6,
  /** A zone set by hand: at least this deep (m) and within the furthest plot. */
  zoneMinM: 0.2 * 1852,
  /** AIS and a TT are one target when within these. */
  assocM: 250, assocShare: 0.015, assocCourseDeg: 25, assocSpeedKn: 3
});

/** Radar antenna height (m): the exercise's estimate from own ship's hull. */
export const radarAntenna = (spec) => Math.min(45, Math.max(10, spec.D - spec.T + spec.L * 0.11));

/** Echo top of a ship (m): the exercise's estimate, as the radar picture uses. */
export const echoHeight = (spec) => Math.max(4, spec.D - spec.T + Math.min(30, spec.L * 0.09));

/**
 * Whether the radar sees a point target: above the sea horizon and not in the
 * shadow of land between. `heightAt(e, n)` is the terrain or seabed height.
 */
export function inSight(own, antenna, e, n, top, heightAt) {
  const r = Math.hypot(e - own.e, n - own.n);
  const horizon = Math.sqrt(2 * EARTH_K) * (Math.sqrt(antenna) + Math.sqrt(top));
  if (r > horizon) return false;
  if (!heightAt) return true;
  // Elevation of the target's top as seen from the antenna, against the land in between.
  const drop = (d) => (d * d) / (2 * EARTH_K);
  const toTop = (top - antenna - drop(r)) / r;
  const steps = Math.min(60, Math.max(4, Math.ceil(r / 120)));
  for (let k = 1; k < steps; k++) {
    const d = (r * k) / steps;
    const h = heightAt(own.e + ((e - own.e) * k) / steps, own.n + ((n - own.n) * k) / steps);
    if (h > 0 && (h - antenna - drop(d)) / d > toTop) return false;
  }
  return true;
}

/**
 * One scan's plots: the radar's view of the ships and marks around own ship.
 * @param {object} own own ship (e, n, spec)
 * @param {{e, n, spec?, size?, height?, small?, id?}[]} objects ships (with spec) and marks (with size/height)
 * @param {{heightAt?, rng, seaState?:number, guide?}} env
 */
export function radarPlots(own, objects, { heightAt = null, rng = Math.random, seaState = 0.4, rain = 0, guide = TT_GUIDE } = {}) {
  const antenna = radarAntenna(own.spec);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const out = [];
  for (const o of objects) {
    if (o.alive === false) continue;
    const de = o.e - own.e, dn = o.n - own.n;
    const r = Math.hypot(de, dn);
    if (r < 30 || r > guide.maxNm * NM) continue;
    const top = o.spec ? echoHeight(o.spec) : (o.height ?? 4);
    if (!inSight(own, antenna, o.e, o.n, top, heightAt)) continue;
    const small = o.spec ? o.spec.L < 25 : true;
    let pd = small ? guide.pdSmall : guide.pdShip;
    if (small && r < guide.clutterNm * NM) pd *= 1 - 0.5 * Math.min(1, seaState);
    // Rain hides small echoes in its clutter near the ship and weakens them; a ship's solid echo loses
    // only a little, more the further it is behind the rain (the exercise's model).
    if (rain > 0) pd *= (small ? 1 - 0.5 * rain * Math.exp(-r / RAIN_GUIDE.reachM) : 1) * (small ? 1 - 0.15 * rain : 1 - 0.06 * rain * Math.min(1, r / RAIN_GUIDE.plotM));
    if (rng() > pd) continue;
    // The echo's centre wanders along a long hull (glint).
    const L = o.spec?.L ?? 0;
    const h = (o.heading ?? 0) * RAD, along = (rng() - 0.5) * L * 0.5;
    const pe = o.e + Math.sin(h) * along, pn = o.n + Math.cos(h) * along;
    const pr = Math.hypot(pe - own.e, pn - own.n) + gauss() * (guide.rangeSigmaM + guide.rangeSigmaShare * r);
    const pb = Math.atan2(pe - own.e, pn - own.n) + gauss() * guide.bearingSigmaDeg * RAD;
    out.push({ e: own.e + Math.sin(pb) * pr, n: own.n + Math.cos(pb) * pr, range: pr, source: o.id ?? null });
  }
  return out;
}

/**
 * The tracker. `scan(time, plots, own)` once per antenna revolution;
 * `acquire(e, n)` from a click; `list(time, ownNow)` for the displays.
 */
/**
 * The acquisition zones (IEC 62388, automatic acquisition): two, each a ring or a ring sector round own
 * ship, its bearings relative to her head (°, clockwise from `from` to `to`; equal bearings are all
 * round), its ranges in m. A run starts with the guide's ring as the first and the second off.
 */
export const ZONES = 2;
export function startZones(guide = TT_GUIDE) {
  return [
    { on: true, inner: guide.autoInnerNm * NM, outer: guide.autoOuterNm * NM, from: 0, to: 0 },
    { on: false, inner: 0, outer: 0, from: 0, to: 0 }
  ];
}

/** A zone's arc (°, more than 0 and at most 360). */
export function zoneSpan(z) {
  const d = ((z.to - z.from) % 360 + 360) % 360;
  return d < 1e-6 ? 360 : d;
}

/** Whether a point `de`, `dn` m east and north of own ship is in zone `z`, she heading `heading` (°T). */
export function inZone(z, de, dn, heading) {
  if (!z.on) return false;
  const r = Math.hypot(de, dn);
  if (r < z.inner || r > z.outer) return false;
  const span = zoneSpan(z);
  if (span >= 360) return true;
  const rel = ((Math.atan2(de, dn) / RAD - heading - z.from) % 360 + 720) % 360;
  return rel <= span;
}

/**
 * A zone from two corners clicked on the PPI, each a range (m) and a bearing relative to her head (°):
 * clockwise from the first to the second, between their ranges. Bearings within 3° of each other make a
 * ring. Returns the zone, or a reason it cannot be one.
 */
export function zoneFrom(a, b, guide = TT_GUIDE) {
  const inner = Math.min(a.range, b.range), outer = Math.min(Math.max(a.range, b.range), guide.maxNm * NM);
  if (outer - inner < guide.zoneMinM) return { error: `at least ${(guide.zoneMinM / NM).toFixed(1)} NM deep` };
  const norm = (x) => ((x % 360) + 360) % 360;
  const from = norm(a.bearing), d = norm(b.bearing - a.bearing);
  const to = d < 3 || d > 357 ? from : norm(b.bearing);
  return { zone: { on: true, inner, outer, from, to } };
}

export function createTracker({ guide = TT_GUIDE } = {}) {
  const tracks = [];
  let auto = false;
  let lastPlots = [];
  let lastScanTime = null;
  let pending = [];             // unassociated plots in an acquisition zone, from the last scan
  const zones = startZones(guide);
  const betaOf = (a) => (a * a) / (2 - a);

  function freeId() {
    for (let id = 1; id <= guide.capacity; id++) if (!tracks.some((t) => t.id === id)) return id;
    return null;
  }

  /**
   * @param {object} plot
   * @param {number} time the plot's scan time
   * @param {number} [acquired] when the operator acquired it (defaults to the scan time)
   * @param {boolean} [isAuto] acquired automatically
   */
  function start(plot, time, acquired = time, isAuto = false) {
    const id = freeId();
    if (id === null) return null;
    const t = {
      id, e: plot.e, n: plot.n, ve: 0, vn: 0, k: 1, born: acquired, settled: acquired, last: time, missed: 0, outliers: 0,
      lostAt: null, history: [], histClock: time, vRef: null, confirmed: null, source: plot.source, auto: isAuto,
      // An automatically acquired target is announced until the operator acknowledges it.
      announce: isAuto
    };
    tracks.push(t);
    return t;
  }

  const sigmaAt = (r) => guide.rangeSigmaM + guide.rangeSigmaShare * r + r * guide.bearingSigmaDeg * RAD;
  const gateOf = (t, r) => (t.k < 4 ? guide.acquireGateM : 0) + Math.max(guide.gateM, guide.gateShare * r, 4 * sigmaAt(r));

  return {
    guide,
    tracks,
    get auto() { return auto; },
    set auto(v) { auto = !!v; pending = []; },
    /** The acquisition zones (see startZones); `setZone` changes one, and a plot waiting in it starts again. */
    zones,
    setZone(i, z) { Object.assign(zones[i], z); pending = []; },
    /** Acquires the plot nearest (e, n) from the latest scan; returns the track or a reason. */
    acquire(e, n, time, pickM = guide.pickM) {
      let best = null, bd = pickM;
      for (const p of lastPlots) {
        const d = Math.hypot(p.e - e, p.n - n);
        if (d < bd) { bd = d; best = p; }
      }
      if (!best) return { error: 'No echo there to acquire' };
      if (tracks.some((t) => t.lostAt === null && Math.hypot(t.e - best.e, t.n - best.n) < guide.gateM)) return { error: 'Already tracked' };
      // The plot was measured at its scan, not at the click: the filter runs on scan times,
      // the operator's acquisition time is kept apart for the track's age.
      const t = start(best, lastScanTime ?? time, time);
      return t ? { track: t } : { error: `Tracking capacity full (${guide.capacity})` };
    },
    /** Cancels one track (by number), or every track with `null`. */
    cancel(id = null) {
      for (let i = tracks.length - 1; i >= 0; i--) if (id === null || tracks[i].id === id) tracks.splice(i, 1);
    },
    /** The operator has acknowledged an automatically acquired target. */
    confirm(id) {
      const t = tracks.find((x) => x.id === id);
      if (t) t.announce = false;
      return !!t;
    },
    /** Drops a lost track once its loss has been acknowledged. */
    dismissLost(id) {
      const i = tracks.findIndex((t) => t.id === id && t.lostAt !== null);
      if (i >= 0) tracks.splice(i, 1);
      return i >= 0;
    },
    /** One antenna revolution. */
    scan(time, plots, own) {
      lastPlots = plots;
      lastScanTime = time;
      const dt = guide.scanS;
      // Predict, then gate: every (track, plot) pair inside the gate, nearest first.
      const pairs = [];
      for (const t of tracks) {
        if (t.lostAt !== null) continue;
        const span = time - t.last;
        t.pe = t.e + t.ve * span; t.pn = t.n + t.vn * span;
        const r = Math.hypot(t.pe - own.e, t.pn - own.n);
        const gate = gateOf(t, r) + (t.missed * dt * Math.max(2, Math.hypot(t.ve, t.vn))) * 0.5;
        for (let i = 0; i < plots.length; i++) {
          const d = Math.hypot(plots[i].e - t.pe, plots[i].n - t.pn);
          if (d < gate) pairs.push([d, t, i]);
        }
      }
      pairs.sort((a, b) => a[0] - b[0]);
      const usedT = new Set(), usedP = new Set();
      for (const [d, t, i] of pairs) {
        if (usedT.has(t) || usedP.has(i)) continue;
        usedT.add(t); usedP.add(i);
        const p = plots[i], span = Math.max(1e-3, time - t.last);
        const r = Math.hypot(p.e - own.e, p.n - own.n);
        // A plot far off the prediction on consecutive scans means the target is manoeuvring: restart the gains.
        if (t.k >= 6 && d > guide.manoeuvreSigma * sigmaAt(r)) {
          t.outliers++;
          // The new motion has to settle again before the track is called steady.
          if (t.outliers >= guide.manoeuvreScans) { t.k = Math.min(t.k, 4); t.outliers = 0; t.settled = time; }
        } else t.outliers = 0;
        t.k++;
        let a, b;
        if (t.k === 2) { a = 1; b = 1; }
        else {
          // Growing memory (least squares over the scans so far) until the fixed gains are reached.
          a = Math.max(guide.alpha, (2 * (2 * t.k - 1)) / (t.k * (t.k + 1)));
          b = Math.max(betaOf(guide.alpha), 6 / (t.k * (t.k + 1)));
        }
        const re = p.e - t.pe, rn = p.n - t.pn;
        t.e = t.pe + a * re; t.n = t.pn + a * rn;
        t.ve += (b * re) / span; t.vn += (b * rn) / span;
        t.last = time; t.missed = 0; t.source = p.source;
      }
      for (const t of tracks) {
        if (t.lostAt !== null || usedT.has(t)) continue;
        t.missed++;
        // Lost: the symbol stays at the last position the radar measured.
        if (t.missed >= guide.lostScans) t.lostAt = time;
      }
      // Past positions, and the hold on lost tracks.
      for (let i = tracks.length - 1; i >= 0; i--) {
        const t = tracks[i];
        if (t.lostAt === null && time - t.histClock >= guide.historyS) {
          t.histClock = time;
          t.history.push({ e: t.e, n: t.n });
          if (t.history.length > guide.historyN) t.history.shift();
          // The filtered vector at every tick, whatever the track's age. Close to steady or steady,
          // a turn or a speed change since the last tick restarts the steady clock, and an unchanged
          // vector confirms it: only a confirmed vector is called steady.
          if (t.vRef && time - t.settled >= guide.steadyS - guide.historyS) {
            const s0 = Math.hypot(t.vRef.ve, t.vRef.vn), s1 = Math.hypot(t.ve, t.vn);
            const dc = s0 > 1 && s1 > 1 ? Math.abs(((Math.atan2(t.ve, t.vn) - Math.atan2(t.vRef.ve, t.vRef.vn)) * 180 / Math.PI + 540) % 360 - 180) : 0;
            if (dc > guide.steadyCourseDeg || Math.abs(s1 - s0) > guide.steadySpeedKn * KN) t.settled = Math.max(t.settled, time);
            else t.confirmed = time;
          }
          t.vRef = { ve: t.ve, vn: t.vn };
        }
      }
      // Automatic acquisition: a plot in a zone, not tracked, seen on two scans running.
      if (auto) {
        const zoned = (p) => zones.some((z) => inZone(z, p.e - own.e, p.n - own.n, own.heading));
        const fresh = plots.filter((p, i) => !usedP.has(i) && zoned(p));
        for (const p of fresh) {
          if (pending.some((q) => Math.hypot(q.e - p.e, q.n - p.n) < guide.acquireGateM)) start(p, time, time, true);
        }
        pending = fresh;
      }
    },
    /** Every track for the displays, against own ship's motion over the ground. */
    list(time, ownNow, tguide = TARGET_GUIDE) {
      const [ove, ovn] = velocity(ownNow.cog, ownNow.sog);
      const ownV = { e: ownNow.e, n: ownNow.n, ve: ove, vn: ovn };
      return tracks.map((t) => {
        const lost = t.lostAt !== null;
        const span = lost ? 0 : time - t.last;
        const e = t.e + t.ve * span, n = t.n + t.vn * span;
        const age = time - t.born;
        const trend = !lost && age >= guide.trendS;
        const [cog, sogMs] = courseSpeed(t.ve, t.vn);
        const a = approach(ownV, { e, n, ve: t.ve, vn: t.vn });
        // A lost track's CPA and TCPA would be guesses: they are not shown.
        if (lost) { a.cpa = null; a.tcpa = null; a.bcr = null; a.bct = null; }
        return {
          kind: 'tt', id: `tt${t.id}`, number: t.id, e, n, ve: t.ve, vn: t.vn, cog, sog: sogMs / KN, age,
          state: lost ? 'lost' : trend ? 'tracking' : 'acquiring', steady: !lost && time - t.settled >= guide.steadyS && t.confirmed !== null && t.confirmed - t.settled >= guide.steadyS - guide.historyS,
          dangerous: !lost && trend && isDangerous(a, tguide), history: t.history, source: t.source, auto: t.auto, announce: !lost && t.announce, ...a
        };
      });
    }
  };
}

/**
 * Pairs each TT with the AIS target it is (nearest within the guide's
 * position, course and speed limits). Returns a Map of TT id → AIS id.
 */
export function associate(tts, aisTargets, guide = TT_GUIDE) {
  const out = new Map();
  const taken = new Set();
  for (const t of tts) {
    if (t.state !== 'tracking') continue;
    let best = null, bd = Infinity;
    for (const a of aisTargets) {
      if (a.state === 'lost' || taken.has(a.id)) continue;
      const d = Math.hypot(a.e - t.e, a.n - t.n);
      if (d > Math.max(guide.assocM, guide.assocShare * t.range)) continue;
      if (Math.abs(a.sog - t.sog) > guide.assocSpeedKn) continue;
      const dc = Math.abs(((a.cog - t.cog + 540) % 360) - 180);
      if (a.sog > 2 && t.sog > 2 && dc > guide.assocCourseDeg) continue;
      if (d < bd) { bd = d; best = a; }
    }
    if (best) { out.set(t.id, best.id); taken.add(best.id); }
  }
  return out;
}

/**
 * One picture from both sensors: every AIS target, and the tracks that are
 * not an AIS target already. An associated pair is shown once, as the AIS
 * target (IEC 62388's default), carrying the track's number; it is judged
 * dangerous on the AIS data it shows, so the alert and the readout agree, and
 * a sleeping AIS target that the radar tracks counts as activated. A track
 * acquired automatically stays announced through the pair until acknowledged.
 */
export function fuseTargets(tts, aisTargets, guide = TT_GUIDE) {
  const pairs = associate(tts, aisTargets, guide);
  const byAis = new Map([...pairs].map(([tt, ais]) => [ais, tts.find((t) => t.id === tt)]));
  const out = [];
  for (const a of aisTargets) {
    const tt = byAis.get(a.id);
    if (!tt) { out.push(a); continue; }
    // Reports stopped but the radar still has it: the track stands in.
    if (a.state === 'lost') { pairs.delete(tt.id); continue; }
    out.push({
      ...a, tt: tt.number, ttId: tt.id, announce: !!tt.announce,
      state: a.state === 'sleeping' ? 'activated' : a.state
    });
  }
  for (const t of tts) if (!pairs.has(t.id)) out.push(t);
  return out;
}
