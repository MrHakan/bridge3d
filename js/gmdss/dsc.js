/* ==========================================================================
   Bridge 3D — VHF DSC controller (no DOM)
   --------------------------------------------------------------------------
   One generic Class A VHF DSC controller of the GMDSS station with its
   radiotelephone: the watch on channel 70, the RT channel and its
   loudspeaker, the distress alert (nature, position and time from the GNSS
   or entered by hand), its self-cancel, individual and all-ships calls,
   and the calls received. The panel is js/gmdss/dsc-panel.js.

   Procedures: ITU-R M.493 (call content, the natures of distress, the
   automatic repetition of an unacknowledged alert every 3.5 to 4.5
   minutes, the position's 4 h age), IMO MSC.1/Circ.1657/Rev.1, flow
   diagram 1 (a ship receiving a VHF DSC distress alert listens on channel
   16 for 5 minutes; she acknowledges it by radiotelephony if no coast
   station or RCC has and she can assist; she sends no DSC acknowledgement
   unless a coast station or RCC tells her to, and never an all-ships DSC
   relay of it) and ITU RR Resolution 349 (Rev.WRC-23) (a false alert:
   the set's self-cancel, then the all-stations cancellation on channel 16).
   The coast stations' MMSIs are those in YaDDNet's coast station list.
   The times a coast station takes to answer are this simulator's.
   ========================================================================== */

import { mulberry32 } from '../colreg/sim-core.js';
import { satcIdentity, satcDate } from './satc.js';
import { MED_SERVICES, MED_CASUALTY, medWatch, medReaches } from './med-services.js';
import { medServiceKey } from './navtex.js';
import { VHF_GUIDE, vhfPower, vhfSignal, vhfAir } from './vhf.js';

export const DSC_GUIDE = Object.freeze({
  holdS: 3,                   // the distress key held (ITU-R M.493: at least 3 s)
  repeatS: [210, 270],        // an unacknowledged alert repeated every 3.5 to 4.5 min (ITU-R M.493)
  listenS: 300,               // on receiving one, listen on 16 for 5 min (MSC.1/Circ.1657/Rev.1)
  watchS: 60,                 // the alarm answered and the set on 16 within a minute (this simulator's guide)
  rtAckByS: 600,              // the RT acknowledgement within 10 minutes of the first alert (this simulator's guide)
  csAckS: [90, 150],          // a coast station's DSC acknowledgement (this simulator's)
  cancelS: 300,               // a false alert cancelled within 5 minutes (this simulator's guide: "at once")
  posAgeS: 4 * 3600,          // a position older than 4 h is flagged (ITU-R M.493)
  posTolNm: 1, posTimeS: 600, // a position entered by hand: within 1 NM, its time within 10 min, within 10 min
  rangeNm: 35                 // a coast station's VHF range from a ship's antenna (this simulator's; in the Mediterranean each site's listed range)
  // Ship to ship: each antenna's radio horizon and the caller's power (js/gmdss/vhf.js).
});

/** The natures of distress (ITU-R M.493, the set's menu). */
export const DSC_NATURES = Object.freeze({
  undesignated: 'Undesignated distress', fire: 'Fire, explosion', flooding: 'Flooding', collision: 'Collision',
  grounding: 'Grounding', listing: 'Listing, in danger of capsizing', sinking: 'Sinking',
  adrift: 'Disabled and adrift', abandoning: 'Abandoning ship', piracy: 'Piracy, armed robbery attack', mob: 'Man overboard'
});

export const DSC_DRILLS = Object.freeze({
  off: 'Off: the set on watch on channel 70, the RT on 16',
  receive: 'VHF DSC: a distress alert received',
  false: 'VHF DSC: cancel a false alert',
  position: 'VHF DSC: no GNSS position, enter it by hand'
});

/** The RT channels on the set's quick list (70 is DSC only): 10 and 69 are GIBREP's (Tarifa, Tangier). */
export const DSC_CHANNELS = Object.freeze([16, 6, 8, 10, 11, 12, 13, 14, 67, 69, 72, 73, 77]);
/** Call categories for individual and all-ships calls. */
export const DSC_CATEGORIES = Object.freeze({ routine: 'Routine', safety: 'Safety', urgency: 'Urgency' });

/** VHF coast stations by area (null: none within VHF range). */
const COAST = {
  istanbul: { name: 'ISTANBUL RADIO', mmsi: '002711000', lat: 41.1175, lon: 28.9411, mrcc: 'MRCC ANKARA' },
  canakkale: { name: 'CANAKKALE RADIO', mmsi: '002714000', lat: 40.1333, lon: 26.4, mrcc: 'MRCC ANKARA' },
  // MRCC Tarifa keeps the VHF DSC watch for the strait (Tarifa Traffic, MMSI 002240994; ALRS, GMDSS.1/Circ.22).
  gibraltar: { name: 'TARIFA TRAFFIC', mmsi: '002240994', lat: 36.0167, lon: -5.5833, mrcc: 'MRCC TARIFA' },
  // The MPA's Port Operations Control Centre keeps Singapore's VHF DSC watch (MMSI 005630002).
  // HM Coastguard's MRCC Dover keeps the strait's VHF DSC watch (MMSI 002320010).
  dover: { name: 'DOVER COASTGUARD', mmsi: '002320010', lat: 51.1333, lon: 1.35, mrcc: 'MRCC DOVER' },
  singapore: { name: 'SINGAPORE POCC', mmsi: '005630002', lat: 1.3442, lon: 103.9725, mrcc: 'MRCC SINGAPORE' },
  // Shanghai MRCC keeps the VHF DSC watch for the coast (MMSI 004122100, ALRS); the Zhoushan grounds
  // lie some 90 NM from its antenna, beyond VHF range, so she is on her own there.
  zhoushan: { name: 'SHANGHAI MRCC', mmsi: '004122100', lat: 31.1, lon: 121.5333, mrcc: 'MRCC SHANGHAI' },
  // The Gulf of Izmit: Istanbul Radio, as for the Istanbul Strait; it reaches the gulf's western half.
  izmit: { name: 'ISTANBUL RADIO', mmsi: '002711000', lat: 41.1175, lon: 28.9411, mrcc: 'MRCC ANKARA' }
};
/** The vessel in distress: a fishing vessel, by area. */
const CASUALTY = {
  med: { names: ['YILDIZ REIS', 'KAPTAN ALI', 'DENIZ YILDIZI', 'SAFAK REIS'], mid: '271', call: 'TC', pob: [3, 6] },
  atl: { names: ['MORNING TIDE', 'SANTA LUZIA', 'MAR AZUL', 'ESTRELA DO NORTE'], mid: '263', call: 'CU', pob: [4, 8] },
  esp: { names: ['NUEVO SAN PEDRO', 'HERMANOS PEREZ', 'VIRGEN DEL MAR', 'PUNTA PALOMA'], mid: '224', call: 'EA', pob: [3, 7] },
  // An Indonesian fishing boat (KM: kapal motor) in the Singapore Strait.
  // A Boulogne trawler in the Dover Strait.
  chan: { names: ['ETOILE DU NORD', 'NOTRE DAME DES FLOTS', 'MARIE-JEANNE', 'LA BOULONNAISE'], mid: '227', call: 'FG', pob: [3, 6] },
  sea: { names: ['KM SINAR BAHARI', 'KM RAHMAT JAYA', 'KM BINTANG LAUT', 'KM SURYA MAS'], mid: '525', call: 'YD', pob: [4, 9] },
  // A Zhoushan trawler in the East China Sea (her port's registration mark in pinyin).
  ecs: { names: ['ZHEPUYU 61823', 'ZHEDAIYU 03157', 'ZHEDINGYU 10248', 'ZHESHENGYU 78012'], mid: '412', call: 'BZ', pob: [8, 16] }
};

