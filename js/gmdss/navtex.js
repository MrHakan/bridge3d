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
   NAVTEX stations (2021); FWC Bandırma writes the Turkish forecasts.
   Tarifa (G, slots from 0100 UTC) numbers its coastal warnings NR-n/yyyy
   and signs as TARIFA NAVTEX STATION, as its broadcasts do. Singapore POCC
   (C, slots from 0020 UTC) serves the Singapore Strait; its warnings'
   numbering and the forecast's wording here are this simulator's. Niton (K,
   slots from 0140 UTC) serves the Dover Strait with the UK's WZ coastal
   warnings; its forecast's wording here is this simulator's. The station of
   the Imazu cases' fictional waters is this simulator's. In the Mediterranean basin the
   other stations of NAVAREA III on the same list serve too, each its own
   waters (js/gmdss/med-services.js). The 490 kHz national service is not
   modelled.
   ========================================================================== */

import { mulberry32 } from '../colreg/sim-core.js';
import { MED_SERVICES, medWaters, medWatch } from './med-services.js';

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
  warning: 'Maritime safety information: a drifting container, a SAR message and, where a light is ahead, one reported unlit'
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
 * 4 h after). The Turkish, Greek, Spanish, Singapore and Niton stations from the ITU list; 'X' is the fictional waters' (the Imazu cases').
 */
export const NAVTEX_STATIONS = Object.freeze([
  { id: 'D', name: 'Istanbul', lat: 41.067, lon: 28.95, rangeNm: 400, slot: 30 },
  { id: 'E', name: 'Samsun', lat: 41.383, lon: 36.183, rangeNm: 400, slot: 40 },
  { id: 'F', name: 'Antalya', lat: 36.15, lon: 32.433, rangeNm: 400, slot: 50 },
  { id: 'I', name: 'Izmir', lat: 38.267, lon: 26.267, rangeNm: 400, slot: 80 },
  { id: 'J', name: 'Varna', lat: 43.067, lon: 27.783, rangeNm: 350, slot: 90 },
  { id: 'L', name: 'Limnos', lat: 39.907, lon: 25.181, rangeNm: 400, slot: 110 },
  // Tarifa's English service (its 490 kHz Spanish one is 'T'): the Strait of Gibraltar.
  { id: 'G', name: 'Tarifa', lat: 36.042, lon: -5.556, rangeNm: 300, slot: 60, sign: 'TARIFA NAVTEX STATION' },
  // NAVAREA XI: the MPA's Port Operations Control Centre (POCC).
  { id: 'C', name: 'Singapore', lat: 1.3442, lon: 103.9725, rangeNm: 400, slot: 20 },
  // NAVAREA I: Niton's English service for the Channel's French coast, the Dover Strait's ('E' is its UK one).
  { id: 'K', name: 'Niton', lat: 50.5863, lon: -1.2548, rangeNm: 300, slot: 100 },
  // NAVAREA XI: China MSA's Shanghai station, for the East China Sea off Zhoushan.
  { id: 'Q', name: 'Shanghai', lat: 31.6245, lon: 121.7307, rangeNm: 250, slot: 160 },
  { id: 'X', name: 'Strait Radio (fictional)', lat: 38.5, lon: -30, rangeNm: 400, slot: 230, fictional: true },
  // NAVAREA III's other stations, heard in the Mediterranean basin only (`basin`): each its service's
  // (js/gmdss/med-services.js). From the ITU list of 2021; Cyprus's position as List IV (2025) has it.
  // La Garde (W) is off the air, Alexandria's service intermittent; Malta's second English
  // service (T, 0310) is left out: one stream a station here.
  { id: 'X', name: 'Cabo de la Nao', lat: 38.717, lon: 0.177, rangeNm: 220, slot: 230, basin: true, service: 'valencia' },
  { id: 'B', name: 'Ain Taya', lat: 36.8038, lon: 3.2605, rangeNm: 200, slot: 10, basin: true, service: 'algeria' },
  { id: 'R', name: 'La Maddalena', lat: 41.22, lon: 9.393, rangeNm: 320, slot: 170, basin: true, service: 'italy' },
  { id: 'U', name: 'Mondolfo', lat: 43.742, lon: 13.139, rangeNm: 320, slot: 200, basin: true, service: 'italy' },
  { id: 'V', name: 'Sellia Marina', lat: 38.87, lon: 16.718, rangeNm: 320, slot: 210, basin: true, service: 'italy' },
  { id: 'O', name: 'Malta', lat: 35.838, lon: 14.49, rangeNm: 400, slot: 140, basin: true, service: 'malta' },
  { id: 'Q', name: 'Split', lat: 43.176, lon: 16.423, rangeNm: 200, slot: 160, basin: true, service: 'croatia' },
  { id: 'K', name: 'Kerkyra', lat: 39.607, lon: 19.891, rangeNm: 400, slot: 100, basin: true, service: 'greece' },
  { id: 'H', name: 'Irakleio', lat: 35.322, lon: 25.749, rangeNm: 400, slot: 70, basin: true, service: 'greece' },
  { id: 'M', name: 'Cyprus', lat: 34.8753, lon: 32.615, rangeNm: 200, slot: 120, basin: true, service: 'cyprus' },
  { id: 'N', name: 'Alexandria', lat: 31.2, lon: 29.867, rangeNm: 350, slot: 130, basin: true, service: 'egypt' },
  { id: 'P', name: 'Haifa', lat: 32.915, lon: 35.118, rangeNm: 200, slot: 150, basin: true, service: 'israel' }
].map(Object.freeze));
/** The service of the stations that are not the basin's own: Turkey's and Spain's (Tarifa), Limnos Greece's. */
const SERVICE_OF = Object.freeze({ D: 'turkey', E: 'turkey', F: 'turkey', I: 'turkey', G: 'spain', L: 'greece' });
/** A station's service in the basin (null: none, as Varna's), Turkey's and Spain's as the straits' regions. */
const serviceOf = (s) => {
  const k = s.service ?? (s.fictional ? null : SERVICE_OF[s.id]);
  return k === 'turkey' ? REGIONS.turkey : k === 'spain' ? REGIONS.spain : MED_SERVICES[k] ?? null;
};
/** A position's NAVTEX service in the basin: the key of its nearest station in range that has one. */
export function medServiceKey(lat, lon) {
  const s = stationsFrom(lat, lon, { basin: true }).find(serviceOf);
  return s ? s.service ?? SERVICE_OF[s.id] : 'turkey';
}

