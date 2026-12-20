/* ==========================================================================
   Bridge 3D — AIS (no DOM)
   --------------------------------------------------------------------------
   Transponders on the traffic and own ship's receiver. Each transponder
   reports at the rate ITU-R M.1371 sets for its class, speed and course
   changes; the receiver keeps the latest report per MMSI, dead-reckons it to
   the present, and calls a target lost when its reports stop.

   What is the exercise's own (and labelled so): which vessels carry which
   class, the chance a message is missed, the VHF range factor, when a silent
   target counts as lost, and the automatic activation range.
   ========================================================================== */

import { overGround } from './colreg/sim-core.js';
import { KN, NM, TARGET_GUIDE, approach, velocity, isDangerous } from './targets.js';

/**
 * Nominal reporting interval (s), ITU-R M.1371-5 Annex 1 Tables 1 and 2
 * (class A; class B "CS"). `turning`: changing course.
 */
export function reportInterval(cls, { sogKn = 0, turning = false, status = 'underway' } = {}) {
  // An AIS-SART sends a burst of eight messages once a minute (IEC 61097-14).
  if (cls === 'SART') return 60;
  if (cls === 'B') return sogKn > 2 ? 30 : 180;
  if (status === 'anchored' || status === 'moored') return sogKn > 3 ? 10 : 180;
  if (sogKn > 23) return 2;
  if (sogKn > 14) return turning ? 2 : 6;
  return turning ? 10 / 3 : 10;
}

/** The exercise's guides for AIS. */
export const AIS_GUIDE = Object.freeze({
  /** Share of messages not received (slot collisions, fading). */
  lossRate: 0.04,
  /** VHF range (NM) per √(antenna height in m), both ends added: a little beyond the radar horizon. */
  vhfK: 2.5,
  /** A target is lost when this many nominal intervals pass without a report (at least `lostMinS`). */
  lostReports: 5, lostMinS: 30,
  /** Lost sleeping targets stay drawn this long at their last reported position (s); activated ones until acknowledged. */
  lostHoldS: 60,
  /** Sleeping targets inside this range are activated automatically (NM). */
  activateNm: 3,
  /**
   * Small craft activate nearer (NM): a Class B fishing vessel, or one making under `smallKn`, so a
   * fishing fleet does not activate whole. A net buoy is activated only when it is dangerous.
   */
  activateSmallNm: 1.5, smallKn: 5,
  /** Changing course, for the reporting rate: rate of turn above this (deg/min). */
  turningRotDegMin: 5,
  /** GNSS position noise of a reported position (m, one sigma). */
  gnssSigmaM: 4,
  /**
   * Reported targets the display presents at once. Beyond it, the dangerous and activated first, then
   * the nearest; an indication is given as the capacity is about to be exceeded (`capacityWarn`).
   */
  capacity: 256, capacityWarn: 0.95
});

/** AIS navigational status codes (ITU-R M.1371, message 1) for the traffic's statuses. */
export const NAV_STATUS = Object.freeze({
  underway: [0, 'Under way using engine'], pilot: [0, 'Under way using engine'], towing: [0, 'Under way using engine'],
  anchored: [1, 'At anchor'], nuc: [2, 'Not under command'], ram: [3, 'Restricted manoeuvrability'],
  cbd: [4, 'Constrained by her draught'], moored: [5, 'Moored'], trawling: [7, 'Engaged in fishing'],
  fishing: [7, 'Engaged in fishing'], sailing: [8, 'Under way sailing'], towed: [15, 'Not defined'],
  sart: [14, 'AIS-SART active']
});

/** Ship type text as AIS carries it (message 5 type codes, by meaning). */
const TYPE_TEXT = Object.freeze({
  container: 'Cargo', bulk: 'Cargo', coaster: 'Cargo', tanker: 'Tanker', lng: 'Tanker', cruise: 'Passenger',
  ferry: 'Passenger', tug: 'Tug', pilot: 'Pilot vessel', trawler: 'Fishing', sailboat: 'Sailing', motorboat: 'Pleasure craft'
});