const RAD = Math.PI / 180;
const hhmm = (s) => {
  const m = Math.floor((((s % 86400) + 86400) % 86400) / 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`;
};
const mmss = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const distNm = (a, b) => {
  const dLat = (b.lat - a.lat) * 60, dLon = (b.lon - a.lon) * 60 * Math.cos(((a.lat + b.lat) / 2) * RAD);
  return Math.hypot(dLat, dLon);
};
const spaced = (s) => String(s).split('').join(' ');

/** A DSC position: degrees and whole minutes, as the call carries it (41°04'N 028°57'E). */
export function dscPos(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'NO POSITION';
  const part = (v, w, h) => {
    const t = Math.round(Math.abs(v) * 60), d = Math.floor(t / 60), m = t % 60;
    return `${String(d).padStart(w, '0')}°${String(m).padStart(2, '0')}'${h}`;
  };
  return `${part(lat, 2, lat >= 0 ? 'N' : 'S')} ${part(lon, 3, lon >= 0 ? 'E' : 'W')}`;
}

/** Her MMSI: the flag's MID (that of her Inmarsat mobile number) and six digits. */
export function dscMmsi(seed, identity = {}) {
  const id = satcIdentity(seed, identity);
  const r = mulberry32((seed ^ 0xd5c) >>> 0);
  return `${id.imn.slice(1, 4)}${Array.from({ length: 6 }, () => Math.floor(r() * 10)).join('')}`;
}

