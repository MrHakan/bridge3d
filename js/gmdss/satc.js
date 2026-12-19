/* ==========================================================================
   Bridge 3D — Inmarsat-C ship earth station (no DOM)
   --------------------------------------------------------------------------
   One generic Inmarsat-C terminal of the GMDSS station: logged in to an
   ocean region, it sends store-and-forward messages through a land earth
   station (LES), keeps the EGC SafetyNET inbox, runs the performance
   verification (PV) test and sends the distress alert. The panel is
   js/gmdss/satc-panel.js.

   The ocean regions and LES are Inmarsat C's after the I-3 to I-4
   migration (completed 12 December 2018): Inmarsat's migration notice, the
   SafetyNET Handbook ed. 6 (2020) Table 1 and IMO NCSR 8/9/1 (2021). The LES
   IDs are the region's digit and the station's code, as in a current
   terminal's LES list (Furuno FELCOM 18, Appx. 4). The times (log-in,
   delivery, the PV test) are this simulator's, not Inmarsat's.
   ========================================================================== */

import { mulberry32 } from '../colreg/sim-core.js';

const RAD = Math.PI / 180;
/** The Earth's radius over the geostationary orbit's (WGS-84 equator, 42 164 km). */
const RE_RGEO = 6378.137 / 42164.17;

/**
 * Inmarsat C's four ocean regions: the logical name, the name current terminals show for the
 * satellite's region, and the satellite with its longitude.
 */
export const SATC_REGIONS = Object.freeze([
  { id: 'AORW', name: 'AOR-W', label: 'AMER', digit: 0, sat: 'Inmarsat-4 F3', lon: -98 },
  { id: 'AORE', name: 'AOR-E', label: 'AORE', digit: 1, sat: 'Inmarsat-3 F5', lon: -54 },
  { id: 'POR', name: 'POR', label: 'APAC', digit: 2, sat: 'Inmarsat-4 F1', lon: 143.5 },
  { id: 'IOR', name: 'IOR', label: 'EMEA', digit: 3, sat: 'Alphasat', lon: 25 }
].map(Object.freeze));

/**
 * Land earth stations open in every region: the LES ID is the region's digit then the code. Named
 * by the operator: the IDs are the operator's in each region, wherever its dishes stand.
 */
export const SATC_STATIONS = Object.freeze([
  { code: 2, name: 'Inmarsat', operator: 'Inmarsat' },
  { code: 12, name: 'Inmarsat 2', operator: 'Inmarsat' },
  { code: 3, name: 'KDDI', operator: 'KDDI' },
  { code: 4, name: 'Marlink', operator: 'Marlink' },
  { code: 21, name: 'Marlink 2', operator: 'Marlink' }
].map(Object.freeze));

/** The natures of distress the alert can carry (the unit's menu, as the FELCOM 15 lists them). */
export const SATC_NATURES = Object.freeze({
  undesignated: 'Undesignated', fire: 'Fire, explosion', flooding: 'Flooding', collision: 'Collision',
  grounding: 'Grounding', listing: 'Listing, in danger of capsizing', sinking: 'Sinking',
  adrift: 'Disabled and adrift', abandoning: 'Abandoning ship', assistance: 'Further assistance required',
  piracy: 'Piracy or armed attack'
});

/** This simulator's timings and guides (s, NM, °), not Inmarsat's. */
export const SATC_GUIDE = Object.freeze({
  minElevationDeg: 5, loginS: 40, logoutS: 15, sendS: 50, deliverS: [70, 160], alertAckS: 45, pvS: 240,
  setupS: 600, relayAckS: 60, posrepNm: 0.5, holdS: 3
});

export const SATC_DRILLS = Object.freeze({ off: 'Off: the terminal set up and logged in', drill: 'Inmarsat-C watch: log in, report, test and read the EGC' });

/** The address book: the company's operations by e-mail, and the RCC by way of the LES. */
export const SATC_ADDRESSES = Object.freeze({
  company: { label: 'Company operations', via: 'e-mail', to: 'ops@company.example' },
  rcc: { label: 'RCC (by way of the LES)', via: 'distress priority', to: 'RCC' }
});

/** A cancellation's wording (IMO A.814(19), appendix). */
const CANCEL = /CANCEL MY INMARSAT-C DISTRESS ALERT/i;