/** Where the GNSS antenna sits, as a share of the length from the bow (the exercise's estimate). */
const ANTENNA_FROM_BOW = Object.freeze({
  container: 0.8, tanker: 0.86, bulk: 0.86, lng: 0.84, coaster: 0.82, cruise: 0.22, ferry: 0.3,
  tug: 0.35, pilot: 0.4, trawler: 0.4, sailboat: 0.5, motorboat: 0.45
});

/** Flag MIDs drawn for international traffic, and the coastal state's for local craft. */
const MIDS = Object.freeze([636, 538, 351, 352, 353, 354, 355, 356, 357, 215, 248, 249, 256, 229, 477, 563, 566, 371, 372, 311, 271, 271, 271]);

/** AIS text is 6-bit ASCII: upper case, no diacritics (a few signs kept, as a net buoy's charge in %). */
export function aisText(s, max = 20) {
  const map = { Ç: 'C', Ğ: 'G', İ: 'I', I: 'I', Ö: 'O', Ş: 'S', Ü: 'U', Â: 'A', Î: 'I', Û: 'U' };
  return String(s ?? '').toLocaleUpperCase('tr').replace(/[ÇĞİÖŞÜÂÎÛ]/g, (c) => map[c])
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9 .,'\-/()&%]/g, '').slice(0, max).trim();
}

/**
 * Which class a vessel carries, if any: a deterministic draw per ship. `fit`
 * 'none' leaves every target without AIS (radar only).
 * @returns {'A'|'B'|null}
 */
