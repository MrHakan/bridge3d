/* ==========================================================================
   Bridge 3D — NAVTEX receiver (no DOM)
   --------------------------------------------------------------------------
   The GMDSS station's NAVTEX receiver on 518 kHz: the messages of the
   stations and subjects it accepts, each in its ZCZC B1B2B3B4 … NNNN frame,
   the alarm on a search-and-rescue message, and the run's maritime safety
   information. With the warning set up, the run writes the messages: a
   drifting container on her passage (it is in the water, drifting with the
   current, on the radar as a weak echo), a light on her passage reported
   unlit (dark in the 3D view; the chart still shows it) and a SAR message.
   The panel is js/gmdss/navtex-panel.js.

   From the IMO NAVTEX Manual (2017) and MSC.1/Circ.1403/Rev.2: B1 is the
   station, B2 the subject, B3B4 the serial (00: always printed); A, B, D
   and L cannot be rejected; a D message sounds the alarm. The Turkish
   stations' letters, positions and slots are those of the ITU list of
   NAVTEX stations (2021); FWC Bandırma writes the Turkish forecasts. The
   fictional strait's station is this simulator's. The 490 kHz national
   service is not modelled.
   ========================================================================== */

import { mulberry32, STRAIT } from '../colreg/sim-core.js';
import { fmtPos } from './satc.js';

/** Exercise guide (not IMO figures). */
export const NAVTEX_GUIDE = Object.freeze({
  /** Pass a reported hazard at least this far off (m), hull to hazard. */
  clearM: 150,
  /** Read the warning before she comes within this distance of the hazard (m). */
  readBeforeM: 1852,
  /** The SAR message's alarm answered and the message read within (s). */
  sarReadS: 120,
  /** How far ahead on her passage the container is reported (m). */
  aheadM: 5200
});

export const NAVTEX_DRILLS = Object.freeze({
  off: 'Off: the receiver with the routine messages',
  warning: 'Maritime safety information: a drifting container, an unlit light and a SAR message'
});