const TASKS = [
  { id: 'login', short: 'logged in', text: 'Log in to an ocean region whose satellite is in view (F1).' },
  { id: 'posrep', short: 'position report', text: 'Send the company a position report from the GNSS position (F3).' },
  { id: 'pv', short: 'PV test', text: 'Run the performance verification test (F6).' },
  { id: 'egc', short: 'EGC read', text: 'Read every EGC SafetyNET message as it comes in (F4).' }
];

/**
 * The elevation (°) of a geostationary satellite at longitude satLon seen from lat, lon; under 0
 * below the horizon.
 */
export function elevation(lat, lon, satLon) {
  const c = Math.cos(lat * RAD) * Math.cos(((lon - satLon + 540) % 360 - 180) * RAD);
  const g = Math.acos(Math.max(-1, Math.min(1, c)));
  return Math.atan2(c - RE_RGEO, Math.sin(g)) / RAD;
}

/** The ocean regions with their elevation from lat, lon, highest first. */
export function regionsFrom(lat, lon) {
  return SATC_REGIONS.map((r) => ({ ...r, elevation: elevation(lat, lon, r.lon) })).sort((a, b) => b.elevation - a.elevation);
}

export const lesId = (region, code) => String(SATC_REGIONS.find((r) => r.id === region).digit * 100 + code).padStart(3, '0');

/** Latitude and longitude as a terminal prints them: 41-03.2N 029-02.7E. */
export function fmtPos(lat, lon) {
  // Rounded to the tenth of a minute first, so 59.97' prints as the next degree, not 60.0'.
  const part = (v, w, h) => {
    const t = Math.round(Math.abs(v) * 600), d = Math.floor(t / 600), m = (t % 600) / 10;
    return `${String(d).padStart(w, '0')}-${m.toFixed(1).padStart(4, '0')}${h}`;
  };
  return `${part(lat, 2, lat >= 0 ? 'N' : 'S')} ${part(lon, 3, lon >= 0 ? 'E' : 'W')}`;
}