/** A position typed by hand: "41 04.2N 028 57.5E", "41-04.2N 028-57.5E" or "41°04.2'N 028°57.5'E"; null if unreadable. */
export function parsePos(text) {
  const m = String(text ?? '').toUpperCase().match(/(\d{1,2})[\s°-]+(\d{1,2}(?:\.\d+)?)'?\s*([NS])[\s,]+(\d{1,3})[\s°-]+(\d{1,2}(?:\.\d+)?)'?\s*([EW])/);
  if (!m) return null;
  const lat = (Number(m[1]) + Number(m[2]) / 60) * (m[3] === 'S' ? -1 : 1);
  const lon = (Number(m[4]) + Number(m[5]) / 60) * (m[6] === 'W' ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && Number(m[2]) < 60 && Number(m[5]) < 60 ? { lat, lon } : null;
}

/** A time typed by hand, hhmm (UTC): seconds of the day, or null. */
export function parseHhmm(text) {
  const m = String(text ?? '').match(/^\s*(\d{2}):?(\d{2})\s*(?:UTC)?\s*$/i);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60;
}

/**
 * The VHF DSC set for a run.
 * @param {object} o
 * @param {number} o.seed
 * @param {'off'|'receive'|'false'|'position'} [o.mode]
 * @param {{lat:number, lon:number}} o.at  her position at the start
 * @param {string} [o.areaId]
 * @param {{lat:number, lon:number}|null} [o.casualtyAt]  where the vessel in distress is (the receive drill)
 * @param {number} [o.utc0]  UTC at the run's start (s of the day)
 * @param {number} [o.workCh]  the VTS sector's channel she is on in the drills (js/vts.js)
 * @param {object} [o.identity]  a multiplayer seat's name and call sign
 * @param {number} [o.antennaM]  how high her VHF antennas are above the sea (m): her air draught
 * @param {() => object|null} [o.weather]  the weather where she is now (js/gmdss/vhf.js `vhfAir`'s ids)
 */
export function createDsc({
  seed = 1, mode = 'off', at, areaId = '', casualtyAt = null, utc0 = 9.5 * 3600, workCh = 12,
  record = null, clock = () => 0, over = () => false, identity = {}, antennaM = VHF_GUIDE.antennaM,
  weather = () => null
}) {
  const rng = mulberry32((seed ^ 0xd5c1) >>> 0);
  const between = ([a, b]) => a + rng() * (b - a);
  // A multiplayer seat's MMSI is her AIS one: the set and the transponder are one ship's.
  const id = { ...satcIdentity(seed, identity), mmsi: identity.mmsi ? String(identity.mmsi).padStart(9, '0') : dscMmsi(seed, identity) };
  const date = satcDate(seed);
  const atl = areaId === 'imazu' || at.lon < -10;
  // The Mediterranean basin: who keeps the watch in her waters (js/gmdss/med-services.js), its coast
  // station's nearest site as its position; none out of every station's reach. It follows her as she
  // goes (`relocate`); what was received keeps its sender.
  const basin = areaId === 'med';
  const watch = basin ? medWatch(at.lat, at.lon, medServiceKey(at.lat, at.lon)) : null;
  const service = watch?.service ?? null;
  let cs = watch ? watch.cs : COAST[areaId] ? { ...COAST[areaId] } : null;
  const mrcc = watch?.mrcc ?? cs?.mrcc ?? (atl ? 'MRCC DELGADA' : 'MRCC ANKARA');
  // In VHF range of a coast station: in the basin, of any of its sites within that site's listed range.
  const reaches = (st, p) => !!st && (st.sites ? medReaches(st, p.lat, p.lon) : distNm(p, st) <= DSC_GUIDE.rangeNm);
  const inRange = (p) => reaches(cs, p);
  let watchedAt = { lat: at.lat, lon: at.lon };
  const note = (text) => record?.event(clock(), 'note', `VHF DSC: ${text}`);
  const warn = (text) => record?.event(clock(), 'warning', `VHF DSC: ${text}`);

  const dsc = {
    mode, drill: mode !== 'off', id, date, cs, mrcc,
    // In the drills the RT starts on the VTS sector's channel, the DSC watch on 70 as always.
    channel: mode === 'receive' || mode === 'false' ? workCh : 16, rtLog: [], rx: [], tx: [],
    // Her antennas' height (m) and the RT's power (W): how far she is heard, and how far she hears.
    antennaM, power: VHF_GUIDE.highW,
    // The position the set holds: from the GNSS, or typed in (with its time).
    pos: { source: 'gnss', lat: at.lat, lon: at.lon, utc: utc0, manualAt: null, manual: null },
    nav: { lat: at.lat, lon: at.lon },
    distress: null, casualty: null, faultAt: null,
    alarm: false, alarmAck: false,
    rev: 0,
    utc: () => utc0 + clock(), hhmm: () => hhmm(utc0 + clock()),
    setChannel, setPower, read, ack, sendDistress, selfCancel, transmit, call, dscAck, dscRelay, enterPosition, templates, step, fromNet, signal, air,
    // What she sends goes to these too (js/vts.js listens for its reports), and they can be heard through `hear`.
    listeners: [], hear: null, vtsTemplate: null, vtsLabel: null,
    // A multiplayer exercise's radio (js/main.js): what she sends on the air ({ text, ch, pw } or { text, dsc, pw }).
    out: null
  };
  const bump = () => { dsc.rev++; };
  /** A DSC call she sends: in the set's log, and on the air to the other ships of a multiplayer exercise. */
  const send = (m, wire) => {
    dsc.tx.push(m);
    // DSC goes out at full power whatever the RT is set to (the set's DSC transmitter, ITU-R M.493).
    if (wire) dsc.out?.({ text: `DSC ${m.text}`, dsc: { mmsi: id.mmsi, ...wire }, pw: VHF_GUIDE.highW });
  };
  const alertWire = (d) => ({ kind: 'distress', cat: 'distress', to: 'all', nat: d.nature, lat: d.lat, lon: d.lon, utc: Math.floor(((d.posUtc % 86400) + 86400) % 86400) });
  const heard = (from, text, { ch = 16 } = {}) => {
    // Heard on the loudspeaker only with the set on that channel.
    if (dsc.channel !== ch) return false;
    dsc.rtLog.push({ at: clock(), utc: hhmm(dsc.utc()), from, text, ch, own: false });
    bump();
    return true;
  };
  dsc.hear = heard;
  let uid = 0;
  const rxCall = (c) => {
    const m = { uid: `r${++uid}`, at: clock(), utc: hhmm(dsc.utc()), readAt: null, ackAt: null, ...c };
    dsc.rx.push(m);
    // A distress alert sounds the alarm (each repetition again); an acknowledgement does not.
    if (m.kind === 'distress') { dsc.alarm = true; dsc.alarmAck = false; }
    bump();
    return m;
  };

  // The receive drill: a fishing vessel's alert, then her MAYDAY on 16; the coast station
  // acknowledges in one run in two where there is one.
  if (mode === 'receive' && casualtyAt) {
    const own = service ? MED_SERVICES[service]?.casualty : null;
    const k = (own && (CASUALTY[own] ?? MED_CASUALTY[own])) ?? CASUALTY[atl ? 'atl' : at.lat > 48 ? 'chan' : at.lon < 0 ? 'esp' : at.lon > 110 ? 'ecs' : at.lon > 90 ? 'sea' : 'med'];
    const name = k.names[Math.floor(rng() * k.names.length)];
    const natures = ['flooding', 'fire', 'adrift', 'sinking'];
    dsc.casualty = {
      name, mmsi: `${k.mid}${String(Math.floor(rng() * 1e6)).padStart(6, '0')}`,
      call: `${k.call}${String.fromCharCode(65 + Math.floor(rng() * 26))}${Math.floor(rng() * 9000 + 1000)}`,
      nature: natures[Math.floor(rng() * natures.length)], pob: Math.round(between(k.pob)),
      lat: casualtyAt.lat, lon: casualtyAt.lon,
      firstAt: 45 + Math.round(rng() * 60), nextAt: null, alerts: 0,
      // Its station: the one keeping the watch where she is, if its VHF reaches her too.
      cs: cs && reaches(cs, casualtyAt) ? cs : null,
      csAck: cs && rng() < 0.5 && reaches(cs, casualtyAt) ? null : undefined, csAckAt: null,
      maydayAt: null, rtAckAt: null, rtAck: null, dscAckAt: null, relayAt: null, onChannelAt: null,
      relayHeard: false, informedAt: null
    };
    const c = dsc.casualty;
    c.nextAt = c.firstAt;
    // The coast station hears her in one run in two (her antenna is low); undefined: it does not.
    if (c.csAck === null) c.csAck = c.firstAt + between(DSC_GUIDE.csAckS);
  }
  if (mode === 'false') dsc.faultAt = null;
  if (mode === 'position') {
    // The GNSS input lost 4 h 10 min ago: the set holds the position it had then.
    dsc.pos = { source: 'none', lat: at.lat - 0.55, lon: at.lon + 0.31, utc: utc0 - (4 * 3600 + 600), manualAt: null, manual: null };
    dsc.faultAt = 0;
  }

  function setChannel(ch) {
    if (!DSC_CHANNELS.includes(ch) || ch === dsc.channel) return false;
    dsc.channel = ch;
    note(`RT on channel ${ch}.`);
    if (ch === 16 && dsc.casualty && dsc.casualty.alerts && dsc.casualty.onChannelAt === null) dsc.casualty.onChannelAt = clock();
    bump();
    return true;
  }

  function read(u) {
    const m = dsc.rx.find((x) => x.uid === u);
    if (!m) return null;
    if (m.readAt === null) { m.readAt = clock(); bump(); }
    return m;
  }

  /** The alarm silenced (on the set or from the alert list). */
  function ack() {
    if (!dsc.alarm) return false;
    dsc.alarm = false;
    dsc.alarmAck = true;
    for (const m of dsc.rx) if (m.category === 'distress' && m.ackAt === null) m.ackAt = clock();
    bump();
    return true;
  }

  const posNow = () => (dsc.pos.source === 'gnss' ? { lat: dsc.nav.lat, lon: dsc.nav.lon, utc: dsc.utc() } : { lat: dsc.pos.lat, lon: dsc.pos.lon, utc: dsc.pos.utc });

  /** Her distress alert (the key held with the cover lifted): nature, position and its time, then repeated until acknowledged. */
  function sendDistress(nature = 'undesignated', { byMistake = false } = {}) {
    if (over() || (dsc.distress && !dsc.distress.cancelledAt && !dsc.distress.ackAt)) return false;
    const p = posNow();
    dsc.distress = {
      at: clock(), utc: dsc.utc(), nature: DSC_NATURES[nature] ? nature : 'undesignated', byMistake,
      lat: p.lat, lon: p.lon, posUtc: p.utc, alerts: 1, nextAt: clock() + between(DSC_GUIDE.repeatS),
      ackAt: null, ackBy: null, cs: inRange(dsc.nav) ? cs : null, csAckAt: inRange(dsc.nav) ? clock() + between([60, 90]) : null,
      cancelledAt: null, voiceCancelAt: null, voiceCancel: null, maydayAt: null
    };
    send({ at: clock(), utc: hhmm(dsc.utc()), kind: 'distress', text: `DISTRESS ${DSC_NATURES[dsc.distress.nature].toUpperCase()} ${dscPos(p.lat, p.lon)} ${hhmm(p.utc)} UTC` }, alertWire(dsc.distress));
    warn(`${byMistake ? 'distress alert sent by mistake' : 'distress alert sent'} (${DSC_NATURES[dsc.distress.nature]}), ${dscPos(p.lat, p.lon)}.`);
    bump();
    return true;
  }

  /** The set's self-cancel (ITU-R M.493): a DSC cancellation of her own alert; the set goes to 16. */
  function selfCancel() {
    const d = dsc.distress;
    if (over() || !d || d.cancelledAt !== null) return false;
    d.cancelledAt = clock();
    send({ at: clock(), utc: hhmm(dsc.utc()), kind: 'cancel', text: `DISTRESS SELF-CANCEL ${id.mmsi}` }, { ...alertWire(d), kind: 'cancel' });
    dsc.channel = 16;
    note(`distress alert self-cancelled; RT on channel 16.`);
    bump();
    return true;
  }

  /** The RT channel's ready texts: her MAYDAY, the RT acknowledgement of a received alert, the false alert's cancellation. */
  function templates() {
    const p = posNow(), d = dsc.distress, c = dsc.casualty;
    const me = `${id.name} ${id.name} ${id.name}, CALL SIGN ${id.callSign}, MMSI ${spaced(id.mmsi)}`;
    return {
      mayday: `MAYDAY MAYDAY MAYDAY, THIS IS ${me}. MAYDAY ${id.name}, ${id.callSign}, MMSI ${spaced(id.mmsi)}. POSITION ${dscPos(p.lat, p.lon)}. ${DSC_NATURES[d?.nature ?? 'undesignated'].toUpperCase()}. REQUIRE IMMEDIATE ASSISTANCE. OVER.`,
      received: c ? `MAYDAY ${c.name}, MMSI ${spaced(c.mmsi)}, THIS IS ${me}. RECEIVED MAYDAY. PROCEEDING TO YOUR POSITION. OVER.` : '',
      cancel: `ALL STATIONS ALL STATIONS ALL STATIONS, THIS IS ${me}. PLEASE CANCEL MY DISTRESS ALERT OF ${date} ${d ? hhmm(d.utc) : '----'} UTC. MASTER ${id.name}, ${id.callSign}, MMSI ${spaced(id.mmsi)}. OUT.`,
      csCall: cs ? `${cs.name} ${cs.name}, THIS IS ${id.name}, CALL SIGN ${id.callSign}. ` : '',
      vts: dsc.vtsTemplate?.() ?? ''
    };
  }

  /** The RT's power, 25 W or 1 W. False when it stays as it is. */
  function setPower(w) {
    const p = vhfPower(w);
    if (p === dsc.power) return false;
    dsc.power = p;
    note(`RT power ${p} W.`);
    bump();
    return true;
  }

  /**
   * How well her set hears a ship of the exercise on the air (0 not at all, 1 clear): one at `at` (lat, lon)
   * with her antennas `ah` m up, sending at `pw` W, on channel `ch` (none: a DSC call, on 70).
   */
  function signal({ at, ah, pw, ch } = {}) {
    if (over() || !Array.isArray(at) || at.length !== 2) return 0;
    if (ch !== undefined && ch !== dsc.channel) return 0;
    return vhfSignal(distNm({ lat: at[0], lon: at[1] }, dsc.nav), ah, dsc.antennaM, pw, air());
  }

  /** The air her set is on in the weather where she is (js/gmdss/vhf.js `vhfAir`); none without one. */
  function air() {
    const w = weather();
    return w ? vhfAir(w) : null;
  }

  /** A call on the RT channel she transmits: on 16, the set and the run listen for what it is. */
  function transmit(text) {
    const t = String(text ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (over() || !t) return null;
    const m = { at: clock(), utc: hhmm(dsc.utc()), from: id.name, text: t, ch: dsc.channel, own: true };
    dsc.rtLog.push(m);
    dsc.out?.({ text: t, ch: dsc.channel, pw: dsc.power });
    record?.event(clock(), 'note', `VHF ch ${dsc.channel}, ${id.name}: ${t}`);
    bump();
    for (const fn of dsc.listeners) fn(m);
    if (dsc.channel !== 16) return m;
    const d = dsc.distress, c = dsc.casualty;
    const digits = t.replace(/[^0-9]/g, '');
    const ident = t.includes(id.name) && (t.includes(id.callSign) || digits.includes(id.mmsi));
    if (d && /CANCEL MY DISTRESS ALERT/.test(t) && d.voiceCancelAt === null) {
      const timeOk = digits.includes(hhmm(d.utc));
      d.voiceCancel = { ident, allStations: /ALL STATIONS/.test(t), timeOk, mmsi: digits.includes(id.mmsi) };
      d.voiceCancelAt = clock();
      if (cs && inRange(dsc.nav)) later(20, () => heard(cs.name, `ALL STATIONS ALL STATIONS ALL STATIONS, THIS IS ${cs.name}. DISTRESS ALERT OF ${id.name}, MMSI ${spaced(id.mmsi)}, OF ${hhmm(d.utc)} UTC IS CANCELLED. OUT.`));
    } else if (d && !d.byMistake && /^MAYDAY(?! RELAY)/.test(t) && !/RECEIVED MAYDAY/.test(t) && d.maydayAt === null) {
      d.maydayAt = clock();
    } else if (c && /RECEIVED MAYDAY/.test(t) && c.rtAckAt === null) {
      c.rtAckAt = clock();
      c.rtAck = { ident, names: t.includes(c.name) || digits.includes(c.mmsi) };
      note(`distress alert of ${c.name} acknowledged by radiotelephony.`);
      later(25, () => heard(c.name, `${id.name}, THIS IS ${c.name}. RECEIVED. ${c.pob} PERSONS ON BOARD, WATER RISING. WE ARE PREPARING THE LIFERAFT. OVER.`));
    }
    // Reported: the station named on 16, within its reach.
    if (cs && t.includes(cs.name) && c && c.alerts && inRange(dsc.nav)) c.informedAt ??= clock();
    return m;
  }

  /** An individual call (to a coast station or a ship) or an all-ships call; a coast station in range acknowledges it. */
  function call({ to = 'all', category = 'safety', channel = 16 } = {}) {
    if (over() || !DSC_CATEGORIES[category]) return null;
    const m = { at: clock(), utc: hhmm(dsc.utc()), kind: to === 'all' ? 'all ships' : 'individual', to, category, channel, text: `${to === 'all' ? 'ALL SHIPS' : `TO ${to}`} ${category.toUpperCase()} CH ${channel}` };
    // On the air to the other ships (not one to the coast station: that is this simulator's).
    send(m, to === 'all' || (/^\d{9}$/.test(to) && to !== cs?.mmsi) ? { kind: to === 'all' ? 'all' : 'individual', cat: category, to, ch: channel } : null);
    note(`${m.kind} call, ${DSC_CATEGORIES[category]}, to ${to === 'all' ? 'all ships' : to}, working channel ${channel}.`);
    if (cs && to === cs.mmsi && inRange(dsc.nav)) {
      later(between([20, 40]), () => {
        rxCall({ category, from: cs.name, mmsi: cs.mmsi, kind: 'ack', text: `ACKNOWLEDGEMENT, ${DSC_CATEGORIES[category].toUpperCase()}, ABLE TO COMPLY, CH ${channel}` });
      });
      if (dsc.casualty?.alerts) dsc.casualty.informedAt ??= clock();
    }
    bump();
    return m;
  }

  /** A DSC acknowledgement of a received distress alert: a coast station's or RCC's to send, not a ship's. */
  function dscAck(u) {
    const m = dsc.rx.find((x) => x.uid === u && x.category === 'distress');
    const c = dsc.casualty;
    if (!over() && m?.net && m.kind === 'distress') {
      // Another ship's alert in a multiplayer exercise: the acknowledgement goes to her (and stops her repeats).
      m.dscAckAt ??= clock();
      // A relay's casualty is the ship it is for, not the relaying one.
      const target = m.of ?? m.mmsi;
      send({ at: clock(), utc: hhmm(dsc.utc()), kind: 'distress ack', text: `DISTRESS ACKNOWLEDGEMENT TO ${target}` },
        { kind: 'ack', cat: 'distress', to: target, of: target, nat: m.nature, lat: m.lat, lon: m.lon, utc: m.posUtcS });
      warn(`DSC acknowledgement of ${m.from}'s distress alert sent (a coast station's or RCC's to send).`);
      bump();
      return true;
    }
    if (over() || !m || !c) return false;
    if (c.dscAckAt === null) c.dscAckAt = clock();
    dsc.tx.push({ at: clock(), utc: hhmm(dsc.utc()), kind: 'distress ack', text: `DISTRESS ACKNOWLEDGEMENT TO ${c.mmsi}` });
    warn(`DSC acknowledgement of ${c.name}'s distress alert sent (a coast station's or RCC's to send).`);
    bump();
    return true;
  }

  /** A DSC distress alert relay to all ships: never on receipt of a VHF DSC distress alert. */
  function dscRelay(u) {
    const m = dsc.rx.find((x) => x.uid === u && x.category === 'distress');
    const c = dsc.casualty;
    if (!over() && m?.net && m.kind === 'distress') {
      m.relayAt ??= clock();
      const target = m.of ?? m.mmsi;
      send({ at: clock(), utc: hhmm(dsc.utc()), kind: 'distress relay', text: `DISTRESS RELAY ALL SHIPS ${target}` },
        { kind: 'relay', cat: 'distress', to: 'all', of: target, nat: m.nature, lat: m.lat, lon: m.lon, utc: m.posUtcS });
      warn(`all-ships DSC distress relay of ${m.from}'s alert sent.`);
      bump();
      return true;
    }
    if (over() || !m || !c) return false;
    if (c.relayAt === null) c.relayAt = clock();
    dsc.tx.push({ at: clock(), utc: hhmm(dsc.utc()), kind: 'distress relay', text: `DISTRESS RELAY ALL SHIPS ${c.mmsi}` });
    warn(`all-ships DSC distress relay of ${c.name}'s alert sent.`);
    bump();
    return true;
  }

  /** The position and its time entered by hand (the GNSS input lost). */
  function enterPosition(posText, timeText) {
    const p = parsePos(posText), t = parseHhmm(timeText);
    if (!p || t === null) return false;
    dsc.pos = { source: 'manual', lat: p.lat, lon: p.lon, utc: t, manualAt: clock(), manual: { ...p, utc: t, trueLat: dsc.nav.lat, trueLon: dsc.nav.lon, trueUtc: dsc.utc() } };
    note(`position entered by hand: ${dscPos(p.lat, p.lon)} at ${hhmm(t)} UTC.`);
    bump();
    return true;
  }

  /** Whether a ship's own distress alert (not a relay of another's) stands: received, and not cancelled or acknowledged since. */
  function alertStanding(mmsi) {
    for (let i = dsc.rx.length - 1; i >= 0; i--) {
      const m = dsc.rx[i];
      if (!m.net) continue;
      if ((m.kind === 'cancel' && m.mmsi === mmsi) || (m.kind === 'ack' && m.of === mmsi)) return false;
      if (m.kind === 'distress' && !m.relay && m.mmsi === mmsi) return true;
    }
    return false;
  }

  /**
   * A call from another ship of a multiplayer exercise (js/net/codec.js `decodeVhf`): heard within VHF range
   * of where she was (her antennas', the caller's and the caller's power: `signal`). On the RT, on the loudspeaker with the set on its channel; a
   * DSC call, in the Received list: her distress alert (and its relay) sounds the alarm, its self-cancel
   * silences it, an acknowledgement of her own alert stops its repeats. False when the set does not hear it.
   */
  function fromNet({ from, text, ch, dsc: c, at, ah, pw }) {
    if (!signal({ at, ah, pw })) return false;
    if (!c) return ch !== undefined && heard(from, text, { ch });
    if (c.mmsi === id.mmsi) return false;
    const nature = DSC_NATURES[c.nat] ? c.nat : 'undesignated';
    const where = Number.isFinite(c.lat) ? `${dscPos(c.lat, c.lon)}${c.utc !== undefined ? ` ${hhmm(c.utc)} UTC` : ''}` : 'NO POSITION';
    const alert = { category: 'distress', from, mmsi: c.mmsi, nature, lat: c.lat, lon: c.lon, posUtcS: c.utc, net: true };
    if (c.kind === 'distress') {
      const again = alertStanding(c.mmsi);
      rxCall({ ...alert, kind: 'distress', text: `DISTRESS ${c.mmsi} ${from}${again ? ' (REPEATED)' : ''}, ${DSC_NATURES[nature].toUpperCase()}, ${where}, TELEPHONY` });
      if (!again) warn(`distress alert received from ${from} (${DSC_NATURES[nature]}), ${where}.`);
      return true;
    }
    if (c.kind === 'cancel') {
      rxCall({ ...alert, kind: 'cancel', text: `DISTRESS SELF-CANCEL ${c.mmsi} ${from}, ALERT OF ${where}` });
      // Her alert was the one sounding: the set falls quiet.
      const last = dsc.rx.filter((m) => m.kind === 'distress').at(-1);
      if (dsc.alarm && last && (last.relay ? last.of : last.mmsi) === c.mmsi) { dsc.alarm = false; bump(); }
      note(`${from}'s distress alert self-cancelled.`);
      return true;
    }
    if (c.kind === 'relay') {
      rxCall({ ...alert, kind: 'distress', relay: true, of: c.of, text: `DISTRESS RELAY FROM ${c.mmsi} ${from}, FOR ${c.of ?? 'UNKNOWN'}, ${DSC_NATURES[nature].toUpperCase()}, ${where}, TELEPHONY` });
      warn(`distress relay received from ${from}${c.of ? ` for ${c.of}` : ''}.`);
      return true;
    }
    if (c.kind === 'ack') {
      const d = dsc.distress;
      if (c.of === id.mmsi && d && d.cancelledAt === null) {
        // Her own alert acknowledged: the set stops repeating it and goes to 16.
        // The first acknowledgement takes her RT to 16; a later one leaves her on the channel she works.
        const first = d.ackAt === null;
        if (first) { d.ackAt = clock(); d.ackBy = from; dsc.channel = 16; }
        rxCall({ category: 'distress', self: true, from, mmsi: c.mmsi, of: c.of, kind: 'ack', net: true, text: `DISTRESS ACKNOWLEDGEMENT, ${id.name} ${id.mmsi}, ${DSC_NATURES[d.nature].toUpperCase()}, ${dscPos(d.lat, d.lon)}` });
        note(`distress alert acknowledged by ${from}${first ? '; RT on channel 16' : ''}.`);
        bump();
        return true;
      }
      rxCall({ ...alert, kind: 'ack', of: c.of, text: `DISTRESS ACKNOWLEDGEMENT TO ${c.of ?? c.to} FROM ${c.mmsi} ${from}, ${where}` });
      return true;
    }
    // An all-ships call, or an individual one to her MMSI (another's is not hers to hear).
    if (c.kind === 'individual' && c.to !== id.mmsi) return false;
    const cat = DSC_CATEGORIES[c.cat] ? c.cat : 'routine';
    rxCall({ category: cat, kind: c.kind === 'all' ? 'all ships' : 'individual', from, mmsi: c.mmsi, channel: c.ch, net: true,
      text: `${c.kind === 'all' ? 'ALL SHIPS' : `TO ${id.mmsi}`} ${cat.toUpperCase()} FROM ${c.mmsi} ${from}${c.ch ? `, WORKING CH ${c.ch}` : ''}` });
    note(`${c.kind === 'all' ? 'all-ships' : 'individual'} ${DSC_CATEGORIES[cat]} call from ${from}${c.ch ? `, working channel ${c.ch}` : ''}.`);
    return true;
  }

  const timers = [];
  function later(s, fn) { timers.push({ at: clock() + s, fn }); }

  /** In the basin, the watch where she is now (every 2 NM she makes): its station and MRCC. */
  function relocate(lat, lon) {
    const w = medWatch(lat, lon, medServiceKey(lat, lon));
    watchedAt = { lat, lon };
    if (w.cs?.name === cs?.name && w.cs?.mmsi === cs?.mmsi && w.mrcc === dsc.mrcc) return;
    cs = w.cs; dsc.cs = cs; dsc.mrcc = w.mrcc;
    bump();
  }

  function step(dt, { lat, lon } = {}) {
    if (Number.isFinite(lat)) { dsc.nav.lat = lat; dsc.nav.lon = lon; }
    if (basin && Number.isFinite(lat) && distNm(dsc.nav, watchedAt) > 2) relocate(lat, lon);
    if (dsc.pos.source === 'gnss') { dsc.pos.lat = dsc.nav.lat; dsc.pos.lon = dsc.nav.lon; dsc.pos.utc = dsc.utc(); }
    const t = clock();
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= t) { const [x] = timers.splice(i, 1); x.fn(); }
    // The false-alert drill: the alert goes by mistake a little after the start.
    if (mode === 'false' && !dsc.distress && t >= 15) sendDistress('undesignated', { byMistake: true });
    const d = dsc.distress;
    if (d && d.cancelledAt === null && d.ackAt === null) {
      if (d.csAckAt !== null && t >= d.csAckAt) {
        const st = d.cs;
        d.ackAt = t; d.ackBy = st.name;
        rxCall({ category: 'distress', self: true, from: st.name, mmsi: st.mmsi, kind: 'ack', text: `DISTRESS ACKNOWLEDGEMENT, ${id.name} ${id.mmsi}, ${DSC_NATURES[d.nature].toUpperCase()}, ${dscPos(d.lat, d.lon)}` });
        dsc.channel = 16;
        note(`distress alert acknowledged by ${st.name}; RT on channel 16.`);
        later(15, () => heard(st.name, `MAYDAY ${id.name} ${id.name} ${id.name}, MMSI ${spaced(id.mmsi)}, THIS IS ${st.name} ${st.name} ${st.name}. RECEIVED MAYDAY. ${d.byMistake ? 'STATE THE NATURE OF YOUR DISTRESS. OVER.' : 'OVER.'}`));
      } else if (t >= d.nextAt) {
        d.alerts++;
        d.nextAt = t + between(DSC_GUIDE.repeatS);
        send({ at: t, utc: hhmm(dsc.utc()), kind: 'distress', text: `DISTRESS (REPEATED) ${DSC_NATURES[d.nature].toUpperCase()}` }, alertWire(d));
        note(`distress alert repeated (${d.alerts}).`);
        bump();
      }
    }
    if (dsc.casualty) stepCasualty(t);
  }

  function stepCasualty(t) {
    const c = dsc.casualty;
    const stopped = c.csAckAt !== null || c.dscAckAt !== null || c.rtAckAt !== null;
    if (!stopped && t >= c.nextAt) {
      c.alerts++;
      c.nextAt = t + between(DSC_GUIDE.repeatS);
      rxCall({ category: 'distress', from: c.name, mmsi: c.mmsi, kind: 'distress', nature: c.nature, lat: c.lat, lon: c.lon, posUtc: dsc.utc() - 60,
        text: `DISTRESS ${c.mmsi} ${c.name}${c.alerts > 1 ? ' (REPEATED)' : ''}, ${DSC_NATURES[c.nature].toUpperCase()}, ${dscPos(c.lat, c.lon)} ${hhmm(dsc.utc() - 60)} UTC, TELEPHONY` });
      if (c.alerts === 1) {
        if (dsc.channel === 16) c.onChannelAt = t;
        warn(`distress alert received from ${c.name} (${DSC_NATURES[c.nature]}), ${dscPos(c.lat, c.lon)}.`);
        c.maydayAt = t + 25;
        later(25, () => heard(c.name, `MAYDAY MAYDAY MAYDAY, THIS IS ${c.name} ${c.name} ${c.name}, CALL SIGN ${c.call}, MMSI ${spaced(c.mmsi)}. MAYDAY ${c.name}, ${c.call}. POSITION ${dscPos(c.lat, c.lon)}. ${DSC_NATURES[c.nature].toUpperCase()}. ${c.pob} PERSONS ON BOARD. REQUIRE IMMEDIATE ASSISTANCE. OVER.`));
      }
    }
    if (c.csAck && c.csAckAt === null && t >= c.csAck && c.alerts) {
      const cs = c.cs;
      c.csAckAt = t;
      rxCall({ category: 'distress', from: cs.name, mmsi: cs.mmsi, kind: 'ack', text: `DISTRESS ACKNOWLEDGEMENT TO ${c.mmsi} ${c.name}, ${DSC_NATURES[c.nature].toUpperCase()}, ${dscPos(c.lat, c.lon)}` });
      note(`${cs.name} acknowledged ${c.name}'s distress alert.`);
      later(15, () => heard(cs.name, `MAYDAY ${c.name} ${c.name} ${c.name}, THIS IS ${cs.name} ${cs.name} ${cs.name}. RECEIVED MAYDAY. OVER.`));
      later(70, () => {
        c.relayAt70 = clock();
        // Heard where its VHF reaches her, on 16.
        c.relayHeard = reaches(cs, dsc.nav) && heard(cs.name, `MAYDAY RELAY MAYDAY RELAY MAYDAY RELAY, ALL STATIONS ALL STATIONS ALL STATIONS, THIS IS ${cs.name} ${cs.name} ${cs.name}. FISHING VESSEL ${c.name}, MMSI ${spaced(c.mmsi)}, IN POSITION ${dscPos(c.lat, c.lon)}, ${DSC_NATURES[c.nature].toUpperCase()}, ${c.pob} PERSONS ON BOARD. VESSELS IN THE VICINITY ARE REQUESTED TO KEEP A SHARP LOOKOUT, ASSIST IF POSSIBLE AND REPORT TO ${cs.name}. OVER.`);
      });
    }
  }

  return dsc;
}

/**
 * The debrief's rows for the set: the receive drill, her own alert (cancelled when false), the
 * position entered by hand. `satc`: the Inmarsat-C terminal (a message to the RCC informs it too).
 */
export function dscRows(dsc, { over = false, time = 0, genuine = false, satc = null } = {}) {
  if (!dsc) return [];
  const G = DSC_GUIDE, rows = [];
  const c = dsc.casualty;
  if (c && c.alerts) {
    const first = dsc.rx.find((m) => m.kind === 'distress' && m.from === c.name);
    const t0 = first.at;
    const answered = first.ackAt, on16 = c.onChannelAt ?? (dsc.channel === 16 && answered !== null ? answered : null);
    const watched = answered !== null && answered - t0 <= G.watchS && on16 !== null && on16 - t0 <= G.watchS;
    rows.push({
      id: 'dsc-watch', label: `VHF DSC distress alert received: alarm answered and listening on channel 16 within ${G.watchS} s`,
      pass: watched ? true : time - t0 > G.watchS || over ? false : null,
      value: answered === null ? 'Alarm not answered' : `Alarm answered after ${Math.round(answered - t0)} s, ${on16 === null ? 'the RT not on 16' : `on channel 16 after ${Math.max(0, Math.round(on16 - t0))} s`}`, at: t0
    });
    const wrong = [c.dscAckAt !== null && 'a DSC acknowledgement', c.relayAt !== null && 'an all-ships DSC relay'].filter(Boolean);
    rows.push({
      id: 'dsc-no-dsc', label: 'No DSC acknowledgement or all-ships DSC relay of it sent: a coast station or RCC acknowledges by DSC (MSC.1/Circ.1657/Rev.1)',
      pass: wrong.length ? false : over ? true : null,
      value: wrong.length ? `Sent ${wrong.join(' and ')}` : 'None sent', at: c.dscAckAt ?? c.relayAt ?? t0
    });
    if (c.csAckAt !== null) {
      // A coast station acknowledged: she keeps the watch on 16 for its MAYDAY RELAY.
      rows.push({
        id: 'dsc-cs-ack', label: `${c.cs.name} acknowledged the alert: its MAYDAY RELAY heard on channel 16`,
        pass: c.relayHeard ? true : c.relayAt70 !== undefined || over ? false : null,
        value: `Acknowledged at ${mmss(c.csAckAt)}; the MAYDAY RELAY ${c.relayHeard ? 'heard' : c.relayAt70 !== undefined ? 'missed: the RT not on 16 or out of its reach' : 'not yet broadcast'}`, at: c.csAckAt
      });
    } else {
      // No coast station acknowledgement: after 5 minutes on 16, she acknowledges by RT (she is close and can assist) and informs the RCC.
      const rt = c.rtAckAt, early = rt !== null && rt - t0 < G.listenS - 30;
      const ok = rt !== null && !early && rt - t0 <= G.rtAckByS && c.rtAck.ident && c.rtAck.names;
      rows.push({
        id: 'dsc-rt-ack', label: `No coast station acknowledged: the alert acknowledged by radiotelephony on 16 after ${G.listenS / 60} minutes' listening, within ${G.rtAckByS / 60} minutes, naming both ships`,
        pass: ok ? true : rt !== null || time - t0 > G.rtAckByS || over ? false : null,
        value: rt === null ? 'Not acknowledged by RT' : early ? `Acknowledged by RT after ${Math.round(rt - t0)} s: before the ${G.listenS / 60} minutes a coast station is given` : `Acknowledged by RT after ${Math.round(rt - t0)} s${c.rtAck.ident ? '' : ', without her name and call sign or MMSI'}${c.rtAck.names ? '' : `, without ${c.name}'s name or MMSI`}`, at: rt ?? t0
      });
    }
    // Informed: the RCC by Inmarsat-C, or the coast station by RT or a DSC call (its MAYDAY RELAY asks for a report).
    const bySatc = satc?.outbox?.find((m) => m.to === 'rcc' && m.at >= t0 && (m.text.toUpperCase().includes(c.name) || m.text.replace(/\D/g, '').includes(c.mmsi)));
    const informed = [c.informedAt, bySatc?.at].filter((x) => x !== null && x !== undefined).sort((a, b) => a - b)[0] ?? null;
    rows.push({
      id: 'dsc-inform', label: c.csAckAt !== null ? `Reported to ${c.cs.name} (RT on 16 or a DSC call) or to the RCC by Inmarsat-C` : `The RCC informed (${dsc.mrcc} by Inmarsat-C${dsc.cs ? `, or ${dsc.cs.name} by RT or a DSC call` : ''})`,
      pass: informed !== null ? true : over ? false : null,
      value: informed !== null ? `At ${mmss(informed)}` : 'No report', at: informed ?? t0
    });
  }
  const d = dsc.distress;
  if (d && genuine && !d.byMistake) {
    rows.push({
      id: 'dsc-alert', label: 'VHF DSC distress alert in a real emergency, followed by the MAYDAY on channel 16',
      pass: d.cancelledAt !== null ? false : d.maydayAt !== null ? true : over ? false : null,
      value: d.cancelledAt !== null ? 'Cancelled, though the emergency was real' : `Sent at ${mmss(d.at)}${d.ackAt !== null ? `, acknowledged by ${d.ackBy}` : ''}; ${d.maydayAt !== null ? `MAYDAY at ${mmss(d.maydayAt)}` : 'no MAYDAY on 16'}`, at: d.at
    });
  } else if (d) {
    const v = d.voiceCancel;
    const voiceOk = v && v.ident && v.allStations && v.timeOk && d.voiceCancelAt - d.at <= G.cancelS;
    rows.push({
      id: 'dsc-self-cancel', label: `False VHF DSC alert: the set's self-cancel within ${G.cancelS / 60} minutes (ITU RR Res. 349)`,
      pass: d.cancelledAt !== null && d.cancelledAt - d.at <= G.cancelS ? true : d.cancelledAt !== null || time - d.at > G.cancelS || over ? false : null,
      value: d.cancelledAt !== null ? `Self-cancelled ${Math.round(d.cancelledAt - d.at)} s after the alert` : `Alert at ${mmss(d.at)}, not self-cancelled${d.alerts > 1 ? ` (repeated ${d.alerts - 1} times)` : ''}`, at: d.at
    });
    rows.push({
      id: 'dsc-voice-cancel', label: 'And cancelled to all stations on channel 16: her name, call sign or MMSI, and the alert\'s UTC time',
      pass: voiceOk ? true : d.voiceCancelAt !== null || time - d.at > G.cancelS || over ? false : null,
      value: !v ? 'No cancellation on 16' : [
        `On 16 ${Math.round(d.voiceCancelAt - d.at)} s after the alert`,
        !v.allStations && 'not to all stations', !v.ident && 'without her name and call sign or MMSI', !v.timeOk && `without the alert's time (${hhmm(d.utc)} UTC)`
      ].filter(Boolean).join(', '), at: d.voiceCancelAt ?? d.at
    });
  }
  if (dsc.mode === 'position') {
    const m = dsc.pos.manual;
    const off = m ? distNm(m, { lat: m.trueLat, lon: m.trueLon }) : null;
    const dt = m ? Math.abs((((m.utc - m.trueUtc) % 86400) + 86400 + 43200) % 86400 - 43200) : null;
    const ok = m && off <= G.posTolNm && dt <= G.posTimeS && dsc.pos.manualAt <= G.posTimeS;
    rows.push({
      id: 'dsc-position', label: `The DSC position, with no GNSS input, entered by hand within ${G.posTimeS / 60} minutes: within ${G.posTolNm} NM, its time within ${G.posTimeS / 60} minutes`,
      pass: ok ? true : m || time > G.posTimeS || over ? false : null,
      value: m ? `Entered at ${mmss(dsc.pos.manualAt)}: ${off.toFixed(2)} NM off, the time ${Math.round(dt / 60)} min off` : 'Not entered', at: dsc.pos.manualAt ?? 0
    });
  }
  return rows;
}

/** For the briefing: what the set's drill asks. */
export function dscTask(dsc) {
  if (!dsc?.drill) return null;
  const where = 'the VHF DSC set at the GMDSS station (6)';
  if (dsc.mode === 'receive') return `Keep the DSC watch on ${where}: a distress alert received is answered within ${DSC_GUIDE.watchS} s with the set on channel 16. Then act as MSC.1/Circ.1657/Rev.1 has it: no DSC acknowledgement or relay; if no coast station has acknowledged after ${DSC_GUIDE.listenS / 60} minutes and she can assist, acknowledge by radiotelephony and inform the RCC.`;
  if (dsc.mode === 'false') return `${where[0].toUpperCase()}${where.slice(1)} will send a distress alert by mistake as the watch is handed over. Cancel it within ${DSC_GUIDE.cancelS / 60} minutes as ITU RR Resolution 349 has it: the set's self-cancel, then the cancellation to all stations on channel 16.`;
  if (dsc.mode === 'position') return `${where[0].toUpperCase()}${where.slice(1)} has lost its GNSS input: its position is over ${DSC_GUIDE.posAgeS / 3600} h old. Enter her position and its time by hand within ${DSC_GUIDE.posTimeS / 60} minutes (within ${DSC_GUIDE.posTolNm} NM).`;
  return null;
}