export function transponderClass(type, L, rng, fit = 'required') {
  if (fit === 'none') return null;
  if (type === 'barge') return null;
  if (type === 'sailboat' || type === 'motorboat') return rng() < 0.55 ? 'B' : null;
  if (type === 'trawler') return L >= 15 && rng() < 0.75 ? 'A' : rng() < 0.6 ? 'B' : null;
  return 'A';
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A transponder's static data for a ship (message 5 / 24). */
export function staticData(ship, cls, rng, localMid) {
  const { spec } = ship;
  // A ship drawn with another type's hull (a vehicle carrier with the ferry's) sends her own type, under her flag.
  const local = cls === 'B' || spec.type === 'pilot' || spec.type === 'tug' || (spec.type === 'ferry' && !spec.aisType);
  const flag = local ? null : MIDS[Math.floor(rng() * MIDS.length)];
  // Fishing vessels are the coast's own, Class A or B (the draw above kept, so the others' numbers stay the same).
  const mid = local || spec.type === 'trawler' ? localMid : flag;
  const mmsi = mid * 1e6 + Math.floor(rng() * 1e6);
  const callsign = cls === 'B' && rng() < 0.4 ? '' : `${LETTERS[Math.floor(rng() * 26)]}${LETTERS[Math.floor(rng() * 26)]}${LETTERS[Math.floor(rng() * 26)]}${Math.floor(rng() * 10)}`;
  const a = Math.round(spec.L * (ANTENNA_FROM_BOW[spec.type] ?? 0.5));
  const c = Math.round(spec.B / 2);
  return {
    mmsi, cls, callsign, name: aisText(spec.name), type: spec.aisType ?? TYPE_TEXT[spec.type] ?? 'Other',
    dims: { a, b: Math.round(spec.L) - a, c, d: Math.round(spec.B) - c }, length: Math.round(spec.L), beam: Math.round(spec.B),
    draught: cls === 'A' ? Math.round(spec.T * 10) / 10 : null,
    // Some class B units are fitted without a heading sensor: their HDG reads "not available".
    hasHeading: cls === 'A' || rng() < 0.4,
    hasRot: cls === 'A' && rng() < 0.7
  };
}

/**
 * Whether a target looks like a fishing net's marker buoy, from what it sends: a Class B set a few
 * metres long, no call sign, named as such buoys name themselves (NET MARK 3, BUOY7, 48188-2, a
 * battery's charge in %). The display's guess, as some ECDIS and plotters make it.
 */
export function looksLikeNetBuoy(st) {
  if (!st || st.cls !== 'B' || st.callsign || !(st.length <= 6)) return false;
  // A vessel's type (a pleasure craft, a fishing boat) says she is not one.
  if (st.type && st.type !== 'Other') return false;
  return /^(NET MARK ?\d+|BUOY ?\d+|\d+(-\d+)?)( \d{1,3}%)?$/.test((st.name ?? '').trim());
}

/** The antenna's position: `dims.a` back from the bow, on the centre line give or take `c`/`d`. */
function antennaPosition(ship, dims) {
  const h = ship.heading * Math.PI / 180;
  // c is the distance to port, d to starboard: an antenna nearer the starboard side has c > d.
  const back = dims.a - ship.spec.L / 2, side = (dims.c - dims.d) / 2;
  return [ship.e - Math.sin(h) * back + Math.cos(h) * side, ship.n - Math.cos(h) * back - Math.sin(h) * side];
}

/** Antenna height above the waterline (m): the exercise's estimate from the hull, or the set's own (an AIS-SART's). */
export const aisAntennaHeight = (spec) => spec.antennaM ?? Math.max(3, spec.D - spec.T + Math.min(40, spec.L * 0.12));

/**
 * Own ship's AIS: the traffic's transponders and the receiver.
 * @param {{seed:number, fit?:'required'|'none', localMid?:number, guide?:object}} opts
 */
export function createAis({ seed = 1, fit = 'required', localMid = 271, guide = AIS_GUIDE } = {}) {
  let r = (seed ^ 0xa15) >>> 0;
  const rng = () => {
    r = (r + 0x6d2b79f5) >>> 0;
    let t = r;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const units = new Map();      // ship id → { static, next, ship } or null (no AIS)
  const mmsiOwner = new Map();  // MMSI → the vessel transmitting it (a fleet craft's agent id while she is in the traffic)
  const targets = new Map();    // mmsi → received target
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  let pruneAt = 60;
  /** Received and presented at the last `list`, against the capacity. */
  const load = { received: 0, shown: 0, capacity: guide.capacity ?? Infinity };
  const rank = (t) => (t.dangerous || t.sart ? 0 : t.activated && t.state !== 'lost' ? 1 : t.activated ? 2 : 3);
  /** Where a sleeping target is activated by its range (m). */
  const activateRange = (tgt) => {
    if (tgt.netBuoy) return -Infinity;
    const small = tgt.static.cls === 'B' && (tgt.static.type === 'Fishing' || tgt.report.sog < guide.smallKn);
    return (small ? guide.activateSmallNm ?? guide.activateNm : guide.activateNm) * NM;
  };

  function unitFor(ship) {
    if (units.has(ship.id)) return units.get(ship.id);
    // A multiplayer exercise's ships come with the host's particulars (`ais`, null for none), so every
    // station reads the same MMSI for her.
    const given = ship.ais !== undefined;
    // An AIS-SART transmits whatever the traffic carries.
    const cls = ship.aisSart ? 'SART' : given ? (fit === 'none' ? null : ship.ais?.cls ?? null) : transponderClass(ship.spec.type, ship.spec.L, rng, fit);
    // Transponders start at a random point in their cycle.
    const u = cls ? { static: given ? ship.ais : staticData(ship, cls, rng, localMid), next: null, ship, rot: 0, hdg: null, t: null } : null;
    // Two transmitters on one MMSI would show as one target jumping between them: the later one in
    // sight takes the next free number (the same vessel back in the traffic keeps hers).
    if (u) {
      const who = ship.agent ?? ship.id;
      let mmsi = u.static.mmsi;
      while (mmsiOwner.has(mmsi) && mmsiOwner.get(mmsi) !== who) mmsi = mmsi % 1e6 === 999999 ? mmsi - 999999 : mmsi + 1;
      if (mmsi !== u.static.mmsi) u.static = { ...u.static, mmsi };
      mmsiOwner.set(mmsi, who);
      u.who = who;
    }
    units.set(ship.id, u);
    return u;
  }

  function report(u, time) {
    const ship = u.ship, st = u.static;
    const [cog, sog] = overGround(ship);
    const rot = u.rot;
    const [pe, pn] = antennaPosition(ship, st.dims);
    const [nav, navText] = NAV_STATUS[ship.status] ?? [15, 'Not defined'];
    return {
      t: time, e: pe + gauss() * guide.gnssSigmaM, n: pn + gauss() * guide.gnssSigmaM,
      // SOG to 0.1 kn, COG to 0.1°, HDG to 1°, ROT to 1°/min, as the message carries them.
      cog: (Math.round(cog * 10) / 10) % 360, sog: Math.round((sog / KN) * 10) / 10,
      hdg: st.hasHeading ? Math.round(ship.heading) % 360 : null,
      rot: st.hasRot ? Math.round(rot) : null,
      nav: st.cls === 'A' || st.sart ? nav : null, navText: st.cls === 'A' || st.sart ? navText : null, status: ship.status
    };
  }

  const intervalOf = (u, rep) => reportInterval(u.static.cls, {
    sogKn: rep ? rep.sog : (overGround(u.ship)[1] / KN),
    turning: Math.abs(u.rot) > guide.turningRotDegMin,
    status: u.ship.status
  });

  return {
    guide,
    targets,
    /** Received and presented targets at the last `list`, against the display's capacity. */
    load,
    /** Whether a ship carries AIS, and its static data. */
    unit: (ship) => unitFor(ship)?.static ?? null,
    /**
     * Runs the transponders up to `time` and receives what reaches own ship.
     * @param {number} time simulation time (s)
     * @param {object} own own ship (e, n, spec)
     * @param {object[]} ships the traffic
     */
    step(time, own, ships) {
      const ownH = aisAntennaHeight(own.spec);
      for (const ship of ships) {
        if (ship.alive === false) continue;
        const u = unitFor(ship);
        if (!u) continue;
        // The fleet's craft on their tracks are made anew when she comes back to their water: the
        // transponder follows the craft of that id now.
        if (u.ship !== ship) u.ship = ship;
        // Rate of turn (deg/min) from the heading, smoothed over about 5 s as a ROT sensor reads.
        if (u.t !== null && time > u.t) {
          const d = ((ship.heading - u.hdg + 540) % 360) - 180, dt = time - u.t;
          u.rot += ((d / dt) * 60 - u.rot) * Math.min(1, dt / 5);
        }
        u.hdg = ship.heading; u.t = time;
        if (u.next === null) u.next = time + rng() * intervalOf(u, null);
        if (time < u.next) continue;
        const rep = report(u, time);
        u.next = time + intervalOf(u, rep) * (0.95 + rng() * 0.1);
        const range = Math.hypot(ship.e - own.e, ship.n - own.n);
        const vhf = guide.vhfK * (Math.sqrt(ownH) + Math.sqrt(aisAntennaHeight(ship.spec))) * NM;
        if (range > vhf || rng() < guide.lossRate) continue;
        let tgt = targets.get(u.static.mmsi);
        if (!tgt) {
          // An AIS-SART is shown activated from its first report, and is never put to sleep by the display.
          const sart = !!u.static.sart;
          tgt = { mmsi: u.static.mmsi, static: u.static, report: null, interval: 10, activated: sart, manual: false, lostAt: null, firstAt: time, netBuoy: looksLikeNetBuoy(u.static), sart,
            // A ship with a trainee on her bridge (a seat's: js/net/codec.js seatId).
            player: ship.seat != null || ship.id <= -10 };
          targets.set(tgt.mmsi, tgt);
        }
        tgt.report = rep;
        tgt.interval = intervalOf(u, rep);
        tgt.lostAt = null;
      }
      // Transponders not stepped for five minutes (ships gone, craft of the fleet left astern) are
      // forgotten; one that comes back starts its cycle again with the same particulars.
      if (time >= pruneAt) {
        pruneAt = time + 60;
        for (const [id, u] of units) {
          if (!u || u.t === null || time - u.t <= 300) continue;
          // Her number stays hers (mmsiOwner) for when she comes back.
          units.delete(id);
        }
      }
      // Silent targets: lost after the guide's number of missed reports; dropped after the hold.
      for (const [mmsi, tgt] of targets) {
        const silent = time - tgt.report.t;
        if (tgt.lostAt === null && silent > Math.max(guide.lostMinS, guide.lostReports * tgt.interval)) tgt.lostAt = time;
        // An activated target's loss is an alert: it stays at its last reported position until
        // the loss is acknowledged (or reports resume). A sleeping one is dropped after the hold.
        if (tgt.lostAt !== null && !tgt.activated && time - tgt.lostAt > guide.lostHoldS) targets.delete(mmsi);
      }
    },
    /** Drops a lost target once its loss has been acknowledged. */
    dismissLost(mmsi) {
      const t = targets.get(mmsi);
      if (!t || t.lostAt === null) return false;
      targets.delete(mmsi);
      return true;
    },
    /** Activates or puts to sleep a target (the user's choice). */
    activate(mmsi, on = true) {
      const t = targets.get(mmsi);
      // An AIS-SART is not put to sleep.
      if (t) { t.activated = on || t.sart; t.manual = on; }
      return !!t;
    },
    /**
     * Every received target, dead-reckoned to `time`, against own ship's motion over the ground.
     * @param {{e:number, n:number, cog:number, sog:number}} ownNow own position and COG (deg) / SOG (m/s)
     */
    list(time, ownNow, tguide = TARGET_GUIDE) {
      const [ove, ovn] = velocity(ownNow.cog, ownNow.sog);
      const ownV = { e: ownNow.e, n: ownNow.n, ve: ove, vn: ovn };
      const out = [];
      for (const tgt of targets.values()) {
        const rep = tgt.report;
        const lost = tgt.lostAt !== null;
        // Lost: the last reported position, not a prediction from it.
        const dt = lost ? 0 : time - rep.t;
        const [ve, vn] = velocity(rep.cog, rep.sog * KN);
        const e = rep.e + ve * dt, n = rep.n + vn * dt;
        const a = approach(ownV, { e, n, ve, vn });
        if (lost) { a.cpa = null; a.tcpa = null; a.bcr = null; a.bct = null; }
        const dangerous = !lost && isDangerous(a, tguide);
        // Sleeping targets that come close or become dangerous are activated (and stay so): small
        // craft nearer, a net buoy only when dangerous.
        if (!lost && !tgt.activated && (dangerous || a.range < activateRange(tgt))) tgt.activated = true;
        out.push({
          kind: 'ais', id: `ais${tgt.mmsi}`, mmsi: tgt.mmsi, static: tgt.static, report: rep, age: time - rep.t, netBuoy: tgt.netBuoy, sart: tgt.sart, player: tgt.player,
          e, n, cog: rep.cog, sog: rep.sog, hdg: rep.hdg, rot: rep.rot, ve, vn,
          state: lost ? 'lost' : tgt.activated ? 'activated' : 'sleeping', activated: tgt.activated, manual: tgt.manual, dangerous, ...a
        });
      }
      load.received = out.length;
      // Over capacity (a fishing fleet): the dangerous, then the activated, then the nearest sleeping.
      if (out.length > load.capacity) {
        out.sort((p, q) => rank(p) - rank(q) || p.range - q.range);
        out.length = load.capacity;
      }
      load.shown = out.length;
      return out;
    }
  };
}