/** hh:mm UTC from seconds of the day. */
const hhmm = (s) => {
  const m = Math.floor(((s % 86400) + 86400) % 86400 / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
};

/** Maritime identification digits by call-sign prefix: Malta (9H) and Türkiye (TC). */
const MIDS = { '9H': ['215', '229', '248', '249', '256'], TC: ['271'] };

/**
 * A ship's identity for the exercise: name, call sign, IMO number (with its check digit) and
 * Inmarsat mobile number (4, the flag's MID, five digits). A multiplayer seat's name and call
 * sign are kept, and her MMSI gives her own numbers.
 */
export function satcIdentity(seed, { name = null, callSign = null, mmsi = null } = {}) {
  // A multiplayer seat's ship (her MMSI): an IMO number and Inmarsat mobile number of her own, not the exercise's.
  const own = mmsi ? Number(String(mmsi).slice(-6)) * 2654435761 : 0;
  const r = mulberry32((seed ^ 0x5a7c ^ own) >>> 0);
  const digits = (n) => Array.from({ length: n }, () => Math.floor(r() * 10)).join('');
  const imo6 = String(9 * 100000 + Math.floor(r() * 99999)).slice(0, 6);
  const check = [...imo6].reduce((a, d, i) => a + Number(d) * (7 - i), 0) % 10;
  const names = ['BOSPHORUS STAR', 'AEGEAN TRADER', 'MARMARA SPIRIT', 'ATLANTIC DAWN', 'NORTHERN CREST', 'CAPE ANATOLIA'];
  const pickName = names[Math.floor(r() * names.length)], pickCall = `9HA${digits(4)}`;
  const call = callSign ? String(callSign).toUpperCase() : pickCall;
  const mids = MIDS[call.slice(0, 2)] ?? MIDS['9H'];
  const pick = mids[Math.floor(r() * mids.length)];
  // Her MMSI's MID when she has one: the flag her call sign and her MMSI share.
  const mid = mmsi ? String(mmsi).padStart(9, '0').slice(0, 3) : pick;
  return { name: name ? String(name).toUpperCase() : pickName, callSign: call, imo: `${imo6}${check}`, imn: `4${mid}${digits(5)}` };
}

/** The exercise's date (dd/mm/yy), from the seed: a day of 2026. */
export function satcDate(seed) {
  const day = Math.floor(mulberry32((seed ^ 0xda7e) >>> 0)() * 365);
  const d = new Date(Date.UTC(2026, 0, 1 + day));
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/26`;
}

/**
 * The run's EGC traffic for where she is: the NAVAREA and METAREA, the MRCC and the positions.
 * Marmara and the Turkish straits are in NAVAREA III (Spain) and METAREA III (Greece); the
 * fictional waters lie in the Atlantic by the Azores, NAVAREA II and METAREA II (France). The
 * Strait of Gibraltar (west of 0°) is NAVAREA III's and METAREA III's western end, MRCC Tarifa's.
 * The Singapore Strait (east of 90°) is in NAVAREA XI (Japan) and METAREA XI (China), MRCC Singapore's.
 * The Dover Strait (north of 48°) is in NAVAREA I and METAREA I (the United Kingdom), MRCC Dover's.
 * The East China Sea off Zhoushan (east of 110°, north of 20°) is in NAVAREA XI and METAREA XI, MRCC Shanghai's.
 */
export function egcPlan(lat, lon, { drill = false, seed = 1, basin = null } = {}) {
  const r = mulberry32((seed ^ 0xe9c) >>> 0);
  if (basin) return basinPlan(r, basin, drill);
  const asia = lon > 90, china = asia && lon > 110 && lat > 20, chan = !asia && lat > 48 && lon > -10, med = lon > 10 && !asia && !chan, spain = !med && !asia && !chan && lon > -10;
  const nav = asia ? 'NAVAREA XI' : chan ? 'NAVAREA I' : med || spain ? 'NAVAREA III' : 'NAVAREA II', met = asia ? 'METAREA XI' : chan ? 'METAREA I' : med || spain ? 'METAREA III' : 'METAREA II';
  const n = (a, b) => a + Math.floor(r() * (b - a));
  // Positions in open water: central Marmara; the Black Sea off Şile or the Aegean east of
  // Limnos; the Alboran Sea east of the strait; in the Atlantic, offsets from the area's origin
  // clear of the Azores.
  // East of Horsburgh in the South China Sea.
  // The southern North Sea off the Thames.
  const derelict = china ? [30.95, 123.6] : asia ? [1.55, 104.75] : chan ? [51.55, 1.9] : med ? [40.75, 28.0] : spain ? [36.05, -4.6] : [lat - 0.3, lon - 0.6];
  // Off Şile in the Black Sea; west of Bozcaada (MRCC Ankara's waters, clear of Limnos); in the
  // Gulf of Cádiz (MRCC Tarifa's).
  const relay = china ? [29.55, 123.45] : asia ? [2.1, 105.1] : chan ? [50.6, 0.9] : spain ? [36.2, -6.6] : !med ? [lat - 0.6, lon + 0.2] : lat > 40.8 ? [41.45, 29.6] : [39.83, 25.83];
  const mrcc = china ? 'MRCC SHANGHAI' : asia ? 'MRCC SINGAPORE' : chan ? 'MRCC DOVER' : med ? 'MRCC ANKARA' : spain ? 'MRCC TARIFA' : 'MRCC DELGADA';
  const metNr = n(100, 900), navNr = n(100, 999);
  const waters = china ? 'EAST CHINA SEA' : asia ? 'SOUTHERN SOUTH CHINA SEA' : chan ? 'DOVER STRAIT' : med ? (lat > 40.5 ? 'MARMARA' : 'NORTH AEGEAN') : spain ? 'ALBORAN' : 'AZORES';
  const list = [
    {
      at: 60, priority: 'safety', kind: 'met', id: `${met} ${metNr}`, from: met,
      text: `${met} WARNING NR ${metNr}. ${waters}: ${med || asia ? 'NORTHEASTERLY' : chan ? 'SOUTHWESTERLY' : spain ? 'EASTERLY' : 'SOUTHWESTERLY'} 6 TO 7, LOCALLY GALE 8 LATER. SEA ROUGH. VISIBILITY MODERATE IN SHOWERS.`
    },
    {
      at: 150, priority: 'safety', kind: 'nav', id: `${nav} ${navNr}/26`, from: nav,
      text: `${nav} ${navNr}/26. DERELICT FISHING VESSEL ADRIFT IN ${fmtPos(...derelict)}, NOT LIT. VESSELS REQUESTED TO KEEP A SHARP LOOKOUT AND REPORT SIGHTINGS. CANCEL THIS MESSAGE 48 HOURS AFTER TIME OF ISSUE.`
    }
  ];
  if (drill) {
    list.push({
      at: n(480, 720), priority: 'distress', kind: 'sar', id: `SAR ${mrcc}`, from: mrcc,
      text: `DISTRESS RELAY. FISHING VESSEL TAKING WATER, 6 PERSONS ON BOARD, IN ${fmtPos(...relay)}. VESSELS IN THE VICINITY ARE REQUESTED TO KEEP A SHARP LOOKOUT, ASSIST IF POSSIBLE AND REPORT TO ${mrcc}.`
    });
  }
  return { nav, met, mrcc, list };
}

/**
 * The EGC traffic in the Mediterranean basin (js/areas/med.js), all NAVAREA III and METAREA III: the
 * MRCC of her waters' service and the waters' name, the derelict and the relayed distress at sea
 * positions near her (`basin`: { mrcc, waters, derelict: [lat, lon], relay: [lat, lon] }).
 */
function basinPlan(r, basin, drill) {
  const nav = 'NAVAREA III', met = 'METAREA III', { mrcc, waters } = basin;
  const n = (a, b) => a + Math.floor(r() * (b - a));
  const metNr = n(100, 900), navNr = n(100, 999);
  const list = [
    {
      at: 60, priority: 'safety', kind: 'met', id: `${met} ${metNr}`, from: met,
      text: `${met} WARNING NR ${metNr}. ${waters}: NORTHWESTERLY 6 TO 7, LOCALLY GALE 8 LATER. SEA ROUGH. VISIBILITY MODERATE IN SHOWERS.`
    },
    {
      at: 150, priority: 'safety', kind: 'nav', id: `${nav} ${navNr}/26`, from: nav,
      text: `${nav} ${navNr}/26. DERELICT FISHING VESSEL ADRIFT IN ${fmtPos(...basin.derelict)}, NOT LIT. VESSELS REQUESTED TO KEEP A SHARP LOOKOUT AND REPORT SIGHTINGS. CANCEL THIS MESSAGE 48 HOURS AFTER TIME OF ISSUE.`
    }
  ];
  if (drill) {
    list.push({
      at: n(480, 720), priority: 'distress', kind: 'sar', id: `SAR ${mrcc}`, from: mrcc,
      text: `DISTRESS RELAY. FISHING VESSEL TAKING WATER, 6 PERSONS ON BOARD, IN ${fmtPos(...basin.relay)}. VESSELS IN THE VICINITY ARE REQUESTED TO KEEP A SHARP LOOKOUT, ASSIST IF POSSIBLE AND REPORT TO ${mrcc}.`
    });
  }
  return { nav, met, mrcc, list };
}

/**
 * @param {object} o
 * @param {number} [o.seed]
 * @param {{lat:number, lon:number}} o.at  where she starts: the regions in view
 * @param {boolean} [o.drill] the watch drill: the last watch left it logged in to a region out of view
 * @param {number} [o.utc0] the run's start, seconds of the day UTC
 * @param {object|null} [o.record] the run's recorder, or null
 * @param {() => number} [o.clock] the run's time (s)
 * @param {object|null} [o.basin] in the Mediterranean basin, its EGC traffic's MRCC, waters and positions (basinPlan)
 */
export function createSatC({ seed = 1, at, drill = false, utc0 = 9.5 * 3600, record = null, clock = () => 0, over = () => false, identity = {}, basin = null, cyclone = null }) {
  const rng = mulberry32((seed ^ 0x5a7) >>> 0);
  const id = satcIdentity(seed, identity);
  const date = cyclone ? cyclone.date.toISOString().slice(2, 10).split('-').reverse().join('/') : satcDate(seed);
  const view = regionsFrom(at.lat, at.lon);
  // Set up: logged in to the best region. The drill: still logged in to the region the last
  // passage used, now out of view (the one nearest the horizon).
  const start = drill ? view.find((r) => r.elevation < SATC_GUIDE.minElevationDeg) ?? view[view.length - 1] : view[0];
  const plan = cyclone ? { list: cyclone.warnings } : egcPlan(at.lat, at.lon, { drill, seed, basin });
  const sat = {
    drill: !!drill, id, plan,
    region: start.id, les: lesId(start.id, SATC_STATIONS[0].code),
    /** 'loggedIn', 'loggedOut', 'loggingIn', 'loggingOut'. */
    login: 'loggedIn', loginAt: drill ? null : 0, timer: 0,
    /** In sync with the region's NCS: logged in and the satellite above the minimum elevation. */
    sync: false, elevation: 0, inView: false,
    nav: { lat: at.lat, lon: at.lon, cog: 0, sog: 0, fixAt: 0 },
    outbox: [], egc: [], egcClock: 0, egcNext: 0,
    pv: { state: 'idle', startedAt: null, doneAt: null, result: null }, pvPassedAt: null,
    distress: null, cancelled: null,
    alarm: false, alarmAck: false,
    tasks: drill ? TASKS.map((k) => ({ ...k, ok: false, doneAt: null })) : [],
    rev: 0, date,
    utc: () => utc0 + clock(), hhmm: () => hhmm(utc0 + clock()),
    regions: () => regionsFrom(sat.nav.lat, sat.nav.lon),
    loginTo, logout, setLes, send, posrepText, startPv, sendDistress, read, ack, cancelText, step
  };
  let ref = 1000 + Math.floor(rng() * 8000);
  const note = (text) => record?.event(clock(), 'note', `Inmarsat-C: ${text}`);
  const bump = () => { sat.rev++; };
  const region = () => SATC_REGIONS.find((r) => r.id === sat.region);

  /** Log in to an ocean region: the terminal tunes to its NCS; false when it cannot try now. */
  function loginTo(regionId) {
    if (over()) return false;
    if (!SATC_REGIONS.some((r) => r.id === regionId) || sat.login === 'loggingIn' || sat.login === 'loggingOut') return false;
    sat.region = regionId;
    sat.les = lesId(regionId, Number(sat.les.slice(1)));
    sat.login = 'loggingIn'; sat.timer = 0; sat.sync = false;
    note(`logging in to ${region().label} (${region().name}).`);
    bump();
    return true;
  }

  function logout() {
    if (over() || sat.login !== 'loggedIn') return false;
    sat.login = 'loggingOut'; sat.timer = 0;
    bump();
    return true;
  }

  /** The LES for the next message, by its code (the region's digit is added). */
  function setLes(code) {
    if (!SATC_STATIONS.some((s) => s.code === Number(code))) return false;
    sat.les = lesId(sat.region, Number(code));
    bump();
    return true;
  }

  /** A position report from the GNSS fix as the terminal has it. */
  function posrepText() {
    const n = sat.nav;
    return `POSITION REPORT ${id.name} ${id.callSign} IMO ${id.imo}\n${date} ${hhmm(sat.utc())} UTC ${fmtPos(n.lat, n.lon)} COG ${String(Math.round(n.cog) % 360).padStart(3, '0')} SOG ${n.sog.toFixed(1)} KN`;
  }

  /**
   * Sends a message: { to: address id, text, priority: 'routine'|'distress', kind?: 'posrep' }.
   * Queued with its reference; null when the terminal is not in sync, except a distress-priority
   * message with the satellite in view (it goes logged in or not).
   */
  function send({ to, text, priority = 'routine', kind = 'msg' }) {
    if (over() || !SATC_ADDRESSES[to] || !String(text ?? '').trim()) return null;
    const distress = to === 'rcc' || priority === 'distress';
    if (!sat.sync && !(distress && sat.inView)) return null;
    const m = {
      ref: ref++, to, text: String(text).slice(0, 2000), priority: to === 'rcc' ? 'distress' : priority, kind, les: sat.les, region: sat.region,
      at: clock(), state: 'sending', sentAt: null, deliveredAt: null, deliverIn: SATC_GUIDE.deliverS[0] + rng() * (SATC_GUIDE.deliverS[1] - SATC_GUIDE.deliverS[0]),
      pos: kind === 'posrep' ? { lat: sat.nav.lat, lon: sat.nav.lon } : null
    };
    // A cancellation: its wording, to the RCC, after an alert; it counts once it reaches the LES.
    m.cancel = m.priority === 'distress' && CANCEL.test(m.text) && !!sat.distress;
    sat.outbox.push(m);
    bump();
    return m;
  }

  /** The cancellation of a false alert, as IMO A.814(19), appendix, words it. */
  function cancelText() {
    const d = sat.distress;
    const t = d ? sat.utc() - (clock() - d.at) : null;
    return `${id.name} ${id.callSign} IMO ${id.imo} INMARSAT-C ${id.imn} ${fmtPos(sat.nav.lat, sat.nav.lon)}\nCANCEL MY INMARSAT-C DISTRESS ALERT OF ${d ? `${t < 0 ? 'PREVIOUS DAY' : date} ${hhmm(t)}` : '----'} UTC\n= MASTER`;
  }

  /** The PV test: the LES's test calls the terminal; false unless it is in sync. */
  function startPv() {
    if (over() || !sat.sync || sat.pv.state === 'running') return false;
    sat.pv = { state: 'running', startedAt: clock(), doneAt: null, result: null };
    note('PV test started.');
    bump();
    return true;
  }

  /**
   * The distress alert (the cover lifted and the button held): ship's ID, position and its time,
   * course, speed and the nature, to the RCC by way of the LES. Sent logged in or not; the
   * terminal keeps trying, as a real one does, until it is acknowledged.
   */
  function sendDistress(nature = 'undesignated') {
    if (over() || (sat.distress && !sat.distress.ackAt)) return false;
    sat.distress = { at: clock(), nature: SATC_NATURES[nature] ? nature : 'undesignated', les: sat.les, region: sat.region, ackAt: null, pos: { ...sat.nav } };
    sat.cancelled = null;
    record?.event(clock(), 'warning', `Inmarsat-C distress alert sent (${SATC_NATURES[sat.distress.nature]}) via LES ${sat.les}.`);
    bump();
    return true;
  }

  /** Marks an EGC message read; reading the distress relay stops its alarm. */
  function read(egcId) {
    const m = sat.egc.find((x) => x.uid === egcId);
    if (!m || m.readAt !== null) return false;
    m.readAt = clock();
    if (m.priority === 'distress') note(`EGC distress relay read at ${hhmm(sat.utc())} UTC.`);
    alarmNow();
    checkTasks();
    bump();
    return true;
  }

  /** The alarm acknowledged (it stops sounding; the message stays unread until it is read). */
  function ack() {
    const m = sat.egc.find((x) => x.priority === 'distress' && x.ackAt === null);
    if (!m) return false;
    m.ackAt = clock();
    alarmNow();
    bump();
    return true;
  }

  /** The alarm is on while a distress relay is unread; acknowledged once every such one was answered. */
  function alarmNow() {
    const open = sat.egc.filter((x) => x.priority === 'distress' && x.readAt === null);
    sat.alarm = open.length > 0;
    sat.alarmAck = sat.alarm && open.every((x) => x.ackAt !== null);
  }

  /**
   * @param {number} dt
   * @param {{lat:number, lon:number, cog:number, sog:number}} nav the GNSS fix
   */
  function step(dt, nav) {
    if (nav) sat.nav = { ...nav, fixAt: clock() };
    const r = region();
    sat.elevation = elevation(sat.nav.lat, sat.nav.lon, r.lon);
    const inView = sat.elevation >= SATC_GUIDE.minElevationDeg;
    sat.inView = inView;
    const was = sat.sync;
    if (sat.login === 'loggingIn') {
      sat.timer += dt;
      if (!inView && sat.timer >= SATC_GUIDE.loginS) {
        sat.login = 'loggedOut';
        note(`log-in to ${r.label} failed: no NCS signal (satellite ${sat.elevation.toFixed(0)}° elevation).`);
        bump();
      } else if (inView && sat.timer >= SATC_GUIDE.loginS) {
        sat.login = 'loggedIn'; sat.loginAt = clock();
        note(`logged in to ${r.label} (${r.name}, ${r.sat} ${Math.abs(r.lon)}°${r.lon < 0 ? 'W' : 'E'}).`);
        bump();
      }
    } else if (sat.login === 'loggingOut') {
      sat.timer += dt;
      if (sat.timer >= SATC_GUIDE.logoutS) { sat.login = 'loggedOut'; note(`logged out of ${r.label}.`); bump(); }
    }
    sat.sync = sat.login === 'loggedIn' && inView;
    if (sat.sync !== was) bump();
    // Messages: sent to the LES while in sync, then delivered (the PDN comes back).
    for (const m of sat.outbox) {
      if (m.state === 'sending' && (sat.sync || (m.priority === 'distress' && inView)) && clock() - m.at >= SATC_GUIDE.sendS) {
        m.state = 'atLes'; m.sentAt = clock(); bump();
        if (m.cancel) cancelled(m);
      } else if (m.state === 'atLes' && clock() - m.sentAt >= m.deliverIn) {
        m.state = 'delivered'; m.deliveredAt = clock(); bump();
        if (m.kind === 'posrep') note(`position report ${m.ref} delivered.`);
      }
    }
    if (sat.pv.state === 'running') {
      if (!sat.sync) { sat.pv = { ...sat.pv, state: 'done', doneAt: clock(), result: 'fail' }; note('PV test failed: lost the NCS.'); bump(); }
      else if (clock() - sat.pv.startedAt >= SATC_GUIDE.pvS) { sat.pv = { ...sat.pv, state: 'done', doneAt: clock(), result: 'pass' }; sat.pvPassedAt ??= clock(); note('PV test passed.'); bump(); }
    }
    const d = sat.distress;
    if (d && !d.ackAt && inView && clock() - d.at >= SATC_GUIDE.alertAckS) {
      d.ackAt = clock();
      record?.event(clock(), 'note', `Inmarsat-C: distress alert acknowledged by LES ${d.les}.`);
      bump();
    }
    // EGC: the region's broadcasts, in order, from the log-in on.
    if (sat.sync) {
      sat.egcClock += dt;
      const next = plan.list[sat.egcNext];
      if (next && (cyclone ? clock() : sat.egcClock) >= next.at) {
        sat.egc.push({ ...next, uid: `egc${sat.egcNext}`, region: r.id, at: clock(), utc: hhmm(sat.utc()), readAt: null, ackAt: null });
        sat.egcNext++;
        if (next.priority === 'distress') record?.event(clock(), 'warning', `Inmarsat-C: EGC distress relay from ${next.from}.`);
        alarmNow();
        bump();
      }
    }
    checkTasks();
  }

  /** A cancellation at the LES: through the alert's LES it passes, whatever went before. */
  function cancelled(m) {
    const same = m.les === sat.distress.les;
    if (sat.cancelled?.sameLes) return;
    sat.cancelled = { at: m.at, ref: m.ref, sameLes: same, les: m.les };
    note(`distress-priority cancellation ${m.ref} at LES ${m.les}${same ? '' : `, not the LES the alert went through (${sat.distress.les})`}.`);
    bump();
  }

  function checkTasks() {
    if (!sat.drill) return;
    const t = (k) => sat.tasks.find((x) => x.id === k);
    const done = (task, ok) => {
      task.ok = ok;
      if (ok && task.doneAt === null) { task.doneAt = clock(); task.region = sat.region; }
    };
    done(t('login'), sat.sync);
    done(t('posrep'), sat.outbox.some((m) => m.kind === 'posrep' && m.to === 'company' && m.state === 'delivered' && posrepRight(m)));
    done(t('pv'), sat.pvPassedAt !== null);
    done(t('egc'), sat.egc.length > 0 && sat.egc.every((m) => m.readAt !== null));
  }

  /** The report's position within the guide of where she was when it was sent. */
  function posrepRight(m) {
    const text = m.text.match(/(\d{2})-(\d{2}\.\d)([NS]) (\d{3})-(\d{2}\.\d)([EW])/);
    if (!text || !m.pos) return false;
    const lat = (Number(text[1]) + Number(text[2]) / 60) * (text[3] === 'S' ? -1 : 1);
    const lon = (Number(text[4]) + Number(text[5]) / 60) * (text[6] === 'W' ? -1 : 1);
    const dn = (lat - m.pos.lat) * 60, de = (lon - m.pos.lon) * 60 * Math.cos(m.pos.lat * RAD);
    return Math.hypot(dn, de) <= SATC_GUIDE.posrepNm;
  }
  sat.posrepRight = posrepRight;
  if (cyclone) step(0, sat.nav);
  return sat;
}

/**
 * The debrief's rows: the drill's tasks, the distress relay, and any distress alert with its
 * cancellation (in every run).
 */
export function satcRows(sat, { over = false, time = 0, genuine = false } = {}) {
  if (!sat) return [];
  const G = SATC_GUIDE, rows = [];
  const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  if (sat.drill) {
    const t = (k) => sat.tasks.find((x) => x.id === k);
    const login = t('login');
    rows.push({
      id: 'satc-login', label: `Inmarsat-C logged in to a region in view (guide: within ${G.setupS / 60} min)`,
      pass: login.doneAt !== null ? login.doneAt <= G.setupS : !over && time < G.setupS ? null : false,
      value: login.doneAt !== null ? `In sync with ${SATC_REGIONS.find((r) => r.id === login.region).label} at ${mmss(login.doneAt)}` : 'Never in sync', at: login.doneAt
    });
    const rep = sat.outbox.filter((m) => m.kind === 'posrep');
    rows.push({
      id: 'satc-posrep', label: `Position report to the company, delivered (guide: within ${G.posrepNm} NM of her position when sent)`,
      pass: t('posrep').ok ? true : over ? false : null,
      value: !rep.length ? 'None sent' : t('posrep').ok ? `Delivered at ${mmss(t('posrep').doneAt)}` : rep.some((m) => m.state === 'delivered') ? 'Delivered, but the position was off' : 'Sent, not yet delivered',
      at: t('posrep').doneAt
    });
    rows.push({
      id: 'satc-pv', label: 'Performance verification test passed',
      pass: sat.pvPassedAt !== null ? true : over ? false : null,
      value: sat.pvPassedAt !== null ? `Passed at ${mmss(sat.pvPassedAt)}` : sat.pv.result === 'fail' ? 'Failed: lost the NCS during the test' : sat.pv.state === 'running' ? 'Running' : 'Not run', at: sat.pvPassedAt
    });
    const relay = sat.egc.find((m) => m.priority === 'distress');
    if (relay) {
      const ackS = (relay.ackAt ?? relay.readAt ?? Infinity) - relay.at;
      rows.push({
        id: 'satc-relay', label: `EGC distress relay: the alarm answered (guide: within ${G.relayAckS} s) and the message read`,
        pass: relay.readAt !== null && ackS <= G.relayAckS ? true : ackS > G.relayAckS && time - relay.at > G.relayAckS ? false : relay.readAt === null && !over ? null : false,
        value: relay.readAt === null ? 'Not read' : `Answered after ${Math.round(ackS)} s, read at ${mmss(relay.readAt)}`, at: relay.at
      });
    }
    const unread = sat.egc.filter((m) => m.readAt === null);
    rows.push({
      id: 'satc-egc', label: 'Every EGC SafetyNET message read',
      pass: sat.egc.length && !unread.length ? true : over ? !sat.egc.length ? null : false : null,
      value: `${sat.egc.length - unread.length} of ${sat.egc.length} read`, at: null
    });
  }
  const d = sat.distress;
  if (d && genuine) {
    // A real emergency (a person in the water, a collision or a grounding): the alert stands.
    rows.push({
      id: 'satc-alert', label: 'Inmarsat-C distress alert in a real emergency, acknowledged by the LES',
      pass: sat.cancelled ? false : d.ackAt !== null ? true : over ? false : null,
      value: sat.cancelled ? 'Cancelled, though the emergency was real' : d.ackAt !== null ? `Sent at ${mmss(d.at)}, acknowledged at ${mmss(d.ackAt)}` : `Sent at ${mmss(d.at)}, not acknowledged`, at: d.at
    });
  } else if (d) {
    const c = sat.cancelled;
    rows.push({
      id: 'satc-false-alert', label: 'Inmarsat-C false alert: cancelled via the same LES',
      pass: c ? c.sameLes : over ? false : null,
      value: c ? `Cancelled ${Math.round(c.at - d.at)} s after the alert${c.sameLes ? '' : ', but through another LES'}` : `Alert at ${mmss(d.at)} via LES ${d.les}, not cancelled (IMO A.814(19))`, at: d.at
    });
  }
  return rows;
}