/** B2 subject indicators (IMO NAVTEX Manual 2017, Annex 4). I and M to U are not used. */
export const NAVTEX_SUBJECTS = Object.freeze({
  A: 'Navigational warnings', B: 'Meteorological warnings', C: 'Ice reports',
  D: 'Search and rescue information, piracy warnings', E: 'Meteorological forecasts',
  F: 'Pilot and VTS messages', G: 'AIS service messages', H: 'LORAN messages',
  J: 'GNSS messages', K: 'Other electronic navaid messages', L: 'Navigational warnings, additional to A',
  V: 'Special services', W: 'Special services', X: 'Special services', Y: 'Special services', Z: 'No messages on hand'
});
/** Subjects the receiver will not let her reject (MSC.1/Circ.1403/Rev.2). */
export const NAVTEX_LOCKED = Object.freeze(['A', 'B', 'D', 'L']);
export const NAVTEX_LETTERS = Object.freeze('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''));

/**
 * Stations on 518 kHz: B1, name, position, range (NM) and the first slot (min past 00 UTC; every
 * 4 h after). The Turkish and Greek stations from the ITU list; 'X' is the fictional strait's.
 */
export const NAVTEX_STATIONS = Object.freeze([
  { id: 'D', name: 'Istanbul', lat: 41.067, lon: 28.95, rangeNm: 400, slot: 30 },
  { id: 'E', name: 'Samsun', lat: 41.383, lon: 36.183, rangeNm: 400, slot: 40 },
  { id: 'F', name: 'Antalya', lat: 36.15, lon: 32.433, rangeNm: 400, slot: 50 },
  { id: 'I', name: 'Izmir', lat: 38.267, lon: 26.267, rangeNm: 400, slot: 80 },
  { id: 'J', name: 'Varna', lat: 43.067, lon: 27.783, rangeNm: 350, slot: 90 },
  { id: 'L', name: 'Limnos', lat: 39.907, lon: 25.181, rangeNm: 400, slot: 110 },
  { id: 'X', name: 'Strait Radio (fictional)', lat: 38.5, lon: -30, rangeNm: 400, slot: 20, fictional: true }
].map(Object.freeze));

const RAD = Math.PI / 180;
const hhmm = (s) => {
  const m = Math.floor((((s % 86400) + 86400) % 86400) / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
};
const distNm = (a, b) => {
  const dLat = (b.lat - a.lat) * 60, dLon = (b.lon - a.lon) * 60 * Math.cos(((a.lat + b.lat) / 2) * RAD);
  return Math.hypot(dLat, dLon);
};
const COMPASS = ['NORTHERLY', 'NORTHEASTERLY', 'EASTERLY', 'SOUTHEASTERLY', 'SOUTHERLY', 'SOUTHWESTERLY', 'WESTERLY', 'NORTHWESTERLY'];
const BEAUFORT = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
const force = (kn) => BEAUFORT.findIndex((k) => kn < k) === -1 ? 12 : BEAUFORT.findIndex((k) => kn < k);

/** The stations in range of (lat, lon), nearest first; the fictional strait's only in its own waters. */
export function stationsFrom(lat, lon, { fictional = false } = {}) {
  return NAVTEX_STATIONS.filter((s) => !!s.fictional === fictional)
    .map((s) => ({ ...s, distNm: distNm({ lat, lon }, s) }))
    .filter((s) => s.distNm <= s.rangeNm)
    .sort((a, b) => a.distNm - b.distNm);
}

/** The last scheduled broadcast of a station at or before `utc` (s of the day). */
export function lastSlot(station, utc) {
  const slot = station.slot * 60, period = 4 * 3600;
  return slot + Math.floor((utc - slot) / period) * period;
}

/**
 * Where on her passage the reported container lies, `ahead` m on: in her lane of the strait (the
 * real straits' axis, up the fictional strait's eastern side). Null in open water.
 */
export function hazardAhead({ scenario, areaId, own, seed = 1, ahead = NAVTEX_GUIDE.aheadM }) {
  const r = mulberry32((seed ^ 0xc0a7) >>> 0);
  if (scenario?.axis) {
    const ax = scenario.axis, d0 = ax.locate(own.e, own.n).dist;
    const p = ax.at(Math.min(ax.length - 600, d0 + ahead + r() * 800));
    const off = 0.45 * Math.max(60, p.half - 140) + (r() - 0.5) * 60;
    return { e: p.e + p.un * off, n: p.n - p.ue * off };
  }
  if (areaId === 'fictional') {
    // On her track up the eastern side, short of the ferries' first crossing.
    const n = own.n + ahead * 0.85 + r() * 600;
    return { e: STRAIT.centre(n) + 380 + (r() - 0.5) * 120, n };
  }
  return null;
}

/**
 * A light on her passage to report unlit: a charted light 1.5 to 12 km on along the axis, near the
 * water; a minor one if there is one. Null in open water.
 */
export function lightAhead({ scenario, chart, own, seed = 1 }) {
  const lights = (chart?.lights ?? []).filter((l) => l.name && l.chart);
  const r = mulberry32((seed ^ 0x11e7) >>> 0);
  let pick = [];
  if (scenario?.axis) {
    const d0 = scenario.axis.locate(own.e, own.n).dist;
    pick = lights.filter((l) => {
      const p = scenario.axis.locate(l.e, l.n);
      return p.dist > d0 + 1500 && p.dist < d0 + 12000 && Math.abs(p.lateral) < p.half + 900;
    });
  } else pick = lights.filter((l) => l.n > own.n + 1500);
  const minor = pick.filter((l) => !l.major);
  const from = minor.length ? minor : pick;
  return from.length ? from[Math.floor(r() * from.length)] : null;
}

/**
 * @param {object} o
 * @param {number} [o.seed]
 * @param {'off'|'warning'} [o.mode]
 * @param {{lat:number, lon:number}} o.at  where she starts
 * @param {string} [o.areaId]
 * @param {string} [o.waters]  the sea area's name in the messages
 * @param {{e:number, n:number}|null} [o.hazard]  the container's reported position (mode 'warning')
 * @param {object|null} [o.unlit]  the chart light reported unlit (mode 'warning')
 * @param {(e:number, n:number) => number[]} [o.toLatLon]
 * @param {{windFrom:number, windKn:number, sea:string, visibility:string}} [o.weather]
 * @param {number} [o.utc0]  the run's start, s of the day UTC
 * @param {object|null} [o.record]
 * @param {() => number} [o.clock]
 */
export function createNavtex({
  seed = 1, mode = 'off', at, areaId = '', waters = 'THE STRAIT', hazard = null, unlit = null,
  toLatLon = () => [at.lat, at.lon], weather = {}, utc0 = 9.5 * 3600, record = null, clock = () => 0
}) {
  const rng = mulberry32((seed ^ 0x7e8) >>> 0);
  const fictional = areaId === 'fictional' || areaId === 'imazu' || at.lon < -10;
  const stations = stationsFrom(at.lat, at.lon, { fictional });
  // The station whose coverage this is: Istanbul's covers the Marmara and both straits (FWC Bandırma).
  const home = stations.find((s) => s.id === (fictional ? 'X' : 'D')) ?? null;
  const med = !fictional;
  const mrcc = med ? 'MRCC ANKARA' : 'MRCC DELGADA';
  const issuer = (n) => med ? `TURNHOS N/W : ${n}/26` : `COASTAL WARNING STRAIT ${n}/26`;
  const serial = (() => { let k = 10 + Math.floor(rng() * 60); return () => (k = k >= 99 ? 1 : k + 1); })();
  const plan = [];
  const posOf = (e, n) => fmtPos(...toLatLon(e, n));
  const nav = {
    mode, drill: mode === 'warning', stations, home, mrcc, waters,
    accept: { stations: new Set(NAVTEX_LETTERS), subjects: new Set(NAVTEX_LETTERS) },
    messages: [], rejected: [], alarm: false, alarmAck: false,
    hazard: null, unlit: mode === 'warning' ? unlit : null,
    rev: 0,
    utc: () => utc0 + clock(), hhmm: () => hhmm(utc0 + clock()),
    toggleStation, toggleSubject, read, ack, step, frame
  };
  const bump = () => { nav.rev++; };

  if (home) {
    // The last scheduled broadcast before the run: the forecast and what was in force.
    const slot = lastSlot(home, utc0);
    const w = weather;
    const vis = w.visibility === 'fog' ? 'POOR IN FOG' : w.visibility === 'haze' ? 'MODERATE IN HAZE' : w.visibility === 'bank' ? 'GOOD, BECOMING POOR IN FOG PATCHES' : 'GOOD';
    const sea = w.sea === 'calm' ? 'SMOOTH TO SLIGHT' : w.sea === 'rough' ? 'ROUGH' : 'MODERATE';
    const f = force(w.windKn ?? 10), dir = COMPASS[Math.round(((w.windFrom ?? 0) % 360) / 45) % 8];
    plan.push({
      at: slot - utc0 + 120, station: home.id, subject: 'E', kind: 'forecast',
      text: `${med ? 'WEATHER FORECAST BY FWC BANDIRMA' : 'WEATHER FORECAST'} FOR ${waters}, VALID 24 HOURS.\n${dir} ${f} TO ${Math.min(12, f + 1)}. SEA ${sea}. VISIBILITY ${vis}.`
    });
    if ((w.windKn ?? 0) >= 22) {
      plan.push({ at: slot - utc0 + 60, station: home.id, subject: 'B', kind: 'gale', text: `${f >= 8 ? 'GALE' : 'STRONG WIND'} WARNING FOR ${waters}.\n${dir} ${f}, LOCALLY ${Math.min(12, f + 1)} LATER.` });
    }
    if (nav.unlit) {
      const l = nav.unlit;
      plan.push({ at: slot - utc0 + 90, station: home.id, subject: 'A', kind: 'unlit', text: `${issuer(1000 + Math.floor(rng() * 8000))}\n${waters}.\n${l.name.toUpperCase()} LIGHT ${posOf(l.e, l.n)} (${l.chart.toUpperCase()}) UNLIT.` });
    } else {
      plan.push({ at: slot - utc0 + 90, station: home.id, subject: 'A', kind: 'far', text: `${issuer(1000 + Math.floor(rng() * 8000))}\n${med ? 'BLACK SEA' : 'ATLANTIC, WEST OF THE STRAIT'}.\nHYDROGRAPHIC SURVEY IN PROGRESS UNTIL FURTHER NOTICE IN AREA ${med ? '41-35N 029-40E TO 41-45N 030-00E' : '38-10N 031-20W TO 38-20N 031-00W'}.\nWIDE BERTH REQUESTED.` });
    }
    if (mode === 'warning' && hazard) {
      // Reported a quarter of an hour before the run; the current has carried it on since.
      const rep = { e: hazard.e, n: hazard.n };
      nav.hazard = { e: hazard.e, n: hazard.n, rep, minClear: Infinity, contactAt: null, nearAt: null, passedAt: null, ahead: false, closestAt: null };
      nav.hazardDrift = 900;
      plan.push({
        at: 60 + Math.floor(rng() * 60), station: home.id, subject: 'A', kind: 'container', vital: true,
        text: `${issuer(1000 + Math.floor(rng() * 8000))}\n${waters}.\nDRIFTING CONTAINER, PARTLY SUBMERGED, REPORTED AT ${hhmm(utc0 - 900)} UTC IN ${posOf(rep.e, rep.n)}.\nNOT LIT. MARINERS ARE ADVISED TO KEEP A SHARP LOOKOUT, NAVIGATE WITH CAUTION AND REPORT SIGHTINGS TO ${med ? 'VTS' : 'THE COAST STATION'}.`
      });
    }
    if (mode === 'warning') {
      const [lat, lon] = [at.lat + (rng() < 0.5 ? -1 : 1) * (0.12 + rng() * 0.08), at.lon + (rng() - 0.5) * 0.3];
      plan.push({
        at: 420 + Math.floor(rng() * 180), station: home.id, subject: 'D', kind: 'sar', serial: 0,
        text: `SAR. ${mrcc}.\nPERSON OVERBOARD FROM A FISHING VESSEL IN ${fmtPos(lat, lon)} AT ${hhmm(utc0 + 300)} UTC.\nVESSELS IN THE VICINITY ARE REQUESTED TO KEEP A SHARP LOOKOUT, ASSIST IF POSSIBLE AND REPORT TO ${mrcc}.`
      });
    }
    plan.sort((a, b) => a.at - b.at);
    for (const p of plan) p.serial ??= serial();
  }
  nav.plan = plan;
  let next = 0;

  // Received before the run starts: on the receiver's list, read or not.
  deliver(0);

  function deliver(now) {
    while (next < plan.length && plan[next].at <= now) {
      const p = plan[next++];
      const id = `${p.station}${p.subject}${String(p.serial).padStart(2, '0')}`;
      const atUtc = utc0 + p.at;
      const ok = nav.accept.stations.has(p.station) && (NAVTEX_LOCKED.includes(p.subject) || nav.accept.subjects.has(p.subject));
      if (!ok) { nav.rejected.push({ id, at: p.at, kind: p.kind }); bump(); continue; }
      const m = { ...p, uid: `ntx${next}`, id, utc: hhmm(atUtc), readAt: null, ackAt: null, stored: p.at <= 0 };
      nav.messages.push(m);
      if (p.subject === 'D') {
        alarmNow();
        record?.event(clock(), 'warning', `NAVTEX: SAR message ${id} from ${mrcc}.`);
      } else if (p.at > 0) record?.event(clock(), 'note', `NAVTEX: ${id} received (${NAVTEX_SUBJECTS[p.subject].toLowerCase()}).`);
      bump();
    }
  }

  function toggleStation(id) {
    if (!NAVTEX_LETTERS.includes(id)) return false;
    if (nav.accept.stations.has(id)) nav.accept.stations.delete(id); else nav.accept.stations.add(id);
    bump();
    return true;
  }

  function toggleSubject(id) {
    if (!NAVTEX_LETTERS.includes(id) || NAVTEX_LOCKED.includes(id)) return false;
    if (nav.accept.subjects.has(id)) nav.accept.subjects.delete(id); else nav.accept.subjects.add(id);
    bump();
    return true;
  }

  /** Open a message: read; a SAR message read answers its alarm. */
  function read(uid) {
    const m = nav.messages.find((x) => x.uid === uid);
    if (!m) return null;
    if (m.subject === 'D' && m.ackAt === null) m.ackAt = clock();
    if (m.readAt === null) { m.readAt = clock(); bump(); }
    alarmNow();
    return m;
  }

  /** The alarm silenced at the receiver or from the alert list (the message stays unread). */
  function ack() {
    let any = false;
    for (const m of nav.messages) if (m.subject === 'D' && m.ackAt === null) { m.ackAt = clock(); any = true; }
    if (!any) return false;
    alarmNow();
    bump();
    return true;
  }

  /** The alarm is on while a SAR message is unread; acknowledged once each was answered. */
  function alarmNow() {
    const open = nav.messages.filter((x) => x.subject === 'D' && x.readAt === null);
    nav.alarm = open.length > 0;
    nav.alarmAck = nav.alarm && open.every((x) => x.ackAt !== null);
  }

  /** The message as printed: the frame, the station's line, the text. */
  function frame(m) {
    const st = NAVTEX_STATIONS.find((s) => s.id === m.station);
    return `ZCZC ${m.id}\n${m.utc} UTC\nNAVTEX ${st.name.replace(' (fictional)', '').toUpperCase()}\n${m.text}\nNNNN`;
  }

  /**
   * One step: what is due on the air, and the container on the water.
   * @param {number} dt
   * @param {{own?:{e:number,n:number,heading:number,spec:{L:number,B?:number}}, current?:(e:number,n:number)=>number[]}} env
   */
  function step(dt, env = {}) {
    deliver(clock());
    const h = nav.hazard;
    if (!h) return;
    // Before the first step: the drift since it was reported.
    if (nav.hazardDrift > 0) {
      for (let t = 0; t < nav.hazardDrift; t += 30) drift(30);
      nav.hazardDrift = 0;
    }
    drift(dt);
    const own = env.own;
    if (!own) return;
    const L = own.spec?.L ?? 100, B = own.spec?.B ?? L * 0.16;
    const hd = (own.heading ?? 0) * RAD;
    const dx = h.e - own.e, dy = h.n - own.n;
    const along = dx * Math.sin(hd) + dy * Math.cos(hd), across = dx * Math.cos(hd) - dy * Math.sin(hd);
    const c = Math.max(-L / 2, Math.min(L / 2, along));
    const clear = Math.hypot(along - c, across) - B / 2 - 4;
    if (clear < h.minClear) { h.minClear = clear; h.closestAt = clock(); }
    if (h.nearAt === null && Math.hypot(dx, dy) < NAVTEX_GUIDE.readBeforeM) h.nearAt = clock();
    if (clear <= 0 && h.contactAt === null) {
      h.contactAt = clock();
      record?.event(clock(), 'warning', 'Struck the drifting container reported by NAVTEX.');
      bump();
    }
    if (along > L / 2) h.ahead = true;
    if (h.ahead && h.passedAt === null && along < -L / 2 - 40) { h.passedAt = clock(); bump(); }

    function drift(s) {
      const [ce, cn] = env.current?.(h.e, h.n) ?? [0, 0];
      h.e += ce * s; h.n += cn * s;
    }
  }

  return nav;
}

/** The debrief's rows: the warning read in time, the container passed clear, the SAR message answered. */
export function navtexRows(nav, { over = false, time = 0 } = {}) {
  if (!nav?.drill) return [];
  const G = NAVTEX_GUIDE, rows = [];
  const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const h = nav.hazard;
  const warn = nav.messages.find((m) => m.kind === 'container');
  if (h) {
    rows.push({
      id: 'navtex-read', label: `NAVTEX: the container warning read before she came within ${(G.readBeforeM / 1852).toFixed(0)} NM of it`,
      pass: warn?.readAt != null && (h.nearAt === null || warn.readAt <= h.nearAt) ? true : h.nearAt !== null || over ? false : null,
      value: !warn ? (nav.rejected.some((r) => r.kind === 'container') ? 'Rejected by the receiver\'s station setting' : 'Not received yet') : warn.readAt === null ? 'Not read' : `Read at ${mmss(warn.readAt)}${h.nearAt !== null ? `, within ${(G.readBeforeM / 1852).toFixed(0)} NM at ${mmss(h.nearAt)}` : ''}`,
      at: warn?.readAt ?? null
    });
    rows.push({
      id: 'navtex-clear', label: `Kept clear of the drifting container (guide: ${G.clearM} m or more, hull to container)`,
      pass: h.contactAt !== null ? false : h.passedAt !== null ? h.minClear >= G.clearM : null,
      value: h.contactAt !== null ? `Struck it at ${mmss(h.contactAt)}` : h.passedAt !== null ? `Passed ${Math.round(h.minClear)} m off at ${mmss(h.closestAt)}` : over ? 'Not reached' : 'Ahead',
      at: h.contactAt ?? h.closestAt
    });
  }
  const sar = nav.messages.find((m) => m.subject === 'D');
  if (sar) {
    const s = Math.min(sar.ackAt ?? Infinity, sar.readAt ?? Infinity) - sar.at;
    rows.push({
      id: 'navtex-sar', label: `NAVTEX SAR message: the alarm answered and the message read (guide: within ${G.sarReadS} s)`,
      pass: sar.readAt !== null && s <= G.sarReadS ? true : sar.readAt === null && !over && time - sar.at <= G.sarReadS ? null : false,
      value: sar.readAt === null ? (sar.ackAt !== null ? `Alarm silenced after ${Math.round(s)} s, not read` : 'Not answered') : `Answered after ${Math.round(s)} s, read at ${mmss(sar.readAt)}`,
      at: sar.at
    });
  }
  return rows;
}