const RAD = Math.PI / 180;
const hhmm = (s) => {
  const m = Math.floor((((s % 86400) + 86400) % 86400) / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
};
const distNm = (a, b) => {
  const dLat = (b.lat - a.lat) * 60, dLon = (b.lon - a.lon) * 60 * Math.cos(((a.lat + b.lat) / 2) * RAD);
  return Math.hypot(dLat, dLon);
};
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
/** The coast stations that sign as Turkish Radio. */
const TURK_RADIO = new Set(['D', 'E', 'F', 'I']);
/** The station's line in a message's frame: how it signs. */
const signOf = (st) => {
  const name = ntxText(st.name.replace(' (fictional)', ''));
  return st.sign ?? (TURK_RADIO.has(st.id) ? `${name} TURK RADIO` : st.fictional ? name : `${name} RADIO`);
};

/**
 * Each region's service: its home station, the MRCC, the coastal warnings' numbers (Turkish
 * TURNHOS; Spain's NR-n/yyyy), the forecast's issuer, whom sightings go to and the far warning
 * that is always in force (its waters and the corners of its area).
 */
const REGIONS = Object.freeze({
  turkey: {
    home: 'D', mrcc: 'MRCC ANKARA', issuer: (n, yy) => `TURNHOS N/W : ${n}/${yy}`, forecast: 'WEATHER FORECAST BY FWC BANDIRMA',
    report: 'VTS', far: ['BLACK SEA', [41 + 35 / 60, 29 + 40 / 60], [41.75, 30]]
  },
  spain: {
    home: 'G', mrcc: 'MRCC TARIFA', issuer: (n, yy) => `NR-${n}/20${yy}`, forecast: 'STATE MET AGENCY OF SPAIN. WEATHER FORECAST',
    report: 'TARIFA TRAFFIC', far: ['ALBORAN', [36 + 10 / 60, -(3 + 20 / 60)], [36 + 20 / 60, -3]]
  },
  singapore: {
    home: 'C', mrcc: 'MRCC SINGAPORE', issuer: (n, yy) => `SINGAPORE NAVTEX WARNING ${n}/${yy}`, forecast: 'METEOROLOGICAL SERVICE SINGAPORE. WEATHER FORECAST',
    report: 'VTIS', far: ['SOUTH CHINA SEA', [2 + 10 / 60, 105 + 20 / 60], [2 + 20 / 60, 105.5]]
  },
  china: {
    home: 'Q', mrcc: 'MRCC SHANGHAI', issuer: (n, yy) => `SHANGHAI NAV WARNING ${n}/${yy}`, forecast: 'SHANGHAI MSA. WEATHER FORECAST',
    report: 'SHANGHAI MRCC', far: ['EAST CHINA SEA', [31 + 10 / 60, 124 + 20 / 60], [31 + 20 / 60, 124.5]]
  },
  channel: {
    home: 'K', mrcc: 'MRCC DOVER', issuer: (n) => `WZ ${n}`, forecast: 'MET OFFICE. INSHORE WATERS FORECAST',
    report: 'DOVER COASTGUARD', far: ['THAMES ESTUARY', [51 + 30 / 60, 1 + 20 / 60], [51 + 35 / 60, 1.5]]
  },
  atlantic: {
    home: 'X', mrcc: 'MRCC DELGADA', issuer: (n, yy) => `COASTAL WARNING STRAIT ${n}/${yy}`, forecast: 'WEATHER FORECAST',
    report: 'THE COAST STATION', far: ['ATLANTIC, WEST OF THE STRAIT', [38 + 10 / 60, -(31 + 20 / 60)], [38 + 20 / 60, -31]]
  }
});
/** The region of an area: the Imazu cases' fictional waters' Atlantic, the Channel north of 48° (the Dover Strait), Spain west of 0° (the Strait of Gibraltar), Singapore east of 90°, else Turkey. */
export const navtexRegion = (areaId, at) => (areaId === 'imazu' || at.lon < -10 ? 'atlantic' : at.lat > 48 ? 'channel' : at.lon < 0 ? 'spain' : at.lon > 110 && at.lat > 20 ? 'china' : at.lon > 90 ? 'singapore' : 'turkey');
/** Upper case in the NAVTEX alphabet: no Turkish letters or accents. */
export const ntxText = (s) => String(s).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** A position as Turkish NAVTEX warnings write it: 41 02.50 N - 029 01.70 E. */
export function ntxPos(lat, lon) {
  const f = (v, w, h) => {
    const a = Math.abs(v);
    let d = Math.floor(a), m = (a - d) * 60;
    if (m >= 59.995) { d += 1; m = 0; }
    return `${String(d).padStart(w, '0')} ${m.toFixed(2).padStart(5, '0')} ${h}`;
  };
  return `${f(lat, 2, lat < 0 ? 'S' : 'N')} - ${f(lon, 3, lon < 0 ? 'W' : 'E')}`;
}
const COMPASS = ['NORTHERLY', 'NORTHEASTERLY', 'EASTERLY', 'SOUTHEASTERLY', 'SOUTHERLY', 'SOUTHWESTERLY', 'WESTERLY', 'NORTHWESTERLY'];
const BEAUFORT = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
const force = (kn) => BEAUFORT.findIndex((k) => kn < k) === -1 ? 12 : BEAUFORT.findIndex((k) => kn < k);

/** The stations in range of (lat, lon), nearest first; the fictional waters' only in their own. */
export function stationsFrom(lat, lon, { fictional = false, basin = false } = {}) {
  return NAVTEX_STATIONS.filter((s) => !!s.fictional === fictional && (basin || !s.basin))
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
 * straits' axis). Null in open water.
 */
export function hazardAhead({ scenario, own, seed = 1, ahead = NAVTEX_GUIDE.aheadM }) {
  const r = mulberry32((seed ^ 0xc0a7) >>> 0);
  if (scenario?.axis) {
    const ax = scenario.axis, d0 = ax.locate(own.e, own.n).dist;
    const p = ax.at(Math.min(ax.length - 600, d0 + ahead + r() * 800));
    const off = 0.45 * Math.max(60, p.half - 140) + (r() - 0.5) * 60;
    return { e: p.e + p.un * off, n: p.n - p.ue * off };
  }
  return null;
}

/**
 * A light on her passage to report unlit: a charted light 1.5 to 12 km on along the axis, near the
 * water; a minor one if there is one. Where the frame moves with her (an open basin: no axis), one
 * within 40 km and 70° of her heading. Null in open water.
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
  } else if (scenario?.rebases) {
    const se = Math.sin((own.heading ?? 0) * Math.PI / 180), sn = Math.cos((own.heading ?? 0) * Math.PI / 180);
    pick = lights.filter((l) => {
      const de = l.e - own.e, dn = l.n - own.n, d = Math.hypot(de, dn);
      return d > 1500 && d < 40000 && de * se + dn * sn > d * Math.cos(70 * Math.PI / 180);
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
 * @param {{lat:number, lon:number}|null} [o.sarAt]  the SAR message's position (mode 'warning'), at sea
 * @param {((e:number, n:number) => number[])|null} [o.current]  the current, m/s east and north
 * @param {((e:number, n:number) => boolean)|null} [o.water]  true at sea
 * @param {Date} [o.date]  the run's date, for the date-time groups and the warnings' year
 * @param {(e:number, n:number) => number[]} [o.toLatLon]
 * @param {{windFrom:number, windKn:number, sea:string, visibility:string}} [o.weather]
 * @param {number} [o.utc0]  the run's start, s of the day UTC
 * @param {object|null} [o.record]
 * @param {() => number} [o.clock]
 */
export function createNavtex({
  seed = 1, mode = 'off', at, areaId = '', waters = 'THE STRAIT', hazard = null, unlit = null, sarAt = null,
  current = null, water = null, date = new Date(), cyclone = null,
  toLatLon = () => [at.lat, at.lon], weather = {}, utc0 = 9.5 * 3600, record = null, clock = () => 0
}) {
  const rng = mulberry32((seed ^ 0x7e8) >>> 0);
  // The Mediterranean basin: every station of NAVAREA III in range; the nearest with a service is
  // home, its service the region, and the warnings name the waters she is in.
  const basin = areaId === 'med';
  const local = basin ? stationsFrom(at.lat, at.lon, { basin }).find(serviceOf) ?? null : null;
  // Its SAR messages are the MRCC's whose watch it is there (off Marseille, CROSS La Garde's).
  const watch = local ? medWatch(at.lat, at.lon, local.service ?? SERVICE_OF[local.id]) : null;
  const region = local ? { ...serviceOf(local), home: local.id, mrcc: watch.mrcc, ...(watch.mrcc !== serviceOf(local).mrcc ? { report: watch.cs?.name ?? watch.mrcc } : {}) } : REGIONS[navtexRegion(areaId, at)];
  if (basin) waters = medWaters(at.lat, at.lon);
  const stations = stationsFrom(at.lat, at.lon, { fictional: region === REGIONS.atlantic, basin });
  // The station whose coverage this is: Istanbul's covers the Marmara and both straits (FWC Bandırma),
  // Tarifa's the Strait of Gibraltar; in the basin, the nearest with a service.
  const home = local ?? stations.find((s) => s.id === region.home) ?? null;
  const mrcc = region.mrcc;
  const day0 = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  /** The date of a message sent at `utc` (s from the run's day, 00 UTC): its own year, a run past midnight on 31 December in the new one. */
  const dayOf = (utc) => new Date(day0 + Math.floor(utc / 60) * 60000);
  const yyOf = (utc) => String(dayOf(utc).getUTCFullYear()).slice(-2);
  const dtg = (utc) => {
    const d = dayOf(utc);
    return `${String(d.getUTCDate()).padStart(2, '0')}${hhmm(utc)} UTC ${MONTHS[d.getUTCMonth()]} ${yyOf(utc)}`;
  };
  // One series of warning numbers, counting up in the order they were issued; each in its message's year.
  const nwNo = (() => { let k = 1000 + Math.floor(rng() * 7000); return () => ++k; })();
  const issuer = (utc) => region.issuer(nwNo(), yyOf(utc));
  const serial = (() => { let k = 10 + Math.floor(rng() * 60); return () => (k = k >= 99 ? 1 : k + 1); })();
  const plan = [];
  const posOf = (e, n) => ntxPos(...toLatLon(e, n));
  const nav = {
    mode, drill: mode === 'warning', stations, home, mrcc, waters,
    accept: { stations: new Set(NAVTEX_LETTERS), subjects: new Set(NAVTEX_LETTERS) },
    messages: [], rejected: [], alarm: false, alarmAck: false,
    hazard: null, unlit: mode === 'warning' ? unlit : null,
    rev: 0,
    utc: () => utc0 + clock(), hhmm: () => hhmm(utc0 + clock()), dtg: () => dtg(utc0 + clock()),
    toggleStation, toggleSubject, read, ack, step, frame
  };
  const bump = () => { nav.rev++; };

  if (cyclone) {
    // Offshore: a training copy of SafetyNET, not reception from a made-up B1 station.
    for (const w of cyclone.warnings) plan.push({ at: w.at, subject: 'B', kind: 'cyclone', text: w.text, copy: w.id, sign: w.from });
  } else if (home) {
    // The last scheduled broadcast before the run: the forecast and what was in force.
    const slot = lastSlot(home, utc0);
    const w = weather;
    const vis = w.visibility === 'fog' ? 'POOR IN FOG' : w.visibility === 'haze' ? 'MODERATE IN HAZE' : w.visibility === 'bank' ? 'GOOD, BECOMING POOR IN FOG PATCHES' : 'GOOD';
    const sea = w.sea === 'calm' ? 'SMOOTH TO SLIGHT' : w.sea === 'rough' ? 'ROUGH' : w.sea === 'very-rough' ? 'VERY ROUGH' : w.sea === 'high' ? 'HIGH' : 'MODERATE';
    const f = force(w.windKn ?? 10), dir = COMPASS[Math.round(((w.windFrom ?? 0) % 360) / 45) % 8];
    plan.push({
      at: slot - utc0 + 120, station: home.id, subject: 'E', kind: 'forecast',
      text: `${region.forecast} FOR ${waters}, VALID 24 HOURS.\n${dir} ${f} TO ${Math.min(12, f + 1)}. SEA ${sea}. VISIBILITY ${vis}.`
    });
    if ((w.windKn ?? 0) >= 22) {
      plan.push({ at: slot - utc0 + 60, station: home.id, subject: 'B', kind: 'gale', text: `${f >= 8 ? 'GALE' : 'STRONG WIND'} WARNING FOR ${waters}.\n${dir} ${f}, LOCALLY ${Math.min(12, f + 1)} LATER.` });
    }
    if (nav.unlit) {
      const l = nav.unlit;
      plan.push({ at: slot - utc0 + 90, station: home.id, subject: 'A', kind: 'unlit', text: `${issuer(slot + 90)}\n${waters}.\n${ntxText(l.name)} LIGHT IN POSITION ${posOf(l.e, l.n)} (${ntxText(l.chart)}) TEMPORARILY UNLIT.\nCAUTION ADVISED.` });
    } else {
      const [farWaters, a, b] = region.far;
      plan.push({ at: slot - utc0 + 90, station: home.id, subject: 'A', kind: 'far', text: `${issuer(slot + 90)}\n${farWaters}.\nHYDROGRAPHIC SURVEY IN PROGRESS UNTIL FURTHER NOTICE IN AREA BOUNDED BY ${ntxPos(...a)} AND ${ntxPos(...b)}.\nWIDE BERTH REQUESTED.` });
    }
    if (mode === 'warning' && hazard) {
      // Reported a quarter of an hour before the run: where it was then, the current having carried
      // it to where it is now (back along the current, stopping short of the shore).
      const rep = { e: hazard.e, n: hazard.n };
      for (let t = 0; current && t < 900; t += 30) {
        const [ce, cn] = current(rep.e, rep.n) ?? [0, 0];
        const e = rep.e - ce * 30, n = rep.n - cn * 30;
        if (water && !water(e, n)) break;
        rep.e = e; rep.n = n;
      }
      nav.hazard = { e: hazard.e, n: hazard.n, rep, minClear: Infinity, contactAt: null, nearAt: null, passedAt: null, ahead: false, closestAt: null };
      const at = 60 + Math.floor(rng() * 60);
      plan.push({
        at, station: home.id, subject: 'A', kind: 'container', vital: true,
        text: `${issuer(utc0 + at)}\n${waters}.\nDRIFTING CONTAINER, PARTLY SUBMERGED, REPORTED AT ${hhmm(utc0 - 900)} UTC IN POSITION ${posOf(rep.e, rep.n)}.\nNOT LIT. CAUTION ADVISED. MARINERS ARE REQUESTED TO KEEP A SHARP LOOKOUT AND REPORT SIGHTINGS TO ${region.report}.`
      });
    }
    if (mode === 'warning') {
      const [lat, lon] = sarAt ? [sarAt.lat, sarAt.lon] : [at.lat + (rng() < 0.5 ? -1 : 1) * (0.12 + rng() * 0.08), at.lon + (rng() - 0.5) * 0.3];
      plan.push({
        at: 420 + Math.floor(rng() * 180), station: home.id, subject: 'D', kind: 'sar', serial: 0,
        text: `SAR. ${mrcc}.\nPERSON OVERBOARD FROM A FISHING VESSEL IN POSITION ${ntxPos(lat, lon)} AT ${hhmm(utc0 + 300)} UTC.\nVESSELS IN THE VICINITY ARE REQUESTED TO KEEP A SHARP LOOKOUT, ASSIST IF POSSIBLE AND REPORT TO ${mrcc}.`
      });
    }
    plan.sort((a, b) => a.at - b.at);
    for (const p of plan) p.serial ??= serial();
  }
  nav.plan = plan;
  let next = 0;

  // In the basin the receiver's stations, the service and the waters follow her (every 2 NM she makes,
  // looked at each half minute); what was received keeps its station.
  let lookAt = 30, lookedAt = { lat: at.lat, lon: at.lon };
  function look(own) {
    lookAt = clock() + 30;
    const [lat, lon] = toLatLon(own.e, own.n);
    if (Math.hypot((lat - lookedAt.lat) * 60, (lon - lookedAt.lon) * 60 * Math.cos(lat * RAD)) <= 2) return;
    lookedAt = { lat, lon };
    nav.stations = stationsFrom(lat, lon, { basin });
    const here = nav.stations.find(serviceOf) ?? null;
    nav.home = here;
    nav.waters = medWaters(lat, lon);
    nav.mrcc = here ? medWatch(lat, lon, here.service ?? SERVICE_OF[here.id]).mrcc : nav.mrcc;
    bump();
  }

  // Received before the run starts: on the receiver's list, read or not.
  deliver(0);

  function deliver(now) {
    while (next < plan.length && plan[next].at <= now) {
      const p = plan[next++];
      const id = p.copy ?? `${p.station}${p.subject}${String(p.serial).padStart(2, '0')}`;
      const atUtc = utc0 + p.at;
      // B3B4 00 is printed whatever the station and subject settings (MSC.1/Circ.1403/Rev.2, 5.4.3).
      const ok = p.copy || p.serial === 0 || (nav.accept.stations.has(p.station) && (NAVTEX_LOCKED.includes(p.subject) || nav.accept.subjects.has(p.subject)));
      if (!ok) { nav.rejected.push({ id, at: p.at, kind: p.kind }); bump(); continue; }
      // The station that sent it, as it signs (its B1 letter is shared across the world's areas).
      const m = { ...p, uid: `ntx${next}`, id, sign: p.sign ?? signOf(home), utc: hhmm(atUtc), dtg: dtg(atUtc), readAt: null, ackAt: null, stored: p.at <= 0 };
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

  /** The message as printed: the frame, the date-time group, the station's line, the text. */
  function frame(m) {
    if (m.copy) return `SAFETYNET COPY · EXERCISE\n${m.dtg}\n${m.sign}\n${m.text}`;
    return `ZCZC ${m.id}\n${m.dtg}\n${m.sign}\n${m.text}\nNNNN`;
  }

  /**
   * One step: what is due on the air, and the container on the water.
   * @param {number} dt
   * @param {{own?:{e:number,n:number,heading:number,spec:{L:number,B?:number}}, current?:(e:number,n:number)=>number[]}} env
   */
  function step(dt, env = {}) {
    deliver(clock());
    if (basin && env.own && clock() >= lookAt) look(env.own);
    const h = nav.hazard;
    if (!h) return;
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
    // Read within the guide's time; silencing the alarm alone does not answer it.
    const s = Math.min(sar.ackAt ?? Infinity, sar.readAt ?? Infinity) - sar.at;
    const readS = sar.readAt === null ? null : sar.readAt - sar.at;
    rows.push({
      id: 'navtex-sar', label: `NAVTEX SAR message: the alarm answered and the message read (guide: within ${G.sarReadS} s)`,
      pass: readS !== null ? readS <= G.sarReadS : !over && time - sar.at <= G.sarReadS ? null : false,
      value: readS === null ? (sar.ackAt !== null ? `Alarm silenced after ${Math.round(s)} s, not read` : 'Not answered') : `Answered after ${Math.round(s)} s, read after ${Math.round(readS)} s`,
      at: sar.at
    });
  }
  return rows;
}
